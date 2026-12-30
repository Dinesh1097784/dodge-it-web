import {
  ARENA_MATERIALS,
  ARMOR_GRADES,
  ARMOR_REROLL_COST,
  ARMOR_SLOT_META,
  ARMOR_SLOTS,
  ARMOR_SUBSTATS,
  buildDailyBountiesProgress,
  buildMasteryMap,
  computeCombatModifiers,
  computeLevelInfo,
  COSMETIC_BY_ID,
  createDefaultArmor,
  createDefaultSkillLevels,
  createDefaultWeaponGrades,
  createEmptyMaterials,
  DAILY_VAULT_COIN_REWARD,
  DAILY_VAULT_SP_REWARD,
  generateDailyBounties,
  getArmorGradeCost,
  getArmorGradeIndex,
  getRotatingTrialOffer,
  getSkillUpgradeCost,
  getStreakMultiplier,
  getUnlockedRuneSocketCount,
  getWeaponGradeCost,
  getWorldDropEvent,
  MAX_PRESTIGE,
  MAX_SKILL_LEVEL,
  normalizeArmor,
  normalizeMaterials,
  normalizeSkillLevels,
  normalizeWeaponGrades,
  pickSoCloseHighlight,
  PRESTIGE_LEVEL_REQ,
  REFINE_RATIO,
  rollSupplyCrate,
  RUNE_DEFS,
  RUNE_IDS,
  SECRET_ACHIEVEMENTS,
  SKILL_MATERIAL_THEME,
  STREAK_FREEZE_COST,
  TRIAL_CYCLE_MS,
  WEAPON_FORGE_THEME,
} from '@shared/progression.js';
import { BRAWL_SKILL_IDS, BRAWL_WEAPONS } from '@shared/brawlConstants.js';
import { THEME_KEYS } from '@shared/constants.js';
import type {
  ArenaMaterialInventory,
  ArenaPassportEntry,
  ArmorGrade,
  ArmorSlotId,
  ArmorSlotState,
  BrawlSkillId,
  BrawlWeaponId,
  CosmeticCategory,
  CrateRewardResult,
  MaterialDropEntry,
  MaterialGrade,
  MatchRewardSummary,
  MatchRewardTelemetry,
  ProgressionSnapshot,
  RuneId,
  SecretAchievementDef,
  SecretAchievementId,
  StarterMilestoneReward,
  ThemeKey,
  WeaponGrade,
} from '@shared/types.js';
import { Hono } from 'hono';
import type { RedisStore, ServerDeps } from '../lib/deps.js';
import { dailyLbKey, userKey } from '../lib/keys.js';
import { sanitizeUsername } from '../lib/store.js';
import { decodeDisplayScore, getServerDayInfo } from '../lib/time.js';
import { getActiveStreak, parseUserHash } from '../lib/userState.js';
import { awardSkillPoints, getPlayerSkills, savePlayerSkills } from './skills.js';

const SETTLED_TTL_SECONDS = 1800;

export interface StoredProgressionState {
  coins: number;
  xp: number;
  streakFreezes: number;
  winStreak: number;
  bestWinStreak: number;
  bountyDayIndex: number;
  bountyProgress: Record<string, number>;
  bountyClaimed: Record<string, boolean>;
  vaultClaimedDay: number;
  ownedCosmetics: string[];
  equippedCrown: string | null;
  equippedTrail: string | null;
  equippedStamp: string | null;
  activeTrialCosmeticId: string | null;
  lastTrialEpoch: number;
  masteryPoints: Record<string, number>;
  passport: Record<ThemeKey, { runs: number; wins: number; bestScore: number }>;
  secretAchievements: Record<string, number>;
  prestige: number;
  skillLevels: Record<BrawlSkillId, number>;
  materials: ArenaMaterialInventory;
  armor: Record<ArmorSlotId, ArmorSlotState>;
  weaponGrades: Record<BrawlWeaponId, WeaponGrade>;
  ownedRunes: RuneId[];
  equippedRunes: Array<RuneId | null>;
  totalRunsCompleted: number;
  starterMilestoneLevel: number;
  guestClaimed: boolean;
}

function progKey(username: string): string {
  return `prog:user:${username.toLowerCase()}`;
}

function settledKey(username: string, matchId: string): string {
  return `prog:settled:${username.toLowerCase()}:${matchId}`;
}

function createEmptyPassport(): Record<ThemeKey, { runs: number; wins: number; bestScore: number }> {
  return {
    slate: { runs: 0, wins: 0, bestScore: 0 },
    forest: { runs: 0, wins: 0, bestScore: 0 },
    sunset: { runs: 0, wins: 0, bestScore: 0 },
    office: { runs: 0, wins: 0, bestScore: 0 },
    city: { runs: 0, wins: 0, bestScore: 0 },
  };
}

export function createDefaultProgressionState(utcDayIndex = 0): StoredProgressionState {
  return {
    coins: 0,
    xp: 0,
    streakFreezes: 0,
    winStreak: 0,
    bestWinStreak: 0,
    bountyDayIndex: utcDayIndex,
    bountyProgress: {},
    bountyClaimed: {},
    vaultClaimedDay: 0,
    ownedCosmetics: [],
    equippedCrown: null,
    equippedTrail: null,
    equippedStamp: null,
    activeTrialCosmeticId: null,
    lastTrialEpoch: -1,
    masteryPoints: {},
    passport: createEmptyPassport(),
    secretAchievements: {},
    prestige: 0,
    skillLevels: createDefaultSkillLevels(),
    materials: createEmptyMaterials(),
    armor: createDefaultArmor(),
    weaponGrades: createDefaultWeaponGrades(),
    ownedRunes: [],
    equippedRunes: [null, null, null],
    totalRunsCompleted: 0,
    starterMilestoneLevel: 0,
    guestClaimed: false,
  };
}

export async function loadProgressionState(
  redis: RedisStore,
  username: string,
  utcDayIndex: number,
): Promise<StoredProgressionState> {
  const clean = sanitizeUsername(username);
  if (!clean) return createDefaultProgressionState(utcDayIndex);
  const raw = await redis.get(progKey(clean));
  const def = createDefaultProgressionState(utcDayIndex);
  if (!raw) return def;
  try {
    const p = JSON.parse(raw) as Partial<StoredProgressionState>;
    const passport = createEmptyPassport();
    if (p.passport && typeof p.passport === 'object') {
      for (const theme of THEME_KEYS) {
        const entry = (p.passport as Record<string, Partial<{ runs: number; wins: number; bestScore: number }>>)[theme];
        if (entry) {
          passport[theme] = {
            runs: Math.max(0, Math.floor(Number(entry.runs) || 0)),
            wins: Math.max(0, Math.floor(Number(entry.wins) || 0)),
            bestScore: Math.max(0, Math.floor(Number(entry.bestScore) || 0)),
          };
        }
      }
    }
    const sameDay = p.bountyDayIndex === utcDayIndex;
    return {
      coins: Math.max(0, Math.floor(Number(p.coins) || 0)),
      xp: Math.max(0, Math.floor(Number(p.xp) || 0)),
      streakFreezes: Math.max(0, Math.min(1, Math.floor(Number(p.streakFreezes) || 0))),
      winStreak: Math.max(0, Math.floor(Number(p.winStreak) || 0)),
      bestWinStreak: Math.max(0, Math.floor(Number(p.bestWinStreak) || 0)),
      bountyDayIndex: utcDayIndex,
      bountyProgress: sameDay && p.bountyProgress && typeof p.bountyProgress === 'object' ? { ...p.bountyProgress } : {},
      bountyClaimed: sameDay && p.bountyClaimed && typeof p.bountyClaimed === 'object' ? { ...p.bountyClaimed } : {},
      vaultClaimedDay: typeof p.vaultClaimedDay === 'number' ? p.vaultClaimedDay : 0,
      ownedCosmetics: Array.isArray(p.ownedCosmetics)
        ? Array.from(new Set(p.ownedCosmetics.filter((id): id is string => typeof id === 'string' && Boolean(COSMETIC_BY_ID[id]))))
        : [],
      equippedCrown: typeof p.equippedCrown === 'string' ? p.equippedCrown : null,
      equippedTrail: typeof p.equippedTrail === 'string' ? p.equippedTrail : null,
      equippedStamp: typeof p.equippedStamp === 'string' ? p.equippedStamp : null,
      activeTrialCosmeticId: typeof p.activeTrialCosmeticId === 'string' ? p.activeTrialCosmeticId : null,
      lastTrialEpoch: typeof p.lastTrialEpoch === 'number' ? p.lastTrialEpoch : -1,
      masteryPoints: p.masteryPoints && typeof p.masteryPoints === 'object' ? { ...p.masteryPoints } : {},
      passport,
      secretAchievements: p.secretAchievements && typeof p.secretAchievements === 'object' ? { ...p.secretAchievements } : {},
      prestige: typeof p.prestige === 'number' && Number.isFinite(p.prestige) ? Math.max(0, Math.min(MAX_PRESTIGE, Math.floor(p.prestige))) : 0,
      skillLevels: normalizeSkillLevels(p.skillLevels),
      materials: normalizeMaterials(p.materials),
      armor: normalizeArmor(p.armor),
      weaponGrades: normalizeWeaponGrades(p.weaponGrades),
      ownedRunes: Array.isArray(p.ownedRunes)
        ? Array.from(new Set(p.ownedRunes.filter((r): r is RuneId => RUNE_IDS.includes(r as RuneId))))
        : [],
      equippedRunes: [0, 1, 2].map((idx) => {
        const val = Array.isArray(p.equippedRunes) ? p.equippedRunes[idx] : null;
        return typeof val === 'string' && RUNE_IDS.includes(val as RuneId) ? (val as RuneId) : null;
      }),
      totalRunsCompleted: Math.max(0, Math.floor(Number(p.totalRunsCompleted) || 0)),
      starterMilestoneLevel: Math.max(0, Math.min(3, Math.floor(Number(p.starterMilestoneLevel) || 0))),
      guestClaimed: Boolean(p.guestClaimed),
    };
  } catch {
    return def;
  }
}

export async function saveProgressionState(
  redis: RedisStore,
  username: string,
  state: StoredProgressionState,
): Promise<void> {
  const clean = sanitizeUsername(username);
  if (!clean) return;
  await redis.set(progKey(clean), JSON.stringify(state));
}

export async function consumeStreakFreezeIfNeeded(
  redis: RedisStore,
  username: string,
  utcDayIndex: number,
): Promise<number> {
  const state = await loadProgressionState(redis, username, utcDayIndex);
  return state.streakFreezes;
}

export async function decrementStreakFreeze(
  redis: RedisStore,
  username: string,
  utcDayIndex: number,
): Promise<void> {
  const state = await loadProgressionState(redis, username, utcDayIndex);
  if (state.streakFreezes > 0) {
    state.streakFreezes = Math.max(0, state.streakFreezes - 1);
    await saveProgressionState(redis, username, state);
  }
}

async function checkIsYesterdayWinner(
  redis: RedisStore,
  currentDay: number,
  username: string | null,
): Promise<boolean> {
  if (!username || currentDay <= 1) return false;
  const yDay = currentDay - 1;
  let bestUser: string | null = null;
  let bestScore = -1;
  for (const tier of ['hard', 'medium', 'easy'] as const) {
    const top = await redis.zRange(dailyLbKey(yDay, tier), 0, 0, { by: 'rank', reverse: true });
    if (top.length > 0 && top[0]) {
      const score = decodeDisplayScore(top[0].score);
      if (score > bestScore) {
        bestScore = score;
        bestUser = top[0].member;
      }
    }
  }
  return Boolean(bestUser && bestUser.toLowerCase() === username.toLowerCase());
}

function buildPassportArray(state: StoredProgressionState): ArenaPassportEntry[] {
  return THEME_KEYS.map((theme) => {
    const p = state.passport[theme] ?? { runs: 0, wins: 0, bestScore: 0 };
    return {
      theme,
      runs: p.runs,
      wins: p.wins,
      bestScore: p.bestScore,
      stamped: p.runs >= 3 || p.wins >= 1 || p.bestScore >= 300,
    };
  });
}

function hydrateSnapshot(
  username: string | null,
  state: StoredProgressionState,
  skillPoints: number,
  careerScore: number,
  streak: number,
  isDailyWinner: boolean,
  nowMs: number,
): ProgressionSnapshot {
  const dayInfo = getServerDayInfo(nowMs);
  const lvl = computeLevelInfo(state.xp);
  const worldDrop = getWorldDropEvent(nowMs);
  const bounties = buildDailyBountiesProgress(dayInfo.utcDayIndex, state.bountyProgress, state.bountyClaimed);
  const vaultClaimed = state.vaultClaimedDay === dayInfo.utcDayIndex;
  const vaultReady = !vaultClaimed && bounties.length > 0 && bounties.every((b) => b.completed);
  const mastery = buildMasteryMap(state.masteryPoints);
  const passport = buildPassportArray(state);
  const secretAchievements = Object.entries(state.secretAchievements)
    .filter(([id]) => Boolean(SECRET_ACHIEVEMENTS[id as SecretAchievementId]))
    .map(([id, unlockedAtMs]) => ({
      ...SECRET_ACHIEVEMENTS[id as SecretAchievementId],
      unlockedAtMs,
    }));

  const soClose = pickSoCloseHighlight({
    level: lvl.level,
    currentLevelXp: lvl.currentLevelXp,
    nextLevelXp: lvl.nextLevelXp,
    bounties,
    vaultClaimed,
    winStreak: state.winStreak,
    mastery,
    passport,
  });

  const unlockedRuneSockets = getUnlockedRuneSocketCount(lvl.level, state.prestige);
  const combatModifiers = computeCombatModifiers({
    armor: state.armor,
    equippedRunes: state.equippedRunes,
    prestige: state.prestige,
  });

  return {
    username,
    skillPoints: Math.max(0, Math.floor(skillPoints)),
    coins: state.coins,
    xp: state.xp,
    level: lvl.level,
    currentLevelXp: lvl.currentLevelXp,
    nextLevelXp: lvl.nextLevelXp,
    levelProgressPct: lvl.levelProgressPct,
    careerScore,
    streak,
    streakMultiplier: getStreakMultiplier(streak),
    streakFreezes: state.streakFreezes,
    winStreak: state.winStreak,
    bestWinStreak: state.bestWinStreak,
    isDailyWinner,
    worldDrop,
    bounties,
    vaultReady,
    vaultClaimed,
    ownedCosmetics: state.ownedCosmetics,
    equippedCrown: state.equippedCrown,
    equippedTrail: state.equippedTrail,
    equippedStamp: state.equippedStamp,
    trialOffer: getRotatingTrialOffer(nowMs, state.ownedCosmetics),
    activeTrialCosmeticId: state.activeTrialCosmeticId,
    mastery,
    passport,
    secretAchievements,
    soClose,
    prestige: state.prestige,
    maxSkillSlots: combatModifiers.maxSkillSlots,
    canAscend: state.prestige < MAX_PRESTIGE && lvl.level >= PRESTIGE_LEVEL_REQ,
    skillLevels: state.skillLevels,
    materials: state.materials,
    armor: state.armor,
    weaponGrades: state.weaponGrades,
    ownedRunes: state.ownedRunes,
    equippedRunes: state.equippedRunes,
    unlockedRuneSockets,
    combatModifiers,
    starterRunsCompleted: Math.min(3, state.totalRunsCompleted || 0),
    starterMilestoneLevel: state.starterMilestoneLevel || 0,
  };
}

export async function getProgressionSnapshot(
  deps: Pick<ServerDeps, 'redis' | 'now'>,
  username: string | null | undefined,
  nowMsOverride?: number,
): Promise<ProgressionSnapshot> {
  const nowMs = nowMsOverride ?? deps.now();
  const dayInfo = getServerDayInfo(nowMs);
  const clean = sanitizeUsername(username);
  if (!clean) {
    return hydrateSnapshot(
      null,
      createDefaultProgressionState(dayInfo.utcDayIndex),
      3,
      0,
      0,
      false,
      nowMs,
    );
  }
  const [state, skills, userHash, isDailyWinner] = await Promise.all([
    loadProgressionState(deps.redis, clean, dayInfo.utcDayIndex),
    getPlayerSkills(deps.redis, clean),
    deps.redis.hGetAll(userKey(clean)),
    checkIsYesterdayWinner(deps.redis, dayInfo.day, clean),
  ]);
  const userState = parseUserHash(userHash);
  const activeStreak = getActiveStreak(userState.streak, userState.lastDay, dayInfo.utcDayIndex);
  return hydrateSnapshot(
    clean,
    state,
    skills.skillPoints,
    userState.careerScore,
    activeStreak,
    isDailyWinner,
    nowMs,
  );
}

function applyCrateReward(
  state: StoredProgressionState,
  crate: CrateRewardResult,
): { spDelta: number; coinsDelta: number } {
  state.coins += crate.coinsDelta;
  if (crate.materialDrop) {
    state.materials[crate.materialDrop.theme][crate.materialDrop.grade] += crate.materialDrop.amount;
  }
  if (crate.streakFreezeGranted && state.streakFreezes < 1) {
    state.streakFreezes = 1;
  }
  return { spDelta: crate.spDelta, coinsDelta: crate.coinsDelta };
}

function updateBountiesForMatch(
  state: StoredProgressionState,
  utcDayIndex: number,
  telemetry: MatchRewardTelemetry,
  isBrawl: boolean,
): string[] {
  const defs = generateDailyBounties(utcDayIndex);
  const newlyCompleted: string[] = [];
  for (const def of defs) {
    const prev = Math.max(0, Math.floor(state.bountyProgress[def.id] ?? 0));
    if (prev >= def.target) continue;
    let inc = 0;
    if (def.metric === 'ko') inc = Math.max(0, telemetry.ko);
    else if (def.metric === 'survive_sec') inc = Math.max(0, Math.floor(telemetry.survivedSec));
    else if (def.metric === 'theme_run' && def.theme === telemetry.theme) inc = 1;
    else if (def.metric === 'pad_or_leap') {
      const leapUses = telemetry.skillStats?.hulk_leap ?? 0;
      inc = Math.max(0, (telemetry.padUses ?? 0) + leapUses);
    } else if (def.metric === 'absorb_hits') inc = Math.max(0, telemetry.absorbHits ?? 0);
    else if (def.metric === 'grazes') inc = Math.max(0, telemetry.grazes ?? 0);
    else if (def.metric === 'brawl_top3' && isBrawl && (telemetry.placement ?? 99) <= 3) inc = 1;

    if (inc > 0) {
      const next = Math.min(def.target, prev + inc);
      state.bountyProgress[def.id] = next;
      if (next >= def.target) {
        newlyCompleted.push(def.id);
      }
    }
  }
  return newlyCompleted;
}

async function settleCore(
  deps: Pick<ServerDeps, 'redis' | 'now'>,
  username: string,
  telemetry: MatchRewardTelemetry,
  isBrawl: boolean,
  streakAfterRun: number,
  streakFreezeUsed: boolean,
  nowMs: number,
  rng: () => number = Math.random,
): Promise<MatchRewardSummary> {
  const dayInfo = getServerDayInfo(nowMs);
  const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
  const skillsBefore = await getPlayerSkills(deps.redis, username);
  const userState = parseUserHash(await deps.redis.hGetAll(userKey(username)));
  const isDailyWinner = await checkIsYesterdayWinner(deps.redis, dayInfo.day, username);

  const worldDrop = getWorldDropEvent(nowMs);
  const streakMultiplier = getStreakMultiplier(streakAfterRun);
  const dropSpMult =
    isBrawl && (worldDrop.id === 'double_sp' || worldDrop.id === 'golden_crown') ? 2 : 1;
  const dropCoinMult = worldDrop.id === 'golden_crown' ? 2 : 1;

  const safeSurvived = Math.max(0, Math.min(600, Number(telemetry.survivedSec) || 0));
  const safeKo = Math.max(0, Math.min(30, Math.floor(Number(telemetry.ko) || 0)));
  const safeGrazes = Math.max(0, Math.min(200, Math.floor(Number(telemetry.grazes) || 0)));
  const safeBountyKos = Math.max(0, Math.min(10, Math.floor(Number(telemetry.bountyKos) || 0)));
  const totalPlayers = Math.max(2, Math.min(16, Math.floor(Number(telemetry.totalPlayers) || 8)));
  const placement = Math.max(1, Math.min(totalPlayers, Math.floor(Number(telemetry.placement) || totalPlayers)));
  const half = Math.ceil(totalPlayers / 2);

  let baseSp = 0;
  let baseCoins = 0;
  let baseXp = 0;

  if (isBrawl) {
    baseSp = placement === 1 ? 3 : placement <= half ? 2 : 1;
    const placementBonusCoins = placement === 1 ? 45 : placement <= 3 ? 25 : 10;
    const placementBonusXp = placement === 1 ? 90 : placement <= 3 ? 50 : 25;
    baseCoins = 20 + safeKo * 15 + placementBonusCoins;
    baseXp = Math.round(safeSurvived * 1.2 + safeKo * 35 + placementBonusXp);
  } else {
    // Solo Daily rewards
    baseSp = telemetry.isWinner ? 2 : safeSurvived >= 25 ? 1 : 0;
    baseCoins = (telemetry.isWinner ? 50 : 20) + safeGrazes * 3 + safeKo * 10;
    baseXp = Math.round(safeSurvived * 2 + safeGrazes * 8 + (telemetry.isWinner ? 80 : 20));
  }

  const modsBefore = computeCombatModifiers({
    armor: state.armor,
    equippedRunes: state.equippedRunes,
    prestige: state.prestige,
  });

  let spDelta = Math.round(baseSp * dropSpMult * streakMultiplier) + safeBountyKos;
  let coinsDelta =
    Math.round(baseCoins * dropCoinMult * streakMultiplier * modsBefore.coinGainMult) + safeBountyKos * 30;
  const xpDelta = Math.max(10, Math.round(baseXp * streakMultiplier * modsBefore.xpGainMult));

  // Level up check
  const prevLvl = computeLevelInfo(state.xp).level;
  state.xp += xpDelta;
  const nextLvl = computeLevelInfo(state.xp).level;
  const leveledUp = nextLvl > prevLvl;
  let levelUpSpBonus = 0;
  let levelUpCoinsBonus = 0;
  let levelCrateBoost = false;
  if (leveledUp) {
    const levelsGained = nextLvl - prevLvl;
    levelUpSpBonus = levelsGained * 2;
    levelUpCoinsBonus = levelsGained * 60;
    spDelta += levelUpSpBonus;
    coinsDelta += levelUpCoinsBonus;
    if (nextLvl % 3 === 0) levelCrateBoost = true;
  }

  // Win streak (Brawl)
  if (isBrawl) {
    if (telemetry.isWinner || placement === 1) {
      state.winStreak += 1;
      if (state.winStreak > state.bestWinStreak) state.bestWinStreak = state.winStreak;
    } else {
      state.winStreak = 0;
    }
  }

  // Daily bounties (progress saved now; rewards claimed explicitly via COLLECT on WANTED cards or auto-collected on Vault claim)
  const completedBounties = updateBountiesForMatch(state, dayInfo.utcDayIndex, telemetry, isBrawl);

  // Mastery points (skills & weapons)
  if (telemetry.skillStats && typeof telemetry.skillStats === 'object') {
    for (const [id, amt] of Object.entries(telemetry.skillStats)) {
      const add = Math.max(0, Math.min(20, Math.floor(Number(amt) || 0)));
      if (add > 0) state.masteryPoints[id] = (state.masteryPoints[id] ?? 0) + add;
    }
  }
  if (telemetry.weaponStats && typeof telemetry.weaponStats === 'object') {
    for (const [id, amt] of Object.entries(telemetry.weaponStats)) {
      const add = Math.max(0, Math.min(20, Math.floor(Number(amt) || 0)));
      if (add > 0) state.masteryPoints[id] = (state.masteryPoints[id] ?? 0) + add;
    }
  }

  // Arena Passport
  const validTheme: ThemeKey = (THEME_KEYS as readonly string[]).includes(telemetry.theme)
    ? telemetry.theme
    : 'slate';
  const pass = state.passport[validTheme] ?? { runs: 0, wins: 0, bestScore: 0 };
  pass.runs += 1;
  if (telemetry.isWinner || (isBrawl && placement === 1)) pass.wins += 1;
  pass.bestScore = Math.max(pass.bestScore, Math.max(0, Math.floor(Number(telemetry.score) || 0)));
  state.passport[validTheme] = pass;

  // Secret achievements
  const triggerSet = new Set<SecretAchievementId>(telemetry.secretTriggers ?? []);
  if ((telemetry.isWinner || (isBrawl && placement === 1)) && telemetry.noShieldLost) {
    triggerSet.add('untouchable');
  }
  if ((telemetry.edgeClutches ?? 0) >= 2) {
    triggerSet.add('edge_clutch');
  }
  if (safeBountyKos >= 1) {
    triggerSet.add('bounty_hunter');
  }
  if (isBrawl && state.winStreak >= 3) {
    triggerSet.add('hat_trick');
  }

  const newlyUnlockedSecrets: SecretAchievementDef[] = [];
  for (const sid of triggerSet) {
    const def = SECRET_ACHIEVEMENTS[sid];
    if (!def || state.secretAchievements[sid]) continue;
    state.secretAchievements[sid] = nowMs;
    newlyUnlockedSecrets.push(def);
    spDelta += def.spReward;
    coinsDelta += def.coinReward;
  }

  // Apply starter "First 3 Runs" milestone reward (fires exactly once per tier)
  state.totalRunsCompleted = (state.totalRunsCompleted || 0) + 1;
  let starterMilestone: StarterMilestoneReward | null = null;
  let starterCrateForce = false;
  if (state.totalRunsCompleted >= 1 && (state.starterMilestoneLevel || 0) < 1) {
    state.starterMilestoneLevel = 1;
    coinsDelta += 60;
    spDelta += 1;
    starterMilestone = { step: 1, total: 3, label: 'Starter Run 1/3', coins: 60, sp: 1, crateGranted: false };
  } else if (state.totalRunsCompleted >= 2 && (state.starterMilestoneLevel || 0) < 2) {
    state.starterMilestoneLevel = 2;
    coinsDelta += 90;
    spDelta += 1;
    starterMilestone = { step: 2, total: 3, label: 'Starter Run 2/3', coins: 90, sp: 1, crateGranted: false };
  } else if (state.totalRunsCompleted >= 3 && (state.starterMilestoneLevel || 0) < 3) {
    state.starterMilestoneLevel = 3;
    coinsDelta += 150;
    spDelta += 2;
    starterCrateForce = true;
    starterMilestone = { step: 3, total: 3, label: 'Starter Run 3/3 Complete', coins: 150, sp: 2, crateGranted: true };
  }

  // Apply coin rewards before crate
  state.coins += coinsDelta;

  // Arena Material drops (scaled by win/placement + Prestige II +15%)
  const materialDrops: MaterialDropEntry[] = [];
  const dropMult = state.prestige >= 2 ? 1.15 : 1.0;
  const baseScrap = (telemetry.isWinner || (isBrawl && placement === 1))
    ? 3
    : (isBrawl && placement <= 3) || safeSurvived >= 25
      ? 2
      : 1;
  const scrapAmt = Math.max(1, Math.round(baseScrap * dropMult));
  state.materials[validTheme].scrap += scrapAmt;
  materialDrops.push({
    theme: validTheme,
    name: ARENA_MATERIALS[validTheme].name,
    grade: 'scrap',
    amount: scrapAmt,
  });
  if ((telemetry.isWinner || (isBrawl && placement === 1)) && rng() < 0.45 * dropMult) {
    state.materials[validTheme].refined += 1;
    materialDrops.push({
      theme: validTheme,
      name: ARENA_MATERIALS[validTheme].name,
      grade: 'refined',
      amount: 1,
    });
  }

  // Mystery Supply Crate roll (NEVER granted for Custom rooms; guaranteed for matchmade Brawl wins, Top 3, or Starter Run 3/3; never grants cosmetics)
  const isCustomMatch = telemetry.mode === 'custom';
  const isBrawlWin = !isCustomMatch && isBrawl && (telemetry.isWinner || placement === 1);
  const isBrawlTop3 = !isCustomMatch && isBrawl && placement <= 3;
  const crateChance = isCustomMatch
    ? 0
    : levelCrateBoost || starterCrateForce || isBrawlWin || isBrawlTop3
      ? 1.0
      : isBrawl
        ? 0.35
        : telemetry.isWinner
          ? 0.35
          : 0.15;
  let crate: CrateRewardResult | null = null;
  if (crateChance > 0 && rng() < crateChance) {
    crate = rollSupplyCrate(
      rng,
      state.ownedCosmetics,
      state.streakFreezes > 0,
      isBrawlWin || worldDrop.id === 'golden_crown' || levelCrateBoost,
      false,
      validTheme,
    );
    const applied = applyCrateReward(state, crate);
    spDelta += applied.spDelta;
    coinsDelta += applied.coinsDelta;
  }

  // Consume 1-Match Free Trial after a match finishes
  if (state.activeTrialCosmeticId) {
    state.activeTrialCosmeticId = null;
  }

  await saveProgressionState(deps.redis, username, state);
  const updatedSkills = spDelta > 0 ? await awardSkillPoints(deps.redis, username, spDelta) : skillsBefore;
  const snapshot = hydrateSnapshot(
    username,
    state,
    updatedSkills ? updatedSkills.skillPoints : skillsBefore.skillPoints,
    userState.careerScore,
    streakAfterRun,
    isDailyWinner,
    nowMs,
  );

  return {
    matchId: telemetry.matchId,
    xpDelta,
    spDelta,
    coinsDelta,
    leveledUp,
    newLevel: nextLvl,
    levelUpSpBonus,
    levelUpCoinsBonus,
    streakMultiplier,
    streakFreezeUsed,
    completedBounties,
    newlyUnlockedSecrets,
    crate,
    starterMilestone,
    soClose: snapshot.soClose,
    materialDrops,
    snapshot,
  };
}

export async function settleSoloRunProgression(
  deps: Pick<ServerDeps, 'redis' | 'now'>,
  username: string,
  telemetry: MatchRewardTelemetry,
  streakAfterRun: number,
  streakFreezeUsed: boolean,
  nowMs?: number,
  rng?: () => number,
): Promise<MatchRewardSummary> {
  return settleCore(
    deps,
    username,
    telemetry,
    false,
    streakAfterRun,
    streakFreezeUsed,
    nowMs ?? deps.now(),
    rng,
  );
}

export async function settleBrawlMatchProgression(
  deps: Pick<ServerDeps, 'redis' | 'now'>,
  username: string,
  telemetry: MatchRewardTelemetry,
  nowMsOverride?: number,
  rng?: () => number,
): Promise<MatchRewardSummary | null> {
  const clean = sanitizeUsername(username);
  if (!clean) return null;
  const nowMs = nowMsOverride ?? deps.now();
  const matchId = telemetry.matchId?.trim();
  if (matchId) {
    const sKey = settledKey(clean, matchId);
    const already = await deps.redis.get(sKey);
    if (already) return null;
    await deps.redis.set(sKey, '1');
    await deps.redis.expire(sKey, SETTLED_TTL_SECONDS);
  }
  const dayInfo = getServerDayInfo(nowMs);
  const userState = parseUserHash(await deps.redis.hGetAll(userKey(clean)));
  const activeStreak = getActiveStreak(userState.streak, userState.lastDay, dayInfo.utcDayIndex);
  return settleCore(deps, clean, telemetry, true, activeStreak, false, nowMs, rng);
}

export function createProgressionRoutes(deps: ServerDeps): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    const progression = await getProgressionSnapshot(deps, username);
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json({ ok: true, progression });
  });

  app.post('/brawl-reward', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    }
    let body: Partial<MatchRewardTelemetry> = {};
    try {
      body = (await c.req.json()) as Partial<MatchRewardTelemetry>;
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const theme: ThemeKey = (THEME_KEYS as readonly string[]).includes(String(body.theme))
      ? (body.theme as ThemeKey)
      : 'slate';
    const reward = await settleBrawlMatchProgression(deps, username, {
      matchId: typeof body.matchId === 'string' ? body.matchId : undefined,
      mode: body.mode,
      theme,
      placement: typeof body.placement === 'number' ? body.placement : 8,
      totalPlayers: typeof body.totalPlayers === 'number' ? body.totalPlayers : 8,
      ko: typeof body.ko === 'number' ? body.ko : 0,
      survivedSec: typeof body.survivedSec === 'number' ? body.survivedSec : 0,
      score: typeof body.score === 'number' ? body.score : 0,
      isWinner: Boolean(body.isWinner || body.placement === 1),
      grazes: typeof body.grazes === 'number' ? Math.max(0, Math.min(200, Math.floor(body.grazes))) : 0,
      bountyKos: typeof body.bountyKos === 'number' ? body.bountyKos : 0,
      skillStats: body.skillStats,
      weaponStats: body.weaponStats,
      padUses: typeof body.padUses === 'number' ? body.padUses : 0,
      absorbHits: typeof body.absorbHits === 'number' ? body.absorbHits : 0,
      edgeClutches: typeof body.edgeClutches === 'number' ? body.edgeClutches : 0,
      noShieldLost: Boolean(body.noShieldLost),
      secretTriggers: Array.isArray(body.secretTriggers) ? body.secretTriggers : [],
    });
    if (!reward) {
      const progression = await getProgressionSnapshot(deps, username);
      return c.json({ ok: true, alreadySettled: true, progression });
    }
    return c.json({ ok: true, reward, progression: reward.snapshot });
  });

  app.post('/claim-bounty', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first to collect bounties.' }, 401);
    }
    let body: { bountyId?: unknown } = {};
    try {
      body = (await c.req.json()) as { bountyId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const bountyId = typeof body.bountyId === 'string' ? body.bountyId : '';
    if (!bountyId) {
      return c.json({ ok: false, error: 'Missing bountyId.' }, 400);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    const def = generateDailyBounties(dayInfo.utcDayIndex).find((d) => d.id === bountyId);
    if (!def) {
      return c.json({ ok: false, error: 'Bounty not found for today.' }, 404);
    }
    if ((state.bountyProgress[def.id] ?? 0) < def.target) {
      return c.json({ ok: false, error: 'Complete this bounty first.' }, 400);
    }
    if (state.bountyClaimed[def.id]) {
      return c.json({ ok: false, error: 'Bounty already collected.' }, 400);
    }
    state.bountyClaimed[def.id] = true;
    state.coins += def.coinReward;
    await saveProgressionState(deps.redis, username, state);
    await awardSkillPoints(deps.redis, username, def.spReward);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({
      ok: true,
      bountyId: def.id,
      spDelta: def.spReward,
      coinsDelta: def.coinReward,
      snapshot,
    });
  });

  app.post('/claim-guest', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Sign in first to sync guest progress.' }, 401);
    }
    let body: { runs?: unknown; xp?: unknown; coins?: unknown; sp?: unknown } = {};
    try {
      body = (await c.req.json()) as { runs?: unknown; xp?: unknown; coins?: unknown; sp?: unknown };
    } catch {
      body = {};
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    if (state.guestClaimed || (state.totalRunsCompleted || 0) >= 3) {
      const snapshot = await getProgressionSnapshot(deps, username, nowMs);
      return c.json({ ok: true, claimed: false, snapshot });
    }
    const safeRuns = Math.max(0, Math.min(3, Math.floor(Number(body.runs) || 0)));
    const safeXp = Math.max(0, Math.min(400, Math.floor(Number(body.xp) || 0)));
    const safeCoins = Math.max(0, Math.min(350, Math.floor(Number(body.coins) || 0)));
    const safeSp = Math.max(0, Math.min(4, Math.floor(Number(body.sp) || 0)));
    if (safeRuns === 0 && safeXp === 0 && safeCoins === 0 && safeSp === 0) {
      const snapshot = await getProgressionSnapshot(deps, username, nowMs);
      return c.json({ ok: true, claimed: false, snapshot });
    }
    state.guestClaimed = true;
    state.totalRunsCompleted = (state.totalRunsCompleted || 0) + safeRuns;
    state.starterMilestoneLevel = Math.max(state.starterMilestoneLevel || 0, Math.min(3, safeRuns));
    state.xp += safeXp;
    state.coins += safeCoins;
    await saveProgressionState(deps.redis, username, state);
    if (safeSp > 0) await awardSkillPoints(deps.redis, username, safeSp);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, claimed: true, xpAdded: safeXp, coinsAdded: safeCoins, spAdded: safeSp, snapshot });
  });

  app.post('/claim-vault', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first to claim the Daily Vault.' }, 401);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    if (state.vaultClaimedDay === dayInfo.utcDayIndex) {
      return c.json({ ok: false, error: 'Daily Vault already claimed today.' }, 400);
    }
    const bounties = buildDailyBountiesProgress(dayInfo.utcDayIndex, state.bountyProgress, state.bountyClaimed);
    if (!bounties.every((b) => b.completed)) {
      return c.json({ ok: false, error: 'Complete all 3 Daily Bounties first.' }, 400);
    }
    let extraSp = 0;
    let extraCoins = 0;
    for (const b of bounties) {
      if (!state.bountyClaimed[b.id]) {
        state.bountyClaimed[b.id] = true;
        extraSp += b.spReward;
        extraCoins += b.coinReward;
      }
    }
    state.vaultClaimedDay = dayInfo.utcDayIndex;
    state.coins += DAILY_VAULT_COIN_REWARD + extraCoins;
    const vaultTheme =
      THEME_KEYS[Math.floor(Math.random() * THEME_KEYS.length)] ?? 'slate';
    const crate = rollSupplyCrate(
      Math.random,
      state.ownedCosmetics,
      state.streakFreezes > 0,
      true,
      true,
      vaultTheme,
    );
    applyCrateReward(state, crate);
    await saveProgressionState(deps.redis, username, state);
    const totalVaultSp = DAILY_VAULT_SP_REWARD + extraSp + crate.spDelta;
    const totalVaultCoins = DAILY_VAULT_COIN_REWARD + extraCoins + crate.coinsDelta;
    await awardSkillPoints(deps.redis, username, DAILY_VAULT_SP_REWARD + extraSp + crate.spDelta);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, spDelta: totalVaultSp, coinsDelta: totalVaultCoins, crate, snapshot });
  });

  app.post('/buy', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first to buy items.' }, 401);
    }
    let body: { itemId?: unknown } = {};
    try {
      body = (await c.req.json()) as { itemId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const itemId = typeof body.itemId === 'string' ? body.itemId : '';
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);

    if (itemId === 'streak_freeze') {
      if (state.streakFreezes >= 1) {
        return c.json({ ok: false, error: 'You already hold 1 Streak Freeze.' }, 400);
      }
      if (state.coins < STREAK_FREEZE_COST) {
        return c.json(
          { ok: false, error: `Need ${STREAK_FREEZE_COST} Coins (you have ${state.coins}).` },
          400,
        );
      }
      state.coins -= STREAK_FREEZE_COST;
      state.streakFreezes = 1;
      await saveProgressionState(deps.redis, username, state);
      const snapshot = await getProgressionSnapshot(deps, username, nowMs);
      return c.json({ ok: true, snapshot });
    }

    const def = COSMETIC_BY_ID[itemId];
    if (!def) {
      return c.json({ ok: false, error: 'Unknown item.' }, 400);
    }
    if (state.ownedCosmetics.includes(def.id)) {
      return c.json({ ok: false, error: 'Already owned.' }, 400);
    }
    if (state.coins < def.cost) {
      return c.json(
        { ok: false, error: `Need ${def.cost} Coins (you have ${state.coins}).` },
        400,
      );
    }
    state.coins -= def.cost;
    state.ownedCosmetics.push(def.id);
    if (def.category === 'crown') state.equippedCrown = def.id;
    else if (def.category === 'trail') state.equippedTrail = def.id;
    else if (def.category === 'stamp') state.equippedStamp = def.id;
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/equip', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    }
    let body: { category?: unknown; cosmeticId?: unknown } = {};
    try {
      body = (await c.req.json()) as { category?: unknown; cosmeticId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const category = body.category as CosmeticCategory;
    if (category !== 'crown' && category !== 'trail' && category !== 'stamp') {
      return c.json({ ok: false, error: 'Invalid cosmetic category.' }, 400);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    const cosmeticId =
      body.cosmeticId === null || body.cosmeticId === '' ? null : String(body.cosmeticId);

    if (cosmeticId !== null) {
      const def = COSMETIC_BY_ID[cosmeticId];
      if (!def || def.category !== category) {
        return c.json({ ok: false, error: 'Cosmetic does not match category.' }, 400);
      }
      if (!state.ownedCosmetics.includes(cosmeticId)) {
        return c.json({ ok: false, error: 'Unlock this cosmetic first.' }, 400);
      }
    }

    if (category === 'crown') state.equippedCrown = cosmeticId;
    else if (category === 'trail') state.equippedTrail = cosmeticId;
    else state.equippedStamp = cosmeticId;

    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/trial', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first to activate a trial.' }, 401);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    const epoch = Math.floor(Math.max(0, nowMs) / TRIAL_CYCLE_MS);
    if (state.lastTrialEpoch === epoch && !state.activeTrialCosmeticId) {
      return c.json({ ok: false, error: 'You already used this rotation trial.' }, 400);
    }
    const offer = getRotatingTrialOffer(nowMs, state.ownedCosmetics);
    if (!offer) {
      return c.json({ ok: false, error: 'You already own every cosmetic!' }, 400);
    }
    state.activeTrialCosmeticId = offer.id;
    state.lastTrialEpoch = epoch;
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  // ---- Grindy Upgrade Suite Endpoints ----

  app.post('/skill-upgrade', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    let body: { skillId?: unknown } = {};
    try {
      body = (await c.req.json()) as { skillId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const skillId = body.skillId as BrawlSkillId;
    if (!BRAWL_SKILL_IDS.includes(skillId)) {
      return c.json({ ok: false, error: 'Unknown skill ID.' }, 400);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const [state, skills] = await Promise.all([
      loadProgressionState(deps.redis, username, dayInfo.utcDayIndex),
      getPlayerSkills(deps.redis, username),
    ]);
    const curLvl = state.skillLevels[skillId] ?? 1;
    if (curLvl >= MAX_SKILL_LEVEL) {
      return c.json({ ok: false, error: 'Skill is already max level (Lv 10).' }, 400);
    }
    const cost = getSkillUpgradeCost(curLvl);
    const theme = SKILL_MATERIAL_THEME[skillId];
    if (skills.skillPoints < cost.sp) {
      return c.json({ ok: false, error: `Need ${cost.sp} SP (you have ${skills.skillPoints}).` }, 400);
    }
    if (state.coins < cost.coins) {
      return c.json({ ok: false, error: `Need ${cost.coins} Coins (you have ${state.coins}).` }, 400);
    }
    if (cost.materialGrade && state.materials[theme][cost.materialGrade] < cost.materialCount) {
      return c.json(
        {
          ok: false,
          error: `Need ${cost.materialCount} ${cost.materialGrade} ${ARENA_MATERIALS[theme].name}.`,
        },
        400,
      );
    }
    skills.skillPoints -= cost.sp;
    state.coins -= cost.coins;
    if (cost.materialGrade) {
      state.materials[theme][cost.materialGrade] -= cost.materialCount;
    }
    state.skillLevels[skillId] = curLvl + 1;
    await Promise.all([
      savePlayerSkills(deps.redis, username, skills),
      saveProgressionState(deps.redis, username, state),
    ]);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, skillLevel: state.skillLevels[skillId], snapshot });
  });

  app.post('/materials/refine', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    let body: { theme?: unknown; fromGrade?: unknown } = {};
    try {
      body = (await c.req.json()) as { theme?: unknown; fromGrade?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const theme = body.theme as ThemeKey;
    const fromGrade = body.fromGrade as MaterialGrade;
    if (!(THEME_KEYS as readonly string[]).includes(theme)) {
      return c.json({ ok: false, error: 'Invalid arena theme.' }, 400);
    }
    if (fromGrade !== 'scrap' && fromGrade !== 'refined') {
      return c.json({ ok: false, error: 'Can only refine scrap or refined materials.' }, 400);
    }
    const toGrade: MaterialGrade = fromGrade === 'scrap' ? 'refined' : 'pristine';
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    if (state.materials[theme][fromGrade] < REFINE_RATIO) {
      return c.json(
        { ok: false, error: `Need ${REFINE_RATIO} ${fromGrade} ${ARENA_MATERIALS[theme].name}.` },
        400,
      );
    }
    state.materials[theme][fromGrade] -= REFINE_RATIO;
    state.materials[theme][toGrade] += 1;
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/armor/upgrade', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    let body: { slot?: unknown } = {};
    try {
      body = (await c.req.json()) as { slot?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const slot = body.slot as ArmorSlotId;
    if (!ARMOR_SLOTS.includes(slot)) {
      return c.json({ ok: false, error: 'Invalid armor slot.' }, 400);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    const cur = state.armor[slot];
    const curIdx = getArmorGradeIndex(cur.grade);
    if (curIdx >= ARMOR_GRADES.length - 1) {
      return c.json({ ok: false, error: 'Armor piece is already Mythic grade.' }, 400);
    }
    const nextGrade = ARMOR_GRADES[curIdx + 1] as ArmorGrade;
    const cost = getArmorGradeCost(nextGrade);
    const theme = ARMOR_SLOT_META[slot].theme;
    if (state.coins < cost.coins) {
      return c.json({ ok: false, error: `Need ${cost.coins} Coins.` }, 400);
    }
    if (state.materials[theme][cost.materialGrade] < cost.materialCount) {
      return c.json(
        { ok: false, error: `Need ${cost.materialCount} ${cost.materialGrade} ${ARENA_MATERIALS[theme].name}.` },
        400,
      );
    }
    state.coins -= cost.coins;
    state.materials[theme][cost.materialGrade] -= cost.materialCount;
    cur.grade = nextGrade;
    if (getArmorGradeIndex(nextGrade) >= 2 && !cur.substat) {
      cur.substat = ARMOR_SUBSTATS[Math.floor(Math.random() * ARMOR_SUBSTATS.length)].id;
    }
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/armor/reroll', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    let body: { slot?: unknown } = {};
    try {
      body = (await c.req.json()) as { slot?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const slot = body.slot as ArmorSlotId;
    if (!ARMOR_SLOTS.includes(slot)) {
      return c.json({ ok: false, error: 'Invalid armor slot.' }, 400);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    const cur = state.armor[slot];
    if (getArmorGradeIndex(cur.grade) < 2) {
      return c.json({ ok: false, error: 'Upgrade armor to Tempered+ to reroll substats.' }, 400);
    }
    if (state.coins < ARMOR_REROLL_COST) {
      return c.json({ ok: false, error: `Need ${ARMOR_REROLL_COST} Coins to reroll.` }, 400);
    }
    state.coins -= ARMOR_REROLL_COST;
    const pool = ARMOR_SUBSTATS.filter((s) => s.id !== cur.substat);
    cur.substat = pool[Math.floor(Math.random() * pool.length)].id;
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/weapon/upgrade', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    let body: { weaponId?: unknown } = {};
    try {
      body = (await c.req.json()) as { weaponId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const weaponId = body.weaponId as BrawlWeaponId;
    if (!BRAWL_WEAPONS[weaponId]) {
      return c.json({ ok: false, error: 'Unknown weapon ID.' }, 400);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    const curGrade = state.weaponGrades[weaponId] ?? 1;
    if (curGrade >= 5) {
      return c.json({ ok: false, error: 'Weapon is already Grade V.' }, 400);
    }
    const nextGrade = (curGrade + 1) as WeaponGrade;
    const cost = getWeaponGradeCost(nextGrade);
    const theme = WEAPON_FORGE_THEME[weaponId];
    if (state.coins < cost.coins) {
      return c.json({ ok: false, error: `Need ${cost.coins} Coins.` }, 400);
    }
    if (state.materials[theme][cost.materialGrade] < cost.materialCount) {
      return c.json(
        { ok: false, error: `Need ${cost.materialCount} ${cost.materialGrade} ${ARENA_MATERIALS[theme].name}.` },
        400,
      );
    }
    state.coins -= cost.coins;
    state.materials[theme][cost.materialGrade] -= cost.materialCount;
    state.weaponGrades[weaponId] = nextGrade;
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/rune/craft', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    let body: { runeId?: unknown } = {};
    try {
      body = (await c.req.json()) as { runeId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const runeId = body.runeId as RuneId;
    const def = RUNE_DEFS[runeId];
    if (!def) return c.json({ ok: false, error: 'Unknown rune ID.' }, 400);
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    if (state.ownedRunes.includes(runeId)) {
      return c.json({ ok: false, error: 'Rune already owned.' }, 400);
    }
    if (state.coins < def.craftCoins) {
      return c.json({ ok: false, error: `Need ${def.craftCoins} Coins.` }, 400);
    }
    if (state.materials[def.theme][def.materialGrade] < def.materialCount) {
      return c.json(
        { ok: false, error: `Need ${def.materialCount} ${def.materialGrade} ${ARENA_MATERIALS[def.theme].name}.` },
        400,
      );
    }
    state.coins -= def.craftCoins;
    state.materials[def.theme][def.materialGrade] -= def.materialCount;
    state.ownedRunes.push(runeId);
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/rune/equip', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    let body: { socketIndex?: unknown; runeId?: unknown } = {};
    try {
      body = (await c.req.json()) as { socketIndex?: unknown; runeId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const idx = Number(body.socketIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 2) {
      return c.json({ ok: false, error: 'Socket index must be 0, 1, or 2.' }, 400);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    const lvl = computeLevelInfo(state.xp).level;
    const unlocked = getUnlockedRuneSocketCount(lvl, state.prestige);
    if (idx >= unlocked) {
      return c.json({ ok: false, error: 'This Rune Socket is still locked.' }, 400);
    }
    const runeId = body.runeId === null || body.runeId === '' ? null : (body.runeId as RuneId);
    if (runeId !== null) {
      if (!RUNE_DEFS[runeId] || !state.ownedRunes.includes(runeId)) {
        return c.json({ ok: false, error: 'Craft this Rune first.' }, 400);
      }
      // Prevent duplicating same rune across two sockets
      for (let i = 0; i < 3; i++) {
        if (i !== idx && state.equippedRunes[i] === runeId) state.equippedRunes[i] = null;
      }
    }
    state.equippedRunes[idx] = runeId;
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  app.post('/prestige/ascend', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Pick a username first.' }, 401);
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    if (state.prestige >= MAX_PRESTIGE) {
      return c.json({ ok: false, error: 'Already at max Prestige (II).' }, 400);
    }
    const lvl = computeLevelInfo(state.xp).level;
    if (lvl < PRESTIGE_LEVEL_REQ) {
      return c.json(
        { ok: false, error: `Reach Level ${PRESTIGE_LEVEL_REQ} to ascend (currently Lv ${lvl}).` },
        400,
      );
    }
    state.prestige += 1;
    state.xp = 0; // Reset Account Level to 1 while keeping ALL gear, skills, cosmetics, materials, mastery & runes
    await saveProgressionState(deps.redis, username, state);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, snapshot });
  });

  return app;
}
