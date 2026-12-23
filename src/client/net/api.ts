import type {
  InitResponse,
  LeaderboardResponse,
  LeaderboardScope,
  RunStartBody,
  RunStartResponse,
  RunSubmitBody,
  RunSubmitResponse,
  ShareRunBody,
  ShareRunResponse,
} from '@shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data && typeof data.error === 'string' && data.error) {
        errMsg = data.error;
      }
    } catch {
      // Ignore parse errors on non-JSON failure bodies.
    }
    throw new Error(errMsg);
  }

  return (await res.json()) as T;
}

export async function fetchInit(): Promise<InitResponse | null> {
  try {
    return await requestJson<InitResponse>(`/api/init?_t=${Date.now()}`, { method: 'GET' });
  } catch {
    return null;
  }
}

export type ClientRunStartResult =
  | RunStartResponse
  | {
      ok: false;
      guest: false;
      error: string;
    };

export async function startRunOnServer(body: RunStartBody): Promise<ClientRunStartResult> {
  try {
    return await requestJson<RunStartResponse>('/api/run/start', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch (err) {
    return {
      ok: false,
      guest: false,
      error: err instanceof Error ? err.message : 'Unable to reach server',
    };
  }
}

export async function submitRunOnServer(body: RunSubmitBody): Promise<RunSubmitResponse | null> {
  try {
    return await requestJson<RunSubmitResponse>('/api/run/submit', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to submit run',
      rank: null,
      dailyBest: body.score,
      isNewDailyBest: false,
      careerScore: 0,
      careerSlots: {
        slate: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        forest: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        sunset: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        office: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        city: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      },
      arenaProgress: { easy: 1, medium: 1, hard: 1 },
      streak: 0,
      slotScore: 0,
    };
  }
}

export async function fetchLeaderboard(scope: LeaderboardScope): Promise<LeaderboardResponse | null> {
  try {
    return await requestJson<LeaderboardResponse>(
      `/api/leaderboard?tier=${encodeURIComponent(scope)}&_t=${Date.now()}`,
      { method: 'GET' },
    );
  } catch {
    return null;
  }
}

export async function shareRunOnServer(body: ShareRunBody): Promise<ShareRunResponse> {
  try {
    return await requestJson<ShareRunResponse>('/api/share', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Share failed',
    };
  }
}
