import type { RedisStore, RedisTransaction, RedisZEntry, RedisZRangeOptions } from './deps.js';

/**
 * Lightweight Upstash Redis REST adapter implementing `RedisStore` using native `fetch`.
 * Activated automatically when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set.
 */
export class UpstashRedisStore implements RedisStore {
  private url: string;
  private token: string;

  constructor(url: string, token: string) {
    this.url = url.replace(/\/+$/, '');
    this.token = token;
  }

  private async cmd<T = unknown>(...args: Array<string | number>): Promise<T> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) {
      throw new Error(`Upstash Redis HTTP ${res.status}`);
    }
    const json = (await res.json()) as { result?: T; error?: string };
    if (json.error) {
      throw new Error(`Upstash Redis error: ${json.error}`);
    }
    return json.result as T;
  }

  async get(key: string): Promise<string | null> {
    const res = await this.cmd<string | null>('GET', key);
    return res ?? null;
  }

  async set(key: string, value: string): Promise<unknown> {
    return this.cmd('SET', key, String(value));
  }

  async del(key: string): Promise<number> {
    return this.cmd<number>('DEL', key);
  }

  async expire(key: string, seconds: number): Promise<unknown> {
    return this.cmd('EXPIRE', key, Math.max(0, Math.floor(seconds)));
  }

  async hGetAll(key: string): Promise<Record<string, string>> {
    const arr = await this.cmd<string[] | null>('HGETALL', key);
    const out: Record<string, string> = {};
    if (!Array.isArray(arr)) return out;
    for (let i = 0; i + 1 < arr.length; i += 2) {
      out[arr[i]] = arr[i + 1];
    }
    return out;
  }

  async hSet(key: string, fieldValues: Record<string, string>): Promise<unknown> {
    const pairs: string[] = [];
    for (const [k, v] of Object.entries(fieldValues)) {
      pairs.push(k, String(v));
    }
    if (pairs.length === 0) return 0;
    return this.cmd('HSET', key, ...pairs);
  }

  async hDel(key: string, fields: string[]): Promise<number> {
    if (fields.length === 0) return 0;
    return this.cmd<number>('HDEL', key, ...fields);
  }

  async hIncrBy(key: string, field: string, value: number): Promise<number> {
    return this.cmd<number>('HINCRBY', key, field, value);
  }

  async zAdd(key: string, ...members: RedisZEntry[]): Promise<unknown> {
    if (members.length === 0) return 0;
    const args: Array<string | number> = ['ZADD', key];
    for (const m of members) {
      args.push(Number(m.score), m.member);
    }
    return this.cmd(...args);
  }

  async zRem(key: string, members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.cmd<number>('ZREM', key, ...members);
  }

  async zScore(key: string, member: string): Promise<number | null> {
    const res = await this.cmd<string | number | null>('ZSCORE', key, member);
    if (res === null || res === undefined) return null;
    const num = Number(res);
    return Number.isFinite(num) ? num : null;
  }

  async zRank(key: string, member: string): Promise<number | null> {
    const res = await this.cmd<number | null>('ZRANK', key, member);
    return typeof res === 'number' ? res : null;
  }

  async zCard(key: string): Promise<number> {
    const res = await this.cmd<number>('ZCARD', key);
    return typeof res === 'number' ? res : 0;
  }

  async zRange(
    key: string,
    start: number,
    stop: number,
    options: RedisZRangeOptions,
  ): Promise<RedisZEntry[]> {
    const args: Array<string | number> = ['ZRANGE', key, start, stop];
    if (options.by === 'score') {
      args.push('BYSCORE');
    }
    if (options.reverse) {
      args.push('REV');
    }
    args.push('WITHSCORES');

    const arr = await this.cmd<Array<string | number>>(...args);
    if (!Array.isArray(arr)) return [];
    const out: RedisZEntry[] = [];
    for (let i = 0; i + 1 < arr.length; i += 2) {
      out.push({
        member: String(arr[i]),
        score: Number(arr[i + 1]),
      });
    }
    return out;
  }

  async watch(): Promise<RedisTransaction> {
    const ops: Array<() => Promise<unknown>> = [];
    return {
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
  }
}
