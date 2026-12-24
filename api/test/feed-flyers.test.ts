import { describe, expect, it } from 'vitest';
import { cleanParts, wordsOn } from '../src/feeds/flyers';

// Photos without the words of a flyer (feeds/flyers.ts). The boxes are what the model answered for made-up flyers of
// each kind, as [top, left, bottom, right] in thousandths.

type Box = [top: number, left: number, bottom: number, right: number];
const answer = (...items: [label: string, ...box: Box][]) => JSON.stringify(items.map(([label, ...box_2d]) => ({ box_2d, label })));
/** Three dogs side by side, each with its name over the bottom of its photo. */
const COLLAGE = answer(
  ['photo', 131, 19, 726, 331], ['photo', 131, 347, 726, 659], ['photo', 131, 675, 726, 987], ['animal', 364, 94, 645, 241],
  ['animal', 267, 347, 726, 659], ['animal', 181, 675, 726, 987], ['face', 404, 114, 501, 201], ['face', 267, 413, 473, 604],
  ['face', 181, 675, 565, 987], ['text', 27, 23, 93, 976], ['text', 640, 106, 693, 254], ['text', 640, 404, 693, 595],
  ['text', 640, 714, 693, 931], ['text', 766, 73, 813, 926], ['text', 854, 154, 896, 845],
);
/** "URGE HOGAR", a line and a phone number across the dog. */
const WORDS_ON_FACE = answer(
  ['animal', 315, 185, 1000, 1000], ['photo', 315, 185, 1000, 1000], ['face', 315, 185, 1000, 871], ['text', 435, 178, 524, 831],
  ['text', 571, 191, 624, 818], ['text', 691, 311, 744, 698],
);
/** A cat that fills the picture, with labels above and below it. */
const STORY = answer(
  ['animal', 235, 288, 937, 798], ['face', 338, 311, 503, 578], ['text', 133, 83, 176, 898], ['text', 183, 83, 226, 967],
  ['text', 813, 83, 857, 475], ['text', 861, 67, 905, 500], ['photo', 0, 0, 1000, 1000],
);
/** A plain photo with the shelter's handle in a corner. */
const HANDLE_IN_CORNER = answer(
  ['animal', 353, 278, 915, 705], ['photo', 0, 0, 1000, 1000], ['text', 966, 795, 989, 975], ['face', 406, 343, 578, 533],
);

const boxes = (said: string, label: string) => (JSON.parse(said) as { box_2d: Box; label: string }[]).filter((i) => i.label === label).map((i) => i.box_2d);
/** Whether a part, in pixels, touches a box in thousandths. */
const touches = (p: ReturnType<typeof cleanParts>[number], [t, l, b, r]: Box, w: number, h: number) =>
  p.left < (r * w) / 1000 && p.left + p.width > (l * w) / 1000 && p.top < (b * h) / 1000 && p.top + p.height > (t * h) / 1000;

describe('the words on a picture', () => {
  const saying = (content: string) => ({ AI: { run: async () => ({ choices: [{ message: { content } }] }) } as unknown as Ai });
  it('are copied as they come, and a plain photo has none', async () => {
    const image = new Uint8Array([1]);
    expect(await wordsOn(saying('¡ADÓPTAME!\nSoy Kiara\n'), image)).toBe('¡ADÓPTAME!\nSoy Kiara');
    for (const none of ['NONE', 'None.', ' **NONE** ', '']) expect(await wordsOn(saying(none), image), none).toBe('');
  });
});

describe('the photos in a flyer', () => {
  it('touch no words, whatever the design', () => {
    for (const [said, w, h] of [[COLLAGE, 1080, 1080], [STORY, 1080, 1920], [HANDLE_IN_CORNER, 1080, 1350]] as const) {
      const parts = cleanParts(said, w, h);
      expect(parts.length).toBeGreaterThan(0);
      for (const p of parts) for (const words of boxes(said, 'text')) expect(touches(p, words, w, h)).toBe(false);
    }
  });

  it('are one for each photo in the design, well inside its frame', () => {
    const parts = cleanParts(COLLAGE, 1080, 1080);
    expect(parts).toHaveLength(3);
    for (const [i, p] of parts.entries()) {
      const [t, l, b, r] = boxes(COLLAGE, 'photo')[i].map((v) => v * 1.08);
      expect(Math.min(p.top - t, p.left - l, r - p.left - p.width)).toBeGreaterThan(14);
      expect(p.top + p.height).toBeLessThan(b);
    }
  });

  it('keep almost all of a photo with only a handle in a corner', () => {
    const [p] = cleanParts(HANDLE_IN_CORNER, 1080, 1350);
    expect((p.width * p.height) / (1080 * 1350)).toBeGreaterThan(0.9);
  });

  it('say where the face is, so cards do not cut it off', () => {
    const [p] = cleanParts(STORY, 1080, 1920);
    const [x, y] = p.focus.match(/\d+/g)!.map(Number);
    const [t, l, b, r] = boxes(STORY, 'face')[0];
    expect(Math.abs(p.left + (p.width * x) / 100 - ((l + r) / 2) * 1.08)).toBeLessThan(10);
    expect(Math.abs(p.top + (p.height * y) / 100 - ((t + b) / 2) * 1.92)).toBeLessThan(10);
  });

  it('are none when the words cover the face, when there is no animal, or when the piece would be tiny', () => {
    expect(cleanParts(WORDS_ON_FACE, 1080, 1080)).toEqual([]);
    expect(cleanParts('[{"box_2d": [0, 0, 1000, 1000], "label": "photo"}, {"box_2d": [10, 10, 90, 990], "label": "text"}]', 1080, 1080)).toEqual([]);
    expect(cleanParts('No animals here.', 1080, 1080)).toEqual([]);
    expect(cleanParts(COLLAGE, 480, 480)).toEqual([]);
  });

  it('are read from an answer that ran out of room', () => {
    const cut = COLLAGE.slice(0, COLLAGE.lastIndexOf('"label"'));
    expect(() => JSON.parse(cut)).toThrow();
    expect(cleanParts(cut, 1080, 1080)).toHaveLength(3);
  });
});
