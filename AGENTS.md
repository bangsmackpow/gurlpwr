# AGENTS.md — gurlpwr

Read this before changing the project. It captures the decisions, current cloud state, and the places that are easy to break.

## What this is

`gurlpwr` is a personal/family PWA for following wrestlers through **TrackWrestling** and **FloWrestling**. The primary use case is:

1. Search an event.
2. Open the entry list.
3. Follow a wrestler.
4. See their next opponent, mat/bout, and every result.
5. Let a scheduled Worker discover new events for a watchlist and send Web Push alerts.

The app is **local-first**: favorites, watch rules, and the household key live in browser `localStorage`. A D1 database stores only what the background Worker needs: hashed household keys, copied favorites/watch rules, push subscriptions, discovered events, and notification state.

## Current deployment

- **Live:** https://gurlpwr.curtislamasters.workers.dev
- **Repo:** https://github.com/bangsmackpow/gurlpwr
- **Cloudflare account:** Curtislamasters@gmail.com
- **Worker:** `gurlpwr`
- **D1:** `gurlpwr` — `d630999d-a6ae-464c-9766-452d53b2d7a2`
- **Migrations applied remotely:** `0001`, `0002`, `0003`
- **Cron:** `*/10 * * * *` and `0 */6 * * *`
- **VAPID:** public key is a `wrangler.jsonc` var; `VAPID_PRIVATE_KEY` is a Worker secret
- **CI/CD:** repo is pushed and manually deployed. **Workers Builds is not connected yet**; the available Wrangler token did not have Workers Builds API scope. Connect it once in the dashboard (steps in README).

Do not print, commit, or paste `.dev.vars`, the VAPID private key, or the household keys of real users.

## Current watchlist defaults

Seeded in `src/lib/app-store.ts` and migrated by `watchlistVersion` (currently `4`):

- Teams: **Creston Panthers (IA)**, **Creston (IA)**, **Southwest Valley (IA)**
- **Lydia Williams** — Creston Panthers / Creston · **girls · high school · ~190 lb**
- **Kodi LaMasters** — Southwest Valley · **girls · middle school**

Background:
- Kodi was found in the **Riverside JH Girls Wrestling Meet** on Dec 10, 2026.
- Lydia had not appeared in a released Creston entry list as of Dec 11, 2026. The watch rule waits for entries to publish.
- Both `Creston` and `Creston Panthers` are watched because high-school entries usually list the school as “Creston”, while youth/club entries may say “Creston Panthers”.

## Commands

```bash
npm install
npm run dev                 # Vite + Cloudflare dev server; port may shift from 3000
npm run build               # production build (Vite only, no typecheck)
npm run preview             # preview the production build locally
npm run typecheck           # tsc --noEmit
npx biome check src scripts # lint/format check
npx biome check --write src scripts
npm run db:migrate:local
npm run db:migrate:remote
npx tsx scripts/smoke-api.ts
npm run test:parsers             # fixture checks for the Flo readers (no network)
node scripts/generate-icons.mjs  # or: npm run icons (also writes the notification badge)
node scripts/pwa-check.mjs       # e2e PWA checks (needs `npm run build` + playwright chromium)
node scripts/push-check.mjs      # e2e Web Push delivery check (same prerequisites)
node scripts/generate-vapid-keys.mjs
npm run deploy              # build + wrangler deploy
```

Use `CLOUDFLARE_ACCOUNT_ID=0e528c886015cce349076fb7db222a88` for Wrangler commands if the CLI picks the wrong account.

## Architecture map

```
src/
  routes/
    __root.tsx                         root shell, PWA boot, QueryClientProvider
    index.tsx                          dashboard: followed wrestlers + discovered events
    search.tsx                         tournament search
    tournaments.$type.$id.tsx          entries, results, brackets, live tabs
    wrestlers.$key.tsx                 wrestler detail and match history
    settings.tsx                       install, push, household key, scan, watch rules
    api/$.ts                           dynamic server-route entry -> src/server/api.ts
  server/
    api.ts                             API router + household/push/scan endpoints
    db.ts                              D1 queries and household sync
    cron.ts                            discovery + notification state machine
    push.ts                            VAPID Web Push sender
  server.ts                            Worker entry: fetch + scheduled
  lib/
    opentw/
      service.ts                       source resolution + merged track/flo search
      trackwrestling.ts                TrackWrestling search/info/live/bracket readers
      details.ts                       TrackWrestling entries/results readers
      flowrestling.ts                  Flo search/info/event-hub/bracket readers
      upstream.ts                      fetch, cookies, throttle, error mapping
      cache.ts                         isolate + Cache API TTL cache
      types.ts                         shared data shapes
      dates.ts, text.ts                date/venue/name/team helpers
    app-store.ts                       local-first store, watchlist seed/migration
    household.ts                       debounced D1 sync, push subscribe helpers
    api-client.ts                      typed client for /api
    summary.ts                         next/last match aggregation
    format.ts                          status, labels, flexible match/team matching
    pwa.ts                             SW registration, install prompt
  components/                          app UI + shadcn/ui primitives
migrations/                            D1 schema
public/                                manifest, sw.js, icons
scripts/                               VAPID keys, icons, live smoke test
```

## Cloudflare / Worker gotchas

- **No random values at module scope.** Cloudflare disallows `crypto.getRandomValues`, timers, and I/O while modules evaluate. The local store starts with an empty household key and generates it lazily in the browser (`ensureHouseholdKey`). Do not move that back into `initialState`.
- `src/server.ts` is a custom Worker entry. It wraps the TanStack Start `fetch` handler and exports `scheduled`.
- Server code reads bindings via `import { env } from 'cloudflare:workers'`.
- The Vite Cloudflare plugin generates `dist/server/wrangler.json`; `wrangler deploy` uses that. Keep `main: "src/server.ts"` in the source config.
- `worker-configuration.d.ts` is generated with `npm run cf-typegen`; commit it or regenerate it after changing bindings.
- TanStack Start server routes live in `src/routes/api/$.ts`; heavy server imports are dynamically imported inside the handler so they do not land in the client bundle.

## Local-first / D1 model

Browser (`gurlpwr.state.v1`):

```ts
{
  householdKey: string
  favorites: FollowedWrestler[]
  watchTeams: WatchTeam[]
  watchWrestlers: WatchWrestler[]
  hasSeededWatchlist: boolean
  watchlistVersion: number
  pushEnabled: boolean
  lastSyncAt: string | null
}
```

- `household.ts` debounces a full-state sync to `POST /api/household`.
- Pairing: `/#pair=<householdKey>` is read on boot by `initPairing()` in `src/lib/pairing.ts`. It fetches that household **as the key from the link** (`apiGetAs`), merges it into local state instead of replacing it, then syncs. The fragment is stripped afterwards so the secret never reaches the server or the referrer. Settings → **Pair another device** shows the QR.
- Two paired devices share one server household, and `syncHousehold` is delete-and-reinsert, so the last device to sync wins. Pairing merges at join time; an offline device that syncs an old set can still drop the other device's newer additions. There is no per-item version or tombstone yet.
- The server stores `SHA-256(householdKey)`, never the raw key.
- `syncHousehold` deletes and reinserts the household's favorites/watch rows. Keep all fields in the sync payload when adding a field.
- If you add a watch-rule field, update all of these together:
  - `WatchWrestler` in `src/lib/app-store.ts`
  - `WatchWrestlerRow` in `src/server/db.ts`
  - the insert and select SQL in `src/server/db.ts`
  - the API body type + `watchWrestlers` passthrough in `src/server/api.ts`
  - `payload()` in `src/lib/household.ts` (it currently sends the whole array)
  - the Settings form/display
  - `participantMatchesPerson` in `src/server/cron.ts`
  - the D1 migration
- `watchlistVersion` migrations merge built-in defaults into existing devices without wiping custom rules.

## Matching rules (important for girls wrestling)

`participantMatchesPerson` in `src/server/cron.ts`:

- Name must normalize exactly.
- Team matching is fuzzy/inclusive: `Creston` ↔ `Creston Panthers`, `Southwest Valley` ↔ `Southwest Valley Middle School`.
- Gender context is built from event name + participant division + weight class. A girls rule is rejected from an explicitly boys context, and vice versa.
- Level context looks for `middle/junior high/jh/ms/7th/8th` vs `high school/hs/varsity/jv/9th–12th/freshman…`.
- Weight allows roughly ±12 lb around the target.
- Early `wrestlerId` matches bypass the division checks; watch rules do not carry a wrestler id, event favorites do.
- Favorites are event-specific and intentionally skip the gender/level/weight context.

`matchOutcome` in `src/lib/format.ts` and `sideMatches` / `nameMatchesAssignment` in `src/lib/summary.ts` also use flexible team matching so result history still matches when the source lists a shorter team name.

## Data source behavior

### Source resolution

TrackWrestling's viewer login redirects handed-over tournaments to FloWrestling. `resolveFloEvent` in `service.ts` caches that answer. For Flo tournaments:

- The numeric redirect id is used for the public `/events/<id>/...` pages.
- Flo data comes from `https://www.flowrestling.org/api/flowrestling/event-hub/...`.
- Info/entries are parsed from server-rendered HTML/RSC (`participants`, `brackets` pages).
- Results and brackets come from `brackets-compact/<bracketId>`.
- Live mats come from `mat-center/areas`.
- Flo team scores currently return `[]`.
- The old `prod-web-api.flowrestling.org` endpoint used by `opentw-api` is broken for current events; do not switch back to it.

### FloWrestling event search

- `searchEvents(term)` reads `https://www.flowrestling.org/search?q=<term>&tab=events` **with `RSC: 1`** (see `fetchFloRsc`). The flight payload carries `"firstPage":{"kind","items","total"}` as plain JSON, which `jsonValueAfter` parses; the HTML copy is escaped and harder.
- Each hit carries date, `venueName/city/region`, `genders` (`female`/`male`) and `levels` (`Varsity`, …). `searchEvents` maps these to `Tournament.gender` (`girls`/`boys`) and `Tournament.level` (`high school`/`middle school`). These are much better hints than guessing from an event name.
- Flo search is **relevance-ranked and capped at 20 hits per term**, and it ignores `page`/state/date parameters. There is no server-side paging to expose.
- Flo-only events get the synthetic `flo` event type. `resolveFloEvent("flo", id)` returns the id and never calls TrackWrestling (Flo and TrackWrestling ids are different namespaces).
- `searchEverything()` merges both indexes: TrackWrestling supplies paging, Flo contributes page 0 only. Flo hits are filtered by the requested state/date and deduped against TrackWrestling by normalized `name + start_date`.
- Flo search doubles as the dual-meet index: `Creston @ Glenwood`, `Glenwood/Creston/St. Albert`, etc. only exist on Flo.
- Flo **dual/meet pages expose no bracket payload**, so `getBrackets` returns empty for them. Entry lists (`participants`) do work — that is how a Flo dual surfaces its lineup.
- Dual **results** come from a different host: `https://api.flowrestling.org/api/experiences/web/event-hub/<id>/results` (`fetchFloExperiences`). Walk the layout JSON for `card:wrestling-result` nodes; `competitor*.winnerText === "W"` marks the winner and `outcome` is "F 3-0 0:37". `getResults` falls back to these cards only when the bracket reader produced no matches, because the cards are a partial set and tournaments still need brackets.
- That experiences endpoint is a page-layout sampler: a dual may legitimately carry only a couple of rows. Flo, not us, decides how much of the meet was recorded.

### Flo entry lists are truncated

- The participants page renders **at most 100 rows** and ignores `offset`/`page`/`limit`. The RSC payload still reports `"total"`, so a 115-entry event silently loses 15 wrestlers.
- There is **no server-side paging to call**; the client table uses a Next.js server action (`loadPage`) that is not worth reimplementing.
- `?search=<term>` **does** filter the whole list server-side, but only matches **athlete names**. A team name returns zero results.
- `getParticipantPage(eventId, search?)` parses the RSC `"participants"` array (richer than the HTML table: name, team, weight, grade, division, placement) and returns `{ participants, total }`. `searchParticipants(eventId, term)` is the only way to reach the tail.
- `GET /api/tournaments/<type>/<id>/wrestlers` returns `meta: { total, truncated }` and accepts `?search=`.
- The Entries tab shows a "Showing the first 100 of 115" note and, once you type two or more characters, switches to the server-side search.
- `loadParticipantsForMatching` in `cron.ts` repeats that trick during a scan: when an entry list is truncated it searches every followed person by name, because team-name search does not work.

### TrackWrestling

- Uses a per-tournament viewer session cookie via `VerifyPassword.jsp`.
- Requests are spaced 500 ms; Flo requests 150 ms.
- Search is free-text plus `state`, `start`, `end`, `team`, `firstName`, `lastName`; date inputs are converted to `MM/DD/YYYY`.
- Search results are paged with `tournamentIndex` (30 events/page). `GET /api/tournaments` accepts `page` and returns `meta: { page, total, hasMore }`; the search screen appends pages with **Load 30 more**.
- A TrackWrestling page renders 31 rows while counting 30 — the last row repeats as the next page's first row, so `searchTournaments` drops it. Keep the client-side dedupe in `search.tsx` as a safety net.
- `hasMore` comes from the `.dgNext` arrow, not the `n of total` text (the total can be stale).
- Watch-team discovery in `cron.ts` pages up to `DISCOVERY_PAGE_LIMIT` (3) results pages per team.
- Most current events in this region are now Flo, so the TrackWrestling HTML path is less exercised.

### Caching

`src/lib/opentw/cache.ts` uses an isolate memory map plus `caches.default`. TTLs are per reader. A first large Flo `/results` call can take 10–20 seconds because it fetches every weight's compact bracket; later calls are cached.

### Scan cadence

- `scanHousehold` builds an entry list **before** the event bundle: a bundle fetches results and every weight's bracket, and most tracked events contain nobody you follow.
- `event_checks` records the last visit per household + event. Live/today events are always checked, upcoming ones every 30 minutes, finished ones every 6 hours. Skip a check only through `shouldSkipEvent`.
- "X is entered" push fires once per person + event (`notifications` key `<event>:<person>:found`) and never for an event that has already finished.

## PWA / push

- `public/sw.js` is hand-written and versioned by cache name (`gurlpwr-shell-v2`, `-assets-v2`, `-api-v2`). Bump all three when the caching strategy changes; `activate` deletes any `gurlpwr-` cache that is not in the active list.
- Strategies: network-first for navigations and `/api/`, cache-first for hashed assets and `/icons/`. Cached API payloads carry an `x-sw-cached-at` stamp and are dropped after 6 hours so an old "next match" is never presented as current.
- Precaching uses per-URL `cache.add` (not `addAll`) so one failed URL during a deploy cannot fail the whole install.
- **Updates deliberately wait.** `install` does not call `skipWaiting()`. The page notices the waiting worker, shows `PwaUpdateBanner`, and only then posts `SKIP_WAITING`. Never add an unconditional `skipWaiting()` or an open event view will swap runtimes mid-match.
- `registerServiceWorker` uses `updateViaCache: "none"` and re-checks every 30 minutes when the app becomes visible.
- `pushsubscriptionchange` re-subscribes and re-posts to `/api/push/subscribe`. The worker needs the household key and VAPID key for that, which `mirrorServiceWorkerCredentials()` copies into IndexedDB `gurlpwr-sw` / `credentials` (localStorage is invisible to service workers).
- Notifications use a default `tag` (collapses updates), `renotify` only when the payload sets a tag, and `icons/icon-badge-96.png` — a white silhouette generated by `scripts/generate-icons.mjs`. Rebuild icons with `npm run icons`; the maskable variant keeps the mark inside the safe zone.
- iOS push requires the PWA to be installed (iOS 16.4+). Do not assume browser-only push works there. iOS never fires `beforeinstallprompt`, so the install hint in Settings is the only path.
- Push sending uses `@block65/webcrypto-web-push`; VAPID keys are in `.dev.vars` locally and Worker env/secret remotely.
- `/api/config` exposes the public VAPID key.
- `POST /api/push/test` (household key required) delivers a test alert to every subscription of the household and returns `{ attempted, sent, pruned, failed }`. Settings → **Send test** calls it. Dead endpoints (404/410) are deleted during any send, so `pruned` going up is normal after a device reinstalls.
- Server-side delivery is verified end to end in Chromium (VAPID signing, payload encryption, FCM acceptance, notification rendered): `node scripts/push-check.mjs` after `npm run build`. It uses a persistent profile because an ephemeral context cannot register with the push service.
- A real end-to-end push to a physical iPhone/Android PWA has **not** been verified; run **Send test** from the installed app to confirm that last hop.
- Sharing uses `ShareSheet` (`src/components/share-sheet.tsx`): a `uqr` SVG rendered as a data URL (no `innerHTML`), the absolute link from `window.location.origin`, a copy button, and `navigator.share` when available. It appears on the event header and as **Share app** in Settings. The QR is verified to decode at its 224px render size.
- `tests/parser-checks.test.ts` (via `npm run test:parsers`) asserts the Flo mappings against `tests/fixtures/flo.json`: search hit → event with gender/level, participant record → weight/grade/placement, dual card → winner/score/time, and the `total` that exposes the 100-row cap. Fixtures are trimmed live payloads; refresh them when a parser changes.
- `scripts/pwa-check.mjs` drives a real Chromium end to end. `npm run build` first, then `node scripts/pwa-check.mjs`; it starts and restarts its own `vite preview` on `PWA_CHECK_PORT` (default 4199, bound to `127.0.0.1`), so nothing else needs to be running. It uses `channel: 'chromium'` because the headless shell denies the notifications permission, and it briefly edits `dist/client/sw.js` to test the update flow. Checks: activation, caches, manifest + icons, IndexedDB credentials, offline navigation and API, push rendering, and the update banner.

## D1 schema

Migrations:

- `0001_init.sql`: households, favorites, watch_teams, push_subscriptions, discovered_events, wrestler_state, notifications
- `0002_watch_wrestlers.sql`: watch_wrestlers
- `0003_watch_wrestler_division.sql`: `gender`, `level`, `weight` columns
- `0004_event_checks.sql`: `event_checks` (per household + event scan timestamps)

Important tables:

- `favorites`: event-specific followed wrestlers, copied from the browser
- `watch_wrestlers`: name/team + girls/boys + school level + approximate weight
- `discovered_events`: events found for watch teams/wrestlers. `tournament_type` may be `flo`, in which case `tournament_id` is the **FloWrestling** event id.
- `wrestler_state`: previous next/last values per household/person/event, used to detect changes
- `notifications`: dedupe keys so the same alert is not sent twice

There is no auth. Anyone with a valid household key can read/write that household's server state. The key is high-entropy and generated in the browser; keep it private.

## Testing and validation

Minimum before shipping:

```bash
npm run typecheck
npx biome check src scripts
npm run build
```

Live smoke (hits the real sources):

```bash
npx tsx scripts/smoke-api.ts
npm run test:parsers             # fixture checks for the Flo readers (no network)
```

Manual production checks:

- `/`, `/search`, `/settings`, a completed event, a live event
- Follow a wrestler, reload, confirm dashboard persistence
- Open Live on a running event and confirm mat/on-deck status
- Settings → Run scan now → dashboard **Found by watch teams**
- PWA install + `/api/config` VAPID key

When debugging, check the dev server output for SSR errors and hydration warnings. Common past issues:
- random values at module scope → 500 on every SSR route
- `useSyncExternalStore` selectors returning new arrays → infinite loop
- missing `useEffect` guard for `Notification.permission` / `isStandalone()` → hydration mismatch
- forgetting to add a new D1 column to both insert and select SQL

## Known gaps / ranked TODO

1. Connect GitHub to Cloudflare Workers Builds (dashboard-only; API token lacked scope).
2. Verify real Web Push delivery on an installed iPhone/Android PWA.
3. Confirm Lydia's first released high-school girls entry; adjust weight window if needed.
4. Consider raising `DISCOVERY_PAGE_LIMIT`, or paging search past 3 pages, if broad team searches still miss events.
5. Flo entry lists cannot be paged past 100 — only searched by athlete name. A full list would need the `loadPage` server action.
6. Parse Flo dual/meet results: `/events/<id>/results` is client-rendered, so dual lineups show entries but no match results.
7. Implement Flo team scores and the stats routes from `opentw-api`.
8. Add a graphical Flo bracket view.
9. Add parser fixtures/unit tests; current smoke test is live and brittle by nature.
10. Add a safe admin path to prune stale households/test data from D1.
11. Consider custom domain / Cloudflare Access if the app should be private.

## Guardrails

- Do not delete D1 rows for unknown households; only remove test data under keys you created.
- Do not commit `.dev.vars`, `.wrangler`, `dist`, or anything containing VAPID private material.
- Run remote migrations before deploying code that reads new columns.
- Keep the response contract `{ ok, data, error }` and the `opentw-api` shape where practical.
- Preserve the local-first behavior: the app must still work if D1/API is unavailable.
- Use tabs/double quotes (Biome) and keep `noUnusedLocals` happy.

## Pickup checklist

1. `git status` should be clean; `git log -1` should match the live deploy.
2. `npm run typecheck && npx biome check src scripts && npm run build`.
3. Confirm Cloudflare Worker `gurlpwr` is on the latest version.
4. Check remote D1 migrations are applied (`wrangler d1 migrations list gurlpwr --remote`).
5. Connect Workers Builds if it is still missing.
6. Open the app, run a scan, and verify the watchlist still shows Lydia and Kodi with girls/high-school/middle-school hints.
7. If Lydia has appeared, verify her event and consider a one-time push test.
