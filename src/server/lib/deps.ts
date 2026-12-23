import { randomUUID } from 'node:crypto';
import { defaultRealtimeBus, defaultStore, requestUserStorage } from './store.js';
import { UpstashRedisStore } from './upstashStore.js';

export interface RedisZEntry {
  member: string;
  score: number;
}

export interface RedisZRangeOptions {
  by: 'rank' | 'score' | 'lex';
  reverse?: boolean;
}

export interface RedisTransaction {
  multi(): Promise<unknown>;
  exec(): Promise<unknown>;
  discard?(): Promise<unknown>;
  set?(key: string, value: string): Promise<unknown>;
  del?(key: string): Promise<unknown>;
  zAdd?(key: string, ...members: RedisZEntry[]): Promise<unknown>;
}

export interface RedisStore {
  get(key: string): Promise<string | undefined | null>;
  set(key: string, value: string): Promise<unknown>;
  del(key: string): Promise<number | void>;
  expire(key: string, seconds: number): Promise<unknown>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<unknown>;
  hDel?(key: string, fields: string[]): Promise<number | void>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  zAdd(key: string, ...members: RedisZEntry[]): Promise<unknown>;
  zRem?(key: string, members: string[]): Promise<number | void>;
  zScore(key: string, member: string): Promise<number | undefined | null>;
  zRank(key: string, member: string): Promise<number | undefined | null>;
  zCard(key: string): Promise<number>;
  zRange(
    key: string,
    start: number,
    stop: number,
    options: RedisZRangeOptions,
  ): Promise<RedisZEntry[]>;
  watch?(...keys: string[]): Promise<RedisTransaction>;
}

export interface RedditPostRef {
  id: string;
  url?: string;
}

export interface RedditAdapter {
  getCurrentUsername(): Promise<string | undefined | null>;
  submitCustomPost(opts: {
    subredditName: string;
    title: string;
    entry?: string;
    postData?: Record<string, unknown>;
  }): Promise<RedditPostRef>;
  submitComment(opts: { id: string; text: string }): Promise<{ id: string }>;
  setUserFlair?(opts: {
    subredditName: string;
    username: string;
    text: string;
    backgroundColor?: string;
    textColor?: 'light' | 'dark';
  }): Promise<void>;
}

export interface RealtimeAdapter {
  send(channel: string, data: unknown): Promise<void>;
}

export interface RequestContextAdapter {
  getSubredditName(): string | undefined;
  getPostId(): string | undefined;
  getUsername?(): string | undefined;
}

export interface ServerDeps {
  redis: RedisStore;
  reddit: RedditAdapter;
  realtime: RealtimeAdapter;
  context: RequestContextAdapter;
  now: () => number;
  uuid: () => string;
}

let shareCommentSeq = 1;
let cachedUpstashStore: UpstashRedisStore | null = null;

function getDefaultRedisStore(): RedisStore {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url && token) {
    if (!cachedUpstashStore) {
      cachedUpstashStore = new UpstashRedisStore(url, token);
    }
    return cachedUpstashStore;
  }
  return defaultStore;
}

export function createDefaultServerDeps(): ServerDeps {
  return {
    redis: getDefaultRedisStore(),
    reddit: {
      getCurrentUsername: async () => requestUserStorage.getStore()?.username ?? null,
      submitCustomPost: async () => ({ id: `standalone_post_${Date.now()}` }),
      submitComment: async () => ({ id: `standalone_comment_${shareCommentSeq++}` }),
      setUserFlair: async () => undefined,
    },
    realtime: {
      send: async (channel: string, data: unknown) => {
        await defaultRealtimeBus.send(channel, data);
      },
    },
    context: {
      getSubredditName: () => 'standalone',
      getPostId: () => 'standalone_web',
      getUsername: () => requestUserStorage.getStore()?.username,
    },
    now: () => Date.now(),
    uuid: () => randomUUID(),
  };
}

export function mergeServerDeps(overrides?: Partial<ServerDeps>): ServerDeps {
  if (!overrides) return createDefaultServerDeps();
  const defaults = createDefaultServerDeps();
  return {
    redis: overrides.redis ?? defaults.redis,
    reddit: overrides.reddit ?? defaults.reddit,
    realtime: overrides.realtime ?? defaults.realtime,
    context: overrides.context ?? defaults.context,
    now: overrides.now ?? defaults.now,
    uuid: overrides.uuid ?? defaults.uuid,
  };
}
