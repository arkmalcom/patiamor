import { FeedError, type FeedPage, type FeedPost, type ReadFeed } from './source';

// The only file that knows about Meta: reads a shelter's public posts through the Graph API's Business
// Discovery, asked by the project's own professional account (Unified or Facebook Login: same host). Never scraping.
// The token goes in a header, never in the URL, and is never logged.

const GRAPH = 'https://graph.facebook.com/v26.0';
const PAGE = 25;

/** "@casa.huellas", "Casa.Huellas" or a link to the profile, as the username it names; null when it can't be one. The
 *  handle goes inside the `fields` we send, so it is checked strictly. */
export function parseHandle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let h = raw.trim();
  const url = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(h);
  if (url) h = url[1];
  h = h.replace(/^@/, '').toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(h) ? h : null;
}

type Media = { media_type?: string; media_url?: string; thumbnail_url?: string };
type Raw = Media & { id: string; caption?: string; permalink: string; timestamp: string; children?: { data?: Media[] } };

/** A photo link for one item: an image's own, a video's cover. */
const imageOf = (m: Media) => (m.media_type === 'VIDEO' ? m.thumbnail_url : (m.media_url ?? m.thumbnail_url));

function postOf(r: Raw): FeedPost {
  const items = r.media_type === 'CAROUSEL_ALBUM' && r.children?.data?.length ? r.children.data : [r];
  return {
    id: r.id,
    url: r.permalink,
    // "2026-12-20T15:04:05+0000" is not an ISO date for every parser.
    postedAt: new Date(r.timestamp.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    caption: r.caption ?? '',
    media: items.map(imageOf).filter((u): u is string => !!u),
  };
}

export const readInstagram: ReadFeed = async (env, handle, o = {}) => {
  const media = `media${o.after ? `.after(${o.after.replace(/[^\w=-]/g, '')})` : ''}.limit(${PAGE}){id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{media_type,media_url,thumbnail_url}}`;
  const fields = `business_discovery.username(${handle}){${o.claimCode ? 'username,biography' : `id,username,name,biography,website,${media}`}}`;
  const res = await fetch(`${GRAPH}/${env.INSTAGRAM_USER_ID}?fields=${encodeURIComponent(fields)}`, { headers: { Authorization: `Bearer ${env.INSTAGRAM_TOKEN}` }, signal: AbortSignal.timeout(10_000) });
  const body = await res.json<{ business_discovery?: { username: string; name?: string; biography?: string; website?: string; media?: { data: Raw[]; paging?: { cursors?: { after?: string } } } }; error?: { code?: number; error_subcode?: number } }>().catch(() => ({}) as never);
  if (body.error || !res.ok || !body.business_discovery) {
    const { code, error_subcode: sub } = body.error ?? {};
    if (code === 190) throw new FeedError('token');
    if (res.status === 429 || (code !== undefined && [4, 17, 32, 613].includes(code))) throw new FeedError('later');
    if (code === 110 || sub === 2207013) throw new FeedError('not_found');
    throw new FeedError('other', `Graph API ${res.status} code ${code ?? '?'}`); // never the body: nothing of the token or the account
  }
  const d = body.business_discovery;
  const page: FeedPage = {
    account: { handle: d.username, name: d.name || null, bio: d.biography || null, website: d.website || null },
    posts: (d.media?.data ?? []).map(postOf),
    // Read through another account, the last page is the one without this cursor: there is never a "next" link.
    next: d.media?.paging?.cursors?.after ?? null,
  };
  return page;
};
