import type { Env } from '../env';
import { cutImage, type Made, type Part } from './images';
import { chat, picture } from './read';

// Flyers (docs/aggregator.md): many shelters post a design, with words around and over the animal's photo. The model
// copies the words, which are then read like the caption, and says where things are; the code here finds the part
// of each photo that shows the animal with nothing written on it. Nothing is painted over or made up: what the app
// shows is always a piece of the shelter's own photo.

const WORDS = `Copy every word written on this picture, exactly as written, one line per piece of text, top to bottom. If nothing is written on it, answer only: NONE`;

const WHERE = `Find these in the picture and give each one's box_2d as [ymin, xmin, ymax, xmax] from 0 to 1000:
- photo: the photograph of the animal, without its frame or the design around it
- animal: the whole animal, as far as it shows
- face: its face
- text: each block of words, badge, emoji or sticker. Neighbouring lines are one block.
List each thing once. Answer only with a JSON array like [{"box_2d":[0,0,0,0],"label":"photo"}]`;

/** What is written on a picture, line by line. Empty for a plain photo. */
export async function wordsOn(env: Pick<Env, 'AI'>, image: Uint8Array): Promise<string> {
  const said = (await chat(env, [{ role: 'user', content: [picture(image), { type: 'text', text: WORDS }] }], 700)).trim();
  return /^\W*none\W*$/i.test(said) ? '' : said;
}

/** The photos in a flyer, without its words. None when the words are on the animal's face. */
export async function cleanPhotos(env: Env, flyer: Made): Promise<Made[]> {
  const said = await chat(env, [{ role: 'user', content: [picture(flyer.full), { type: 'text', text: WHERE }] }], 900);
  const cuts = await Promise.all(cleanParts(said, flyer.width, flyer.height).map((part) => cutImage(env, flyer, part)));
  return cuts.filter((c) => c !== null);
}

/** Top, left, bottom, right: thousandths of the picture's height and width. */
type Box = [number, number, number, number];
const area = ([t, l, b, r]: Box) => Math.max(0, b - t) * Math.max(0, r - l);
/** How much of `a` is inside `b`, from 0 to 1. */
const share = (a: Box, b: Box) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]) / (area(a) || 1);
const around = (boxes: Box[]): Box => [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
const middle = ([t, l, b, r]: Box) => [(t + b) / 2, (l + r) / 2];

/** The model's boxes are a little tight around words, and can take in the edge of a photo's frame. */
const GAP = 6;
const FRAME = 14;
/** A part has to show this much of the face, and be this many pixels each way. */
const FACE_SHOWN = 0.6;
const SMALLEST = 300;

/** For each photo in the design, the rectangle that shows the most of the animal and touches no words. */
export function cleanParts(said: string, width: number, height: number): Part[] {
  // Read piece by piece, so an answer that ran out of room still gives the boxes it had time for.
  const found = [...said.matchAll(/"box_2d":\s*\[(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\],\s*"label":\s*"(\w+)"/g)].map((m) => ({ box: m.slice(1, 5).map(Number) as Box, label: m[5] }));
  const all = (label: string) => found.filter((f) => f.label === label).map((f) => f.box);
  const words = found.filter((f) => !['photo', 'animal', 'face'].includes(f.label)).map(({ box: [t, l, b, r] }): Box => [t - GAP, l - GAP, b + GAP, r + GAP]);
  const photos = all('photo');

  return (photos.length ? photos : [[0, 0, 1000, 1000] as Box]).flatMap(([t, l, b, r]) => {
    const photo: Box = [t > GAP ? t + FRAME : 0, l > GAP ? l + FRAME : 0, b < 1000 - GAP ? b - FRAME : 1000, r < 1000 - GAP ? r - FRAME : 1000];
    const inside = (box: Box) => share(box, photo) > 0.5;
    const animals = all('animal').filter(inside);
    const faces = all('face').filter(inside);
    if (!animals.length && !faces.length) return [];
    const face = around(faces.length ? faces : animals);
    const animal = around([...animals, face]);
    const [y, x] = middle(face); // showing most of the face means showing its middle
    const near = words.filter((w) => share(w, photo) > 0);
    let best: { box: Box; score: number } | null = null;
    for (const top of [photo[0], ...near.map((w) => w[2])].filter((v) => v >= photo[0] && v < y))
      for (const bottom of [photo[2], ...near.map((w) => w[0])].filter((v) => v <= photo[2] && v > y))
        for (const left of [photo[1], ...near.map((w) => w[3])].filter((v) => v >= photo[1] && v < x))
          for (const right of [photo[3], ...near.map((w) => w[1])].filter((v) => v <= photo[3] && v > x)) {
            const box: Box = [top, left, bottom, right];
            const [w, h] = [((right - left) * width) / 1000, ((bottom - top) * height) / 1000];
            const shown = share(face, box);
            if (shown < FACE_SHOWN || Math.min(w, h) < SMALLEST || near.some((n) => share(n, box) > 0)) continue;
            const score = 3 * shown + share(animal, box) + share(photo, box) / 4 - (w / h > 1.8 || w / h < 0.5 ? 0.5 : 0);
            if (!best || score > best.score) best = { box, score };
          }
    if (!best) return [];
    const [top, left, bottom, right] = best.box;
    const at = (v: number, from: number, to: number) => `${Math.round(Math.min(1, Math.max(0, (v - from) / (to - from))) * 100)}%`;
    return [{
      left: Math.round((left * width) / 1000),
      top: Math.round((top * height) / 1000),
      width: Math.floor(((right - left) * width) / 1000),
      height: Math.floor(((bottom - top) * height) / 1000),
      focus: `${at(x, left, right)} ${at(y, top, bottom)}`,
    }];
  });
}
