import { Hono } from 'hono';
import { isoIn, nowIso } from './auth/crypto';
import { hasEmailBudget, sendBulkDecisionEmail, sendOwnerDecisionEmail, sendPauseClearedEmail, sendShelterDecisionEmail, type BulkDecision, type ShelterDecision } from './auth/email';
import { appOrigin } from './auth/routes';
import { isEmail, normalizeEmail, userForEmail } from './auth/users';
import type { BulkRow } from './bulk';
import { forgetCatalogVersion } from './cache';
import { runDigest } from './digest';
import { ACCOUNTS_WAIT } from './donations';
import type { AppContext } from './env';
import { placeById } from './places';
import { loadKnown, lookAlikes } from './owners';
import { BRAND } from '../../web/src/brand';
import { DEFAULT_FEE_CAP_DOP, MAX_FEE_DOP } from './listings';
import { endReview, tellOwners } from './moderation';
import { photoUrl } from './pets';
import { insertPrivateLister, insertShelter, instagramTaken, MAX_OWNED, readApplication, readItsInstagram } from './portal';
import { feedAdmin } from './feeds/admin';
import { OPEN_STATUSES, PAUSED_SQL, requestsRestricted, WITHDRAW_WINDOW_DAYS } from './requests';

// Admin tools: the console's queues (PAT-13, PAT-14) and verifying adopters (PAT-2). Every decision is
// written to admin_actions.

const STATUSES = ['pending', 'verified', 'rejected', 'suspended', 'unclaimed'] as const;
/** Which decision is allowed from which status. */
const DECISIONS: Record<string, { to: ShelterDecision; from: readonly string[]; needsReason: boolean }> = {
  verify: { to: 'verified', from: ['pending', 'rejected', 'suspended'], needsReason: false },
  reject: { to: 'rejected', from: ['pending'], needsReason: true },
  suspend: { to: 'suspended', from: ['verified'], needsReason: true },
};

export const admin = new Hono<AppContext>();

admin.use('*', async (c, next) => {
  // Not found, not forbidden: the admin area doesn't announce itself.
  if (!c.get('user')?.is_admin) return c.json({ error: 'not_found' }, 404);
  await next();
});
admin.route('/', feedAdmin);

// What is waiting for an answer, for the console's front page and the counts on its tabs: one request, not
// one per queue.
admin.get('/summary', async (c) => {
  const db = c.env.DB;
  const [shelters, owners, bulk, paused, reported, feeds] = await db.batch<{ n: number }>([
    // Shelters to verify, and suspended ones asking for a review: both are answered in the same queue.
    db.prepare("SELECT (SELECT count(*) FROM shelters WHERE status = 'pending') + (SELECT count(*) FROM shelter_reviews WHERE status = 'pending') AS n"),
    db.prepare("SELECT count(*) AS n FROM shelter_owner_requests WHERE status = 'pending'"),
    db.prepare("SELECT count(*) AS n FROM bulk_requests WHERE status = 'pending'"),
    db.prepare(`SELECT count(*) AS n FROM (${PAUSED_SQL})`),
    db.prepare(`SELECT count(*) AS n FROM pets WHERE ${underReview()}`),
    // Imported animals waiting for a person (feeds/), claims waiting for an admin, and bank accounts to confirm.
    db.prepare(`SELECT (SELECT count(*) FROM feed_posts WHERE state = 'review') + (SELECT count(*) FROM shelter_claims WHERE status = 'review') + (SELECT count(*) FROM shelters s WHERE ${ACCOUNTS_WAIT}) AS n`),
  ]);
  return c.json({ shelters: shelters.results[0].n, owners: owners.results[0].n, bulk: bulk.results[0].n, paused: paused.results[0].n, reports: reported.results[0].n, feeds: feeds.results[0].n });
});

admin.get('/shelters', async (c) => {
  const status = STATUSES.includes(c.req.query('status') as never) ? c.req.query('status')! : 'pending';
  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s.name, s.slug, s.description, s.place_id, s.phone, s.email, s.website, s.visit_hours, s.status, s.status_reason, s.created_at, s.fee_cap_dop, s.kind,
            v.id AS review_id, v.message AS review_message, v.created_at AS review_at,
            a.contact_name, a.contact_phone, a.rnc, a.address, a.instagram, a.social, a.history, a.reference_name, a.reference_contact, a.reference_kind, a.more_references, a.submitted_at,
            (SELECT group_concat(u.email, ', ') FROM shelter_members m JOIN users u ON u.id = m.user_id WHERE m.shelter_id = s.id AND m.role = 'owner') AS owners
       FROM shelters s LEFT JOIN shelter_applications a ON a.shelter_id = s.id
       LEFT JOIN shelter_reviews v ON v.shelter_id = s.id AND v.status = 'pending'
      WHERE s.status = ? ORDER BY v.created_at IS NULL, coalesce(v.created_at, a.submitted_at, s.created_at)`,
  )
    .bind(status)
    .all<Record<string, string | null>>();
  const reviews = await c.env.DB.prepare("SELECT count(*) AS n FROM shelter_reviews WHERE status = 'pending'").first<{ n: number }>();
  return c.json({
    // How many suspended shelters ask for a review, for a pointer from the other tabs.
    pendingReviews: reviews?.n ?? 0,
    shelters: results.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      kind: r.kind as 'shelter' | 'private',
      feeCapDop: r.fee_cap_dop === null ? DEFAULT_FEE_CAP_DOP : Number(r.fee_cap_dop),
      feeCapRaised: r.fee_cap_dop !== null,
      review: r.review_id ? { id: r.review_id, message: r.review_message, createdAt: r.review_at } : null,
      description: r.description,
      place: placeById(r.place_id!) ?? null,
      publicPhone: r.phone,
      email: r.email,
      website: r.website,
      visitHours: r.visit_hours,
      status: r.status,
      statusReason: r.status_reason,
      owners: r.owners,
      application: r.contact_name
        ? {
            contactName: r.contact_name,
            contactPhone: r.contact_phone,
            rnc: r.rnc,
            address: r.address,
            instagram: r.instagram,
            social: JSON.parse(r.social ?? '[]') as string[],
            history: r.history,
            references: [{ name: r.reference_name, contact: r.reference_contact, kind: r.reference_kind }, ...(JSON.parse(r.more_references ?? '[]') as object[])],
            submittedAt: r.submitted_at,
          }
        : null,
    })),
  });
});

admin.post('/shelters/:id/decision', async (c) => {
  const id = c.req.param('id');
  const adminUser = c.get('user')!;
  const b = await c.req.json<{ action?: string; reason?: string }>().catch(() => ({}) as { action?: string; reason?: string });
  const rule = b.action ? DECISIONS[b.action] : undefined;
  if (!rule) return c.json({ error: 'invalid_action' }, 400);
  const reason = (b.reason ?? '').trim().slice(0, 500) || null;
  if (rule.needsReason && !reason) return c.json({ error: 'reason_required' }, 400);

  const db = c.env.DB;
  const s = await db.prepare('SELECT name, status FROM shelters WHERE id = ?').bind(id).first<{ name: string; status: string }>();
  if (!s) return c.json({ error: 'not_found' }, 404);
  if (!rule.from.includes(s.status)) return c.json({ error: 'invalid_transition' }, 409);
  // A shelter that asked to leave (feeds/) isn't verified again from here: its animals are gone and it has no owner.
  if (rule.to === 'verified' && (await db.prepare("SELECT 1 FROM shelter_feeds WHERE shelter_id = ? AND status = 'removed'").bind(id).first())) return c.json({ error: 'removed_by_request' }, 409);

  const now = nowIso();
  await db.batch([
    db
      .prepare("UPDATE shelters SET status = ?, status_reason = ?, verified_at = CASE WHEN ? = 'verified' THEN coalesce(verified_at, ?) ELSE verified_at END, updated_at = ? WHERE id = ?")
      .bind(rule.to, rule.to === 'verified' ? null : reason, rule.to, now, now, id),
    db.prepare('UPDATE shelter_applications SET reviewed_at = ?, reviewed_by = ? WHERE shelter_id = ?').bind(now, adminUser.id, id),
    db
      .prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, ?, 'shelter', ?, ?)")
      .bind(crypto.randomUUID(), adminUser.id, `shelter.${b.action}`, id, reason),
    // Lifting a suspension answers the owner's review request, if there was one.
    db
      .prepare("UPDATE shelter_reviews SET status = 'lifted', decided_by = ?, decided_at = ? WHERE shelter_id = ? AND status = 'pending' AND ? = 'verified'")
      .bind(adminUser.id, now, id, rule.to),
    ...(rule.to === 'verified' ? [readItsInstagram(db, id)] : []),
  ]);
  const reads = rule.to === 'verified' && !!(await db.prepare("SELECT 1 FROM shelter_feeds WHERE shelter_id = ? AND status = 'active'").bind(id).first());

  forgetCatalogVersion(); // the shelter's pets appear or disappear at once here

  // Tell the owners, within the day's email budget.
  const { results: owners } = await db.prepare("SELECT u.email FROM shelter_members m JOIN users u ON u.id = m.user_id WHERE m.shelter_id = ? AND m.role = 'owner'").bind(id).all<{ email: string }>();
  for (const o of owners) {
    if (!(await hasEmailBudget(db, 'shelter_decision'))) break;
    await sendShelterDecisionEmail(c.env, o.email, { shelter: s.name, decision: rule.to, reason, reads, portalUrl: `${appOrigin(c)}/refugio` }).catch((err) =>
      console.error('shelter decision email failed', err),
    );
  }
  return c.json({ shelter: { id, status: rule.to } });
});

// Keep a suspension after reading the owner's review request: { note } is the reason they read.
admin.post('/shelters/:id/review/keep', async (c) => {
  const id = c.req.param('id');
  const adminUser = c.get('user')!;
  const b = await c.req.json<{ note?: string }>().catch(() => ({}) as { note?: string });
  const note = (b.note ?? '').trim().slice(0, 500);
  if (!note) return c.json({ error: 'reason_required' }, 400);
  const db = c.env.DB;
  const s = await db.prepare('SELECT name FROM shelters WHERE id = ?').bind(id).first<{ name: string }>();
  if (!s) return c.json({ error: 'not_found' }, 404);
  const now = nowIso();
  const [kept] = await db.batch([
    db.prepare("UPDATE shelter_reviews SET status = 'kept', decision_note = ?, decided_by = ?, decided_at = ? WHERE shelter_id = ? AND status = 'pending' RETURNING id").bind(note, adminUser.id, now, id),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, 'shelter.review_kept', 'shelter', ?, ?)").bind(crypto.randomUUID(), adminUser.id, id, note),
  ]);
  if (!kept.results.length) return c.json({ error: 'no_pending_review' }, 409);
  const { results: owners } = await db.prepare("SELECT u.email FROM shelter_members m JOIN users u ON u.id = m.user_id WHERE m.shelter_id = ? AND m.role = 'owner'").bind(id).all<{ email: string }>();
  for (const o of owners) {
    if (!(await hasEmailBudget(db, 'shelter_decision'))) break;
    await sendShelterDecisionEmail(c.env, o.email, { shelter: s.name, decision: 'kept', reason: note, portalUrl: `${appOrigin(c)}/refugio` }).catch((err) => console.error('review kept email failed', err));
  }
  return c.json({ review: { status: 'kept' } });
});

// The most a shelter may ask as an adoption fee: { capDop } (null goes back to the default). Raised when a
// shelter explains a higher one, e.g. surgery it paid for.
admin.post('/shelters/:id/fee-cap', async (c) => {
  const id = c.req.param('id');
  const b = await c.req.json<{ capDop?: unknown }>().catch(() => ({}) as { capDop?: unknown });
  const cap = b.capDop === null || b.capDop === undefined ? null : Number(b.capDop);
  if (cap !== null && !(Number.isInteger(cap) && cap >= 0 && cap <= MAX_FEE_DOP)) return c.json({ error: 'invalid_fee', max: MAX_FEE_DOP }, 400);
  const db = c.env.DB;
  const s = await db.prepare('SELECT 1 FROM shelters WHERE id = ?').bind(id).first();
  if (!s) return c.json({ error: 'not_found' }, 404);
  const stored = cap === DEFAULT_FEE_CAP_DOP ? null : cap;
  await db.batch([
    db.prepare('UPDATE shelters SET fee_cap_dop = ? WHERE id = ?').bind(stored, id),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, 'shelter.fee_cap', 'shelter', ?, ?)").bind(crypto.randomUUID(), c.get('user')!.id, id, String(cap ?? DEFAULT_FEE_CAP_DOP)),
  ]);
  return c.json({ shelter: { id, feeCapDop: stored ?? DEFAULT_FEE_CAP_DOP } });
});

// ---------- Adopters whose new requests are paused ----------

// Who is paused now (withdrew three requests within 90 days, since any clearing), with what they withdrew
// and why, to judge whether to lift it.
admin.get('/paused', async (c) => {
  const db = c.env.DB;
  const { results } = await db.prepare(`${PAUSED_SQL} ORDER BY last DESC LIMIT 100`).all<{ id: string; name: string | null; email: string; phone: string | null; withdrawals: number; last: string }>();
  const ids = JSON.stringify(results.map((r) => r.id));
  const [{ results: withdrawn }, { results: history }] = await Promise.all([
    db
      .prepare(
        `SELECT r.user_id, r.closed_reason, r.updated_at, d.name AS pet, s.name AS shelter
           FROM adoption_requests r JOIN users u ON u.id = r.user_id JOIN pets d ON d.id = r.pet_id LEFT JOIN shelters s ON s.id = d.shelter_id
          WHERE r.user_id IN (SELECT value FROM json_each(?)) AND r.status = 'withdrawn'
            AND r.updated_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${WITHDRAW_WINDOW_DAYS} days')
            AND (u.requests_cleared_at IS NULL OR r.updated_at > u.requests_cleared_at)
          ORDER BY r.updated_at DESC`,
      )
      .bind(ids)
      .all<{ user_id: string; closed_reason: string | null; updated_at: string; pet: string; shelter: string | null }>(),
    db
      .prepare(`SELECT user_id, sum(status IN ${OPEN_STATUSES}) AS open, sum(status = 'adopted') AS adopted FROM adoption_requests WHERE user_id IN (SELECT value FROM json_each(?)) GROUP BY user_id`)
      .bind(ids)
      .all<{ user_id: string; open: number; adopted: number }>(),
  ]);
  return c.json({
    paused: results.map((r) => ({
      id: r.id,
      who: { name: r.name, email: r.email, phone: r.phone },
      since: r.last,
      withdrawals: withdrawn.filter((w) => w.user_id === r.id).map((w) => ({ pet: w.pet, shelter: w.shelter, reason: w.closed_reason, at: w.updated_at })),
      open: history.find((h) => h.user_id === r.id)?.open ?? 0,
      adopted: history.find((h) => h.user_id === r.id)?.adopted ?? 0,
    })),
  });
});

// Lift the pause: withdrawals before now stop counting, so new requests work again. They'd be paused again
// by three more withdrawals. The person is emailed.
admin.post('/paused/:userId/clear', async (c) => {
  const userId = c.req.param('userId');
  const adminUser = c.get('user')!;
  const b = await c.req.json<{ note?: string }>().catch(() => ({}) as { note?: string });
  const note = (b.note ?? '').trim().slice(0, 500) || null;
  const db = c.env.DB;
  const user = await db.prepare('SELECT email FROM users WHERE id = ?').bind(userId).first<{ email: string }>();
  if (!user) return c.json({ error: 'not_found' }, 404);
  if (!(await requestsRestricted(db, userId))) return c.json({ error: 'not_paused' }, 409);

  await db.batch([
    db.prepare('UPDATE users SET requests_cleared_at = ? WHERE id = ?').bind(nowIso(), userId),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, 'pause.clear', 'user', ?, ?)").bind(crypto.randomUUID(), adminUser.id, userId, note),
  ]);
  if (await hasEmailBudget(db, 'pause_cleared')) {
    await sendPauseClearedEmail(c.env, user.email, { note, exploreUrl: appOrigin(c) }).catch((err) => console.error('pause cleared email failed', err));
  }
  return c.json({ cleared: { id: userId } });
});

// ---------- Listings under review: reports (PAT-15) and money language (PAT-16) ----------

/** Hidden pending review, or reported by someone and not yet looked at. */
const underReview = (pets = 'pets') => `(${pets}.status = 'in_review' OR ${pets}.id IN (SELECT pet_id FROM reports WHERE resolved_at IS NULL))`;

type ReviewPetRow = {
  id: string; name: string; species: string; status: string; review_reason: string | null; review_words: string | null; review_at: string | null;
  open_requests: number; shelter_id: string | null; shelter_name: string | null; thumb: string | null; cover: string | null; focus: string | null;
  story: string; needs: string;
};

// What to look at: hidden listings first (oldest first), then those with fewer reports.
admin.get('/reports', async (c) => {
  const db = c.env.DB;
  const { results: pets } = await db
    .prepare(
      `SELECT d.id, d.name, d.species, d.status, d.review_reason, d.review_words, d.review_at, d.open_requests, d.shelter_id, s.name AS shelter_name, d.story, d.needs,
              ph.thumb_key AS thumb, ph.r2_key AS cover, ph.focus
         FROM pets d LEFT JOIN shelters s ON s.id = d.shelter_id
         LEFT JOIN pet_photos ph ON ph.pet_id = d.id AND ph.position = (SELECT min(position) FROM pet_photos WHERE pet_id = d.id)
        WHERE ${underReview('d')}
        ORDER BY d.status = 'in_review' DESC, coalesce(d.review_at, d.updated_at) LIMIT 100`,
    )
    .all<ReviewPetRow>();
  const { results: reps } = await db
    .prepare(
      `SELECT r.pet_id, r.reason, r.details, r.created_at, u.email FROM reports r LEFT JOIN users u ON u.id = r.reported_by
        WHERE r.resolved_at IS NULL AND r.pet_id IN (SELECT value FROM json_each(?)) ORDER BY r.created_at`,
    )
    .bind(JSON.stringify(pets.map((p) => p.id)))
    .all<{ pet_id: string; reason: string; details: string | null; created_at: string; email: string | null }>();
  return c.json({
    pets: pets.map((p) => ({
      id: p.id,
      name: p.name,
      species: p.species,
      status: p.status,
      openRequests: p.open_requests,
      // The text, to judge what the money check found (a hidden listing's public page doesn't open).
      story: p.story,
      needs: JSON.parse(p.needs || '[]') as string[],
      shelter: p.shelter_id ? { id: p.shelter_id, name: p.shelter_name } : null,
      photo: { url: photoUrl(p.cover), thumb: photoUrl(p.thumb), focus: p.focus ?? '50% 40%' },
      review: p.status === 'in_review' && p.review_reason ? { reason: p.review_reason, words: JSON.parse(p.review_words ?? '[]') as string[], at: p.review_at } : null,
      reports: reps.filter((r) => r.pet_id === p.id).map((r) => ({ reason: r.reason, details: r.details, at: r.created_at, by: r.email })),
    })),
  });
});

// Nothing wrong: back to what it was, and its reports are closed. { note? } stays in the log.
admin.post('/pets/:id/restore', async (c) => {
  const b = await c.req.json<{ note?: string }>().catch(() => ({}) as { note?: string });
  const done = await endReview(c.env, c.req.param('id'), c.get('user')!.id, { restore: true, note: (b.note ?? '').trim().slice(0, 500) || null });
  return done ? c.json({ restored: true }) : c.json({ error: 'not_found' }, 404);
});

// It breaks the rules: withdrawn ("Retirado por Patiamor"), its open requests closed, the shelter emailed
// with { note }, which is required.
admin.post('/pets/:id/takedown', async (c) => {
  const b = await c.req.json<{ note?: string }>().catch(() => ({}) as { note?: string });
  const note = (b.note ?? '').trim().slice(0, 500);
  if (!note) return c.json({ error: 'reason_required' }, 400);
  const id = c.req.param('id');
  const done = await endReview(c.env, id, c.get('user')!.id, { restore: false, note });
  if (!done) return c.json({ error: 'not_found' }, 404);
  await tellOwners(c.env, appOrigin(c), id, { kind: 'down', note });
  return c.json({ closed: done.closed });
});

// ---------- Verified adopters (PAT-2) ----------

type AdopterRow = {
  id: string; name: string | null; email: string; phone: string | null; created_at: string;
  adopter_verified_at: string | null; adopter_verified_note: string | null; verified_by: string | null;
};
const ADOPTER_SQL = `SELECT u.id, u.name, u.email, u.phone, u.created_at, u.adopter_verified_at, u.adopter_verified_note,
    coalesce(v.name, v.email) AS verified_by
  FROM users u LEFT JOIN users v ON v.id = u.adopter_verified_by`;

/** People as the admin sees them: who they are, the badge if they have it, and their requests so far. */
async function adopterViews(db: D1Database, rows: AdopterRow[]) {
  const ids = JSON.stringify(rows.map((r) => r.id));
  const { results: history } = await db
    .prepare(
      `SELECT user_id, sum(status IN ${OPEN_STATUSES}) AS open, sum(status = 'adopted') AS adopted, sum(status = 'withdrawn' AND updated_at > ?) AS withdrawn
         FROM adoption_requests WHERE user_id IN (SELECT value FROM json_each(?)) GROUP BY user_id`,
    )
    .bind(isoIn(-WITHDRAW_WINDOW_DAYS * 24 * 60 * 60 * 1000), ids)
    .all<{ user_id: string; open: number; adopted: number; withdrawn: number }>();
  return rows.map((r) => {
    const h = history.find((x) => x.user_id === r.id);
    return {
      id: r.id,
      who: { name: r.name, email: r.email, phone: r.phone },
      since: r.created_at,
      verified: r.adopter_verified_at ? { at: r.adopter_verified_at, by: r.verified_by, note: r.adopter_verified_note } : null,
      requests: { open: h?.open ?? 0, adopted: h?.adopted ?? 0, withdrawn90: h?.withdrawn ?? 0 },
    };
  });
}

// Everyone with the badge, most recent first, to look over or take one back.
admin.get('/adopters', async (c) => {
  const db = c.env.DB;
  const { results } = await db.prepare(`${ADOPTER_SQL} WHERE u.adopter_verified_at IS NOT NULL ORDER BY u.adopter_verified_at DESC LIMIT 200`).all<AdopterRow>();
  return c.json({ adopters: await adopterViews(db, results) });
});

// One person by their account email (exactly), to verify them. Nobody is created: they need an account to
// ask for an animal anyway.
admin.get('/adopters/lookup', async (c) => {
  const email = normalizeEmail(c.req.query('email') ?? '');
  if (!isEmail(email)) return c.json({ error: 'invalid_email' }, 400);
  const db = c.env.DB;
  const row = await db.prepare(`${ADOPTER_SQL} WHERE u.email = ?`).bind(email).first<AdopterRow>();
  return c.json({ adopter: row ? (await adopterViews(db, [row]))[0] : null });
});

// Give the badge, saying how you know them (admins read it; shelters only see the badge).
admin.post('/adopters/:id/verify', async (c) => {
  const id = c.req.param('id');
  const adminUser = c.get('user')!;
  const b = await c.req.json<{ note?: string }>().catch(() => ({}) as { note?: string });
  const note = (b.note ?? '').trim().slice(0, 500);
  if (!note) return c.json({ error: 'reason_required' }, 400);
  const db = c.env.DB;
  const user = await db.prepare('SELECT adopter_verified_at FROM users WHERE id = ?').bind(id).first<{ adopter_verified_at: string | null }>();
  if (!user) return c.json({ error: 'not_found' }, 404);
  if (user.adopter_verified_at) return c.json({ error: 'already_verified' }, 409);
  await db.batch([
    db.prepare('UPDATE users SET adopter_verified_at = ?, adopter_verified_by = ?, adopter_verified_note = ? WHERE id = ?').bind(nowIso(), adminUser.id, note, id),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, 'adopter.verify', 'user', ?, ?)").bind(crypto.randomUUID(), adminUser.id, id, note),
  ]);
  return c.json({ adopter: { id, verified: true } });
});

// Take the badge back (the reason, if any, stays in admin_actions).
admin.post('/adopters/:id/unverify', async (c) => {
  const id = c.req.param('id');
  const adminUser = c.get('user')!;
  const b = await c.req.json<{ note?: string }>().catch(() => ({}) as { note?: string });
  const note = (b.note ?? '').trim().slice(0, 500) || null;
  const db = c.env.DB;
  const user = await db.prepare('SELECT adopter_verified_at FROM users WHERE id = ?').bind(id).first<{ adopter_verified_at: string | null }>();
  if (!user) return c.json({ error: 'not_found' }, 404);
  if (!user.adopter_verified_at) return c.json({ error: 'not_verified' }, 409);
  await db.batch([
    db.prepare('UPDATE users SET adopter_verified_at = NULL, adopter_verified_by = NULL, adopter_verified_note = NULL WHERE id = ?').bind(id),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, 'adopter.unverify', 'user', ?, ?)").bind(crypto.randomUUID(), adminUser.id, id, note),
  ]);
  return c.json({ adopter: { id, verified: false } });
});

// ---------- Requests to be a shelter owner ----------

type OwnerQueueRow = {
  id: string; user_id: string; shelter_name: string; zone: string; phone: string; link: string | null; about: string; status: string;
  decision_note: string | null; created_at: string; decided_at: string | null; name: string | null; email: string; kind: string; place_id: string | null;
};

// The queue, each with the shelters and other requests it might duplicate (same or overlapping name, same
// phone) so an admin can spot a repeat before approving.
admin.get('/owners', async (c) => {
  const status = BULK_STATUSES.includes(c.req.query('status') as never) ? c.req.query('status')! : 'pending';
  const db = c.env.DB;
  const { results } = await db
    .prepare(
      `SELECT r.id, r.user_id, r.shelter_name, r.zone, r.phone, r.link, r.about, r.status, r.decision_note, r.created_at, r.decided_at, r.kind, r.place_id, u.name, u.email
         FROM shelter_owner_requests r JOIN users u ON u.id = r.user_id WHERE r.status = ?
        ORDER BY r.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`,
    )
    .bind(status)
    .all<OwnerQueueRow>();
  const known = await loadKnown(db);
  return c.json({
    requests: results.map((r) => ({
      id: r.id,
      kind: r.kind as 'shelter' | 'private',
      place: r.place_id ? (placeById(r.place_id) ?? null) : null,
      status: r.status,
      shelterName: r.shelter_name,
      zone: r.zone,
      link: r.link,
      about: r.about,
      createdAt: r.created_at,
      decidedAt: r.decided_at,
      note: r.decision_note,
      who: { name: r.name, email: r.email, phone: r.phone },
      lookAlikes: lookAlikes(known, { id: r.id, shelterName: r.shelter_name, phone: r.phone, kind: r.kind }),
    })),
  });
});

// Approve (they can then register the shelter themselves) or decline (with the reason they will read).
admin.post('/owners/:id/decision', async (c) => {
  const id = c.req.param('id');
  const adminUser = c.get('user')!;
  const b = await c.req.json<{ action?: string; note?: string }>().catch(() => ({}) as { action?: string; note?: string });
  const decision: BulkDecision | null = b.action === 'approve' ? 'approved' : b.action === 'decline' ? 'declined' : null;
  if (!decision) return c.json({ error: 'invalid_action' }, 400);
  const note = (b.note ?? '').trim().slice(0, 500) || null;
  if (decision === 'declined' && !note) return c.json({ error: 'reason_required' }, 400);

  const db = c.env.DB;
  const row = await db
    .prepare('SELECT r.status, r.user_id, r.kind, r.place_id, r.phone, u.email, u.name FROM shelter_owner_requests r JOIN users u ON u.id = r.user_id WHERE r.id = ?')
    .bind(id)
    .first<{ status: string; user_id: string; kind: string; place_id: string | null; phone: string; email: string; name: string | null }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.status !== 'pending') return c.json({ error: 'invalid_transition' }, 409);

  const now = nowIso();
  // Approving a shelter owner lets them register a shelter; approving a private person creates their lister
  // profile at once (verified: the admin has already got to know them), so they can list straight away.
  if (decision === 'approved' && row.kind === 'private') {
    const has = await db.prepare("SELECT 1 FROM shelter_members m JOIN shelters s ON s.id = m.shelter_id WHERE m.user_id = ? AND s.kind = 'private'").bind(row.user_id).first();
    if (!has && row.place_id) await insertPrivateLister(db, { id: row.user_id, name: row.name, email: row.email }, { placeId: row.place_id, phone: row.phone, adminId: adminUser.id });
  }
  await db.batch([
    db.prepare("UPDATE shelter_owner_requests SET status = ?, decision_note = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(decision, note, adminUser.id, now, id),
    ...(decision === 'approved' && row.kind !== 'private' ? [db.prepare('UPDATE users SET shelter_owner_at = coalesce(shelter_owner_at, ?) WHERE id = ?').bind(now, row.user_id)] : []),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, ?, 'owner_request', ?, ?)").bind(crypto.randomUUID(), adminUser.id, `owner.${b.action}`, id, note),
  ]);
  if (await hasEmailBudget(db, 'owner_decision')) {
    await sendOwnerDecisionEmail(c.env, row.email, { decision, note, portalUrl: `${appOrigin(c)}/refugio`, kind: row.kind as 'shelter' | 'private' }).catch((err) => console.error('owner decision email failed', err));
  }
  return c.json({ request: { id, status: decision } });
});

// Register a shelter for someone, from what they told the admin: it needs the owner's email besides the
// usual form, and starts verified, since an admin has already got to know them. They sign in with that
// email and find the shelter. (A request of theirs that was waiting is closed as approved.)
admin.post('/shelters', async (c) => {
  const adminUser = c.get('user')!;
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const ownerEmail = normalizeEmail(typeof body.ownerEmail === 'string' ? body.ownerEmail : '');
  if (!isEmail(ownerEmail)) return c.json({ error: 'invalid_owner_email' }, 400);
  const { app, error } = readApplication(body);
  if (error) return c.json({ error }, 400);

  const db = c.env.DB;
  if (await instagramTaken(db, app.instagram)) return c.json({ error: 'instagram_taken' }, 409);
  const owner = await userForEmail(db, ownerEmail, app.contactName);
  const owned = await db.prepare("SELECT count(*) AS n FROM shelter_members m JOIN shelters s ON s.id = m.shelter_id WHERE m.user_id = ? AND m.role = 'owner' AND s.kind = 'shelter'").bind(owner.id).first<{ n: number }>();
  if ((owned?.n ?? 0) >= MAX_OWNED) return c.json({ error: 'too_many_shelters' }, 409);

  const now = nowIso();
  await db.prepare('UPDATE users SET shelter_owner_at = coalesce(shelter_owner_at, ?) WHERE id = ?').bind(now, owner.id).run();
  const { id, slug } = await insertShelter(db, app, owner.id, { status: 'verified', adminId: adminUser.id });
  await db.batch([
    db.prepare("UPDATE shelter_owner_requests SET status = 'approved', decision_note = ?, decided_by = ?, decided_at = ? WHERE user_id = ? AND status = 'pending'").bind(`Registrado por ${BRAND.name}.`, adminUser.id, now, owner.id),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, 'shelter.register_for', 'shelter', ?, ?)").bind(crypto.randomUUID(), adminUser.id, id, `owner=${ownerEmail}`),
  ]);
  if (await hasEmailBudget(db, 'shelter_decision')) {
    await sendShelterDecisionEmail(c.env, ownerEmail, { shelter: app.name, decision: 'verified', reason: null, reads: !!app.instagram, portalUrl: `${appOrigin(c)}/refugio` }).catch((err) => console.error('shelter registered email failed', err));
  }
  return c.json({ shelter: { id, slug, name: app.name, status: 'verified' } }, 201);
});

// ---------- Special requests to adopt more than three ----------

type BulkQueueRow = BulkRow & { wanted: string | null; about: string; contact_phone: string | null; name: string | null; email: string; user_id: string; account_phone: string | null };
const BULK_STATUSES = ['pending', 'approved', 'declined'] as const;

// The queue, each with what an admin needs to weigh it: the person's requests in progress, how many
// they've withdrawn lately and how many animals they've already adopted through Patiamor.
admin.get('/bulk', async (c) => {
  const status = BULK_STATUSES.includes(c.req.query('status') as never) ? c.req.query('status')! : 'pending';
  const db = c.env.DB;
  const { results } = await db
    .prepare(
      `SELECT b.id, b.user_id, b.animals, b.species, b.wanted, b.about, b.contact_phone, b.status, b.decision_note, b.created_at, b.decided_at,
              u.name, u.email, u.phone AS account_phone
         FROM bulk_requests b JOIN users u ON u.id = b.user_id WHERE b.status = ?
        ORDER BY b.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`,
    )
    .bind(status)
    .all<BulkQueueRow>();
  const ids = JSON.stringify([...new Set(results.map((r) => r.user_id))]);
  const [{ results: open }, { results: history }] = await Promise.all([
    db
      .prepare(
        `SELECT r.user_id, r.status, d.name AS pet, s.name AS shelter FROM adoption_requests r JOIN pets d ON d.id = r.pet_id LEFT JOIN shelters s ON s.id = d.shelter_id
          WHERE r.user_id IN (SELECT value FROM json_each(?)) AND r.status IN ${OPEN_STATUSES} ORDER BY r.created_at`,
      )
      .bind(ids)
      .all<{ user_id: string; status: string; pet: string; shelter: string | null }>(),
    db
      .prepare(
        `SELECT user_id, sum(status = 'withdrawn' AND updated_at > ?) AS withdrawn, sum(status = 'adopted') AS adopted FROM adoption_requests
          WHERE user_id IN (SELECT value FROM json_each(?)) GROUP BY user_id`,
      )
      .bind(isoIn(-90 * 24 * 60 * 60 * 1000), ids)
      .all<{ user_id: string; withdrawn: number; adopted: number }>(),
  ]);
  return c.json({
    requests: results.map((r) => ({
      id: r.id,
      status: r.status,
      animals: r.animals,
      species: r.species,
      wanted: r.wanted,
      about: r.about,
      createdAt: r.created_at,
      decidedAt: r.decided_at,
      note: r.decision_note,
      who: { name: r.name, email: r.email, phone: r.contact_phone ?? r.account_phone },
      inProgress: open.filter((o) => o.user_id === r.user_id).map((o) => ({ pet: o.pet, shelter: o.shelter, status: o.status })),
      withdrawn90: history.find((h) => h.user_id === r.user_id)?.withdrawn ?? 0,
      adopted: history.find((h) => h.user_id === r.user_id)?.adopted ?? 0,
    })),
  });
});

// Approve (optionally with a note for the adopter) or decline (with the reason the adopter will read).
admin.post('/bulk/:id/decision', async (c) => {
  const id = c.req.param('id');
  const adminUser = c.get('user')!;
  const b = await c.req.json<{ action?: string; note?: string }>().catch(() => ({}) as { action?: string; note?: string });
  const decision: BulkDecision | null = b.action === 'approve' ? 'approved' : b.action === 'decline' ? 'declined' : null;
  if (!decision) return c.json({ error: 'invalid_action' }, 400);
  const note = (b.note ?? '').trim().slice(0, 500) || null;
  if (decision === 'declined' && !note) return c.json({ error: 'reason_required' }, 400);

  const db = c.env.DB;
  const row = await db
    .prepare('SELECT b.status, b.animals, u.email FROM bulk_requests b JOIN users u ON u.id = b.user_id WHERE b.id = ?')
    .bind(id)
    .first<{ status: string; animals: number; email: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.status !== 'pending') return c.json({ error: 'invalid_transition' }, 409);

  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE bulk_requests SET status = ?, decision_note = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'").bind(decision, note, adminUser.id, now, id),
    db.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, ?, 'bulk_request', ?, ?)").bind(crypto.randomUUID(), adminUser.id, `bulk.${b.action}`, id, note),
  ]);
  if (await hasEmailBudget(db, 'bulk_decision')) {
    await sendBulkDecisionEmail(c.env, row.email, { decision, animals: row.animals, note, listUrl: `${appOrigin(c)}/lista` }).catch((err) => console.error('bulk decision email failed', err));
  }
  return c.json({ bulk: { id, status: decision } });
});

// Run the morning job now (it also runs daily at 8:00): for checking the emails on staging, or catching
// up after a problem. It only sends what's new, so running it twice sends nothing more.
admin.post('/digest', async (c) => {
  const result = await runDigest(c.env, appOrigin(c));
  await c.env.DB.prepare("INSERT INTO admin_actions (id, admin_id, action, subject_type, subject_id, note) VALUES (?, ?, 'digest.run', 'system', 'digest', ?)")
    .bind(crypto.randomUUID(), c.get('user')!.id, JSON.stringify(result))
    .run();
  return c.json(result);
});
