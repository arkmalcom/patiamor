import { Check, Copy } from 'lucide';
import { api, ApiError, type Claim, type ShelterPage } from '../api';
import { $, html, icon, mount, type Raw } from '../dom';
import { formatDate, t, type Key } from '../i18n';
import { setUser, state } from '../store';
import { renderAuth } from '../ui/auth';
import { validHandle } from '../ui/external';
import { closeSheet, openSheet } from '../ui/sheet';
import { toast } from '../ui/toast';

// Claiming an unclaimed shelter's page (docs/aggregator.md): sign in, put a code in the Instagram bio and say
// so, or (when the bio can't be changed) leave a phone and a few words for a person to review. The state is
// kept here, so a redraw of the page (any store update) or coming back later picks up where it was.

interface Entry {
  claim: Claim | null;
  loaded: boolean;
  loading: boolean;
  busy: boolean;
  /** The "no puedo cambiar la biografía" form is showing, and what's written in it. */
  form: boolean;
  phone: string;
  about: string;
  /** The last thing worth saying about a check or a send. */
  message: string;
  /** Start a claim as soon as it's known there's none open (they came back from signing in). */
  start: boolean;
}
const entries = new Map<string, Entry>();
const entryOf = (id: string): Entry => {
  let e = entries.get(id);
  if (!e) entries.set(id, (e = { claim: null, loaded: false, loading: false, busy: false, form: false, phone: '', about: '', message: '', start: false }));
  return e;
};

/** Whether this person's claim of the shelter was approved (its page then reads as theirs). */
export const claimApproved = (shelterId: string) => entries.get(shelterId)?.claim?.status === 'approved';

const CODES = ['too_many_checks', 'instagram_unavailable', 'claim_expired', 'too_many_claims', 'too_many_shelters', 'already_claimed', 'invalid_transition', 'invalid_phone', 'about_too_short', 'consent_required'];
const errorText = (err: unknown) => {
  const code = err instanceof ApiError ? err.code : 'network';
  return CODES.includes(code) ? t(`shelter.claim.err.${code}` as Key) : t('auth.err.network');
};

/** Draws the claim panel into `box`. `onApproved` runs once the shelter is theirs (to reload its page). */
export function renderClaim(box: HTMLElement, shelter: ShelterPage, onApproved: () => void) {
  const e = entryOf(shelter.id);
  // Whatever arrives late goes to the box on screen now: any store update may have redrawn the page since.
  const draw = () => {
    const now = document.querySelector<HTMLElement>(`[data-claim-box="${CSS.escape(shelter.id)}"]`);
    if (now) renderClaim(now, shelter, onApproved);
  };
  const handle = validHandle(shelter.instagram) ? shelter.instagram : null;

  if (state.signedIn && !e.loaded && !e.loading) {
    e.loading = true;
    api
      .myClaim(shelter.id)
      .then((claim) => (e.claim = claim))
      .catch(() => {})
      .finally(() => ((e.loading = false), (e.loaded = true), draw()));
  }
  const claim = e.claim;
  // Back from signing in with the intention to claim: start it, unless one is already open or waiting.
  if (state.signedIn && e.loaded && e.start && !e.busy) {
    e.start = false;
    if (!claim || claim.status === 'declined' || claim.status === 'approved') void begin();
  }

  async function begin() {
    e.busy = true;
    e.message = '';
    draw();
    try {
      e.claim = await api.startClaim(shelter.id);
      e.form = false;
    } catch (err) {
      e.message = errorText(err);
      if (err instanceof ApiError && err.code === 'already_claimed') onApproved();
    }
    e.busy = false;
    draw();
  }

  const open = claim?.status === 'open' ? claim : null;
  const title =
    claim?.status === 'approved'
      ? t('shelter.claim.approvedTitle', { name: shelter.name })
      : claim?.status === 'review'
        ? t('shelter.claim.reviewingTitle')
        : claim?.status === 'declined'
          ? t('shelter.claim.declinedTitle')
          : t(open && e.form ? 'shelter.claim.reviewTitle' : 'shelter.claim.title');
  const body: Raw = !state.signedIn
    ? cta(false)
    : !e.loaded || (e.busy && !open)
      ? html`<p class="muted" role="status">${t(e.busy ? 'shelter.claim.starting' : 'shelter.claim.loading')}</p>`
      : claim?.status === 'approved'
        ? html`<p>${t('shelter.claim.approvedBody')}</p>
            <a class="button button--primary" href="/refugio">${t('shelter.claim.portal')}</a>`
        : claim?.status === 'review'
          ? html`<p role="status">${t('shelter.claim.reviewingBody', { email: state.user?.email ?? '', name: shelter.name })}</p>`
          : open && e.form
            ? reviewForm(shelter.name, handle, e)
            : open
              ? codeSteps(open, shelter, handle, e)
              : html`${claim?.status === 'declined' && claim.note ? html`<p class="portal-card__reason"><strong>${t('portal.reason')}:</strong> ${claim.note}</p>` : ''}
                ${cta(claim?.status === 'declined')}
                ${e.message ? html`<p class="form-error" role="alert">${e.message}</p>` : ''}`;

  mount(box, html`<section class="claim" aria-labelledby="claim-title"><h2 class="section-title" id="claim-title">${title}</h2>${body}</section>`);

  box.querySelector('[data-claim]')?.addEventListener('click', () => {
    if (state.signedIn) return void begin();
    // Signed out: sign in first, and come back to the code (Google leaves the page, so the address carries it).
    const dialog = openSheet(t('shelter.claim.authTitle', { name: shelter.name }), html`<p class="muted auth__intro">${t('shelter.claim.authBody')}</p><div data-auth></div>`);
    renderAuth($('[data-auth]', dialog), {
      next: `/refugios/${encodeURIComponent(shelter.slug)}?reclamar=1`,
      onSignedIn: () => {
        e.start = true;
        closeSheet();
        draw();
      },
    });
  });
  box.querySelector('[data-copy]')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(open!.code);
      toast(t('shelter.claim.copied'));
    } catch {
      toast(t('shelter.claim.copyFailed', { code: open!.code }));
    }
  });
  box.querySelector('[data-check]')?.addEventListener('click', async () => {
    e.busy = true;
    e.message = '';
    draw();
    try {
      const r = await api.checkClaim(open!.id);
      e.claim = r.claim;
      if (r.approved) {
        // They manage it now: the account's shelters (and the page) change.
        const me = await api.me().catch(() => null);
        if (me) setUser(me);
        toast(t('shelter.claim.approvedTitle', { name: shelter.name }));
        onApproved();
      } else e.message = t('shelter.claim.notYet');
    } catch (err) {
      e.message = errorText(err);
      if (err instanceof ApiError && err.code === 'claim_expired') e.claim = null;
    }
    e.busy = false;
    draw();
    // The answer is announced where it appears; keep the keyboard where the press was.
    box.querySelector<HTMLElement>('[data-check]')?.focus({ preventScroll: true });
  });
  box.querySelector('[data-open-form]')?.addEventListener('click', () => ((e.form = true), (e.message = ''), draw(), box.querySelector<HTMLElement>('[name=phone]')?.focus()));
  box.querySelector('[data-back-code]')?.addEventListener('click', () => ((e.form = false), (e.message = ''), draw(), box.querySelector<HTMLElement>('[data-check]')?.focus()));
  // Kept as it's typed: any store update redraws the page.
  box.querySelector('[data-review]')?.addEventListener('input', (ev) => {
    const field = ev.target as HTMLInputElement;
    if (field.name === 'phone' || field.name === 'about') e[field.name] = field.value;
  });
  box.querySelector<HTMLFormElement>('[data-review]')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    const phone = String(f.get('phone') ?? '').trim();
    const about = String(f.get('about') ?? '').trim();
    const error = $('[data-error]', box);
    const fail = (key: string) => ((error.textContent = t(`shelter.claim.err.${key}` as Key)), (error.hidden = false));
    if (phone.replace(/\D/g, '').length < 10) return fail('invalid_phone');
    if (about.length < 30) return fail('about_too_short');
    if (f.get('consent') !== 'on') return fail('consent_required');
    const buttons = box.querySelectorAll('button');
    buttons.forEach((b) => (b.disabled = true));
    try {
      e.claim = await api.reviewClaim(open!.id, { phone, about });
      e.form = false;
      draw();
    } catch (err) {
      // No redraw: it would wipe what they wrote.
      buttons.forEach((b) => (b.disabled = false));
      error.textContent = errorText(err);
      error.hidden = false;
    }
  });
}

/** The call to claim; for someone whose last try was declined, to try again. */
const cta = (again: boolean): Raw => html`
  <p>${t('shelter.claim.lede')}</p>
  <button class="button button--primary" type="button" data-claim>${t(again ? 'shelter.claim.retry' : 'shelter.claim.cta')}</button>`;

function codeSteps(claim: Claim, shelter: ShelterPage, handle: string | null, e: Entry): Raw {
  const until = formatDate(new Date(Date.parse(claim.createdAt) + 7 * 864e5).toISOString().slice(0, 10));
  return html`
    <p class="muted">${t('shelter.claim.code')}</p>
    <div class="claim__code">
      <code class="claim__value" aria-label="${t('shelter.claim.code')}">${claim.code}</code>
      <button class="button button--outline button--small" type="button" data-copy>${icon(Copy, 16)}${t('shelter.claim.copy')}</button>
    </div>
    <p class="muted">${t('shelter.claim.valid', { date: until })}</p>
    <ol class="request-done__steps">
      <li>${handle ? t('shelter.claim.step1', { handle }) : t('shelter.claim.step1NoHandle', { name: shelter.name })}</li>
      <li>${t('shelter.claim.step2')}</li>
      <li>${t('shelter.claim.step3')}</li>
    </ol>
    ${readingNote(handle)}
    ${e.message ? html`<p class="portal-card__reason" role="alert">${e.message}</p>` : ''}
    <div class="claim__actions">
      <button class="button button--primary" type="button" data-check ${e.busy ? 'disabled' : ''}>${icon(Check, 18)}${t(e.busy ? 'shelter.claim.checking' : 'shelter.claim.done')}</button>
      <button class="text-button" type="button" data-open-form>${t('shelter.claim.cantChange')}</button>
    </div>`;
}

/** Claiming the page is also the yes to reading its Instagram, so it's said right before. */
const readingNote = (handle: string | null) => (handle ? html`<p>${t('shelter.claim.reading', { handle })}</p>` : '');

function reviewForm(name: string, handle: string | null, e: Entry): Raw {
  return html`
    <p>${t('shelter.claim.reviewLede')}</p>
    <form class="claim__form" data-review novalidate>
      <label class="field">
        <span class="field__label">${t('shelter.claim.phone')}</span>
        <input class="field__input" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="809-555-1234" value="${e.phone}" aria-describedby="claim-phone-hint" />
        <span class="field__hint" id="claim-phone-hint">${t('shelter.claim.phoneHint')}</span>
      </label>
      <label class="field">
        <span class="field__label">${t('shelter.claim.about', { name })}</span>
        <textarea class="field__input field__input--area" name="about" rows="4" maxlength="1000" aria-describedby="claim-about-hint">${e.about}</textarea>
        <span class="field__hint" id="claim-about-hint">${t('shelter.claim.aboutHint')}</span>
      </label>
      ${readingNote(handle)}
      <label class="consent"><input type="checkbox" name="consent" /><span>${t('shelter.claim.consent', { name })}</span></label>
      <p class="form-error" role="alert" data-error hidden></p>
      <div class="claim__actions">
        <button class="button button--primary" type="submit">${t('shelter.claim.send')}</button>
        <button class="text-button" type="button" data-back-code>${t('shelter.claim.backToCode')}</button>
      </div>
    </form>`;
}

/** The page was opened with ?reclamar (back from signing in with Google): start the claim, and tidy the address. */
export function wantsClaim(shelterId: string) {
  entryOf(shelterId).start = true;
  history.replaceState(null, '', location.pathname);
}
