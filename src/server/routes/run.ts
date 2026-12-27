import { updateCareerState } from '@shared/career.js';
import {
  DAILY_LB_TTL_SECONDS,
  RUN_TOKEN_TTL_SECONDS,
} from '@shared/constants.js';
import type {
  DailyAttemptedByTier,
  LeaderboardRow,
  RealtimeLeaderboardPayload,
  RunStartResponse,
  RunSubmitResponse,
  Tier,
} from '@shared/types.js';
import { Hono } from 'hono';
import type { ServerDeps } from '../lib/deps.js';
import {
  careerLbKey,
  dailyAttemptedKey,
  dailyLbKey,
  realtimeChannelName,
  realtimeThrottleKey,
  runTokenKey,
  runTokenUsedKey,
  statsKey,
  userKey,
} from '../lib/keys.js';
import {
  decodeDisplayScore,
  encodeDailyScore,
  getMsSinceDayStart,
  getServerDayInfo,
  MS_PER_DAY,
} from '../lib/time.js';
import {
  advanceArenaProgress,
  computeNextStreakWithFreeze,
  getDailySubmitCountForDay,
  parseUserHash,
  pickHigherRank,
  serializeUserHash,
} from '../lib/userState.js';
import {
  consumeStreakFreezeIfNeeded,
  decrementStreakFreeze,
  settleSoloRunProgression,
} from './progression.js';
import {
  isValidTier,
  type RunTokenRecord,
  validateRunAntiCheat,
  validateRunStartBody,
  validateRunSubmitShape,
} from '../lib/validate.js';

const REALTIME_THROTTLE_MS = 1000;

function parseRunToken(raw: string): RunTokenRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<RunTokenRecord>;
    if (
      typeof parsed.user === 'string' &&
      parsed.user.length > 0 &&
      typeof parsed.startMs === 'number' &&
      Number.isFinite(parsed.startMs) &&
      typeof parsed.day === 'number' &&
      Number.isInteger(parsed.day) &&
      parsed.day >= 1 &&
      isValidTier(parsed.tier)
    ) {
      return {
        user: parsed.user,
        startMs: parsed.startMs,
        day: parsed.day,
        tier: parsed.tier,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function publishRealtimeTop10(
  deps: ServerDeps,
  day: number,
  tier: Tier,
  lbKey: string,
  nowMs: number,
): Promise<void> {
  try {
    const throttleKey = realtimeThrottleKey(day, tier);
    const lastPubRaw = await deps.redis.get(throttleKey);
    const lastPubMs = lastPubRaw ? Number(lastPubRaw) : 0;
    if (Number.isFinite(lastPubMs) && lastPubMs > 0 && nowMs - lastPubMs < REALTIME_THROTTLE_MS) {
      return;
    }

    await deps.redis.set(throttleKey, String(nowMs));
    await deps.redis.expire(throttleKey, 5);

    const [topEntries, totalPlayers] = await Promise.all([
      deps.redis.zRange(lbKey, 0, 9, {
        by: 'rank',
        reverse: true,
      }),
      deps.redis.zCard(lbKey),
    ]);
    const top10: LeaderboardRow[] = topEntries.map((entry, idx) => ({
      rank: idx + 1,
      username: entry.member,
      score: decodeDisplayScore(entry.score),
      isCaller: false,
    }));

    const payload: RealtimeLeaderboardPayload = {
      day,
      tier,
      top10,
      totalPlayers,
      updatedAtMs: nowMs,
    };

    await deps.realtime.send(realtimeChannelName(day, tier), payload);
  } catch {
    // Realtime broadcast failures should never break run submission.
  }
}

export function createRunRoutes(deps: ServerDeps): Hono {
  const router = new Hono();

  router.post('/start', async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const parsed = validateRunStartBody(rawBody);
    if (!parsed.ok) {
      return c.json({ ok: false, error: parsed.error }, 400);
    }

    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    if (!username) {
      const guestRes: RunStartResponse = {
        ok: false,
        guest: true,
        error: 'Log in to save your score',
      };
      return c.json(guestRes, 200);
    }

    const nowMs = deps.now();
    const { day } = getServerDayInfo(nowMs);
    const token = deps.uuid();
    const tokenKey = runTokenKey(token);
    const record: RunTokenRecord = {
      user: username,
      startMs: nowMs,
      day,
      tier: parsed.data.tier,
    };

    await deps.redis.set(tokenKey, JSON.stringify(record));
    await deps.redis.expire(tokenKey, RUN_TOKEN_TTL_SECONDS);
    await deps.redis.hIncrBy(statsKey(day), 'runsStarted', 1);

    const res: RunStartResponse = {
      ok: true,
      token,
      day,
      tier: parsed.data.tier,
      expiresInSeconds: RUN_TOKEN_TTL_SECONDS,
    };
    return c.json(res, 200);
  });

  router.post('/submit', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Authentication required' }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const parsed = validateRunSubmitShape(rawBody);
    if (!parsed.ok) {
      console.warn('[run/submit] rejected:', username, parsed.error);
      return c.json({ ok: false, error: parsed.error }, 400);
    }
    const body = parsed.data;

    const tokenKey = runTokenKey(body.token);
    const rawToken = await deps.redis.get(tokenKey);
    if (!rawToken) {
      console.warn('[run/submit] rejected:', username, 'Invalid or expired run token');
      return c.json({ ok: false, error: 'Invalid or expired run token' }, 400);
    }

    const tokenRecord = parseRunToken(rawToken);
    if (!tokenRecord) {
      await deps.redis.del(tokenKey);
      console.warn('[run/submit] rejected:', username, 'Malformed run token');
      return c.json({ ok: false, error: 'Malformed run token' }, 400);
    }

    if (tokenRecord.user !== username) {
      console.warn('[run/submit] rejected:', username, 'Run token belongs to another user');
      return c.json({ ok: false, error: 'Run token belongs to another user' }, 403);
    }

    // Atomically claim and consume the one-time token before mutating leaderboard or user state.
    const usedKey = runTokenUsedKey(body.token);
    const uses = await deps.redis.hIncrBy(usedKey, 'c', 1);
    await deps.redis.expire(usedKey, RUN_TOKEN_TTL_SECONDS);
    await deps.redis.del(tokenKey);
    if (uses !== 1) {
      console.warn('[run/submit] rejected:', username, 'Run token already used');
      return c.json({ ok: false, error: 'Run token already used' }, 400);
    }

    const nowMs = deps.now();
    const submissionDay = tokenRecord.day;
    const uKey = userKey(username);
    const userState = parseUserHash(await deps.redis.hGetAll(uKey));
    const dailySubmitCount = getDailySubmitCountForDay(
      userState.dailySubmits,
      submissionDay,
    );

    const antiCheat = validateRunAntiCheat(body, {
      tokenRecord,
      unlockedArenaLevel: userState.arenaProgress[body.tier],
      dailySubmitCount,
      nowMs,
    });
    if (!antiCheat.ok) {
      console.warn('[run/submit] rejected:', username, antiCheat.status, antiCheat.error);
      return c.json({ ok: false, error: antiCheat.error }, antiCheat.status as 400 | 403 | 429);
    }

    const currentDayInfo = getServerDayInfo(nowMs);
    const msSinceDayStart =
      currentDayInfo.day === submissionDay ? getMsSinceDayStart(nowMs) : MS_PER_DAY - 1;
    const encodedScore = encodeDailyScore(body.score, msSinceDayStart);

    const attKey = dailyAttemptedKey(submissionDay, username, body.tier);
    const alreadyAttempted = Boolean(await deps.redis.get(attKey));

    let dailyStatus: 'counted' | 'died_first_run' | 'friendly' = 'counted';
    let nextDailyAttempted = alreadyAttempted;
    let shouldWriteDaily = false;

    if (!alreadyAttempted) {
      if (body.victory) {
        dailyStatus = 'counted';
        shouldWriteDaily = true;
        if (body.arenaLevel >= 5) {
          nextDailyAttempted = true;
          await deps.redis.set(attKey, '1');
          await deps.redis.expire(attKey, DAILY_LB_TTL_SECONDS);
        }
      } else {
        dailyStatus = 'died_first_run';
        shouldWriteDaily = true;
        nextDailyAttempted = true;
        await deps.redis.set(attKey, '1');
        await deps.redis.expire(attKey, DAILY_LB_TTL_SECONDS);
      }
    } else {
      dailyStatus = 'friendly';
      shouldWriteDaily = false;
      nextDailyAttempted = true;
    }

    const lbKey = dailyLbKey(submissionDay, body.tier);
    const prevEncoded = await deps.redis.zScore(lbKey, username);
    const hasPrevDaily = prevEncoded !== undefined && prevEncoded !== null;
    const prevDailyBest = hasPrevDaily ? decodeDisplayScore(prevEncoded) : 0;
    const isNewDailyBest = shouldWriteDaily && (!hasPrevDaily || body.score > prevDailyBest);

    if (isNewDailyBest) {
      await deps.redis.zAdd(lbKey, { member: username, score: encodedScore });
      await deps.redis.expire(lbKey, DAILY_LB_TTL_SECONDS);
    }
    const dailyBest = isNewDailyBest ? body.score : prevDailyBest;

    const [totalDaily, ascRank] = await Promise.all([
      deps.redis.zCard(lbKey),
      deps.redis.zRank(lbKey, username),
    ]);
    const dailyRank =
      ascRank !== undefined && ascRank !== null ? totalDaily - ascRank : null;

    const availableFreezes = await consumeStreakFreezeIfNeeded(
      deps.redis,
      username,
      currentDayInfo.utcDayIndex,
    );
    const nextStreak = computeNextStreakWithFreeze(
      userState.streak,
      userState.lastDay,
      currentDayInfo.utcDayIndex,
      availableFreezes,
    );
    if (nextStreak.freezeUsed) {
      await decrementStreakFreeze(deps.redis, username, currentDayInfo.utcDayIndex);
    }
    const nextArenaProgress = advanceArenaProgress(
      userState.arenaProgress,
      body.tier,
      body.arenaLevel,
      body.victory,
    );

    // Non-additive career score update (Math.max of exact finalScore per (theme, arenaLevel) slot).
    const careerResult = updateCareerState(userState.careerSlots, {
      theme: body.theme,
      arenaLevel: body.arenaLevel,
      tier: body.tier,
      botLevel: body.botLevel,
      finalScore: body.score,
      victory: body.victory,
    });

    const nextBestByTier = {
      ...userState.bestByTier,
      [body.tier]: Math.max(userState.bestByTier[body.tier], body.score),
    };
    const nextBestRank = pickHigherRank(userState.bestRank, body.rank);

    await deps.redis.hSet(
      uKey,
      serializeUserHash({
        streak: nextStreak.streak,
        lastDay: nextStreak.lastDay,
        bestByTier: nextBestByTier,
        bestRank: nextBestRank,
        careerSlots: careerResult.careerSlots,
        careerScore: careerResult.careerScore,
        runs: userState.runs + 1,
        arenaProgress: nextArenaProgress,
        dailySubmits: {
          day: submissionDay,
          count: dailySubmitCount + 1,
        },
      }),
    );

    const cLbKey = careerLbKey();
    const prevCareerScore = await deps.redis.zScore(cLbKey, username);
    if (
      careerResult.improved ||
      prevCareerScore === undefined ||
      prevCareerScore === null ||
      prevCareerScore !== careerResult.careerScore
    ) {
      await deps.redis.zAdd(cLbKey, {
        member: username,
        score: careerResult.careerScore,
      });
    }

    await deps.redis.hIncrBy(statsKey(submissionDay), 'runsSubmitted', 1);
    if (body.victory) {
      await deps.redis.hIncrBy(statsKey(submissionDay), 'victories', 1);
    }

    if (isNewDailyBest) {
      await publishRealtimeTop10(deps, submissionDay, body.tier, lbKey, nowMs);
    }

    const progressionReward = await settleSoloRunProgression(
      deps,
      username,
      {
        theme: body.theme,
        ko: body.ringOuts,
        survivedSec: body.survived,
        score: body.score,
        isWinner: body.victory,
        grazes: body.grazes,
      },
      nextStreak.streak,
      nextStreak.freezeUsed,
      nowMs,
    );

    const [attEasy, attMedium, attHard] = await Promise.all([
      body.tier === 'easy'
        ? Promise.resolve(nextDailyAttempted ? '1' : null)
        : deps.redis.get(dailyAttemptedKey(submissionDay, username, 'easy')),
      body.tier === 'medium'
        ? Promise.resolve(nextDailyAttempted ? '1' : null)
        : deps.redis.get(dailyAttemptedKey(submissionDay, username, 'medium')),
      body.tier === 'hard'
        ? Promise.resolve(nextDailyAttempted ? '1' : null)
        : deps.redis.get(dailyAttemptedKey(submissionDay, username, 'hard')),
    ]);
    const dailyAttemptedByTier: DailyAttemptedByTier = {
      easy: Boolean(attEasy),
      medium: Boolean(attMedium),
      hard: Boolean(attHard),
    };

    const res: RunSubmitResponse = {
      ok: true,
      rank: dailyRank,
      dailyBest,
      isNewDailyBest,
      careerScore: careerResult.careerScore,
      careerSlots: careerResult.careerSlots,
      arenaProgress: nextArenaProgress,
      streak: nextStreak.streak,
      slotScore: careerResult.slotScore,
      dailyAttempted: nextDailyAttempted,
      dailyAttemptedByTier,
      dailyStatus,
      personalBests: nextBestByTier,
      day: submissionDay,
      currentDay: currentDayInfo.day,
      progressionReward,
    };

    return c.json(res, 200);
  });

  return router;
}
