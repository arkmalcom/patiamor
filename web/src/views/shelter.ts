import { ArrowLeft, AtSign, Clock, Globe, House, MapPin, Phone } from 'lucide';
import { api, ApiError, type ShelterPage } from '../api';
import { CONTACT_EMAIL, type PetSummary } from '../data';
import { $$, html, icon, mount, type Raw } from '../dom';
import { ago, areaText, t } from '../i18n';
import { navigate } from '../nav';
import { setPage, titled } from '../seo';
import { cachePets, placePet } from '../store';
import { safeUrl, validHandle } from '../ui/external';
import { back } from '../ui/menu';
import { claimApproved, renderClaim, wantsClaim } from './claim';
import { bindCopyAccounts, donation } from './profile';
import { petRow } from './search';
import { forgetShelters, shelterChip } from './shelters';

// A shelter's page (/refugios/<slug>): who it is, where, how to reach it, its animals and, while nobody
// manages it, how to claim it or have it removed. An unclaimed page says so and sends people to Instagram: its
// animals are here only if the shelter lets us read its posts (`checkedAt` says we do).

const pages = new Map<string, { shelter: ShelterPage; pets: PetSummary[] }>();
const missing = new Set<string>();
const failed = new Set<string>();
const loading = new Set<string>();
/** Pages to read past the browser's copy (up to a minute old). */
const stale = new Set<string>();

/** "+18095551234" → "809-555-1234". */
const showPhone = (p: string) => {
  const d = p.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : p;
};

/** Forgets what's held about this page, so the next draw asks again (the shelter was just claimed). */
const forget = (slug: string) => (pages.delete(slug), failed.delete(slug), stale.add(slug), forgetShelters());

function details(s: ShelterPage): Raw {
  const rows = [
    validHandle(s.instagram) ? [AtSign, t('shelter.instagram'), html`<a href="https://instagram.com/${s.instagram}" target="_blank" rel="noopener noreferrer">@${s.instagram}</a>`] : null,
    s.visitHours ? [Clock, t('shelter.visits'), s.visitHours] : null,
    s.phone ? [Phone, t('shelter.phone'), html`<a href="tel:${s.phone.replace(/[^\d+]/g, '')}">${showPhone(s.phone)}</a>`] : null,
    s.website && /^https?:\/\//i.test(s.website) ? [Globe, t('shelter.website'), html`<a href="${safeUrl(s.website)}" target="_blank" rel="noopener noreferrer">${s.website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}</a>`] : null,
  ].filter((r) => !!r) as [typeof AtSign, string, Raw | string][];
  return html`
    ${s.description ? html`<p class="shelter-page__about">${s.description}</p>` : ''}
    ${s.status === 'unclaimed' ? html`<p class="shelter-page__note">${t('shelter.unclaimedNote', { name: s.name })}${s.checkedAt ? ` ${t('shelter.checked', { when: ago(s.checkedAt) })}` : ''} <button class="text-button" type="button" data-to-claim>${t('shelter.claim.title')}</button></p>` : ''}
    ${rows.length ? html`<dl class="portal-facts shelter-page__facts">${rows.map(([glyph, label, value]) => html`<div><dt>${icon(glyph, 15)} ${label}</dt><dd>${value}</dd></div>`)}</dl>` : ''}`;
}

function page(s: ShelterPage, pets: PetSummary[]): Raw {
  const unclaimed = s.status === 'unclaimed';
  const subject = encodeURIComponent(t('shelter.leaveSubject', { name: s.name }));
  return html`
    <article class="portal shelter-page" aria-labelledby="shelter-title">
      ${back('/refugios', t('shelters.title'))}
      <header class="shelter-page__head">
        <span class="shelter__mark" aria-hidden="true">${icon(House, 22)}</span>
        <div>
          <h1 class="page-title page-title--long" id="shelter-title" tabindex="-1" data-focus>${s.name}</h1>
          <p class="shelter-page__place">${icon(MapPin, 16)}<span>${areaText(s.place)}</span></p>
        </div>
        ${shelterChip(s.status)}
      </header>
      <div class="shelter-page__card">${details(s)}</div>
      ${s.donation ? donation(s.name, s.donation) : ''}
      <section aria-labelledby="shelter-pets">
        <h2 class="section-title" id="shelter-pets">${t('shelter.pets')}</h2>
        ${pets.length
          ? html`<ul class="results">${pets.map((p) => petRow(placePet(p), false))}</ul>`
          : html`<p class="passed__empty">${unclaimed ? t(s.checkedAt ? 'shelter.petsNoneUnclaimed' : 'shelter.petsElsewhere', { name: s.name }) : t('shelter.petsNone')}</p>
              ${unclaimed && validHandle(s.instagram) ? html`<a class="button button--outline" href="https://instagram.com/${s.instagram}" target="_blank" rel="noopener noreferrer">${icon(AtSign, 18)}${t('shelter.seeInstagram')}</a>` : ''}`}
      </section>
      ${unclaimed || claimApproved(s.id) ? html`<div class="shelter-page__claim" data-claim-box="${s.id}"></div>` : ''}
      ${unclaimed
        ? html`<p class="shelter-page__leave">${t('shelter.leave', { name: s.name })} <a href="mailto:${CONTACT_EMAIL}?subject=${subject}">${t('shelter.leaveLink')}</a> ${t('shelter.leaveEnd')}</p>`
        : ''}
    </article>`;
}

/** The claim box is at the end of the page: the next draw brings it into view (they came back to claim, or just did). */
let reveal = false;

export function renderShelter(root: HTMLElement, slug: string) {
  const path = `/refugios/${encodeURIComponent(slug)}`;
  const draw = () => location.pathname === path && renderShelter(root, slug);
  const found = pages.get(slug);
  if (!found && !missing.has(slug) && !failed.has(slug) && !loading.has(slug)) {
    loading.add(slug);
    api
      .publicShelter(slug, stale.has(slug))
      .then((r) => (cachePets(r.pets), pages.set(slug, r)))
      .catch((err) => (err instanceof ApiError && err.code === 'not_found' ? missing.add(slug) : failed.add(slug)))
      .finally(() => (loading.delete(slug), draw()));
  }
  if (!found) {
    const notFound = missing.has(slug);
    setPage({ title: titled(t(notFound ? 'shelter.notFound' : 'shelters.title')), index: false });
    mount(
      root,
      notFound || failed.has(slug)
        ? html`<section class="profile-missing">
            <h1 class="page-title page-title--long" tabindex="-1" data-focus>${t(notFound ? 'shelter.notFound' : 'shelter.error')}</h1>
            ${notFound ? html`<p class="muted">${t('shelter.notFoundBody')}</p>` : html`<button class="button button--primary" type="button" data-retry>${t('deck.retry')}</button>`}
            <a class="button button--outline" href="/refugios">${icon(ArrowLeft, 18)}${t('shelter.back')}</a>
          </section>`
        : html`<p class="loading-note" role="status">${t('shelter.loading')}</p>`,
    );
    root.querySelector('[data-retry]')?.addEventListener('click', () => (failed.delete(slug), renderShelter(root, slug)));
    return;
  }

  const { shelter, pets } = found;
  setPage({ title: titled(t('seo.shelter', { name: shelter.name })), description: shelter.description ?? t('shelters.lede'), index: true });
  mount(root, page(shelter, pets));
  const box = root.querySelector<HTMLElement>('[data-claim-box]');
  if (box) {
    // Back from signing in with Google: the address says they came to claim.
    if (new URLSearchParams(location.search).has('reclamar')) (wantsClaim(shelter.id), (reveal = true));
    renderClaim(box, shelter, () => ((reveal = true), forget(slug), draw()));
    const show = () => box.scrollIntoView({ block: 'center' });
    root.querySelector('[data-to-claim]')?.addEventListener('click', () => (show(), box.querySelector('button')?.focus({ preventScroll: true })));
    if (reveal) (show(), (reveal = false));
  }
  $$<HTMLButtonElement>('[data-open]', root).forEach((b) => b.addEventListener('click', () => navigate(`/mascota/${encodeURIComponent(b.dataset.open!)}`)));
  bindCopyAccounts(root);
}
