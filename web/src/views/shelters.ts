import { AtSign, BadgeCheck, House, MapPin, Search as SearchIcon, X } from 'lucide';
import { api, type ShelterListItem } from '../api';
import { $, html, icon, mount, type Raw } from '../dom';
import { areaText, t } from '../i18n';
import { fold } from '../search';
import { setPage, titled } from '../seo';

// /refugios: every shelter, claimed or not, with a way to find one by name or place.
// The list is short (one row per shelter), so it loads once and the search filters it on the phone.

let list: ShelterListItem[] | null = null;
let status: 'idle' | 'loading' | 'error' = 'idle';
let fresh = false;
/** A shelter was just claimed: the next visit asks the server again, past the browser's copy. */
export const forgetShelters = () => ((list = null), (status = 'idle'), (fresh = true));
/** What's typed, kept here so a redraw (any store update) doesn't lose it. */
let query = '';

/** Verified (claimed) or sin reclamar: a shape and a word, never colour alone. */
export const shelterChip = (s: 'verified' | 'unclaimed'): Raw =>
  s === 'verified'
    ? html`<span class="status-chip status-chip--verified">${icon(BadgeCheck, 16)}${t('shelters.claimed')}</span>`
    : html`<span class="status-chip status-chip--unclaimed">${icon(AtSign, 16)}${t('shelters.unclaimed')}</span>`;

const animalsText = ({ animals: n, status, checkedAt }: ShelterListItem) =>
  t(n === 1 ? 'shelters.animals.one' : n ? 'shelters.animals.many' : status === 'unclaimed' && !checkedAt ? 'shelters.animals.elsewhere' : 'shelters.animals.none', { n });

function row(s: ShelterListItem): Raw {
  return html`
    <li>
      <a class="result shelter-row" href="/refugios/${encodeURIComponent(s.slug)}">
        <span class="shelter__mark" aria-hidden="true">${icon(House, 22)}</span>
        <span class="result__text">
          <strong class="result__name">${s.name}</strong>
          <span class="result__where">${icon(MapPin, 15)}<span>${areaText(s.place)}</span></span>
          <span class="shelter-row__meta">${shelterChip(s.status)}<span class="shelter-row__count">${animalsText(s)}</span></span>
        </span>
      </a>
    </li>`;
}

/** Every word typed appears in the name or the place. */
const matching = (all: ShelterListItem[], q: string) => {
  const words = fold(q).split(' ').filter(Boolean);
  return words.length ? all.filter((s) => words.every((w) => fold(`${s.name} ${s.place.name} ${s.place.municipality} ${s.place.province}`).includes(w))) : all;
};

function results(q: string): Raw {
  if (!list) {
    return status === 'error'
      ? html`<div class="search__failed" role="alert"><p>${t('shelters.error')}</p><button class="button button--outline button--small" type="button" data-retry>${t('deck.retry')}</button></div>`
      : html`<p class="loading-note" role="status">${t('shelters.loading')}</p>`;
  }
  if (!list.length) return html`<p class="passed__empty">${t('shelters.empty')}</p>`;
  const found = matching(list, q);
  if (!found.length) return html`<p class="passed__empty" role="status">${t('shelters.none', { q: q.trim() })}</p>`;
  return html`<p class="search__count" role="status">${t(found.length === 1 ? 'shelters.count.one' : 'shelters.count.many', { n: found.length })}</p>
    <ul class="results">${found.map(row)}</ul>`;
}

export function renderShelters(root: HTMLElement) {
  setPage({ title: titled(t('shelters.title')), description: t('shelters.lede'), index: true });
  if (!list && status === 'idle') {
    status = 'loading';
    api
      .publicShelters(fresh)
      .then((shelters) => ((list = shelters), (status = 'idle')))
      .catch(() => (status = 'error'))
      .finally(() => location.pathname === '/refugios' && renderShelters(root));
  }
  const typing = document.activeElement instanceof HTMLInputElement && root.contains(document.activeElement);
  mount(
    root,
    html`
      <section class="search shelters" aria-labelledby="shelters-title">
        <h1 class="page-title" id="shelters-title" tabindex="-1" data-focus>${t('shelters.title')}</h1>
        <p class="lede">${t('shelters.lede')}</p>
        <form class="search__form" role="search" data-form>
          <label class="search__field">
            <span class="sr-only">${t('shelters.search')}</span>
            ${icon(SearchIcon, 20)}
            <input class="search__input" type="search" value="${query}" placeholder="${t('shelters.searchPlaceholder')}" autocomplete="off" spellcheck="false" enterkeyhint="search" data-shelter-search />
            <button class="icon-button search__clear" type="button" data-clear aria-label="${t('shelters.clear')}" ${query ? '' : 'hidden'}>${icon(X, 18)}</button>
          </label>
        </form>
        <div data-results></div>
      </section>`,
  );
  const input = $<HTMLInputElement>('[data-shelter-search]', root);
  const clear = $<HTMLButtonElement>('[data-clear]', root);
  const box = $('[data-results]', root);
  const paint = () => {
    mount(box, results(query));
    box.querySelector('[data-retry]')?.addEventListener('click', () => ((status = 'idle'), renderShelters(root)));
  };
  paint();
  input.addEventListener('input', () => {
    query = input.value;
    clear.hidden = !query;
    paint();
  });
  clear.addEventListener('click', () => {
    query = input.value = '';
    clear.hidden = true;
    paint();
    input.focus();
  });
  $('[data-form]', root).addEventListener('submit', (e) => {
    e.preventDefault();
    input.blur();
  });
  if (typing) {
    input.focus();
    input.setSelectionRange(query.length, query.length);
  }
}
