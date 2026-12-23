# DODGE // DIFF — Daily 45s 3D Boss Gauntlet (Devvit Web)

A 3D arcade boss-survival gauntlet built on Reddit's **Devvit Web** platform (`three.js r128` + Vite + Hono + Redis + Realtime + Scheduler).

## Features

- **45-Second Daily Gauntlet**: Deterministic daily seed, rotating arena themes/bosses (`Slate`, `Forest`, `Sunset`, `Office`, `Retro City`), and 4 collapsing octagonal rings.
- **Graze-to-Counter & Smash KOs**: Move with cursor or WASD, Dash (`Click` / `Space` / `Shift`) to slip through hazards or slam rival bots off the edge (`+100 KO`).
- **3 Game Tiers × 3 Bot Levels × 5 Arena Levels**: Progressively unlock smaller, faster arenas (`Lv 1` to `Lv 5`) per difficulty tier.
- **Daily & Non-Additive Career Leaderboards**:
  - Daily boards per tier (`easy`, `medium`, `hard`) with tie-break encoding (earlier score wins ties) and live Realtime top-10 updates.
  - **Non-Additive Career Score**: Each Arena Level `1..5` holds a single best slot (`Math.max`), summed across the 5 levels—clearing a level on Medium then Hard gives the exact same Career Score as clearing Hard directly.
- **Zero External Requests**: `three@0.128.0` and all fonts (`Bricolage Grotesque`, `IBM Plex Mono`, `IBM Plex Sans` via `@fontsource/*`) are bundled locally.

## Project Structure

- `devvit.json` — Devvit Web manifest (client/server entrypoints, Redis/Realtime/Reddit permissions, mod menu, 00:00 UTC daily rollover cron).
- `src/shared/` — Shared TypeScript contracts (`types.ts`), audited gameplay/balance constants (`constants.ts`), and pure non-additive career calculator (`career.ts`).
- `src/client/` — Vite + Three.js r128 client application.
- `src/server/` — Hono backend (`@devvit/web/server`) with Redis leaderboards, run-token anti-cheat validation, Realtime broadcasts, daily rollover scheduler, and share comments.
- `tests/` — Vitest unit & integration test suites.

## Setup & Commands

Requires **Node.js 22+** and **npm**:

```bash
# Install dependencies (bundles three@0.128.0 and @fontsource/* fonts locally)
npm install

# Typecheck & run Vitest suite
npm run typecheck
npm test

# Build client (dist/client) and server (dist/server)
npm run build

# Run live Reddit playtest
npm run dev

# Upload app to Reddit
npm run deploy
```
