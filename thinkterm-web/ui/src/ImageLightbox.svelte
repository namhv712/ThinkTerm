<script lang="ts">
  import { copy, download, globe, x } from './icons';
  import {
    closeLightbox,
    copyImageBlob,
    downloadImageBlob,
    lightbox,
    openExternalUrl,
    openImageBlobInNewTab,
  } from './media.svelte';

  let copied = $state(false);
  let dims = $state('');

  function onKeyDown(ev: KeyboardEvent) {
    if (!lightbox.open) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeLightbox();
    }
  }

  function onImageLoad(ev: Event) {
    const img = ev.currentTarget as HTMLImageElement;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      dims = `${img.naturalWidth} × ${img.naturalHeight}`;
    }
  }

  async function onCopy() {
    let ok = false;
    if (lightbox.blob) {
      ok = await copyImageBlob(lightbox.blob);
    } else if (lightbox.sourceUrl) {
      try {
        const res = await fetch(lightbox.sourceUrl);
        if (res.ok) ok = await copyImageBlob(await res.blob());
      } catch {
        // Fallback to copying URL text if cross-origin blocks image fetch.
      }
      if (!ok) {
        try {
          await navigator.clipboard?.writeText(lightbox.sourceUrl);
          ok = true;
        } catch {
          ok = false;
        }
      }
    }
    if (ok) {
      copied = true;
      window.setTimeout(() => { copied = false; }, 1500);
    }
  }

  function onOpenExternal() {
    if (lightbox.blob) {
      openImageBlobInNewTab(lightbox.blob);
    } else if (lightbox.sourceUrl) {
      openExternalUrl(lightbox.sourceUrl);
    }
  }

  function onDownload() {
    if (lightbox.blob) {
      downloadImageBlob(lightbox.blob);
    } else if (lightbox.sourceUrl) {
      const a = document.createElement('a');
      a.href = lightbox.sourceUrl;
      a.download = lightbox.title || 'image';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }

  $effect(() => {
    if (!lightbox.open) {
      copied = false;
      dims = '';
    }
  });
</script>

<svelte:window onkeydown={onKeyDown} />

{#if lightbox.open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div id="img-lightbox" onclick={(ev) => { if (ev.target === ev.currentTarget) closeLightbox(); }}>
    <div class="bar">
      <span class="meta">{lightbox.title}{#if dims && dims !== lightbox.title} · {dims}{/if}</span>
      <div class="btns">
        <button type="button" onclick={onCopy} title="Copy Image">
          {@html copy}<span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
        <button type="button" onclick={onOpenExternal} title="Open in New Tab">
          {@html globe}<span>Open</span>
        </button>
        <button type="button" onclick={onDownload} title="Save Image">
          {@html download}<span>Save</span>
        </button>
        <button type="button" class="close" onclick={closeLightbox} title="Close">
          {@html x}
        </button>
      </div>
    </div>
    <div class="stage" onclick={(ev) => { if (ev.target === ev.currentTarget) closeLightbox(); }}>
      <img src={lightbox.src} alt={lightbox.title} onload={onImageLoad} />
    </div>
  </div>
{/if}
