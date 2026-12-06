<script lang="ts">
  // Draggable vertical scroll slider for each terminal pane.
  // - In normal terminal panes (scrollback buffer), scrubbing moves through the
  //   scrollback content directly via `scroll_to`.
  // - In TUI / alt-screen / mouse-grabbed panes (Claude Code, Codex, vim, tmux,
  //   less, etc.), scrubbing streams wheel events via `scroll_content` to scroll
  //   the application's internal content.
  import { handle } from './client';
  import { views } from './client.svelte';
  import { mobile } from './mobile.svelte';

  type LayoutPane = {
    id: number;
    left: number;
    top: number;
    cols: number;
    rows: number;
    shown?: [number, number];
    nav_offset?: number;
    scroll?: [number, number];
    content_scroll?: boolean;
    page?: { plugin: string; offset: number };
  };

  type LayoutData = {
    cols?: number | null;
    rows?: number | null;
    cell?: [number, number];
    pad?: [number, number];
    panes?: LayoutPane[];
  };

  type BarModel = {
    id: number;
    style: string;
    above: number;
    max: number;
    shownRows: number;
    contentScroll: boolean;
    ratio: number;
    thumbPct: number;
  };

  type ScrollClient = {
    scroll_to?: (pane: number, from_bottom: number) => void;
    scroll_content?: (pane: number, lines: number) => void;
  };

  const px = (n: number) => n.toFixed(2);
  // Pixels of vertical drag per TUI content scroll notch.
  const PX_PER_CONTENT_LINE = 12;

  let draggingId = $state<number | null>(null);
  let dragGrabOffset = 0;
  let contentDragLastY = 0;
  let contentDragAccum = 0;
  let contentThumbRatio = $state<Record<number, number>>({});

  const bars = $derived.by((): BarModel[] => {
    try {
      const layout = JSON.parse(views.layout || '{}') as LayoutData;
      const [cw, ch] = layout.cell ?? [0, 0];
      const [padX, padY] = layout.pad ?? [0, 0];
      const tabCols = layout.cols ?? 0;
      const tabRows = layout.rows ?? 0;
      if (!(cw > 0) || !(ch > 0)) return [];

      const out: BarModel[] = [];
      for (const pane of layout.panes ?? []) {
        if (pane.page) continue;
        const [aboveRaw, max] = pane.scroll ?? [0, 0];
        const contentScroll = Boolean(pane.content_scroll);
        if (!contentScroll && !(max > 0)) continue;

        const above = Math.max(0, Math.min(max, aboveRaw));
        const shownRows = Math.max(1, pane.shown?.[1] ?? pane.rows);
        const navOffset = Math.max(0, pane.nav_offset ?? 0);

        const topPx = Math.max(0, padY + pane.top * ch + navOffset + 4);
        const atRightEdge = tabCols <= 0 || pane.left + pane.cols >= tabCols;
        const atBottomEdge = tabRows <= 0 || pane.top + pane.rows >= tabRows;

        const trackW = mobile.on ? 24 : 16;
        const horiz = atRightEdge
          ? 'right:0px'
          : `left:${px(Math.max(0, padX + (pane.left + pane.cols) * cw - trackW))}px`;
        const vert = atBottomEdge
          ? `top:${px(topPx)}px;bottom:4px`
          : `top:${px(topPx)}px;height:${px(Math.max(32, pane.rows * ch - navOffset - 8))}px`;

        let thumbPct: number;
        let ratio: number;
        if (contentScroll) {
          thumbPct = 18;
          ratio = contentThumbRatio[pane.id] ?? 0.5;
        } else {
          const totalRows = shownRows + max;
          thumbPct = Math.max(8, Math.min(100, (shownRows / totalRows) * 100));
          ratio = Math.max(0, Math.min(1, 1 - above / max));
        }

        out.push({
          id: pane.id,
          style: `${horiz};${vert}`,
          above,
          max,
          shownRows,
          contentScroll,
          ratio,
          thumbPct,
        });
      }
      return out;
    } catch {
      return [];
    }
  });

  function scrollClient(): ScrollClient | null {
    return handle.client as ScrollClient | null;
  }

  function pointerRatio(track: HTMLElement, bar: BarModel, clientY: number): number {
    const trackRect = track.getBoundingClientRect();
    const thumb = track.querySelector<HTMLElement>('.vscroll-thumb');
    const thumbH = thumb ? thumb.getBoundingClientRect().height : Math.max(28, (trackRect.height * bar.thumbPct) / 100);
    const usable = Math.max(1, trackRect.height - thumbH);
    const top = Math.max(0, Math.min(usable, clientY - trackRect.top - dragGrabOffset));
    return top / usable;
  }

  function scrollFromPointer(track: HTMLElement, bar: BarModel, clientY: number) {
    const ratio = pointerRatio(track, bar, clientY);
    if (bar.contentScroll) {
      contentThumbRatio = { ...contentThumbRatio, [bar.id]: ratio };
      const dy = clientY - contentDragLastY;
      contentDragLastY = clientY;
      contentDragAccum += dy / PX_PER_CONTENT_LINE;
      const lines = Math.trunc(contentDragAccum);
      if (lines !== 0) {
        contentDragAccum -= lines;
        scrollClient()?.scroll_content?.(bar.id, lines);
      }
      return;
    }
    const fromBottom = (1 - ratio) * bar.max;
    scrollClient()?.scroll_to?.(bar.id, fromBottom);
  }

  function onPointerDown(ev: PointerEvent, bar: BarModel) {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    const track = ev.currentTarget as HTMLElement;
    ev.preventDefault();
    ev.stopPropagation();
    track.setPointerCapture(ev.pointerId);
    draggingId = bar.id;
    contentDragLastY = ev.clientY;
    contentDragAccum = 0;

    const thumb = track.querySelector<HTMLElement>('.vscroll-thumb');
    const thumbRect = thumb?.getBoundingClientRect();
    const hitThumb = Boolean(thumbRect && ev.clientY >= thumbRect.top && ev.clientY <= thumbRect.bottom);
    if (hitThumb && thumbRect) {
      dragGrabOffset = ev.clientY - thumbRect.top;
    } else {
      dragGrabOffset = (thumbRect?.height ?? 32) / 2;
      if (bar.contentScroll) {
        const ratio = pointerRatio(track, bar, ev.clientY);
        const dir = thumbRect ? (ev.clientY < thumbRect.top ? -5 : 5) : 0;
        contentThumbRatio = { ...contentThumbRatio, [bar.id]: ratio };
        if (dir !== 0) scrollClient()?.scroll_content?.(bar.id, dir);
      } else {
        scrollFromPointer(track, bar, ev.clientY);
      }
    }
  }

  function onPointerMove(ev: PointerEvent, bar: BarModel) {
    if (draggingId !== bar.id) return;
    ev.preventDefault();
    ev.stopPropagation();
    scrollFromPointer(ev.currentTarget as HTMLElement, bar, ev.clientY);
  }

  function onPointerUp(ev: PointerEvent, bar: BarModel) {
    if (draggingId !== bar.id) return;
    ev.preventDefault();
    ev.stopPropagation();
    const track = ev.currentTarget as HTMLElement;
    if (track.hasPointerCapture(ev.pointerId)) {
      track.releasePointerCapture(ev.pointerId);
    }
    draggingId = null;
    contentDragAccum = 0;
  }

  function thumbStyle(bar: BarModel): string {
    const minPx = mobile.on ? 36 : 28;
    const h = `max(${bar.thumbPct.toFixed(3)}%, ${minPx}px)`;
    return `height:${h};top:calc((100% - ${h}) * ${bar.ratio.toFixed(6)})`;
  }
</script>

{#each bars as bar (bar.id)}
  <div
    class="vscroll"
    class:dragging={draggingId === bar.id}
    class:scrolled={bar.contentScroll || bar.above > 0.5}
    style={bar.style}
    role="slider"
    tabindex={0}
    aria-label="Terminal content scroll"
    aria-orientation="vertical"
    aria-valuemin={0}
    aria-valuemax={bar.contentScroll ? 100 : bar.max}
    aria-valuenow={bar.contentScroll ? Math.round(bar.ratio * 100) : Math.round(bar.max - bar.above)}
    onpointerdown={(ev) => onPointerDown(ev, bar)}
    onpointermove={(ev) => onPointerMove(ev, bar)}
    onpointerup={(ev) => onPointerUp(ev, bar)}
    onpointercancel={(ev) => onPointerUp(ev, bar)}
  >
    <div class="vscroll-rail"></div>
    <div class="vscroll-thumb" style={thumbStyle(bar)}></div>
  </div>
{/each}
