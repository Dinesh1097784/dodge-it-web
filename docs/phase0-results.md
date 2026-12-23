# DODGE // DIFF — Phase 0 Audit & Verification Results

## 1. Source Game Audit (`Dodge __ Diff — Playable Redesign2.html`)

Audited against the standalone HTML build (9,515 lines):
- **Engine & Assets**:
  - Three.js `r128` (originally loaded via `cdnjs.cloudflare.com` — migrated to bundled `three@0.128.0` npm dependency).
  - Fonts: `Bricolage Grotesque` (600, 700), `IBM Plex Mono` (500, 600), `IBM Plex Sans` (400, 500) (originally loaded via Google Fonts — migrated to self-hosted `@fontsource/*` packages so zero external network requests occur).
- **Gameplay & Balance Constants (Preserved 1:1)**:
  - `RUN_DURATION = 45.0` seconds, `BASE_DASH_CD = 1.55` s, `DASH_DURATION = 0.22` s, `PLAYER_RADIUS = 0.48`, `BOT_RADIUS = 0.48`, `GRAZE_EXTRA = 0.88`.
  - **5 Switchable Arena Themes / Bosses**: `slate` (Reddit Snoo), `forest` (T-Rex), `sunset` (Lava Dragon), `office` (Angry Printer), `city` (Retro City Businessman).
  - **Daily Seed & Theme Rotation**: `LAUNCH_DAY_INDEX = Math.floor(Date.UTC(2026, 10, 1) / 86400000)`, `DAILY_NUM = Math.max(1, TODAY_UTC_INDEX - LAUNCH_DAY_INDEX)`, `DAILY_SEED = ((TODAY_UTC_INDEX * 2654435761) >>> 0) || 42`, `DAILY_THEME_KEY = THEME_KEYS[DAILY_NUM % 5]`.
  - **3 Game Tiers (`easy`, `medium`, `hard`)**: multipliers `0.8x`, `1.0x`, `1.25x` with exact beam/slam/sniper/burst/ring schedules.
  - **3 Bot Levels (`easy`, `medium`, `hard`)**: multipliers `0.75x`, `1.0x`, `1.5x` with exact AI parameters.
  - **5 Arena Levels (`1..5`)**: `outerR` `[22.20, 19.20, 16.40, 13.80, 11.40]` and score multipliers `[1.0, 1.2, 1.4, 1.6, 2.0]`.
  - **Scoring & Ranks**: `rawScore = player.score + Math.round(survived * 10) + (victory ? shields * 150 : 0) + (bossSlain ? 400 : 0)`, `finalScore = Math.round(rawScore * lMult * bMult * tMult)`. Ranks: `C`, `B`, `A`, `S`, `S+`.

## 2. Devvit Web SDK & Schema Verification

Verified against current Devvit Web (`@devvit/web ^0.15.0`) documentation (`developers.reddit.com`):
- **`devvit.json`**:
  - `$schema`: `https://developers.reddit.com/schema/config-file.v1.json`
  - `post.dir`: `dist/client`, `post.entrypoints.default`: `{ entry: "index.html", height: "tall" }`
  - `server.dir`: `dist/server`, `server.entry`: `index.cjs`
  - `permissions`: `redis: true`, `realtime: true`, `reddit: { enable: true, scope: "moderator" }`
  - `menu.items` & `scheduler.tasks` endpoints prefixed with `/internal/` (e.g. `/internal/menu/create-daily-post`, `/internal/scheduler/daily-rollover`).
- **Server (`@devvit/web/server` + `hono`)**:
  - `createServer(app)` and `server.listen(getServerPort())` for AsyncLocalStorage context binding.
  - `reddit.getCurrentUsername()` for tamper-proof user identity (`undefined` when logged out).
  - `redis` sorted set methods: `zAdd(key, { member, score })`, `zScore(key, member)`, `zRank(key, member)`, `zRange(key, start, stop, { by: 'rank', reverse: true, withScores: true })`, `zCard(key)`, `expire(key, seconds)`, `hGetAll` / `hSet` / `get` / `set` / `del`.
  - `realtime.send(channel, payload)` on server; `connectRealtime({ channel, onConnect, onMessage, onDisconnect })` from `@devvit/web/client` on client.
  - `reddit.submitCustomPost({ title, entry: 'default', postData })` for daily posts.

## 3. Environment & Verification Status

- **Tooling Verified**: Node `v26.14.0`, npm `11.21.3`, TypeScript `5.9.3`, Vite `5.4.x`, Vitest `2.1.9`, `@devvit/web@0.15.6`, `three@0.128.0`.
- **TypeScript Split Configs**: `tsconfig.client.json` (`customConditions: ["browser"]` for `@devvit/web/client`) and `tsconfig.server.json` (default Node condition for `@devvit/web/server`) pass `npm run typecheck` cleanly (`exit 0`).
- **Build & Compliance**:
  - `dist/client/` and `dist/server/index.cjs` build cleanly with `three@0.128.0` and all 3 `@fontsource/*` font families bundled locally.
  - `src/client/*`, `dist/client/*`, and `src/server/*` contain zero external network URLs.
- **Pending Live Playtest Checks (require `devvit playtest` in a test subreddit)**:
  - Check 2: Live `/api/phase0/redis-check` sorted-set read/write/rank/TTL execution inside Devvit runtime.
  - Check 3: Live `/api/phase0/realtime-check` publish/subscribe execution inside Devvit runtime.
