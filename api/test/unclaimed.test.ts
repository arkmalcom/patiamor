import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetCatalogVersion } from '../src/cache';
import { unclaimed } from './feed-helpers';
import { api, ORIGIN, signIn } from './helpers';

// Unclaimed shelters (docs/aggregator.md): made from an Instagram account, their animals are public but nobody
// there reads requests, donations, help cases or lost and found posts; admins look after them; a shelter that
// asks to leave is gone at once.

const GAZCUE = '?lat=18.47&lng=-69.9';
/** Makes an imported animal a draft in the review queue. Returns its post. */
async function inReview(shelterId: string, petId: string) {
  await env.DB.batch([
    env.DB.prepare("UPDATE pets SET status = 'draft', published_at = NULL WHERE id = ?").bind(petId),
    env.DB.prepare("INSERT INTO feed_posts (id, shelter_id, url, posted_at, caption, caption_hash, state, reason, pet_id) VALUES ('post-' || ?1, ?2, 'u', '2026-12-01T00:00:00Z', 'Un texto', 'h', 'review', 'unsure', ?1)").bind(petId, shelterId),
  ]);
  return `post-${petId}`;
}
/** An imported animal whose post said little: no sex, size, energy or age. */
async function imported(shelter: { id: string; adder: { id: string } }, name = 'Sin Datos', over = '') {
  const id = `imp-${crypto.randomUUID().slice(0, 8)}`;
  await env.DB.prepare(
    `INSERT INTO pets (id, listed_by, shelter_id, place_id, name, status, story, published_at, source_url, source_at ${over ? ', ' + over.split('=')[0] : ''}) VALUES (?, ?, ?, 'gazcue-distrito-nacional', ?, 'available', '', '2026-12-01T00:00:00Z', ?, '2026-12-01T00:00:00Z' ${over ? ', ' + over.split('=')[1] : ''})`,
  ).bind(id, shelter.adder.id, shelter.id, name, `https://www.instagram.com/p/${id}/`).run();
  await env.DB.prepare("INSERT INTO pet_photos (id, pet_id, r2_key, position) VALUES (?, ?, ?, 0)").bind(`ph-${id}`, id, `static:/perros/${id}.jpg`).run();
  return id;
}
const inList = async (id: string) => ((await api(`/api/pets${GAZCUE}`)).json.pets as { id: string }[]).some((p) => p.id === id);
beforeEach(() => forgetCatalogVersion());

describe('an unclaimed shelter and its animals', () => {
  it('shows animals with only what is known, credited to the post, and sends requests to Instagram', async () => {
    const s = await unclaimed();
    const id = await imported(s, 'Pelusita');
    const list = (await api(`/api/pets${GAZCUE}`)).json.pets.find((p: { id: string }) => p.id === id);
    expect(list).toMatchObject({ sex: null, size: null, energy: null, birthDate: null, requests: 'external', health: { vaccinated: null, sterilized: null, dewormed: null }, lister: { type: 'shelter', id: s.id, claimed: false } });
    const pet = (await api(`/api/pets/${id}`)).json.pet;
    expect(pet).toMatchObject({ source: { url: expect.stringContaining('instagram.com/p/') }, lister: { instagram: s.handle, donation: null, claimed: false, slug: s.id }, adoptionFeeDop: null });
    expect(pet.sex).toBeNull();
    // Found by name, listed in the sitemap, and its link preview doesn't trip on the unknowns.
    expect((await api('/api/pets/find?q=pelusita')).json.pets.map((p: { id: string }) => p.id)).toContain(id);
    const site = await env.ASSETS ? await (await import('cloudflare:workers')).exports.default.fetch(new Request(`${ORIGIN}/sitemap.xml`)) : null;
    const xml = await site!.text();
    expect(xml).toContain(`/mascota/${id}<`);
    expect(xml).toContain(`/refugios/${s.id}<`);
    const share = await (await import('cloudflare:workers')).exports.default.fetch(new Request(`${ORIGIN}/mascota/${id}`));
    expect(await share.text()).toContain('Pelusita busca familia');
  });

  it('takes no adoption or foster requests: 409 contact_shelter', async () => {
    const s = await unclaimed();
    const id = await imported(s);
    const adopter = await signIn();
    const form = { petId: id, answers: { space: 'si', time: 'si', cost: 'si' }, name: 'Ana Pérez', pref: 'whatsapp', phone: '809-555-1234', consent: true };
    expect((await api('/api/requests', { method: 'POST', cookie: adopter.cookie, body: form })).json).toEqual({ error: 'contact_shelter' });
    expect((await api('/api/requests', { method: 'POST', cookie: adopter.cookie, body: { ...form, kind: 'foster', fosterLength: 'un_mes' } })).json).toEqual({ error: 'contact_shelter' });
  });

  it('has no help cases, lost and found posts or donation accounts, even for an admin', async () => {
    const s = await unclaimed();
    const { cookie } = await signIn({ admin: true });
    const kase = await api(`/api/portal/shelters/${s.id}/cases`, { method: 'POST', cookie, body: { species: 'perro', name: 'Luna', need: 'cirugia', story: 'x'.repeat(60) } });
    const lost = await api(`/api/portal/shelters/${s.id}/lost`, { method: 'POST', cookie, body: { kind: 'perdido', species: 'perro', description: 'x'.repeat(40), placeId: 'gazcue-distrito-nacional', seenOn: new Date().toISOString().slice(0, 10) } });
    expect(kase.json).toEqual({ error: 'shelter_not_verified' });
    expect(lost.json).toEqual({ error: 'shelter_not_verified' });
    expect((await api(`/api/portal/shelters/${s.id}/donation`, { method: 'PUT', cookie, body: { accounts: [] } })).status).toBe(404);
  });

  it('is listed with its page, and its page shows no phone, hours or donation', async () => {
    const s = await unclaimed();
    await env.DB.prepare("UPDATE shelters SET phone = '+18095550101', visit_hours = 'Siempre' WHERE id = ?").bind(s.id).run();
    const id = await imported(s);
    const all = (await api('/api/shelters')).json.shelters as { id: string; status: string; instagram: string; animals: number; slug: string }[];
    expect(all.find((x) => x.id === s.id)).toMatchObject({ status: 'unclaimed', instagram: s.handle, animals: 1, slug: s.id });
    const page = (await api(`/api/shelters/${s.id}`)).json;
    expect(page.shelter).toMatchObject({ status: 'unclaimed', instagram: s.handle, phone: null, visitHours: null, donation: null, checkedAt: null });
    expect(page.pets.map((p: { id: string }) => p.id)).toEqual([id]);
    // Both say when its posts were last read; a check that failed read nothing.
    for (const [error, checkedAt] of [['not_found', null], [null, '2026-12-20T00:00:00Z']]) {
      await env.DB.batch([
        env.DB.prepare("UPDATE shelter_feeds SET checked_at = '2026-12-20T00:00:00Z', last_error = ? WHERE shelter_id = ?").bind(error, s.id),
        env.DB.prepare('UPDATE catalog_version SET v = v + 1'),
      ]);
      forgetCatalogVersion();
      expect((await api(`/api/shelters/${s.id}`)).json.shelter.checkedAt).toBe(checkedAt);
      expect((await api('/api/shelters')).json.shelters.find((x: { id: string }) => x.id === s.id).checkedAt).toBe(checkedAt);
    }
    expect((await api('/api/shelters/no-existe')).status).toBe(404);
    const preview = await (await import('cloudflare:workers')).exports.default.fetch(new Request(`${ORIGIN}/refugios/${s.id}`));
    expect(await preview.text()).toContain(`Refugio ${s.id}`);
  });

  it('is listed with its place even when that place is only in the database, not in the bundled list', async () => {
    const s = await unclaimed();
    await env.DB.prepare("INSERT OR IGNORE INTO places (id, name, search_name, aliases, kind, municipality, province, lat, lng) VALUES ('solo-en-la-base', 'Solo en la Base', 'solo en la base', '[]', 'sector', 'Azua', 'Azua', 18.45, -70.73)").run();
    await env.DB.prepare("UPDATE shelters SET place_id = 'solo-en-la-base' WHERE id = ?").bind(s.id).run();
    const all = (await api('/api/shelters')).json.shelters as { id: string; place: unknown }[];
    const place = { id: 'solo-en-la-base', name: 'Solo en la Base', municipality: 'Azua', province: 'Azua', lat: 18.45, lng: -70.73 };
    expect(all.find((x) => x.id === s.id)!.place).toEqual(place);
    expect((await api(`/api/shelters/${s.id}`)).json.shelter.place).toEqual(place);
  });

  it('vanishes everywhere once suspended, as when a shelter asks to leave', async () => {
    const s = await unclaimed();
    const id = await imported(s, 'Fantasma');
    expect(await inList(id)).toBe(true);
    await env.DB.prepare("UPDATE shelters SET status = 'suspended' WHERE id = ?").bind(s.id).run();
    forgetCatalogVersion();
    expect(await inList(id)).toBe(false);
    expect((await api(`/api/pets/${id}`)).status).toBe(404);
    expect((await api('/api/pets/find?q=fantasma')).json.pets).toEqual([]);
    expect((await api(`/api/shelters/${s.id}`)).status).toBe(404);
    expect(((await api('/api/shelters')).json.shelters as { id: string }[]).some((x) => x.id === s.id)).toBe(false);
    const { exports } = await import('cloudflare:workers');
    const xml = await (await exports.default.fetch(new Request(`${ORIGIN}/sitemap.xml`))).text();
    expect(xml).not.toContain(id);
    expect(xml).not.toContain(`/refugios/${s.id}<`);
    expect((await exports.default.fetch(new Request(`${ORIGIN}/mascota/${id}`))).status).toBe(404);
    expect((await exports.default.fetch(new Request(`${ORIGIN}/refugios/${s.id}`))).status).toBe(404);
  });

  it('shows animals with every trait unknown without breaking list, search, sitemap or preview', async () => {
    const s = await unclaimed();
    const id = await imported(s, 'Misterio');
    const pet = (await api(`/api/pets/${id}`)).json.pet;
    expect(pet).toMatchObject({ sex: null, size: null, energy: null, birthDate: null, goodWith: { kids: null, dogs: null, cats: null } });
    expect((await api(`/api/pets/find?q=misterio`)).json.pets).toHaveLength(1);
  });
});

describe('who can look after one', () => {
  it('admins can, as maintainers: they edit an imported animal and set unknowns to null, but not owner-only settings', async () => {
    const s = await unclaimed();
    const id = await imported(s);
    const { cookie } = await signIn({ admin: true });
    const get = (await api(`/api/portal/pets/${id}`, { cookie })).json;
    expect(get.shelter.role).toBe('maintainer');
    expect(get.pet.imported).toMatchObject({ url: expect.stringContaining('instagram.com'), reason: null });
    const put = await api(`/api/portal/pets/${id}`, { method: 'PUT', cookie, body: { species: 'perro', name: 'Con Nombre', sex: null, size: null, energy: null, birthDate: null, story: '', health: {}, goodWith: {} } });
    expect(put.status).toBe(200);
    expect((await api(`/api/pets/${id}`)).json.pet.name).toBe('Con Nombre');
    expect((await api(`/api/portal/shelters/${s.id}/pets`, { cookie })).json.pets[0].imported).toMatchObject({ url: expect.any(String) });
    expect((await api(`/api/portal/shelters/${s.id}`, { cookie })).json.shelter.feed).toMatchObject({ handle: s.handle, status: 'active' });
    for (const [path, body] of [['donation', { accounts: [] }], ['phone', { phone: '809-555-1234' }], ['feed', { active: false }]] as const)
      expect((await api(`/api/portal/shelters/${s.id}/${path}`, { method: 'PUT', cookie, body })).status).toBe(404);
    // "Se fue a casa" works for them.
    expect((await api(`/api/portal/pets/${id}/adopted`, { method: 'POST', cookie, body: {} })).json.pet.status).toBe('adopted');
  });

  it('nobody else can, and a verified shelter is not theirs to touch', async () => {
    const s = await unclaimed();
    const id = await imported(s);
    const other = await signIn();
    expect((await api(`/api/portal/pets/${id}`, { cookie: other.cookie })).status).toBe(404);
    const verified = await unclaimed({ status: 'verified' });
    const admin = await signIn({ admin: true });
    expect((await api(`/api/portal/shelters/${verified.id}`, { cookie: admin.cookie })).status).toBe(404);
  });

  it('answers 404 to anyone who is not an admin on every admin route of the feeds', async () => {
    const user = await signIn();
    for (const [method, path] of [['GET', '/api/admin/feeds'], ['POST', '/api/admin/feeds'], ['PUT', '/api/admin/feeds/x'], ['POST', '/api/admin/feeds/x/ask'], ['POST', '/api/admin/feeds/x/check'], ['POST', '/api/admin/feeds/x/remove'], ['POST', '/api/admin/posts/x/publish'], ['POST', '/api/admin/posts/x/discard'], ['POST', '/api/admin/claims/x'], ['POST', '/api/admin/accounts/x/confirm']])
      expect((await api(path, { method, cookie: user.cookie, ...(method === 'GET' ? {} : { body: {} }) })).status, `${method} ${path}`).toBe(404);
    expect((await api('/api/admin/feeds')).status).toBe(404);
  });
});

describe('the admin console for feeds', () => {
  const PLACE = 'gazcue-distrito-nacional';

  it('adds a shelter it may not read yet: its page and its Instagram link are there, its posts are not', async () => {
    const { cookie } = await signIn({ admin: true });
    const add = (body: Record<string, unknown>) => api('/api/admin/feeds', { method: 'POST', cookie, body });
    expect((await add({ handle: 'no es un handle!', name: 'Casa Sin Permiso', placeId: PLACE })).json).toEqual({ error: 'invalid_handle' });
    expect((await add({ handle: 'sin.permiso.ejemplo', placeId: PLACE })).json).toEqual({ error: 'invalid_name' });
    expect((await add({ handle: 'sin.permiso.ejemplo', name: 'Casa Sin Permiso', placeId: 'no-existe' })).json).toEqual({ error: 'invalid_place' });
    const made = await add({ handle: 'https://www.instagram.com/Sin.Permiso.Ejemplo/', name: 'Casa Sin Permiso', placeId: PLACE });
    expect(made.status).toBe(201);
    expect(made.json.feed).toMatchObject({ handle: 'sin.permiso.ejemplo', name: 'Casa Sin Permiso', shelterStatus: 'unclaimed', status: 'no_permission', checkedAt: null });
    expect((await add({ handle: '@sin.permiso.ejemplo', name: 'Otra vez', placeId: PLACE })).json).toEqual({ error: 'already_added' });
    await env.DB.prepare("UPDATE shelter_feeds SET second_handle = 'sin.permiso.2.ejemplo' WHERE handle = 'sin.permiso.ejemplo'").run();
    expect((await add({ handle: '@sin.permiso.2.ejemplo', name: 'Otra vez', placeId: PLACE })).json).toEqual({ error: 'already_added' });

    const { shelterId: id, slug } = made.json.feed;
    expect((await api(`/api/shelters/${slug}`)).json).toMatchObject({ shelter: { status: 'unclaimed', instagram: 'sin.permiso.ejemplo', checkedAt: null }, pets: [] });
    expect((await api(`/api/admin/feeds/${id}/check`, { method: 'POST', cookie, body: {} })).json).toEqual({ error: 'not_active' });
    expect((await api(`/api/admin/feeds/${id}`, { method: 'PUT', cookie, body: { status: 'removed' } })).json).toEqual({ error: 'invalid_status' });
  });

  it('starts reading only with a note of who said yes, keeps a record of it, and once stopped needs a new one', async () => {
    const { cookie, id: adminId } = await signIn({ admin: true });
    const s = await unclaimed({ feed: 'no_permission' });
    const put = (body: Record<string, unknown>) => api(`/api/admin/feeds/${s.id}`, { method: 'PUT', cookie, body });
    expect((await put({ status: 'active' })).json).toEqual({ error: 'note_required' });
    expect((await put({ status: 'active', note: '  ' })).json).toEqual({ error: 'note_required' });
    expect((await put({ note: 'Le escribimos el lunes.' })).json.feed).toMatchObject({ status: 'no_permission', note: 'Le escribimos el lunes.' });
    expect((await put({ status: 'active' })).json).toEqual({ error: 'note_required' }); // an older note isn't the yes
    expect((await put({ status: 'active', note: 'Marta dijo que sí por WhatsApp.' })).json.feed).toMatchObject({ status: 'active', note: 'Marta dijo que sí por WhatsApp.' });
    expect(await env.DB.prepare('SELECT added_by FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first()).toEqual({ added_by: adminId });
    expect(await env.DB.prepare("SELECT note FROM admin_actions WHERE subject_id = ? AND action = 'feed.permission'").bind(s.id).first()).toEqual({ note: 'Marta dijo que sí por WhatsApp.' });
    // Stopped, the drafts it left can't be published any more.
    const draft = await inReview(s.id, await imported(s));
    expect((await put({ status: 'no_permission' })).json.feed).toMatchObject({ status: 'no_permission', review: 0, note: 'Marta dijo que sí por WhatsApp.' });
    expect((await api(`/api/admin/posts/${draft}/publish`, { method: 'POST', cookie, body: {} })).status).toBe(404);
    expect((await put({ status: 'active' })).json).toEqual({ error: 'note_required' });
  });

  it('keeps track of asking for that yes: the message, when it was sent, and a no', async () => {
    const { cookie } = await signIn({ admin: true });
    const s = await unclaimed({ feed: 'no_permission' });
    const next = await unclaimed({ feed: 'no_permission' });
    const ask = (body: Record<string, unknown>) => api(`/api/admin/feeds/${s.id}/ask`, { method: 'POST', cookie, body });
    const put = (body: Record<string, unknown>) => api(`/api/admin/feeds/${s.id}`, { method: 'PUT', cookie, body });
    const { feeds } = (await api('/api/admin/feeds', { cookie })).json as { feeds: { shelterId: string }[] };
    // In the order they were added, which is the order to write to them.
    expect(feeds.filter((f) => [s.id, next.id].includes(f.shelterId))).toMatchObject([{ shelterId: s.id, message: null, wroteAt: null, declinedAt: null }, { shelterId: next.id }]);

    expect((await ask({})).json).toEqual({ error: 'invalid_request' });
    expect((await ask({ wrote: true, message: ' ¡Hola!\n\n¿Nos dan permiso? ' })).json.feed).toMatchObject({ message: '¡Hola!\n\n¿Nos dan permiso?', wroteAt: expect.any(String), status: 'no_permission' });
    expect((await ask({ wrote: false })).json.feed).toMatchObject({ message: '¡Hola!\n\n¿Nos dan permiso?', wroteAt: null });
    expect((await ask({ declined: true })).json.feed).toMatchObject({ declinedAt: expect.any(String), status: 'no_permission' });
    expect((await ask({ declined: false })).json.feed).toMatchObject({ declinedAt: null });

    // After the yes there is nothing left to ask, and taking it back is a no.
    expect((await put({ status: 'active', note: 'Por Instagram, el 26 de diciembre.' })).json.feed).toMatchObject({ status: 'active' });
    expect((await ask({ wrote: true })).json).toEqual({ error: 'not_found' });
    expect((await put({ status: 'no_permission' })).json.feed).toMatchObject({ declinedAt: expect.any(String) });
  });

  it('adds a shelter that already said yes, and its first check fills the page from its bio', async () => {
    const { cookie } = await signIn({ admin: true });
    const add = (body: Record<string, unknown>) => api('/api/admin/feeds', { method: 'POST', cookie, body });
    const casa = { handle: '@Casa.Palma.Ejemplo', name: 'Casa de la Palma', placeId: PLACE, permitted: true };
    expect((await add(casa)).json).toEqual({ error: 'note_required' });
    const made = await add({ ...casa, note: 'Dieron permiso por mensaje.' });
    expect(made.json.feed).toMatchObject({ handle: 'casa.palma.ejemplo', status: 'active', note: 'Dieron permiso por mensaje.', published: 0, review: 0, waiting: 0 });
    const { shelterId: id, slug } = made.json.feed;
    const checked = (await api(`/api/admin/feeds/${id}/check`, { method: 'POST', cookie, body: {} })).json;
    expect(checked.found).toBe(2);
    const { description } = (await api(`/api/shelters/${slug}`)).json.shelter;
    expect(description).toContain('San Cristóbal');
    // The bio's phone number is not copied into the page: it would send people to call a shelter nobody here has checked.
    expect(description).not.toMatch(/809|Escríbenos/);
    expect((await api('/api/admin/feeds', { cookie })).json.feeds.find((f: { shelterId: string }) => f.shelterId === id)).toMatchObject({ checkedAt: expect.any(String) });

    // What the page already says is never replaced.
    await env.DB.prepare("UPDATE shelters SET description = 'Lo escribió una persona.' WHERE id = ?").bind(id).run();
    await api(`/api/admin/feeds/${id}/check`, { method: 'POST', cookie, body: {} });
    expect(await env.DB.prepare('SELECT description FROM shelters WHERE id = ?').bind(id).first()).toEqual({ description: 'Lo escribió una persona.' });
  });

  it('can add an account to a shelter that is already here', async () => {
    const { cookie } = await signIn({ admin: true });
    const verified = await unclaimed({ status: 'verified' });
    await env.DB.prepare('DELETE FROM shelter_feeds WHERE shelter_id = ?').bind(verified.id).run();
    const made = await api('/api/admin/feeds', { method: 'POST', cookie, body: { handle: 'gatos.faro.ejemplo', shelterId: verified.id } });
    expect(made.status).toBe(201);
    expect(made.json.feed).toMatchObject({ shelterId: verified.id, shelterStatus: 'verified' });
    expect((await api('/api/admin/feeds', { method: 'POST', cookie, body: { handle: 'otro.ejemplo', shelterId: verified.id } })).json).toEqual({ error: 'already_added' });
  });

  it('removing a shelter deletes its animals, photos and captions, hides it, and never reads it again', async () => {
    const { cookie } = await signIn({ admin: true });
    const s = await unclaimed();
    const id = await imported(s);
    await env.PHOTOS.put(`pets/${id}/abc.webp`, new Uint8Array([1]));
    await env.DB.prepare("UPDATE pet_photos SET r2_key = ?, thumb_key = NULL WHERE pet_id = ?").bind(`pets/${id}/abc.webp`, id).run();
    await env.DB.prepare("INSERT INTO feed_posts (id, shelter_id, url, posted_at, caption, caption_hash, state) VALUES (?, ?, 'u', '2026-12-01T00:00:00Z', 'Un texto', 'h', 'new')").bind(`rm-${id}`, s.id).run();
    await env.DB.prepare("UPDATE shelters SET website = 'https://x.ejemplo.do' WHERE id = ?").bind(s.id).run();
    expect((await api(`/api/shelters/${s.id}`)).json.pets).toHaveLength(1);
    expect((await api(`/api/admin/feeds/${s.id}/remove`, { method: 'POST', cookie, body: {} })).json).toEqual({ removed: 1 });
    expect((await api(`/api/shelters/${s.id}`)).status).toBe(404); // at once, not when the cached copy runs out
    expect((await api(`/api/pets/${id}`)).status).not.toBe(200);
    expect(await env.PHOTOS.head(`pets/${id}/abc.webp`)).toBeNull();
    expect(await env.DB.prepare('SELECT 1 FROM feed_posts WHERE shelter_id = ?').bind(s.id).first()).toBeNull();
    expect(await env.DB.prepare('SELECT 1 FROM pets WHERE id = ?').bind(id).first()).toBeNull();
    expect(await env.DB.prepare("SELECT status, description, website FROM shelters WHERE id = ?").bind(s.id).first()).toEqual({ status: 'suspended', description: null, website: null });
    expect(await env.DB.prepare('SELECT status FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first()).toEqual({ status: 'removed' });
    // The account can't be added again, nor the shelter brought back by an admin's "verify".
    expect((await api('/api/admin/feeds', { method: 'POST', cookie, body: { handle: s.handle, name: 'Otra vez', placeId: 'gazcue-distrito-nacional' } })).json).toEqual({ error: 'removed_by_request' });
    expect((await api(`/api/admin/shelters/${s.id}/decision`, { method: 'POST', cookie, body: { action: 'verify' } })).json).toEqual({ error: 'removed_by_request' });
    expect((await api(`/api/admin/feeds/${s.id}`, { method: 'PUT', cookie, body: { status: 'active' } })).status).toBe(409);
  });

  it('refuses to remove a shelter that is claimed', async () => {
    const { cookie } = await signIn({ admin: true });
    const verified = await unclaimed({ status: 'verified' });
    expect((await api(`/api/admin/feeds/${verified.id}/remove`, { method: 'POST', cookie, body: {} })).json).toEqual({ error: 'claimed' });
  });
});

describe("the owner's switch for reading their Instagram", () => {
  it('on is the yes; off takes it back, forgets what was not published, and an admin needs a new yes', async () => {
    const s = await unclaimed({ status: 'verified', feed: 'no_permission' });
    const owner = await signIn();
    await env.DB.prepare("INSERT INTO shelter_members (shelter_id, user_id, role) VALUES (?, ?, 'owner')").bind(s.id, owner.id).run();
    const set = (active: unknown) => api(`/api/portal/shelters/${s.id}/feed`, { method: 'PUT', cookie: owner.cookie, body: { active } });
    expect((await set('si')).status).toBe(400);
    const declined = () => env.DB.prepare('SELECT declined_at FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first('declined_at');
    expect((await set(false)).json.feed.status).toBe('no_permission');
    expect(await declined()).toBeNull(); // there was no yes to take back
    expect((await set(true)).json.feed.status).toBe('active');
    expect(await env.DB.prepare('SELECT added_by FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first()).toEqual({ added_by: owner.id });

    const animal = await imported(s, 'Ya Publicada');
    const add = (id: string, state: string, pet: string | null) =>
      env.DB.prepare("INSERT INTO feed_posts (id, shelter_id, url, posted_at, caption, caption_hash, state, pet_id) VALUES (?, ?, 'u', '2026-12-01T00:00:00Z', 'Un texto', 'h', ?, ?)").bind(id, s.id, state, pet).run();
    await add(`waits-${s.id}`, 'new', null);
    await add(`shown-${s.id}`, 'published', animal);
    const draft = await inReview(s.id, await imported(s, 'Borrador'));
    await env.DB.prepare("UPDATE shelter_feeds SET checked_at = '2026-12-20T00:00:00Z' WHERE shelter_id = ?").bind(s.id).run();
    expect((await set(false)).json.feed).toMatchObject({ status: 'no_permission', checkedAt: null });
    expect(await declined()).toEqual(expect.any(String));
    expect((await env.DB.prepare('SELECT id FROM feed_posts WHERE shelter_id = ?').bind(s.id).all()).results).toEqual([{ id: `shown-${s.id}` }]);
    expect((await env.DB.prepare('SELECT id FROM pets WHERE shelter_id = ?').bind(s.id).all()).results).toEqual([{ id: animal }]);
    forgetCatalogVersion();
    expect((await api(`/api/shelters/${s.id}`)).json).toMatchObject({ shelter: { checkedAt: null }, pets: [{ id: animal }] });
    expect((await api('/api/shelters')).json.shelters.find((x: { id: string }) => x.id === s.id)).toMatchObject({ checkedAt: null, animals: 1 });

    const admin = await signIn({ admin: true });
    expect((await api(`/api/admin/posts/${draft}/publish`, { method: 'POST', cookie: admin.cookie, body: {} })).status).toBe(404);
    expect((await api(`/api/admin/feeds/${s.id}`, { method: 'PUT', cookie: admin.cookie, body: { status: 'active' } })).json).toEqual({ error: 'note_required' });
  });
});
