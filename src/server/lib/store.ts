import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type { RedisStore, RedisTransaction, RedisZEntry, RedisZRangeOptions } from './deps.js';

export const USER_COOKIE_NAME = 'dodgeit_user';

export interface RequestUserContext {
  username?: string;
}

export const requestUserStorage = new AsyncLocalStorage<RequestUserContext>();

export function sanitizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
  return cleaned.length >= 2 ? cleaned : null;
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractUsernameFromHeaders(
  headers: { get?: (k: string) => string | null } | Record<string, string | string[] | undefined>,
): string | null {
  const getHeader = (name: string): string | undefined => {
    if (typeof (headers as { get?: unknown }).get === 'function') {
      return (headers as { get: (k: string) => string | null }).get(name) ?? undefined;
    }
    const val = (headers as Record<string, string | string[] | undefined>)[name];
    return Array.isArray(val) ? val[0] : val;
  };

  const explicit = sanitizeUsername(getHeader('x-dodgeit-user'));
  if (explicit) return explicit;

  const cookies = parseCookieHeader(getHeader('cookie'));
  return sanitizeUsername(cookies[USER_COOKIE_NAME]);
}

interface PersistedState {
  strings: Record<string, string>;
  hashes: Record<string, Record<string, string>>;
  zsets: Record<string, Array<{ member: string; score: number }>>;
  expiries: Record<string, number>;
}

export class StandaloneRedisStore implements RedisStore {
  private strings = new Map<string, string>();
  private hashes = new Map<string, Map<string, string>>();
  private zsets = new Map<string, Map<string, number>>();
  private expiries = new Map<string, number>();
  private persistPath: string | null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(persistPath?: string | null) {
    this.persistPath = persistPath ?? null;
    if (this.persistPath) {
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    if (!this.persistPath) return;
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = fs.readFileSync(this.persistPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const now = Date.now();
      if (parsed.expiries) {
        for (const [k, exp] of Object.entries(parsed.expiries)) {
          if (typeof exp === 'number' && exp > now) {
            this.expiries.set(k, exp);
          }
        }
      }
      if (parsed.strings) {
        for (const [k, v] of Object.entries(parsed.strings)) {
          if (!this.isExpiredKey(k, parsed.expiries?.[k], now)) {
            this.strings.set(k, v);
          }
        }
      }
      if (parsed.hashes) {
        for (const [k, obj] of Object.entries(parsed.hashes)) {
          if (this.isExpiredKey(k, parsed.expiries?.[k], now)) continue;
          this.hashes.set(k, new Map(Object.entries(obj)));
        }
      }
      if (parsed.zsets) {
        for (const [k, entries] of Object.entries(parsed.zsets)) {
          if (this.isExpiredKey(k, parsed.expiries?.[k], now)) continue;
          const m = new Map<string, number>();
          for (const e of entries) {
            m.set(e.member, e.score);
          }
          this.zsets.set(k, m);
        }
      }
    } catch (err) {
      console.warn('Failed to load standalone store:', err);
    }
  }

  private isExpiredKey(key: string, exp: number | undefined, now: number): boolean {
    if (typeof exp === 'number' && exp <= now) {
      this.expiries.delete(key);
      return true;
    }
    return false;
  }

  private pruneExpired(key: string): void {
    const exp = this.expiries.get(key);
    if (exp !== undefined && exp <= Date.now()) {
      this.expiries.delete(key);
      this.strings.delete(key);
      this.hashes.delete(key);
      this.zsets.delete(key);
    }
  }

  private scheduleSave(): void {
    if (!this.persistPath || this.saveTimer !== null) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushSync();
    }, 250);
    if (typeof this.saveTimer.unref === 'function') {
      this.saveTimer.unref();
    }
  }

  flushSync(): void {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      fs.mkdirSync(dir, { recursive: true });
      const strings: Record<string, string> = {};
      for (const [k, v] of this.strings) strings[k] = v;
      const hashes: Record<string, Record<string, string>> = {};
      for (const [k, m] of this.hashes) hashes[k] = Object.fromEntries(m.entries());
      const zsets: Record<string, Array<{ member: string; score: number }>> = {};
      for (const [k, m] of this.zsets) {
        zsets[k] = Array.from(m.entries()).map(([member, score]) => ({ member, score }));
      }
      const expiries: Record<string, number> = {};
      const now = Date.now();
      for (const [k, exp] of this.expiries) {
        if (exp > now) expiries[k] = exp;
      }
      const payload: PersistedState = { strings, hashes, zsets, expiries };
      const tmp = `${this.persistPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, this.persistPath);
    } catch (err) {
      console.warn('Failed to persist standalone store:', err);
    }
  }

  async get(key: string): Promise<string | undefined | null> {
    this.pruneExpired(key);
    return this.strings.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<unknown> {
    this.strings.set(key, String(value));
    this.hashes.delete(key);
    this.zsets.delete(key);
    this.expiries.delete(key);
    this.scheduleSave();
    return 'OK';
  }

  async del(key: string): Promise<number> {
    let removed = 0;
    if (this.strings.delete(key)) removed++;
    if (this.hashes.delete(key)) removed++;
    if (this.zsets.delete(key)) removed++;
    this.expiries.delete(key);
    if (removed > 0) this.scheduleSave();
    return removed;
  }

  async expire(key: string, seconds: number): Promise<unknown> {
    if (seconds <= 0) {
      await this.del(key);
      return 1;
    }
    if (this.strings.has(key) || this.hashes.has(key) || this.zsets.has(key)) {
      this.expiries.set(key, Date.now() + seconds * 1000);
      this.scheduleSave();
      return 1;
    }
    return 0;
  }

  async hGetAll(key: string): Promise<Record<string, string>> {
    this.pruneExpired(key);
    const m = this.hashes.get(key);
    return m ? Object.fromEntries(m.entries()) : {};
  }

  async hSet(key: string, fieldValues: Record<string, string>): Promise<unknown> {
    this.pruneExpired(key);
    let m = this.hashes.get(key);
    if (!m) {
      m = new Map<string, string>();
      this.hashes.set(key, m);
    }
    for (const [k, v] of Object.entries(fieldValues)) {
      m.set(k, String(v));
    }
    this.scheduleSave();
    return Object.keys(fieldValues).length;
  }

  async hDel(key: string, fields: string[]): Promise<number> {
    this.pruneExpired(key);
    const m = this.hashes.get(key);
    if (!m) return 0;
    let removed = 0;
    for (const f of fields) {
      if (m.delete(f)) removed++;
    }
    if (removed > 0) this.scheduleSave();
    return removed;
  }

  async hIncrBy(key: string, field: string, value: number): Promise<number> {
    this.pruneExpired(key);
    let m = this.hashes.get(key);
    if (!m) {
      m = new Map<string, string>();
      this.hashes.set(key, m);
    }
    const cur = Number.parseInt(m.get(field) || '0', 10) || 0;
    const next = cur + value;
    m.set(field, String(next));
    this.scheduleSave();
    return next;
  }

  async zAdd(key: string, ...members: RedisZEntry[]): Promise<unknown> {
    this.pruneExpired(key);
    let m = this.zsets.get(key);
    if (!m) {
      m = new Map<string, number>();
      this.zsets.set(key, m);
    }
    let added = 0;
    for (const entry of members) {
      if (!m.has(entry.member)) added++;
      m.set(entry.member, Number(entry.score));
    }
    this.scheduleSave();
    return added;
  }

  async zRem(key: string, members: string[]): Promise<number> {
    this.pruneExpired(key);
    const m = this.zsets.get(key);
    if (!m) return 0;
    let removed = 0;
    for (const mem of members) {
      if (m.delete(mem)) removed++;
    }
    if (removed > 0) this.scheduleSave();
    return removed;
  }

  async zScore(key: string, member: string): Promise<number | undefined | null> {
    this.pruneExpired(key);
    const m = this.zsets.get(key);
    return m?.has(member) ? (m.get(member) ?? null) : null;
  }

  private sortedEntries(key: string, reverse = false): RedisZEntry[] {
    this.pruneExpired(key);
    const m = this.zsets.get(key);
    if (!m) return [];
    const arr = Array.from(m.entries()).map(([member, score]) => ({ member, score }));
    arr.sort((a, b) => {
      if (a.score !== b.score) return reverse ? b.score - a.score : a.score - b.score;
      return reverse ? b.member.localeCompare(a.member) : a.member.localeCompare(b.member);
    });
    return arr;
  }

  async zRank(key: string, member: string): Promise<number | undefined | null> {
    const arr = this.sortedEntries(key, false);
    const idx = arr.findIndex((e) => e.member === member);
    return idx >= 0 ? idx : null;
  }

  async zCard(key: string): Promise<number> {
    this.pruneExpired(key);
    return this.zsets.get(key)?.size ?? 0;
  }

  async zRange(
    key: string,
    start: number,
    stop: number,
    options: RedisZRangeOptions,
  ): Promise<RedisZEntry[]> {
    const reverse = Boolean(options.reverse);
    if (options.by === 'score') {
      const arr = this.sortedEntries(key, reverse);
      const min = Math.min(start, stop);
      const max = Math.max(start, stop);
      return arr.filter((e) => e.score >= min && e.score <= max);
    }
    const arr = this.sortedEntries(key, reverse);
    if (arr.length === 0) return [];
    const s = start < 0 ? Math.max(0, arr.length + start) : start;
    const e = stop < 0 ? arr.length + stop : stop;
    if (s > e || s >= arr.length) return [];
    return arr.slice(s, Math.min(arr.length, e + 1));
  }

  async watch(): Promise<RedisTransaction> {
    const ops: Array<() => Promise<unknown>> = [];
    const tx: RedisTransaction = {
      multi: async () => undefined,
      exec: async () => {
        const results: unknown[] = [];
        for (const op of ops) {
          results.push(await op());
        }
        ops.length = 0;
        return results;
      },
      discard: async () => {
        ops.length = 0;
      },
      set: async (k, v) => {
        ops.push(() => this.set(k, v));
      },
      del: async (k) => {
        ops.push(() => this.del(k));
      },
      zAdd: async (k, ...members) => {
        ops.push(() => this.zAdd(k, ...members));
      },
    };
    return tx;
  }
}

export type RealtimeListener = (channel: string, data: unknown) => void;

export class StandaloneRealtimeBus {
  private listeners = new Set<RealtimeListener>();
  private channelListeners = new Map<string, Set<RealtimeListener>>();

  subscribeAll(fn: RealtimeListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  subscribe(channel: string, fn: RealtimeListener): () => void {
    let set = this.channelListeners.get(channel);
    if (!set) {
      set = new Set<RealtimeListener>();
      this.channelListeners.set(channel, set);
    }
    set.add(fn);
    return () => {
      const s = this.channelListeners.get(channel);
      if (!s) return;
      s.delete(fn);
      if (s.size === 0) this.channelListeners.delete(channel);
    };
  }

  async send(channel: string, data: unknown): Promise<void> {
    for (const fn of this.listeners) {
      try {
        fn(channel, data);
      } catch {
        // Ignore listener error
      }
    }
    const set = this.channelListeners.get(channel);
    if (set) {
      for (const fn of set) {
        try {
          fn(channel, data);
        } catch {
          // Ignore listener error
        }
      }
    }
  }
}

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), 'data', 'dodge-it-store.json');

export const defaultStore = new StandaloneRedisStore(
  process.env.VITEST || process.env.NODE_ENV === 'test' ? null : DEFAULT_STORE_PATH,
);

export const defaultRealtimeBus = new StandaloneRealtimeBus();
