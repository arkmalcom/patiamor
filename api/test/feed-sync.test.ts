import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetCatalogVersion } from '../src/cache';
import { exports } from 'cloudflare:workers';
import { checkFeed, feedSource, feedStep, readWaiting, READS_PER_DAY, stopReading, takeDownStale } from '../src/feeds/sync';
import { readInstagram } from '../src/feeds/instagram';
import { makeImage, type Made } from '../src/feeds/images';
import { FeedError, type FeedPost, type ReadFeed } from '../src/feeds/source';
import { trimPhotos } from '../src/lifecycle';
import { vi } from 'vitest';
import { AllowanceSpent, daysAgo, fakeDeps, feedOf, feedRow, petsOf, post, postRow, reading, unclaimed } from './feed-helpers';
import { api } from './helpers';

// The feeds' small steps (feeds/sync.ts), with the AI and the photo copier stood in for.

const check = async (id: string, source: ReturnType<typeof feedOf>) => checkFeed(env, await feedRow(id), source);
beforeEach(async () => {
  forgetCatalogVersion();
  await env.DB.prepare('DELETE FROM feed_posts').run(); // posts are named by the tests, and the day's reads are counted across them
});

describe('checking a feed', () => {
  it('stores new posts, skips those older than 60 days and ones with neither words nor pictures, and counts what it found', async () => {
    const s = await unclaimed();
    const source = feedOf([post('p1', 'Luna busca hogar'), post('p2', 'Muy vieja', 90), post('p3', '   ', 1, [])]);
    expect(await check(s.id, source)).toBe(1);
    expect((await postRow('p1'))!.state).toBe('new');
    expect(await postRow('p2')).toBeNull();
    expect(await postRow('p3')).toMatchObject({ state: 'ignored', reason: 'no_caption' });
    expect((await feedRow(s.id)).checked_at).not.toBeNull();
    expect(await check(s.id, source)).toBe(0); // the same posts again are not new
  });

  it('a check that fails says why, and never wipes what is published when the page comes back empty', async () => {
    const s = await unclaimed();
    const source = feedOf([post('e1', 'Luna busca hogar')]);
    await check(s.id, source);
    await readWaiting(env, 2, fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }) }));
    source.posts = [];
    await check(s.id, source);
    expect((await petsOf(s.id))[0].status).toBe('available');
    const err = async () => { throw new (await import('../src/feeds/source')).FeedError('token'); };
    await expect(checkFeed(env, await feedRow(s.id), err as never)).rejects.toThrow();
    expect((await env.DB.prepare('SELECT last_error FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first<{ last_error: string }>())!.last_error).toBe('token');
  });
});

describe('reading a post', () => {
  it('lists an adoption post with its photos, its post date and what the caption said, and nothing else', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('r1', 'Luna busca hogar. Vacunada.', 5, ['sample:/perros/a.jpg', 'sample:/perros/b.jpg'])]));
    const deps = fakeDeps({ 'Luna busca hogar. Vacunada.': reading({ name: 'Luna', sex: 'hembra', vaccinated: true }) });
    expect(await readWaiting(env, 2, deps)).toBe(1);
    const [pet] = await petsOf(s.id);
    expect(pet).toMatchObject({ name: 'Luna', sex: 'hembra', size: null, energy: null, birth_date: null, status: 'available', vaccinated: 1, sterilized: 0, source_url: 'https://www.instagram.com/p/r1/', requests_paused: 0, listed_by: s.adder.id });
    expect(pet.updated_at.slice(0, 10)).toBe(daysAgo(5).slice(0, 10));
    const photos = (await env.DB.prepare('SELECT * FROM pet_photos WHERE pet_id = ? ORDER BY position').bind(pet.id).all<Record<string, any>>()).results;
    expect(photos).toHaveLength(2);
    expect(await env.PHOTOS.head(photos[0].r2_key)).not.toBeNull();
    expect(photos[0].uploaded_by).toBe(s.adder.id);
    expect(await postRow('r1')).toMatchObject({ state: 'published', pet_id: pet.id, caption: null, media: null });
    // Public, credited, and the shelter's own people are sent to Instagram.
    const profile = (await api(`/api/pets/${pet.id}`)).json.pet;
    expect(profile).toMatchObject({ source: { url: 'https://www.instagram.com/p/r1/' }, requests: 'external', health: { vaccinated: true, sterilized: null, dewormed: null } });
    expect(profile.lister).toMatchObject({ claimed: false, instagram: s.handle });
  });

  it('sends doubtful posts to review as a draft that keeps its caption, and an admin can publish or discard', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('v1', 'Quizás un perrito'), post('v2', 'Otro dudoso')]));
    const deps = fakeDeps({ 'Quizás un perrito': reading({ sure: false }), 'Otro dudoso': reading({ sure: false }) });
    await readWaiting(env, 2, deps);
    const pets = await petsOf(s.id);
    expect(pets.map((p) => p.status)).toEqual(['draft', 'draft']);
    expect(await postRow('v1')).toMatchObject({ state: 'review', reason: 'unsure', caption: 'Quizás un perrito' });
    expect((await api(`/api/pets/${pets[0].id}`)).status).toBe(404);

    const admin = (await import('./helpers')).signIn({ admin: true });
    const { cookie } = await admin;
    const list = (await api('/api/admin/feeds', { cookie })).json;
    expect(list.review.map((r: any) => r.id).sort()).toEqual(['v1', 'v2']);
    expect((await api('/api/admin/summary', { cookie })).json.feeds).toBeGreaterThanOrEqual(2);
    expect((await api('/api/admin/posts/v1/publish', { method: 'POST', cookie, body: {} })).json.pet.status).toBe('available');
    expect((await api('/api/admin/posts/v2/discard', { method: 'POST', cookie, body: {} })).json).toEqual({ discarded: true });
    expect((await petsOf(s.id)).map((p) => p.status)).toEqual(['available']);
    expect(await postRow('v2')).toMatchObject({ state: 'ignored', reason: 'discarded', pet_id: null });
  });

  it('a draft with no photo cannot be published', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('n1', 'Perrito sin foto')]));
    const deps = fakeDeps({ 'Perrito sin foto': reading() }, false);
    // The photo might have failed by chance: the post is tried again, without asking the AI, before it becomes a draft with no photo.
    for (let i = 1; i <= 2; i++) {
      await readWaiting(env, 1, deps);
      expect(await postRow('n1')).toMatchObject({ state: 'new', attempts: i });
      await env.DB.prepare("UPDATE feed_posts SET read_at = '2020-01-01T00:00:00Z' WHERE id = 'n1'").run();
    }
    expect(deps.reads).toEqual([]);
    await readWaiting(env, 1, deps);
    expect(await postRow('n1')).toMatchObject({ state: 'review', reason: 'photo' });
    const { cookie } = await (await import('./helpers')).signIn({ admin: true });
    expect((await api('/api/admin/posts/n1/publish', { method: 'POST', cookie, body: {} })).json).toEqual({ error: 'photo_required' });
  });

  it('ignores what is not an adoption, keeping only the id and a hash of the caption', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('i1', 'Jornada de esterilización')]));
    await readWaiting(env, 1, fakeDeps({ 'Jornada de esterilización': reading({ kind: 'other' }) }));
    expect(await postRow('i1')).toMatchObject({ state: 'ignored', caption: null, media: null });
    expect((await postRow('i1'))!.caption_hash).toHaveLength(32);
    expect(await petsOf(s.id)).toEqual([]);
  });

  it('the same animal posted twice is one listing, refreshed', async () => {
    const s = await unclaimed();
    const source = feedOf([post('d1', 'Luna busca hogar', 10)]);
    const deps = fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }), 'Luna sigue esperando': reading({ name: 'Luna' }) });
    await check(s.id, source);
    await readWaiting(env, 1, deps);
    source.posts = [post('d2', 'Luna sigue esperando', 1), post('d1', 'Luna busca hogar', 10)];
    await check(s.id, source);
    await readWaiting(env, 1, deps);
    const pets = await petsOf(s.id);
    expect(pets).toHaveLength(1);
    expect(pets[0].source_url).toContain('d2');
    expect(await postRow('d2')).toMatchObject({ state: 'published', pet_id: pets[0].id });
  });
});

describe('flyers', () => {
  /** Pictures that differ by their link, so a test can say what is written on each. */
  const picture = (url: string, focus?: string): Made => ({ full: new TextEncoder().encode(url), thumb: new Uint8Array([1]), width: 1080, height: 1350, hash: url.replaceAll(' ', '-'), focus });
  const flyerDeps = (readings: Record<string, ReturnType<typeof reading>>, written: Record<string, string>, cuts: Record<string, Made[]> = {}) => ({
    ...fakeDeps(readings),
    image: async (_env: unknown, url: string) => picture(url),
    wordsOn: async (_env: unknown, image: Uint8Array) => written[new TextDecoder().decode(image)] ?? '',
    cleanPhotos: async (_env: unknown, flyer: Made) => cuts[new TextDecoder().decode(flyer.full)] ?? [],
  });
  const photosOf = async (pet: string) => (await env.DB.prepare('SELECT r2_key, focus FROM pet_photos WHERE pet_id = ? ORDER BY position').bind(pet).all<{ r2_key: string; focus: string }>()).results;
  const stored = async (pet: string) => Promise.all((await photosOf(pet)).map(async (p) => (await env.PHOTOS.get(p.r2_key))!.text()));

  it('a post with no caption is read from the words on its picture, and shows the photo without them', async () => {
    const s = await unclaimed();
    const words = '¡ADÓPTAME!\nSoy Kiara y busco familia\nLlama al 809-555-0118';
    await check(s.id, feedOf([post('y1', '', 1, ['flyer'])]));
    const deps = flyerDeps({ [words]: reading({ name: 'Kiara' }) }, { flyer: words }, { flyer: [picture('the dog', '62% 30%')] });
    expect(await readWaiting(env, 1, deps)).toBe(1);
    const [pet] = await petsOf(s.id);
    expect(pet).toMatchObject({ name: 'Kiara', status: 'available', story: '¡ADÓPTAME!\nSoy Kiara y busco familia' });
    expect(await stored(pet.id)).toEqual(['the dog']);
    expect(await photosOf(pet.id)).toMatchObject([{ focus: '62% 30%' }]);
  });

  it('plain photos come before the ones cut out of a flyer, and the caption tells the story', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('y2', 'Kiara busca hogar.', 1, ['flyer', 'plain'])]));
    const deps = flyerDeps({ 'Kiara busca hogar.\n\n2 años': reading({ name: 'Kiara' }) }, { flyer: '2 años' }, { flyer: [picture('cut')] });
    await readWaiting(env, 1, deps);
    const [pet] = await petsOf(s.id);
    expect(pet.story).toBe('Kiara busca hogar.');
    expect(await stored(pet.id)).toEqual(['plain', 'cut']);
  });

  it('a flyer with its words on the animal waits for a person, unless there is another photo', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('y3', 'Kiara', 2, ['flyer']), post('y4', 'Toto', 1, ['flyer', 'plain'])]));
    const deps = flyerDeps({ 'Kiara\n\nURGE': reading({ name: 'Kiara' }), 'Toto\n\nURGE': reading({ name: 'Toto' }) }, { flyer: 'URGE' });
    await readWaiting(env, 2, deps);
    const pets = await petsOf(s.id);
    const [kiara, toto] = ['Kiara', 'Toto'].map((name) => pets.find((p) => p.name === name)!);
    expect(await stored(kiara.id)).toEqual(['flyer']);
    expect(kiara.status).toBe('draft');
    expect(await postRow('y3')).toMatchObject({ state: 'review', reason: 'flyer' });
    expect(await stored(toto.id)).toEqual(['plain']);
    expect(toto.status).toBe('available');
  });

  it('a picture repeated in the post is read and shown once, and so is a photo the model finds twice', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('y7', 'Kiara', 1, ['flyer', 'plain', 'flyer']), post('y10', 'Toto', 2, ['plain', 'plain'])]));
    let cuts = 0;
    const deps = { ...flyerDeps({ 'Kiara\n\n2 años': reading({ name: 'Kiara' }), Toto: reading({ name: 'Toto' }) }, { flyer: '2 años' }), cleanPhotos: async () => (cuts++, [picture('cut'), picture('cut')]) };
    await readWaiting(env, 2, deps);
    const pets = await petsOf(s.id);
    expect(await stored(pets.find((p) => p.name === 'Kiara')!.id)).toEqual(['plain', 'cut']);
    expect(await stored(pets.find((p) => p.name === 'Toto')!.id)).toEqual(['plain']);
    expect(cuts).toBe(1);
  });

  it('an animal posted again keeps its photos, and none are made for nothing', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('y8', 'Kiara', 2, ['plain'])]));
    await readWaiting(env, 1, flyerDeps({ Kiara: reading({ name: 'Kiara' }) }, {}));
    await check(s.id, feedOf([post('y8', 'Kiara', 2, ['plain']), post('y9', 'Kiara', 1, ['flyer'])]));
    let cuts = 0;
    const deps = { ...flyerDeps({ 'Kiara\n\nURGE': reading({ name: 'Kiara' }) }, { flyer: 'URGE' }), cleanPhotos: async () => (cuts++, []) };
    await readWaiting(env, 1, deps);
    const [pet, ...others] = await petsOf(s.id);
    expect(others).toEqual([]);
    expect(await postRow('y9')).toMatchObject({ state: 'published', pet_id: pet.id });
    expect(await stored(pet.id)).toEqual(['plain']);
    expect(cuts).toBe(0);
  });

  it('a picture with no words and no caption is ignored without asking what kind of post it is', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('y5', ' ', 1, ['plain'])]));
    const deps = flyerDeps({}, {});
    await readWaiting(env, 1, deps);
    expect(await postRow('y5')).toMatchObject({ state: 'ignored', reason: 'no_caption', media: null });
    expect(deps.reads).toEqual([]);
  });

  it('a draft keeps the words on the picture for whoever reviews it', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('y6', 'Mira', 1, ['flyer'])]));
    await readWaiting(env, 1, flyerDeps({ 'Mira\n\nBusco hogar': reading({ sure: false }) }, { flyer: 'Busco hogar' }));
    expect(await postRow('y6')).toMatchObject({ state: 'review', caption: 'Mira\n\nBusco hogar' });
  });
});

describe('the end of an animal', () => {
  async function listed(name = 'Luna') {
    const s = await unclaimed();
    const source = feedOf([post('l1', `${name} busca hogar`, 3)]);
    const readings: Record<string, any> = { [`${name} busca hogar`]: reading({ name }) };
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps(readings));
    return { s, source, readings };
  }

  it('an edit to "ADOPTADA" marks the animal adopted', async () => {
    const { s, source, readings } = await listed();
    source.posts = [post('l1', 'Luna busca hogar. ADOPTADA', 3)];
    readings['Luna busca hogar. ADOPTADA'] = reading({ kind: 'adopted', name: 'Luna' });
    await check(s.id, source);
    expect(await postRow('l1')).toMatchObject({ state: 'new' }); // read again, only for this
    await readWaiting(env, 1, fakeDeps(readings));
    expect((await petsOf(s.id))[0].status).toBe('adopted');
    expect(await postRow('l1')).toMatchObject({ state: 'ended', reason: 'adopted', caption: null });
  });

  it('an edit that changes nothing important leaves the listing as it is', async () => {
    const { s, source, readings } = await listed();
    await env.DB.prepare('UPDATE pets SET story = ? WHERE shelter_id = ?').bind('Escrito por una persona.', s.id).run();
    source.posts = [post('l1', 'Luna busca hogar!!', 3)];
    readings['Luna busca hogar!!'] = reading({ name: 'Luna', sex: 'macho' });
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps(readings));
    expect((await petsOf(s.id))[0]).toMatchObject({ status: 'available', story: 'Escrito por una persona.', sex: null });
    expect(await postRow('l1')).toMatchObject({ state: 'published' });
  });

  it('a post saying "¡Luna fue adoptada!" adopts the one animal of that name, and is itself ignored', async () => {
    const { s, source, readings } = await listed();
    source.posts.unshift(post('l2', '¡Luna fue adoptada!', 0));
    readings['¡Luna fue adoptada!'] = reading({ kind: 'adopted', name: 'Luna' });
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps(readings));
    expect((await petsOf(s.id))[0].status).toBe('adopted');
    expect(await postRow('l2')).toMatchObject({ state: 'ignored', reason: 'adopted' });
    expect(await postRow('l1')).toMatchObject({ state: 'ended' });
  });

  it('a goodbye post withdraws the animal as died, never as adopted, and closes its requests', async () => {
    const { s, source, readings } = await listed();
    source.posts.unshift(post('l3', 'Adiós, Luna', 0));
    readings['Adiós, Luna'] = reading({ kind: 'died', name: 'Luna' });
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps(readings));
    expect((await petsOf(s.id))[0]).toMatchObject({ status: 'withdrawn', withdrawn_reason: 'fallecio', adopted_at: null });
    expect(await postRow('l3')).toMatchObject({ state: 'ignored', reason: 'died' });
  });

  it('does not guess when two animals share the name', async () => {
    const { s, source, readings } = await listed();
    await env.DB.prepare("INSERT INTO pets (id, listed_by, shelter_id, place_id, name, status, source_url) VALUES ('twin-' || ?1, ?2, ?1, 'gazcue-distrito-nacional', 'Luna', 'reserved', 'https://www.instagram.com/p/x/')").bind(s.id, s.adder.id).run();
    source.posts.unshift(post('l4', 'Luna adoptada', 0));
    readings['Luna adoptada'] = reading({ kind: 'adopted', name: 'Luna' });
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps(readings));
    expect((await petsOf(s.id)).map((p) => p.status).sort()).toEqual(['available', 'reserved']);
  });

  it('a deleted post takes its animal down, unless another post shows it', async () => {
    const { s, source, readings } = await listed();
    source.posts = [post('l5', 'Luna otra vez', 1), post('l1', 'Luna busca hogar', 3)];
    readings['Luna otra vez'] = reading({ name: 'Luna' });
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps(readings)); // l5 refreshes the same animal
    source.posts = [post('l5', 'Luna otra vez', 1)];
    await check(s.id, source); // l1 is gone, l5 still shows her
    expect((await petsOf(s.id))[0].status).toBe('available');
    source.posts = [post('l6', 'Otra cosa', 0)];
    await check(s.id, source);
    expect((await petsOf(s.id))[0].status).toBe('available'); // missing once could be a page that left it out
    await check(s.id, source);
    expect((await petsOf(s.id))[0].status).toBe('withdrawn');
    expect(await postRow('l5')).toMatchObject({ state: 'ended', reason: 'deleted' });
    expect((await api(`/api/pets/${(await petsOf(s.id))[0].id}`)).status).not.toBe(200);
  });

  it('a draft whose post is deleted is deleted with its photos', async () => {
    const s = await unclaimed();
    const source = feedOf([post('g1', 'Dudoso')]);
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps({ Dudoso: reading({ sure: false }) }));
    const [pet] = await petsOf(s.id);
    const key = (await env.DB.prepare('SELECT r2_key FROM pet_photos WHERE pet_id = ?').bind(pet.id).first<{ r2_key: string }>())!.r2_key;
    source.posts = [post('g2', 'Nada')];
    await check(s.id, source);
    await check(s.id, source);
    expect(await petsOf(s.id)).toEqual([]);
    expect(await env.PHOTOS.head(key)).toBeNull();
  });

  it('an imported animal with no news in 90 days comes down in the morning job', async () => {
    const { s } = await listed();
    await env.DB.prepare("UPDATE pets SET updated_at = ? WHERE shelter_id = ?").bind(daysAgo(91), s.id).run();
    await takeDownStale(env);
    expect((await petsOf(s.id))[0].status).toBe('withdrawn');
  });
});

describe('limits and failures', () => {
  it('leaves a post waiting, uncounted, when the AI allowance is spent', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('a1', 'Luna')]));
    expect(await readWaiting(env, 2, fakeDeps({ Luna: new AllowanceSpent() }))).toBe(0);
    expect(await postRow('a1')).toMatchObject({ state: 'new', attempts: 0, read_at: null });
  });

  it('gives up on a post after three failed tries, each after its lease', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('f1', 'Roto')]));
    const deps = fakeDeps({ Roto: new Error('boom') });
    for (let i = 1; i <= 3; i++) {
      await readWaiting(env, 1, deps);
      expect((await postRow('f1'))!.attempts).toBe(i);
      await env.DB.prepare("UPDATE feed_posts SET read_at = '2020-01-01T00:00:00Z' WHERE id = 'f1' AND state = 'new'").run();
    }
    expect(await postRow('f1')).toMatchObject({ state: 'ignored', reason: 'unreadable', caption: null });
    expect(deps.reads).toHaveLength(3);
  });

  it('reads no more than the day allows', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('q1', 'Luna')]));
    await env.DB.prepare('INSERT INTO feed_posts (id, shelter_id, url, posted_at, caption_hash, state, read_at) SELECT value, ?, value, ?, value, ?, ? FROM generate_series(1, ?)')
      .bind(s.id, daysAgo(2), 'ignored', daysAgo(0), READS_PER_DAY)
      .run()
      .catch(async () => {
        for (let i = 0; i < READS_PER_DAY; i += 50)
          await env.DB.batch(Array.from({ length: 50 }, (_, j) => env.DB.prepare("INSERT INTO feed_posts (id, shelter_id, url, posted_at, caption_hash, state, read_at) VALUES (?, ?, 'u', ?, 'h', 'ignored', ?)").bind(`day-${s.id}-${i + j}`, s.id, daysAgo(2), new Date().toISOString())));
      });
    const deps = fakeDeps({ Luna: reading() });
    expect(await readWaiting(env, 2, deps)).toBe(0);
    expect(deps.reads).toEqual([]);
    await env.DB.prepare("DELETE FROM feed_posts WHERE id LIKE 'day-%'").run(); // the day's count is shared by every test
  });

  it('two steps at once never make two animals from one post', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('o1', 'Luna')]));
    const deps = fakeDeps({ Luna: reading({ name: 'Luna' }) });
    const done = await Promise.all([readWaiting(env, 2, deps), readWaiting(env, 2, deps), readWaiting(env, 2, deps)]);
    expect(done.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await petsOf(s.id)).toHaveLength(1);
  });

  it('a post whose step died is left alone until its lease runs out, then tried again', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('z1', 'Luna')]));
    await env.DB.prepare("UPDATE feed_posts SET read_at = ?, attempts = 1 WHERE id = 'z1'").bind(new Date().toISOString()).run();
    const deps = fakeDeps({ Luna: reading({ name: 'Luna' }) });
    expect(await readWaiting(env, 1, deps)).toBe(0);
    await env.DB.prepare("UPDATE feed_posts SET read_at = ? WHERE id = 'z1'").bind(daysAgo(1)).run();
    expect(await readWaiting(env, 1, deps)).toBe(1);
  });
});

describe('which feeds are read', () => {
  it('skips shelters that have not said yes, removed feeds, and shelters that are not unclaimed or verified', async () => {
    const silent = await unclaimed({ feed: 'no_permission' });
    const removed = await unclaimed({ feed: 'removed' });
    const suspended = await unclaimed({ status: 'suspended' });
    for (const s of [silent, removed, suspended]) await env.DB.prepare("INSERT INTO feed_posts (id, shelter_id, url, posted_at, caption_hash, caption, state) VALUES (?, ?, 'u', ?, 'h', 'Luna', 'new')").bind(`w-${s.id}`, s.id, daysAgo(1)).run();
    const deps = fakeDeps({ Luna: reading() });
    let step = '';
    for (let i = 0; i < 100 && step !== 'idle'; i++) step = await feedStep(env, deps); // everything there is to do
    expect(step).toBe('idle');
    expect(deps.reads).not.toContain('Luna');
    for (const s of [silent, removed, suspended]) expect((await feedRow(s.id)).checked_at).toBeNull();
  });

  it('production without a token reads nothing and does not touch the database', async () => {
    const dead = { prepare: () => { throw new Error('touched D1'); }, batch: () => { throw new Error('touched D1'); } };
    expect(await feedStep({ DB: dead, ENVIRONMENT: 'production' } as never)).toBe('off');
  });

  it('with a token, staging reads Instagram but the sample accounts keep their made-up feed; production has no samples', async () => {
    const asked: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      asked.push(/username\(([^)]+)\)/.exec(new URL(String(url)).searchParams.get('fields')!)![1]);
      return new Response(JSON.stringify({ business_discovery: { username: 'x.y', media: { data: [] } } }));
    });
    const token = { ...env, INSTAGRAM_USER_ID: '1', INSTAGRAM_TOKEN: 't' };
    try {
      expect((await feedSource(token)!(token, 'huellas.sol.ejemplo')).posts.length).toBeGreaterThan(0);
      expect(asked).toEqual([]);
      await feedSource(token)!(token, 'x.y');
      const production = { ...token, ENVIRONMENT: 'production' };
      await feedSource(production)!(production, 'huellas.sol.ejemplo');
    } finally {
      spy.mockRestore();
    }
    expect(asked).toEqual(['x.y', 'huellas.sol.ejemplo']);
  });

  it('checks the feed that has waited longest, and not again within six hours', async () => {
    const a = await unclaimed();
    await env.DB.prepare('UPDATE shelter_feeds SET checked_at = ? WHERE shelter_id = ?').bind(daysAgo(2), a.id).run();
    // The made-up feed serves its own accounts; this handle isn't one, so the check fails and says so.
    expect(await feedStep(env)).toMatch(/checked|read/);
    const row = await env.DB.prepare('SELECT checked_at, last_error FROM shelter_feeds WHERE shelter_id = ?').bind(a.id).first<{ checked_at: string; last_error: string }>();
    if (row!.checked_at > daysAgo(1)) expect(row!.last_error).toBe('not_found');
  });
});

// ---------- Review fixes ----------

describe('the order posts are read in', () => {
  it('reads the oldest first: "Luna fue adoptada", from the same check, ends the Luna listed before it', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('o2', '¡Luna fue adoptada!', 0), post('o1', 'Luna busca hogar', 4)]));
    const deps = fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }), '¡Luna fue adoptada!': reading({ kind: 'adopted', name: 'Luna' }) });
    expect(await readWaiting(env, 2, deps)).toBe(2);
    expect(deps.reads).toEqual(['Luna busca hogar', '¡Luna fue adoptada!']);
    expect((await petsOf(s.id)).map((p) => p.status)).toEqual(['adopted']);
  });

  it('a re-post found with the first one leaves the newest post as the animal\'s source', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('o4', 'Luna sigue esperando', 1), post('o3', 'Luna busca hogar', 9)]));
    const deps = fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }), 'Luna sigue esperando': reading({ name: 'Luna' }) });
    await readWaiting(env, 2, deps);
    const pets = await petsOf(s.id);
    expect(pets).toHaveLength(1);
    expect(pets[0].source_url).toContain('o4');
    expect(pets[0].source_at.slice(0, 10)).toBe(daysAgo(1).slice(0, 10));
  });
});

describe('an animal posted again', () => {
  const first = reading({ name: 'Panda', sex: 'hembra', size: 'pequeno', dewormed: true });
  const second = reading({ name: 'Panda', sex: 'macho', birthDate: '2026-07-01', vaccinated: true });
  /** `old` is read first, then `now` (four days newer, unless the test says otherwise). */
  async function twice(now: ReturnType<typeof reading>, over: { edit?: boolean; days?: number } = {}) {
    const s = await unclaimed();
    const source = feedOf([post(`old-${s.id}`, 'Panda está enferma', 5)]);
    const deps = fakeDeps({ 'Panda está enferma': first, 'Panda ya está listo': now });
    await check(s.id, source);
    await readWaiting(env, 1, deps);
    if (over.edit) await env.DB.prepare("UPDATE pets SET story = 'Escrito por una persona.', updated_at = ? WHERE shelter_id = ?").bind(daysAgo(2), s.id).run();
    source.posts.unshift(post(`now-${s.id}`, 'Panda ya está listo', over.days ?? 1));
    await check(s.id, source);
    await readWaiting(env, 1, deps);
    const pets = await petsOf(s.id);
    expect(pets).toHaveLength(1);
    return pets[0];
  }

  it('is told by its newest post, and what that one leaves out stays', async () => {
    const pet = await twice(second);
    expect(pet).toMatchObject({ sex: 'macho', birth_date: '2026-07-01', size: 'pequeno', vaccinated: 1, dewormed: 1, story: 'Panda ya está listo' });
    expect(pet.source_url).toContain('now-');
  });

  it('keeps what a person changed', async () => {
    expect(await twice(second, { edit: true })).toMatchObject({ sex: 'hembra', vaccinated: 0, story: 'Escrito por una persona.' });
  });

  it('is not changed by a post nobody is sure about', async () => {
    expect(await twice({ ...second, sure: false })).toMatchObject({ sex: 'hembra', vaccinated: 0, story: 'Panda está enferma', status: 'available' });
  });

  it('is not changed by an older post read late, as after a failed try', async () => {
    const pet = await twice(second, { days: 9 });
    expect(pet).toMatchObject({ sex: 'hembra', vaccinated: 0, story: 'Panda está enferma' });
    expect(pet.source_url).toContain('old-');
    expect(pet.source_at.slice(0, 10)).toBe(daysAgo(5).slice(0, 10));
  });
});

describe('trying a post again', () => {
  it('waits ten minutes for the second try and a day for the third, then gives up', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('t1', 'Roto')]));
    const deps = fakeDeps({ Roto: new Error('outage') });
    const at = (ms: number) => env.DB.prepare("UPDATE feed_posts SET read_at = ? WHERE id = 't1'").bind(new Date(Date.now() - ms).toISOString()).run();
    await readWaiting(env, 1, deps);
    await at(5 * 60_000);
    expect(await readWaiting(env, 1, deps)).toBe(0); // still inside the lease
    await at(11 * 60_000);
    expect(await readWaiting(env, 1, deps)).toBe(1);
    expect((await postRow('t1'))!.attempts).toBe(2);
    await at(3 * 3_600_000);
    expect(await readWaiting(env, 1, deps)).toBe(0); // the third try is for tomorrow
    await at(25 * 3_600_000);
    expect(await readWaiting(env, 1, deps)).toBe(1);
    expect(await postRow('t1')).toMatchObject({ state: 'ignored', reason: 'unreadable' });
    expect(deps.reads).toHaveLength(3);
  });

  it('still gives up on a post whose last step died', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('t2', 'Muerto')]));
    await env.DB.prepare("UPDATE feed_posts SET attempts = 3, read_at = ? WHERE id = 't2'").bind(daysAgo(1)).run();
    await readWaiting(env, 1, fakeDeps());
    expect(await postRow('t2')).toMatchObject({ state: 'ignored', reason: 'unreadable' });
  });
});

describe('checking a feed again', () => {
  const pages = (calls: string[]) => {
    const f = (async (_e: unknown, handle: string, o?: { after?: string | null }) => {
      calls.push(o?.after ?? 'first');
      const n = Number(o?.after ?? 0) + 1;
      return { account: { handle, name: 'x', bio: null, website: null }, posts: [post(`pg${n}-${handle}`, `Luna ${n}`, n)], next: n < 3 ? String(n) : null };
    }) as unknown as Parameters<typeof checkFeed>[2];
    return f;
  };

  it('a feed that failed its first check still gets the 60-day look, but one that has posts gets one page', async () => {
    const s = await unclaimed();
    await expect(checkFeed(env, await feedRow(s.id), (async () => { throw new Error('down'); }) as never)).rejects.toThrow();
    expect((await feedRow(s.id)).checked_at).not.toBeNull(); // checked_at is not reset: a broken account must not hog every tick
    const calls: string[] = [];
    await checkFeed(env, await feedRow(s.id), pages(calls));
    expect(calls).toHaveLength(3);
    const later: string[] = [];
    await checkFeed(env, await feedRow(s.id), pages(later));
    expect(later).toHaveLength(1);
  });

  it('follows Instagram\'s pages, which carry a cursor and no link to the next one, back to 60 days', async () => {
    const s = await unclaimed();
    const token = { ...env, INSTAGRAM_USER_ID: '1', INSTAGRAM_TOKEN: 't' };
    /** Serves `total` posts, one a day, 25 to a page, and counts the pages asked for. */
    const pagesRead = async (total: number) => {
      let asked = 0;
      const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
        asked++;
        const from = Number(/after\((\d+)\)/.exec(new URL(String(url)).searchParams.get('fields')!)?.[1] ?? 0);
        const data = Array.from({ length: Math.min(25, total - from) }, (_, i) => ({ id: `${s.id}-${from + i}`, caption: `Luna ${from + i}`, media_type: 'IMAGE', permalink: 'https://www.instagram.com/p/x/', timestamp: daysAgo(from + i + 0.5) }));
        const after = from + 25 < total ? String(from + 25) : undefined;
        return new Response(JSON.stringify({ business_discovery: { username: s.handle, media: { data, paging: { cursors: { after } } } } }));
      });
      try {
        await env.DB.prepare('DELETE FROM feed_posts WHERE shelter_id = ?').bind(s.id).run();
        const found = await checkFeed(token, await feedRow(s.id), readInstagram);
        return { asked, found };
      } finally {
        spy.mockRestore();
      }
    };
    expect(await pagesRead(40)).toEqual({ asked: 2, found: 40 });
    expect(await pagesRead(300)).toEqual({ asked: 3, found: 60 }); // the third page is already past 60 days
  });

  it('reads back to the oldest animal still listed, so an old post edited to "ADOPTADA" or deleted is noticed', async () => {
    const s = await unclaimed();
    const old = [post('b1', 'Nueva', 1)], older = [post('b2', 'Luna busca hogar', 20)], oldest = [post('b3', 'Sol busca hogar', 40)];
    let calls = 0;
    const source = (async (_e: unknown, handle: string, o?: { after?: string | null }) => {
      calls++;
      const n = Number(o?.after ?? 0);
      return { account: { handle, name: 'x', bio: null, website: null }, posts: [old, older, oldest][n], next: n < 2 ? String(n + 1) : null };
    }) as unknown as Parameters<typeof checkFeed>[2];
    const readings = { 'Luna busca hogar': reading({ name: 'Luna' }), 'Sol busca hogar': reading({ name: 'Sol' }), 'Luna ADOPTADA': reading({ kind: 'adopted', name: 'Luna' }) };
    const step = async () => { calls = 0; await checkFeed(env, await feedRow(s.id), source); await readWaiting(env, 3, fakeDeps(readings)); return calls; };
    const status = async () => Object.fromEntries((await petsOf(s.id)).map((p) => [p.name, p.status]));
    await step();
    expect(await status()).toEqual({ Luna: 'available', Sol: 'available' });
    older[0] = post('b2', 'Luna ADOPTADA', 20);
    oldest.pop();
    expect(await step()).toBe(3);
    await step(); // missing twice in a row
    expect(await status()).toEqual({ Luna: 'adopted', Sol: 'withdrawn' });
    expect(await step()).toBe(1); // nobody left on the older pages
  });

  it('a post still waiting takes the newest photo links, because Instagram\'s expire; one already listed is left alone', async () => {
    const s = await unclaimed();
    const [waits, listed] = [`links-${s.id}`, `links-listed-${s.id}`];
    const feed = feedOf([post(waits, 'Perrita espera su lectura', 1, ['https://cdn.example/old.jpg']), post(listed, 'Perrito en adopción', 2, ['https://cdn.example/listed.jpg'])]);
    await checkFeed(env, await feedRow(s.id), feed);
    await env.DB.prepare("UPDATE feed_posts SET state = 'published', media = NULL WHERE id = ?").bind(listed).run();

    feed.posts = [post(waits, 'Perrita espera su lectura', 1, ['https://cdn.example/new.jpg']), post(listed, 'Perrito en adopción', 2, ['https://cdn.example/listed-2.jpg'])];
    await checkFeed(env, await feedRow(s.id), feed);
    expect(await postRow(waits)).toMatchObject({ state: 'new', media: '["https://cdn.example/new.jpg"]' });
    expect(await postRow(listed)).toMatchObject({ state: 'published', media: null });
  });

  it('a post missing from one check stays; seen again, it is forgiven; missing twice in a row, it is gone', async () => {
    const s = await unclaimed();
    const source = feedOf([post('m1', 'Luna busca hogar', 3), post('m2', 'Otro', 2)]);
    await check(s.id, source);
    await readWaiting(env, 2, fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }) }));
    source.posts = [post('m2', 'Otro', 2)];
    await check(s.id, source);
    expect((await postRow('m1'))!.missing_at).not.toBeNull();
    expect((await petsOf(s.id))[0].status).toBe('available');
    source.posts = [post('m1', 'Luna busca hogar', 3), post('m2', 'Otro', 2)];
    await check(s.id, source);
    expect((await postRow('m1'))!.missing_at).toBeNull();
    source.posts = [post('m2', 'Otro', 2)];
    await check(s.id, source);
    await check(s.id, source);
    expect((await petsOf(s.id))[0].status).toBe('withdrawn');
    expect(await postRow('m1')).toMatchObject({ state: 'ended', reason: 'deleted' });
  });
});

describe('a shelter with two accounts', () => {
  /** What each account serves, page by page; an Error is what Instagram answers for it. */
  const accounts = (by: Record<string, FeedPost[][] | Error>) =>
    (async (_e: unknown, handle: string, o?: { after?: string | null }) => {
      const pages = by[handle], n = Number(o?.after ?? 0);
      if (pages instanceof Error) throw pages;
      return { account: { handle, name: 'x', bio: null, website: null }, posts: pages[n], next: n + 1 < pages.length ? String(n + 1) : null };
    }) as ReadFeed;
  const addSecond = (id: string, handle: string) => env.DB.prepare('UPDATE shelter_feeds SET second_handle = ? WHERE shelter_id = ?').bind(handle, id).run();
  const readings = { 'Tito busca hogar': reading({ name: 'Tito' }), 'Tito sigue esperando': reading({ name: 'Tito' }), 'Luna en adopción': reading({ name: 'Luna' }), 'Luna ADOPTADA': reading({ kind: 'adopted', name: 'Luna' }) };

  it('reads both, the one added later back to 60 days too, and an animal on both is one listing', async () => {
    const s = await unclaimed();
    const by = { [s.handle]: [[post('a1', 'Tito busca hogar', 5)]], 'adopciones.ejemplo': [[post('a2', 'Tito sigue esperando', 3)], [post('a3', 'Luna en adopción', 40)]] };
    const step = async () => { const found = await checkFeed(env, await feedRow(s.id), accounts(by)); await readWaiting(env, 3, fakeDeps(readings)); return found; };
    const status = async () => Object.fromEntries((await petsOf(s.id)).map((p) => [p.name, p.status]));
    expect(await step()).toBe(1);
    await addSecond(s.id, 'adopciones.ejemplo');
    expect(await step()).toBe(2);
    expect(await petsOf(s.id)).toHaveLength(2);
    expect(await status()).toEqual({ Tito: 'available', Luna: 'available' });
    expect([(await postRow('a1'))!.account, (await postRow('a3'))!.account]).toEqual([null, 'adopciones.ejemplo']);
    expect(await step()).toBe(0); // the same posts again are not new

    by['adopciones.ejemplo'][1] = [post('a3', 'Luna ADOPTADA', 40)];
    await step();
    expect(await status()).toEqual({ Tito: 'available', Luna: 'adopted' });
  });

  it('a post gone from one takes its animal down and leaves the other\'s alone, and one that fails doesn\'t stop the first', async () => {
    const s = await unclaimed();
    await addSecond(s.id, 'adopciones.2.ejemplo');
    const by: Record<string, FeedPost[][] | Error> = { [s.handle]: [[post('g1', 'Tito busca hogar', 5), post('g2', 'Otra cosa', 2)]], 'adopciones.2.ejemplo': [[post('g3', 'Luna en adopción', 10)]] };
    const step = async () => { await checkFeed(env, await feedRow(s.id), accounts(by)); await readWaiting(env, 3, fakeDeps(readings)); };
    const status = async () => Object.fromEntries((await petsOf(s.id)).map((p) => [p.name, p.status]));
    await step();
    by[s.handle] = [[post('g2', 'Otra cosa', 2)]];
    await step();
    await step(); // missing twice in a row
    expect(await status()).toEqual({ Tito: 'withdrawn', Luna: 'available' });

    by[s.handle] = [[post('g4', 'Tito sigue esperando', 1), post('g2', 'Otra cosa', 2)]];
    by['adopciones.2.ejemplo'] = new FeedError('not_found');
    await expect(step()).rejects.toThrow();
    expect(await postRow('g4')).toMatchObject({ state: 'new' });
    expect(await env.DB.prepare('SELECT last_error FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first()).toEqual({ last_error: 'not_found' });
    expect(await status()).toMatchObject({ Luna: 'available' });
  });
});

describe('animals held in review', () => {
  async function held() {
    const s = await unclaimed();
    const source = feedOf([post('h1', 'Luna busca hogar', 3)]);
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }) }));
    await env.DB.prepare("UPDATE pets SET status = 'in_review', review_from = 'available', review_reason = 'dinero', review_words = '[]', review_at = ? WHERE shelter_id = ?").bind(daysAgo(1), s.id).run();
    return { s, source };
  }
  const adoptedPost = (caption: string, kind: 'adopted' | 'died') => fakeDeps({ [caption]: reading({ kind, name: 'Luna' }) });

  it.each([['adopted', 'adopted', null], ['died', 'withdrawn', 'fallecio']] as const)('a post saying the animal %s reaches it', async (kind, status, why) => {
    const { s, source } = await held();
    const caption = kind === 'adopted' ? 'Luna fue adoptada' : 'Adiós Luna';
    source.posts.unshift(post('h2', caption, 0));
    await check(s.id, source);
    await readWaiting(env, 1, adoptedPost(caption, kind));
    expect((await petsOf(s.id))[0]).toMatchObject({ status, withdrawn_reason: why, review_from: null, review_reason: null });
  });

  it('a re-post makes no duplicate, and a deleted post takes it down', async () => {
    const { s, source } = await held();
    source.posts = [post('h3', 'Luna otra vez', 0), post('h1', 'Luna busca hogar', 3)];
    await check(s.id, source);
    await readWaiting(env, 1, fakeDeps({ 'Luna otra vez': reading({ name: 'Luna' }) }));
    expect(await petsOf(s.id)).toHaveLength(1);
    expect((await petsOf(s.id))[0].status).toBe('in_review');
    source.posts = [post('h9', 'Nada', 0)];
    await check(s.id, source);
    await check(s.id, source);
    expect((await petsOf(s.id))[0].status).toBe('withdrawn');
  });

  it('the 90-day rule takes it down too', async () => {
    const { s } = await held();
    await env.DB.prepare('UPDATE pets SET updated_at = ? WHERE shelter_id = ?').bind(daysAgo(91), s.id).run();
    await takeDownStale(env);
    expect((await petsOf(s.id))[0].status).toBe('withdrawn');
  });
});

describe('copies of Instagram photos', () => {
  const get = (key: string) => exports.default.fetch(new Request(`http://example.test/api/photos/${encodeURIComponent(key)}`));

  it('are kept under feeds/ and served for a day, while uploads are served for a year', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('f1', 'Luna busca hogar')]));
    await readWaiting(env, 1, fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }) }));
    const photo = (await env.DB.prepare('SELECT r2_key, thumb_key FROM pet_photos WHERE pet_id = (SELECT id FROM pets WHERE shelter_id = ?)').bind(s.id).first<{ r2_key: string; thumb_key: string }>())!;
    expect(photo.r2_key).toMatch(/^feeds\/[a-z0-9-]+\/[0-9a-f]{32}\.webp$/);
    expect(photo.thumb_key).toMatch(/^feeds\//);
    for (const key of [photo.r2_key, photo.thumb_key]) {
      const res = await get(key);
      expect([res.status, res.headers.get('Cache-Control')]).toEqual([200, 'public, max-age=86400']);
    }
    const upload = `pets/${crypto.randomUUID()}/${'a'.repeat(32)}.webp`;
    await env.PHOTOS.put(upload, new Uint8Array([1]));
    expect((await get(upload)).headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('all go, rows then R2, 30 days after an imported animal is withdrawn; adopted ones and recent ones stay', async () => {
    const s = await unclaimed();
    const add = async (status: string, when: string | null, column: 'withdrawn_at' | 'adopted_at') => {
      const id = crypto.randomUUID();
      await env.DB.prepare(`INSERT INTO pets (id, listed_by, shelter_id, place_id, name, status, source_url, ${column}) VALUES (?, ?, ?, 'gazcue-distrito-nacional', 'X', ?, 'https://www.instagram.com/p/x/', ?)`).bind(id, s.adder.id, s.id, status, when).run();
      const keys = [`feeds/${id}/${'b'.repeat(32)}.webp`, `feeds/${id}/${'c'.repeat(32)}.webp`];
      for (const [i, k] of keys.entries()) {
        await env.PHOTOS.put(k, new Uint8Array([1]));
        await env.DB.prepare('INSERT INTO pet_photos (id, pet_id, r2_key, position) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), id, k, i).run();
      }
      return { id, keys };
    };
    const old = await add('withdrawn', daysAgo(31), 'withdrawn_at');
    const recent = await add('withdrawn', daysAgo(5), 'withdrawn_at');
    const adopted = await add('adopted', daysAgo(31), 'adopted_at');
    await trimPhotos(env);
    const left = async (id: string) => (await env.DB.prepare('SELECT count(*) AS n FROM pet_photos WHERE pet_id = ?').bind(id).first<{ n: number }>())!.n;
    expect([await left(old.id), await left(recent.id), await left(adopted.id)]).toEqual([0, 2, 2]);
    expect(await env.PHOTOS.head(old.keys[0])).toBeNull();
    expect(await env.PHOTOS.head(recent.keys[0])).not.toBeNull();
    expect(await env.PHOTOS.head(adopted.keys[1])).not.toBeNull();
  });
});

describe('stopping', () => {
  const states = async (shelter: string) => (await env.DB.prepare('SELECT id, state, caption, media FROM feed_posts WHERE shelter_id = ? ORDER BY id').bind(shelter).all()).results;
  const animals = async (shelter: string) => Object.fromEntries((await petsOf(shelter)).map((p) => [p.name, p.status]));

  it('forgets what was not published, drafts with their photos included, and finds it again after a new yes', async () => {
    const s = await unclaimed();
    const source = feedOf([post('s4', 'Nadie la ha leído', 10), post('s3', 'Sol busca hogar', 20), post('s2', 'Una dudosa', 30), post('s1', 'Luna busca hogar', 40)]);
    const deps = fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }), 'Sol busca hogar': reading({ name: 'Sol' }), 'Una dudosa': reading({ name: 'Duda', sure: false }), 'Sol ADOPTADO': reading({ kind: 'adopted', name: 'Sol' }) });
    await check(s.id, source);
    await readWaiting(env, 3, deps);
    source.posts[1] = post('s3', 'Sol ADOPTADO', 20);
    await check(s.id, source); // an edit nobody has read
    expect(await animals(s.id)).toEqual({ Luna: 'available', Sol: 'available', Duda: 'draft' });
    const photo = (await env.DB.prepare("SELECT r2_key FROM pet_photos WHERE pet_id = (SELECT id FROM pets WHERE shelter_id = ? AND status = 'draft')").bind(s.id).first<{ r2_key: string }>())!.r2_key;
    expect(await env.PHOTOS.head(photo)).not.toBeNull();

    await stopReading(env, s.id);
    expect(await animals(s.id)).toEqual({ Luna: 'available', Sol: 'available' });
    expect(await env.PHOTOS.head(photo)).toBeNull();
    expect(await states(s.id)).toEqual(['s1', 's3'].map((id) => ({ id, state: 'published', caption: null, media: null })));
    expect(await env.DB.prepare('SELECT status, checked_at FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first()).toEqual({ status: 'no_permission', checked_at: null });
    expect(await check(s.id, source)).toBe(0);

    await env.DB.prepare("UPDATE shelter_feeds SET status = 'active' WHERE shelter_id = ?").bind(s.id).run();
    expect(await check(s.id, source)).toBe(2);
    await readWaiting(env, 4, deps);
    expect(await animals(s.id)).toEqual({ Luna: 'available', Sol: 'adopted', Duda: 'draft' });
  });

  it('a check in progress adds nothing, not even its error', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('f1', 'Luna busca hogar', 3)]));
    await readWaiting(env, 1, fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }) }));
    const late: ReadFeed = async (_env, handle) => {
      await stopReading(env, s.id);
      return { account: { handle, name: null, bio: null, website: null }, posts: [post('f2', 'Nueva', 1), post('f1', 'Luna, texto nuevo', 3)], next: null };
    };
    await checkFeed(env, await feedRow(s.id), late);
    expect(await states(s.id)).toEqual([{ id: 'f1', state: 'published', caption: null, media: null }]);

    await env.DB.prepare("UPDATE shelter_feeds SET status = 'active' WHERE shelter_id = ?").bind(s.id).run();
    const failing: ReadFeed = async () => { await stopReading(env, s.id); throw new FeedError('later'); };
    await expect(checkFeed(env, await feedRow(s.id), failing)).rejects.toThrow();
    expect(await env.DB.prepare('SELECT last_error FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first()).toEqual({ last_error: null });
  });

  it('a post being read becomes nothing and leaves no photos', async () => {
    const s = await unclaimed();
    await check(s.id, feedOf([post('g1', 'Luna busca hogar')]));
    const kept = async () => (await env.PHOTOS.list({ prefix: 'feeds/' })).objects.length;
    const before = await kept();
    const deps = fakeDeps({ 'Luna busca hogar': reading({ name: 'Luna' }) });
    await readWaiting(env, 1, { ...deps, read: async (e, p) => { await stopReading(env, s.id); return deps.read(e, p); } });
    expect(await petsOf(s.id)).toEqual([]);
    expect(await kept()).toBe(before);
  });
});

describe('a claim', () => {
  it('asks Instagram for the bio and nothing else', async () => {
    let asked = '';
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      asked = new URL(String(url)).searchParams.get('fields')!;
      return new Response(JSON.stringify({ business_discovery: { username: 'x.y', biography: 'Rescate PA-ABCDE' } }));
    });
    try {
      expect(await readInstagram({ ...env, INSTAGRAM_USER_ID: '1', INSTAGRAM_TOKEN: 't' }, 'x.y', { claimCode: 'PA-ABCDE' })).toMatchObject({ account: { bio: 'Rescate PA-ABCDE' }, posts: [] });
    } finally {
      spy.mockRestore();
    }
    expect(asked).toBe('business_discovery.username(x.y){username,biography}');
  });
});

describe('waiting on other people\'s servers', () => {
  it('gives up on a slow Instagram call and a slow photo download after 10 seconds', async () => {
    const calls: (AbortSignal | null | undefined)[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
      calls.push(init?.signal);
      return new Response(JSON.stringify({ business_discovery: { username: 'x.y', media: { data: [] } } }), { status: init?.signal ? 200 : 500 });
    });
    try {
      await readInstagram({ ...env, INSTAGRAM_USER_ID: '1', INSTAGRAM_TOKEN: 't' }, 'x.y');
      await makeImage(env, 'https://example.test/a.jpg').catch(() => null);
    } finally {
      spy.mockRestore();
    }
    expect(calls).toHaveLength(2);
    for (const signal of calls) expect(signal).toBeInstanceOf(AbortSignal);
  });
});
