import '@fontsource/shrikhand/latin-400.css';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import './styles.css';

import { HandHeart, MapPin, PawPrint, Search, SlidersHorizontal, User } from 'lucide';
import { backdrop, landscape } from './art';
import { $, $$, html, icon, mount, raw, transition } from './dom';
import { kmLabel, t } from './i18n';
import { activeFilterCount, loadPets, loadRequests, radius, setLocation, setUser, state, subscribe, takePendingRequest, update } from './store';
import { applyFooter, bindRadiusPanel, radiusPanel } from './ui/radius';
import { resumePendingRequest } from './ui/request';
import { mountPips, pips } from './ui/save';
import { closeSheet, initSheet, openSheet, sheetEl } from './ui/sheet';
import { initToast, toast } from './ui/toast';
import { api, ApiError } from './api';
import { frontTitle, setPage, titled, type Page } from './seo';
import { here, isAppPath, navigate, startNavigation, upgradeHashLink } from './nav';
import { errorText } from './ui/auth';
import { renderAccount } from './views/account';
import { renderLegal, type LegalDoc } from './views/legal';
import { legalLinks } from './ui/legal-links';
import { helpInvite } from './ui/help-invite';
import { sheltersInvite } from './ui/shelters-invite';
import { renderDeck } from './views/deck';
import { bindSlots, renderList, slots } from './views/list';
import { renderPortal, type PortalView } from './views/portal';
import { renderProfile } from './views/profile';
import { renderShelter } from './views/shelter';
import { renderShelters } from './views/shelters';
import { renderSearch } from './views/search';
import { renderCase, renderHelp } from './views/help';
import { renderLost, renderPost } from './views/lost';
import { BRAND } from './brand';
import { DEMO } from './data';

upgradeHashLink();

// The logo: a mongrel with a cayena behind its ear. The same drawing as public/favicon.svg, without its tile.
const MARK = raw(`<svg class="wordmark__mark" viewBox="84 76 402 365" aria-hidden="true" focusable="false">
  <path fill="var(--mango)" d="M112 262C90 210 80 152 86 102C88 82 108 74 124 85C168 115 208 143 238 178ZM256 140C344 140 410 190 410 266C410 356 344 440 256 440C168 440 102 356 102 266C102 190 168 140 256 140ZM310 152C356 106 440 116 466 178C486 228 488 284 477 322C468 351 437 353 426 326C416 300 403 268 392 238Z"/>
  <path fill="var(--paper)" d="M251 199C253 192 259 192 261 199C266 222 274 244 291 259C312 277 348 304 348 350C348 398 306 422 256 422C206 422 164 398 164 350C164 304 200 277 221 259C238 244 246 222 251 199Z"/>
  <path fill="var(--ink)" d="M162 280a20 20 0 1 0 40 0a20 20 0 1 0 -40 0ZM310 280a20 20 0 1 0 40 0a20 20 0 1 0 -40 0ZM222 327C222 316 237 314 256 314C275 314 290 316 290 327C290 344 270 357 256 357C242 357 222 344 222 327Z"/>
  <path fill="none" stroke="var(--ink)" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" d="M256 354V368M217 373C227 392 246 392 256 372C266 392 285 392 295 373"/>
  <path fill="var(--paper)" d="M182.5 272a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0ZM330.5 272a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0Z"/>
  <path fill="var(--hibiscus)" stroke="var(--paper)" stroke-width="26" paint-order="stroke" d="M289.6 125.1a35 35 0 1 0 70 0a35 35 0 1 0 -70 0ZM327.9 142.2a35 35 0 1 0 70 0a35 35 0 1 0 -70 0ZM323.5 183.9a35 35 0 1 0 70 0a35 35 0 1 0 -70 0ZM282.5 192.6a35 35 0 1 0 70 0a35 35 0 1 0 -70 0ZM261.5 156.3a35 35 0 1 0 70 0a35 35 0 1 0 -70 0ZM304 160a28 28 0 1 0 56 0a28 28 0 1 0 -56 0Z"/>
  <path fill="none" stroke="var(--hibiscus-press)" stroke-width="5" stroke-linecap="round" d="M340.8 140.2L349.1 121.6M353.6 162.3L373.8 164.4M336.5 181.2L340.7 201.1M313.2 170.9L295.6 181M315.9 145.5L300.8 131.9"/>
  <circle cx="332" cy="160" r="16" fill="var(--mango)"/>
</svg>`);

type Route =
  | { name: 'deck' } | { name: 'profile'; id: string } | { name: 'search'; q: string } | { name: 'list' } | { name: 'account' } | { name: 'legal'; doc: LegalDoc }
  | { name: 'shelters' } | { name: 'shelter'; slug: string } | { name: 'help' } | { name: 'case'; id: string } | { name: 'lost' } | { name: 'post'; id: string } | ({ name: 'portal' } & PortalView);

/** The route for an in-app path (here()): "/mascota/luna", "/refugio/x/animales?ver=adoptados"… */
function parse(where: string): Route {
  const [path, query = ''] = where.split('?');
  const [, a, b, c, d] = path.split('/');
  if (a === 'mascota' && b) return { name: 'profile', id: decodeURIComponent(b) };
  if (a === 'caso' && b) return { name: 'case', id: decodeURIComponent(b) };
  if (a === 'refugios') return b ? { name: 'shelter', slug: decodeURIComponent(b) } : { name: 'shelters' };
  if (a === 'ayudar') return { name: 'help' };
  if (a === 'perdidos') return b ? { name: 'post', id: decodeURIComponent(b) } : { name: 'lost' };
  // The shelter portal: /refugio, /refugio/registro, /refugio/<id>/editar, and the admin console under /refugio/admin
  if (a === 'refugio') {
    if (b === 'registro') return { name: 'portal', view: 'registro' };
    if (b === 'admin' && c === 'pausa') return { name: 'portal', view: 'adminPaused' };
    if (b === 'admin' && c === 'reportes') return { name: 'portal', view: 'adminReports' };
    if (b === 'admin' && c === 'instagram') return { name: 'portal', view: 'adminFeeds' };
    if (b === 'admin' && c === 'casos') return { name: 'portal', view: 'adminCases' };
    if (b === 'reglas') return { name: 'portal', view: 'rules', next: new URLSearchParams(query).get('siguiente') };
    if (b === 'admin' && c === 'adoptantes') return { name: 'portal', view: 'adminAdopters', email: new URLSearchParams(query).get('correo') };
    if (b === 'admin' && c === 'duenos') {
      const estado = new URLSearchParams(query).get('estado');
      return { name: 'portal', view: 'adminOwners', status: (['pending', 'approved', 'declined'] as const).find((s) => s === estado) ?? 'pending' };
    }
    if (b === 'admin' && c === 'registrar') {
      const q = new URLSearchParams(query);
      return { name: 'portal', view: 'adminRegister', owner: q.get('dueno'), shelterName: q.get('nombre'), phone: q.get('tel') };
    }
    if (b === 'admin' && c === 'grandes') {
      const estado = new URLSearchParams(query).get('estado');
      return { name: 'portal', view: 'adminBulk', status: (['pending', 'approved', 'declined'] as const).find((s) => s === estado) ?? 'pending' };
    }
    if (b === 'admin' && (c === 'refugios' || new URLSearchParams(query).has('estado'))) {
      // /refugio/admin?estado=… was the shelters queue before the console had a front page: old links still work.
      const estado = new URLSearchParams(query).get('estado');
      return { name: 'portal', view: 'adminShelters', status: (['pending', 'verified', 'rejected', 'suspended'] as const).find((s) => s === estado) ?? 'pending' };
    }
    if (b === 'admin' && !c) return { name: 'portal', view: 'adminHub' };
    if (b && c === 'editar') return { name: 'portal', view: 'editar', id: decodeURIComponent(b) };
    // A shelter's animals: /refugio/<id>/animales, …/animales/nuevo, …/animales/<petId>. Lists keep
    // their tab in ?ver=…, so a re-render (any store update) stays on it.
    const ver = new URLSearchParams(query).get('ver');
    if (b && c === 'solicitudes') return { name: 'portal', view: 'solicitudes', id: decodeURIComponent(b), tab: ver };
    // Help cases: /refugio/<id>/casos, …/casos/nuevo, …/casos/<caseId>.
    if (b && c === 'perdidos')
      return d ? { name: 'portal', view: 'aviso', id: decodeURIComponent(b), postId: d === 'nuevo' ? null : decodeURIComponent(d) } : { name: 'portal', view: 'avisos', id: decodeURIComponent(b) };
    if (b && c === 'casos')
      return d ? { name: 'portal', view: 'caso', id: decodeURIComponent(b), caseId: d === 'nuevo' ? null : decodeURIComponent(d) } : { name: 'portal', view: 'casos', id: decodeURIComponent(b) };
    if (b && c === 'animales')
      return d
        ? { name: 'portal', view: 'animal', id: decodeURIComponent(b), petId: d === 'nuevo' ? null : decodeURIComponent(d), copyOf: d === 'nuevo' ? new URLSearchParams(query).get('desde') : null }
        : { name: 'portal', view: 'animales', id: decodeURIComponent(b), tab: ver };
    return { name: 'portal', view: 'home' };
  }
  if (a === 'buscar') return { name: 'search', q: new URLSearchParams(query).get('q') ?? '' };
  if (a === 'lista') return { name: 'list' };
  if (a === 'cuenta') return { name: 'account' };
  if (a === 'privacidad' || a === 'terminos') return { name: 'legal', doc: a };
  if (a === 'en' && (b === 'privacy' || b === 'terms')) return { name: 'legal', doc: b };
  return { name: 'deck' };
}

const openProfile = (id: string) => navigate(`/mascota/${encodeURIComponent(id)}`);
const explore = () => navigate('/');

const app = $('#app');
mount(
  app,
  html`
    ${backdrop}
    ${landscape}
    <a class="skip-link" href="#view">Saltar al contenido</a>
    <header class="topbar">
      <a class="wordmark" href="/" aria-label="${t('app.name')}, ${t('nav.explore')}">${MARK}${t('app.name')}${DEMO ? html`<span class="wordmark__demo">${t('app.demo')}</span>` : ''}</a>
      <nav class="topnav" aria-label="Principal">
        <a href="/" data-nav="deck">${t('nav.explore')}</a>
        <a href="/ayudar" data-nav="help">${t('nav.help')}</a>
        <a href="/buscar" data-nav="search">${t('nav.search')}</a>
        <a href="/lista" data-nav="list">${t('nav.list')} <span data-pips data-pips-count>${pips(true)}</span></a>
        <a href="/cuenta" data-nav="account" data-account-top>${t('nav.account')}</a>
      </nav>
      <div class="topbar__tools">
        <button class="radius-chip" type="button" data-open-radius aria-label="${t('radius.open')}">${icon(MapPin, 18)}<span><span class="radius-chip__place" data-radius-place></span><span data-radius-label></span></span></button>
        <button class="icon-button filters-button" type="button" data-open-radius aria-label="${t('filters.button')}">${icon(SlidersHorizontal, 22)}<span class="badge" data-filter-badge hidden></span></button>
      </div>
    </header>
    <aside class="side side--filters" aria-label="${t('sheet.radius.title')}" data-side-filters></aside>
    <main class="view" id="view" tabindex="-1"></main>
    <aside class="side side--list" aria-labelledby="side-list-title">
      <h2 class="panel-title" id="side-list-title"><a href="/lista">${t('list.title')}</a> <span data-pips data-pips-count>${pips(true)}</span></h2>
      <p class="muted">${t('list.body')}</p>
      <div data-side-slots></div>
      ${helpInvite()}
      ${sheltersInvite()}
      ${legalLinks()}
    </aside>
    <nav class="tabbar" aria-label="Principal">
      <a href="/" data-nav="deck">${icon(PawPrint, 24)}<span>${t('nav.explore')}</span></a>
      <a href="/ayudar" data-nav="help">${icon(HandHeart, 24)}<span>${t('nav.help')}</span></a>
      <a href="/buscar" data-nav="search">${icon(Search, 24)}<span>${t('nav.search')}</span></a>
      <a href="/lista" data-nav="list"><span class="tabbar__pips" data-pips data-pips-count>${pips(true)}</span><span>${t('nav.list')}</span></a>
      <a href="/cuenta" data-nav="account" data-account-tab>${icon(User, 24)}<span>${t('nav.account')}</span></a>
    </nav>
  `,
);

initSheet();
initToast();

const view = $('#view');
const inlinePanel = $('[data-side-filters]');
mount(inlinePanel, radiusPanel('inline'));
const inline = bindRadiusPanel(inlinePanel, { mode: 'inline' });

/** Distance, place and filters. The filter button opens it further down, at the filters. */
function openRadiusSheet(atFilters: boolean) {
  if (matchMedia('(min-width: 1100px)').matches && parse(here()).name === 'deck') {
    $<HTMLInputElement>('[data-radius]', inlinePanel).focus();
    return;
  }
  const dialog = openSheet(t('sheet.radius.title'), radiusPanel('sheet'), { footer: applyFooter() });
  bindRadiusPanel($('.radius-panel', dialog), { mode: 'sheet', onApply: closeSheet });
  if (atFilters) $('.filters', dialog).scrollIntoView();
}
$$('[data-open-radius]').forEach((b) => b.addEventListener('click', () => openRadiusSheet(b.classList.contains('filters-button'))));

/** Who's signed in, at a glance: an initial and a first name where "Cuenta" would be. */
function account() {
  const user = state.user;
  const top = $<HTMLAnchorElement>('[data-account-top]');
  const tab = $<HTMLAnchorElement>('[data-account-tab]');
  if (!user) {
    mount(top, html`${t('nav.account')}`);
    mount(tab, html`${icon(User, 24)}<span>${t('nav.account')}</span>`);
    top.removeAttribute('aria-label');
    tab.removeAttribute('aria-label');
    return;
  }
  const first = user.name?.trim().split(/\s+/)[0] || null;
  const initial = (user.name?.trim() || user.email).charAt(0).toUpperCase();
  const label = first ?? t('nav.myAccount');
  const avatar = html`<span class="avatar" aria-hidden="true">${initial}</span>`;
  mount(top, html`${avatar}<span>${label}</span>`);
  mount(tab, html`${avatar}<span class="tabbar__name">${label}</span>`);
  const aria = t('nav.signedInAs', { who: user.name ? `${user.name} (${user.email})` : user.email });
  top.setAttribute('aria-label', aria);
  tab.setAttribute('aria-label', aria);
}

function chrome(route: Route) {
  document.documentElement.dataset.route = route.name;
  // The background's motifs follow the species switch: paws and bones, yarn and fish, or both.
  document.documentElement.dataset.species = state.species;
  $('[data-radius-place]').textContent = state.location ? `${state.location.name} · ` : '';
  $('[data-radius-label]').textContent = kmLabel(radius(), true);
  const n = activeFilterCount();
  const badge = $('[data-filter-badge]');
  badge.hidden = n === 0;
  badge.textContent = String(n);
  $$('[data-pips]').forEach(mountPips);
  account();
  $$<HTMLAnchorElement>('[data-nav]').forEach((a) => {
    const active =
      a.dataset.nav === route.name ||
      (['profile', 'shelters', 'shelter'].includes(route.name) && a.dataset.nav === 'deck') ||
      (['case', 'lost', 'post'].includes(route.name) && a.dataset.nav === 'help') ||
      (route.name === 'portal' && a.dataset.nav === 'account');
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const side = $('[data-side-slots]');
  mount(side, slots(true));
  bindSlots(side, { openProfile, explore });
}

/** What search engines and the tab are told about a route. Only the front page (and only at "/", since every
 *  unknown path draws it too), the animals and the legal texts are for search; the rest is private or empty. */
function describe(route: Route): Page {
  switch (route.name) {
    case 'deck':
      return { title: frontTitle, description: BRAND.description, index: location.pathname === '/' };
    case 'profile':
      return {}; // the Worker wrote its title and description; profile.ts adjusts them once the animal is known
    case 'legal':
      return { index: true }; // legal.ts: its title and description are in the language of the text
    case 'search':
      return { title: titled(t('nav.search')), description: BRAND.description, index: false };
    case 'shelters':
      return {}; // shelters.ts: its title and description are set with the list
    case 'shelter':
      return {}; // likewise, shelter.ts, once the shelter is known
    case 'help':
      return { title: titled(t('help.title')), description: t('help.lede'), index: true };
    case 'case':
      return {}; // the Worker wrote its title and description; help.ts adjusts them once the case is known
    case 'lost':
      return { title: titled(t('lost.title')), description: t('lost.lede'), index: true };
    case 'post':
      return {}; // likewise, lost.ts
    case 'list':
      return { title: titled(t('list.title')), description: BRAND.description, index: false };
    case 'account':
      return { title: titled(t('nav.account')), description: BRAND.description, index: false };
    case 'portal':
      return { title: titled(t('portal.title')), description: BRAND.description, index: false };
  }
}

function render(route = parse(here())) {
  chrome(route);
  setPage(describe(route));
  switch (route.name) {
    case 'deck':
      return renderDeck(view, { openProfile });
    case 'profile':
      return renderProfile(view, route.id, { back: () => (history.length > 1 ? history.back() : explore()), openProfile });
    case 'search':
      return renderSearch(view, route.q, { openProfile });
    case 'shelters':
      return renderShelters(view);
    case 'shelter':
      return renderShelter(view, route.slug);
    case 'help':
      return renderHelp(view);
    case 'case':
      return renderCase(view, route.id, { back: () => (history.length > 1 ? history.back() : navigate('/ayudar')) });
    case 'lost':
      return renderLost(view);
    case 'post':
      return renderPost(view, route.id, { back: () => (history.length > 1 ? history.back() : navigate('/perdidos')) });
    case 'list':
      return renderList(view, { openProfile, explore });
    case 'account':
      return renderAccount(view);
    case 'legal':
      return renderLegal(view, route.doc);
    case 'portal': {
      // Its own box, so an answer that arrives after they've left isn't drawn over the next page.
      const page = document.createElement('div');
      page.style.display = 'contents';
      view.replaceChildren(page);
      return renderPortal(page, route);
    }
  }
}

// A one-tap link from the sign-in email lands on /entrar?t=…&next=…. Take the token off the URL before
// anything renders, then post it; the server only signs in on that POST, never on the link's GET.
const linkParams = location.pathname === '/entrar' ? new URLSearchParams(location.search) : null;
const linkToken = linkParams?.get('t') ?? null;
if (linkParams) {
  // Links sent before PAT-32 carry a hash route ("#/lista") as next.
  const next = (linkParams.get('next') ?? '').replace(/^#/, '');
  history.replaceState(null, '', isAppPath(next) ? next : '/');
}

let current = parse(here());
startNavigation(() => {
  const next = parse(here());
  const morph = (current.name === 'deck' && next.name === 'profile') || (current.name === 'profile' && next.name === 'deck');
  current = next;
  if (sheetEl().open) sheetEl().close();
  // Shelters move requests along while the app is open: opening Mi lista fetches where they stand now.
  if (next.name === 'list' && state.signedIn) void loadRequests().catch(() => {});
  const run = () => {
    render(next);
    window.scrollTo(0, 0);
  };
  (morph ? transition(run) : (run(), Promise.resolve())).then(() => {
    (view.querySelector<HTMLElement>('[data-autofocus]') ?? view.querySelector<HTMLElement>('[data-focus], h1'))?.focus({ preventScroll: true });
  });
});

subscribe(() => {
  // The URL as it is now: a list records its tab with replaceState, which doesn't navigate.
  current = parse(here());
  render(current);
  inline.refresh();
});

render(current);

// Sign-in state lives on the server; errors from a sign-in redirect arrive as ?error=… on the URL.
const returnParams = new URLSearchParams(location.search);
const authError = returnParams.get('error');
const justSignedIn = returnParams.has('signedin');
if (authError) toast(errorText(authError));
if (authError || justSignedIn) history.replaceState(null, '', location.pathname);
// Where to measure distances from: the saved area, or Cloudflare's coarse IP location (Gazcue outside the DR).
if (state.location) void loadPets();
else
  api
    .whereami()
    .then(({ place }) => setLocation(place))
    .catch(() => update((s) => (s.petsStatus = 'error')));

const signedIn = linkToken
  ? api.emailLink(linkToken).then(
      (user) => (toast(t('auth.signedIn', { who: user.name ?? user.email })), user),
      (err) => (toast(errorText(err instanceof ApiError && err.code === 'link' ? 'link' : 'network')), api.me()),
    )
  : api.me().then((user) => (user && justSignedIn && toast(t('auth.signedIn', { who: user.name ?? user.email })), user));
signedIn
  .then((user) => {
    setUser(user);
    void resumePendingRequest(takePendingRequest());
  })
  .catch(() => {
    /* API unreachable (e.g. static preview): stay signed out */
  });
