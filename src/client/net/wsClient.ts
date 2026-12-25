export type WsIncomingHandler = (msg: Record<string, unknown>) => void;

interface ChannelSub {
  channel: string;
  onMessage: (raw: unknown) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
}

class StandaloneWsClient {
  private ws: WebSocket | null = null;
  private connecting = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 500;
  private disposed = false;
  private channelSubs = new Map<string, Set<ChannelSub>>();
  private eventHandlers = new Map<string, Set<WsIncomingHandler>>();
  private statusListeners = new Set<(connected: boolean) => void>();
  private sendQueue: string[] = [];
  private activeUsername: string | null = null;
  private visibilityBound = false;

  get connected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  setUsername(username: string | null): void {
    this.activeUsername = username;
    if (this.connected && username) {
      this.send({ type: 'identify', username });
    }
  }

  ensureConnected(): void {
    if (this.disposed || this.connected || this.connecting) return;
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;

    if (!this.visibilityBound) {
      this.visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !this.disposed) this.ensureConnected();
      });
      window.addEventListener('focus', () => {
        if (!this.disposed) this.ensureConnected();
      });
    }
    this.connecting = true;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.connecting = false;
        this.reconnectDelay = 500;
        if (this.activeUsername) {
          ws.send(JSON.stringify({ type: 'identify', username: this.activeUsername }));
        }
        // Re-subscribe all active channels
        for (const channel of this.channelSubs.keys()) {
          ws.send(JSON.stringify({ type: 'channel_sub', channel }));
        }
        // Flush queued messages
        while (this.sendQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
          const msg = this.sendQueue.shift();
          if (msg) ws.send(msg);
        }
        for (const fn of this.statusListeners) fn(true);
        for (const subs of this.channelSubs.values()) {
          for (const sub of subs) sub.onConnect?.();
        }
      });

      ws.addEventListener('message', (evt) => {
        if (typeof evt.data !== 'string') return;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(evt.data) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = typeof parsed.type === 'string' ? parsed.type : '';
        if (type === 'channel_msg' && typeof parsed.channel === 'string') {
          const subs = this.channelSubs.get(parsed.channel);
          if (subs) {
            for (const sub of subs) sub.onMessage(parsed.data);
          }
          return;
        }
        const handlers = this.eventHandlers.get(type);
        if (handlers) {
          for (const h of handlers) h(parsed);
        }
        const wildcard = this.eventHandlers.get('*');
        if (wildcard) {
          for (const h of wildcard) h(parsed);
        }
      });

      ws.addEventListener('close', () => {
        this.connecting = false;
        if (this.ws === ws) this.ws = null;
        for (const fn of this.statusListeners) fn(false);
        for (const subs of this.channelSubs.values()) {
          for (const sub of subs) sub.onDisconnect?.();
        }
        this.scheduleReconnect();
      });

      ws.addEventListener('error', () => {
        // Close handler triggers reconnect
      });
    } catch {
      this.connecting = false;
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(8000, this.reconnectDelay * 1.6);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureConnected();
    }, delay);
  }

  send(payload: Record<string, unknown>): void {
    this.ensureConnected();
    const raw = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else if (this.sendQueue.length < 32) {
      this.sendQueue.push(raw);
    }
  }

  sendNow(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  on(type: string, handler: WsIncomingHandler): () => void {
    this.ensureConnected();
    let set = this.eventHandlers.get(type);
    if (!set) {
      set = new Set();
      this.eventHandlers.set(type, set);
    }
    set.add(handler);
    return () => {
      const s = this.eventHandlers.get(type);
      if (!s) return;
      s.delete(handler);
      if (s.size === 0) this.eventHandlers.delete(type);
    };
  }

  onStatus(fn: (connected: boolean) => void): () => void {
    this.statusListeners.add(fn);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  subscribeChannel(opts: {
    channel: string;
    onMessage: (raw: unknown) => void;
    onConnect?: () => void;
    onDisconnect?: () => void;
  }): { disconnect: () => void } {
    this.ensureConnected();
    const sub: ChannelSub = opts;
    let set = this.channelSubs.get(opts.channel);
    const wasEmpty = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.channelSubs.set(opts.channel, set);
    }
    set.add(sub);

    if (this.connected) {
      if (wasEmpty) {
        this.sendNow({ type: 'channel_sub', channel: opts.channel });
      }
      opts.onConnect?.();
    }

    return {
      disconnect: () => {
        const s = this.channelSubs.get(opts.channel);
        if (!s) return;
        s.delete(sub);
        if (s.size === 0) {
          this.channelSubs.delete(opts.channel);
          this.sendNow({ type: 'channel_unsub', channel: opts.channel });
        }
      },
    };
  }

  reconnectNow(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.connecting = false;
    this.ensureConnected();
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}

export const wsClient = new StandaloneWsClient();
