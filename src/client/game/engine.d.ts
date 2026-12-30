import type {
  ArenaLevel,
  BotLevel,
  BrawlMatchResultRow,
  BrawlQueueMode,
  BrawlSkillId,
  BrawlWeaponId,
  ComputedCombatModifiers,
  CoopInputPacket,
  CoopPlayerResult,
  CoopRealtimeMessage,
  CoopRoomState,
  CoopSnapshotPayload,
  InitResponse,
  MatchRewardTelemetry,
  MasteryEntry,
  PovMode,
  RunSubmitBody,
  RunSubmitResponse,
  ShareRunBody,
  ShareRunResponse,
  ThemeKey,
  Tier,
  WeaponGrade,
  WorldDropEventId,
} from '@shared/types';
import type { ClientRunStartResult } from '../net/api';

export interface BrawlLoadoutHudState {
  weapon: BrawlWeaponId | null;
  weaponAmmo: number;
  dashCdSec?: number;
  dashCdMax?: number;
  absorbStacks?: number;
  skills: Array<{
    id: BrawlSkillId;
    state: 'ready' | 'primed' | 'cooldown';
    remainingSec: number;
    maxSec: number;
  }>;
}

export interface BrawlPersonalResult {
  mode: string;
  theme: ThemeKey;
  username: string;
  placement: number;
  totalPlayers: number;
  survivedSec: number;
  ko: number;
  score: number;
  damageDealt: number;
  playerColorHex: string;
  telemetry?: MatchRewardTelemetry;
}

export interface ProgressionEngineContext {
  worldDropId: WorldDropEventId | null;
  equippedCrown: string | null;
  equippedTrail: string | null;
  equippedStamp: string | null;
  activeTrialCosmeticId: string | null;
  isDailyWinner: boolean;
  winStreak: number;
  mastery: Record<string, MasteryEntry>;
  prestige: number;
  skillLevels: Partial<Record<BrawlSkillId, number>>;
  weaponGrades: Partial<Record<BrawlWeaponId, WeaponGrade>>;
  combatModifiers: Partial<ComputedCombatModifiers>;
}

export interface BrawlStartMatchOptions {
  matchId: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  botLevel: BotLevel;
  theme: ThemeKey;
  matchSeed: number;
  host: string;
  players: Array<{
    username: string;
    teamId: number;
    colorIdx: number;
    equippedSkills: BrawlSkillId[];
  }>;
  localPlayerId: string;
  enabledWeapons?: BrawlWeaponId[];
  arenaLevel?: ArenaLevel;
  tier?: Tier;
  customBotCount?: number;
  isCustomRoom?: boolean;
}

export interface GameEngineHooks {
  onTierChange?: (tier: Tier) => void;
  onRunStart?: (tier: Tier) => Promise<ClientRunStartResult>;
  onRunSubmit?: (body: RunSubmitBody) => Promise<RunSubmitResponse | null>;
  onSoloEndLocal?: (info: {
    score: number;
    prevBest: number;
    isNewBest: boolean;
    survived: number;
    grazes: number;
    victory: boolean;
    isGuest: boolean;
  }) => void;
  onShareRun?: (body: ShareRunBody) => Promise<ShareRunResponse>;
  isLeaderboardOpen?: () => boolean;
  closeLeaderboard?: () => void;
  isCoopOpen?: () => boolean;
  closeCoop?: () => void;
  onCoopInput?: (roomId: string, packet: CoopInputPacket) => void;
  onCoopSmash?: (
    roomId: string,
    payload: {
      eventId: string;
      target: string;
      nx: number;
      nz: number;
      originX: number;
      originZ: number;
      sentAtMs: number;
    },
  ) => void;
  onCoopSnapshot?: (roomId: string, snapshot: CoopSnapshotPayload) => void;
  onCoopMatchEnd?: (
    roomId: string,
    payload: { victory: boolean; bossSlain: boolean; results: CoopPlayerResult[] },
  ) => void;
  onCoopShowEnd?: (victory: boolean, bossSlain: boolean, results: CoopPlayerResult[]) => void;
  onBrawlLoadoutHud?: (hud: BrawlLoadoutHudState) => void;
  onBrawlSpectateHud?: (hud: {
    active: boolean;
    targetName: string;
    anyHumanAlive: boolean;
  }) => void;
  onBrawlPersonalResult?: (result: BrawlPersonalResult) => void;
  onBrawlRelaySend?: (kind: string, payload: unknown) => void;
  onBrawlComplete?: (payload: {
    winnerTeamId: number | null;
    results: BrawlMatchResultRow[];
  }) => void;
}

export interface GameEngineHandle {
  applyServerInit: (initData: InitResponse) => void;
  setProgressionContext: (ctx: Partial<ProgressionEngineContext>) => void;
  getCurrentTier: () => Tier;
  getCurrentTheme: () => ThemeKey;
  getDailyDay: () => number;
  getDailyTheme: () => ThemeKey;
  setPovMode: (mode: PovMode) => void;
  cyclePovMode: () => void;
  getPovMode: () => PovMode;
  cycleBrawlSpectate: () => void;
  finishBrawlSpectateEarly: () => void;
  triggerBrawlSkillSlot: (slotIdx: number) => void;
  triggerDash: () => void;
  triggerJump: () => void;
  fireBrawlWeapon: () => void;
  startBrawlMatch: (opts: BrawlStartMatchOptions) => void;
  applyBrawlRelay: (from: string, kind: string, payload: unknown) => void;
  syncBrawlPlayers: (
    host: string,
    players: Array<{
      username: string;
      teamId: number;
      colorIdx: number;
      equippedSkills: BrawlSkillId[];
    }>,
  ) => void;
  exitBrawlMatch: () => void;
  startCoopMatch: (opts: {
    room: CoopRoomState;
    matchSeed: number;
    localUsername: string;
  }) => void;
  applyCoopInput: (from: string, packet: CoopInputPacket) => void;
  applyCoopSmash: (payload: Extract<CoopRealtimeMessage, { type: 'smash' }>) => void;
  applyCoopSnapshot: (snapshot: Extract<CoopRealtimeMessage, { type: 'snapshot' }>) => void;
  applyCoopMatchEnd: (payload: Extract<CoopRealtimeMessage, { type: 'match_end' }>) => void;
  syncCoopPlayers: (players: import('@shared/types').CoopPlayerInfo[]) => void;
  exitCoopMatch: () => void;
}

export function bootGame(hooks?: GameEngineHooks): GameEngineHandle;
