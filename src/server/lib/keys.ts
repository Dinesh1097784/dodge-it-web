import type { Tier } from '@shared/types.js';

/**
 * Centralized Redis key and realtime channel builders for DODGE // DIFF.
 */

const SEASON_PREFIX = 's4:';

export function dailyLbKey(day: number, tier: Tier): string {
  return `${SEASON_PREFIX}lb:d:${day}:${tier}`;
}

export function careerLbKey(): string {
  return `${SEASON_PREFIX}lb:career`;
}

export function userKey(username: string): string {
  return `${SEASON_PREFIX}user:${username}`;
}

export function runTokenKey(token: string): string {
  return `run:${token}`;
}

export function runTokenUsedKey(token: string): string {
  return `run:${token}:used`;
}

export function winnersKey(day: number): string {
  return `${SEASON_PREFIX}winners:${day}`;
}

export function statsKey(day: number): string {
  return `${SEASON_PREFIX}stats:${day}`;
}

export function dailyPostMetaKey(): string {
  return `${SEASON_PREFIX}daily:current_post`;
}

export function dailyPostByDayKey(day: number): string {
  return `${SEASON_PREFIX}daily:post:${day}`;
}

export function dailyRolloverLockKey(day: number): string {
  return `${SEASON_PREFIX}daily:rollover:${day}`;
}

export function shareRateLimitKey(username: string, day: number): string {
  return `ratelimit:share:${day}:${username}`;
}

export function realtimeThrottleKey(day: number, tier: Tier): string {
  return `rt:throttle:${day}:${tier}`;
}

export function realtimeChannelName(day: number, tier: Tier): string {
  return `lb_${day}_${tier}`;
}

export function roomKey(id: string): string {
  return `room:${id}`;
}

export function roomPlayersKey(id: string): string {
  return `room:${id}:p`;
}

export function roomCodeKey(code: string): string {
  return `code:${code}`;
}

export function publicRoomsKey(): string {
  return 'mm:open';
}

export function roomChannelName(id: string): string {
  return `room_${id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
}

export function dailyAttemptedKey(day: number, username: string, tier: Tier): string {
  return `${SEASON_PREFIX}daily:att:${day}:${tier}:${username}`;
}
