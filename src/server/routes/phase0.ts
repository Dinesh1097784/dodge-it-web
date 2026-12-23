import { Hono } from 'hono';
import type { ServerDeps } from '../lib/deps.js';
import { getServerDayInfo } from '../lib/time.js';

export function createPhase0Routes(deps: ServerDeps): Hono {
  const router = new Hono();

  router.get('/status', async (c) => {
    const nowMs = deps.now();
    const dayInfo = getServerDayInfo(nowMs);
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    return c.json({
      ok: true,
      phase0: 'ready',
      username,
      day: dayInfo.day,
      nowMs,
    });
  });

  router.post('/redis-check', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Authentication required' }, 401);
    }
    const nowMs = deps.now();
    const probeKey = `phase0:zset:${nowMs}:${deps.uuid().slice(0, 8)}`;

    await deps.redis.zAdd(probeKey, { member: 'probe_a', score: 100.0005 });
    await deps.redis.zAdd(probeKey, { member: 'probe_b', score: 250.0009 });

    const zScoreA = await deps.redis.zScore(probeKey, 'probe_a');
    const card = await deps.redis.zCard(probeKey);
    const rangeDesc = await deps.redis.zRange(probeKey, 0, 9, {
      by: 'rank',
      reverse: true,
    });
    const rankA = await deps.redis.zRank(probeKey, 'probe_a');
    const rankB = await deps.redis.zRank(probeKey, 'probe_b');
    const computedDescRankB =
      rankB !== undefined && rankB !== null ? card - rankB : null;

    await deps.redis.expire(probeKey, 60);

    let watchSupported = false;
    if (typeof deps.redis.watch === 'function') {
      try {
        const txnKey = `${probeKey}:txn`;
        const txn = await deps.redis.watch(txnKey);
        await txn.multi();
        if (typeof txn.set === 'function') {
          await txn.set(txnKey, 'ok');
        }
        await txn.exec();
        await deps.redis.del(txnKey);
        watchSupported = true;
      } catch {
        watchSupported = false;
      }
    }

    await deps.redis.del(probeKey);

    return c.json({
      ok: true,
      results: {
        zScoreA: zScoreA ?? null,
        card,
        rangeDesc,
        rankA: rankA ?? null,
        rankB: rankB ?? null,
        computedDescRankB,
        expireOk: true,
        watchSupported,
      },
    });
  });

  router.post('/realtime-check', async (c) => {
    const username = (await deps.reddit.getCurrentUsername()) ?? null;
    if (!username) {
      return c.json({ ok: false, error: 'Authentication required' }, 401);
    }
    const nowMs = deps.now();
    let body: { channel?: string; message?: string } = {};
    try {
      body = (await c.req.json()) as { channel?: string; message?: string };
    } catch {
      body = {};
    }

    const rawChannel =
      typeof body.channel === 'string' && body.channel.trim().length > 0
        ? body.channel.trim().replace(/[^a-zA-Z0-9_]/g, '_')
        : 'phase0_probe';
    const channel = rawChannel.startsWith('phase0_') ? rawChannel : `phase0_${rawChannel}`;
    const message =
      typeof body.message === 'string' && body.message.trim().length > 0
        ? body.message.trim()
        : 'ping';

    await deps.realtime.send(channel, {
      type: 'PHASE0_PING',
      message,
      ts: nowMs,
    });

    return c.json({
      ok: true,
      channel,
      message,
      sentAtMs: nowMs,
    });
  });

  return router;
}
