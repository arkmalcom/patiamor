import { isoIn, nowIso, sha256 } from '../auth/crypto';
import type { Env } from '../env';
import { STORAGE_MAX } from '../photos';
import { links as webLinks } from '../portal';
import { cleanPhotos, wordsOn } from './flyers';
import { makeImage, type Made } from './images';
import { judge, nameFor, placeFor, storyFrom } from './listing';
import { readInstagram } from './instagram';
import { AllowanceSpent, readPost, type Reading } from './read';
import { readSample, SAMPLE_HANDLES } from './sample';
import { FeedError, type FeedPage, type FeedPost, type ReadFeed } from './source';

// The feeds' work (docs/aggregator.md, "How it works"). index.ts runs `feedStep` every 5 minutes, and each run does
// one small thing, because a free-plan run gets 10 ms of CPU and 50 subrequests: read one post that waits, or
// else check the feed that has waited longest. Every step claims what it works on before doing it, so a manual
// check and the cron can overlap, or a step can die halfway, and a post still never makes two animals.

/** Reads of posts per day, so the AI stays within Workers AI's free allowance (10,000 neurons a day; a post takes about 15, a flyer about 25). */
export const READS_PER_DAY = 300;
const CHECK_EVERY_MS = 6 * 3_600_000;
/** The first check of a feed reads posts this old. Later ones read back to the oldest post that still has an animal
 *  here, so an "ADOPTADA" added to it, or its deletion, is noticed. Never more pages of 25 than this. */
const FIRST_DAYS = 60;
const PAGES = 6;
const TRIES = 3;
/** A post being read is left alone this long; after that its step is taken to have died. */
const LEASE_MS = 10 * 60_000;
/** The second try follows the lease; the third waits a day, so a short outage doesn't use all three. */
const RETRY_LAST_MS = 24 * 3_600_000;
const PHOTOS_PER_POST = 3;
/** An imported animal with no news (its post's date, or an edit) for this long comes down. */
const STALE_DAYS = 90;
const DAY = 86_400_000;

/** What a step needs from outside, so tests can stand in for the AI, the photos and the rules. */
export interface Deps {
  read: typeof readPost;
  image: typeof makeImage;
  wordsOn: typeof wordsOn;
  cleanPhotos: typeof cleanPhotos;
  judge: typeof judge;
  nameFor: typeof nameFor;
  storyFrom: typeof storyFrom;
  placeFor: typeof placeFor;
}
export const realDeps: Deps = { read: readPost, image: makeImage, wordsOn, cleanPhotos, judge, nameFor, storyFrom, placeFor };

/** Where posts come from: Instagram with a token; otherwise the made-up feed, except in production, which reads nothing.
 *  Outside production the sample accounts keep the made-up feed even with a token: Instagram doesn't have them. */
export function feedSource(env: Env): ReadFeed | null {
  const token = env.INSTAGRAM_USER_ID && env.INSTAGRAM_TOKEN;
  if (env.ENVIRONMENT === 'production') return token ? readInstagram : null;
  return token ? (e, handle, o) => (SAMPLE_HANDLES.includes(handle) ? readSample : readInstagram)(e, handle, o) : readSample;
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const hashOf = async (caption: string) => (await sha256(caption)).slice(0, 32);
const startOfDay = () => `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;
const tri = (v: boolean | null) => (v === null ? null : v ? 1 : 0);

/** A post that was listed goes back to what it was after a second reading changed nothing: in review while its
 *  animal is a draft, otherwise published. */
const BACK = `state = CASE WHEN (SELECT status FROM pets WHERE id = feed_posts.pet_id) = 'draft' THEN 'review' ELSE 'published' END,
  caption = CASE WHEN (SELECT status FROM pets WHERE id = feed_posts.pet_id) = 'draft' THEN caption END, media = NULL, attempts = 0`;

export async function feedStep(env: Env, deps: Deps = realDeps): Promise<string> {
  const source = feedSource(env);
  if (!source) return 'off'; // production without a token: nothing is read, and D1 isn't touched
  if (await readWaiting(env, 1, deps)) return 'read';
  const { results } = await env.DB.prepare(
    `SELECT f.shelter_id, f.handle, f.second_handle, f.checked_at FROM shelter_feeds f JOIN shelters s ON s.id = f.shelter_id
      WHERE f.status = 'active' AND s.status IN ('unclaimed', 'verified') AND (f.checked_at IS NULL OR f.checked_at < ?)
      ORDER BY f.checked_at IS NOT NULL, f.checked_at LIMIT 1`,
  )
    .bind(isoIn(-CHECK_EVERY_MS))
    .all<Feed>();
  if (!results[0]) return 'idle';
  await checkFeed(env, results[0], source).catch((err) => console.error('feed check failed', results[0].shelter_id, String(err)));
  return 'checked';
}

// ---------- Checking a feed ----------

type Feed = { shelter_id: string; handle: string; second_handle: string | null; checked_at: string | null };

/** Checks a shelter's account, then its second one if it has it. Returns how many new posts it found. */
export async function checkFeed(env: Env, feed: Feed, source: ReadFeed): Promise<number> {
  const claimed = await env.DB.prepare("UPDATE shelter_feeds SET checked_at = ? WHERE shelter_id = ? AND status = 'active' AND checked_at IS ? RETURNING shelter_id").bind(nowIso(), feed.shelter_id, feed.checked_at).all();
  if (!claimed.results.length) return 0; // someone else is checking it, or it's no longer read
  const found = await checkAccount(env, feed, feed.handle, null, source);
  return found + (feed.second_handle ? await checkAccount(env, feed, feed.second_handle, feed.second_handle, source) : 0);
}

/** Reads an account's newest posts and brings feed_posts up to date: new posts wait to be read, edited captions are
 *  read again, posts that are gone take their animals down. `account` is how its posts are marked: null for the first. */
async function checkAccount(env: Env, feed: Feed, handle: string, account: string | null, source: ReadFeed): Promise<number> {
  const db = env.DB;
  const horizon = isoIn(-FIRST_DAYS * DAY);
  // An account that has never kept a post gets the long first look, even if an earlier check failed (checked_at is set then).
  // So does one whose reading starts again: stopping forgot posts and cleared checked_at.
  const kept = await db
    .prepare("SELECT count(*) AS n, min(CASE WHEN state IN ('published', 'review') THEN posted_at END) AS listed FROM feed_posts WHERE shelter_id = ? AND account IS ?")
    .bind(feed.shelter_id, account)
    .first<{ n: number; listed: string | null }>();
  const until = kept?.n && feed.checked_at ? (kept.listed ?? nowIso()) : horizon;
  const seen: FeedPost[] = [];
  let profile: FeedPage['account'] | null = null;
  let after: string | null = null;
  try {
    for (let page = 0; page < PAGES; page++) {
      const got: Awaited<ReturnType<ReadFeed>> = await source(env, handle, { after });
      profile ??= got.account;
      seen.push(...got.posts);
      after = got.next;
      if (!after || got.posts.some((p) => p.postedAt <= until)) break;
    }
  } catch (err) {
    await db.prepare("UPDATE shelter_feeds SET last_error = ? WHERE shelter_id = ? AND status = 'active'").bind(err instanceof FeedError ? err.kind : 'other', feed.shelter_id).run();
    throw err;
  }
  // Posts older than the oldest one we saw can't be told apart from "not in this page", so only newer ones can be gone.
  const from = after && seen.length ? seen.reduce((a, p) => (p.postedAt < a ? p.postedAt : a), seen[0].postedAt) : '';
  const { results: known } = await db
    .prepare("SELECT id, caption_hash, state, pet_id, missing_at FROM feed_posts WHERE shelter_id = ? AND account IS ? AND posted_at >= ?")
    .bind(feed.shelter_id, account, from)
    .all<{ id: string; caption_hash: string; state: string; pet_id: string | null; missing_at: string | null }>();
  const byId = new Map(known.map((k) => [k.id, k]));
  // Below, captions and photo links are only kept while the feed is still read: it may have stopped meanwhile.
  const fresh: Record<string, unknown>[] = [];
  const edits = [];
  for (const p of seen) {
    const k = byId.get(p.id);
    const h = await hashOf(p.caption);
    if (!k) {
      // Without a caption, the words may be on the picture.
      const readable = p.caption.trim() || p.media.length;
      if (p.postedAt >= horizon) fresh.push({ id: p.id, url: p.url, at: p.postedAt, caption: p.caption, hash: h, media: JSON.stringify(p.media), state: readable ? 'new' : 'ignored', reason: readable ? null : 'no_caption' });
    } else if (k.caption_hash !== h) {
      // Edited. A listed animal's post is read again only to see whether it was adopted ("ADOPTADA" added); a post
      // still waiting just takes the new words; one already ignored or ended stays so.
      const again = k.pet_id && (k.state === 'published' || k.state === 'review');
      if (again || k.state === 'new')
        edits.push(
          db
            .prepare(
              `UPDATE feed_posts SET caption = ?, caption_hash = ?, media = ?, state = 'new', attempts = 0, read_at = NULL
                WHERE id = ? AND EXISTS (SELECT 1 FROM shelter_feeds f WHERE f.shelter_id = feed_posts.shelter_id AND f.status = 'active')`,
            )
            .bind(p.caption, h, JSON.stringify(p.media), p.id),
        );
      else edits.push(db.prepare('UPDATE feed_posts SET caption_hash = ? WHERE id = ?').bind(h, p.id));
    }
  }
  const inserts = [];
  for (let i = 0; i < fresh.length; i += 25)
    inserts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO feed_posts (id, shelter_id, account, url, posted_at, caption, caption_hash, media, state, reason)
           SELECT value ->> '$.id', f.shelter_id, ?, value ->> '$.url', value ->> '$.at', value ->> '$.caption', value ->> '$.hash', value ->> '$.media', value ->> '$.state', value ->> '$.reason'
             FROM json_each(?) JOIN shelter_feeds f ON f.shelter_id = ? AND f.status = 'active'`,
        )
        .bind(account, JSON.stringify(fresh.slice(i, i + 25)), feed.shelter_id),
    );
  const ids = new Set(seen.map((p) => p.id));
  // An empty page is more likely a hiccup than an account that deleted everything.
  // One page can leave a post out by chance, so it counts as gone only when two checks in a row miss it.
  const absent = seen.length ? known.filter((k) => !ids.has(k.id) && ['new', 'published', 'review'].includes(k.state)) : [];
  const gone = absent.filter((k) => k.missing_at);
  const noticed = JSON.stringify(absent.filter((k) => !k.missing_at).map((k) => k.id));
  const back = JSON.stringify(known.filter((k) => ids.has(k.id) && k.missing_at).map((k) => k.id));
  // Instagram's photo links expire, and after a big first check a post can wait for days: it takes today's.
  const links = JSON.stringify(seen.filter((p) => byId.get(p.id)?.state === 'new').map((p) => ({ id: p.id, media: JSON.stringify(p.media) })));
  await db.batch([
    ...inserts,
    ...edits,
    db.prepare('UPDATE feed_posts SET missing_at = ? WHERE id IN (SELECT value FROM json_each(?))').bind(nowIso(), noticed),
    db.prepare('UPDATE feed_posts SET missing_at = NULL WHERE id IN (SELECT value FROM json_each(?))').bind(back),
    db.prepare("UPDATE feed_posts SET media = j.value ->> '$.media' FROM json_each(?) j WHERE feed_posts.id = j.value ->> '$.id' AND state = 'new'").bind(links),
    db.prepare('UPDATE shelter_feeds SET last_error = NULL WHERE shelter_id = ?').bind(feed.shelter_id),
  ]);
  if (gone.length) await postsGone(env, gone);
  // An unclaimed page that says nothing about the shelter takes it from the account (its bio without phones or links).
  const about = storyFrom(profile?.bio ?? '').slice(0, 600) || null;
  const website = webLinks([profile?.website])[0] ?? null;
  await db
    .prepare(
      `UPDATE shelters SET description = coalesce(description, ?1), website = coalesce(website, ?2), updated_at = ?3
        WHERE id = ?4 AND status = 'unclaimed' AND ((description IS NULL AND ?1 IS NOT NULL) OR (website IS NULL AND ?2 IS NOT NULL))`,
    )
    .bind(about, website, nowIso(), feed.shelter_id)
    .run();
  return fresh.filter((f) => f.state === 'new').length;
}

/** Posts that vanished from the feed: they stop waiting, and an animal whose every post is gone comes down. */
async function postsGone(env: Env, gone: { id: string; pet_id: string | null }[]) {
  const db = env.DB;
  const goneIds = JSON.stringify(gone.map((g) => g.id));
  const pets = [...new Set(gone.flatMap((g) => (g.pet_id ? [g.pet_id] : [])))];
  const { results: kept } = await db
    .prepare("SELECT DISTINCT pet_id FROM feed_posts WHERE pet_id IN (SELECT value FROM json_each(?)) AND id NOT IN (SELECT value FROM json_each(?)) AND state IN ('published', 'review', 'new')")
    .bind(JSON.stringify(pets), goneIds)
    .all<{ pet_id: string }>();
  await db.prepare("UPDATE feed_posts SET state = CASE WHEN pet_id IS NULL THEN 'ignored' ELSE 'ended' END, reason = 'deleted', caption = NULL, media = NULL WHERE id IN (SELECT value FROM json_each(?))").bind(goneIds).run();
  await takeDown(env, pets.filter((p) => !kept.some((k) => k.pet_id === p)));
}

// ---------- Reading posts ----------

type Claimed = { id: string; shelter_id: string; url: string; posted_at: string; caption: string | null; media: string | null; pet_id: string | null; read_at: string; attempts: number };

/** Reads up to `max` posts that wait, oldest first (so a goodbye is never read before the post it ends); those of one
 *  shelter, for a manual check. Returns how many it dealt with: 0
 *  when nothing waits, the day's reads are spent, or the AI's allowance is. */
export async function readWaiting(env: Env, max: number, deps: Deps = realDeps, shelterId?: string): Promise<number> {
  const db = env.DB;
  const lease = isoIn(-LEASE_MS);
  // A post whose tries are used up (the last one's step died, so nobody gave up on it) is given up on now.
  await db.batch([
    db.prepare(`UPDATE feed_posts SET ${BACK} WHERE state = 'new' AND pet_id IS NOT NULL AND attempts >= ? AND (read_at IS NULL OR read_at < ?)`).bind(TRIES, lease),
    db.prepare("UPDATE feed_posts SET state = 'ignored', reason = 'unreadable', caption = NULL, media = NULL WHERE state = 'new' AND attempts >= ? AND (read_at IS NULL OR read_at < ?)").bind(TRIES, lease),
  ]);
  const used = await db.prepare('SELECT count(*) AS n FROM feed_posts WHERE read_at >= ?').bind(startOfDay()).first<{ n: number }>();
  let done = 0;
  for (let room = Math.min(max, READS_PER_DAY - (used?.n ?? 0)); room > 0; room--) {
    // The claim is one statement: whoever gets the row owns it until the lease runs out.
    const claimedAt = nowIso();
    const { results } = await db
      .prepare(
        `UPDATE feed_posts SET read_at = ?1, attempts = attempts + 1 WHERE id = (
           SELECT p.id FROM feed_posts p JOIN shelter_feeds f ON f.shelter_id = p.shelter_id AND f.status = 'active' JOIN shelters s ON s.id = p.shelter_id AND s.status IN ('unclaimed', 'verified')
            WHERE p.state = 'new' AND p.attempts < ?2 AND (p.read_at IS NULL OR p.read_at < CASE WHEN p.attempts >= 2 THEN ?5 ELSE ?3 END) AND (?4 IS NULL OR p.shelter_id = ?4)
            ORDER BY p.posted_at, p.created_at LIMIT 1)
         RETURNING id, shelter_id, url, posted_at, caption, media, pet_id, read_at, attempts`,
      )
      .bind(claimedAt, TRIES, lease, shelterId ?? null, isoIn(-RETRY_LAST_MS))
      .all<Claimed>();
    if (!results[0]) break;
    if ((await readOne(env, results[0], deps)) === 'spent') break;
    done++;
  }
  return done;
}

async function readOne(env: Env, post: Claimed, deps: Deps): Promise<'done' | 'spent'> {
  const db = env.DB;
  const petId = crypto.randomUUID();
  try {
    const media = (JSON.parse(post.media ?? '[]') as string[]).slice(0, PHOTOS_PER_POST);
    const room = ((await db.prepare('SELECT bytes FROM photo_storage WHERE id = 1').first<{ bytes: number }>())?.bytes ?? 0) < STORAGE_MAX;
    // The first photo goes first: the AI reads what is written on it and sees its thumbnail. The rest are only made if there will be a listing.
    const first = !post.pet_id && room && media[0] ? await deps.image(env, media[0]).catch(() => null) : null;
    // A photo that fails to download is likely a hiccup: try the post again before it becomes a draft with no photo.
    if (!first && !post.pet_id && room && media[0] && env.IMAGES && post.attempts < TRIES) throw new Error('the first photo could not be copied');
    const written = first ? await deps.wordsOn(env, first.full) : '';
    // What the post says: its caption, then the words on its first picture.
    const says = [post.caption?.trim(), written].filter(Boolean).join('\n\n');
    if (!says && !post.pet_id) {
      await ignore(env, post.id, 'no_caption');
      return 'done';
    }
    const reading = await deps.read(env, { caption: says, postedAt: post.posted_at, image: first?.thumb ?? null });
    const verdict = deps.judge(reading, says, first ? 1 : 0);

    if (post.pet_id) {
      // Already listed: edits are never overwritten, so a second reading only matters if the animal was adopted.
      if (verdict.do === 'adopted' || verdict.do === 'died') await finish(env, post.pet_id, post.id, verdict.do);
      else await db.prepare(`UPDATE feed_posts SET ${BACK} WHERE id = ?`).bind(post.id).run();
    } else if (verdict.do === 'adopted' || verdict.do === 'died') {
      const named = reading.name ? await db.prepare("SELECT id FROM pets WHERE shelter_id = ? AND source_url IS NOT NULL AND status IN ('available', 'reserved', 'in_review', 'draft') AND name_key = ? LIMIT 2").bind(post.shelter_id, fold(reading.name)).all<{ id: string }>() : null;
      if (named?.results.length === 1) await finish(env, named.results[0].id, post.id, verdict.do);
      else await ignore(env, post.id, verdict.do);
    } else if (verdict.do === 'publish' || verdict.do === 'review') {
      const photos = async () => (room ? photosOf(env, deps, media, first, written) : { photos: [], whole: false });
      const story = deps.storyFrom(post.caption ?? '', written);
      await list(env, deps, post, reading, verdict.do === 'review' ? verdict.reason : null, petId, photos, says, story);
    } else await ignore(env, post.id, verdict.do === 'ignore' ? verdict.reason : 'other');
    return 'done';
  } catch (err) {
    if (err instanceof AllowanceSpent) {
      await db.prepare('UPDATE feed_posts SET attempts = attempts - 1, read_at = NULL WHERE id = ?').bind(post.id).run();
      return 'spent';
    }
    console.error('reading a post failed', post.id, String(err));
    if (post.attempts >= TRIES) await (post.pet_id ? db.prepare(`UPDATE feed_posts SET ${BACK} WHERE id = ?`) : db.prepare("UPDATE feed_posts SET state = 'ignored', reason = 'unreadable', caption = NULL, media = NULL WHERE id = ?")).bind(post.id).run();
    return 'done'; // otherwise it stays 'new' and is tried again once the lease runs out
  }
}

/** A post can repeat a picture, and the model can find the same photo twice. */
const once = (photos: Made[]) => photos.filter((p, i) => photos.findIndex((q) => q.hash === p.hash) === i);

/** A listing's photos: the plain ones first, then those cut out of flyers. A whole flyer only when there is nothing else. */
async function photosOf(env: Env, deps: Deps, media: string[], first: Made | null, written: string): Promise<{ photos: Made[]; whole: boolean }> {
  const made = await Promise.all(media.map((url, i) => (i ? deps.image(env, url).catch(() => null) : first)));
  const found = await Promise.all(
    once(made.filter((m) => m !== null)).map(async (m) => {
      if (!(m === first ? written : await deps.wordsOn(env, m.full))) return { plain: [m], cut: [], whole: [] };
      return { plain: [], cut: await deps.cleanPhotos(env, m), whole: [m] };
    }),
  );
  const clean = once([...found.flatMap((f) => f.plain), ...found.flatMap((f) => f.cut)]);
  return { photos: (clean.length ? clean : found.flatMap((f) => f.whole)).slice(0, PHOTOS_PER_POST), whole: !clean.length };
}

const ignore = (env: Env, postId: string, reason: string) =>
  env.DB.prepare("UPDATE feed_posts SET state = 'ignored', reason = ?, caption = NULL, media = NULL WHERE id = ?").bind(reason, postId).run();

/** The animal went home, or died. `postId` is the post that said so (or the animal's own post, edited). */
async function finish(env: Env, petId: string, postId: string, how: 'adopted' | 'died') {
  const db = env.DB;
  const now = nowIso();
  const pet = await db.prepare('SELECT status FROM pets WHERE id = ?').bind(petId).first<{ status: string }>();
  // A draft nobody published is just taken off.
  if (pet?.status === 'draft') await dropPets(env, [petId], how);
  else
    await db.batch([
      how === 'adopted'
        ? db.prepare("UPDATE pets SET status = 'adopted', adopted_at = ?, updated_at = ?, review_from = NULL, review_reason = NULL, review_words = NULL, review_at = NULL WHERE id = ? AND status IN ('available', 'reserved', 'in_review')").bind(now, now, petId)
        : db.prepare("UPDATE pets SET status = 'withdrawn', withdrawn_at = ?, withdrawn_reason = 'fallecio', updated_at = ?, review_from = NULL, review_reason = NULL, review_words = NULL, review_at = NULL WHERE id = ? AND status IN ('available', 'reserved', 'in_review')").bind(now, now, petId),
      db.prepare("UPDATE adoption_requests SET status = 'closed', closed_reason = ?, updated_at = ? WHERE pet_id = ? AND status IN ('sent', 'seen', 'contacted', 'visit')").bind(how === 'adopted' ? 'adoptado' : 'retirado', now, petId),
      db.prepare("UPDATE feed_posts SET state = 'ended', reason = ?, caption = NULL, media = NULL WHERE pet_id = ?").bind(how, petId),
    ]);
  await db.prepare("UPDATE feed_posts SET state = 'ignored', reason = ?, caption = NULL, media = NULL, pet_id = NULL WHERE id = ? AND state != 'ended'").bind(how, postId).run();
}

/** Makes the listing a post leads to: a new animal, or the one the same shelter already has for the same name and species. */
async function list(env: Env, deps: Deps, post: Claimed, r: Reading, doubt: string | null, petId: string, photosOf: () => Promise<{ photos: Made[]; whole: boolean }>, says: string, story: string) {
  const db = env.DB;
  const ctx = await db.prepare('SELECT s.place_id, f.added_by FROM shelters s JOIN shelter_feeds f ON f.shelter_id = s.id WHERE s.id = ?').bind(post.shelter_id).first<{ place_id: string; added_by: string }>();
  if (!ctx) throw new Error('the shelter has no feed');
  const species = r.species === 'gato' ? 'gato' : 'perro';
  const url = post.url;
  const mine = `UPDATE feed_posts SET state = ?, reason = ?, pet_id = ?, caption = CASE WHEN ? = 'review' THEN ? END, media = NULL WHERE id = ? AND state = 'new' AND read_at = ?`;

  const same = r.name
    ? await db
        .prepare(
          `SELECT d.id, d.status, (SELECT reason FROM feed_posts WHERE pet_id = d.id AND state = 'review' LIMIT 1) AS reason FROM pets d
            WHERE d.shelter_id = ? AND d.source_url IS NOT NULL AND d.species = ? AND d.name_key = ? AND d.status IN ('available', 'reserved', 'in_review', 'draft') LIMIT 1`,
        )
        .bind(post.shelter_id, species, fold(r.name))
        .first<{ id: string; status: string; reason: string | null }>()
    : null;
  if (same) {
    // The same animal posted again: one listing, not two, and its newest post tells how it is now. What people edited
    // stays: their changes leave updated_at later than source_at.
    const state = same.status === 'draft' ? 'review' : 'published';
    await db.batch([
      ...(doubt
        ? []
        : [
            db
              .prepare(
                `UPDATE pets SET sex = coalesce(?, sex), birth_date = coalesce(?, birth_date), size = coalesce(?, size), energy = coalesce(?, energy),
                   good_with_kids = coalesce(?, good_with_kids), good_with_dogs = coalesce(?, good_with_dogs), good_with_cats = coalesce(?, good_with_cats),
                   vaccinated = max(vaccinated, ?), sterilized = max(sterilized, ?), dewormed = max(dewormed, ?), story = coalesce(?, story)
                  WHERE id = ? AND updated_at = source_at AND source_at <= ?`,
              )
              .bind(
                r.sex, r.birthDate, r.size, r.energy, tri(r.goodWith.kids), tri(r.goodWith.dogs), tri(r.goodWith.cats),
                r.vaccinated ? 1 : 0, r.sterilized ? 1 : 0, r.dewormed ? 1 : 0, story || null, same.id, post.posted_at,
              ),
          ]),
      db.prepare('UPDATE pets SET source_url = ?1, source_at = ?2, updated_at = max(updated_at, ?2) WHERE id = ?3 AND source_at <= ?2').bind(url, post.posted_at, same.id),
      db.prepare(mine).bind(state, same.reason, same.id, state, says, post.id, post.read_at),
    ]);
    return;
  }

  // Made only now: an animal that is already listed keeps the photos it has.
  const { photos, whole } = await photosOf();
  // A whole flyer can show a phone or an account number, and nobody's goes up without a person seeing it.
  const reason = doubt ?? (whole ? 'flyer' : null);
  const now = nowIso();
  const keys = photos.map((p) => ({ ...p, key: `feeds/${petId}/${p.hash}.webp`, thumbKey: `feeds/${petId}/${p.hash}-t.webp` }));
  await Promise.all(keys.flatMap((p) => [env.PHOTOS.put(p.key, p.full, { httpMetadata: { contentType: 'image/webp' } }), env.PHOTOS.put(p.thumbKey, p.thumb, { httpMetadata: { contentType: 'image/webp' } })]));
  const state = reason ? 'review' : 'published';
  try {
    await db.batch([
      // Only if this step still owns the post: otherwise nothing is made, and the photo rows below fail and undo the batch.
      db
        .prepare(
          `INSERT INTO pets (id, listed_by, shelter_id, place_id, species, name, sex, birth_date, birth_date_estimated, size, energy, good_with_kids, good_with_dogs, good_with_cats,
             vaccinated, sterilized, dewormed, story, needs, status, published_at, source_url, source_at, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM feed_posts WHERE id = ? AND state = 'new' AND read_at = ?)`,
        )
        .bind(
          petId, ctx.added_by, post.shelter_id, deps.placeFor(r.place, ctx.place_id), species, deps.nameFor(r, says), r.sex, r.birthDate, r.size, r.energy,
          tri(r.goodWith.kids), tri(r.goodWith.dogs), tri(r.goodWith.cats), r.vaccinated ? 1 : 0, r.sterilized ? 1 : 0, r.dewormed ? 1 : 0,
          story, reason ? 'draft' : 'available', reason ? null : now, url, post.posted_at, now, post.posted_at,
          post.id, post.read_at,
        ),
      ...keys.map((p, i) =>
        db
          .prepare('INSERT INTO pet_photos (id, pet_id, r2_key, thumb_key, content_type, bytes, uploaded_by, position, focus, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(crypto.randomUUID(), petId, p.key, p.thumbKey, 'image/webp', p.full.length + p.thumb.length, ctx.added_by, i, p.focus ?? '50% 40%', p.width, p.height),
      ),
      db.prepare(mine).bind(state, reason, petId, state, says, post.id, post.read_at),
    ]);
  } catch (err) {
    await env.PHOTOS.delete(keys.flatMap((p) => [p.key, p.thumbKey])).catch(() => {});
    throw err;
  }
}

// ---------- Stopping ----------

/** The shelter's yes is gone, or an admin stopped the reading. Everything not published is forgotten: posts and edits
 *  nobody had read, and drafts with their photos. Published animals stay. A new yes starts from a first check. */
export async function stopReading(env: Env, shelterId: string) {
  const db = env.DB;
  // This batch also takes away what a step in progress needs to add anything: the feed's 'active' and the post's row.
  await db.batch([
    db
      .prepare("UPDATE shelter_feeds SET declined_at = CASE status WHEN 'active' THEN ? ELSE declined_at END, status = 'no_permission', checked_at = NULL, last_error = NULL WHERE shelter_id = ?")
      .bind(nowIso(), shelterId),
    db.prepare("DELETE FROM feed_posts WHERE shelter_id = ? AND state = 'new' AND pet_id IS NULL").bind(shelterId),
    // Without its hash, the edit counts as one again.
    db.prepare(`UPDATE feed_posts SET ${BACK}, caption_hash = '' WHERE shelter_id = ? AND state = 'new'`).bind(shelterId),
  ]);
  const { results } = await db.prepare("SELECT id FROM pets WHERE shelter_id = ? AND source_url IS NOT NULL AND status = 'draft'").bind(shelterId).all<{ id: string }>();
  const drafts = results.map((r) => r.id);
  await db.prepare('DELETE FROM feed_posts WHERE pet_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(drafts)).run();
  await dropPets(env, drafts);
}

// ---------- Taking animals down ----------

/** Deletes animals with their photos (rows first, then R2: a failed delete leaves unused objects, never a profile
 *  pointing at a missing photo). Returns how many animals went. */
export async function dropPets(env: Env, ids: string[], reason = 'removed'): Promise<number> {
  if (!ids.length) return 0;
  const db = env.DB;
  const these = JSON.stringify(ids);
  const { results } = await db.prepare("SELECT r2_key, thumb_key FROM pet_photos WHERE pet_id IN (SELECT value FROM json_each(?)) AND r2_key NOT LIKE 'static:%'").bind(these).all<{ r2_key: string; thumb_key: string | null }>();
  await db.batch([
    // The posts that led to them are done with, whatever they were waiting for.
    db.prepare("UPDATE feed_posts SET state = CASE WHEN state IN ('new', 'published', 'review') THEN 'ignored' ELSE state END, reason = ?, caption = NULL, media = NULL WHERE pet_id IN (SELECT value FROM json_each(?))").bind(reason, these),
    db.prepare('DELETE FROM pet_photos WHERE pet_id IN (SELECT value FROM json_each(?))').bind(these),
    db.prepare('DELETE FROM pets WHERE id IN (SELECT value FROM json_each(?))').bind(these),
  ]);
  const keys = results.flatMap((r) => [r.r2_key, ...(r.thumb_key ? [r.thumb_key] : [])]);
  for (let i = 0; i < keys.length; i += 1000) await env.PHOTOS.delete(keys.slice(i, i + 1000)).catch((err) => console.error('imported photos: R2 delete failed', err));
  return ids.length;
}

/** The post is gone or the animal has no news: a published animal is withdrawn, a draft nobody published is deleted. */
async function takeDown(env: Env, ids: string[]) {
  if (!ids.length) return;
  const db = env.DB;
  const these = JSON.stringify(ids);
  const now = nowIso();
  const { results: drafts } = await db.prepare("SELECT id FROM pets WHERE id IN (SELECT value FROM json_each(?)) AND status = 'draft'").bind(these).all<{ id: string }>();
  await db.batch([
    db.prepare("UPDATE adoption_requests SET status = 'closed', closed_reason = 'retirado', updated_at = ? WHERE pet_id IN (SELECT value FROM json_each(?)) AND status IN ('sent', 'seen', 'contacted', 'visit')").bind(now, these),
    db.prepare("UPDATE pets SET status = 'withdrawn', withdrawn_at = ?, withdrawn_reason = 'otro', updated_at = ?, review_from = NULL, review_reason = NULL, review_words = NULL, review_at = NULL WHERE id IN (SELECT value FROM json_each(?)) AND status IN ('available', 'reserved', 'in_review')").bind(now, now, these),
    db.prepare("UPDATE feed_posts SET state = 'ended', caption = NULL, media = NULL, reason = coalesce(reason, 'stale') WHERE pet_id IN (SELECT value FROM json_each(?)) AND state IN ('published', 'new')").bind(these),
  ]);
  await dropPets(env, drafts.map((d) => d.id));
}

/** Part of the morning job: imported animals whose post, or last edit, is older than 90 days come down. */
export async function takeDownStale(env: Env): Promise<{ animals: number }> {
  const { results } = await env.DB.prepare("SELECT id FROM pets WHERE source_url IS NOT NULL AND status IN ('available', 'reserved', 'in_review', 'draft') AND updated_at < ? LIMIT 100").bind(isoIn(-STALE_DAYS * DAY)).all<{ id: string }>();
  await takeDown(env, results.map((r) => r.id));
  return { animals: results.length };
}
