import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { THEME_KEYS } from '@shared/constants';
import type {
  BotLevel,
  BrawlMatchResultRow,
  BrawlQueueMode,
  BrawlSkillId,
  ThemeKey,
} from '@shared/types';
import type { RedisStore } from '../lib/deps.js';
import { roomChannelName } from '../lib/keys.js';
import {
  StandaloneRealtimeBus,
  extractUsernameFromHeaders,
  sanitizeUsername,
} from '../lib/store.js';
import { getPlayerSkills } from '../routes/skills.js';
import { getProgressionSnapshot, settleBrawlMatchProgression } from '../routes/progression.js';
import { getPlayerBrawlRank, recordBrawlMatchRank } from '../routes/brawlRank.js';
import { BrawlMatchmaker } from './matchmaker.js';

interface ClientConn {
  ws: WebSocket;
  username: string | null;
  channels: Set<string>;
  matchId: string | null;
}

interface ActiveBrawlHuman {
  username: string;
  teamId: number;
  colorIdx: number;
  equippedSkills: BrawlSkillId[];
}

interface ActiveBrawlRoom {
  matchId: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  botLevel: BotLevel;
  theme: ThemeKey;
  matchSeed: number;
  startedAtMs: number;
  host: string;
  humans: ActiveBrawlHuman[];
  finishedUsers: Set<string>;
  ended: boolean;
}

export function attachBrawlWebSocketServer(
  httpServer: Server,
  opts: {
    realtimeBus: StandaloneRealtimeBus;
    redis: RedisStore;
  },
): { close: () => void } {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const clients = new Set<ClientConn>();
  const userConns = new Map<string, Set<ClientConn>>();
  const matchmaker = new BrawlMatchmaker();
  const activeRooms = new Map<string, ActiveBrawlRoom>();

  const sendJson = (ws: WebSocket, payload: Record<string, unknown>) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const sendToUser = (username: string, payload: Record<string, unknown>) => {
    const conns = userConns.get(username);
    if (!conns) return;
    for (const c of conns) {
      sendJson(c.ws, payload);
    }
  };

  const broadcastPresence = () => {
    const players = matchmaker.getOnlinePlayers();
    for (const c of clients) {
      sendJson(c.ws, { type: 'presence', players });
    }
  };

  const broadcastParty = (party: ReturnType<BrawlMatchmaker['getUserParty']>) => {
    if (!party) return;
    for (const m of party.members) {
      sendToUser(m.username, { type: 'party_state', party });
    }
  };

  const removeUserFromBrawlRoom = (matchId: string, username: string) => {
    const room = activeRooms.get(matchId);
    if (!room) return;
    room.humans = room.humans.filter((h) => h.username !== username);
    if (room.humans.length === 0) {
      activeRooms.delete(matchId);
      return;
    }
    if (room.host === username) {
      room.host = room.humans[0].username;
    }
    for (const h of room.humans) {
      sendToUser(h.username, {
        type: 'brawl_players_sync',
        matchId,
        host: room.host,
        players: room.humans,
      });
    }
  };

  const finishBrawlRoom = (
    room: ActiveBrawlRoom,
    winnerTeamId: number | null,
    results: BrawlMatchResultRow[],
  ) => {
    if (room.ended) return;
    room.ended = true;
    activeRooms.delete(room.matchId);

    const participants = [...room.humans];
    const annotatedResults: BrawlMatchResultRow[] = results.map((r) => ({ ...r }));

    void (async () => {
      const skillUpdates = new Map<string, number | null>();
      const rewardUpdates = new Map<string, unknown>();
      for (const h of participants) {
        const conns = userConns.get(h.username);
        if (conns) {
          for (const c of conns) {
            if (c.matchId === room.matchId) c.matchId = null;
          }
        }
        matchmaker.setOnline(h.username, 'lobby');
        const rowIdx = annotatedResults.findIndex((r) => r.name === h.username || r.id === h.username);
        const row = rowIdx >= 0 ? annotatedResults[rowIdx] : null;
        const placement = row?.placement ?? annotatedResults.length;
        const ko = row?.ko ?? 0;
        const isWinner = row !== null && winnerTeamId !== null && row.teamId === winnerTeamId;

        const [reward, rankRes] = await Promise.all([
          settleBrawlMatchProgression(
            { redis: opts.redis, now: () => Date.now() },
            h.username,
            {
              matchId: room.matchId,
              mode: room.mode,
              theme: room.theme,
              placement,
              totalPlayers: Math.max(2, annotatedResults.length),
              ko,
              survivedSec: row?.survivedSec ?? 0,
              score: row?.score ?? 0,
              isWinner,
            },
          ),
          recordBrawlMatchRank(opts.redis, h.username, placement, Math.max(2, annotatedResults.length), ko, isWinner),
        ]);
        if (reward) {
          skillUpdates.set(h.username, reward.snapshot.skillPoints);
          rewardUpdates.set(h.username, reward);
          if (row) row.skillPointsEarned = reward.spDelta;
        }
        if (row && rankRes) {
          row.ratingDelta = rankRes.ratingDelta;
          row.newRating = rankRes.rating;
          row.rankTier = rankRes.tier;
          row.rankColor = rankRes.color;
        }
      }

      for (const h of participants) {
        sendToUser(h.username, {
          type: 'brawl_end',
          matchId: room.matchId,
          mode: room.mode,
          theme: room.theme,
          winnerTeamId,
          results: annotatedResults,
          skillPoints: skillUpdates.get(h.username) ?? null,
          reward: rewardUpdates.get(h.username) ?? null,
        });
      }
      broadcastPresence();
    })();
  };

  const bindUsername = async (conn: ClientConn, rawName: string | null) => {
    const clean = sanitizeUsername(rawName);
    if (!clean) return;
    if (conn.username === clean) return;

    if (conn.username) {
      const oldSet = userConns.get(conn.username);
      if (oldSet) {
        oldSet.delete(conn);
        if (oldSet.size === 0) userConns.delete(conn.username);
      }
    }

    conn.username = clean;
    let set = userConns.get(clean);
    if (!set) {
      set = new Set();
      userConns.set(clean, set);
    }
    set.add(conn);

    const [skills, brawlRank] = await Promise.all([
      getPlayerSkills(opts.redis, clean),
      getPlayerBrawlRank(opts.redis, clean),
    ]);
    matchmaker.setOnline(clean, conn.matchId ? 'match' : 'lobby', skills.equippedSkills);
    let activeRoom: ActiveBrawlRoom | null = null;
    for (const r of activeRooms.values()) {
      if (!r.ended && r.humans.some((h) => h.username === clean)) {
        activeRoom = r;
        conn.matchId = r.matchId;
        break;
      }
    }
    sendJson(conn.ws, {
      type: 'welcome',
      username: clean,
      party: matchmaker.getUserParty(clean),
      queue: matchmaker.getQueueSnapshotForUser(clean),
      vote: matchmaker.getUserActiveVote(clean),
      brawlRank,
    });
    if (activeRoom) {
      sendJson(conn.ws, {
        type: 'brawl_start',
        matchId: activeRoom.matchId,
        mode: activeRoom.mode,
        botLevel: activeRoom.botLevel,
        theme: activeRoom.theme,
        matchSeed: activeRoom.matchSeed,
        startedAtMs: activeRoom.startedAtMs,
        host: activeRoom.host,
        players: activeRoom.humans,
        localPlayerId: clean,
      });
    }
    broadcastPresence();
  };

  // Bridge StandaloneRealtimeBus -> subscribed WebSocket clients (Leaderboards + Custom Co-op)
  const unsubscribeBus = opts.realtimeBus.subscribeAll((channel, data) => {
    for (const c of clients) {
      if (c.channels.has(channel)) {
        sendJson(c.ws, { type: 'channel_msg', channel, data });
      }
    }
  });

  wss.on('connection', (ws, req) => {
    const conn: ClientConn = {
      ws,
      username: null,
      channels: new Set(),
      matchId: null,
    };
    clients.add(conn);

    const headerUser = extractUsernameFromHeaders(req.headers);
    if (headerUser) {
      void bindUsername(conn, headerUser);
    }

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'identify') {
        void bindUsername(conn, typeof msg.username === 'string' ? msg.username : null);
        return;
      }

      if (type === 'channel_sub' && typeof msg.channel === 'string') {
        conn.channels.add(msg.channel);
        return;
      }

      if (type === 'channel_unsub' && typeof msg.channel === 'string') {
        conn.channels.delete(msg.channel);
        return;
      }

      if (!conn.username) {
        sendJson(ws, { type: 'brawl_error', error: 'Pick a username first.' });
        return;
      }
      const username = conn.username;

      if (type === 'sync_state') {
        const nowMs = Date.now();
        const activeVote = matchmaker.getUserActiveVote(username, nowMs);
        sendJson(ws, { type: 'party_state', party: matchmaker.getUserParty(username) });
        sendJson(ws, { type: 'queue_state', queue: matchmaker.getQueueSnapshotForUser(username, nowMs) });
        if (activeVote) {
          sendJson(ws, { type: 'map_vote_state', vote: activeVote });
        }
        const clientMatchId = typeof msg.activeMatchId === 'string' ? msg.activeMatchId : null;
        for (const r of activeRooms.values()) {
          if (!r.ended && r.humans.some((h) => h.username === username)) {
            conn.matchId = r.matchId;
            if (clientMatchId !== r.matchId) {
              sendJson(ws, {
                type: 'brawl_start',
                matchId: r.matchId,
                mode: r.mode,
                botLevel: r.botLevel,
                theme: r.theme,
                matchSeed: r.matchSeed,
                startedAtMs: r.startedAtMs,
                host: r.host,
                players: r.humans,
                localPlayerId: username,
              });
            }
            break;
          }
        }
        return;
      }

      if (type === 'skills_sync') {
        void getPlayerSkills(opts.redis, username).then((skills) => {
          matchmaker.setOnline(username, conn.matchId ? 'match' : 'lobby', skills.equippedSkills);
          const party = matchmaker.getUserParty(username);
          if (party) {
            broadcastParty(party);
          }
          broadcastPresence();
        });
        return;
      }

      if (type === 'party_create') {
        void getPlayerSkills(opts.redis, username).then((skills) => {
          const party = matchmaker.createOrGetParty(username, skills.equippedSkills);
          broadcastParty(party);
          broadcastPresence();
        });
        return;
      }

      if (type === 'party_join' && typeof msg.code === 'string') {
        void getPlayerSkills(opts.redis, username).then((skills) => {
          const res = matchmaker.joinParty(username, msg.code as string, skills.equippedSkills);
          if (!res.ok) {
            sendJson(ws, { type: 'brawl_error', error: res.error });
            return;
          }
          if (res.prevParty) broadcastParty(res.prevParty);
          broadcastParty(res.party);
          broadcastPresence();
        });
        return;
      }

      if (type === 'party_leave') {
        const updated = matchmaker.leaveParty(username);
        sendToUser(username, { type: 'party_state', party: null });
        broadcastParty(updated);
        broadcastPresence();
        return;
      }

      if (type === 'party_ready') {
        const updated = matchmaker.toggleReady(
          username,
          typeof msg.ready === 'boolean' ? msg.ready : undefined,
        );
        broadcastParty(updated);
        return;
      }

      if (type === 'party_invite' && typeof msg.to === 'string') {
        void getPlayerSkills(opts.redis, username).then((skills) => {
          const party = matchmaker.createOrGetParty(username, skills.equippedSkills);
          broadcastParty(party);
          sendToUser(msg.to as string, {
            type: 'party_invite_received',
            from: username,
            code: party.code,
          });
        });
        return;
      }

      if (type === 'queue_join' && typeof msg.mode === 'string') {
        const mode = msg.mode as Exclude<BrawlQueueMode, 'custom'>;
        if (!['solos', 'duos', 'trios', 'squads'].includes(mode)) {
          sendJson(ws, { type: 'brawl_error', error: 'Unsupported queue mode.' });
          return;
        }
        const botLevelRaw = msg.botLevel;
        const botLevel: BotLevel =
          botLevelRaw === 'easy' || botLevelRaw === 'hard' ? botLevelRaw : 'medium';
        void getPlayerSkills(opts.redis, username).then((skills) => {
          const res = matchmaker.enqueue(
            username,
            mode,
            skills.equippedSkills,
            Date.now(),
            botLevel,
          );
          if (!res.ok) {
            sendJson(ws, { type: 'brawl_error', error: res.error });
            return;
          }
          const state = matchmaker.getQueueSnapshotForUser(username, Date.now());
          for (const m of res.ticket.members) {
            sendToUser(m.username, { type: 'queue_state', queue: state });
          }
          broadcastPresence();
        });
        return;
      }

      if (type === 'queue_leave') {
        const affected = matchmaker.leaveQueue(username);
        for (const u of affected) {
          sendToUser(u, { type: 'queue_state', queue: null });
        }
        broadcastPresence();
        return;
      }

      if (type === 'map_vote' && typeof msg.theme === 'string') {
        const theme = msg.theme as ThemeKey;
        if (!THEME_KEYS.includes(theme)) return;
        const voteState = matchmaker.castMapVote(username, theme, Date.now());
        if (voteState) {
          for (const u of matchmaker.getMapVoteParticipants(voteState.voteId)) {
            sendToUser(u, { type: 'map_vote_state', vote: voteState });
          }
        }
        return;
      }

      // Low-latency peer relay for engine.js host-authoritative Brawl sync!
      if (type === 'brawl_relay' && conn.matchId) {
        const room = activeRooms.get(conn.matchId);
        if (!room || room.ended) return;
        const kind = typeof msg.kind === 'string' ? msg.kind : '';
        const serialized = JSON.stringify({
          type: 'brawl_relay',
          matchId: room.matchId,
          from: username,
          kind,
          payload: msg.payload ?? null,
        });
        for (const h of room.humans) {
          if (h.username === username) continue;
          const conns = userConns.get(h.username);
          if (!conns) continue;
          for (const rc of conns) {
            if (rc.ws.readyState === WebSocket.OPEN) {
              rc.ws.send(serialized);
            }
          }
        }
        return;
      }

      // Low-latency WebSocket relay for Custom (legacy co-op) rooms (avoids HTTP POST lag!)
      if (type === 'room_relay' && typeof msg.roomId === 'string' && msg.roomId.length > 0) {
        const targetChannel = roomChannelName(msg.roomId);
        if (!conn.channels.has(targetChannel)) return;
        const kind = typeof msg.kind === 'string' ? msg.kind : '';
        const packetData: Record<string, unknown> =
          kind === 'coop_input' && msg.payload && typeof msg.payload === 'object'
            ? { type: 'input', from: username, ...(msg.payload as Record<string, unknown>) }
            : kind === 'coop_smash' && msg.payload && typeof msg.payload === 'object'
              ? { type: 'smash', roomId: msg.roomId, attacker: username, ...(msg.payload as Record<string, unknown>) }
              : { type: 'brawl_relay', from: username, kind, payload: msg.payload ?? null };
        const serialized = JSON.stringify({
          type: 'channel_msg',
          channel: targetChannel,
          data: packetData,
        });
        for (const c of clients) {
          if (c.ws === ws || !c.channels.has(targetChannel)) continue;
          if (c.ws.readyState === WebSocket.OPEN) {
            c.ws.send(serialized);
          }
        }
        return;
      }

      if (type === 'brawl_complete' && conn.matchId) {
        const room = activeRooms.get(conn.matchId);
        if (!room || room.ended) return;
        const winnerTeamId =
          typeof msg.winnerTeamId === 'number' ? msg.winnerTeamId : null;
        const results = Array.isArray(msg.results)
          ? (msg.results as BrawlMatchResultRow[])
          : [];
        finishBrawlRoom(room, winnerTeamId, results);
        return;
      }

      if (type === 'brawl_player_finished') {
        const targetMatchId =
          conn.matchId ||
          (typeof msg.matchId === 'string' && msg.matchId.trim().length > 0 ? msg.matchId.trim() : null);
        if (!targetMatchId) return;
        const oldRoom = activeRooms.get(targetMatchId);
        const totalPlayers = Math.max(2, Math.min(16, Math.round(Number(msg.totalPlayers) || 8)));
        const placement = Math.max(1, Math.min(totalPlayers, Math.round(Number(msg.placement) || totalPlayers)));
        const ko = Math.max(0, Math.min(30, Math.round(Number(msg.ko) || 0)));
        const survivedSec = Math.max(0, Math.min(600, Number(msg.survivedSec) || 0));
        const score = Math.max(0, Math.round(Number(msg.score) || 0));
        const grazes = Math.max(0, Math.min(200, Math.round(Number(msg.grazes) || 0)));
        const bountyKos = Math.max(0, Math.min(10, Math.round(Number(msg.bountyKos) || 0)));
        const padUses = Math.max(0, Math.min(40, Math.round(Number(msg.padUses) || 0)));
        const absorbHits = Math.max(0, Math.min(40, Math.round(Number(msg.absorbHits) || 0)));
        const edgeClutches = Math.max(0, Math.min(20, Math.round(Number(msg.edgeClutches) || 0)));
        const noShieldLost = Boolean(msg.noShieldLost);
        const skillStats = msg.skillStats && typeof msg.skillStats === 'object' ? (msg.skillStats as Record<string, number>) : undefined;
        const weaponStats = msg.weaponStats && typeof msg.weaponStats === 'object' ? (msg.weaponStats as Record<string, number>) : undefined;
        const secretTriggers = Array.isArray(msg.secretTriggers) ? (msg.secretTriggers as any[]) : undefined;
        const theme = oldRoom?.theme ?? (typeof msg.theme === 'string' && (THEME_KEYS as readonly string[]).includes(msg.theme) ? (msg.theme as ThemeKey) : 'slate');
        const mode = oldRoom?.mode ?? (typeof msg.mode === 'string' ? (msg.mode as BrawlQueueMode) : 'solos');

        if (oldRoom && !oldRoom.ended) {
          oldRoom.finishedUsers.add(username);
          const meEntry = oldRoom.humans.find((h) => h.username === username);
          const hasLivingTeammate =
            oldRoom.mode !== 'solos' &&
            meEntry !== undefined &&
            oldRoom.humans.some(
              (h) => h.username !== username && h.teamId === meEntry.teamId && !oldRoom.finishedUsers.has(h.username),
            );
          if (hasLivingTeammate) {
            // Keep conn.matchId & room membership alive so spectating works AND team victory settles cleanly!
            return;
          }
        }
        // Keep conn.matchId active during live match so spectating & brawl_end still arrive cleanly.
        if (!oldRoom || oldRoom.ended) {
          if (conn.matchId === targetMatchId) conn.matchId = null;
          matchmaker.setOnline(username, 'lobby');
          broadcastPresence();
        }
        void settleBrawlMatchProgression(
          { redis: opts.redis, now: () => Date.now() },
          username,
          {
            matchId: targetMatchId,
            mode,
            theme,
            placement,
            totalPlayers,
            ko,
            survivedSec,
            score,
            isWinner: placement === 1,
            grazes,
            bountyKos,
            skillStats,
            weaponStats,
            padUses,
            absorbHits,
            edgeClutches,
            noShieldLost,
            secretTriggers,
          },
        ).then(async (reward) => {
          const snap =
            reward?.snapshot ??
            (await getProgressionSnapshot({ redis: opts.redis, now: () => Date.now() }, username));
          sendToUser(username, {
            type: 'brawl_sp_sync',
            skillPoints: snap.skillPoints,
            snapshot: snap,
            reward: reward ?? null,
          });
        });
        return;
      }

      if (type === 'brawl_leave' && conn.matchId) {
        const oldMatchId = conn.matchId;
        conn.matchId = null;
        removeUserFromBrawlRoom(oldMatchId, username);
        matchmaker.setOnline(username, 'lobby');
        broadcastPresence();
      }
    });

    ws.on('close', () => {
      clients.delete(conn);
      if (conn.username) {
        const u = conn.username;
        const set = userConns.get(u);
        if (set) {
          set.delete(conn);
          if (set.size === 0) {
            userConns.delete(u);
            if (conn.matchId) {
              removeUserFromBrawlRoom(conn.matchId, u);
            }
            const prevParty = matchmaker.setOffline(u);
            broadcastParty(prevParty);
            broadcastPresence();
          }
        }
      }
    });
  });

  // Matchmaker heartbeat (1 Hz)
  const mmInterval = setInterval(() => {
    const nowMs = Date.now();
    const res = matchmaker.tick(nowMs);

    for (const qu of res.queueUpdates) {
      for (const u of qu.usernames) {
        sendToUser(u, { type: 'queue_state', queue: qu.state });
      }
    }

    for (const vote of res.newVotes) {
      for (const u of matchmaker.getMapVoteParticipants(vote.voteId)) {
        sendToUser(u, { type: 'queue_state', queue: null });
        sendToUser(u, { type: 'map_vote_state', vote });
      }
    }

    for (const vote of res.updatedVotes) {
      for (const u of matchmaker.getMapVoteParticipants(vote.voteId)) {
        sendToUser(u, { type: 'map_vote_state', vote });
      }
    }

    for (const started of res.startedMatches) {
      const matchSeed = ((Date.now() * 2654435761) >>> 0) || 1337;
      const humans: ActiveBrawlHuman[] = started.humans.map((h, idx) => ({
        username: h.username,
        teamId: h.teamId,
        colorIdx: idx,
        equippedSkills: h.equippedSkills,
      }));
      const room: ActiveBrawlRoom = {
        matchId: started.matchId,
        mode: started.mode,
        botLevel: started.botLevel,
        theme: started.theme,
        matchSeed,
        startedAtMs: nowMs,
        host: humans[0]?.username ?? '',
        humans,
        finishedUsers: new Set(),
        ended: false,
      };
      activeRooms.set(room.matchId, room);

      for (const h of humans) {
        const conns = userConns.get(h.username);
        if (conns) {
          for (const c of conns) {
            c.matchId = room.matchId;
            sendJson(c.ws, {
              type: 'brawl_start',
              matchId: room.matchId,
              mode: room.mode,
              botLevel: room.botLevel,
              theme: room.theme,
              matchSeed: room.matchSeed,
              startedAtMs: room.startedAtMs,
              host: room.host,
              players: room.humans,
              localPlayerId: h.username,
            });
          }
        }
      }
      broadcastPresence();
    }
  }, 1000);

  // Keep background-tab WebSockets alive across idle/hidden browsers
  const pingInterval = setInterval(() => {
    for (const c of clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        try {
          c.ws.ping();
        } catch {
          // Ignore transient close errors
        }
      }
    }
  }, 20000);

  return {
    close: () => {
      clearInterval(mmInterval);
      clearInterval(pingInterval);
      unsubscribeBus();
      wss.close();
    },
  };
}
