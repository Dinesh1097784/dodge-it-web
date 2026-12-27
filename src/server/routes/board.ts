import { DAILY_BOT_POOL } from '@shared/constants.js';
import type {
  DailyAttemptedByTier,
  DailyTimeResponse,
  InitResponse,
  LeaderboardResponse,
  LeaderboardRow,
  LeaderboardScope,
  Tier,
} from '@shared/types.js';
import { Hono } from 'hono';
import type { RedisStore, ServerDeps } from '../lib/deps.js';
import {
  careerLbKey,
  dailyAttemptedKey,
  dailyLbKey,
  userKey,
  winnersKey,
} from '../lib/keys.js';
import { decodeDisplayScore, getServerDayInfo } from '../lib/time.js';
import {
  createDefaultUserState,
  getActiveStreak,
  parseUserHash,
} from '../lib/userState.js';
import { isValidLeaderboardScope } from '../lib/validate.js';
import { computeLevelInfo } from '@shared/progression.js';
import { getPlayerSkills } from './skills.js';
import { loadProgressionState } from './progression.js';

const RIVAL_TIERS_PRIORITY: readonly Tier[] = ['hard', 'medium', 'easy'] as const;

async function fetchYesterdayRivals(
  redis: RedisStore,
  currentDay: number,
  callerUsername: string | null,
): Promise<string[]> {
  const rivals: string[] = [];
  const seen = new Set<string>();
  if (callerUsername) {
    seen.add(callerUsername);
  }

  const yesterdayDay = currentDay - 1;
  if (yesterdayDay >= 1) {
    const tierRanges = await Promise.all(
      RIVAL_TIERS_PRIORITY.map((tier) =>
        redis.zRange(dailyLbKey(yesterdayDay, tier), 0, 5, {
          by: 'rank',
          reverse: true,
        }),
      ),
    );

    const merged = tierRanges.flat().sort((a, b) => b.score - a.score);
    for (const entry of merged) {
      if (rivals.length >= 4) break;
      if (!seen.has(entry.member)) {
        seen.add(entry.member);
        rivals.push(entry.member);
      }
    }

    if (rivals.length < 4) {
      const winnersHash = await redis.hGetAll(winnersKey(yesterdayDay));
      for (const tier of RIVAL_TIERS_PRIORITY) {
        if (rivals.length >= 4) break;
        const raw = winnersHash[tier];
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as Array<{ username?: string }>;
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (rivals.length >= 4) break;
              if (typeof item?.username === 'string' && !seen.has(item.username)) {
                seen.add(item.username);
                rivals.push(item.username);
              }
            }
          }
        } catch {
          // Ignore malformed snapshot entries and continue fallback.
        }
      }
    }
  }

  for (const botName of DAILY_BOT_POOL) {
    if (rivals.length >= 4) break;
    if (!seen.has(botName)) {
      seen.add(botName);
      rivals.push(botName);
    }
  }

  return rivals.slice(0, 4);
}

export function createBoardRoutes(deps: ServerDeps): Hono {
  const router = new Hono();

  router.get('/time', (c) => {
    const payload: DailyTimeResponse = { nowMs: deps.now() };
    return c.json(payload);
  });

  router.get('/init', async (c) => {
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const username = (await deps.reddit.getCurrentUsername()) ?? null;

    const userState = username
      ? parseUserHash(await deps.redis.hGetAll(userKey(username)))
      : createDefaultUserState();

    const activeStreak = username
      ? getActiveStreak(userState.streak, userState.lastDay, dayInfo.utcDayIndex)
      : 0;

    const rivals = await fetchYesterdayRivals(deps.redis, dayInfo.day, username);
    const [attEasy, attMedium, attHard] = username
      ? await Promise.all([
          deps.redis.get(dailyAttemptedKey(dayInfo.day, username, 'easy')),
          deps.redis.get(dailyAttemptedKey(dayInfo.day, username, 'medium')),
          deps.redis.get(dailyAttemptedKey(dayInfo.day, username, 'hard')),
        ])
      : [null, null, null];
    const dailyAttemptedByTier: DailyAttemptedByTier = {
      easy: Boolean(attEasy),
      medium: Boolean(attMedium),
      hard: Boolean(attHard),
    };
    const dailyAttempted = dailyAttemptedByTier.medium;

    let yesterdayWinner: { day: number; username: string; score: number } | null = null;
    if (dayInfo.day > 1) {
      const yDay = dayInfo.day - 1;
      for (const tier of ['hard', 'medium', 'easy'] as const) {
        const top = await deps.redis.zRange(dailyLbKey(yDay, tier), 0, 0, {
          by: 'rank',
          reverse: true,
        });
        if (top.length > 0 && top[0]) {
          const score = decodeDisplayScore(top[0].score);
          if (!yesterdayWinner || score > yesterdayWinner.score) {
            yesterdayWinner = { day: yDay, username: top[0].member, score };
          }
        }
      }
    }

    const [skills, progState] = username
      ? await Promise.all([
          getPlayerSkills(deps.redis, username),
          loadProgressionState(deps.redis, username, dayInfo.utcDayIndex),
        ])
      : [null, null];

    const payload: InitResponse = {
      day: dayInfo.day,
      utcDayIndex: dayInfo.utcDayIndex,
      seed: dayInfo.seed,
      dailyTheme: dayInfo.dailyTheme,
      username,
      personalBests: userState.bestByTier,
      bestRank: userState.bestRank,
      streak: activeStreak,
      runs: userState.runs,
      arenaProgress: userState.arenaProgress,
      careerScore: userState.careerScore,
      skillPoints: skills ? skills.skillPoints : undefined,
      coins: progState ? progState.coins : undefined,
      level: progState ? computeLevelInfo(progState.xp).level : undefined,
      careerSlots: userState.careerSlots,
      rivals,
      dailyAttempted,
      dailyAttemptedByTier,
      yesterdayWinner,
      nowMs,
    };

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json(payload);
  });

  router.get('/leaderboard', async (c) => {
    const tierParam = c.req.query('tier') ?? 'medium';
    if (!isValidLeaderboardScope(tierParam)) {
      return c.json({ error: 'Invalid tier; expected easy, medium, hard, or career' }, 400);
    }
    const scope: LeaderboardScope = tierParam;

    const nowMs = deps.now();
    const currentDay = getServerDayInfo(nowMs).day;
    const dayQuery = c.req.query('day');
    let day = currentDay;
    if (dayQuery !== undefined) {
      const parsedDay = Number(dayQuery);
      if (!Number.isInteger(parsedDay) || parsedDay < 1) {
        return c.json({ error: 'Invalid day query parameter' }, 400);
      }
      day = parsedDay;
    }

    const lbKey = scope === 'career' ? careerLbKey() : dailyLbKey(day, scope);
    const username = (await deps.reddit.getCurrentUsername()) ?? null;

    const totalPlayers = await deps.redis.zCard(lbKey);
    const topEntries =
      totalPlayers > 0
        ? await deps.redis.zRange(lbKey, 0, 19, { by: 'rank', reverse: true })
        : [];

    const rows: LeaderboardRow[] = topEntries.map((entry, idx) => ({
      rank: idx + 1,
      username: entry.member,
      score: decodeDisplayScore(entry.score),
      isCaller: username !== null && entry.member === username,
    }));

    let callerRow: LeaderboardRow | null = null;
    if (username !== null) {
      const inTop = rows.find((r) => r.isCaller);
      if (inTop) {
        callerRow = inTop;
      } else {
        const [ascRank, rawScore] = await Promise.all([
          deps.redis.zRank(lbKey, username),
          deps.redis.zScore(lbKey, username),
        ]);
        if (
          ascRank !== undefined &&
          ascRank !== null &&
          rawScore !== undefined &&
          rawScore !== null
        ) {
          callerRow = {
            rank: totalPlayers - ascRank,
            username,
            score: decodeDisplayScore(rawScore),
            isCaller: true,
          };
        }
      }
    }

    const payload: LeaderboardResponse = {
      scope,
      day,
      totalPlayers,
      rows,
      callerRow,
    };

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json(payload);
  });

  return router;
}
