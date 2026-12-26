import { Hono } from 'hono';
import { nowIso } from '../auth/crypto';
import { hasEmailBudget, sendClaimDecisionEmail } from '../auth/email';
import { appOrigin } from '../auth/routes';
import { forgetCatalogVersion } from '../cache';
import { ACCOUNTS_SEEN, ACCOUNTS_WAIT } from '../donations';
import type { AppContext } from '../env';
import { photoUrl } from '../pets';
import { placeById } from '../places';
import { longText, text, uniqueSlug } from '../portal';
import { approveClaim, claimView, type ClaimRow } from './claims';
import { parseHandle } from './instagram';
import { FeedError } from './source';
import { checkFeed, dropPets, feedSource, readWaiting, stopReading } from './sync';

// The admin side of the feeds (docs/aggregator.md): the shelters' Instagram accounts and which of them are read, the
// drafts they leave for a person to look at, claims that need an admin to decide, and the bank accounts of shelters
// claimed with a code. Mounted inside admin.ts, so every route is admin-only.

export const feedAdmin = new Hono<AppContext>();

const log = (db: D1Database, adminId: string, action: string, type: string, id: string, note: string | null = null) =>
  db.prepare('INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), adminId, action, type, id, note);

const FEED_SQL = `SELECT f.shelter_id, s.name, s.slug, pl.name AS place, s.status AS shelter_status, f.handle, f.second_handle, f.status, f.note, f.message, f.wrote_at, f.declined_at, f.checked_at, f.last_error,
    (SELECT count(*) FROM pets d WHERE d.shelter_id = s.id AND d.source_url IS NOT NULL AND d.status IN ('available', 'reserved')) AS published,
    (SELECT count(*) FROM feed_posts p WHERE p.shelter_id = s.id AND p.state = 'review') AS review,
    (SELECT count(*) FROM feed_posts p WHERE p.shelter_id = s.id AND p.state = 'new') AS waiting
  FROM shelter_feeds f JOIN shelters s ON s.id = f.shelter_id JOIN places pl ON pl.id = s.place_id`;
type FeedRow = { shelter_id: string; name: string; slug: string; place: string; shelter_status: string; handle: string; second_handle: string | null; status: string; note: string | null; message: string | null; wrote_at: string | null; declined_at: string | null; checked_at: string | null; last_error: string | null; published: number; review: number; waiting: number };
const feedView = (r: FeedRow) => ({
  shelterId: r.shelter_id, name: r.name, slug: r.slug, handle: r.handle, secondHandle: r.second_handle, place: r.place, shelterStatus: r.shelter_status, status: r.status, note: r.note,
  message: r.message, wroteAt: r.wrote_at, declinedAt: r.declined_at, checkedAt: r.checked_at, lastError: r.last_error, published: r.published, review: r.review, waiting: r.waiting,
});
const feedFor = async (db: D1Database, shelterId: string) => {
  const r = await db.prepare(`${FEED_SQL} WHERE f.shelter_id = ?`).bind(shelterId).first<FeedRow>();
  return r ? feedView(r) : null;
};

feedAdmin.get('/feeds', async (c) => {
  const db = c.env.DB;
  const [{ results: feeds }, { results: review }, { results: waiting }, { results: held }] = await Promise.all([
    // Those being read by name; the rest as they were added, which is the order to write to them.
    db.prepare(`${FEED_SQL} WHERE f.status != 'removed' ORDER BY CASE f.status WHEN 'active' THEN s.name END, f.created_at, f.rowid LIMIT 300`).all<FeedRow>(),
    db
      .prepare(
        `SELECT p.id, p.reason, p.url, p.posted_at, p.caption, s.id AS shelter_id, s.name AS shelter, f.handle, d.id AS pet_id, d.name, d.species, d.sex, d.size, d.birth_date,
                ph.r2_key, ph.thumb_key, ph.focus
           FROM feed_posts p JOIN pets d ON d.id = p.pet_id JOIN shelters s ON s.id = p.shelter_id LEFT JOIN shelter_feeds f ON f.shelter_id = s.id
           LEFT JOIN pet_photos ph ON ph.pet_id = d.id AND ph.position = (SELECT min(position) FROM pet_photos WHERE pet_id = d.id)
          WHERE p.state = 'review' ORDER BY p.posted_at DESC LIMIT 100`,
      )
      .all<Record<string, string | null>>(),
    db
      .prepare(
        `SELECT c.id, c.about, c.phone, c.created_at, s.id AS shelter_id, s.name AS shelter, s.slug, f.handle, u.name, u.email
           FROM shelter_claims c JOIN shelters s ON s.id = c.shelter_id JOIN users u ON u.id = c.user_id LEFT JOIN shelter_feeds f ON f.shelter_id = s.id
          WHERE c.status = 'review' ORDER BY c.created_at LIMIT 100`,
      )
      .all<Record<string, string | null>>(),
    db
      .prepare(
        `SELECT s.id, s.name AS shelter, s.slug, f.handle, u.name, u.email, ${ACCOUNTS_SEEN} AS seen
           FROM shelters s JOIN shelter_claims c ON c.shelter_id = s.id AND c.status = 'approved' JOIN users u ON u.id = c.user_id LEFT JOIN shelter_feeds f ON f.shelter_id = s.id
          WHERE ${ACCOUNTS_WAIT} ORDER BY s.name LIMIT 100`,
      )
      .all<Record<string, string | null>>(),
  ]);
  return c.json({
    // Instagram can't be asked at all (no token in production), or turned our token down.
    problem: !feedSource(c.env) ? 'not_configured' : feeds.some((f) => f.status === 'active' && f.last_error === 'token') ? 'token' : null,
    feeds: feeds.map(feedView),
    review: review.map((r) => ({
      id: r.id,
      reason: r.reason,
      url: r.url,
      postedAt: r.posted_at,
      caption: r.caption,
      shelter: { id: r.shelter_id, name: r.shelter, handle: r.handle },
      pet: {
        id: r.pet_id, name: r.name, species: r.species, sex: r.sex, size: r.size, birthDate: r.birth_date,
        photo: { url: photoUrl(r.r2_key), thumb: photoUrl(r.thumb_key), focus: r.focus ?? '50% 40%' },
      },
    })),
    claims: waiting.map((r) => ({
      id: r.id,
      shelter: { id: r.shelter_id, name: r.shelter, slug: r.slug, handle: r.handle },
      who: { name: r.name, email: r.email, phone: r.phone },
      about: r.about,
      createdAt: r.created_at,
    })),
    accounts: held.map((r) => ({
      shelter: { id: r.id, name: r.shelter, slug: r.slug, handle: r.handle },
      who: { name: r.name, email: r.email },
      donation: JSON.parse(r.seen!),
      seen: r.seen,
    })),
  });
});

// Adds an account, for a new unclaimed shelter ({ handle, name, placeId }) or for one that's already here
// ({ handle, shelterId }). Its posts are read only if the shelter said yes: { permitted: true, note: who, how, when }.
feedAdmin.post('/feeds', async (c) => {
  const admin = c.get('user')!;
  const db = c.env.DB;
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const handle = parseHandle(b.handle);
  const name = text(b.name, 80);
  const place = typeof b.placeId === 'string' ? placeById(b.placeId) : null;
  const note = text(b.note, 500) || null;
  const permitted = b.permitted === true;
  const here = typeof b.shelterId === 'string' ? b.shelterId : null;
  if (!handle) return c.json({ error: 'invalid_handle' }, 400);
  if (here && !(await db.prepare("SELECT 1 FROM shelters WHERE id = ? AND kind = 'shelter'").bind(here).first())) return c.json({ error: 'not_found' }, 404);
  if (!here && !name) return c.json({ error: 'invalid_name' }, 400);
  if (!here && !place) return c.json({ error: 'invalid_place' }, 400);
  if (permitted && !note) return c.json({ error: 'note_required' }, 400);
  const taken = await db.prepare('SELECT status FROM shelter_feeds WHERE handle = ?1 OR second_handle = ?1 OR shelter_id = ?2').bind(handle, here ?? '').first<{ status: string }>();
  if (taken) return c.json({ error: taken.status === 'removed' ? 'removed_by_request' : 'already_added' }, 409);

  const id = here ?? crypto.randomUUID();
  await db.batch([
    ...(here ? [] : [db.prepare("INSERT INTO shelters (id, slug, name, place_id, status) VALUES (?, ?, ?, ?, 'unclaimed')").bind(id, await uniqueSlug(db, name), name, place!.id)]),
    db
      .prepare('INSERT INTO shelter_feeds (shelter_id, handle, status, note, added_by) VALUES (?, ?, ?, ?, ?)')
      .bind(id, handle, permitted ? 'active' : 'no_permission', note, permitted ? admin.id : null),
    log(db, admin.id, 'feed.add', 'shelter', id, handle),
  ]);
  forgetCatalogVersion();
  return c.json({ feed: await feedFor(db, id) }, 201);
});

// Starts reading an account once its shelter says yes (the note says who, how and when), stops reading it (to start
// again it takes a new yes), or changes the note. A removed one stays removed.
feedAdmin.put('/feeds/:shelterId', async (c) => {
  const admin = c.get('user')!;
  const id = c.req.param('shelterId');
  const db = c.env.DB;
  const feed = await db.prepare('SELECT status FROM shelter_feeds WHERE shelter_id = ?').bind(id).first<{ status: string }>();
  if (!feed) return c.json({ error: 'not_found' }, 404);
  const b = await c.req.json<{ status?: unknown; note?: unknown }>().catch(() => ({}) as { status?: unknown; note?: unknown });
  if (b.status !== undefined && b.status !== 'active' && b.status !== 'no_permission') return c.json({ error: 'invalid_status' }, 400);
  if (feed.status === 'removed') return c.json({ error: 'removed_by_request' }, 409);
  const note = b.note === undefined ? undefined : text(b.note, 500) || null;
  const saysYes = feed.status === 'no_permission' && b.status === 'active';
  if (saysYes && !note) return c.json({ error: 'note_required' }, 400);
  if (b.status === 'no_permission') await stopReading(c.env, id);
  await db.batch([
    db
      .prepare('UPDATE shelter_feeds SET status = coalesce(?, status), note = CASE WHEN ? THEN ? ELSE note END, added_by = CASE WHEN ? THEN ? ELSE added_by END WHERE shelter_id = ?')
      .bind(b.status ?? null, note === undefined ? 0 : 1, note ?? null, saysYes ? 1 : 0, admin.id, id),
    log(db, admin.id, saysYes ? 'feed.permission' : 'feed.update', 'shelter', id, saysYes ? note : `${b.status ?? ''}`),
  ]);
  return c.json({ feed: await feedFor(db, id) });
});

// Asking for that yes: `wrote` when an admin opens the shelter's chat with the message copied (false: it wasn't sent
// after all), `declined` when the shelter says no (false: that was a slip).
feedAdmin.post('/feeds/:shelterId/ask', async (c) => {
  const id = c.req.param('shelterId');
  const db = c.env.DB;
  const b = await c.req.json<{ wrote?: unknown; message?: unknown; declined?: unknown }>().catch(() => ({}) as { wrote?: unknown; message?: unknown; declined?: unknown });
  const when = (yes: boolean) => (yes ? nowIso() : null);
  const asking = "WHERE shelter_id = ? AND status = 'no_permission' RETURNING shelter_id";
  const change =
    typeof b.wrote === 'boolean'
      ? db.prepare(`UPDATE shelter_feeds SET wrote_at = ?, message = coalesce(?, message) ${asking}`).bind(when(b.wrote), longText(b.message, 1000) || null, id)
      : typeof b.declined === 'boolean'
        ? db.prepare(`UPDATE shelter_feeds SET declined_at = ? ${asking}`).bind(when(b.declined), id)
        : null;
  if (!change) return c.json({ error: 'invalid_request' }, 400);
  if (!(await change.all()).results.length) return c.json({ error: 'not_found' }, 404);
  await log(db, c.get('user')!.id, 'feed.ask', 'shelter', id, typeof b.wrote === 'boolean' ? `wrote: ${b.wrote}` : `declined: ${b.declined}`).run();
  return c.json({ feed: await feedFor(db, id) });
});

// Checks the account now, then reads one of its waiting posts.
feedAdmin.post('/feeds/:shelterId/check', async (c) => {
  const id = c.req.param('shelterId');
  const db = c.env.DB;
  const feed = await db.prepare('SELECT f.shelter_id, f.handle, f.second_handle, f.status, f.checked_at FROM shelter_feeds f JOIN shelters s ON s.id = f.shelter_id WHERE f.shelter_id = ?').bind(id).first<{ shelter_id: string; handle: string; second_handle: string | null; status: string; checked_at: string | null }>();
  if (!feed) return c.json({ error: 'not_found' }, 404);
  if (feed.status !== 'active') return c.json({ error: 'not_active' }, 409);
  const source = feedSource(c.env);
  if (!source) return c.json({ error: 'not_configured' }, 503);
  let found: number;
  try {
    found = await checkFeed(c.env, feed, source);
  } catch (err) {
    return err instanceof FeedError && err.kind === 'not_found' ? c.json({ error: 'account_not_found' }, 404) : c.json({ error: 'instagram_unavailable' }, 503);
  }
  await readWaiting(c.env, 1, undefined, id);
  forgetCatalogVersion();
  const waiting = await db.prepare("SELECT count(*) AS n FROM feed_posts WHERE shelter_id = ? AND state = 'new'").bind(id).first<{ n: number }>();
  return c.json({ found, waiting: waiting?.n ?? 0 });
});

// The shelter asked to be taken off: its animals, their photos and the kept captions are deleted at once, the page
// is hidden, and the account is never read again. Only for unclaimed shelters: a claimed one has its own switch.
feedAdmin.post('/feeds/:shelterId/remove', async (c) => {
  const id = c.req.param('shelterId');
  const adminUser = c.get('user')!;
  const db = c.env.DB;
  const feed = await db.prepare('SELECT 1 FROM shelter_feeds WHERE shelter_id = ?').bind(id).first();
  if (!feed) return c.json({ error: 'not_found' }, 404);
  const now = nowIso();
  // The gate: only a shelter that is still unclaimed goes, and from here it is hidden everywhere.
  const gate = await db
    .prepare("UPDATE shelters SET status = 'suspended', status_reason = 'Retirado a petición del refugio.', description = NULL, website = NULL, updated_at = ? WHERE id = ? AND status = 'unclaimed' RETURNING id")
    .bind(now, id)
    .all();
  if (!gate.results.length) return c.json({ error: 'claimed' }, 409);
  // The account and its posts first: without them, a check or a reading in progress can't add anything.
  await db.batch([
    db.prepare("UPDATE shelter_feeds SET status = 'removed' WHERE shelter_id = ?").bind(id),
    db.prepare('DELETE FROM feed_posts WHERE shelter_id = ?').bind(id),
  ]);
  let removed = 0;
  for (;;) {
    const { results } = await db.prepare('SELECT id FROM pets WHERE shelter_id = ? LIMIT 200').bind(id).all<{ id: string }>();
    if (!results.length) break;
    removed += await dropPets(c.env, results.map((r) => r.id));
  }
  await db.batch([
    db.prepare("UPDATE shelter_claims SET status = 'declined', decision_note = 'El refugio pidió salir de la app.', decided_at = ? WHERE shelter_id = ? AND status IN ('open', 'review')").bind(now, id),
    log(db, adminUser.id, 'feed.remove', 'shelter', id, `${removed} animals`),
  ]);
  forgetCatalogVersion();
  return c.json({ removed });
});

// Puts a draft the AI wasn't sure about in front of adopters.
feedAdmin.post('/posts/:id/publish', async (c) => {
  const db = c.env.DB;
  const post = await db
    .prepare("SELECT p.id, p.pet_id FROM feed_posts p JOIN shelters s ON s.id = p.shelter_id WHERE p.id = ? AND p.state = 'review' AND s.status IN ('unclaimed', 'verified')")
    .bind(c.req.param('id'))
    .first<{ id: string; pet_id: string }>();
  if (!post) return c.json({ error: 'not_found' }, 404);
  const photos = await db.prepare('SELECT count(*) AS n FROM pet_photos WHERE pet_id = ?').bind(post.pet_id).first<{ n: number }>();
  if (!photos?.n) return c.json({ error: 'photo_required' }, 409);
  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE pets SET status = 'available', published_at = coalesce(published_at, ?), updated_at = ? WHERE id = ? AND status = 'draft'").bind(now, now, post.pet_id),
    db.prepare("UPDATE feed_posts SET state = 'published', caption = NULL WHERE pet_id = ? AND state = 'review'").bind(post.pet_id),
    log(db, c.get('user')!.id, 'post.publish', 'pet', post.pet_id),
  ]);
  forgetCatalogVersion();
  return c.json({ pet: { id: post.pet_id, status: 'available' } });
});

// Deletes the draft and its photos: it wasn't an animal for adoption.
feedAdmin.post('/posts/:id/discard', async (c) => {
  const db = c.env.DB;
  const post = await db.prepare("SELECT pet_id FROM feed_posts WHERE id = ? AND state = 'review'").bind(c.req.param('id')).first<{ pet_id: string }>();
  if (!post) return c.json({ error: 'not_found' }, 404);
  await dropPets(c.env, [post.pet_id], 'discarded');
  await log(db, c.get('user')!.id, 'post.discard', 'pet', post.pet_id).run();
  return c.json({ discarded: true });
});

// A claim waiting for a person: approve (the shelter is theirs) or decline (with the reason they will read).
feedAdmin.post('/claims/:id', async (c) => {
  const adminUser = c.get('user')!;
  const db = c.env.DB;
  const b = await c.req.json<{ action?: string; note?: string }>().catch(() => ({}) as { action?: string; note?: string });
  if (b.action !== 'approve' && b.action !== 'decline') return c.json({ error: 'invalid_action' }, 400);
  const note = (b.note ?? '').trim().slice(0, 500) || null;
  if (b.action === 'decline' && !note) return c.json({ error: 'reason_required' }, 400);
  const claim = await db
    .prepare('SELECT c.id, c.shelter_id, c.user_id, c.code, c.status, c.decision_note, c.created_at, c.checks, c.checks_day, s.name AS shelter, u.email FROM shelter_claims c JOIN shelters s ON s.id = c.shelter_id JOIN users u ON u.id = c.user_id WHERE c.id = ?')
    .bind(c.req.param('id'))
    .first<ClaimRow & { shelter: string; email: string }>();
  if (!claim) return c.json({ error: 'not_found' }, 404);
  if (claim.status !== 'review') return c.json({ error: 'invalid_transition' }, 409);

  const decision = b.action === 'approve' ? 'approved' : 'declined';
  if (decision === 'approved') {
    if (!(await approveClaim(c.env, claim, adminUser.id, note))) return c.json({ error: 'already_claimed' }, 409);
  } else {
    await db.prepare("UPDATE shelter_claims SET status = 'declined', decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'review'").bind(adminUser.id, nowIso(), note, claim.id).run();
  }
  await log(db, adminUser.id, `claim.${b.action}`, 'claim', claim.id, note).run();
  if (await hasEmailBudget(db, 'claim_decision')) {
    await sendClaimDecisionEmail(c.env, claim.email, { shelter: claim.shelter, decision, note, portalUrl: `${appOrigin(c)}/refugio` }).catch((err) => console.error('claim decision email failed', err));
  }
  return c.json({ claim: claimView({ ...claim, status: decision, decision_note: note }) });
});

// An admin asked the shelter, somewhere other than the app, and these accounts (and the person who gave them) are its
// own: from here on they show, and changing them later needs nobody's OK, as with any verified shelter. `seen` is what
// the admin had on screen: accounts or a note changed since then have to be looked at first.
feedAdmin.post('/accounts/:shelterId/confirm', async (c) => {
  const id = c.req.param('shelterId');
  const db = c.env.DB;
  const b = await c.req.json<{ seen?: unknown }>().catch(() => ({}) as { seen?: unknown });
  const { results } = await db.prepare(`UPDATE shelters AS s SET donations_held = 0, updated_at = ? WHERE s.id = ? AND ${ACCOUNTS_WAIT} AND ${ACCOUNTS_SEEN} = ? RETURNING id`).bind(nowIso(), id, String(b.seen)).all();
  if (!results.length) return (await db.prepare(`SELECT 1 FROM shelters s WHERE s.id = ? AND ${ACCOUNTS_WAIT}`).bind(id).first()) ? c.json({ error: 'changed' }, 409) : c.json({ error: 'not_found' }, 404);
  await log(db, c.get('user')!.id, 'accounts.confirm', 'shelter', id).run();
  forgetCatalogVersion();
  return c.json({ confirmed: true });
});
