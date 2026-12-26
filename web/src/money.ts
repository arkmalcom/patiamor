// Money language in a listing (PAT-16, adopted 2026-10-12): selling, prices, deposits, breeding services,
// or a phone number in the text means a listing goes back to review before adopters see it. The fee has
// its own field (capped), so the text never needs to talk about money. Shared by the form (to warn before
// saving) and the API (which decides).

/** A number copied from a contact card brings its own dashes and invisible marks: "‪+1 (829) 555‑0134‬". */
const plain = (s: string) => s.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u200b-\u200f\u202a-\u202e\u2060]/g, '');
const fold = (s: string) => plain(s).normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();

/** What to look for, on accent-free lowercase text. */
const WORDS: RegExp[] = [
  /\b(?:se )?vend(?:o|e|emos|en|ido|ida)\b/g,
  /\bventas?\b/g,
  /\bprecios?\b/g,
  /\bnegociables?\b/g,
  /\bdepositos?\b/g,
  /\btransferencias?\b/g,
  /\breserv(?:ar|arlo|arla|arlos|arlas)\b/g,
  /\bmontas?\b/g, // breeding services
  /(?:\b(?:rd|us))?\$\s?[\d.,]*/g,
];
/** Something that may be a phone number; it counts when it has 10 or 11 digits (809-555-1234, +1 809…). */
const PHONE = /\+?\(?\d[\d\s.()-]{6,}\d/g;

/** The money language found in these texts (lowercase, without accents, deduplicated), or an empty list. */
export function moneyWords(...texts: (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const raw of texts) {
    if (!raw) continue;
    const text = fold(raw);
    for (const re of WORDS) for (const m of text.matchAll(re)) found.add(m[0].trim());
    for (const m of text.matchAll(PHONE)) {
      const digits = m[0].replace(/\D/g, '').length;
      if (digits === 10 || digits === 11) found.add(m[0].trim());
    }
  }
  return [...found].filter(Boolean);
}

// A help case (cases.ts) talks about money by nature, so it skips the words above. What it can't hold is a
// number to send money or messages to: donations only go to the shelter's own accounts, shown by the app.
/** Seven or more digits, maybe split by spaces or dashes: a phone or an account number. */
const NUMBER = /\d(?:[\s-]?\d){6,}/g;
/** Dates written with dashes (2026-10-28, 28-10-2026) aren't numbers to send anything to. */
const DATE = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}-\d{1,2}-\d{2,4})$/;

/** Phone or account numbers in a case's texts, as written, or an empty list. Amounts with commas or points
 *  (RD$35,000) never match. */
export function contactNumbers(...texts: (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const text of texts) for (const m of plain(text ?? '').matchAll(NUMBER)) if (!DATE.test(m[0])) found.add(m[0]);
  return [...found];
}
