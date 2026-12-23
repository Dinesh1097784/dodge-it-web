import { Hono } from 'hono';
import type { ServerDeps } from '../lib/deps.js';
import { USER_COOKIE_NAME, sanitizeUsername } from '../lib/store.js';

export function createAuthRoutes(deps: ServerDeps): Hono {
  const app = new Hono();

  app.get('/me', async (c) => {
    const username = await deps.reddit.getCurrentUsername();
    return c.json({ ok: true, username: username ?? null });
  });

  app.post('/login', async (c) => {
    let body: { username?: unknown } = {};
    try {
      body = (await c.req.json()) as { username?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const username = sanitizeUsername(body.username);
    if (!username) {
      return c.json(
        { ok: false, error: 'Username must be 2–20 letters, numbers, _ or -.' },
        400,
      );
    }
    c.header(
      'Set-Cookie',
      `${USER_COOKIE_NAME}=${encodeURIComponent(username)}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax`,
    );
    return c.json({ ok: true, username });
  });

  app.post('/logout', (c) => {
    c.header(
      'Set-Cookie',
      `${USER_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`,
    );
    return c.json({ ok: true, username: null });
  });

  return app;
}
