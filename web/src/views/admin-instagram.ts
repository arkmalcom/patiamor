import { AtSign, CircleAlert, Eye, ExternalLink, Landmark, MessageCircle, Plus, RefreshCw, UserCheck } from 'lucide';
import { api, ApiError, type AdminAccounts, type AdminClaim, type AdminFeed, type AdminPost, type FeedAdd, type FeedProblem } from '../api';
import { frameFor, type PetSummary, type Place } from '../data';
import { $, $$, html, icon, mount, type Raw } from '../dom';
import { ago, failText, formatDate, t, type Key } from '../i18n';
import { state } from '../store';
import { age, photo } from '../ui/canvas';
import { accountNames, safeUrl, validHandle } from '../ui/external';
import { back } from '../ui/menu';
import { bindPlacePick, placePick } from '../ui/place-pick';
import { closeSheet, openSheet } from '../ui/sheet';
import { toast } from '../ui/toast';
import { adminNav, emailParts, type AdminCounts } from './portal';
import { accountList, bindCopyAccounts } from './profile';

// /refugio/admin/instagram: what the reading of shelters' Instagram posts needs from a person. In the order
// it matters: problems that stop it, animals to look at, claims to decide, bank accounts to confirm (only when
// there are any), and the Instagram accounts themselves, read only once their shelter says yes. That yes is asked
// for in Instagram's own chat, which no app can start: from here, one tap copies the message and opens it.

const ADD_ERRORS = ['invalid_handle', 'invalid_name', 'invalid_place', 'note_required', 'already_added', 'removed_by_request'];

/** The state of a feed we read in one word, with a shape: reading, or failing. */
const feedChip = (f: AdminFeed): Raw =>
  f.lastError
    ? html`<span class="status-chip status-chip--rejected">${icon(CircleAlert, 16)}${t('feeds.accounts.failing')}</span>`
    : html`<span class="status-chip status-chip--verified">${icon(Eye, 16)}${t('feeds.accounts.active')}</span>`;

function problems(problem: FeedProblem, feeds: AdminFeed[]): Raw {
  const failing = feeds.filter((f) => f.lastError);
  if (!problem && !failing.length) return html``;
  return html`
    <section class="feeds__problems" aria-labelledby="feeds-problems">
      <h2 class="section-title" id="feeds-problems" tabindex="-1">${t('feeds.problems')}</h2>
      ${problem ? html`<p class="portal-card__reason" role="alert">${t(`feeds.problem.${problem}`)}</p>` : ''}
      ${failing.length
        ? html`<div class="portal-card__reason">
            <p><strong>${t('feeds.problem.failing')}</strong></p>
            <ul class="feeds__failing">${failing.map((f) => html`<li><a href="#feed-${f.shelterId}">${f.name} (@${f.handle})</a>: <span class="feeds__error">${f.lastError}</span></li>`)}</ul>
          </div>`
        : ''}
    </section>`;
}

function reviewCard(p: AdminPost): Raw {
  const row = (label: string, value: string | null) => html`<div><dt>${label}</dt><dd>${value ?? html`<span class="muted">${t('feeds.review.unknown')}</span>`}</dd></div>`;
  return html`
    <li class="portal-card feed-review">
      <div class="portal-card__head">
        <span class="mini-frame mini-frame--md" data-frame="${frameFor(p.pet.id)}">${photo(p.pet as PetSummary, 'lazy', true)}</span>
        <div>
          <h3 class="portal-card__name">${p.pet.name}</h3>
          <span class="portal-card__place">${p.shelter.name}${p.shelter.handle ? ` · @${p.shelter.handle}` : ''}</span>
          <span class="portal-card__place">${t('feeds.review.posted', { when: ago(p.postedAt) })}</span>
        </div>
      </div>
      <p class="portal-card__reason">${t(`feeds.review.why.${p.reason}`)}</p>
      <h4 class="form-subsection__title">${t('feeds.review.read')}</h4>
      <dl class="portal-facts">
        ${row(t('feeds.review.species'), t(`listing.species.${p.pet.species}`))}
        ${row(t('fact.sex'), p.pet.sex ? t(`sex.${p.pet.sex}`) : null)}
        ${row(t('fact.size'), p.pet.size ? t(`size.${p.pet.size}`) : null)}
        ${row(t('fact.age'), age({ birthDate: p.pet.birthDate } as PetSummary))}
      </dl>
      <h4 class="form-subsection__title" id="caption-${p.id}">${t('feeds.review.caption')}</h4>
      <blockquote class="feed-review__caption" tabindex="0" aria-labelledby="caption-${p.id}">${p.caption}</blockquote>
      <div class="portal-decide__actions">
        <button class="button button--primary button--small" type="button" data-publish="${p.id}">${t('feeds.review.publish')}</button>
        <a class="button button--outline button--small" href="/refugio/${encodeURIComponent(p.shelter.id)}/animales/${encodeURIComponent(p.pet.id)}">${t('feeds.review.edit')}</a>
        <button class="button button--ghost button--small" type="button" data-discard="${p.id}">${t('feeds.review.discard')}</button>
        <a class="text-button" href="${safeUrl(p.url)}" target="_blank" rel="noopener noreferrer">${icon(ExternalLink, 16)}${t('feeds.review.post')}</a>
      </div>
    </li>`;
}

function claimCard(c: AdminClaim): Raw {
  const row = (label: string, value: Raw | string | null) => (value ? html`<div><dt>${label}</dt><dd>${value}</dd></div>` : '');
  return html`
    <li class="portal-card">
      <div class="portal-card__head">
        <span class="shelter__mark" aria-hidden="true">${icon(UserCheck, 22)}</span>
        <div>
          <h3 class="portal-card__name">${c.shelter.name}</h3>
          <span class="portal-card__place">${t('feeds.claims.sent', { date: formatDate(c.createdAt.slice(0, 10)) })}</span>
        </div>
      </div>
      <p class="bulk-admin__about">${c.about}</p>
      <dl class="portal-facts">
        ${row(t('owners.admin.contact'), html`${c.who.name ?? ''} <a href="mailto:${c.who.email}">${emailParts(c.who.email)}</a>`)}
        ${row(t('feeds.claims.phone'), c.who.phone)}
        ${row(t('shelter.instagram'), validHandle(c.shelter.handle) ? html`<a href="https://instagram.com/${c.shelter.handle}" target="_blank" rel="noopener noreferrer">@${c.shelter.handle}</a>` : null)}
        ${row(t('shelters.title'), html`<a href="/refugios/${encodeURIComponent(c.shelter.slug)}">${c.shelter.name}</a>`)}
      </dl>
      <p>${t('feeds.claims.check')}</p>
      <form class="portal-decide" data-claim-decide="${c.id}" data-name="${c.shelter.name}">
        <label class="field">
          <span class="field__label">${t('feeds.claims.noteLabel')}</span>
          <textarea class="field__input field__input--area" name="note" rows="2" maxlength="500" placeholder="${t('feeds.claims.notePlaceholder')}"></textarea>
        </label>
        <div class="portal-decide__actions">
          <button class="button button--primary button--small" type="submit" value="approve">${t('feeds.claims.approve')}</button>
          <button class="button button--outline button--small" type="submit" value="decline">${t('feeds.claims.decline')}</button>
        </div>
      </form>
    </li>`;
}

function bankCard(a: AdminAccounts): Raw {
  return html`
    <li class="portal-card">
      <div class="portal-card__head">
        <span class="shelter__mark" aria-hidden="true">${icon(Landmark, 22)}</span>
        <div>
          <h3 class="portal-card__name"><a href="/refugios/${encodeURIComponent(a.shelter.slug)}">${a.shelter.name}</a></h3>
          <span class="portal-card__place">${a.who.name ?? ''} <a href="mailto:${a.who.email}">${emailParts(a.who.email)}</a></span>
        </div>
      </div>
      <p>${t('feeds.bank.check', { who: a.who.name ?? a.who.email })}</p>
      ${accountList(a.donation)}
      <div class="portal-decide__actions">
        <button class="button button--primary button--small" type="button" data-bank="${a.shelter.id}">${t('feeds.bank.confirm')}</button>
        <a class="button button--ghost button--small" href="/refugio/admin/refugios?estado=verified">${t('feeds.bank.suspend')}</a>
      </div>
    </li>`;
}

/** "Revisada hace 5 minutos · 3 publicados · 1 por revisar", leaving out what's zero. */
const feedNews = (f: AdminFeed) =>
  [
    f.checkedAt ? t('feeds.accounts.checked', { when: ago(f.checkedAt) }) : t('feeds.accounts.neverChecked'),
    f.published && t(f.published === 1 ? 'feeds.accounts.published1' : 'feeds.accounts.publishedN', { n: f.published }),
    f.review && t('feeds.accounts.review', { n: f.review }),
    f.waiting && t('feeds.accounts.waiting', { n: f.waiting }),
  ]
    .filter(Boolean)
    .join(' · ');

/** Where an account stands on the way to its shelter's yes. */
const stage = (f: AdminFeed) => (f.status === 'active' ? 'reading' : f.declinedAt ? 'declined' : f.wroteAt ? 'asked' : 'toAsk');

const profileLink = (handle: string): Raw => html`<a href="https://instagram.com/${handle}" target="_blank" rel="noopener noreferrer">@${handle}</a>`;

function feedCard(f: AdminFeed): Raw {
  const at = stage(f);
  const news = at === 'reading' ? feedNews(f) : at === 'asked' ? t('feeds.asked.when', { when: ago(f.wroteAt!) }) : at === 'declined' ? t('feeds.declined.when', { when: ago(f.declinedAt!) }) : '';
  return html`
    <li class="portal-card feed-account" id="feed-${f.shelterId}" tabindex="-1">
      <div class="portal-card__head">
        <span class="shelter__mark" aria-hidden="true">${icon(AtSign, 22)}</span>
        <div>
          <h4 class="portal-card__name"><a href="/refugios/${encodeURIComponent(f.slug)}">${f.name}</a></h4>
          <span class="portal-card__place">${profileLink(f.handle)}${f.secondHandle ? html` · ${profileLink(f.secondHandle)}` : ''}${f.place ? ` · ${f.place}` : ''}</span>
        </div>
        ${at === 'reading' ? feedChip(f) : ''}
      </div>
      ${news ? html`<p class="feed-account__news">${news}</p>` : ''}
      ${f.lastError ? html`<p class="portal-card__reason">${f.lastError}</p>` : ''}
      ${f.note ? html`<p class="feed-account__note">${f.note}</p>` : ''}
      ${at === 'toAsk' ? askForm(f) : ''}
      ${at === 'asked'
        ? html`<div class="portal-decide__actions">
            <button class="button button--primary button--small" type="button" data-permit="${f.shelterId}">${t('feeds.asked.yes')}</button>
            <button class="button button--outline button--small" type="button" data-declined="${f.shelterId}">${t('feeds.asked.no')}</button>
          </div>`
        : ''}
      <div class="row-actions">
        ${at === 'reading'
          ? html`<button class="button button--ghost button--small" type="button" data-check="${f.shelterId}">${icon(RefreshCw, 16)}${t('feeds.accounts.check')}</button>
              <button class="button button--ghost button--small" type="button" data-stop="${f.shelterId}">${t('feeds.stop.cta')}</button>`
          : at === 'asked'
            ? html`<button class="button button--ghost button--small" type="button" data-unsent="${f.shelterId}">${t('feeds.asked.unsent')}</button>`
            : html`<button class="button button--ghost button--small" type="button" data-permit="${f.shelterId}">${t('feeds.permit.cta')}</button>`}
        ${f.shelterStatus === 'unclaimed' ? html`<button class="button button--ghost button--small button--danger" type="button" data-remove="${f.shelterId}">${t('feeds.accounts.remove')}</button>` : ''}
      </div>
    </li>`;
}

/** The message that asks for the yes, and the link that copies it and opens the chat. In a form, so what is changed
 *  in it outlives a redraw. */
const askForm = (f: AdminFeed): Raw => html`
  <form class="feed-account__ask" id="ask-${f.shelterId}">
    <details class="more">
      <summary>${t('feeds.ask.message')}</summary>
      <textarea class="field__input field__input--area" rows="12" maxlength="1000" aria-label="${t('feeds.ask.messageLabel', { name: f.name })}">${f.message ?? t('feeds.ask.default', { name: f.name, site: location.host })}</textarea>
    </details>
  </form>
  <a class="button button--primary" href="https://ig.me/m/${f.handle}" target="_blank" rel="noopener noreferrer" data-ask="${f.shelterId}">${icon(MessageCircle, 18)}${t('feeds.ask.cta')}</a>`;

const addForm = (): Raw => html`
  <form class="portal-form feeds__add" id="feed-add" novalidate>
    <fieldset class="form-section">
      <legend class="section-title">${t('feeds.add.title')}</legend>
      <label class="field">
        <span class="field__label">${t('feeds.add.handle')}</span>
        <input class="field__input" name="handle" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="31" aria-describedby="feed-handle-hint" />
        <span class="field__hint" id="feed-handle-hint">${t('feeds.add.handleHint')}</span>
      </label>
      <label class="field">
        <span class="field__label">${t('feeds.add.name')}</span>
        <input class="field__input" name="name" maxlength="80" autocomplete="off" />
      </label>
      ${placePick(t('feeds.add.place'), t('feeds.add.placeHint'), null)}
      <label class="check"><input type="checkbox" name="permitted" /><span>${t('feeds.add.permitted')}</span></label>
      <label class="field">
        <span class="field__label">${t('feeds.add.note')}</span>
        <textarea class="field__input field__input--area" name="note" rows="2" maxlength="500" aria-describedby="feed-note-hint"></textarea>
        <span class="field__hint" id="feed-note-hint">${t('feeds.add.noteHint')}</span>
      </label>
      <p class="form-error" role="alert" hidden data-error></p>
      <button class="button button--primary" type="submit" data-send>${icon(Plus, 18)}${t('feeds.add.send')}</button>
    </fieldset>
  </form>`;

export async function renderAdminFeeds(root: HTMLElement, focus: string | null = null) {
  if (!state.user?.isAdmin) return mount(root, html`<section class="portal"><p class="loading-note">${t('portal.notFound')}</p></section>`);
  if (!focus) mount(root, html`<p class="loading-note" role="status">${t('feeds.loading')}</p>`);
  let data: Awaited<ReturnType<typeof api.adminFeeds>>;
  let counts: AdminCounts;
  try {
    [data, counts] = await Promise.all([api.adminFeeds(), api.adminSummary()]);
  } catch {
    return mount(root, html`<p class="loading-note" role="alert">${t('auth.err.network')}</p>`);
  }
  const { problem, feeds, review, claims, accounts } = data;
  const [read, toAsk, asked, declined] = (['reading', 'toAsk', 'asked', 'declined'] as const).map((s) => feeds.filter((f) => stage(f) === s));
  const today = feeds.filter((f) => f.wroteAt && new Date(f.wroteAt).toDateString() === new Date().toDateString()).length;
  const again = (to: string | null = null) => void renderAdminFeeds(root, to);
  // What someone is writing outlives the redraw: a check takes several seconds. A form already sent (it's disabled) starts over.
  const writing = $$<HTMLFormElement>('form', root).filter((f) => !f.querySelector(':disabled'));
  const active = document.activeElement as HTMLElement | null;
  mount(
    root,
    html`
      <section class="portal portal--admin feeds" aria-labelledby="portal-title">
        ${back('/refugio/admin', t('admin.title'))}
        <h1 class="page-title" id="portal-title" tabindex="-1" data-focus>${t('feeds.title')}</h1>
        ${adminNav('feeds', counts)}
        <p class="lede">${t('feeds.lede')}</p>
        ${problems(problem, feeds)}
        <section aria-labelledby="feeds-review">
          <h2 class="section-title" id="feeds-review" tabindex="-1">${t('feeds.review.title')}</h2>
          ${review.length ? html`<ul class="portal-list">${review.map(reviewCard)}</ul>` : html`<p class="passed__empty">${t('feeds.review.empty')}</p>`}
        </section>
        <section aria-labelledby="feeds-claims">
          <h2 class="section-title" id="feeds-claims" tabindex="-1">${t('feeds.claims.title')}</h2>
          ${claims.length ? html`<ul class="portal-list">${claims.map(claimCard)}</ul>` : html`<p class="passed__empty">${t('feeds.claims.empty')}</p>`}
        </section>
        ${accounts.length
          ? html`<section aria-labelledby="feeds-bank">
              <h2 class="section-title" id="feeds-bank" tabindex="-1">${t('feeds.bank.title')}</h2>
              <ul class="portal-list">${accounts.map(bankCard)}</ul>
            </section>`
          : ''}
        <section aria-labelledby="feeds-accounts">
          <h2 class="section-title" id="feeds-accounts" tabindex="-1">${t('feeds.accounts.title')}</h2>
          ${toAsk.length
            ? html`<h3 class="form-subsection__title" id="feeds-to-ask" tabindex="-1">${t('feeds.toAsk', { n: toAsk.length })}</h3>
                <p>${t('feeds.toAsk.note')}${today ? ` ${t('feeds.toAsk.today', { n: today })}` : ''}</p>
                <ul class="portal-list">${feedCard(toAsk[0])}</ul>
                ${toAsk.length > 1
                  ? html`<details class="more feeds__more">
                      <summary>${toAsk.length === 2 ? t('feeds.toAsk.rest1') : t('feeds.toAsk.rest', { n: toAsk.length - 1 })}</summary>
                      <ul class="portal-list">${toAsk.slice(1).map(feedCard)}</ul>
                    </details>`
                  : ''}`
            : ''}
          ${asked.length
            ? html`<h3 class="form-subsection__title" id="feeds-asked" tabindex="-1">${t('feeds.asked', { n: asked.length })}</h3>
                <ul class="portal-list">${asked.map(feedCard)}</ul>`
            : ''}
          <h3 class="form-subsection__title">${t('feeds.accounts.reading', { n: read.length })}</h3>
          ${read.length ? html`<ul class="portal-list">${read.map(feedCard)}</ul>` : html`<p class="passed__empty">${t('feeds.accounts.empty')}</p>`}
          ${declined.length
            ? html`<details class="more feeds__more">
                <summary><h3 class="form-subsection__title">${t('feeds.declined', { n: declined.length })}</h3></summary>
                <p>${t('feeds.declined.note')}</p>
                <ul class="portal-list">${declined.map(feedCard)}</ul>
              </details>`
            : ''}
          ${addForm()}
        </section>
      </section>`,
  );
  if (focus) {
    const target = root.querySelector<HTMLElement>(`#${focus}`) ?? $('#feeds-accounts', root);
    target?.closest('details')?.setAttribute('open', '');
    target?.focus({ preventScroll: true });
  }

  // Animals to review: publish, or discard (after saying what goes).
  $$<HTMLButtonElement>('[data-publish]', root).forEach((b) =>
    b.addEventListener('click', async () => {
      const post = review.find((p) => p.id === b.dataset.publish)!;
      b.disabled = true;
      try {
        await api.adminPublishPost(post.id);
        toast(t('feeds.review.published', { name: post.pet.name }));
        again('feeds-review');
      } catch (err) {
        b.disabled = false;
        toast(err instanceof ApiError && err.code === 'photo_required' ? t('feeds.review.err.photo_required') : failText(err));
      }
    }),
  );
  $$<HTMLButtonElement>('[data-discard]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const post = review.find((p) => p.id === b.dataset.discard)!;
      askFirst(t('feeds.discard.title', { name: post.pet.name }), t('feeds.discard.body'), t('feeds.discard.confirm'), b, async () => {
        await api.adminDiscardPost(post.id);
        toast(t('feeds.review.discarded', { name: post.pet.name }));
        again('feeds-review');
      });
    }),
  );

  // Claims: approve, or decline with a reason the person will read.
  $$<HTMLFormElement>('[data-claim-decide]', root).forEach((f) =>
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const action = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value as 'approve' | 'decline';
      const note = String(new FormData(f).get('note') ?? '').trim();
      if (action === 'decline' && !note) {
        $<HTMLTextAreaElement>('textarea[name=note]', f).focus();
        return toast(t('feeds.claims.needNote'));
      }
      $$<HTMLButtonElement>('button', f).forEach((b) => (b.disabled = true));
      try {
        await api.adminDecideClaim(f.dataset.claimDecide!, action, note || undefined);
        toast(t(`feeds.claims.done.${action}`, { name: f.dataset.name ?? '' }));
        again('feeds-claims');
      } catch (err) {
        $$<HTMLButtonElement>('button', f).forEach((b) => (b.disabled = false));
        toast(err instanceof ApiError && err.code === 'already_claimed' ? t('shelter.claim.err.already_claimed') : failText(err));
      }
    }),
  );

  // Bank accounts an admin has confirmed with the shelter: from now on they show, unless they changed meanwhile.
  bindCopyAccounts(root);
  $$<HTMLButtonElement>('[data-bank]', root).forEach((b) =>
    b.addEventListener('click', async () => {
      const { shelter, seen } = accounts.find((a) => a.shelter.id === b.dataset.bank)!;
      b.disabled = true;
      try {
        await api.adminConfirmAccounts(shelter.id, seen);
        toast(t('feeds.bank.done', { name: shelter.name }));
        again('feeds-accounts');
      } catch (err) {
        if (err instanceof ApiError && err.code === 'changed') {
          toast(t('feeds.bank.changed', { name: shelter.name }));
          return again('feeds-bank');
        }
        b.disabled = false;
        toast(failText(err));
      }
    }),
  );

  // Asking for the yes. The link opens the chat by itself, without waiting for the copy: a phone allows that only in the tap.
  const noteAsk = async (f: AdminFeed, step: Parameters<typeof api.adminAskFeed>[1], to: string, said = '', undo?: { label: string; run: () => void }) => {
    try {
      await api.adminAskFeed(f.shelterId, step);
      if (said) toast(said, undo);
      again(to);
    } catch (err) {
      toast(failText(err));
    }
  };
  $$<HTMLAnchorElement>('[data-ask]', root).forEach((a) =>
    a.addEventListener('click', async () => {
      const f = feeds.find((x) => x.shelterId === a.dataset.ask)!;
      const box = $<HTMLTextAreaElement>('textarea', $(`#ask-${f.shelterId}`, root));
      const message = box.value.trim();
      try {
        await navigator.clipboard.writeText(message);
      } catch {
        box.closest('details')!.open = true;
        box.select();
        return toast(t('external.copyFailed'));
      }
      void noteAsk(f, { wrote: true, message }, 'feeds-to-ask', t('feeds.ask.done', { name: f.name }));
    }),
  );
  $$<HTMLButtonElement>('[data-unsent]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const f = feeds.find((x) => x.shelterId === b.dataset.unsent)!;
      void noteAsk(f, { wrote: false }, 'feeds-to-ask', t('feeds.asked.unsentDone', { name: f.name }));
    }),
  );
  $$<HTMLButtonElement>('[data-declined]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const f = feeds.find((x) => x.shelterId === b.dataset.declined)!;
      const undo = { label: t('deck.undo'), run: () => void noteAsk(f, { declined: false }, 'feeds-asked') };
      void noteAsk(f, { declined: true }, 'feeds-asked', t('feeds.declined.done', { name: f.name }), undo);
    }),
  );

  // Accounts: start reading with the shelter's yes, check now, stop reading, remove.
  $$<HTMLButtonElement>('[data-permit]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const f = feeds.find((x) => x.shelterId === b.dataset.permit)!;
      askWhoSaidYes(f, b, () => again(`feed-${f.shelterId}`));
    }),
  );
  $$<HTMLButtonElement>('[data-check]', root).forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      b.lastChild!.textContent = t('feeds.accounts.checking');
      try {
        const r = await api.adminCheckFeed(b.dataset.check!);
        toast(t('feeds.accounts.checkedDone', { found: r.found, waiting: r.waiting }));
        again(`feed-${b.dataset.check}`);
      } catch (err) {
        b.disabled = false;
        b.lastChild!.textContent = t('feeds.accounts.check');
        toast(failText(err));
      }
    }),
  );
  $$<HTMLButtonElement>('[data-stop]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const f = feeds.find((x) => x.shelterId === b.dataset.stop)!;
      askFirst(t('feeds.stop.title', { name: f.name }), t('feeds.stop.body', { handle: accountNames(f) }), t('feeds.stop.confirm'), b, async () => {
        await api.adminSetFeed(f.shelterId, { status: 'no_permission' });
        toast(t('feeds.stop.done', { name: f.name }));
        again(`feed-${f.shelterId}`);
      });
    }),
  );
  $$<HTMLButtonElement>('[data-remove]', root).forEach((b) =>
    b.addEventListener('click', () => {
      const f = feeds.find((x) => x.shelterId === b.dataset.remove)!;
      const n = f.published + f.review;
      askFirst(t('feeds.remove.title', { name: f.name }), t(n ? 'feeds.remove.body' : 'feeds.remove.bodyNone', { handle: accountNames(f), n }), t(n ? 'feeds.remove.confirm' : 'feeds.remove.confirmNone'), b, async () => {
        const r = await api.adminRemoveFeed(f.shelterId);
        toast(t(r.removed ? 'feeds.remove.done' : 'feeds.remove.doneNone', { name: f.name, n: r.removed }));
        again('feeds-accounts');
      });
    }),
  );

  // Adding an account.
  const form = $<HTMLFormElement>('#feed-add', root);
  const picked = bindPlacePick(form, null, (p: Place | null) => (p ? t('feeds.add.placeChosen', { place: p.name }) : t('feeds.add.placeHint')));
  const error = $('[data-error]', form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const text = (k: string) => String(f.get(k) ?? '').trim();
    const handle = text('handle').replace(/^@/, '');
    const fail = (code: string) => {
      error.textContent = ADD_ERRORS.includes(code) ? t(`feeds.add.err.${code}` as Key) : failText(code);
      error.hidden = false;
    };
    error.hidden = true;
    const permitted = f.get('permitted') === 'on';
    if (!validHandle(handle)) return fail('invalid_handle');
    if (!text('name')) return fail('invalid_name');
    if (!picked.place) return fail('invalid_place');
    if (permitted && !text('note')) return fail('note_required');
    const body: FeedAdd = { handle, name: text('name'), placeId: picked.place.id, permitted, note: text('note') };
    const fields = $<HTMLFieldSetElement>('fieldset', form);
    fields.disabled = true;
    try {
      const feed = await api.adminAddFeed(body);
      toast(t('feeds.add.done', { name: feed.name }));
      again('feeds-accounts');
    } catch (err) {
      fields.disabled = false;
      fail(err instanceof ApiError ? err.code : 'network');
    }
  });

  const key = (f: HTMLFormElement) => f.id || f.dataset.claimDecide;
  $$<HTMLFormElement>('form', root).forEach((f) => {
    const was = writing.find((w) => key(w) === key(f));
    if (was) f.replaceWith(was);
    if (was?.contains(active)) active!.focus({ preventScroll: true });
  });
}

/** A shelter's posts are read only after it says yes: this asks who said it, how and when, and keeps that as the note. */
function askWhoSaidYes(f: AdminFeed, opener: HTMLElement, done: () => void) {
  const dialog = openSheet(
    t('feeds.permit.title', { name: f.name }),
    html`<form class="outcome__form" id="feed-permit" novalidate>
      <p>${t('feeds.permit.body', { handle: accountNames(f) })}</p>
      <label class="field">
        <span class="field__label">${t('feeds.permit.note')}</span>
        <textarea class="field__input field__input--area" name="note" rows="2" maxlength="500" aria-describedby="feed-permit-hint">${f.wroteAt ? t('feeds.permit.fromChat', { handle: f.handle, date: formatDate(new Date().toLocaleDateString('sv')) }) : ''}</textarea>
        <span class="field__hint" id="feed-permit-hint">${t('feeds.permit.noteHint')}</span>
      </label>
      <p class="form-error" role="alert" hidden data-error></p>
    </form>`,
    {
      onClose: () => opener.isConnected && opener.focus({ preventScroll: true }),
      footer: html`<button class="button button--ghost" type="button" data-cancel>${t('request.cancel')}</button>
        <button class="button button--primary" type="submit" form="feed-permit" data-send>${t('feeds.permit.send')}</button>`,
    },
  );
  const error = $('[data-error]', dialog);
  const send = $<HTMLButtonElement>('[data-send]', dialog);
  $('[data-cancel]', dialog).addEventListener('click', () => closeSheet());
  $<HTMLFormElement>('#feed-permit', dialog).addEventListener('submit', async (e) => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget as HTMLFormElement).get('note') ?? '').trim();
    if (!note) return ((error.textContent = t('feeds.add.err.note_required')), (error.hidden = false));
    send.disabled = true;
    try {
      await api.adminSetFeed(f.shelterId, { status: 'active', note });
      closeSheet();
      toast(t('feeds.permit.done', { name: f.name }));
      done();
    } catch (err) {
      error.textContent = failText(err);
      error.hidden = false;
      send.disabled = false;
    }
  });
}

/** A sheet that says exactly what a destructive step does, and does it only on "yes". */
function askFirst(title: string, body: string, yes: string, opener: HTMLElement, run: () => Promise<void>) {
  const dialog = openSheet(title, html`<p>${body}</p><p class="form-error" role="alert" hidden data-error></p>`, {
    onClose: () => opener.isConnected && opener.focus({ preventScroll: true }),
    footer: html`<button class="button button--ghost" type="button" data-cancel>${t('request.cancel')}</button>
      <button class="button button--outline button--danger" type="button" data-yes>${yes}</button>`,
  });
  $('[data-cancel]', dialog).addEventListener('click', () => closeSheet());
  $('[data-yes]', dialog).addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    try {
      await run();
      closeSheet();
    } catch (err) {
      b.disabled = false;
      const error = $('[data-error]', dialog);
      error.textContent = failText(err);
      error.hidden = false;
    }
  });
}
