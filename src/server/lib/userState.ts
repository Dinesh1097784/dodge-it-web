import {
  computeCareerTotal,
  createEmptyCareerSlots,
  normalizeCareerSlots,
} from '@shared/career.js';
import { TIER_KEYS } from '@shared/constants.js';
import type {
  ArenaLevel,
  ArenaProgress,
  BestByTier,
  CareerSlots,
  RunRank,
  Tier,
} from '@shared/types.js';
import { isValidRunRank } from './validate.js';

export const RANK_ORDER: Record<RunRank, number> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
  'S+': 5,
};

export interface DailySubmitsCounter {
  day: number;
  count: number;
}

export interface StoredUserState {
  streak: number;
  lastDay: number;
  bestByTier: BestByTier;
  bestRank: RunRank | '-';
  careerSlots: CareerSlots;
  careerScore: number;
  runs: number;
  arenaProgress: ArenaProgress;
  dailySubmits: DailySubmitsCounter;
}

export function createDefaultArenaProgress(): ArenaProgress {
  return { easy: 1, medium: 1, hard: 1 };
}

export function createDefaultBestByTier(): BestByTier {
  return { easy: 0, medium: 0, hard: 0 };
}

export function createDefaultUserState(): StoredUserState {
  return {
    streak: 0,
    lastDay: 0,
    bestByTier: createDefaultBestByTier(),
    bestRank: '-',
    careerSlots: createEmptyCareerSlots(),
    careerScore: 0,
    runs: 0,
    arenaProgress: createDefaultArenaProgress(),
    dailySubmits: { day: 0, count: 0 },
  };
}

function safeJsonParse(raw: string | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function normalizeArenaProgress(raw: unknown): ArenaProgress {
  const out = createDefaultArenaProgress();
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, unknown>;
  for (const tier of TIER_KEYS) {
    const val = Number(rec[tier]);
    if (Number.isFinite(val)) {
      const clamped = Math.max(1, Math.min(5, Math.floor(val)));
      out[tier] = clamped as ArenaLevel;
    }
  }
  return out;
}

export function normalizeBestByTier(raw: unknown): BestByTier {
  const out = createDefaultBestByTier();
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, unknown>;
  for (const tier of TIER_KEYS) {
    const val = Number(rec[tier]);
    out[tier] = Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  }
  return out;
}

export function normalizeDailySubmits(raw: unknown): DailySubmitsCounter {
  if (!raw || typeof raw !== 'object') return { day: 0, count: 0 };
  const rec = raw as Record<string, unknown>;
  const day = Number(rec.day);
  const count = Number(rec.count);
  return {
    day: Number.isFinite(day) && day > 0 ? Math.floor(day) : 0,
    count: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
  };
}

export function parseUserHash(hash: Record<string, string> | undefined | null): StoredUserState {
  if (!hash || Object.keys(hash).length === 0) {
    return createDefaultUserState();
  }

  const streakRaw = Number(hash.streak);
  const lastDayRaw = Number(hash.lastDay);
  const runsRaw = Number(hash.runs);
  const bestRankRaw = hash.bestRank;

  const careerSlots = normalizeCareerSlots(safeJsonParse(hash.careerSlots));
  const computedCareerSum = computeCareerTotal(careerSlots);

  return {
    streak: Number.isFinite(streakRaw) && streakRaw > 0 ? Math.floor(streakRaw) : 0,
    lastDay: Number.isFinite(lastDayRaw) && lastDayRaw > 0 ? Math.floor(lastDayRaw) : 0,
    bestByTier: normalizeBestByTier(safeJsonParse(hash.bestByTier)),
    bestRank: isValidRunRank(bestRankRaw) ? bestRankRaw : '-',
    careerSlots,
    careerScore: computedCareerSum,
    runs: Number.isFinite(runsRaw) && runsRaw > 0 ? Math.floor(runsRaw) : 0,
    arenaProgress: normalizeArenaProgress(safeJsonParse(hash.arenaProgress)),
    dailySubmits: normalizeDailySubmits(safeJsonParse(hash.dailySubmits)),
  };
}

export function serializeUserHash(state: StoredUserState): Record<string, string> {
  return {
    streak: String(state.streak),
    lastDay: String(state.lastDay),
    bestByTier: JSON.stringify(state.bestByTier),
    bestRank: state.bestRank,
    careerSlots: JSON.stringify(state.careerSlots),
    careerScore: String(state.careerScore),
    runs: String(state.runs),
    arenaProgress: JSON.stringify(state.arenaProgress),
    dailySubmits: JSON.stringify(state.dailySubmits),
  };
}

export function computeNextStreak(
  prevStreak: number,
  prevLastDay: number,
  currentUtcDayIndex: number,
): { streak: number; lastDay: number } {
  if (prevLastDay === currentUtcDayIndex) {
    return { streak: Math.max(1, prevStreak), lastDay: currentUtcDayIndex };
  }
  if (prevLastDay === currentUtcDayIndex - 1) {
    return { streak: Math.max(0, prevStreak) + 1, lastDay: currentUtcDayIndex };
  }
  return { streak: 1, lastDay: currentUtcDayIndex };
}

export function computeNextStreakWithFreeze(
  prevStreak: number,
  prevLastDay: number,
  currentUtcDayIndex: number,
  streakFreezes: number,
): { streak: number; lastDay: number; freezeUsed: boolean } {
  if (prevLastDay === currentUtcDayIndex) {
    return {
      streak: Math.max(1, prevStreak),
      lastDay: currentUtcDayIndex,
      freezeUsed: false,
    };
  }
  if (prevLastDay === currentUtcDayIndex - 1) {
    return {
      streak: Math.max(0, prevStreak) + 1,
      lastDay: currentUtcDayIndex,
      freezeUsed: false,
    };
  }
  if (prevStreak > 0 && streakFreezes > 0 && prevLastDay === currentUtcDayIndex - 2) {
    return {
      streak: prevStreak + 1,
      lastDay: currentUtcDayIndex,
      freezeUsed: true,
    };
  }
  return { streak: 1, lastDay: currentUtcDayIndex, freezeUsed: false };
}

export function getActiveStreak(
  storedStreak: number,
  storedLastDay: number,
  currentUtcDayIndex: number,
): number {
  if (storedLastDay >= currentUtcDayIndex - 1 && storedStreak > 0) {
    return storedStreak;
  }
  return 0;
}

export function getDailySubmitCountForDay(
  submits: DailySubmitsCounter,
  day: number,
): number {
  return submits.day === day ? submits.count : 0;
}

export function pickHigherRank(
  current: RunRank | '-',
  incoming: RunRank,
): RunRank {
  if (current === '-') return incoming;
  return RANK_ORDER[incoming] > RANK_ORDER[current] ? incoming : current;
}

export function advanceArenaProgress(
  current: ArenaProgress,
  tier: Tier,
  clearedLevel: ArenaLevel,
  victory: boolean,
): ArenaProgress {
  if (!victory) return { ...current };
  const unlocked = current[tier] ?? 1;
  const nextLevel = Math.max(unlocked, Math.min(5, clearedLevel + 1)) as ArenaLevel;
  return {
    ...current,
    [tier]: nextLevel,
  };
}
