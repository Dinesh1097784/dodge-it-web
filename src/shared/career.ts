import {
  ARENA_LEVEL_KEYS,
  THEME_KEYS,
} from './constants.js';
import type {
  ArenaLevel,
  BotLevel,
  CareerBreakdown,
  CareerSlotEntry,
  CareerSlots,
  ThemeKey,
  Tier,
} from './types.js';

export interface CareerRunInput {
  theme: ThemeKey;
  arenaLevel: ArenaLevel;
  finalScore: number;
  tier?: Tier;
  botLevel?: BotLevel;
  victory?: boolean;
}

export function createEmptyCareerSlots(): CareerSlots {
  const slots = {} as CareerSlots;
  for (const theme of THEME_KEYS) {
    slots[theme] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  }
  return slots;
}

export function normalizeCareerSlots(raw: unknown): CareerSlots {
  const out = createEmptyCareerSlots();
  if (!raw || typeof raw !== 'object') return out;
  const record = raw as Record<string, unknown>;
  for (const theme of THEME_KEYS) {
    const themeRaw = record[theme];
    if (!themeRaw || typeof themeRaw !== 'object') continue;
    const themeRecord = themeRaw as Record<string, unknown>;
    for (const lvl of ARENA_LEVEL_KEYS) {
      const val = Number(themeRecord[String(lvl)]);
      out[theme][lvl] = Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    }
  }
  return out;
}

/**
 * Computes the Career slot score for a single solo run on `(theme, arenaLevel)`.
 *
 * Each of the 25 `(theme, arenaLevel)` slots (5 bosses/themes × 5 arena levels)
 * stores the exact highest `finalScore` from the end-of-run score card across
 * any game difficulty, any bot difficulty, and any finished run (victory or defeat).
 */
export function computeSlotCareerValue(input: CareerRunInput): number {
  if (!(THEME_KEYS as readonly string[]).includes(input.theme)) {
    throw new Error(`Invalid theme for career calculation: ${String(input.theme)}`);
  }
  if (!(ARENA_LEVEL_KEYS as readonly number[]).includes(input.arenaLevel)) {
    throw new Error(`Invalid arenaLevel for career calculation: ${String(input.arenaLevel)}`);
  }
  return Number.isFinite(input.finalScore) ? Math.max(0, Math.round(input.finalScore)) : 0;
}

export function computeCareerTotal(slots: CareerSlots): number {
  let total = 0;
  for (const theme of THEME_KEYS) {
    const byLevel = slots[theme];
    if (!byLevel) continue;
    for (const lvl of ARENA_LEVEL_KEYS) {
      total += byLevel[lvl] || 0;
    }
  }
  return total;
}

/**
 * Updates Career Score NON-ADDITIVELY across all 25 `(theme, arenaLevel)` slots.
 *
 * Each `(theme, arenaLevel)` holds only its single highest `finalScore` (`Math.max`),
 * so clearing or playing the same boss + level across multiple difficulties never adds
 * them together. Total Career Score is the sum of all 25 slots.
 */
export function updateCareerState(
  prevSlots: CareerSlots | null | undefined,
  input: CareerRunInput,
): {
  careerSlots: CareerSlots;
  careerScore: number;
  slotScore: number;
  improved: boolean;
} {
  const next = normalizeCareerSlots(prevSlots);
  const slotScore = computeSlotCareerValue(input);
  const prevSlot = next[input.theme][input.arenaLevel];
  const updatedSlot = Math.max(prevSlot, slotScore);
  next[input.theme][input.arenaLevel] = updatedSlot;

  return {
    careerSlots: next,
    careerScore: computeCareerTotal(next),
    slotScore,
    improved: updatedSlot > prevSlot,
  };
}

export function buildCareerBreakdown(slots: CareerSlots): CareerBreakdown {
  const normalized = normalizeCareerSlots(slots);
  const entries: CareerSlotEntry[] = [];
  for (const theme of THEME_KEYS) {
    for (const level of ARENA_LEVEL_KEYS) {
      entries.push({
        theme,
        level,
        points: normalized[theme][level],
      });
    }
  }
  return {
    careerScore: computeCareerTotal(normalized),
    slots: entries,
    byTheme: normalized,
  };
}
