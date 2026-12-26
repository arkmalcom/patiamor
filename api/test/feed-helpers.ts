import { env } from 'cloudflare:workers';
import { realDeps, type Deps } from '../src/feeds/sync';
import type { Reading } from '../src/feeds/read';
import { AllowanceSpent } from '../src/feeds/read';
import type { FeedPost, ReadFeed } from '../src/feeds/source';
import { signIn } from './helpers';

// Helpers for the feed tests: an unclaimed shelter with a feed, a feed whose posts the test chooses, and a
// reader and photo copier that never reach Workers AI, Instagram or the Images binding.

export const reading = (over: Partial<Reading> = {}): Reading => ({
  kind: 'adoption', sure: true, species: 'perro', count: 1, name: null, sex: null, size: null, energy: null, birthDate: null,
  vaccinated: false, sterilized: false, dewormed: false, goodWith: { kids: null, dogs: null, cats: null }, place: null, ...over,
});

/** Answers by caption: the readings the test registered, or an "other" post. */
export function fakeDeps(readings: Record<string, Reading | Error> = {}, photos = true): Deps & { reads: string[] } {
  const reads: string[] = [];
  return {
    ...realDeps,
    reads,
    read: async (_env, post) => {
      reads.push(post.caption);
      const r = readings[post.caption] ?? reading({ kind: 'other' });
      if (r instanceof Error) throw r;
      return r;
    },
    wordsOn: async () => '',
    cleanPhotos: async () => [],
    image: async () => (photos ? { full: new Uint8Array([1, 2, 3]), thumb: new Uint8Array([4, 5]), width: 1600, height: 1200, hash: crypto.randomUUID().replaceAll('-', '') } : null),
  };
}
export { AllowanceSpent };

let n = 0;
/** An unclaimed shelter whose Instagram may be read (unless `feed` says otherwise) and has never been checked. */
export async function unclaimed(over: { status?: string; feed?: string; handle?: string } = {}) {
  const adder = await signIn();
  const id = `un-${++n}-${crypto.randomUUID().slice(0, 6)}`;
  const handle = over.handle ?? `cuenta${n}.${crypto.randomUUID().slice(0, 6)}.ejemplo`;
  await env.DB.prepare('DELETE FROM shelter_feeds WHERE handle = ?').bind(handle).run(); // the made-up accounts are shared by every test
  await env.DB.prepare("INSERT INTO shelters (id, slug, name, description, place_id, status) VALUES (?, ?, ?, 'Su descripción.', 'gazcue-distrito-nacional', ?)").bind(id, id, `Refugio ${id}`, over.status ?? 'unclaimed').run();
  await env.DB.prepare('INSERT INTO shelter_feeds (shelter_id, handle, status, added_by) VALUES (?, ?, ?, ?)').bind(id, handle, over.feed ?? 'active', over.feed === 'no_permission' ? null : adder.id).run();
  return { id, handle, adder };
}

export const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const post = (id: string, caption: string, days = 1, media = ['sample:/perros/canela.jpg']): FeedPost => ({ id, url: `https://www.instagram.com/p/${id}/`, postedAt: daysAgo(days), caption, media });
/** A source that serves these posts, and can be changed between checks. */
export const feedOf = (posts: FeedPost[]): ReadFeed & { posts: FeedPost[] } => {
  const f = (async (_e: unknown, handle: string) => ({ account: { handle, name: 'Cuenta', bio: null, website: null }, posts: f.posts, next: null })) as ReadFeed & { posts: FeedPost[] };
  f.posts = posts;
  return f;
};
export const feedRow = async (id: string) => (await env.DB.prepare('SELECT shelter_id, handle, second_handle, checked_at FROM shelter_feeds WHERE shelter_id = ?').bind(id).first<{ shelter_id: string; handle: string; second_handle: string | null; checked_at: string | null }>())!;
export const postRow = (id: string) => env.DB.prepare('SELECT * FROM feed_posts WHERE id = ?').bind(id).first<Record<string, any>>();
export const petsOf = async (shelter: string) => (await env.DB.prepare('SELECT * FROM pets WHERE shelter_id = ?').bind(shelter).all<Record<string, any>>()).results;
