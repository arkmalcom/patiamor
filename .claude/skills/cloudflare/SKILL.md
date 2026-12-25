---
name: cloudflare
description: Operate Patiamor's Cloudflare platform. Covers the TypeScript Worker that serves the API and the web app, the D1 database (schema, migrations, queries, backups), wrangler, staging and production deploys, secrets, logs, and the patiamor.com domain. Use this whenever a task touches Cloudflare, wrangler, Workers, D1, the database schema or data, deploying or "shipping", environment variables or secrets, staging or production, live errors and logs, or DNS and the domain. Use it even when Cloudflare isn't named, e.g. "add a column for microchip number", "push this to staging", "why is the API 500ing", "seed some test dogs".
---

# Cloudflare for Patiamor

Patiamor runs on Cloudflare: one **TypeScript Worker** serves the JSON API under `/api/*` and the built web app (`web/dist`) as static assets. Data lives in **D1** (SQLite). The domain **patiamor.com** is registered through Cloudflare Registrar. Product context is in `PRODUCT.md` at the repo root.

The owner gave a clear permission policy, enforced in two layers:
- this document, which tells you when to ask;
- `scripts/cf`, which refuses risky commands unless approval was given.

Both exist so a slip can't take down production or lose real shelters' data.

## Branches and environments

| Git branch | Environment | Worker | D1 database | URL |
|---|---|---|---|---|
| `main` | staging | `patiamor-staging` | `patiamor-db-staging` (seeded with sample data) | https://patiamor-staging.patiamor-api.workers.dev |
| `prod` | production | `patiamor` | `patiamor-db` (real data only) | https://patiamor.com |

Two cron triggers (`triggers.crons`) run in each environment; `scheduled` in `api/src/index.ts` tells them apart by their pattern:
- `0 12 * * *` (8:00 in the DR), the morning job: the summaries, help-case reminders and "Avísame" alerts in `api/src/digest.ts`, and `trimPhotos` in `api/src/lifecycle.ts`, which deletes R2 objects by design, as the approved photo cost plan says.
- `*/5 * * * *`, the Instagram reader (`feedStep` in `api/src/feeds/sync.ts`; the contract is `docs/aggregator.md`): one small step per run.

The free plan allows 5 cron triggers per account, so 4 are taken. Test one locally with `cf dev --test-scheduled`, then open `/cdn-cgi/handler/scheduled?cron=*/5+*+*+*+*` (`/__scheduled` gives you the app's own page instead, because of the single-page fallback). On staging, an admin can run the morning job from Administración → Herramientas ("Enviar ahora el resumen de la mañana") and a feed check from Administración → Instagram.

The reader uses two bindings, both on free allowances: `AI` (Workers AI, 10,000 neurons a day, about 11 per post) and `IMAGES` (5,000 transformations a month, up to 6 per listing; past that Cloudflare refuses, it never charges). `cf dev` calls the real Workers AI and spends that allowance; the tests don't (`remoteBindings: false`), and their "Binding AI needs to be run remotely" message is expected. Its secrets, `INSTAGRAM_USER_ID` and `INSTAGRAM_TOKEN`, are the owner's to set (ask first). Without them production reads nothing, and local and staging read the made-up accounts in `api/src/feeds/sample.ts`. Its photos are in the same bucket as the rest, under `feeds/<pet id>/`.

A free-plan run gets 10 ms of CPU and 50 subrequests, so scheduled work goes in small steps. In practice overruns are let through (reads of up to 92 ms all finished, see "CPU" in `docs/aggregator.md`); when something stalls, look for the outcome `exceededCpu` in `cf tail`. And in a Worker `Date.now()` is 0 while a module loads: never compute a date in a top-level constant.

Writes are rate limited by the Workers Rate Limiting binding `WRITE_LIMIT`: 30 per 60 s per account, or per IP when signed out. It works on the free plan, confirmed on staging on 2026-10-13. Namespace ids are `1001` for production and `1002` for staging; they must be unique per account. Counters are kept per machine and sync asynchronously, so it's loose. A staging test let about 330 requests through before limiting, then refused 90–96% of a sustained flood. Treat it as flood protection, not exact accounting. Exact limits live in D1:
- shelter registrations: 2 per day per account;
- the review queue: at most 30 pending;
- animals per shelter: 300 if verified, 30 otherwise;
- "Avísame" alerts: 20 per person;
- photo and email budgets.

The pet name lookup (`GET /api/pets/find`, public, for search when the app's own list lacks an animal) shares the limiter under its own key (`find:<ip>`), and reads about as many rows as it returns because it uses indexes (D1 reads are the free plan's other daily quota). Adopted and withdrawn animals are never returned.

Registering a shelter needs `users.shelter_owner_at` (set when an admin approves a request in `shelter_owner_requests`, or registers the shelter for the person; admins don't need it). `POST /api/portal/shelters` answers 403 `owner_approval_required` otherwise, so new tests that register shelters sign in with `signIn({ owner: true })`. Migration 0017 approved everyone who already owned a shelter, and `api/seeds/staging.sql` does the same for the sample owners.

Email sign-in (`/api/auth/email/start`) requires a Turnstile token (`api/src/auth/turnstile.ts`, `web/src/ui/human.ts`). Two settings per environment:
- `TURNSTILE_SITE_KEY`, public, in that environment's `vars` in `wrangler.jsonc`. Unset, the check is off.
- `TURNSTILE_SECRET`, a secret, so ask first. Set it before adding the site key: with the key and no secret, email sign-in refuses everyone (fail closed, never skipped).

The site's Content-Security-Policy (`web/public/_headers`) allows scripts and frames from `https://challenges.cloudflare.com` and nothing else outside the site itself. A new third-party script, frame, font or image source needs its address added there, or the browser blocks it. Check by walking the app locally and watching for "Content Security Policy" messages in the console.

Widgets are made in the dashboard (Turnstile → Add widget, mode Managed). Each lists the hostnames it works on. Locally and in tests, use Cloudflare's test keys (site `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`); they're in `.dev.vars.example` and `vitest.config.ts`.

The app uses real paths (/mascota/<id>, /lista…), not hash routes. `assets.not_found_handling: single-page-application` serves the app for any path without running the Worker. `run_worker_first` in `api/wrangler.jsonc` lists the exceptions: the API, `robots.txt`, `sitemap.xml`, and the pages whose link previews the Worker writes (`/mascota/*`, `/caso/*`, `/perdidos/*`, `/refugios/*`; `api/src/share.ts`). Keep other page paths off that list, since each Worker run counts against the free plan's 100,000 requests a day while static assets are free.

The edge rule (PAT-30) is the layer that stops floods before they count against the request quota, and it needs patiamor.com.

Bot Fight Mode is on for patiamor.com (seen 2026-12-25). It answers machines in data centers with a robot check (403, `cf-mitigated: challenge`) before the app runs. It could also stop Meta's servers from fetching a picture there. The free plan has no exceptions by rule, and workers.dev addresses aren't behind it. So the production smoke test in GitHub, which it turned red on 2026-12-25 though both deploys were fine, asks the app at `patiamor.patiamor-api.workers.dev`, which `deploy-prod.yml` switches on for those seconds only and any `wrangler deploy` switches off; from patiamor.com it takes that robot check as "up". A red smoke test is a real failure again: read its message.

Pet photos live in R2, bound as `PHOTOS`. Staging uses `patiamor-photos-staging`, created 2026-10-13. Production uses `patiamor-photos`, which doesn't exist yet: creating it is a production resource, so ask first, and do it before the first production deploy. Both CI tokens have R2 read/write. Upload safeguards are documented in `api/src/photos.ts`.

Work happens on feature branches, which open PRs into `main`. GitHub Actions (`.github/workflows/`) do the deploys:
- **`ci.yml`** runs on every PR into `main` or `prod`. It builds, type-checks, dry-runs the Worker bundle, and refuses edits to existing migrations. It needs no secrets.
- **`deploy-staging.yml`** runs on every push to `main`. It applies migrations, re-applies `api/seeds/staging.sql` (idempotent), deploys `--env staging`, and smoke-tests.
- **`deploy-prod.yml`** runs on every push to `prod`. It records a D1 Time Travel bookmark, applies migrations, deploys, and smoke-tests.

**Merging or pushing to `prod` is a production deploy**, so the permission policy applies to it like any other production action. Open the `main` → `prod` PR when asked, but never merge it or push to `prod` without the owner's explicit yes. The `production` GitHub environment also requires the owner's approval for each run, but don't rely on that alone: this rule applies either way. Pushing to `main` deploys staging, which is free under the policy, but still only commit or push when the owner asks.

Seeds (`api/seeds/*.sql`) are staging-only sample data and never run in production. Reference data that production needs too, such as `places`, ships as a migration instead.

## The permission policy

| You may do freely | Ask the owner first, every time |
|---|---|
| Anything local: `wrangler dev`, local D1 (`--local`), builds, tests | Any deploy, migration, or write to **production** |
| Read-only checks anywhere: `whoami`, `d1 list/info`, `SELECT` queries, `migrations list`, `tail`, `d1 export` backups | **Deleting** anything (Workers, databases, rows with `DELETE`/`DROP`/`TRUNCATE`), on staging too |
| Deploy to **staging** (`--env staging`) | Setting or removing **secrets**, in any environment |
| Apply migrations and write test data on **staging** | **DNS**, routes, custom domains, the registrar, and the API token or its permissions |
| Create staging resources (names ending in `-staging`) | Creating production resources, D1 time-travel restores, rollbacks |

How to ask: show the exact command, say what it changes, and say how you'd undo it (backup taken, previous version ID, Time Travel timestamp). Wait for a clear yes for that specific action. A yes covers that one command, not similar ones later.

Never purchase, renew, or transfer domains or plans. Point the owner to the dashboard instead.

## Always run wrangler through `scripts/cf`

```bash
.claude/skills/cloudflare/scripts/cf <wrangler args>              # normal use
.claude/skills/cloudflare/scripts/cf --check <wrangler args>      # classify only, runs nothing
CF_APPROVED=1 .claude/skills/cloudflare/scripts/cf <wrangler args> # only after the owner said yes
```

The wrapper does three things:
1. Loads `PATIAMOR_CLOUDFLARE_API_TOKEN` and `PATIAMOR_CLOUDFLARE_ACCOUNT_ID` from the gitignored root `.env`, and hands them to wrangler under the names it expects. The same file also holds R2's S3-style credentials (`PATIAMOR_CLOUDFLARE_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, `_S3_API_ENDPOINT`), which only S3 clients use; the Worker reaches R2 through a binding instead.
2. Uses the wrangler version pinned in `api/`.
3. Exits with code 3 and the word `BLOCKED` when a command needs approval.

A block isn't an error to work around. It means stop and ask. Never set `CF_APPROVED=1` on your own judgement, and never call `npx wrangler` directly to bypass the wrapper.

Never print, echo, or commit the token. If `.env` is missing or the token is rejected, stop and point the owner to `references/setup.md`. Only the owner creates tokens.

**No `--env` means production.** The top-level wrangler config is production, and staging is always `--env staging`. Make `--env staging` your reflex on every remote command.

## Where things live

```
api/                    Worker (TypeScript, Hono)
  wrangler.jsonc        Source of truth for names, bindings, environments
  src/index.ts          Entry: /api/* routes, everything else served from ASSETS
  migrations/           D1 migrations, NNNN_description.sql, applied in order
web/                    Vite frontend; `npm run build` → web/dist (served by the Worker)
.env                    PATIAMOR_CLOUDFLARE_* credentials (gitignored)
api/.dev.vars           Local-only secrets for `wrangler dev` (gitignored)
backups/                D1 exports taken before production migrations (gitignored)
```

Read `api/wrangler.jsonc` before any remote work: the IDs and names in it are authoritative. In every `d1` command, refer to the database by its binding, **`DB`**. It resolves to the right database for whichever `--env` is used.

Without a `RESEND_API_KEY` secret, staging logs sign-in codes instead of emailing them. To test sign-in on staging, run `cf tail --env staging` and read the `[dev email]` line.

## Everyday workflows

**Local development**
1. Build the frontend once with `cd web && npm run build`.
2. Run `cf dev` from `api/`. It serves the API and `web/dist` with a local D1.
3. Apply migrations locally first with `cf d1 migrations apply DB --local`.

For frontend work, `npm run dev` in `web/` with a Vite proxy to the Worker is faster.

**Change the schema.** Read `references/d1.md` first. The flow is always local, then staging, then (with approval) production:
1. `cf d1 migrations create DB <description>`, then write the SQL.
2. Apply `--local` and run the app or tests.
3. Apply with `--env staging --remote`, then verify on staging.
4. Ask before production: back up with `d1 export`, apply with `--remote`, then verify.

Never edit a migration that has already been applied to staging or production; write a new one.

**Deploy to staging**: normally a merge into `main` does it through CI. A manual `cf deploy --env staging` is fine for a quick check, but CI will overwrite it on the next push. Smoke-test the staging URL and watch errors with `cf tail --env staging`.

**Deploy to production** (ask first): normally through the `main` → `prod` PR. Before asking the owner to merge it:
1. Confirm staging runs the same commit and passes the smoke test.
2. List the migrations it will apply (`cf d1 migrations list DB --remote`, a read-only check).
3. Note the current version ID for rollback (`cf versions list`).

Two things differ between the deploys by design:
- **Admins.** Each workflow promotes the emails in a GitHub secret to admin before deploying. Staging uses `STAGING_ADMIN_EMAILS` (a repo secret). Production uses `ADMIN_EMAILS` (a secret on the `production` environment). Both only add or keep admins, never remove them.
- **Demo labels.** Staging's build sets `VITE_DEMO=1`, which shows the "Demo" tag and the "Datos de ejemplo… ficticios" note (`DEMO` in `web/src/data.ts`; local dev shows them too). Production's build must not set it, or real shelters would be called fictional.

A manual `CF_APPROVED=1 cf deploy` is only for emergencies, and only with an explicit yes.

**Rollback** (ask first): `cf rollback <version-id>` reverts code only. Data changes are undone with a new migration, or with D1 Time Travel as a last resort (`references/d1.md`).

**Secrets** (ask first): `cf secret put NAME --env staging`, then the owner pastes the value. Keep local values in `api/.dev.vars`, never in `wrangler.jsonc` `vars`, because `vars` is committed config.

**Logs**: `cf tail --env staging --format pretty` streams live requests. Production tail is read-only, so it's allowed.

**Tests** (free, local): `npm test` in `api/` runs the Vitest suite inside the Workers runtime (`@cloudflare/vitest-plugin`) against a local D1 with every migration applied (`vitest.config.ts`, `test/setup.ts`). Helpers in `test/helpers.ts` sign users in with a real session row and call the Worker like the app does. CI runs them on every pull request. Write a test for every permission rule: who can read or change what is where bugs cost the most.

## When you're unsure

Wrangler and Cloudflare change quickly, and your memory of flags may be stale. Check before guessing:
- `cf <command> --help` shows the current flags for the pinned version.
- Cloudflare's docs are at https://developers.cloudflare.com. Product docs also have an `llms.txt`, e.g. https://developers.cloudflare.com/d1/llms.txt.
- When you learn a durable fact about this project's setup, update this skill so the next session knows it. Examples: a database ID, a quirk, a changed command.
