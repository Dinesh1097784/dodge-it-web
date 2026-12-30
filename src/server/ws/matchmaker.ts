import {
  BRAWL_MAP_VOTE_SEC,
  BRAWL_MAX_PARTY_SIZE,
  BRAWL_QUEUE_BACKFILL_SEC,
  BRAWL_QUEUE_MODES,
} from '@shared/brawlConstants';
import { THEME_KEYS } from '@shared/constants';
import type {
  BotLevel,
  BrawlQueueMode,
  BrawlQueueState,
  BrawlSkillId,
  MapVoteState,
  OnlinePlayerSummary,
  PartyMemberInfo,
  PartyState,
  ThemeKey,
} from '@shared/types';

export interface ActiveQueueTicket {
  id: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  botLevel: BotLevel;
  partyCode: string;
  members: Array<{ username: string; equippedSkills: BrawlSkillId[] }>;
  enqueuedAtMs: number;
}

export interface InternalMapVote {
  voteId: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  botLevel: BotLevel;
  participants: Array<{ username: string; teamId: number; equippedSkills: BrawlSkillId[] }>;
  options: ThemeKey[];
  votes: Map<string, ThemeKey>;
  startedAtMs: number;
  selectedTheme: ThemeKey | null;
}

export interface StartedMatchDescriptor {
  matchId: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  botLevel: BotLevel;
  theme: ThemeKey;
  humans: Array<{ username: string; teamId: number; equippedSkills: BrawlSkillId[] }>;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCode(len = 5): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export class BrawlMatchmaker {
  private parties = new Map<string, PartyState>();
  private userParty = new Map<string, string>();
  private userSkills = new Map<string, BrawlSkillId[]>();
  private onlineUsers = new Map<string, 'lobby' | 'queue' | 'match'>();
  private queues = new Map<Exclude<BrawlQueueMode, 'custom'>, ActiveQueueTicket[]>();
  private mapVotes = new Map<string, InternalMapVote>();
  private userVote = new Map<string, string>();
  private rng: () => number;
  private matchSeq = 1;
  private voteSeq = 1;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    this.queues.set('solos', []);
    this.queues.set('duos', []);
    this.queues.set('trios', []);
    this.queues.set('squads', []);
  }

  setOnline(username: string, status: 'lobby' | 'queue' | 'match' = 'lobby', skills?: BrawlSkillId[]): void {
    this.onlineUsers.set(username, status);
    const norm = username.toLowerCase();
    if (Array.isArray(skills)) {
      const cleanSkills = skills.slice(0, 4);
      this.userSkills.set(norm, cleanSkills);
      let code = this.userParty.get(username);
      if (!code) {
        for (const [u, c] of this.userParty.entries()) {
          if (u.toLowerCase() === norm) {
            code = c;
            break;
          }
        }
      }
      if (code) {
        const party = this.parties.get(code);
        if (party) {
          const mem = party.members.find((m) => m.username.toLowerCase() === norm);
          if (mem) {
            mem.equippedSkills = cleanSkills;
          }
        }
      }
      for (const q of this.queues.values()) {
        for (const t of q) {
          for (const m of t.members) {
            if (m.username.toLowerCase() === norm) {
              m.equippedSkills = cleanSkills;
            }
          }
        }
      }
      for (const vote of this.mapVotes.values()) {
        for (const p of vote.participants) {
          if (p.username.toLowerCase() === norm) {
            p.equippedSkills = cleanSkills;
          }
        }
      }
    }
  }

  setOffline(username: string): PartyState | null {
    this.onlineUsers.delete(username);
    this.leaveQueue(username);
    return this.leaveParty(username);
  }

  getOnlinePlayers(): OnlinePlayerSummary[] {
    const list: OnlinePlayerSummary[] = [];
    for (const [username, status] of this.onlineUsers.entries()) {
      list.push({
        username,
        status,
        partyCode: this.userParty.get(username) ?? null,
      });
    }
    return list.sort((a, b) => a.username.localeCompare(b.username));
  }

  getUserParty(username: string): PartyState | null {
    const code = this.userParty.get(username);
    return code ? (this.parties.get(code) ?? null) : null;
  }

  createOrGetParty(username: string, equippedSkills: BrawlSkillId[]): PartyState {
    const cleanSkills = equippedSkills.slice(0, 4);
    this.userSkills.set(username.toLowerCase(), cleanSkills);
    const existing = this.getUserParty(username);
    if (existing) {
      for (const mem of existing.members) {
        if (mem.username.toLowerCase() === username.toLowerCase()) {
          mem.equippedSkills = cleanSkills;
        }
      }
      return existing;
    }
    let code = generateCode(5);
    while (this.parties.has(code)) code = generateCode(5);
    const party: PartyState = {
      code,
      leader: username,
      maxSize: BRAWL_MAX_PARTY_SIZE,
      members: [
        {
          username,
          ready: true,
          isLeader: true,
          equippedSkills: cleanSkills,
        },
      ],
    };
    this.parties.set(code, party);
    this.userParty.set(username, code);
    return party;
  }

  joinParty(
    username: string,
    codeRaw: string,
    equippedSkills: BrawlSkillId[],
  ): { ok: true; party: PartyState; prevParty: PartyState | null } | { ok: false; error: string } {
    const code = codeRaw.trim().toUpperCase();
    const target = this.parties.get(code);
    if (!target) {
      return { ok: false, error: 'Party code not found.' };
    }
    if (target.members.some((m) => m.username === username)) {
      return { ok: true, party: target, prevParty: null };
    }
    if (target.members.length >= target.maxSize) {
      return { ok: false, error: 'Party is full (4/4).' };
    }
    const prevParty = this.leaveParty(username);
    const cleanSkills = equippedSkills.slice(0, 4);
    this.userSkills.set(username.toLowerCase(), cleanSkills);
    target.members.push({
      username,
      ready: true,
      isLeader: false,
      equippedSkills: cleanSkills,
    });
    this.userParty.set(username, code);
    return { ok: true, party: target, prevParty };
  }

  leaveParty(username: string): PartyState | null {
    const code = this.userParty.get(username);
    if (!code) return null;
    this.userParty.delete(username);
    const party = this.parties.get(code);
    if (!party) return null;
    this.leaveQueueByParty(code);
    party.members = party.members.filter((m) => m.username !== username);
    if (party.members.length === 0) {
      this.parties.delete(code);
      return null;
    }
    if (party.leader === username) {
      party.leader = party.members[0].username;
      party.members = party.members.map((m, idx): PartyMemberInfo => ({
        ...m,
        isLeader: idx === 0,
      }));
    }
    return party;
  }

  toggleReady(username: string, ready?: boolean): PartyState | null {
    const party = this.getUserParty(username);
    if (!party) return null;
    const mem = party.members.find((m) => m.username === username);
    if (!mem) return null;
    mem.ready = typeof ready === 'boolean' ? ready : !mem.ready;
    return party;
  }

  enqueue(
    username: string,
    mode: Exclude<BrawlQueueMode, 'custom'>,
    equippedSkills: BrawlSkillId[],
    nowMs = Date.now(),
    botLevel: BotLevel = 'medium',
  ): { ok: true; ticket: ActiveQueueTicket } | { ok: false; error: string } {
    const cfg = BRAWL_QUEUE_MODES[mode];
    if (!cfg) return { ok: false, error: 'Invalid queue mode.' };

    const party = this.createOrGetParty(username, equippedSkills);
    const cleanSkills = equippedSkills.slice(0, 4);
    this.userSkills.set(username.toLowerCase(), cleanSkills);
    if (party.leader !== username) {
      return { ok: false, error: 'Only the party leader can start matchmaking.' };
    }
    if (party.members.length > cfg.maxPartySize) {
      return {
        ok: false,
        error: `${cfg.label} allows max party size ${cfg.maxPartySize} (you have ${party.members.length}).`,
      };
    }

    this.leaveQueueByParty(party.code);

    const ticket: ActiveQueueTicket = {
      id: `q_${party.code}_${nowMs}`,
      mode,
      botLevel,
      partyCode: party.code,
      members: party.members.map((m) => ({
        username: m.username,
        equippedSkills: this.userSkills.get(m.username.toLowerCase()) ?? m.equippedSkills,
      })),
      enqueuedAtMs: nowMs,
    };

    const q = this.queues.get(mode)!;
    q.push(ticket);
    for (const m of party.members) {
      this.onlineUsers.set(m.username, 'queue');
    }
    return { ok: true, ticket };
  }

  leaveQueue(username: string): string[] {
    const code = this.userParty.get(username);
    if (code) return this.leaveQueueByParty(code);
    const affected: string[] = [];
    for (const [mode, q] of this.queues.entries()) {
      const next = q.filter((t) => {
        const hit = t.members.some((m) => m.username === username);
        if (hit) affected.push(...t.members.map((m) => m.username));
        return !hit;
      });
      this.queues.set(mode, next);
    }
    for (const u of affected) this.onlineUsers.set(u, 'lobby');
    return affected;
  }

  leaveQueueByParty(partyCode: string): string[] {
    const affected: string[] = [];
    for (const [mode, q] of this.queues.entries()) {
      const next = q.filter((t) => {
        if (t.partyCode === partyCode) {
          affected.push(...t.members.map((m) => m.username));
          return false;
        }
        return true;
      });
      this.queues.set(mode, next);
    }
    for (const u of affected) {
      if (this.onlineUsers.get(u) === 'queue') {
        this.onlineUsers.set(u, 'lobby');
      }
    }
    return affected;
  }

  getQueueSnapshotForUser(username: string, nowMs = Date.now()): BrawlQueueState | null {
    const party = this.getUserParty(username);
    const code = party?.code;
    for (const [mode, q] of this.queues.entries()) {
      const ticket = q.find((t) =>
        code ? t.partyCode === code : t.members.some((m) => m.username === username),
      );
      if (ticket) {
        const cfg = BRAWL_QUEUE_MODES[mode];
        const humansCount = q.reduce((acc, t) => acc + t.members.length, 0);
        const oldest = q[0]?.enqueuedAtMs ?? ticket.enqueuedAtMs;
        const endsAtMs = oldest + BRAWL_QUEUE_BACKFILL_SEC * 1000;
        const secondsRemaining = Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));
        return {
          mode,
          humansCount: Math.min(cfg.totalSlots, humansCount),
          totalSlots: cfg.totalSlots,
          botsBackfill: Math.max(0, cfg.totalSlots - Math.min(cfg.totalSlots, humansCount)),
          secondsRemaining,
          endsAtMs,
          partyCode: ticket.partyCode,
        };
      }
    }
    return null;
  }

  /**
   * Checks queues for full rooms OR expired 10s backfill timers and pops matches into Map Vote.
   */
  tick(nowMs = Date.now()): {
    newVotes: MapVoteState[];
    updatedVotes: MapVoteState[];
    startedMatches: StartedMatchDescriptor[];
    queueUpdates: Array<{ usernames: string[]; state: BrawlQueueState }>;
  } {
    const newVotes: MapVoteState[] = [];
    const updatedVotes: MapVoteState[] = [];
    const startedMatches: StartedMatchDescriptor[] = [];
    const queueUpdates: Array<{ usernames: string[]; state: BrawlQueueState }> = [];

    for (const [mode, q] of this.queues.entries()) {
      if (q.length === 0) continue;
      const cfg = BRAWL_QUEUE_MODES[mode];
      const totalHumans = q.reduce((acc, t) => acc + t.members.length, 0);
      const oldest = q[0].enqueuedAtMs;
      const waitedSec = (nowMs - oldest) / 1000;

      if (totalHumans >= cfg.totalSlots || waitedSec >= BRAWL_QUEUE_BACKFILL_SEC) {
        // Take tickets fitting totalSlots
        const taken: ActiveQueueTicket[] = [];
        const remaining: ActiveQueueTicket[] = [];
        let slotsUsed = 0;
        for (const t of q) {
          if (slotsUsed + t.members.length <= cfg.totalSlots) {
            taken.push(t);
            slotsUsed += t.members.length;
          } else {
            remaining.push(t);
          }
        }
        this.queues.set(mode, remaining);

        if (taken.length > 0) {
          const vote = this.createMapVote(mode, taken, nowMs);
          newVotes.push(this.toMapVoteState(vote, nowMs));
        }
      } else {
        const secondsRemaining = Math.max(0, Math.ceil(BRAWL_QUEUE_BACKFILL_SEC - waitedSec));
        for (const t of q) {
          queueUpdates.push({
            usernames: t.members.map((m) => m.username),
            state: {
              mode,
              humansCount: totalHumans,
              totalSlots: cfg.totalSlots,
              botsBackfill: Math.max(0, cfg.totalSlots - totalHumans),
              secondsRemaining,
              partyCode: t.partyCode,
            },
          });
        }
      }
    }

    // Advance active map votes
    for (const [voteId, vote] of this.mapVotes.entries()) {
      const elapsedSec = (nowMs - vote.startedAtMs) / 1000;
      const allVoted = vote.votes.size >= vote.participants.length && vote.participants.length > 0;
      if (elapsedSec >= BRAWL_MAP_VOTE_SEC || (allVoted && elapsedSec >= 1.5)) {
        const selected = this.resolveVoteWinner(vote);
        vote.selectedTheme = selected;
        this.mapVotes.delete(voteId);
        for (const p of vote.participants) {
          this.userVote.delete(p.username);
          this.onlineUsers.set(p.username, 'match');
        }
        startedMatches.push({
          matchId: `brawl_${this.matchSeq++}_${nowMs}`,
          mode: vote.mode,
          botLevel: vote.botLevel,
          theme: selected,
          humans: vote.participants,
        });
      } else {
        updatedVotes.push(this.toMapVoteState(vote, nowMs));
      }
    }

    return { newVotes, updatedVotes, startedMatches, queueUpdates };
  }

  private createMapVote(
    mode: Exclude<BrawlQueueMode, 'custom'>,
    tickets: ActiveQueueTicket[],
    nowMs: number,
  ): InternalMapVote {
    const cfg = BRAWL_QUEUE_MODES[mode];
    // Assign teams keeping party members together while spreading separate tickets across opposing teams first
    const sortedTickets = [...tickets].sort((a, b) => b.members.length - a.members.length);
    const teamSizes = new Array<number>(cfg.teamCount).fill(0);
    const participants: Array<{ username: string; teamId: number; equippedSkills: BrawlSkillId[] }> = [];

    for (const ticket of sortedTickets) {
      let bestTeam = -1;
      let lowestSize = Infinity;
      for (let t = 0; t < cfg.teamCount; t++) {
        if (teamSizes[t] + ticket.members.length <= cfg.teamSize && teamSizes[t] < lowestSize) {
          lowestSize = teamSizes[t];
          bestTeam = t;
        }
      }
      if (bestTeam < 0) bestTeam = 0;
      for (const m of ticket.members) {
        participants.push({
          username: m.username,
          teamId: bestTeam,
          equippedSkills: m.equippedSkills,
        });
        teamSizes[bestTeam]++;
      }
    }

    // Pick 3 random distinct arena themes
    const pool = [...THEME_KEYS];
    const options: ThemeKey[] = [];
    while (options.length < 3 && pool.length > 0) {
      const idx = Math.floor(this.rng() * pool.length);
      options.push(pool.splice(idx, 1)[0]);
    }

    const voteId = `vote_${this.voteSeq++}_${nowMs}`;
    const internal: InternalMapVote = {
      voteId,
      mode,
      botLevel: tickets[0]?.botLevel ?? 'medium',
      participants,
      options,
      votes: new Map(),
      startedAtMs: nowMs,
      selectedTheme: null,
    };
    this.mapVotes.set(voteId, internal);
    for (const p of participants) {
      this.userVote.set(p.username, voteId);
    }
    return internal;
  }

  castMapVote(username: string, theme: ThemeKey, nowMs = Date.now()): MapVoteState | null {
    const voteId = this.userVote.get(username);
    if (!voteId) return null;
    const vote = this.mapVotes.get(voteId);
    if (!vote) return null;
    if (!vote.options.includes(theme)) return null;
    vote.votes.set(username, theme);
    return this.toMapVoteState(vote, nowMs);
  }

  getMapVoteParticipants(voteId: string): string[] {
    const vote = this.mapVotes.get(voteId);
    return vote ? vote.participants.map((p) => p.username) : [];
  }

  getUserActiveVote(username: string, nowMs = Date.now()): MapVoteState | null {
    const voteId = this.userVote.get(username);
    if (!voteId) return null;
    const vote = this.mapVotes.get(voteId);
    return vote ? this.toMapVoteState(vote, nowMs) : null;
  }

  private resolveVoteWinner(vote: InternalMapVote): ThemeKey {
    const counts = new Map<ThemeKey, number>();
    for (const opt of vote.options) counts.set(opt, 0);
    for (const chosen of vote.votes.values()) {
      if (counts.has(chosen)) counts.set(chosen, (counts.get(chosen) ?? 0) + 1);
    }
    let maxVotes = -1;
    let tied: ThemeKey[] = [];
    for (const opt of vote.options) {
      const c = counts.get(opt) ?? 0;
      if (c > maxVotes) {
        maxVotes = c;
        tied = [opt];
      } else if (c === maxVotes) {
        tied.push(opt);
      }
    }
    if (tied.length === 1) return tied[0];
    return tied[Math.floor(this.rng() * tied.length)] ?? vote.options[0];
  }

  toMapVoteState(vote: InternalMapVote, nowMs = Date.now()): MapVoteState {
    const counts: Record<ThemeKey, number> = {
      slate: 0,
      forest: 0,
      sunset: 0,
      office: 0,
      city: 0,
    };
    const votesObj: Record<string, ThemeKey> = {};
    for (const [u, t] of vote.votes.entries()) {
      votesObj[u] = t;
      counts[t] = (counts[t] ?? 0) + 1;
    }
    const endsAtMs = vote.startedAtMs + BRAWL_MAP_VOTE_SEC * 1000;
    return {
      voteId: vote.voteId,
      mode: vote.mode,
      options: [...vote.options],
      votes: votesObj,
      counts,
      secondsRemaining: Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000)),
      endsAtMs,
      selectedTheme: vote.selectedTheme,
    };
  }
}
