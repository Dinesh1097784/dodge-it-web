import { wsClient } from './wsClient';
import type {
  CoopInputPacket,
  CoopPlayerResult,
  CoopRealtimeMessage,
  CoopRoomConfig,
  CoopRoomState,
  CoopSnapshotPayload,
  PublicRoomSummary,
} from '@shared/types';

export interface CoopRoomResponse {
  ok: boolean;
  room?: CoopRoomState;
  matchSeed?: number;
  closed?: boolean;
  error?: string;
}

export interface CoopPublicRoomsResponse {
  ok: boolean;
  rooms?: PublicRoomSummary[];
  total?: number;
  hasMore?: boolean;
  error?: string;
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : '{}',
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    return {
      ok: false,
      error: data?.error || `HTTP ${res.status}`,
    } as unknown as T;
  }
  return data;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    return {
      ok: false,
      error: data?.error || `HTTP ${res.status}`,
    } as unknown as T;
  }
  return data;
}

export async function createCoopRoom(config: CoopRoomConfig): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>('/api/room/create', { config });
  } catch {
    return { ok: false, error: 'Network error creating room' };
  }
}

export async function fetchPublicRooms(offset = 0, limit = 8): Promise<CoopPublicRoomsResponse> {
  try {
    return await getJson<CoopPublicRoomsResponse>(
      `/api/room/public?offset=${Math.max(0, Math.floor(offset))}&limit=${Math.max(1, Math.min(30, Math.floor(limit)))}&_t=${Date.now()}`,
    );
  } catch {
    return { ok: false, rooms: [], hasMore: false, error: 'Unable to fetch rooms' };
  }
}

export async function joinCoopRoom(params: {
  roomId?: string;
  code?: string;
}): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>('/api/room/join', params);
  } catch {
    return { ok: false, error: 'Network error joining room' };
  }
}

export async function fetchCoopRoom(roomId: string): Promise<CoopRoomResponse> {
  try {
    return await getJson<CoopRoomResponse>(
      `/api/room/${encodeURIComponent(roomId)}?_t=${Date.now()}`,
    );
  } catch {
    return { ok: false, error: 'Unable to fetch room' };
  }
}

export async function updateCoopRoomConfig(
  roomId: string,
  config: CoopRoomConfig,
): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>(
      `/api/room/${encodeURIComponent(roomId)}/config`,
      { config },
    );
  } catch {
    return { ok: false, error: 'Unable to update room settings' };
  }
}

export async function startCoopMatchOnServer(roomId: string): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>(
      `/api/room/${encodeURIComponent(roomId)}/start`,
    );
  } catch {
    return { ok: false, error: 'Unable to start match' };
  }
}

export async function returnCoopRoomToLobby(roomId: string): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>(
      `/api/room/${encodeURIComponent(roomId)}/lobby`,
    );
  } catch {
    return { ok: false, error: 'Unable to return to lobby' };
  }
}

export async function leaveCoopRoom(roomId: string): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>(
      `/api/room/${encodeURIComponent(roomId)}/leave`,
    );
  } catch {
    return { ok: false, error: 'Unable to leave room' };
  }
}

export async function switchCoopTeam(
  roomId: string,
  target?: string,
  teamId?: number,
): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>(
      `/api/room/${encodeURIComponent(roomId)}/team`,
      { target, teamId },
    );
  } catch {
    return { ok: false, error: 'Unable to switch team' };
  }
}

export async function syncCoopRoomSkills(roomId: string): Promise<CoopRoomResponse> {
  try {
    return await postJson<CoopRoomResponse>(
      `/api/room/${encodeURIComponent(roomId)}/sync-skills`,
    );
  } catch {
    return { ok: false, error: 'Unable to sync skills' };
  }
}

export async function heartbeatCoopRoom(roomId: string): Promise<void> {
  try {
    await postJson<{ ok: boolean }>(`/api/room/${encodeURIComponent(roomId)}/heartbeat`);
  } catch {
    // Ignore transient heartbeat errors; next lobby poll will retry.
  }
}

export function leaveCoopRoomKeepalive(roomId: string): void {
  try {
    void fetch(`/api/room/${encodeURIComponent(roomId)}/leave`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      keepalive: true,
    });
  } catch {
    // Ignore errors during page unload.
  }
}

const MAX_INPUT_CONCURRENCY = 3;
let inputInFlightCount = 0;
let pendingInputSend: { roomId: string; packet: CoopInputPacket } | null = null;

export async function sendCoopInputToServer(
  roomId: string,
  packet: CoopInputPacket,
): Promise<void> {
  if (inputInFlightCount >= MAX_INPUT_CONCURRENCY) {
    const prev =
      pendingInputSend && pendingInputSend.roomId === roomId
        ? pendingInputSend.packet
        : null;
    const prevDash = prev ? prev.dash : false;
    const nextBump = packet.bump ?? prev?.bump;
    pendingInputSend = {
      roomId,
      packet: {
        ...packet,
        dash: Boolean(packet.dash || prevDash),
        ...(nextBump ? { bump: nextBump } : {}),
      },
    };
    return;
  }

  inputInFlightCount++;
  let curRoomId = roomId;
  let curPacket = packet;
  try {
    while (true) {
      try {
        await fetch(`/api/room/${encodeURIComponent(curRoomId)}/input`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(curPacket),
        });
      } catch {
        // Drop transient input send errors during loop.
      }
      if (!pendingInputSend) break;
      const next = pendingInputSend;
      pendingInputSend = null;
      curRoomId = next.roomId;
      curPacket = next.packet;
    }
  } finally {
    inputInFlightCount = Math.max(0, inputInFlightCount - 1);
  }
}

const MAX_SNAPSHOT_CONCURRENCY = 2;
let snapshotInFlightCount = 0;
let pendingSnapshotSend: { roomId: string; payload: CoopSnapshotPayload } | null = null;

export function resetCoopNetQueues(): void {
  pendingInputSend = null;
  pendingSnapshotSend = null;
}

export async function sendCoopSnapshotToServer(
  roomId: string,
  payload: CoopSnapshotPayload,
): Promise<void> {
  if (snapshotInFlightCount >= MAX_SNAPSHOT_CONCURRENCY) {
    pendingSnapshotSend = { roomId, payload };
    return;
  }

  snapshotInFlightCount++;
  let curRoomId = roomId;
  let curPayload = payload;
  try {
    while (true) {
      try {
        await fetch(`/api/room/${encodeURIComponent(curRoomId)}/snapshot`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(curPayload),
        });
      } catch {
        // Drop transient snapshot errors during broadcast loop.
      }
      if (!pendingSnapshotSend) break;
      const next = pendingSnapshotSend;
      pendingSnapshotSend = null;
      curRoomId = next.roomId;
      curPayload = next.payload;
    }
  } finally {
    snapshotInFlightCount = Math.max(0, snapshotInFlightCount - 1);
  }
}

export async function sendCoopSmashToServer(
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
): Promise<void> {
  try {
    await fetch(`/api/room/${encodeURIComponent(roomId)}/smash`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Ignore transient smash send error.
  }
}

export async function sendCoopMatchEndToServer(
  roomId: string,
  payload: { victory: boolean; bossSlain: boolean; results: CoopPlayerResult[] },
): Promise<void> {
  try {
    await fetch(`/api/room/${encodeURIComponent(roomId)}/snapshot`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'match_end',
        victory: payload.victory,
        bossSlain: payload.bossSlain,
        results: payload.results,
      }),
    });
  } catch {
    // Ignore errors when posting final summary.
  }
}

interface RealtimeConnectionLike {
  disconnect: () => Promise<void> | void;
}

export interface CoopRealtimeCallbacks {
  onMessage: (msg: CoopRealtimeMessage) => void;
  onLobbySync?: (room: CoopRoomState) => void;
  onRoomMissing?: () => void;
  onConnectionChange?: (connected: boolean) => void;
}

function extractCoopMessage(raw: unknown): CoopRealtimeMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate =
    'data' in raw && !('type' in raw)
      ? (raw as { data: unknown }).data
      : raw;
  if (!candidate || typeof candidate !== 'object') return null;
  const obj = candidate as Partial<CoopRealtimeMessage>;
  if (typeof obj.type !== 'string') return null;
  return obj as CoopRealtimeMessage;
}

export class CoopRealtimeClient {
  private callbacks: CoopRealtimeCallbacks;
  private connection: RealtimeConnectionLike | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private activeRoomId = '';
  private seq = 0;
  private lobbyPollingEnabled = false;
  private isHost = false;

  constructor(callbacks: CoopRealtimeCallbacks) {
    this.callbacks = callbacks;
  }

  setLobbyPolling(enabled: boolean, isHost?: boolean): void {
    this.lobbyPollingEnabled = enabled;
    if (typeof isHost === 'boolean') {
      this.isHost = isHost;
    }
  }

  async connect(roomId: string): Promise<void> {
    if (this.activeRoomId === roomId && this.connection) return;
    const prevLobbyPolling = this.lobbyPollingEnabled;
    const prevIsHost = this.isHost;
    await this.disconnect();
    this.lobbyPollingEnabled = prevLobbyPolling;
    this.isHost = prevIsHost;
    resetCoopNetQueues();
    this.activeRoomId = roomId;
    const mySeq = ++this.seq;
    const cleanRoomId = roomId.replace(/[^a-zA-Z0-9_]/g, '_');
    const channel = `room_${cleanRoomId}`;
    let lastMatchPollAt = 0;
    let lastHeartbeatAt = 0;
    let pollInFlight = false;
    let pollSeq = 0;
    let lastRealtimeUpdatedAtMs = 0;

    const syncRoomNow = (force = false) => {
      if (this.activeRoomId !== roomId) return;
      const now = Date.now();
      if (!force && !this.lobbyPollingEnabled) {
        if (now - lastMatchPollAt < 4000) return;
        lastMatchPollAt = now;
      } else if (this.isHost && (force || now - lastHeartbeatAt >= 3000)) {
        lastHeartbeatAt = now;
        void heartbeatCoopRoom(roomId);
      }
      if (!force && pollInFlight) return;
      pollInFlight = true;
      const reqPollSeq = ++pollSeq;
      void fetchCoopRoom(roomId)
        .then((res) => {
          if (mySeq !== this.seq || reqPollSeq !== pollSeq) return;
          if (res.ok && res.room) {
            if (
              res.room.updatedAtMs > 0 &&
              lastRealtimeUpdatedAtMs > 0 &&
              res.room.updatedAtMs < lastRealtimeUpdatedAtMs
            ) {
              return;
            }
            this.callbacks.onLobbySync?.(res.room);
          } else if (res.error && /not found|closed/i.test(res.error)) {
            this.callbacks.onRoomMissing?.();
          }
        })
        .finally(() => {
          if (reqPollSeq === pollSeq) {
            pollInFlight = false;
          }
        });
    };

    this.pollTimer = setInterval(() => syncRoomNow(false), 750);

    try {
      const conn = wsClient.subscribeChannel({
        channel,
        onConnect: () => {
          if (mySeq !== this.seq) return;
          this.callbacks.onConnectionChange?.(true);
          syncRoomNow(true);
        },
        onDisconnect: () => {
          if (mySeq !== this.seq) return;
          this.connection = null;
          this.callbacks.onConnectionChange?.(false);
        },
        onMessage: (raw) => {
          if (mySeq !== this.seq) return;
          const msg = extractCoopMessage(raw);
          if (msg) {
            if (
              (msg.type === 'room_state' ||
                msg.type === 'match_start' ||
                msg.type === 'return_to_lobby') &&
              msg.room &&
              typeof msg.room.updatedAtMs === 'number'
            ) {
              lastRealtimeUpdatedAtMs = Math.max(lastRealtimeUpdatedAtMs, msg.room.updatedAtMs);
            }
            this.callbacks.onMessage(msg);
          }
        },
      });
      if (mySeq !== this.seq) {
        await conn.disconnect();
        return;
      }
      this.connection = conn;
    } catch {
      this.callbacks.onConnectionChange?.(false);
    }
  }

  async disconnect(): Promise<void> {
    this.seq++;
    this.activeRoomId = '';
    this.lobbyPollingEnabled = false;
    this.isHost = false;
    resetCoopNetQueues();
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.callbacks.onConnectionChange?.(false);
    if (this.connection) {
      const prev = this.connection;
      this.connection = null;
      try {
        await prev.disconnect();
      } catch {
        // Ignore disconnect error on teardown.
      }
    }
  }
}
