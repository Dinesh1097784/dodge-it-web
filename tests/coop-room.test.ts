import { describe, expect, it } from 'vitest';
import {
  ARENA_LEVEL_KEYS,
  COOP_CODE_ALPHABET,
  COOP_CODE_LENGTH,
  COOP_MAX_TOTAL_ENTITIES,
  COOP_PUBLIC_ROOM_STALE_MS,
  THEME_KEYS,
} from '@shared/constants';
import type {
  CoopRoomConfig,
  CoopRoomState,
  InitResponse,
  PublicRoomSummary,
} from '@shared/types';
import {
  createApp,
  type RedisStore,
  type RedisZEntry,
  type ServerDeps,
} from '../src/server/index';
import {
  careerLbKey,
  dailyLbKey,
  publicRoomsKey,
  roomChannelName,
  roomCodeKey,
  roomKey,
  roomPlayersKey,
  userKey,
} from '../src/server/lib/keys';
import { getServerDayInfo } from '../src/server/lib/time';

class CoopMockRedis implements RedisStore {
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
    return map ? Object.fromEntries(map.entries()) : {};
  }

  async hSet(key: string, fieldValues: Record<string, string>): Promise<void> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map<string, string>();
      this.hashes.set(key, map);
    }
    for (const [k, v] of Object.entries(fieldValues)) {
      map.set(k, v);
    }
  }

  async hDel(key: string, fields: string[]): Promise<number> {
    const map = this.hashes.get(key);
    if (!map) return 0;
    let count = 0;
    for (const f of fields) {
      if (map.delete(f)) count++;
    }
    return count;
  }

  async hIncrBy(key: string, field: string, value: number): Promise<number> {
    let map = this.hashes.get(key);
    if (!map) {
      map = new Map<string, string>();
      this.hashes.set(key, map);
    }
    const next = Number(map.get(field) ?? 0) + value;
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
    const v = this.zsets.get(key)?.get(member);
    return v === undefined ? null : v;
  }

  private getSortedAsc(key: string): RedisZEntry[] {
    const map = this.zsets.get(key);
    if (!map) return [];
    return Array.from(map.entries())
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => (a.score !== b.score ? a.score - b.score : a.member.localeCompare(b.member)));
  }

  async zRank(key: string, member: string): Promise<number | null> {
    const idx = this.getSortedAsc(key).findIndex((e) => e.member === member);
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

function createCoopHarness(initialNowMs = Date.UTC(2026, 11, 7, 12, 0, 0)) {
  const redis = new CoopMockRedis();
  let currentUser: string | null = 'host_user';
  let nowMs = initialNowMs;
  let seqUuid = 0;
  const realtimeMessages: Array<{ channel: string; data: unknown }> = [];

  const deps: Partial<ServerDeps> = {
    redis,
    auth: {
      async getCurrentUsername() {
        return currentUser;
      },
    },
    realtime: {
      async send(channel, data) {
        realtimeMessages.push({ channel, data });
      },
    },
    context: {},
    now: () => nowMs,
    uuid: () => `room-${++seqUuid}`,
  };

  return {
    app: createApp(deps),
    redis,
    setUser: (u: string | null) => {
      currentUser = u;
    },
    advanceMs: (delta: number) => {
      nowMs += delta;
    },
    realtimeMessages,
  };
}

function makeConfig(overrides: Partial<CoopRoomConfig> = {}): CoopRoomConfig {
  return {
    theme: 'slate',
    arenaLevel: 1,
    tier: 'medium',
    botsEnabled: true,
    botCount: 4,
    botLevel: 'medium',
    maxPlayers: 4,
    visibility: 'public',
    ...overrides,
  };
}

describe('Co-op Multiplayer Rooms (/api/room/*)', () => {
  it('allows creating rooms on ALL 5 arena levels (Lv 1..5) and any of the 5 themes regardless of solo unlock progress', async () => {
    const h = createCoopHarness();
    h.setUser('fresh_player');

    // Confirm solo arenaProgress is still Lv 1 across all tiers
    const init = (await (await h.app.request('/api/init')).json()) as InitResponse;
    expect(init.arenaProgress).toEqual({ easy: 1, medium: 1, hard: 1 });

    for (let i = 0; i < ARENA_LEVEL_KEYS.length; i++) {
      const arenaLevel = ARENA_LEVEL_KEYS[i];
      const theme = THEME_KEYS[i];
      const res = await h.app.request('/api/room/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          config: makeConfig({
            theme,
            arenaLevel,
            tier: 'hard',
            botLevel: 'hard',
            botsEnabled: true,
            botCount: 5,
            maxPlayers: 5,
          }),
        }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean; room: CoopRoomState };
      expect(body.ok).toBe(true);
      expect(body.room.config.theme).toBe(theme);
      expect(body.room.config.arenaLevel).toBe(arenaLevel);
      expect(body.room.config.tier).toBe('hard');
      expect(body.room.config.botLevel).toBe('hard');
      expect(body.room.config.botCount).toBe(5);
    }
  });

  it('enforces bots + maxPlayers <= 10 on room creation, config update, and botsEnabled=false normalization', async () => {
    const h = createCoopHarness();
    h.setUser('host_user');

    // 7 bots + 4 maxPlayers = 11 -> rejected
    const badRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({ botsEnabled: true, botCount: 7, maxPlayers: 4 }),
      }),
    });
    expect(badRes.status).toBe(400);

    // 6 bots + 4 maxPlayers = 10 -> allowed
    const okRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({ botsEnabled: true, botCount: 6, maxPlayers: 4 }),
      }),
    });
    expect(okRes.status).toBe(200);
    const created = (await okRes.json()) as { ok: boolean; room: CoopRoomState };

    // Updating config to 8 bots + 3 maxPlayers = 11 -> rejected
    const badUpdate = await h.app.request(`/api/room/${created.room.id}/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({ botsEnabled: true, botCount: 8, maxPlayers: 3 }),
      }),
    });
    expect(badUpdate.status).toBe(400);

    // botsEnabled: false with 10 maxPlayers -> normalized to botCount: 0, allowed
    const noBotsRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({ botsEnabled: false, botCount: 4, maxPlayers: COOP_MAX_TOTAL_ENTITIES }),
      }),
    });
    expect(noBotsRes.status).toBe(200);
    const noBotsBody = (await noBotsRes.json()) as { ok: boolean; room: CoopRoomState };
    expect(noBotsBody.room.config.botsEnabled).toBe(false);
    expect(noBotsBody.room.config.botCount).toBe(0);
    expect(noBotsBody.room.config.maxPlayers).toBe(10);
  });

  it('atomically enforces capacity on simultaneous joins so maxPlayers and 10-entity limit cannot be exceeded', async () => {
    const h = createCoopHarness();
    h.setUser('host_user');

    // maxPlayers = 2 (host + 1 guest), bots = 8 -> total = 10
    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({ botsEnabled: true, botCount: 8, maxPlayers: 2 }),
      }),
    });
    const { room } = (await createRes.json()) as { room: CoopRoomState };

    // Two guests try to join simultaneously
    const joinAs = async (username: string) => {
      // Simulate distinct callers hitting join concurrently
      const req = new Request('http://localhost/api/room/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roomId: room.id }),
      });
      // Capture user per call sequentially around hIncrBy or fire via sequential interleaved promises
      h.setUser(username);
      return h.app.request(req);
    };

    const r1Promise = joinAs('guest_a');
    const r2Promise = joinAs('guest_b');
    const [res1, res2] = await Promise.all([r1Promise, r2Promise]);
    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const roomRes = await h.app.request(`/api/room/${room.id}`);
    const latest = (await roomRes.json()) as { room: CoopRoomState };
    expect(latest.room.players).toHaveLength(2);
  });

  it('creates private rooms with unambiguous 6-char keys, supports join by key, and excludes private rooms from public listing', async () => {
    const h = createCoopHarness();
    h.setUser('host_user');

    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({
          theme: 'sunset',
          arenaLevel: 5,
          tier: 'hard',
          botLevel: 'easy',
          botCount: 2,
          maxPlayers: 4,
          visibility: 'private',
        }),
      }),
    });
    expect(createRes.status).toBe(200);
    const { room } = (await createRes.json()) as { room: CoopRoomState };
    expect(room.code).toBeTruthy();
    expect(room.code).toHaveLength(COOP_CODE_LENGTH);
    for (const ch of room.code!) {
      expect(COOP_CODE_ALPHABET).toContain(ch);
    }

    // Private room must NOT appear in GET /api/room/public
    const pubRes = await h.app.request('/api/room/public');
    const pubBody = (await pubRes.json()) as { rooms: PublicRoomSummary[] };
    expect(pubBody.rooms).toHaveLength(0);

    // Join using lowercase key works
    h.setUser('guest_one');
    const joinRes = await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: room.code!.toLowerCase() }),
    });
    expect(joinRes.status).toBe(200);
    const joinBody = (await joinRes.json()) as { ok: boolean; room: CoopRoomState };
    expect(joinBody.room.id).toBe(room.id);
    expect(joinBody.room.players.map((p) => p.username)).toEqual(['host_user', 'guest_one']);

    // Unknown key rejected with 404
    h.setUser('guest_two');
    const badKeyRes = await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'ZZZZZZ' }),
    });
    expect(badKeyRes.status).toBe(404);
  });

  it('lists public rooms with full metadata, allows host early start with 1 player, rematch to lobby, and cleans up all Redis keys on host close', async () => {
    const h = createCoopHarness();
    h.setUser('host_user');

    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({
          theme: 'city',
          arenaLevel: 4,
          tier: 'hard',
          botsEnabled: true,
          botCount: 3,
          botLevel: 'hard',
          maxPlayers: 5,
          visibility: 'public',
        }),
      }),
    });
    const { room } = (await createRes.json()) as { room: CoopRoomState };

    const pub1 = (await (await h.app.request('/api/room/public')).json()) as {
      rooms: PublicRoomSummary[];
    };
    expect(pub1.rooms).toEqual([
      expect.objectContaining({
        id: room.id,
        host: 'host_user',
        playerCount: 1,
        maxPlayers: 5,
        botCount: 3,
        botLevel: 'hard',
        theme: 'city',
        arenaLevel: 4,
        tier: 'hard',
      }),
    ]);

    // Host starts early with 1 human player
    const startRes = await h.app.request(`/api/room/${room.id}/start`, { method: 'POST' });
    expect(startRes.status).toBe(200);
    const startBody = (await startRes.json()) as { ok: boolean; room: CoopRoomState; matchSeed: number };
    expect(startBody.room.status).toBe('playing');
    expect(typeof startBody.matchSeed).toBe('number');

    // Started room is removed from mm:open public listing
    const pubAfterStart = (await (await h.app.request('/api/room/public')).json()) as {
      rooms: PublicRoomSummary[];
    };
    expect(pubAfterStart.rooms).toHaveLength(0);

    // Host ends match via snapshot relay and returns to lobby for rematch
    const endSnapRes = await h.app.request(`/api/room/${room.id}/snapshot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'match_end',
        victory: true,
        bossSlain: false,
        results: [
          {
            username: 'host_user',
            survived: 45,
            grazes: 6,
            ringOuts: 2,
            score: 8400,
            rank: 'S+',
            aliveAtEnd: true,
          },
        ],
      }),
    });
    expect(endSnapRes.status).toBe(200);

    const lobbyRes = await h.app.request(`/api/room/${room.id}/lobby`, { method: 'POST' });
    expect(lobbyRes.status).toBe(200);
    const lobbyBody = (await lobbyRes.json()) as { room: CoopRoomState };
    expect(lobbyBody.room.status).toBe('lobby');

    // Public room re-appears in listing when back in lobby
    const pubBack = (await (await h.app.request('/api/room/public')).json()) as {
      rooms: PublicRoomSummary[];
    };
    expect(pubBack.rooms).toHaveLength(1);

    // Host closes room -> cleans up room:{id}, room:{id}:p, mm:open, and broadcasts room_closed
    const closeRes = await h.app.request(`/api/room/${room.id}/leave`, { method: 'POST' });
    expect(closeRes.status).toBe(200);
    expect(await h.redis.hGetAll(roomKey(room.id))).toEqual({});
    expect(await h.redis.hGetAll(roomPlayersKey(room.id))).toEqual({});
    expect(await h.redis.zCard(publicRoomsKey())).toBe(0);
    expect(
      h.realtimeMessages.some(
        (m) =>
          m.channel === roomChannelName(room.id) &&
          (m.data as { type?: string }).type === 'room_closed',
      ),
    ).toBe(true);
  });

  it('cleans up private room code key on host close and never touches daily leaderboards, career, streaks, or solo unlocks', async () => {
    const nowMs = Date.UTC(2026, 11, 7, 12, 0, 0);
    const day = getServerDayInfo(nowMs).day;
    const h = createCoopHarness(nowMs);
    h.setUser('host_user');

    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ config: makeConfig({ visibility: 'private', arenaLevel: 5 }) }),
    });
    const { room } = (await createRes.json()) as { room: CoopRoomState };
    expect(await h.redis.get(roomCodeKey(room.code!))).toBe(room.id);

    await h.app.request(`/api/room/${room.id}/start`, { method: 'POST' });
    await h.app.request(`/api/room/${room.id}/snapshot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'match_end',
        victory: true,
        bossSlain: true,
        results: [
          {
            username: 'host_user',
            survived: 45,
            grazes: 10,
            ringOuts: 4,
            score: 14000,
            rank: 'S+',
            aliveAtEnd: true,
          },
        ],
      }),
    });
    await h.app.request(`/api/room/${room.id}/leave`, { method: 'POST' });

    expect(await h.redis.get(roomCodeKey(room.code!))).toBeNull();
    // Isolation checks: no solo boards, career board, or user state mutated
    expect(await h.redis.zCard(dailyLbKey(day, 'easy'))).toBe(0);
    expect(await h.redis.zCard(dailyLbKey(day, 'medium'))).toBe(0);
    expect(await h.redis.zCard(dailyLbKey(day, 'hard'))).toBe(0);
    expect(await h.redis.zCard(careerLbKey())).toBe(0);
    expect(await h.redis.hGetAll(userKey('host_user'))).toEqual({});
  });

  it('rejects logged-out guests with 401 on Co-op room mutations', async () => {
    const h = createCoopHarness();
    h.setUser(null);

    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ config: makeConfig() }),
    });
    expect(createRes.status).toBe(401);

    const joinRes = await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: 'room-1' }),
    });
    expect(joinRes.status).toBe(401);
  });

  it('allows host to edit room settings in lobby, prevents maxPlayers below current players, and broadcasts mid-match guest leaves', async () => {
    const h = createCoopHarness();
    h.setUser('host_user');

    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({
          theme: 'slate',
          arenaLevel: 1,
          tier: 'easy',
          botsEnabled: true,
          botCount: 2,
          botLevel: 'easy',
          maxPlayers: 4,
          visibility: 'public',
        }),
      }),
    });
    const { room } = (await createRes.json()) as { room: CoopRoomState };

    // Two guests join -> 3 players total
    h.setUser('guest_1');
    expect((await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: room.id }),
    })).status).toBe(200);

    h.setUser('guest_2');
    expect((await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: room.id }),
    })).status).toBe(200);

    // Host cannot set maxPlayers below current player count (3)
    h.setUser('host_user');
    const badCfgRes = await h.app.request(`/api/room/${room.id}/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({ maxPlayers: 2, botCount: 2 }),
      }),
    });
    expect(badCfgRes.status).toBe(400);

    // Host edits config in lobby -> broadcasts updated room_state
    const goodCfgRes = await h.app.request(`/api/room/${room.id}/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({
          theme: 'office',
          arenaLevel: 5,
          tier: 'hard',
          botsEnabled: true,
          botCount: 5,
          botLevel: 'hard',
          maxPlayers: 3,
          visibility: 'public',
        }),
      }),
    });
    expect(goodCfgRes.status).toBe(200);
    const updatedCfg = (await goodCfgRes.json()) as { ok: boolean; room: CoopRoomState };
    expect(updatedCfg.room.config).toMatchObject({
      theme: 'office',
      arenaLevel: 5,
      tier: 'hard',
      botCount: 5,
      botLevel: 'hard',
      maxPlayers: 3,
    });

    // Start match, then guest_2 disconnects/leaves mid-match
    expect((await h.app.request(`/api/room/${room.id}/start`, { method: 'POST' })).status).toBe(200);
    h.realtimeMessages.length = 0;

    h.setUser('guest_2');
    const leaveRes = await h.app.request(`/api/room/${room.id}/leave`, { method: 'POST' });
    expect(leaveRes.status).toBe(200);
    const leaveBody = (await leaveRes.json()) as { ok: boolean; closed: boolean; room: CoopRoomState };
    expect(leaveBody.closed).toBe(false);
    expect(leaveBody.room.players.map((p) => p.username)).toEqual(['host_user', 'guest_1']);

    const roomStateBroadcast = h.realtimeMessages.find(
      (m) => m.channel === roomChannelName(room.id) && (m.data as { type?: string }).type === 'room_state',
    );
    expect(roomStateBroadcast).toBeTruthy();
    const broadcastPlayers = ((roomStateBroadcast!.data as { room: CoopRoomState }).room.players).map(
      (p) => p.username,
    );
    expect(broadcastPlayers).toEqual(['host_user', 'guest_1']);
  });

  it('keeps active public rooms alive via host heartbeat and prunes stale crashed rooms from /public and /join', async () => {
    const h = createCoopHarness();
    h.setUser('host_user');

    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ config: makeConfig({ visibility: 'public' }) }),
    });
    expect(createRes.status).toBe(200);
    const { room } = (await createRes.json()) as { room: CoopRoomState };

    // Guest joins, then tries to call heartbeat -> rejected 403 (host only)
    h.setUser('guest_1');
    expect((await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: room.id }),
    })).status).toBe(200);

    const guestHbRes = await h.app.request(`/api/room/${room.id}/heartbeat`, { method: 'POST' });
    expect(guestHbRes.status).toBe(403);

    // Advance close to stale threshold; host heartbeat refreshes updatedAtMs and mm:open score
    h.advanceMs(COOP_PUBLIC_ROOM_STALE_MS - 5000);
    h.setUser('host_user');
    const hostHbRes = await h.app.request(`/api/room/${room.id}/heartbeat`, { method: 'POST' });
    expect(hostHbRes.status).toBe(200);

    // Advance another 10s (past original creation + stale threshold, but only 10s after host heartbeat)
    h.advanceMs(10_000);
    const pubFresh = (await (await h.app.request('/api/room/public')).json()) as {
      rooms: PublicRoomSummary[];
    };
    expect(pubFresh.rooms).toHaveLength(1);
    expect(pubFresh.rooms[0]!.id).toBe(room.id);

    // Now host crashes and stops heartbeating past COOP_PUBLIC_ROOM_STALE_MS
    h.advanceMs(COOP_PUBLIC_ROOM_STALE_MS + 1000);
    const pubStale = (await (await h.app.request('/api/room/public')).json()) as {
      rooms: PublicRoomSummary[];
    };
    expect(pubStale.rooms).toHaveLength(0);
    expect(await h.redis.zCard(publicRoomsKey())).toBe(0);

    // Joining the stale public room is rejected with 404
    h.setUser('guest_2');
    const joinStaleRes = await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: room.id }),
    });
    expect(joinStaleRes.status).toBe(404);
  });

  it('persists lastEnd summary on match_end snapshot and clears it on return to lobby', async () => {
    const h = createCoopHarness();
    h.setUser('host_user');

    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ config: makeConfig({ visibility: 'public' }) }),
    });
    const { room } = (await createRes.json()) as { room: CoopRoomState };

    const startRes = await h.app.request(`/api/room/${room.id}/start`, { method: 'POST' });
    expect(startRes.status).toBe(200);

    const endRes = await h.app.request(`/api/room/${room.id}/snapshot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'match_end',
        victory: true,
        bossSlain: false,
        results: [
          {
            username: 'host_user',
            survived: 45,
            grazes: 5,
            ringOuts: 1,
            score: 1450,
            rank: 'S',
            aliveAtEnd: true,
          },
        ],
      }),
    });
    expect(endRes.status).toBe(200);

    const getEndedRes = await h.app.request(`/api/room/${room.id}`);
    expect(getEndedRes.status).toBe(200);
    const { room: endedRoom } = (await getEndedRes.json()) as { room: CoopRoomState };
    expect(endedRoom.status).toBe('ended');
    expect(endedRoom.lastEnd).toEqual({
      victory: true,
      bossSlain: false,
      results: [
        {
          username: 'host_user',
          survived: 45,
          grazes: 5,
          ringOuts: 1,
          score: 1450,
          rank: 'S',
          aliveAtEnd: true,
        },
      ],
    });

    const lobbyRes = await h.app.request(`/api/room/${room.id}/lobby`, { method: 'POST' });
    expect(lobbyRes.status).toBe(200);
    const { room: lobbyRoom } = (await lobbyRes.json()) as { room: CoopRoomState };
    expect(lobbyRoom.status).toBe('lobby');
    expect(lobbyRoom.lastEnd).toBeNull();
  });

  it('supports random map resolution and host weapon toggles on Custom rooms', async () => {
    const h = createCoopHarness();
    h.setUser('host_custom');
    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({
          theme: 'random',
          enabledWeapons: ['rocket_launcher', 'bumper_drone'],
        }),
      }),
    });
    expect(createRes.status).toBe(200);
    const { room } = (await createRes.json()) as { room: CoopRoomState };
    expect(room.config.theme).toBe('random');
    expect(room.config.enabledWeapons).toEqual(['rocket_launcher', 'bumper_drone']);

    const startRes = await h.app.request(`/api/room/${room.id}/start`, { method: 'POST' });
    expect(startRes.status).toBe(200);
    const { room: startedRoom } = (await startRes.json()) as { room: CoopRoomState };
    expect(startedRoom.config.theme).toBe('random');
    expect(THEME_KEYS).toContain(startedRoom.activeTheme);

    const lobbyRes = await h.app.request(`/api/room/${room.id}/lobby`, { method: 'POST' });
    expect(lobbyRes.status).toBe(200);
    const { room: returnedRoom } = (await lobbyRes.json()) as { room: CoopRoomState };
    expect(returnedRoom.activeTheme).toBeNull();

    // Allow disabling all weapons cleanly (empty array)
    const noWeaponsRes = await h.app.request(`/api/room/${room.id}/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: makeConfig({ theme: 'random', enabledWeapons: [] }),
      }),
    });
    expect(noWeaponsRes.status).toBe(200);
    const { room: noWeaponsRoom } = (await noWeaponsRes.json()) as { room: CoopRoomState };
    expect(noWeaponsRoom.config.enabledWeapons).toEqual([]);

    // Reject unknown weapon IDs
    const badRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: {
          ...makeConfig(),
          enabledWeapons: ['not_a_weapon'],
        },
      }),
    });
    expect(badRes.status).toBe(400);
  });

  it('supports Custom team mode (duos), team switching, and server-synced equippedSkills', async () => {
    const h = createCoopHarness();
    h.setUser('alice');
    await h.app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ equippedSkills: ['chrono_blink', 'tectonic_wall'] }),
    });
    const createRes = await h.app.request('/api/room/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ config: { ...makeConfig(), mode: 'duos' } }),
    });
    expect(createRes.status).toBe(200);
    const { room } = (await createRes.json()) as { room: CoopRoomState };
    expect(room.config.mode).toBe('duos');
    expect(room.players[0].equippedSkills).toEqual(['chrono_blink', 'tectonic_wall']);

    h.setUser('bob');
    await h.app.request('/api/skills/equip', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ equippedSkills: ['shockwave_whip'] }),
    });
    const joinRes = await h.app.request('/api/room/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: room.id }),
    });
    expect(joinRes.status).toBe(200);
    const { room: joined } = (await joinRes.json()) as { room: CoopRoomState };
    const alice = joined.players.find((p) => p.username === 'alice')!;
    const bob = joined.players.find((p) => p.username === 'bob')!;
    expect(bob.equippedSkills).toEqual(['shockwave_whip']);
    expect(alice.teamId).not.toBe(bob.teamId);

    // Bob switches onto Alice's team
    const swRes = await h.app.request(`/api/room/${room.id}/team`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ teamId: alice.teamId }),
    });
    expect(swRes.status).toBe(200);
    const { room: switched } = (await swRes.json()) as { room: CoopRoomState };
    expect(switched.players.find((p) => p.username === 'bob')?.teamId).toBe(alice.teamId);
  });
});
