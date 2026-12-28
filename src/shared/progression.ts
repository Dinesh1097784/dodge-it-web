import { BRAWL_SKILL_IDS, BRAWL_WEAPONS } from './brawlConstants.js';
import { THEME_KEYS } from './constants.js';
import type {
  ArenaPassportEntry,
  BrawlWeaponId,
  CosmeticDef,
  CrateRewardResult,
  CrateTier,
  DailyBountyDef,
  DailyBountyProgress,
  MasteryEntry,
  MasteryTier,
  SecretAchievementDef,
  SecretAchievementId,
  SoCloseHighlight,
  ThemeKey,
  WorldDropEventId,
  WorldDropEventState,
} from './types.js';

export const WORLD_DROP_CYCLE_MS = 5 * 60 * 1000;
export const TRIAL_CYCLE_MS = 15 * 60 * 1000;
export const STREAK_FREEZE_COST = 150;
export const DAILY_VAULT_SP_REWARD = 3;
export const DAILY_VAULT_COIN_REWARD = 120;

export const MASTERY_THRESHOLDS = {
  bronze: 3,
  silver: 10,
  gold: 25,
  obsidian: 50,
} as const;

export const WORLD_DROP_DEFS: Record<
  WorldDropEventId,
  { label: string; description: string; isRare: boolean }
> = {
  double_sp: {
    label: 'DOUBLE SP',
    description: '2x Skill Points from Brawl matches during this drop.',
    isRare: false,
  },
  high_bounce: {
    label: 'HIGH BOUNCE',
    description: 'Supercharged Pinball Pads spawn more often.',
    isRare: false,
  },
  all_rockets: {
    label: 'ROCKET CHAOS',
    description: 'Floor pickups drop Rocket Launchers only.',
    isRare: false,
  },
  fast_shrink: {
    label: 'FAST SHRINK',
    description: 'Sudden-death arena shrink begins at 1:35.',
    isRare: false,
  },
  golden_crown: {
    label: 'GOLDEN CROWN',
    description: 'Rare drop! 2x SP, 2x Coins, boosted crate odds.',
    isRare: true,
  },
};

function hashInt(n: number): number {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

export function getWorldDropEvent(nowMs: number): WorldDropEventState {
  const safeNow = Number.isFinite(nowMs) ? Math.max(0, Math.floor(nowMs)) : 0;
  const epoch = Math.floor(safeNow / WORLD_DROP_CYCLE_MS);
  const endsAtMs = (epoch + 1) * WORLD_DROP_CYCLE_MS;
  const secondsRemaining = Math.max(0, Math.ceil((endsAtMs - safeNow) / 1000));

  const h = hashInt(epoch + 17);
  const rareRoll = h % 100;
  const commonPool: WorldDropEventId[] = [
    'double_sp',
    'high_bounce',
    'all_rockets',
    'fast_shrink',
  ];
  const id: WorldDropEventId =
    rareRoll < 15 ? 'golden_crown' : commonPool[(h >>> 4) % commonPool.length];
  const def = WORLD_DROP_DEFS[id];

  return {
    id,
    label: def.label,
    description: def.description,
    epoch,
    endsAtMs,
    secondsRemaining,
    isRare: def.isRare,
  };
}

export function xpNeededForLevel(level: number): number {
  const lvl = Math.max(1, Math.floor(level));
  return 100 + (lvl - 1) * 60;
}

export function computeLevelInfo(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  levelProgressPct: number;
} {
  let remaining = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let level = 1;
  while (level < 200) {
    const need = xpNeededForLevel(level);
    if (remaining < need) {
      return {
        level,
        currentLevelXp: remaining,
        nextLevelXp: need,
        levelProgressPct: Math.min(100, Math.round((remaining / need) * 100)),
      };
    }
    remaining -= need;
    level++;
  }
  const capNeed = xpNeededForLevel(level);
  return { level, currentLevelXp: remaining, nextLevelXp: capNeed, levelProgressPct: 100 };
}

export function getStreakMultiplier(streak: number): number {
  const s = Math.max(0, Math.floor(Number.isFinite(streak) ? streak : 0));
  if (s <= 1) return 1.0;
  return Math.min(1.5, Number((1 + (s - 1) * 0.1).toFixed(2)));
}

export const COSMETIC_CATALOG: readonly CosmeticDef[] = [
  // Crowns (visible 3D voxel crowns above runner)
  {
    id: 'crown_gold',
    name: 'Sun Gold Crown',
    category: 'crown',
    cost: 120,
    rarity: 'common',
    colorHex: '#FACC15',
    description: 'Classic stylized voxel crown in warm gold.',
  },
  {
    id: 'crown_emerald',
    name: 'Forest Jade Crown',
    category: 'crown',
    cost: 180,
    rarity: 'rare',
    colorHex: '#34D399',
    description: 'Carved emerald peaks forged from the river canopy.',
  },
  {
    id: 'crown_neon',
    name: 'Skyline Neon Crown',
    category: 'crown',
    cost: 260,
    rarity: 'epic',
    colorHex: '#E879F9',
    description: 'Electric magenta-cyan voxel circlet.',
  },
  {
    id: 'crown_obsidian',
    name: 'Obsidian Apex',
    category: 'crown',
    cost: 350,
    rarity: 'secret',
    colorHex: '#22D3EE',
    description: 'Dark volcanic crown edged with glowing cyan.',
    crateOnly: true,
  },

  // Trails (stylized voxel streak particles behind runner)
  {
    id: 'trail_gold',
    name: 'Gilded Sparks',
    category: 'trail',
    cost: 90,
    rarity: 'common',
    colorHex: '#FBBF24',
    description: 'Crisp gold embers trailing behind every stride.',
  },
  {
    id: 'trail_cyan',
    name: 'Pulse Stream',
    category: 'trail',
    cost: 140,
    rarity: 'rare',
    colorHex: '#38BDF8',
    description: 'Cool slate-blue velocity sparks.',
  },
  {
    id: 'trail_coral',
    name: 'Magma Drift',
    category: 'trail',
    cost: 210,
    rarity: 'rare',
    colorHex: '#FB7185',
    description: 'Fiery coral wake inspired by Dragon Sunset.',
  },
  {
    id: 'trail_mint',
    name: 'Canopy Frost',
    category: 'trail',
    cost: 280,
    rarity: 'epic',
    colorHex: '#4ADE80',
    description: 'Bright emerald micro-shards as you dash.',
  },

  // Ring-Out Signature Stamps (brief rim decal on every KO)
  {
    id: 'stamp_coral',
    name: 'Coral Cross',
    category: 'stamp',
    cost: 80,
    rarity: 'common',
    colorHex: '#F97316',
    description: 'Stamps a bold coral ring-out seal on the edge.',
  },
  {
    id: 'stamp_cyan',
    name: 'Slate Target',
    category: 'stamp',
    cost: 130,
    rarity: 'rare',
    colorHex: '#38BDF8',
    description: 'Marks fallen rivals with a crisp cyan reticle.',
  },
  {
    id: 'stamp_gold',
    name: 'Royal Wax Seal',
    category: 'stamp',
    cost: 220,
    rarity: 'epic',
    colorHex: '#FACC15',
    description: 'Heavy editorial gold seal at the ledge.',
  },
  {
    id: 'stamp_violet',
    name: 'Void Fracture',
    category: 'stamp',
    cost: 320,
    rarity: 'secret',
    colorHex: '#C084FC',
    description: 'Fractured violet sigil reserved for lucky drops.',
    crateOnly: true,
  },
];

export const COSMETIC_BY_ID: Record<string, CosmeticDef> = Object.fromEntries(
  COSMETIC_CATALOG.map((c) => [c.id, c]),
);

export function getRotatingTrialOffer(
  nowMs: number,
  ownedCosmetics: string[],
): CosmeticDef | null {
  const owned = new Set(ownedCosmetics);
  const candidates = COSMETIC_CATALOG.filter((c) => !owned.has(c.id));
  if (candidates.length === 0) return null;
  const epoch = Math.floor(Math.max(0, nowMs) / TRIAL_CYCLE_MS);
  const idx = hashInt(epoch + 901) % candidates.length;
  return candidates[idx] ?? null;
}

export function getMasteryInfo(points: number): {
  tier: MasteryTier;
  label: string;
  nextThreshold: number | null;
  progressPct: number;
  trimHex: string | null;
  coreHex: string | null;
} {
  const pts = Math.max(0, Math.floor(Number.isFinite(points) ? points : 0));
  if (pts >= MASTERY_THRESHOLDS.obsidian) {
    return {
      tier: 'obsidian',
      label: 'OBSIDIAN',
      nextThreshold: null,
      progressPct: 100,
      trimHex: '#1E1B4B',
      coreHex: '#22D3EE',
    };
  }
  if (pts >= MASTERY_THRESHOLDS.gold) {
    const next = MASTERY_THRESHOLDS.obsidian;
    return {
      tier: 'gold',
      label: 'GOLD',
      nextThreshold: next,
      progressPct: Math.round(((pts - MASTERY_THRESHOLDS.gold) / (next - MASTERY_THRESHOLDS.gold)) * 100),
      trimHex: '#FACC15',
      coreHex: '#FDE68A',
    };
  }
  if (pts >= MASTERY_THRESHOLDS.silver) {
    const next = MASTERY_THRESHOLDS.gold;
    return {
      tier: 'silver',
      label: 'SILVER',
      nextThreshold: next,
      progressPct: Math.round(((pts - MASTERY_THRESHOLDS.silver) / (next - MASTERY_THRESHOLDS.silver)) * 100),
      trimHex: '#CBD5E1',
      coreHex: '#E2E8F0',
    };
  }
  if (pts >= MASTERY_THRESHOLDS.bronze) {
    const next = MASTERY_THRESHOLDS.silver;
    return {
      tier: 'bronze',
      label: 'BRONZE',
      nextThreshold: next,
      progressPct: Math.round(((pts - MASTERY_THRESHOLDS.bronze) / (next - MASTERY_THRESHOLDS.bronze)) * 100),
      trimHex: '#D97706',
      coreHex: '#FDBA74',
    };
  }
  const next = MASTERY_THRESHOLDS.bronze;
  return {
    tier: 'none',
    label: 'UNRANKED',
    nextThreshold: next,
    progressPct: Math.round((pts / next) * 100),
    trimHex: null,
    coreHex: null,
  };
}

export const ALL_MASTERY_IDS: Array<{ id: string; kind: 'skill' | 'weapon' }> = [
  ...BRAWL_SKILL_IDS.map((id) => ({ id, kind: 'skill' as const })),
  ...(Object.keys(BRAWL_WEAPONS) as BrawlWeaponId[]).map((id) => ({
    id,
    kind: 'weapon' as const,
  })),
];

export function buildMasteryMap(rawPoints: Record<string, number>): Record<string, MasteryEntry> {
  const out: Record<string, MasteryEntry> = {};
  for (const item of ALL_MASTERY_IDS) {
    const pts = Math.max(0, Math.floor(rawPoints[item.id] ?? 0));
    const info = getMasteryInfo(pts);
    out[item.id] = {
      id: item.id,
      kind: item.kind,
      points: pts,
      tier: info.tier,
      label: info.label,
      nextThreshold: info.nextThreshold,
      progressPct: info.progressPct,
      trimHex: info.trimHex,
      coreHex: info.coreHex,
    };
  }
  return out;
}

export const SECRET_ACHIEVEMENTS: Record<SecretAchievementId, SecretAchievementDef> = {
  sky_dunk: {
    id: 'sky_dunk',
    name: 'Sky Dunk',
    description: 'Land a ring-out with Hulk Leap off a bounce pad or peak altitude.',
    spReward: 3,
    coinReward: 120,
  },
  uno_reverse: {
    id: 'uno_reverse',
    name: 'Uno Reverse',
    description: 'Absorb a rocket or pistol shot and score a discharge KO.',
    spReward: 3,
    coinReward: 100,
  },
  edge_clutch: {
    id: 'edge_clutch',
    name: 'Edge Clutch',
    description: 'Recover back onto the arena during the 0.5s ring-fall window twice in one match.',
    spReward: 2,
    coinReward: 80,
  },
  untouchable: {
    id: 'untouchable',
    name: 'Untouchable',
    description: 'Win a match without losing a single shield.',
    spReward: 3,
    coinReward: 150,
  },
  bounty_hunter: {
    id: 'bounty_hunter',
    name: 'Bounty Hunter',
    description: 'Knock out the glowing mid-match Bounty Leader.',
    spReward: 2,
    coinReward: 90,
  },
  hat_trick: {
    id: 'hat_trick',
    name: 'Hat Trick',
    description: 'Win 3 Brawl matches in a row.',
    spReward: 4,
    coinReward: 200,
  },
};

export const SECRET_ACHIEVEMENT_IDS = Object.keys(SECRET_ACHIEVEMENTS) as SecretAchievementId[];

const THEME_LABELS: Record<ThemeKey, string> = {
  slate: 'Slate',
  forest: 'Forest',
  sunset: 'Sunset',
  office: 'Office',
  city: 'City',
};

export function generateDailyBounties(utcDayIndex: number): DailyBountyDef[] {
  const h = hashInt(utcDayIndex * 131 + 42);
  const featuredTheme = THEME_KEYS[h % THEME_KEYS.length];

  const poolA: DailyBountyDef[] = [
    {
      id: `d_${utcDayIndex}_ko`,
      metric: 'ko',
      title: 'Knock out 2 enemies',
      target: 2,
      spReward: 1,
      coinReward: 45,
    },
    {
      id: `d_${utcDayIndex}_top3`,
      metric: 'brawl_top3',
      title: 'Place Top 3 in Brawl',
      target: 1,
      spReward: 1,
      coinReward: 50,
    },
  ];

  const poolB: DailyBountyDef[] = [
    {
      id: `d_${utcDayIndex}_survive`,
      metric: 'survive_sec',
      title: 'Survive 60s total',
      target: 60,
      spReward: 1,
      coinReward: 40,
    },
    {
      id: `d_${utcDayIndex}_graze`,
      metric: 'grazes',
      title: 'Score 5 grazes in Daily',
      target: 5,
      spReward: 1,
      coinReward: 45,
    },
  ];

  const poolC: DailyBountyDef[] = [
    {
      id: `d_${utcDayIndex}_theme`,
      metric: 'theme_run',
      title: `Play a match in ${THEME_LABELS[featuredTheme]}`,
      target: 1,
      spReward: 1,
      coinReward: 40,
      theme: featuredTheme,
    },
    {
      id: `d_${utcDayIndex}_pad_leap`,
      metric: 'pad_or_leap',
      title: 'Trigger 3 leaps or bounce pads',
      target: 3,
      spReward: 1,
      coinReward: 45,
    },
    {
      id: `d_${utcDayIndex}_absorb`,
      metric: 'absorb_hits',
      title: 'Absorb 2 projectiles',
      target: 2,
      spReward: 1,
      coinReward: 55,
    },
  ];

  return [
    poolA[(h >>> 2) % poolA.length],
    poolB[(h >>> 5) % poolB.length],
    poolC[(h >>> 8) % poolC.length],
  ];
}

export function buildDailyBountiesProgress(
  utcDayIndex: number,
  progressMap: Record<string, number>,
  claimedMap: Record<string, boolean> = {},
): DailyBountyProgress[] {
  return generateDailyBounties(utcDayIndex).map((def) => {
    const raw = Math.max(0, Math.floor(progressMap[def.id] ?? 0));
    const clamped = Math.min(def.target, raw);
    return {
      ...def,
      progress: clamped,
      completed: clamped >= def.target,
      claimed: Boolean(claimedMap[def.id]),
    };
  });
}

export function rollSupplyCrate(
  rng: () => number,
  ownedCosmetics: string[],
  hasStreakFreeze: boolean,
  boostRare = false,
  allowStreakFreeze = false,
): CrateRewardResult {
  const r = rng();
  const owned = new Set(ownedCosmetics);

  let tier: CrateTier;
  if (boostRare) {
    if (r < 0.14) tier = 'secret';
    else if (r < 0.40) tier = 'epic';
    else if (r < 0.80) tier = 'rare';
    else tier = 'common';
  } else {
    if (r < 0.05) tier = 'secret';
    else if (r < 0.18) tier = 'epic';
    else if (r < 0.50) tier = 'rare';
    else tier = 'common';
  }

  const unownedByRarity = (rarities: Array<CosmeticDef['rarity']>) =>
    COSMETIC_CATALOG.filter((c) => !owned.has(c.id) && rarities.includes(c.rarity));

  if (tier === 'secret') {
    const pool = unownedByRarity(['secret', 'epic']);
    const pick = pool.length > 0 ? pool[Math.floor(rng() * pool.length)] : null;
    if (pick) {
      return {
        tier,
        label: 'SECRET CRATE',
        coinsDelta: 100,
        spDelta: 3,
        cosmeticId: pick.id,
        cosmeticName: pick.name,
      };
    }
    return {
      tier,
      label: 'SECRET CRATE',
      coinsDelta: 220,
      spDelta: 4,
    };
  }

  if (tier === 'epic') {
    const pool = unownedByRarity(['epic', 'rare']);
    const pick = pool.length > 0 ? pool[Math.floor(rng() * pool.length)] : null;
    if (pick) {
      return {
        tier,
        label: 'EPIC CRATE',
        coinsDelta: 75,
        spDelta: 2,
        cosmeticId: pick.id,
        cosmeticName: pick.name,
      };
    }
    return {
      tier,
      label: 'EPIC CRATE',
      coinsDelta: 140,
      spDelta: 2,
      streakFreezeGranted: allowStreakFreeze && !hasStreakFreeze,
    };
  }

  if (tier === 'rare') {
    if (allowStreakFreeze && !hasStreakFreeze && rng() < 0.35) {
      return {
        tier,
        label: 'RARE CRATE',
        coinsDelta: 65,
        spDelta: 1,
        streakFreezeGranted: true,
      };
    }
    const pool = unownedByRarity(['common', 'rare']);
    const pick = pool.length > 0 && rng() < 0.5 ? pool[Math.floor(rng() * pool.length)] : null;
    if (pick) {
      return {
        tier,
        label: 'RARE CRATE',
        coinsDelta: 45,
        spDelta: 1,
        cosmeticId: pick.id,
        cosmeticName: pick.name,
      };
    }
    return {
      tier,
      label: 'RARE CRATE',
      coinsDelta: 80,
      spDelta: 1,
    };
  }

  return {
    tier: 'common',
    label: 'SUPPLY CRATE',
    coinsDelta: 40,
    spDelta: rng() < 0.35 ? 1 : 0,
  };
}

export function pickSoCloseHighlight(params: {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  bounties: DailyBountyProgress[];
  vaultClaimed: boolean;
  winStreak: number;
  mastery: Record<string, MasteryEntry>;
  passport: ArenaPassportEntry[];
}): SoCloseHighlight | null {
  const candidates: SoCloseHighlight[] = [];

  // 1. Daily Vault progress (if not yet claimed)
  if (!params.vaultClaimed && params.bounties.length > 0) {
    const done = params.bounties.filter((b) => b.completed).length;
    if (done > 0 && done < params.bounties.length) {
      candidates.push({
        label: `Daily Vault: ${done}/${params.bounties.length} Bounties`,
        current: done,
        target: params.bounties.length,
        pct: Math.round((done / params.bounties.length) * 100),
        rewardHint: '+3 SP · +120 Coins · Crate',
      });
    } else if (done === params.bounties.length) {
      candidates.push({
        label: 'Daily Vault Ready!',
        current: params.bounties.length,
        target: params.bounties.length,
        pct: 100,
        rewardHint: 'Claim +3 SP · +120 Coins',
      });
    }
  }

  // 2. Next level XP
  const xpPct = params.nextLevelXp > 0 ? Math.round((params.currentLevelXp / params.nextLevelXp) * 100) : 0;
  candidates.push({
    label: `Level ${params.level + 1}`,
    current: params.currentLevelXp,
    target: params.nextLevelXp,
    pct: xpPct,
    rewardHint: '+2 SP · +60 Coins',
  });

  // 3. Win streak to 3 (Hat Trick + Crown Aura)
  if (params.winStreak > 0 && params.winStreak < 3) {
    candidates.push({
      label: `Win Streak: ${params.winStreak}/3`,
      current: params.winStreak,
      target: 3,
      pct: Math.round((params.winStreak / 3) * 100),
      rewardHint: 'Crown Aura + Hat Trick',
    });
  }

  // 4. Closest Mastery Tier
  let bestMastery: SoCloseHighlight | null = null;
  for (const m of Object.values(params.mastery)) {
    if (m.nextThreshold === null || m.points <= 0) continue;
    const pct = Math.round((m.points / m.nextThreshold) * 100);
    if (!bestMastery || pct > bestMastery.pct) {
      const pretty = m.id.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
      bestMastery = {
        label: `${pretty} Mastery`,
        current: m.points,
        target: m.nextThreshold,
        pct,
        rewardHint: 'Next 3D Weapon Finish',
      };
    }
  }
  if (bestMastery) candidates.push(bestMastery);

  // 5. Arena Passport stamps
  const stamped = params.passport.filter((p) => p.stamped).length;
  if (stamped > 0 && stamped < params.passport.length) {
    candidates.push({
      label: `Arena Passport: ${stamped}/${params.passport.length}`,
      current: stamped,
      target: params.passport.length,
      pct: Math.round((stamped / params.passport.length) * 100),
      rewardHint: 'Stamp all 5 arenas',
    });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.pct - a.pct);
  return candidates[0];
}


// ============================================================================
// Grindy Upgrade Suite: Skill Leveling, Arena Materials, Armor, Weapon Forge,
// 3 Socketable Runes & Prestige I–II (NO perk branches — see FUTURE_UPDATES.md)
// ============================================================================

import type {
  ArenaMaterialInventory,
  ArmorGrade,
  ArmorSlotId,
  ArmorSlotState,
  ArmorSubstatId,
  BrawlSkillId,
  ComputedCombatModifiers,
  MaterialGrade,
  RuneId,
  WeaponGrade,
} from './types.js';

export const MAX_SKILL_LEVEL = 10;
export const REFINE_RATIO = 5;
export const ARMOR_REROLL_COST = 80;
export const PRESTIGE_LEVEL_REQ = 25;
export const MAX_PRESTIGE = 2;

export const RUNE_SOCKET_UNLOCK_LEVELS = [5, 12, 20] as const;

export const ARENA_MATERIALS: Record<ThemeKey, { name: string; colorHex: string }> = {
  slate: { name: 'Circuit Shards', colorHex: '#38bdf8' },
  forest: { name: 'Heartwood Timber', colorHex: '#4ade80' },
  sunset: { name: 'Dragon Embers', colorHex: '#fb923c' },
  office: { name: 'Brass Gears', colorHex: '#facc15' },
  city: { name: 'Neon Cores', colorHex: '#e879f9' },
};

export const MATERIAL_GRADES: readonly MaterialGrade[] = ['scrap', 'refined', 'pristine'];

export function createEmptyMaterials(): ArenaMaterialInventory {
  return {
    slate: { scrap: 0, refined: 0, pristine: 0 },
    forest: { scrap: 0, refined: 0, pristine: 0 },
    sunset: { scrap: 0, refined: 0, pristine: 0 },
    office: { scrap: 0, refined: 0, pristine: 0 },
    city: { scrap: 0, refined: 0, pristine: 0 },
  };
}

export function normalizeMaterials(raw: unknown): ArenaMaterialInventory {
  const out = createEmptyMaterials();
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, Record<string, unknown>>;
  for (const theme of THEME_KEYS) {
    const t = rec[theme];
    if (!t || typeof t !== 'object') continue;
    for (const g of MATERIAL_GRADES) {
      const v = Number(t[g]);
      out[theme][g] = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    }
  }
  return out;
}

// Skill Leveling (Lv 1 → Lv 10, breakthrough gates at Lv 5 & Lv 10)
export const SKILL_MATERIAL_THEME: Record<BrawlSkillId, ThemeKey> = {
  hulk_leap: 'sunset',
  anchor_slam: 'office',
  grapple_slingshot: 'forest',
  meteor_surf: 'sunset',
  kinetic_reflector: 'slate',
  phantom_decoy: 'city',
  chrono_blink: 'slate',
  shockwave_whip: 'sunset',
  tectonic_wall: 'office',
  overclock_surge: 'forest',
  vortex_swap: 'city',
};

export function createDefaultSkillLevels(): Record<BrawlSkillId, number> {
  const out = {} as Record<BrawlSkillId, number>;
  for (const id of BRAWL_SKILL_IDS) out[id] = 1;
  return out;
}

export function normalizeSkillLevels(raw: unknown): Record<BrawlSkillId, number> {
  const out = createDefaultSkillLevels();
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, unknown>;
  for (const id of BRAWL_SKILL_IDS) {
    const v = Number(rec[id]);
    if (Number.isFinite(v)) {
      out[id] = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.floor(v)));
    }
  }
  return out;
}

export function getSkillUpgradeCost(currentLevel: number): {
  sp: number;
  coins: number;
  materialGrade: MaterialGrade | null;
  materialCount: number;
} {
  const next = currentLevel + 1;
  if (next === 5) {
    return { sp: 2, coins: 160, materialGrade: 'refined', materialCount: 2 };
  }
  if (next === 10) {
    return { sp: 4, coins: 420, materialGrade: 'pristine', materialCount: 2 };
  }
  return {
    sp: next >= 7 ? 2 : 1,
    coins: 45 + currentLevel * 35,
    materialGrade: null,
    materialCount: 0,
  };
}

export function getSkillLevelMultipliers(level: number): { cdMult: number; powerMult: number } {
  const clamped = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.floor(level || 1)));
  return {
    cdMult: Number(Math.max(0.82, 1 - (clamped - 1) * 0.02).toFixed(3)),
    powerMult: Number((1 + (clamped - 1) * 0.03).toFixed(3)),
  };
}

// Runner Armor / Chassis Upgrades
export const ARMOR_SLOTS: readonly ArmorSlotId[] = ['boots', 'chestplate', 'gauntlets', 'core'];
export const ARMOR_GRADES: readonly ArmorGrade[] = ['scrap', 'alloy', 'tempered', 'gilded', 'mythic'];
export const ARMOR_GRADE_LABELS: Record<ArmorGrade, string> = {
  scrap: 'Scrap',
  alloy: 'Alloy',
  tempered: 'Tempered',
  gilded: 'Gilded',
  mythic: 'Mythic',
};
export const ARMOR_GRADE_TRIM_HEX: Record<ArmorGrade, string | null> = {
  scrap: null,
  alloy: '#cbd5e1',
  tempered: '#38bdf8',
  gilded: '#facc15',
  mythic: '#22d3ee',
};

export const ARMOR_SLOT_META: Record<ArmorSlotId, { name: string; label: string; theme: ThemeKey; desc: string }> = {
  boots: { name: 'Boots', label: 'Agility', theme: 'forest', desc: 'Move speed & 0.5s ledge recovery window.' },
  chestplate: { name: 'Chestplate', label: 'Poise', theme: 'office', desc: 'Reduces incoming knockback (max 18%).' },
  gauntlets: { name: 'Gauntlets', label: 'Impact', theme: 'sunset', desc: 'Boosts dash-smash & weapon knockback.' },
  core: { name: 'Core', label: 'Capacitor', theme: 'slate', desc: 'Trims Dash & skill cooldowns.' },
};

export const ARMOR_SUBSTATS: readonly { id: ArmorSubstatId; label: string }[] = [
  { id: 'pad_bounce', label: '+5% Pad Bounce' },
  { id: 'coin_gain', label: '+4% Coin Gain' },
  { id: 'xp_gain', label: '+3% XP Gain' },
  { id: 'slow_resist', label: '-5% Slow Duration' },
];

export function createDefaultArmor(): Record<ArmorSlotId, ArmorSlotState> {
  return {
    boots: { slot: 'boots', grade: 'scrap', substat: null },
    chestplate: { slot: 'chestplate', grade: 'scrap', substat: null },
    gauntlets: { slot: 'gauntlets', grade: 'scrap', substat: null },
    core: { slot: 'core', grade: 'scrap', substat: null },
  };
}

export function normalizeArmor(raw: unknown): Record<ArmorSlotId, ArmorSlotState> {
  const out = createDefaultArmor();
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, Partial<ArmorSlotState>>;
  for (const slot of ARMOR_SLOTS) {
    const entry = rec[slot];
    if (!entry) continue;
    const grade = ARMOR_GRADES.includes(entry.grade as ArmorGrade) ? (entry.grade as ArmorGrade) : 'scrap';
    const validSub = ARMOR_SUBSTATS.some((s) => s.id === entry.substat)
      ? (entry.substat as ArmorSubstatId)
      : null;
    out[slot] = { slot, grade, substat: validSub };
  }
  return out;
}

export function getArmorGradeIndex(grade: ArmorGrade): number {
  return Math.max(0, ARMOR_GRADES.indexOf(grade));
}

export function getArmorGradeCost(nextGrade: ArmorGrade): {
  coins: number;
  materialGrade: MaterialGrade;
  materialCount: number;
} {
  switch (nextGrade) {
    case 'alloy':
      return { coins: 90, materialGrade: 'scrap', materialCount: 3 };
    case 'tempered':
      return { coins: 180, materialGrade: 'scrap', materialCount: 6 };
    case 'gilded':
      return { coins: 300, materialGrade: 'refined', materialCount: 2 };
    case 'mythic':
      return { coins: 500, materialGrade: 'pristine', materialCount: 2 };
    default:
      return { coins: 0, materialGrade: 'scrap', materialCount: 0 };
  }
}

// Weapon Forge (Grade I → Grade V)
export const WEAPON_FORGE_THEME: Record<BrawlWeaponId, ThemeKey> = {
  rocket_launcher: 'sunset',
  knockback_pistol: 'office',
  tile_breaker: 'slate',
  bumper_drone: 'city',
  lasso_swap: 'city',
  gravity_well: 'slate',
  pinball_pad: 'forest',
  frost_skates: 'forest',
};

export function createDefaultWeaponGrades(): Record<BrawlWeaponId, WeaponGrade> {
  const out = {} as Record<BrawlWeaponId, WeaponGrade>;
  for (const id of Object.keys(BRAWL_WEAPONS) as BrawlWeaponId[]) out[id] = 1;
  return out;
}

export function normalizeWeaponGrades(raw: unknown): Record<BrawlWeaponId, WeaponGrade> {
  const out = createDefaultWeaponGrades();
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, unknown>;
  for (const id of Object.keys(BRAWL_WEAPONS) as BrawlWeaponId[]) {
    const v = Number(rec[id]);
    if (Number.isFinite(v)) {
      out[id] = Math.max(1, Math.min(5, Math.floor(v))) as WeaponGrade;
    }
  }
  return out;
}

export function getWeaponGradeCost(nextGrade: WeaponGrade): {
  coins: number;
  materialGrade: MaterialGrade;
  materialCount: number;
} {
  if (nextGrade === 2) return { coins: 80, materialGrade: 'scrap', materialCount: 3 };
  if (nextGrade === 3) return { coins: 160, materialGrade: 'scrap', materialCount: 6 };
  if (nextGrade === 4) return { coins: 260, materialGrade: 'refined', materialCount: 2 };
  if (nextGrade === 5) return { coins: 420, materialGrade: 'pristine', materialCount: 2 };
  return { coins: 0, materialGrade: 'scrap', materialCount: 0 };
}

export function getWeaponGradeStats(weaponId: BrawlWeaponId, gradeRaw: number) {
  const g = Math.max(1, Math.min(5, Math.floor(gradeRaw || 1)));
  const step = g - 1;
  return {
    grade: g as WeaponGrade,
    extraAmmo: (weaponId === 'knockback_pistol' || weaponId === 'pinball_pad') && g >= 3 ? 1 : 0,
    speedMult: Number((1 + step * 0.06).toFixed(2)),
    powerMult: Number((1 + step * 0.06).toFixed(2)),
    radiusMult: Number((1 + step * 0.05).toFixed(2)),
    durBonusSec: Number((step * 0.15).toFixed(2)),
  };
}

// 3 Socketable Runes (ONLY the 3 approved — see FUTURE_UPDATES.md for parked ones)
export const RUNE_IDS: readonly RuneId[] = ['impact_rune', 'edge_runner', 'scavenger'];

export const RUNE_DEFS: Record<
  RuneId,
  {
    id: RuneId;
    name: string;
    description: string;
    craftCoins: number;
    theme: ThemeKey;
    materialGrade: MaterialGrade;
    materialCount: number;
    colorHex: string;
  }
> = {
  impact_rune: {
    id: 'impact_rune',
    name: 'Impact Rune',
    description: 'Dash-smashing an enemy trims all active skill cooldowns by 0.8s.',
    craftCoins: 180,
    theme: 'sunset',
    materialGrade: 'refined',
    materialCount: 1,
    colorHex: '#fb7185',
  },
  edge_runner: {
    id: 'edge_runner',
    name: 'Edge Runner',
    description: 'Recovering during the 0.5s ring-fall window grants 1.0s knockback immunity.',
    craftCoins: 180,
    theme: 'forest',
    materialGrade: 'refined',
    materialCount: 1,
    colorHex: '#4ade80',
  },
  scavenger: {
    id: 'scavenger',
    name: 'Scavenger',
    description: 'Floor pickups auto-magnetize from +1.6m wider radius.',
    craftCoins: 160,
    theme: 'city',
    materialGrade: 'scrap',
    materialCount: 6,
    colorHex: '#38bdf8',
  },
};

export function getUnlockedRuneSocketCount(level: number, prestige: number): number {
  if (prestige >= 1) return 3;
  let count = 0;
  for (const req of RUNE_SOCKET_UNLOCK_LEVELS) {
    if (level >= req) count++;
  }
  return count;
}

export function computeCombatModifiers(params: {
  armor: Record<ArmorSlotId, ArmorSlotState>;
  equippedRunes: Array<RuneId | null>;
  prestige: number;
}): ComputedCombatModifiers {
  const bootsIdx = getArmorGradeIndex(params.armor.boots.grade);
  const chestIdx = getArmorGradeIndex(params.armor.chestplate.grade);
  const gauntIdx = getArmorGradeIndex(params.armor.gauntlets.grade);
  const coreIdx = getArmorGradeIndex(params.armor.core.grade);

  const chestPoise = Math.min(0.18, chestIdx * 0.045);
  const prestigePoise = params.prestige >= 2 ? 0.08 : 0;
  const knockbackResist = Number(Math.min(0.24, chestPoise + prestigePoise).toFixed(3));

  let padBounceMult = 1.0;
  let coinGainMult = params.prestige >= 2 ? 1.15 : 1.0;
  let xpGainMult = 1.0;
  let slowResistMult = 1.0;
  let maxGradeIdx = 0;
  for (const slot of ARMOR_SLOTS) {
    const st = params.armor[slot];
    const gIdx = getArmorGradeIndex(st.grade);
    if (gIdx > maxGradeIdx) maxGradeIdx = gIdx;
    if (st.substat === 'pad_bounce') padBounceMult += 0.05;
    if (st.substat === 'coin_gain') coinGainMult += 0.04;
    if (st.substat === 'xp_gain') xpGainMult += 0.03;
    if (st.substat === 'slow_resist') slowResistMult -= 0.05;
  }

  const runeSet = new Set(params.equippedRunes.filter((r): r is RuneId => Boolean(r)));
  const hasScavenger = runeSet.has('scavenger');
  const maxGrade = ARMOR_GRADES[maxGradeIdx] ?? 'scrap';

  return {
    moveSpeedMult: Number((1 + bootsIdx * 0.025).toFixed(3)),
    ledgeGraceBonusSec: Number((bootsIdx * 0.0375).toFixed(3)),
    knockbackResist,
    knockbackPowerMult: Number((1 + gauntIdx * 0.05).toFixed(3)),
    dashCdMult: Number((1 - coreIdx * 0.05).toFixed(3)),
    skillCdMult: Number((1 - coreIdx * 0.025).toFixed(3)),
    padBounceMult: Number(padBounceMult.toFixed(3)),
    slowResistMult: Number(Math.max(0.75, slowResistMult).toFixed(3)),
    coinGainMult: Number(coinGainMult.toFixed(3)),
    xpGainMult: Number(xpGainMult.toFixed(3)),
    pickupMagnetRadius: hasScavenger ? 1.6 : 0,
    maxSkillSlots: params.prestige >= 1 ? 4 : 3,
    hasImpactRune: runeSet.has('impact_rune'),
    hasEdgeRunner: runeSet.has('edge_runner'),
    hasScavenger,
    armorTrimHex: ARMOR_GRADE_TRIM_HEX[maxGrade],
  };
}
