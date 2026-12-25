import { ArrowLeft, ChevronRight, type IconNode } from 'lucide';
import { html, icon, type Raw } from '../dom';

/** The way up, over a page's title: an arrow and the name of the page it goes to. */
export const back = (href: string, to: string): Raw => html`<a class="text-button back" href="${href}">${icon(ArrowLeft, 18)}${to}</a>`;

/** One line of a `.menu`: a place to go (`href`, with an arrow) or a button (`attrs`), and how many things wait there. */
export function menuRow(glyph: IconNode, label: string, o: { href?: string; attrs?: Raw; note?: string; waiting?: number }): Raw {
  const inside = html`${icon(glyph, 22)}<span class="menu__text"><strong>${label}</strong>${o.note ? html`<span class="muted">${o.note}</span>` : ''}</span>${o.waiting ? html`<span class="menu__count">${o.waiting}</span>` : ''}`;
  return html`<li>${o.href
    ? html`<a class="menu__row" href="${o.href}">${inside}${icon(ChevronRight, 18, 'menu__go')}</a>`
    : html`<button class="menu__row" type="button" ${o.attrs}>${inside}</button>`}</li>`;
}
