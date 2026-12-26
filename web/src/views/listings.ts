import { AtSign, Copy, Eye, EyeOff, Handshake, HeartHandshake, ListChecks, PencilLine, Plus, Syringe, type IconNode } from 'lucide';
import { api, ApiError, type Imported, type Listing, type ListingReview, type ListingShelter, type ListingSummary, type PortalShelter, type ManyChange, type PetForm, type PetStatus, type WithdrawReason } from '../api';
import { ageMonths, type PetSummary } from '../data';
import { $, $$, html, icon, mount, type Raw } from '../dom';
import { ago, failText, pesos, t, type Key } from '../i18n';
import { moneyWords } from '../money';
import { petChanged, placePet, state } from '../store';
import { age, canvas, miniFrame } from '../ui/canvas';
import { openOutcome, outcomeButton } from '../ui/outcome';
import { bindPhotoEditor, photoEditor } from '../ui/photo-editor';
import { back } from '../ui/menu';
import { closeSheet, openSheet } from '../ui/sheet';
import { toast } from '../ui/toast';
import { here, navigate } from '../nav';
import { accountNames, safeUrl } from '../ui/external';

// A shelter's animals in the portal (PAT-8): the list at /refugio/<id>/animales, and the form at
// …/animales/nuevo or …/animales/<petId>. Any shelter that isn't suspended can prepare drafts; verified
// shelters publish, and a published animal reaches adopters at once. Photos (PAT-9) are resized on the
// phone and sent when the form is saved, along with their order and framing.

const STATUS_ICON: Record<PetStatus, IconNode> = {
  draft: PencilLine,
  in_review: PencilLine,
  available: Eye,
  reserved: Handshake,
  adopted: HeartHandshake,
  withdrawn: EyeOff,
};
/** Labels that change with the animal's sex; the others (Borrador, En proceso…) read the same. */
const FEMININE: Partial<Record<PetStatus, Key>> = { available: 'listing.statusF.available', adopted: 'listing.statusF.adopted', withdrawn: 'listing.statusF.withdrawn' };
const petChip = (p: { status: PetStatus; sex: string | null }) =>
  html`<span class="status-chip status-chip--pet-${p.status}">${icon(STATUS_ICON[p.status], 16)}${t((p.sex === 'hembra' && FEMININE[p.status]) || `listing.status.${p.status}`)}</span>`;

const notFound = (root: HTMLElement) =>
  mount(root, html`<section class="portal"><p class="loading-note" role="alert">${t('listing.notFound')}</p><a class="button button--outline" href="/refugio">${t('portal.back')}</a></section>`);

// ---------- The shelter's animals ----------

type Tab = 'active' | 'adopted' | 'withdrawn';
const tabOf = (s: PetStatus): Tab => (s === 'adopted' || s === 'withdrawn' ? s : 'active');
/** How each tab reads in the URL (…/animales?ver=adoptados). */
const SLUG: Record<Tab, string> = { active: 'activos', adopted: 'adoptados', withdrawn: 'retirados' };
const tabFromSlug = (slug: string | null): Tab => (Object.keys(SLUG) as Tab[]).find((k) => SLUG[k] === slug) ?? 'active';

export async function renderListings(root: HTMLElement, shelterId: string, slug: string | null = null) {
  const tab = tabFromSlug(slug);
  mount(root, html`<p class="loading-note" role="status">${t('portal.loading')}</p>`);
  let shelter: ListingShelter;
  let pets: ListingSummary[];
  try {
    ({ shelter, pets } = await api.shelterPets(shelterId));
  } catch {
    return notFound(root);
  }
  // Only an owner can turn the reading of its Instagram on or off; a shelter without one has no feed.
  const feed = shelter.role === 'owner' && shelter.status === 'verified' ? await api.shelter(shelterId).then((r) => r.shelter.feed ?? null).catch(() => null) : null;
  const base = `/refugio/${encodeURIComponent(shelter.id)}/animales`;
  const canAdd = shelter.status !== 'suspended';
  // Tabs appear once something has ended; empty ones (other than Activos) stay hidden. They carry no
  // counts: with them, three tabs don't fit a 360 px phone.
  const counts: Record<Tab, number> = { active: 0, adopted: 0, withdrawn: 0 };
  for (const p of pets) counts[tabOf(p.status)]++;
  const shown = pets.filter((p) => tabOf(p.status) === tab);
  const empty = tab === 'active' ? t('listing.empty') : t(`listing.empty.${tab}`);
  // Choosing several is for the Activos tab (ended ones are relisted one by one), with two or more there.
  const canPick = canAdd && tab === 'active' && shown.length > 1;
  if (picking && (picking.shelterId !== shelterId || !canPick)) picking = null;
  if (picking) for (const id of [...picking.ids]) if (!shown.some((p) => p.id === id)) picking.ids.delete(id);
  const chosen = picking?.ids ?? new Set<string>();
  mount(
    root,
    html`
      <section class="portal" aria-labelledby="portal-title">
        ${back('/refugio', t('portal.title'))}
        <div class="listings__head">
          <h1 class="page-title" id="portal-title" tabindex="-1" data-focus>${t('listing.title')}</h1>
          <p class="portal__who">${shelter.name}</p>
        </div>
        ${shelter.status === 'verified' || shelter.status === 'unclaimed' ? '' : html`<p class="portal-card__reason">${t(shelter.status === 'suspended' ? 'listing.suspendedNote' : 'listing.unverifiedNote')}</p>`}
        ${feed && feed.status !== 'removed' ? feedToggle(feed) : ''}
        ${canAdd
          ? html`<div class="listings__tools">
              <a class="button button--primary" href="${withRules(`${base}/nuevo`)}">${icon(Plus, 20)}${t('listing.add')}</a>
              ${canPick && !picking ? html`<button class="text-button" type="button" data-pick-start>${icon(ListChecks, 18)}${t('many.start')}</button>` : ''}
            </div>`
          : ''}
        ${counts.adopted || counts.withdrawn
          ? html`<nav class="list-tabs" aria-label="${t('listing.title')}">
              ${(['active', 'adopted', 'withdrawn'] as Tab[])
                .filter((k) => counts[k] || k === 'active' || k === tab)
                .map(
                  (k) => html`<button class="list-tabs__tab" type="button" data-tab="${k}" aria-current="${k === tab ? 'page' : 'false'}">${t(`listing.tab.${k}`)}</button>`,
                )}
            </nav>`
          : ''}
        ${picking ? html`<div class="many-slot" data-many-slot>${manyBar(chosen.size, shown.length)}</div>` : ''}
        ${shown.length ? html`<ul class="listings">${shown.map((p) => (picking ? pickRow(p, chosen.has(p.id)) : row(p, base, canAdd)))}</ul>` : html`<p class="passed__empty">${empty}</p>`}
      </section>`,
  );
  const toggle = root.querySelector<HTMLInputElement>('[data-feed]');
  toggle?.addEventListener('change', async () => {
    toggle.disabled = true;
    try {
      const now = await api.setFeedActive(shelterId, toggle.checked);
      toggle.checked = now.status === 'active';
      $('[data-feed-hint]', root).textContent = feedHint(now);
      toast(t(toggle.checked ? 'feed.portal.nowOn' : 'feed.portal.nowOff'));
      if (!toggle.checked && pets.some((p) => p.imported && p.status === 'draft')) return redraw(); // those are gone
    } catch (err) {
      toggle.checked = !toggle.checked;
      toast(failText(err));
    }
    toggle.disabled = false;
  });
  const show = (k: Tab) => {
    history.replaceState(null, '', `${base}?ver=${SLUG[k]}`);
    void renderListings(root, shelterId, SLUG[k]);
  };
  const redraw = () => void renderListings(root, shelterId, SLUG[tab]);
  $$<HTMLButtonElement>('[data-tab]', root).forEach((b) => b.addEventListener('click', () => ((picking = null), show(b.dataset.tab as Tab))));
  // Ending or relisting moves the animal to another tab; follow it there.
  $$<HTMLButtonElement>('[data-outcome]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const p = pets.find((x) => x.id === b.dataset.outcome)!;
      openOutcome(p, shelter.id, (change) => show(tabOf(change.pet.status)));
    }),
  );
  // "En proceso" in one tap, without opening the animal.
  $$<HTMLButtonElement>('[data-quick]', root).forEach((b) =>
    b.addEventListener('click', async () => {
      const p = pets.find((x) => x.id === b.dataset.quick)!;
      const reserved = p.status === 'available';
      b.disabled = true;
      try {
        await api.setAvailability(p.id, { reserved });
        petChanged(p.id);
        toast(t(reserved ? 'listing.reservedOn' : 'listing.reservedOff', { name: p.name }));
        redraw();
      } catch (err) {
        b.disabled = false;
        toast(failText(err));
      }
    }),
  );

  // Choosing several, then one change for all of them.
  root.querySelector('[data-pick-start]')?.addEventListener('click', () => ((picking = { shelterId, ids: new Set() }), redraw()));
  const slot = root.querySelector<HTMLElement>('[data-many-slot]');
  if (!slot || !picking) return;
  const ids = picking.ids;
  const bindBar = () => {
    $('[data-pick-cancel]', slot).addEventListener('click', () => ((picking = null), redraw()));
    $('[data-pick-all]', slot).addEventListener('click', () => {
      const all = ids.size < shown.length;
      ids.clear();
      if (all) shown.forEach((p) => ids.add(p.id));
      redraw();
    });
    $('[data-pick-act]', slot).addEventListener('click', () => {
      const these = shown.filter((p) => ids.has(p.id));
      if (these.length) openMany(shelter.id, these, () => ((picking = null), redraw()));
    });
  };
  bindBar();
  // Ticking one only redraws the bar: the list (and the keyboard's place in it) stays put.
  $$<HTMLInputElement>('[data-pick-id]', root).forEach((box) =>
    box.addEventListener('change', () => {
      if (box.checked) ids.add(box.dataset.pickId!);
      else ids.delete(box.dataset.pickId!);
      box.closest('.listing-item')!.classList.toggle('is-picked', box.checked);
      mount(slot, manyBar(ids.size, shown.length));
      bindBar();
    }),
  );
}

type Feed = NonNullable<PortalShelter['feed']>;
const feedHint = (f: Feed) =>
  f.status === 'active' ? [t('feed.portal.on'), f.checkedAt && t('feed.portal.checked', { when: ago(f.checkedAt) })].filter(Boolean).join(' ') : t('feed.portal.off');

/** The switch for reading the shelter's own Instagram: on is its permission; off keeps the animals already published. */
const feedToggle = (f: Feed): Raw => html`
  <div class="feed-toggle">
    <label class="check"><input type="checkbox" data-feed ${f.status === 'active' ? 'checked' : ''} /><span>${t('feed.portal.label', { handle: accountNames(f) })}</span></label>
    <p class="muted" data-feed-hint>${feedHint(f)}</p>
  </div>`;

function row(p: ListingSummary, base: string, canChange: boolean): Raw {
  const ends = canChange && p.status !== 'draft' && p.status !== 'in_review';
  const live = p.status === 'available' || p.status === 'reserved';
  return html`
    <li class="listing-item">
      <a class="listing-row" href="${base}/${encodeURIComponent(p.id)}" aria-label="${t('listing.editPet', { name: p.name })}">
        ${rowBody(p)}
      </a>
      ${ends
        ? html`<div class="row-actions">
            ${canChange && live ? html`<button class="button button--ghost button--small" type="button" data-quick="${p.id}">${icon(p.status === 'available' ? Handshake : Eye, 16)}${t(p.status === 'available' ? 'many.quickReserve' : 'many.quickRelease')}</button>` : ''}
            ${outcomeButton(p, 'button--ghost button--small')}
          </div>`
        : ''}
    </li>`;
}

const rowBody = (p: ListingSummary): Raw => html`
  ${miniFrame(p, 'sm')}
  <span class="listing-row__text">
    <strong class="listing-row__name">${p.name}</strong>
    <span class="listing-row__meta">${[t(`listing.species.${p.species}`), p.sex && t(`sex.${p.sex}`), age(p)].filter(Boolean).join(' · ')}</span>
    ${p.openRequests ? html`<span class="listing-row__meta">${t(p.openRequests === 1 ? 'listing.requests1' : 'listing.requestsN', { n: p.openRequests })}</span>` : ''}
  </span>
  <span class="listing-row__status">${p.imported ? html`<span class="status-chip status-chip--instagram">${icon(AtSign, 16)}${t('listing.fromInstagram')}</span>` : ''}${petChip(p)}</span>`;

// ---------- Several at once (PAT-33) ----------

/** The animals chosen on the Activos tab. Kept outside the page so a redraw (any store update) keeps them. */
let picking: { shelterId: string; ids: Set<string> } | null = null;

const pickRow = (p: ListingSummary, on: boolean): Raw => html`
  <li class="listing-item${on ? ' is-picked' : ''}">
    <label class="listing-row listing-row--pick">
      <input class="listing-row__box" type="checkbox" data-pick-id="${p.id}" ${on ? 'checked' : ''} aria-label="${p.name}" />
      ${rowBody(p)}
    </label>
  </li>`;

const manyBar = (n: number, total: number): Raw => html`
  <div class="many-bar" data-many-bar role="region" aria-label="${t('many.start')}">
    <span class="many-bar__count" role="status">${t(n === 1 ? 'many.chosen1' : 'many.chosenN', { n })}</span>
    <button class="button button--primary button--small" type="button" data-pick-act ${n ? '' : 'disabled'}>${t('many.change')}</button>
    <span class="many-bar__links">
      <button class="text-button" type="button" data-pick-all>${t(n === total ? 'many.none' : 'many.all')}</button>
      <button class="text-button" type="button" data-pick-cancel>${t('request.cancel')}</button>
    </span>
  </div>`;

type ManyAction = 'reserved' | 'available' | 'adopted' | 'withdrawn' | 'health';
const MANY: { action: ManyAction; glyph: IconNode }[] = [
  { action: 'reserved', glyph: Handshake },
  { action: 'available', glyph: Eye },
  { action: 'adopted', glyph: HeartHandshake },
  { action: 'withdrawn', glyph: EyeOff },
  { action: 'health', glyph: Syringe },
];
/** "un animal", "3 animales". */
const animals = (n: number) => t(n === 1 ? 'many.one' : 'many.some', { n });
const WITHDRAW: WithdrawReason[] = ['familia_original', 'salud', 'fallecio', 'otro'];

/** The sheet: which change, then (for some) one more question, then the change for all of them. */
function openMany(shelterId: string, pets: ListingSummary[], done: () => void) {
  const n = pets.length;
  const dialog = openSheet(
    t('many.title', { what: animals(n) }),
    html`<div class="outcome__choices">
      ${MANY.map(
        ({ action, glyph }) =>
          html`<button class="outcome__choice" type="button" data-many="${action}">${icon(glyph, 24)}<span><strong>${t(`many.${action}`)}</strong><small>${t(`many.${action}Hint`)}</small></span></button>`,
      )}
    </div>`,
  );
  $$<HTMLButtonElement>('[data-many]', dialog).forEach((b) =>
    b.addEventListener('click', () => {
      const action = b.dataset.many as ManyAction;
      if (action === 'reserved' || action === 'available') return void apply({ ids: pets.map((p) => p.id), action });
      step(action);
    }),
  );

  const step = (action: 'adopted' | 'withdrawn' | 'health') => {
    // Those with open requests may have gone home with one of those families: one at a time, the shelter picks it.
    const asked = pets.filter((p) => p.openRequests > 0);
    const body =
      action === 'adopted'
        ? html`<p>${t(n - asked.length === 1 ? 'many.adoptedNote1' : 'many.adoptedNoteN', { n: n - asked.length })}</p>
            ${asked.length ? html`<p class="portal-card__reason">${t('many.adoptedSkip', { names: asked.map((p) => p.name).join(', ') })}</p>` : ''}`
        : action === 'withdrawn'
          ? html`<fieldset class="question"><legend>${t('outcome.withdrawWhy')}</legend>
                <div class="segmented segmented--wrap">${WITHDRAW.map((r) => html`<label><input type="radio" name="reason" value="${r}" /><span>${t(`outcome.reason.${r}`)}</span></label>`)}</div>
              </fieldset>
              <p class="muted">${t('many.withdrawnNote')}</p>`
          : html`<p class="muted">${t('many.healthNote')}</p>
              <div class="checks">
                <label class="check"><input type="checkbox" name="vaccinated" /><span>${t('listing.vaccinated')}</span></label>
                <label class="check"><input type="checkbox" name="sterilized" /><span>${t('listing.sterilized')}</span></label>
                <label class="check"><input type="checkbox" name="dewormed" /><span>${t('listing.dewormed')}</span></label>
              </div>`;
    const sheet = openSheet(
      t(`many.${action}Title`, { what: animals(n) }),
      html`<form class="outcome__form" id="many-form" novalidate>${body}<p class="form-error" role="alert" hidden data-error></p></form>`,
      {
        footer: html`<button class="button button--ghost" type="button" data-cancel>${t('request.cancel')}</button>
          <button class="button button--primary" type="submit" form="many-form" ${action === 'adopted' && asked.length === n ? 'disabled' : ''}>${t(`many.${action}Confirm`)}</button>`,
      },
    );
    $('[data-cancel]', sheet).addEventListener('click', () => closeSheet());
    $<HTMLFormElement>('#many-form', sheet).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget as HTMLFormElement);
      const error = $('[data-error]', sheet);
      const ids = pets.map((p) => p.id);
      if (action === 'adopted') return void apply({ ids, action });
      if (action === 'withdrawn') {
        const reason = f.get('reason') as WithdrawReason | null;
        if (!reason) return ((error.textContent = t('outcome.pickReason')), (error.hidden = false));
        return void apply({ ids, action, reason });
      }
      const health = Object.fromEntries((['vaccinated', 'sterilized', 'dewormed'] as const).filter((k) => f.get(k) === 'on').map((k) => [k, true]));
      if (!Object.keys(health).length) return ((error.textContent = t('many.pickHealth')), (error.hidden = false));
      void apply({ ids, action, health });
    });
  };

  const apply = async (change: ManyChange) => {
    $$<HTMLButtonElement>('button', dialog).forEach((b) => (b.disabled = true)); // one sheet, whichever step it's on
    try {
      const r = await api.changeMany(shelterId, change);
      r.changed.forEach((id) => petChanged(id));
      closeSheet();
      const asked = r.skipped.filter((s) => s.why === 'has_requests').length;
      const other = r.skipped.length - asked;
      toast(
        [
          t(r.changed.length === 1 ? 'many.done1' : 'many.doneN', { n: r.changed.length }),
          asked ? t('many.skippedAsked', { n: asked }) : '',
          other ? t('many.skippedOther', { n: other }) : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
      done();
    } catch (err) {
      closeSheet();
      toast(failText(err));
    }
  };
}

// ---------- The form ----------

/** The rules for listing come first, the first time (PAT-16): then on to `path`. */
const withRules = (path: string) => (state.user?.listerRules ? path : `/refugio/reglas?siguiente=${encodeURIComponent(path)}`);

export async function renderListingForm(root: HTMLElement, shelterId: string, petId: string | null, copyOf: string | null = null) {
  // A new animal (or a copy) by someone who hasn't read the rules yet: the rules first.
  if (!petId && state.user && !state.user.listerRules) return navigate(withRules(here()));
  mount(root, html`<p class="loading-note" role="status">${t('portal.loading')}</p>`);
  try {
    if (petId) {
      const { shelter, pet } = await api.listing(petId);
      if (shelter.id !== shelterId) throw new ApiError('not_found', {});
      form(root, shelter, pet);
    } else if (copyOf) {
      // A littermate: the same details to start from, but its own name and photos.
      const { shelter, pet } = await api.listing(copyOf);
      if (shelter.id !== shelterId || shelter.status === 'suspended') throw new ApiError('not_found', {});
      form(root, shelter, null, pet);
    } else {
      const { shelter } = await api.shelterPets(shelterId);
      if (shelter.status === 'suspended') throw new ApiError('not_found', {});
      form(root, shelter, null);
    }
  } catch {
    notFound(root);
  }
}

const BLANK: PetForm = {
  species: 'perro',
  name: '',
  sex: 'hembra',
  birthDate: null,
  birthDateEstimated: true,
  size: 'mediano',
  energy: 'media',
  goodWith: { kids: null, dogs: null, cats: null },
  health: { vaccinated: false, sterilized: false, dewormed: false },
  story: '',
  needs: [],
  adoptionFeeDop: null,
  inCareSince: null,
};

const today = () => new Date().toISOString().slice(0, 10);
/** The first of the month, `months` back: close enough for an estimated age, and never in the future. */
function monthsAgo(months: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - months);
  return d.toISOString().slice(0, 10);
}

const ERRORS = [
  'invalid_species', 'invalid_name', 'invalid_sex', 'invalid_birth_date', 'invalid_size', 'invalid_energy', 'invalid_fee', 'fee_over_cap', 'fee_not_allowed',
  'invalid_in_care_since', 'shelter_not_verified', 'too_young', 'story_required', 'shelter_suspended',
  'photo_required', 'photos_full', 'upload_limit', 'storage_full', 'image_too_large', 'invalid_image', 'duplicate_photo', 'last_photo', 'too_many_pets',
] as const;
function form(root: HTMLElement, shelter: ListingShelter, existing: Listing | null, copyOf: Listing | null = null) {
  const v: PetForm = existing ? { ...BLANK, ...existing } : copyOf ? { ...BLANK, ...copyOf, name: '' } : { ...BLANK };
  const months = ageMonths(v.birthDate || null);
  const draft = !existing || existing.status === 'draft';
  // An animal read from Instagram may keep any of its facts unknown; an admin publishes for an unclaimed shelter.
  const imported = existing?.imported ?? null;
  const canPublish = shelter.status === 'verified' || shelter.status === 'unclaimed';
  const list = `/refugio/${encodeURIComponent(shelter.id)}/animales`;

  const choice = (name: string, legend: string, given: [string, string][], value: string | null, wrap = false) => {
    const options = imported ? [...given, ['', t('listing.unsure')] as [string, string]] : given;
    return html`
    <fieldset class="question">
      <legend>${legend}</legend>
      <div class="segmented${wrap || options.length > 3 ? ' segmented--wrap' : ''}${options.length === 3 ? ' segmented--three' : ''}">
        ${options.map(([val, label]) => html`<label><input type="radio" name="${name}" value="${val}" ${val === (value ?? '') ? 'checked' : ''} /><span>${label}</span></label>`)}
      </div>
    </fieldset>`;
  };
  const check = (name: string, label: Key, on: boolean) => html`<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''} /><span>${t(label)}</span></label>`;

  mount(
    root,
    html`
      <section class="portal portal--listing" aria-labelledby="portal-title">
        ${back(list, t('listing.title'))}
        <h1 class="page-title" id="portal-title" tabindex="-1" data-focus>${existing ? existing.name : t('listing.newTitle')}</h1>
        ${copyOf ? html`<p class="portal-card__reason">${t('listing.copyNote', { name: copyOf.name })}</p>` : ''}
        ${existing ? html`<p class="listing-status" data-status-line>${statusLine(existing)}</p>` : ''}
        ${imported ? importedNote(imported) : ''}
        ${existing?.review ? html`<p class="portal-card__reason">${reviewNote(existing.review)}</p>` : ''}
        ${existing && shelter.status !== 'suspended'
          ? html`<a class="button button--outline button--small listing-copy" href="${list}/nuevo?desde=${encodeURIComponent(existing.id)}">${icon(Copy, 16)}${t('listing.copy')}</a>`
          : ''}
        ${existing && ['available', 'reserved'].includes(existing.status) ? availability(existing) : ''}
        ${existing && ['available', 'reserved', 'adopted', 'withdrawn'].includes(existing.status) ? ending(existing) : ''}
        <form class="portal-form listing-form" id="pet-form" novalidate>
          <div class="listing-form__layout">
          <div class="listing-form__fields">
            <fieldset class="form-section">
              <legend class="section-title">${t('listing.photos')}</legend>
              <p class="muted">${t('listing.photosNote')}</p>
              ${photoEditor()}
            </fieldset>

            <fieldset class="form-section">
              <legend class="section-title">${t('listing.basics')}</legend>
              ${choice('species', t('listing.speciesLabel'), [['perro', t('listing.species.perro')], ['gato', t('listing.species.gato')]], v.species)}
              <label class="field">
                <span class="field__label">${t('listing.name')}</span>
                <input class="field__input" name="name" maxlength="40" value="${v.name}" autocomplete="off" />
              </label>
              ${choice('sex', t('fact.sex'), [['hembra', t('sex.hembra')], ['macho', t('sex.macho')]], v.sex)}
              <fieldset class="question">
                <legend>${t('fact.age')}</legend>
                <div class="segmented">
                  <label><input type="radio" name="ageMode" value="aprox" ${v.birthDateEstimated ? 'checked' : ''} /><span>${t('listing.ageApprox')}</span></label>
                  <label><input type="radio" name="ageMode" value="exacta" ${v.birthDateEstimated ? '' : 'checked'} /><span>${t('listing.ageExact')}</span></label>
                </div>
                <div class="age-approx" data-age="aprox" ${v.birthDateEstimated ? '' : 'hidden'}>
                  <label class="field"><span class="field__label">${t('listing.years')}</span><input class="field__input" name="years" type="number" inputmode="numeric" min="0" max="30" value="${months === null ? '' : Math.floor(months / 12)}" /></label>
                  <label class="field"><span class="field__label">${t('listing.months')}</span><input class="field__input" name="months" type="number" inputmode="numeric" min="0" max="11" value="${months === null ? '' : months % 12}" /></label>
                </div>
                <label class="field" data-age="exacta" ${v.birthDateEstimated ? 'hidden' : ''}>
                  <span class="field__label">${t('listing.birthDate')}</span>
                  <input class="field__input" name="birthDate" type="date" max="${today()}" value="${v.birthDateEstimated ? '' : v.birthDate}" />
                </label>
                <p class="field__hint">${t('listing.ageHint')}${imported ? ` ${t('listing.ageUnsure')}` : ''}</p>
              </fieldset>
              ${choice('size', t('fact.size'), [['pequeno', t('size.pequeno')], ['mediano', t('size.mediano')], ['grande', t('size.grande')]], v.size)}
              ${choice('energy', t('fact.energy'), [['tranquila', t('energy.tranquila')], ['media', t('energy.media')], ['alta', t('energy.alta')]], v.energy)}
            </fieldset>

            <fieldset class="form-section">
              <legend class="section-title">${t('compat.label')}</legend>
              <p class="muted">${t('listing.compatNote')}</p>
              ${triQuestion('kids', t('listing.withKids'), v.goodWith.kids)}
              <div data-companions>${companionQuestions(v)}</div>
            </fieldset>

            <fieldset class="form-section">
              <legend class="section-title">${t('profile.health')}</legend>
              <div class="checks">
                ${check('vaccinated', 'listing.vaccinated', v.health.vaccinated)}
                ${check('sterilized', 'listing.sterilized', v.health.sterilized)}
                ${check('dewormed', 'listing.dewormed', v.health.dewormed)}
              </div>
            </fieldset>

            <fieldset class="form-section">
              <legend class="section-title">${t('profile.story')}</legend>
              <label class="field">
                <span class="field__label">${t('listing.story')}</span>
                <textarea class="field__input field__input--area" name="story" rows="5" maxlength="2000">${v.story}</textarea>
                <span class="field__hint">${t('listing.storyHint')}</span>
              </label>
              <p class="money-warning" role="status" data-money hidden></p>
              <label class="field">
                <span class="field__label">${t('profile.needs')} <span class="muted">(${t('request.optional')})</span></span>
                <textarea class="field__input field__input--area" name="needs" rows="3" maxlength="420">${v.needs.join('\n')}</textarea>
                <span class="field__hint">${t('listing.needsHint')}</span>
              </label>
              ${shelter.kind === 'private'
                ? html`<p class="muted">${t('lister.noFee')}</p>`
                : html`
              <label class="field">
                <span class="field__label">${t('profile.fee')} <span class="muted">(${t('request.optional')})</span></span>
                <span class="money"><span class="money__unit" aria-hidden="true">RD$</span><input class="field__input" name="fee" type="number" inputmode="numeric" min="0" max="${Math.max(shelter.feeCapDop, existing?.adoptionFeeDop ?? 0)}" step="1" value="${v.adoptionFeeDop ?? ''}" aria-describedby="fee-hint" /></span>
                <span class="field__hint" id="fee-hint">${t('listing.feeHint', { cap: pesos(shelter.feeCapDop) })}</span>
              </label>
              `}
              <label class="field">
                <span class="field__label">${t(shelter.kind === 'private' ? 'lister.inCareSince' : 'listing.inCareSince')} <span class="muted">(${t('request.optional')})</span></span>
                <input class="field__input" name="inCareSince" type="date" max="${today()}" value="${v.inCareSince ?? ''}" />
              </label>
            </fieldset>
          </div>

          <aside class="listing-preview" aria-labelledby="preview-title">
            <h2 class="form-subsection__title" id="preview-title">${t('listing.preview')}</h2>
            <div class="listing-preview__card" data-preview aria-hidden="true"></div>
          </aside>
          </div>

          <div class="listing-form__actions">
            ${draft && !canPublish ? html`<p class="muted">${t('listing.publishLater')}</p>` : ''}
            <p class="form-error" role="alert" hidden data-error></p>
            <p class="muted" role="status" data-progress></p>
            <div class="listing-form__buttons">
              ${draft
                ? html`
                    <button class="button ${canPublish ? 'button--outline' : 'button--primary'}" type="submit" value="draft" data-send>${t('listing.saveDraft')}</button>
                    ${canPublish ? html`<button class="button button--primary" type="submit" value="publish" data-send>${t('listing.publish')}</button>` : ''}`
                : html`<button class="button button--primary" type="submit" value="save" data-send>${t('listing.save')}</button>`}
            </div>
          </div>
        </form>
      </section>`,
  );

  if (existing) bindAvailability(root, existing);
  root.querySelector<HTMLButtonElement>('[data-outcome]')?.addEventListener('click', () =>
    openOutcome(existing!, shelter.id, () => renderListingForm(root, shelter.id, existing!.id)),
  );
  const formEl = $<HTMLFormElement>('#pet-form', root);
  const error = $('[data-error]', root);

  /** The form's current values, in the API's shape. */
  const read = (): PetForm => {
    const f = new FormData(formEl);
    const s = (k: string) => String(f.get(k) ?? '').trim();
    const triVal = (k: string) => (s(k) === 'si' ? true : s(k) === 'no' ? false : null);
    const estimated = s('ageMode') !== 'exacta';
    const years = Number(s('years') || 0);
    const months = Number(s('months') || 0);
    const hasAge = s('years') !== '' || s('months') !== '';
    return {
      species: s('species') as PetForm['species'],
      name: s('name'),
      sex: (s('sex') || null) as PetForm['sex'],
      birthDate: (estimated ? (hasAge ? monthsAgo(Math.max(0, years * 12 + months)) : '') : s('birthDate')) || null,
      birthDateEstimated: estimated,
      size: (s('size') || null) as PetForm['size'],
      energy: (s('energy') || null) as PetForm['energy'],
      goodWith: { kids: triVal('kids'), dogs: triVal('dogs'), cats: triVal('cats') },
      health: { vaccinated: f.get('vaccinated') === 'on', sterilized: f.get('sterilized') === 'on', dewormed: f.get('dewormed') === 'on' },
      story: s('story'),
      needs: s('needs').split('\n').map((n) => n.trim()).filter(Boolean),
      adoptionFeeDop: s('fee') === '' ? null : Number(s('fee')),
      inCareSince: s('inCareSince') || null,
    };
  };

  // The card adopters will see, redrawn as the form changes.
  const preview = $('[data-preview]', root);
  const draw = () => {
    const p = read();
    const pet: PetSummary = {
      id: existing?.id ?? 'nuevo',
      species: p.species,
      name: p.name || t('listing.namePlaceholder'),
      sex: p.sex,
      birthDate: p.birthDate,
      birthDateEstimated: p.birthDateEstimated,
      size: p.size,
      energy: p.energy,
      goodWith: p.goodWith,
      health: p.health,
      litterId: null,
      status: 'available',
      requests: 'open',
      place: shelter.place ?? { id: '', name: '', municipality: '', province: '', lat: 18.47, lng: -69.9 },
      lister: { type: 'shelter', id: shelter.id, slug: '', name: shelter.name, claimed: shelter.status !== 'unclaimed' },
      photo: items[0] ? { url: items[0].url, thumb: items[0].thumb, focus: items[0].focus } : { url: null, focus: '50% 40%' },
    };
    mount(preview, canvas(placePet(pet), { loading: 'lazy' }));
  };

  // ---------- Photos ----------
  const photos = bindPhotoEditor(root, existing?.photos ?? [], { onChange: () => draw(), onAdd: () => (error.hidden = true) });
  const items = photos.items;

  let species = v.species;
  formEl.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.photoInput !== undefined) return;
    if (el.name === 'ageMode') $$<HTMLElement>('[data-age]', root).forEach((b) => (b.hidden = b.dataset.age !== el.value));
    // "Otros perros" for a dog, "Perros" for a cat: the companion questions follow the species.
    if (el.name === 'species' && el.value !== species) {
      species = el.value as PetForm['species'];
      const now = read();
      mount($('[data-companions]', root), companionQuestions({ ...now, species }));
    }
    draw();
  });
  formEl.addEventListener('input', (e) => (e.target as HTMLElement).dataset.photoInput === undefined && draw());
  // Money or a phone number in the text: say so while they write, before it sends the listing to review.
  const moneyBox = $('[data-money]', root);
  const checkMoney = () => {
    const p = read();
    const words = moneyWords(p.name, p.story, p.needs.join('\n'));
    moneyBox.hidden = !words.length;
    moneyBox.textContent = words.length ? t('listing.moneyWarning', { words: words.map((w) => `«${w}»`).join(', ') }) : '';
  };
  formEl.addEventListener('input', checkMoney);
  checkMoney();
  draw();

  // Saving: the listing (a new one starts as a draft), then new photos, removals, order and framing, and
  // only then publishing, so the server sees the photos it requires. If something fails halfway, the
  // next try picks up where this one stopped.
  let petId = existing?.id ?? null;
  const progress = $('[data-progress]', root);
  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const action = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? 'save';
    const publish = action === 'publish';
    const body = read();
    // Checks the server can't word for the person: no age yet, an unfinished name, no photo to publish.
    const local = !body.name ? 'invalid_name' : !body.birthDate && !imported ? 'invalid_birth_date' : publish && !items.length ? 'photo_required' : null;
    const buttons = $$<HTMLButtonElement>('[data-send]', root);
    const fail = (code: string) => {
      const known = code.startsWith('thumb_') ? 'invalid_image' : code === 'invalid_dimensions' ? 'invalid_image' : code;
      error.textContent = (ERRORS as readonly string[]).includes(known)
        ? t(`listing.err.${known as (typeof ERRORS)[number]}`, { cap: pesos(shelter.feeCapDop) })
        : failText(known);
      error.hidden = false;
      progress.textContent = '';
      error.scrollIntoView({ block: 'center', behavior: 'smooth' });
      buttons.forEach((b) => (b.disabled = false));
    };
    error.hidden = true;
    if (local) return fail(local);
    buttons.forEach((b) => (b.disabled = true));
    try {
      const fresh = !petId;
      if (!petId) petId = (await api.createPet(shelter.id, body, false)).id;
      const id = petId;
      await photos.sync(
        { upload: (b) => api.uploadPhoto(id, b), arrange: (list) => api.arrangePhotos(id, list), remove: (photoId) => api.deletePhoto(id, photoId) },
        (n, total) => (progress.textContent = t('listing.uploading', { n, total })),
      );
      progress.textContent = '';
      const saved = !fresh || publish ? await api.savePet(petId, body, publish) : { status: 'draft' as PetStatus, review: null };
      const status = saved.status;
      petChanged(petId);
      if (saved.review) toast(t('listing.heldMoney', { name: body.name, words: saved.review.words.map((w) => `«${w}»`).join(', ') }));
      else toast(t(publish ? 'listing.published' : status === 'draft' ? 'listing.savedDraft' : 'listing.saved', { name: body.name }));
      navigate(list);
    } catch (err) {
      fail(err instanceof ApiError ? err.code : 'network');
    }
  });
}

/** Why a listing is hidden: reports, or what the money check found. */
const reviewNote = (r: ListingReview): string =>
  r.reason === 'dinero' ? t('listing.reviewMoney', { words: r.words.map((w) => `«${w}»`).join(', ') }) : t('listing.reviewReports');

/** Where an animal read from Instagram came from, and (while it's a draft) why. */
const importedNote = (i: Imported): Raw => html`
  <div class="imported-note">
    <p>${icon(AtSign, 18)}<span>${t('listing.imported', { when: ago(i.postedAt) })} <a href="${safeUrl(i.url)}" target="_blank" rel="noopener noreferrer">${t('listing.importedLink')}</a></span></p>
    ${i.reason ? html`<p>${t(`listing.reason.${i.reason}`)}</p>` : ''}
    <p>${t('listing.importedNote')}</p>
  </div>`;

const statusLine = (p: Listing): Raw =>
  html`${petChip(p)}${['available', 'reserved'].includes(p.status) ? html`<a class="text-button" href="/mascota/${encodeURIComponent(p.id)}">${t('listing.viewLive')}</a>` : ''}`;

/** "En proceso" and the pause switch: they apply at once (not on save), so a shelter can flip them
 *  from the inbox's link without touching the rest of the form. */
const availability = (p: Listing): Raw => html`
  <section class="form-section listing-availability" aria-labelledby="availability-title">
    <h2 class="section-title" id="availability-title">${t('listing.availability')}</h2>
    <label class="check"><input type="checkbox" data-availability="reserved" ${p.status === 'reserved' ? 'checked' : ''} /><span>${t('listing.reserved')}</span></label>
    <label class="check"><input type="checkbox" data-availability="paused" ${p.requestsPaused ? 'checked' : ''} /><span>${t('listing.paused')}</span></label>
    <p class="muted">${t('listing.availabilityNote')}</p>
  </section>`;

/** Marking it adopted or withdrawn (or relisting it): a sheet that says what happens to its requests first. */
const ending = (p: Listing): Raw => {
  const live = p.status === 'available' || p.status === 'reserved';
  return html`
    <section class="form-section listing-ending" aria-labelledby="ending-title">
      <h2 class="section-title" id="ending-title">${t('listing.endTitle')}</h2>
      <p class="muted">${live ? t('listing.endNote') : t(p.status === 'adopted' ? 'listing.endedAdopted' : 'listing.endedWithdrawn', { name: p.name })}</p>
      ${outcomeButton(p)}
    </section>`;
};

function bindAvailability(root: HTMLElement, p: Listing) {
  $$<HTMLInputElement>('[data-availability]', root).forEach((box) =>
    box.addEventListener('change', async () => {
      const key = box.dataset.availability as 'reserved' | 'paused';
      box.disabled = true;
      try {
        const now = await api.setAvailability(p.id, { [key]: box.checked });
        Object.assign(p, { status: now.status, requestsPaused: now.requestsPaused });
        petChanged(p.id);
        const line = root.querySelector('[data-status-line]');
        if (line) mount(line, statusLine(p));
        toast(t(`listing.${key}${box.checked ? 'On' : 'Off'}`, { name: p.name }));
      } catch (err) {
        box.checked = !box.checked;
        toast(failText(err));
      }
      box.disabled = false;
    }),
  );
}

/** Sí / No / Por confirmar: null is "they haven't tried it yet". */
function triQuestion(name: string, legend: string, value: boolean | null): Raw {
  const current = value === true ? 'si' : value === false ? 'no' : 'nose';
  const options: [string, Key][] = [['si', 'listing.yes'], ['no', 'listing.no'], ['nose', 'listing.unknown']];
  return html`
    <fieldset class="question">
      <legend>${legend}</legend>
      <div class="segmented segmented--three">
        ${options.map(([val, l]) => html`<label><input type="radio" name="${name}" value="${val}" ${val === current ? 'checked' : ''} /><span>${t(l)}</span></label>`)}
      </div>
    </fieldset>`;
}

/** The two companion questions, worded for the species ("¿Con otros perros?" for a dog, "¿Con perros?" for a cat). */
function companionQuestions(v: PetForm): Raw {
  const who = (c: 'perros' | 'gatos') => (v.species === 'gato' ? t(`companion.${c}.forCat`) : t(`companion.${c}`)).toLowerCase();
  return html`${triQuestion('dogs', t('listing.withCompanion', { who: who('perros') }), v.goodWith.dogs)}${triQuestion('cats', t('listing.withCompanion', { who: who('gatos') }), v.goodWith.cats)}`;
}

