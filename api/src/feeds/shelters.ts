import { Hono, type Context } from 'hono';
import { cachedJson } from '../cache';
import { donationFor } from '../donations';
import type { AppContext } from '../env';
import { PET_JOINS, SUMMARY_COLUMNS, summary, VISIBLE, type SummaryRow } from '../pets';
import { roleIn } from '../portal';
import { stopReading } from './sync';

// Shelters as the public sees them (/refugios): the verified ones and those we made a page for (unclaimed,
// docs/aggregator.md), each with its animals. Read through the same edge cache and catalogue version as the pet
// list. An unclaimed shelter shows no phone, hours or donation accounts: nobody there has given any.

type C = Context<AppContext>;
type DB = D1Database;

type PlaceColumns = { place_id: string; place_name: string; municipality: string; province: string; lat: number; lng: number };
const PLACE_COLUMNS = 'p.id AS place_id, p.name AS place_name, p.municipality, p.province, p.lat, p.lng';
const placeOf = (r: PlaceColumns) => ({ id: r.place_id, name: r.place_name, municipality: r.municipality, province: r.province, lat: r.lat, lng: r.lng });

/** When a feed's (`f`) posts were last read, for the public: a check that failed read nothing. */
const LAST_READ = 'CASE WHEN f.last_error IS NULL THEN f.checked_at END AS checked_at';

/** The feed of a shelter as its members see it, or null when it has none. */
export async function feedOf(db: DB, shelterId: string) {
  const f = await db.prepare('SELECT handle, second_handle, status, checked_at FROM shelter_feeds WHERE shelter_id = ?').bind(shelterId).first<{ handle: string; second_handle: string | null; status: string; checked_at: string | null }>();
  return f ? { handle: f.handle, secondHandle: f.second_handle, status: f.status, checkedAt: f.checked_at } : null;
}

export const shelters = new Hono<AppContext>();

shelters.get('/', (c) =>
  cachedJson(c, '/shelters', async () => {
    const { results } = await c.env.DB.prepare(
      `SELECT s.id, s.slug, s.name, s.status, ${PLACE_COLUMNS}, f.handle, ${LAST_READ},
              (SELECT count(*) FROM pets d WHERE d.shelter_id = s.id AND d.status = 'available' AND (d.birth_date IS NULL OR d.birth_date <= date('now', '-56 days'))) AS animals
         FROM shelters s JOIN places p ON p.id = s.place_id LEFT JOIN shelter_feeds f ON f.shelter_id = s.id AND f.status != 'removed'
        WHERE s.kind = 'shelter' AND s.status IN ('verified', 'unclaimed') ORDER BY animals DESC, s.name LIMIT 500`,
    ).all<PlaceColumns & { id: string; slug: string; name: string; status: string; handle: string | null; checked_at: string | null; animals: number }>();
    return { body: { shelters: results.map((r) => ({ id: r.id, slug: r.slug, name: r.name, status: r.status, instagram: r.handle, place: placeOf(r), checkedAt: r.checked_at, animals: r.animals })) } };
  }),
);

async function page(db: DB, slug: string): Promise<{ body: unknown; status?: 404 }> {
  const s = await db
    .prepare(
      `SELECT s.id, s.slug, s.name, s.status, s.description, ${PLACE_COLUMNS}, s.website, s.visit_hours, s.phone, s.donation_note, f.handle, ${LAST_READ}
         FROM shelters s JOIN places p ON p.id = s.place_id LEFT JOIN shelter_feeds f ON f.shelter_id = s.id AND f.status != 'removed'
        WHERE s.slug = ? AND s.kind = 'shelter' AND s.status IN ('verified', 'unclaimed')`,
    )
    .bind(slug)
    .first<PlaceColumns & { id: string; slug: string; name: string; status: string; description: string | null; website: string | null; visit_hours: string | null; phone: string | null; donation_note: string | null; handle: string | null; checked_at: string | null }>();
  if (!s) return { body: { error: 'not_found' }, status: 404 };
  const claimed = s.status === 'verified';
  const [{ results }, donation] = await Promise.all([
    db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM pets d ${PET_JOINS} WHERE d.shelter_id = ? AND ${VISIBLE} ORDER BY d.updated_at DESC LIMIT 300`).bind(s.id).all<SummaryRow>(),
    claimed ? donationFor(db, s.id, s.donation_note) : Promise.resolve(null),
  ]);
  return {
    body: {
      shelter: {
        id: s.id, slug: s.slug, name: s.name, status: s.status, instagram: s.handle, description: s.description, place: placeOf(s), website: s.website,
        visitHours: claimed ? s.visit_hours : null, phone: claimed ? s.phone : null, donation, checkedAt: s.checked_at,
      },
      pets: results.map(summary),
    },
  };
}

shelters.get('/:slug', (c) => {
  const slug = c.req.param('slug');
  return cachedJson(c, `/shelter/${encodeURIComponent(slug)}`, () => page(c.env.DB, slug));
});

/** The same page (and the same cached copy), read by the link preview in share.ts. */
export async function cachedShelter(c: C, slug: string) {
  const res = await cachedJson(c, `/shelter/${encodeURIComponent(slug)}`, () => page(c.env.DB, slug));
  return res.json<{ shelter?: { name: string; instagram: string | null }; pets?: { photo: { url: string | null; thumb: string | null } }[]; error?: string }>();
}

// The owner's switch for reading their shelter's Instagram. On is the shelter's own yes; off takes it back, so no admin
// can turn it on again without a new one. What is published stays, and the rest is forgotten.
export const feedPortal = new Hono<AppContext>();

feedPortal.put('/shelters/:id/feed', async (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'unauthenticated' }, 401);
  const db = c.env.DB;
  const id = c.req.param('id');
  if ((await roleIn(c, id)) !== 'owner') return c.json({ error: 'not_found' }, 404);
  const feed = await feedOf(db, id);
  if (!feed) return c.json({ error: 'not_found' }, 404);
  const b = await c.req.json<{ active?: unknown }>().catch(() => ({}) as { active?: unknown });
  if (typeof b.active !== 'boolean') return c.json({ error: 'invalid_request' }, 400);
  if (feed.status === 'removed') return c.json({ error: 'removed' }, 409);
  if (b.active) await db.prepare("UPDATE shelter_feeds SET status = 'active', added_by = coalesce(added_by, ?) WHERE shelter_id = ?").bind(user.id, id).run();
  else await stopReading(c.env, id);
  return c.json({ feed: await feedOf(db, id) });
});
