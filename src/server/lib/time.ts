import { getDailyInfo } from '@shared/constants.js';
import type { ThemeKey } from '@shared/types.js';

export const MS_PER_DAY = 86_400_000;
export const TIE_BREAK_SCALE = 0.001;

export interface ServerDayInfo {
  utcDayIndex: number;
  day: number;
  seed: number;
  dailyTheme: ThemeKey;
}

export function getServerDayInfo(nowMs: number = Date.now()): ServerDayInfo {
  return getDailyInfo(nowMs);
}

/**
 * Returns milliseconds elapsed since 00:00:00.000 UTC of the current day.
 */
export function getMsSinceDayStart(nowMs: number = Date.now()): number {
  return ((nowMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY;
}

/**
 * Encodes an integer daily score with a sub-integer tie-breaker so earlier
 * submissions within the UTC day strictly outrank later submissions with the
 * same integer score:
 *   encoded = finalScore + (1 - msSinceDayStart / 86400000) * 0.001
 *
 * Because 0 < (1 - msSinceDayStart / 86400000) * 0.001 <= 0.001 < 1,
 * Math.floor(encoded) always equals Math.floor(finalScore).
 */
export function encodeDailyScore(
  finalScore: number,
  msSinceDayStart: number,
): number {
  const safeScore = Math.max(0, Math.floor(finalScore));
  const clampedMs = Math.max(0, Math.min(MS_PER_DAY - 1, msSinceDayStart));
  const tieBonus = (1 - clampedMs / MS_PER_DAY) * TIE_BREAK_SCALE;
  return safeScore + tieBonus;
}

export function decodeDisplayScore(encodedScore: number): number {
  if (!Number.isFinite(encodedScore) || encodedScore <= 0) return 0;
  return Math.floor(encodedScore);
}
