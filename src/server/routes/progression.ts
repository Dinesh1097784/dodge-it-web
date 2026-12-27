import {
  buildDailyBountiesProgress,
  buildMasteryMap,
  COSMETIC_BY_ID,
  DAILY_VAULT_COIN_REWARD,
  DAILY_VAULT_SP_REWARD,
  generateDailyBounties,
  getRotatingTrialOffer,
  getStreakMultiplier,
  getWorldDropEvent,
  pickSoCloseHighlight,
  rollSupplyCrate,
  SECRET_ACHIEVEMENTS,
  STREAK_FREEZE_COST,
  TRIAL_CYCLE_MS,
  computeLevelInfo,
} from '@shared/progression.js';
import { THEME_KEYS } from '@shared/constants.js';
import type {
  ArenaPassportEntry,
  CosmeticCategory,
  CrateRewardResult,
  MatchRewardSummary,
  MatchRewardTelemetry,
  ProgressionSnapshot,
  SecretAchievementDef,
  SecretAchievementId,
  ThemeKey,
} from '@shared/types.js';
import { Hono } from 'hono';
import type { RedisStore, ServerDeps } from '../lib/deps.js';
import { dailyLbKey, userKey } from '../lib/keys.js';
import { sanitizeUsername } from '../lib/store.js';
import { decodeDisplayScore, getServerDayInfo } from '../lib/time.js';
import { getActiveStreak, parseUserHash } from '../lib/userState.js';
import { awardSkillPoints, getPlayerSkills } from './skills.js';

const SETTLED_TTL_SECONDS = 1800;

export interface StoredProgressionState {
  coins: number;
  xp: number;
  streakFreezes: number;
  winStreak: number;
  bestWinStreak: number;
  bountyDayIndex: number;
  bountyProgress: Record<string, number>;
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
  const bounties = buildDailyBountiesProgress(dayInfo.utcDayIndex, state.bountyProgress);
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
  if (crate.cosmeticId && COSMETIC_BY_ID[crate.cosmeticId] && !state.ownedCosmetics.includes(crate.cosmeticId)) {
    state.ownedCosmetics.push(crate.cosmeticId);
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

  let spDelta = Math.round(baseSp * dropSpMult * streakMultiplier) + safeBountyKos;
  let coinsDelta =
    Math.round(baseCoins * dropCoinMult * streakMultiplier) + safeBountyKos * 30;
  const xpDelta = Math.max(10, Math.round(baseXp * streakMultiplier));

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

  // Daily bounties
  const completedBounties = updateBountiesForMatch(state, dayInfo.utcDayIndex, telemetry, isBrawl);
  const bountyDefs = generateDailyBounties(dayInfo.utcDayIndex);
  for (const cid of completedBounties) {
    const def = bountyDefs.find((d) => d.id === cid);
    if (def) {
      spDelta += def.spReward;
      coinsDelta += def.coinReward;
    }
  }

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

  // Apply coin rewards before crate
  state.coins += coinsDelta;

  // Mystery Supply Crate roll
  const crateChance = levelCrateBoost
    ? 1.0
    : isBrawl
      ? telemetry.isWinner || placement === 1
        ? 0.55
        : 0.28
      : telemetry.isWinner
        ? 0.35
        : 0.15;
  let crate: CrateRewardResult | null = null;
  if (rng() < crateChance) {
    crate = rollSupplyCrate(
      rng,
      state.ownedCosmetics,
      state.streakFreezes > 0,
      worldDrop.id === 'golden_crown' || levelCrateBoost,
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
    soClose: snapshot.soClose,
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
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    const progression = await getProgressionSnapshot(deps, username);
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json({ ok: true, progression });
  });

  app.post('/brawl-reward', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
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

  app.post('/claim-vault', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first to claim the Daily Vault.' }, 401);
    }
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const state = await loadProgressionState(deps.redis, username, dayInfo.utcDayIndex);
    if (state.vaultClaimedDay === dayInfo.utcDayIndex) {
      return c.json({ ok: false, error: 'Daily Vault already claimed today.' }, 400);
    }
    const bounties = buildDailyBountiesProgress(dayInfo.utcDayIndex, state.bountyProgress);
    if (!bounties.every((b) => b.completed)) {
      return c.json({ ok: false, error: 'Complete all 3 Daily Bounties first.' }, 400);
    }
    state.vaultClaimedDay = dayInfo.utcDayIndex;
    state.coins += DAILY_VAULT_COIN_REWARD;
    const crate = rollSupplyCrate(
      Math.random,
      state.ownedCosmetics,
      state.streakFreezes > 0,
      true,
      true,
    );
    applyCrateReward(state, crate);
    await saveProgressionState(deps.redis, username, state);
    await awardSkillPoints(deps.redis, username, DAILY_VAULT_SP_REWARD + crate.spDelta);
    const snapshot = await getProgressionSnapshot(deps, username, nowMs);
    return c.json({ ok: true, crate, snapshot });
  });

  app.post('/buy', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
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
    if (def.crateOnly) {
      return c.json({ ok: false, error: 'This item only drops from Supply Crates.' }, 400);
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
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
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
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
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

  return app;
}
