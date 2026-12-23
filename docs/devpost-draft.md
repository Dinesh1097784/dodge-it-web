# Devpost Draft — DODGE // DIFF

## Inspiration

We wanted a 45-second daily arcade ritual inside Reddit posts that feels snappy on first click, rewards bold near-misses ("Grazes") over passive hiding, and gives subreddits a fair, replayable daily and all-time ladder.

## What It Does

**DODGE // DIFF** drops you and 4 rival bots (populated from yesterday's top subreddit finishers) onto an octagonal floating arena above 5 distinct themed worlds (`Slate`, `Forest`, `Sunset`, `Office`, `Retro City`).

- **Survive 45s or Shatter the Boss**: Every Graze fires a counter-bolt at the central boss and extends your streak multiplier.
- **Collapsing Rings**: Outer octagonal rings charge and drop away over time, forcing close-quarters dodges and bot-shoving battles.
- **5 Arena Levels × 3 Game Tiers × 3 Bot Levels**: Unlock tighter, faster arenas as you clear each stage.
- **Daily Leaderboards + Non-Additive Career Ladder**:
  - Daily per-tier leaderboards on Redis sorted sets with tie-break precision and live Realtime updates.
  - A **non-additive Career Score** across Arena Levels 1–5 (`Math.max` per level slot) so players aren't forced to grind lower difficulties to inflate their career total.
- **Automated Daily Posts & Score Card Sharing**: A 00:00 UTC scheduler archives daily winners and posts the next `Daily #N` challenge, while players can share formatted run summaries straight to the daily thread.

## How We Built It

- **Client**: TypeScript + Vite + bundled `three@0.128.0` + self-hosted `@fontsource` typography (`Bricolage Grotesque`, `IBM Plex Mono`, `IBM Plex Sans`) + procedural Web Audio synth/SFX—zero external network requests.
- **Server**: Devvit Web (`@devvit/web/server`) + Hono API with one-time run tokens, server-side elapsed-time and score-ceiling validation, Redis sorted sets, Realtime channel updates, and scheduled daily rollover.
- **Shared Core**: Pure TypeScript modules in `src/shared/` ensuring identical constants and deterministic career math across client, server, and Vitest tests.

## Challenges We Ran Into

- Preserving full Three.js r128 WebGL visual fidelity, procedural pixel textures, and responsive orthographic framing inside Reddit's post viewport without any external CDN scripts or font requests.
- Designing anti-cheat validation and a non-additive Career Score formula that rewards skill and higher difficulties without penalizing players who skip lower tiers.

## What's Next

- Subreddit-specific weekly tournaments, custom boss mutator voting in comments, and expanded rival ghost replays.
