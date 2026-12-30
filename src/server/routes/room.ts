import { randomInt } from 'node:crypto';
import { BRAWL_QUEUE_MODES, BRAWL_SKILL_IDS, BRAWL_WEAPON_IDS } from '@shared/brawlConstants.js';
import {
  COOP_CODE_ALPHABET,
  COOP_CODE_LENGTH,
  COOP_MAX_TOTAL_ENTITIES,
  COOP_PLAYER_COLORS,
  COOP_PUBLIC_ROOM_STALE_MS,
  COOP_ROOM_TTL_SECONDS,
  THEME_KEYS,
} from '@shared/constants.js';
import type {
  BrawlQueueMode,
  BrawlSkillId,
  BrawlWeaponId,
  CoopBumpIntent,
  CoopMatchEndSummary,
  CoopPlayerInfo,
  CoopPlayerResult,
  CoopRealtimeMessage,
  CoopRoomConfig,
  CoopRoomState,
  PublicRoomSummary,
  RoomStatus,
  RoomVisibility,
  ThemeKey,
} from '@shared/types.js';
import { Hono } from 'hono';
import type { ServerDeps } from '../lib/deps.js';
import { getPlayerSkills } from './skills.js';
import {
  publicRoomsKey,
  roomChannelName,
  roomCodeKey,
  roomKey,
  roomPlayersKey,
} from '../lib/keys.js';
import {
  isValidArenaLevel,
  isValidBotLevel,
  isValidRunRank,
  isValidTheme,
  isValidTier,
} from '../lib/validate.js';

function isValidVisibility(value: unknown): value is RoomVisibility {
  return value === 'public' || value === 'private';
}

function isValidRoomStatus(value: unknown): value is RoomStatus {
  return value === 'lobby' || value === 'playing' || value === 'ended';
}

function validateRoomConfig(
  raw: unknown,
): { ok: true; data: CoopRoomConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Room config must be an object' };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.theme !== 'random' && !isValidTheme(obj.theme)) {
    return { ok: false, error: 'Invalid boss/theme' };
  }
  let enabledWeapons: BrawlWeaponId[] = [...BRAWL_WEAPON_IDS];
  if (obj.enabledWeapons !== undefined) {
    if (!Array.isArray(obj.enabledWeapons)) {
      return { ok: false, error: 'enabledWeapons must be an array' };
    }
    const validSet = new Set<string>(BRAWL_WEAPON_IDS);
    const deduped: BrawlWeaponId[] = [];
    for (const w of obj.enabledWeapons) {
      if (typeof w !== 'string' || !validSet.has(w)) {
        return { ok: false, error: `Invalid weapon id: ${String(w)}` };
      }
      if (!deduped.includes(w as BrawlWeaponId)) {
        deduped.push(w as BrawlWeaponId);
      }
    }
    enabledWeapons = deduped;
  }
  if (!isValidArenaLevel(obj.arenaLevel)) {
    return { ok: false, error: 'Invalid arenaLevel (expected 1..5)' };
  }
  if (!isValidTier(obj.tier)) {
    return { ok: false, error: 'Invalid game difficulty tier' };
  }
  if (typeof obj.botsEnabled !== 'boolean') {
    return { ok: false, error: 'Invalid botsEnabled flag' };
  }
  if (!isValidBotLevel(obj.botLevel)) {
    return { ok: false, error: 'Invalid botLevel' };
  }
  if (
    typeof obj.botCount !== 'number' ||
    !Number.isInteger(obj.botCount) ||
    obj.botCount < 0 ||
    obj.botCount > COOP_MAX_TOTAL_ENTITIES - 1
  ) {
    return { ok: false, error: 'Invalid botCount (expected 0..9)' };
  }
  if (
    typeof obj.maxPlayers !== 'number' ||
    !Number.isInteger(obj.maxPlayers) ||
    obj.maxPlayers < 1 ||
    obj.maxPlayers > COOP_MAX_TOTAL_ENTITIES
  ) {
    return { ok: false, error: 'Invalid maxPlayers (expected 1..10)' };
  }
  if (!isValidVisibility(obj.visibility)) {
    return { ok: false, error: 'Invalid visibility (expected public or private)' };
  }

  let mode: Exclude<BrawlQueueMode, 'custom'> = 'solos';
  if (obj.mode !== undefined) {
    if (obj.mode !== 'solos' && obj.mode !== 'duos' && obj.mode !== 'trios' && obj.mode !== 'squads') {
      return { ok: false, error: 'Invalid mode (expected solos, duos, trios, or squads)' };
    }
    mode = obj.mode;
  }

  const effectiveBotCount = obj.botsEnabled ? obj.botCount : 0;
  if (effectiveBotCount + obj.maxPlayers > COOP_MAX_TOTAL_ENTITIES) {
    return {
      ok: false,
      error: `Total entities (bots + maxPlayers) cannot exceed ${COOP_MAX_TOTAL_ENTITIES}`,
    };
  }

  return {
    ok: true,
    data: {
      theme: obj.theme,
      arenaLevel: obj.arenaLevel,
      tier: obj.tier,
      botsEnabled: obj.botsEnabled,
      botCount: effectiveBotCount,
      botLevel: obj.botLevel,
      maxPlayers: obj.maxPlayers,
      visibility: obj.visibility,
      enabledWeapons,
      mode,
    },
  };
}

function generateCandidateCode(): string {
  let out = '';
  for (let i = 0; i < COOP_CODE_LENGTH; i++) {
    out += COOP_CODE_ALPHABET[randomInt(COOP_CODE_ALPHABET.length)];
  }
  return out;
}

async function generateUniqueRoomCode(deps: ServerDeps): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = generateCandidateCode();
    const existing = await deps.redis.get(roomCodeKey(code));
    if (!existing) return code;
  }
  return generateCandidateCode();
}

function parsePlayersHash(
  rawHash: Record<string, string>,
): CoopPlayerInfo[] {
  const list: CoopPlayerInfo[] = [];
  for (const [username, raw] of Object.entries(rawHash)) {
    try {
      const parsed = JSON.parse(raw) as Partial<CoopPlayerInfo>;
      const equippedSkills = Array.isArray(parsed.equippedSkills)
        ? parsed.equippedSkills
            .filter((s): s is BrawlSkillId => typeof s === 'string' && BRAWL_SKILL_IDS.includes(s as BrawlSkillId))
            .slice(0, 4)
        : undefined;
      list.push({
        username,
        colorIdx:
          typeof parsed.colorIdx === 'number' && Number.isInteger(parsed.colorIdx)
            ? parsed.colorIdx
            : 0,
        isHost: Boolean(parsed.isHost),
        joinedAtMs:
          typeof parsed.joinedAtMs === 'number' && Number.isFinite(parsed.joinedAtMs)
            ? parsed.joinedAtMs
            : 0,
        ...(typeof parsed.teamId === 'number' && Number.isInteger(parsed.teamId) && parsed.teamId >= 0
          ? { teamId: parsed.teamId }
          : {}),
        ...(equippedSkills ? { equippedSkills } : {}),
      });
    } catch {
      // Ignore malformed player entry.
    }
  }
  return list.sort((a, b) => {
    if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
    return a.joinedAtMs - b.joinedAtMs || a.username.localeCompare(b.username);
  });
}

function parseRoomState(
  id: string,
  hash: Record<string, string>,
  playersHash: Record<string, string>,
): CoopRoomState | null {
  if (!hash || Object.keys(hash).length === 0 || !hash.host) return null;
  let configParsed: unknown = null;
  try {
    configParsed = hash.config ? JSON.parse(hash.config) : null;
  } catch {
    return null;
  }
  const validated = validateRoomConfig(configParsed);
  if (!validated.ok) return null;

  const status = isValidRoomStatus(hash.status) ? hash.status : 'lobby';
  const matchSeedRaw = hash.matchSeed ? Number(hash.matchSeed) : null;
  let lastEnd: CoopMatchEndSummary | null = null;
  if (hash.lastEnd) {
    try {
      const parsedEnd = JSON.parse(hash.lastEnd) as Partial<CoopMatchEndSummary>;
      if (parsedEnd && typeof parsedEnd === 'object' && Array.isArray(parsedEnd.results)) {
        lastEnd = {
          victory: Boolean(parsedEnd.victory),
          bossSlain: Boolean(parsedEnd.bossSlain),
          results: parsedEnd.results,
        };
      }
    } catch {
      lastEnd = null;
    }
  }

  return {
    id,
    host: hash.host,
    code: hash.code && hash.code.length > 0 ? hash.code : null,
    status,
    config: validated.data,
    players: parsePlayersHash(playersHash),
    matchSeed:
      matchSeedRaw !== null && Number.isFinite(matchSeedRaw) ? matchSeedRaw : null,
    activeTheme: hash.activeTheme && isValidTheme(hash.activeTheme) ? hash.activeTheme : null,
    lastEnd,
    createdAtMs: Number(hash.createdAtMs) || 0,
    updatedAtMs: Number(hash.updatedAtMs) || 0,
  };
}

function pickNextColorIdx(players: CoopPlayerInfo[]): number {
  const used = new Set(players.map((p) => p.colorIdx));
  for (let i = 0; i < COOP_PLAYER_COLORS.length; i++) {
    if (!used.has(i)) return i;
  }
  return players.length % COOP_PLAYER_COLORS.length;
}

function isPublicRoomStale(room: CoopRoomState, nowMs: number): boolean {
  return (
    room.status === 'lobby' &&
    room.config.visibility === 'public' &&
    nowMs - room.updatedAtMs > COOP_PUBLIC_ROOM_STALE_MS
  );
}

async function refreshRoomTtls(
  deps: ServerDeps,
  id: string,
  code: string | null,
): Promise<void> {
  await Promise.all([
    deps.redis.expire(roomKey(id), COOP_ROOM_TTL_SECONDS),
    deps.redis.expire(roomPlayersKey(id), COOP_ROOM_TTL_SECONDS),
    code ? deps.redis.expire(roomCodeKey(code), COOP_ROOM_TTL_SECONDS) : Promise.resolve(),
  ]);
}

async function broadcastRoom(
  deps: ServerDeps,
  roomId: string,
  message: CoopRealtimeMessage,
): Promise<void> {
  try {
    await deps.realtime.send(roomChannelName(roomId), message);
  } catch {
    // Do not fail HTTP requests if realtime transport drops a message.
  }
}

async function resolveUsername(deps: ServerDeps): Promise<string | null> {
  const ctxUser = deps.context.getUsername?.();
  if (typeof ctxUser === 'string' && ctxUser.length > 0) {
    return ctxUser;
  }
  return (await deps.auth.getCurrentUsername()) ?? null;
}

export function createRoomRoutes(deps: ServerDeps): Hono {
  const router = new Hono();
  const ROOM_AUTH_TTL_MS = 2_000;
  const roomAuthCache = new Map<string, { host: string; members: Set<string>; expiresAt: number }>();

  function updateRoomAuthCache(room: CoopRoomState): void {
    roomAuthCache.set(room.id, {
      host: room.host,
      members: new Set(room.players.map((p) => p.username)),
      expiresAt: deps.now() + ROOM_AUTH_TTL_MS,
    });
  }

  async function getRoomAuth(
    roomId: string,
    forceRefresh = false,
  ): Promise<{ host: string; members: Set<string>; expiresAt: number } | null> {
    const nowMs = deps.now();
    if (!forceRefresh) {
      const cached = roomAuthCache.get(roomId);
      if (cached && nowMs < cached.expiresAt) {
        return cached;
      }
    }
    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(roomKey(roomId)),
      deps.redis.hGetAll(roomPlayersKey(roomId)),
    ]);
    if (!hash || !hash.host) {
      roomAuthCache.delete(roomId);
      return null;
    }
    const entry = {
      host: hash.host,
      members: new Set(Object.keys(playersHash || {})),
      expiresAt: nowMs + ROOM_AUTH_TTL_MS,
    };
    roomAuthCache.set(roomId, entry);
    return entry;
  }

  router.post('/create', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Sign in to play Custom rooms' }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }

    const bodyConfig =
      rawBody && typeof rawBody === 'object' && 'config' in rawBody
        ? (rawBody as { config: unknown }).config
        : rawBody;
    const parsedConfig = validateRoomConfig(bodyConfig);
    if (!parsedConfig.ok) {
      return c.json({ ok: false, error: parsedConfig.error }, 400);
    }

    const nowMs = deps.now();

    const existingPublic = await deps.redis.zRange(publicRoomsKey(), 0, 29, {
      by: 'rank',
      reverse: true,
    });
    for (const entry of existingPublic) {
      const oldId = entry.member;
      const oldHash = await deps.redis.hGetAll(roomKey(oldId));
      if (oldHash && oldHash.host === username) {
        await deps.redis.zRem?.(publicRoomsKey(), [oldId]);
        if (oldHash.code) {
          await deps.redis.del(roomCodeKey(oldHash.code));
        }
        await Promise.all([deps.redis.del(roomKey(oldId)), deps.redis.del(roomPlayersKey(oldId))]);
        roomAuthCache.delete(oldId);
        await broadcastRoom(deps, oldId, {
          type: 'room_closed',
          roomId: oldId,
          reason: 'Host opened a new room',
        });
      }
    }

    const id = deps.uuid().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24) || `r${nowMs}`;
    const config = parsedConfig.data;
    const code = config.visibility === 'private' ? await generateUniqueRoomCode(deps) : null;

    const hostSkills = await getPlayerSkills(deps.redis, username);
    const hostPlayer: CoopPlayerInfo = {
      username,
      colorIdx: 0,
      isHost: true,
      joinedAtMs: nowMs,
      teamId: 0,
      equippedSkills: hostSkills.equippedSkills,
    };

    await deps.redis.hSet(roomKey(id), {
      id,
      host: username,
      code: code ?? '',
      status: 'lobby',
      config: JSON.stringify(config),
      playerCount: '1',
      matchSeed: '',
      createdAtMs: String(nowMs),
      updatedAtMs: String(nowMs),
    });
    await deps.redis.hSet(roomPlayersKey(id), {
      [username]: JSON.stringify(hostPlayer),
    });

    if (code) {
      await deps.redis.set(roomCodeKey(code), id);
    }
    if (config.visibility === 'public') {
      await deps.redis.zAdd(publicRoomsKey(), { member: id, score: nowMs });
    }
    await refreshRoomTtls(deps, id, code);

    const room: CoopRoomState = {
      id,
      host: username,
      code,
      status: 'lobby',
      config,
      players: [hostPlayer],
      matchSeed: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    updateRoomAuthCache(room);

    return c.json({ ok: true, room }, 200);
  });

  router.get('/public', async (c) => {
    const nowMs = deps.now();
    const zEntries = await deps.redis.zRange(publicRoomsKey(), 0, 29, {
      by: 'rank',
      reverse: true,
    });

    const summaries: PublicRoomSummary[] = [];
    const staleIds: string[] = [];

    for (const entry of zEntries) {
      const id = entry.member;
      const [hash, playersHash] = await Promise.all([
        deps.redis.hGetAll(roomKey(id)),
        deps.redis.hGetAll(roomPlayersKey(id)),
      ]);
      const room = parseRoomState(id, hash, playersHash);
      if (
        !room ||
        room.status !== 'lobby' ||
        room.config.visibility !== 'public' ||
        room.players.length === 0 ||
        isPublicRoomStale(room, nowMs)
      ) {
        staleIds.push(id);
        continue;
      }
      summaries.push({
        id: room.id,
        host: room.host,
        playerCount: room.players.length,
        maxPlayers: room.config.maxPlayers,
        botCount: room.config.botsEnabled ? room.config.botCount : 0,
        botLevel: room.config.botLevel,
        theme: room.config.theme,
        arenaLevel: room.config.arenaLevel,
        tier: room.config.tier,
        updatedAtMs: room.updatedAtMs,
      });
    }

    if (staleIds.length > 0) {
      await deps.redis.zRem?.(publicRoomsKey(), staleIds);
    }

    const rawOffset = Number(c.req.query('offset') ?? '0');
    const rawLimit = Number(c.req.query('limit') ?? '8');
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(30, rawLimit) : 8;
    const page = summaries.slice(offset, offset + limit);

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json(
      {
        ok: true,
        rooms: page,
        total: summaries.length,
        hasMore: offset + page.length < summaries.length,
      },
      200,
    );
  });

  router.post('/join', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Sign in to play Custom rooms' }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object') {
      return c.json({ ok: false, error: 'Invalid request body' }, 400);
    }

    const body = rawBody as { roomId?: unknown; code?: unknown };
    let targetRoomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';

    if (!targetRoomId && typeof body.code === 'string') {
      const normalizedCode = body.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (normalizedCode.length !== COOP_CODE_LENGTH) {
        return c.json({ ok: false, error: 'Invalid room key format' }, 400);
      }
      const mapped = await deps.redis.get(roomCodeKey(normalizedCode));
      if (!mapped) {
        return c.json({ ok: false, error: 'Room key not found or expired' }, 404);
      }
      targetRoomId = mapped;
    }

    if (!targetRoomId) {
      return c.json({ ok: false, error: 'Provide a roomId or room key' }, 400);
    }

    const rKey = roomKey(targetRoomId);
    const pKey = roomPlayersKey(targetRoomId);

    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const existingRoom = parseRoomState(targetRoomId, hash, playersHash);
    if (!existingRoom) {
      return c.json({ ok: false, error: 'Room not found or closed' }, 404);
    }
    if (isPublicRoomStale(existingRoom, deps.now())) {
      await deps.redis.zRem?.(publicRoomsKey(), [targetRoomId]);
      return c.json({ ok: false, error: 'Room not found or closed' }, 404);
    }
    if (existingRoom.status !== 'lobby') {
      return c.json({ ok: false, error: 'Match has already started' }, 409);
    }

    if (playersHash[username]) {
      updateRoomAuthCache(existingRoom);
      return c.json({ ok: true, room: existingRoom }, 200);
    }

    const effectiveBots = existingRoom.config.botsEnabled ? existingRoom.config.botCount : 0;
    const claimed = await deps.redis.hIncrBy(rKey, 'playerCount', 1);
    if (
      claimed > existingRoom.config.maxPlayers ||
      claimed + effectiveBots > COOP_MAX_TOTAL_ENTITIES
    ) {
      await deps.redis.hIncrBy(rKey, 'playerCount', -1);
      return c.json({ ok: false, error: 'Room is full' }, 409);
    }

    const nowMs = deps.now();
    const [latestPlayersHash, joinSkills] = await Promise.all([
      deps.redis.hGetAll(pKey),
      getPlayerSkills(deps.redis, username),
    ]);
    const latestPlayers = parsePlayersHash(latestPlayersHash);
    const modeSpec = BRAWL_QUEUE_MODES[existingRoom.config.mode ?? 'solos'];
    let assignedTeamId = latestPlayers.length;
    if (modeSpec && modeSpec.teamSize > 1) {
      const teamCounts = new Array<number>(modeSpec.teamCount).fill(0);
      for (const lp of latestPlayers) {
        const tid = typeof lp.teamId === 'number' ? lp.teamId % modeSpec.teamCount : 0;
        teamCounts[tid]++;
      }
      let bestT = 0;
      let lowest = Infinity;
      for (let t = 0; t < modeSpec.teamCount; t++) {
        if (teamCounts[t] < modeSpec.teamSize && teamCounts[t] < lowest) {
          lowest = teamCounts[t];
          bestT = t;
        }
      }
      assignedTeamId = bestT;
    }
    const newPlayer: CoopPlayerInfo = {
      username,
      colorIdx: pickNextColorIdx(latestPlayers),
      isHost: false,
      joinedAtMs: nowMs,
      teamId: assignedTeamId,
      equippedSkills: joinSkills.equippedSkills,
    };

    await deps.redis.hSet(pKey, { [username]: JSON.stringify(newPlayer) });
    await deps.redis.hSet(rKey, { updatedAtMs: String(nowMs) });
    await refreshRoomTtls(deps, targetRoomId, existingRoom.code);

    const [updatedHash, updatedPlayersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const updatedRoom = parseRoomState(targetRoomId, updatedHash, updatedPlayersHash);
    if (!updatedRoom) {
      return c.json({ ok: false, error: 'Room state unavailable' }, 404);
    }
    updateRoomAuthCache(updatedRoom);

    await broadcastRoom(deps, targetRoomId, { type: 'room_state', room: updatedRoom });
    return c.json({ ok: true, room: updatedRoom }, 200);
  });

  router.get('/:id', async (c) => {
    const id = c.req.param('id').trim();
    if (!id) return c.json({ ok: false, error: 'Missing room id' }, 400);

    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(roomKey(id)),
      deps.redis.hGetAll(roomPlayersKey(id)),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) {
      return c.json({ ok: false, error: 'Room not found or closed' }, 404);
    }
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json({ ok: true, room }, 200);
  });

  router.post('/:id/heartbeat', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    if (!id) return c.json({ ok: false, error: 'Missing room id' }, 400);

    const rKey = roomKey(id);
    const pKey = roomPlayersKey(id);
    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) return c.json({ ok: false, error: 'Room not found or closed' }, 404);
    if (room.host !== username) return c.json({ ok: false, error: 'Host only' }, 403);

    const nowMs = deps.now();
    await deps.redis.hSet(rKey, { updatedAtMs: String(nowMs) });
    if (room.status === 'lobby' && room.config.visibility === 'public') {
      await deps.redis.zAdd(publicRoomsKey(), { member: id, score: nowMs });
    }
    await refreshRoomTtls(deps, id, room.code);

    return c.json({ ok: true, updatedAtMs: nowMs }, 200);
  });

  router.post('/:id/config', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    const rKey = roomKey(id);
    const pKey = roomPlayersKey(id);

    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) return c.json({ ok: false, error: 'Room not found' }, 404);
    if (room.host !== username) return c.json({ ok: false, error: 'Host only' }, 403);
    if (room.status !== 'lobby') {
      return c.json({ ok: false, error: 'Cannot edit settings during a match' }, 409);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const bodyConfig =
      rawBody && typeof rawBody === 'object' && 'config' in rawBody
        ? (rawBody as { config: unknown }).config
        : rawBody;
    const parsedConfig = validateRoomConfig(bodyConfig);
    if (!parsedConfig.ok) {
      return c.json({ ok: false, error: parsedConfig.error }, 400);
    }

    const nextConfig = parsedConfig.data;
    if (room.players.length > nextConfig.maxPlayers) {
      return c.json(
        {
          ok: false,
          error: `Max players (${nextConfig.maxPlayers}) cannot be below current players (${room.players.length})`,
        },
        400,
      );
    }

    const nowMs = deps.now();
    let nextCode = room.code;

    if (nextConfig.visibility === 'private' && !nextCode) {
      nextCode = await generateUniqueRoomCode(deps);
      await deps.redis.set(roomCodeKey(nextCode), id);
      await deps.redis.zRem?.(publicRoomsKey(), [id]);
    } else if (nextConfig.visibility === 'public') {
      if (nextCode) {
        await deps.redis.del(roomCodeKey(nextCode));
        nextCode = null;
      }
      await deps.redis.zAdd(publicRoomsKey(), { member: id, score: nowMs });
    }

    await deps.redis.hSet(rKey, {
      config: JSON.stringify(nextConfig),
      code: nextCode ?? '',
      updatedAtMs: String(nowMs),
    });
    await refreshRoomTtls(deps, id, nextCode);

    const updatedRoom: CoopRoomState = {
      ...room,
      code: nextCode,
      config: nextConfig,
      updatedAtMs: nowMs,
    };
    updateRoomAuthCache(updatedRoom);

    await broadcastRoom(deps, id, { type: 'room_state', room: updatedRoom });
    return c.json({ ok: true, room: updatedRoom }, 200);
  });

  router.post('/:id/start', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    const rKey = roomKey(id);
    const pKey = roomPlayersKey(id);

    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) return c.json({ ok: false, error: 'Room not found' }, 404);
    if (room.host !== username) return c.json({ ok: false, error: 'Host only' }, 403);
    if (room.status !== 'lobby') {
      return c.json({ ok: false, error: 'Match already started' }, 409);
    }
    if (room.players.length < 1) {
      return c.json({ ok: false, error: 'Need at least 1 player' }, 400);
    }

    const nowMs = deps.now();
    const matchSeed = ((nowMs ^ 0x9e3779b9) >>> 0) || 42;
    const resolvedTheme: ThemeKey =
      room.config.theme === 'random'
        ? THEME_KEYS[randomInt(THEME_KEYS.length)]!
        : room.config.theme;

    // Refresh every player's equippedSkills from server store right before starting the match
    const refreshedPlayers: CoopPlayerInfo[] = await Promise.all(
      room.players.map(async (p, idx) => {
        const sk = await getPlayerSkills(deps.redis, p.username);
        const modeSpec = BRAWL_QUEUE_MODES[room.config.mode ?? 'solos'];
        const teamId =
          modeSpec && modeSpec.teamSize > 1
            ? (typeof p.teamId === 'number' ? p.teamId % modeSpec.teamCount : idx % modeSpec.teamCount)
            : idx;
        return { ...p, teamId, equippedSkills: sk.equippedSkills };
      }),
    );
    const playerUpdates: Record<string, string> = {};
    for (const p of refreshedPlayers) {
      playerUpdates[p.username] = JSON.stringify(p);
    }
    if (Object.keys(playerUpdates).length > 0) {
      await deps.redis.hSet(pKey, playerUpdates);
    }

    await deps.redis.hSet(rKey, {
      status: 'playing',
      matchSeed: String(matchSeed),
      activeTheme: resolvedTheme,
      lastEnd: '',
      updatedAtMs: String(nowMs),
    });
    await deps.redis.zRem?.(publicRoomsKey(), [id]);
    await refreshRoomTtls(deps, id, room.code);

    const updatedRoom: CoopRoomState = {
      ...room,
      players: refreshedPlayers,
      status: 'playing',
      matchSeed,
      activeTheme: resolvedTheme,
      lastEnd: null,
      updatedAtMs: nowMs,
    };
    updateRoomAuthCache(updatedRoom);

    await broadcastRoom(deps, id, {
      type: 'match_start',
      room: updatedRoom,
      matchSeed,
    });
    return c.json({ ok: true, room: updatedRoom, matchSeed }, 200);
  });

  router.post('/:id/team', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    const rKey = roomKey(id);
    const pKey = roomPlayersKey(id);
    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) return c.json({ ok: false, error: 'Room not found' }, 404);
    if (room.status !== 'lobby') {
      return c.json({ ok: false, error: 'Cannot switch teams during a match' }, 409);
    }
    const modeSpec = BRAWL_QUEUE_MODES[room.config.mode ?? 'solos'];
    if (!modeSpec || modeSpec.teamSize <= 1) {
      return c.json({ ok: false, error: 'Teams are only available in Duos, Trios, or Squads mode' }, 400);
    }

    let body: { target?: unknown; teamId?: unknown } = {};
    try {
      body = (await c.req.json()) as { target?: unknown; teamId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const targetName =
      typeof body.target === 'string' && body.target.trim().length > 0
        ? body.target.trim()
        : username;
    if (targetName !== username && room.host !== username) {
      return c.json({ ok: false, error: 'Only host can move other players' }, 403);
    }
    const target = room.players.find((p) => p.username === targetName);
    if (!target) return c.json({ ok: false, error: 'Player not in room' }, 404);
    const nextTeam =
      typeof body.teamId === 'number' && Number.isInteger(body.teamId) && body.teamId >= 0 && body.teamId < modeSpec.teamCount
        ? body.teamId
        : (((target.teamId ?? 0) + 1) % modeSpec.teamCount);
    const updatedPlayer: CoopPlayerInfo = { ...target, teamId: nextTeam };
    await deps.redis.hSet(pKey, { [target.username]: JSON.stringify(updatedPlayer) });
    const nowMs = deps.now();
    await deps.redis.hSet(rKey, { updatedAtMs: String(nowMs) });
    const updatedRoom: CoopRoomState = {
      ...room,
      players: room.players.map((p) => (p.username === target.username ? updatedPlayer : p)),
      updatedAtMs: nowMs,
    };
    updateRoomAuthCache(updatedRoom);
    await broadcastRoom(deps, id, { type: 'room_state', room: updatedRoom });
    return c.json({ ok: true, room: updatedRoom }, 200);
  });

  router.post('/:id/sync-skills', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    const rKey = roomKey(id);
    const pKey = roomPlayersKey(id);
    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) return c.json({ ok: false, error: 'Room not found' }, 404);
    const target = room.players.find((p) => p.username === username);
    if (!target) return c.json({ ok: false, error: 'Not a member of this room' }, 403);
    const sk = await getPlayerSkills(deps.redis, username);
    const updatedPlayer: CoopPlayerInfo = { ...target, equippedSkills: sk.equippedSkills };
    await deps.redis.hSet(pKey, { [username]: JSON.stringify(updatedPlayer) });
    const nowMs = deps.now();
    await deps.redis.hSet(rKey, { updatedAtMs: String(nowMs) });
    const updatedRoom: CoopRoomState = {
      ...room,
      players: room.players.map((p) => (p.username === username ? updatedPlayer : p)),
      updatedAtMs: nowMs,
    };
    updateRoomAuthCache(updatedRoom);
    await broadcastRoom(deps, id, { type: 'room_state', room: updatedRoom });
    return c.json({ ok: true, room: updatedRoom }, 200);
  });

  router.post('/:id/lobby', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    const rKey = roomKey(id);
    const pKey = roomPlayersKey(id);

    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) return c.json({ ok: false, error: 'Room not found' }, 404);
    if (room.host !== username) return c.json({ ok: false, error: 'Host only' }, 403);

    const nowMs = deps.now();
    await deps.redis.hSet(rKey, {
      status: 'lobby',
      matchSeed: '',
      activeTheme: '',
      lastEnd: '',
      updatedAtMs: String(nowMs),
    });
    if (room.config.visibility === 'public') {
      await deps.redis.zAdd(publicRoomsKey(), { member: id, score: nowMs });
    }
    await refreshRoomTtls(deps, id, room.code);

    const updatedRoom: CoopRoomState = {
      ...room,
      status: 'lobby',
      matchSeed: null,
      activeTheme: null,
      lastEnd: null,
      updatedAtMs: nowMs,
    };
    updateRoomAuthCache(updatedRoom);

    await broadcastRoom(deps, id, { type: 'return_to_lobby', room: updatedRoom });
    return c.json({ ok: true, room: updatedRoom }, 200);
  });

  router.post('/:id/leave', async (c) => {
    const username = (await deps.auth.getCurrentUsername()) ?? null;
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    const rKey = roomKey(id);
    const pKey = roomPlayersKey(id);

    const [hash, playersHash] = await Promise.all([
      deps.redis.hGetAll(rKey),
      deps.redis.hGetAll(pKey),
    ]);
    const room = parseRoomState(id, hash, playersHash);
    if (!room) {
      return c.json({ ok: true, closed: true }, 200);
    }

    if (room.host === username) {
      await deps.redis.zRem?.(publicRoomsKey(), [id]);
      if (room.code) {
        await deps.redis.del(roomCodeKey(room.code));
      }
      await Promise.all([deps.redis.del(rKey), deps.redis.del(pKey)]);
      roomAuthCache.delete(id);
      await broadcastRoom(deps, id, {
        type: 'room_closed',
        roomId: id,
        reason: 'Host closed the room',
      });
      return c.json({ ok: true, closed: true }, 200);
    }

    if (!playersHash[username]) {
      return c.json({ ok: true, closed: false, room }, 200);
    }

    await deps.redis.hDel?.(pKey, [username]);
    roomAuthCache.delete(id);
    const nowMs = deps.now();
    const remainingPlayersHash = await deps.redis.hGetAll(pKey);
    const remainingCount = Math.max(1, Object.keys(remainingPlayersHash).length);
    await deps.redis.hSet(rKey, {
      playerCount: String(remainingCount),
      updatedAtMs: String(nowMs),
    });
    await refreshRoomTtls(deps, id, room.code);

    const updatedHash = await deps.redis.hGetAll(rKey);
    const updatedRoom = parseRoomState(id, updatedHash, remainingPlayersHash);
    if (updatedRoom) {
      updateRoomAuthCache(updatedRoom);
      await broadcastRoom(deps, id, { type: 'room_state', room: updatedRoom });
    }
    return c.json({ ok: true, closed: false, room: updatedRoom }, 200);
  });

  router.post('/:id/input', async (c) => {
    const username = await resolveUsername(deps);
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    let auth = await getRoomAuth(id);
    if (!auth || !auth.members.has(username)) {
      auth = await getRoomAuth(id, true);
    }
    if (!auth || !auth.members.has(username)) {
      return c.json({ ok: false, error: 'Not a member of this room' }, 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object') {
      return c.json({ ok: false, error: 'Invalid input packet' }, 400);
    }

    const b = rawBody as Record<string, unknown>;
    let parsedBump: CoopBumpIntent | undefined;
    if (b.bump && typeof b.bump === 'object') {
      const rawBump = b.bump as Record<string, unknown>;
      if (
        typeof rawBump.target === 'string' &&
        rawBump.target.length > 0 &&
        typeof rawBump.nx === 'number' &&
        Number.isFinite(rawBump.nx) &&
        typeof rawBump.nz === 'number' &&
        Number.isFinite(rawBump.nz)
      ) {
        const len = Math.hypot(rawBump.nx, rawBump.nz) || 1;
        parsedBump = {
          target: rawBump.target,
          nx: rawBump.nx / len,
          nz: rawBump.nz / len,
          isDash: Boolean(rawBump.isDash),
        };
      }
    }

    const msg: CoopRealtimeMessage = {
      type: 'input',
      from: username,
      seq: typeof b.seq === 'number' && Number.isFinite(b.seq) ? b.seq : 0,
      tx: typeof b.tx === 'number' && Number.isFinite(b.tx) ? b.tx : 0,
      tz: typeof b.tz === 'number' && Number.isFinite(b.tz) ? b.tz : 0,
      ...(typeof b.px === 'number' && Number.isFinite(b.px) ? { px: b.px } : {}),
      ...(typeof b.py === 'number' && Number.isFinite(b.py) ? { py: b.py } : {}),
      ...(typeof b.pz === 'number' && Number.isFinite(b.pz) ? { pz: b.pz } : {}),
      ...(typeof b.pvx === 'number' && Number.isFinite(b.pvx) ? { pvx: b.pvx } : {}),
      ...(typeof b.pvz === 'number' && Number.isFinite(b.pvz) ? { pvz: b.pvz } : {}),
      ...(typeof b.rotY === 'number' && Number.isFinite(b.rotY) ? { rotY: b.rotY } : {}),
      ...(typeof b.shields === 'number' && Number.isFinite(b.shields) ? { shields: b.shields } : {}),
      ...(typeof b.alive === 'boolean' ? { alive: b.alive } : {}),
      ...(typeof b.falling === 'boolean' ? { falling: b.falling } : {}),
      ...(typeof b.grazes === 'number' && Number.isFinite(b.grazes) ? { grazes: b.grazes } : {}),
      ...(typeof b.ringOuts === 'number' && Number.isFinite(b.ringOuts) ? { ringOuts: b.ringOuts } : {}),
      ...(typeof b.score === 'number' && Number.isFinite(b.score) ? { score: b.score } : {}),
      ...(typeof b.elapsed === 'number' && Number.isFinite(b.elapsed) ? { elapsed: b.elapsed } : {}),
      moveX: typeof b.moveX === 'number' && Number.isFinite(b.moveX) ? b.moveX : 0,
      moveZ: typeof b.moveZ === 'number' && Number.isFinite(b.moveZ) ? b.moveZ : 0,
      usingKeys: Boolean(b.usingKeys),
      dash: Boolean(b.dash),
      ...(typeof b.ackStunSeq === 'number' && Number.isInteger(b.ackStunSeq) && b.ackStunSeq >= 0
        ? { ackStunSeq: b.ackStunSeq }
        : {}),
      ...(parsedBump ? { bump: parsedBump } : {}),
      sentAtMs: typeof b.sentAtMs === 'number' && Number.isFinite(b.sentAtMs) ? b.sentAtMs : deps.now(),
    };

    await broadcastRoom(deps, id, msg);
    return c.json({ ok: true }, 200);
  });

  router.post('/:id/smash', async (c) => {
    const username = await resolveUsername(deps);
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    let auth = await getRoomAuth(id);
    if (!auth || !auth.members.has(username)) {
      auth = await getRoomAuth(id, true);
    }
    if (!auth || !auth.members.has(username)) {
      return c.json({ ok: false, error: 'Not a member of this room' }, 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object') {
      return c.json({ ok: false, error: 'Invalid smash payload' }, 400);
    }

    const b = rawBody as Record<string, unknown>;
    const target = typeof b.target === 'string' ? b.target.trim() : '';
    const eventId =
      typeof b.eventId === 'string' && b.eventId.length > 0
        ? b.eventId.slice(0, 48)
        : `${username}_${deps.now()}`;
    if (
      !target ||
      typeof b.nx !== 'number' ||
      !Number.isFinite(b.nx) ||
      typeof b.nz !== 'number' ||
      !Number.isFinite(b.nz)
    ) {
      return c.json({ ok: false, error: 'Invalid smash vector' }, 400);
    }
    const len = Math.hypot(b.nx, b.nz) || 1;
    const msg: CoopRealtimeMessage = {
      type: 'smash',
      roomId: id,
      eventId,
      attacker: username,
      target,
      nx: b.nx / len,
      nz: b.nz / len,
      originX: typeof b.originX === 'number' && Number.isFinite(b.originX) ? b.originX : 0,
      originZ: typeof b.originZ === 'number' && Number.isFinite(b.originZ) ? b.originZ : 0,
      sentAtMs: typeof b.sentAtMs === 'number' && Number.isFinite(b.sentAtMs) ? b.sentAtMs : deps.now(),
    };
    await broadcastRoom(deps, id, msg);
    return c.json({ ok: true }, 200);
  });

  router.post('/:id/snapshot', async (c) => {
    const username = await resolveUsername(deps);
    if (!username) return c.json({ ok: false, error: 'Authentication required' }, 401);

    const id = c.req.param('id').trim();
    const rKey = roomKey(id);
    let auth = await getRoomAuth(id);
    if (!auth || auth.host !== username) {
      auth = await getRoomAuth(id, true);
    }
    if (!auth) {
      return c.json({ ok: false, error: 'Room not found' }, 404);
    }
    if (auth.host !== username) {
      return c.json({ ok: false, error: 'Host only' }, 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object') {
      return c.json({ ok: false, error: 'Invalid snapshot payload' }, 400);
    }

    const payload = rawBody as Record<string, unknown>;
    if (payload.kind === 'match_end') {
      const resultsRaw = Array.isArray(payload.results) ? payload.results : [];
      const results: CoopPlayerResult[] = resultsRaw
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          username: typeof r.username === 'string' ? r.username : 'player',
          survived: typeof r.survived === 'number' && Number.isFinite(r.survived) ? r.survived : 0,
          grazes: typeof r.grazes === 'number' && Number.isFinite(r.grazes) ? r.grazes : 0,
          ringOuts: typeof r.ringOuts === 'number' && Number.isFinite(r.ringOuts) ? r.ringOuts : 0,
          score: typeof r.score === 'number' && Number.isFinite(r.score) ? Math.round(r.score) : 0,
          rank: isValidRunRank(r.rank) ? r.rank : 'C',
          aliveAtEnd: Boolean(r.aliveAtEnd),
        }));

      const summary: CoopMatchEndSummary = {
        victory: Boolean(payload.victory),
        bossSlain: Boolean(payload.bossSlain),
        results,
      };
      await deps.redis.hSet(rKey, {
        status: 'ended',
        lastEnd: JSON.stringify(summary),
        updatedAtMs: String(deps.now()),
      });

      await broadcastRoom(deps, id, {
        type: 'match_end',
        roomId: id,
        victory: Boolean(payload.victory),
        bossSlain: Boolean(payload.bossSlain),
        results,
      });
      return c.json({ ok: true }, 200);
    }

    await broadcastRoom(deps, id, {
      ...(payload as unknown as Omit<Extract<CoopRealtimeMessage, { type: 'snapshot' }>, 'type' | 'roomId'>),
      type: 'snapshot',
      roomId: id,
    });
    return c.json({ ok: true }, 200);
  });

  return router;
}
