import { describe, expect, it } from 'vitest';
import {
  buildCareerBreakdown,
  computeCareerTotal,
  computeSlotCareerValue,
  createEmptyCareerSlots,
  normalizeCareerSlots,
  updateCareerState,
} from '@shared/career';
import {
  ARENA_LEVEL_KEYS,
  BOT_LEVEL_KEYS,
  THEME_KEYS,
  TIER_KEYS,
} from '@shared/constants';
import type { ArenaLevel, ThemeKey } from '@shared/types';

describe('Non-additive 25-slot (theme, arenaLevel) Career Score Calculator (src/shared/career.ts)', () => {
  it('initializes all 25 (5 themes x 5 arena levels) slots to 0', () => {
    const empty = createEmptyCareerSlots();
    expect(Object.keys(empty)).toEqual([...THEME_KEYS]);
    for (const theme of THEME_KEYS) {
      expect(empty[theme]).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    }
    expect(computeCareerTotal(empty)).toBe(0);
    const breakdown = buildCareerBreakdown(empty);
    expect(breakdown.slots).toHaveLength(25);
    expect(breakdown.careerScore).toBe(0);
  });

  it('normalizes malformed, negative, NaN, or float slot inputs safely', () => {
    const normNull = normalizeCareerSlots(null);
    expect(computeCareerTotal(normNull)).toBe(0);

    const normMixed = normalizeCareerSlots({
      slate: { 1: '2450.9', 2: -50, 3: Number.NaN, 4: Number.POSITIVE_INFINITY, 5: 3400 },
      forest: { 2: 5120 },
      unknownTheme: { 1: 9999 },
    });

    expect(normMixed.slate).toEqual({ 1: 2450, 2: 0, 3: 0, 4: 0, 5: 3400 });
    expect(normMixed.forest).toEqual({ 1: 0, 2: 5120, 3: 0, 4: 0, 5: 0 });
    expect(normMixed.sunset).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    expect(computeCareerTotal(normMixed)).toBe(2450 + 3400 + 5120);
  });

  it('stores exact finalScore (victory or defeat) using Math.max per (theme, arenaLevel)', () => {
    for (const theme of THEME_KEYS) {
      for (const level of ARENA_LEVEL_KEYS) {
        const defeatRun = updateCareerState(createEmptyCareerSlots(), {
          theme,
          arenaLevel: level,
          tier: 'easy',
          botLevel: 'easy',
          finalScore: 1842,
          victory: false,
        });
        expect(defeatRun.slotScore).toBe(1842);
        expect(defeatRun.careerSlots[theme][level]).toBe(1842);
        expect(defeatRun.careerScore).toBe(1842);
        expect(defeatRun.improved).toBe(true);

        const victoryRun = updateCareerState(defeatRun.careerSlots, {
          theme,
          arenaLevel: level,
          tier: 'hard',
          botLevel: 'hard',
          finalScore: 7350,
          victory: true,
        });
        expect(victoryRun.slotScore).toBe(7350);
        expect(victoryRun.careerSlots[theme][level]).toBe(7350);
        expect(victoryRun.careerScore).toBe(7350);
        expect(victoryRun.improved).toBe(true);
      }
    }
  });

  it('NON-ADDITIVE INVARIANT: clearing the same (theme, arenaLevel) on multiple difficulties never adds scores together', () => {
    for (const theme of THEME_KEYS) {
      for (const level of ARENA_LEVEL_KEYS) {
        let slots = createEmptyCareerSlots();
        slots = updateCareerState(slots, {
          theme,
          arenaLevel: level,
          tier: 'easy',
          botLevel: 'easy',
          finalScore: 2500,
          victory: true,
        }).careerSlots;

        slots = updateCareerState(slots, {
          theme,
          arenaLevel: level,
          tier: 'medium',
          botLevel: 'medium',
          finalScore: 4100,
          victory: true,
        }).careerSlots;

        const stepped = updateCareerState(slots, {
          theme,
          arenaLevel: level,
          tier: 'hard',
          botLevel: 'hard',
          finalScore: 6890,
          victory: true,
        });

        const direct = updateCareerState(createEmptyCareerSlots(), {
          theme,
          arenaLevel: level,
          tier: 'hard',
          botLevel: 'hard',
          finalScore: 6890,
          victory: true,
        });

        expect(stepped.careerSlots[theme][level]).toBe(6890);
        expect(stepped.careerScore).toBe(6890);
        expect(stepped.careerScore).toBe(direct.careerScore);
      }
    }
  });

  it('never overwrites a higher slot finalScore with a lower or equal score', () => {
    const first = updateCareerState(createEmptyCareerSlots(), {
      theme: 'sunset',
      arenaLevel: 3,
      tier: 'medium',
      botLevel: 'hard',
      finalScore: 6200,
      victory: true,
    });

    const lower = updateCareerState(first.careerSlots, {
      theme: 'sunset',
      arenaLevel: 3,
      tier: 'hard',
      botLevel: 'hard',
      finalScore: 4900,
      victory: true,
    });
    expect(lower.improved).toBe(false);
    expect(lower.careerSlots.sunset[3]).toBe(6200);
    expect(lower.careerScore).toBe(6200);

    const equal = updateCareerState(first.careerSlots, {
      theme: 'sunset',
      arenaLevel: 3,
      tier: 'easy',
      botLevel: 'easy',
      finalScore: 6200,
      victory: false,
    });
    expect(equal.improved).toBe(false);
    expect(equal.careerSlots.sunset[3]).toBe(6200);
    expect(equal.careerScore).toBe(6200);
  });

  it('sums all 25 independent (theme, arenaLevel) slots into total careerScore', () => {
    let slots = createEmptyCareerSlots();
    let expectedSum = 0;

    THEME_KEYS.forEach((theme, tIdx) => {
      ARENA_LEVEL_KEYS.forEach((arenaLevel, lIdx) => {
        const finalScore = 1000 + tIdx * 500 + lIdx * 350;
        expectedSum += finalScore;
        const res = updateCareerState(slots, {
          theme,
          arenaLevel,
          tier: TIER_KEYS[lIdx % TIER_KEYS.length],
          botLevel: BOT_LEVEL_KEYS[tIdx % BOT_LEVEL_KEYS.length],
          finalScore,
          victory: lIdx % 2 === 0,
        });
        slots = res.careerSlots;
      });
    });

    expect(computeCareerTotal(slots)).toBe(expectedSum);
    const breakdown = buildCareerBreakdown(slots);
    expect(breakdown.careerScore).toBe(expectedSum);
    expect(breakdown.slots).toHaveLength(25);
  });

  it('rejects invalid theme or arenaLevel', () => {
    expect(() =>
      computeSlotCareerValue({
        theme: 'volcano' as ThemeKey,
        arenaLevel: 1,
        finalScore: 1000,
      }),
    ).toThrow();

    expect(() =>
      computeSlotCareerValue({
        theme: 'slate',
        arenaLevel: 6 as ArenaLevel,
        finalScore: 1000,
      }),
    ).toThrow();
  });
});
