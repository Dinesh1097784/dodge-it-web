import {
  DAILY_LB_TTL_SECONDS,
  TIER_KEYS,
} from '@shared/constants.js';
import type { Tier } from '@shared/types.js';
import { Hono } from 'hono';
import type { ServerDeps } from '../lib/deps.js';
import {
  dailyLbKey,
  dailyRolloverLockKey,
  winnersKey,
} from '../lib/keys.js';
import {
  decodeDisplayScore,
  getServerDayInfo,
} from '../lib/time.js';

async function snapshotYesterdayWinners(
  deps: ServerDeps,
  yesterdayDay: number,
): Promise<Record<Tier, Array<{ rank: number; username: string; score: number }>>> {
  const summary = {
    easy: [],
    medium: [],
    hard: [],
  } as Record<Tier, Array<{ rank: number; username: string; score: number }>>;

  const hashPayload: Record<string, string> = {};
  for (const tier of TIER_KEYS) {
    const top3 = await deps.redis.zRange(dailyLbKey(yesterdayDay, tier), 0, 2, {
      by: 'rank',
      reverse: true,
    });
    const rows = top3.map((entry, idx) => ({
      rank: idx + 1,
      username: entry.member,
      score: decodeDisplayScore(entry.score),
    }));
    summary[tier] = rows;
    hashPayload[tier] = JSON.stringify(rows);
  }

  const wKey = winnersKey(yesterdayDay);
  await deps.redis.hSet(wKey, hashPayload);
  await deps.redis.expire(wKey, DAILY_LB_TTL_SECONDS);

  return summary;
}

export function createDailyRoutes(deps: ServerDeps): {
  api: Hono;
  internal: Hono;
} {
  const api = new Hono();
  const internal = new Hono();

  internal.post('/scheduler/daily-rollover', async (c) => {
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const lockKey = dailyRolloverLockKey(dayInfo.day);

    const alreadyRan = await deps.redis.get(lockKey);
    if (alreadyRan) {
      return c.json({ ok: true, skipped: true, day: dayInfo.day });
    }

    const yesterdayDay = dayInfo.day - 1;
    const winnersSnapshot =
      yesterdayDay >= 1
        ? await snapshotYesterdayWinners(deps, yesterdayDay)
        : null;

    await deps.redis.set(lockKey, String(nowMs));
    await deps.redis.expire(lockKey, 2 * 86_400);

    return c.json({
      ok: true,
      day: dayInfo.day,
      winnersSnapshotted: winnersSnapshot !== null,
    });
  });

  return { api, internal };
}
