import { describe, expect, it } from 'vitest';
import {
  ARENA_LEVEL_SPECS,
  BASE_DASH_CD,
  BOT_LEVEL_PROFILES,
  BOT_SCORE_MULTS,
  createPRNG,
  DAILY_BOT_POOL,
  DAILY_THEMES,
  DASH_DURATION,
  GAME_LEVEL_PROFILES,
  GAME_TIER_SCORE_MULTS,
  getDailyInfo,
  getScoreMultiplier,
  GRAZE_EXTRA,
  LAUNCH_DAY_INDEX,
  PLAYER_RADIUS,
  BOT_RADIUS,
  RING_SPECS,
  RUN_DURATION,
  THEME_KEYS,
} from '@shared/constants';

describe('Shared Constants & Deterministic Daily Helpers (1:1 HTML parity)', () => {
  it('matches core physics & timing constants from Dodge __ Diff — Playable Redesign2.html', () => {
    expect(RUN_DURATION).toBe(45.0);
    expect(BASE_DASH_CD).toBe(1.55);
    expect(DASH_DURATION).toBe(0.22);
    expect(PLAYER_RADIUS).toBe(0.48);
    expect(BOT_RADIUS).toBe(0.48);
    expect(GRAZE_EXTRA).toBe(0.88);
    expect(LAUNCH_DAY_INDEX).toBe(Math.floor(Date.UTC(2026, 11, 7) / 86400000));
  });

  it('matches all 5 themes and arena level specs', () => {
    expect(THEME_KEYS).toEqual(['slate', 'forest', 'sunset', 'office', 'city']);
    expect(Object.keys(DAILY_THEMES)).toEqual(['slate', 'forest', 'sunset', 'office', 'city']);

    expect(ARENA_LEVEL_SPECS[1]).toEqual({ level: 1, outerR: 18.8, intervalMult: 1.18, speedMult: 0.92, telMult: 1.08, beamDelta: 0, botAggroMult: 0.88, scoreMult: 1.0 });
    expect(ARENA_LEVEL_SPECS[2]).toEqual({ level: 2, outerR: 16.8, intervalMult: 1.06, speedMult: 0.98, telMult: 1.02, beamDelta: 0, botAggroMult: 0.96, scoreMult: 1.2 });
    expect(ARENA_LEVEL_SPECS[3]).toEqual({ level: 3, outerR: 14.8, intervalMult: 0.95, speedMult: 1.05, telMult: 0.96, beamDelta: 0, botAggroMult: 1.04, scoreMult: 1.4 });
    expect(ARENA_LEVEL_SPECS[4]).toEqual({ level: 4, outerR: 13.0, intervalMult: 0.85, speedMult: 1.12, telMult: 0.90, beamDelta: 1, botAggroMult: 1.12, scoreMult: 1.6 });
    expect(ARENA_LEVEL_SPECS[5]).toEqual({ level: 5, outerR: 11.4, intervalMult: 0.76, speedMult: 1.20, telMult: 0.84, beamDelta: 1, botAggroMult: 1.22, scoreMult: 2.0 });
  });

  it('matches score multipliers and ring specs', () => {
    expect(BOT_SCORE_MULTS).toEqual({ easy: 0.75, medium: 1.0, hard: 1.5 });
    expect(GAME_TIER_SCORE_MULTS).toEqual({ easy: 0.8, medium: 1.0, hard: 1.25 });
    expect(getScoreMultiplier(1, 'medium', 'medium')).toBeCloseTo(1.0);
    expect(getScoreMultiplier(5, 'hard', 'hard')).toBeCloseTo(2.0 * 1.25 * 1.5);
    expect(getScoreMultiplier(2, 'easy', 'easy')).toBeCloseTo(1.2 * 0.8 * 0.75);

    expect(RING_SPECS).toHaveLength(4);
    expect(RING_SPECS[0]).toMatchObject({ id: 0, inner: 0.0, outer: 4.4, label: 'CORE' });
    expect(RING_SPECS[3]).toMatchObject({ id: 3, inner: 10.4, outer: 13.4, dropAt: 18.0, label: 'OUTER RING' });
  });

  it('matches game tier and bot profiles', () => {
    expect(GAME_LEVEL_PROFILES.easy.maxBeams).toBe(1);
    expect(GAME_LEVEL_PROFILES.medium.maxBeams).toBe(2);
    expect(GAME_LEVEL_PROFILES.hard.maxBeams).toBe(3);
    expect(GAME_LEVEL_PROFILES.hard.doubleSlamInLatePhase).toBe(true);

    expect(BOT_LEVEL_PROFILES.easy.maxSimultaneousPushers).toBe(0);
    expect(BOT_LEVEL_PROFILES.medium.maxSimultaneousPushers).toBe(1);
    expect(BOT_LEVEL_PROFILES.hard.maxSimultaneousPushers).toBe(2);
    expect(DAILY_BOT_POOL).toHaveLength(8);
  });

  it('createPRNG is deterministic for a given seed', () => {
    const rngA = createPRNG(123456);
    const rngB = createPRNG(123456);
    const seqA = Array.from({ length: 10 }, () => rngA());
    const seqB = Array.from({ length: 10 }, () => rngB());
    expect(seqA).toEqual(seqB);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('getDailyInfo matches UTC day math from Redesign2.html', () => {
    const ms = Date.UTC(2026, 11, 7, 12, 0, 0);
    const info = getDailyInfo(ms);
    const utcDayIndex = Math.floor(ms / 86400000);
    const expectedDay = Math.max(1, utcDayIndex - LAUNCH_DAY_INDEX);
    const expectedSeed = ((utcDayIndex * 2654435761) >>> 0) || 42;
    const expectedTheme = THEME_KEYS[expectedDay % THEME_KEYS.length];

    expect(info).toEqual({
      utcDayIndex,
      day: expectedDay,
      seed: expectedSeed,
      dailyTheme: expectedTheme,
    });
  });
});
