import {
  BRAWL_BASE_OUTER_R,
  BRAWL_BASE_SPEED,
  BRAWL_BOSS_EVENT_AT,
  BRAWL_BOSS_EVENT_DURATION,
  BRAWL_BOT_NAMES,
  BRAWL_COYOTE_TIME,
  BRAWL_DASH_CD,
  BRAWL_DASH_DURATION,
  BRAWL_DASH_SPEED,
  BRAWL_DURATION,
  BRAWL_GRAVITY,
  BRAWL_INTRO_SEC,
  BRAWL_JUMP_CLEAR_Y,
  BRAWL_JUMP_VELOCITY,
  BRAWL_MAX_FLOOR_WEAPONS,
  BRAWL_PLAYER_RADIUS,
  BRAWL_QUEUE_MODES,
  BRAWL_RESPAWN_DELAY,
  BRAWL_RESPAWN_INVULN,
  BRAWL_RING_SCHEDULE,
  BRAWL_SKILLS,
  BRAWL_SLATE_BUFF_DURATION,
  BRAWL_SLATE_KNOCKBACK_MULT,
  BRAWL_SLATE_SPEED_MULT,
  BRAWL_START_STOCK,
  BRAWL_SUDDEN_DEATH_AT,
  BRAWL_TEAM_COLORS,
  BRAWL_TICK_DT,
  BRAWL_WEAPONS,
  BRAWL_WEAPON_IDS,
  BRAWL_WEAPON_SPAWN_INTERVAL,
} from '@shared/brawlConstants';
import { BOT_LEVEL_PROFILES } from '@shared/constants';
import type {
  BotLevel,
  BrawlActorSnapshot,
  BrawlBossBeamSnapshot,
  BrawlBossEventSnapshot,
  BrawlBossSlamSnapshot,
  BrawlBossSniperSnapshot,
  BrawlFloorPickupSnapshot,
  BrawlHazardSnapshot,
  BrawlInputMessage,
  BrawlMatchResultRow,
  BrawlProjectileSnapshot,
  BrawlQueueMode,
  BrawlRingSnapshot,
  BrawlSkillHudState,
  BrawlSkillId,
  BrawlSkillSlotState,
  BrawlSnapshot,
  BrawlWeaponId,
  ThemeKey,
} from '@shared/types';

interface SkillSlotInternal {
  id: BrawlSkillId;
  state: BrawlSkillSlotState;
  timer: number;
  maxTimer: number;
  storedCharge: number;
  decoyHazardId: number | null;
}

interface ActorInternal {
  id: string;
  name: string;
  isBot: boolean;
  teamId: number;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotY: number;
  aimX: number;
  aimZ: number;
  stocks: number;
  alive: boolean;
  respawnTimer: number;
  falling: boolean;
  coyoteTimer: number;
  dashTimer: number;
  dashCd: number;
  invulnTimer: number;
  stunTimer: number;
  anchoredTimer: number;
  reflectTimer: number;
  frostTimer: number;
  meteorTimer: number;
  meteorTrailAcc: number;
  slateBuffTimer: number;
  weapon: BrawlWeaponId | null;
  weaponAmmo: number;
  fireCd: number;
  skills: SkillSlotInternal[];
  ko: number;
  deaths: number;
  damageDealt: number;
  score: number;
  lastHitterId: string | null;
  lastHitAt: number;
  input: BrawlInputMessage;
  botThinkTimer: number;
}

interface ProjectileInternal extends BrawlProjectileSnapshot {
  age: number;
  maxAge: number;
}

interface HazardInternal extends BrawlHazardSnapshot {
  vx: number;
  vz: number;
  exploded: boolean;
}

export interface BrawlMatchInit {
  matchId: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  botLevel?: BotLevel;
  theme: ThemeKey;
  humans: Array<{ username: string; teamId: number; equippedSkills: BrawlSkillId[] }>;
  rng?: () => number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function dist2(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x2 - x1, z2 - z1);
}

/** Exact octagon edge radius matching engine.js createOctagonRingGeo (rotated by PI/8). */
function getOctagonEdgeRadius(x: number, z: number, vertexRadius: number): number {
  const seg = Math.PI / 4; // 45 deg per side
  let a = Math.atan2(z, x);
  a = (((a % seg) + seg) % seg) - seg * 0.5;
  return (vertexRadius * Math.cos(Math.PI / 8)) / Math.max(0.5, Math.cos(a));
}

export class BrawlMatch {
  readonly matchId: string;
  readonly mode: Exclude<BrawlQueueMode, 'custom'>;
  readonly botLevel: BotLevel;
  readonly theme: ThemeKey;
  private rng: () => number;

  tick = 0;
  elapsed = 0;
  introTimer = BRAWL_INTRO_SEC;
  ended = false;
  winnerTeamId: number | null = null;
  suddenDeathTriggered = false;
  results: BrawlMatchResultRow[] = [];

  actors: ActorInternal[] = [];
  pickups: BrawlFloorPickupSnapshot[] = [];
  projectiles: ProjectileInternal[] = [];
  hazards: HazardInternal[] = [];
  beams: Array<BrawlBossBeamSnapshot & { speed: number }> = [];
  slams: Array<BrawlBossSlamSnapshot & { activeDur: number }> = [];
  snipers: Array<BrawlBossSniperSnapshot & { activeDur: number }> = [];
  rings: BrawlRingSnapshot[] = [
    { id: 0, state: 'solid', y: 0 },
    { id: 1, state: 'solid', y: 0 },
    { id: 2, state: 'solid', y: 0 },
    { id: 3, state: 'solid', y: 0 },
  ];

  bossEvent: BrawlBossEventSnapshot | null = null;
  private bossEventTriggered = false;
  private bossSubTimer = 0;
  private nextBurstAt = 3.0;
  private nextSlamAt = 5.0;
  private nextSniperAt = 8.5;
  private beamCountSpawned = 0;
  private weaponSpawnTimer = 2.0;
  private nextEntityId = 1;

  constructor(init: BrawlMatchInit) {
    this.matchId = init.matchId;
    this.mode = init.mode;
    this.botLevel = init.botLevel ?? 'medium';
    this.theme = init.theme;
    this.rng = init.rng ?? Math.random;

    const cfg = BRAWL_QUEUE_MODES[init.mode];
    const teamCounts = new Array<number>(cfg.teamCount).fill(0);

    // Spawn human players
    init.humans.forEach((h) => {
      const teamId = clamp(h.teamId, 0, cfg.teamCount - 1);
      teamCounts[teamId]++;
      const skills = h.equippedSkills.length >= 2 ? h.equippedSkills.slice(0, 3) : (['hulk_leap', 'grapple_slingshot'] as BrawlSkillId[]);
      this.actors.push(this.createActor(h.username, h.username, false, teamId, skills));
    });

    // Backfill remaining slots with smart bots
    let botIdx = 0;
    for (let t = 0; t < cfg.teamCount; t++) {
      while (teamCounts[t] < cfg.teamSize) {
        const botName = BRAWL_BOT_NAMES[botIdx % BRAWL_BOT_NAMES.length];
        const botId = `bot_${botIdx + 1}_${botName}`;
        const botSkills: BrawlSkillId[] =
          botIdx % 3 === 0
            ? ['hulk_leap', 'grapple_slingshot']
            : botIdx % 3 === 1
              ? ['anchor_slam', 'meteor_surf']
              : ['kinetic_reflector', 'phantom_decoy'];
        this.actors.push(this.createActor(botId, `${botName} [BOT]`, true, t, botSkills));
        teamCounts[t]++;
        botIdx++;
      }
    }

    // Place actors evenly around the massive arena ring
    this.actors.forEach((actor, idx) => {
      const ang = (idx / Math.max(1, this.actors.length)) * Math.PI * 2;
      const r = 10.2;
      actor.x = Math.cos(ang) * r;
      actor.z = Math.sin(ang) * r;
      actor.rotY = Math.atan2(-actor.x, -actor.z);
    });

    // Seed 2 starter pickups immediately so the arena feels alive right away
    this.spawnFloorWeapon();
    this.spawnFloorWeapon();
  }

  private createActor(
    id: string,
    name: string,
    isBot: boolean,
    teamId: number,
    equippedSkills: BrawlSkillId[],
  ): ActorInternal {
    return {
      id,
      name,
      isBot,
      teamId,
      color: BRAWL_TEAM_COLORS[teamId % BRAWL_TEAM_COLORS.length],
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rotY: 0,
      aimX: 0,
      aimZ: 1,
      stocks: BRAWL_START_STOCK,
      alive: true,
      respawnTimer: 0,
      falling: false,
      coyoteTimer: BRAWL_COYOTE_TIME,
      dashTimer: 0,
      dashCd: 0,
      invulnTimer: 1.0,
      stunTimer: 0,
      anchoredTimer: 0,
      reflectTimer: 0,
      frostTimer: 0,
      meteorTimer: 0,
      meteorTrailAcc: 0,
      slateBuffTimer: 0,
      weapon: null,
      weaponAmmo: 0,
      fireCd: 0,
      skills: equippedSkills.map((sId) => ({
        id: sId,
        state: 'ready',
        timer: 0,
        maxTimer: 0,
        storedCharge: 0,
        decoyHazardId: null,
      })),
      ko: 0,
      deaths: 0,
      damageDealt: 0,
      score: 0,
      lastHitterId: null,
      lastHitAt: -10,
      input: {
        type: 'brawl_input',
        moveX: 0,
        moveZ: 0,
        aimX: 0,
        aimZ: 1,
        dash: false,
        jump: false,
        fire: false,
        skillSlot: null,
        seq: 0,
      },
      botThinkTimer: 0,
    };
  }

  getActiveRingRadius(): number {
    let r = BRAWL_BASE_OUTER_R;
    for (const step of BRAWL_RING_SCHEDULE) {
      if (this.elapsed >= step.dropAt) {
        r = step.remainingRadius;
      }
    }
    return r;
  }

  setInput(username: string, packet: BrawlInputMessage): void {
    const actor = this.actors.find((a) => a.id === username && !a.isBot);
    if (!actor) return;
    // Latch one-shot triggers so they aren't lost between ticks
    const prev = actor.input;
    actor.input = {
      ...packet,
      moveX: clamp(Number(packet.moveX) || 0, -1, 1),
      moveZ: clamp(Number(packet.moveZ) || 0, -1, 1),
      dash: Boolean(prev.dash || packet.dash),
      jump: Boolean(prev.jump || packet.jump),
      fire: Boolean(prev.fire || packet.fire),
      skillSlot: packet.skillSlot !== null ? packet.skillSlot : prev.skillSlot,
    };
    const aimLen = Math.hypot(packet.aimX, packet.aimZ);
    if (aimLen > 0.05) {
      actor.aimX = packet.aimX / aimLen;
      actor.aimZ = packet.aimZ / aimLen;
    }
  }

  removeHuman(username: string): void {
    const actor = this.actors.find((a) => a.id === username && !a.isBot);
    if (actor) {
      actor.isBot = true; // Smart bot seamlessly takes over if disconnected mid-match
    }
  }

  spawnFloorWeapon(forcedWeapon?: BrawlWeaponId, x?: number, z?: number): BrawlFloorPickupSnapshot {
    const weapon =
      forcedWeapon ?? BRAWL_WEAPON_IDS[Math.floor(this.rng() * BRAWL_WEAPON_IDS.length)];
    const rLimit = Math.max(2.2, this.getActiveRingRadius() - 1.6);
    const ang = this.rng() * Math.PI * 2;
    const rad = 1.2 + this.rng() * (rLimit - 1.2);
    const pickup: BrawlFloorPickupSnapshot = {
      id: this.nextEntityId++,
      weapon,
      x: x ?? Math.cos(ang) * rad,
      z: z ?? Math.sin(ang) * rad,
    };
    this.pickups.push(pickup);
    return pickup;
  }

  triggerBossEvent(
    forcedKind?: BrawlBossEventSnapshot['kind'],
  ): BrawlBossEventSnapshot {
    const kinds: BrawlBossEventSnapshot['kind'][] = [
      'slate_mecha',
      'fire_sweep',
      'meteor_rain',
    ];
    const kind = forcedKind ?? kinds[Math.floor(this.rng() * kinds.length)];
    const labels: Record<BrawlBossEventSnapshot['kind'], string> = {
      slate_mecha: 'SLATE MECHA · MEGA GRAZE CORE (6s BUFF)',
      fire_sweep: 'DRAGON FIRE SWEEP · JUMP!',
      meteor_rain: 'METEOR RAIN INCOMING',
      sniper_barrage: 'SNIPER BARRAGE',
      drone_swarm: 'DRONE SWARM',
    };
    this.bossEvent = {
      active: true,
      kind,
      label: labels[kind],
      remainingSec: BRAWL_BOSS_EVENT_DURATION,
    };
    this.bossEventTriggered = true;
    this.bossSubTimer = 0;

    if (kind === 'slate_mecha') {
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'mega_graze_core',
        ownerId: '__boss__',
        teamId: -1,
        x: 0,
        z: 0,
        radius: 1.1,
        age: 0,
        dur: BRAWL_BOSS_EVENT_DURATION,
        vx: 0,
        vz: 0,
        exploded: false,
      });
    }
    return this.bossEvent;
  }

  step(dt: number = BRAWL_TICK_DT): void {
    if (this.ended) return;
    this.tick++;

    if (this.introTimer > 0) {
      this.introTimer = Math.max(0, this.introTimer - dt);
      return;
    }

    this.elapsed += dt;

    // Sudden Death trigger at 120s
    if (!this.suddenDeathTriggered && this.elapsed >= BRAWL_SUDDEN_DEATH_AT) {
      this.suddenDeathTriggered = true;
      for (const a of this.actors) {
        if (a.stocks > 1) a.stocks = 1;
      }
    }

    // Ring schedule updates
    for (const step of BRAWL_RING_SCHEDULE) {
      const ring = this.rings[step.id];
      if (!ring) continue;
      if (this.elapsed >= step.dropAt) {
        ring.state = ring.y < -12 ? 'gone' : 'falling';
        ring.y = Math.max(-14, ring.y - dt * 11.0);
      } else if (this.elapsed >= step.warnAt) {
        ring.state = 'warn';
      } else {
        ring.state = 'solid';
      }
    }

    // Boss chaos event around 65s
    if (!this.bossEventTriggered && this.elapsed >= BRAWL_BOSS_EVENT_AT) {
      this.triggerBossEvent();
    }
    if (this.bossEvent && this.bossEvent.active) {
      this.bossEvent.remainingSec = Math.max(0, this.bossEvent.remainingSec - dt);
      this.bossSubTimer -= dt;
      if (this.bossEvent.kind === 'fire_sweep' && this.bossSubTimer <= 0) {
        this.bossSubTimer = 2.0;
        const ang = this.rng() * Math.PI * 2;
        this.projectiles.push({
          id: this.nextEntityId++,
          kind: 'fire_wave',
          ownerId: '__boss__',
          teamId: -1,
          x: Math.cos(ang) * 0.6,
          y: 0.25,
          z: Math.sin(ang) * 0.6,
          vx: Math.cos(ang) * 9.5,
          vz: Math.sin(ang) * 9.5,
          radius: 1.0,
          color: '#fb923c',
          age: 0,
          maxAge: 2.2,
        });
      } else if (this.bossEvent.kind === 'meteor_rain' && this.bossSubTimer <= 0) {
        this.bossSubTimer = 1.2;
        const rMax = Math.max(2.0, this.getActiveRingRadius() - 1.2);
        const ang = this.rng() * Math.PI * 2;
        const rad = this.rng() * rMax;
        this.hazards.push({
          id: this.nextEntityId++,
          kind: 'meteor_ember',
          ownerId: '__boss__',
          teamId: -1,
          x: Math.cos(ang) * rad,
          z: Math.sin(ang) * rad,
          radius: 1.7,
          age: 0,
          dur: 2.0,
          vx: 0,
          vz: 0,
          exploded: false,
        });
      }
      if (this.bossEvent.remainingSec <= 0) {
        this.bossEvent = null;
      }
    }

    // Periodic floor weapon spawns
    this.weaponSpawnTimer -= dt;
    if (this.weaponSpawnTimer <= 0) {
      this.weaponSpawnTimer = BRAWL_WEAPON_SPAWN_INTERVAL;
      if (this.pickups.length < BRAWL_MAX_FLOOR_WEAPONS) {
        this.spawnFloorWeapon();
      }
    }

    // Update bots
    for (const actor of this.actors) {
      if (actor.isBot && actor.alive && !actor.falling) {
        this.updateBotInput(actor, dt);
      }
    }

    // Update actors
    const activeR = this.getActiveRingRadius();
    for (const actor of this.actors) {
      this.updateActor(actor, dt, activeR);
    }

    // Actor-to-actor soft collision & dash bump
    this.resolveActorCollisions();

    // Update floor pickups
    this.updatePickups();

    // Update projectiles
    this.updateProjectiles(dt);

    // Update hazards
    this.updateHazards(dt);

    // Slower, fairer Solo-style Boss Attacks (bullet streams, slams, beams, snipers)
    this.updateBossAttacks(dt, activeR);

    // Check victory conditions
    this.checkMatchEnd();
  }

  private updateBossAttacks(dt: number, activeR: number): void {
    // 1. Slow Rotating Laser Beams (1 at 14s, 2nd at 75s)
    if (this.beamCountSpawned === 0 && this.elapsed >= 14.0) {
      this.beamCountSpawned = 1;
      this.beams.push({
        id: this.nextEntityId++,
        angle: this.rng() * Math.PI * 2,
        len: activeR + 1.0,
        age: 0,
        warmup: 1.8,
        speed: 0.42,
      });
    } else if (this.beamCountSpawned === 1 && this.elapsed >= 75.0) {
      this.beamCountSpawned = 2;
      this.beams.push({
        id: this.nextEntityId++,
        angle: (this.beams[0]?.angle ?? 0) + Math.PI,
        len: activeR + 1.0,
        age: 0,
        warmup: 1.8,
        speed: -0.38,
      });
    }

    for (const bm of this.beams) {
      bm.age += dt;
      bm.len = activeR + 1.0;
      if (bm.age >= bm.warmup) {
        bm.angle += bm.speed * dt;
        const bx = Math.cos(bm.angle);
        const bz = Math.sin(bm.angle);
        for (const a of this.actors) {
          if (!a.alive || a.falling || a.y >= BRAWL_JUMP_CLEAR_Y || a.dashTimer > 0) continue;
          const proj = a.x * bx + a.z * bz;
          if (proj > 1.2 && proj < bm.len) {
            const perp = Math.abs(a.x * -bz + a.z * bx);
            if (perp < 0.65) {
              const outD = Math.max(0.01, Math.hypot(a.x, a.z));
              this.applyKnockback(null, a, a.x / outD, a.z / outD, 11.5, 10);
            }
          }
        }
      }
    }

    // 2. Slower Bullet Streams / Radial Bursts (jumpable with Space!)
    if (this.elapsed >= this.nextBurstAt) {
      this.nextBurstAt = this.elapsed + (this.suddenDeathTriggered ? 3.8 : 4.9);
      const count = this.suddenDeathTriggered ? 10 : 8;
      const baseAng = this.rng() * Math.PI * 2;
      const speed = 7.4;
      for (let i = 0; i < count; i++) {
        const ang = baseAng + (i / count) * Math.PI * 2;
        this.projectiles.push({
          id: this.nextEntityId++,
          kind: 'boss_orb',
          ownerId: '__boss__',
          teamId: -1,
          x: Math.cos(ang) * 1.4,
          y: 0.45,
          z: Math.sin(ang) * 1.4,
          vx: Math.cos(ang) * speed,
          vz: Math.sin(ang) * speed,
          radius: 0.42,
          color: '#fb7185',
          age: 0,
          maxAge: 3.2,
        });
      }
    }

    // 3. Circular Slams (generous 1.45s telegraph, jumpable/dashable)
    if (this.elapsed >= this.nextSlamAt) {
      this.nextSlamAt = this.elapsed + (this.suddenDeathTriggered ? 4.2 : 5.6);
      const aliveList = this.actors.filter((a) => a.alive && !a.falling);
      const pick = aliveList[Math.floor(this.rng() * aliveList.length)];
      if (pick) {
        this.slams.push({
          id: this.nextEntityId++,
          x: pick.x,
          z: pick.z,
          radius: 2.6,
          age: 0,
          telegraphDur: 1.45,
          activeDur: 0.35,
          impacted: false,
        });
      }
    }
    for (let i = this.slams.length - 1; i >= 0; i--) {
      const s = this.slams[i];
      s.age += dt;
      if (!s.impacted && s.age >= s.telegraphDur) {
        s.impacted = true;
        for (const a of this.actors) {
          if (!a.alive || a.falling || a.y >= BRAWL_JUMP_CLEAR_Y || a.dashTimer > 0) continue;
          const d = dist2(s.x, s.z, a.x, a.z);
          if (d < s.radius) {
            const nx = d > 0.01 ? (a.x - s.x) / d : 1;
            const nz = d > 0.01 ? (a.z - s.z) / d : 0;
            this.applyKnockback(null, a, nx, nz, 12.5, 12);
          }
        }
      }
      if (s.age >= s.telegraphDur + s.activeDur) {
        this.slams.splice(i, 1);
      }
    }

    // 4. Sniper Lines (generous 1.5s telegraph)
    if (this.elapsed >= this.nextSniperAt) {
      this.nextSniperAt = this.elapsed + (this.suddenDeathTriggered ? 6.0 : 7.8);
      const aliveList = this.actors.filter((a) => a.alive && !a.falling);
      const pick = aliveList[Math.floor(this.rng() * aliveList.length)];
      if (pick) {
        this.snipers.push({
          id: this.nextEntityId++,
          angle: Math.atan2(pick.z, pick.x),
          len: activeR + 1.0,
          age: 0,
          telegraphDur: 1.5,
          activeDur: 0.32,
          fired: false,
        });
      }
    }
    for (let i = this.snipers.length - 1; i >= 0; i--) {
      const sn = this.snipers[i];
      sn.age += dt;
      if (!sn.fired && sn.age >= sn.telegraphDur) {
        sn.fired = true;
        const sx = Math.cos(sn.angle);
        const sz = Math.sin(sn.angle);
        for (const a of this.actors) {
          if (!a.alive || a.falling || a.y >= BRAWL_JUMP_CLEAR_Y || a.dashTimer > 0) continue;
          const proj = a.x * sx + a.z * sz;
          if (proj > 0.8 && proj < sn.len) {
            const perp = Math.abs(a.x * -sz + a.z * sx);
            if (perp < 0.72) {
              const outD = Math.max(0.01, Math.hypot(a.x, a.z));
              this.applyKnockback(null, a, a.x / outD, a.z / outD, 13.0, 14);
            }
          }
        }
      }
      if (sn.age >= sn.telegraphDur + sn.activeDur) {
        this.snipers.splice(i, 1);
      }
    }
  }

  private updateBotInput(bot: ActorInternal, dt: number): void {
    bot.botThinkTimer -= dt;
    const prof = BOT_LEVEL_PROFILES[this.botLevel] || BOT_LEVEL_PROFILES.medium;
    const activeR = this.getActiveRingRadius();
    const rDist = Math.hypot(bot.x, bot.z);

    let mx = 0;
    let mz = 0;
    let dash = false;
    let jump = false;
    let fire = false;
    let skillSlot: 0 | 1 | 2 | null = null;

    // 1. Stay safely inside the collapsing octagon ring (never walk into center boss!)
    const edgeR = getOctagonEdgeRadius(bot.x, bot.z, activeR);
    if (rDist > edgeR - 2.2) {
      mx = -bot.x / Math.max(0.01, rDist);
      mz = -bot.z / Math.max(0.01, rDist);
      if (rDist > edgeR - 0.85 && bot.dashCd <= 0 && this.rng() < prof.saveChance) dash = true;
    } else {
      // 2. Evade nearby boss slams & incoming boss orbs/beams using Solo bot difficulty profile!
      let avoidX = 0;
      let avoidZ = 0;
      for (const s of this.slams) {
        const d = dist2(bot.x, bot.z, s.x, s.z);
        if (d < s.radius + 1.2) {
          avoidX += (bot.x - s.x) / Math.max(0.1, d);
          avoidZ += (bot.z - s.z) / Math.max(0.1, d);
          if (s.age > s.telegraphDur - 0.35 && bot.y <= 0.02 && this.rng() < prof.hazardAvoid) jump = true;
        }
      }
      if (prof.dodgesProjectiles) {
        for (const pr of this.projectiles) {
          if (pr.ownerId === bot.id || (pr.teamId >= 0 && pr.teamId === bot.teamId)) continue;
          const d = dist2(bot.x, bot.z, pr.x, pr.z);
          if (d < prof.projLookDist) {
            avoidX += (bot.x - pr.x) / Math.max(0.1, d);
            avoidZ += (bot.z - pr.z) / Math.max(0.1, d);
            if (d < 2.2 && bot.y <= 0.02 && this.rng() < 0.25) jump = true;
          }
        }
      }

      // Personal patrol orbit point around the ring so bots NEVER default to (0, 0) center dogpile!
      const botHash = bot.id.charCodeAt(bot.id.length - 1) + bot.id.charCodeAt(0);
      const patrolAng = (botHash % 12) * (Math.PI / 6) + this.elapsed * 0.28;
      const patrolR = Math.max(4.4, edgeR * 0.58);
      let targetX = Math.cos(patrolAng) * patrolR;
      let targetZ = Math.sin(patrolAng) * patrolR;
      let enemy: ActorInternal | null = null;
      let enemyDist = Infinity;
      for (const other of this.actors) {
        if (other.id === bot.id || other.teamId === bot.teamId || !other.alive || other.falling) continue;
        const d = dist2(bot.x, bot.z, other.x, other.z);
        if (d < enemyDist) {
          enemyDist = d;
          enemy = other;
        }
      }

      if (!bot.weapon && this.pickups.length > 0) {
        let bestP = this.pickups[0];
        let bestD = Infinity;
        for (const p of this.pickups) {
          const d = dist2(bot.x, bot.z, p.x, p.z);
          if (d < bestD && Math.hypot(p.x, p.z) < getOctagonEdgeRadius(p.x, p.z, activeR) - 1.2) {
            bestD = d;
            bestP = p;
          }
        }
        targetX = bestP.x;
        targetZ = bestP.z;
      } else if (enemy && enemyDist < 12.0) {
        targetX = enemy.x;
        targetZ = enemy.z;
        bot.aimX = (enemy.x - bot.x) / Math.max(0.01, enemyDist);
        bot.aimZ = (enemy.z - bot.z) / Math.max(0.01, enemyDist);

        if (bot.weapon && bot.fireCd <= 0 && enemyDist < 10.5 && this.rng() < 0.06 * prof.aggressionBase + 0.04) {
          fire = true;
        }
        if (enemyDist < 4.2 && bot.dashCd <= 0 && this.rng() < prof.dashChanceNormal * 0.12) {
          dash = true;
        }
        if (enemyDist < 5.0 && this.rng() < 0.015 * prof.aggressionBase + 0.008) {
          const readyIdx = bot.skills.findIndex((s) => s.state === 'ready');
          if (readyIdx >= 0 && readyIdx <= 2) {
            skillSlot = readyIdx as 0 | 1 | 2;
          }
        }
      }

      const dT = dist2(bot.x, bot.z, targetX, targetZ);
      if (dT > 2.6) {
        mx = (targetX - bot.x) / dT;
        mz = (targetZ - bot.z) / dT;
      } else if (dT > 0.1) {
        const dirSide = botHash % 2 === 0 ? 1 : -1;
        mx = (-(targetZ - bot.z) / dT) * dirSide;
        mz = ((targetX - bot.x) / dT) * dirSide;
      }

      // Strong separation from other bots (d < 3.6) & strong repulsion from center boss (r < 3.8)
      let sepX = 0;
      let sepZ = 0;
      for (const other of this.actors) {
        if (other.id === bot.id || !other.alive || other.falling) continue;
        const od = dist2(bot.x, bot.z, other.x, other.z);
        if (od > 0.01 && od < 3.6) {
          const push = (3.6 - od) / 3.6;
          sepX += ((bot.x - other.x) / od) * push * 2.8;
          sepZ += ((bot.z - other.z) / od) * push * 2.8;
        }
      }
      if (rDist < 3.8 && rDist > 0.01) {
        const bossPush = (3.8 - rDist) / 3.8;
        sepX += (bot.x / rDist) * bossPush * 3.5;
        sepZ += (bot.z / rDist) * bossPush * 3.5;
      }
      mx += sepX;
      mz += sepZ;

      // Evade sweeping laser beams by jumping!
      for (const bm of this.beams) {
        if (bm.age < bm.warmup - 0.25) continue;
        const bx = Math.cos(bm.angle);
        const bz = Math.sin(bm.angle);
        const proj = bot.x * bx + bot.z * bz;
        if (proj > 1.2 && proj < bm.len) {
          const perp = Math.abs(bot.x * -bz + bot.z * bx);
          if (perp < 1.8 && bot.y <= 0.02 && this.rng() < prof.hazardAvoid) {
            jump = true;
          }
        }
      }

      if (avoidX !== 0 || avoidZ !== 0) {
        const al = Math.hypot(avoidX, avoidZ) || 1;
        mx = mx * 0.35 + (avoidX / al) * prof.hazardAvoid;
        mz = mz * 0.35 + (avoidZ / al) * prof.hazardAvoid;
      }
      const mLen = Math.hypot(mx, mz);
      if (mLen > 1) {
        mx /= mLen;
        mz /= mLen;
      }
      if (this.bossEvent?.kind === 'fire_sweep' && bot.y <= 0.02 && this.rng() < 0.06) {
        jump = true;
      }
    }

    bot.input = {
      type: 'brawl_input',
      moveX: mx,
      moveZ: mz,
      aimX: bot.aimX,
      aimZ: bot.aimZ,
      dash,
      jump,
      fire,
      skillSlot,
      seq: bot.input.seq + 1,
    };
  }

  private updateActor(actor: ActorInternal, dt: number, activeR: number): void {
    // Decrement timers
    actor.dashCd = Math.max(0, actor.dashCd - dt);
    actor.dashTimer = Math.max(0, actor.dashTimer - dt);
    actor.invulnTimer = Math.max(0, actor.invulnTimer - dt);
    actor.stunTimer = Math.max(0, actor.stunTimer - dt);
    actor.anchoredTimer = Math.max(0, actor.anchoredTimer - dt);
    actor.reflectTimer = Math.max(0, actor.reflectTimer - dt);
    actor.frostTimer = Math.max(0, actor.frostTimer - dt);
    actor.meteorTimer = Math.max(0, actor.meteorTimer - dt);
    actor.slateBuffTimer = Math.max(0, actor.slateBuffTimer - dt);
    actor.fireCd = Math.max(0, actor.fireCd - dt);

    if (!actor.alive) {
      if (actor.stocks > 0 && !this.suddenDeathTriggered) {
        actor.respawnTimer -= dt;
        if (actor.respawnTimer <= 0) {
          this.respawnActor(actor);
        }
      }
      return;
    }

    // Update two-stage timed skills
    for (let i = 0; i < actor.skills.length; i++) {
      const slot = actor.skills[i];
      if (slot.state === 'primed') {
        slot.timer -= dt;
        if (slot.timer <= 0) {
          this.executeSkillStage2(actor, slot);
        }
      } else if (slot.state === 'cooldown') {
        slot.timer -= dt;
        if (slot.timer <= 0) {
          slot.state = 'ready';
          slot.timer = 0;
          slot.maxTimer = 0;
        }
      }
    }

    // Meteor surf trail
    if (actor.meteorTimer > 0 && !actor.falling) {
      actor.meteorTrailAcc -= dt;
      if (actor.meteorTrailAcc <= 0) {
        actor.meteorTrailAcc = 0.25;
        this.hazards.push({
          id: this.nextEntityId++,
          kind: 'meteor_ember',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x,
          z: actor.z,
          radius: 1.0,
          age: 0,
          dur: 1.4,
          vx: 0,
          vz: 0,
          exploded: false,
        });
      }
    }

    // Frost skates trail
    if (actor.frostTimer > 0 && !actor.falling && Math.hypot(actor.vx, actor.vz) > 1.5 && this.tick % 4 === 0) {
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'ice_wedge',
        ownerId: actor.id,
        teamId: actor.teamId,
        x: actor.x,
        z: actor.z,
        radius: 1.15,
        age: 0,
        dur: 3.5,
        vx: 0,
        vz: 0,
        exploded: false,
      });
    }

    // Falling off the edge
    if (actor.falling) {
      actor.vy -= BRAWL_GRAVITY * dt;
      actor.y += actor.vy * dt;
      actor.x += actor.vx * dt;
      actor.z += actor.vz * dt;
      if (actor.y < -10.5) {
        this.handleActorDeath(actor);
      }
      return;
    }

    const inp = actor.input;
    const len = Math.hypot(inp.moveX, inp.moveZ);
    const dirX = len > 0.05 ? inp.moveX / len : 0;
    const dirZ = len > 0.05 ? inp.moveZ / len : 0;

    // Speed modifiers
    let spd = BRAWL_BASE_SPEED;
    if (actor.slateBuffTimer > 0) spd *= BRAWL_SLATE_SPEED_MULT;
    if (actor.frostTimer > 0) spd *= 1.25;
    if (actor.meteorTimer > 0) spd *= 1.45;
    if (actor.anchoredTimer > 0) spd *= 0.65;

    // Handle Q-Dash
    if (inp.dash && actor.dashCd <= 0 && actor.stunTimer <= 0) {
      actor.dashCd = BRAWL_DASH_CD;
      actor.dashTimer = BRAWL_DASH_DURATION;
      const dx = dirX !== 0 || dirZ !== 0 ? dirX : actor.aimX;
      const dz = dirX !== 0 || dirZ !== 0 ? dirZ : actor.aimZ;
      actor.vx = dx * BRAWL_DASH_SPEED;
      actor.vz = dz * BRAWL_DASH_SPEED;
      actor.invulnTimer = Math.max(actor.invulnTimer, 0.14);
    }
    inp.dash = false;

    // Handle Skill slot activation (two-stage)
    if (inp.skillSlot !== null) {
      const slot = actor.skills[inp.skillSlot];
      if (slot) {
        this.handleSkillPress(actor, slot);
      }
      inp.skillSlot = null;
    }

    // Handle Space-Jump (also executes any PRIMED two-stage skill early!)
    if (inp.jump) {
      const primedSlot = actor.skills.find((s) => s.state === 'primed');
      if (primedSlot) {
        this.executeSkillStage2(actor, primedSlot);
      } else if (actor.y <= 0.01 || actor.coyoteTimer > 0) {
        actor.vy = BRAWL_JUMP_VELOCITY;
        actor.y = Math.max(actor.y, 0.02);
        actor.coyoteTimer = 0;
      }
      inp.jump = false;
    }

    // Handle E / Left-Click Weapon fire
    if (inp.fire && actor.weapon && actor.fireCd <= 0) {
      this.fireWeapon(actor);
    }
    inp.fire = false;

    // Grounded movement
    if (actor.dashTimer <= 0 && actor.stunTimer <= 0) {
      const onEnemyIce = this.hazards.some(
        (h) =>
          h.kind === 'ice_wedge' &&
          h.ownerId !== actor.id &&
          dist2(actor.x, actor.z, h.x, h.z) < h.radius,
      );
      const accel = onEnemyIce ? 2.4 : 14.0;
      actor.vx += (dirX * spd - actor.vx) * clamp(accel * dt, 0, 1);
      actor.vz += (dirZ * spd - actor.vz) * clamp(accel * dt, 0, 1);
    } else if (actor.stunTimer > 0) {
      actor.vx *= Math.pow(0.2, dt);
      actor.vz *= Math.pow(0.2, dt);
    }

    if (dirX !== 0 || dirZ !== 0) {
      actor.rotY = Math.atan2(dirX, dirZ);
      actor.aimX = dirX;
      actor.aimZ = dirZ;
    }

    actor.x += actor.vx * dt;
    actor.z += actor.vz * dt;

    // Vertical physics
    const overFloor = this.isOverSolidFloor(actor.x, actor.z, activeR);
    if (actor.y > 0 || actor.vy > 0) {
      actor.vy -= BRAWL_GRAVITY * dt;
      actor.y += actor.vy * dt;
      if (actor.y <= 0 && overFloor) {
        actor.y = 0;
        actor.vy = 0;
        actor.coyoteTimer = BRAWL_COYOTE_TIME;
      } else if (actor.y < -0.25 && !overFloor) {
        actor.falling = true;
      }
    } else if (overFloor) {
      actor.y = 0;
      actor.coyoteTimer = BRAWL_COYOTE_TIME;
    } else {
      actor.coyoteTimer -= dt;
      if (actor.coyoteTimer <= 0) {
        actor.falling = true;
        actor.vy = -1.5;
      }
    }
  }

  private isOverSolidFloor(x: number, z: number, activeR: number): boolean {
    if (Math.hypot(x, z) > getOctagonEdgeRadius(x, z, activeR) + 0.12) return false;
    // Tile breaker pits remove floor locally
    for (const h of this.hazards) {
      if (h.kind === 'tile_pit' && dist2(x, z, h.x, h.z) < h.radius) {
        return false;
      }
    }
    return true;
  }

  private handleSkillPress(actor: ActorInternal, slot: SkillSlotInternal): void {
    if (slot.state === 'ready') {
      this.activateSkillStage1(actor, slot);
    } else if (slot.state === 'primed') {
      this.executeSkillStage2(actor, slot);
    }
  }

  private activateSkillStage1(actor: ActorInternal, slot: SkillSlotInternal): void {
    const def = BRAWL_SKILLS[slot.id];
    slot.state = 'primed';
    slot.timer = def.primeWindowSec;
    slot.maxTimer = def.primeWindowSec;
    slot.storedCharge = 0;

    switch (slot.id) {
      case 'hulk_leap':
        actor.vy = 11.2;
        actor.y = Math.max(actor.y, 0.05);
        actor.coyoteTimer = 0;
        break;
      case 'anchor_slam':
        actor.anchoredTimer = def.primeWindowSec;
        break;
      case 'grapple_slingshot':
        // Aim locked on press; stage 2 launches
        break;
      case 'meteor_surf':
        actor.meteorTimer = def.primeWindowSec;
        break;
      case 'kinetic_reflector':
        actor.reflectTimer = def.primeWindowSec;
        break;
      case 'phantom_decoy': {
        const h: HazardInternal = {
          id: this.nextEntityId++,
          kind: 'decoy',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x,
          z: actor.z,
          radius: 0.75,
          age: 0,
          dur: def.primeWindowSec + 0.5,
          vx: 0,
          vz: 0,
          exploded: false,
        };
        this.hazards.push(h);
        slot.decoyHazardId = h.id;
        actor.vx = actor.aimX * 14.5;
        actor.vz = actor.aimZ * 14.5;
        actor.invulnTimer = Math.max(actor.invulnTimer, 0.65);
        break;
      }
    }
  }

  private executeSkillStage2(actor: ActorInternal, slot: SkillSlotInternal): void {
    const def = BRAWL_SKILLS[slot.id];
    slot.state = 'cooldown';
    slot.timer = def.cooldownSec;
    slot.maxTimer = def.cooldownSec;

    switch (slot.id) {
      case 'hulk_leap':
        actor.y = 0;
        actor.vy = 0;
        this.emitRadialBlast(actor, actor.x, actor.z, 3.8, 16.5, 25);
        break;
      case 'anchor_slam':
        actor.anchoredTimer = 0;
        this.emitRadialBlast(actor, actor.x, actor.z, 4.2, 18.0, 28);
        break;
      case 'grapple_slingshot': {
        const target = this.findNearestEnemy(actor);
        let dx = actor.aimX;
        let dz = actor.aimZ;
        if (target) {
          const d = Math.max(0.01, dist2(actor.x, actor.z, target.x, target.z));
          dx = (target.x - actor.x) / d;
          dz = (target.z - actor.z) / d;
        }
        actor.vx = dx * 21.0;
        actor.vz = dz * 21.0;
        actor.vy = 3.5;
        actor.invulnTimer = Math.max(actor.invulnTimer, 0.25);
        break;
      }
      case 'meteor_surf':
        actor.meteorTimer = 0;
        this.emitRadialBlast(actor, actor.x, actor.z, 3.5, 15.5, 22);
        break;
      case 'kinetic_reflector': {
        actor.reflectTimer = 0;
        const boost = Math.min(10, slot.storedCharge * 3.0);
        this.emitRadialBlast(actor, actor.x, actor.z, 3.8, 14.0 + boost, 20 + slot.storedCharge * 5);
        slot.storedCharge = 0;
        break;
      }
      case 'phantom_decoy': {
        if (slot.decoyHazardId !== null) {
          const idx = this.hazards.findIndex((h) => h.id === slot.decoyHazardId);
          if (idx >= 0) {
            const decoy = this.hazards.splice(idx, 1)[0];
            this.emitRadialBlast(actor, decoy.x, decoy.z, 3.6, 17.0, 26);
          }
          slot.decoyHazardId = null;
        }
        break;
      }
    }
  }

  private fireWeapon(actor: ActorInternal): void {
    const wid = actor.weapon;
    if (!wid) return;
    const def = BRAWL_WEAPONS[wid];
    actor.fireCd = wid === 'knockback_pistol' ? 0.24 : 0.4;
    actor.weaponAmmo = Math.max(0, actor.weaponAmmo - 1);

    const dx = actor.aimX || Math.sin(actor.rotY);
    const dz = actor.aimZ || Math.cos(actor.rotY);

    switch (wid) {
      case 'rocket_launcher':
        this.projectiles.push({
          id: this.nextEntityId++,
          kind: 'rocket',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x + dx * 0.7,
          y: 0.65,
          z: actor.z + dz * 0.7,
          vx: dx * 15.5,
          vz: dz * 15.5,
          radius: 0.55,
          color: def.color,
          age: 0,
          maxAge: 2.6,
        });
        break;
      case 'knockback_pistol':
        this.projectiles.push({
          id: this.nextEntityId++,
          kind: 'pistol',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x + dx * 0.6,
          y: 0.65,
          z: actor.z + dz * 0.6,
          vx: dx * 22.0,
          vz: dz * 22.0,
          radius: 0.35,
          color: def.color,
          age: 0,
          maxAge: 1.4,
        });
        break;
      case 'tile_breaker':
        this.hazards.push({
          id: this.nextEntityId++,
          kind: 'tile_pit',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x + dx * 3.0,
          z: actor.z + dz * 3.0,
          radius: 1.55,
          age: 0,
          dur: def.durationSec,
          vx: 0,
          vz: 0,
          exploded: false,
        });
        break;
      case 'bumper_drone':
        this.hazards.push({
          id: this.nextEntityId++,
          kind: 'bumper_drone',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x + dx * 1.1,
          z: actor.z + dz * 1.1,
          radius: 0.65,
          age: 0,
          dur: def.durationSec,
          vx: dx * 6.0,
          vz: dz * 6.0,
          exploded: false,
        });
        break;
      case 'lasso_swap':
        this.projectiles.push({
          id: this.nextEntityId++,
          kind: 'lasso',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x + dx * 0.7,
          y: 0.65,
          z: actor.z + dz * 0.7,
          vx: dx * 19.5,
          vz: dz * 19.5,
          radius: 0.55,
          color: def.color,
          age: 0,
          maxAge: 1.5,
        });
        break;
      case 'gravity_well':
        this.hazards.push({
          id: this.nextEntityId++,
          kind: 'gravity_well',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x + dx * 3.4,
          z: actor.z + dz * 3.4,
          radius: 4.0,
          age: 0,
          dur: def.durationSec,
          vx: 0,
          vz: 0,
          exploded: false,
        });
        break;
      case 'pinball_pad':
        this.hazards.push({
          id: this.nextEntityId++,
          kind: 'pinball_pad',
          ownerId: actor.id,
          teamId: actor.teamId,
          x: actor.x + dx * 1.5,
          z: actor.z + dz * 1.5,
          radius: 1.15,
          age: 0,
          dur: def.durationSec,
          vx: 0,
          vz: 0,
          exploded: false,
        });
        break;
      case 'frost_skates':
        actor.frostTimer = def.durationSec;
        break;
    }

    if (actor.weaponAmmo <= 0) {
      actor.weapon = null;
      actor.weaponAmmo = 0;
    }
  }

  private emitRadialBlast(
    owner: ActorInternal | null,
    x: number,
    z: number,
    radius: number,
    force: number,
    damage: number,
  ): void {
    this.hazards.push({
      id: this.nextEntityId++,
      kind: 'shockwave',
      ownerId: owner?.id ?? '__boss__',
      teamId: owner?.teamId ?? -1,
      x,
      z,
      radius,
      age: 0,
      dur: 0.35,
      vx: 0,
      vz: 0,
      exploded: true,
    });
    for (const target of this.actors) {
      if (!target.alive || target.falling) continue;
      if (owner && (target.id === owner.id || target.teamId === owner.teamId)) continue;
      const d = dist2(x, z, target.x, target.z);
      if (d <= radius) {
        const nx = d > 0.01 ? (target.x - x) / d : 1;
        const nz = d > 0.01 ? (target.z - z) / d : 0;
        this.applyKnockback(owner, target, nx, nz, force, damage);
      }
    }
  }

  private applyKnockback(
    attacker: ActorInternal | null,
    target: ActorInternal,
    nx: number,
    nz: number,
    force: number,
    damage: number,
  ): void {
    if (target.invulnTimer > 0) return;

    // Kinetic reflector absorbs force
    if (target.reflectTimer > 0) {
      const refSlot = target.skills.find((s) => s.id === 'kinetic_reflector' && s.state === 'primed');
      if (refSlot) refSlot.storedCharge += 1;
      return;
    }

    // Anchor slam grants knockback immunity
    const kbMult =
      target.anchoredTimer > 0
        ? 0
        : attacker && attacker.slateBuffTimer > 0
          ? BRAWL_SLATE_KNOCKBACK_MULT
          : 1.0;

    target.vx += nx * force * kbMult;
    target.vz += nz * force * kbMult;
    if (kbMult > 0) {
      target.vy = Math.max(target.vy, 3.0);
      target.stunTimer = Math.max(target.stunTimer, 0.2);
    }

    if (attacker) {
      attacker.damageDealt += damage;
      attacker.score += Math.round(damage);
      target.lastHitterId = attacker.id;
      target.lastHitAt = this.elapsed;
    }
  }

  private resolveActorCollisions(): void {
    const minDist = BRAWL_PLAYER_RADIUS * 2;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.alive || a.falling) continue;
      for (let j = i + 1; j < this.actors.length; j++) {
        const b = this.actors[j];
        if (!b.alive || b.falling) continue;
        if (Math.abs(a.y - b.y) > 1.1) continue;
        const d = dist2(a.x, a.z, b.x, b.z);
        if (d > 0.001 && d < minDist) {
          const nx = (b.x - a.x) / d;
          const nz = (b.z - a.z) / d;
          const overlap = (minDist - d) * 0.5;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;

          if (a.teamId !== b.teamId) {
            if (a.dashTimer > 0 && b.dashTimer <= 0) {
              this.applyKnockback(a, b, nx, nz, 13.5, 18);
            } else if (b.dashTimer > 0 && a.dashTimer <= 0) {
              this.applyKnockback(b, a, -nx, -nz, 13.5, 18);
            }
          }
        }
      }
    }
  }

  private updatePickups(): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      for (const a of this.actors) {
        if (!a.alive || a.falling || a.weapon) continue;
        if (dist2(a.x, a.z, p.x, p.z) < 1.15 && a.y < 1.2) {
          a.weapon = p.weapon;
          a.weaponAmmo = BRAWL_WEAPONS[p.weapon].ammo;
          this.pickups.splice(i, 1);
          break;
        }
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (p.age >= p.maxAge || Math.hypot(p.x, p.z) > BRAWL_BASE_OUTER_R + 4) {
        if (p.kind === 'rocket') {
          const owner = this.actors.find((a) => a.id === p.ownerId) ?? null;
          this.emitRadialBlast(owner, p.x, p.z, 3.0, 16.0, 30);
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      const owner = this.actors.find((a) => a.id === p.ownerId) ?? null;
      let hit = false;
      for (const target of this.actors) {
        if (!target.alive || target.falling) continue;
        if (target.id === p.ownerId || (p.teamId >= 0 && target.teamId === p.teamId)) continue;
        // Fire waves and boss bullet streams can be jumped over!
        if ((p.kind === 'fire_wave' || p.kind === 'boss_orb') && (target.y >= BRAWL_JUMP_CLEAR_Y || target.dashTimer > 0)) continue;
        if (dist2(p.x, p.z, target.x, target.z) < p.radius + BRAWL_PLAYER_RADIUS) {
          const spd = Math.max(0.01, Math.hypot(p.vx, p.vz));
          const nx = p.vx / spd;
          const nz = p.vz / spd;
          if (p.kind === 'rocket') {
            this.emitRadialBlast(owner, p.x, p.z, 3.3, 17.5, 35);
          } else if (p.kind === 'pistol') {
            this.applyKnockback(owner, target, nx, nz, 12.0, 14);
          } else if (p.kind === 'lasso' && owner && owner.alive && !owner.falling) {
            // Exact position swap!
            const ox = owner.x;
            const oz = owner.z;
            owner.x = target.x;
            owner.z = target.z;
            target.x = ox;
            target.z = oz;
            owner.score += 40;
          } else if (p.kind === 'fire_wave' || p.kind === 'boss_orb') {
            this.applyKnockback(null, target, nx, nz, p.kind === 'boss_orb' ? 10.5 : 13.0, 12);
          }
          hit = true;
          break;
        }
      }
      if (hit) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateHazards(dt: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.age += dt;
      const owner = this.actors.find((a) => a.id === h.ownerId) ?? null;

      if (h.kind === 'bumper_drone') {
        const target = owner ? this.findNearestEnemyFrom(owner.teamId, h.x, h.z) : null;
        if (target) {
          const d = Math.max(0.01, dist2(h.x, h.z, target.x, target.z));
          h.vx += (((target.x - h.x) / d) * 8.2 - h.vx) * clamp(dt * 4, 0, 1);
          h.vz += (((target.z - h.z) / d) * 8.2 - h.vz) * clamp(dt * 4, 0, 1);
          if (d < h.radius + BRAWL_PLAYER_RADIUS) {
            const nx = (target.x - h.x) / d;
            const nz = (target.z - h.z) / d;
            this.applyKnockback(owner, target, nx, nz, 13.0, 15);
            h.vx = -nx * 5.0;
            h.vz = -nz * 5.0;
          }
        }
        h.x += h.vx * dt;
        h.z += h.vz * dt;
      } else if (h.kind === 'gravity_well') {
        for (const t of this.actors) {
          if (!t.alive || t.falling) continue;
          if (owner && (t.id === owner.id || t.teamId === owner.teamId)) continue;
          const d = dist2(h.x, h.z, t.x, t.z);
          if (d > 0.25 && d < h.radius) {
            t.vx += ((h.x - t.x) / d) * 14.0 * dt;
            t.vz += ((h.z - t.z) / d) * 14.0 * dt;
          }
        }
        if (h.age >= h.dur && !h.exploded) {
          h.exploded = true;
          this.emitRadialBlast(owner, h.x, h.z, h.radius + 0.5, 19.0, 30);
        }
      } else if (h.kind === 'pinball_pad') {
        for (const t of this.actors) {
          if (!t.alive || t.falling || t.y > 0.9) continue;
          if (owner && t.id === owner.id && h.age < 0.7) continue;
          if (dist2(h.x, h.z, t.x, t.z) < h.radius) {
            const d = Math.max(0.01, Math.hypot(t.x, t.z));
            this.applyKnockback(owner, t, t.x / d, t.z / d, 21.0, 10);
            t.vy = 6.5;
          }
        }
      } else if (h.kind === 'mega_graze_core') {
        for (const t of this.actors) {
          if (!t.alive || t.falling) continue;
          if (dist2(h.x, h.z, t.x, t.z) < h.radius + BRAWL_PLAYER_RADIUS) {
            t.slateBuffTimer = BRAWL_SLATE_BUFF_DURATION;
            t.score += 100;
            h.age = h.dur;
            break;
          }
        }
      } else if (h.kind === 'meteor_ember' && h.age >= h.dur - 0.12 && !h.exploded) {
        h.exploded = true;
        this.emitRadialBlast(owner, h.x, h.z, h.radius, 11.0, 14);
      }

      if (h.age >= h.dur) {
        this.hazards.splice(i, 1);
      }
    }
  }

  private findNearestEnemy(actor: ActorInternal): ActorInternal | null {
    return this.findNearestEnemyFrom(actor.teamId, actor.x, actor.z);
  }

  private findNearestEnemyFrom(teamId: number, x: number, z: number): ActorInternal | null {
    let best: ActorInternal | null = null;
    let bestD = Infinity;
    for (const a of this.actors) {
      if (a.teamId === teamId || !a.alive || a.falling) continue;
      const d = dist2(x, z, a.x, a.z);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  private handleActorDeath(actor: ActorInternal): void {
    actor.alive = false;
    actor.falling = false;
    actor.deaths++;
    actor.stocks = Math.max(0, actor.stocks - 1);
    actor.respawnTimer = BRAWL_RESPAWN_DELAY;
    actor.weapon = null;
    actor.weaponAmmo = 0;

    if (actor.lastHitterId && this.elapsed - actor.lastHitAt <= 7.0) {
      const killer = this.actors.find((a) => a.id === actor.lastHitterId);
      if (killer && killer.teamId !== actor.teamId) {
        killer.ko++;
        killer.score += 150;
      }
    }
    actor.lastHitterId = null;
  }

  private respawnActor(actor: ActorInternal): void {
    const activeR = Math.max(2.0, this.getActiveRingRadius() - 2.0);
    const ang = this.rng() * Math.PI * 2;
    actor.x = Math.cos(ang) * Math.min(3.0, activeR);
    actor.z = Math.sin(ang) * Math.min(3.0, activeR);
    actor.y = 4.0;
    actor.vx = 0;
    actor.vy = 0;
    actor.vz = 0;
    actor.alive = true;
    actor.falling = false;
    actor.invulnTimer = BRAWL_RESPAWN_INVULN;
    actor.coyoteTimer = BRAWL_COYOTE_TIME;
  }

  private checkMatchEnd(): void {
    const aliveTeams = new Set<number>();
    for (const a of this.actors) {
      if (a.alive || (a.stocks > 0 && !this.suddenDeathTriggered)) {
        aliveTeams.add(a.teamId);
      }
    }

    if (aliveTeams.size <= 1 || this.elapsed >= BRAWL_DURATION) {
      this.ended = true;
      if (aliveTeams.size === 1) {
        this.winnerTeamId = Array.from(aliveTeams)[0];
      } else {
        // Tie-break by highest team total score
        const teamScores = new Map<number, number>();
        for (const a of this.actors) {
          teamScores.set(a.teamId, (teamScores.get(a.teamId) ?? 0) + a.score + a.stocks * 120);
        }
        let bestTeam = 0;
        let bestScore = -1;
        for (const [t, s] of teamScores.entries()) {
          if (s > bestScore) {
            bestScore = s;
            bestTeam = t;
          }
        }
        this.winnerTeamId = bestTeam;
      }

      const sorted = [...this.actors].sort((a, b) => {
        const aWin = a.teamId === this.winnerTeamId ? 1 : 0;
        const bWin = b.teamId === this.winnerTeamId ? 1 : 0;
        if (aWin !== bWin) return bWin - aWin;
        if (a.stocks !== b.stocks) return b.stocks - a.stocks;
        return b.score - a.score;
      });

      this.results = sorted.map((a, idx) => ({
        id: a.id,
        name: a.name,
        isBot: a.isBot,
        teamId: a.teamId,
        color: a.color,
        stocksLeft: a.stocks,
        ko: a.ko,
        deaths: a.deaths,
        score: a.score,
        placement: idx + 1,
        skillPointsEarned: a.teamId === this.winnerTeamId ? 2 : 1,
      }));
    }
  }

  getSnapshot(): BrawlSnapshot {
    let nextRingLabel: string | null = null;
    let nextRingInSec: number | null = null;
    for (const step of BRAWL_RING_SCHEDULE) {
      if (this.elapsed < step.dropAt) {
        nextRingLabel = step.label;
        nextRingInSec = Math.max(0, Math.ceil(step.dropAt - this.elapsed));
        break;
      }
    }

    const actors: BrawlActorSnapshot[] = this.actors.map((a) => ({
      id: a.id,
      name: a.name,
      isBot: a.isBot,
      teamId: a.teamId,
      color: a.color,
      x: Number(a.x.toFixed(2)),
      y: Number(a.y.toFixed(2)),
      z: Number(a.z.toFixed(2)),
      vx: Number(a.vx.toFixed(2)),
      vy: Number(a.vy.toFixed(2)),
      vz: Number(a.vz.toFixed(2)),
      rotY: Number(a.rotY.toFixed(2)),
      stocks: a.stocks,
      alive: a.alive,
      respawnTimer: Number(Math.max(0, a.respawnTimer).toFixed(1)),
      falling: a.falling,
      dashing: a.dashTimer > 0,
      jumping: a.y > 0.08,
      invuln: a.invulnTimer > 0,
      anchored: a.anchoredTimer > 0,
      reflecting: a.reflectTimer > 0,
      frostTimer: Number(a.frostTimer.toFixed(1)),
      meteorTimer: Number(a.meteorTimer.toFixed(1)),
      slateBuffTimer: Number(a.slateBuffTimer.toFixed(1)),
      weapon: a.weapon,
      weaponAmmo: a.weaponAmmo,
      skills: a.skills.map(
        (s): BrawlSkillHudState => ({
          id: s.id,
          state: s.state,
          remainingSec: Number(Math.max(0, s.timer).toFixed(1)),
          maxSec: Number(s.maxTimer.toFixed(1)),
        }),
      ),
      ko: a.ko,
      deaths: a.deaths,
      damageDealt: Math.round(a.damageDealt),
      score: a.score,
    }));

    return {
      matchId: this.matchId,
      mode: this.mode,
      theme: this.theme,
      tick: this.tick,
      elapsed: Number(this.elapsed.toFixed(2)),
      duration: BRAWL_DURATION,
      introTimer: Number(this.introTimer.toFixed(2)),
      suddenDeath: this.suddenDeathTriggered,
      activeRingRadius: this.getActiveRingRadius(),
      nextRingLabel,
      nextRingInSec,
      rings: this.rings.map((r) => ({ ...r, y: Number(r.y.toFixed(2)) })),
      actors,
      pickups: this.pickups.map((p) => ({ ...p })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        kind: p.kind,
        ownerId: p.ownerId,
        teamId: p.teamId,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        vx: Number(p.vx.toFixed(2)),
        vz: Number(p.vz.toFixed(2)),
        radius: p.radius,
        color: p.color,
      })),
      hazards: this.hazards.map((h) => ({
        id: h.id,
        kind: h.kind,
        ownerId: h.ownerId,
        teamId: h.teamId,
        x: Number(h.x.toFixed(2)),
        z: Number(h.z.toFixed(2)),
        radius: h.radius,
        age: Number(h.age.toFixed(2)),
        dur: h.dur,
      })),
      beams: this.beams.map((b) => ({
        id: b.id,
        angle: Number(b.angle.toFixed(3)),
        len: Number(b.len.toFixed(2)),
        age: Number(b.age.toFixed(2)),
        warmup: b.warmup,
      })),
      slams: this.slams.map((s) => ({
        id: s.id,
        x: Number(s.x.toFixed(2)),
        z: Number(s.z.toFixed(2)),
        radius: s.radius,
        age: Number(s.age.toFixed(2)),
        telegraphDur: s.telegraphDur,
        impacted: s.impacted,
      })),
      snipers: this.snipers.map((sn) => ({
        id: sn.id,
        angle: Number(sn.angle.toFixed(3)),
        len: Number(sn.len.toFixed(2)),
        age: Number(sn.age.toFixed(2)),
        telegraphDur: sn.telegraphDur,
        fired: sn.fired,
      })),
      bossEvent: this.bossEvent ? { ...this.bossEvent } : null,
      winnerTeamId: this.winnerTeamId,
    };
  }
}
