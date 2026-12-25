import { contactNumbers, moneyWords } from '../../../web/src/money';
import { distanceKm, placeById, placesNamed } from '../places';
import { fold, type Reading } from './read';

// From what a post says to a listing (docs/aggregator.md). Plain rules, no AI: what happens to the post, and
// the name, the story and the place its listing gets.

export type ReviewReason = 'unsure' | 'species' | 'photo' | 'flyer' | 'money';
export type Verdict =
  | { do: 'publish' }
  | { do: 'review'; reason: ReviewReason }
  | { do: 'adopted' }
  | { do: 'died' }
  | { do: 'ignore'; reason: string };

/** Someone selling. "No se venden, se adoptan" doesn't count. */
const SELLING = /(?<!\b(?:no|nunca) (?:(?:se|l[ao]s?) )?)\bvend(?:o|e|en|emos)\b|\b(?:ventas?|precios?|negociables?|for sale)\b/;

/** What happens to a post, from what it says and how many photos could be saved. */
export function judge(reading: Reading, caption: string, photos: number): Verdict {
  const { kind, species, count, sure } = reading;
  if (kind === 'adopted' || kind === 'died') return { do: kind };
  if (kind !== 'adoption') return { do: 'ignore', reason: kind };
  if (species === 'otro' && count === 1) return { do: 'ignore', reason: 'otro' }; // several can be a dog and a cat together
  if (species !== 'perro' && species !== 'gato') return { do: 'review', reason: 'species' };
  if (!sure) return { do: 'review', reason: 'unsure' };
  if (!photos) return { do: 'review', reason: 'photo' };
  if (SELLING.test(fold(caption))) return { do: 'review', reason: 'money' };
  return { do: 'publish' };
}

/** The animal's name, or what to call it when the caption gives none ("Perrita", "3 gatitos"). */
export function nameFor({ name, species, count, sex }: Reading): string {
  const word = `${species === 'gato' ? 'gatit' : 'perrit'}${sex === 'hembra' ? 'a' : 'o'}`;
  return name ?? (count > 1 ? `${count} ${word}s` : word[0].toUpperCase() + word.slice(1));
}

const STORY_MAX = 700;
/** Links, handles and ways to give, besides what moneyWords and contactNumbers find. */
const NOT_A_STORY = /https?:|www\.|@|\.(?:com|net|org|do|ee)\b|\b(?:cuotas?|don(?:a|an|ar|en|aci[oó]n|aciones|ativos?)|apadrin\w*|cuentas? (?:de|corriente|bancaria)|banco|banreservas|bhd|paypal|c[eé]dula)\b/i;

/** The shelter's own words, ready to show: no hashtags, handles, links, numbers to call or pay, or money. */
export function storyFrom(caption: string): string {
  const lines = caption.normalize('NFKC').split('\n').map((line) => {
    const said = line
      .replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, '') // hashtags that end a line; inside a sentence only the sign goes
      .replaceAll('#', '')
      .replace(/\bno se venden?[\s,;:.]+(?=se adoptan?\b)/gi, '') // or the money check would drop the whole sentence
      .split(/(?<=[.!?…])\s+/)
      .filter((s) => !NOT_A_STORY.test(s) && !moneyWords(s).length && !contactNumbers(s).length)
      .join(' ')
      .trim();
    return /\p{L}/u.test(said) ? said : '';
  });
  const story = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (story.length <= STORY_MAX) return story;
  const cut = story.slice(0, STORY_MAX);
  const end = Math.max(...['. ', '! ', '? ', '\n'].map((mark) => cut.lastIndexOf(mark)));
  return end > STORY_MAX / 2 ? cut.slice(0, end + 1).trim() : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

const NEARBY_KM = 20;

/** Where the animal is: the place the caption names, if we know it; otherwise the shelter's. Many places share a
 *  name, so it's the nearest one, and only a town can be far from the shelter: a far neighbourhood is likely another. */
export function placeFor(words: string | null, shelterPlace: string): string {
  const home = placeById(shelterPlace);
  const [name, ...area] = (words ?? '').split(/[,/()]| - /).map(fold).filter(Boolean);
  const within = (p: { municipality: string; province: string }, a: string) => ` ${fold(`${p.municipality} ${p.province}`)} `.includes(` ${a} `);
  // "Santo Domingo", from a shelter in Naco, says less than the shelter's own place.
  if (!home || !name || within(home, name)) return shelterPlace;
  const named = placesNamed(name);
  const there = named.filter((p) => area.some((a) => within(p, a)));
  const [nearest] = (there.length ? there : named)
    .map((p) => ({ ...p, km: distanceKm(home, p) }))
    .filter((p) => there.length || p.km < NEARBY_KM || p.kind === 'municipio' || p.kind === 'distrito_municipal')
    .sort((a, b) => a.km - b.km);
  return nearest?.id ?? shelterPlace;
}
