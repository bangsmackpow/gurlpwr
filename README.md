# gurlpwr

A mobile-first PWA for following wrestlers through TrackWrestling and FloWrestling tournaments.

Follow a wrestler from a tournament entry list, then see their next opponent, mat, bout, and every result without digging through brackets. The app is local-first: favorites live in the browser, while a household key lets a Cloudflare Worker scan watch teams, watch wrestler names, and send push alerts.

## Stack

- **TanStack Start + React 19** on **Cloudflare Workers**
- **TanStack Router + TanStack Query**
- **Tailwind CSS + shadcn/ui**
- **Cheerio** for the TypeScript TrackWrestling/FloWrestling readers
- **D1** for watch rules, favorites, push subscriptions, and notification state
- **PWA** service worker for installability, an offline shell, and Web Push
- **`@block65/webcrypto-web-push`** for VAPID push from a Worker

The original `vehbiu/opentw-api` is Python (Sanic + BeautifulSoup). Its data contract is the starting point here, but the readers are reimplemented in TypeScript so there is no Python runtime in the deployment.

For the detailed contributor/agent handoff, current cloud state, matching rules, and known gaps, see [`AGENTS.md`](./AGENTS.md).

## Current deployment

- **App:** https://gurlpwr.curtislamasters.workers.dev
- **Repo:** https://github.com/bangsmackpow/gurlpwr
- **Worker / D1:** both named `gurlpwr` on the Curtislamasters Cloudflare account
- **Migrations:** `0001`–`0003` applied locally and remotely
- **Cron:** `*/10 * * * *` for active events, `0 */6 * * *` for discovery
- **Push:** VAPID private key is set as a Worker secret; real device delivery still needs verification
- **CI/CD:** the repo is pushed and manually deployed; **Workers Builds still needs the one-time dashboard connection** described below

## What works

- Search TrackWrestling events by name, team, state, or date
- Open entries, results, brackets, and live mat assignments
- Follow/unfollow wrestlers from an entry list
- Dashboard with next match, last result, and event record
- Wrestler detail page with match history across followed events
- Installable PWA with offline app shell and cached API responses
- Household sync to D1 and Web Push subscription storage
- Scheduled scan for watch teams, watch wrestlers, and followed wrestlers
- TrackWrestling **and** FloWrestling sources, resolved per tournament

## Current watchlist

The app seeds these on first run, and they can be edited in Settings:

- Teams: **Creston Panthers (IA)**, **Creston (IA)**, and **Southwest Valley (IA)**
- Watch wrestlers: **Lydia Williams (Creston Panthers, girls high school, ~170 lb)** and **Kodi LaMasters (Southwest Valley, girls middle school)**

The scanner looks for those names in released entry lists even before they appear in a followed event, and uses the gender/level/weight hints to avoid matching the wrong division. Existing devices get the latest rules automatically through a small watchlist-version migration in the browser store.

## Local development

Requirements: Node 22+, npm, and a Cloudflare account for remote deployment.

```bash
npm install
cp .dev.vars.example .dev.vars   # create VAPID keys, then paste them in
npm run db:migrate:local
npm run dev
```

Generate a VAPID pair if you do not already have one:

```bash
node scripts/generate-vapid-keys.mjs
```

Put the output in `.dev.vars`:

```dotenv
VAPID_SUBJECT=mailto:you@example.com
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
```

`.dev.vars` is gitignored. The public key is also configured in `wrangler.jsonc` for production; the private key is a Worker secret.

## Cloudflare resources

The Worker name is `gurlpwr` and the D1 database is also `gurlpwr`.

```bash
# First time only
npx wrangler d1 create gurlpwr
# Copy the database_id into wrangler.jsonc if it differs.
npm run db:migrate:remote
npx wrangler secret put VAPID_PRIVATE_KEY
```

`wrangler.jsonc` includes the D1 binding, two cron triggers, and the public VAPID values:

- `*/10 * * * *` — scan followed/active events for mat and result changes
- `0 */6 * * *` — discover new events for watch teams

Migrations live in `migrations/`:

- `0001_init.sql` — households, favorites, watch teams, push subscriptions, discovered events, wrestler state, notifications
- `0002_watch_wrestlers.sql` — name/team watch rules
- `0003_watch_wrestler_division.sql` — gender, school level, and approximate weight on watch rules

Apply every new migration locally and remotely:

```bash
npm run db:migrate:local
npm run db:migrate:remote
```

## Verify a change

```bash
npm run typecheck
npx biome check src scripts
npm run build
npx tsx scripts/smoke-api.ts
```

For the UI, start `npm run dev` or run `npm run preview` against the production build. The dev server prints the actual port if 3000 is busy.

Manual checks after a deploy:

1. Open `/`, `/search`, and a completed event.
2. Follow a wrestler from **Entries**.
3. Reload the dashboard and confirm the card still appears.
4. Open **Settings**, confirm the watch teams/rules, and tap **Run scan now**.
5. On a live event, open **Live** and confirm mat assignments show **on deck** / **on the mat**.
6. Install the PWA, enable push, and verify `/api/config` returns a VAPID key.

## Deploy

```bash
npm run build
npx wrangler deploy
```

The app deploys to `https://gurlpwr.<account>.workers.dev`. Custom domains can be attached in the Cloudflare dashboard.

### CI/CD with Workers Builds

**Status:** not connected yet. The GitHub repo and Worker exist, but the available Wrangler token did not have Workers Builds API scope, so the GitHub integration must be connected once in the dashboard.

The intended flow is **OpenCode → GitHub → Cloudflare Workers Builds**:

1. Push the repository to GitHub.
2. In Cloudflare, open **Workers & Pages → gurlpwr → Settings → Builds**.
3. Connect the GitHub repository and select the `main` branch.
4. Set:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
5. Confirm `VAPID_PRIVATE_KEY` is available as a Worker secret (it is already set; Builds does not need it at build time).
6. Push to `main`. Workers Builds creates a preview for other branches and deploys `main`.

The D1 binding and cron triggers are already in `wrangler.jsonc`. Remote migrations are not run by the build; run `npm run db:migrate:remote` before deploying code that depends on a new migration.

## API

All API responses use `{ "ok": boolean, "data": ..., "error": "..." }`.

| Route | Purpose |
| --- | --- |
| `GET /api/tournaments?query=&team=&state=&start=&end=` | Search tournaments |
| `GET /api/tournaments/:type/:id` | Tournament info |
| `GET /api/tournaments/:type/:id/wrestlers` | Entry list |
| `GET /api/tournaments/:type/:id/weights` | Weight classes |
| `GET /api/tournaments/:type/:id/classes` | Open/freestyle classes |
| `GET /api/tournaments/:type/:id/results` | Placements and matches |
| `GET /api/tournaments/:type/:id/brackets` | Bracket index |
| `GET /api/tournaments/:type/:id/brackets/:weightId` | Bracket data (Flo) or HTML (TrackWrestling) |
| `GET /api/tournaments/:type/:id/matches` | Live mat assignments |
| `GET /api/tournaments/:type/:id/teams` | Teams |
| `GET /api/tournaments/:type/:id/team-scores` | Team scores |
| `GET /api/tournaments/:type/:id/rounds` | Round/weight options |
| `GET /api/tournaments/:type/:id/rounds/results?round=&weight=` | Round results |
| `GET /api/config` | Public VAPID key |
| `GET/POST /api/household` | Load/sync household state |
| `POST /api/push/subscribe` | Store a push subscription |
| `POST /api/push/unsubscribe` | Remove a push subscription |
| `GET /api/discovered` | Events found for the household's watch teams |
| `POST /api/scan` | Run a scan for the current household |

`tournament_type` is one of `predefined`, `open`, `team`, `freestyle`, or `season`.

The household endpoints require an `x-household-key` header. The key is generated in the browser and stored in `localStorage`; the server stores only its SHA-256 hash.

## How the data readers work

- **FloWrestling tournaments** are read from the public event pages (`/events/:id/...`). Entries, info, and teams come from the server-rendered page; brackets and results come from the event-hub proxy endpoints (`brackets-compact`, `results/placers`), and live mat assignments come from `mat-center/areas`. The numeric TrackWrestling redirect id is resolved to the Flo event page.
- **TrackWrestling tournaments** use a viewer session cookie and the same HTML pages as the original Python API. JSON shapes are kept compatible with `opentw-api`.
- Responses are cached in memory and with the Cloudflare Cache API. Upstream requests are spaced out (500 ms for TrackWrestling, 150 ms for FloWrestling).
- Bracket pages and results are fetched lazily; a large completed event can take a few seconds on the first load, then stays cached.

### Parsing caveat

Both sites change markup without warning. The failure mode is usually a quiet empty list, not a crash. Run the live smoke test when something looks wrong:

```bash
npx tsx scripts/smoke-api.ts
```

## How discovery and matching work

- A favorite is event-specific: the wrestler is linked to one tournament entry.
- A watch wrestler is name/team plus optional **gender**, **school level**, and **approximate weight**. It can find a wrestler before an event is followed.
- Team matching is deliberately fuzzy: `Creston` matches `Creston Panthers`, and `Southwest Valley` matches `Southwest Valley Middle School`.
- Gender/level matching uses the event name plus the participant's division. A girls high-school rule will not match a boys event or a middle-school event.
- Weight matching accepts entries within roughly 12 lb of the target (Lydia is seeded at ~170).
- Discovery stores matched events in D1 and shows them under **Found by watch teams** on the dashboard.
- Cron compares the previous `wrestler_state` to the current next opponent/result and sends notifications for on-deck, wrestling, next opponent, result, and bracket release. A first discovery for a watch-only wrestler sends one “found at…” notification.

## Project layout

```
src/
  components/        UI components (shadcn + app-specific)
  hooks/             TanStack Query hooks
  lib/
    opentw/          TypeScript readers, cache, service layer, types
    app-store.ts     Local-first favorites/watch teams/watch wrestlers/household key
    household.ts     D1 sync and push subscription helpers
    summary.ts       Next/last match aggregation
  routes/            TanStack Start pages and /api routes
  server/            API handler, D1, cron, push
  server.ts          Custom Worker entrypoint (fetch + scheduled)
migrations/          D1 migrations
public/              manifest, service worker, icons
```

## Local-first behavior

- Favorites, watch teams, watch wrestlers, and the household key live in `localStorage`.
- API responses are persisted by the service worker and TanStack Query's in-memory cache.
- The household sync is best-effort; if the server is unavailable the app still works locally.
- Clearing local data removes favorites and the key from that browser. Data already synced under the old key remains in D1 until removed.

## Limits and known gaps

- No accounts or multi-user auth. This is designed for one household.
- TrackWrestling does not provide a global wrestler schedule; discovery works by scanning tournament entries for watch teams and watch-wrestler names.
- Search results are capped by TrackWrestling's first page (typically ~31 events); there is no pagination yet.
- FloWrestling event pages are the source of truth for handed-over tournaments. If Flo has no page for an event, the API returns 404.
- Most live events encountered in testing were FloWrestling; the TrackWrestling HTML path is ported but less exercised.
- Flo team scores currently return an empty list. The stats endpoints from `opentw-api` are not implemented.
- TrackWrestling brackets render as a sandboxed HTML iframe; Flo brackets render as a round-by-round list, not a graphical bracket.
- Web Push on iOS requires the PWA to be installed and iOS 16.4+. Real push delivery has not been verified on a physical device yet.
- Lydia Williams has not appeared in a released Creston entry list yet; the watch rule waits for entries to publish.
- `watchlistVersion` migrations only add/update the built-in rules; they do not overwrite custom rules the user added later.

## Next likely work

1. Connect the GitHub repo to Cloudflare Workers Builds (the only missing CI/CD step).
2. Verify the first real Web Push notification on an installed iPhone/Android PWA.
3. Confirm Lydia's first released high-school girls entry and tune her weight window if needed.
4. Add search pagination and Flo team scores.
5. Add a graphical Flo bracket view.
6. Add parser fixtures/unit tests so markup changes fail loudly without hitting the live sites.
7. Add a safe way to prune stale households/test data from D1.
