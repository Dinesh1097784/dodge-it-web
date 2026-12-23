import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  DAILY_BOT_POOL,
  MAX_DAILY_SUBMISSIONS,
  SCORE_CEILINGS,
} from '@shared/constants';
import type {
  InitResponse,
  LeaderboardResponse,
  RunStartResponse,
  RunSubmitResponse,
  Tier,
} from '@shared/types';
import {
  createApp,
  createNodeRequestListener,
  type RedisStore,
  type RedisZEntry,
  type ServerDeps,
} from '../src/server/index';
import { dailyLbKey, winnersKey } from '../src/server/lib/keys';
import { decodeDisplayScore, encodeDailyScore, MS_PER_DAY } from '../src/server/lib/time';

class MockRedis implements RedisStore {
  strings = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();
  zsets = new Map<string, Map<string, number>>();
  expiries = new Map<string, number>();

  async get(key: string): Promise<string | null> {
    return this.strings.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.strings.set(key, value);
  }

  async del(key: string): Promise<number> {
    let deleted = 0;
    if (this.strings.delete(key)) deleted = 1;
    if (this.hashes.delete(key)) deleted = 1;
    if (this.zsets.delete(key)) deleted = 1;
    return deleted;
  }

  async expire(key: string, seconds: number): Promise<void> {
    this.expiries.set(key, seconds);
  }

  async hGetAll(key: string): Promise<Record<string, string>> {
    const map = this.hashes.get(key);
    if (!map) return {};
    return Object.fromEntries(map.entries());
  }

  async hSet(key: string, fieldValues: Record<string, string>): Promise<void> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map<string, string>();
      this.hashes.set(key, map);
    }
    for (const [field, val] of Object.entries(fieldValues)) {
      map.set(field, val);
    }
  }

  async hDel(key: string, fields: string[]): Promise<number> {
    const map = this.hashes.get(key);
    if (!map) return 0;
    let count = 0;
    for (const field of fields) {
      if (map.delete(field)) count++;
    }
    return count;
  }

  async hIncrBy(key: string, field: string, value: number): Promise<number> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map<string, string>();
      this.hashes.set(key, map);
    }
    const prev = Number(map.get(field) ?? 0);
    const next = prev + value;
    map.set(field, String(next));
    return next;
  }

  async zAdd(key: string, ...members: RedisZEntry[]): Promise<void> {
    let map = this.zsets.get(key);
    if (!map) {
      map = new Map<string, number>();
      this.zsets.set(key, map);
    }
    for (const m of members) {
      map.set(m.member, m.score);
    }
  }

  async zRem(key: string, members: string[]): Promise<number> {
    const map = this.zsets.get(key);
    if (!map) return 0;
    let count = 0;
    for (const m of members) {
      if (map.delete(m)) count++;
    }
    return count;
  }

  async zScore(key: string, member: string): Promise<number | null> {
    const val = this.zsets.get(key)?.get(member);
    return val === undefined ? null : val;
  }

  private getSortedAsc(key: string): RedisZEntry[] {
    const map = this.zsets.get(key);
    if (!map) return [];
    return Array.from(map.entries())
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => (a.score !== b.score ? a.score - b.score : a.member.localeCompare(b.member)));
  }

  async zRank(key: string, member: string): Promise<number | null> {
    const asc = this.getSortedAsc(key);
    const idx = asc.findIndex((e) => e.member === member);
    return idx === -1 ? null : idx;
  }

  async zCard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }

  async zRange(
    key: string,
    start: number,
    stop: number,
    options: { by: 'rank' | 'score' | 'lex'; reverse?: boolean },
  ): Promise<RedisZEntry[]> {
    const list = this.getSortedAsc(key);
    if (options.reverse) list.reverse();
    const len = list.length;
    if (len === 0) return [];
    const s = start < 0 ? Math.max(0, len + start) : start;
    const e = stop < 0 ? len + stop : Math.min(len - 1, stop);
    if (s > e || s >= len) return [];
    return list.slice(s, e + 1);
  }
}

interface Harness {
  app: ReturnType<typeof createApp>;
  redis: MockRedis;
  setNow: (ms: number) => void;
  advanceMs: (deltaMs: number) => void;
  setUser: (username: string | null) => void;
  realtimeMessages: Array<{ channel: string; data: unknown }>;
  createdPosts: Array<{ subredditName: string; title: string }>;
  comments: Array<{ id: string; text: string }>;
  flairs: Array<{ username: string; text: string }>;
}

function createTestHarness(initialNowMs = Date.UTC(2026, 11, 7, 1, 0, 0)): Harness {
  const redis = new MockRedis();
  let nowMs = initialNowMs;
  let currentUser: string | null = 'alice';
  let seqUuid = 0;

  const realtimeMessages: Array<{ channel: string; data: unknown }> = [];
  const createdPosts: Array<{ subredditName: string; title: string }> = [];
  const comments: Array<{ id: string; text: string }> = [];
  const flairs: Array<{ username: string; text: string }> = [];

  const deps: Partial<ServerDeps> = {
    redis,
    reddit: {
      async getCurrentUsername() {
        return currentUser;
      },
      async submitCustomPost(opts) {
        createdPosts.push({ subredditName: opts.subredditName, title: opts.title });
        return { id: `t3_post_${createdPosts.length}` };
      },
      async submitComment(opts) {
        comments.push(opts);
        return { id: `t1_comment_${comments.length}` };
      },
      async setUserFlair(opts) {
        flairs.push({ username: opts.username, text: opts.text });
      },
    },
    realtime: {
      async send(channel, data) {
        realtimeMessages.push({ channel, data });
      },
    },
    context: {
      getSubredditName: () => 'Dodgeit',
      getPostId: () => 't3_daily_active',
    },
    now: () => nowMs,
    uuid: () => `tok-${++seqUuid}`,
  };

  return {
    app: createApp(deps),
    redis,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    advanceMs: (deltaMs: number) => {
      nowMs += deltaMs;
    },
    setUser: (username: string | null) => {
      currentUser = username;
    },
    realtimeMessages,
    createdPosts,
    comments,
    flairs,
  };
}

async function startRun(app: ReturnType<typeof createApp>, tier: Tier = 'medium'): Promise<RunStartResponse> {
  const res = await app.request('/api/run/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tier }),
  });
  return (await res.json()) as RunStartResponse;
}

describe('Leaderboard, Tie-Break, Anti-Cheat, Streak, Guest & Rivals (Sections 6.8 & 13)', () => {
  it('encodes tie-breaks so earlier submissions beat later ones at identical score and Math.floor yields exact integer', () => {
    const early = encodeDailyScore(4500, 1000);
    const late = encodeDailyScore(4500, 60_000);
    const endOfDay = encodeDailyScore(4500, MS_PER_DAY - 1);

    expect(early).toBeGreaterThan(late);
    expect(late).toBeGreaterThan(endOfDay);
    expect(decodeDisplayScore(early)).toBe(4500);
    expect(decodeDisplayScore(late)).toBe(4500);
    expect(decodeDisplayScore(endOfDay)).toBe(4500);

    // Higher integer score always beats lower integer score regardless of time of day
    const lowEarly = encodeDailyScore(4499, 0);
    expect(endOfDay).toBeGreaterThan(lowEarly);
  });

  it('orders identical scores on GET /api/leaderboard with earlier submitter ranked higher', async () => {
    const h = createTestHarness(Date.UTC(2026, 11, 7, 2, 0, 0));

    // Alice submits 5000 first
    h.setUser('alice');
    const aStart = await startRun(h.app, 'medium');
    expect(aStart.ok).toBe(true);
    if (!aStart.ok) return;
    h.advanceMs(45_000);
    await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: aStart.token,
        score: 5000,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'B',
        grazes: 5,
        ringOuts: 1,
      }),
    });

    // Bob submits 5000 later
    h.advanceMs(30_000);
    h.setUser('bob');
    const bStart = await startRun(h.app, 'medium');
    expect(bStart.ok).toBe(true);
    if (!bStart.ok) return;
    h.advanceMs(45_000);
    await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: bStart.token,
        score: 5000,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'B',
        grazes: 5,
        ringOuts: 1,
      }),
    });

    const lbRes = await h.app.request('/api/leaderboard?tier=medium');
    const lb = (await lbRes.json()) as LeaderboardResponse;
    expect(lb.rows).toHaveLength(2);
    expect(lb.rows[0]).toMatchObject({ rank: 1, username: 'alice', score: 5000 });
    expect(lb.rows[1]).toMatchObject({ rank: 2, username: 'bob', score: 5000, isCaller: true });
  });

  it('computes rank arithmetic cleanly for top 20 + pinned caller row outside top 20 across daily and career boards', async () => {
    const h = createTestHarness(Date.UTC(2026, 11, 7, 3, 0, 0));

    // Seed 25 players in medium daily board and career board
    for (let i = 1; i <= 25; i++) {
      const name = `player_${String(i).padStart(2, '0')}`;
      h.setUser(name);
      const start = await startRun(h.app, 'medium');
      if (!start.ok) throw new Error('start failed');
      h.advanceMs(45_000);
      await h.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: start.token,
          score: i * 100, // player_25 = 2500 (rank 1), player_01 = 100 (rank 25)
          theme: 'slate',
          tier: 'medium',
          arenaLevel: 1,
          botLevel: 'medium',
          survived: 45,
          victory: true,
          rank: 'A',
          grazes: 10,
          ringOuts: 2,
        }),
      });
    }

    // Caller outside top 20: player_03 should be rank 23 of 25
    h.setUser('player_03');
    const medRes = await h.app.request('/api/leaderboard?tier=medium');
    expect(medRes.status).toBe(200);
    const medLb = (await medRes.json()) as LeaderboardResponse;
    expect(medLb.totalPlayers).toBe(25);
    expect(medLb.rows).toHaveLength(20);
    expect(medLb.rows[0]).toMatchObject({ rank: 1, username: 'player_25', score: 2500 });
    expect(medLb.rows[19]).toMatchObject({ rank: 20, username: 'player_06', score: 600 });
    expect(medLb.callerRow).toEqual({
      rank: 23,
      username: 'player_03',
      score: 300,
      isCaller: true,
    });

    // Career board check
    const careerRes = await h.app.request('/api/leaderboard?tier=career');
    expect(careerRes.status).toBe(200);
    const careerLb = (await careerRes.json()) as LeaderboardResponse;
    expect(careerLb.scope).toBe('career');
    expect(careerLb.totalPlayers).toBe(25);
    expect(careerLb.rows).toHaveLength(20);
    expect(careerLb.callerRow?.username).toBe('player_03');
    expect(careerLb.callerRow?.isCaller).toBe(true);

    // Invalid scope rejected
    const badRes = await h.app.request('/api/leaderboard?tier=invalid');
    expect(badRes.status).toBe(400);
  });

  it('retains only best score per player per tier (worse score never overwrites zset)', async () => {
    const h = createTestHarness();
    h.setUser('alice');

    const s1 = await startRun(h.app, 'hard');
    if (!s1.ok) throw new Error('start failed');
    h.advanceMs(45_000);
    const r1 = (await (
      await h.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: s1.token,
          score: 6400,
          theme: 'slate',
          tier: 'hard',
          arenaLevel: 1,
          botLevel: 'hard',
          survived: 45,
          victory: true,
          rank: 'S',
          grazes: 12,
          ringOuts: 3,
        }),
      })
    ).json()) as RunSubmitResponse;
    expect(r1.ok).toBe(true);
    expect(r1.isNewDailyBest).toBe(true);
    expect(r1.dailyBest).toBe(6400);

    // Submit worse score on same tier
    const s2 = await startRun(h.app, 'hard');
    if (!s2.ok) throw new Error('start failed');
    h.advanceMs(25_000);
    const r2 = (await (
      await h.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: s2.token,
          score: 2100,
          theme: 'slate',
          tier: 'hard',
          arenaLevel: 1,
          botLevel: 'hard',
          survived: 25,
          victory: false,
          rank: 'C',
          grazes: 2,
          ringOuts: 0,
        }),
      })
    ).json()) as RunSubmitResponse;
    expect(r2.ok).toBe(true);
    expect(r2.isNewDailyBest).toBe(false);
    expect(r2.dailyBest).toBe(6400);

    const lb = (await (await h.app.request('/api/leaderboard?tier=hard')).json()) as LeaderboardResponse;
    expect(lb.rows[0].score).toBe(6400);
  });

  it('enforces one-time run token (valid succeeds, replayed rejected, missing/expired rejected, cross-user rejected)', async () => {
    const h = createTestHarness();
    h.setUser('alice');

    const s1 = await startRun(h.app, 'easy');
    if (!s1.ok) throw new Error('start failed');
    h.advanceMs(45_000);

    const validPayload = {
      token: s1.token,
      score: 1800,
      theme: 'slate',
      tier: 'easy',
      arenaLevel: 1,
      botLevel: 'easy',
      survived: 45,
      victory: true,
      rank: 'A',
      grazes: 4,
      ringOuts: 1,
    };

    // First submit succeeds
    const res1 = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(validPayload),
    });
    expect(res1.status).toBe(200);

    // Replayed token rejected
    const replayRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(validPayload),
    });
    expect(replayRes.status).toBe(400);

    // Expired/missing token rejected
    const missingRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, token: 'nonexistent-token' }),
    });
    expect(missingRes.status).toBe(400);

    // Cross-user token rejected
    const s2 = await startRun(h.app, 'easy');
    if (!s2.ok) throw new Error('start failed');
    h.setUser('mallory');
    h.advanceMs(45_000);
    const stolenRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...validPayload, token: s2.token }),
    });
    expect(stolenRes.status).toBe(403);
  });

  it('prevents concurrent double-submission even when redis.del returns undefined (Devvit Promise<void>)', async () => {
    const h = createTestHarness();
    // Simulate @devvit/web/server redis.del() returning void (undefined)
    h.redis.del = async (key: string) => {
      h.redis.strings.delete(key);
      h.redis.hashes.delete(key);
      h.redis.zsets.delete(key);
      return undefined as unknown as number;
    };

    h.setUser('alice');
    const st = await startRun(h.app, 'medium');
    if (!st.ok) throw new Error('start failed');
    h.advanceMs(45_000);

    const payload = JSON.stringify({
      token: st.token,
      score: 4000,
      theme: 'slate',
      tier: 'medium',
      arenaLevel: 1,
      botLevel: 'medium',
      survived: 45,
      victory: true,
      rank: 'S',
      grazes: 8,
      ringOuts: 1,
    });

    const [resA, resB] = await Promise.all([
      h.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }),
      h.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);
  });

  it('validates survival timing (allows early deaths, rejects impossible survived > elapsed + tolerance)', async () => {
    const h = createTestHarness();
    h.setUser('alice');

    // Early death: survived 4.2s when 4.5s elapsed -> allowed
    const s1 = await startRun(h.app, 'medium');
    if (!s1.ok) throw new Error('start failed');
    h.advanceMs(4_500);
    const earlyRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s1.token,
        score: 350,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 4.2,
        victory: false,
        rank: 'C',
        grazes: 1,
        ringOuts: 0,
      }),
    });
    expect(earlyRes.status).toBe(200);

    // Impossible speedhack: elapsed 3.0s, claimed survived 45.0s -> rejected
    const s2 = await startRun(h.app, 'medium');
    if (!s2.ok) throw new Error('start failed');
    h.advanceMs(3_000);
    const cheatRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s2.token,
        score: 5000,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45.0,
        victory: true,
        rank: 'S',
        grazes: 10,
        ringOuts: 2,
      }),
    });
    expect(cheatRes.status).toBe(400);
  });

  it('rejects oversize scores, locked arenaLevel, invalid tier/botLevel, and >30 submissions/day', async () => {
    const h = createTestHarness();
    h.setUser('alice');

    // Oversize score (> tier ceiling)
    const s1 = await startRun(h.app, 'easy');
    if (!s1.ok) throw new Error('start failed');
    h.advanceMs(45_000);
    const oversizeRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s1.token,
        score: SCORE_CEILINGS.easy + 1,
        theme: 'slate',
        tier: 'easy',
        arenaLevel: 1,
        botLevel: 'easy',
        survived: 45,
        victory: true,
        rank: 'S+',
        grazes: 5,
        ringOuts: 0,
      }),
    });
    expect(oversizeRes.status).toBe(400);

    // Un-unlocked arenaLevel (level 2 before clearing level 1)
    const s2 = await startRun(h.app, 'medium');
    if (!s2.ok) throw new Error('start failed');
    h.advanceMs(45_000);
    const lockedRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s2.token,
        score: 2500,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 2,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'A',
        grazes: 3,
        ringOuts: 1,
      }),
    });
    expect(lockedRes.status).toBe(403);

    // Invalid tier / botLevel rejected
    const badStart = await h.app.request('/api/run/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tier: 'nightmare' }),
    });
    expect(badStart.status).toBe(400);

    const s3 = await startRun(h.app, 'medium');
    if (!s3.ok) throw new Error('start failed');
    h.advanceMs(45_000);
    const badBotRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s3.token,
        score: 2500,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'godlike',
        survived: 45,
        victory: true,
        rank: 'A',
        grazes: 3,
        ringOuts: 1,
      }),
    });
    expect(badBotRes.status).toBe(400);

    // >30 submissions/day rejected with 429
    for (let i = 0; i < MAX_DAILY_SUBMISSIONS; i++) {
      const st = await startRun(h.app, 'medium');
      if (!st.ok) throw new Error('start failed');
      h.advanceMs(5_000);
      const subRes = await h.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: st.token,
          score: 500 + i,
          theme: 'slate',
          tier: 'medium',
          arenaLevel: 1,
          botLevel: 'medium',
          survived: 5,
          victory: false,
          rank: 'C',
          grazes: 0,
          ringOuts: 0,
        }),
      });
      expect(subRes.status).toBe(200);
    }

    const overLimitStart = await startRun(h.app, 'medium');
    if (!overLimitStart.ok) throw new Error('start failed');
    h.advanceMs(5_000);
    const overLimitRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: overLimitStart.token,
        score: 900,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 5,
        victory: false,
        rank: 'C',
        grazes: 0,
        ringOuts: 0,
      }),
    });
    expect(overLimitRes.status).toBe(429);
  });

  it('supports logged-out guest play cleanly', async () => {
    const h = createTestHarness();
    h.setUser(null);

    const initRes = await h.app.request('/api/init');
    expect(initRes.status).toBe(200);
    const init = (await initRes.json()) as InitResponse;
    expect(init.username).toBeNull();
    expect(init.streak).toBe(0);
    expect(init.careerScore).toBe(0);
    expect(init.rivals).toHaveLength(4);

    const start = await startRun(h.app, 'medium');
    expect(start).toEqual({
      ok: false,
      guest: true,
      error: 'Log in to save your score',
    });

    const submitRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'any' }),
    });
    expect(submitRes.status).toBe(401);
  });

  it('tracks UTC daily streak (same day preserves, consecutive UTC day increments, skipped day resets to 1)', async () => {
    const day1 = Date.UTC(2026, 11, 7, 10, 0, 0);
    const h = createTestHarness(day1);
    h.setUser('alice');

    const submitOnCurrentDay = async () => {
      const st = await startRun(h.app, 'medium');
      if (!st.ok) throw new Error('start failed');
      h.advanceMs(45_000);
      const res = await h.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: st.token,
          score: 3000,
          theme: 'slate',
          tier: 'medium',
          arenaLevel: 1,
          botLevel: 'medium',
          survived: 45,
          victory: true,
          rank: 'A',
          grazes: 6,
          ringOuts: 1,
        }),
      });
      return (await res.json()) as RunSubmitResponse;
    };

    // Day 1, run 1 -> streak = 1
    expect((await submitOnCurrentDay()).streak).toBe(1);
    // Day 1, run 2 -> same UTC day preserves streak = 1
    expect((await submitOnCurrentDay()).streak).toBe(1);

    // Day 2 -> consecutive UTC day increments streak = 2
    h.setNow(day1 + MS_PER_DAY);
    expect((await submitOnCurrentDay()).streak).toBe(2);

    // Day 4 (skipped Day 3) -> /api/init reports 0 active streak, next run resets to 1
    h.setNow(day1 + 3 * MS_PER_DAY);
    const initAfterSkip = (await (await h.app.request('/api/init')).json()) as InitResponse;
    expect(initAfterSkip.streak).toBe(0);
    expect((await submitOnCurrentDay()).streak).toBe(1);
  });

  it('fetches yesterday top 4 rivals cleanly and falls back to DAILY_BOT_POOL when < 4 exist', async () => {
    const h = createTestHarness(Date.UTC(2026, 11, 9, 10, 0, 0));
    const initDay = (await (await h.app.request('/api/init')).json()) as InitResponse;
    const yesterday = initDay.day - 1;

    // Case 1: only 2 rivals in yesterday's zset -> 2 real rivals + 2 bot pool fallbacks
    await h.redis.zAdd(dailyLbKey(yesterday, 'hard'), { member: 'champ_1', score: 9000.0005 });
    await h.redis.zAdd(dailyLbKey(yesterday, 'medium'), { member: 'champ_2', score: 7000.0004 });
    // Also verify caller is excluded from rivals
    await h.redis.zAdd(dailyLbKey(yesterday, 'hard'), { member: 'alice', score: 9999.0005 });

    h.setUser('alice');
    const initPartial = (await (await h.app.request('/api/init')).json()) as InitResponse;
    expect(initPartial.rivals).toHaveLength(4);
    expect(initPartial.rivals).not.toContain('alice');
    expect(initPartial.rivals.slice(0, 2)).toEqual(['champ_1', 'champ_2']);
    expect(DAILY_BOT_POOL).toContain(initPartial.rivals[2]);
    expect(DAILY_BOT_POOL).toContain(initPartial.rivals[3]);

    // Case 2: 4+ rivals across yesterday's boards / winners -> all 4 are real rivals
    await h.redis.hSet(winnersKey(yesterday), {
      easy: JSON.stringify([{ rank: 1, username: 'champ_3', score: 4000 }, { rank: 2, username: 'champ_4', score: 3500 }]),
    });
    const initFull = (await (await h.app.request('/api/init')).json()) as InitResponse;
    expect(initFull.rivals).toEqual(['champ_1', 'champ_2', 'champ_3', 'champ_4']);
  });

  it('applies non-additive career score across /api/run/submit and updates lb:career', async () => {
    // Player A: clears (forest, Level 1) on (medium, medium) with 3500, then on (hard, hard) with 6000
    const hA = createTestHarness();
    hA.setUser('alice');
    const a1 = await startRun(hA.app, 'medium');
    if (!a1.ok) throw new Error('start failed');
    hA.advanceMs(45_000);
    await hA.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: a1.token,
        score: 3500,
        theme: 'forest',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'A',
        grazes: 5,
        ringOuts: 1,
      }),
    });

    const a2 = await startRun(hA.app, 'hard');
    if (!a2.ok) throw new Error('start failed');
    hA.advanceMs(45_000);
    const a2Res = (await (
      await hA.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: a2.token,
          score: 6000,
          theme: 'forest',
          tier: 'hard',
          arenaLevel: 1,
          botLevel: 'hard',
          survived: 45,
          victory: true,
          rank: 'S',
          grazes: 8,
          ringOuts: 2,
        }),
      })
    ).json()) as RunSubmitResponse;

    // Player B: clears (forest, Level 1) on (hard, hard) directly with identical score 6000
    const hB = createTestHarness();
    hB.setUser('bob');
    const b1 = await startRun(hB.app, 'hard');
    if (!b1.ok) throw new Error('start failed');
    hB.advanceMs(45_000);
    const b1Res = (await (
      await hB.app.request('/api/run/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: b1.token,
          score: 6000,
          theme: 'forest',
          tier: 'hard',
          arenaLevel: 1,
          botLevel: 'hard',
          survived: 45,
          victory: true,
          rank: 'S',
          grazes: 8,
          ringOuts: 2,
        }),
      })
    ).json()) as RunSubmitResponse;

    expect(a2Res.careerSlots.forest[1]).toBe(6000);
    expect(a2Res.careerSlots.forest[1]).toBe(b1Res.careerSlots.forest[1]);
    expect(a2Res.careerScore).toBe(6000);
    expect(a2Res.careerScore).toBe(b1Res.careerScore);
  });

  it('publishes throttled realtime updates on daily best and handles share + daily rollover', async () => {
    const h = createTestHarness(Date.UTC(2026, 11, 8, 3, 0, 0));
    h.setUser('alice');

    const s1 = await startRun(h.app, 'medium');
    if (!s1.ok) throw new Error('start failed');
    h.advanceMs(45_000);
    await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s1.token,
        score: 2500,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'A',
        grazes: 4,
        ringOuts: 1,
      }),
    });
    expect(h.realtimeMessages).toHaveLength(1);

    // Second best within 1s is throttled
    h.advanceMs(200);
    const s2 = await startRun(h.app, 'medium');
    if (!s2.ok) throw new Error('start failed');
    h.advanceMs(100);
    await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s2.token,
        score: 3200,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 1,
        victory: false,
        rank: 'B',
        grazes: 2,
        ringOuts: 0,
      }),
    });
    expect(h.realtimeMessages).toHaveLength(1);

    // Share comment succeeds once, then 60s cooldown blocks immediate repeat
    const init = (await (await h.app.request('/api/init')).json()) as InitResponse;
    const share1 = await h.app.request('/api/share', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'Cleared Daily on Medium!',
        day: init.day,
        score: 3200,
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        rank: 'A',
        victory: true,
      }),
    });
    expect(share1.status).toBe(200);
    expect(h.comments).toHaveLength(1);

    const share2 = await h.app.request('/api/share', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'Spam share',
        day: init.day,
        score: 3200,
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        rank: 'A',
        victory: true,
      }),
    });
    expect(share2.status).toBe(429);

    // Rollover next day snapshots yesterday winners, sets champion flair, and creates next daily post
    h.advanceMs(MS_PER_DAY);
    const rolloverRes = await h.app.request('/internal/scheduler/daily-rollover', {
      method: 'POST',
    });
    expect(rolloverRes.status).toBe(200);
    expect(h.createdPosts).toHaveLength(1);
    expect(h.flairs).toHaveLength(1);
    expect(h.flairs[0].username).toBe('alice');
  });

  it('bridges Node IncomingMessage/ServerResponse to Hono via createNodeRequestListener', async () => {
    const h = createTestHarness();
    h.setUser(null);
    const listener = createNodeRequestListener(h.app);

    const invoke = async (opts: {
      method: string;
      url: string;
      headers?: Record<string, string>;
      body?: string;
    }) => {
      const req = Readable.from(opts.body ? [Buffer.from(opts.body)] : []) as unknown as IncomingMessage;
      req.method = opts.method;
      req.url = opts.url;
      req.headers = { host: 'localhost:3000', ...(opts.headers ?? {}) };

      const respHeaders: Record<string, string | string[]> = {};
      const chunks: Buffer[] = [];
      let ended = false;
      const mockRes = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader(k: string, v: string | string[]) {
          respHeaders[k.toLowerCase()] = v;
        },
        end(chunk?: Buffer | string) {
          if (chunk) {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          }
          ended = true;
          mockRes.writableEnded = true;
        },
      };

      await listener(req, mockRes as unknown as ServerResponse);
      expect(ended).toBe(true);
      return {
        status: mockRes.statusCode,
        headers: respHeaders,
        json: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown,
      };
    };

    const health = await invoke({ method: 'GET', url: '/api/health' });
    expect(health.status).toBe(200);
    expect(health.json).toMatchObject({ ok: true });

    const guestStart = await invoke({
      method: 'POST',
      url: '/api/run/start',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tier: 'medium' }),
    });
    expect(guestStart.status).toBe(200);
    expect(guestStart.json).toEqual({
      ok: false,
      guest: true,
      error: 'Log in to save your score',
    });
  });

  it('excludes daily leaderboard updates after first loss while still updating career score', async () => {
    const h = createTestHarness(Date.UTC(2026, 11, 8, 4, 0, 0));
    h.setUser('alice');

    // Run 1: lose on first run -> Career updates, Daily LB stays empty, dailyAttempted becomes true
    const s1 = await startRun(h.app, 'medium');
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;
    h.advanceMs(20_000);
    const r1Res = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s1.token,
        score: 1800,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 20,
        victory: false,
        rank: 'B',
        grazes: 2,
        ringOuts: 0,
      }),
    });
    const r1 = (await r1Res.json()) as {
      ok: boolean;
      dailyStatus?: string;
      dailyAttempted?: boolean;
      dailyBest: number;
      careerScore: number;
    };
    expect(r1.ok).toBe(true);
    expect(r1.dailyStatus).toBe('died_first_run');
    expect(r1.dailyAttempted).toBe(true);
    expect(r1.dailyBest).toBe(1800);
    expect(r1.careerScore).toBe(1800);

    // Run 2: friendly run -> wins, adds to Career LB, still excluded from Daily LB
    const s2 = await startRun(h.app, 'medium');
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;
    h.advanceMs(45_000);
    const r2Res = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: s2.token,
        score: 3600,
        theme: 'forest',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'S',
        grazes: 8,
        ringOuts: 1,
      }),
    });
    const r2 = (await r2Res.json()) as {
      ok: boolean;
      dailyStatus?: string;
      dailyAttempted?: boolean;
      dailyBest: number;
      careerScore: number;
    };
    expect(r2.ok).toBe(true);
    expect(r2.dailyStatus).toBe('friendly');
    expect(r2.dailyAttempted).toBe(true);
    expect(r2.dailyBest).toBe(1800);
    expect(r2.careerScore).toBeGreaterThan(1800);
  });

  it('tracks daily run lock independently for easy, medium, and hard tiers', async () => {
    const h = createTestHarness(Date.UTC(2026, 11, 8, 4, 0, 0));
    h.setUser('alice');

    // Lose on medium -> locks ONLY medium
    const sMed = await startRun(h.app, 'medium');
    expect(sMed.ok).toBe(true);
    if (!sMed.ok) return;
    h.advanceMs(20_000);
    const rMedRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: sMed.token,
        score: 1200,
        theme: 'slate',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 20,
        victory: false,
        rank: 'B',
        grazes: 2,
        ringOuts: 0,
      }),
    });
    const rMed = (await rMedRes.json()) as {
      ok: boolean;
      dailyStatus?: string;
      dailyAttempted?: boolean;
      dailyAttemptedByTier?: Record<string, boolean>;
    };
    expect(rMed.ok).toBe(true);
    expect(rMed.dailyStatus).toBe('died_first_run');
    expect(rMed.dailyAttempted).toBe(true);
    expect(rMed.dailyAttemptedByTier).toEqual({ easy: false, medium: true, hard: false });

    // Win on easy -> still counts for easy daily leaderboard
    const sEasy = await startRun(h.app, 'easy');
    expect(sEasy.ok).toBe(true);
    if (!sEasy.ok) return;
    h.advanceMs(45_000);
    const rEasyRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: sEasy.token,
        score: 1800,
        theme: 'slate',
        tier: 'easy',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'S',
        grazes: 6,
        ringOuts: 1,
      }),
    });
    const rEasy = (await rEasyRes.json()) as {
      ok: boolean;
      dailyStatus?: string;
      dailyAttempted?: boolean;
      dailyBest: number;
      dailyAttemptedByTier?: Record<string, boolean>;
    };
    expect(rEasy.ok).toBe(true);
    expect(rEasy.dailyStatus).toBe('counted');
    expect(rEasy.dailyAttempted).toBe(false);
    expect(rEasy.dailyBest).toBe(1800);
    expect(rEasy.dailyAttemptedByTier).toEqual({ easy: false, medium: true, hard: false });

    // Lose on hard (Lv 1) -> locks hard while easy stays unlocked
    const sHard = await startRun(h.app, 'hard');
    expect(sHard.ok).toBe(true);
    if (!sHard.ok) return;
    h.advanceMs(20_000);
    const rHardRes = await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: sHard.token,
        score: 2100,
        theme: 'slate',
        tier: 'hard',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 20,
        victory: false,
        rank: 'B',
        grazes: 3,
        ringOuts: 0,
      }),
    });
    const rHard = (await rHardRes.json()) as {
      ok: boolean;
      dailyStatus?: string;
      dailyAttempted?: boolean;
      dailyBest: number;
      dailyAttemptedByTier?: Record<string, boolean>;
    };
    expect(rHard.ok).toBe(true);
    expect(rHard.dailyStatus).toBe('died_first_run');
    expect(rHard.dailyAttempted).toBe(true);
    expect(rHard.dailyBest).toBe(2100);
    expect(rHard.dailyAttemptedByTier).toEqual({ easy: false, medium: true, hard: true });

    // /api/init returns per-tier lock flags
    const initRes = await h.app.request('/api/init');
    const initData = (await initRes.json()) as {
      dailyAttemptedByTier?: Record<string, boolean>;
    };
    expect(initData.dailyAttemptedByTier).toEqual({ easy: false, medium: true, hard: true });
  });

  it('resets all daily leaderboards and daily locks every 24 hours while preserving career scores and awarding highest-scoring champion flair', async () => {
    const h = createTestHarness(Date.UTC(2026, 11, 8, 12, 0, 0));

    // Bob posts 1500 on hard (locks hard by losing)
    h.setUser('bob');
    const sBob = await startRun(h.app, 'hard');
    if (!sBob.ok) throw new Error('start failed');
    h.advanceMs(25_000);
    await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: sBob.token,
        score: 1500,
        theme: 'forest',
        tier: 'hard',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 25,
        victory: false,
        rank: 'B',
        grazes: 3,
        ringOuts: 0,
      }),
    });

    // Alice posts 3400 on medium (higher score than Bob on hard!) and locks medium on a 2nd run loss
    h.setUser('alice');
    const sAlice1 = await startRun(h.app, 'medium');
    if (!sAlice1.ok) throw new Error('start failed');
    h.advanceMs(45_000);
    await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: sAlice1.token,
        score: 3400,
        theme: 'forest',
        tier: 'medium',
        arenaLevel: 1,
        botLevel: 'medium',
        survived: 45,
        victory: true,
        rank: 'S',
        grazes: 8,
        ringOuts: 1,
      }),
    });
    const sAlice2 = await startRun(h.app, 'medium');
    if (!sAlice2.ok) throw new Error('start failed');
    h.advanceMs(15_000);
    await h.app.request('/api/run/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: sAlice2.token,
        score: 900,
        theme: 'forest',
        tier: 'medium',
        arenaLevel: 2,
        botLevel: 'medium',
        survived: 15,
        victory: false,
        rank: 'C',
        grazes: 1,
        ringOuts: 0,
      }),
    });

    // Advance 24 hours -> new UTC day
    h.advanceMs(MS_PER_DAY);
    const rolloverRes = await h.app.request('/internal/scheduler/daily-rollover', {
      method: 'POST',
    });
    expect(rolloverRes.status).toBe(200);
    // Highest overall score (alice 3400 on medium > bob 1500 on hard) wins champion flair
    expect(h.flairs).toHaveLength(1);
    expect(h.flairs[0].username).toBe('alice');

    // Check /api/init for alice on the new day: all daily locks reset to false, yesterdayWinner is alice (3400), careerScore preserved
    const initNextRes = await h.app.request('/api/init');
    const initNext = (await initNextRes.json()) as {
      dailyAttemptedByTier?: Record<string, boolean>;
      yesterdayWinner?: { username: string; score: number } | null;
      careerScore: number;
    };
    expect(initNext.dailyAttemptedByTier).toEqual({ easy: false, medium: false, hard: false });
    expect(initNext.yesterdayWinner?.username).toBe('alice');
    expect(initNext.yesterdayWinner?.score).toBe(3400);
    expect(initNext.careerScore).toBe(4300);

    // Check all 3 Daily Leaderboards are empty (0 players) on the new day while Career Leaderboard retains both players
    for (const scope of ['easy', 'medium', 'hard'] as const) {
      const lbRes = await h.app.request(`/api/leaderboard?tier=${scope}`);
      const lb = (await lbRes.json()) as { totalPlayers: number; rows: unknown[] };
      expect(lb.totalPlayers).toBe(0);
      expect(lb.rows).toHaveLength(0);
    }
    const careerRes = await h.app.request('/api/leaderboard?tier=career');
    const careerLb = (await careerRes.json()) as { totalPlayers: number };
    expect(careerLb.totalPlayers).toBe(2);
  });

  it('requires authentication on /api/phase0 write probes and isolates realtime probes from game channels', async () => {
    const h = createTestHarness();
    h.setUser(null);

    const unauthRedis = await h.app.request('/api/phase0/redis-check', { method: 'POST' });
    expect(unauthRedis.status).toBe(401);

    const unauthRt = await h.app.request('/api/phase0/realtime-check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'lb_2_medium', message: 'spoof' }),
    });
    expect(unauthRt.status).toBe(401);

    h.setUser('alice');
    const authRt = await h.app.request('/api/phase0/realtime-check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'lb_2_medium', message: 'hello' }),
    });
    expect(authRt.status).toBe(200);
    const rtBody = (await authRt.json()) as { channel: string };
    expect(rtBody.channel).toBe('phase0_lb_2_medium');
  });
});
