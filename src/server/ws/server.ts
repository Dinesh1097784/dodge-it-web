import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { BRAWL_TICK_DT, BRAWL_TICK_HZ } from '@shared/brawlConstants';
import { THEME_KEYS } from '@shared/constants';
import type { BotLevel, BrawlInputMessage, BrawlQueueMode, ThemeKey } from '@shared/types';
import type { RedisStore } from '../lib/deps.js';
import {
  StandaloneRealtimeBus,
  extractUsernameFromHeaders,
  sanitizeUsername,
} from '../lib/store.js';
import { awardSkillPoints, getPlayerSkills } from '../routes/skills.js';
import { BrawlMatch } from './brawlSim.js';
import { BrawlMatchmaker } from './matchmaker.js';

interface ClientConn {
  ws: WebSocket;
  username: string | null;
  channels: Set<string>;
  matchId: string | null;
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
  const matches = new Map<string, BrawlMatch>();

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

    const skills = await getPlayerSkills(opts.redis, clean);
    matchmaker.setOnline(clean, conn.matchId ? 'match' : 'lobby', skills.equippedSkills);
    sendJson(conn.ws, {
      type: 'welcome',
      username: clean,
      party: matchmaker.getUserParty(clean),
      queue: matchmaker.getQueueSnapshotForUser(clean),
      vote: matchmaker.getUserActiveVote(clean),
    });
    broadcastPresence();
  };

  // Bridge StandaloneRealtimeBus -> subscribed WebSocket clients (Leaderboards + Legacy Co-op)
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
          const res = matchmaker.enqueue(username, mode, skills.equippedSkills, Date.now(), botLevel);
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

      if (type === 'brawl_input' && conn.matchId) {
        const match = matches.get(conn.matchId);
        if (match) {
          match.setInput(username, msg as unknown as BrawlInputMessage);
        }
        return;
      }

      if (type === 'brawl_leave' && conn.matchId) {
        const match = matches.get(conn.matchId);
        if (match) match.removeHuman(username);
        conn.matchId = null;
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
              matches.get(conn.matchId)?.removeHuman(u);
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
      const match = new BrawlMatch({
        matchId: started.matchId,
        mode: started.mode,
        botLevel: started.botLevel,
        theme: started.theme,
        humans: started.humans,
      });
      matches.set(match.matchId, match);
      for (const h of started.humans) {
        const conns = userConns.get(h.username);
        if (conns) {
          for (const c of conns) {
            c.matchId = match.matchId;
            sendJson(c.ws, {
              type: 'brawl_start',
              matchId: match.matchId,
              mode: match.mode,
              theme: match.theme,
              localPlayerId: h.username,
            });
          }
        }
      }
      broadcastPresence();
    }
  }, 1000);

  // Authoritative 25 Hz Brawl simulation loop
  const simInterval = setInterval(() => {
    if (matches.size === 0) return;
    for (const [id, match] of matches.entries()) {
      match.step(BRAWL_TICK_DT);
      const snap = match.getSnapshot();
      for (const actor of match.actors) {
        if (!actor.isBot) {
          sendToUser(actor.id, { type: 'brawl_snapshot', snapshot: snap });
        }
      }

      if (match.ended) {
        matches.delete(id);
        for (const r of match.results) {
          if (!r.isBot) {
            const conns = userConns.get(r.id);
            if (conns) {
              for (const c of conns) {
                if (c.matchId === id) c.matchId = null;
              }
            }
            matchmaker.setOnline(r.id, 'lobby');
            void awardSkillPoints(opts.redis, r.id, r.skillPointsEarned).then((skills) => {
              sendToUser(r.id, {
                type: 'brawl_end',
                matchId: id,
                mode: match.mode,
                theme: match.theme,
                winnerTeamId: match.winnerTeamId,
                results: match.results,
                skillPoints: skills?.skillPoints ?? null,
              });
            });
          }
        }
        broadcastPresence();
      }
    }
  }, Math.round(1000 / BRAWL_TICK_HZ));

  return {
    close: () => {
      clearInterval(mmInterval);
      clearInterval(simInterval);
      unsubscribeBus();
      wss.close();
    },
  };
}
