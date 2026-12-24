// What a source of posts gives back, whatever it is (Instagram, or the made-up feed in sample.ts). Nothing here
// knows about Meta or the database, so sync.ts, admin.ts and claims.ts only talk to this shape.

export interface FeedPost {
  /** The source's own id for the post: the key in feed_posts. */
  id: string;
  url: string;
  /** ISO, UTC. */
  postedAt: string;
  caption: string;
  /** Links to the post's photos, the cover first (a reel's is its cover image). Not kept long: they expire. */
  media: string[];
}

export interface FeedPage {
  account: { handle: string; name: string | null; bio: string | null; website: string | null };
  /** Newest first. */
  posts: FeedPost[];
  /** Ask for this to get the next, older page; null on the last. */
  next: string | null;
}

/** With `claimCode` (someone is claiming the shelter's page) only the bio comes back, and no post is asked for: the
 *  shelter may not have said yes to that. The code itself is for the made-up feed, whose bio has it (or not) on purpose. */
export type ReadFeed = (env: import('../env').Env, handle: string, o?: { after?: string | null; claimCode?: string }) => Promise<FeedPage>;

/** Why a source couldn't answer. 'token': refused our credentials. 'later': a limit, nobody's fault, try again.
 *  'not_found': no such account, or not one we can read. 'other': anything else. */
export class FeedError extends Error {
  constructor(public kind: 'token' | 'later' | 'not_found' | 'other', message: string = kind) {
    super(message);
  }
}
