import type {
  CoopInputPacket,
  CoopPlayerResult,
  CoopRealtimeMessage,
  CoopRoomState,
  CoopSnapshotPayload,
  InitResponse,
  RunSubmitBody,
  RunSubmitResponse,
  ShareRunBody,
  ShareRunResponse,
  ThemeKey,
  Tier,
} from '@shared/types';
import type { ClientRunStartResult } from '../net/api';

export interface GameEngineHooks {
  onTierChange?: (tier: Tier) => void;
  onRunStart?: (tier: Tier) => Promise<ClientRunStartResult>;
  onRunSubmit?: (body: RunSubmitBody) => Promise<RunSubmitResponse | null>;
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
}

export interface GameEngineHandle {
  applyServerInit: (initData: InitResponse) => void;
  getCurrentTier: () => Tier;
  getDailyDay: () => number;
  getDailyTheme: () => ThemeKey;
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
