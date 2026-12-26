import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetCatalogVersion } from '../src/cache';
import { unclaimed } from './feed-helpers';
import { api, signIn } from './helpers';

// Claiming an unclaimed shelter (docs/aggregator.md): put a code in the Instagram bio, or ask an admin. The made-up
// feed stands in for Instagram: huellas.sol.ejemplo always shows the code in its bio, patas.nube.ejemplo never.

const start = (cookie: string, shelterId: string) => api('/api/claims', { method: 'POST', cookie, body: { shelterId } });
const check = (cookie: string, id: string) => api(`/api/claims/${id}/check`, { method: 'POST', cookie, body: {} });
const review = (cookie: string, id: string, body: Record<string, unknown> = {}) =>
  api(`/api/claims/${id}/review`, { method: 'POST', cookie, body: { phone: '809-555-1234', about: 'Somos las voluntarias de este grupo y cuidamos a los animales cada día.', consent: true, ...body } });
beforeEach(() => forgetCatalogVersion());

describe('claiming with a code', () => {
  it('approves when the code is in the bio: the person owns the shelter, which is verified and has no application', async () => {
    const s = await unclaimed({ handle: 'huellas.sol.ejemplo', feed: 'no_permission' });
    const me = await signIn({ name: 'Marisol' });
    const made = await start(me.cookie, s.id);
    expect(made.status).toBe(201);
    expect(made.json.claim).toMatchObject({ shelterId: s.id, status: 'open', code: expect.stringMatching(/^PA-[A-HJKMNP-Z2-9]{5}$/) });
    expect((await start(me.cookie, s.id)).json.claim.id).toBe(made.json.claim.id); // the open one again
    expect((await api(`/api/claims?shelter=${s.id}`, { cookie: me.cookie })).json.claim.id).toBe(made.json.claim.id);
    expect((await api(`/api/shelters/${s.id}`)).json.shelter.status).toBe('unclaimed'); // and now there's a cached copy

    const done = await check(me.cookie, made.json.claim.id);
    expect(done.json).toMatchObject({ approved: true, claim: { status: 'approved' } });
    expect(await env.DB.prepare('SELECT status, verified_at IS NOT NULL AS v FROM shelters WHERE id = ?').bind(s.id).first()).toEqual({ status: 'verified', v: 1 });
    expect(await env.DB.prepare("SELECT role FROM shelter_members WHERE shelter_id = ? AND user_id = ?").bind(s.id, me.id).first()).toEqual({ role: 'owner' });
    expect((await env.DB.prepare('SELECT shelter_owner_at FROM users WHERE id = ?').bind(me.id).first<{ shelter_owner_at: string }>())!.shelter_owner_at).not.toBeNull();
    // Claiming it was also the yes to reading its Instagram.
    const feed = await env.DB.prepare('SELECT status, note, added_by FROM shelter_feeds WHERE shelter_id = ?').bind(s.id).first();
    expect(feed).toEqual({ status: 'active', note: expect.stringMatching(/^Marisol, al reclamar la página \(\d{4}-\d\d-\d\d\)\.$/), added_by: me.id });
    // The portal works without any application on file, and the owner can now do what only owners do.
    const portal = (await api(`/api/portal/shelters/${s.id}`, { cookie: me.cookie })).json;
    expect(portal.shelter).toMatchObject({ status: 'verified', role: 'owner' });
    expect(portal.application).toBeNull();
    expect((await api(`/api/portal/shelters/${s.id}/feed`, { method: 'PUT', cookie: me.cookie, body: { active: false } })).json.feed.status).toBe('no_permission');
    expect((await api(`/api/shelters/${s.id}`)).json.shelter.status).toBe('verified');
    expect((await check(me.cookie, made.json.claim.id)).json.approved).toBe(true); // asking again changes nothing
    expect((await start((await signIn()).cookie, s.id)).json).toEqual({ error: 'already_claimed' });
  });

  it('says not yet when the code is not in the bio, and counts the check', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn();
    const id = (await start(me.cookie, s.id)).json.claim.id;
    const r = await check(me.cookie, id);
    expect(r.json).toMatchObject({ approved: false, claim: { status: 'open' } });
    expect((await env.DB.prepare('SELECT status FROM shelters WHERE id = ?').bind(s.id).first<{ status: string }>())!.status).toBe('unclaimed');
  });

  it('allows ten checks a day and then 429', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn();
    const id = (await start(me.cookie, s.id)).json.claim.id;
    for (let i = 0; i < 10; i++) expect((await check(me.cookie, id)).status).toBe(200);
    expect((await check(me.cookie, id)).json).toEqual({ error: 'too_many_checks' });
  });

  it('a code is good for seven days: after that, checking says it expired and asking again gives a new one', async () => {
    const s = await unclaimed({ handle: 'huellas.sol.ejemplo' });
    const me = await signIn();
    const first = (await start(me.cookie, s.id)).json.claim;
    await env.DB.prepare('UPDATE shelter_claims SET created_at = ? WHERE id = ?').bind(new Date(Date.now() - 8 * 86_400_000).toISOString(), first.id).run();
    expect((await check(me.cookie, first.id)).json).toEqual({ error: 'claim_expired' });
    const again = await start(me.cookie, s.id);
    expect(again.json.claim.code).not.toBe(first.code);
    expect((await check(me.cookie, again.json.claim.id)).json.approved).toBe(true);
  });

  it('three claims in 90 days is the limit', async () => {
    const me = await signIn();
    for (let i = 0; i < 3; i++) expect((await start(me.cookie, (await unclaimed()).id)).status).toBe(201);
    expect((await start(me.cookie, (await unclaimed()).id)).json).toEqual({ error: 'too_many_claims' });
  });

  it('is for signed-in people, for shelters that exist, and one person cannot use another\'s claim', async () => {
    const s = await unclaimed();
    expect((await api('/api/claims', { method: 'POST', body: { shelterId: s.id } })).status).toBe(401);
    const me = await signIn();
    expect((await start(me.cookie, 'no-existe')).status).toBe(404);
    expect((await api('/api/claims', { cookie: me.cookie })).status).toBe(400);
    const id = (await start(me.cookie, s.id)).json.claim.id;
    const other = await signIn();
    expect((await check(other.cookie, id)).status).toBe(404);
    expect((await review(other.cookie, id)).status).toBe(404);
    expect((await api(`/api/claims?shelter=${s.id}`, { cookie: other.cookie })).json).toEqual({ claim: null });
  });

  it('counts claims still waiting towards the shelters a person may own', async () => {
    const me = await signIn();
    for (let i = 0; i < 2; i++) {
      const owned = await unclaimed({ status: 'verified' });
      await env.DB.prepare("INSERT INTO shelter_members (shelter_id, user_id, role) VALUES (?, ?, 'owner')").bind(owned.id, me.id).run();
    }
    expect((await start(me.cookie, (await unclaimed()).id)).status).toBe(201); // two owned and one waiting make three
    expect((await start(me.cookie, (await unclaimed()).id)).json).toEqual({ error: 'too_many_shelters' });
  });

  it('allows 100 bio checks a day to everybody together, answered like the personal limit', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn();
    const id = (await start(me.cookie, s.id)).json.claim.id;
    const other = await unclaimed();
    const stranger = await signIn();
    const spent = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO shelter_claims (id, shelter_id, user_id, code, checks, checks_day) VALUES (?, ?, ?, 'PA-XXXXX', 100, ?)").bind(spent, other.id, stranger.id, new Date().toISOString().slice(0, 10)).run();
    try {
      expect((await check(me.cookie, id)).json).toEqual({ error: 'too_many_checks' });
    } finally {
      await env.DB.prepare('DELETE FROM shelter_claims WHERE id = ?').bind(spent).run();
    }
    expect((await check(me.cookie, id)).status).toBe(200);
  });

  it('a verified shelter cannot be claimed', async () => {
    const v = await unclaimed({ status: 'verified' });
    expect((await start((await signIn()).cookie, v.id)).json).toEqual({ error: 'already_claimed' });
  });

  it('whoever proves it first gets it, and the other claims on that shelter are declined', async () => {
    const s = await unclaimed({ handle: 'huellas.sol.ejemplo' });
    const a = await signIn();
    const b = await signIn();
    const claimA = (await start(a.cookie, s.id)).json.claim.id;
    const claimB = (await start(b.cookie, s.id)).json.claim.id;
    expect((await check(a.cookie, claimA)).json.approved).toBe(true);
    expect((await check(b.cookie, claimB)).json).toEqual({ error: 'invalid_transition' });
    expect((await api(`/api/claims?shelter=${s.id}`, { cookie: b.cookie })).json.claim.status).toBe('declined');
  });
});

describe('bank accounts after a claim', () => {
  const popular = { bank: 'Banco Popular', accountType: 'ahorros', account: '812-345678-9', holder: 'Fundación de Ejemplo', holderId: '' };
  const banreservas = { ...popular, bank: 'Banreservas', account: '960-0123456' };
  const give = (cookie: string, id: string, accounts: object[]) => api(`/api/portal/shelters/${id}/donation`, { method: 'PUT', cookie, body: { accounts, note: 'Gracias.' } });
  const seen = async (id: string) => (forgetCatalogVersion(), (await api(`/api/shelters/${id}`)).json.shelter.donation);
  const adminMails = async () => (await env.DB.prepare("SELECT count(*) AS n FROM email_log WHERE kind = 'claim_admin'").first<{ n: number }>())!.n;

  it('with the code: nobody sees them until an admin confirms them', async () => {
    const s = await unclaimed({ handle: 'huellas.sol.ejemplo' });
    const me = await signIn({ name: 'Marisol' });
    await check(me.cookie, (await start(me.cookie, s.id)).json.claim.id);
    const admin = await signIn({ admin: true });
    const waiting = async () => (await api('/api/admin/feeds', { cookie: admin.cookie })).json.accounts.find((a: { shelter: { id: string } }) => a.shelter.id === s.id);
    const count = async () => (await api('/api/admin/summary', { cookie: admin.cookie })).json.feeds as number;
    const confirm = (seen?: string) => api(`/api/admin/accounts/${s.id}/confirm`, { method: 'POST', cookie: admin.cookie, body: { seen } });
    const before = await count();
    expect(await waiting()).toBeUndefined();
    expect((await confirm()).status).toBe(404); // nothing to confirm yet

    await env.DB.prepare('DELETE FROM email_log').run();
    expect((await give(me.cookie, s.id, [popular])).json.donation.accounts).toHaveLength(1);
    expect(await adminMails()).toBeGreaterThan(0);
    const told = await adminMails();
    await give(me.cookie, s.id, [popular, banreservas]); // the admins were already told
    expect(await adminMails()).toBe(told);

    expect((await api(`/api/portal/shelters/${s.id}`, { cookie: me.cookie })).json.shelter).toMatchObject({ donationsHeld: true, donation: { accounts: [popular.bank, banreservas.bank].map((bank) => ({ bank })) } });
    expect(await seen(s.id)).toBeNull();
    await env.DB.prepare("INSERT INTO pets (id, listed_by, shelter_id, place_id, name, status, sex, size, energy, birth_date) VALUES ('pet-' || ?1, ?2, ?1, 'gazcue-distrito-nacional', 'Lucero', 'available', 'macho', 'mediano', 'media', '2023-01-01')").bind(s.id, me.id).run();
    forgetCatalogVersion();
    const profile = await api(`/api/pets/pet-${s.id}`);
    expect(profile.json.pet.lister.donation).toBeNull();
    expect(JSON.stringify(profile.json)).not.toContain('812-345678-9');

    expect(await waiting()).toMatchObject({ shelter: { name: `Refugio ${s.id}`, slug: s.id, handle: s.handle }, who: { name: 'Marisol', email: me.email }, donation: { note: 'Gracias.', accounts: [{ ...popular, holderId: null }, { ...banreservas, holderId: null }] } });
    expect(await count()).toBe(before + 1);
    // Accounts, or a note, that changed after the admin looked are not confirmed.
    const looked = (await waiting()).seen;
    for (const change of [{ accounts: [popular, { ...banreservas, account: '960-9999999' }], note: 'Gracias.' }, { accounts: [popular, banreservas], note: 'Mejor a la 960-9999999.' }]) {
      await api(`/api/portal/shelters/${s.id}/donation`, { method: 'PUT', cookie: me.cookie, body: change });
      expect(await confirm(looked)).toMatchObject({ status: 409, json: { error: 'changed' } });
    }
    expect((await confirm()).json).toEqual({ error: 'changed' });
    expect(await seen(s.id)).toBeNull();
    await give(me.cookie, s.id, [popular, banreservas]);
    expect((await confirm((await waiting()).seen)).json).toEqual({ confirmed: true });
    expect((await seen(s.id)).accounts).toHaveLength(2);
    expect(await waiting()).toBeUndefined();
    expect(await count()).toBe(before);
    expect((await api(`/api/portal/shelters/${s.id}`, { cookie: me.cookie })).json.shelter.donationsHeld).toBe(false);
    expect(await env.DB.prepare("SELECT 1 FROM admin_actions WHERE subject_id = ? AND action = 'accounts.confirm'").bind(s.id).first()).not.toBeNull();
    // From here it's a shelter like any other: changes need nobody's OK.
    await give(me.cookie, s.id, [banreservas]);
    expect((await seen(s.id)).accounts.map((a: { bank: string }) => a.bank)).toEqual(['Banreservas']);
  });

  it('with the code: no help case can ask for money meanwhile', async () => {
    const s = await unclaimed({ handle: 'huellas.sol.ejemplo' });
    const me = await signIn();
    await check(me.cookie, (await start(me.cookie, s.id)).json.claim.id);
    await give(me.cookie, s.id, [popular]);
    const story = 'La atropellaron en la autopista y tiene la cadera rota. Con la cirugía volverá a caminar.';
    const kase = { species: 'perro', name: 'Luna', need: 'cirugia', story, costDop: 35000, alsoNeeded: '' };
    const made = await api(`/api/portal/shelters/${s.id}/cases`, { method: 'POST', cookie: me.cookie, body: kase });
    expect((await api(`/api/portal/shelters/${s.id}/cases`, { cookie: me.cookie })).json.shelter).toMatchObject({ hasDonation: true, donationsHeld: true });
    expect((await api(`/api/portal/cases/${made.json.case.id}`, { method: 'PUT', cookie: me.cookie, body: { ...kase, publish: true } })).json).toEqual({ error: 'donations_held' });
    await env.DB.prepare("UPDATE cases SET status = 'open', active_at = ? WHERE id = ?").bind(new Date().toISOString(), made.json.case.id).run();
    forgetCatalogVersion();
    expect(((await api('/api/cases')).json.cases as { id: string }[]).some((k) => k.id === made.json.case.id)).toBe(false);
  });

  it('decided by an admin: they show at once', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn();
    const id = (await start(me.cookie, s.id)).json.claim.id;
    await review(me.cookie, id);
    const admin = await signIn({ admin: true });
    await api(`/api/admin/claims/${id}`, { method: 'POST', cookie: admin.cookie, body: { action: 'approve' } });
    await give(me.cookie, s.id, [popular]);
    expect((await seen(s.id)).accounts).toHaveLength(1);
  });
});

describe('claiming by asking an admin', () => {
  it('checks what the person sent, then waits for an admin', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn();
    const id = (await start(me.cookie, s.id)).json.claim.id;
    expect((await review(me.cookie, id, { phone: '123' })).json).toEqual({ error: 'invalid_phone' });
    expect((await review(me.cookie, id, { about: 'Corto' })).json).toEqual({ error: 'about_too_short' });
    expect((await review(me.cookie, id, { consent: false })).json).toEqual({ error: 'consent_required' });
    expect((await review(me.cookie, id)).json.claim.status).toBe('review');
    expect((await review(me.cookie, id)).json).toEqual({ error: 'invalid_transition' });
    expect((await check(me.cookie, id)).json).toEqual({ error: 'invalid_transition' });
  });

  it('shows the admin who asks and why, and approving gives the shelter to that person', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn({ name: 'Marisol' });
    const id = (await start(me.cookie, s.id)).json.claim.id;
    await review(me.cookie, id);
    const admin = await signIn({ admin: true });
    const waiting = (await api('/api/admin/feeds', { cookie: admin.cookie })).json.claims.find((c: { id: string }) => c.id === id);
    expect(waiting).toMatchObject({ shelter: { id: s.id, handle: s.handle }, who: { name: 'Marisol', email: me.email, phone: expect.any(String) }, about: expect.stringContaining('voluntarias') });
    expect((await api(`/api/admin/claims/${id}`, { method: 'POST', cookie: admin.cookie, body: { action: 'dance' } })).json).toEqual({ error: 'invalid_action' });
    const done = await api(`/api/admin/claims/${id}`, { method: 'POST', cookie: admin.cookie, body: { action: 'approve' } });
    expect(done.json.claim.status).toBe('approved');
    expect(await env.DB.prepare('SELECT status FROM shelters WHERE id = ?').bind(s.id).first()).toEqual({ status: 'verified' });
    expect(await env.DB.prepare('SELECT role FROM shelter_members WHERE shelter_id = ? AND user_id = ?').bind(s.id, me.id).first()).toEqual({ role: 'owner' });
    expect(await env.DB.prepare("SELECT 1 FROM email_log WHERE kind = 'claim_decision'").first()).not.toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM admin_actions WHERE subject_id = ? AND action LIKE 'claim.%'").bind(id).first()).not.toBeNull();
    expect((await api(`/api/admin/claims/${id}`, { method: 'POST', cookie: admin.cookie, body: { action: 'approve' } })).json).toEqual({ error: 'invalid_transition' });
  });

  it('declining needs a reason, leaves the shelter unclaimed, and the person may try again', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn();
    const id = (await start(me.cookie, s.id)).json.claim.id;
    await review(me.cookie, id);
    const admin = await signIn({ admin: true });
    const decide = (body: Record<string, unknown>) => api(`/api/admin/claims/${id}`, { method: 'POST', cookie: admin.cookie, body });
    expect((await decide({ action: 'decline' })).json).toEqual({ error: 'reason_required' });
    const r = await decide({ action: 'decline', note: 'No pudimos confirmar que son del grupo.' });
    expect(r.json.claim).toMatchObject({ status: 'declined', note: 'No pudimos confirmar que son del grupo.' });
    expect((await env.DB.prepare('SELECT status FROM shelters WHERE id = ?').bind(s.id).first<{ status: string }>())!.status).toBe('unclaimed');
    expect((await start(me.cookie, s.id)).status).toBe(201);
    expect((await api(`/api/admin/claims/${id}`, { method: 'POST', body: { action: 'approve' } })).status).toBe(404);
  });

  it('approving after somebody else got there first fails cleanly', async () => {
    const s = await unclaimed({ handle: 'patas.nube.ejemplo' });
    const me = await signIn();
    const id = (await start(me.cookie, s.id)).json.claim.id;
    await review(me.cookie, id);
    await env.DB.prepare("UPDATE shelters SET status = 'verified' WHERE id = ?").bind(s.id).run();
    const admin = await signIn({ admin: true });
    expect((await api(`/api/admin/claims/${id}`, { method: 'POST', cookie: admin.cookie, body: { action: 'approve' } })).json).toEqual({ error: 'already_claimed' });
  });
});
