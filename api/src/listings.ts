import { Hono, type Context } from 'hono';
import { nowIso } from './auth/crypto';
import { forgetCatalogVersion } from './cache';
import type { AppContext } from './env';
import { hold, newMoneyWords } from './moderation';
import { PET_JOINS, photoUrl, SUMMARY_COLUMNS, summary, type SummaryRow } from './pets';
import { placeById } from './places';
import { roleIn } from './portal';

// Shelter listings (PAT-8): members (owners and maintainers) create and edit their shelter's animals.
// Any shelter that isn't suspended can prepare drafts; only a verified one can publish, and a published
// animal goes live at once (the catalogue triggers clear cached pages). A shelter's animals are at the
// shelter, so listings never ask for an area. Photos are managed in photos.ts. Private listers (and their
// first-listing review) come later.

type C = Context<AppContext>;

const SPECIES = ['perro', 'gato'] as const;
const SEXES = ['hembra', 'macho'] as const;
const SIZES = ['pequeno', 'mediano', 'grande'] as const;
const ENERGIES = ['tranquila', 'media', 'alta'] as const;
/** Adopters only ever see animals at least this old (the same rule as PUBLIC in pets.ts). */
const MIN_AGE_DAYS = 56;
/** Adoption fees are capped at this unless an admin raised the shelter's cap (owner decision, 2026-10-15):
 *  a fee only covers the animal's care, and a higher one is talked through with Patiamor first. */
export const DEFAULT_FEE_CAP_DOP = 2_000;
/** No cap goes above this (migration 0019 checks it too). */
export const MAX_FEE_DOP = 50_000;
/** The shelter's cap: its own if an admin set one, otherwise the default. A private lister can't ask for a
 *  fee at all (owner decision, 2026-10-16), so their cap is zero. */
export const feeCap = (s: { fee_cap_dop: number | null; kind?: string }) => (s.kind === 'private' ? 0 : (s.fee_cap_dop ?? DEFAULT_FEE_CAP_DOP));
/** Animals a shelter can have that aren't adopted: generous for a verified shelter, small for one still
 *  in review (drafts only), so an unverified account can't fill the database. */
const MAX_PETS = { verified: 300, other: 30, private: 10 };
const MIN_STORY = 20;

const oneOf = <T extends readonly string[]>(list: T, v: unknown): v is T[number] => list.includes(v as T[number]);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const tri = (v: unknown) => (v === true ? 1 : v === false ? 0 : null);
const flag = (v: unknown) => (v === true ? 1 : 0);
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
/** A real calendar date (YYYY-MM-DD) between `min` and today. */
const isDate = (v: string, min: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v) && v >= min && v <= today();

/** The fields of a listing, validated; `error` names the first problem. `cap` is the shelter's fee cap;
 *  `keptFee` is the fee the listing already has, which may stay even if the cap is now lower. */
function readPet(b: Record<string, unknown>, cap: number, keptFee: number | null = null, imported = false) {
  const goodWith = (b.goodWith ?? {}) as Record<string, unknown>;
  const health = (b.health ?? {}) as Record<string, unknown>;
  // An animal imported from an Instagram post (feeds/) may have no sex, size, energy or birth date: its post didn't say.
  const unknown = (v: unknown) => imported && (v === null || v === undefined || v === '');
  const fee = b.adoptionFeeDop === null || b.adoptionFeeDop === undefined || b.adoptionFeeDop === '' ? null : Number(b.adoptionFeeDop);
  const pet = {
    species: b.species,
    name: text(b.name, 40).replace(/\s+/g, ' '),
    sex: unknown(b.sex) ? null : b.sex,
    birthDate: text(b.birthDate, 10),
    birthDateEstimated: flag(b.birthDateEstimated),
    size: unknown(b.size) ? null : b.size,
    energy: unknown(b.energy) ? null : b.energy,
    kids: tri(goodWith.kids),
    dogs: tri(goodWith.dogs),
    cats: tri(goodWith.cats),
    vaccinated: flag(health.vaccinated),
    sterilized: flag(health.sterilized),
    dewormed: flag(health.dewormed),
    story: text(b.story, 2000),
    needs: (Array.isArray(b.needs) ? b.needs : []).map((n) => text(n, 80).replace(/\s+/g, ' ')).filter(Boolean).slice(0, 5),
    fee,
    inCareSince: text(b.inCareSince, 10) || null,
  };
  let error: string | null = null;
  if (!oneOf(SPECIES, pet.species)) error = 'invalid_species';
  else if (pet.name.length < 1) error = 'invalid_name';
  else if (!(imported && pet.sex === null) && !oneOf(SEXES, pet.sex)) error = 'invalid_sex';
  else if (!(imported && !pet.birthDate) && !isDate(pet.birthDate, daysAgo(30 * 366))) error = 'invalid_birth_date';
  else if (!(imported && pet.size === null) && !oneOf(SIZES, pet.size)) error = 'invalid_size';
  else if (!(imported && pet.energy === null) && !oneOf(ENERGIES, pet.energy)) error = 'invalid_energy';
  else if (fee !== null && !(Number.isInteger(fee) && fee >= 0 && fee <= MAX_FEE_DOP)) error = 'invalid_fee';
  else if (fee !== null && cap === 0) error = 'fee_not_allowed'; // a private lister: no fee at all, not even 0
  else if (fee !== null && fee > cap && fee !== keptFee) error = 'fee_over_cap';
  else if (pet.inCareSince && !isDate(pet.inCareSince, pet.birthDate)) error = 'invalid_in_care_since';
  return { pet, error };
}

/** The texts the money check reads: never the fee, which has its own capped field. */
const textsOf = (pet: { name: string; story: string; needs: string[] }) => [pet.name, pet.story, pet.needs.join('\n')];

/** What a listing needs before adopters can see it; null when it's ready. */
export function publishProblem(shelterStatus: string, pet: { birthDate: string | null; story: string }, photos: number, imported = false) {
  // An animal imported from a post (feeds/) can be public while its shelter is unclaimed, and needs no story: its
  // post said what it said.
  if (shelterStatus !== 'verified' && !(imported && shelterStatus === 'unclaimed')) return 'shelter_not_verified';
  if (pet.birthDate && pet.birthDate > daysAgo(MIN_AGE_DAYS)) return 'too_young';
  if (!imported && pet.story.length < MIN_STORY) return 'story_required';
  if (photos < 1) return 'photo_required';
  return null;
}

/** The shelter, if this person is one of its members and it can take changes. */
async function writableShelter(c: C, shelterId: string) {
  const role = await roleIn(c, shelterId);
  if (!role) return { error: 'not_found' as const, status: 404 as const };
  const s = await c.env.DB.prepare('SELECT id, name, status, place_id, fee_cap_dop, kind FROM shelters WHERE id = ?')
    .bind(shelterId)
    .first<{ id: string; name: string; status: string; place_id: string; fee_cap_dop: number | null; kind: string }>();
  if (!s) return { error: 'not_found' as const, status: 404 as const };
  if (s.status === 'suspended') return { error: 'shelter_suspended' as const, status: 409 as const };
  return { shelter: s, role };
}

export const listings = new Hono<AppContext>();

listings.use('*', async (c, next) => {
  if (!c.get('user')) return c.json({ error: 'unauthenticated' }, 401);
  await next();
});

// The shelter's animals, every status, newest changes first.
listings.get('/shelters/:id/pets', async (c) => {
  const id = c.req.param('id');
  const role = await roleIn(c, id);
  if (!role) return c.json({ error: 'not_found' }, 404);
  const db = c.env.DB;
  const s = await db.prepare('SELECT id, name, status, place_id, fee_cap_dop, kind FROM shelters WHERE id = ?').bind(id).first<{ id: string; name: string; status: string; place_id: string; fee_cap_dop: number | null; kind: string }>();
  if (!s) return c.json({ error: 'not_found' }, 404);
  const { results } = await db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS}, d.updated_at, d.source_at, ${POST_SQL} AS post FROM pets d ${PET_JOINS} WHERE d.shelter_id = ? ORDER BY d.updated_at DESC LIMIT 500`,
    )
    .bind(id)
    .all<SummaryRow & { updated_at: string; source_at: string | null; post: string | null }>();
  return c.json({
    shelter: { id: s.id, name: s.name, status: s.status, place: placeById(s.place_id) ?? null, role, feeCapDop: feeCap(s), kind: s.kind },
    pets: results.map((r) => ({ ...summary(r), openRequests: r.open_requests, updatedAt: r.updated_at, imported: importedOf(r, r.post) })),
  });
});

// A new listing: a draft, or published at once (`publish: true`) when the shelter is verified.
listings.post('/shelters/:id/pets', async (c) => {
  const user = c.get('user')!;
  const w = await writableShelter(c, c.req.param('id'));
  if ('error' in w) return c.json({ error: w.error }, w.status);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const { pet, error } = readPet(body, feeCap(w.shelter));
  if (error) return c.json(error === 'fee_over_cap' ? { error, cap: feeCap(w.shelter) } : { error }, 400);
  const publish = body.publish === true;
  // A new listing has no photos yet (they're added to its id), so it always starts as a draft in practice.
  const problem = publish ? publishProblem(w.shelter.status, pet, 0) : null;
  if (problem) return c.json({ error: problem }, 409);

  // A private lister's limit counts the animals they have up now; a shelter's counts everything not adopted, as before.
  const counted = w.shelter.kind === 'private' ? "status NOT IN ('adopted', 'withdrawn')" : "status != 'adopted'";
  const count = await c.env.DB.prepare(`SELECT count(*) AS n FROM pets WHERE shelter_id = ? AND ${counted}`).bind(w.shelter.id).first<{ n: number }>();
  const limit = w.shelter.kind === 'private' ? MAX_PETS.private : ['verified', 'unclaimed'].includes(w.shelter.status) ? MAX_PETS.verified : MAX_PETS.other;
  if ((count?.n ?? 0) >= limit) return c.json({ error: 'too_many_pets', max: limit }, 409);

  const id = crypto.randomUUID();
  const now = nowIso();
  const status = publish ? 'available' : 'draft';
  await c.env.DB.prepare(
    `INSERT INTO pets (id, listed_by, shelter_id, place_id, species, name, sex, birth_date, birth_date_estimated, size, energy,
       good_with_kids, good_with_dogs, good_with_cats, vaccinated, sterilized, dewormed, story, needs, adoption_fee_dop, in_care_since,
       status, published_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id, user.id, w.shelter.id, w.shelter.place_id, pet.species, pet.name, pet.sex, pet.birthDate, pet.birthDateEstimated, pet.size, pet.energy,
      pet.kids, pet.dogs, pet.cats, pet.vaccinated, pet.sterilized, pet.dewormed, pet.story, JSON.stringify(pet.needs), pet.fee, pet.inCareSince,
      status, publish ? now : null, now, now,
    )
    .run();
  if (publish) forgetCatalogVersion();
  // Money language in a listing going live sends it to review (PAT-16).
  const words = publish ? newMoneyWords(textsOf(pet), null) : [];
  if (words.length && (await hold(c.env, id, 'dinero', words))) return c.json({ pet: { id, status: 'in_review' }, review: { reason: 'dinero', words } }, 201);
  return c.json({ pet: { id, status } }, 201);
});

type PetRow = {
  id: string; shelter_id: string | null; species: string; name: string; sex: string | null; birth_date: string | null; birth_date_estimated: number;
  size: string | null; energy: string | null; source_url: string | null; source_at: string | null; good_with_kids: number | null; good_with_dogs: number | null; good_with_cats: number | null;
  vaccinated: number; sterilized: number; dewormed: number; story: string; needs: string; adoption_fee_dop: number | null;
  in_care_since: string | null; status: string; published_at: string | null; open_requests: number; requests_paused: number; updated_at: string;
  review_reason: string | null; review_words: string | null; review_at: string | null;
};
const triOut = (v: number | null) => (v === null ? null : v === 1);

/** The latest post an animal was imported from, as the JSON the listing queries read it. */
const POST_SQL = `(SELECT json_object('state', f.state, 'reason', f.reason) FROM feed_posts f WHERE f.pet_id = d.id ORDER BY f.posted_at DESC LIMIT 1)`;
/** Where an imported animal came from, and why it's still a draft (null when it isn't one, or wasn't imported). */
const importedOf = (r: { source_url: string | null; source_at: string | null }, post: string | null) => {
  const p = post ? (JSON.parse(post) as { state: string; reason: string | null }) : null;
  return r.source_url ? { url: r.source_url, postedAt: r.source_at, reason: p?.state === 'review' ? p.reason : null } : null;
};

async function petForMember(c: C, petId: string) {
  const row = await c.env.DB.prepare('SELECT * FROM pets WHERE id = ?').bind(petId).first<PetRow>();
  if (!row?.shelter_id) return null;
  const role = await roleIn(c, row.shelter_id);
  return role ? { row, role } : null;
}

// One listing, everything the form needs.
listings.get('/pets/:id', async (c) => {
  const found = await petForMember(c, c.req.param('id'));
  if (!found) return c.json({ error: 'not_found' }, 404);
  const { row: r } = found;
  const post = await c.env.DB.prepare(`SELECT ${POST_SQL} AS post FROM pets d WHERE d.id = ?`).bind(r.id).first<{ post: string | null }>();
  const s = await c.env.DB.prepare('SELECT id, name, status, place_id, fee_cap_dop, kind FROM shelters WHERE id = ?')
    .bind(r.shelter_id)
    .first<{ id: string; name: string; status: string; place_id: string; fee_cap_dop: number | null; kind: string }>();
  const { results: photos } = await c.env.DB.prepare('SELECT id, r2_key, thumb_key, focus FROM pet_photos WHERE pet_id = ? ORDER BY position')
    .bind(r.id)
    .all<{ id: string; r2_key: string; thumb_key: string | null; focus: string }>();
  return c.json({
    shelter: { id: s!.id, name: s!.name, status: s!.status, place: placeById(s!.place_id) ?? null, role: found.role, feeCapDop: feeCap(s!), kind: s!.kind },
    pet: {
      id: r.id,
      species: r.species,
      name: r.name,
      sex: r.sex,
      birthDate: r.birth_date,
      birthDateEstimated: r.birth_date_estimated === 1,
      size: r.size,
      energy: r.energy,
      goodWith: { kids: triOut(r.good_with_kids), dogs: triOut(r.good_with_dogs), cats: triOut(r.good_with_cats) },
      health: { vaccinated: r.vaccinated === 1, sterilized: r.sterilized === 1, dewormed: r.dewormed === 1 },
      story: r.story,
      needs: JSON.parse(r.needs || '[]') as string[],
      adoptionFeeDop: r.adoption_fee_dop,
      inCareSince: r.in_care_since,
      status: r.status,
      requestsPaused: r.requests_paused === 1,
      openRequests: r.open_requests,
      updatedAt: r.updated_at,
      imported: importedOf(r, post?.post ?? null),
      photos: photos.map((p) => ({ id: p.id, url: photoUrl(p.r2_key), thumb: photoUrl(p.thumb_key), focus: p.focus })),
      // Why it's hidden while Patiamor reviews it.
      review: r.status === 'in_review' && r.review_reason ? { reason: r.review_reason, words: JSON.parse(r.review_words ?? '[]') as string[], at: r.review_at } : null,
    },
  });
});

// Save changes; `publish: true` also takes a draft live. A listing adopters can already see stays
// live, so it must keep meeting the publishing rules.
listings.put('/pets/:id', async (c) => {
  const found = await petForMember(c, c.req.param('id'));
  if (!found) return c.json({ error: 'not_found' }, 404);
  const w = await writableShelter(c, found.row.shelter_id!);
  if ('error' in w) return c.json({ error: w.error }, w.status);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  // A fee set before the cap (or before an admin lowered it) can stay as it is; changing it must fit.
  const imported = !!found.row.source_url;
  const { pet, error } = readPet(body, feeCap(w.shelter), found.row.adoption_fee_dop, imported);
  if (error) return c.json(error === 'fee_over_cap' ? { error, cap: feeCap(w.shelter) } : { error }, 400);

  const current = found.row.status;
  const status = current === 'draft' && body.publish === true ? 'available' : current;
  if (status !== 'draft' && status !== 'withdrawn') {
    const photos = await c.env.DB.prepare('SELECT count(*) AS n FROM pet_photos WHERE pet_id = ?').bind(found.row.id).first<{ n: number }>();
    const problem = publishProblem(w.shelter.status, pet, photos?.n ?? 0, imported);
    if (problem) return c.json({ error: problem }, 409);
  }
  const now = nowIso();
  await c.env.DB.prepare(
    `UPDATE pets SET species = ?, name = ?, sex = ?, birth_date = ?, birth_date_estimated = ?, size = ?, energy = ?,
       good_with_kids = ?, good_with_dogs = ?, good_with_cats = ?, vaccinated = ?, sterilized = ?, dewormed = ?,
       story = ?, needs = ?, adoption_fee_dop = ?, in_care_since = ?, status = ?, published_at = coalesce(published_at, ?), updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      pet.species, pet.name, pet.sex, pet.birthDate || null, pet.birthDateEstimated, pet.size, pet.energy,
      pet.kids, pet.dogs, pet.cats, pet.vaccinated, pet.sterilized, pet.dewormed,
      pet.story, JSON.stringify(pet.needs), pet.fee, pet.inCareSince, status, status === 'available' ? now : null, now, found.row.id,
    )
    .run();
  // Publishing an imported draft settles its place in the review queue (feeds/admin.ts).
  if (imported && current === 'draft' && status === 'available') await c.env.DB.prepare("UPDATE feed_posts SET state = 'published', caption = NULL WHERE pet_id = ? AND state = 'review'").bind(found.row.id).run();
  if (status !== 'draft') forgetCatalogVersion();
  // A live listing whose text now talks about money goes to review (PAT-16). Words an admin already let
  // through (review_words with no reason) don't count again.
  if (status === 'available' || status === 'reserved') {
    const words = newMoneyWords(textsOf(pet), found.row.review_reason ? null : found.row.review_words);
    if (words.length && (await hold(c.env, found.row.id, 'dinero', words))) return c.json({ pet: { id: found.row.id, status: 'in_review' }, review: { reason: 'dinero', words } });
  }
  return c.json({ pet: { id: found.row.id, status } });
});
