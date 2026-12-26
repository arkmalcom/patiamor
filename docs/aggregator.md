# Aggregator: animals from shelters' own Instagram posts

Decided 2026-12-24. Shelters don't want to post twice, so the app reads the adoption posts they already publish on Instagram and lists those animals. A shelter doesn't have to sign up: its page is made for it from public information, marked as unclaimed, and it can claim the page or ask to be taken off. Its posts are read only once it says yes.

This file is the contract between the API and the web app. If the code and this file disagree, fix one of them in the same commit.

## Rules that don't bend

1. **Permission first.** No post is read, and no photo or text copied, until the shelter says yes. Registering with its Instagram is that yes, and so is claiming its page (owner decision, 2026-12-25): both screens say it before the button. It can also turn the reading on in the portal, or tell an admin, who writes down who, how and when. Until then its page has only public facts (name, area, one sentence, website) and a link to its Instagram. A yes taken back, or a reading an admin stops, forgets everything not yet published, and starting again takes a new yes.
2. **Official API only.** Posts are read through Instagram's Graph API (Business Discovery), asked by the project's own professional account. Never scraping, never a logged-in browser, never a paid scraper.
3. **Nothing is invented.** Every fact shown comes from what the post says: its caption and the words written on its first picture (or, for the species only, the photo). A fact it doesn't state is unknown, and the app says nothing about it. No photo is ever retouched, only cropped.
4. **Always credited.** Every imported animal names the shelter and links to the original post.
5. **An unclaimed shelter is never presented as verified.** It has no donation accounts, help cases, lost and found posts, foster offers or in-app adoption requests: nobody there would read them. People are sent to its Instagram.
6. **A shelter that asks to leave is taken off** as soon as we read its message: page, animals and photos. It is never added or read again.
7. **Shelters are found by hand**, on their own sites, in newspapers and in directories. Instagram is never scanned to discover them. Who is in and why: [shelters.md](shelters.md).
8. **No monthly cost.** Everything fits the free plans; when a free allowance runs out the work waits for the next day.

## Asking for the yes

This is for the shelters that haven't registered or claimed their page. It happens in Instagram's own chat, from the project's account (@patiamorrd). An admin does it from the phone, in Administración → Instagram: "Por escribir" shows the next shelter, and one tap copies its message and opens its chat, where it's pasted and sent. The shelter moves to "Esperando respuesta"; from there a yes is written down (who, how and when) and starts the reading, and a no keeps anybody from writing to it again.

Why not in one click, read in Meta's docs on 2026-12-25:

- No app can send the first message: a chat opens to it only once the other side writes, or takes one of the few other steps Meta lists ([policy](https://developers.facebook.com/docs/messenger-platform/policy/policy-overview)).
- The link to a chat, `https://ig.me/m/<handle>`, can't carry a text, and doesn't work on Instagram's website, only in its app ([ig.me links](https://developers.facebook.com/docs/messenger-platform/instagram/features/ig-me-links)).

Answering through the API is possible for 24 hours after each message from the shelter (the same page allows a person 7 days, with a tag of its own), but the docs disagree on whether an app without App Review may do it with people who have no role in it: [one page](https://developers.facebook.com/docs/messenger-platform/instagram/features/send-message) says no, and the [pages for the other kind of login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api) tie it to owning the account. Try it with a message from an outside account before building anything on it; the account also has to allow access to its messages in Instagram's settings.

Each of the 20 shelters of migration 0030 has its own message, loaded by hand; one added later gets the app's wording (`feeds.ask.default`).

## How it works

```
every 5 minutes, one small step (the free plan gives a run 10 ms of CPU):
  a post waiting to be read? → read it: AI reads caption + what's written on the picture → checks in code → listing, review or ignore
  otherwise                  → check the one account that has waited longest (at least 6 hours since its last check),
                               among those whose shelter said yes
every morning                → take down imported animals with no news in 90 days
```

- **AI**: Workers AI, `@cf/google/gemma-4-26b-a4b-it`, thinking off. For each post, one question to copy the words on its first picture (about 4 neurons) and one with caption, words and a small photo (about 11); a flyer that becomes a listing takes one more to find the clean part of its photo (about 10). Free allowance: 10,000 neurons a day. At most `READS_PER_DAY = 300`. No JSON schema is enforced: with one, this model filled some answers with blank lines until it ran out, so the code checks the answer instead.
- **Photos**: copied once through the Images binding to WebP without metadata, at most 3 per post, each with its thumbnail. A listing uses up to 6 of the free plan's 5,000 conversions a month, 2 more for each photo cut out of a flyer, and any other post 2. For shelters that post once a day, half of it adoptions, that is room for about 35 in all, and about 12 new ones in one month, because each first look reads 60 days. Past 5,000 Cloudflare refuses (error 9422, never a charge), and new animals arrive as drafts without a photo. Same size limits and storage ceiling as uploads (`photos.ts`), under the key prefix `feeds/<petId>/`, served for a day (uploads: a year), so a removed shelter's photos don't linger in caches. An imported animal withdrawn for 30 days loses all its photos in the morning job. Reels use their cover image.
- **How far back a check reads**: the first one since the reading (last) started, posts up to 60 days old. Later ones go back to the oldest post that still has an animal listed, so an old post edited to "ADOPTADA", or deleted, is noticed. Never more than 6 pages of 25 (an account that posts twice a day needs 5). Read through another account, Instagram gives each page a cursor to the next one and no "next" link; the last page has no cursor. A feed with no stored posts counts as a first check, so one that failed at first still gets its 60 days later. A post still waiting takes the newest photo links at every check, because Instagram's expire. A shelter's second account, if it has one, is read in the same check but on its own: a post missing from one says nothing about the other, and if the second can't be read, the first already was.
- **Tries**: a post that fails to read is tried again after 10 minutes, and a third time a day later; then it is ignored as `unreadable`. A first photo that fails to download counts as a failed try (before the AI is asked), except on the last, which goes on without a photo.
- **Order**: posts are read oldest first, so "¡Luna fue adoptada!" is never read before the post it ends.
- **Timeouts**: 10 seconds for the Instagram call and for each photo download.
- **CPU**: every step goes over the free plan's 10 ms. Measured on staging on 2026-12-24: a check took 10 to 21 ms, reading a post 29 (median; at most 79), and a new listing with three photos as large as Instagram's 63 (at most 92). A flyer took 46 to 84, and three in one post 102, the most a step can have. All 68 reads finished, at more than 100 times the real pace; ordinary pages pass 10 ms too after a quiet spell. But Cloudflare says it stops a Worker that goes over "consistently" (outcome `exceededCpu` in `cf tail`), and then posts would end up as `unreadable`. If that starts, copy one photo per step, or move to the paid plan ($5 a month).

### Flyers

Many shelters post a design: a photo of the animal with words, badges and stickers around it or on top. `flyers.ts` deals with them in two steps:

- **The words.** The model copies what is written on the first picture, line by line, and that text is read after the caption, as if it were part of it: same facts, same checks. So a post with no caption at all can be a listing. A picture with nothing written on it, and no caption, is ignored (`no_caption`).
- **The photo.** The model says where each photo, animal, face and piece of text is. Code then finds, for each photo in the design, the largest rectangle that shows at least 60% of the face and touches no words. The listing shows plain photos first, then those pieces, each with its focus on the face. When the words are on the animal itself, nothing can be cut out: if there is no other photo, the whole flyer becomes a draft (`flyer`), because it can show a phone or an account number.

Measured on 2026-12-24 with 26 made-up pictures (framed and full-size designs, stories, script lettering, small print, a stamp across the photo, collages, an event poster, a photo of a printed poster, plain photos): every one of 667 words copied, all 26 told apart, and no crop with a word in it (a few kept the corner of a sticker). On staging, a made-up flyer with no caption became a listing with its name, age, size, sex, health and neighbourhood. Three had their words on the animal's face and couldn't be cut. Real flyers may be harder: look at the first ones.

### From a post to a listing

The model says what kind of post it is, whether that's clear, the species, how many animals, the sex, and a list of only the facts the caption states, each with the post's literal words (below, "caption" is the caption and the words on the first picture):

```
kind     adoption | adopted | died | lost_found | fundraising | sale | other
species  perro | gato | otro | unknown
facts    name, size, energy, age, vaccinated, sterilized, dewormed, kids, dogs, cats, place
```

Code then decides; the model never does (`read.ts` for the facts, `listing.ts` for the rest):

- A fact whose words aren't literally in the caption (ignoring case, accents and punctuation) is dropped, and so is one whose words don't really say it: "se entrega castrado" or a first dose isn't done, "lleva 2 años con nosotros" isn't an age, "rescatada en Haina" isn't where it is, "no la hemos probado con gatos" isn't a no. Species may rest on the photo alone.
- An offer has to say so ("adopción", "hogar", "interesados"…) or at least describe the animal. A slogan like "#adoptanocompres" doesn't count, because some groups put it under every post. Without either, or when nothing is left to tell once the phones and accounts are out ("Adopta un cachorro: 809…"), it isn't sure.
- `adoption` + sure + dog or cat + at least one photo + no selling language in the caption → **published**.
- `adoption` but one of those is missing → **review**: a draft listing with whatever is known, and the reason: `unsure` (also "reservada" or "en proceso de adopción"), `species` (unknown, or a dog and a cat together; the draft says dog until someone checks), `photo`, `flyer` (above) or `money`.
- An animal that is neither a dog nor a cat → ignored.
- `adopted` → this post's animal, or the only one of the same shelter with that name, is marked adopted. The caption has to say it in so many words. The post itself is ignored.
- `died` → the same, but that animal is withdrawn as `fallecio`. It never shows as adopted. It needs a goodbye in words too: "Buen viaje 😭" can be for a dog that flies to its new family.
- A caption that asks whose the animal is, or looks for its owner, is never sure: a found pet must not be offered for adoption. One that says a lost animal "apareció" is not an adoption either.
- Anything else → ignored, keeping only its id and a hash of the caption.
- The same shelter posting the same name and species again refreshes the listing it already has; it never makes a second one. The newest post tells how the animal is now: its facts and its story replace the older ones, unless a person has edited the listing, the newer post is doubtful, or it turns up late and is really older. The photos stay the first ones.
- A caption that changes is read again, only to see whether the animal was adopted or died. Edits made by people are never overwritten.
- A post that disappears from the feed takes its listing down (unless another post shows the same animal), but only when two checks in a row miss it (`feed_posts.missing_at`): a deleted post comes down within about 12 hours. Animals held in review (`in_review`) are reached by all of these rules too.

**Name** when the caption gives none: `Perrita`, `Perrito`, `Gatita`, `Gatito`; with several animals, their names ("Kira y Max") or, when the post says how many, `3 perritos`, `2 gatitas`; otherwise `Perritos`, because counting the ones in the photo is a guess. **Story**: the shelter's own words, cut to 700 characters at a sentence, without hashtags, links, emails, or any sentence with a handle, a phone or account number, or money, and without the block of bank accounts some put under every post. They are its caption's and, when that says little, also the sentences on the picture. **Place**: the one the caption names, taking the nearest to the shelter when several share the name; a neighbourhood more than 20 km away is taken for another one, and then, or when the caption names none, it's the shelter's.

## Data (migrations 0028 to 0030, and 0032)

- `shelters.status` gains `unclaimed`. Everything keyed on `verified` stays off for them by itself.
- `pets.sex`, `size`, `energy` may be null. `pets.source_url` and `source_at` mark an imported animal and its post; for those, `pets.place_id` is where the animal is, and `vaccinated`/`sterilized`/`dewormed` = 0 means "not mentioned".
- `shelter_feeds`: one row per shelter. `handle` is its Instagram, and `second_handle` (0034) another account of its own, as some have only for adoptions; there is no screen to add that one, a person writes it in the database. `feed_posts.account` says which posts came from it (null: from the first). An animal posted on both is one listing, like any animal posted twice. `status`: `no_permission` (linked, not read: the start, and where stopping goes back to), `active` (the shelter said yes) or `removed` (never again). `note` says who gave permission, how and when; registering and claiming write it by themselves. `added_by` is whoever turned the reading on, and is empty until then. A registration keeps its account in `shelter_applications.instagram` (0033), and gets its row here when the shelter is verified: nobody unverified is read, and taking the account out of the form before that takes back the yes. The links in the application's `social` were only ever for verifying the shelter, so they are never a yes. `message`, `wrote_at` and `declined_at` (0032) keep track of asking for the yes: the first message, when an admin opened the chat to send it, and when the shelter last said no or took its yes back.
- `shelters.donations_held`: 1 when the page was claimed with a code and no admin has confirmed its bank accounts yet (see Claiming).
- `feed_posts`: what was read and what became of it. The caption is kept only while a post waits to be read or reviewed.
- `shelter_claims`: who asked to manage an unclaimed shelter, and how it ended.
- 0030 registers the 20 shelters found on the web ([shelters.md](shelters.md)), all `no_permission`.

`updated_at` of an imported animal starts as the post's date, so "no news in 90 days" counts from the post and any edit renews it. `listed_by` is whoever turned the reading on: an admin or the shelter's owner.

Admins act as a **maintainer** of unclaimed shelters (`roleIn`), so the normal listing form, photos and "Se fue a casa" work on imported animals; owner-only settings (donations, phone) stay closed.

## Claiming a page

1. On the shelter's page: "¿Es tu refugio? Reclámalo". Sign in.
2. The app gives a code (`PA-` and five letters or digits, valid 7 days) to put in the Instagram bio for a moment.
3. "Ya lo puse": the API reads the bio, and asks Instagram for nothing else. If the code is there, the person becomes the owner, the shelter becomes `verified`, its Instagram starts being read, and admins are told by email. In-app requests and the rest switch on, except the bank accounts: whoever gets into an Instagram account for a minute could put a code there.
4. The bank accounts they add stay hidden, and their help cases can't be published, until an admin has confirmed three things: that we have seen its rescue work, that the person is on its team, and that the accounts are its own. The last two are asked of the shelter some way that doesn't come from the app. After that they show, and later changes need nobody's OK, as with any verified shelter.
5. If they can't change the bio, or Instagram can't be read right now, they send a phone and a few words instead and an admin decides. That approval covers the accounts too, so the admin first confirms that we have seen its rescue work and that the person is on its team.

Limits: 10 checks a day per claim, and 100 a day for the whole app (both `too_many_checks`); 3 claims per person in 90 days; open claims count towards the most shelters a person can own (`too_many_shelters`).

## API

New errors are codes in `{ "error": "…" }`, as everywhere else. `Place` and `PetSummary` are the existing shapes.

### Changes to existing answers

- `PetSummary`: `sex`, `size`, `energy` may be `null`; each `health` value may be `null` (unknown). `requests` may be `"external"`: the shelter is unclaimed, so people write to it on Instagram. `lister` for a shelter is `{ type: "shelter", id, slug, name, claimed }`.
- `PetDetail`: `source: { url, postedAt } | null`; the shelter `lister` also has `instagram: string | null`; `donation` is always null for unclaimed shelters.
- `POST /api/requests` for one of those animals → 409 `contact_shelter`.
- `POST /api/portal/shelters`, its resend and `POST /api/admin/shelters` take `instagram`, a username or a link to the profile: the yes to reading it. 400 `invalid_instagram`; 409 `instagram_taken` when that account, first or second, already has a page here (its shelter claims it instead of registering) or asked to leave.
- `GET /api/admin/summary` gains `feeds`: posts to review, claims to decide and bank accounts to confirm.
- `GET /api/portal/shelters/:id` gains `feed: { handle, secondHandle, status, checkedAt } | null` and `donationsHeld`: its accounts are waiting for an admin (only the shelter itself sees them).
- Help cases: `shelter.donationsHeld`, and publishing one meanwhile → 409 `donations_held`.
- `GET /api/portal/shelters/:id/pets` (each animal) and `GET /api/portal/pets/:id` gain `imported: { url, postedAt, reason } | null`; `reason` says why it's a draft.
- `PUT /api/portal/pets/:id` on an imported animal accepts null for `sex`, `size`, `energy`, `birthDate`, and a short or empty story.

### Public

The answers here that are the same for everyone are cached per catalogue version. Whatever changes a page (a claim approved, an account added, stopped or removed, a draft published) moves the version on, so the server answers right at once; a browser may keep its own copy for up to a minute. A check that only moves `checkedAt` doesn't, so that date can be ten minutes behind.

- `GET /api/shelters` → `{ shelters: [{ id, slug, name, status, instagram, place, checkedAt, animals }] }`: verified and unclaimed shelters, most animals first. Never private listers. `checkedAt`, here and below, is when its posts were last read: null when they aren't, or when the last check failed.
- `GET /api/shelters/:slug` → `{ shelter: { id, slug, name, status, instagram, description, place, website, visitHours, phone, donation, checkedAt }, pets: PetSummary[] }`. `visitHours`, `phone` and `donation` are null while unclaimed. 404 `not_found`.
- `/refugios/:slug` gets link-preview tags like the other shared pages; `/refugios` and each page are in the sitemap.

### Claims (signed in)

`Claim` = `{ id, shelterId, code, status: "open" | "review" | "approved" | "declined", note, createdAt }`

- `GET /api/claims?shelter=<id>` → `{ claim: Claim | null }`: this person's latest. 400 `invalid_request` without `shelter`.
- `POST /api/claims` `{ shelterId }` → 201 `{ claim }`, or 200 with the one already open (with a new code if it had expired). 409 `already_claimed`, `too_many_shelters`; 429 `too_many_claims`.
- `POST /api/claims/:id/check` → `{ approved: true, claim }` or `{ approved: false, claim }` (code not in the bio yet). 429 `too_many_checks`, 503 `instagram_unavailable`, 410 `claim_expired`, 409 `invalid_transition` (it's no longer open).
- `POST /api/claims/:id/review` `{ phone, about, consent: true }` → `{ claim }`. 400 `invalid_phone`, `about_too_short` (30 characters), `consent_required`.

### Admin

- `GET /api/admin/feeds` → `{ problem, feeds, review, claims, accounts }`
  - `problem`: `null`, `"not_configured"` (no token) or `"token"` (Instagram refused it).
  - `feeds[]`: `{ shelterId, name, slug, handle, secondHandle, place, shelterStatus, status, note, message, wroteAt, declinedAt, checkedAt, lastError, published, review, waiting }`, without the removed ones; `place` is its name. Those being read come by name, the rest in the order they were added, which is the order to write to them
  - `review[]`: `{ id, reason, url, postedAt, caption, shelter: { id, name, handle }, pet: { id, name, species, sex, size, birthDate, photo: { url, thumb, focus } } }` (`url` is null in a draft with no photo)
  - `claims[]` (waiting for an admin): `{ id, shelter: { id, name, slug, handle }, who: { name, email, phone }, about, createdAt }`
  - `accounts[]` (bank accounts to confirm): `{ shelter: { id, name, slug, handle }, who: { name, email }, donation: { accounts, note }, seen }`; `seen` goes back with the confirmation
- `POST /api/admin/feeds` `{ handle, name, placeId, permitted?, note? }` creates the unclaimed shelter; `{ handle, shelterId, permitted?, note? }` adds the account to a shelter that's already here. `permitted: true` means the shelter said yes and needs the `note`. Nothing is read from Instagram here; the first check fills an empty description and website from the account. → 201 `{ feed }`. 400 `invalid_handle`, `invalid_name`, `invalid_place`, `note_required`; 409 `already_added`, `removed_by_request`; 404 `not_found`.
- `PUT /api/admin/feeds/:shelterId` `{ status?: "active" | "no_permission", note? }` → `{ feed }`. `active` records the shelter's yes and needs the `note` (400 `note_required`); `no_permission` stops the reading and forgets what wasn't published. 409 `removed_by_request` on a removed account.
- `POST /api/admin/feeds/:shelterId/ask` `{ wrote: boolean, message? }` or `{ declined: boolean }` → `{ feed }`: keeps track of asking for the yes. `wrote: true` keeps the message as it was sent; `false` undoes either. 400 `invalid_request`; 404 when the account is already read, or removed.
- `POST /api/admin/feeds/:shelterId/check` → `{ found, waiting }`: checks it now, then reads one waiting post. 409 `not_active` unless it's `active`; 404 `account_not_found` (not there, private, or not a professional account); 503 `not_configured`, `instagram_unavailable`.
- `POST /api/admin/feeds/:shelterId/remove` → `{ removed: <animals deleted> }`: the shelter's page, its imported animals and their photos go, and the account can't be added again. 409 `claimed` when somebody owns the shelter.
- `POST /api/admin/posts/:id/publish` → `{ pet: { id, status } }`. 409 `photo_required`.
- `POST /api/admin/posts/:id/discard` → `{ discarded: true }`: deletes the draft and its photos.
- `POST /api/admin/claims/:id` `{ action: "approve" | "decline", note? }` (a note is required to decline) → `{ claim }`. The person is emailed.
- `POST /api/admin/accounts/:shelterId/confirm` `{ seen }` → `{ confirmed: true }`: the shelter's bank accounts show from here on. 409 `changed` when they, or their note, aren't the ones in `seen` any more; 404 when none are waiting.

### Portal (owner)

- `PUT /api/portal/shelters/:id/feed` `{ active: boolean }` → `{ feed }`. `true` is the shelter's own yes; `false` takes it back, so no admin can restart the reading without a new one: drafts and unread posts are forgotten, and published animals stay. 404 when the shelter has none, 409 `removed` when its account was taken off.

## Web

- `/refugios`: every shelter. `/refugios/:slug`: its page, its animals, and claiming it. `/refugio/admin/instagram`: drafts to review, claims, bank accounts to confirm, and the Instagram accounts: to write to, waiting for an answer, with permission, and those that said no.
- Cards and profiles show the facts that are known and leave out the rest.
- Size, sex and energy filters let unknowns through, after the animals that match, with that fact shown as unconfirmed. "Se lleva bien con" stays strict: unknown never passes.
- "Quiero adoptar" on an `external` animal opens a sheet with the shelter's Instagram: a message to copy, the chat (`https://ig.me/m/<handle>`; it can't be prefilled) and the original post. No sign-in, no slot in Mi lista.

## Settings

Code: `api/src/feeds/`. `read.ts` (what a post says) and `listing.ts` (what its listing gets) know nothing about Instagram or the database, so the source of the posts can change without touching them.

Bindings `AI` and `IMAGES`; cron `*/5 * * * *` besides the morning one (4 of the free plan's 5). Secrets `INSTAGRAM_USER_ID` and `INSTAGRAM_TOKEN`, set by the owner. Without them production reads nothing. Anywhere else the app reads a made-up feed (`api/src/feeds/sample.ts`), so the whole path can be tried before Instagram is connected; with a token, only the sample accounts keep it.

## Meta

The posts are asked for by the project's own account (@patiamorrd) through a Meta app that belongs to its business portfolio, with a token from "API setup with Unified login" (no Facebook page needed; it doesn't expire by default). The app is published since 2026-12-25, with a link to the privacy policy.

It needs neither App Review nor a verified business: [both apply](https://developers.facebook.com/docs/instagram-platform/overview) when an app works for accounts that aren't yours and people with no role in it use it, and only the owner uses this one. An earlier version of this file said otherwise.

A risk remains, accepted by the owner on 2026-12-25. Meta's Developer Policies (section 6) say not to use the Instagram Platform "to simply display User Content, import or backup content" without its prior permission, and its Platform Terms (7.e) let it shut the app or limit its accounts, @patiamorrd included, without warning. The Terms (2.c) also ask for the rights to anything shown: that is each shelter's yes. If Meta cuts it off, nothing new is read and what is listed stays until its 90 days run out.

## Not now

Facebook pages (a separate Meta permission), shelters tagging the project's account to add a post, one listing per animal in a litter post.

Requests for help. A post that asks for money for an animal is dropped, even a verified shelter's (owner decision, 2026-12-25). The shelter writes, publishes and closes each help case itself, so nobody is asked to pay for a surgery that's been done or an animal that died.

Stories. The way we read an account (Business Discovery) returns its posts and nothing else: Meta gives an account's stories only to an app that same account has connected, after a review by Meta, and they last 24 hours ([stories](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/stories), [media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media)). If a shelter announces its animals only there, the way in would be a screenshot uploaded from the portal and read like any flyer.
