import { describe, expect, it } from 'vitest';
import {
  BRAWL_DURATION,
  BRAWL_QUEUE_BACKFILL_SEC,
  BRAWL_RING_SCHEDULE,
  BRAWL_SLATE_BUFF_DURATION,
  BRAWL_START_STOCK,
  BRAWL_SUDDEN_DEATH_AT,
  BRAWL_TICK_DT,
  BRAWL_WEAPONS,
  BRAWL_WEAPON_IDS,
  BRAWL_SKILLS,
  BRAWL_SKILL_IDS,
  BRAWL_SHRINK_START,
  BRAWL_SHRINK_RATE,
  getBrawlRankTier,
  computeBrawlRatingDelta,
} from '../src/shared/brawlConstants.js';
import { recordBrawlMatchRank } from '../src/server/routes/brawlRank.js';
import { StandaloneRedisStore } from '../src/server/lib/store.js';
import { createApp } from '../src/server/index.js';
import { BrawlMatch } from '../src/server/ws/brawlSim.js';
import { BrawlMatchmaker } from '../src/server/ws/matchmaker.js';

function seededRng(seed = 12345): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function advance(match: BrawlMatch, seconds: number): void {
  const steps = Math.ceil(seconds / BRAWL_TICK_DT);
  for (let i = 0; i < steps; i++) {
    match.step(BRAWL_TICK_DT);
  }
}

describe('DODGE IT Standalone Brawl Simulation & Systems', () => {
  it('defines 2:30 duration, 120s Sudden Death, 8 standalone weapons, 6 two-stage skills, and 6s Slate Mecha buff', () => {
    expect(BRAWL_DURATION).toBe(150);
    expect(BRAWL_SUDDEN_DEATH_AT).toBe(120);
    expect(BRAWL_START_STOCK).toBe(3);
    expect(BRAWL_SLATE_BUFF_DURATION).toBe(6.0);
    expect(BRAWL_WEAPON_IDS).toHaveLength(8);
    expect(BRAWL_WEAPON_IDS).toContain('rocket_launcher');
    expect(BRAWL_WEAPON_IDS).toContain('knockback_pistol');
    expect(BRAWL_WEAPONS.knockback_pistol.ammo).toBe(4);
    expect(BRAWL_SKILL_IDS).toHaveLength(11);
    expect(BRAWL_SKILLS.hulk_leap.primeWindowSec).toBe(2.5);
    expect(BRAWL_SKILLS.anchor_slam.primeWindowSec).toBe(3.0);
    expect(BRAWL_SKILLS.kinetic_reflector.primeWindowSec).toBe(4.0);
    expect(BRAWL_RING_SCHEDULE.map((r) => r.dropAt)).toEqual([45, 85, 120]);
  });

  it('supports slower collapsing rings and Sudden Death stock clamp at 120s', () => {
    const match = new BrawlMatch({
      matchId: 'm_rings',
      mode: 'solos',
      theme: 'slate',
      humans: [{ username: 'Alice', teamId: 0, equippedSkills: ['hulk_leap', 'grapple_slingshot'] }],
      rng: seededRng(42),
    });
    expect(match.getActiveRingRadius()).toBe(17.8);
    match.introTimer = 0;
    match.elapsed = 46;
    match.step(BRAWL_TICK_DT);
    expect(match.getActiveRingRadius()).toBe(13.81);
    match.elapsed = 86;
    match.step(BRAWL_TICK_DT);
    expect(match.getActiveRingRadius()).toBe(9.83);
    match.elapsed = 121;
    match.step(BRAWL_TICK_DT);
    expect(match.getActiveRingRadius()).toBe(5.84);
    expect(match.suddenDeathTriggered).toBe(true);
    for (const a of match.actors) {
      expect(a.stocks).toBeLessThanOrEqual(1);
    }
  });

  it('executes jump with coyote time and lets players jump over Boss fire waves', () => {
    const match = new BrawlMatch({
      matchId: 'm_jump',
      mode: 'solos',
      theme: 'sunset',
      humans: [{ username: 'Jumper', teamId: 0, equippedSkills: ['hulk_leap', 'grapple_slingshot'] }],
      rng: seededRng(7),
    });
    match.introTimer = 0;
    const p = match.actors.find((a) => a.id === 'Jumper')!;
    p.x = 0;
    p.z = 0;
    p.y = 0;
    p.invulnTimer = 0;

    match.setInput('Jumper', {
      type: 'brawl_input',
      moveX: 0,
      moveZ: 0,
      aimX: 0,
      aimZ: 1,
      dash: false,
      jump: true,
      fire: false,
      skillSlot: null,
      seq: 1,
    });
    match.step(BRAWL_TICK_DT);
    advance(match, 0.16);
    expect(p.y).toBeGreaterThan(0.85);

    // Fire wave passes underneath jumped player without hitting
    match.projectiles.push({
      id: 999,
      kind: 'fire_wave',
      ownerId: '__boss__',
      teamId: -1,
      x: 0,
      y: 0.25,
      z: 0,
      vx: 10,
      vz: 0,
      radius: 1.0,
      color: '#fb923c',
      age: 0,
      maxAge: 2,
    });
    match.step(BRAWL_TICK_DT);
    expect(match.projectiles.some((pr) => pr.id === 999)).toBe(true);
  });

  it('grants 6-second Slate Mecha buff from Mega Graze Core', () => {
    const match = new BrawlMatch({
      matchId: 'm_mecha',
      mode: 'solos',
      theme: 'slate',
      humans: [{ username: 'Ace', teamId: 0, equippedSkills: ['hulk_leap', 'grapple_slingshot'] }],
      rng: seededRng(99),
    });
    match.introTimer = 0;
    match.triggerBossEvent('slate_mecha');
    const ace = match.actors.find((a) => a.id === 'Ace')!;
    ace.x = 0;
    ace.z = 0;
    match.step(BRAWL_TICK_DT);
    expect(ace.slateBuffTimer).toBeCloseTo(6.0 - BRAWL_TICK_DT, 1);
  });

  it('handles all 8 floor weapons including rocket, pistol (4 ammo), and lasso exact position swap', () => {
    const match = new BrawlMatch({
      matchId: 'm_weap',
      mode: 'solos',
      theme: 'office',
      humans: [{ username: 'Hero', teamId: 0, equippedSkills: ['hulk_leap', 'grapple_slingshot'] }],
      rng: seededRng(3),
    });
    match.introTimer = 0;
    const hero = match.actors.find((a) => a.id === 'Hero')!;
    const rival = match.actors.find((a) => a.id !== 'Hero')!;
    hero.x = -3;
    hero.z = 0;
    hero.aimX = 1;
    hero.aimZ = 0;
    rival.x = 3;
    rival.z = 0;
    rival.invulnTimer = 0;

    // Test every weapon fires cleanly without throwing
    for (const wid of BRAWL_WEAPON_IDS) {
      hero.weapon = wid;
      hero.weaponAmmo = BRAWL_WEAPONS[wid].ammo;
      hero.fireCd = 0;
      match.setInput('Hero', {
        type: 'brawl_input',
        moveX: 0,
        moveZ: 0,
        aimX: 1,
        aimZ: 0,
        dash: false,
        jump: false,
        fire: true,
        skillSlot: null,
        seq: 1,
      });
      match.step(BRAWL_TICK_DT);
    }

    // Verify Lasso Swap exchanges positions accurately
    match.projectiles = [];
    match.hazards = [];
    hero.x = -2;
    hero.z = 0;
    rival.x = 2;
    rival.z = 0;
    rival.vx = 0;
    rival.vz = 0;
    hero.vx = 0;
    hero.vz = 0;
    hero.weapon = 'lasso_swap';
    hero.weaponAmmo = 1;
    hero.fireCd = 0;
    match.projectiles.push({
      id: 777,
      kind: 'lasso',
      ownerId: 'Hero',
      teamId: hero.teamId,
      x: 1.7,
      y: 0.65,
      z: 0,
      vx: 15,
      vz: 0,
      radius: 0.6,
      color: '#f472b6',
      age: 0,
      maxAge: 1,
    });
    match.step(BRAWL_TICK_DT);
    expect(Math.abs(hero.x - rival.x)).toBeGreaterThan(2.5);
    expect(hero.x).toBeGreaterThan(0);
    expect(rival.x).toBeLessThan(0);
  });

  it('supports two-stage timed skills: early Space/re-press AND timeout auto-execute', () => {
    const match = new BrawlMatch({
      matchId: 'm_skills',
      mode: 'solos',
      theme: 'forest',
      humans: [
        {
          username: 'SkillUser',
          teamId: 0,
          equippedSkills: ['hulk_leap', 'anchor_slam', 'phantom_decoy'],
        },
      ],
      rng: seededRng(11),
    });
    match.introTimer = 0;
    const p = match.actors.find((a) => a.id === 'SkillUser')!;

    // Stage 1: press slot 0 (hulk_leap) -> PRIMED
    match.setInput('SkillUser', {
      type: 'brawl_input',
      moveX: 0,
      moveZ: 0,
      aimX: 1,
      aimZ: 0,
      dash: false,
      jump: false,
      fire: false,
      skillSlot: 0,
      seq: 1,
    });
    match.step(BRAWL_TICK_DT);
    expect(p.skills[0].state).toBe('primed');

    // Stage 2 early trigger via Space!
    match.setInput('SkillUser', {
      type: 'brawl_input',
      moveX: 0,
      moveZ: 0,
      aimX: 1,
      aimZ: 0,
      dash: false,
      jump: true,
      fire: false,
      skillSlot: null,
      seq: 2,
    });
    match.step(BRAWL_TICK_DT);
    expect(p.skills[0].state).toBe('cooldown');

    // Stage 1: press slot 1 (anchor_slam) -> PRIMED, let timer expire -> auto-triggers!
    match.setInput('SkillUser', {
      type: 'brawl_input',
      moveX: 0,
      moveZ: 0,
      aimX: 1,
      aimZ: 0,
      dash: false,
      jump: false,
      fire: false,
      skillSlot: 1,
      seq: 3,
    });
    match.step(BRAWL_TICK_DT);
    expect(p.skills[1].state).toBe('primed');
    expect(p.anchoredTimer).toBeGreaterThan(2.5);
    advance(match, 3.15);
    expect(p.skills[1].state).toBe('cooldown');
  });

  it('handles Party Up, 10s smart-bot backfill, and 8s Map Vote tie-breaking in Matchmaker', () => {
    const mm = new BrawlMatchmaker(seededRng(5));
    const p1 = mm.createOrGetParty('Alice', ['hulk_leap', 'grapple_slingshot']);
    const joined = mm.joinParty('Bob', p1.code, ['anchor_slam', 'meteor_surf']);
    expect(joined.ok).toBe(true);

    // Solos caps party at 1 -> should reject 2-player party
    const badQueue = mm.enqueue('Alice', 'solos', ['hulk_leap', 'grapple_slingshot'], 1000);
    expect(badQueue.ok).toBe(false);

    // Duos accepts 2-player party
    const goodQueue = mm.enqueue('Alice', 'duos', ['hulk_leap', 'grapple_slingshot'], 1000);
    expect(goodQueue.ok).toBe(true);

    // After 10s backfill, pops into Map Vote with 3 random themes
    const pop = mm.tick(1000 + BRAWL_QUEUE_BACKFILL_SEC * 1000 + 50);
    expect(pop.newVotes).toHaveLength(1);
    const vote = pop.newVotes[0];
    expect(vote.options).toHaveLength(3);

    // Cast tied votes
    mm.castMapVote('Alice', vote.options[0], 12000);
    mm.castMapVote('Bob', vote.options[1], 12000);
    const start = mm.tick(14000);
    expect(start.startedMatches).toHaveLength(1);
    expect([vote.options[0], vote.options[1]]).toContain(start.startedMatches[0].theme);
    expect(start.startedMatches[0].humans).toHaveLength(2);
    // Party members stay on the same team!
    expect(start.startedMatches[0].humans[0].teamId).toBe(start.startedMatches[0].humans[1].teamId);
  });

  it('persists skill unlock & equip rules via /api/skills', async () => {
    const redis = new StandaloneRedisStore(null);
    let currentUser: string | null = 'Tester1';
    const app = createApp({
      redis,
      auth: {
        getCurrentUsername: async () => currentUser,
      },
    });

    const getRes = await app.request('/api/skills');
    expect(getRes.status).toBe(200);
    const initial = (await getRes.json()) as {
      skillPoints: number;
      unlockedSkills: string[];
      equippedSkills: string[];
    };
    expect(initial.skillPoints).toBe(3);
    expect(initial.unlockedSkills).toHaveLength(11);
    expect(initial.unlockedSkills).toContain('hulk_leap');
    expect(initial.unlockedSkills).toContain('kinetic_reflector');

    // Unlock endpoint is idempotent when already unlocked
    const unlockRes = await app.request('/api/skills/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: 'kinetic_reflector' }),
    });
    expect(unlockRes.status).toBe(200);
    const unlocked = (await unlockRes.json()) as { skillPoints: number; unlockedSkills: string[] };
    expect(unlocked.unlockedSkills).toContain('kinetic_reflector');

    // Equip 3 skills
    const equipRes = await app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equippedSkills: ['hulk_leap', 'grapple_slingshot', 'kinetic_reflector'],
      }),
    });
    expect(equipRes.status).toBe(200);

    // Allow equipping 1 skill or 0 skills freely
    const oneEquip = await app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ equippedSkills: ['hulk_leap'] }),
    });
    expect(oneEquip.status).toBe(200);
    const oneData = (await oneEquip.json()) as { equippedSkills: string[] };
    expect(oneData.equippedSkills).toEqual(['hulk_leap']);

    const zeroEquip = await app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ equippedSkills: [] }),
    });
    expect(zeroEquip.status).toBe(200);
    const zeroData = (await zeroEquip.json()) as { equippedSkills: string[] };
    expect(zeroData.equippedSkills).toEqual([]);

    // Reject > 3 equipped skills
    const badEquip = await app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        equippedSkills: ['hulk_leap', 'anchor_slam', 'grapple_slingshot', 'meteor_surf'],
      }),
    });
    expect(badEquip.status).toBe(400);

    currentUser = null;
    const guestRes = await app.request('/api/skills/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: 'anchor_slam' }),
    });
    expect(guestRes.status).toBe(401);
  });

  it('computes Brawl shrink constants, ranking tiers, RP deltas, and persists /api/brawl/rank leaderboard', async () => {
    expect(BRAWL_SHRINK_START).toBe(135.0);
    expect(BRAWL_SHRINK_RATE).toBeGreaterThan(0);
    expect(BRAWL_SHRINK_RATE).toBeLessThan(0.25);

    expect(getBrawlRankTier(1000).tier).toBe('Bronze I');
    expect(getBrawlRankTier(1050).tier).toBe('Bronze II');
    expect(getBrawlRankTier(1300).tier).toBe('Silver I');
    expect(getBrawlRankTier(1600).tier).toBe('Gold I');
    expect(getBrawlRankTier(2050).tier).toBe('Platinum I');
    expect(getBrawlRankTier(2700).tier).toBe('Diamond I');
    expect(getBrawlRankTier(3500).tier).toBe('Champion');

    expect(computeBrawlRatingDelta(1, 8, 2)).toBe(39);
    expect(computeBrawlRatingDelta(8, 8, 0)).toBe(-24);
    expect(computeBrawlRatingDelta(1, 6, 6)).toBe(45); // KO bonus capped at +10

    const redis = new StandaloneRedisStore(null);
    await recordBrawlMatchRank(redis, 'Alpha', 1, 8, 3, true);
    await recordBrawlMatchRank(redis, 'Beta', 8, 8, 0, false);

    const app = createApp({
      redis,
      auth: {
        getCurrentUsername: async () => 'Alpha',
      },
    });
    const res = await app.request('/api/brawl/rank');
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      profile: { rating: number; tier: string; wins: number; matches: number };
      top: Array<{ rank: number; username: string; rating: number; isCaller: boolean }>;
    };
    expect(data.ok).toBe(true);
    expect(data.profile.rating).toBe(1041);
    expect(data.profile.wins).toBe(1);
    expect(data.profile.matches).toBe(1);
    expect(data.top[0].username).toBe('Alpha');
    expect(data.top[0].isCaller).toBe(true);
    expect(data.top[1].username).toBe('Beta');
  });

  it('syncs 0, 1, 3, and 4 (Prestige) equipped skills onto party and active queue tickets', () => {
    const mm = new BrawlMatchmaker(() => 0.1);
    mm.createOrGetParty('Dinesh', ['hulk_leap', 'grapple_slingshot']);
    mm.setOnline('dinesh', 'lobby', ['chrono_blink']);
    expect(mm.getUserParty('Dinesh')?.members[0].equippedSkills).toEqual(['chrono_blink']);

    mm.setOnline('Dinesh', 'lobby', []);
    expect(mm.getUserParty('Dinesh')?.members[0].equippedSkills).toEqual([]);

    mm.setOnline('Dinesh', 'lobby', ['chrono_blink', 'tectonic_wall', 'shockwave_whip', 'phantom_decoy']);
    expect(mm.getUserParty('Dinesh')?.members[0].equippedSkills).toEqual([
      'chrono_blink',
      'tectonic_wall',
      'shockwave_whip',
      'phantom_decoy',
    ]);
  });

  it('distributes separate solo tickets onto opposing teams in Duos map vote', () => {
    const mm = new BrawlMatchmaker(() => 0.25);
    mm.enqueue('Alice', 'duos', ['hulk_leap'], 0);
    mm.enqueue('Bob', 'duos', ['anchor_slam'], 100);
    const tick = mm.tick(15_000);
    expect(tick.newVotes).toHaveLength(1);
    const vote = tick.newVotes[0];
    const started = mm.tick(15_000 + 20_000).startedMatches;
    expect(started).toHaveLength(1);
    const alice = started[0].humans.find((h) => h.username === 'Alice')!;
    const bob = started[0].humans.find((h) => h.username === 'Bob')!;
    expect(alice.teamId).not.toBe(bob.teamId);
    expect(vote.options).toHaveLength(3);
  });
});
