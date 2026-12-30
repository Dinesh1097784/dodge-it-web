import { describe, expect, it } from 'vitest';
import {
  buildDailyBountiesProgress,
  computeLevelInfo,
  generateDailyBounties,
  getMasteryInfo,
  getRotatingTrialOffer,
  getStreakMultiplier,
  getWorldDropEvent,
  MASTERY_THRESHOLDS,
  pickSoCloseHighlight,
  rollSupplyCrate,
  STREAK_FREEZE_COST,
  TRIAL_CYCLE_MS,
  WORLD_DROP_CYCLE_MS,
} from '../src/shared/progression.js';
import { StandaloneRedisStore } from '../src/server/lib/store.js';
import { createApp } from '../src/server/index.js';
import { computeNextStreakWithFreeze } from '../src/server/lib/userState.js';
import {
  loadProgressionState,
  saveProgressionState,
  settleBrawlMatchProgression,
  settleSoloRunProgression,
} from '../src/server/routes/progression.js';
import { getServerDayInfo } from '../src/server/lib/time.js';

function createTestEnv(initialUser = 'Alice', startNowMs = Date.UTC(2026, 11, 27, 12, 0, 0)) {
  const redis = new StandaloneRedisStore(null);
  let nowMs = startNowMs;
  let user: string | null = initialUser;
  const app = createApp({
    redis,
    now: () => nowMs,
    auth: {
      getCurrentUsername: async () => user,
    },
  });
  return {
    redis,
    app,
    getNow: () => nowMs,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    setUser: (u: string | null) => {
      user = u;
    },
  };
}

describe('Unified Economy & 12 Retention / Progression Hooks', () => {
  it('computes deterministic 5-min World Drop events with wall-clock boundaries', () => {
    const t0 = Date.UTC(2026, 11, 27, 12, 0, 0);
    const e1 = getWorldDropEvent(t0);
    const e2 = getWorldDropEvent(t0 + 120_000);
    const eNext = getWorldDropEvent(t0 + WORLD_DROP_CYCLE_MS + 1000);

    expect(e1.epoch).toBe(e2.epoch);
    expect(e1.id).toBe(e2.id);
    expect(e1.secondsRemaining).toBe(300);
    expect(e2.secondsRemaining).toBe(180);
    expect(eNext.epoch).toBe(e1.epoch + 1);
  });

  it('scales XP level curve and streak multiplier (1.0x to 1.5x cap)', () => {
    expect(computeLevelInfo(0)).toEqual({
      level: 1,
      currentLevelXp: 0,
      nextLevelXp: 100,
      levelProgressPct: 0,
    });
    const lvl2 = computeLevelInfo(130);
    expect(lvl2.level).toBe(2);
    expect(lvl2.currentLevelXp).toBe(30);
    expect(lvl2.nextLevelXp).toBe(160);

    expect(getStreakMultiplier(0)).toBe(1.0);
    expect(getStreakMultiplier(1)).toBe(1.0);
    expect(getStreakMultiplier(2)).toBe(1.1);
    expect(getStreakMultiplier(6)).toBe(1.5);
    expect(getStreakMultiplier(20)).toBe(1.5);
  });

  it('handles Streak Freeze saving a single missed day (day - 2) only once', () => {
    const saved = computeNextStreakWithFreeze(4, 100, 102, 1);
    expect(saved).toEqual({ streak: 5, lastDay: 102, freezeUsed: true });

    const noFreeze = computeNextStreakWithFreeze(4, 100, 102, 0);
    expect(noFreeze).toEqual({ streak: 1, lastDay: 102, freezeUsed: false });

    const tooLate = computeNextStreakWithFreeze(4, 99, 102, 1);
    expect(tooLate).toEqual({ streak: 1, lastDay: 102, freezeUsed: false });
  });

  it('enforces Mastery tier thresholds (Bronze -> Silver -> Gold -> Obsidian)', () => {
    expect(getMasteryInfo(0).tier).toBe('none');
    expect(getMasteryInfo(MASTERY_THRESHOLDS.bronze).tier).toBe('bronze');
    expect(getMasteryInfo(MASTERY_THRESHOLDS.silver).tier).toBe('silver');
    expect(getMasteryInfo(MASTERY_THRESHOLDS.gold).tier).toBe('gold');
    expect(getMasteryInfo(MASTERY_THRESHOLDS.obsidian).tier).toBe('obsidian');
    expect(getMasteryInfo(MASTERY_THRESHOLDS.obsidian).nextThreshold).toBeNull();
  });

  it('rolls Supply Crates cleanly across Secret/Epic/Rare/Common tiers with zero cosmetic drops', () => {
    const secret = rollSupplyCrate(() => 0.01, [], false, false, false, 'sunset');
    expect(secret.tier).toBe('secret');
    expect(secret.spDelta).toBeGreaterThanOrEqual(3);
    expect(secret.materialDrop?.theme).toBe('sunset');
    expect(secret.materialDrop?.grade).toBe('refined');
    expect((secret as unknown as Record<string, unknown>).cosmeticId).toBeUndefined();
    expect((secret as unknown as Record<string, unknown>).cosmeticName).toBeUndefined();

    const common = rollSupplyCrate(() => 0.99, [], true, false, false, 'forest');
    expect(common.tier).toBe('common');
    expect(common.coinsDelta).toBe(40);
    expect(common.materialDrop?.theme).toBe('forest');
    expect(common.materialDrop?.grade).toBe('scrap');
    expect((common as unknown as Record<string, unknown>).cosmeticId).toBeUndefined();
    expect((common as unknown as Record<string, unknown>).cosmeticName).toBeUndefined();

    // Sweep 60 deterministic rolls across all tiers and boost modes
    const seenTiers = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const seedVal = (i + 0.5) / 60;
      const roll = rollSupplyCrate(() => seedVal, [], false, i % 2 === 0, true);
      seenTiers.add(roll.tier);
      expect((roll as unknown as Record<string, unknown>).cosmeticId).toBeUndefined();
      expect((roll as unknown as Record<string, unknown>).cosmeticName).toBeUndefined();
      expect(roll.materialDrop).toBeDefined();
      expect(roll.materialDrop!.amount).toBeGreaterThan(0);
      if (roll.tier === 'epic' || roll.tier === 'secret') {
        expect(roll.materialDrop!.grade).toBe('refined');
      } else {
        expect(roll.materialDrop!.grade).toBe('scrap');
      }
    }
    expect(seenTiers).toEqual(new Set(['common', 'rare', 'epic', 'secret']));
  });

  it('accrues SP, Coins, XP, Mastery, Passport, and Secret Achievements idempotently', async () => {
    const env = createTestEnv('Alice');
    const reward1 = await settleBrawlMatchProgression(
      { redis: env.redis, now: env.getNow },
      'Alice',
      {
        matchId: 'brawl_test_1',
        mode: 'solos',
        theme: 'forest',
        placement: 1,
        totalPlayers: 8,
        ko: 3,
        survivedSec: 95,
        score: 480,
        isWinner: true,
        bountyKos: 1,
        skillStats: { hulk_leap: 3 },
        weaponStats: { rocket_launcher: 4 },
        edgeClutches: 2,
        noShieldLost: true,
        secretTriggers: ['sky_dunk', 'uno_reverse'],
      },
      env.getNow(),
      () => 0.02, // guarantee Secret crate
    );
    expect(reward1).not.toBeNull();
    expect(reward1!.spDelta).toBeGreaterThan(5);
    expect(reward1!.coinsDelta).toBeGreaterThan(100);
    expect(reward1!.xpDelta).toBeGreaterThan(100);
    expect(reward1!.crate?.tier).toBe('secret');
    expect(reward1!.newlyUnlockedSecrets.map((s) => s.id)).toEqual(
      expect.arrayContaining(['sky_dunk', 'uno_reverse', 'edge_clutch', 'untouchable', 'bounty_hunter']),
    );
    expect(reward1!.snapshot.mastery.rocket_launcher.tier).toBe('bronze');
    expect(reward1!.snapshot.passport.find((p) => p.theme === 'forest')?.stamped).toBe(true);

    // Calling again for same matchId MUST NOT double-award!
    const dup = await settleBrawlMatchProgression(
      { redis: env.redis, now: env.getNow },
      'Alice',
      {
        matchId: 'brawl_test_1',
        mode: 'solos',
        theme: 'forest',
        placement: 1,
        totalPlayers: 8,
        ko: 3,
        survivedSec: 95,
        score: 480,
        isWinner: true,
      },
      env.getNow(),
    );
    expect(dup).toBeNull();
  });

  it('validates Daily Bounties, Daily Vault claim (no double-claim), and UTC day rollover', async () => {
    const env = createTestEnv('Bob');
    const dayIdx = getServerDayInfo(env.getNow()).utcDayIndex;
    const defs = generateDailyBounties(dayIdx);
    expect(defs).toHaveLength(3);

    // Cannot claim before completing all 3
    const earlyRes = await env.app.request('/api/progression/claim-vault', { method: 'POST' });
    expect(earlyRes.status).toBe(400);

    // Mark all 3 completed
    const st = await loadProgressionState(env.redis, 'Bob', dayIdx);
    for (const d of defs) st.bountyProgress[d.id] = d.target;
    await saveProgressionState(env.redis, 'Bob', st);

    const claimRes = await env.app.request('/api/progression/claim-vault', { method: 'POST' });
    expect(claimRes.status).toBe(200);
    const claimJson = (await claimRes.json()) as { ok: boolean; snapshot: { vaultClaimed: boolean; coins: number } };
    expect(claimJson.ok).toBe(true);
    expect(claimJson.snapshot.vaultClaimed).toBe(true);
    expect(claimJson.snapshot.coins).toBeGreaterThanOrEqual(120);

    // Double claim rejected
    const claimAgain = await env.app.request('/api/progression/claim-vault', { method: 'POST' });
    expect(claimAgain.status).toBe(400);

    // Advance 1 day -> bounties reset cleanly
    env.setNow(env.getNow() + 86_400_000);
    const nextRes = await env.app.request('/api/progression');
    const nextJson = (await nextRes.json()) as { progression: { vaultClaimed: boolean; bounties: Array<{ progress: number }> } };
    expect(nextJson.progression.vaultClaimed).toBe(false);
    expect(nextJson.progression.bounties.every((b) => b.progress === 0)).toBe(true);
  });

  it('validates Coin purchases, max 1 Streak Freeze, and 1-Match Free Trial consumption', async () => {
    const env = createTestEnv('Cara');
    const dayIdx = getServerDayInfo(env.getNow()).utcDayIndex;

    // Insufficient funds rejected
    const failBuy = await env.app.request('/api/progression/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'crown_gold' }),
    });
    expect(failBuy.status).toBe(400);

    // Seed coins
    const st = await loadProgressionState(env.redis, 'Cara', dayIdx);
    st.coins = 500;
    await saveProgressionState(env.redis, 'Cara', st);

    // Buy Streak Freeze
    const freezeRes = await env.app.request('/api/progression/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'streak_freeze' }),
    });
    expect(freezeRes.status).toBe(200);
    const freezeJson = (await freezeRes.json()) as { snapshot: { streakFreezes: number; coins: number } };
    expect(freezeJson.snapshot.streakFreezes).toBe(1);
    expect(freezeJson.snapshot.coins).toBe(500 - STREAK_FREEZE_COST);

    // Second Streak Freeze rejected
    const freezeDup = await env.app.request('/api/progression/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'streak_freeze' }),
    });
    expect(freezeDup.status).toBe(400);

    // Activate 1-Match Free Trial
    const expectedOffer = getRotatingTrialOffer(env.getNow(), []);
    expect(expectedOffer).not.toBeNull();
    const trialRes = await env.app.request('/api/progression/trial', { method: 'POST' });
    expect(trialRes.status).toBe(200);
    const trialJson = (await trialRes.json()) as { snapshot: { activeTrialCosmeticId: string | null } };
    expect(trialJson.snapshot.activeTrialCosmeticId).toBe(expectedOffer!.id);

    // Completing 1 match clears the active trial
    const afterMatch = await settleBrawlMatchProgression(
      { redis: env.redis, now: env.getNow },
      'Cara',
      {
        matchId: 'trial_match_1',
        theme: 'slate',
        placement: 4,
        totalPlayers: 8,
        ko: 0,
        survivedSec: 40,
        score: 120,
        isWinner: false,
      },
      env.getNow(),
      () => 0.99,
    );
    expect(afterMatch?.snapshot.activeTrialCosmeticId).toBeNull();

    // Re-activating same epoch fails
    const trialDup = await env.app.request('/api/progression/trial', { method: 'POST' });
    expect(trialDup.status).toBe(400);

    // Next 15-min rotation allows trial again
    env.setNow(env.getNow() + TRIAL_CYCLE_MS + 1000);
    const trialNext = await env.app.request('/api/progression/trial', { method: 'POST' });
    expect(trialNext.status).toBe(200);
  });

  it('picks the highest-priority "So Close!" progress highlight', () => {
    const hi = pickSoCloseHighlight({
      level: 3,
      currentLevelXp: 190,
      nextLevelXp: 220,
      bounties: buildDailyBountiesProgress(10, {}),
      vaultClaimed: false,
      winStreak: 2,
      mastery: {},
      passport: [],
    });
    expect(hi).not.toBeNull();
    expect(hi?.label).toBe('Level 4');
    expect(hi?.pct).toBe(86);
  });

  it('uses "Daily" instead of "Solo" in daily bounty wording', () => {
    let sawGrazeDaily = false;
    for (let d = 20000; d < 20060; d++) {
      const defs = generateDailyBounties(d);
      for (const b of defs) {
        expect(b.title).not.toMatch(/\bSolo\b/i);
        if (b.metric === 'grazes') {
          expect(b.title).toBe('Score 5 grazes in Daily');
          sawGrazeDaily = true;
        }
      }
    }
    expect(sawGrazeDaily).toBe(true);
  });

  it('tracks Multiplayer Brawl bounties on Sunset, supports individual claim-bounty, and auto-collects unclaimed bounties on vault claim', async () => {
    // Find a UTC day where Sunset theme bounty is featured
    const baseDay = getServerDayInfo(Date.UTC(2026, 11, 28, 12, 0, 0)).utcDayIndex;
    let sunsetDay = -1;
    for (let d = baseDay; d < baseDay + 120; d++) {
      const defs = generateDailyBounties(d);
      if (defs.some((b) => b.metric === 'theme_run' && b.theme === 'sunset')) {
        sunsetDay = d;
        break;
      }
    }
    expect(sunsetDay).toBeGreaterThan(0);

    const startMs = sunsetDay * 86_400_000 + 12 * 3_600_000;
    const env = createTestEnv('Dan', startMs);
    const defs = generateDailyBounties(sunsetDay);
    const themeDef = defs.find((b) => b.metric === 'theme_run' && b.theme === 'sunset')!;
    const poolADef = defs[0];
    const poolBDef = defs[1];

    // Before completion, claiming fails with 400
    const earlyClaim = await env.app.request('/api/progression/claim-bounty', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bountyId: themeDef.id }),
    });
    expect(earlyClaim.status).toBe(400);

    // Finish a Multiplayer Brawl match on Sunset via POST /api/progression/brawl-reward (includes grazes)
    const brawlRes = await env.app.request('/api/progression/brawl-reward', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        matchId: 'brawl_sunset_test_1',
        mode: 'solos',
        theme: 'sunset',
        placement: 1,
        totalPlayers: 8,
        ko: 5,
        survivedSec: 75,
        grazes: 6,
        score: 520,
        isWinner: true,
      }),
    });
    expect(brawlRes.status).toBe(200);
    const brawlJson = (await brawlRes.json()) as {
      ok: boolean;
      reward: {
        snapshot: {
          coins: number;
          skillPoints: number;
          bounties: Array<{ id: string; progress: number; completed: boolean; claimed: boolean }>;
        };
      };
    };
    expect(brawlJson.ok).toBe(true);
    const bTheme = brawlJson.reward.snapshot.bounties.find((b) => b.id === themeDef.id)!;
    const bA = brawlJson.reward.snapshot.bounties.find((b) => b.id === poolADef.id)!;
    const bB = brawlJson.reward.snapshot.bounties.find((b) => b.id === poolBDef.id)!;
    expect(bTheme.completed).toBe(true);
    expect(bTheme.claimed).toBe(false);
    expect(bA.completed).toBe(true);
    expect(bA.claimed).toBe(false);
    expect(bB.completed).toBe(true);
    expect(bB.claimed).toBe(false);

    const coinsBeforeClaim = brawlJson.reward.snapshot.coins;
    const spBeforeClaim = brawlJson.reward.snapshot.skillPoints;

    // Collect the Sunset bounty explicitly
    const collectRes = await env.app.request('/api/progression/claim-bounty', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bountyId: themeDef.id }),
    });
    expect(collectRes.status).toBe(200);
    const collectJson = (await collectRes.json()) as {
      ok: boolean;
      spDelta: number;
      coinsDelta: number;
      snapshot: {
        coins: number;
        skillPoints: number;
        vaultReady: boolean;
        bounties: Array<{ id: string; claimed: boolean }>;
      };
    };
    expect(collectJson.spDelta).toBe(themeDef.spReward);
    expect(collectJson.coinsDelta).toBe(themeDef.coinReward);
    expect(collectJson.snapshot.coins).toBe(coinsBeforeClaim + themeDef.coinReward);
    expect(collectJson.snapshot.skillPoints).toBe(spBeforeClaim + themeDef.spReward);
    expect(collectJson.snapshot.bounties.find((b) => b.id === themeDef.id)?.claimed).toBe(true);
    expect(collectJson.snapshot.vaultReady).toBe(true);

    // Double claim rejected
    const dupClaim = await env.app.request('/api/progression/claim-bounty', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bountyId: themeDef.id }),
    });
    expect(dupClaim.status).toBe(400);

    // Claiming Vault succeeds and auto-collects the remaining 2 unclaimed bounties + Vault bonus
    const vaultRes = await env.app.request('/api/progression/claim-vault', { method: 'POST' });
    expect(vaultRes.status).toBe(200);
    const vaultJson = (await vaultRes.json()) as {
      ok: boolean;
      spDelta: number;
      coinsDelta: number;
      snapshot: {
        vaultClaimed: boolean;
        bounties: Array<{ claimed: boolean }>;
      };
    };
    expect(vaultJson.ok).toBe(true);
    expect(vaultJson.snapshot.vaultClaimed).toBe(true);
    expect(vaultJson.snapshot.bounties.every((b) => b.claimed)).toBe(true);
    expect(vaultJson.spDelta).toBeGreaterThanOrEqual(3 + poolADef.spReward + poolBDef.spReward);
    expect(vaultJson.coinsDelta).toBeGreaterThanOrEqual(120 + poolADef.coinReward + poolBDef.coinReward);
  });

  it('guarantees crates for Brawl wins & Top 3, keeps ownedCosmetics unchanged, credits material drops, and allows buying formerly crateOnly items', async () => {
    const env = createTestEnv('Eve');

    // Placement 1 (win) MUST get a crate even when rng = 0.99
    const winRes = await settleBrawlMatchProgression(
      { redis: env.redis, now: env.getNow },
      'Eve',
      {
        matchId: 'brawl_p1',
        mode: 'solos',
        theme: 'sunset',
        placement: 1,
        totalPlayers: 8,
        ko: 2,
        survivedSec: 60,
        score: 300,
        isWinner: true,
      },
      env.getNow(),
      () => 0.99,
    );
    expect(winRes?.crate).not.toBeNull();
    expect(winRes?.matchId).toBe('brawl_p1');
    expect(winRes?.crate?.materialDrop?.theme).toBe('sunset');
    expect(winRes?.snapshot.ownedCosmetics).toEqual([]);
    expect(winRes?.snapshot.materials.sunset.scrap).toBeGreaterThanOrEqual(3 + (winRes?.crate?.materialDrop?.grade === 'scrap' ? winRes.crate.materialDrop.amount : 0));

    // Placement 2 & 3 (Top 3) MUST get a crate even when rng = 0.99
    for (const p of [2, 3]) {
      const topRes = await settleBrawlMatchProgression(
        { redis: env.redis, now: env.getNow },
        'Eve',
        {
          matchId: `brawl_p${p}`,
          mode: 'solos',
          theme: 'forest',
          placement: p,
          totalPlayers: 8,
          ko: 1,
          survivedSec: 45,
          score: 180,
          isWinner: false,
        },
        env.getNow(),
        () => 0.99,
      );
      expect(topRes?.crate).not.toBeNull();
      expect(topRes?.snapshot.ownedCosmetics).toEqual([]);
    }

    // Placement 4 respects random chance (null at 0.99, non-null at 0.1)
    const p4Miss = await settleBrawlMatchProgression(
      { redis: env.redis, now: env.getNow },
      'Eve',
      {
        matchId: 'brawl_p4_miss',
        mode: 'solos',
        theme: 'slate',
        placement: 4,
        totalPlayers: 8,
        ko: 0,
        survivedSec: 20,
        score: 90,
        isWinner: false,
      },
      env.getNow(),
      () => 0.99,
    );
    expect(p4Miss?.crate).toBeNull();

    const p4Hit = await settleBrawlMatchProgression(
      { redis: env.redis, now: env.getNow },
      'Eve',
      {
        matchId: 'brawl_p4_hit',
        mode: 'solos',
        theme: 'slate',
        placement: 4,
        totalPlayers: 8,
        ko: 0,
        survivedSec: 20,
        score: 90,
        isWinner: false,
      },
      env.getNow(),
      () => 0.1,
    );
    expect(p4Hit?.crate).not.toBeNull();
    expect(p4Hit?.snapshot.ownedCosmetics).toEqual([]);

    // Daily Vault claim also grants material and NEVER unlocks cosmetics
    const dayIdx = getServerDayInfo(env.getNow()).utcDayIndex;
    const defs = generateDailyBounties(dayIdx);
    const st = await loadProgressionState(env.redis, 'Eve', dayIdx);
    for (const d of defs) st.bountyProgress[d.id] = d.target;
    st.coins = 1000;
    await saveProgressionState(env.redis, 'Eve', st);

    const vaultRes = await env.app.request('/api/progression/claim-vault', { method: 'POST' });
    expect(vaultRes.status).toBe(200);
    const vaultJson = (await vaultRes.json()) as {
      crate: { materialDrop?: { theme: string; amount: number } };
      snapshot: { ownedCosmetics: string[] };
    };
    expect(vaultJson.crate.materialDrop).toBeDefined();
    expect(vaultJson.snapshot.ownedCosmetics).toEqual([]);

    // Formerly crateOnly cosmetics are now purchasable with Coins in Armory
    const buyObsidian = await env.app.request('/api/progression/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'crown_obsidian' }),
    });
    expect(buyObsidian.status).toBe(200);
    const buyVoid = await env.app.request('/api/progression/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'stamp_violet' }),
    });
    expect(buyVoid.status).toBe(200);
  });

  it('awards Starter Runs 1/2/3 milestone rewards exactly once and clamps idempotent guest claim', async () => {
    const env = createTestEnv('StarterUser');
    const deps = { redis: env.redis, now: env.getNow };
    const baseTel = {
      matchId: 'starter_m1',
      theme: 'slate' as const,
      survivedSec: 12,
      ko: 0,
      grazes: 1,
      isWinner: false,
      score: 60,
    };

    const r1 = await settleSoloRunProgression(deps, 'StarterUser', { ...baseTel, matchId: 'st_1' }, 1, false, env.getNow(), () => 0.99);
    expect(r1?.starterMilestone).toEqual({
      step: 1,
      total: 3,
      label: 'Starter Run 1/3',
      coins: 60,
      sp: 1,
      crateGranted: false,
    });
    expect(r1?.snapshot.starterRunsCompleted).toBe(1);

    const r2 = await settleSoloRunProgression(deps, 'StarterUser', { ...baseTel, matchId: 'st_2' }, 1, false, env.getNow(), () => 0.99);
    expect(r2?.starterMilestone?.step).toBe(2);
    expect(r2?.starterMilestone?.coins).toBe(90);
    expect(r2?.starterMilestone?.sp).toBe(1);
    expect(r2?.snapshot.starterRunsCompleted).toBe(2);

    const r3 = await settleSoloRunProgression(deps, 'StarterUser', { ...baseTel, matchId: 'st_3' }, 1, false, env.getNow(), () => 0.99);
    expect(r3?.starterMilestone?.step).toBe(3);
    expect(r3?.starterMilestone?.coins).toBe(150);
    expect(r3?.starterMilestone?.sp).toBe(2);
    expect(r3?.starterMilestone?.crateGranted).toBe(true);
    expect(r3?.crate).not.toBeNull();
    expect(r3?.snapshot.ownedCosmetics).toEqual([]);
    expect(r3?.snapshot.starterRunsCompleted).toBe(3);

    // Run 4 must NOT re-trigger starter milestone
    const r4 = await settleSoloRunProgression(deps, 'StarterUser', { ...baseTel, matchId: 'st_4' }, 1, false, env.getNow(), () => 0.99);
    expect(r4?.starterMilestone).toBeNull();

    // Fresh account guest claim: clamps oversized values, applies once, idempotent on retry
    const gEnv = createTestEnv('NewGuestUser');
    const c1 = await gEnv.app.request('/api/progression/claim-guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runs: 99, xp: 99999, coins: 99999, sp: 999 }),
    });
    expect(c1.status).toBe(200);
    const j1 = (await c1.json()) as {
      ok: boolean;
      claimed: boolean;
      xpAdded: number;
      coinsAdded: number;
      spAdded: number;
      snapshot: { xp: number; coins: number; skillPoints: number; starterRunsCompleted: number };
    };
    expect(j1.claimed).toBe(true);
    expect(j1.xpAdded).toBe(400);
    expect(j1.coinsAdded).toBe(350);
    expect(j1.spAdded).toBe(4);
    expect(j1.snapshot.starterRunsCompleted).toBe(3);

    const c2 = await gEnv.app.request('/api/progression/claim-guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runs: 2, xp: 200, coins: 200, sp: 2 }),
    });
    expect(c2.status).toBe(200);
    const j2 = (await c2.json()) as { claimed: boolean; snapshot: { coins: number } };
    expect(j2.claimed).toBe(false);
    expect(j2.snapshot.coins).toBe(j1.snapshot.coins);
  });

  it('never drops a Supply Crate after a Custom room win across RNG seeds', async () => {
    const env = createTestEnv('CustomHost');
    for (let i = 0; i < 12; i++) {
      const reward = await settleBrawlMatchProgression(
        { redis: env.redis, now: env.getNow },
        'CustomHost',
        {
          matchId: `custom_test_${i}`,
          mode: 'custom',
          theme: 'slate',
          placement: 1,
          totalPlayers: 4,
          ko: 3,
          survivedSec: 45,
          score: 1200,
          isWinner: true,
        },
        env.getNow(),
        () => i / 12,
      );
      expect(reward).not.toBeNull();
      expect(reward?.crate).toBeNull();
    }
  });
});
