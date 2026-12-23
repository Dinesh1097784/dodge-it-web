import type {
  ArenaLevel,
  ArenaLevelSpec,
  BotLevel,
  BotLevelProfile,
  GameLevelProfile,
  ThemeKey,
  Tier,
} from './types.js';

/**
 * Core gameplay, progression, theme, and anti-cheat constants audited directly
 * against Dodge __ Diff — Playable Redesign2.html.
 */

export const LAUNCH_DAY_INDEX = Math.floor(Date.UTC(2026, 11, 7) / 86400000);

export const THEME_KEYS: readonly ThemeKey[] = [
  'slate',
  'forest',
  'sunset',
  'office',
  'city',
] as const;

export const DAILY_THEMES: Record<ThemeKey, { key: ThemeKey; name: string; bossName: string }> = {
  slate: { key: 'slate', name: 'Slate', bossName: 'SLATE BOSS' },
  forest: { key: 'forest', name: 'Forest', bossName: 'FOREST BOSS' },
  sunset: { key: 'sunset', name: 'Sunset', bossName: 'SUNSET BOSS' },
  office: { key: 'office', name: 'Office', bossName: 'OFFICE BOSS' },
  city: { key: 'city', name: 'Retro City', bossName: 'RETRO CITY BOSS' },
};

export const RUN_DURATION = 45.0;
export const BASE_DASH_CD = 1.55;
export const DASH_DURATION = 0.22;
export const PLAYER_RADIUS = 0.48;
export const BOT_RADIUS = 0.48;
export const GRAZE_EXTRA = 0.88;

export const TIER_KEYS: readonly Tier[] = ['easy', 'medium', 'hard'] as const;
export const BOT_LEVEL_KEYS: readonly BotLevel[] = ['easy', 'medium', 'hard'] as const;
export const ARENA_LEVEL_KEYS: readonly ArenaLevel[] = [1, 2, 3, 4, 5] as const;

export const GAME_TIER_SCORE_MULTS: Record<Tier, number> = {
  easy: 0.8,
  medium: 1.0,
  hard: 1.25,
};

export const BOT_SCORE_MULTS: Record<BotLevel, number> = {
  easy: 0.75,
  medium: 1.0,
  hard: 1.5,
};

export const TIERS: Record<Tier, { key: Tier; label: string; scoreMult: number }> = {
  easy: { key: 'easy', label: 'Easy', scoreMult: GAME_TIER_SCORE_MULTS.easy },
  medium: { key: 'medium', label: 'Medium', scoreMult: GAME_TIER_SCORE_MULTS.medium },
  hard: { key: 'hard', label: 'Hard', scoreMult: GAME_TIER_SCORE_MULTS.hard },
};

export const BOT_LEVELS: Record<BotLevel, { key: BotLevel; label: string; scoreMult: number }> = {
  easy: { key: 'easy', label: 'Easy', scoreMult: BOT_SCORE_MULTS.easy },
  medium: { key: 'medium', label: 'Medium', scoreMult: BOT_SCORE_MULTS.medium },
  hard: { key: 'hard', label: 'Hard', scoreMult: BOT_SCORE_MULTS.hard },
};

export const ARENA_LEVEL_SPECS: Record<ArenaLevel, ArenaLevelSpec> = {
  1: { level: 1, outerR: 18.8, intervalMult: 1.18, speedMult: 0.92, telMult: 1.08, beamDelta: 0, botAggroMult: 0.88, scoreMult: 1.0 },
  2: { level: 2, outerR: 16.8, intervalMult: 1.06, speedMult: 0.98, telMult: 1.02, beamDelta: 0, botAggroMult: 0.96, scoreMult: 1.2 },
  3: { level: 3, outerR: 14.8, intervalMult: 0.95, speedMult: 1.05, telMult: 0.96, beamDelta: 0, botAggroMult: 1.04, scoreMult: 1.4 },
  4: { level: 4, outerR: 13.0, intervalMult: 0.85, speedMult: 1.12, telMult: 0.90, beamDelta: 1, botAggroMult: 1.12, scoreMult: 1.6 },
  5: { level: 5, outerR: 11.4, intervalMult: 0.76, speedMult: 1.20, telMult: 0.84, beamDelta: 1, botAggroMult: 1.22, scoreMult: 2.0 },
};

export const ARENA_LEVELS: readonly ArenaLevelSpec[] = [
  ARENA_LEVEL_SPECS[1],
  ARENA_LEVEL_SPECS[2],
  ARENA_LEVEL_SPECS[3],
  ARENA_LEVEL_SPECS[4],
  ARENA_LEVEL_SPECS[5],
];

export const GAME_LEVEL_PROFILES: Record<Tier, GameLevelProfile> = {
  easy: {
    label: 'Easy',
    maxBeams: 1,
    beamTimes: [3.0, 19.0],
    beamSpeedMult: 0.72,
    paceMult: 0.82,
    fallAccel: 22,
    ringSchedule: {
      3: { loadAt: 16.5, loadDur: 3.5, waitDur: 2.5, dropAt: 22.5 },
      2: { loadAt: 29.0, loadDur: 3.2, waitDur: 2.5, dropAt: 34.7 },
      1: { loadAt: 999, loadDur: 2.5, waitDur: 2.0, dropAt: 999 },
    },
    slamIntervalMult: 1.4,
    slamSizeMult: 0.9,
    sniperIntervalMult: 1.45,
    sniperFork: false,
    sniperForkEvery: 99,
    telMult: 1.22,
    burstIntervalMult: 1.38,
    burstCountDelta: -2,
    burstSpeedMult: 0.8,
    doubleSlamInLatePhase: false,
    firstSlam: 2.6,
    firstSniper: 6.8,
    firstBurst: 4.9,
  },
  medium: {
    label: 'Medium',
    maxBeams: 2,
    beamTimes: [2.0, 13.5, 25.0],
    beamSpeedMult: 0.96,
    paceMult: 1.0,
    fallAccel: 32,
    ringSchedule: {
      3: { loadAt: 12.0, loadDur: 2.8, waitDur: 1.8, dropAt: 16.6 },
      2: { loadAt: 23.8, loadDur: 2.6, waitDur: 1.8, dropAt: 28.2 },
      1: { loadAt: 999, loadDur: 2.5, waitDur: 2.0, dropAt: 999 },
    },
    slamIntervalMult: 1.0,
    slamSizeMult: 0.98,
    sniperIntervalMult: 1.0,
    sniperFork: true,
    sniperForkEvery: 3,
    telMult: 1.0,
    burstIntervalMult: 1.0,
    burstCountDelta: 0,
    burstSpeedMult: 0.98,
    doubleSlamInLatePhase: false,
    firstSlam: 1.9,
    firstSniper: 4.8,
    firstBurst: 3.6,
  },
  hard: {
    label: 'Hard',
    maxBeams: 3,
    beamTimes: [1.5, 10.0, 19.5, 29.0],
    beamSpeedMult: 1.16,
    paceMult: 1.16,
    fallAccel: 44,
    ringSchedule: {
      3: { loadAt: 9.0, loadDur: 2.3, waitDur: 1.6, dropAt: 12.9 },
      2: { loadAt: 19.8, loadDur: 2.2, waitDur: 1.6, dropAt: 23.6 },
      1: { loadAt: 31.0, loadDur: 2.3, waitDur: 1.5, dropAt: 34.8 },
    },
    slamIntervalMult: 0.76,
    slamSizeMult: 1.02,
    sniperIntervalMult: 0.78,
    sniperFork: true,
    sniperForkEvery: 2,
    telMult: 0.84,
    burstIntervalMult: 0.78,
    burstCountDelta: 2,
    burstSpeedMult: 1.16,
    doubleSlamInLatePhase: true,
    firstSlam: 1.4,
    firstSniper: 3.8,
    firstBurst: 2.8,
  },
};

export const BOT_LEVEL_PROFILES: Record<BotLevel, BotLevelProfile> = {
  easy: {
    label: 'Easy',
    baseSpd: 6.7,
    spdMult: 0.9,
    aggressionBase: 0.04,
    aggressionRange: 0.06,
    huntWeight: 0.08,
    dashChanceNormal: 0.0,
    dashChanceEdge: 0.0,
    dashCooldownMin: 4.0,
    dashCooldownSpan: 1.5,
    dashWindup: 0.65,
    dashSpeed: 18.0,
    shovePower: 9.5,
    shoveStun: 0.13,
    maxSimultaneousPushers: 0,
    hazardAvoid: 10.5,
    invulnDur: 0.65,
    saveChance: 0.25,
    dodgesProjectiles: true,
    dodgesSnipers: false,
    beamEvadeDash: false,
    projLookDist: 1.9,
  },
  medium: {
    label: 'Medium',
    baseSpd: 8.3,
    spdMult: 0.98,
    aggressionBase: 0.28,
    aggressionRange: 0.22,
    huntWeight: 0.48,
    dashChanceNormal: 0.009,
    dashChanceEdge: 0.045,
    dashCooldownMin: 2.3,
    dashCooldownSpan: 1.3,
    dashWindup: 0.42,
    dashSpeed: 21.5,
    shovePower: 13.5,
    shoveStun: 0.19,
    maxSimultaneousPushers: 1,
    hazardAvoid: 14.5,
    invulnDur: 0.78,
    saveChance: 0.65,
    dodgesProjectiles: true,
    dodgesSnipers: true,
    beamEvadeDash: true,
    projLookDist: 3.1,
  },
  hard: {
    label: 'Hard',
    baseSpd: 9.8,
    spdMult: 1.12,
    aggressionBase: 0.56,
    aggressionRange: 0.24,
    huntWeight: 0.78,
    dashChanceNormal: 0.024,
    dashChanceEdge: 0.095,
    dashCooldownMin: 1.5,
    dashCooldownSpan: 0.85,
    dashWindup: 0.3,
    dashSpeed: 26.0,
    shovePower: 16.5,
    shoveStun: 0.25,
    maxSimultaneousPushers: 2,
    hazardAvoid: 21.0,
    invulnDur: 0.9,
    saveChance: 0.85,
    dodgesProjectiles: true,
    dodgesSnipers: true,
    beamEvadeDash: true,
    projLookDist: 3.9,
  },
};

export const RING_SPECS = [
  { id: 0 as const, inner: 0.0, outer: 4.4, loadAt: 999, loadDur: 1.0, waitDur: 2.0, dropAt: 999, label: 'CORE' },
  { id: 1 as const, inner: 4.4, outer: 7.4, loadAt: 999, loadDur: 2.5, waitDur: 2.0, dropAt: 999, label: 'RING 1' },
  { id: 2 as const, inner: 7.4, outer: 10.4, loadAt: 25.0, loadDur: 3.0, waitDur: 2.0, dropAt: 30.0, label: 'RING 2' },
  { id: 3 as const, inner: 10.4, outer: 13.4, loadAt: 12.5, loadDur: 3.5, waitDur: 2.0, dropAt: 18.0, label: 'OUTER RING' },
];

export const DAILY_BOT_POOL: readonly string[] = [
  'u/kaito_99',
  'u/pixel_drift',
  'u/zenith_gg',
  'u/r_clutch',
  'u/snoo_dash',
  'u/karma_loop',
  'u/octa_flux',
  'u/void_hopper',
] as const;

/**
 * Per-tier server validation ceilings for finalScore (with max Lv5 + Hard bots multiplier).
 */
export const SCORE_CEILINGS: Record<Tier, number> = {
  easy: 20_000,
  medium: 25_000,
  hard: 30_000,
};

export const MAX_DAILY_SUBMISSIONS = 30;
export const RUN_TOKEN_TTL_SECONDS = 300;
export const DAILY_LB_TTL_SECONDS = 35 * 86400;
export const SURVIVAL_TIME_TOLERANCE_SECONDS = 6.0;
export const MAX_GRAZES_PER_RUN = 200;
export const MAX_RING_OUTS_PER_RUN = 4;

export const COOP_MAX_TOTAL_ENTITIES = 10;
export const COOP_ROOM_TTL_SECONDS = 3600;
export const COOP_PUBLIC_ROOM_STALE_MS = 30_000;
export const COOP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const COOP_CODE_LENGTH = 6;
export const COOP_SNAPSHOT_HZ = 15;
export const COOP_PLAYER_COLORS: readonly number[] = [
  0x38bdf8,
  0x22c55e,
  0xf472b6,
  0xfbbf24,
  0xa78bfa,
  0xfb923c,
  0xe879f9,
  0x2dd4bf,
  0xf87171,
  0x818cf8,
] as const;

/**
 * Non-additive Career Score configuration.
 *
 * Each Arena Level L (1..5) holds ONE career slot (`careerLevels[L] = Math.max(...)`).
 * Clearing Level L on Medium+Medium and then Hard+Hard sets `careerLevels[L]` to the
 * Hard+Hard value (identical to clearing Hard+Hard directly) — never summed across difficulties.
 *
 * Note that `victoryClearBase * tierMult * botMult` dominates `maxScoreBonus` so any
 * Hard+Hard clear on Level L strictly exceeds any Medium+Medium clear on Level L, which
 * strictly exceeds any Easy+Easy clear on Level L, which strictly exceeds any defeat on Level L.
 */
export const CAREER_CONFIG = {
  victoryClearBase: 1000,
  scoreWeight: 0.05,
  maxScoreBonus: 250,
  defeatScale: 0.25,
} as const;

export function getScoreMultiplier(
  arenaLevel: ArenaLevel,
  tier: Tier,
  botLevel: BotLevel,
): number {
  const lMult = ARENA_LEVEL_SPECS[arenaLevel].scoreMult;
  const bMult = BOT_SCORE_MULTS[botLevel];
  const tMult = GAME_TIER_SCORE_MULTS[tier];
  return lMult * bMult * tMult;
}

export function createPRNG(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyInfo(nowMs: number = Date.now()): {
  utcDayIndex: number;
  day: number;
  seed: number;
  dailyTheme: ThemeKey;
} {
  const utcDayIndex = Math.floor(nowMs / 86400000);
  const day = Math.max(1, utcDayIndex - LAUNCH_DAY_INDEX);
  const seed = ((utcDayIndex * 2654435761) >>> 0) || 42;
  const dailyTheme = THEME_KEYS[day % THEME_KEYS.length] ?? 'slate';
  return { utcDayIndex, day, seed, dailyTheme };
}
