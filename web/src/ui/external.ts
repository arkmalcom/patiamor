import { Copy, ExternalLink, MessageCircle } from 'lucide';
import { companionKey, type Companion, type PetDetail, type PetSummary } from '../data';
import { $, html, icon, type Raw } from '../dom';
import { locale, t } from '../i18n';
import { companionLabel, age } from './canvas';
import { openSheet } from './sheet';
import { toast } from './toast';

// "Quiero adoptar" for an animal whose shelter hasn't claimed its page: nobody here would read a request,
// so the shelter is written to on Instagram, where it answers. No sign-in, no form, no slot in Mi lista.

/** Only web links go in an href: a post's address comes from outside. */
export const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : '#');

/** An Instagram username: letters, digits, dots and underscores (what the chat link can carry). */
export const validHandle = (handle: string | null | undefined): handle is string => !!handle && /^[A-Za-z0-9._]{1,30}$/.test(handle);

const list = (items: string[]) => new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);

/** A shelter's Instagram, or its two, for a sentence that already has the first "@": "huellas y @huellas.adopta". */
export const accountNames = (f: { handle: string; secondHandle: string | null }) => list(f.secondHandle ? [f.handle, `@${f.secondHandle}`] : [f.handle]);

/** The message to send: who they mean, and a question for each fact the post didn't give. Worded without
 *  the animal's sex, which may be unknown. */
export function externalMessage(pet: PetSummary): string {
  const lines = [t('external.msg.hello', { name: pet.name })];
  const asks: string[] = [];
  const health = (['vaccinated', 'sterilized', 'dewormed'] as const).filter((k) => pet.health[k] === null);
  if (health.length) asks.push(t('external.msg.health', { list: list(health.map((k) => t(`external.ask.${k}`))) }));
  const who = (['ninos', 'perros', 'gatos'] as Companion[]).filter((c) => pet.goodWith[companionKey[c]] === null);
  if (who.length) asks.push(t('external.msg.who', { who: list(who.map((c) => companionLabel(c, pet).toLowerCase())) }));
  const basics = [age(pet) ? null : t('external.ask.age'), pet.size ? null : t('external.ask.size')].filter((x): x is string => !!x);
  if (basics.length) asks.push(t('external.msg.basics', { what: list(basics) }));
  if (asks.length) lines.push('', t('external.msg.ask'), ...asks.map((a) => `• ${a}`));
  lines.push('', t('external.msg.end'));
  return lines.join('\n');
}

/** The sheet: what to send, where to send it, and the original post. */
export function openExternal(pet: PetSummary | PetDetail) {
  const shelter = pet.lister.type === 'shelter' ? pet.lister.name : '';
  const detail = 'source' in pet ? pet : null;
  const handle = detail?.lister.type === 'shelter' ? detail.lister.instagram : null;
  const post = detail?.source?.url ?? null;
  const message = externalMessage(pet);
  const chat: Raw = validHandle(handle)
    ? html`<a class="button button--primary" href="https://ig.me/m/${handle}" target="_blank" rel="noopener noreferrer">${icon(MessageCircle, 18)}${t('external.chat', { handle })}</a>`
    : html``;
  const body = html`
    <div class="external">
      <p class="lede">${t('external.lede', { shelter })}</p>
      <ol class="request-done__steps">
        <li>${t('external.step1')}</li>
        <li>${t('external.step2')}</li>
        <li>${t('external.step3')}</li>
      </ol>
      <label class="field">
        <span class="field__label">${t('external.messageLabel')}</span>
        <textarea class="field__input field__input--area external__message" readonly rows="${message.split("\n").length + 3}" data-message>${message}</textarea>
      </label>
      <button class="button button--outline" type="button" data-copy-message>${icon(Copy, 18)}<span>${t('external.copy')}</span></button>
      ${validHandle(handle) ? html`<p class="field__hint">${t('external.noPrefill')}</p>` : html`<p class="field__hint">${t('external.noChat', { shelter })}</p>`}
      ${post ? html`<a class="text-button external__post" href="${safeUrl(post)}" target="_blank" rel="noopener noreferrer">${icon(ExternalLink, 16)}${t('external.post')}</a>` : ''}
    </div>`;
  const dialog = openSheet(t('external.title', { shelter }), body, { footer: chat });
  $('[data-copy-message]', dialog).addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast(t('external.copied'));
    } catch {
      $<HTMLTextAreaElement>('[data-message]', dialog).select();
      toast(t('external.copyFailed'));
    }
  });
}
