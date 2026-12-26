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
  const { kind, species, count, sure, name } = reading;
  if (kind === 'adopted' || kind === 'died') return { do: kind };
  if (kind !== 'adoption') return { do: 'ignore', reason: kind };
  if (species === 'otro' && count === 1) return { do: 'ignore', reason: 'otro' }; // several can be a dog and a cat together
  if (species !== 'perro' && species !== 'gato') return { do: 'review', reason: 'species' };
  // "Adopta un cachorro: 809…" under a request for donations: with the phone out, nothing is left to say about any animal.
  if (!sure || (!name && !storyFrom(caption))) return { do: 'review', reason: 'unsure' };
  if (!photos) return { do: 'review', reason: 'photo' };
  if (SELLING.test(fold(caption))) return { do: 'review', reason: 'money' };
  return { do: 'publish' };
}

const NUMBERS = { es: ['dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'], en: ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'] };

/** The animal's name, or what to call it when the post gives none: "Perrita", "3 gatitos", or "Gatitos" when it
 *  doesn't say how many (counting the ones in the photo would be a guess). */
export function nameFor({ name, species, count, sex }: Reading, says: string): string {
  const word = `${species === 'gato' ? 'gatit' : 'perrit'}${sex === 'hembra' ? 'a' : 'o'}${count > 1 ? 's' : ''}`;
  const counted = count > 1 && [`${count}`, NUMBERS.es[count - 2], NUMBERS.en[count - 2]].some((n) => ` ${fold(says)} `.includes(` ${n} `));
  return name ?? (counted ? `${count} ${word}` : word[0].toUpperCase() + word.slice(1));
}

const STORY_MAX = 700;
/** Links, handles, forms and ways to give, besides what moneyWords and contactNumbers find. */
const NOT_A_STORY = /https?:|www\.|@|\.(?:com|net|org|do|ee)\b|\b(?:formularios?|cuotas?|aportes?|don(?:a|an|ar|en|aci[oó]n|aciones|ativos?)|apadrin\w*|(?<!\bse )alimenta (?:a )?un\w*|cuentas? (?:de|corriente|bancaria)|banco|banreservas|bhd|paypal|c[eé]dula)\b/i;
const BANK = /\b(?:banco|banreservas|bhd|scotiabank|apap|qik|cuentas? (?:corriente|de ahorros?|bancaria))\b/i;
/** A caption that says less than this is followed by what is written on the picture. */
const SAYS_LITTLE = 200;

/** The shelter's own words, ready to show: its caption, and the sentences on the picture when it says little. */
export function storyFrom(caption: string, written = ''): string {
  const told = cleaned(caption);
  if (!told) return cut(cleaned(written));
  if (told.length >= SAYS_LITTLE) return cut(told);
  // Lines broken to fit the picture are put back together. Labels ("2 años") and half a subtitle stay out.
  const more = cleaned(written.replace(/(?<![.!?…])\n(?=\p{Ll})/gu, ' ')).split('\n').filter((line) => line.split(/\s+/).length > 4 && !fold(told).includes(fold(line)));
  return cut([told, ...more].join('\n\n'));
}

/** No hashtags, handles, links, numbers to call or pay, or money. */
function cleaned(text: string): string {
  const lines = text.normalize('NFKC').split(/\n\s*\n/).map(withoutAccount).join('\n\n').split('\n').map((line) => {
    const said = line
      .replace(/(?:\s*#[\p{L}\p{N}\p{M}_\p{Extended_Pictographic}\u200d]+)+\s*$/u, '') // hashtags that end a line, emoji and all; inside a sentence only the sign goes
      .replaceAll('#', '')
      .replace(/\bno se venden?[\s,;:.]+(?=se adoptan?\b)/gi, '') // or the money check would drop the whole sentence
      .split(/(?<=[.!?…])\s+/)
      .filter((s) => !NOT_A_STORY.test(s) && !moneyWords(s).length && !contactNumbers(s).length)
      .join(' ')
      .trim();
    return /\p{L}/u.test(said) ? said : '';
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A paragraph up to its bank account: the lines from there on only say whose it is. */
function withoutAccount(paragraph: string): string {
  const lines = paragraph.split('\n');
  const at = lines.findIndex((line, i) => BANK.test(line) && contactNumbers(lines.slice(i).join('\n')).length);
  return at < 0 ? paragraph : lines.slice(0, at).join('\n');
}

function cut(story: string): string {
  if (story.length <= STORY_MAX) return story;
  const start = story.slice(0, STORY_MAX);
  const end = Math.max(...['. ', '! ', '? ', '\n'].map((mark) => start.lastIndexOf(mark)));
  return end > STORY_MAX / 2 ? start.slice(0, end + 1).trim() : `${start.slice(0, start.lastIndexOf(' '))}…`;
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
