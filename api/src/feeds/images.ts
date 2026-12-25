import type { Env } from '../env';
import { check, FULL, hex, THUMB } from '../photos';

// Copies one photo of an imported post: download, then the Images binding makes it WebP without metadata, in the
// two sizes uploads have (photos.ts), checked with the same limits. Null when it can't be a photo we accept.

/** Instagram's photos are a few hundred KB; this refuses anything absurd before it is read into memory. */
const MAX_DOWNLOAD = 8_000_000;
const TIMEOUT_MS = 10_000;

export interface Made {
  full: Uint8Array;
  thumb: Uint8Array;
  width: number;
  height: number;
  /** Names the photo's keys, like uploads. */
  hash: string;
  /** Where the face is, when we know it: "50% 40%". */
  focus?: string;
}

/** A part of a picture, in its pixels, and where the face is in that part. */
export interface Part {
  left: number;
  top: number;
  width: number;
  height: number;
  focus: string;
}

async function download(env: Env, url: string): Promise<Uint8Array | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS); // covers the body too: a photo that trickles in is given up on
  // "sample:/perros/x.jpg" is one of the web app's own sample photos (sample.ts).
  const res = url.startsWith('sample:') ? await env.ASSETS.fetch(`http://assets.local${url.slice(7)}`) : url.startsWith('https://') ? await fetch(url, { signal }) : null;
  if (!res?.ok || !res.body || Number(res.headers.get('content-length')) > MAX_DOWNLOAD) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_DOWNLOAD) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}

/** The photo, or a part of it, as WebP fitting `edge` px, trying a lower quality when the first is over the size limit. */
async function resize(env: Env, bytes: Uint8Array, limits: typeof FULL, edge: number, trim?: Omit<Part, 'focus'>) {
  for (const quality of [80, 60]) {
    const out = await env.IMAGES!.input(new Blob([bytes]).stream()).transform({ trim, width: edge, height: edge, fit: 'scale-down' }).output({ format: 'image/webp', quality });
    const webp = new Uint8Array(await out.response().arrayBuffer());
    const info = check(webp, limits);
    if (typeof info !== 'string') return { webp, info };
  }
  return null;
}

export async function makeImage(env: Env, url: string): Promise<Made | null> {
  const bytes = env.IMAGES ? await download(env, url) : null;
  return bytes && convert(env, bytes);
}

/** A part of a picture already copied, as a photo of its own. */
export async function cutImage(env: Env, from: Made, { focus, ...trim }: Part): Promise<Made | null> {
  const made = await convert(env, from.full, trim);
  return made && { ...made, focus };
}

async function convert(env: Env, bytes: Uint8Array, trim?: Omit<Part, 'focus'>): Promise<Made | null> {
  const full = await resize(env, bytes, FULL, 1600, trim);
  const thumb = full && (await resize(env, bytes, THUMB, 480, trim));
  if (!full || !thumb) return null;
  return { full: full.webp, thumb: thumb.webp, width: full.info.width, height: full.info.height, hash: hex(await crypto.subtle.digest('SHA-256', full.webp)).slice(0, 32) };
}
