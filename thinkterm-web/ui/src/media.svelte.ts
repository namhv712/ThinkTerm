// Link & inline terminal image helpers + full-size image lightbox state.
import { handle } from './client';
import { focusTerminal } from './mobile.svelte';

export type ExtractedPayload =
  | { kind: 'encoded'; bytes: Uint8Array }
  | { kind: 'rgba'; width: number; height: number; data: Uint8Array };

type MediaClient = {
  link_at?: (x: number, y: number) => string | undefined | null;
  has_image_at?: (x: number, y: number) => boolean;
  image_at?: (x: number, y: number) => ExtractedPayload | null | undefined;
};

function mediaClient(): MediaClient | null {
  return handle.client as MediaClient | null;
}

export function linkAt(x: number, y: number): string | null {
  const link = mediaClient()?.link_at?.(x, y);
  return typeof link === 'string' && link.length > 0 ? link : null;
}

export function hasImageAt(x: number, y: number): boolean {
  return Boolean(mediaClient()?.has_image_at?.(x, y));
}

export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function isImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function openExternalUrl(url: string): boolean {
  if (!isSafeExternalUrl(url)) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}

function sniffMime(bytes: Uint8Array): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return 'image/png';
}

function rgbaToPngBlob(width: number, height: number, data: Uint8Array): Promise<Blob | null> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(null);
      return;
    }
    const clamped = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export async function extractImageAt(
  x: number,
  y: number,
): Promise<{ blob: Blob; width?: number; height?: number } | null> {
  const payload = mediaClient()?.image_at?.(x, y);
  if (!payload) return null;
  if (payload.kind === 'encoded') {
    const copy = new Uint8Array(payload.bytes);
    return { blob: new Blob([copy], { type: sniffMime(copy) }) };
  }
  if (payload.kind === 'rgba') {
    const blob = await rgbaToPngBlob(payload.width, payload.height, payload.data);
    if (!blob) return null;
    return { blob, width: payload.width, height: payload.height };
  }
  return null;
}

async function ensurePngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return blob;
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve) => {
    canvas.toBlob((png) => resolve(png ?? blob), 'image/png');
  });
}

export async function copyImageBlob(blob: Blob): Promise<boolean> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false;
  try {
    const png = await ensurePngBlob(blob);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return true;
  } catch {
    return false;
  }
}

export function openImageBlobInNewTab(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const tab = window.open(url, '_blank', 'noopener,noreferrer');
  if (!tab) {
    // Fallback if popup was blocked: open in-app lightbox.
    openLightboxFromBlob(blob);
    URL.revokeObjectURL(url);
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function downloadImageBlob(blob: Blob, filename?: string) {
  const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/gif' ? 'gif' : blob.type === 'image/webp' ? 'webp' : 'png';
  const name = filename || `thinkterm-image-${Date.now()}.${ext}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const lightbox = $state({
  open: false,
  src: '',
  revoke: false,
  title: '',
  blob: null as Blob | null,
  sourceUrl: null as string | null,
});

function clearLightboxUrl() {
  if (lightbox.revoke && lightbox.src) {
    URL.revokeObjectURL(lightbox.src);
  }
  lightbox.src = '';
  lightbox.revoke = false;
  lightbox.blob = null;
  lightbox.sourceUrl = null;
  lightbox.title = '';
}

export function openLightboxFromBlob(blob: Blob, width?: number, height?: number) {
  clearLightboxUrl();
  lightbox.src = URL.createObjectURL(blob);
  lightbox.revoke = true;
  lightbox.blob = blob;
  lightbox.title = width && height ? `${width} × ${height}` : 'Terminal Image';
  lightbox.open = true;
}

export function openLightboxFromUrl(url: string) {
  if (!isSafeExternalUrl(url)) return;
  clearLightboxUrl();
  lightbox.src = url;
  lightbox.revoke = false;
  lightbox.sourceUrl = url;
  try {
    const parsed = new URL(url);
    lightbox.title = parsed.pathname.split('/').pop() || parsed.hostname;
  } catch {
    lightbox.title = url;
  }
  lightbox.open = true;
}

export function closeLightbox() {
  if (!lightbox.open) return;
  lightbox.open = false;
  clearLightboxUrl();
  focusTerminal();
}
