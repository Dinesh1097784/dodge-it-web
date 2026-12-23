import { wsClient } from './wsClient';
import type { RealtimeLeaderboardPayload, Tier } from '@shared/types';

export interface RealtimeSyncCallbacks {
  onTop10Update: (payload: RealtimeLeaderboardPayload) => void;
  onReconnectRefetch: (day: number, tier: Tier) => void;
  onPollRefetch: () => void;
  onConnectionChange?: (connected: boolean) => void;
}

interface RealtimeConnectionLike {
  disconnect: () => Promise<void> | void;
}

const POLL_INTERVAL_MS = 15_000;

function extractPayload(raw: unknown): RealtimeLeaderboardPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate =
    'data' in raw && !('top10' in raw)
      ? (raw as { data: unknown }).data
      : raw;
  if (!candidate || typeof candidate !== 'object') return null;
  const obj = candidate as Partial<RealtimeLeaderboardPayload>;
  if (
    typeof obj.day !== 'number' ||
    (obj.tier !== 'easy' && obj.tier !== 'medium' && obj.tier !== 'hard') ||
    !Array.isArray(obj.top10)
  ) {
    return null;
  }
  return obj as RealtimeLeaderboardPayload;
}

export class RealtimeLeaderboardSync {
  private callbacks: RealtimeSyncCallbacks;
  private connection: RealtimeConnectionLike | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private activeChannel = '';
  private activeDay = 0;
  private activeTier: Tier = 'medium';
  private subscriptionSeq = 0;
  private disposed = false;

  constructor(callbacks: RealtimeSyncCallbacks) {
    this.callbacks = callbacks;
  }

  startPolling(): void {
    if (this.pollTimer !== null) return;
    this.pollTimer = setInterval(() => {
      if (!this.disposed && !document.hidden) {
        this.callbacks.onPollRefetch();
      }
    }, POLL_INTERVAL_MS);
  }

  async subscribe(day: number, tier: Tier): Promise<void> {
    if (this.disposed) return;
    const channel = `lb_${day}_${tier}`;
    if (channel === this.activeChannel && this.connection) {
      return;
    }

    this.activeDay = day;
    this.activeTier = tier;
    this.activeChannel = channel;
    const seq = ++this.subscriptionSeq;

    await this.disconnectCurrent();
    if (this.disposed || seq !== this.subscriptionSeq) return;

    this.startPolling();

    try {
      const conn = wsClient.subscribeChannel({
        channel,
        onConnect: () => {
          if (this.disposed || seq !== this.subscriptionSeq) return;
          this.callbacks.onConnectionChange?.(true);
          this.callbacks.onReconnectRefetch(this.activeDay, this.activeTier);
        },
        onDisconnect: () => {
          if (this.disposed || seq !== this.subscriptionSeq) return;
          this.callbacks.onConnectionChange?.(false);
        },
        onMessage: (raw) => {
          if (this.disposed || seq !== this.subscriptionSeq) return;
          const payload = extractPayload(raw);
          if (payload && payload.day === this.activeDay && payload.tier === this.activeTier) {
            this.callbacks.onTop10Update(payload);
          }
        },
      });

      if (this.disposed || seq !== this.subscriptionSeq) {
        await conn.disconnect();
        return;
      }
      this.connection = conn;
    } catch {
      // Realtime unavailable in standalone/offline mode; 15s polling fallback remains active.
      this.callbacks.onConnectionChange?.(false);
    }
  }

  private async disconnectCurrent(): Promise<void> {
    if (!this.connection) return;
    const prev = this.connection;
    this.connection = null;
    try {
      await prev.disconnect();
    } catch {
      // Ignore disconnect errors on teardown.
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.subscriptionSeq++;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.callbacks.onConnectionChange?.(false);
    await this.disconnectCurrent();
  }
}
