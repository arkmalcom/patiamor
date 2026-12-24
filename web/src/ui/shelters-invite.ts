import { House } from 'lucide';
import { html, icon, type Raw } from '../dom';
import { t } from '../i18n';

/** "Mira de qué refugios vienen los animales.": a way into /refugios from Buscar and the side panel. */
export const sheltersInvite = (): Raw => html`<p class="help-invite shelters-invite">${icon(House, 18)}<span>${t('shelters.invite')} <a href="/refugios">${t('shelters.inviteLink')}</a></span></p>`;
