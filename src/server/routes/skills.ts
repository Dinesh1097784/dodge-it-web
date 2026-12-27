import { Hono } from 'hono';
import {
  BRAWL_SKILLS,
  BRAWL_SKILL_IDS,
  createDefaultSkillLoadout,
} from '@shared/brawlConstants';
import type { BrawlSkillId, SkillLoadoutState } from '@shared/types';
import type { RedisStore, ServerDeps } from '../lib/deps.js';
import { sanitizeUsername } from '../lib/store.js';

function progKey(username: string): string {
  return `prog:user:${username.toLowerCase()}`;
}

async function readUserPrestige(redis: RedisStore, clean: string): Promise<number> {
  try {
    const raw = await redis.get(progKey(clean));
    if (!raw) return 0;
    const p = JSON.parse(raw) as { prestige?: unknown };
    return typeof p.prestige === 'number' && Number.isFinite(p.prestige)
      ? Math.max(0, Math.min(2, Math.floor(p.prestige)))
      : 0;
  } catch {
    return 0;
  }
}

function skillsKey(username: string): string {
  return `brawl:skills:${username.toLowerCase()}`;
}

export async function getPlayerSkills(
  redis: RedisStore,
  username: string | null | undefined,
): Promise<SkillLoadoutState> {
  const clean = sanitizeUsername(username);
  if (!clean) return createDefaultSkillLoadout();
  const raw = await redis.get(skillsKey(clean));
  if (!raw) {
    const def = createDefaultSkillLoadout();
    await redis.set(skillsKey(clean), JSON.stringify(def));
    return def;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SkillLoadoutState>;
    // All 6 Brawl abilities unlocked for testing while preserving each player's equipped loadout
    const unlocked: BrawlSkillId[] = [...BRAWL_SKILL_IDS];

    let equipped: BrawlSkillId[] = Array.isArray(parsed.equippedSkills)
      ? parsed.equippedSkills.filter(
          (id): id is BrawlSkillId =>
            BRAWL_SKILL_IDS.includes(id) && unlocked.includes(id),
        )
      : [];
    const prestige = await readUserPrestige(redis, clean);
    const maxSlots = prestige >= 1 ? 4 : 3;
    equipped = Array.from(new Set(equipped)).slice(0, maxSlots);

    const skillPoints =
      typeof parsed.skillPoints === 'number' && Number.isFinite(parsed.skillPoints)
        ? Math.max(0, Math.floor(parsed.skillPoints))
        : 3;

    return {
      skillPoints,
      unlockedSkills: Array.from(new Set(unlocked)),
      equippedSkills: equipped,
    };
  } catch {
    return createDefaultSkillLoadout();
  }
}

export async function savePlayerSkills(
  redis: RedisStore,
  username: string,
  state: SkillLoadoutState,
): Promise<void> {
  const clean = sanitizeUsername(username);
  if (!clean) return;
  await redis.set(skillsKey(clean), JSON.stringify(state));
}

export async function awardSkillPoints(
  redis: RedisStore,
  username: string,
  amount: number,
): Promise<SkillLoadoutState | null> {
  const clean = sanitizeUsername(username);
  if (!clean || amount <= 0) return null;
  const cur = await getPlayerSkills(redis, clean);
  cur.skillPoints += Math.floor(amount);
  await savePlayerSkills(redis, clean, cur);
  return cur;
}

export function createSkillsRoutes(deps: ServerDeps): Hono {
  const app = new Hono();

  app.get('/', async (c) => {
    const username = await deps.reddit.getCurrentUsername();
    const state = await getPlayerSkills(deps.redis, username);
    return c.json({ ok: true, username: username ?? null, ...state });
  });

  app.post('/unlock', async (c) => {
    const username = await deps.reddit.getCurrentUsername();
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first to unlock skills.' }, 401);
    }
    let body: { skillId?: unknown } = {};
    try {
      body = (await c.req.json()) as { skillId?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const skillId = body.skillId as BrawlSkillId;
    if (!BRAWL_SKILL_IDS.includes(skillId)) {
      return c.json({ ok: false, error: 'Unknown skill ID' }, 400);
    }
    const def = BRAWL_SKILLS[skillId];
    const state = await getPlayerSkills(deps.redis, username);
    if (state.unlockedSkills.includes(skillId)) {
      return c.json({ ok: true, ...state });
    }
    if (def.requires && !state.unlockedSkills.includes(def.requires)) {
      return c.json(
        { ok: false, error: `Unlock ${BRAWL_SKILLS[def.requires].name} first.` },
        400,
      );
    }
    if (state.skillPoints < def.cost) {
      return c.json(
        { ok: false, error: `Need ${def.cost} SP (you have ${state.skillPoints}).` },
        400,
      );
    }
    state.skillPoints -= def.cost;
    state.unlockedSkills.push(skillId);
    await savePlayerSkills(deps.redis, username, state);
    return c.json({ ok: true, ...state });
  });

  app.post('/equip', async (c) => {
    const username = await deps.reddit.getCurrentUsername();
    if (!username) {
      return c.json({ ok: false, error: 'Pick a username first to equip skills.' }, 401);
    }
    let body: { equippedSkills?: unknown } = {};
    try {
      body = (await c.req.json()) as { equippedSkills?: unknown };
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    if (!Array.isArray(body.equippedSkills)) {
      return c.json({ ok: false, error: 'equippedSkills must be an array' }, 400);
    }
    const [state, prestige] = await Promise.all([
      getPlayerSkills(deps.redis, username),
      readUserPrestige(deps.redis, sanitizeUsername(username) || username),
    ]);
    const maxSlots = prestige >= 1 ? 4 : 3;
    const deduped = Array.from(
      new Set(body.equippedSkills.filter((id): id is BrawlSkillId => typeof id === 'string' && BRAWL_SKILL_IDS.includes(id as BrawlSkillId))),
    );
    if (deduped.length > maxSlots) {
      return c.json({ ok: false, error: `Equip up to ${maxSlots} skills.` }, 400);
    }
    for (const id of deduped) {
      if (!state.unlockedSkills.includes(id)) {
        return c.json({ ok: false, error: `Skill ${BRAWL_SKILLS[id].name} is not unlocked.` }, 400);
      }
    }
    state.equippedSkills = deduped;
    await savePlayerSkills(deps.redis, username, state);
    return c.json({ ok: true, ...state });
  });

  return app;
}
