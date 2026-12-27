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
      title: 'Score 5 grazes in Solo',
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
): DailyBountyProgress[] {
  return generateDailyBounties(utcDayIndex).map((def) => {
    const raw = Math.max(0, Math.floor(progressMap[def.id] ?? 0));
    const clamped = Math.min(def.target, raw);
    return {
      ...def,
      progress: clamped,
      completed: clamped >= def.target,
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
