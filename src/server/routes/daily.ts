import {
  DAILY_LB_TTL_SECONDS,
  TIER_KEYS,
} from '@shared/constants.js';
import type { ShareRunResponse, Tier } from '@shared/types.js';
import { Hono } from 'hono';
import type { RedditPostRef, ServerDeps } from '../lib/deps.js';
import {
  dailyLbKey,
  dailyPostByDayKey,
  dailyPostMetaKey,
  dailyRolloverLockKey,
  shareRateLimitKey,
  statsKey,
  winnersKey,
} from '../lib/keys.js';
import {
  decodeDisplayScore,
  getServerDayInfo,
  type ServerDayInfo,
} from '../lib/time.js';
import { validateShareRunBody } from '../lib/validate.js';

const SHARE_COOLDOWN_MS = 60_000;
const MAX_SHARES_PER_DAY = 5;
const WINNER_TIER_PRIORITY: readonly Tier[] = ['hard', 'medium', 'easy'] as const;

interface StoredPostMeta {
  postId: string;
  day: number;
  createdAtMs: number;
}

interface ShareRateState {
  lastShareMs: number;
  count: number;
}

async function createAndRecordDailyPost(
  deps: ServerDeps,
  dayInfo: ServerDayInfo,
  subredditOverride?: string,
): Promise<RedditPostRef> {
  const subredditName =
    subredditOverride?.trim() || deps.context.getSubredditName() || 'DodgeItGame';
  const title = 'DODGE IT - Daily';

  const post = await deps.reddit.submitCustomPost({
    subredditName,
    title,
    entry: 'default',
    postData: {
      day: dayInfo.day,
      seed: dayInfo.seed,
      dailyTheme: dayInfo.dailyTheme,
    },
  });

  const meta: StoredPostMeta = {
    postId: post.id,
    day: dayInfo.day,
    createdAtMs: deps.now(),
  };
  const serialized = JSON.stringify(meta);

  await deps.redis.set(dailyPostMetaKey(), serialized);
  await deps.redis.set(dailyPostByDayKey(dayInfo.day), serialized);
  await deps.redis.expire(dailyPostByDayKey(dayInfo.day), DAILY_LB_TTL_SECONDS);

  return post;
}

async function snapshotYesterdayWinners(
  deps: ServerDeps,
  yesterdayDay: number,
  subredditName?: string,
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

  if (subredditName && typeof deps.reddit.setUserFlair === 'function') {
    let bestChamp: { username: string; score: number } | null = null;
    for (const tier of WINNER_TIER_PRIORITY) {
      const champ = summary[tier][0];
      if (!champ) continue;
      if (!bestChamp || champ.score > bestChamp.score) {
        bestChamp = champ;
      }
    }
    if (bestChamp) {
      try {
        await deps.reddit.setUserFlair({
          subredditName,
          username: bestChamp.username,
          text: `Daily #${yesterdayDay} Champion`,
          backgroundColor: '#E06D44',
          textColor: 'light',
        });
      } catch {
        // Ignore flair errors if subreddit flair templates or permissions differ.
      }
    }
  }

  return summary;
}

async function resolveActivePostId(deps: ServerDeps): Promise<string | null> {
  const contextPostId = deps.context.getPostId();
  if (contextPostId && contextPostId.trim().length > 0) {
    return contextPostId.trim();
  }

  const rawMeta = await deps.redis.get(dailyPostMetaKey());
  if (!rawMeta) return null;
  try {
    const parsed = JSON.parse(rawMeta) as Partial<StoredPostMeta>;
    return typeof parsed.postId === 'string' && parsed.postId.trim().length > 0
      ? parsed.postId.trim()
      : null;
  } catch {
    return null;
  }
}

export function createDailyRoutes(deps: ServerDeps): {
  api: Hono;
  internal: Hono;
} {
  const api = new Hono();
  const internal = new Hono();

  api.post('/share', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    if (!username) {
      const res: ShareRunResponse = {
        ok: false,
        error: 'Log in to share your run to Reddit',
      };
      return c.json(res, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const parsed = validateShareRunBody(rawBody);
    if (!parsed.ok) {
      return c.json({ ok: false, error: parsed.error }, 400);
    }
    const body = parsed.data;

    const nowMs = deps.now();
    const { day: currentDay } = getServerDayInfo(nowMs);
    const rateKey = shareRateLimitKey(username, currentDay);
    const rawRate = await deps.redis.get(rateKey);

    let rateState: ShareRateState = { lastShareMs: 0, count: 0 };
    if (rawRate) {
      try {
        const p = JSON.parse(rawRate) as Partial<ShareRateState>;
        rateState = {
          lastShareMs: typeof p.lastShareMs === 'number' ? p.lastShareMs : 0,
          count: typeof p.count === 'number' ? p.count : 0,
        };
      } catch {
        rateState = { lastShareMs: 0, count: 0 };
      }
    }

    if (rateState.count >= MAX_SHARES_PER_DAY) {
      return c.json(
        { ok: false, error: `Daily share limit reached (${MAX_SHARES_PER_DAY}/day)` },
        429,
      );
    }
    if (rateState.lastShareMs > 0 && nowMs - rateState.lastShareMs < SHARE_COOLDOWN_MS) {
      return c.json(
        { ok: false, error: 'Please wait a moment before sharing again' },
        429,
      );
    }

    const postId = await resolveActivePostId(deps);
    if (!postId) {
      return c.json({ ok: false, error: 'No active daily post found' }, 400);
    }

    const outcomeLabel = body.victory ? 'Cleared' : 'Eliminated';
    const commentText = `${body.text}\n\n*u/${username} · Daily #${body.day} · ${outcomeLabel} · Rank ${body.rank}*`;

    const comment = await deps.reddit.submitComment({
      id: postId,
      text: commentText,
    });

    await deps.redis.set(
      rateKey,
      JSON.stringify({
        lastShareMs: nowMs,
        count: rateState.count + 1,
      }),
    );
    await deps.redis.expire(rateKey, 86_400);
    await deps.redis.hIncrBy(statsKey(currentDay), 'shares', 1);

    const res: ShareRunResponse = {
      ok: true,
      commentId: comment.id,
    };
    return c.json(res, 200);
  });

  internal.post('/scheduler/daily-rollover', async (c) => {
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const lockKey = dailyRolloverLockKey(dayInfo.day);

    const alreadyRan = await deps.redis.get(lockKey);
    if (alreadyRan) {
      return c.json({ ok: true, skipped: true, day: dayInfo.day });
    }

    const subredditName = deps.context.getSubredditName() || 'DodgeItGame';
    const yesterdayDay = dayInfo.day - 1;
    const winnersSnapshot =
      yesterdayDay >= 1
        ? await snapshotYesterdayWinners(deps, yesterdayDay, subredditName)
        : null;

    const post = await createAndRecordDailyPost(deps, dayInfo, subredditName);

    await deps.redis.set(lockKey, String(nowMs));
    await deps.redis.expire(lockKey, 2 * 86_400);

    return c.json({
      ok: true,
      day: dayInfo.day,
      postId: post.id,
      winnersSnapshotted: winnersSnapshot !== null,
    });
  });

  internal.post('/menu/create-daily-post', async (c) => {
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);

    let subredditOverride: string | undefined;
    try {
      const payload = (await c.req.json()) as { subredditName?: string };
      if (typeof payload?.subredditName === 'string') {
        subredditOverride = payload.subredditName;
      }
    } catch {
      // Menu action body may omit JSON or subredditName.
    }

    try {
      const post = await createAndRecordDailyPost(deps, dayInfo, subredditOverride);
      return c.json({
        navigateTo: post,
        showToast: {
          text: `Created Daily #${dayInfo.day} post`,
          appearance: 'success',
        },
      });
    } catch {
      return c.json({
        showToast: {
          text: 'Failed to create Daily post',
          appearance: 'neutral',
        },
      });
    }
  });

  internal.post('/triggers/on-app-install', async (c) => {
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const existing = await deps.redis.get(dailyPostByDayKey(dayInfo.day));

    if (existing) {
      return c.json({ ok: true, skipped: true, day: dayInfo.day });
    }

    const post = await createAndRecordDailyPost(deps, dayInfo);
    return c.json({ ok: true, day: dayInfo.day, postId: post.id });
  });

  return { api, internal };
}
