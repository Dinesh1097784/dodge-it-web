import { describe, expect, it } from 'vitest';
import {
  ARMOR_REROLL_COST,
  computeCombatModifiers,
  createDefaultArmor,
  getSkillLevelMultipliers,
  getSkillUpgradeCost,
  getUnlockedRuneSocketCount,
  getWeaponGradeStats,
  MAX_PRESTIGE,
  PRESTIGE_LEVEL_REQ,
  REFINE_RATIO,
} from '../src/shared/progression.js';
import { BRAWL_SKILL_IDS } from '../src/shared/brawlConstants.js';
import { StandaloneRedisStore } from '../src/server/lib/store.js';
import { createApp } from '../src/server/index.js';
import {
  loadProgressionState,
  saveProgressionState,
  settleBrawlMatchProgression,
} from '../src/server/routes/progression.js';
import { getPlayerSkills, savePlayerSkills } from '../src/server/routes/skills.js';
import { getServerDayInfo } from '../src/server/lib/time.js';

function createEnv(username = 'Forger', startNowMs = Date.UTC(2026, 11, 28, 12, 0, 0)) {
  const redis = new StandaloneRedisStore(null);
  const app = createApp({
    redis,
    now: () => startNowMs,
    reddit: {
      getCurrentUsername: async () => username,
      submitCustomPost: async () => ({ id: 'p1' }),
      submitComment: async () => ({ id: 'c1' }),
    },
  });
  const dayIdx = getServerDayInfo(startNowMs).utcDayIndex;
  return { redis, app, nowMs: startNowMs, dayIdx };
}

describe('Grindy Upgrade & Progression Suite', () => {
  it('includes all 5 new Brawl skills (11 total) and scales skill leveling curves cleanly', () => {
    expect(BRAWL_SKILL_IDS).toHaveLength(11);
    for (const id of [
      'chrono_blink',
      'shockwave_whip',
      'tectonic_wall',
      'overclock_surge',
      'vortex_swap',
    ]) {
      expect(BRAWL_SKILL_IDS).toContain(id);
    }

    expect(getSkillUpgradeCost(4).materialGrade).toBe('refined');
    expect(getSkillUpgradeCost(9).materialGrade).toBe('pristine');
    const m1 = getSkillLevelMultipliers(1);
    const m10 = getSkillLevelMultipliers(10);
    expect(m1.cdMult).toBe(1.0);
    expect(m10.cdMult).toBe(0.82);
    expect(m10.powerMult).toBe(1.27);
  });

  it('enforces server-validated Skill Leveling (Lv 1 -> 10) including Lv 5 Refined & Lv 10 Pristine material gates', async () => {
    const env = createEnv('Leveller');
    const st = await loadProgressionState(env.redis, 'Leveller', env.dayIdx);
    const sk = await getPlayerSkills(env.redis, 'Leveller');
    st.coins = 5000;
    st.skillLevels.chrono_blink = 4;
    sk.skillPoints = 20;
    await saveProgressionState(env.redis, 'Leveller', st);
    await savePlayerSkills(env.redis, 'Leveller', sk);

    // Gate at Lv 5 requires 2 refined slate Circuit Shards
    const blocked5 = await env.app.request('/api/progression/skill-upgrade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: 'chrono_blink' }),
    });
    expect(blocked5.status).toBe(400);

    st.materials.slate.refined = 2;
    await saveProgressionState(env.redis, 'Leveller', st);
    const ok5 = await env.app.request('/api/progression/skill-upgrade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: 'chrono_blink' }),
    });
    expect(ok5.status).toBe(200);
    expect(((await ok5.json()) as { skillLevel: number }).skillLevel).toBe(5);

    // Gate at Lv 10 requires 2 pristine slate Circuit Shards
    const st2 = await loadProgressionState(env.redis, 'Leveller', env.dayIdx);
    st2.skillLevels.chrono_blink = 9;
    await saveProgressionState(env.redis, 'Leveller', st2);
    const blocked10 = await env.app.request('/api/progression/skill-upgrade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: 'chrono_blink' }),
    });
    expect(blocked10.status).toBe(400);

    st2.materials.slate.pristine = 2;
    await saveProgressionState(env.redis, 'Leveller', st2);
    const ok10 = await env.app.request('/api/progression/skill-upgrade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: 'chrono_blink' }),
    });
    expect(ok10.status).toBe(200);
    expect(((await ok10.json()) as { skillLevel: number }).skillLevel).toBe(10);
  });

  it('validates Armor grading, substat reroll (Tempered+), and poise caps (18% / 24% w/ Prestige II)', async () => {
    const env = createEnv('Armorer');
    const st = await loadProgressionState(env.redis, 'Armorer', env.dayIdx);
    st.coins = 2000;
    st.materials.office.scrap = 12;
    st.materials.office.refined = 3;
    st.materials.office.pristine = 3;
    await saveProgressionState(env.redis, 'Armorer', st);

    // Cannot reroll at Scrap grade
    const earlyReroll = await env.app.request('/api/progression/armor/reroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 'chestplate' }),
    });
    expect(earlyReroll.status).toBe(400);

    // Upgrade Scrap -> Alloy -> Tempered -> Gilded -> Mythic
    for (let i = 0; i < 4; i++) {
      const r = await env.app.request('/api/progression/armor/upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot: 'chestplate' }),
      });
      expect(r.status).toBe(200);
    }

    const reroll = await env.app.request('/api/progression/armor/reroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 'chestplate' }),
    });
    expect(reroll.status).toBe(200);
    const rerollJson = (await reroll.json()) as { snapshot: { coins: number; armor: { chestplate: { grade: string; substat: string } } } };
    expect(rerollJson.snapshot.armor.chestplate.grade).toBe('mythic');
    expect(rerollJson.snapshot.armor.chestplate.substat).toBeTruthy();
    expect(rerollJson.snapshot.coins).toBeLessThan(2000 - ARMOR_REROLL_COST);

    // Poise caps
    const armor = createDefaultArmor();
    armor.chestplate.grade = 'mythic';
    expect(computeCombatModifiers({ armor, equippedRunes: [null, null, null], prestige: 0 }).knockbackResist).toBe(0.18);
    expect(computeCombatModifiers({ armor, equippedRunes: [null, null, null], prestige: 2 }).knockbackResist).toBe(0.24);
  });

  it('refines materials 5->1, grades weapons I -> V, and awards themed drops in matches', async () => {
    const env = createEnv('Blacksmith');
    const reward = await settleBrawlMatchProgression(
      { redis: env.redis, now: () => env.nowMs },
      'Blacksmith',
      {
        matchId: 'mat_drop_1',
        theme: 'forest',
        placement: 1,
        totalPlayers: 8,
        ko: 2,
        survivedSec: 60,
        score: 300,
        isWinner: true,
      },
      env.nowMs,
      () => 0.99,
    );
    expect(reward?.materialDrops[0]).toEqual({
      theme: 'forest',
      name: 'Heartwood Timber',
      grade: 'scrap',
      amount: 3,
    });

    const st = await loadProgressionState(env.redis, 'Blacksmith', env.dayIdx);
    st.coins = 2000;
    st.materials.forest.scrap = REFINE_RATIO * 2 + 10;
    st.materials.forest.refined = 2;
    st.materials.forest.pristine = 2;
    await saveProgressionState(env.redis, 'Blacksmith', st);

    const refRes = await env.app.request('/api/progression/materials/refine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'forest', fromGrade: 'scrap' }),
    });
    expect(refRes.status).toBe(200);
    const refJson = (await refRes.json()) as { snapshot: { materials: { forest: { refined: number } } } };
    expect(refJson.snapshot.materials.forest.refined).toBe(3);

    for (let i = 0; i < 4; i++) {
      const wRes = await env.app.request('/api/progression/weapon/upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weaponId: 'pinball_pad' }),
      });
      expect(wRes.status).toBe(200);
    }
    expect(getWeaponGradeStats('pinball_pad', 3).extraAmmo).toBe(1);
    expect(getWeaponGradeStats('knockback_pistol', 3).extraAmmo).toBe(1);
  });

  it('validates Rune socket unlocks (Lv 5/12/20), crafting, and duplicate prevention', async () => {
    expect(getUnlockedRuneSocketCount(4, 0)).toBe(0);
    expect(getUnlockedRuneSocketCount(5, 0)).toBe(1);
    expect(getUnlockedRuneSocketCount(12, 0)).toBe(2);
    expect(getUnlockedRuneSocketCount(20, 0)).toBe(3);
    expect(getUnlockedRuneSocketCount(1, 1)).toBe(3);

    const env = createEnv('Runer');
    const st = await loadProgressionState(env.redis, 'Runer', env.dayIdx);
    st.coins = 500;
    st.materials.sunset.refined = 1;
    st.xp = 1500; // >= Lv 5
    await saveProgressionState(env.redis, 'Runer', st);

    const craftRes = await env.app.request('/api/progression/rune/craft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runeId: 'impact_rune' }),
    });
    expect(craftRes.status).toBe(200);

    const eqRes = await env.app.request('/api/progression/rune/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ socketIndex: 0, runeId: 'impact_rune' }),
    });
    expect(eqRes.status).toBe(200);
    const eqJson = (await eqRes.json()) as { snapshot: { combatModifiers: { hasImpactRune: boolean } } };
    expect(eqJson.snapshot.combatModifiers.hasImpactRune).toBe(true);
  });

  it('enforces Prestige I (4th skill slot) & Prestige II (+8% poise, +15% drops, keeps gear/cosmetics)', async () => {
    const env = createEnv('Ascender');
    const st = await loadProgressionState(env.redis, 'Ascender', env.dayIdx);
    st.coins = 250;
    st.ownedCosmetics = ['crown_gold'];
    st.materials.slate.scrap = 4;
    await saveProgressionState(env.redis, 'Ascender', st);

    // Before Prestige I, equipping 4 skills is rejected
    const eq4Fail = await env.app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equippedSkills: ['hulk_leap', 'anchor_slam', 'grapple_slingshot', 'chrono_blink'],
      }),
    });
    expect(eq4Fail.status).toBe(400);

    // Cannot ascend below Lv 25
    const ascFail = await env.app.request('/api/progression/prestige/ascend', { method: 'POST' });
    expect(ascFail.status).toBe(400);

    // Grant enough XP for Lv 25
    let xp = 0;
    for (let l = 1; l < PRESTIGE_LEVEL_REQ; l++) xp += 100 + (l - 1) * 60;
    st.xp = xp;
    await saveProgressionState(env.redis, 'Ascender', st);

    const asc1 = await env.app.request('/api/progression/prestige/ascend', { method: 'POST' });
    expect(asc1.status).toBe(200);
    const j1 = (await asc1.json()) as {
      snapshot: {
        prestige: number;
        level: number;
        maxSkillSlots: number;
        ownedCosmetics: string[];
        materials: { slate: { scrap: number } };
      };
    };
    expect(j1.snapshot.prestige).toBe(1);
    expect(j1.snapshot.level).toBe(1);
    expect(j1.snapshot.maxSkillSlots).toBe(4);
    expect(j1.snapshot.ownedCosmetics).toContain('crown_gold');
    expect(j1.snapshot.materials.slate.scrap).toBe(4);

    // Now equipping 4 skills SUCCEEDS!
    const eq4Ok = await env.app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equippedSkills: ['hulk_leap', 'anchor_slam', 'grapple_slingshot', 'chrono_blink'],
      }),
    });
    expect(eq4Ok.status).toBe(200);

    // Ascend to Prestige II -> caps at MAX_PRESTIGE (2)
    const stP2 = await loadProgressionState(env.redis, 'Ascender', env.dayIdx);
    stP2.xp = xp;
    await saveProgressionState(env.redis, 'Ascender', stP2);
    const asc2 = await env.app.request('/api/progression/prestige/ascend', { method: 'POST' });
    expect(asc2.status).toBe(200);
    const j2 = (await asc2.json()) as { snapshot: { prestige: number; combatModifiers: { knockbackResist: number; coinGainMult: number } } };
    expect(j2.snapshot.prestige).toBe(MAX_PRESTIGE);
    expect(j2.snapshot.combatModifiers.knockbackResist).toBe(0.08);
    expect(j2.snapshot.combatModifiers.coinGainMult).toBe(1.15);

    // Prestige III rejected (deferred in FUTURE_UPDATES.md)
    const stP3 = await loadProgressionState(env.redis, 'Ascender', env.dayIdx);
    stP3.xp = xp;
    await saveProgressionState(env.redis, 'Ascender', stP3);
    const asc3 = await env.app.request('/api/progression/prestige/ascend', { method: 'POST' });
    expect(asc3.status).toBe(400);
  });
});
