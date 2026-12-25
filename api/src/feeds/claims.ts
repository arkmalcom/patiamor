import { Hono, type Context } from 'hono';
import { isoIn, nowIso } from '../auth/crypto';
import { hasEmailBudget, sendClaimAdminEmail, type ClaimNews } from '../auth/email';
import { appOrigin } from '../auth/routes';
import { forgetCatalogVersion } from '../cache';
import type { AppContext, Env } from '../env';
import { MAX_OWNED } from '../portal';
import { drPhone } from '../requests';
import { feedSource } from './sync';

// "¿Es tu refugio? Reclámalo" (docs/aggregator.md): someone asks to manage an unclaimed shelter. They put a code
// in the shelter's Instagram bio for a moment and we read it; if they can't, an admin decides from a phone number
// and a few words. Either way the shelter becomes verified and the person its owner, as when an admin registers a
// shelter for someone. After a claim with only the code, though, the shelter's bank accounts stay hidden until an
// admin confirms them (donations_held): a code proves who can edit an Instagram today, not whose money it is.

const CODE_DAYS = 7;
const CHECKS_PER_DAY = 10;
/** Every check reads Instagram with the app's one token, so all people together get this many a day. */
const CHECKS_PER_DAY_ALL = 100;
const CLAIMS_PER_90_DAYS = 3;
const ABOUT_MIN = 30;
const ADMIN_EMAILS_PER_DAY = 5;
/** No 0, O, 1, I or L: the code is typed from a screen into a bio. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => `PA-${Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ALPHABET[b % ALPHABET.length]).join('')}`;

export type ClaimRow = { id: string; shelter_id: string; user_id: string; code: string; status: string; decision_note: string | null; created_at: string; checks: number; checks_day: string | null };
const COLUMNS = 'id, shelter_id, user_id, code, status, decision_note, created_at, checks, checks_day';
export const claimView = (r: ClaimRow) => ({ id: r.id, shelterId: r.shelter_id, code: r.code, status: r.status, note: r.decision_note, createdAt: r.created_at });
const expired = (r: ClaimRow) => r.created_at < isoIn(-CODE_DAYS * 86_400_000);

/** The shelter becomes verified and the person its owner. Null when someone else got there first. The caller says
 *  who decided (an admin, or null when the code proved it). */
export async function approveClaim(env: Env, claim: ClaimRow, decidedBy: string | null, note: string | null): Promise<{ shelter: string } | null> {
  const db = env.DB;
  const now = nowIso();
  const took = await db
    .prepare("UPDATE shelters SET status = 'verified', verified_at = coalesce(verified_at, ?), donations_held = ?, updated_at = ? WHERE id = ? AND status = 'unclaimed' RETURNING name")
    .bind(now, decidedBy ? 0 : 1, now, claim.shelter_id)
    .all<{ name: string }>();
  if (!took.results[0]) return null;
  await db.batch([
    db.prepare("UPDATE shelter_claims SET status = 'approved', decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?").bind(decidedBy, now, note, claim.id),
    db.prepare("INSERT OR IGNORE INTO shelter_members (shelter_id, user_id, role) VALUES (?, ?, 'owner')").bind(claim.shelter_id, claim.user_id),
    db.prepare('UPDATE users SET shelter_owner_at = coalesce(shelter_owner_at, ?) WHERE id = ?').bind(now, claim.user_id),
    // Claiming the page is the shelter's yes to reading its Instagram, and the page says so before they do it.
    db
      .prepare("UPDATE shelter_feeds SET status = 'active', added_by = ?1, note = (SELECT coalesce(name, email) FROM users WHERE id = ?1) || ', al reclamar la página (' || ?2 || ').' WHERE shelter_id = ?3 AND status = 'no_permission'")
      .bind(claim.user_id, now.slice(0, 10), claim.shelter_id),
    db.prepare("UPDATE shelter_claims SET status = 'declined', decision_note = 'Otra persona ya reclamó este refugio.', decided_at = ? WHERE shelter_id = ? AND id != ? AND status IN ('open', 'review')").bind(now, claim.shelter_id, claim.id),
  ]);
  forgetCatalogVersion(); // its page reads as theirs at once
  return { shelter: took.results[0].name };
}

/** Tells the admins, within the email budget and a small daily cap (they also see it in the console). */
export async function tellAdmins(env: Env, o: { who: string; shelter: string; how: ClaimNews; origin: string }) {
  const db = env.DB;
  const sent = await db.prepare("SELECT count(*) AS n FROM email_log WHERE kind = 'claim_admin' AND created_at > ?").bind(isoIn(-24 * 60 * 60 * 1000)).first<{ n: number }>();
  if ((sent?.n ?? 0) >= ADMIN_EMAILS_PER_DAY || !(await hasEmailBudget(db, 'claim_admin'))) return;
  const { results: admins } = await db.prepare('SELECT email FROM users WHERE is_admin = 1').all<{ email: string }>();
  for (const a of admins) await sendClaimAdminEmail(env, a.email, { who: o.who, shelter: o.shelter, how: o.how, adminUrl: `${o.origin}/refugio/admin/instagram` }).catch((err) => console.error('claim admin email failed', err));
}

export const claims = new Hono<AppContext>();

claims.use('*', async (c, next) => {
  if (!c.get('user')) return c.json({ error: 'unauthenticated' }, 401);
  await next();
});

const mine = (c: Context<AppContext>, userId: string) =>
  c.env.DB.prepare(`SELECT ${COLUMNS} FROM shelter_claims WHERE id = ? AND user_id = ?`).bind(c.req.param('id'), userId).first<ClaimRow>();

// This person's latest claim on the shelter, if any.
claims.get('/', async (c) => {
  const shelter = c.req.query('shelter');
  if (!shelter) return c.json({ error: 'invalid_request' }, 400);
  const row = await c.env.DB.prepare(`SELECT ${COLUMNS} FROM shelter_claims WHERE shelter_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1`).bind(shelter, c.get('user')!.id).first<ClaimRow>();
  return c.json({ claim: row ? claimView(row) : null });
});

// Starts a claim: a code for the bio. One already open is handed back (with a fresh code if it ran out).
claims.post('/', async (c) => {
  const user = c.get('user')!;
  const db = c.env.DB;
  const b = await c.req.json<{ shelterId?: unknown }>().catch(() => ({}) as { shelterId?: unknown });
  const shelter = typeof b.shelterId === 'string' ? await db.prepare("SELECT status FROM shelters WHERE id = ? AND kind = 'shelter'").bind(b.shelterId).first<{ status: string }>() : null;
  if (!shelter) return c.json({ error: 'not_found' }, 404);
  if (shelter.status !== 'unclaimed') return c.json({ error: 'already_claimed' }, 409);

  const open = await db.prepare(`SELECT ${COLUMNS} FROM shelter_claims WHERE shelter_id = ? AND user_id = ? AND status IN ('open', 'review')`).bind(b.shelterId, user.id).first<ClaimRow>();
  if (open) {
    if (open.status === 'open' && expired(open)) {
      const renewed = { ...open, code: newCode(), created_at: nowIso(), checks: 0 };
      await db.prepare('UPDATE shelter_claims SET code = ?, created_at = ?, checks = 0 WHERE id = ?').bind(renewed.code, renewed.created_at, open.id).run();
      return c.json({ claim: claimView(renewed) });
    }
    return c.json({ claim: claimView(open) });
  }
  const recent = await db.prepare('SELECT count(*) AS n FROM shelter_claims WHERE user_id = ? AND created_at > ?').bind(user.id, isoIn(-90 * 86_400_000)).first<{ n: number }>();
  if ((recent?.n ?? 0) >= CLAIMS_PER_90_DAYS) return c.json({ error: 'too_many_claims' }, 429);
  // Claims still waiting count as shelters this person is about to own.
  const owned = await db
    .prepare(
      "SELECT (SELECT count(*) FROM shelter_members m JOIN shelters s ON s.id = m.shelter_id WHERE m.user_id = ?1 AND m.role = 'owner' AND s.kind = 'shelter') + (SELECT count(*) FROM shelter_claims WHERE user_id = ?1 AND status IN ('open', 'review')) AS n",
    )
    .bind(user.id)
    .first<{ n: number }>();
  if ((owned?.n ?? 0) >= MAX_OWNED) return c.json({ error: 'too_many_shelters' }, 409);

  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO shelter_claims (id, shelter_id, user_id, code) VALUES (?, ?, ?, ?)').bind(id, b.shelterId, user.id, newCode()).run();
  return c.json({ claim: claimView((await db.prepare(`SELECT ${COLUMNS} FROM shelter_claims WHERE id = ?`).bind(id).first<ClaimRow>())!) }, 201);
});

// "Ya lo puse": reads the shelter's bio and, if the code is in it, hands the shelter over.
claims.post('/:id/check', async (c) => {
  const user = c.get('user')!;
  const db = c.env.DB;
  const claim = await mine(c, user.id);
  if (!claim) return c.json({ error: 'not_found' }, 404);
  if (claim.status === 'approved') return c.json({ approved: true, claim: claimView(claim) });
  if (claim.status !== 'open') return c.json({ error: 'invalid_transition' }, 409);
  if (expired(claim)) return c.json({ error: 'claim_expired' }, 410);
  const shelter = await db.prepare('SELECT s.status, f.handle FROM shelters s LEFT JOIN shelter_feeds f ON f.shelter_id = s.id WHERE s.id = ?').bind(claim.shelter_id).first<{ status: string; handle: string | null }>();
  if (shelter?.status !== 'unclaimed') return c.json({ error: 'already_claimed' }, 409);

  // The try is counted before reading, so Instagram being slow doesn't make it free.
  const today = nowIso().slice(0, 10);
  const all = await db.prepare('SELECT coalesce(sum(checks), 0) AS n FROM shelter_claims WHERE checks_day = ?').bind(today).first<{ n: number }>();
  if ((all?.n ?? 0) >= CHECKS_PER_DAY_ALL) return c.json({ error: 'too_many_checks' }, 429);
  const counted = await db
    .prepare('UPDATE shelter_claims SET checks = CASE WHEN checks_day = ?1 THEN checks + 1 ELSE 1 END, checks_day = ?1 WHERE id = ?2 AND (checks_day IS NOT ?1 OR checks < ?3) RETURNING id')
    .bind(today, claim.id, CHECKS_PER_DAY)
    .all();
  if (!counted.results.length) return c.json({ error: 'too_many_checks' }, 429);

  const source = feedSource(c.env);
  const bio = source && shelter.handle ? await source(c.env, shelter.handle, { claimCode: claim.code }).then((p) => p.account.bio ?? '', () => null) : null;
  if (bio === null) return c.json({ error: 'instagram_unavailable' }, 503);
  if (!bio.toUpperCase().includes(claim.code)) return c.json({ approved: false, claim: claimView(claim) });

  const done = await approveClaim(c.env, claim, null, null);
  if (!done) return c.json({ error: 'already_claimed' }, 409);
  await tellAdmins(c.env, { who: user.name ?? user.email, shelter: done.shelter, how: 'code', origin: appOrigin(c) });
  return c.json({ approved: true, claim: claimView({ ...claim, status: 'approved' }) });
});

// They can't change the bio, or Instagram can't be read: a phone and a few words, and an admin decides.
claims.post('/:id/review', async (c) => {
  const user = c.get('user')!;
  const db = c.env.DB;
  const claim = await mine(c, user.id);
  if (!claim) return c.json({ error: 'not_found' }, 404);
  const b = await c.req.json<{ phone?: unknown; about?: unknown; consent?: unknown }>().catch(() => ({}) as { phone?: unknown; about?: unknown; consent?: unknown });
  const phone = typeof b.phone === 'string' ? drPhone(b.phone) : null;
  const about = typeof b.about === 'string' ? b.about.trim().slice(0, 1000) : '';
  if (!phone) return c.json({ error: 'invalid_phone' }, 400);
  if (about.length < ABOUT_MIN) return c.json({ error: 'about_too_short' }, 400);
  if (b.consent !== true) return c.json({ error: 'consent_required' }, 400);
  if (claim.status !== 'open') return c.json({ error: 'invalid_transition' }, 409);

  const shelter = await db.prepare('SELECT name, status FROM shelters WHERE id = ?').bind(claim.shelter_id).first<{ name: string; status: string }>();
  if (shelter?.status !== 'unclaimed') return c.json({ error: 'already_claimed' }, 409);
  await db.prepare("UPDATE shelter_claims SET status = 'review', phone = ?, about = ? WHERE id = ? AND status = 'open'").bind(phone, about, claim.id).run();
  await tellAdmins(c.env, { who: user.name ?? user.email, shelter: shelter.name, how: 'review', origin: appOrigin(c) });
  return c.json({ claim: claimView({ ...claim, status: 'review' }) });
});
