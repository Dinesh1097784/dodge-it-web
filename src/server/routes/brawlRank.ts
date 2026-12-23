import { Hono } from 'hono';
import {
  BRAWL_DEFAULT_RATING,
  computeBrawlRatingDelta,
  getBrawlRankTier,
} from '@shared/brawlConstants';
import type { BrawlRankLeaderboardRow, BrawlRankProfile } from '@shared/types';
import type { RedisStore, ServerDeps } from '../lib/deps.js';
import { sanitizeUsername } from '../lib/store.js';

const BRAWL_RANK_LB_KEY = 'brawl:lb:rank';

function rankKey(username: string): string {
  return `brawl:rank:${username.toLowerCase()}`;
}

interface StoredBrawlRank {
  rating: number;
  wins: number;
  matches: number;
  bestPlacement: number;
}

function hydrateRankProfile(stored: StoredBrawlRank): BrawlRankProfile {
  const tierInfo = getBrawlRankTier(stored.rating);
  return {
    rating: tierInfo.rating,
    tier: tierInfo.tier,
    color: tierInfo.color,
    wins: Math.max(0, Math.floor(stored.wins || 0)),
    matches: Math.max(0, Math.floor(stored.matches || 0)),
    bestPlacement: Math.max(0, Math.floor(stored.bestPlacement || 0)),
  };
}

function defaultStoredRank(): StoredBrawlRank {
  return {
    rating: BRAWL_DEFAULT_RATING,
    wins: 0,
    matches: 0,
    bestPlacement: 0,
  };
}

async function readStoredRank(redis: RedisStore, clean: string): Promise<StoredBrawlRank> {
  const raw = await redis.get(rankKey(clean));
  if (!raw) return defaultStoredRank();
  try {
    const parsed = JSON.parse(raw) as Partial<StoredBrawlRank>;
    return {
      rating:
        typeof parsed.rating === 'number' && Number.isFinite(parsed.rating)
          ? Math.max(0, Math.round(parsed.rating))
          : BRAWL_DEFAULT_RATING,
      wins: typeof parsed.wins === 'number' && Number.isFinite(parsed.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      matches:
        typeof parsed.matches === 'number' && Number.isFinite(parsed.matches)
          ? Math.max(0, Math.floor(parsed.matches))
          : 0,
      bestPlacement:
        typeof parsed.bestPlacement === 'number' && Number.isFinite(parsed.bestPlacement)
          ? Math.max(0, Math.floor(parsed.bestPlacement))
          : 0,
    };
  } catch {
    return defaultStoredRank();
  }
}

export async function getPlayerBrawlRank(
  redis: RedisStore,
  username: string | null | undefined,
): Promise<BrawlRankProfile> {
  const clean = sanitizeUsername(username);
  if (!clean) return hydrateRankProfile(defaultStoredRank());
  const stored = await readStoredRank(redis, clean);
  return hydrateRankProfile(stored);
}

export async function recordBrawlMatchRank(
  redis: RedisStore,
  username: string,
  placement: number,
  totalPlayers: number,
  ko: number,
  isWinner: boolean,
): Promise<(BrawlRankProfile & { ratingDelta: number }) | null> {
  const clean = sanitizeUsername(username);
  if (!clean) return null;

  const cur = await readStoredRank(redis, clean);
  const delta = computeBrawlRatingDelta(placement, totalPlayers, ko);
  const nextRating = Math.max(0, cur.rating + delta);
  const next: StoredBrawlRank = {
    rating: nextRating,
    wins: cur.wins + (isWinner ? 1 : 0),
    matches: cur.matches + 1,
    bestPlacement:
      cur.bestPlacement === 0 ? placement : Math.min(cur.bestPlacement, placement),
  };

  await redis.set(rankKey(clean), JSON.stringify(next));
  await redis.zAdd(BRAWL_RANK_LB_KEY, { member: clean, score: nextRating });

  return {
    ...hydrateRankProfile(next),
    ratingDelta: delta,
  };
}

export function createBrawlRankRoutes(deps: ServerDeps): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    const profile = await getPlayerBrawlRank(deps.redis, username);
    const total = await deps.redis.zCard(BRAWL_RANK_LB_KEY);
    const entries =
      total > 0
        ? await deps.redis.zRange(BRAWL_RANK_LB_KEY, 0, 19, {
            by: 'rank',
            reverse: true,
          })
        : [];

    const top: BrawlRankLeaderboardRow[] = await Promise.all(
      entries.map(async (entry, idx) => {
        const stored = await readStoredRank(deps.redis, entry.member);
        const tierInfo = getBrawlRankTier(entry.score);
        return {
          rank: idx + 1,
          username: entry.member,
          rating: tierInfo.rating,
          tier: tierInfo.tier,
          color: tierInfo.color,
          wins: stored.wins,
          isCaller: username !== null && entry.member.toLowerCase() === username.toLowerCase(),
        };
      }),
    );

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json({ ok: true, username, profile, top });
  });

  return app;
}
