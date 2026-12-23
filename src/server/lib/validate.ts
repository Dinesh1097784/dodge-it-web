import {
  ARENA_LEVEL_KEYS,
  BOT_LEVEL_KEYS,
  MAX_DAILY_SUBMISSIONS,
  MAX_GRAZES_PER_RUN,
  MAX_RING_OUTS_PER_RUN,
  RUN_DURATION,
  SCORE_CEILINGS,
  SURVIVAL_TIME_TOLERANCE_SECONDS,
  THEME_KEYS,
  TIER_KEYS,
} from '@shared/constants.js';
import type {
  ArenaLevel,
  BotLevel,
  LeaderboardScope,
  RunRank,
  RunStartBody,
  RunSubmitBody,
  ShareRunBody,
  ThemeKey,
  Tier,
} from '@shared/types.js';

const VALID_RANKS: readonly RunRank[] = ['C', 'B', 'A', 'S', 'S+'] as const;

export interface RunTokenRecord {
  user: string;
  startMs: number;
  day: number;
  tier: Tier;
}

export function isValidTheme(value: unknown): value is ThemeKey {
  return typeof value === 'string' && (THEME_KEYS as readonly string[]).includes(value);
}

export function isValidTier(value: unknown): value is Tier {
  return typeof value === 'string' && (TIER_KEYS as readonly string[]).includes(value);
}

export function isValidBotLevel(value: unknown): value is BotLevel {
  return typeof value === 'string' && (BOT_LEVEL_KEYS as readonly string[]).includes(value);
}

export function isValidArenaLevel(value: unknown): value is ArenaLevel {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (ARENA_LEVEL_KEYS as readonly number[]).includes(value)
  );
}

export function isValidRunRank(value: unknown): value is RunRank {
  return typeof value === 'string' && (VALID_RANKS as readonly string[]).includes(value);
}

export function isValidLeaderboardScope(value: unknown): value is LeaderboardScope {
  return value === 'career' || isValidTier(value);
}

export function validateRunStartBody(
  raw: unknown,
): { ok: true; data: RunStartBody } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object' };
  }
  const tier = (raw as Record<string, unknown>).tier;
  if (!isValidTier(tier)) {
    return { ok: false, error: 'Invalid tier; expected easy, medium, or hard' };
  }
  return { ok: true, data: { tier } };
}

export function validateRunSubmitShape(
  raw: unknown,
): { ok: true; data: RunSubmitBody } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object' };
  }
  const body = raw as Record<string, unknown>;

  if (typeof body.token !== 'string' || body.token.trim().length === 0) {
    return { ok: false, error: 'Missing run token' };
  }
  if (!isValidTheme(body.theme)) {
    return { ok: false, error: 'Invalid theme' };
  }
  if (!isValidTier(body.tier)) {
    return { ok: false, error: 'Invalid tier' };
  }
  if (!isValidArenaLevel(body.arenaLevel)) {
    return { ok: false, error: 'Invalid arenaLevel (expected 1..5)' };
  }
  if (!isValidBotLevel(body.botLevel)) {
    return { ok: false, error: 'Invalid botLevel' };
  }
  if (!isValidRunRank(body.rank)) {
    return { ok: false, error: 'Invalid rank' };
  }
  if (typeof body.victory !== 'boolean') {
    return { ok: false, error: 'Invalid victory flag' };
  }
  if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0) {
    return { ok: false, error: 'Invalid score' };
  }
  if (
    typeof body.survived !== 'number' ||
    !Number.isFinite(body.survived) ||
    body.survived < 0 ||
    body.survived > RUN_DURATION
  ) {
    return { ok: false, error: 'Invalid survived duration' };
  }
  if (
    typeof body.grazes !== 'number' ||
    !Number.isInteger(body.grazes) ||
    body.grazes < 0 ||
    body.grazes > MAX_GRAZES_PER_RUN
  ) {
    return { ok: false, error: 'Invalid grazes count' };
  }
  if (
    typeof body.ringOuts !== 'number' ||
    !Number.isInteger(body.ringOuts) ||
    body.ringOuts < 0 ||
    body.ringOuts > MAX_RING_OUTS_PER_RUN
  ) {
    return { ok: false, error: 'Invalid ringOuts count' };
  }

  return {
    ok: true,
    data: {
      token: body.token.trim(),
      score: Math.round(body.score),
      theme: body.theme,
      tier: body.tier,
      arenaLevel: body.arenaLevel,
      botLevel: body.botLevel,
      survived: body.survived,
      victory: body.victory,
      rank: body.rank,
      grazes: body.grazes,
      ringOuts: body.ringOuts,
    },
  };
}

export interface RunAntiCheatContext {
  tokenRecord: RunTokenRecord;
  unlockedArenaLevel: ArenaLevel;
  dailySubmitCount: number;
  nowMs: number;
}

export function validateRunAntiCheat(
  body: RunSubmitBody,
  ctx: RunAntiCheatContext,
): { ok: true } | { ok: false; status: number; error: string } {
  if (ctx.tokenRecord.tier !== body.tier) {
    return {
      ok: false,
      status: 400,
      error: 'Submitted tier does not match run start tier',
    };
  }

  if (ctx.dailySubmitCount >= MAX_DAILY_SUBMISSIONS) {
    return {
      ok: false,
      status: 429,
      error: `Daily submission limit reached (${MAX_DAILY_SUBMISSIONS}/day)`,
    };
  }

  if (body.arenaLevel > ctx.unlockedArenaLevel) {
    return {
      ok: false,
      status: 403,
      error: `Arena level ${body.arenaLevel} is locked (unlocked: ${ctx.unlockedArenaLevel})`,
    };
  }

  const ceiling = SCORE_CEILINGS[body.tier];
  if (body.score > ceiling) {
    return {
      ok: false,
      status: 400,
      error: `Score ${body.score} exceeds ${body.tier} ceiling (${ceiling})`,
    };
  }

  const elapsedSeconds = Math.max(0, (ctx.nowMs - ctx.tokenRecord.startMs) / 1000);
  if (body.survived > elapsedSeconds + SURVIVAL_TIME_TOLERANCE_SECONDS) {
    return {
      ok: false,
      status: 400,
      error: 'Reported survival time exceeds elapsed server time',
    };
  }

  return { ok: true };
}

export function validateShareRunBody(
  raw: unknown,
): { ok: true; data: ShareRunBody } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object' };
  }
  const body = raw as Record<string, unknown>;

  if (typeof body.text !== 'string' || body.text.trim().length === 0) {
    return { ok: false, error: 'Missing share text' };
  }
  if (body.text.length > 500) {
    return { ok: false, error: 'Share text exceeds 500 characters' };
  }
  if (typeof body.day !== 'number' || !Number.isInteger(body.day) || body.day < 1) {
    return { ok: false, error: 'Invalid day' };
  }
  if (!isValidTier(body.tier)) {
    return { ok: false, error: 'Invalid tier' };
  }
  if (!isValidArenaLevel(body.arenaLevel)) {
    return { ok: false, error: 'Invalid arenaLevel' };
  }
  if (!isValidBotLevel(body.botLevel)) {
    return { ok: false, error: 'Invalid botLevel' };
  }
  if (!isValidRunRank(body.rank)) {
    return { ok: false, error: 'Invalid rank' };
  }
  if (typeof body.victory !== 'boolean') {
    return { ok: false, error: 'Invalid victory flag' };
  }
  if (
    typeof body.score !== 'number' ||
    !Number.isFinite(body.score) ||
    body.score < 0 ||
    body.score > SCORE_CEILINGS[body.tier]
  ) {
    return { ok: false, error: 'Invalid score' };
  }

  return {
    ok: true,
    data: {
      text: body.text.trim(),
      day: body.day,
      score: Math.round(body.score),
      tier: body.tier,
      arenaLevel: body.arenaLevel,
      botLevel: body.botLevel,
      rank: body.rank,
      victory: body.victory,
    },
  };
}
