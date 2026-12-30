import * as THREE from 'three';
import {
  applyMasteryFinish,
  buildBountyRing,
  buildBrawlProjectileModel,
  buildBrawlWeaponModel,
  buildFloorPickupModel,
  buildVoxelCrown,
  createAnchorWeightsVisual,
  createChronoAnchorVisual,
  createOverclockRigVisual,
  createTectonicWallVisual,
  createVortexOrbVisual,
  createBumperDroneVisual,
  createFrostSkatesVisual,
  createGrappleVisuals,
  createMeteorBoardVisual,
  createReflectorPlatesVisual,
  createStylizedVfx
} from './vfx.js';

export function bootGame(hooks = {}) {
    // =========================================================================
    // 1. DATE-DRIVEN DAILY SEED, MUTATORS & PROGRESSIVE PACING
    // =========================================================================
    const LAUNCH_DAY_INDEX = Math.floor(Date.UTC(2026, 11, 7) / 86400000);
    let TODAY_UTC_INDEX = Math.floor(Date.now() / 86400000);
    let DAILY_NUM = Math.max(1, TODAY_UTC_INDEX - LAUNCH_DAY_INDEX);
    let DAILY_SEED = ((TODAY_UTC_INDEX * 2654435761) >>> 0) || 42;
    const THEME_KEYS = ['slate', 'forest', 'sunset', 'office', 'city'];
    let DAILY_THEME_KEY = THEME_KEYS[DAILY_NUM % THEME_KEYS.length];
    let serverUsername = null;
    let isGuestUser = true;
    let userPickedTheme = false;
    let activeRunSession = null;
    let lastRunMeta = null;
    let coopSession = null;
    let brawlSession = null;
    const COOP_COLORS = [0x38BDF8, 0xF97316, 0xF472B6, 0xFBBF24, 0xA78BFA, 0xE879F9, 0x2DD4BF, 0xF87171, 0x818CF8, 0xFACC15];

    const RUN_DURATION = 45.0;
    const BRAWL_RUN_DURATION = 135.0; // 2m 15s -> very slow shrink begins
    const BRAWL_SHRINK_START = 135.0;
    const BRAWL_SHRINK_RATE = 0.14;
    let progressionCtx = {
      worldDropId: null,
      equippedCrown: null,
      equippedTrail: null,
      equippedStamp: null,
      activeTrialCosmeticId: null,
      isDailyWinner: false,
      winStreak: 0,
      mastery: {},
      prestige: 0,
      skillLevels: {},
      weaponGrades: {},
      combatModifiers: {}
    };
    function getCM() {
      return progressionCtx.combatModifiers || {};
    }
    function getSkillSpecScaled(skillId) {
      const base = BRAWL_SKILL_SPECS[skillId] || { primeSec: 2.5, cdSec: 10.0, color: 0xFACC15 };
      const lvl = Math.max(1, Math.min(10, (progressionCtx.skillLevels && progressionCtx.skillLevels[skillId]) || 1));
      const cdMult = Math.max(0.82, 1 - (lvl - 1) * 0.02) * (getCM().skillCdMult || 1.0);
      const powerMult = 1 + (lvl - 1) * 0.03;
      return {
        primeSec: base.primeSec,
        cdSec: Number((base.cdSec * cdMult).toFixed(2)),
        color: base.color,
        powerMult
      };
    }
    function getWeaponGrade(wId) {
      return Math.max(1, Math.min(5, (progressionCtx.weaponGrades && progressionCtx.weaponGrades[wId]) || 1));
    }
    function trimSkillCooldowns(sec) {
      if (!brawlSession || !Array.isArray(brawlSession.skills)) return;
      brawlSession.skills.forEach((s) => {
        if (s.state === 'cooldown') {
          s.timer = Math.max(0, s.timer - sec);
          if (s.timer <= 0) { s.state = 'ready'; s.timer = 0; }
        }
      });
      emitBrawlLoadoutHud();
    }
    let localCrownMesh = null;
    let localCrownVariant = null;
    let localTrailTick = 0;
    let bountyRingMesh = null;
    let bountyTargetKey = null;
    function getBrawlShrinkStart() {
      return progressionCtx.worldDropId === 'fast_shrink' ? 95.0 : BRAWL_SHRINK_START;
    }
    function resolveCosmeticId(category) {
      const trial = progressionCtx.activeTrialCosmeticId;
      if (trial && trial.startsWith(category + '_')) return trial;
      if (category === 'crown') return progressionCtx.equippedCrown;
      if (category === 'trail') return progressionCtx.equippedTrail;
      if (category === 'stamp') return progressionCtx.equippedStamp;
      return null;
    }
    function getTrailColorHex(trailId) {
      if (trailId === 'trail_cyan') return 0x38BDF8;
      if (trailId === 'trail_coral') return 0xFB7185;
      if (trailId === 'trail_mint') return 0x4ADE80;
      return 0xFBBF24;
    }
    function getStampColorHex(stampId) {
      if (stampId === 'stamp_cyan') return 0x38BDF8;
      if (stampId === 'stamp_gold') return 0xFACC15;
      if (stampId === 'stamp_violet') return 0xC084FC;
      return 0xF97316;
    }
    function syncLocalCrownVisual() {
      if (typeof playerMesh === 'undefined' || !playerMesh) return;
      const inBrawl = Boolean(coopSession && coopSession.isBrawl);
      const activeCrown = resolveCosmeticId('crown');
      const wantsCrown = inBrawl && Boolean(activeCrown || progressionCtx.isDailyWinner || (progressionCtx.winStreak || 0) >= 3);
      const variant = activeCrown || ((progressionCtx.winStreak || 0) >= 3 ? 'crown_neon' : 'crown_gold');
      if (!wantsCrown) {
        if (localCrownMesh) {
          playerMesh.remove(localCrownMesh);
          vfx.disposeObject(localCrownMesh);
          localCrownMesh = null;
          localCrownVariant = null;
        }
        return;
      }
      if (!localCrownMesh || localCrownVariant !== variant) {
        if (localCrownMesh) {
          playerMesh.remove(localCrownMesh);
          vfx.disposeObject(localCrownMesh);
        }
        localCrownMesh = buildVoxelCrown(THREE, variant);
        localCrownMesh.position.set(0, 4.28, 0);
        localCrownMesh.scale.setScalar(1.05);
        playerMesh.add(localCrownMesh);
        localCrownVariant = variant;
      }
      localCrownMesh.visible = povMode !== 'first' && !isLocalDecoyCloaked();
    }
    function isLocalDecoyCloaked() {
      return Boolean(
        typeof coopSession !== 'undefined' &&
        coopSession &&
        coopSession.isBrawl &&
        typeof brawlSession !== 'undefined' &&
        brawlSession &&
        Array.isArray(brawlSession.gadgets) &&
        brawlSession.gadgets.some((g) => g.kind === 'decoy' && g.ownerTeam === coopSession.localTeamId)
      );
    }
    function getTectonicWallBlock(fromX, fromZ, toX, toZ) {
      if (
        !(
          typeof coopSession !== 'undefined' &&
          coopSession &&
          coopSession.isBrawl &&
          typeof brawlSession !== 'undefined' &&
          brawlSession &&
          Array.isArray(brawlSession.gadgets)
        )
      ) {
        return null;
      }
      let best = null;
      for (let gi = 0; gi < brawlSession.gadgets.length; gi++) {
        const g = brawlSession.gadgets[gi];
        if (!g || g.kind !== 'tectonic_wall') continue;
        const c = Math.cos(g.rotY || 0);
        const s = Math.sin(g.rotY || 0);
        const ax = fromX - g.x, az = fromZ - g.z;
        const bx = toX - g.x, bz = toZ - g.z;
        const x0 = ax * c - az * s;
        const z0 = ax * s + az * c;
        const x1 = bx * c - bz * s;
        const z1 = bx * s + bz * c;
        const dx = x1 - x0;
        const dz = z1 - z0;
        const hw = (g.halfW || 2.85) + 0.35;
        const hd = (g.halfD || 0.85) + 0.25;
        let t0 = 0;
        let t1 = 1;
        const clip = (p, q) => {
          if (Math.abs(p) < 1e-6) return q >= 0;
          const r = q / p;
          if (p < 0) {
            if (r > t1) return false;
            if (r > t0) t0 = r;
          } else {
            if (r < t0) return false;
            if (r < t1) t1 = r;
          }
          return true;
        };
        if (
          clip(-dx, x0 + hw) &&
          clip(dx, hw - x0) &&
          clip(-dz, z0 + hd) &&
          clip(dz, hd - z0) &&
          t0 >= 0 && t0 <= 1
        ) {
          if (!best || t0 < best.hitT) {
            best = {
              wall: g,
              hitT: t0,
              hitX: fromX + (toX - fromX) * t0,
              hitZ: fromZ + (toZ - fromZ) * t0
            };
          }
        }
      }
      return best;
    }
    function resolveBossPedestalCollision(entity, radius) {
      if (!entity) return false;
      const activeR = getActiveArenaRadius();
      const basePed = currentThemeKey === 'slate' ? (SLATE_DAIS_RIM_R + 0.12) : 1.45;
      const pedR = basePed + radius;
      if (activeR <= pedR + 0.9) return false;
      const d = Math.hypot(entity.x, entity.z);
      if (d < pedR) {
        const nx = d > 1e-4 ? entity.x / d : 0;
        const nz = d > 1e-4 ? entity.z / d : 1;
        entity.x = nx * pedR;
        entity.z = nz * pedR;
        const vr = (entity.vx || 0) * nx + (entity.vz || 0) * nz;
        if (vr < 0) {
          entity.vx -= vr * nx;
          entity.vz -= vr * nz;
        }
        return true;
      }
      return false;
    }
    function resolveTectonicWallCollision(entity, radius, entityY = 0, prevX = null, prevZ = null) {
      if (
        !entity ||
        entityY >= 3.05 ||
        !(
          typeof coopSession !== 'undefined' &&
          coopSession &&
          coopSession.isBrawl &&
          typeof brawlSession !== 'undefined' &&
          brawlSession &&
          Array.isArray(brawlSession.gadgets)
        )
      ) {
        return false;
      }
      let hitAny = false;
      for (let gi = 0; gi < brawlSession.gadgets.length; gi++) {
        const g = brawlSession.gadgets[gi];
        if (!g || g.kind !== 'tectonic_wall' || (g.riseAge || 0) < 0.04) continue;
        const c = Math.cos(g.rotY || 0);
        const s = Math.sin(g.rotY || 0);
        const hw = (g.halfW || 2.85) + radius;
        const hd = (g.halfD || 0.85) + radius;
        const rx = entity.x - g.x;
        const rz = entity.z - g.z;
        let lx = rx * c - rz * s;
        let lz = rx * s + rz * c;

        // Anti-tunneling check if entity moved fast across the wall between prev and current positions
        if (prevX !== null && prevZ !== null && !(Math.abs(lx) < hw && Math.abs(lz) < hd)) {
          const prx = prevX - g.x;
          const prz = prevZ - g.z;
          const plx = prx * c - prz * s;
          const plz = prx * s + prz * c;
          const dmx = lx - plx;
          const dmy = lz - plz;
          let t0 = 0;
          let t1 = 1;
          const clipSeg = (p, q) => {
            if (Math.abs(p) < 1e-6) return q >= 0;
            const r = q / p;
            if (p < 0) {
              if (r > t1) return false;
              if (r > t0) t0 = r;
            } else {
              if (r < t0) return false;
              if (r < t1) t1 = r;
            }
            return true;
          };
          if (
            clipSeg(-dmx, plx + hw) &&
            clipSeg(dmx, hw - plx) &&
            clipSeg(-dmy, plz + hd) &&
            clipSeg(dmy, hd - plz) &&
            t0 > 0 && t0 <= 1
          ) {
            const hx = plx + dmx * t0;
            const hz = plz + dmy * t0;
            const penX = hw - Math.abs(hx);
            const penZ = hd - Math.abs(hz);
            let nlx = 0;
            let nlz = 0;
            if (penX < penZ) {
              nlx = plx >= 0 ? 1 : -1;
              lx = nlx * (hw + 0.002);
              lz = hz;
            } else {
              nlz = plz >= 0 ? 1 : -1;
              lx = hx;
              lz = nlz * (hd + 0.002);
            }
            entity.x = g.x + lx * c + lz * s;
            entity.z = g.z - lx * s + lz * c;
            const nwx = nlx * c + nlz * s;
            const nwz = -nlx * s + nlz * c;
            const vn = (entity.vx || 0) * nwx + (entity.vz || 0) * nwz;
            if (vn < 0) {
              entity.vx = (entity.vx || 0) - vn * nwx;
              entity.vz = (entity.vz || 0) - vn * nwz;
            }
            hitAny = true;
            continue;
          }
        }

        if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
          const penX = hw - Math.abs(lx);
          const penZ = hd - Math.abs(lz);
          let nlx = 0;
          let nlz = 0;
          if (penX < penZ) {
            nlx = lx >= 0 ? 1 : -1;
            lx = nlx * (hw + 0.002);
          } else {
            nlz = lz >= 0 ? 1 : -1;
            lz = nlz * (hd + 0.002);
          }
          entity.x = g.x + lx * c + lz * s;
          entity.z = g.z - lx * s + lz * c;
          const nwx = nlx * c + nlz * s;
          const nwz = -nlx * s + nlz * c;
          const vn = (entity.vx || 0) * nwx + (entity.vz || 0) * nwz;
          if (vn < 0) {
            entity.vx = (entity.vx || 0) - vn * nwx;
            entity.vz = (entity.vz || 0) - vn * nwz;
          }
          hitAny = true;
        }
      }
      return hitAny;
    }
    function flashTectonicWallBlock(wallHit, hazardObj = null, showLabel = true) {
      if (!wallHit || !wallHit.wall) return;
      wallHit.wall.flashTimer = 0.26;
      vfx.spawnSparks(wallHit.hitX, 1.1, wallHit.hitZ, 0xFDE047, 8, 4.2, 5.8, { themed: false });
      if (showLabel && (!hazardObj || !hazardObj._wallBlockedAt || elapsed - hazardObj._wallBlockedAt > 0.55)) {
        if (hazardObj) hazardObj._wallBlockedAt = elapsed;
        spawnFloatPopup(wallHit.hitX, wallHit.hitZ, 'BLOCKED!', 'graze');
        sound.playWallBlock();
      }
    }
    function setProgressionContext(ctx) {
      if (!ctx || typeof ctx !== 'object') return;
      progressionCtx = { ...progressionCtx, ...ctx };
      syncLocalCrownVisual();
    }
    function getActiveRunDuration() {
      return (typeof coopSession !== 'undefined' && coopSession && coopSession.isBrawl)
        ? BRAWL_RUN_DURATION
        : RUN_DURATION;
    }
    function formatBrawlClock(sec) {
      const s = Math.max(0, Math.ceil(sec));
      const m = Math.floor(s / 60);
      return `${m}:${String(s % 60).padStart(2, '0')}`;
    }
    const BASE_DASH_CD = 1.55;
    function getDashCooldownMax() {
      const cm = getCM();
      const base = (coopSession && coopSession.isBrawl) ? BASE_DASH_CD * (cm.dashCdMult || 1.0) : BASE_DASH_CD;
      return Number(Math.max(0.95, base).toFixed(2));
    }
    const DASH_DURATION = 0.22;
    const PLAYER_RADIUS = 0.48;
    const BOT_RADIUS = 0.48;
    const GRAZE_EXTRA = 0.88;

    function createPRNG(seed) {
      let s = seed >>> 0;
      return function () {
        s += 0x6D2B79F5;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    const GAME_LEVEL_KEY = 'dodge_diff_game_level_v1';
    const GAME_LEVEL_PROFILES = {
      easy: {
        label: 'Easy',
        maxBeams: 1,
        beamTimes: [3.0, 19.0],
        beamSpeedMult: 0.72,
        paceMult: 0.82,
        fallAccel: 22,
        ringSchedule: {
          3: { loadAt: 16.5, loadDur: 3.5, waitDur: 2.5, dropAt: 22.5 },
          2: { loadAt: 29.0, loadDur: 3.2, waitDur: 2.5, dropAt: 34.7 },
          1: { loadAt: 999,  loadDur: 2.5, waitDur: 2.0, dropAt: 999 }
        },
        slamIntervalMult: 1.40,
        slamSizeMult: 0.90,
        sniperIntervalMult: 1.45,
        sniperFork: false,
        sniperForkEvery: 99,
        telMult: 1.22,
        burstIntervalMult: 1.38,
        burstCountDelta: -2,
        burstSpeedMult: 0.80,
        doubleSlamInLatePhase: false,
        firstSlam: 2.6,
        firstSniper: 6.8,
        firstBurst: 4.9
      },
      medium: {
        label: 'Medium',
        maxBeams: 2,
        beamTimes: [2.0, 13.5, 25.0],
        beamSpeedMult: 0.96,
        paceMult: 1.00,
        fallAccel: 32,
        ringSchedule: {
          3: { loadAt: 12.0, loadDur: 2.8, waitDur: 1.8, dropAt: 16.6 },
          2: { loadAt: 23.8, loadDur: 2.6, waitDur: 1.8, dropAt: 28.2 },
          1: { loadAt: 999,  loadDur: 2.5, waitDur: 2.0, dropAt: 999 }
        },
        slamIntervalMult: 1.00,
        slamSizeMult: 0.98,
        sniperIntervalMult: 1.00,
        sniperFork: true,
        sniperForkEvery: 3,
        telMult: 1.00,
        burstIntervalMult: 1.00,
        burstCountDelta: 0,
        burstSpeedMult: 0.98,
        doubleSlamInLatePhase: false,
        firstSlam: 1.9,
        firstSniper: 4.8,
        firstBurst: 3.6
      },
      hard: {
        label: 'Hard',
        maxBeams: 3,
        beamTimes: [1.5, 10.0, 19.5, 29.0],
        beamSpeedMult: 1.16,
        paceMult: 1.16,
        fallAccel: 44,
        ringSchedule: {
          3: { loadAt: 9.0,  loadDur: 2.3, waitDur: 1.6, dropAt: 12.9 },
          2: { loadAt: 19.8, loadDur: 2.2, waitDur: 1.6, dropAt: 23.6 },
          1: { loadAt: 31.0, loadDur: 2.3, waitDur: 1.5, dropAt: 34.8 }
        },
        slamIntervalMult: 0.76,
        slamSizeMult: 1.02,
        sniperIntervalMult: 0.78,
        sniperFork: true,
        sniperForkEvery: 2,
        telMult: 0.84,
        burstIntervalMult: 0.78,
        burstCountDelta: 2,
        burstSpeedMult: 1.16,
        doubleSlamInLatePhase: true,
        firstSlam: 1.4,
        firstSniper: 3.8,
        firstBurst: 2.8
      }
    };
    let currentGameLevel = 'medium';

    let gameState = 'START';
    let currentThemeKey = 'slate';
    const ARENA_LEVEL_KEY = 'dodge_diff_arena_level_v1';
    const ARENA_LEVEL_SPECS = [
      null,
      { level: 1, outerR: 18.80, intervalMult: 1.18, speedMult: 0.92, telMult: 1.08, beamDelta: 0, botAggroMult: 0.88, scoreMult: 1.0 },
      { level: 2, outerR: 16.80, intervalMult: 1.06, speedMult: 0.98, telMult: 1.02, beamDelta: 0, botAggroMult: 0.96, scoreMult: 1.2 },
      { level: 3, outerR: 14.80, intervalMult: 0.95, speedMult: 1.05, telMult: 0.96, beamDelta: 0, botAggroMult: 1.04, scoreMult: 1.4 },
      { level: 4, outerR: 13.00, intervalMult: 0.85, speedMult: 1.12, telMult: 0.90, beamDelta: 1, botAggroMult: 1.12, scoreMult: 1.6 },
      { level: 5, outerR: 11.40, intervalMult: 0.76, speedMult: 1.20, telMult: 0.84, beamDelta: 1, botAggroMult: 1.22, scoreMult: 2.0 }
    ];
    const COOP_ARENA_SCALE = 1.20;
    const BRAWL_ARENA_SCALE = 1.42;
    const BOT_SCORE_MULTS = { easy: 0.75, medium: 1.0, hard: 1.5 };
    const GAME_TIER_SCORE_MULTS = { easy: 0.8, medium: 1.0, hard: 1.25 };
    let selectedArenaLevels = { easy: 1, medium: 1, hard: 1 };
    let currentArenaLevel = 1;

    function getArenaLevelSpec(lvl = currentArenaLevel) {
      const idx = Math.max(1, Math.min(5, Math.round(Number(lvl) || 1)));
      const base = ARENA_LEVEL_SPECS[idx];
      if (typeof coopSession !== 'undefined' && coopSession) {
        const scale = coopSession.isBrawl ? BRAWL_ARENA_SCALE : COOP_ARENA_SCALE;
        return { ...base, outerR: Number((base.outerR * scale).toFixed(2)) };
      }
      return base;
    }

    function getUnlockedArenaLevel(tier = currentGameLevel) {
      const prog = (typeof runMemory !== 'undefined' && runMemory && runMemory.arenaProgress) ? runMemory.arenaProgress : null;
      const val = prog ? parseInt(prog[tier], 10) : 1;
      return Math.max(1, Math.min(5, Number.isFinite(val) ? val : 1));
    }

    function getScoreMultiplier() {
      const botKey = typeof currentBotLevel !== 'undefined' ? currentBotLevel : 'medium';
      const lMult = getArenaLevelSpec(currentArenaLevel).scoreMult;
      const bMult = BOT_SCORE_MULTS[botKey] || 1.0;
      const tMult = GAME_TIER_SCORE_MULTS[currentGameLevel] || 1.0;
      return lMult * bMult * tMult;
    }

    function getPaceAndPhase(t) {
      if (typeof coopSession !== 'undefined' && coopSession && coopSession.isBrawl) {
        if (t < 50.0) {
          const p = t / 50.0;
          return { pace: 0.72 + p * 0.14, phase: 1, label: 'PHASE 1 · FLOW' };
        } else if (t < 105.0) {
          const p = (t - 50.0) / 55.0;
          return { pace: 0.86 + p * 0.16, phase: 2, label: 'PHASE 2 · ESCALATION' };
        } else {
          const p = Math.min(1, (t - 105.0) / 45.0);
          return { pace: 1.02 + p * 0.16, phase: 3, label: 'PHASE 3 · OVERDRIVE' };
        }
      }
      const gProf = GAME_LEVEL_PROFILES[currentGameLevel] || GAME_LEVEL_PROFILES.medium;
      const pm = gProf.paceMult;
      if (t < 15.0) {
        const p = t / 15.0;
        return { pace: (0.92 + p * 0.23) * pm, phase: 1, label: 'PHASE 1 · FLOW' };
      } else if (t < 30.0) {
        const p = (t - 15.0) / 15.0;
        return { pace: (1.15 + p * 0.30) * pm, phase: 2, label: 'PHASE 2 · ESCALATION' };
      } else {
        const p = Math.min(1, (t - 30.0) / 15.0);
        return { pace: (1.45 + p * 0.30) * pm, phase: 3, label: 'PHASE 3 · OVERDRIVE' };
      }
    }

    // =========================================================================
    // 2. PROCEDURAL WEB AUDIO ENGINE
    // =========================================================================
    const MUTE_KEY = 'dodge_diff_muted_v1';
    class SoundEngine {
      constructor() {
        this.ctx = null;
        this.musicGain = null;
        this.musicTimer = null;
        this.musicPlaying = false;
        this.musicMode = 'none'; // 'none' | 'menu' | 'play'
        this.musicPaused = false;
        this.musicStep = 0;
        this.musicTrack = 0;
        this.sfxBus = null;
        this.sfxGain = null;
        this.noiseBuffer = null;
        this.pinkBuffer = null;
        this.brownBuffer = null;
        this._lastPlayed = Object.create(null);
        this._grazeStep = 0;
        this.muted = false;
        try {
          this.muted = localStorage.getItem(MUTE_KEY) === '1';
        } catch (e) {}
      }

      init() {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            this.ctx = new AC();
            this.musicGain = this.ctx.createGain();
            this.musicGain.gain.value = this.muted ? 0.0001 : 0.36;
            this.musicGain.connect(this.ctx.destination);

            // Warm master SFX bus: DynamicsCompressor -> lowpass warmth -> sfxGain -> destination
            const comp = this.ctx.createDynamicsCompressor();
            comp.threshold.value = -14;
            comp.knee.value = 14;
            comp.ratio.value = 4;
            comp.attack.value = 0.005;
            comp.release.value = 0.14;

            const warmth = this.ctx.createBiquadFilter();
            warmth.type = 'lowpass';
            warmth.frequency.value = 9500;
            warmth.Q.value = 0.6;

            this.sfxGain = this.ctx.createGain();
            this.sfxGain.gain.value = this.muted ? 0.0001 : 0.58;

            comp.connect(warmth);
            warmth.connect(this.sfxGain);
            this.sfxGain.connect(this.ctx.destination);
            this.sfxBus = comp;

            // Precompute 1.6s white, pink, and brown noise buffers for realistic foley
            const len = Math.floor(this.ctx.sampleRate * 1.6);
            this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
            this.pinkBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
            this.brownBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
            const wd = this.noiseBuffer.getChannelData(0);
            const pd = this.pinkBuffer.getChannelData(0);
            const bd = this.brownBuffer.getChannelData(0);
            let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lastOut = 0;
            for (let i = 0; i < len; i++) {
              const white = Math.random() * 2 - 1;
              wd[i] = white;
              b0 = 0.99886 * b0 + white * 0.0555179;
              b1 = 0.99332 * b1 + white * 0.0750759;
              b2 = 0.96900 * b2 + white * 0.1538520;
              b3 = 0.86650 * b3 + white * 0.3104856;
              b4 = 0.55000 * b4 + white * 0.5329522;
              b5 = -0.7616 * b5 - white * 0.0168980;
              pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
              b6 = white * 0.115926;
              lastOut = (lastOut + 0.02 * white) / 1.02;
              bd[i] = lastOut * 3.5;
            }
            this.ctx.onstatechange = () => {
              let inStart = true;
              try { inStart = gameState === 'START'; } catch (e) { inStart = true; }
              if (this.ctx && this.ctx.state === 'running' && !this.muted && inStart) {
                if (!this.musicPlaying || this.musicMode !== 'menu') this.startMenuMusic();
              }
            };
          }
        }
        if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      }

      _targetMusicGain() {
        if (this.muted || this.musicPaused) return 0.0001;
        return 0.36;
      }

      _rampMusicGain(target, timeConst) {
        if (!this.musicGain || !this.ctx) return;
        const now = this.ctx.currentTime;
        this.musicGain.gain.cancelScheduledValues(now);
        this.musicGain.gain.setTargetAtTime(target, now, timeConst);
      }

      toggleMute() {
        this.muted = !this.muted;
        try {
          localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
        } catch (e) {}
        this._rampMusicGain(this._targetMusicGain(), 0.03);
        if (this.sfxGain && this.ctx) {
          this.sfxGain.gain.cancelScheduledValues(this.ctx.currentTime);
          this.sfxGain.gain.setTargetAtTime(this.muted ? 0.0001 : 0.58, this.ctx.currentTime, 0.02);
        }
        if (!this.muted && !this.musicPlaying && typeof gameState !== 'undefined' && gameState === 'START') {
          this.startMenuMusic();
        }
        return this.muted;
      }

      _jitter(pct = 0.05) {
        return 1 + (Math.random() * 2 - 1) * pct;
      }

      _canPlay(key, minMs = 45) {
        if (this.muted || !this.ctx || !this.sfxBus) return false;
        const nowMs = performance.now();
        const prev = this._lastPlayed[key] || 0;
        if (nowMs - prev < minMs) return false;
        this._lastPlayed[key] = nowMs;
        return true;
      }

      _tone({ type = 'sine', f0, f1 = null, dur, vol = 0.25, delay = 0, attack = 0.005, cutoff = 5000, q = 0.7 }) {
        if (!this.ctx || !this.sfxBus) return;
        const t0 = this.ctx.currentTime + delay;
        const osc = this.ctx.createOscillator();
        const filt = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(Math.max(20, f0), t0);
        if (f1 != null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
        }
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(cutoff, t0);
        filt.Q.setValueAtTime(q, t0);

        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(vol, t0 + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(filt);
        filt.connect(gain);
        gain.connect(this.sfxBus);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      }

      _noise({ dur, vol = 0.2, delay = 0, attack = 0.004, f0 = 1200, f1 = null, type = 'bandpass', q = 1.2, color = 'white' }) {
        if (!this.ctx || !this.sfxBus) return;
        const buf = color === 'pink' ? this.pinkBuffer : color === 'brown' ? this.brownBuffer : this.noiseBuffer;
        if (!buf) return;
        const t0 = this.ctx.currentTime + delay;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const filt = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        filt.type = type;
        filt.frequency.setValueAtTime(Math.max(40, f0), t0);
        if (f1 != null) filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
        filt.Q.setValueAtTime(q, t0);

        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(vol, t0 + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        src.connect(filt);
        filt.connect(gain);
        gain.connect(this.sfxBus);
        src.start(t0, Math.random() * 0.45);
        src.stop(t0 + dur + 0.03);
      }

      // ---- Movement & Core Combat (4-Tier Loudness Hierarchy) ----
      // Tier 1 (0.05–0.14): subtle movement & UI (never overpowers music or ring drops)
      // Tier 2 (0.14–0.24): standard combat & pickups
      // Tier 3 (0.26–0.38): heavy skills & weapons
      // Tier 4 (0.42–0.62): prominent arena & impact events
      playDash() {
        if (!this._canPlay('dash', 60)) return;
        const j = this._jitter(0.04);
        this._noise({ dur: 0.045, vol: 0.075, f0: 950 * j, f1: 380, type: 'bandpass', q: 1.5, color: 'pink' });
        this._tone({ type: 'sine', f0: 98 * j, f1: 48, dur: 0.06, vol: 0.07, cutoff: 220 });
        this._noise({ dur: 0.22, vol: 0.125, attack: 0.018, f0: 360 * j, f1: 1850 * j, type: 'bandpass', q: 0.9, color: 'pink' });
        this._noise({ dur: 0.24, vol: 0.09, delay: 0.045, attack: 0.015, f0: 1700 * j, f1: 280, type: 'bandpass', q: 1.1, color: 'pink' });
        this._noise({ dur: 0.20, vol: 0.085, attack: 0.02, f0: 260, f1: 95, type: 'lowpass', q: 0.7, color: 'brown' });
        this._noise({ dur: 0.09, vol: 0.05, delay: 0.03, attack: 0.01, f0: 3200, f1: 1400, type: 'highpass', q: 0.6, color: 'white' });
      }

      playJump() {
        if (!this._canPlay('jump', 60)) return;
        const j = this._jitter(0.04);
        this._tone({ type: 'sine', f0: 240 * j, f1: 520 * j, dur: 0.11, vol: 0.105, cutoff: 2400 });
        this._tone({ type: 'triangle', f0: 360 * j, f1: 660 * j, dur: 0.07, vol: 0.05, cutoff: 2600 });
      }

      playLand() {
        if (!this._canPlay('land', 65)) return;
        const j = this._jitter(0.06);
        this._tone({ type: 'sine', f0: 135 * j, f1: 52, dur: 0.09, vol: 0.115, cutoff: 380 });
        this._noise({ dur: 0.05, vol: 0.05, f0: 450, type: 'lowpass', q: 0.8 });
      }

      playGraze(combo) {
        if (!this._canPlay('graze', 48)) return;
        const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
        const idx = typeof combo === 'number' && combo > 0 ? Math.min(combo - 1, scale.length - 1) : (this._grazeStep++ % scale.length);
        const f = scale[idx] || 523.25;
        this._tone({ type: 'sine', f0: f, f1: f * 1.01, dur: 0.22, vol: 0.21, cutoff: 6000 });
        this._tone({ type: 'triangle', f0: f * 2, f1: f * 2.02, dur: 0.16, vol: 0.09, delay: 0.015, cutoff: 6500 });
        this._noise({ dur: 0.08, vol: 0.05, f0: 5200, f1: 7200, type: 'highpass', q: 0.7 });
      }

      playRingOut() {
        if (!this._canPlay('ringOut', 65)) return;
        this._tone({ type: 'triangle', f0: 180, f1: 55, dur: 0.22, vol: 0.50, cutoff: 650 });
        this._noise({ dur: 0.14, vol: 0.24, f0: 900, f1: 220, type: 'bandpass', q: 1.0 });
        this._tone({ type: 'sine', f0: 587.33, dur: 0.26, vol: 0.30, delay: 0.08, cutoff: 5000 });
        this._tone({ type: 'sine', f0: 880, dur: 0.34, vol: 0.28, delay: 0.15, cutoff: 6000 });
      }

      playBodyBump(heavy = false) {
        if (!this._canPlay(heavy ? 'bumpH' : 'bumpL', 50)) return;
        if (heavy) {
          const j = this._jitter(0.06);
          this._tone({ type: 'sine', f0: 145 * j, f1: 42, dur: 0.16, vol: 0.34, cutoff: 450 });
          this._tone({ type: 'triangle', f0: 260 * j, f1: 90, dur: 0.09, vol: 0.16, cutoff: 900 });
          this._noise({ dur: 0.09, vol: 0.16, f0: 900, f1: 260, type: 'lowpass', q: 0.9 });
        } else {
          const j = this._jitter(0.07);
          this._tone({ type: 'sine', f0: 190 * j, f1: 92, dur: 0.075, vol: 0.115, cutoff: 700 });
          this._noise({ dur: 0.035, vol: 0.045, f0: 620, type: 'bandpass', q: 1.6 });
        }
      }

      playBump(heavy = false) {
        this.playBodyBump(heavy);
      }

      playShieldBreak() {
        if (!this._canPlay('shieldBreak', 65)) return;
        this._noise({ dur: 0.12, vol: 0.34, f0: 3400, f1: 900, type: 'bandpass', q: 2.2 });
        this._tone({ type: 'triangle', f0: 760, f1: 310, dur: 0.11, vol: 0.24, cutoff: 3200 });
        this._tone({ type: 'triangle', f0: 1120, f1: 480, dur: 0.09, vol: 0.18, delay: 0.025, cutoff: 3800 });
        this._tone({ type: 'sine', f0: 165, f1: 58, dur: 0.22, vol: 0.46, delay: 0.02, cutoff: 500 });
      }

      // ---- Pickups, UI & Rings ----
      playPickup() {
        if (!this._canPlay('pickup', 50)) return;
        const j = this._jitter(0.03);
        this._tone({ type: 'sine', f0: 523.25 * j, dur: 0.13, vol: 0.20, cutoff: 3600 });
        this._tone({ type: 'triangle', f0: 783.99 * j, dur: 0.18, vol: 0.16, delay: 0.055, cutoff: 4200 });
      }

      playUiClick() {
        if (!this._canPlay('uiClick', 40)) return;
        this._tone({ type: 'sine', f0: 680, f1: 420, dur: 0.038, vol: 0.08, cutoff: 2600 });
      }

      playReady() {
        if (!this._canPlay('ready', 60)) return;
        this._tone({ type: 'sine', f0: 440, dur: 0.14, vol: 0.20, cutoff: 3200 });
        this._tone({ type: 'sine', f0: 659.25, dur: 0.18, vol: 0.18, delay: 0.06, cutoff: 3600 });
      }

      playRingWarning() {
        if (!this._canPlay('ringWarn', 70)) return;
        this._tone({ type: 'triangle', f0: 310, f1: 280, dur: 0.11, vol: 0.13, cutoff: 1400 });
        this._noise({ dur: 0.04, vol: 0.05, f0: 1400, type: 'bandpass', q: 3.0 });
      }

      playRingLock() {
        if (!this._canPlay('ringLock', 65)) return;
        this._tone({ type: 'triangle', f0: 210, f1: 88, dur: 0.13, vol: 0.46, cutoff: 850 });
        this._tone({ type: 'sine', f0: 420, f1: 180, dur: 0.06, vol: 0.24, delay: 0.03, cutoff: 1600 });
        this._noise({ dur: 0.06, vol: 0.20, f0: 1100, f1: 350, type: 'bandpass', q: 2.0 });
      }

      playRingDrop() {
        if (!this._canPlay('ringDrop', 70)) return;
        this._tone({ type: 'sine', f0: 110, f1: 34, dur: 0.46, vol: 0.56, cutoff: 340 });
        this._noise({ dur: 0.42, vol: 0.42, f0: 360, f1: 110, type: 'lowpass', q: 1.0 });
      }

      playWallBlock() {
        if (!this._canPlay('wallBlock', 55)) return;
        const j = this._jitter(0.05);
        this._tone({ type: 'triangle', f0: 340 * j, f1: 140, dur: 0.11, vol: 0.22, cutoff: 1800 });
        this._tone({ type: 'sine', f0: 920 * j, f1: 610, dur: 0.09, vol: 0.10, cutoff: 3200 });
        this._noise({ dur: 0.06, vol: 0.12, f0: 1800, f1: 700, type: 'bandpass', q: 2.4 });
      }

      // ---- Boss Hazards ----
      playBossSlam() {
        if (!this._canPlay('bossSlam', 65)) return;
        this._tone({ type: 'sine', f0: 130, f1: 32, dur: 0.36, vol: 0.58, cutoff: 280 });
        this._noise({ dur: 0.22, vol: 0.36, f0: 540, f1: 110, type: 'lowpass', q: 0.9 });
      }

      playBossBeamTick() {
        if (!this._canPlay('bossBeam', 180)) return;
        this._tone({ type: 'triangle', f0: 145, f1: 132, dur: 0.18, vol: 0.10, attack: 0.025, cutoff: 520 });
        this._tone({ type: 'sine', f0: 290, f1: 270, dur: 0.16, vol: 0.05, attack: 0.02, cutoff: 900 });
      }

      playSniperSnap() {
        if (!this._canPlay('sniperSnap', 65)) return;
        const j = this._jitter(0.03);
        this._noise({ dur: 0.018, vol: 0.36, attack: 0.001, f0: 4800 * j, f1: 1900, type: 'highpass', q: 0.7, color: 'white' });
        this._noise({ dur: 0.065, vol: 0.26, attack: 0.001, f0: 2600 * j, f1: 520, type: 'bandpass', q: 1.3, color: 'white' });
        this._tone({ type: 'sine', f0: 165 * j, f1: 48, dur: 0.09, vol: 0.24, attack: 0.002, cutoff: 340 });
        this._noise({ dur: 0.09, vol: 0.18, delay: 0.004, attack: 0.002, f0: 980, f1: 220, type: 'lowpass', q: 0.9, color: 'pink' });
        this._tone({ type: 'triangle', f0: 2150 * j, f1: 1620, dur: 0.022, vol: 0.06, delay: 0.035, cutoff: 4200 });
        this._noise({ dur: 0.34, vol: 0.11, delay: 0.05, attack: 0.02, f0: 760, f1: 180, type: 'lowpass', q: 0.6, color: 'brown' });
      }

      playBossBurst() {
        if (!this._canPlay('bossBurst', 65)) return;
        this._tone({ type: 'sine', f0: 165, f1: 58, dur: 0.16, vol: 0.23, cutoff: 420 });
        this._noise({ dur: 0.13, vol: 0.14, f0: 950, f1: 260, type: 'lowpass', q: 1.1 });
      }

      // ---- Weapons & Brawl Skills ----
      playPistolShot() {
        if (!this._canPlay('pistol', 45)) return;
        const j = this._jitter(0.05);
        this._tone({ type: 'triangle', f0: 520 * j, f1: 120, dur: 0.07, vol: 0.22, cutoff: 2600 });
        this._noise({ dur: 0.045, vol: 0.16, f0: 2600, f1: 900, type: 'bandpass', q: 1.8 });
      }

      playRocketLaunch() {
        if (!this._canPlay('rocketL', 55)) return;
        this._tone({ type: 'sine', f0: 115, f1: 72, dur: 0.24, vol: 0.30, cutoff: 420 });
        this._noise({ dur: 0.28, vol: 0.26, f0: 620, f1: 1900, type: 'bandpass', q: 1.1 });
      }

      playRocketExplode() {
        if (!this._canPlay('rocketX', 65)) return;
        this._tone({ type: 'sine', f0: 110, f1: 28, dur: 0.38, vol: 0.58, cutoff: 280 });
        this._noise({ dur: 0.32, vol: 0.36, f0: 780, f1: 140, type: 'lowpass', q: 0.8 });
      }

      playLassoSwap() {
        if (!this._canPlay('lasso', 60)) return;
        const j = this._jitter(0.03);
        this._noise({ dur: 0.11, vol: 0.19, attack: 0.015, f0: 420 * j, f1: 1180 * j, type: 'bandpass', q: 1.8, color: 'pink' });
        this._noise({ dur: 0.09, vol: 0.24, delay: 0.065, attack: 0.012, f0: 680 * j, f1: 2100 * j, type: 'bandpass', q: 1.6, color: 'pink' });
        this._noise({ dur: 0.022, vol: 0.32, delay: 0.125, attack: 0.001, f0: 3600 * j, f1: 1200, type: 'bandpass', q: 1.5, color: 'white' });
        this._noise({ dur: 0.14, vol: 0.22, delay: 0.14, attack: 0.008, f0: 1450 * j, f1: 340, type: 'bandpass', q: 1.4, color: 'pink' });
        this._noise({ dur: 0.12, vol: 0.14, delay: 0.14, attack: 0.008, f0: 290, f1: 110, type: 'lowpass', q: 0.8, color: 'brown' });
      }

      playFrostSkate() {
        if (!this._canPlay('frost', 65)) return;
        this._noise({ dur: 0.24, vol: 0.09, f0: 3600, f1: 6800, type: 'highpass', q: 0.8 });
        this._tone({ type: 'sine', f0: 1318.5, f1: 1567.98, dur: 0.18, vol: 0.075, cutoff: 7000 });
        this._tone({ type: 'sine', f0: 1760, dur: 0.16, vol: 0.055, delay: 0.04, cutoff: 7000 });
      }

      playPinballBounce() {
        if (!this._canPlay('pinball', 55)) return;
        this._tone({ type: 'sine', f0: 190, f1: 620, dur: 0.18, vol: 0.22, cutoff: 2600 });
        this._tone({ type: 'triangle', f0: 320, f1: 780, dur: 0.12, vol: 0.10, delay: 0.02, cutoff: 3000 });
      }

      playGravityWell() {
        if (!this._canPlay('gravWell', 65)) return;
        this._tone({ type: 'sine', f0: 88, f1: 52, dur: 0.34, vol: 0.32, attack: 0.04, cutoff: 320 });
        this._tone({ type: 'triangle', f0: 176, f1: 98, dur: 0.28, vol: 0.14, attack: 0.05, cutoff: 640 });
        this._tone({ type: 'sine', f0: 320, f1: 140, dur: 0.08, vol: 0.18, delay: 0.28, cutoff: 1400 });
      }

      playDroneBump() {
        if (!this._canPlay('drone', 55)) return;
        this._tone({ type: 'triangle', f0: 620, f1: 240, dur: 0.08, vol: 0.18, cutoff: 2400 });
        this._tone({ type: 'sine', f0: 180, f1: 90, dur: 0.08, vol: 0.18, cutoff: 700 });
      }

      playHulkLeap() {
        if (!this._canPlay('hulkL', 65)) return;
        this._tone({ type: 'sine', f0: 120, f1: 310, dur: 0.22, vol: 0.28, cutoff: 900 });
        this._noise({ dur: 0.22, vol: 0.22, f0: 450, f1: 1800, type: 'bandpass', q: 1.0 });
      }

      playHulkSlam() {
        if (!this._canPlay('hulkS', 65)) return;
        this._tone({ type: 'sine', f0: 135, f1: 30, dur: 0.34, vol: 0.58, cutoff: 260 });
        this._noise({ dur: 0.22, vol: 0.36, f0: 680, f1: 120, type: 'lowpass', q: 0.9 });
      }

      playAnchorDrop() {
        if (!this._canPlay('anchor', 65)) return;
        this._noise({ dur: 0.14, vol: 0.20, f0: 3200, f1: 1800, type: 'bandpass', q: 2.8 });
        this._tone({ type: 'sine', f0: 96, f1: 38, dur: 0.30, vol: 0.54, delay: 0.05, cutoff: 340 });
        this._tone({ type: 'triangle', f0: 540, f1: 380, dur: 0.26, vol: 0.24, delay: 0.05, cutoff: 2400 });
        this._tone({ type: 'sine', f0: 1120, f1: 980, dur: 0.18, vol: 0.12, delay: 0.05, cutoff: 3600 });
      }

      playGrappleFire() {
        if (!this._canPlay('grapple', 65)) return;
        const j = this._jitter(0.03);
        this._noise({ dur: 0.02, vol: 0.26, attack: 0.001, f0: 2800 * j, f1: 1400, type: 'bandpass', q: 3.0, color: 'white' });
        this._tone({ type: 'triangle', f0: 1650 * j, f1: 1180, dur: 0.035, vol: 0.09, attack: 0.001, cutoff: 4200 });
        for (let i = 0; i < 4; i++) {
          const d = 0.022 + i * 0.026;
          this._noise({ dur: 0.012, vol: 0.14, delay: d, attack: 0.001, f0: 3200 + i * 240, type: 'bandpass', q: 4.0, color: 'white' });
        }
        this._noise({ dur: 0.17, vol: 0.24, delay: 0.018, attack: 0.012, f0: 1200 * j, f1: 3900 * j, type: 'bandpass', q: 2.6, color: 'pink' });
        this._noise({ dur: 0.045, vol: 0.28, delay: 0.145, attack: 0.002, f0: 1900 * j, f1: 680, type: 'bandpass', q: 2.2, color: 'white' });
        this._tone({ type: 'triangle', f0: 620 * j, f1: 420, dur: 0.09, vol: 0.14, delay: 0.145, cutoff: 2600 });
        this._tone({ type: 'sine', f0: 112 * j, f1: 58, dur: 0.09, vol: 0.22, delay: 0.145, cutoff: 260 });
        this._noise({ dur: 0.16, vol: 0.18, delay: 0.16, attack: 0.018, f0: 540, f1: 1450, type: 'bandpass', q: 0.9, color: 'pink' });
      }

      playAbsorbPrime() {
        if (!this._canPlay('absPrime', 65)) return;
        this._tone({ type: 'sine', f0: 293.66, f1: 440, dur: 0.24, vol: 0.18, attack: 0.03, cutoff: 2800 });
        this._tone({ type: 'triangle', f0: 587.33, f1: 659.25, dur: 0.22, vol: 0.09, attack: 0.04, cutoff: 3400 });
      }

      playAbsorbSwallow() {
        if (!this._canPlay('absSwallow', 50)) return;
        this._tone({ type: 'sine', f0: 780, f1: 320, dur: 0.11, vol: 0.20, cutoff: 3200 });
        this._tone({ type: 'sine', f0: 1046.5, f1: 1174.66, dur: 0.14, vol: 0.11, delay: 0.04, cutoff: 4500 });
      }

      playAbsorbDischarge() {
        if (!this._canPlay('absDisch', 65)) return;
        [392, 587.33, 783.99].forEach((f, i) => {
          this._tone({ type: 'triangle', f0: f, f1: f * 0.96, dur: 0.24, vol: 0.28 - i * 0.04, cutoff: 3600 });
        });
        this._noise({ dur: 0.14, vol: 0.22, f0: 2400, f1: 600, type: 'bandpass', q: 1.5 });
      }

      playMeteorSurf() {
        if (!this._canPlay('meteorS', 65)) return;
        this._noise({ dur: 0.28, vol: 0.18, f0: 520, f1: 1300, type: 'bandpass', q: 1.0 });
        this._tone({ type: 'sine', f0: 165, f1: 245, dur: 0.20, vol: 0.18, cutoff: 700 });
      }

      playMeteorCrash() {
        if (!this._canPlay('meteorC', 65)) return;
        this._tone({ type: 'sine', f0: 120, f1: 30, dur: 0.36, vol: 0.54, cutoff: 300 });
        this._noise({ dur: 0.26, vol: 0.34, f0: 1100, f1: 160, type: 'lowpass', q: 0.9 });
      }

      playChronoAnchor() {
        if (!this._canPlay('chronoA', 65)) return;
        this._tone({ type: 'sine', f0: 987.77, dur: 0.12, vol: 0.16, cutoff: 4800 });
        this._tone({ type: 'sine', f0: 1318.5, dur: 0.18, vol: 0.13, delay: 0.07, cutoff: 5200 });
      }

      playChronoBlink() {
        if (!this._canPlay('chronoB', 65)) return;
        this._tone({ type: 'sine', f0: 1200, f1: 260, dur: 0.18, vol: 0.18, attack: 0.04, cutoff: 4000 });
        this._tone({ type: 'triangle', f0: 240, f1: 920, dur: 0.14, vol: 0.15, delay: 0.04, cutoff: 3600 });
      }

      playWhipSlash() {
        if (!this._canPlay('whip', 60)) return;
        this._noise({ dur: 0.10, vol: 0.30, f0: 3800, f1: 720, type: 'bandpass', q: 1.8 });
        this._noise({ dur: 0.10, vol: 0.28, f0: 4200, f1: 680, type: 'bandpass', q: 1.8, delay: 0.065 });
        this._tone({ type: 'triangle', f0: 660, f1: 190, dur: 0.08, vol: 0.18, cutoff: 2600 });
      }

      playWallRaise() {
        if (!this._canPlay('wallRaise', 70)) return;
        const j = this._jitter(0.03);
        this._noise({ dur: 0.56, vol: 0.36, attack: 0.035, f0: 150, f1: 92, type: 'lowpass', q: 0.8, color: 'brown' });
        this._tone({ type: 'sine', f0: 66 * j, f1: 42, dur: 0.48, vol: 0.28, attack: 0.04, cutoff: 140 });
        this._noise({ dur: 0.42, vol: 0.26, delay: 0.03, attack: 0.04, f0: 260 * j, f1: 680 * j, type: 'bandpass', q: 1.5, color: 'pink' });
        [0.01, 0.06, 0.11, 0.16, 0.22, 0.29, 0.35].forEach((d, i) => {
          this._noise({ dur: 0.035 + (i % 2) * 0.025, vol: 0.10 + (i % 3) * 0.04, delay: d, attack: 0.002, f0: 780 + i * 210, f1: 320 + i * 70, type: 'bandpass', q: 2.2, color: 'white' });
        });
        this._tone({ type: 'sine', f0: 95 * j, f1: 34, dur: 0.22, vol: 0.32, delay: 0.34, attack: 0.003, cutoff: 200 });
        this._noise({ dur: 0.18, vol: 0.20, delay: 0.34, attack: 0.003, f0: 420, f1: 115, type: 'lowpass', q: 0.9, color: 'brown' });
      }

      playOverclockSurge() {
        if (!this._canPlay('overclock', 65)) return;
        this._tone({ type: 'triangle', f0: 190, f1: 640, dur: 0.28, vol: 0.18, attack: 0.03, cutoff: 2200 });
        this._tone({ type: 'sine', f0: 380, f1: 1280, dur: 0.24, vol: 0.12, delay: 0.03, cutoff: 3800 });
      }

      playPhantomDecoy() {
        if (!this._canPlay('decoy', 65)) return;
        this._noise({ dur: 0.18, vol: 0.19, f0: 1400, f1: 320, type: 'bandpass', q: 1.0 });
        this._tone({ type: 'sine', f0: 480, f1: 260, dur: 0.16, vol: 0.15, delay: 0.02, cutoff: 1800 });
        this._tone({ type: 'sine', f0: 360, f1: 210, dur: 0.14, vol: 0.09, delay: 0.10, cutoff: 1400 });
      }

      // ---- Approved Supply Crate Breaking SFX (verbatim from crate_sfx_audition.html) ----
      playCrateHit(stage = 1) {
        if (this.muted || !this.ctx || !this.sfxBus) return;
        if (stage === 1) {
          this._tone({ type: 'sine', f0: 195, f1: 78, dur: 0.11, vol: 0.42, cutoff: 460 });
          this._tone({ type: 'triangle', f0: 360, f1: 165, dur: 0.065, vol: 0.22, cutoff: 1200 });
          this._noise({ dur: 0.032, vol: 0.34, attack: 0.001, f0: 2100, f1: 680, type: 'bandpass', q: 1.8, color: 'white' });
          this._noise({ dur: 0.055, vol: 0.22, delay: 0.018, attack: 0.002, f0: 1300, f1: 420, type: 'bandpass', q: 2.2, color: 'pink' });
          this._tone({ type: 'sine', f0: 880, dur: 0.18, vol: 0.08, delay: 0.04, cutoff: 4200 });
        } else {
          this._tone({ type: 'sine', f0: 175, f1: 62, dur: 0.15, vol: 0.48, cutoff: 420 });
          this._tone({ type: 'triangle', f0: 310, f1: 120, dur: 0.09, vol: 0.24, cutoff: 1050 });
          [0, 0.022, 0.052, 0.085].forEach((d, i) => {
            this._noise({ dur: 0.038 + (i % 2) * 0.02, vol: 0.30 - i * 0.04, delay: d, attack: 0.001, f0: 2600 - i * 320, f1: 580, type: 'bandpass', q: 2.0, color: 'white' });
          });
          this._tone({ type: 'triangle', f0: 1480, f1: 1120, dur: 0.09, vol: 0.12, delay: 0.03, cutoff: 4200 });
          this._tone({ type: 'sine', f0: 659.25, f1: 987.77, dur: 0.26, vol: 0.11, delay: 0.05, cutoff: 4800 });
        }
      }

      playCrateShatter() {
        if (this.muted || !this.ctx || !this.sfxBus) return;
        this._tone({ type: 'sine', f0: 145, f1: 36, dur: 0.32, vol: 0.58, cutoff: 300 });
        this._noise({ dur: 0.28, vol: 0.42, attack: 0.002, f0: 780, f1: 160, type: 'lowpass', q: 0.8, color: 'brown' });
        this._noise({ dur: 0.085, vol: 0.46, attack: 0.001, f0: 2800, f1: 540, type: 'bandpass', q: 1.4, color: 'white' });
        this._noise({ dur: 0.18, vol: 0.34, delay: 0.02, attack: 0.003, f0: 1600, f1: 320, type: 'bandpass', q: 1.5, color: 'pink' });
        [0.06, 0.11, 0.17, 0.24, 0.31].forEach((d, i) => {
          this._tone({ type: 'sine', f0: 290 + (i % 3) * 85, f1: 140, dur: 0.045, vol: 0.14 - i * 0.015, delay: d, cutoff: 950 });
          this._noise({ dur: 0.028, vol: 0.14 - i * 0.015, delay: d, attack: 0.001, f0: 1500 + i * 220, f1: 620, type: 'bandpass', q: 2.2, color: 'white' });
        });
        this._tone({ type: 'triangle', f0: 1174.66, f1: 1567.98, dur: 0.24, vol: 0.14, delay: 0.03, cutoff: 5200 });
      }

      playCrateReveal() {
        if (this.muted || !this.ctx || !this.sfxBus) return;
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          this._tone({ type: 'sine', f0: f, dur: 0.34 + i * 0.06, vol: 0.20, delay: i * 0.075, cutoff: 5500 });
          this._tone({ type: 'triangle', f0: f * 2, dur: 0.20, vol: 0.06, delay: i * 0.075 + 0.01, cutoff: 6000 });
        });
        this._noise({ dur: 0.24, vol: 0.07, delay: 0.22, attack: 0.04, f0: 4800, f1: 7200, type: 'highpass', q: 0.7, color: 'white' });
      }

      playVictory() {
        if (this.muted || !this.ctx) return;
        const now = this.ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          const t = now + idx * 0.06;
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.13, t + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(t);
          osc.stop(t + 0.65);
        });
      }

      playStreakFanfare(tier) {
        if (this.muted || !this.ctx) return;
        const now = this.ctx.currentTime;
        const chords = [
          [587.33, 739.99, 880.0],
          [659.25, 830.61, 987.77, 1318.51],
          [783.99, 987.77, 1174.66, 1567.98],
          [880.0, 1108.73, 1318.51, 1760.0, 2093.0]
        ];
        const notes = chords[Math.min(Math.max(0, tier - 1), chords.length - 1)];
        notes.forEach((f, idx) => {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
          const t = now + idx * 0.055;
          osc.frequency.setValueAtTime(f, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.12, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(t);
          osc.stop(t + 0.45);
        });
      }

      playFireworkBurst() {
        if (this.muted || !this.ctx) return;
        const now = this.ctx.currentTime;
        const len = Math.floor(this.ctx.sampleRate * 0.18);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.pow(1 - i / len, 2.2);
          data[i] = (Math.random() * 2 - 1) * env;
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1400 + Math.random() * 900, now);
        filter.Q.value = 0.8;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(now);
      }

      playCountdownBeep(step) {
        if (this.muted || !this.ctx) return;
        const now = this.ctx.currentTime;
        if (step > 0) {
          const freqs = { 3: 440.0, 2: 554.37, 1: 659.25 };
          const f = freqs[step] || 440.0;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now);
          osc.frequency.exponentialRampToValueAtTime(f * 1.03, now + 0.16);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(0.22, now + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + 0.24);
        } else {
          // Punchy "DODGE!" launch chord + upbeat chime
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = idx === 3 ? 'sine' : 'triangle';
            const t = now + idx * 0.025;
            osc.frequency.setValueAtTime(f, t);
            gain.gain.setValueAtTime(0.001, t);
            gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(t);
            osc.stop(t + 0.38);
          });
        }
      }

      playDeathSound() {
        if (this.muted || !this.ctx) return;
        const now = this.ctx.currentTime;
        // Pac-Man inspired cascading warble descent + comical two-note final droop
        const steps = [720, 620, 520, 440, 370, 310];
        steps.forEach((f, idx) => {
          const t = now + idx * 0.115;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, t);
          osc.frequency.linearRampToValueAtTime(f * 0.72, t + 0.055);
          osc.frequency.linearRampToValueAtTime(f * 0.86, t + 0.095);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.22, t + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(t);
          osc.stop(t + 0.115);
        });
        // Final double droop ("bwip-bwop!")
        [
          { start: 0.72, f0: 230, f1: 120, dur: 0.13 },
          { start: 0.87, f0: 175, f1: 68,  dur: 0.24 }
        ].forEach((d) => {
          const t = now + d.start;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sawtooth';
          const flt = this.ctx.createBiquadFilter();
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(900, t);
          osc.frequency.setValueAtTime(d.f0, t);
          osc.frequency.exponentialRampToValueAtTime(d.f1, t + d.dur);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, t + d.dur);
          osc.connect(flt);
          flt.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(t);
          osc.stop(t + d.dur + 0.02);
        });
      }

      _playNote(freq, dur, vol, type, cutoff = 2400) {
        if (!this.ctx || !this.musicGain || !freq) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const flt = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(cutoff, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(flt);
        flt.connect(gain);
        gain.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      }

      startMenuMusic() {
        this.init();
        if (!this.ctx || !this.musicGain) return;
        if (this.musicPlaying && this.musicMode === 'menu') {
          if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
          return;
        }
        this.stopMusic(true);

        // Chill 4-bar lounge synth title progression (Am9 -> Fmaj7 -> Cmaj9 -> G6)
        const chords = [
          { bass: 110.00, pad: [220.00, 261.63, 329.63, 493.88], arp: [659.25, 0, 523.25, 659.25, 783.99, 0, 659.25, 493.88] },
          { bass: 87.31,  pad: [174.61, 220.00, 261.63, 329.63], arp: [523.25, 0, 440.00, 523.25, 659.25, 0, 523.25, 440.00] },
          { bass: 130.81, pad: [261.63, 329.63, 392.00, 587.33], arp: [783.99, 0, 659.25, 587.33, 659.25, 0, 523.25, 0] },
          { bass: 98.00,  pad: [196.00, 246.94, 293.66, 329.63], arp: [587.33, 0, 493.88, 587.33, 659.25, 0, 493.88, 392.00] }
        ];
        this.musicMode = 'menu';
        this.musicStep = 0;
        this.musicPaused = false;
        this.musicPlaying = true;

        const playMenuTick = () => {
          if (!this.musicPlaying || this.musicMode !== 'menu' || this.muted || !this.ctx || this.ctx.state !== 'running') return;
          const step32 = this.musicStep % 32;
          const bar = Math.floor(step32 / 8);
          const sub = step32 % 8;
          this.musicStep++;
          const c = chords[bar];

          if (sub === 0) {
            this._playNote(c.bass, 0.95, 0.24, 'triangle', 600);
            c.pad.forEach((pf) => this._playNote(pf, 1.35, 0.06, 'sine', 1600));
          } else if (sub === 4) {
            this._playNote(c.bass * 1.5, 0.55, 0.16, 'triangle', 700);
          }
          const af = c.arp[sub];
          if (af > 0) {
            this._playNote(af, 0.28, 0.11, 'sine', 2400);
          }
        };

        const beginMenuLoop = () => {
          if (!this.musicPlaying || this.musicMode !== 'menu' || !this.ctx || !this.musicGain) return;
          const now = this.ctx.currentTime;
          this.musicGain.gain.cancelScheduledValues(now);
          this.musicGain.gain.setValueAtTime(this._targetMusicGain(), now);
          this.musicStep = 0;
          playMenuTick();
          if (this.musicTimer) clearInterval(this.musicTimer);
          this.musicTimer = setInterval(playMenuTick, 210);
        };

        if (this.ctx.state === 'running') {
          beginMenuLoop();
        } else {
          this.musicPlaying = false;
          this.musicMode = 'none';
          this.ctx.resume().then(() => {
            let canMenu = true;
            try { canMenu = gameState === 'START'; } catch (e) { canMenu = true; }
            if (canMenu && !this.musicPlaying && !this.muted) {
              this.musicMode = 'menu';
              this.musicPlaying = true;
              this.musicPaused = false;
              beginMenuLoop();
            }
          }).catch(() => {});
        }
      }

      startMusic() {
        this.init();
        if (!this.ctx || !this.musicGain) return;
        this.stopMusic(true);
        // 4-bar progressions with musical rests & bar-4 variations so nothing feels short/repetitive
        const TRACKS = [
          {
            // Track 0: Arcade Horizon (I - IV - vi - V in C)
            stepMs: 122,
            bars: [
              { bass: 130.81, mel: [523.25, 0, 659.25, 0, 783.99, 0, 659.25, 523.25, 0, 659.25, 0, 783.99, 659.25, 0, 523.25, 0] },
              { bass: 174.61, mel: [698.46, 0, 880.00, 0, 783.99, 0, 698.46, 0, 587.33, 698.46, 0, 880.00, 783.99, 0, 659.25, 0] },
              { bass: 220.00, mel: [880.00, 0, 783.99, 659.25, 0, 523.25, 659.25, 0, 783.99, 0, 659.25, 0, 523.25, 0, 0, 0] },
              { bass: 196.00, mel: [783.99, 0, 659.25, 587.33, 0, 783.99, 0, 880.00, 987.77, 0, 880.00, 783.99, 659.25, 0, 587.33, 0] }
            ]
          },
          {
            // Track 1: Velvet Runner (i - VI - III - VII in A minor)
            stepMs: 116,
            bars: [
              { bass: 110.00, mel: [440.00, 0, 523.25, 0, 659.25, 0, 523.25, 0, 440.00, 523.25, 659.25, 0, 587.33, 0, 523.25, 0] },
              { bass: 87.31,  mel: [523.25, 0, 659.25, 0, 698.46, 0, 659.25, 523.25, 0, 440.00, 0, 523.25, 659.25, 0, 523.25, 0] },
              { bass: 130.81, mel: [783.99, 0, 659.25, 0, 523.25, 0, 659.25, 783.99, 0, 880.00, 0, 783.99, 659.25, 0, 0, 0] },
              { bass: 98.00,  mel: [587.33, 0, 659.25, 783.99, 0, 659.25, 587.33, 0, 493.88, 0, 587.33, 659.25, 587.33, 0, 493.88, 0] }
            ]
          },
          {
            // Track 2: Solar Groove (i - VI - VII - v in D Dorian)
            stepMs: 120,
            bars: [
              { bass: 146.83, mel: [587.33, 0, 698.46, 0, 880.00, 0, 698.46, 0, 659.25, 0, 587.33, 698.46, 0, 659.25, 587.33, 0] },
              { bass: 116.54, mel: [698.46, 0, 880.00, 0, 932.33, 0, 880.00, 698.46, 0, 587.33, 0, 698.46, 880.00, 0, 0, 0] },
              { bass: 130.81, mel: [783.99, 0, 659.25, 0, 587.33, 659.25, 783.99, 0, 880.00, 0, 783.99, 659.25, 587.33, 0, 523.25, 0] },
              { bass: 110.00, mel: [659.25, 0, 783.99, 880.00, 0, 783.99, 659.25, 0, 587.33, 0, 698.46, 659.25, 587.33, 0, 440.00, 0] }
            ]
          }
        ];
        this.musicTrack = Math.floor(Math.random() * TRACKS.length);
        this.musicMode = 'play';
        this.musicStep = 0;
        this.musicPaused = false;
        this.musicPlaying = true;

        const tr = TRACKS[this.musicTrack];
        const playTick = () => {
          if (!this.musicPlaying || this.musicMode !== 'play' || this.musicPaused || this.muted || !this.ctx || this.ctx.state !== 'running') return;
          const now = this.ctx.currentTime;
          const step64 = this.musicStep % 64;
          const barIdx = Math.floor(step64 / 16);
          const s = step64 % 16;
          this.musicStep++;
          const bar = tr.bars[barIdx];

          // Smooth kick on beats + soft shaker tick on off-beats
          if (s % 4 === 0) {
            const kick = this.ctx.createOscillator();
            const kGain = this.ctx.createGain();
            kick.type = 'sine';
            kick.frequency.setValueAtTime(118, now);
            kick.frequency.exponentialRampToValueAtTime(42, now + 0.09);
            kGain.gain.setValueAtTime(0.42, now);
            kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
            kick.connect(kGain);
            kGain.connect(this.musicGain);
            kick.start(now);
            kick.stop(now + 0.11);
          } else if (s % 4 === 2) {
            this._playNote(4800, 0.03, 0.035, 'triangle', 6000);
          }

          // Warm octave groove bassline with subtle variation on bar beats
          if (s === 0 || s === 6 || s === 8 || s === 14) {
            const oct = (s === 6 || s === 14) ? 2 : 1;
            this._playNote(bar.bass * oct, 0.20, 0.28, 'triangle', 740);
          }

          // Mellow filtered melody (instant punchy first hit on s === 0)
          const lf = bar.mel[s];
          if (lf > 0) {
            this._playNote(lf, 0.20, 0.14, 'triangle', 2400);
            if ((barIdx === 3 && s === 8) || s === 0) this._playNote(lf * 0.5, 0.24, 0.09, 'sine', 1600);
          }
        };

        const beginPlayLoop = () => {
          if (!this.musicPlaying || this.musicMode !== 'play' || !this.ctx || !this.musicGain) return;
          const now = this.ctx.currentTime;
          this.musicGain.gain.cancelScheduledValues(now);
          this.musicGain.gain.setValueAtTime(this._targetMusicGain(), now);
          this.musicStep = 0;
          playTick();
          if (this.musicTimer) clearInterval(this.musicTimer);
          this.musicTimer = setInterval(playTick, tr.stepMs);
        };

        if (this.ctx.state === 'running') {
          beginPlayLoop();
        } else {
          this.ctx.resume().then(() => {
            if (this.musicPlaying && this.musicMode === 'play') beginPlayLoop();
          }).catch(() => {});
        }
      }

      setMusicPaused(isPaused) {
        this.musicPaused = isPaused;
        this._rampMusicGain(this._targetMusicGain(), 0.04);
      }

      stopMusic(silent = false) {
        if (this.musicTimer) {
          clearInterval(this.musicTimer);
          this.musicTimer = null;
        }
        this.musicPlaying = false;
        this.musicMode = 'none';
        this.musicPaused = false;
        if (!silent) this._rampMusicGain(0.0001, 0.04);
      }
    }

    const sound = new SoundEngine();
    window.__dodgeItPlayCrateSfx = (beat) => {
      sound.init();
      if (beat === 'hit1') sound.playCrateHit(1);
      else if (beat === 'hit2') sound.playCrateHit(2);
      else if (beat === 'shatter') sound.playCrateShatter();
      else if (beat === 'reveal') sound.playCrateReveal();
    };
    // Eagerly start menu music right upon loading (runs at once if autoplay permitted, else hooks onstatechange & first gesture)
    try {
      sound.init();
      if (!sound.muted) sound.startMenuMusic();
    } catch (e) {}

    // =========================================================================
    // 2B. 2D SCREEN FIREWORKS, CANDY-CRUSH CALLOUTS & RUN MEMORY
    // =========================================================================
    const fxCanvas = document.getElementById('fx-canvas');
    const fxCtx = fxCanvas.getContext('2d');
    let fwRockets = [];
    let fwSparks = [];
    let fwQueue = [];
    let fwDirty = false;
    let lastSalvoTime = -99;
    let lastBannerTime = -99;
    let bannerTimer = null;
    let bannerRafId = null;
    const MAX_FW_SPARKS = 140;

    const FW_PALETTES = [
      ['#FDE047', '#F59E0B', '#FEF9C3', '#FB923C'],
      ['#38BDF8', '#7DD3FC', '#A78BFA', '#FFFFFF'],
      ['#F472B6', '#FB7185', '#FDE047', '#FFFFFF'],
      ['#34D399', '#38BDF8', '#FDE047', '#F472B6']
    ];

    function resizeFxCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      fxCanvas.width = Math.floor(window.innerWidth * dpr);
      fxCanvas.height = Math.floor(window.innerHeight * dpr);
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function clearFireworks() {
      fwRockets = [];
      fwSparks = [];
      fwQueue = [];
      if (fwDirty) {
        fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        fwDirty = false;
      }
    }

    function burstFireworkAt(x, y, palette, count = 24, power = 1) {
      sound.playFireworkBurst();
      if (fwSparks.length >= MAX_FW_SPARKS) {
        fwSparks.splice(0, Math.min(fwSparks.length, count + 8));
      }
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
        const spd = (105 + Math.random() * 175) * power;
        const col = palette[i % palette.length];
        fwSparks.push({
          x, y,
          px: x, py: y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          color: col,
          life: 0.52 + Math.random() * 0.34,
          size: 2.0 + Math.random() * 1.8
        });
      }
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const spd = 60 * power;
        fwSparks.push({
          x, y, px: x, py: y,
          vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
          color: '#FFFFFF',
          life: 0.3, size: 2.0
        });
      }
    }

    function launchFirework(targetX, targetY, paletteIdx = 0, count = 24, power = 1) {
      const palette = FW_PALETTES[paletteIdx % FW_PALETTES.length];
      const startX = targetX + (Math.random() - 0.5) * 80;
      const startY = window.innerHeight + 10;
      const flight = 0.24 + Math.random() * 0.1;
      fwRockets.push({
        x: startX, y: startY,
        px: startX, py: startY,
        vx: (targetX - startX) / flight,
        vy: (targetY - startY) / flight,
        t: 0, flight,
        palette, count, power
      });
    }

    function launchFireworkSalvo(tier, force = false) {
      const nowS = performance.now() * 0.001;
      if (!force && nowS - lastSalvoTime < 0.95) return;
      lastSalvoTime = nowS;
      const W = window.innerWidth;
      const H = window.innerHeight;
      const rockets = Math.min(4, 1 + tier);
      for (let i = 0; i < rockets; i++) {
        const side = i % 2 === 0 ? 0.14 + Math.random() * 0.22 : 0.64 + Math.random() * 0.22;
        fwQueue.push({
          delay: i * 0.11,
          tx: W * side,
          ty: H * (0.16 + Math.random() * 0.24),
          paletteIdx: i + tier,
          count: 20 + tier * 3,
          power: 0.9 + tier * 0.06
        });
      }
    }

    function updateAndDrawFireworks(dt) {
      for (let i = fwQueue.length - 1; i >= 0; i--) {
        fwQueue[i].delay -= dt;
        if (fwQueue[i].delay <= 0) {
          const q = fwQueue.splice(i, 1)[0];
          launchFirework(q.tx, q.ty, q.paletteIdx, q.count, q.power);
        }
      }

      if (fwRockets.length === 0 && fwSparks.length === 0) {
        if (fwDirty) {
          fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
          fwDirty = false;
        }
        return;
      }
      fwDirty = true;
      fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      fxCtx.lineCap = 'round';

      for (let i = fwRockets.length - 1; i >= 0; i--) {
        const r = fwRockets[i];
        r.px = r.x; r.py = r.y;
        r.t += dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        fxCtx.globalAlpha = 0.95;
        fxCtx.strokeStyle = r.palette[0];
        fxCtx.lineWidth = 3;
        fxCtx.beginPath();
        fxCtx.moveTo(r.px, r.py);
        fxCtx.lineTo(r.x, r.y);
        fxCtx.stroke();
        if (r.t >= r.flight) {
          burstFireworkAt(r.x, r.y, r.palette, r.count, r.power);
          fwRockets.splice(i, 1);
        }
      }

      for (let i = fwSparks.length - 1; i >= 0; i--) {
        const s = fwSparks[i];
        s.px = s.x; s.py = s.y;
        const drag = Math.pow(0.22, dt);
        s.vx *= drag;
        s.vy = s.vy * drag + 200 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= dt;
        if (s.life <= 0) {
          fwSparks.splice(i, 1);
          continue;
        }
        const alpha = Math.max(0, Math.min(1, s.life / 0.55));
        fxCtx.globalAlpha = alpha;
        fxCtx.strokeStyle = s.color;
        fxCtx.lineWidth = s.size * alpha + 0.7;
        fxCtx.beginPath();
        fxCtx.moveTo(s.px, s.py);
        fxCtx.lineTo(s.x, s.y);
        fxCtx.stroke();
      }
      fxCtx.globalAlpha = 1;
    }

    function clearStreakBanner() {
      if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
      if (bannerRafId !== null) { cancelAnimationFrame(bannerRafId); bannerRafId = null; }
      const banner = document.getElementById('streak-banner');
      if (banner) banner.classList.remove('active');
    }

    function showStreakBanner(word, sub, tier = 1, force = false) {
      const nowS = performance.now() * 0.001;
      if (!force && nowS - lastBannerTime < 0.85) return;
      lastBannerTime = nowS;
      const banner = document.getElementById('streak-banner');
      document.getElementById('sb-word').textContent = word;
      document.getElementById('sb-sub').textContent = sub;
      clearStreakBanner();
      banner.className = `tier-${Math.min(4, Math.max(1, tier))}`;
      bannerRafId = requestAnimationFrame(() => {
        bannerRafId = null;
        banner.classList.add('active');
      });
      bannerTimer = setTimeout(() => { bannerTimer = null; banner.classList.remove('active'); }, 1400);
    }

    let runMemory = {
      bestScore: 0,
      personalBests: { easy: 0, medium: 0, hard: 0 },
      bestRank: '-',
      runs: 0,
      wins: 0,
      lastScore: 0,
      lastRank: '-',
      streak: 0,
      lastDay: 0,
      heatmap: [],
      arenaProgress: { easy: 1, medium: 1, hard: 1 },
      careerScore: 0,
      careerSlots: {
        slate: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        forest: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        sunset: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        office: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        city: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
      }
    };
    const RANK_ORDER = { 'C': 1, 'B': 2, 'A': 3, 'S': 4, 'S+': 5 };
    let serverRivals = null;
    let serverHeatmap = null;
    let toastTimer = null;

    function showToast(msg) {
      const el = document.getElementById('toast');
      if (!el) return;
      if (toastTimer) clearTimeout(toastTimer);
      el.textContent = msg;
      el.classList.add('show');
      toastTimer = setTimeout(() => { toastTimer = null; el.classList.remove('show'); }, 2000);
    }

    function normalizeArenaProgress(rawProg) {
      const base = { easy: 1, medium: 1, hard: 1 };
      if (rawProg && typeof rawProg === 'object') {
        ['easy', 'medium', 'hard'].forEach((k) => {
          const v = parseInt(rawProg[k], 10);
          if (Number.isFinite(v)) base[k] = Math.max(1, Math.min(5, v));
        });
      }
      return base;
    }

    function unlockNextArenaLevel(tier = currentGameLevel, clearedLevel = currentArenaLevel) {
      runMemory.arenaProgress = normalizeArenaProgress(runMemory.arenaProgress);
      const nextLvl = Math.max(runMemory.arenaProgress[tier] || 1, Math.min(5, Math.round(clearedLevel) + 1));
      runMemory.arenaProgress[tier] = nextLvl;
    }

    function loadMemory() {
      // Streak, bestScore, and arenaProgress are hydrated from server user:{name} via GET /api/init.
      runMemory.arenaProgress = normalizeArenaProgress(runMemory.arenaProgress);
      ['easy', 'medium', 'hard'].forEach((k) => {
        selectedArenaLevels[k] = Math.max(1, Math.min(selectedArenaLevels[k] || 1, getUnlockedArenaLevel(k)));
      });
      currentArenaLevel = selectedArenaLevels[currentGameLevel] || 1;
      renderMemoryUI();
    }

    function saveRunMemory(score, rank, victory) {
      runMemory.runs += 1;
      if (victory) runMemory.wins += 1;
      if (runMemory.lastDay === TODAY_UTC_INDEX - 1) runMemory.streak = (runMemory.streak || 0) + 1;
      else if (runMemory.lastDay !== TODAY_UTC_INDEX) runMemory.streak = 1;
      runMemory.lastDay = TODAY_UTC_INDEX;
      runMemory.lastScore = score;
      runMemory.lastRank = rank;
      if (!runMemory.personalBests) runMemory.personalBests = { easy: 0, medium: 0, hard: 0 };
      if (score > (runMemory.personalBests[currentGameLevel] || 0)) {
        runMemory.personalBests[currentGameLevel] = score;
      }
      runMemory.bestScore = Math.max(
        runMemory.bestScore || 0,
        runMemory.personalBests.easy || 0,
        runMemory.personalBests.medium || 0,
        runMemory.personalBests.hard || 0
      );
      if ((RANK_ORDER[rank] || 0) > (RANK_ORDER[runMemory.bestRank] || 0)) {
        runMemory.bestRank = rank;
      }
      renderMemoryUI();
    }

    function recordLocalDeath(x, z) {
      const pt = { x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) };
      if (!Array.isArray(runMemory.heatmap)) runMemory.heatmap = [];
      runMemory.heatmap.push(pt);
      if (runMemory.heatmap.length > 40) runMemory.heatmap.shift();
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'DEATH_POINT', day: DAILY_NUM, ...pt }, '*');
      }
    }

    function renderDailyMetaUI() {
      const dailyTh = THEMES[DAILY_THEME_KEY] || THEMES.slate;
      const activeTh = THEMES[currentThemeKey] || dailyTh;
      const startBadge = document.getElementById('start-badge');
      if (startBadge) startBadge.textContent = `DAILY #${DAILY_NUM} · ${activeTh.name.toUpperCase()} BOSS`;
      const btnPlay = document.getElementById('btn-play');
      if (btnPlay) btnPlay.textContent = 'PLAY';
      const themePill = document.getElementById('daily-theme-pill');
      if (themePill) {
        themePill.textContent = `Theme: ${dailyTh.name}`;
      }
      const seedPill = document.getElementById('daily-seed-pill');
      if (seedPill) {
        seedPill.innerHTML = '';
        seedPill.append('SEED ');
        const accent = document.createElement('span');
        accent.className = 'meta-accent';
        accent.textContent = String(DAILY_SEED);
        seedPill.appendChild(accent);
      }
      const userPill = document.getElementById('daily-user-pill');
      if (userPill) {
        if (serverUsername) {
          userPill.className = 'daily-meta-pill user-pill';
          userPill.textContent = serverUsername;
        } else {
          userPill.className = 'daily-meta-pill guest-pill';
          userPill.textContent = 'Log in to save score';
        }
      }
      const winnerPill = document.getElementById('daily-winner-pill');
      if (winnerPill) {
        if (typeof yesterdayWinnerInfo !== 'undefined' && yesterdayWinnerInfo && yesterdayWinnerInfo.username) {
          winnerPill.classList.remove('is-hidden');
          winnerPill.textContent = `#${yesterdayWinnerInfo.day} winner: ${yesterdayWinnerInfo.username} (${Number(yesterdayWinnerInfo.score || 0).toLocaleString()})`;
        } else {
          winnerPill.classList.add('is-hidden');
          winnerPill.textContent = '';
        }
      }
      const statusPill = document.getElementById('daily-mode-status-pill');
      if (statusPill) {
        const isCareerOnly = typeof isDailyAttemptedForTier === 'function' && isDailyAttemptedForTier(currentGameLevel);
        statusPill.classList.toggle('career-only', isCareerOnly);
        statusPill.textContent = isCareerOnly
          ? 'Daily points off · career points only'
          : 'Daily points on · counts for daily';
      }
    }

    function renderMemoryUI() {
      const leftEl = document.getElementById('start-mem-left');
      const rightEl = document.getElementById('start-mem-right');
      if (!leftEl || !rightEl) return;
      const tierBest = runMemory.personalBests ? (runMemory.personalBests[currentGameLevel] || 0) : runMemory.bestScore;
      const displayBest = Math.max(tierBest || 0, runMemory.bestScore || 0);
      if (runMemory.runs > 0 || runMemory.careerScore > 0 || displayBest > 0) {
        const tierName = currentGameLevel.charAt(0).toUpperCase() + currentGameLevel.slice(1);
        leftEl.innerHTML = `<span>Best (${tierName}) <strong>${(tierBest || 0).toLocaleString()}</strong></span>`;
        rightEl.innerHTML =
          `<span>Career <strong>${(runMemory.careerScore || 0).toLocaleString()}</strong></span>` +
          `<span>Streak <strong>${runMemory.streak || 0}d</strong></span>` +
          `<span>Runs <strong>${runMemory.runs}</strong></span>`;
        leftEl.classList.add('show');
        rightEl.classList.add('show');
      } else {
        leftEl.classList.remove('show');
        rightEl.classList.remove('show');
      }
    }

    // =========================================================================
    // 3. THREE.JS SCENE & LIGHTING
    // =========================================================================
    const container = document.getElementById('canvas-container');
    const labelsLayer = document.getElementById('world-labels');
    const soloYouTagEl = document.createElement('div');
    soloYouTagEl.className = 'bot-tag solo-you-tag';
    soloYouTagEl.innerHTML = '<div class="bot-name">▼ YOU</div>';
    soloYouTagEl.style.opacity = '0';
    if (labelsLayer) labelsLayer.appendChild(soloYouTagEl);

    const scene = new THREE.Scene();
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

    const vfx = createStylizedVfx(THREE, scene);

    const camera = new THREE.OrthographicCamera(-16, 16, 16, -16, 0.1, 150);
    const perspCamera = new THREE.PerspectiveCamera(76, Math.max(0.5, window.innerWidth / Math.max(1, window.innerHeight)), 0.1, 260);
    scene.add(perspCamera);

    // 1st-person view-model anchor for equipped Brawl weapons
    const fpWeaponAnchor = new THREE.Group();
    fpWeaponAnchor.position.set(0.46, -0.36, -0.78);
    fpWeaponAnchor.visible = false;
    perspCamera.add(fpWeaponAnchor);

    function renderFrame(activeCam) {
      renderer.render(scene, activeCam);
    }

    const camFollow = { y: 0, recoilY: 0, recoilVel: 0, fovOffset: 0 };
    const playerSquash = { x: 1, y: 1, z: 1 };
    let povMode = 'top';
    let povYaw = Math.PI;
    let povPitch = -0.18;
    let povDragActive = false;

    function getActiveCamera() {
      if ((gameState === 'PLAYING' || gameState === 'FALLING') && povMode !== 'top') {
        return perspCamera;
      }
      return camera;
    }

    function releasePovPointerLock() {
      povDragActive = false;
      try {
        if (document.pointerLockElement === renderer.domElement && typeof document.exitPointerLock === 'function') {
          document.exitPointerLock();
        }
      } catch (e) {}
    }

    function setEscPointerHint(visible) {
      const el = document.getElementById('esc-pointer-hint');
      if (!el) return;
      if (visible) {
        releasePovPointerLock();
        try {
          if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
            document.exitPointerLock();
          }
        } catch (e) {}
        el.classList.add('show');
      } else {
        el.classList.remove('show');
      }
    }

    function syncPovUI() {
      const label = povMode === 'third' ? 'POV: 3RD' : povMode === 'first' ? 'POV: 1ST' : 'POV: TOP';
      const btn = document.getElementById('btn-pov-toggle');
      if (btn) btn.textContent = label;
      document.body.dataset.pov = povMode;
      document.querySelectorAll('[data-pov-mode]').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-pov-mode') === povMode);
      });
    }

    function setPovMode(nextMode) {
      if (nextMode !== 'top' && nextMode !== 'third' && nextMode !== 'first') return;
      povMode = nextMode;
      perspCamera.fov = povMode === 'first' ? 94 : 76;
      if (povMode === 'first') povPitch = -0.10;
      else if (povMode === 'third') povPitch = -0.18;
      perspCamera.updateProjectionMatrix();
      if (povMode === 'top') releasePovPointerLock();
      syncPovUI();
    }

    function cyclePovMode() {
      const order = ['top', 'third', 'first'];
      const idx = order.indexOf(povMode);
      setPovMode(order[(idx + 1) % order.length]);
    }

    function projectWorldToScreen(x, y, z) {
      const cam = getActiveCamera();
      _projVec.set(x, y, z).project(cam);
      if (!Number.isFinite(_projVec.x) || !Number.isFinite(_projVec.y) || _projVec.z < -1 || _projVec.z > 1) {
        return null;
      }
      return {
        x: (_projVec.x * 0.5 + 0.5) * window.innerWidth,
        y: (-_projVec.y * 0.5 + 0.5) * window.innerHeight
      };
    }

    function markContenderEliminated(ent) {
      if (!ent || !coopSession || !coopSession.isBrawl) return;
      if (typeof ent.elimOrder === 'number' && ent.elimOrder > 0) return;
      coopSession.elimCounter = (coopSession.elimCounter || 0) + 1;
      ent.elimOrder = coopSession.elimCounter;
      ent.eliminatedAt = elapsed;
    }

    function getAliveSpectateCandidates() {
      if (!coopSession || !coopSession.isBrawl) return [];
      const list = [];
      coopSession.humans.forEach((h) => {
        if (!h.isLocal && h.alive && !h.falling) list.push({ id: h.username, name: h.username, ent: h, isBot: false });
      });
      bots.forEach((b, idx) => {
        if (b.alive && !b.falling) list.push({ id: `bot_${idx}`, name: b.name, ent: b, isBot: true });
      });
      return list;
    }

    let hiddenSpectateMesh = null;
    function restoreSpectateMesh() {
      if (hiddenSpectateMesh) {
        hiddenSpectateMesh.visible = true;
        hiddenSpectateMesh = null;
      }
    }

    function getSpectateTargetOrPlayer() {
      if (!coopSession || !coopSession.isBrawl) {
        restoreSpectateMesh();
        return player;
      }
      const lh = getLocalHuman();
      if (lh && (lh.alive || lh.falling)) {
        restoreSpectateMesh();
        return player;
      }
      const cands = getAliveSpectateCandidates();
      if (cands.length === 0) {
        restoreSpectateMesh();
        return player;
      }
      let chosen = cands.find((c) => c.id === coopSession.spectateTargetId);
      if (!chosen) {
        chosen = cands[0];
        coopSession.spectateTargetId = chosen.id;
        emitBrawlSpectateHud();
      }
      return chosen.ent;
    }

    function cycleBrawlSpectate() {
      if (!coopSession || !coopSession.isBrawl) return;
      const cands = getAliveSpectateCandidates();
      if (cands.length === 0) return;
      const curIdx = cands.findIndex((c) => c.id === coopSession.spectateTargetId);
      coopSession.spectateTargetId = cands[(curIdx + 1) % cands.length].id;
      emitBrawlSpectateHud();
    }

    function emitBrawlSpectateHud() {
      if (typeof hooks.onBrawlSpectateHud !== 'function') return;
      if (!coopSession || !coopSession.isBrawl || coopSession.ended || coopSession.localPersonalEnded) {
        hooks.onBrawlSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
        return;
      }
      const lh = getLocalHuman();
      const localDead = Boolean(lh && !lh.alive && !lh.falling);
      if (!localDead) {
        hooks.onBrawlSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
        return;
      }
      const cands = getAliveSpectateCandidates();
      let chosen = cands.find((c) => c.id === coopSession.spectateTargetId) || cands[0] || null;
      if (chosen) coopSession.spectateTargetId = chosen.id;
      const anyHumanAlive = coopSession.humans.some((h) => h.alive || h.falling);
      hooks.onBrawlSpectateHud({
        active: true,
        targetName: chosen ? chosen.name : 'ARENA',
        anyHumanAlive
      });
    }

    function buildLocalBrawlPersonalResult(overridePlacement = null) {
      const lh = getLocalHuman();
      const mode = coopSession?.brawlMode || 'solos';
      const theme = currentThemeKey;
      const username = (lh && lh.username) || coopSession?.localUsername || 'Player';
      const totalPlayers = Math.max(1, (coopSession ? coopSession.humans.length : 1) + bots.length);
      let placement = overridePlacement;
      if (placement === null) {
        let aliveNow = 0;
        if (coopSession) {
          coopSession.humans.forEach((h) => {
            if (h !== lh && h.alive && !h.falling) aliveNow++;
          });
        }
        bots.forEach((b) => {
          if (b.alive && !b.falling) aliveNow++;
        });
        placement = Math.max(1, Math.min(totalPlayers, aliveNow + 1));
      }
      const survivedSec = Number(((lh && (lh.eliminatedAt || lh.survived)) || elapsed).toFixed(1));
      const ko = (lh && lh.ringOuts) || 0;
      const score = Math.round((((lh && lh.score) || 0) + Math.round(survivedSec * 10)) * getScoreMultiplier());
      const damageDealt = Math.max(player.brawlDamageDealt || 0, ko * 100);
      const playerColorHex = '#' + (THEMES[theme]?.playerColor || 0x38BDF8).toString(16).padStart(6, '0');
      return {
        mode,
        theme,
        username,
        placement,
        totalPlayers,
        survivedSec,
        ko,
        score,
        damageDealt,
        playerColorHex,
        telemetry: brawlSession ? {
          matchId: brawlSession.matchId,
          mode,
          theme,
          placement,
          totalPlayers,
          ko,
          survivedSec,
          score,
          isWinner: placement === 1,
          bountyKos: brawlSession.bountyKos || 0,
          skillStats: brawlSession.skillStats || {},
          weaponStats: brawlSession.weaponStats || {},
          padUses: brawlSession.padUses || 0,
          absorbHits: brawlSession.absorbHits || 0,
          edgeClutches: brawlSession.edgeClutches || 0,
          grazes: player.grazes || 0,
          noShieldLost: (player.shields || 0) >= 3,
          secretTriggers: Array.isArray(brawlSession.secretTriggers) ? brawlSession.secretTriggers.slice() : []
        } : undefined
      };
    }

    function finishBrawlSpectateEarly() {
      if (!coopSession || !coopSession.isBrawl || coopSession.ended || coopSession.localPersonalEnded) return;
      const lh = getLocalHuman();
      if (!lh || lh.alive || lh.falling) return;

      const res = buildLocalBrawlPersonalResult(null);
      coopSession.localPersonalEnded = true;
      sound.stopMusic();
      releasePovPointerLock();
      emitBrawlSpectateHud();

      if (typeof hooks.onBrawlPersonalResult === 'function') {
        hooks.onBrawlPersonalResult(res);
      }
    }

    const BASE_CAM_POS = new THREE.Vector3(0, 27, 21);
    let homeStage = 'hero'; // 'hero' (44deg tilted boss front landing) | 'setup' (full map-select view)
    let inspectMode = false;
    let inspectReturnStage = 'hero';
    const camAnim = { azim: -0.58, elev: 0.14, dist: 20.0, tx: 0, ty: 2.60, tz: 0, halfH: 4.85 };
    document.documentElement.dataset.state = 'START';
    document.documentElement.dataset.homeStage = 'hero';

    function getPlayHalfH(aspect, outerR) {
      const envPushCam = Math.max(0, outerR - 13.4);
      const baseFrustumH = aspect < 1 ? 18.0 / aspect : 16.2;
      const frustumH = baseFrustumH + envPushCam * 0.44;
      const baseH = Math.max(14.5, Math.min(frustumH, 30.0));
      const tallGuard = outerR > 23.0 ? outerR * 0.80 + 3.6 : 0;
      return Math.max(baseH, tallGuard, (outerR + 3.2) / Math.max(0.55, aspect));
    }

    function getHeroPose(t = 0) {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const aspect = w / h;
      const heroH = aspect < 1 ? 5.2 / Math.max(0.78, aspect) : 4.85;
      return {
        azim: -0.58 + Math.sin(t * 0.36) * 0.16,
        elev: 0.14,
        dist: 20.0,
        tx: 0,
        ty: 2.60,
        tz: 0,
        halfH: heroH
      };
    }

    function getMenuCamPose(t) {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const aspect = w / h;
      const outerR = (typeof getArenaLevelSpec === 'function' && typeof currentArenaLevel !== 'undefined')
          ? getArenaLevelSpec(currentArenaLevel).outerR
          : 22.2;
      if (!inspectMode && homeStage === 'hero') {
        return getHeroPose(t);
      }
      if (inspectMode) {
        return {
          azim: 0,
          elev: Math.atan2(27, 21),
          dist: 34.2,
          tx: 0,
          ty: 0,
          tz: 0,
          halfH: getPlayHalfH(aspect, outerR)
        };
      }
      // Setup stage uses the exact Inspect / Gameplay aspect ratio & zoom (no extra zoom out!)
      return {
        azim: 0,
        elev: Math.atan2(27, 21),
        dist: 34.2,
        tx: 0,
        ty: 0,
        tz: 1.6,
        halfH: getPlayHalfH(aspect, outerR)
      };
    }

    function applyOrthoFrustum(halfH) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w <= 0 || h <= 0) return;
      const aspect = w / h;
      const halfW = halfH * aspect;
      camera.left = -halfW;
      camera.right = halfW;
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.updateProjectionMatrix();
    }

    function updateHomeStageUI() {
      document.documentElement.dataset.homeStage = homeStage;
      document.documentElement.dataset.state = gameState;
      try {
        if (playerGroup) playerGroup.visible = (gameState === 'PLAYING' || gameState === 'FALLING');
        if (bossGroup) bossGroup.visible = true;
      } catch (e) {}
    }

    function snapCamToPose(pose) {
      camAnim.azim = pose.azim;
      camAnim.elev = pose.elev;
      camAnim.dist = pose.dist;
      camAnim.tx = pose.tx;
      camAnim.ty = pose.ty;
      camAnim.tz = pose.tz;
      camAnim.halfH = pose.halfH;
      const ch = Math.cos(pose.elev);
      camera.position.set(
        pose.tx + Math.sin(pose.azim) * ch * pose.dist,
        pose.ty + Math.sin(pose.elev) * pose.dist,
        pose.tz + Math.cos(pose.azim) * ch * pose.dist
      );
      camera.lookAt(pose.tx, pose.ty, pose.tz);
      applyOrthoFrustum(pose.halfH);
    }

    function resizeCamera() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w <= 0 || h <= 0) return;
      const aspect = w / h;
      const outerR = (typeof getArenaLevelSpec === 'function' && typeof currentArenaLevel !== 'undefined')
          ? getArenaLevelSpec(currentArenaLevel).outerR
          : 22.2;
      const inStart = (gameState === 'START');
      const halfH = inStart ? camAnim.halfH : getPlayHalfH(aspect, outerR);
      applyOrthoFrustum(halfH);
      perspCamera.aspect = aspect;
      perspCamera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (window.fxMat) window.fxMat.uniforms.uH.value = h * 0.55;
      resizeFxCanvas();
    }
    snapCamToPose(getHeroPose(0));
    resizeCamera();
    snapCamToPose(getHeroPose(0));
    syncPovUI();
    window.addEventListener('resize', resizeCamera);
    loadMemory();

    const hemiLight = new THREE.HemisphereLight(0xE2E8F0, 0x1E293B, 0.85);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xF8FAFC, 1.08);
    dirLight.position.set(16, 32, 14);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.near = 5;
    dirLight.shadow.camera.far = 96;
    const sh = 44;
    dirLight.shadow.camera.left = -sh;
    dirLight.shadow.camera.right = sh;
    dirLight.shadow.camera.top = sh;
    dirLight.shadow.camera.bottom = -sh;
    dirLight.shadow.bias = -0.0004;
    dirLight.shadow.normalBias = 0.03;
    scene.add(dirLight);

    const centerGlow = new THREE.PointLight(0xF43F5E, 0.9, 16);
    centerGlow.position.set(0, 3.2, 0);
    scene.add(centerGlow);

    // =========================================================================
    // 4. 5 SWITCHABLE 3D BACKGROUND & ARENA PRESETS
    // =========================================================================
    const THEMES = {
      slate: {
        name: 'Slate',
        cssBg: 'radial-gradient(circle at 50% 35%, #232A3A 0%, #191F2C 72%, #111520 100%)',
        fogColor: 0x161B26,
        fogDensity: 0.0042,
        hemiSky: 0x7E8DA6, hemiGround: 0x0E131E, hemiInt: 0.58,
        dirColor: 0xDCE4F2, dirInt: 0.72,
        ringColors: [0x586680, 0x4E5B74, 0x455168, 0x3D485E],
        swatchColors: [0x3D4B63, 0x22D3EE, 0xE8E4DA],
        trimColor: 0x1A202E,
        playerColor: 0xE8E4DA, playerEmissive: 0x7FA3B8,
        bossColor: 0x1E293B, bossRing1: 0xE2E8F0,
        heatmapBg: '#0F172A',
        heatmapRings: ['#334155', '#3B495E', '#475569', '#526075']
      },
      forest: {
        name: 'Forest',
        cssBg: 'linear-gradient(180deg, #0F766E 0%, #0E7490 55%, #155E75 100%)',
        fogColor: 0x0E7490,
        fogDensity: 0.004,
        hemiSky: 0xE2F8F5, hemiGround: 0x365314, hemiInt: 0.80,
        dirColor: 0xFFFBEB, dirInt: 0.85,
        ringColors: [0xFFF4E4, 0xF5E7D2, 0xEADAC0, 0xDFCFAF],
        swatchColors: [0x65A30D, 0xB88B54, 0x0891B2],
        trimColor: 0x78350F,
        playerColor: 0xFFFFFF, playerEmissive: 0x0284C7,
        bossColor: 0x292524, bossRing1: 0xFDE047,
        heatmapBg: '#14532D',
        heatmapRings: ['#78350F', '#92400E', '#B48850', '#C99E67']
      },
      sunset: {
        name: 'Sunset',
        cssBg: 'linear-gradient(180deg, #42170D 0%, #6E2511 52%, #923112 100%)',
        fogColor: 0x5A2012,
        fogDensity: 0.004,
        hemiSky: 0xFFE7B8, hemiGround: 0x451A03, hemiInt: 0.76,
        dirColor: 0xFFE6C2, dirInt: 0.82,
        ringColors: [0xFBE4C0, 0xF2D4A6, 0xE7C28C, 0xDBAE72],
        swatchColors: [0xEA580C, 0xF59E0B, 0xF5F0E6],
        trimColor: 0x7C2D12,
        playerColor: 0xF6F1E7, playerEmissive: 0xE8C27A,
        bossColor: 0x27121E, bossRing1: 0xFDE047,
        heatmapBg: '#451A03',
        heatmapRings: ['#7C2D12', '#B45309', '#D97706', '#F59E0B']
      },
      office: {
        name: 'Office',
        cssBg: 'linear-gradient(180deg, #F6CF92 0%, #D99B52 55%, #8B6947 100%)',
        fogColor: 0xDFB074,
        fogDensity: 0.003,
        hemiSky: 0xFFF7ED, hemiGround: 0x64748B, hemiInt: 0.82,
        dirColor: 0xFFFBEB, dirInt: 0.76,
        ringColors: [0x9BAAC0, 0x90A0B6, 0x8596AD, 0x7A8CA3],
        swatchColors: [0x64748B, 0xD6A77A, 0x38BDF8],
        trimColor: 0xB47B48,
        playerColor: 0x0284C7, playerEmissive: 0x0369A1,
        bossColor: 0x1E293B, bossRing1: 0xD6A77A,
        heatmapBg: '#CBD5E1',
        heatmapRings: ['#475569', '#64748B', '#94A3B8', '#CBD5E1']
      },
      city: {
        name: 'Retro City',
        cssBg: 'linear-gradient(180deg, #060916 0%, #0B1228 55%, #16163B 100%)',
        fogColor: 0x090F22,
        fogDensity: 0.0038,
        hemiSky: 0xE2E8F0, hemiGround: 0x172554, hemiInt: 0.78,
        dirColor: 0xF8FAFC, dirInt: 0.85,
        ringColors: [0xA4AEBF, 0x9CA6B8, 0x949EB0, 0x8C96A8],
        swatchColors: [0x334155, 0xF59E0B, 0x38BDF8],
        trimColor: 0xD97706,
        playerColor: 0xEDE7DA, playerEmissive: 0x38BDF8,
        bossColor: 0x18181B, bossRing1: 0xFACC15,
        heatmapBg: '#0F172A',
        heatmapRings: ['#1E293B', '#334155', '#475569', '#64748B']
      }
    };

    const voxelTexCache = {};
    function getVoxelTex(baseHex, kind) {
      const k = baseHex + '_' + kind;
      if (voxelTexCache[k]) return voxelTexCache[k];
      const S = 32;
      const cvs = document.createElement('canvas');
      cvs.width = S; cvs.height = S;
      const ctx = cvs.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      const c = new THREE.Color(baseHex);
      const r0 = Math.round(c.r * 255), g0 = Math.round(c.g * 255), b0 = Math.round(c.b * 255);
      const rgb = (dr, dg, db) => `rgb(${Math.max(0, Math.min(255, r0 + dr))},${Math.max(0, Math.min(255, g0 + dg))},${Math.max(0, Math.min(255, b0 + db))})`;
      ctx.fillStyle = rgb(0, 0, 0);
      ctx.fillRect(0, 0, S, S);
      // Soft outer voxel rim highlight/shadow (subtle, never harsh black cages on grass/cliffs!)
      const rimLo = kind === 'grass' ? -6 : -10;
      const rimHi = kind === 'grass' ? 8 : 12;
      ctx.fillStyle = rgb(rimHi, rimHi, rimHi);
      ctx.fillRect(0, 0, S, 1);
      ctx.fillRect(0, 0, 1, S);
      ctx.fillStyle = rgb(rimLo, rimLo, rimLo);
      ctx.fillRect(0, S - 1, S, 1);
      ctx.fillRect(S - 1, 0, 1, S);
      if (kind === 'stone' || kind === 'rock') {
        for (let y = 2; y < S - 2; y += 4) {
          for (let x = 2; x < S - 2; x += 4) {
            const h = (x * 7 + y * 13) % 5;
            if (h === 0) { ctx.fillStyle = rgb(-8, -8, -8); ctx.fillRect(x, y, 4, 4); }
            else if (h === 3) { ctx.fillStyle = rgb(8, 8, 8); ctx.fillRect(x, y, 4, 4); }
          }
        }
        ctx.fillStyle = rgb(-14, -14, -14);
        ctx.fillRect(0, 15, S, 1);
        ctx.fillRect(15, 0, 1, 15);
      } else if (kind === 'grass') {
        for (let y = 2; y < S - 2; y += 4) {
          for (let x = 2; x < S - 2; x += 4) {
            if (((x * 11 + y * 17) % 4) === 0) {
              ctx.fillStyle = rgb(10, 14, 5);
              ctx.fillRect(x, y, 4, 4);
            } else if (((x * 5 + y * 23) % 7) === 0) {
              ctx.fillStyle = rgb(-8, -6, -4);
              ctx.fillRect(x, y, 4, 4);
            }
          }
        }
      } else if (kind === 'wood') {
        for (let y = 2; y < S - 2; y += 4) {
          ctx.fillStyle = y % 8 === 2 ? rgb(10, 8, 4) : rgb(-8, -6, -3);
          ctx.fillRect(2, y, S - 4, 3);
        }
      } else if (kind === 'marble') {
        ctx.fillStyle = rgb(-14, -12, -10);
        for (let y = 4; y < S - 4; y += 8) ctx.fillRect(4, y, S - 8, 1);
      } else if (kind === 'obsidian') {
        for (let y = 2; y < S - 2; y += 4) {
          for (let x = 2; x < S - 2; x += 4) {
            if (((x * 19 + y * 7) % 6) === 0) {
              ctx.fillStyle = rgb(-8, -8, -6);
              ctx.fillRect(x, y, 4, 4);
            }
          }
        }
      } else if (kind === 'window') {
        ctx.fillStyle = '#38BDF8';
        for (let y = 4; y < S - 4; y += 8) {
          for (let x = 4; x < S - 4; x += 6) {
            ctx.fillStyle = ((x + y) % 10 === 0) ? '#60A5FA' : (((x * 3 + y) % 5 === 0) ? '#0F172A' : '#22D3EE');
            ctx.fillRect(x, y, 4, 4);
          }
        }
      }
      const tex = new THREE.CanvasTexture(cvs);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      voxelTexCache[k] = tex;
      return tex;
    }

    let lavaRiverTexCache = null;
    function getLavaRiverTex() {
      if (lavaRiverTexCache) return lavaRiverTexCache;
      const W = 512, H = 512;
      const cvs = document.createElement('canvas');
      cvs.width = W; cvs.height = H;
      const ctx = cvs.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      const grad = ctx.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0.0,  '#D9480F');
      grad.addColorStop(0.24, '#EA580C');
      grad.addColorStop(0.42, '#FF6D00');
      grad.addColorStop(0.50, '#FF9E00');
      grad.addColorStop(0.58, '#FF6D00');
      grad.addColorStop(0.76, '#EA580C');
      grad.addColorStop(1.0,  '#D9480F');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 42; i++) {
        const y = (i * 13) % H;
        const x = 130 + Math.sin(i * 1.3) * 85;
        ctx.fillStyle = i % 3 === 0 ? '#FFD166' : '#FF8500';
        ctx.fillRect(Math.floor(x), y, 44 + (i % 5) * 14, 6);
      }
      const tex = new THREE.CanvasTexture(cvs);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      lavaRiverTexCache = tex;
      return tex;
    }

    let waterfallTexCache = null;
    function getWaterfallTex() {
      if (waterfallTexCache) return waterfallTexCache;
      const S = 32;
      const cvs = document.createElement('canvas');
      cvs.width = S; cvs.height = S;
      const ctx = cvs.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#14B8A6';
      ctx.fillRect(0, 0, S, S);
      for (let x = 0; x < S; x += 2) {
        const col = x % 6 === 0 ? '#E0F2FE' : (x % 4 === 0 ? '#67E8F9' : '#2DD4BF');
        ctx.fillStyle = col;
        ctx.fillRect(x, 0, 2, S);
        if (x % 6 === 2) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(x, (x * 7) % S, 2, 6);
        }
      }
      const tex = new THREE.CanvasTexture(cvs);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      waterfallTexCache = tex;
      return tex;
    }

    const pixelArenaTexCache = {};
    function getPixelArenaTex(key) {
      if (pixelArenaTexCache[key]) return pixelArenaTexCache[key];
      const S = 128;
      const cvs = document.createElement('canvas');
      cvs.width = S; cvs.height = S;
      const ctx = cvs.getContext('2d');
      ctx.imageSmoothingEnabled = false;

      if (key === 'forest') {
        // Warm honey-oak floorboards + crisp stone curb border (128x128 pixel art matching Sheet 1 Panel 2!)
        ctx.fillStyle = '#C89253';
        ctx.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y += 8) {
          ctx.fillStyle = y % 16 === 0 ? '#D4A163' : '#BD8649';
          ctx.fillRect(0, y, S, 7);
          ctx.fillStyle = '#8B5A2B';
          ctx.fillRect(0, y + 7, S, 1);
          const seamX = ((y * 13) % 48) + 18;
          ctx.fillRect(seamX, y, 1, 7);
          ctx.fillRect((seamX + 64) % S, y, 1, 7);
        }
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            const dx = Math.abs(x - 63.5), dy = Math.abs(y - 63.5);
            const octDist = Math.max(dx, dy, (dx + dy) * 0.7071);
            if (octDist >= 49.5) {
              ctx.fillStyle = ((x >> 2) + (y >> 2)) % 3 === 0 ? '#6E7870' : '#858E85';
              ctx.fillRect(x, y, 1, 1);
              if (((x >> 1) * 13 + (y >> 1) * 29) % 13 === 0) {
                ctx.fillStyle = '#4D7C0F';
                ctx.fillRect(x, y, 1, 1);
              }
            }
          }
        }
      } else if (key === 'sunset') {
        // Warm carved golden sandstone + deep Greek-key meander border (matching Sheet 1 Panel 3!)
        ctx.fillStyle = '#D99B58';
        ctx.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            const dx = Math.abs(x - 63.5), dy = Math.abs(y - 63.5);
            const octDist = Math.max(dx, dy, (dx + dy) * 0.7071);
            if (octDist >= 47.0 && octDist <= 56.5) {
              const u = x % 8, v = y % 8;
              const gk = (v === 1 && u >= 1 && u <= 6) || (u === 6 && v >= 1 && v <= 6) || (v === 6 && u >= 2 && u <= 6) || (u === 2 && v >= 3 && v <= 6) || (v === 3 && u >= 2 && u <= 4);
              ctx.fillStyle = gk ? '#8C4319' : '#CE8B45';
              ctx.fillRect(x, y, 1, 1);
            } else if (Math.abs(octDist - 46.5) < 0.9 || Math.abs(octDist - 29.0) < 0.8) {
              ctx.fillStyle = '#9C5221';
              ctx.fillRect(x, y, 1, 1);
            } else if (((x >> 3) + (y >> 3)) % 2 === 0) {
              ctx.fillStyle = '#E0A665';
              ctx.fillRect(x, y, 1, 1);
            }
          }
        }
      } else if (key === 'city') {
        // Crisp matte dark-slate helipad + clean white dashed octo ring + bold pixel "H"
        ctx.fillStyle = '#424E63';
        ctx.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            const dx = Math.abs(x - 63.5), dy = Math.abs(y - 63.5);
            const octDist = Math.max(dx, dy, (dx + dy) * 0.7071);
            if (Math.abs(octDist - 38.0) < 1.1 && (((Math.floor(Math.atan2(y - 63.5, x - 63.5) * 8)) & 1) === 0)) {
              ctx.fillStyle = '#F1F5F9';
              ctx.fillRect(x, y, 1, 1);
            } else if ((x * 17 + y * 31) % 37 === 0) {
              ctx.fillStyle = '#384357';
              ctx.fillRect(x, y, 1, 1);
            }
          }
        }
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(51, 45, 6, 38);
        ctx.fillRect(71, 45, 6, 38);
        ctx.fillRect(57, 61, 14, 6);
      } else if (key === 'office') {
        // Clean brushed slate-gray conference tiles (Sheet 2 Panel 1)
        ctx.fillStyle = '#5D6D84';
        ctx.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            if ((x % 16 === 0) || (y % 16 === 0)) {
              ctx.fillStyle = '#4E5D72';
              ctx.fillRect(x, y, 1, 1);
            } else if (((x >> 4) + (y >> 4)) % 2 === 0) {
              ctx.fillStyle = '#687992';
              ctx.fillRect(x, y, 1, 1);
            }
          }
        }
      } else {
        // Smooth matte charcoal-blue slab (#364054) with 3 crisp dark concentric octagon grooves (Image 2 Top)
        ctx.fillStyle = '#364054';
        ctx.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            const dx = Math.abs(x - 63.5), dy = Math.abs(y - 63.5);
            const octDist = Math.max(dx, dy, (dx + dy) * 0.7071);
            if (Math.abs(octDist - 46.5) < 1.2 || Math.abs(octDist - 31.0) < 1.2 || Math.abs(octDist - 19.0) < 1.2) {
              ctx.fillStyle = '#1E2432';
              ctx.fillRect(x, y, 1, 1);
            } else if (octDist < 19.0) {
              ctx.fillStyle = '#3C475E';
              ctx.fillRect(x, y, 1, 1);
            } else if (octDist < 31.0) {
              ctx.fillStyle = '#364054';
              ctx.fillRect(x, y, 1, 1);
            } else if (octDist < 46.5) {
              ctx.fillStyle = '#323B4E';
              ctx.fillRect(x, y, 1, 1);
            }
          }
        }
      }

      const tex = new THREE.CanvasTexture(cvs);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.repeat.set(1 / 27.2, 1 / 27.2);
      tex.offset.set(0.5, 0.5);
      pixelArenaTexCache[key] = tex;
      return tex;
    }

    const pixelBillboardCache = [];
    function getPixelBillboardTex(idx) {
      if (pixelBillboardCache[idx]) return pixelBillboardCache[idx];
      const cvs = document.createElement('canvas');
      cvs.width = 32; cvs.height = 20;
      const ctx = cvs.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      const palettes = [
        ['#1E1B4B', '#F472B6', '#38BDF8'],
        ['#0F172A', '#22D3EE', '#FACC15'],
        ['#311042', '#FB7185', '#FDE047']
      ];
      const [bg, c1, c2] = palettes[idx % 3];
      ctx.fillStyle = bg; ctx.fillRect(0, 0, 32, 20);
      ctx.strokeStyle = c1; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 30, 18);
      ctx.fillStyle = c2;
      for (let x = 4; x < 28; x += 4) {
        const bh = 4 + ((x * 3 + idx * 5) % 10);
        ctx.fillRect(x, 16 - bh, 2, bh);
      }
      ctx.fillStyle = c1; ctx.fillRect(5, 4, 14, 2);
      const tex = new THREE.CanvasTexture(cvs);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      pixelBillboardCache[idx] = tex;
      return tex;
    }

    const envGroup = new THREE.Group();
    scene.add(envGroup);

    const _outlineMatDark = new THREE.LineBasicMaterial({ color: 0x0F172A, transparent: true, opacity: 0.48 });
    const _outlineMatSoft = new THREE.LineBasicMaterial({ color: 0x1E293B, transparent: true, opacity: 0.30 });
    const SHARED_OUTLINE_MATS = new Set([_outlineMatDark, _outlineMatSoft]);
    function disposeObjectTree(root, keepMats = null, keepGeos = null) {
      const geos = new Set();
      const mats = new Set();
      root.traverse((obj) => {
        if (obj === root) return;
        if (obj.geometry && (!keepGeos || !keepGeos.has(obj.geometry))) geos.add(obj.geometry);
        if (obj.material) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => { if (m && (!keepMats || !keepMats.has(m))) mats.add(m); });
          } else if (!keepMats || !keepMats.has(obj.material)) {
            mats.add(obj.material);
          }
        }
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    }
    function addOutline(mesh, soft = false) {
      const edges = new THREE.EdgesGeometry(mesh.geometry, 28);
      const line = new THREE.LineSegments(edges, soft ? _outlineMatSoft : _outlineMatDark);
      mesh.add(line);
      return mesh;
    }

    let envWaterMesh = null;
    let envSteamPuffs = [];
    let envCityCars = [];
    let envCityTrains = [];
    let envCitySpinners = [];
    let envSunsetClouds = [];
    let envSunsetBalloons = [];
    let envSunsetEmbers = [];
    let envSunsetMagmas = [];
    let envForestTrees = [];
    let envWaterfallDrops = [];
    let envWaterwheels = [];
    let envFireflies = [];
    let envWaterGlints = [];
    let envSunsetPalms = [];
    let envSunsetReflects = [];
    let envSlatePillars = [];
    let envSlateRings = [];
    let envSlateOrbs = [];
    let envSlateSparks = [];
    let envOfficePlants = [];
    let envOfficeElevators = [];
    let envOfficePlanes = [];
    let envOfficeScreens = [];
    let envOfficeLamps = [];
    let envOfficeFans = [];
    let envCityNeons = [];
    let envSlateWaves = [];
    let envSlateDrones = [];
    let envForestLeaves = [];
    let envForestBirds = [];
    let envWaterShaderMats = [];
    let envWaterwheelSpray = [];
    let envSunsetPlumes = [];
    let envOfficePapers = [];
    let envCitySpotlights = [];
    let envCityFlyingCars = [];

    function clearEnvGroup() {
      disposeObjectTree(envGroup, SHARED_OUTLINE_MATS);
      while (envGroup.children.length) envGroup.remove(envGroup.children[0]);
      envWaterMesh = null;
      envSteamPuffs = [];
      envCityCars = [];
      envCityTrains = [];
      envCitySpinners = [];
      envSunsetClouds = [];
      envSunsetBalloons = [];
      envSunsetEmbers = [];
      envSunsetMagmas = [];
      envForestTrees = [];
      envWaterfallDrops = [];
      envWaterwheels = [];
      envFireflies = [];
      envWaterGlints = [];
      envSunsetPalms = [];
      envSunsetReflects = [];
      envSlatePillars = [];
      envSlateRings = [];
      envSlateOrbs = [];
      envSlateSparks = [];
      envOfficePlants = [];
      envOfficeElevators = [];
      envOfficePlanes = [];
      envOfficeScreens = [];
      envOfficeLamps = [];
      envOfficeFans = [];
      envCityNeons = [];
      envSlateWaves = [];
      envSlateDrones = [];
      envForestLeaves = [];
      envForestBirds = [];
      envWaterShaderMats = [];
      envWaterwheelSpray = [];
      envSunsetPlumes = [];
      envOfficePapers = [];
      envCitySpotlights = [];
      envCityFlyingCars = [];
    }

    function getEnvPush() {
      const outer = getArenaLevelSpec(currentArenaLevel).outerR;
      return Math.max(0, outer - 13.4);
    }
    function getCorePedScale() {
      return Math.min(1, getArenaLevelSpec(currentArenaLevel).outerR / 13.4);
    }
    // Let open-bottom tile_pit stencil holes cut cleanly through central support piers too
    function applyPitStencilCutout(obj) {
      if (!obj) return obj;
      obj.traverse((child) => {
        if (!child.material) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (SHARED_OUTLINE_MATS.has(m)) return;
          m.stencilWrite = true;
          m.stencilRef = 1;
          m.stencilFunc = THREE.NotEqualStencilFunc;
          m.stencilFail = THREE.KeepStencilOp;
          m.stencilZFail = THREE.KeepStencilOp;
          m.stencilZPass = THREE.KeepStencilOp;
        });
        child.renderOrder = 2;
      });
      return obj;
    }

    function buildEnvSlate() {
      const envPush = getEnvPush();
      const pedSc = getCorePedScale();
      // Deep sunken checkered pit floor at y = -8.2 & lowered outer deck (y = -2.4) so arena floats high above!
      const pitFloorPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(220, 220),
        new THREE.MeshStandardMaterial({ color: 0x090D16, roughness: 0.96 })
      );
      pitFloorPlane.rotation.x = -Math.PI / 2;
      pitFloorPlane.position.y = -8.35;
      envGroup.add(pitFloorPlane);

      const pitGrp = new THREE.Group();
      pitGrp.rotation.y = Math.PI / 4;
      const chkA = new THREE.MeshStandardMaterial({ color: 0x131928, roughness: 0.92 });
      const chkB = new THREE.MeshStandardMaterial({ color: 0x1F283D, roughness: 0.88 });
      const tileGeo = new THREE.BoxGeometry(3.08, 0.26, 3.08);
      for (let gx = -10; gx <= 10; gx++) {
        for (let gz = -10; gz <= 10; gz++) {
          const tile = new THREE.Mesh(tileGeo, (gx + gz) % 2 === 0 ? chkA : chkB);
          tile.position.set(gx * 3.12, -8.18, gz * 3.12);
          pitGrp.add(tile);
        }
      }
      envGroup.add(pitGrp);

      // Outer deck top at y = -2.4 with 45-deg diamond pit cutout (consistent clearance on all Lv 1..5!)
      const R = 16.0 + envPush;
      const deckShape = new THREE.Shape();
      deckShape.moveTo(-120, -120); deckShape.lineTo(120, -120); deckShape.lineTo(120, 120); deckShape.lineTo(-120, 120); deckShape.closePath();
      const pitHole = new THREE.Path();
      const s2 = R * Math.SQRT2;
      pitHole.moveTo(0, s2); pitHole.lineTo(s2, 0); pitHole.lineTo(0, -s2); pitHole.lineTo(-s2, 0); pitHole.closePath();
      deckShape.holes.push(pitHole);
      const deckGeo = new THREE.ExtrudeGeometry(deckShape, { depth: 5.9, bevelEnabled: false });
      deckGeo.rotateX(-Math.PI / 2);
      const outerDeckMat = new THREE.MeshStandardMaterial({ color: 0x22293A, roughness: 0.88 });
      const outerDeck = new THREE.Mesh(deckGeo, outerDeckMat);
      outerDeck.position.y = -8.3;
      envGroup.add(outerDeck);

      // Rich outer-deck corner tech nodes + glowing circuit conduit traces + 4 slim data-beacon pylons
      const trimPanelMat = new THREE.MeshStandardMaterial({ color: 0x181E2C, roughness: 0.9 });
      const cyanTraceMat = new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.72 });
      const orangeTraceMat = new THREE.MeshBasicMaterial({ color: 0xFF5733, transparent: true, opacity: 0.72 });
      [[-25.5, -13.5, true], [25.5, -13.5, false], [-25.5, 13.5, false], [25.5, 13.5, true]].forEach(([nx0, nz0, isCyan]) => {
        const d0 = Math.hypot(nx0, nz0) || 1;
        const scX = (d0 + envPush) / d0;
        const scZ = (d0 + envPush * 0.65) / d0;
        const nx = nx0 * scX, nz = nz0 * scZ;
        const node = addOutline(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.55, 3.2), trimPanelMat), true);
        node.position.set(nx, -2.15, nz);
        const stripMat = isCyan ? cyanTraceMat : orangeTraceMat;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.45), stripMat);
        strip.position.set(nx, -1.84, nz);
        const trace = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.08, 0.24), stripMat);
        trace.position.set(nx * 0.78, -2.34, nz * 0.78);
        trace.rotation.y = Math.atan2(nz, -nx);
        envGroup.add(node, strip, trace);
      });

      [[-26.5, 0, true], [26.5, 0, false], [-22.5, -14.8, false], [22.5, -14.8, true]].forEach(([bx0, bz0, isCyan], i) => {
        const d0 = Math.hypot(bx0, bz0) || 1;
        const scX = (d0 + envPush) / d0;
        const scZ = (d0 + envPush * 0.65) / d0;
        let bx = bx0 * scX, bz = bz0 * scZ;
        if (Math.abs(bz0) < 0.1) bx = Math.sign(bx0) * Math.max(Math.abs(bx), s2 + 1.5);
        const colHex = isCyan ? 0x22D3EE : 0xFF5733;
        const bp = new THREE.Group();
        bp.position.set(bx, -2.4, bz);
        const body = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.2, 1.1), trimPanelMat), true);
        body.position.y = 1.6;
        const cap = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.65, 0.95), new THREE.MeshBasicMaterial({ color: colHex })), true);
        cap.position.y = 3.5;
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 1.18), new THREE.MeshBasicMaterial({ color: colHex }));
        led.position.y = 2.4;
        bp.add(body, cap, led);
        envGroup.add(bp);
      });

      // Elevated Central Support Pedestal strictly r <= 7.2 (shrinks gently if pad < 13.4 so it stays under RING 1)
      const coreCollar = addOutline(new THREE.Mesh(
        new THREE.CylinderGeometry(7.2 * pedSc, 6.4 * pedSc, 1.5, 8),
        new THREE.MeshStandardMaterial({ color: 0x1D2333, roughness: 0.86 })
      ), true);
      coreCollar.rotation.y = Math.PI / 8;
      coreCollar.position.y = -1.25;
      applyPitStencilCutout(coreCollar);

      const underCyanRing = new THREE.Mesh(
        new THREE.RingGeometry(6.2 * pedSc, 7.1 * pedSc, 8),
        new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
      );
      underCyanRing.rotation.x = -Math.PI / 2;
      underCyanRing.rotation.z = Math.PI / 8;
      underCyanRing.position.y = -2.02;

      const innerShaft = addOutline(new THREE.Mesh(
        new THREE.CylinderGeometry(5.6 * pedSc, 4.8 * pedSc, 5.8, 8),
        new THREE.MeshStandardMaterial({ color: 0x111724, roughness: 0.92 })
      ), true);
      innerShaft.rotation.y = Math.PI / 8;
      innerShaft.position.y = -4.9;
      applyPitStencilCutout(innerShaft);

      // Glowing under-arena circuit traces visible directly through open-bottom tile_pit holes
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, 0.14, 4.8),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x22D3EE : 0xFF5733, transparent: true, opacity: 0.85 })
        );
        bar.position.set(Math.cos(a) * 5.4, -8.12, Math.sin(a) * 5.4);
        bar.rotation.y = -a + Math.PI / 2;
        envGroup.add(bar);
      }

      const pitFloorHalo = new THREE.Mesh(
        new THREE.RingGeometry(5.0 * pedSc, 7.6 * pedSc, 8),
        new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.34, side: THREE.DoubleSide })
      );
      pitFloorHalo.rotation.x = -Math.PI / 2;
      pitFloorHalo.rotation.z = Math.PI / 8;
      pitFloorHalo.position.y = -8.08;
      envGroup.add(coreCollar, underCyanRing, innerShaft, pitFloorHalo);

      // 12 Tall Slim Server-Rack Towers standing on lowered y = -2.4 outer deck (exact 1.0x tower proportions)
      const monoMat = new THREE.MeshStandardMaterial({ color: 0x111622, roughness: 0.76, metalness: 0.25 });
      const collarMat = new THREE.MeshStandardMaterial({ color: 0x2B3447, roughness: 0.74 });
      const eqGrp = new THREE.Group();
      eqGrp.rotation.y = Math.PI / 4;
      const dDist = R + 1.4;
      const eqSpecs = [
        [-dDist, -7.8, false], [-dDist, 0, false], [-dDist, 7.8, false],
        [-7.8, -dDist, true],  [0, -dDist, true],  [7.8, -dDist, true],
        [-7.8, dDist, true],   [0, dDist, true],   [7.8, dDist, true],
        [dDist, -7.8, false],  [dDist, 0, false],  [dDist, 7.8, false]
      ];
      eqSpecs.forEach(([x, z, isCyan], i) => {
        const colHex = isCyan ? 0x22D3EE : 0xFF5733;
        const h = 4.6 + (i % 2) * 0.35;
        const pGrp = new THREE.Group();
        const baseY = -2.4 + h / 2;
        pGrp.position.set(x, baseY, z);
        pGrp.rotation.y = -Math.PI / 4;

        const body = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.55, h, 1.55), monoMat));
        const foot = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.34, 1.92), collarMat), true);
        foot.position.y = -h / 2 + 0.17;
        const collar = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.28, 1.80), collarMat), true);
        collar.position.y = h / 2 - 0.14;
        const capMat = new THREE.MeshBasicMaterial({ color: colHex });
        const cap = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.92, 1.26), capMat), true);
        cap.position.y = h / 2 + 0.46;
        pGrp.add(body, foot, collar, cap);

        const leds = [];
        for (let b = 0; b < 4; b++) {
          const ledMat = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.92 });
          const band = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.16, 1.62), ledMat);
          band.position.y = -h * 0.25 + b * (h * 0.15);
          pGrp.add(band);
          leds.push(ledMat);
        }
        eqGrp.add(pGrp);
        envSlatePillars.push({ mesh: pGrp, leds, baseY, phase: i * 0.55 });
      });

      // 8 Fixed non-orbiting crystals midway between towers + 4 outer crystals
      const shardGeo = new THREE.OctahedronGeometry(0.62, 0);
      const shardMat = new THREE.MeshBasicMaterial({ color: 0x67E8F9 });
      const cDist = dDist + 2.5;
      [
        [-cDist, -3.9], [-cDist, 3.9], [cDist, -3.9], [cDist, 3.9],
        [-3.9, -cDist], [3.9, -cDist], [-3.9, cDist], [3.9, cDist]
      ].forEach(([cx, cz], i) => {
        const shard = addOutline(new THREE.Mesh(shardGeo, shardMat), true);
        shard.scale.set(0.85, 1.38, 0.85);
        shard.position.set(cx, 0.2, cz);
        eqGrp.add(shard);
        envSlateOrbs.push({ mesh: shard, spd: 0, baseY: 0.2, phase: i * 0.85 });
      });
      envGroup.add(eqGrp);

      [[-24.8, -6.5], [-24.8, 6.5], [24.8, -6.5], [24.8, 6.5]].forEach(([cx0, cz0], i) => {
        const d0 = Math.hypot(cx0, cz0) || 1;
        const sc = (d0 + envPush) / d0;
        const shard = addOutline(new THREE.Mesh(shardGeo, shardMat), true);
        shard.scale.set(0.85, 1.38, 0.85);
        shard.position.set(cx0 * sc, 0.35, cz0 * sc);
        envGroup.add(shard);
        envSlateOrbs.push({ mesh: shard, spd: 0, baseY: 0.35, phase: (i + 8) * 0.85 });
      });

      // Bounded Cyan/Coral Octagonal Circuit Pulses clipped STRICTLY inside the rotated square pit cutout!
      const pitSpan = R * 2.0 - 0.35;
      const slateWaveMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPulse: { value: 0.72 }
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uPulse;
          varying vec2 vUv;
          float octDist(vec2 p) {
            vec2 a = abs(p);
            return max(max(a.x, a.y), (a.x + a.y) * 0.70710678);
          }
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            // Strict square-pit clip mask so waves NEVER bleed past the pit wall
            float boxMask = smoothstep(0.99, 0.85, max(abs(p.x), abs(p.y)));
            // Unrotate 45 deg so octagonal pulses align with the floating arena octagon
            float c = 0.70710678;
            vec2 q = vec2(p.x * c - p.y * c, p.x * c + p.y * c);
            float d = octDist(q);
            // Keep strictly outside the central arena core shadow too
            float innerFade = smoothstep(0.32, 0.48, d);
            float t1 = fract(uTime * (0.28 + uPulse * 0.12));
            float t2 = fract(t1 + 0.333);
            float t3 = fract(t1 + 0.666);
            float w1 = exp(-pow((d - (0.36 + t1 * 0.78)) / 0.048, 2.0)) * sin(t1 * 3.14159);
            float w2 = exp(-pow((d - (0.36 + t2 * 0.78)) / 0.048, 2.0)) * sin(t2 * 3.14159);
            float w3 = exp(-pow((d - (0.36 + t3 * 0.78)) / 0.048, 2.0)) * sin(t3 * 3.14159);
            vec3 cyan = vec3(0.133, 0.827, 0.933);
            vec3 coral = vec3(1.0, 0.341, 0.200);
            vec3 col = cyan * (w1 + w3 * 0.85) + coral * (w2 * 1.15);
            // Subtle recessed pit grid shimmer
            vec2 g = abs(fract(p * 7.0 - 0.5) - 0.5) / 0.08;
            float grid = clamp(1.0 - min(g.x, g.y), 0.0, 1.0) * 0.14;
            col += cyan * grid * (0.5 + 0.5 * sin(uTime * 1.8 - d * 6.0));
            float alpha = clamp((w1 + w2 + w3) * (0.72 + min(0.25, (uPulse - 0.65) * 0.2)) + grid * 0.45, 0.0, 0.92) * boxMask * innerFade;
            if (alpha < 0.01) discard;
            gl_FragColor = vec4(col, alpha);
          }
        `
      });
      const slateWavePlane = new THREE.Mesh(new THREE.PlaneGeometry(pitSpan, pitSpan), slateWaveMat);
      slateWavePlane.rotation.x = -Math.PI / 2;
      slateWavePlane.position.y = -7.95;
      pitGrp.add(slateWavePlane);
      envSlateWaves.push({ mat: slateWaveMat });

      // 4 Larger Orbiting Energy Arc Pylons/Drones circling visibly above the server deck
      for (let i = 0; i < 4; i++) {
        const dg = new THREE.Group();
        const col = i % 2 === 0 ? 0x38BDF8 : 0xFF7043;
        const core = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.58, 1.15), new THREE.MeshBasicMaterial({ color: col })), true);
        const wingL = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 0.40), new THREE.MeshBasicMaterial({ color: 0x0EA5E9 }));
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), new THREE.MeshBasicMaterial({ color: 0xFEF08A }));
        beacon.position.y = 0.48;
        dg.add(core, wingL, beacon);
        envGroup.add(dg);
        envSlateDrones.push({ mesh: dg, rad: 15.8 + envPush + (i % 2) * 3.4, baseY: 2.2 + (i % 2) * 1.2, spd: (i % 2 === 0 ? 0.44 : -0.36), ang: (i / 4) * Math.PI * 2, phase: i * 1.5 });
      }

      // Extra vertical rising energy sparks around server deck
      const spGeo = new THREE.BoxGeometry(0.20, 0.55, 0.20);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const sr = 15.2 + envPush + (i % 3) * 2.4;
        const sm = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x67E8F9 : 0xFF7043, transparent: true, opacity: 0.75 });
        const mesh = new THREE.Mesh(spGeo, sm);
        mesh.position.set(Math.cos(a) * sr, -2.2, Math.sin(a) * sr);
        envGroup.add(mesh);
        envSlateSparks.push({ mesh, mat: sm, baseY: -2.2, spd: 0.75 + (i % 4) * 0.25, phase: i * 0.7 });
      }
    }

    function buildEnvForest() {
      const envPush = getEnvPush();
      const pedSc = getCorePedScale();
      const pushXZ = (x, z) => {
        if (envPush <= 0) return [x, z];
        const d = Math.hypot(x, z) || 1;
        const sX = (d + envPush * 0.92) / d;
        const sZ = (d + envPush * 0.68) / d;
        return [x * sX, z * sZ];
      };
      // Deep teal river at y = -3.8 so the stone-walled wooden octagon rises high above the moat
      const waterGeo = new THREE.PlaneGeometry(220, 220);
      const waterMat = new THREE.MeshStandardMaterial({ color: 0x0F8B8D, roughness: 0.28, metalness: 0.12, transparent: true, opacity: 0.96 });
      envWaterMesh = new THREE.Mesh(waterGeo, waterMat);
      envWaterMesh.rotation.x = -Math.PI / 2;
      envWaterMesh.position.y = -3.8;
      envGroup.add(envWaterMesh);

      // Animated pale teal river ripples at y = -3.66 (outer moat + under-arena caustics seen through tile_pit holes!)
      const glintGeo = new THREE.BoxGeometry(1.75, 0.08, 0.34);
      const gRng = createPRNG(309);
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2 + 0.12;
        const r = 15.2 + envPush + (i % 3) * 1.1;
        const gx = Math.cos(a) * r;
        const gz = Math.sin(a) * r;
        const gMat = new THREE.MeshBasicMaterial({ color: 0xCCFBF1, transparent: true, opacity: 0.62 });
        const gm = new THREE.Mesh(glintGeo, gMat);
        gm.position.set(gx, -3.66, gz);
        envGroup.add(gm);
        envWaterGlints.push({ mesh: gm, mat: gMat, baseX: gx, baseY: -3.66, phase: gRng() * Math.PI * 2, spd: 1.8 + gRng() * 1.5 });
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.25;
        const r = 2.6 + (i % 3) * 3.1;
        const gx = Math.cos(a) * r;
        const gz = Math.sin(a) * r;
        const gMat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xCCFBF1 : 0x5EEAD4, transparent: true, opacity: 0.78 });
        const gm = new THREE.Mesh(glintGeo, gMat);
        gm.position.set(gx, -3.64, gz);
        gm.rotation.y = a * 0.5;
        envGroup.add(gm);
        envWaterGlints.push({ mesh: gm, mat: gMat, baseX: gx, baseY: -3.64, phase: gRng() * Math.PI * 2, spd: 2.2 + gRng() * 1.4 });
      }

      const grassLightMat = new THREE.MeshStandardMaterial({ color: 0x65A32E, map: getVoxelTex(0x65A32E, 'grass'), roughness: 0.86 });
      const grassMidMat = new THREE.MeshStandardMaterial({ color: 0x4E8A22, map: getVoxelTex(0x4E8A22, 'grass'), roughness: 0.88 });
      const grassDeepMat = new THREE.MeshStandardMaterial({ color: 0x3F731B, map: getVoxelTex(0x3F731B, 'grass'), roughness: 0.9 });
      const dirtMat = new THREE.MeshStandardMaterial({ color: 0x6E4223, map: getVoxelTex(0x6E4223, 'rock'), roughness: 0.92 });
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6B3A18, map: getVoxelTex(0x6B3A18, 'wood'), roughness: 0.9 });
      const woodBeamMat = new THREE.MeshStandardMaterial({ color: 0x9C6230, map: getVoxelTex(0x9C6230, 'wood'), roughness: 0.78 });
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x8F9499, map: getVoxelTex(0x8F9499, 'stone'), roughness: 0.86 });
      const rockDarkMat = new THREE.MeshStandardMaterial({ color: 0x63686E, map: getVoxelTex(0x63686E, 'stone'), roughness: 0.9 });
      const pineMats = [
        new THREE.MeshStandardMaterial({ color: 0x14532D, map: getVoxelTex(0x14532D, 'grass'), roughness: 0.84 }),
        new THREE.MeshStandardMaterial({ color: 0x15803D, map: getVoxelTex(0x15803D, 'grass'), roughness: 0.82 }),
        new THREE.MeshStandardMaterial({ color: 0x1F9D45, map: getVoxelTex(0x1F9D45, 'grass'), roughness: 0.8 })
      ];
      const pineTipMat = new THREE.MeshStandardMaterial({ color: 0x2EB84B, map: getVoxelTex(0x2EB84B, 'grass'), roughness: 0.8 });

      // Submerged compact inner stone pier strictly r <= 7.2 (supporting CORE + RING 1 when OUTER RING drops)
      const forestCorePier = addOutline(new THREE.Mesh(
        new THREE.CylinderGeometry(7.1 * pedSc, 7.3 * pedSc, 3.6, 8),
        rockDarkMat
      ), true);
      forestCorePier.rotation.y = Math.PI / 8;
      forestCorePier.position.y = -2.25;
      applyPitStencilCutout(forestCorePier);
      envGroup.add(forestCorePier);

      // Wide river moat with seamless highland waterfall channel, waterwheel bay & stepping stones (zero merging on Lv 1..5!)
      const padR = Math.max(13.4, getArenaLevelSpec(currentArenaLevel).outerR);
      const [wfx0, wfz0] = pushXZ(18.8, -13.6);
      const wfx = Math.max(wfx0, padR + 5.4);
      const wfz = Math.min(wfz0, -(padR * 0.72 + 5.8));
      const [wwx0, wwz0] = pushXZ(-16.8, 5.8);
      const wwDist = Math.hypot(wwx0, wwz0) || 1;
      const wwMin = padR + 4.9;
      const wwScale = wwDist < wwMin ? (wwMin / wwDist) : 1;
      const wwx = wwx0 * wwScale, wwz = wwz0 * wwScale;
      const stepRadii = [padR + 3.05, padR + 5.25, padR + 7.45];
      const stepPts = stepRadii.map((sr) => [Math.cos(0.56) * sr, Math.sin(0.56) * sr]);
      const minMoatR = padR + 6.9;
      const cosW = Math.cos(0.58), sinW = Math.sin(0.58);
      const S = 2.8;
      const cellGeoDirt = new THREE.BoxGeometry(S - 0.02, 1.0, S - 0.02);
      const cellGeoTop = new THREE.BoxGeometry(S, 0.52, S);
      for (let gx = -20; gx <= 20; gx++) {
        for (let gz = -15; gz <= 15; gz++) {
          const cx = gx * S, cz = gz * S;
          const rad = Math.hypot(cx * 0.94, cz * 1.06);
          const inBottomRiver = (cz > padR * 0.92 + 1.5 && Math.abs(cx) < padR + 4.2);
          // Exact waterfall-local (lx, lz) coords: never let dirt tiles poke into wfGrp rocks, while framing sides cleanly!
          const dWx = cx - wfx, dWz = cz - wfz;
          const lx = dWx * cosW - dWz * sinW;
          const lz = dWx * sinW + dWz * cosW;
          const inWaterfallFootprint = (Math.abs(lx) < 5.3 && lz > -15.5 && lz < 6.4);
          const inWaterfallWing = (Math.abs(lx) >= 5.3 && Math.abs(lx) < 9.4 && lz > -15.5 && lz < 0.8 && Math.hypot(cx, cz) > padR + 4.4);
          const inWheelBay = (Math.hypot(cx - wwx, cz - wwz) < 5.0 || (cx < wwx - 1.5 && cx > wwx - 5.8 && Math.abs(cz - wwz) < 3.6));
          const inStepClear = stepPts.some(([sx, sz]) => Math.hypot(cx - sx, cz - sz) < 2.65);
          if ((rad < minMoatR && !inWaterfallWing) || inBottomRiver || inWaterfallFootprint || inWheelBay || inStepClear) continue;
          const edgeDist = rad - minMoatR;
          const tier = (edgeDist > 7.0 || inWaterfallWing) ? 2 : (edgeDist > 2.6 ? 1 : 0);
          const colH = 2.95 + tier * 0.95;
          const dirt = addOutline(new THREE.Mesh(cellGeoDirt, dirtMat), true);
          dirt.scale.y = colH;
          dirt.position.set(cx, -3.8 + colH * 0.5, cz);
          const tMat = tier === 2 ? grassDeepMat : (tier === 1 ? grassMidMat : grassLightMat);
          const cap = new THREE.Mesh(cellGeoTop, tMat);
          cap.position.set(cx, -3.8 + colH + 0.24, cz);
          envGroup.add(dirt, cap);
        }
      }

      // 18 Tall 4-tier Stacked-Voxel Pine Trees strictly outside rad >= 22.0
      const treeSpots = [
        [-23.5, -14.5], [-26.8, -8.5], [-22.5, -7.2], [-27.5, -2.0], [-23.2, 0.8], [-27.0, 6.2], [-23.0, 14.0], [-26.5, 17.2],
        [-16.5, -16.5], [-10.0, -18.2], [-3.2, -18.0], [3.5, -17.6],  [10.0, -18.0],
        [22.8, -2.2],   [26.8, -6.2],  [23.2, 4.5],   [27.2, 1.2],   [25.2, 13.5]
      ];
      treeSpots.forEach(([tx0, tz0], i) => {
        let [tx, tz] = pushXZ(tx0, tz0);
        const rMoat = Math.hypot(tx * 0.94, tz * 1.06);
        if (rMoat < minMoatR + 1.5) {
          const scT = (minMoatR + 1.5) / (rMoat || 1);
          tx *= scT; tz *= scT;
        }
        const sc = 0.92 + (i % 3) * 0.14;
        const treeGrp = new THREE.Group();
        treeGrp.position.set(tx, -0.45, tz);
        const trunk = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.74 * sc, 1.7 * sc, 0.74 * sc), trunkMat), true);
        trunk.position.y = 0.85 * sc;
        const t1 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(3.2 * sc, 1.2 * sc, 3.2 * sc), pineMats[0]));
        t1.position.y = 2.0 * sc;
        const t2 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.42 * sc, 1.15 * sc, 2.42 * sc), pineMats[1]));
        t2.position.y = 3.15 * sc;
        const t3 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.66 * sc, 1.08 * sc, 1.66 * sc), pineMats[2]));
        t3.position.y = 4.22 * sc;
        const t4 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.92 * sc, 0.96 * sc, 0.92 * sc), pineTipMat));
        t4.position.y = 5.2 * sc;
        treeGrp.add(trunk, t1, t2, t3, t4);
        envGroup.add(treeGrp);
        envForestTrees.push({ mesh: treeGrp, phase: i * 0.7 });
      });

      // Top-Right Mossy Stone Waterfall seamlessly connected to highland stream & grass cliffs (base y = -3.8)
      const wfGrp = new THREE.Group();
      wfGrp.position.set(wfx, -3.8, wfz);
      wfGrp.rotation.y = -0.58;
      const cliffL = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.8, 6.8, 12.8), rockMat));
      cliffL.position.set(-3.4, 3.4, -5.2);
      const cliffR = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.8, 6.8, 12.8), rockMat));
      cliffR.position.set(3.4, 3.4, -5.2);
      const wfCapL = addOutline(new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.54, 13.0), grassLightMat), true);
      wfCapL.position.set(-3.4, 7.0, -5.2);
      const wfCapR = addOutline(new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.54, 13.0), grassLightMat), true);
      wfCapR.position.set(3.4, 7.0, -5.2);
      const cliffBack = new THREE.Mesh(new THREE.BoxGeometry(4.6, 6.5, 11.2), rockDarkMat);
      cliffBack.position.set(0, 3.25, -7.2);
      const fallTexMat = new THREE.MeshBasicMaterial({ map: getWaterfallTex() });
      const fallWall = new THREE.Mesh(new THREE.BoxGeometry(4.1, 6.8, 0.78), fallTexMat);
      fallWall.position.set(0, 3.4, -0.65);
      const topPool = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.58, 12.4), fallTexMat);
      topPool.position.set(0, 6.95, -6.7);
      const srcPond = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.8, 0.62, 8), fallTexMat);
      srcPond.position.set(0, 6.94, -12.6);
      const srcRim = addOutline(new THREE.Mesh(new THREE.BoxGeometry(10.8, 6.8, 4.2), grassMidMat), true);
      srcRim.position.set(0, 3.85, -14.8);
      wfGrp.add(cliffL, cliffR, wfCapL, wfCapR, cliffBack, fallWall, topPool, srcPond, srcRim);

      const dropMat = new THREE.MeshBasicMaterial({ color: 0xE0F2FE, transparent: true, opacity: 0.94 });
      const foamMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF });
      for (let d = 0; d < 16; d++) {
        const isFoam = d >= 8;
        const sz = isFoam ? (0.88 + (d % 3) * 0.28) : 0.44;
        const dm = addOutline(new THREE.Mesh(new THREE.BoxGeometry(sz, isFoam ? 0.56 : 0.88, sz), isFoam ? foamMat : dropMat), true);
        dm.position.set(
          ((d % 5) - 2) * 0.85,
          isFoam ? 0.3 : (0.9 + (d % 4) * 1.4),
          isFoam ? (0.4 + (d % 4) * 0.65) : 0.1
        );
        wfGrp.add(dm);
        envWaterfallDrops.push({ mesh: dm, isFoam, phase: d * 0.48 });
      }
      envGroup.add(wfGrp);

      // Clean standalone spoked wooden Undershot Waterwheel seated beside stone pier with river-level churn & wake
      const wwMount = new THREE.Group();
      wwMount.position.set(wwx + 0.55, -1.68, wwz);
      const pierBase = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.4, 4.0, 2.7), rockMat));
      pierBase.position.set(-2.55, -1.1, 0);
      const axle = addOutline(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.72, 0.72), woodBeamMat));
      const wwGrp = new THREE.Group();
      [-0.65, 0.65].forEach((ox) => {
        const ring = addOutline(new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.24, 6, 8), woodBeamMat), true);
        ring.rotation.y = Math.PI / 2;
        ring.position.x = ox;
        wwGrp.add(ring);
      });
      for (let s = 0; s < 4; s++) {
        const ang = (s / 4) * Math.PI;
        const spoke = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 5.2), woodBeamMat), true);
        spoke.rotation.x = ang;
        wwGrp.add(spoke);
      }
      // 8 flat wooden undershot paddles dipping cleanly into the flowing river current
      for (let p = 0; p < 8; p++) {
        const ang = (p / 8) * Math.PI * 2;
        const pad = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.24, 0.84), woodBeamMat), true);
        pad.position.set(0, Math.sin(ang) * 2.95, Math.cos(ang) * 2.95);
        pad.rotation.x = -ang;
        wwGrp.add(pad);
      }
      wwMount.add(pierBase, axle, wwGrp);

      // River-level soft-alpha splash droplets & subtle mist drifting downstream (+Z)
      const sprayCount = 48;
      const sprayPos = new Float32Array(sprayCount * 3);
      const spraySeeds = [];
      const spRng = createPRNG(314);
      for (let si = 0; si < sprayCount; si++) {
        const isMist = si >= 28;
        spraySeeds.push({
          isMist,
          x0: (spRng() - 0.5) * 1.55,
          y0: -2.04,
          z0: -1.6 + spRng() * 3.8,
          vx: (spRng() - 0.5) * (isMist ? 0.55 : 0.75),
          vy: isMist ? (0.38 + spRng() * 0.60) : (0.95 + spRng() * 1.45),
          vz: 0.75 + spRng() * 1.35,
          phase: spRng(),
          spd: isMist ? (0.34 + spRng() * 0.22) : (0.76 + spRng() * 0.52)
        });
      }
      const sprayGeo = new THREE.BufferGeometry();
      sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
      const sprayMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uSize: { value: 16.0 } },
        vertexShader: `
          uniform float uSize;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp(uSize * (28.0 / max(1.0, -mvPos.z)), 4.0, 20.0);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          void main() {
            float d = length(gl_PointCoord - vec2(0.5));
            float soft = smoothstep(0.5, 0.08, d);
            if (soft < 0.02) discard;
            gl_FragColor = vec4(0.88, 0.97, 1.0, soft * 0.50);
          }
        `
      });
      const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
      wwMount.add(sprayPoints);
      envWaterwheelSpray.push({ geo: sprayGeo, pos: sprayPos, seeds: spraySeeds });

      wwMount.rotation.y = -0.35;
      envGroup.add(wwMount);
      envWaterwheels.push({ mesh: wwGrp, spd: 1.05 });

      // Realistic River-Level Churn, Downstream Wake, Caustics, Fresnel & Subsurface Scattering Disc
      const riverChurnMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        uniforms: { uTime: { value: 0 } },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec2 vUv;
          float hash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.5);
            return fract(p.x * p.y);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
              mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }
          float fbm(vec2 p) {
            float v = 0.0;
            v += 0.50 * noise(p);
            v += 0.30 * noise(p * 2.0 + vec2(3.1, 1.7));
            v += 0.20 * noise(p * 4.0 - vec2(1.2, 2.8));
            return v;
          }
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float dist = length(p);
            // Smooth radial dissolve so wake blends seamlessly into river without clipping banks/piers
            float radialMask = smoothstep(0.98, 0.22, dist);
            if (radialMask < 0.01) discard;
            // Dual-layer FBM flowing downstream (+Z -> UV -y)
            vec2 flow1 = p * 3.8 + vec2(uTime * 0.14, -uTime * 1.15);
            vec2 flow2 = p * 5.6 + vec2(-uTime * 0.10, -uTime * 1.55);
            float n1 = fbm(flow1);
            float n2 = fbm(flow2);
            float h = n1 * 0.6 + n2 * 0.4;
            float hx = fbm(flow1 + vec2(0.06, 0.0)) - n1;
            float hy = fbm(flow2 + vec2(0.0, 0.06)) - n2;
            vec3 nrm = normalize(vec3(-hx * 2.8, 1.0, -hy * 2.8));
            float fresnel = pow(1.0 - max(0.0, nrm.y), 2.0);
            float caustics = pow(smoothstep(0.45, 0.92, sin((p.x * 11.0 + n1 * 4.0)) * sin((p.y * 11.0 + n2 * 4.0)) * 0.5 + 0.5), 1.6);
            // Subtle upstream intake ripple + elongated downstream whitewater wake behind submerged paddles
            float churnDist = length(vec2(p.x * 1.45, p.y - 0.12));
            float wakeMask = smoothstep(0.88, 0.10, length(vec2(p.x * 1.85, (p.y + 0.22) * 0.95)));
            float rWave1 = sin((churnDist * 14.0 - uTime * 4.0) + n1 * 2.2);
            float ripples = smoothstep(0.58, 0.94, rWave1) * smoothstep(0.92, 0.18, churnDist);
            float churnFoam = smoothstep(0.46, 0.86, h + ripples * 0.42) * max(smoothstep(0.75, 0.08, churnDist), wakeMask * 0.82);
            // Depth-based color absorption / subsurface scattering (luminous aqua near churn -> deep teal outside)
            vec3 deepTeal = vec3(0.11, 0.46, 0.56);
            vec3 sssAqua = vec3(0.32, 0.82, 0.90);
            vec3 foamCol = vec3(0.94, 0.99, 1.0);
            vec3 col = mix(deepTeal, sssAqua, clamp(smoothstep(0.85, 0.05, dist) * 0.72 + caustics * 0.42 + fresnel * 0.5, 0.0, 1.0));
            col = mix(col, foamCol, clamp(churnFoam * 0.78 + ripples * 0.36, 0.0, 0.92));
            float alpha = (0.26 + caustics * 0.22 + ripples * 0.30 + churnFoam * 0.44 + fresnel * 0.20) * radialMask;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.86));
          }
        `
      });
      const riverChurnDisc = new THREE.Mesh(new THREE.CircleGeometry(4.35, 48), riverChurnMat);
      riverChurnDisc.rotation.x = -Math.PI / 2;
      riverChurnDisc.position.set(0, -2.06, 0.95);
      wwMount.add(riverChurnDisc);
      envWaterShaderMats.push(riverChurnMat);

      // 3 Crisp Mossy Cobblestone Stepping-Stone Slabs cleanly spaced outside stone parapet on ALL levels 1..5
      const stepMossMat = new THREE.MeshStandardMaterial({ color: 0x5B8F29, map: getVoxelTex(0x5B8F29, 'grass'), roughness: 0.88 });
      stepRadii.forEach((rad, si) => {
        const a = 0.56;
        const px = Math.cos(a) * rad, pz = Math.sin(a) * rad;
        const stPier = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.6, 1.25), rockDarkMat), true);
        stPier.position.set(px, -2.5, pz);
        stPier.rotation.y = -a + Math.PI / 2;
        const stSlab = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.58, 1.52), rockMat));
        stSlab.position.set(px, -1.05, pz);
        stSlab.rotation.y = -a + Math.PI / 2;
        const mossPatch1 = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.54), stepMossMat);
        mossPatch1.position.set(si % 2 === 0 ? -0.38 : 0.38, 0.32, si % 2 === 0 ? 0.34 : -0.32);
        const mossPatch2 = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.42), stepMossMat);
        mossPatch2.position.set(si % 2 === 0 ? 0.40 : -0.40, 0.32, -0.38);
        const seam = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.08, 0.12), rockDarkMat);
        seam.position.set(0, 0.30, 0.08);
        stSlab.add(mossPatch1, mossPatch2, seam);
        envGroup.add(stPier, stSlab);
      });

      // Warm Forest Fireflies (brighter, slightly larger dense swaying swarm around pines & water)
      const ffRng = createPRNG(92);
      const ffGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
      for (let i = 0; i < 38; i++) {
        const ang = (i / 38) * Math.PI * 2 + ffRng() * 0.25;
        const rad = 14.0 + envPush + ffRng() * 8.2;
        const fx = Math.cos(ang) * rad;
        const fz = Math.sin(ang) * rad;
        const fy = 0.4 + ffRng() * 3.8;
        const fMat = new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xBEF264 : 0xFEF08A, transparent: true, opacity: 0.94 });
        const fm = new THREE.Mesh(ffGeo, fMat);
        fm.position.set(fx, fy, fz);
        envGroup.add(fm);
        envFireflies.push({ mesh: fm, mat: fMat, baseX: fx, baseY: fy, baseZ: fz, phase: ffRng() * Math.PI * 2 });
      }

      // Drifting Forest Leaves
      const leafGeo = new THREE.BoxGeometry(0.32, 0.08, 0.22);
      const leafCols = [0x84CC16, 0x4ADE80, 0xFACC15];
      for (let i = 0; i < 18; i++) {
        const lm = new THREE.Mesh(leafGeo, new THREE.MeshBasicMaterial({ color: leafCols[i % 3] }));
        const la = (i / 18) * Math.PI * 2;
        const lr = 14.0 + envPush + (i % 4) * 2.5;
        envGroup.add(lm);
        envForestLeaves.push({ mesh: lm, baseX: Math.cos(la) * lr, baseZ: Math.sin(la) * lr, baseY: 5.5 + (i % 3) * 1.4, phase: i * 0.9, spd: 0.35 + (i % 4) * 0.08 });
      }

      // 4 Larger Gliding Low-Poly Forest Birds crossing closer over the river edges
      const birdWingMat = new THREE.MeshBasicMaterial({ color: 0xF8FAFC });
      for (let i = 0; i < 4; i++) {
        const bg = new THREE.Group();
        const wingL = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 0.46), birdWingMat);
        wingL.position.x = -0.64;
        const wingR = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 0.46), birdWingMat);
        wingR.position.x = 0.64;
        bg.add(wingL, wingR);
        envGroup.add(bg);
        envForestBirds.push({ mesh: bg, wingL, wingR, rad: 15.2 + envPush + (i % 2) * 3.2, baseY: 4.8 + (i % 2) * 1.4, spd: 0.34 + i * 0.04, ang: (i / 4) * Math.PI * 2, phase: i * 1.3 });
      }
    }

    function buildEnvSunset() {
      const envPush = getEnvPush();
      const pedSc = getCorePedScale();
      const pushXZ = (x, z) => {
        if (envPush <= 0) return [x, z];
        const d = Math.hypot(x, z) || 1;
        const sX = (d + envPush * 0.94) / d;
        const sZ = (d + envPush * 0.84) / d;
        return [x * sX, z * sZ];
      };
      // Deep molten amber-orange Lava Chasm at y = -6.8 (ZERO cliff/volcano/octagon merging)
      const lavaGeo = new THREE.PlaneGeometry(220, 220);
      const lavaMat = new THREE.MeshBasicMaterial({ map: getLavaRiverTex() });
      envWaterMesh = new THREE.Mesh(lavaGeo, lavaMat);
      envWaterMesh.rotation.x = -Math.PI / 2;
      envWaterMesh.position.y = -6.8;
      envGroup.add(envWaterMesh);

      const refGeo = new THREE.BoxGeometry(2.8, 0.08, 0.72);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + 0.25;
        const r = 13.8 + envPush + (i % 3) * 1.6;
        const rMat = new THREE.MeshBasicMaterial({ color: 0xFEF08A, transparent: true, opacity: 0.65 });
        const rm = new THREE.Mesh(refGeo, rMat);
        rm.position.set(Math.cos(a) * r, -6.62, Math.sin(a) * r);
        rm.rotation.y = a;
        envGroup.add(rm);
        envSunsetReflects.push({ mesh: rm, mat: rMat, phase: i * 0.65 });
      }
      // Under-arena molten magma glints & rising fire embers seen directly through open-bottom tile_pit holes
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.15;
        const r = 2.4 + (i % 3) * 3.0;
        const rMat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xFEF08A : 0xFB923C, transparent: true, opacity: 0.88 });
        const rm = new THREE.Mesh(refGeo, rMat);
        rm.position.set(Math.cos(a) * r, -6.58, Math.sin(a) * r);
        rm.rotation.y = a;
        envGroup.add(rm);
        envSunsetReflects.push({ mesh: rm, mat: rMat, phase: i * 0.55 });
      }
      const underEmberGeo = new THREE.BoxGeometry(0.45, 0.45, 0.45);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = 2.2 + (i % 3) * 2.8;
        const eMat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xFACC15 : 0xF97316, transparent: true, opacity: 0.92 });
        const em = new THREE.Mesh(underEmberGeo, eMat);
        em.position.set(Math.cos(a) * r, -6.2, Math.sin(a) * r);
        envGroup.add(em);
        envSunsetEmbers.push({ mesh: em, mat: eMat, baseY: -6.2, spd: 1.4 + (i % 3) * 0.55, phase: i * 0.62 });
      }

      const rockTerrMat = new THREE.MeshStandardMaterial({ color: 0xA83A1E, map: getVoxelTex(0xA83A1E, 'rock'), roughness: 0.88 });
      const rockMidMat  = new THREE.MeshStandardMaterial({ color: 0x8F2D15, map: getVoxelTex(0x8F2D15, 'rock'), roughness: 0.9 });
      const rockDarkMat = new THREE.MeshStandardMaterial({ color: 0x6B200E, map: getVoxelTex(0x6B200E, 'rock'), roughness: 0.92 });
      const marbleMat   = new THREE.MeshStandardMaterial({ color: 0xEFECE6, map: getVoxelTex(0xEFECE6, 'marble'), roughness: 0.45 });
      const goldMat     = new THREE.MeshStandardMaterial({ color: 0xF59E0B, roughness: 0.36, metalness: 0.3 });
      const obsMat      = new THREE.MeshStandardMaterial({ color: 0x1F1A1A, map: getVoxelTex(0x1F1A1A, 'obsidian'), roughness: 0.84 });
      const obsDarkMat  = new THREE.MeshStandardMaterial({ color: 0x2C2322, roughness: 0.88 });
      const trunkMat    = new THREE.MeshStandardMaterial({ color: 0x6B3A18, map: getVoxelTex(0x6B3A18, 'wood'), roughness: 0.88 });
      const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x4D7C0F, map: getVoxelTex(0x4D7C0F, 'grass'), roughness: 0.8 });

      // Bold Elevated Octagon Support Pillar strictly r <= 7.2 (leaves empty lava moat when OUTER RING/RING 2 fall!)
      const capBase = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(7.2 * pedSc, 5.4 * pedSc, 1.8, 8), rockMidMat), true);
      capBase.rotation.y = Math.PI / 8;
      capBase.position.y = -1.4;
      applyPitStencilCutout(capBase);
      const supPillar = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(5.0 * pedSc, 5.8 * pedSc, 5.0, 8), rockDarkMat));
      supPillar.rotation.y = Math.PI / 8;
      supPillar.position.y = -4.6;
      applyPitStencilCutout(supPillar);
      const splash = new THREE.Mesh(
        new THREE.RingGeometry(5.8 * pedSc, 8.2 * pedSc, 8),
        new THREE.MeshBasicMaterial({ color: 0xFDE047, transparent: true, opacity: 0.82, side: THREE.DoubleSide })
      );
      splash.rotation.x = -Math.PI / 2;
      splash.rotation.z = Math.PI / 8;
      splash.position.y = -6.65;
      envGroup.add(capBase, supPillar, splash);

      // Stepped Terracotta Canyon Plateaus kept strictly outside r >= 16.2 + envPush
      function addTerrace(px0, pz0, w, d, h, topY, mat = rockTerrMat) {
        const [px, pz] = pushXZ(px0, pz0);
        const blk = addOutline(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
        blk.position.set(px, topY - h / 2, pz);
        envGroup.add(blk);
      }
      addTerrace(-23.5, -13.5, 14.5, 14.0, 6.2, -0.8, rockTerrMat);
      addTerrace(-24.5,   4.0, 12.5, 16.0, 5.6, -1.3, rockMidMat);
      addTerrace(-28.0,   1.8, 6.0,  10.0, 2.0,  0.7, rockTerrMat);
      addTerrace(-24.5,  17.5, 12.5,  8.5, 4.8, -2.2, rockDarkMat);
      addTerrace( 22.8,  13.8, 14.5, 14.5, 5.6, -1.2, rockTerrMat);
      addTerrace( 20.8,  12.0, 10.5, 10.5, 1.2, -0.2, rockMidMat);
      addTerrace( -7.5,  19.5,  6.4,  5.2, 2.8, -4.2, rockMidMat);

      // White-Marble Greek Temple (scale 0.78) cleanly centered on flat upper-left acropolis
      const [temX, temZ] = pushXZ(-21.8, -13.0);
      const tGrp = new THREE.Group();
      tGrp.scale.setScalar(0.78);
      tGrp.position.set(temX, -0.8, temZ);
      tGrp.rotation.y = 0.22;
      tGrp.add(addOutline(new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.45, 7.6), marbleMat)));
      tGrp.children[0].position.y = 0.22;
      const st2 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.45, 6.6), marbleMat));
      st2.position.y = 0.67;
      const st3 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.45, 5.6), marbleMat));
      st3.position.y = 1.12;
      tGrp.add(st2, st3);
      for (let cx = -3.4; cx <= 3.41; cx += 2.25) {
        [-2.0, 2.0].forEach((cz) => {
          const col = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 3.3, 8), marbleMat), true);
          col.position.set(cx, 3.0, cz);
          const cap = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.3, 1.0), marbleMat), true);
          cap.position.set(cx, 4.75, cz);
          tGrp.add(col, cap);
        });
      }
      const ent = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.55, 6.2), marbleMat));
      ent.position.y = 5.15;
      tGrp.add(ent);
      const pedGeo = new THREE.CylinderGeometry(3.2, 3.2, 8.8, 3);
      pedGeo.rotateZ(Math.PI / 2);
      const pedMesh = addOutline(new THREE.Mesh(pedGeo, marbleMat));
      pedMesh.scale.set(1, 0.56, 1.08);
      pedMesh.position.y = 6.25;
      tGrp.add(pedMesh);
      const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.24, 0.3), goldMat);
      goldTrim.position.set(0, 5.42, 3.05);
      const goldRidge = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.26, 0.34), goldMat);
      goldRidge.position.set(0, 7.12, 0);
      tGrp.add(goldTrim, goldRidge);
      envGroup.add(tGrp);

      // 4 White-Marble Columns (2 intact, 2 broken) on Lower-Right Plateau (cleanly separated!)
      [
        { x: 18.8, z:  9.2, h: 4.3, intact: true },
        { x: 23.0, z: 10.6, h: 4.3, intact: true },
        { x: 17.5, z: 13.8, h: 2.2, intact: false },
        { x: 21.6, z: 15.0, h: 2.7, intact: false }
      ].forEach((c) => {
        const [cx, cz] = pushXZ(c.x, c.z);
        const cg = new THREE.Group();
        cg.position.set(cx, -0.2, cz);
        const plinth = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.42, 1.55), marbleMat), true);
        plinth.position.y = 0.21;
        const shaft = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.50, c.h, 8), marbleMat), true);
        shaft.position.y = 0.42 + c.h / 2;
        cg.add(plinth, shaft);
        if (c.intact) {
          const cap = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.36, 1.42), marbleMat), true);
          cap.position.y = 0.42 + c.h + 0.18;
          cg.add(cap);
        }
        envGroup.add(cg);
      });

      // TWO Dark Obsidian Stepped Volcanoes from lava chasm floor cleanly clear of octagon & cliffs!
      const emRng = createPRNG(515);
      const emberGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
      function addVolcano(vx0, vz0, scale) {
        const [vx, vz] = pushXZ(vx0, vz0);
        const vGrp = new THREE.Group();
        vGrp.position.set(vx, -6.8, vz);
        for (let t = 0; t < 7; t++) {
          const rTop = (7.4 - t * 0.88) * scale;
          const rBot = (8.3 - t * 0.88) * scale;
          const step = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 1.42 * scale, 8), t % 2 === 0 ? obsMat : obsDarkMat), true);
          step.rotation.y = Math.PI / 8;
          step.position.y = t * 1.35 * scale + 0.68;
          vGrp.add(step);
        }
        const ventMat = new THREE.MeshBasicMaterial({ color: 0xFF9E00 });
        const vent = new THREE.Mesh(new THREE.CylinderGeometry(1.45 * scale, 1.1 * scale, 0.52, 8), ventMat);
        vent.position.y = 7 * 1.35 * scale + 0.22;
        vGrp.add(vent);
        envSunsetMagmas.push({ mesh: vent, phase: vx * 0.4 });

        for (let e = 0; e < 12; e++) {
          const eMat = new THREE.MeshBasicMaterial({ color: e % 2 === 0 ? 0xFACC15 : 0xFB923C, transparent: true, opacity: 0.92 });
          const em = new THREE.Mesh(emberGeo, eMat);
          const baseY = 7 * 1.35 * scale + 0.45;
          em.position.set((emRng() - 0.5) * 1.8, baseY, (emRng() - 0.5) * 1.8);
          vGrp.add(em);
          envSunsetEmbers.push({ mesh: em, mat: eMat, baseY, spd: 1.4 + emRng() * 1.2, phase: emRng() * 4.5 });
        }
        envGroup.add(vGrp);
      }
      addVolcano(6.5, -20.8, 0.58);
      addVolcano(24.8, -14.2, 0.60);

      // 5 Swaying Voxel Palm Trees placed strictly on verified cliff surfaces (ZERO lava-floating or column overlap!)
      [
        [-17.0, -0.8, -17.2, 0.22],
        [-21.2, -1.3,   1.2, -0.25],
        [-22.6, -1.3,   6.2, 0.15],
        [-22.5, -1.3,  11.2, -0.2],
        [ 26.2, -1.2,  11.5, 0.25]
      ].forEach(([px0, py, pz0, tilt], i) => {
        const [px, pz] = pushXZ(px0, pz0);
        const pGrp = new THREE.Group();
        pGrp.position.set(px, py, pz);
        for (let s = 0; s < 5; s++) {
          const seg = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.85, 0.52), trunkMat), true);
          seg.position.set(s * tilt * 0.22, s * 0.78 + 0.4, 0);
          pGrp.add(seg);
        }
        const crown = new THREE.Group();
        crown.position.set(4 * tilt * 0.22, 4.25, 0);
        for (let l = 0; l < 6; l++) {
          const a = (l / 6) * Math.PI * 2;
          const frond = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.28, 0.84), palmLeafMat), true);
          frond.position.set(Math.cos(a) * 1.1, -0.08, Math.sin(a) * 1.1);
          frond.rotation.y = -a;
          frond.rotation.z = -0.22;
          crown.add(frond);
        }
        pGrp.add(crown);
        envGroup.add(pGrp);
        envSunsetPalms.push({ mesh: pGrp, phase: i * 1.1 });
      });

      // 4 Colorful Voxel Hot-Air Balloons Drifting Closer in Warm Horizon Sky
      [
        { x: 12.2, y: 3.6, z: -14.2 - envPush * 0.45, c1: 0xEF4444, c2: 0x3B82F6 },
        { x: 17.6, y: 5.0, z: -14.8 - envPush * 0.45, c1: 0xF97316, c2: 0xEAB308 },
        { x: -15.2, y: 4.5, z: -15.2 - envPush * 0.45, c1: 0xEC4899, c2: 0xFACC15 },
        { x: -20.2, y: 3.4, z: -11.4 - envPush * 0.45, c1: 0x22C55E, c2: 0xFDE047 }
      ].forEach((b, i) => {
        const bg = new THREE.Group();
        bg.position.set(b.x, b.y, b.z);
        bg.scale.setScalar(1.22);
        const envTop = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.45, 1.65), new THREE.MeshStandardMaterial({ color: b.c1, roughness: 0.7 })), true);
        envTop.position.y = 0.8;
        const envBot = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.85, 1.25), new THREE.MeshStandardMaterial({ color: b.c2, roughness: 0.7 })), true);
        envBot.position.y = -0.35;
        const basket = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.52, 0.62), trunkMat), true);
        basket.position.y = -1.45;
        bg.add(envTop, envBot, basket);
        envGroup.add(bg);
        envSunsetBalloons.push({ mesh: bg, baseX: b.x, baseY: b.y, phase: i * 1.7 });
      });

      // Larger Billowing Rising Volcano Ash/Smoke Plumes above the cones
      const plumeGeo = new THREE.BoxGeometry(2.05, 2.05, 2.05);
      [[6.5, -20.8], [24.8, -14.2]].forEach(([vx0, vz0], vi) => {
        const [vx, vz] = pushXZ(vx0, vz0);
        for (let k = 0; k < 5; k++) {
          const pm = new THREE.MeshBasicMaterial({ color: k === 0 ? 0xEA580C : (k % 2 === 0 ? 0x451A03 : 0x7C2D12), transparent: true, opacity: 0.58 });
          const mesh = new THREE.Mesh(plumeGeo, pm);
          mesh.position.set(vx, 3.8, vz);
          envGroup.add(mesh);
          envSunsetPlumes.push({ mesh, mat: pm, baseX: vx, baseY: 3.8, baseZ: vz, phase: vi * 1.9 + k * 0.8, spd: 0.72 + k * 0.08 });
        }
      });

      // Denser Rising Lava Ember Streams
      const embGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        const er = 14.8 + envPush + (i % 4) * 2.5;
        const em = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xFDE047 : 0xFB923C, transparent: true, opacity: 0.9 });
        const mesh = new THREE.Mesh(embGeo, em);
        mesh.position.set(Math.cos(a) * er, -5.8, Math.sin(a) * er);
        envGroup.add(mesh);
        envSunsetEmbers.push({ mesh, mat: em, baseY: -5.8, spd: 0.85 + (i % 4) * 0.22, phase: i * 0.45 });
      }
    }

    function buildEnvOffice() {
      const envPush = getEnvPush();
      const pedSc = getCorePedScale();
      const pushXZ = (x, z) => {
        if (envPush <= 0) return [x, z];
        const d = Math.hypot(x, z) || 1;
        const sX = (d + envPush * 0.92) / d;
        const sZ = (d + envPush * 0.68) / d;
        return [x * sX, z * sZ];
      };
      // Cool Slate-Blue Tiled Office Floor + Warm Golden Recessed Octagon Well (always cleanly outside octagon!)
      const officeShape = new THREE.Shape();
      officeShape.moveTo(-110, -110); officeShape.lineTo(110, -110); officeShape.lineTo(110, 110); officeShape.lineTo(-110, 110); officeShape.closePath();
      const wellHole = new THREE.Path();
      const padR = Math.max(13.4, getArenaLevelSpec(currentArenaLevel).outerR);
      const wellR = padR + 4.4;
      const wellApothem = wellR * Math.cos(Math.PI / 8);
      const padApothem = padR * Math.cos(Math.PI / 8);
      // Push outer floor props strictly outside the octagonal well & oak balustrade (ZERO blending!)
      const pushOutsideWell = (x, z, clearance = 3.2) => {
        const octD = Math.max(Math.abs(x), Math.abs(z), (Math.abs(x) + Math.abs(z)) * 0.7071) || 1;
        const target = Math.max(octD + envPush, wellApothem + clearance);
        const s = target / octD;
        return [x * s, z * s];
      };
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const wx = Math.cos(a) * wellR;
        const wy = Math.sin(a) * wellR;
        if (i === 0) wellHole.moveTo(wx, wy); else wellHole.lineTo(wx, wy);
      }
      officeShape.holes.push(wellHole);
      const floorGeo = new THREE.ExtrudeGeometry(officeShape, { depth: 1.85, bevelEnabled: false });
      floorGeo.rotateX(-Math.PI / 2);
      const officeFloorMat = new THREE.MeshStandardMaterial({ color: 0x6C7D95, roughness: 0.78 });
      const officeFloor = new THREE.Mesh(floorGeo, officeFloorMat);
      officeFloor.position.y = -3.45;
      envGroup.add(officeFloor);

      // Subtle floor grid tiles on outer blue-grey deck
      const tileA = new THREE.MeshStandardMaterial({ color: 0x62738B, roughness: 0.8 });
      for (let gx = -13; gx <= 13; gx++) {
        for (let gz = -10; gz <= 10; gz++) {
          const tx = gx * 3.1, tz = gz * 3.1;
          if (Math.max(Math.abs(tx), Math.abs(tz), (Math.abs(tx) + Math.abs(tz)) * 0.7071) < wellApothem + 1.4 || (gx + gz) % 2 !== 0) continue;
          const tm = new THREE.Mesh(new THREE.PlaneGeometry(2.95, 2.95), tileA);
          tm.rotation.x = -Math.PI / 2;
          tm.position.set(tx, -1.58, tz);
          envGroup.add(tm);
        }
      }

      // Recessed Glowing Amber Atrium Well beneath/around the octagon platform
      const goldWell = new THREE.Mesh(
        new THREE.CylinderGeometry(wellR + 0.8, wellR + 0.8, 0.3, 8),
        new THREE.MeshBasicMaterial({ color: 0xC98632 })
      );
      goldWell.rotation.y = Math.PI / 8;
      goldWell.position.y = -3.35;
      const underPed = new THREE.Mesh(
        new THREE.CylinderGeometry(7.2 * pedSc, 6.8 * pedSc, 2.6, 8),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65 })
      );
      underPed.rotation.y = Math.PI / 8;
      underPed.position.y = -1.65;
      applyPitStencilCutout(underPed);
      envGroup.add(goldWell, underPed);

      // Outer Atrium Glass Balustrade framing the amber well
      const oakMat = new THREE.MeshStandardMaterial({ color: 0xB47B48, map: getVoxelTex(0xB47B48, 'wood'), roughness: 0.62 });
      const wellGlassMat = new THREE.MeshBasicMaterial({ color: 0x7DD3FC, transparent: true, opacity: 0.34 });
      const railR = wellR + 0.05;
      const railLenScale = railR / 17.85;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const aN = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
        const mx = (Math.cos(a) + Math.cos(aN)) * 0.5 * railR;
        const mz = (Math.sin(a) + Math.sin(aN)) * 0.5 * railR;
        const ang = -(a + Math.PI / 8) + Math.PI / 2;
        const wg = new THREE.Mesh(new THREE.BoxGeometry(13.4 * railLenScale, 1.05, 0.16), wellGlassMat);
        wg.position.set(mx, -1.05, mz);
        wg.rotation.y = ang;
        const wr = addOutline(new THREE.Mesh(new THREE.BoxGeometry(13.6 * railLenScale, 0.24, 0.44), oakMat), true);
        wr.position.set(mx, -0.45, mz);
        wr.rotation.y = ang;
        envGroup.add(wg, wr);
      }

      // Warm Cream-Gold Colonnade Back Wall flush outside back balustrade
      const creamMat = new THREE.MeshStandardMaterial({ color: 0xE9C789, roughness: 0.72 });
      const winGlowMat = new THREE.MeshBasicMaterial({ color: 0xFEF3C7 });
      const backZ = -(wellApothem + 2.4);
      const backWin = new THREE.Mesh(new THREE.PlaneGeometry(76 + envPush * 2, 18), winGlowMat);
      backWin.position.set(0, 6.2, backZ - 1.2);
      envGroup.add(backWin);
      [-14.5, -7.2, 0, 7.2, 14.5].forEach((cx, i) => {
        const cxPush = cx * (1 + envPush * 0.032);
        const col = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.7, 15.5, 1.7), creamMat), true);
        col.position.set(cxPush, 5.8, backZ);
        envGroup.add(col);
        if (i < 4) {
          const sMat = new THREE.MeshBasicMaterial({ color: 0xFDE68A, transparent: true, opacity: 0.14, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
          const shaft = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 15.5), sMat);
          shaft.position.set(cxPush + 3.6, 3.6, backZ + 2.2);
          shaft.rotation.x = -0.36;
          envGroup.add(shaft);
          envOfficeScreens.push({ mat: sMat, isShaft: true, phase: i * 1.1 });
        }
      });

      // Open Steel-Framed Glass Elevator Shafts at Back-Left & Back-Right (cleanly outside balustrade)
      const shaftFrameMat = new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.52 });
      const shaftGlassMat = new THREE.MeshBasicMaterial({ color: 0x38BDF8, transparent: true, opacity: 0.32 });
      const cabGlowMat = new THREE.MeshBasicMaterial({ color: 0xBAE6FD });
      const doorMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45 });
      [-23.5, 23.5].forEach((ex0, i) => {
        const [ex, ez] = pushOutsideWell(ex0, -9.5, 4.2);
        const doorFrame = addOutline(new THREE.Mesh(new THREE.BoxGeometry(4.1, 3.6, 4.1), shaftFrameMat));
        doorFrame.position.set(ex, 0.2, ez);
        const doorPanel = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.7, 0.24), doorMat), true);
        doorPanel.position.set(ex, -0.2, ez + 2.02);
        const glassBox = new THREE.Mesh(new THREE.BoxGeometry(4.0, 8.8, 4.0), shaftGlassMat);
        glassBox.position.set(ex, 6.4, ez);
        const topCap = addOutline(new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.48, 4.4), shaftFrameMat), true);
        topCap.position.set(ex, 10.9, ez);
        const midCap = addOutline(new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.44, 4.4), shaftFrameMat), true);
        midCap.position.set(ex, 2.1, ez);
        [[-2.0, -2.0], [2.0, -2.0], [-2.0, 2.0], [2.0, 2.0]].forEach(([px, pz]) => {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.36, 9.0, 0.36), shaftFrameMat);
          post.position.set(ex + px, 6.4, ez + pz);
          envGroup.add(post);
        });
        const cab = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.1, 2.8), cabGlowMat), true);
        cab.position.set(ex, 5.8, ez);
        envGroup.add(doorFrame, doorPanel, glassBox, topCap, midCap, cab);
        envOfficeElevators.push({ mesh: cab, baseY: 5.8, phase: i * 2.8 });
      });

      // 4 Oak Cubicle Desks with Dual Monitors, Chairs & Blue Desk Fans
      const deskOakMat = new THREE.MeshStandardMaterial({ color: 0xB87E48, map: getVoxelTex(0xB87E48, 'wood'), roughness: 0.72 });
      const chairMat   = new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.65 });
      const fanMat     = new THREE.MeshStandardMaterial({ color: 0x38BDF8, roughness: 0.45 });
      function addWorkstation(wx0, wz0, rotY, idx) {
        const [wx, wz] = pushOutsideWell(wx0, wz0, 3.4);
        const wg = new THREE.Group();
        wg.position.set(wx, -1.6, wz);
        wg.rotation.y = rotY;
        const top = addOutline(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.26, 1.65), deskOakMat), true);
        top.position.y = 1.2;
        const backWall = addOutline(new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.85, 0.24), deskOakMat), true);
        backWall.position.set(0, 1.0, -0.82);
        const sideL = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.6, 1.6), deskOakMat), true);
        sideL.position.set(-1.65, 0.85, 0);
        const sideR = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.6, 1.6), deskOakMat), true);
        sideR.position.set(1.65, 0.85, 0);
        const scrMat1 = new THREE.MeshBasicMaterial({ color: 0x38BDF8, transparent: true, opacity: 0.92 });
        const scrMat2 = new THREE.MeshBasicMaterial({ color: 0x7DD3FC, transparent: true, opacity: 0.92 });
        const m1 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.82, 0.14), scrMat1), true);
        m1.position.set(-0.65, 1.82, -0.36); m1.rotation.y = 0.18;
        const m2 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.82, 0.14), scrMat2), true);
        m2.position.set(0.65, 1.82, -0.36); m2.rotation.y = -0.18;
        const seat = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.95), chairMat), true);
        seat.position.set(0, 0.72, 0.92);
        const backrest = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.9, 0.2), chairMat), true);
        backrest.position.set(0, 1.18, 1.32);
        wg.add(top, backWall, sideL, sideR, m1, m2, seat, backrest);
        if (idx % 2 === 1) {
          const fanBase = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.25, 8), fanMat);
          fanBase.position.set(2.3, 0.12, 0.2);
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.2, 0.16), fanMat);
          blade.position.set(2.3, 0.85, 0.2);
          wg.add(fanBase, blade);
          envOfficeFans.push({ mesh: blade, spd: 5.5 });
        }
        envGroup.add(wg);
        envOfficeScreens.push({ mat: scrMat1, phase: idx * 1.1 }, { mat: scrMat2, phase: idx * 1.7 + 0.5 });
      }
      addWorkstation(-23.2, 6.2,  0.55, 0);
      addWorkstation(-17.8, 12.0, 0.42, 1);
      addWorkstation( 17.8, 12.0, -0.42, 2);
      addWorkstation( 23.2, 6.2,  -0.55, 3);

      // Big Chunky Terracotta Coffee Mug centered cleanly inside front amber moat (ZERO rail/pad collision!)
      const mugMat = new THREE.MeshStandardMaterial({ color: 0xD96B43, roughness: 0.56 });
      const coffeeMat = new THREE.MeshBasicMaterial({ color: 0x3E2112 });
      const mugZ = (padApothem + wellApothem) * 0.5;
      const mugGrp = new THREE.Group();
      mugGrp.scale.setScalar(0.84);
      mugGrp.position.set(0, -1.6, mugZ);
      const mugBody = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.15, 2.25, 2.15), mugMat));
      mugBody.position.y = 1.12;
      const coffeeTop = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 1.72), coffeeMat);
      coffeeTop.rotation.x = -Math.PI / 2;
      coffeeTop.position.y = 2.26;
      const handle = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.22, 0.42), mugMat), true);
      handle.position.set(1.28, 1.18, 0);
      mugGrp.add(mugBody, coffeeTop, handle);
      envGroup.add(mugGrp);

      const puffGeo = new THREE.BoxGeometry(0.50, 0.50, 0.50);
      for (let i = 0; i < 6; i++) {
        const pMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.5 });
        const pm = new THREE.Mesh(puffGeo, pMat);
        pm.position.set((i % 2 === 0 ? -0.32 : 0.32), 1.2, mugZ);
        envGroup.add(pm);
        envSteamPuffs.push({ mesh: pm, baseY: 1.2, phase: i * 0.42 });
      }

      // Hanging Amber Lanterns, Pastel Sticky-Note Clouds & Corner Potted Plants
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xFBBF24 });
      [[-15.5, 5.2, -11.5], [-6.8, 7.6, -13.5], [6.8, 7.6, -13.5], [15.5, 5.2, -11.5]].forEach(([lx0, ly, lz0], i) => {
        const [lx, lz] = pushXZ(lx0, lz0);
        const lg = new THREE.Group();
        lg.position.set(lx, ly, lz);
        const cord = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.2, 0.12), shaftFrameMat);
        cord.position.y = 2.1;
        const lantern = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.55, 1.35), lampMat), true);
        lg.add(cord, lantern);
        envGroup.add(lg);
        envOfficeLamps.push({ mesh: lg, phase: i * 1.4 });
      });

      const cloudMat = new THREE.MeshStandardMaterial({ color: 0xBAE6FD, roughness: 0.72 });
      const noteCols = [0xFEF08A, 0xF9A8D4, 0x86EFAC, 0xFDBA74];
      [-14.5, 14.5].forEach((cx, s) => {
        const cg = new THREE.Group();
        cg.position.set(cx * (1 + envPush * 0.032), 4.2, backZ + 3.6);
        const c1 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 1.2), cloudMat), true);
        const c2 = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.4, 1.1), cloudMat), true);
        c2.position.y = 1.4;
        cg.add(c1, c2);
        noteCols.forEach((nc, ni) => {
          const note = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.14), new THREE.MeshBasicMaterial({ color: nc }));
          note.position.set(-1.3 + ni * 0.85, (ni % 2 === 0 ? 0.35 : -0.35), 0.65);
          cg.add(note);
        });
        envGroup.add(cg);
      });

      const potMat = new THREE.MeshStandardMaterial({ color: 0x9A3412, roughness: 0.8 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x4D7C0F, map: getVoxelTex(0x4D7C0F, 'grass'), roughness: 0.82 });
      [[-25.5, 1.5], [25.5, 1.5]].forEach(([px0, pz0], i) => {
        const [px, pz] = pushOutsideWell(px0, pz0, 3.0);
        const pg = new THREE.Group();
        pg.position.set(px, -1.6, pz);
        const pot = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.1, 1.15), potMat), true);
        pot.position.y = 0.55;
        const crown = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.65, 1.75), leafMat));
        crown.position.y = 2.05;
        pg.add(pot, crown);
        envGroup.add(pg);
        envOfficePlants.push({ mesh: pg, phase: i * 1.9 });
      });

      // 4 Clean White Origami Paper Planes Gliding Smoothly (zero tail sticks)
      const planeGeo = new THREE.ConeGeometry(0.92, 2.25, 3);
      planeGeo.rotateX(Math.PI / 2);
      const planeMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF });
      [
        { rad: 14.8 + envPush * 0.6, baseY: 3.4, spd: 0.58, ang: 0.4, phase: 0 },
        { rad: 14.2 + envPush * 0.6, baseY: 4.5, spd: -0.52, ang: 2.5, phase: 2.1 },
        { rad: 15.8 + envPush * 0.6, baseY: 2.9, spd: 0.62, ang: 4.6, phase: 4.0 },
        { rad: 16.8 + envPush * 0.6, baseY: 5.1, spd: -0.48, ang: 1.4, phase: 1.1 }
      ].forEach((p) => {
        const pg = new THREE.Group();
        const pm = addOutline(new THREE.Mesh(planeGeo, planeMat), true);
        pg.add(pm);
        envGroup.add(pg);
        envOfficePlanes.push({ mesh: pg, ...p });
      });

      // Drifting Loose Memo Paper Sheets in the Atrium Breeze
      const sheetGeo = new THREE.BoxGeometry(0.55, 0.04, 0.72);
      const sheetCols = [0xFFFFFF, 0xFEF08A, 0xBAE6FD];
      for (let i = 0; i < 12; i++) {
        const sm = new THREE.Mesh(sheetGeo, new THREE.MeshBasicMaterial({ color: sheetCols[i % 3] }));
        const sa = (i / 12) * Math.PI * 2;
        const sr = 14.8 + envPush + (i % 3) * 2.6;
        envGroup.add(sm);
        envOfficePapers.push({ mesh: sm, baseX: Math.cos(sa) * sr, baseZ: Math.sin(sa) * sr, baseY: 4.8 + (i % 3) * 1.2, phase: i * 1.1, spd: 0.28 + (i % 3) * 0.07 });
      }
    }

    function buildEnvCity() {
      const envPush = getEnvPush();
      const pedSc = getCorePedScale();
      const pushXZ = (x, z) => {
        if (envPush <= 0) return [x, z];
        const d = Math.hypot(x, z) || 1;
        const sX = (d + envPush * 0.94) / d;
        const sZ = (d + envPush * 0.78) / d;
        return [x * sX, z * sZ];
      };
      // Deep Midnight City Street Grid at y = -7.5 + Lane Dashes + Crosswalks (ZERO rail/building collisions!)
      const streetFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(220, 220),
        new THREE.MeshStandardMaterial({ color: 0x0C1224, roughness: 0.92 })
      );
      streetFloor.rotation.x = -Math.PI / 2;
      streetFloor.position.y = -7.5;
      envGroup.add(streetFloor);

      const dashMat = new THREE.MeshBasicMaterial({ color: 0x67E8F9, transparent: true, opacity: 0.55 });
      const walkMat = new THREE.MeshBasicMaterial({ color: 0xE2E8F0, transparent: true, opacity: 0.6 });
      const padRCity = Math.max(13.4, getArenaLevelSpec(currentArenaLevel).outerR);
      const sideRoadX = padRCity + 2.9;
      const frontRoadZ = padRCity * 0.924 + 2.9;
      for (let d = -36; d <= 36; d += 3.5) {
        if (Math.abs(d) > 8 && Math.abs(d) < 22 + envPush * 0.85) {
          const l1 = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 1.7), dashMat);
          l1.rotation.x = -Math.PI / 2; l1.position.set(-sideRoadX, -7.45, d);
          const l2 = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 1.7), dashMat);
          l2.rotation.x = -Math.PI / 2; l2.position.set(sideRoadX, -7.45, d);
          envGroup.add(l1, l2);
        }
        const h1 = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.28), dashMat);
        h1.rotation.x = -Math.PI / 2; h1.position.set(d, -7.45, frontRoadZ);
        envGroup.add(h1);
      }
      [[-sideRoadX, 11.4 + envPush * 0.65], [sideRoadX, 11.4 + envPush * 0.65]].forEach(([wx, wz]) => {
        for (let s = -2.0; s <= 2.1; s += 0.8) {
          const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 1.6), walkMat);
          bar.rotation.x = -Math.PI / 2; bar.position.set(wx + s, -7.44, wz);
          envGroup.add(bar);
        }
      });

      // Lit Central Skyscraper Core strictly r <= 7.2
      const bldgMat = new THREE.MeshStandardMaterial({ color: 0x10172E, roughness: 0.72, metalness: 0.25 });
      const bldgLitMat = new THREE.MeshStandardMaterial({ color: 0x172142, roughness: 0.68, metalness: 0.22 });
      const coreCollar = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(7.2 * pedSc, 6.4 * pedSc, 1.2, 8), bldgLitMat), true);
      coreCollar.rotation.y = Math.PI / 8;
      coreCollar.position.y = -0.9;
      applyPitStencilCutout(coreCollar);
      const coreTower = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(6.4 * pedSc, 6.8 * pedSc, 6.2, 8), bldgMat));
      coreTower.rotation.y = Math.PI / 8;
      coreTower.position.y = -4.4;
      applyPitStencilCutout(coreTower);
      envGroup.add(coreCollar, coreTower);
      // Neon lane dashes running directly underneath the helipad (visible through tile_pit holes!)
      for (let d = -9; d <= 9; d += 3.0) {
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 1.6), dashMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(d * 0.6, -7.42, d);
        envGroup.add(dash);
      }
      for (let row = 0; row < 3; row++) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const wMat = new THREE.MeshBasicMaterial({ color: (i + row) % 2 === 0 ? 0x38BDF8 : 0x67E8F9, transparent: true, opacity: 0.82 });
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.2 * pedSc, 0.42, 0.2), wMat);
          win.position.set(Math.cos(a) * 6.2 * pedSc, -2.3 - row * 1.75, Math.sin(a) * 6.2 * pedSc);
          win.rotation.y = -a + Math.PI / 2;
          envGroup.add(win);
          envCityNeons.push({ mat: wMat, phase: i * 0.7 + row * 0.4 });
        }
      }

      // 10 Neon-Lit Skyscrapers positioned cleanly OUTSIDE BOTH monorail corridors AND all 3 car avenues
      const neonCols = [0x22D3EE, 0xEC4899, 0xA855F7];
      const winBuildingMat = new THREE.MeshStandardMaterial({ color: 0x15203E, map: getVoxelTex(0x15203E, 'window'), roughness: 0.65 });
      const dishMat = new THREE.MeshStandardMaterial({ color: 0xCBD5E1, roughness: 0.42 });
      const bldgs = [
        { x: -24.5, z: -13.5, w: 6.0, d: 6.0, h: 16.2, col: 0, dish: true,  bb: -1 },
        { x: -23.5, z: -18.5, w: 5.8, d: 5.8, h: 17.5, col: 0, dish: false, bb: -1 },
        { x:  -8.5, z: -22.5, w: 6.2, d: 5.2, h: 17.2, col: 0, dish: false, bb: -1 },
        { x:   9.5, z: -19.5, w: 6.4, d: 5.4, h: 18.2, col: 1, dish: false, bb:  1 },
        { x:  23.5, z: -17.8, w: 6.0, d: 5.6, h: 17.2, col: 2, dish: false, bb: -1 },
        { x:  26.2, z: -12.5, w: 6.2, d: 6.2, h: 16.4, col: 0, dish: true,  bb: -1 },
        { x: -25.8, z:  11.0, w: 6.0, d: 5.8, h: 13.8, col: 0, dish: true,  bb:  0 },
        { x: -22.5, z:  22.0, w: 5.6, d: 5.6, h: 11.4, col: 1, dish: true,  bb: -1 },
        { x:  26.2, z:   6.5, w: 6.0, d: 6.0, h: 14.0, col: 2, dish: true,  bb:  2 },
        { x:  23.8, z:  22.0, w: 5.8, d: 5.8, h: 11.8, col: 1, dish: false, bb: -1 }
      ];
      bldgs.forEach((b, i) => {
        let [bx, bz] = pushXZ(b.x, b.z);
        if (Math.abs(b.x) >= 20) bx = Math.sign(b.x) * Math.max(Math.abs(bx), sideRoadX + 2.4 + b.w * 0.5);
        if (b.z >= 18) bz = Math.max(bz, frontRoadZ + 2.4 + b.d * 0.5);
        const bg = new THREE.Group();
        bg.position.set(bx, -7.5, bz);
        const body = addOutline(new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), i % 3 === 1 ? winBuildingMat : (i % 2 === 0 ? bldgMat : bldgLitMat)));
        body.position.y = b.h / 2;
        bg.add(body);

        const nc = neonCols[b.col % 3];
        for (let row = 0; row < 4; row++) {
          const sMat = new THREE.MeshBasicMaterial({ color: nc, transparent: true, opacity: 0.85 });
          const strip = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.16, 0.34, b.d + 0.16), sMat);
          strip.position.y = b.h * 0.28 + row * (b.h * 0.17);
          bg.add(strip);
          envCityNeons.push({ mat: sMat, phase: i * 0.7 + row * 0.45 });
        }

        if (b.bb >= 0) {
          const bbMat = new THREE.MeshBasicMaterial({ map: getPixelBillboardTex(b.bb), transparent: true, opacity: 0.96 });
          const bb = addOutline(new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.5, 0.24), bbMat), true);
          bb.position.set(b.x < 0 ? b.w * 0.52 : (b.x > 18 ? -b.w * 0.52 : 0), b.h * 0.65, b.z < -15 ? b.d * 0.55 : 0);
          bb.rotation.y = b.x < 0 ? Math.PI / 2 : (b.x > 18 ? -Math.PI / 2 : 0);
          bg.add(bb);
          envCityNeons.push({ mat: bbMat, phase: b.bb * 1.6 });
        }

        if (b.dish) {
          const dStem = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.75, 0.45), bldgLitMat);
          dStem.position.y = b.h + 0.35;
          const dHead = new THREE.Group();
          dHead.position.y = b.h + 0.85;
          dHead.rotation.set(0.65, 0, -0.45);
          const dish = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(1.18, 0.36, 0.48, 8), dishMat), true);
          const spike = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.85, 0.16), dishMat);
          spike.position.y = 0.55;
          const bMat = new THREE.MeshBasicMaterial({ color: 0xFF2244, transparent: true, opacity: 0.95 });
          const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), bMat);
          beacon.position.y = 1.02;
          dHead.add(dish, spike, beacon);
          bg.add(dStem, dHead);
          envCityNeons.push({ mat: bMat, phase: i * 1.4 });
        }
        envGroup.add(bg);
      });

      // Two Diagonal Elevated Monorails with pylons cleanly outside car avenues
      function buildDiagonalRail(x0, z0, x1, z1, colHex, dir, prog, pylonPs) {
        const dx = x1 - x0, dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        const ang = Math.atan2(dz, dx);
        const railY = -1.8;
        const railMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.52 });
        const glowMat = new THREE.MeshBasicMaterial({ color: colHex });
        const beam = addOutline(new THREE.Mesh(new THREE.BoxGeometry(len + 18, 0.58, 1.7), railMat), true);
        beam.position.set((x0 + x1) * 0.5, railY, (z0 + z1) * 0.5);
        beam.rotation.y = -ang;
        const neonTrack = new THREE.Mesh(new THREE.BoxGeometry(len + 18, 0.16, 1.82), glowMat);
        neonTrack.position.set((x0 + x1) * 0.5, railY + 0.18, (z0 + z1) * 0.5);
        neonTrack.rotation.y = -ang;
        envGroup.add(beam, neonTrack);

        pylonPs.forEach((p) => {
          const pylon = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.88, 5.7, 0.88), railMat), true);
          pylon.position.set(x0 + dx * p, -4.65, z0 + dz * p);
          envGroup.add(pylon);
        });

        const trainGrp = new THREE.Group();
        const carMat = new THREE.MeshBasicMaterial({ color: colHex });
        const winMat = new THREE.MeshBasicMaterial({ color: 0x0F172A });
        [-2.7, 2.7].forEach((offset) => {
          const car = addOutline(new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.35, 1.5), carMat), true);
          car.position.x = offset;
          const winStrip = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.42, 1.56), winMat);
          winStrip.position.set(offset, 0.18, 0);
          trainGrp.add(car, winStrip);
        });
        trainGrp.position.y = railY + 0.98;
        trainGrp.rotation.y = -ang;
        envGroup.add(trainGrp);
        envCityTrains.push({ mesh: trainGrp, diag: true, dir, x0, z0, x1, z1, spd: 0.14, progress: prog });
      }
      buildDiagonalRail(-29.5 - envPush * 0.92,  6.5,  4.5, -27.5 - envPush * 0.72, 0x22D3EE,  1, 0.36, [0.16, 0.56, 0.78]);
      buildDiagonalRail( -5.0, 29.0 + envPush * 0.72, 29.5 + envPush * 0.92,  -5.5, 0xF472B6, -1, 0.46, [0.18, 0.49, 0.80]);

      // 6 Cars on SEPARATE Parallel 2-Way Lanes (ZERO head-on / wall / pylon collisions!)
      const headMat = new THREE.MeshBasicMaterial({ color: 0xFEF08A });
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xF43F5E });
      const glassMat = new THREE.MeshBasicMaterial({ color: 0x38BDF8 });
      [
        { lane: 'L1', pos: -12, dir:  1, spd: 5.5, color: 0x22D3EE, wid: 1.35, len: 2.2 },
        { lane: 'L2', pos:  10, dir: -1, spd: 6.2, color: 0xA855F7, wid: 1.35, len: 2.3 },
        { lane: 'R1', pos:  -8, dir:  1, spd: 5.8, color: 0xEC4899, wid: 1.35, len: 2.2 },
        { lane: 'R2', pos:  12, dir: -1, spd: 6.4, color: 0x38BDF8, wid: 1.35, len: 2.2 },
        { lane: 'B1', pos: -12, dir:  1, spd: 6.0, color: 0xEC4899, wid: 1.35, len: 2.3 },
        { lane: 'B2', pos:  10, dir: -1, spd: 5.4, color: 0x22D3EE, wid: 1.35, len: 2.2 }
      ].forEach((spec) => {
        const cg = new THREE.Group();
        const body = addOutline(new THREE.Mesh(new THREE.BoxGeometry(spec.wid, 0.65, spec.len), new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.45 })), true);
        body.position.y = 0.42;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(spec.wid * 0.82, 0.44, spec.len * 0.52), glassMat);
        cabin.position.y = 0.94;
        const hl = new THREE.Mesh(new THREE.BoxGeometry(spec.wid * 0.76, 0.16, 0.12), headMat);
        hl.position.set(0, 0.42, spec.len * 0.5 + 0.04);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(spec.wid * 0.72, 0.16, 0.12), tailMat);
        tl.position.set(0, 0.42, -spec.len * 0.5 - 0.04);
        cg.add(body, cabin, hl, tl);
        if (spec.lane === 'L1') {
          cg.position.set(-sideRoadX + 1.1, -7.45, spec.pos);
          cg.rotation.y = 0;
        } else if (spec.lane === 'L2') {
          cg.position.set(-sideRoadX - 1.1, -7.45, spec.pos);
          cg.rotation.y = Math.PI;
        } else if (spec.lane === 'R1') {
          cg.position.set(sideRoadX - 1.1, -7.45, spec.pos);
          cg.rotation.y = 0;
        } else if (spec.lane === 'R2') {
          cg.position.set(sideRoadX + 1.1, -7.45, spec.pos);
          cg.rotation.y = Math.PI;
        } else if (spec.lane === 'B1') {
          cg.position.set(spec.pos, -7.45, frontRoadZ - 1.1);
          cg.rotation.y = Math.PI / 2;
        } else {
          cg.position.set(spec.pos, -7.45, frontRoadZ + 1.1);
          cg.rotation.y = -Math.PI / 2;
        }
        envGroup.add(cg);
        envCityCars.push({ mesh: cg, ...spec });
      });

      // 2 Sweeping Rooftop Spotlight Cones framed cleanly behind the arena
      [[-19.5, -15.5, 0x22D3EE], [19.5, -15.5, 0xF472B6]].forEach(([sx0, sz0, col], i) => {
        const pivot = new THREE.Group();
        pivot.position.set(sx0 - (sx0 > 0 ? -envPush * 0.55 : envPush * 0.55), 3.6, sz0 - envPush * 0.45);
        const beamMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const beam = new THREE.Mesh(new THREE.ConeGeometry(3.2, 18.0, 8, 1, true), beamMat);
        beam.position.y = 9.0;
        beam.rotation.z = Math.PI;
        pivot.add(beam);
        envGroup.add(pivot);
        envCitySpotlights.push({ mesh: pivot, phase: i * 2.1 });
      });

      // 6 Tiny Stylized Voxel Flying Cars circling smoothly around the arena rim strictly ABOVE monorail trains (y=2.65 & 3.75) and INSIDE skyscrapers!
      const flyingPalette = [
        { body: 0x22D3EE, trail: 0x38BDF8 },
        { body: 0xF472B6, trail: 0xE879F9 },
        { body: 0xFACC15, trail: 0xF97316 },
        { body: 0xA78BFA, trail: 0x38BDF8 },
        { body: 0x38BDF8, trail: 0x22D3EE },
        { body: 0xFB7185, trail: 0xF43F5E }
      ];
      const fcCanopyMat = new THREE.MeshBasicMaterial({ color: 0xE0F2FE });
      const fcPodMat = new THREE.MeshStandardMaterial({ color: 0x0F172A, roughness: 0.4, metalness: 0.5 });
      const fcHeadMat = new THREE.MeshBasicMaterial({ color: 0xFEF08A });
      function buildTinyFlyingCar(spec) {
        const fc = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({
          color: spec.body,
          emissive: spec.body,
          emissiveIntensity: 0.35,
          roughness: 0.35,
          flatShading: true
        });
        const chassis = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.26, 1.24), bodyMat), true);
        const nose = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.18, 0.28), bodyMat);
        nose.position.set(0, -0.03, 0.72);
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.18, 0.60), fcCanopyMat);
        canopy.position.set(0, 0.19, 0.06);
        const podL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.70), fcPodMat);
        podL.position.set(-0.42, -0.03, -0.08);
        const podR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.70), fcPodMat);
        podR.position.set(0.42, -0.03, -0.08);
        const hL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.06), fcHeadMat);
        hL.position.set(-0.18, 0.01, 0.86);
        const hR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.06), fcHeadMat);
        hR.position.set(0.18, 0.01, 0.86);
        const thrustMat = new THREE.MeshBasicMaterial({ color: spec.trail });
        const tL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.10), thrustMat);
        tL.position.set(-0.20, 0.0, -0.66);
        const tR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.10), thrustMat);
        tR.position.set(0.20, 0.0, -0.66);
        const ribbonMat = new THREE.MeshBasicMaterial({
          color: spec.trail,
          transparent: true,
          opacity: 0.56,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const ribL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.06, 1.25), ribbonMat);
        ribL.position.set(-0.20, 0.0, -1.30);
        const ribR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.06, 1.25), ribbonMat);
        ribR.position.set(0.20, 0.0, -1.30);
        fc.add(chassis, nose, canopy, podL, podR, hL, hR, tL, tR, ribL, ribR);
        return fc;
      }
      // 3 inner CW + 3 outer CCW orbits strictly above monorails (railY=-1.8) & inside skyscrapers (r>=19.2)
      for (let i = 0; i < 6; i++) {
        const isInner = i < 3;
        const idx = i % 3;
        const fc = buildTinyFlyingCar(flyingPalette[i]);
        envGroup.add(fc);
        envCityFlyingCars.push({
          mesh: fc,
          rad: (isInner ? 15.4 : 16.8) + envPush,
          baseY: isInner ? 2.65 : 3.75,
          spd: isInner ? 0.48 : -0.40,
          ang: (idx / 3) * Math.PI * 2 + (isInner ? 0.25 : 1.3),
          phase: i * 1.15
        });
      }
    }

    // =========================================================================
    // 5. CONCENTRIC OCTAGONAL RINGS (OUTER RING drops at 18.0s, RING 2 drops at 30.0s; RING 1 & CORE stay solid)
    // =========================================================================
    const RING_SPECS = [
      { id: 0, inner: 0.0,  outer: 4.4,  loadAt: 999,  loadDur: 1.0, waitDur: 2.0, dropAt: 999,  label: 'CORE' },
      { id: 1, inner: 4.4,  outer: 7.4,  loadAt: 999,  loadDur: 2.5, waitDur: 2.0, dropAt: 999,  label: 'RING 1' },
      { id: 2, inner: 7.4,  outer: 10.4, loadAt: 25.0, loadDur: 3.0, waitDur: 2.0, dropAt: 30.0, label: 'RING 2' },
      { id: 3, inner: 10.4, outer: 13.4, loadAt: 12.5, loadDur: 3.5, waitDur: 2.0, dropAt: 18.0, label: 'OUTER RING' }
    ];

    function createOctagonRingGeo(innerR, outerR, depth) {
      const shape = new THREE.Shape();
      const sides = 8;
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
        const x = Math.cos(a) * outerR;
        const y = Math.sin(a) * outerR;
        if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
      }
      if (innerR > 0.01) {
        const hole = new THREE.Path();
        for (let i = 0; i <= sides; i++) {
          const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
          const x = Math.cos(a) * innerR;
          const y = Math.sin(a) * innerR;
          if (i === 0) hole.moveTo(x, y); else hole.lineTo(x, y);
        }
        shape.holes.push(hole);
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 1 });
      geo.rotateX(Math.PI / 2);
      return geo;
    }

    const arenaGroup = new THREE.Group();
    scene.add(arenaGroup);

    const ringObjs = RING_SPECS.map((spec) => {
      const geo = createOctagonRingGeo(spec.inner, spec.outer, 0.9);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.82,
        metalness: 0.12,
        emissive: 0x000000,
        emissiveIntensity: 0,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.renderOrder = 2;

      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x64748B,
        transparent: true,
        opacity: 0.28,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp
      });
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 18), edgeMat);
      edges.renderOrder = 2;
      mesh.add(edges);

      const grp = new THREE.Group();
      grp.add(mesh);

      // Clockwise dotted circular loader overlay for collapsible rings
      const loaderGrp = new THREE.Group();
      loaderGrp.position.y = 0.095;
      loaderGrp.visible = false;
      const loaderDots = [];
      const baseLoaderR = spec.id > 0 ? (spec.inner + spec.outer * Math.cos(Math.PI / 8)) * 0.5 : 0;
      if (spec.id > 0) {
        const loaderR = baseLoaderR;
        const dotCount = spec.id === 3 ? 60 : spec.id === 2 ? 48 : 36;
        const dashLen = ((Math.PI * 2 * loaderR) / dotCount) * 0.54;
        const dashGeo = new THREE.PlaneGeometry(dashLen, 0.24);
        dashGeo.rotateX(-Math.PI / 2);
        for (let i = 0; i < dotCount; i++) {
          const a = -Math.PI / 2 + (i / dotCount) * Math.PI * 2;
          const dMat = new THREE.MeshBasicMaterial({
            color: 0xF59E0B,
            transparent: true,
            opacity: 0.14,
            side: THREE.DoubleSide
          });
          const dash = new THREE.Mesh(dashGeo, dMat);
          dash.position.set(Math.cos(a) * loaderR, 0, Math.sin(a) * loaderR);
          dash.rotation.y = -a + Math.PI / 2;
          loaderGrp.add(dash);
          loaderDots.push({ mesh: dash, mat: dMat, frac: i / dotCount, baseScaleX: 1 });
        }
      }
      grp.add(loaderGrp);
      arenaGroup.add(grp);

      return {
        ...spec,
        baseInner: spec.inner,
        baseOuter: spec.outer,
        grp, mesh, mat, edgeMat, edges,
        loaderGrp, loaderDots, baseLoaderR,
        baseColor: 0x475569,
        state: 'SOLID',
        fallVel: 0, tiltX: 0, tiltZ: 0, warnBeepTimer: 0
      };
    });

    const arenaRimGroup = new THREE.Group();
    ringObjs[3].grp.add(arenaRimGroup);

    let lastBuiltEnvOuterR = -1;
    function rebuildActiveEnv() {
      const key = typeof currentThemeKey !== 'undefined' ? currentThemeKey : 'slate';
      clearEnvGroup();
      if (key === 'slate') buildEnvSlate();
      else if (key === 'forest') buildEnvForest();
      else if (key === 'sunset') buildEnvSunset();
      else if (key === 'office') buildEnvOffice();
      else if (key === 'city') buildEnvCity();
      lastBuiltEnvOuterR = getArenaLevelSpec(currentArenaLevel).outerR;
    }

    function applyOuterRingSize(newOuterR) {
      const padScale = Math.max(0.7, newOuterR / 13.4);
      arenaGroup.scale.set(padScale, 1, padScale);
      envGroup.scale.set(1, 1, 1);
      arenaRimGroup.scale.set(1, 1, 1);
      ringObjs.forEach((ring) => {
        ring.inner = ring.baseInner * padScale;
        ring.outer = ring.baseOuter * padScale;
      });
      if (typeof currentThemeKey !== 'undefined' && envGroup.children.length > 0 && Math.abs(lastBuiltEnvOuterR - newOuterR) > 0.01) {
        rebuildActiveEnv();
      }
      if (typeof dirLight !== 'undefined' && dirLight.shadow && dirLight.shadow.camera) {
        const fitSh = Math.max(22, newOuterR + 7);
        dirLight.shadow.camera.left = -fitSh;
        dirLight.shadow.camera.right = fitSh;
        dirLight.shadow.camera.top = fitSh;
        dirLight.shadow.camera.bottom = -fitSh;
        dirLight.shadow.camera.updateProjectionMatrix();
      }
      if (typeof resizeCamera === 'function') resizeCamera();
    }

    function rebuildArenaRim(key) {
      disposeObjectTree(arenaRimGroup, SHARED_OUTLINE_MATS);
      while (arenaRimGroup.children.length) arenaRimGroup.remove(arenaRimGroup.children[0]);
      if (key === 'forest') {
        // Chunky mossy grey stone-brick octagonal parapet rim + deep elevated foundation down to y=-3.95 (no corner overlap)
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7D867E, map: getVoxelTex(0x7D867E, 'stone'), roughness: 0.9 });
        const stoneDarkMat = new THREE.MeshStandardMaterial({ color: 0x565F58, map: getVoxelTex(0x565F58, 'stone'), roughness: 0.92 });
        const wetBaseMat = new THREE.MeshStandardMaterial({ color: 0x2F3B36, roughness: 0.95 });
        const mossMat = new THREE.MeshStandardMaterial({ color: 0x5B8F29, map: getVoxelTex(0x5B8F29, 'grass'), roughness: 0.86 });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const aNext = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
          const px = Math.cos(a) * 13.38, pz = Math.sin(a) * 13.38;
          const block = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.24, 1.38, 1.24), stoneMat));
          block.position.set(px, -0.15, pz);
          block.rotation.y = -a;
          arenaRimGroup.add(block);
          if (i % 2 === 0) {
            const moss = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.16, 1.0), mossMat);
            moss.position.set(px, 0.56, pz);
            moss.rotation.y = -a;
            arenaRimGroup.add(moss);
          }

          const mx = (Math.cos(a) + Math.cos(aNext)) * 0.5 * 13.35;
          const mz = (Math.sin(a) + Math.sin(aNext)) * 0.5 * 13.35;
          const ang = -(a + Math.PI / 8) + Math.PI / 2;
          const skirt = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.30, 3.85, 0.90), stoneDarkMat), true);
          skirt.position.set(mx, -2.02, mz);
          skirt.rotation.y = ang;
          const wetCollar = new THREE.Mesh(new THREE.BoxGeometry(9.32, 0.52, 0.96), wetBaseMat);
          wetCollar.position.set(mx, -3.65, mz);
          wetCollar.rotation.y = ang;
          const wall = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.30, 0.85, 0.94), stoneMat));
          wall.position.set(mx, 0.12, mz);
          wall.rotation.y = ang;
          arenaRimGroup.add(skirt, wetCollar, wall);
          const tangOff = (i % 2 ? 0.8 : -0.8);
          const mossPatch = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.16, 0.98), mossMat);
          mossPatch.position.set(
            mx - Math.sin(a + Math.PI / 8) * tangOff,
            0.56,
            mz + Math.cos(a + Math.PI / 8) * tangOff
          );
          mossPatch.rotation.y = ang;
          arenaRimGroup.add(mossPatch);
        }
      } else if (key === 'sunset') {
        // Beveled carved gold-tan sandstone rim + stepped terracotta underside bevel (zero corner z-fighting)
        const sandRimMat = new THREE.MeshStandardMaterial({ color: 0xD8954E, map: getVoxelTex(0xD8954E, 'stone'), roughness: 0.78 });
        const sandFasciaMat = new THREE.MeshStandardMaterial({ color: 0x9C5221, roughness: 0.85 });
        const underBevelMat = new THREE.MeshStandardMaterial({ color: 0x6B3414, roughness: 0.9 });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const aNext = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
          const px = Math.cos(a) * 13.42, pz = Math.sin(a) * 13.42;
          const pil = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.92, 1.02), sandRimMat), true);
          pil.position.set(px, -0.08, pz);
          pil.rotation.y = -a;
          arenaRimGroup.add(pil);

          const mx = (Math.cos(a) + Math.cos(aNext)) * 0.5 * 13.4;
          const mz = (Math.sin(a) + Math.sin(aNext)) * 0.5 * 13.4;
          const ang = -(a + Math.PI / 8) + Math.PI / 2;
          const fascia = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.55, 0.62, 0.86), sandFasciaMat), true);
          fascia.position.set(mx, -0.25, mz);
          fascia.rotation.y = ang;
          const underBevel = new THREE.Mesh(new THREE.BoxGeometry(9.45, 0.44, 0.68), underBevelMat);
          underBevel.position.set(mx, -0.68, mz);
          underBevel.rotation.y = ang;
          const wall = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.55, 0.36, 0.68), sandRimMat), true);
          wall.position.set(mx, 0.18, mz);
          wall.rotation.y = ang;
          arenaRimGroup.add(fascia, underBevel, wall);
        }
      } else if (key === 'city') {
        // Beveled gold-amber helipad rim + dark metallic underside overhang + corner lights
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xEAB308, roughness: 0.36, metalness: 0.35 });
        const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x854D0E, roughness: 0.52 });
        const overhangMat = new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.65 });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const aNext = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
          const px = Math.cos(a) * 13.48, pz = Math.sin(a) * 13.48;
          const corner = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.78, 0.86), bronzeMat), true);
          corner.position.set(px, -0.06, pz);
          corner.rotation.y = -a;
          const lightMat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x38BDF8 : 0xFACC15, transparent: true, opacity: 0.95 });
          const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.38), lightMat);
          beacon.position.set(px, 0.38, pz);
          arenaRimGroup.add(corner, beacon);
          envCityNeons.push({ mat: lightMat, phase: i * 0.78 });

          const mx = (Math.cos(a) + Math.cos(aNext)) * 0.5 * 13.45;
          const mz = (Math.sin(a) + Math.sin(aNext)) * 0.5 * 13.45;
          const ang = -(a + Math.PI / 8) + Math.PI / 2;
          const sub = new THREE.Mesh(new THREE.BoxGeometry(9.55, 0.36, 0.74), bronzeMat);
          sub.position.set(mx, -0.22, mz);
          sub.rotation.y = ang;
          const overhang = new THREE.Mesh(new THREE.BoxGeometry(9.45, 0.52, 0.92), overhangMat);
          overhang.position.set(mx, -0.62, mz);
          overhang.rotation.y = ang;
          const collar = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.55, 0.34, 0.56), goldMat), true);
          collar.position.set(mx, 0.08, mz);
          collar.rotation.y = ang;
          arenaRimGroup.add(sub, overhang, collar);
        }
      } else if (key === 'office') {
        // Blue-teal translucent glass balustrade + slate/amber collar + oak handrail (Sheet 2 Panel 1)
        const oakMat = new THREE.MeshStandardMaterial({ color: 0xB47B48, roughness: 0.56 });
        const collarMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.52 });
        const amberTrimMat = new THREE.MeshStandardMaterial({ color: 0xD99B4E, roughness: 0.48 });
        const glassMat = new THREE.MeshBasicMaterial({ color: 0x38BDF8, transparent: true, opacity: 0.44 });
        const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const aNext = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
          const px = Math.cos(a) * 13.46, pz = Math.sin(a) * 13.46;
          const post = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.32, 0.56), postMat), true);
          post.position.set(px, 0.24, pz);
          post.rotation.y = -a;
          arenaRimGroup.add(post);

          const mx = (Math.cos(a) + Math.cos(aNext)) * 0.5 * 13.42;
          const mz = (Math.sin(a) + Math.sin(aNext)) * 0.5 * 13.42;
          const ang = -(a + Math.PI / 8) + Math.PI / 2;
          const baseCollar = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.52, 0.64), collarMat);
          baseCollar.position.set(mx, -0.22, mz);
          baseCollar.rotation.y = ang;
          const botRail = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.22, 0.48), amberTrimMat);
          botRail.position.set(mx, 0.08, mz);
          botRail.rotation.y = ang;
          const glass = new THREE.Mesh(new THREE.BoxGeometry(9.85, 0.85, 0.16), glassMat);
          glass.position.set(mx, 0.52, mz);
          glass.rotation.y = ang;
          const topOak = addOutline(new THREE.Mesh(new THREE.BoxGeometry(10.05, 0.22, 0.44), oakMat), true);
          topOak.position.set(mx, 0.96, mz);
          topOak.rotation.y = ang;
          arenaRimGroup.add(baseCollar, botRail, glass, topOak);
        }
      } else {
        // Thin glowing cyan neon ring inset + elevated charcoal outer hull skirt on ringObjs[3] (falls away cleanly with OUTER RING!)
        const neonRingMat = new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.92 });
        const slateHullMat = new THREE.MeshStandardMaterial({ color: 0x2E374B, roughness: 0.84 });
        const slateSkirtMat = new THREE.MeshStandardMaterial({ color: 0x1D2333, roughness: 0.88 });
        const underTrimMat = new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.72 });
        const rimGroup = new THREE.Group();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const aNext = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.12, 0.40), neonRingMat);
          cap.position.set(Math.cos(a) * 12.95, 0.11, Math.sin(a) * 12.95);
          cap.rotation.y = -a;
          const cWall = addOutline(new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.55, 1.15), slateHullMat), true);
          cWall.position.set(Math.cos(a) * 13.0, -0.78, Math.sin(a) * 13.0);
          cWall.rotation.y = -a;
          rimGroup.add(cap, cWall);

          const mx = (Math.cos(a) + Math.cos(aNext)) * 0.5 * 12.95;
          const mz = (Math.sin(a) + Math.sin(aNext)) * 0.5 * 12.95;
          const ang = -(a + Math.PI / 8) + Math.PI / 2;
          const strip = new THREE.Mesh(new THREE.BoxGeometry(9.60, 0.12, 0.34), neonRingMat);
          strip.position.set(mx, 0.11, mz);
          strip.rotation.y = ang;
          const hull = addOutline(new THREE.Mesh(new THREE.BoxGeometry(9.55, 1.15, 1.2), slateHullMat), true);
          hull.position.set(mx, -0.58, mz);
          hull.rotation.y = ang;
          const subSkirt = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.52, 0.85), slateSkirtMat);
          subSkirt.position.set(mx, -1.35, mz);
          subSkirt.rotation.y = ang;
          const underNeon = new THREE.Mesh(new THREE.BoxGeometry(9.3, 0.10, 0.24), underTrimMat);
          underNeon.position.set(mx, -1.68, mz);
          underNeon.rotation.y = ang;
          rimGroup.add(strip, hull, subSkirt, underNeon);
        }
        arenaRimGroup.add(rimGroup);
        envSlateRings.push({ mat: neonRingMat });
      }
    }

    function getBaseActiveArenaRadius() {
      for (let i = ringObjs.length - 1; i >= 0; i--) {
        if (ringObjs[i].state === 'SOLID' || ringObjs[i].state === 'LOADING' || ringObjs[i].state === 'WARNING') {
          return ringObjs[i].outer;
        }
      }
      return 4.4;
    }

    function getActiveArenaRadius() {
      const baseR = getBaseActiveArenaRadius();
      if (typeof coopSession !== 'undefined' && coopSession && coopSession.isBrawl && coopSession.brawlShrink) {
        return Math.max(0.0, baseR - (coopSession.brawlShrinkElapsed || 0) * BRAWL_SHRINK_RATE);
      }
      if (typeof coopSession !== 'undefined' && coopSession && coopSession.overtime) {
        return Math.max(2.4, baseR - (coopSession.overtimeElapsed || 0) * 0.65);
      }
      return baseR;
    }

    function getOctagonEdgeRadius(x, z, outerR) {
      const a = Math.atan2(z, x);
      const sector = Math.PI / 4;
      const localAng = ((((a + Math.PI / 8) % sector) + sector) % sector) - Math.PI / 8;
      return (outerR * Math.cos(Math.PI / 8)) / Math.cos(localAng);
    }

    function resetRings() {
      const curSpec = getArenaLevelSpec(currentArenaLevel);
      applyOuterRingSize(curSpec.outerR);
      const isBrawlRings = typeof coopSession !== 'undefined' && coopSession && coopSession.isBrawl;
      const brawlSched = {
        3: { loadAt: 38.0, loadDur: 4.5, waitDur: 2.5, dropAt: 45.0 },
        2: { loadAt: 78.0, loadDur: 4.5, waitDur: 2.5, dropAt: 85.0 },
        1: { loadAt: 113.0, loadDur: 4.5, waitDur: 2.5, dropAt: 120.0 }
      };
      const gProf = (typeof GAME_LEVEL_PROFILES !== 'undefined' && GAME_LEVEL_PROFILES[currentGameLevel]) || null;
      const sched = isBrawlRings ? brawlSched : (gProf && gProf.ringSchedule);
      ringObjs.forEach((r) => {
        if (sched && sched[r.id]) {
          r.loadAt = sched[r.id].loadAt;
          r.loadDur = sched[r.id].loadDur;
          r.waitDur = sched[r.id].waitDur;
          r.dropAt = sched[r.id].dropAt;
        }
        r.state = 'SOLID';
        r.fallVel = 0; r.tiltX = 0; r.tiltZ = 0; r.warnBeepTimer = 0;
        r.grp.position.set(0, 0, 0);
        r.grp.rotation.set(0, 0, 0);
        r.grp.scale.set(1, 1, 1);
        r.grp.visible = true;
        r.mat.color.setHex(r.baseColor);
        r.mat.emissive.setHex(0x000000);
        r.mat.emissiveIntensity = 0;
        if (r.loaderGrp) {
          r.loaderGrp.visible = false;
          r.loaderGrp.rotation.y = 0;
          r.loaderDots.forEach((d) => {
            d.mat.color.setHex(0xF59E0B);
            d.mat.opacity = 0.14;
            d.mesh.scale.set(d.baseScaleX || 1, 1, 1);
          });
        }
      });
      const alertEl = document.getElementById('ring-alert');
      alertEl.classList.remove('show', 'charging');
    }

    // =========================================================================
    // 6. HOVERING BOSS MONOLITH & PLAYER AVATAR
    // =========================================================================
    const bossGroup = new THREE.Group();
    bossGroup.position.set(0, 3.5, 0);
    scene.add(bossGroup);

    const bossCoreMat = new THREE.MeshStandardMaterial({
      color: 0x1E293B, roughness: 0.25, metalness: 0.65,
      emissive: 0xF43F5E, emissiveIntensity: 0.35, flatShading: true
    });
    const bossCore = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), bossCoreMat);
    bossCore.scale.set(0.95, 1.45, 0.95);
    bossCore.castShadow = true;
    bossGroup.add(bossCore);

    const bossWhiteFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.OctahedronGeometry(1.2, 0)),
      new THREE.LineBasicMaterial({ color: 0xF8FAFC, transparent: true, opacity: 0.92 })
    );
    bossWhiteFrame.scale.set(0.95, 1.45, 0.95);
    bossGroup.add(bossWhiteFrame);

    const bossRing1Mat = new THREE.MeshStandardMaterial({ color: 0xE2E8F0, roughness: 0.25, metalness: 0.7 });
    const bossRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.055, 8, 28), bossRing1Mat);
    bossRing1.rotation.x = Math.PI / 2;
    bossGroup.add(bossRing1);

    const bossRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.88, 0.04, 8, 28),
      new THREE.MeshStandardMaterial({ color: 0xF43F5E, emissive: 0xF43F5E, emissiveIntensity: 0.55, roughness: 0.25 })
    );
    bossRing2.rotation.x = Math.PI / 3;
    bossGroup.add(bossRing2);

    // =========================================================================
    // 6b. THEMED 3D BOSS CHARACTERS (replace the monolith per theme)
    // =========================================================================
    const charMats = [];
    const CM = (c, e = 0, ei = 0) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true, emissive: e, emissiveIntensity: ei }); m.userData.e = e; m.userData.ei = ei; charMats.push(m); return m; };
    const bx = (p, w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
    const sph = (p, r, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 16), m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; p.add(o); return o; };
    const grp = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
    const chars = {};
    let bossSpew = 0;

    // FOREST: chunky voxel T-Rex
    chars.forest = (() => {
      const g = new THREE.Group(), r = {};
      const G = CM(0x3A7320), D = CM(0x27511A), C = CM(0xE2D2A4), T = CM(0xB08558), RD = CM(0xA82828, 0x401010, 0.3), W = CM(0xFFFFFF), K = CM(0x111111);
      r.body = grp(g, 0, 0, -0.1);
      bx(r.body, 1.4, 1.6, 1.2, G);
      bx(r.body, 0.95, 1.35, 0.12, C, 0, -0.05, 0.64);
      for (let i = 0; i < 4; i++) bx(r.body, 0.95, 0.07, 0.14, T, 0, 0.45 - i * 0.3, 0.66);
      for (let i = 0; i < 5; i++) bx(r.body, 0.2, 0.2, 0.2, D, i % 2 ? 0.3 : -0.3, 0.6 - i * 0.3, -0.62);
      [[-0.72, 0.4], [-0.72, -0.2], [0.72, 0.3], [0.72, -0.4]].forEach(([x, y]) => bx(r.body, 0.1, 0.22, 0.22, D, x, y, -0.1));
      r.head = grp(g, 0, 1.25, 0.45);
      bx(r.head, 1.5, 0.95, 1.3, G, 0, 0.2, 0.35);
      bx(r.head, 1.1, 0.2, 0.95, RD, 0, -0.4, 0.4);
      r.jaw = grp(r.head, 0, -0.5, 0.05); bx(r.jaw, 1.3, 0.28, 1.15, D, 0, -0.1, 0.5);
      [-0.45, -0.15, 0.15, 0.45].forEach(x => bx(r.head, 0.1, 0.14, 0.1, W, x, -0.3, 0.95));
      [-0.78, 0.78].forEach(x => { bx(r.head, 0.1, 0.3, 0.3, W, x, 0.45, 0.7); bx(r.head, 0.11, 0.16, 0.16, K, x * 1.01, 0.45, 0.75); });
      bx(r.head, 0.16, 0.1, 0.1, D, -0.3, 0.62, 1.0); bx(r.head, 0.16, 0.1, 0.1, D, 0.3, 0.62, 1.0);
      r.armL = grp(g, -0.8, 0.2, 0.55); bx(r.armL, 0.26, 0.26, 0.6, G, 0, 0, 0.3); bx(r.armL, 0.3, 0.1, 0.12, W, 0, -0.1, 0.62);
      r.armR = grp(g, 0.8, 0.2, 0.55); bx(r.armR, 0.26, 0.26, 0.6, G, 0, 0, 0.3); bx(r.armR, 0.3, 0.1, 0.12, W, 0, -0.1, 0.62);
      [-0.42, 0.42].forEach(x => { bx(g, 0.55, 0.8, 0.7, D, x, -1.1, 0); bx(g, 0.62, 0.2, 0.95, G, x, -1.55, 0.15); });
      r.tail = grp(g, 0, -0.45, -0.7);
      bx(r.tail, 0.9, 0.8, 0.9, G, 0, 0, -0.4); bx(r.tail, 0.6, 0.55, 0.8, G, 0, -0.1, -1.1); bx(r.tail, 0.3, 0.3, 0.7, D, 0, -0.2, -1.7);
      g.userData = { r, base: 1.35 }; return g;
    })();

    // SUNSET: voxel lava dragon
    chars.sunset = (() => {
      const g = new THREE.Group(), r = { wings: [] };
      const M = CM(0x7A1F24), S = CM(0x4A3A3E), O = CM(0xFF5A1F, 0xFF3A00, 0.9), Y = CM(0xFFD84A, 0xFFAA00, 0.9), W = CM(0xF4EFE0);
      bx(g, 1.2, 1.6, 0.95, S, 0, -0.1, 0); bx(g, 0.7, 1.2, 0.1, M, 0, -0.15, 0.52);
      [[0.3, 0.4], [-0.3, 0.1], [0.2, -0.2]].forEach(([x, y]) => bx(g, 0.14, 0.14, 0.05, O, x, y, 0.57));
      bx(g, 0.6, 0.9, 0.6, S, 0, 0.95, 0.2); bx(g, 0.3, 0.8, 0.08, O, 0, 0.95, 0.52);
      r.head = grp(g, 0, 1.65, 0.45);
      bx(r.head, 1.0, 0.6, 0.8, M, 0, 0, 0.1); bx(r.head, 0.7, 0.4, 0.7, M, 0, -0.05, 0.7); bx(r.head, 0.64, 0.1, 0.5, W, 0, -0.3, 0.75);
      r.jaw = grp(r.head, 0, -0.3, 0.4); bx(r.jaw, 0.7, 0.18, 0.8, S, 0, -0.05, 0.3); bx(r.jaw, 0.5, 0.08, 0.6, O, 0, 0.05, 0.35);
      [-0.3, 0.3].forEach(x => { bx(r.head, 0.18, 0.5, 0.18, O, x, 0.5, -0.1); bx(r.head, 0.14, 0.14, 0.14, Y, x * 1.75, 0.15, 0.25); });
      [-1, 1].forEach(s => {
        const w = grp(g, s * 0.6, 0.6, -0.2);
        bx(w, 1.9, 0.18, 0.18, S, s * 0.95, 0, 0);
        [0.5, 1.1, 1.7].forEach((x, i) => bx(w, 0.16, 0.9 - i * 0.12, 0.12, S, s * x, -0.5, 0));
        bx(w, 0.55, 0.85, 0.05, O, s * 0.8, -0.5, 0); bx(w, 0.55, 0.7, 0.05, O, s * 1.4, -0.45, 0);
        r.wings.push([w, s]);
      });
      [-0.4, 0.4].forEach(x => { bx(g, 0.5, 0.8, 0.5, S, x, -1.1, 0.1); bx(g, 0.55, 0.15, 0.7, O, x, -1.55, 0.25); });
      r.tail = grp(g, 0, -0.8, -0.5);
      bx(r.tail, 0.5, 0.5, 1.0, S, 0, 0, -0.5); bx(r.tail, 0.3, 0.3, 0.8, M, 0, 0, -1.3); bx(r.tail, 0.2, 0.2, 0.3, O, 0, 0, -1.8);
      g.userData = { r, base: 1.35 }; return g;
    })();

    // SLATE: Option 2 — Intact Heroic Mecha-Golem atop Stepped Octagonal Dais w/ Twin Front Staircases
    chars.slate = (() => {
      const root = new THREE.Group();
      const daisGrp = new THREE.Group();
      const mech = new THREE.Group();
      const g = new THREE.Group();
      const r = { stacks: [], smoke: [], mech, daisGrp };
      const Slate = new THREE.MeshStandardMaterial({ color: 0x3A445E, roughness: 0.56, metalness: 0.24, flatShading: true });
      const SlateHi = new THREE.MeshStandardMaterial({ color: 0x525F80, roughness: 0.46, metalness: 0.28, flatShading: true });
      const Dark = new THREE.MeshStandardMaterial({ color: 0x1A2030, roughness: 0.52, metalness: 0.36, flatShading: true });
      const Joint = new THREE.MeshStandardMaterial({ color: 0x262E42, roughness: 0.5, metalness: 0.35, flatShading: true });
      const Org = new THREE.MeshStandardMaterial({ color: 0xE86335, emissive: 0xC2410C, emissiveIntensity: 0.28, roughness: 0.42, metalness: 0.16, flatShading: true });
      const OrgHi = new THREE.MeshStandardMaterial({ color: 0xF57C44, roughness: 0.38, metalness: 0.18, flatShading: true });
      const OrgGlow = new THREE.MeshBasicMaterial({ color: 0xFF8A3D, toneMapped: false });
      const CynGlow = new THREE.MeshBasicMaterial({ color: 0x67E8F9, toneMapped: false });
      const CoreW = new THREE.MeshBasicMaterial({ color: 0xE0F2FE, toneMapped: false });
      const Smoke = new THREE.MeshStandardMaterial({ color: 0x2A3142, roughness: 0.9, metalness: 0.0, flatShading: true });
      const DaisDark = new THREE.MeshStandardMaterial({ color: 0x22293A, roughness: 0.72, metalness: 0.22, flatShading: true });
      const DaisMid = new THREE.MeshStandardMaterial({ color: 0x2F384F, roughness: 0.65, metalness: 0.22, flatShading: true });
      const DaisTop = new THREE.MeshStandardMaterial({ color: 0x3D4863, roughness: 0.58, metalness: 0.25, flatShading: true });
      const DaisRim = new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.62, toneMapped: false });

      // Stationary Stepped Octagonal Dais seated flush on arena floor (worldY = 0 -> y_root = -1.892)
      const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.44, 0.13, 8), DaisDark);
      tier1.rotation.y = Math.PI / 8;
      tier1.position.y = -1.825;
      daisGrp.add(tier1);
      const tier1Rim = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.018, 6, 8), DaisRim);
      tier1Rim.rotation.x = Math.PI / 2;
      tier1Rim.rotation.z = Math.PI / 8;
      tier1Rim.position.y = -1.755;
      daisGrp.add(tier1Rim);

      const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.24, 1.30, 0.12, 8), DaisMid);
      tier2.rotation.y = Math.PI / 8;
      tier2.position.y = -1.70;
      daisGrp.add(tier2);

      const tier3 = new THREE.Mesh(new THREE.CylinderGeometry(1.10, 1.15, 0.10, 8), DaisTop);
      tier3.rotation.y = Math.PI / 8;
      tier3.position.y = -1.59;
      daisGrp.add(tier3);
      const tier3Rim = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.016, 6, 8), DaisRim);
      tier3Rim.rotation.x = Math.PI / 2;
      tier3Rim.rotation.z = Math.PI / 8;
      tier3Rim.position.y = -1.535;
      daisGrp.add(tier3Rim);

      // Twin Front-Angled Voxel Staircases (matching approved Option 2 concept ditto!)
      [-0.64, 0.64].forEach((ang) => {
        const stair = new THREE.Group();
        stair.rotation.y = ang;
        const nSteps = 4;
        for (let si = 0; si < nSteps; si++) {
          const frac = si / (nSteps - 1);
          const treadY = -1.58 - frac * 0.27;
          const treadZ = 1.06 + frac * 0.44;
          const treadH = 0.08 + (nSteps - 1 - si) * 0.06;
          const tread = new THREE.Mesh(new THREE.BoxGeometry(0.62, treadH, 0.22), si % 2 === 0 ? DaisTop : DaisMid);
          tread.position.set(0, treadY - treadH * 0.5 + 0.04, treadZ);
          stair.add(tread);
        }
        // Dark side stringer rails
        [-0.34, 0.34].forEach((rx) => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.62), Dark);
          rail.position.set(rx, -1.72, 1.28);
          rail.rotation.x = 0.52;
          stair.add(rail);
        });
        daisGrp.add(stair);
      });
      root.add(daisGrp);

      // Articulated towering legs (heroic grounded stance seated flush on top of dais)
      [-0.50, 0.50].forEach((lx, i) => {
        const leg = grp(g, lx, -0.45, i === 0 ? 0.02 : -0.02);
        leg.rotation.y = i === 0 ? 0.12 : -0.12;
        bx(leg, 0.36, 0.24, 0.40, Joint, 0, 0.34, 0);
        bx(leg, 0.46, 0.46, 0.48, Slate, 0, 0.08, 0.02);
        bx(leg, 0.42, 0.14, 0.18, SlateHi, 0, 0.18, 0.24);
        bx(leg, 0.38, 0.26, 0.22, Org, 0, -0.18, 0.24); // burnt-orange knee block
        bx(leg, 0.48, 0.54, 0.52, Slate, 0, -0.52, 0.0);
        bx(leg, 0.44, 0.14, 0.54, Dark, 0, -0.78, 0.02);
        bx(leg, 0.52, 0.14, 0.44, Org, 0, -0.86, 0.16);  // burnt-orange ankle/toe collar
        bx(leg, 0.56, 0.20, 0.78, Dark, 0, -1.00, 0.12);
        bx(leg, 0.50, 0.10, 0.26, SlateHi, 0, -0.94, 0.42);
      });

      // Pelvis & segmented dark abdominal/waist core
      bx(g, 0.96, 0.26, 0.62, Joint, 0, -0.06, 0);
      bx(g, 0.44, 0.34, 0.52, Dark, 0, 0.18, 0.04);
      bx(g, 0.92, 0.30, 0.66, Dark, 0, 0.24, 0);
      [-0.36, 0.36].forEach((px) => bx(g, 0.24, 0.24, 0.64, Slate, px, 0.18, 0.04));

      // Heavy layered matte slate-navy torso
      r.torso = grp(g, 0, 0.80, 0);
      bx(r.torso, 1.38, 0.94, 0.96, Slate, 0, 0, 0);
      bx(r.torso, 1.48, 0.22, 0.90, SlateHi, 0, 0.42, 0.02);
      bx(r.torso, 1.18, 0.66, 0.22, Dark, 0, -0.02, 0.44);
      [-0.50, 0.50].forEach((cx) => {
        bx(r.torso, 0.34, 0.56, 0.26, SlateHi, cx, 0.02, 0.48);
        bx(r.torso, 0.16, 0.10, 0.06, OrgGlow, cx, 0.18, 0.62);
      });

      // Glowing circular cyan chest reactor core
      const coreGrp = grp(r.torso, 0, 0.04, 0.58);
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.14, 18), Dark);
      bezel.rotation.x = Math.PI / 2;
      coreGrp.add(bezel);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 20), SlateHi);
      ring.position.z = 0.05;
      coreGrp.add(ring);
      r.core = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.10, 18), CynGlow);
      r.core.rotation.x = Math.PI / 2;
      r.core.position.z = 0.05;
      coreGrp.add(r.core);
      const coreHot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 14), CoreW);
      coreHot.rotation.x = Math.PI / 2;
      coreHot.position.z = 0.06;
      coreGrp.add(coreHot);

      // Armored voxel mecha helmet with brow crest & TWO glowing cyan horizontal eyes
      r.head = grp(r.torso, 0, 0.72, 0.10);
      bx(r.head, 0.64, 0.52, 0.58, Slate, 0, 0, 0);
      bx(r.head, 0.22, 0.16, 0.64, SlateHi, 0, 0.24, 0.02);
      bx(r.head, 0.56, 0.14, 0.12, Dark, 0, 0.04, 0.26);
      bx(r.head, 0.17, 0.075, 0.05, CynGlow, -0.14, 0.04, 0.32);
      bx(r.head, 0.17, 0.075, 0.05, CynGlow, 0.14, 0.04, 0.32);
      bx(r.head, 0.34, 0.14, 0.16, Dark, 0, -0.16, 0.24);

      // Back power pack + TWO tall vertical exhaust smokestacks w/ orange core bands & rim tops
      bx(r.torso, 1.06, 0.78, 0.44, Dark, 0, 0.10, -0.60);
      [-0.44, 0.44].forEach((sx, si) => {
        const st = grp(r.torso, sx, 0.54, -0.64);
        bx(st, 0.28, 0.86, 0.28, Slate, 0, 0.26, 0);
        bx(st, 0.32, 0.14, 0.32, Dark, 0, 0.58, 0);
        bx(st, 0.30, 0.09, 0.30, OrgGlow, 0, 0.40, 0);
        bx(st, 0.28, 0.08, 0.28, OrgGlow, 0, 0.68, 0);
        bx(st, 0.16, 0.10, 0.16, OrgHi, 0, 0.69, 0);
        r.stacks.push(st);
        for (let k = 0; k < 3; k++) {
          const sm = new THREE.Mesh(new THREE.BoxGeometry(0.14 + k * 0.03, 0.14 + k * 0.03, 0.14 + k * 0.03), Smoke);
          sm.position.set(sx + (k % 2 ? 0.06 : -0.05), 1.48 + k * 0.28, -0.64);
          r.torso.add(sm);
          r.smoke.push({ m: sm, baseX: sx + (k % 2 ? 0.06 : -0.05), phase: si * 1.9 + k * 0.9 });
        }
      });

      // Chunky stepped burnt-orange shoulder armor pauldrons
      const addPauldron = (parent, side) => {
        const pd = grp(parent, side * 0.16, 0.40, 0);
        bx(pd, 0.68, 0.44, 0.78, Slate, 0, -0.10, 0);
        bx(pd, 0.56, 0.22, 0.72, Org, side * 0.08, 0.18, 0);
        bx(pd, 0.36, 0.16, 0.64, OrgHi, side * 0.16, 0.32, 0);
        bx(pd, 0.14, 0.34, 0.56, Org, side * 0.36, -0.02, 0);
      };

      // Symmetrical Solid Heroic Gauntlet Arms w/ Clenched Fists (zero dangling pistons!)
      const buildHeroArm = (side, glowMat) => {
        const arm = grp(r.torso, side * 0.96, 0.18, 0.02);
        addPauldron(arm, side);
        bx(arm, 0.38, 0.48, 0.38, Joint, side * 0.10, -0.24, 0);
        const fore = grp(arm, side * 0.16, -0.70, 0.12);
        fore.rotation.x = -0.18;
        bx(fore, 0.54, 0.56, 0.56, Slate, 0, 0, 0);
        bx(fore, 0.11, 0.30, 0.28, glowMat, side * 0.28, 0.02, 0.04); // glowing side energy bar
        bx(fore, 0.58, 0.16, 0.60, Org, 0, -0.32, 0.02);            // burnt-orange wrist cuff
        // Clenched dark voxel fist
        bx(fore, 0.46, 0.34, 0.44, Dark, 0, -0.54, 0.06);
        [-0.14, 0, 0.14].forEach((kx) => bx(fore, 0.10, 0.18, 0.18, SlateHi, kx, -0.56, 0.26));
        return arm;
      };
      r.armL = buildHeroArm(-1, CynGlow); // Intact heroic arm with cyan gauntlet bar
      r.armR = buildHeroArm(1, CynGlow);  // Intact heroic arm with cyan gauntlet bar

      g.scale.setScalar(1.36);
      g.position.y = -0.04; // Boot soles sit cleanly on top of tier3 dais (-1.535)
      mech.add(g);
      root.add(mech);
      root.userData = { r, base: 1.85 };
      return root;
    })();

    // OFFICE: angry 3D printer
    chars.office = (() => {
      const g = new THREE.Group(), r = {};
      const A = CM(0x9AA3B2), S = CM(0x4F596B), K = CM(0x1A1A1A), W = CM(0xFFFFFF), Gn = CM(0x3DDC84, 0x3DDC84, 0.9);
      bx(g, 2.4, 1.3, 1.7, A, 0, -0.2, 0); bx(g, 2.5, 0.25, 1.8, S, 0, 0.55, 0);
      r.paper = grp(g, 0, 0.7, -0.1); r.paper.rotation.x = -0.25; bx(r.paper, 1.3, 0.8, 0.06, W, 0, 0.4, 0); bx(r.paper, 0.9, 0.05, 0.07, S, 0, 0.5, 0.01); bx(r.paper, 0.7, 0.05, 0.07, S, -0.1, 0.35, 0.01);
      [-1, 1].forEach(s => { bx(g, 0.3, 0.4, 0.06, K, s * 0.55, 0.1, 0.86); bx(g, 0.1, 0.12, 0.07, W, s * 0.5, 0.18, 0.87); const b = bx(g, 0.5, 0.1, 0.07, K, s * 0.55, 0.42, 0.86); b.rotation.z = -s * 0.4; });
      bx(g, 1.4, 0.18, 0.08, K, 0, -0.45, 0.86); r.tongue = bx(g, 1.1, 0.04, 0.6, W, 0, -0.5, 1.0);
      r.led = bx(g, 0.14, 0.14, 0.06, Gn, 0.95, 0.3, 0.86);
      bx(g, 2.0, 0.2, 1.0, S, 0, -1.0, 0.3); [-0.9, 0.9].forEach(x => bx(g, 0.3, 0.2, 0.3, K, x, -1.15, -0.5));
      g.userData = { r, base: 1.4 }; return g;
    })();

    // ---- Clean articulated runner (used for the player, bots and City boss) ----
    const SMt = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65, metalness: 0.08 });
    const RM = {
      F: SMt(0xF2C49B), K: SMt(0x111827), Mo: SMt(0x7F1D1D),
      Br: SMt(0x8B5A2B), Br2: SMt(0x5A3A1C),
      Sh: SMt(0xF8FAFC), Sk: SMt(0x1E293B),
      Gold: new THREE.MeshStandardMaterial({ color: 0xFACC15, emissive: 0xCA8A04, emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.6 })
    };
    const SHARED_RUNNER_MATS = new Set(Object.values(RM));
    function buildRunner(suit, hairHex, tieHex, withCase) {
      const g = new THREE.Group(), r = {};
      const H = SMt(hairHex), Td = SMt(tieHex);
      r.run = grp(g, 0, 1.32, 0);
      r.torso = grp(r.run, 0, 0.52, 0);
      bx(r.torso, 1.08, 1.15, 0.58, suit);
      bx(r.torso, 0.34, 0.82, 0.06, RM.Sh, 0, 0.14, 0.31);
      bx(r.torso, 0.14, 0.72, 0.07, Td, 0, 0.1, 0.34);
      // Neck + cleanly seated head (zero gap)
      bx(r.torso, 0.32, 0.22, 0.32, RM.F, 0, 0.64, 0);
      r.head = grp(r.torso, 0, 0.72, 0);
      bx(r.head, 0.92, 0.82, 0.74, RM.F, 0, 0.42, 0);
      bx(r.head, 1.0, 0.36, 0.82, H, 0, 0.88, -0.02);
      bx(r.head, 0.14, 0.62, 0.76, H, -0.48, 0.58, 0);
      bx(r.head, 0.14, 0.62, 0.76, H, 0.48, 0.58, 0);
      bx(r.head, 0.86, 0.14, 0.1, H, 0, 0.76, 0.38);
      [-0.21, 0.21].forEach(x => bx(r.head, 0.11, 0.2, 0.06, RM.K, x, 0.48, 0.37));
      r.mouth = bx(r.head, 0.28, 0.18, 0.06, RM.Mo, 0, 0.19, 0.37);

      r.armL = grp(r.torso, -0.68, 0.46, 0);
      bx(r.armL, 0.28, 0.8, 0.3, suit, 0, -0.38, 0);
      bx(r.armL, 0.24, 0.2, 0.24, RM.F, 0, -0.84, 0);

      r.armR = grp(r.torso, 0.68, 0.46, 0);
      bx(r.armR, 0.28, 0.8, 0.3, suit, 0, -0.38, 0);
      bx(r.armR, 0.24, 0.2, 0.24, RM.F, 0, -0.84, 0);
      r.handMount = grp(r.armR, 0, -0.84, 0.14);
      if (withCase) {
        bx(r.armR, 0.2, 0.55, 0.78, RM.Br, 0.08, -1.24, 0.05);
        bx(r.armR, 0.12, 0.12, 0.32, RM.Br2, 0.08, -0.94, 0.05);
      }

      r.legL = grp(r.run, -0.28, -0.08, 0);
      bx(r.legL, 0.42, 0.96, 0.42, suit, 0, -0.48, 0);
      bx(r.legL, 0.46, 0.2, 0.68, RM.Sk, 0, -1.04, 0.12);

      r.legR = grp(r.run, 0.28, -0.08, 0);
      bx(r.legR, 0.42, 0.96, 0.42, suit, 0, -0.48, 0);
      bx(r.legR, 0.46, 0.2, 0.68, RM.Sk, 0, -1.04, 0.12);
      g.userData.r = r; return g;
    }
    function animRunner(r, t, a) {
      const p = t * (7.5 + a * 3.5);
      const stride = Math.min(1, a);
      r.run.position.y = 1.32 + Math.abs(Math.sin(p)) * 0.14 * stride;
      r.torso.rotation.x = 0.06 + stride * 0.14;
      r.legL.rotation.x = Math.sin(p) * stride * 0.85;
      r.legR.rotation.x = -Math.sin(p) * stride * 0.85;
      r.armL.rotation.x = -Math.sin(p) * stride * 0.75 - 0.15;
      r.armL.rotation.z = 0.12;
      r.armR.rotation.x = Math.sin(p) * stride * 0.65 - 0.15;
      r.armR.rotation.z = -0.12;
      r.head.rotation.z = Math.sin(p) * 0.05 * stride;
      r.mouth.scale.y = 0.75 + stride * 0.35;
    }

    // CITY: sleek executive businessman standing on a golden ticker disc (zero glitching)
    chars.city = (() => {
      const w = new THREE.Group();
      const suitMat = CM(0x27334F);
      const m = buildRunner(suitMat, 0x1E1510, 0xE11D48, true);
      m.position.y = -1.35;
      w.add(m);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.55, 0.16, 28), CM(0xE3B25C, 0xB45309, 0.35));
      disc.position.y = -1.28;
      w.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.05, 8, 32), CM(0xFACC15, 0xF59E0B, 0.5));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = -1.2;
      w.add(rim);
      w.userData = { r: m.userData.r, disc, rim, base: 1.2 };
      return w;
    })();

    function setBossTheme(key) {
      Object.values(chars).forEach(c => bossGroup.remove(c));
      bossGroup.rotation.y = 0;
      const c = chars[key];
      [bossCore, bossWhiteFrame, bossRing1, bossRing2].forEach(o => { o.visible = !c; });
      if (c) bossGroup.add(c);
    }

    let bossAnimPhase = 0;
    let bossBobPhase = 0;

    function animateBossChar(t, pace, flash, dt) {
      const c = chars[currentThemeKey]; if (!c) return;
      bossAnimPhase += dt * (0.9 + (pace - 1) * 0.45);
      const r = c.userData.r, k2 = bossAnimPhase;
      bossSpew = Math.max(0, bossSpew - dt * 2.5);
      const k = bossSpew;
      c.scale.setScalar(c.userData.base * (1 + k * 0.08));
      c.position.set(0, 0, 0);
      let aim = null;
      if (beams.length) aim = Math.PI / 2 - beams[0].angle;
      else if (snipers.length) aim = Math.PI / 2 - snipers[snipers.length - 1].ang;
      const inHeroMenu = (typeof gameState !== 'undefined' && gameState === 'START' && !inspectMode && homeStage === 'hero');
      const tgt = aim !== null ? aim : (inHeroMenu ? Math.sin(k2 * 0.55) * 0.24 : Math.sin(k2 * 0.65) * 0.55);
      if (currentThemeKey === 'slate' && r.mech) {
        c.rotation.y = 0; // Keep stepped octagonal dais & twin staircases permanently grounded & stationary
        const mTgt = inHeroMenu ? Math.sin(k2 * 0.45) * 0.16 : Math.sin(k2 * 0.55) * 0.28;
        const mDiff = Math.atan2(Math.sin(mTgt - r.mech.rotation.y), Math.cos(mTgt - r.mech.rotation.y));
        r.mech.rotation.y += mDiff * Math.min(1, dt * 3.0);
      } else {
        const diff = Math.atan2(Math.sin(tgt - c.rotation.y), Math.cos(tgt - c.rotation.y));
        c.rotation.y += diff * Math.min(1, dt * (aim !== null ? 7 : 3.5));
      }

      if (currentThemeKey === 'forest') {
        r.jaw.rotation.x = 0.1 + Math.max(0, Math.sin(k2 * 4.2)) * 0.22 + k * 0.5;
        r.head.position.z = 0.45 + k * 0.35;
        r.tail.rotation.y = Math.sin(k2 * 2.6) * 0.35;
        r.armL.rotation.x = Math.sin(k2 * 4.8) * 0.22; r.armR.rotation.x = -Math.sin(k2 * 4.8) * 0.22;
      } else if (currentThemeKey === 'sunset') {
        r.wings.forEach(([w, s]) => { w.rotation.z = s * (0.22 + Math.sin(k2 * 3.8) * 0.55); });
        r.jaw.rotation.x = 0.15 + Math.max(0, Math.sin(k2 * 3.2)) * 0.25 + k * 0.6;
        r.head.rotation.x = -k * 0.2 + Math.sin(k2 * 1.8) * 0.08;
        r.head.rotation.y = Math.sin(k2 * 1.4) * 0.18;
        r.tail.rotation.y = Math.sin(k2 * 2.2) * 0.42;
        c.rotation.z = Math.sin(k2 * 1.3) * 0.09;
        c.rotation.x = Math.cos(k2 * 1.1) * 0.06;
      } else if (currentThemeKey === 'slate') {
        const pulse = 1 + Math.sin(k2 * 4.5) * 0.06 + k * 0.16;
        if (r.core) r.core.scale.set(pulse, 1, pulse);
        if (r.torso) r.torso.position.y = 0.80 + Math.sin(k2 * 2.1) * 0.04;
        if (r.armL) {
          r.armL.rotation.x = Math.sin(k2 * 1.8) * 0.07 - k * 0.22;
          r.armL.rotation.z = -0.04 - Math.sin(k2 * 1.6) * 0.03;
        }
        if (r.armR) {
          r.armR.rotation.x = -Math.sin(k2 * 1.8) * 0.07 - k * 0.22;
          r.armR.rotation.z = 0.04 + Math.sin(k2 * 1.6) * 0.03;
        }
        if (r.smoke) {
          r.smoke.forEach((s) => {
            const p = ((t * 0.9 + s.phase) % 1);
            s.m.position.y = 1.42 + p * 0.95;
            s.m.position.x = s.baseX + Math.sin(t * 3 + s.phase) * 0.06;
            const sc = (1 - p * 0.55);
            s.m.scale.setScalar(Math.max(0.25, sc));
            s.m.rotation.y = t * 1.5 + s.phase;
          });
        }
      } else if (currentThemeKey === 'office') {
        r.tongue.position.z = 1.0 + k * 0.6;
        r.paper.position.y = 0.7 + Math.sin(k2 * 6.5) * 0.04;
        c.position.x = Math.sin(t * 36) * 0.018 * k;
        r.led.material.emissiveIntensity = Math.sin(t * 7) > 0 ? 0.9 : 0.1;
      } else if (currentThemeKey === 'city') {
        r.run.position.y = 1.32 + Math.sin(k2 * 2.4) * 0.035;
        r.torso.rotation.x = 0.05 + k * 0.16;
        r.legL.rotation.x = 0; r.legR.rotation.x = 0;
        r.armL.rotation.x = -0.35 - k * 0.95 + Math.sin(k2 * 2.8) * 0.12;
        r.armL.rotation.z = 0.25 + k * 0.25;
        r.armR.rotation.x = -0.2 - k * 0.7 + Math.cos(k2 * 2.6) * 0.1;
        r.armR.rotation.z = -0.2 - k * 0.2;
        r.head.rotation.y = Math.sin(k2 * 1.6) * 0.14;
        r.mouth.scale.y = 0.6 + k * 0.9;
        if (c.userData.rim) c.userData.rim.rotation.z = t * 1.4;
      }
      charMats.forEach(m => {
        if (flash > 0.2) { m.emissive.setHex(0xFACC15); m.emissiveIntensity = 0.2 + flash * 1.0; }
        else { m.emissive.setHex(m.userData.e); m.emissiveIntensity = m.userData.ei; }
      });
    }

    // =========================================================================
    // 6c. DRAGON REALISTIC PIXELATED FIRE ENGINE (Sunset Dragon ONLY - no sprinkles on other themes)
    // =========================================================================
    const FXN = 5500;
    const fxP = new Float32Array(FXN * 3), fxC = new Float32Array(FXN * 4), fxS = new Float32Array(FXN);
    const fxV = new Float32Array(FXN * 3), fxAge = new Float32Array(FXN).fill(1), fxMax = new Float32Array(FXN).fill(1);
    const fxS0 = new Float32Array(FXN), fxS1 = new Float32Array(FXN), fxRise = new Float32Array(FXN), fxRamp = new Uint8Array(FXN);
    const RAMPS = {
      fire:  [[1, .92, .45], [1, .58, .1], [.85, .2, .05], [.22, .05, .05]],
      ember: [[1, .85, .35], [1, .45, .05], [.55, .12, .05], [.1, .08, .08]],
      ink:   [[.14, .16, .24], [.14, .16, .24], [.14, .16, .24], [.14, .16, .24]]
    };
    const RKEYS = Object.keys(RAMPS), RIDX = {}; RKEYS.forEach((k, i) => { RIDX[k] = i; });
    let fxHead = 0;
    const fxGeo = new THREE.BufferGeometry();
    fxGeo.setAttribute('position', new THREE.BufferAttribute(fxP, 3));
    fxGeo.setAttribute('aCol', new THREE.BufferAttribute(fxC, 4));
    fxGeo.setAttribute('aSize', new THREE.BufferAttribute(fxS, 1));
    const fxMat = new THREE.ShaderMaterial({
      uniforms: { uH: { value: window.innerHeight * 0.55 } },
      transparent: true,
      depthWrite: false,
      vertexShader: 'attribute vec4 aCol; attribute float aSize; uniform float uH; varying vec4 vC; void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize <= 0.0 ? 0.0 : clamp(floor(aSize * uH * 0.5 * projectionMatrix[1][1]), 2.0, 26.0); }',
      fragmentShader: 'varying vec4 vC; void main(){ if (vC.a < 0.08) discard; gl_FragColor = vec4(floor(vC.rgb * 6.0 + 0.5) / 6.0, 1.0); }'
    });
    window.fxMat = fxMat;
    const fxPoints = new THREE.Points(fxGeo, fxMat); fxPoints.frustumCulled = false; fxPoints.renderOrder = 5; scene.add(fxPoints);
    function fxEmit(ramp, x, y, z, vx, vy, vz, life, s0, s1, rise) {
      const i = fxHead; fxHead = (fxHead + 1) % FXN;
      fxP[i * 3] = x; fxP[i * 3 + 1] = y; fxP[i * 3 + 2] = z; fxV[i * 3] = vx; fxV[i * 3 + 1] = vy; fxV[i * 3 + 2] = vz;
      fxAge[i] = (ramp === 'fire' || ramp === 'ember') ? Math.random() * life * 0.55 : 0; fxMax[i] = life; fxS0[i] = s0; fxS1[i] = s1; fxRise[i] = rise || 0; fxRamp[i] = RIDX[ramp];
    }
    function clearGpuParticles() {
      fxAge.fill(1);
      fxMax.fill(1);
      fxS.fill(0);
      fxC.fill(0);
      fxGeo.attributes.aCol.needsUpdate = true;
      fxGeo.attributes.aSize.needsUpdate = true;
    }
    function updateFX(dt) {
      for (let i = 0; i < FXN; i++) {
        if (fxAge[i] >= fxMax[i]) { fxS[i] = 0; fxC[i * 4 + 3] = 0; continue; }
        fxAge[i] += dt; const u = Math.max(0, Math.min(1, fxAge[i] / fxMax[i]));
        fxV[i * 3 + 1] += fxRise[i] * dt;
        fxP[i * 3] += fxV[i * 3] * dt; fxP[i * 3 + 1] += fxV[i * 3 + 1] * dt; fxP[i * 3 + 2] += fxV[i * 3 + 2] * dt;
        const rp = RAMPS[RKEYS[fxRamp[i]]], f = u * 3, a = Math.max(0, Math.min(2, Math.floor(f))), q = f - a, c0 = rp[a], c1 = rp[a + 1];
        fxC[i * 4] = c0[0] + (c1[0] - c0[0]) * q; fxC[i * 4 + 1] = c0[1] + (c1[1] - c0[1]) * q; fxC[i * 4 + 2] = c0[2] + (c1[2] - c0[2]) * q;
        fxC[i * 4 + 3] = u < 0.08 ? u * 12 : 1;
        fxS[i] = fxS0[i] + (fxS1[i] - fxS0[i]) * u;
      }
      fxGeo.attributes.position.needsUpdate = true; fxGeo.attributes.aCol.needsUpdate = true; fxGeo.attributes.aSize.needsUpdate = true;
    }
    const rnd = () => Math.random() - 0.5;
    function fxBeamAura(angle, len, n, k, blocked = false) {
      if (k !== 'sunset') return;
      const dx = Math.cos(angle), dz = Math.sin(angle), px = -dz, pz = dx;
      const startS = Math.min(2.0, Math.max(0.5, len * 0.35));
      const endS = blocked ? Math.max(startS + 0.1, len - 0.28) : Math.max(startS + 0.1, len);
      for (let i = 0; i < n; i++) {
        const s = startS + Math.random() * (endS - startS), off = rnd() * (0.3 + s * 0.035), y = 0.58 + rnd() * 0.4;
        const x = dx * s + px * off, z = dz * s + pz * off;
        const sz = 0.5 + s * 0.03;
        if (blocked) {
          const rem = Math.max(0, (len - 0.18) - s);
          const fwd = Math.min(3, rem / 0.38);
          const splash = rem < 1.1 ? (1 - rem / 1.1) : 0;
          const side = (off >= 0 ? 1 : -1) * (2.6 + Math.random() * 2.4) * splash;
          const vx = dx * fwd + px * side;
          const vz = dz * fwd + pz * side;
          if (Math.random() < 0.32) fxEmit('ink', x, y - 0.05, z, vx, 1 + splash * 1.8, vz, 0.3, sz + 0.16, 0.2, 2);
          fxEmit(Math.random() < 0.16 ? 'ember' : 'fire', x, y, z, vx + rnd() * (1 - splash * 0.6), 0.6 + Math.random() * 1.6 + splash * 1.8, vz + rnd() * (1 - splash * 0.6), 0.22 + Math.random() * 0.2, sz, 0.14, 2.5);
        } else {
          if (Math.random() < 0.32) fxEmit('ink', x, y - 0.05, z, dx * 3, 1, dz * 3, 0.3, sz + 0.16, 0.2, 2);
          fxEmit(Math.random() < 0.16 ? 'ember' : 'fire', x, y, z, dx * 3 + rnd(), 0.6 + Math.random() * 1.6, dz * 3 + rnd(), 0.22 + Math.random() * 0.2, sz, 0.14, 2.5);
        }
      }
      if (blocked) {
        const hitS = Math.max(startS, len - 0.18);
        for (let i = 0; i < 12; i++) {
          const sideSign = i % 2 === 0 ? 1 : -1;
          const speed = 2.2 + Math.random() * 2.8;
          const off = rnd() * 0.45;
          const y = 0.58 + rnd() * 0.5;
          const sx = dx * hitS + px * off;
          const szPos = dz * hitS + pz * off;
          fxEmit(Math.random() < 0.3 ? 'ember' : 'fire', sx, y, szPos, dx * -0.6 + px * sideSign * speed, 1.6 + Math.random() * 2.0, dz * -0.6 + pz * sideSign * speed, 0.16 + Math.random() * 0.12, 0.42 + Math.random() * 0.18, 0.12, 2.4);
        }
      }
    }
    function fxTrail(x, z, vx, vz) {
      if (currentThemeKey !== 'sunset') return;
      for (let i = 0; i < 2; i++) {
        fxEmit('fire', x + rnd() * 0.2, 0.6 + rnd() * 0.2, z + rnd() * 0.2, -vx * 0.15, 1, -vz * 0.15, 0.32, 0.34, 0.08, 2);
        if (Math.random() < 0.3) fxEmit('ember', x, 0.6, z, rnd() * 2, 2, rnd() * 2, 0.4, 0.14, 0.05, 1);
      }
    }
    function fxBurstPuff(a, speed) {
      if (currentThemeKey !== 'sunset') return;
      for (let i = 0; i < 4; i++) fxEmit('fire', Math.cos(a) * 1.9, 0.6 + rnd() * 0.3, Math.sin(a) * 1.9, Math.cos(a) * speed * 0.7 + rnd(), 0.5, Math.sin(a) * speed * 0.7 + rnd(), 0.3, 0.3, 0.08, 1);
    }

    const hazardGroup = new THREE.Group();
    const fxGroup = new THREE.Group();
    const botGroup = new THREE.Group();
    const coopGroup = new THREE.Group();
    const brawlGroup = new THREE.Group();
    const floorHeatmapGroup = new THREE.Group();
    scene.add(hazardGroup, fxGroup, botGroup, coopGroup, brawlGroup, floorHeatmapGroup);

    // Player Avatar
    const playerGroup = new THREE.Group();
    scene.add(playerGroup);

    const playerGeo = new THREE.OctahedronGeometry(0.46, 0);
    const playerMat = new THREE.MeshStandardMaterial({
      color: 0x38BDF8, emissive: 0x0284C7, emissiveIntensity: 0.38,
      roughness: 0.2, metalness: 0.3, flatShading: true
    });
    const playerMesh = buildRunner(playerMat, 0x2B1B10, 0x38BDF8, false);
    playerMesh.scale.setScalar(0.58);
    playerGroup.add(playerMesh);

    const playerRim = new THREE.LineSegments(
      new THREE.EdgesGeometry(playerGeo),
      new THREE.LineBasicMaterial({ color: 0xFFFFFF })
    );
    playerRim.scale.set(0.95, 1.54, 0.95);
    playerGroup.visible = false;
    playerRim.position.y = 0.65;
    playerRim.visible = false;
    // Wireframe diamond intentionally NOT attached to playerGroup (removed per user request)

    const COOLDOWN_RING_SEGS = 32;
    const cooldownRingGeo = new THREE.BufferGeometry();
    {
      const verts = new Float32Array((COOLDOWN_RING_SEGS + 1) * 2 * 3);
      const idxs = [];
      for (let i = 0; i <= COOLDOWN_RING_SEGS; i++) {
        const a = -Math.PI / 2 + (i / COOLDOWN_RING_SEGS) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        verts[i * 6 + 0] = c * 0.58; verts[i * 6 + 1] = 0; verts[i * 6 + 2] = s * 0.58;
        verts[i * 6 + 3] = c * 0.68; verts[i * 6 + 4] = 0; verts[i * 6 + 5] = s * 0.68;
        if (i < COOLDOWN_RING_SEGS) {
          const b = i * 2;
          idxs.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      cooldownRingGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      cooldownRingGeo.setIndex(idxs);
    }
    const cooldownRingMat = new THREE.MeshBasicMaterial({
      color: 0x38BDF8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4
    });
    const cooldownRingMesh = new THREE.Mesh(cooldownRingGeo, cooldownRingMat);
    cooldownRingMesh.position.y = 0.095;
    cooldownRingMesh.renderOrder = 4;
    playerGroup.add(cooldownRingMesh);

    const playerHaloGeo = new THREE.RingGeometry(0.76, 0.90, 32);
    const playerHaloMat = new THREE.MeshBasicMaterial({
      color: 0x38BDF8,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
    const playerHaloMesh = new THREE.Mesh(playerHaloGeo, playerHaloMat);
    playerHaloMesh.rotation.x = -Math.PI / 2;
    playerHaloMesh.position.y = 0.088;
    playerHaloMesh.renderOrder = 3;
    playerGroup.add(playerHaloMesh);

    function updateCooldownRing(ratio) {
      const r = Math.max(0.03, Math.min(1, ratio));
      const segs = Math.max(1, Math.round(r * COOLDOWN_RING_SEGS));
      cooldownRingGeo.setDrawRange(0, segs * 6);
      cooldownRingMat.color.setHex(r >= 0.99 ? 0x38BDF8 : 0xFBBF24);
      cooldownRingMat.opacity = r >= 0.99 ? 0.8 : 0.55;
    }
    updateCooldownRing(1);

    const shieldMeshes = [];
    for (let i = 0; i < 3; i++) {
      const sm = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.13, 0),
        new THREE.MeshStandardMaterial({ color: 0x2DD4BF, emissive: 0x14B8A6, emissiveIntensity: 0.45, roughness: 0.2 })
      );
      playerGroup.add(sm);
      shieldMeshes.push(sm);
    }

    // Per-skill physical Brawl rig visuals (zero foggy bubbles!)
    const grappleVisual = createGrappleVisuals(THREE, scene);
    const anchorVisual = createAnchorWeightsVisual(THREE, playerGroup);
    const surfVisual = createMeteorBoardVisual(THREE, playerGroup);
    const reflectVisual = createReflectorPlatesVisual(THREE, playerGroup);
    const frostSkatesVisual = createFrostSkatesVisual(THREE, playerMesh.userData.r);
    const overclockRigVisual = createOverclockRigVisual(THREE, playerMesh.userData.r);
    let mountedWeaponId = null;
    let mountedWeaponMesh = null;
    let fpWeaponMesh = null;
    const _muzzleWorld = new THREE.Vector3();
    const _grappleStart = new THREE.Vector3();
    const _grappleEnd = new THREE.Vector3();

    function syncEquippedWeaponVisual() {
      const targetId = (coopSession && coopSession.isBrawl && brawlSession && brawlSession.weapon && brawlSession.weaponAmmo > 0)
        ? brawlSession.weapon
        : null;
      if (targetId === mountedWeaponId) return;
      mountedWeaponId = targetId;

      const handMount = playerMesh.userData.r && playerMesh.userData.r.handMount;
      if (handMount && mountedWeaponMesh) {
        handMount.remove(mountedWeaponMesh);
        mountedWeaponMesh = null;
      }
      if (fpWeaponMesh) {
        fpWeaponAnchor.remove(fpWeaponMesh);
        fpWeaponMesh = null;
      }
      if (targetId && handMount) {
        const mEntry = progressionCtx.mastery && progressionCtx.mastery[targetId];
        const wg = getWeaponGrade(targetId);
        const wgTier = wg >= 5 ? 'obsidian' : wg >= 4 ? 'gold' : wg >= 3 ? 'silver' : wg >= 2 ? 'bronze' : 'none';
        const mTier = (mEntry && mEntry.tier && mEntry.tier !== 'none') ? mEntry.tier : wgTier;
        mountedWeaponMesh = buildBrawlWeaponModel(THREE, targetId);
        applyMasteryFinish(THREE, mountedWeaponMesh, mTier);
        // Orient forward along runner's local +Z facing when arm is raised forward
        mountedWeaponMesh.rotation.x = Math.PI / 2;
        mountedWeaponMesh.position.set(0.06, -0.04, 0.08);
        handMount.add(mountedWeaponMesh);

        fpWeaponMesh = buildBrawlWeaponModel(THREE, targetId);
        applyMasteryFinish(THREE, fpWeaponMesh, mTier);
        fpWeaponMesh.scale.setScalar(0.42);
        fpWeaponMesh.rotation.y = Math.PI;
        fpWeaponAnchor.add(fpWeaponMesh);
      }
      fpWeaponAnchor.visible = Boolean(fpWeaponMesh && povMode === 'first' && gameState === 'PLAYING');
    }

    function clearEquippedWeaponVisual() {
      const handMount = playerMesh.userData.r && playerMesh.userData.r.handMount;
      if (handMount && mountedWeaponMesh) {
        handMount.remove(mountedWeaponMesh);
        vfx.disposeObject(mountedWeaponMesh);
        mountedWeaponMesh = null;
      }
      if (fpWeaponMesh) {
        fpWeaponAnchor.remove(fpWeaponMesh);
        vfx.disposeObject(fpWeaponMesh);
        fpWeaponMesh = null;
      }
      mountedWeaponId = null;
      fpWeaponAnchor.visible = false;
    }

    const TRAIL_LEN = 20;
    const trailHistory = [];
    const trailLineGeo = new THREE.BufferGeometry();
    const trailPositions = new Float32Array(TRAIL_LEN * 3);
    trailLineGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailLine = new THREE.Line(
      trailLineGeo,
      new THREE.LineBasicMaterial({ color: 0x7DD3FC, transparent: true, opacity: 0.85 })
    );
    scene.add(trailLine);

    // Apply Theme Function
    function applyTheme(key) {
      const th = THEMES[key] || THEMES.slate;
      currentThemeKey = key;
      document.documentElement.dataset.theme = key;
      renderer.shadowMap.enabled = true;
      container.style.background = th.cssBg;
      scene.background = null;
      scene.fog = new THREE.FogExp2(th.fogColor, th.fogDensity);
      vfx.setTheme(key);

      hemiLight.color.setHex(th.hemiSky);
      hemiLight.groundColor.setHex(th.hemiGround);
      hemiLight.intensity = th.hemiInt;
      dirLight.color.setHex(th.dirColor);
      dirLight.intensity = th.dirInt;

      const arenaTex = getPixelArenaTex(key);
      ringObjs.forEach((r, idx) => {
        r.baseColor = th.ringColors[idx];
        r.edgeMat.color.setHex(th.trimColor);
        r.mat.map = arenaTex;
        r.mat.needsUpdate = true;
        if (r.state === 'SOLID') r.mat.color.setHex(r.baseColor);
      });

      playerMat.color.setHex(th.playerColor);
      playerMat.emissive.setHex(th.playerEmissive);
      bossCoreMat.color.setHex(th.bossColor);
      bossRing1Mat.color.setHex(th.bossRing1);
      setBossTheme(key);
      if (gameState !== 'START' && beams.length) {
        beams.forEach((bm, bi) => {
          const v = bi % 2 === 0 ? 'cyan' : 'orange';
          bm.slateVariant = v;
          bm.mesh.remove(bm.coreMesh);
          bm.coreMesh = buildBeamStream(bm.len, v);
          bm.coreMesh.visible = bm.age >= bm.warmup;
          bm.mesh.add(bm.coreMesh);
          if (bm.pod) { hazardGroup.remove(bm.pod); bm.pod = null; }
          if (key === 'slate') {
            bm.pod = makeSlateTurretPod(v);
            hazardGroup.add(bm.pod);
          }
        });
      }

      rebuildArenaRim(key);
      rebuildActiveEnv();

      document.querySelectorAll('.theme-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.theme === key);
      });
      const startBadge = document.getElementById('start-badge');
      if (startBadge) startBadge.textContent = `DAILY #${DAILY_NUM} · ${th.name.toUpperCase()} BOSS`;

      if (gameState === 'ENDED') drawHeatmapCanvas();
    }

    let dailyAttemptedByTier = { easy: false, medium: false, hard: false };
    function isDailyAttemptedForTier(tier = currentGameLevel) {
      return Boolean(dailyAttemptedByTier && dailyAttemptedByTier[tier]);
    }
    let yesterdayWinnerInfo = null;

    function syncDailyThemeLockUI() {
      const unlockAll = isDailyAttemptedForTier(currentGameLevel);
      document.querySelectorAll('.start-theme-bar .theme-btn').forEach((btn) => {
        const isToday = btn.dataset.theme === DAILY_THEME_KEY;
        const locked = !unlockAll && !isToday;
        btn.classList.toggle('daily-locked', locked);
        btn.disabled = locked;
        btn.title = locked
          ? 'Finish today\'s Daily run on this difficulty to unlock all maps (viewable in Inspect Arenas)'
          : '';
      });
      if (!unlockAll && !inspectMode && !coopSession && currentThemeKey !== DAILY_THEME_KEY) {
        applyTheme(DAILY_THEME_KEY);
      }
      const statusPill = document.getElementById('daily-mode-status-pill');
      if (statusPill) {
        statusPill.classList.toggle('career-only', unlockAll);
        statusPill.textContent = unlockAll
          ? 'Daily points off · career points only'
          : 'Daily points on · counts for daily';
      }
    }

    document.querySelectorAll('.theme-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.disabled || btn.classList.contains('daily-locked')) {
          showToast('Play today\'s Daily map first — or preview all maps in Inspect Arenas!');
          return;
        }
        userPickedTheme = true;
        applyTheme(btn.dataset.theme);
      });
    });

    function drawMiniMapThumb(cvs, key) {
      const ctx = cvs.getContext('2d');
      const W = cvs.width, H = cvs.height, cx = W * 0.5, cy = H * 0.5;
      ctx.clearRect(0, 0, W, H);
      const poly = (r, sides = 8, rot = Math.PI / 8) => {
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
          const a = (i / sides) * Math.PI * 2 + rot;
          const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r * 0.84;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };

      if (key === 'slate') {
        ctx.fillStyle = '#181E2C'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#0D1320'; poly(46, 4, 0); ctx.fill();
        poly(34); ctx.fillStyle = '#364054'; ctx.fill();
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#22D3EE'; ctx.stroke();
        poly(22); ctx.strokeStyle = '#1E2432'; ctx.lineWidth = 2; ctx.stroke();
        poly(12); ctx.stroke();
        [[-36,-22,1],[-36,22,0],[36,-22,0],[36,22,1]].forEach(([x,y,c])=>{
          ctx.fillStyle = c ? '#22D3EE' : '#FF5733'; ctx.fillRect(cx+x-4, cy+y-4, 8, 8);
        });
        ctx.fillStyle = '#F8FAFC'; ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI*2); ctx.fill();
      } else if (key === 'forest') {
        ctx.fillStyle = '#0F8B8D'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#4E8A22';
        ctx.fillRect(0, 0, 22, H); ctx.fillRect(W-22, 0, 22, H); ctx.fillRect(0, 0, W, 14);
        ctx.fillStyle = '#15803D';
        [[10,16],[12,48],[W-12,24],[W-12,56],[26,10]].forEach(([tx,ty])=>{ ctx.beginPath(); ctx.arc(tx,ty,7,0,Math.PI*2); ctx.fill(); });
        ctx.fillStyle = '#BAE6FD'; ctx.fillRect(W-34, 4, 14, 16);
        poly(35); ctx.fillStyle = '#C98A4E'; ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = '#6B726D'; ctx.stroke();
        ctx.fillStyle = '#9C6230';
        for (let y = -16; y <= 16; y += 8) ctx.fillRect(cx - 24, cy + y, 48, 1.4);
        ctx.fillStyle = '#3A7320'; ctx.fillRect(cx-4, cy-4, 8, 8);
      } else if (key === 'sunset') {
        ctx.fillStyle = '#FF6A1A'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#8F2D15'; ctx.fillRect(0,0,28,34); ctx.fillRect(W-28,H-34,28,34);
        ctx.fillStyle = '#EFECE6'; ctx.fillRect(6,6,18,12);
        ctx.fillStyle = '#1F1A1A'; ctx.beginPath(); ctx.arc(W-22, 16, 10, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#FACC15'; ctx.beginPath(); ctx.arc(W-22, 16, 3.5, 0, Math.PI*2); ctx.fill();
        poly(35); ctx.fillStyle = '#D99B58'; ctx.fill();
        ctx.lineWidth = 4; ctx.strokeStyle = '#9C5221'; ctx.stroke();
        poly(25); ctx.strokeStyle = '#8C4319'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#7A1F24'; ctx.fillRect(cx-5, cy-4, 10, 8);
      } else if (key === 'office') {
        ctx.fillStyle = '#6C7D95'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#FEF3C7'; ctx.fillRect(0, 0, W, 12);
        poly(40); ctx.fillStyle = '#C98632'; ctx.fill();
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#B47B48'; ctx.stroke();
        poly(32); ctx.fillStyle = '#5D6D84'; ctx.fill();
        ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#B87E48'; ctx.fillRect(10, H-22, 14, 8); ctx.fillRect(W-24, H-22, 14, 8);
        ctx.fillStyle = '#9AA3B2'; ctx.fillRect(cx-6, cy-4, 12, 8);
      } else {
        ctx.fillStyle = '#0C1224'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#172142';
        ctx.fillRect(6,6,20,18); ctx.fillRect(W-26,6,20,18); ctx.fillRect(6,H-22,20,18); ctx.fillRect(W-26,H-22,20,18);
        ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(0, 26); ctx.lineTo(44, 0); ctx.stroke();
        ctx.strokeStyle = '#F472B6';
        ctx.beginPath(); ctx.moveTo(W-44, H); ctx.lineTo(W, H-26); ctx.stroke();
        poly(34); ctx.fillStyle = '#424E63'; ctx.fill();
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#EAB308'; ctx.stroke();
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(cx-8, cy-10, 3.5, 20); ctx.fillRect(cx+4.5, cy-10, 3.5, 20); ctx.fillRect(cx-5, cy-2, 10, 4);
      }
    }

    const THUMB_BG = {
      slate: '#1A202E',
      forest: '#0F8B8D',
      sunset: '#D9531E',
      office: '#6C7D95',
      city: '#0C1224'
    };

    function captureRealMapThumbs() {
      const thumbBtns = Array.from(document.querySelectorAll('.start-theme-bar .theme-btn'));
      if (!thumbBtns.length) return;
      const W = 320, H = 200;
      const savedTheme = currentThemeKey;
      const savedBossVis = bossGroup.visible;
      const savedPlayerVis = playerGroup.visible;
      const savedPos = camera.position.clone();
      const outerR = (typeof getArenaLevelSpec === 'function') ? getArenaLevelSpec(currentArenaLevel).outerR : 22.2;
      const snapHalfH = outerR * 0.72 + 4.0;
      const snapHalfW = snapHalfH * (W / H);

      bossGroup.visible = false;
      playerGroup.visible = false;
      renderer.setSize(W, H, false);
      camera.position.copy(BASE_CAM_POS);
      camera.lookAt(0, 0, 0);
      camera.left = -snapHalfW;
      camera.right = snapHalfW;
      camera.top = snapHalfH;
      camera.bottom = -snapHalfH;
      camera.updateProjectionMatrix();

      thumbBtns.forEach((btn) => {
        const k = btn.dataset.theme;
        let cvs = btn.querySelector('canvas.map-thumb');
        if (!cvs) {
          cvs = document.createElement('canvas');
          cvs.className = 'map-thumb';
          cvs.width = W;
          cvs.height = H;
          btn.prepend(cvs);
        }
        try {
          applyTheme(k);
          renderer.render(scene, camera);
          const ctx = cvs.getContext('2d');
          ctx.fillStyle = THUMB_BG[k] || '#181E2C';
          ctx.fillRect(0, 0, W, H);
          ctx.drawImage(renderer.domElement, 0, 0, W, H);
        } catch (e) {
          drawMiniMapThumb(cvs, k);
        }
        try {
          window.__arenaThumbUrls = window.__arenaThumbUrls || {};
          window.__arenaThumbUrls[k] = cvs.toDataURL('image/png');
        } catch (_) {}
      });

      bossGroup.visible = savedBossVis;
      playerGroup.visible = savedPlayerVis;
      camera.position.copy(savedPos);
      applyTheme(savedTheme);
      resizeCamera();
      snapCamToPose(getHeroPose(0));
      updateHomeStageUI();
    }

    document.querySelectorAll('.start-theme-bar .theme-btn').forEach((btn) => {
      const cvs = document.createElement('canvas');
      cvs.className = 'map-thumb';
      cvs.width = 320;
      cvs.height = 200;
      drawMiniMapThumb(cvs, btn.dataset.theme);
      btn.prepend(cvs);
    });
    applyTheme(DAILY_THEME_KEY);
    syncDailyThemeLockUI();
    captureRealMapThumbs();
    renderDailyMetaUI();
    document.getElementById('end-kicker').textContent = `DODGE IT · DAILY #${DAILY_NUM}`;
    document.getElementById('ico-on').style.display = sound.muted ? 'none' : 'block';
    document.getElementById('ico-off').style.display = sound.muted ? 'block' : 'none';

    // =========================================================================
    // 7. SOLID AI RIVAL BOTS & HEATMAP
    // =========================================================================
    const DAILY_BOT_POOL = [
      'kaito_99', 'pixel_drift', 'zenith_gg', 'clutch_r',
      'mecha_dash', 'pulse_loop', 'octa_flux', 'void_hopper'
    ];
    const BOT_COLORS = [0xFBBF24, 0xA78BFA, 0xFB923C, 0xE879F9];
    function getActiveBotDefs(countOverride = null) {
      if (typeof countOverride === 'number') {
        const count = Math.max(0, Math.min(9, Math.floor(countOverride)));
        const defs = [];
        for (let i = 0; i < count; i++) {
          defs.push({
            name: DAILY_BOT_POOL[i % DAILY_BOT_POOL.length],
            color: BOT_COLORS[i % BOT_COLORS.length],
            startAng: 0.6 + i * ((Math.PI * 2) / Math.max(1, count))
          });
        }
        return defs;
      }
      if (serverRivals && serverRivals.length >= 4) {
        return serverRivals.map((r, i) => ({
          name: typeof r === 'string' ? r : (r.name || DAILY_BOT_POOL[i]),
          color: BOT_COLORS[i],
          startAng: 0.6 + i * 1.55
        }));
      }
      const shift = DAILY_NUM % DAILY_BOT_POOL.length;
      return [0, 1, 2, 3].map((i) => ({
        name: DAILY_BOT_POOL[(shift + i * 2) % DAILY_BOT_POOL.length],
        color: BOT_COLORS[i],
        startAng: 0.6 + i * 1.55
      }));
    }

    let bots = [];
    let deathHeatmap = [];

    function seedBaseHeatmap() {
      deathHeatmap = [];
      const hRng = createPRNG(DAILY_SEED * 7919);
      for (let i = 0; i < 28; i++) {
        const a = hRng() * Math.PI * 2;
        const r = 2.0 + Math.sqrt(hRng()) * 10.6;
        deathHeatmap.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, isLocal: false });
      }
      if (Array.isArray(serverHeatmap)) {
        serverHeatmap.slice(-40).forEach((p) => {
          if (typeof p.x === 'number' && typeof p.z === 'number') deathHeatmap.push({ x: p.x, z: p.z, isLocal: false });
        });
      }
      if (Array.isArray(runMemory.heatmap)) {
        runMemory.heatmap.forEach((p) => {
          if (typeof p.x === 'number' && typeof p.z === 'number') deathHeatmap.push({ x: p.x, z: p.z, isLocal: true });
        });
      }
    }
    seedBaseHeatmap();

    function renderFloorHeatmap(show) {
      disposeObjectTree(floorHeatmapGroup);
      while (floorHeatmapGroup.children.length) floorHeatmapGroup.remove(floorHeatmapGroup.children[0]);
      if (!show) return;
      const geo = new THREE.CircleGeometry(0.24, 14);
      deathHeatmap.forEach((d) => {
        const mat = new THREE.MeshBasicMaterial({
          color: d.isLocal ? 0xFACC15 : 0xF43F5E,
          transparent: true,
          opacity: d.isLocal ? 0.92 : 0.48,
          side: THREE.DoubleSide
        });
        const m = new THREE.Mesh(geo, mat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(d.x, 0.06, d.z);
        floorHeatmapGroup.add(m);
      });
    }

    const BOT_LEVEL_KEY = 'dodge_diff_bot_level_v1';
    const BOT_LEVEL_PROFILES = {
      easy: {
        label: 'Easy',
        baseSpd: 6.7,
        spdMult: 0.90,
        aggressionBase: 0.04,
        aggressionRange: 0.06,
        huntWeight: 0.08,
        dashChanceNormal: 0.0,
        dashChanceEdge: 0.0,
        dashCooldownMin: 4.0,
        dashCooldownSpan: 1.5,
        dashWindup: 0.65,
        dashSpeed: 18.0,
        shovePower: 9.5,
        shoveStun: 0.13,
        maxSimultaneousPushers: 0,
        hazardAvoid: 10.5,
        invulnDur: 0.65,
        saveChance: 0.25,
        dodgesProjectiles: true,
        dodgesSnipers: false,
        beamEvadeDash: false,
        projLookDist: 1.9
      },
      medium: {
        label: 'Medium',
        baseSpd: 8.3,
        spdMult: 0.98,
        aggressionBase: 0.28,
        aggressionRange: 0.22,
        huntWeight: 0.48,
        dashChanceNormal: 0.009,
        dashChanceEdge: 0.045,
        dashCooldownMin: 2.3,
        dashCooldownSpan: 1.3,
        dashWindup: 0.42,
        dashSpeed: 21.5,
        shovePower: 13.5,
        shoveStun: 0.19,
        maxSimultaneousPushers: 1,
        hazardAvoid: 14.5,
        invulnDur: 0.78,
        saveChance: 0.65,
        dodgesProjectiles: true,
        dodgesSnipers: true,
        beamEvadeDash: true,
        projLookDist: 3.1
      },
      hard: {
        label: 'Hard',
        baseSpd: 9.8,
        spdMult: 1.12,
        aggressionBase: 0.56,
        aggressionRange: 0.24,
        huntWeight: 0.78,
        dashChanceNormal: 0.024,
        dashChanceEdge: 0.095,
        dashCooldownMin: 1.5,
        dashCooldownSpan: 0.85,
        dashWindup: 0.30,
        dashSpeed: 26.0,
        shovePower: 16.5,
        shoveStun: 0.25,
        maxSimultaneousPushers: 2,
        hazardAvoid: 21.0,
        invulnDur: 0.90,
        saveChance: 0.85,
        dodgesProjectiles: true,
        dodgesSnipers: true,
        beamEvadeDash: true,
        projLookDist: 3.9
      }
    };
    let currentBotLevel = 'medium';

    function setBotLevel(lvl) {
      if (!BOT_LEVEL_PROFILES[lvl]) return;
      currentBotLevel = lvl;
      document.querySelectorAll('#bot-level-bar .bot-lvl-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.level === lvl);
      });
      if (typeof renderArenaLevelUI === 'function') renderArenaLevelUI();
    }
    document.querySelectorAll('#bot-level-bar .bot-lvl-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setBotLevel(btn.dataset.level);
      });
    });
    setBotLevel(currentBotLevel);

    function renderArenaLevelUI() {
      const unlocked = getUnlockedArenaLevel(currentGameLevel);
      const labelEl = document.getElementById('arena-level-label');
      if (labelEl) {
        const totalMult = getScoreMultiplier();
        labelEl.textContent = `ARENA LEVEL (TOTAL ×${totalMult.toFixed(2)}):`;
      }
      document.querySelectorAll('#arena-level-bar .arena-lvl-btn').forEach((btn) => {
        const lvl = parseInt(btn.dataset.arenaLevel, 10);
        const spec = getArenaLevelSpec(lvl);
        const locked = lvl > unlocked;
        btn.disabled = locked;
        btn.classList.toggle('locked', locked);
        btn.classList.toggle('active', lvl === currentArenaLevel);
        btn.textContent = locked ? `${lvl} locked` : `Lv ${lvl} · ${spec.scoreMult.toFixed(1)}x`;
      });
    }

    function setArenaLevel(lvl, force = false) {
      const n = Math.round(Number(lvl));
      if (!Number.isFinite(n) || n < 1 || n > 5) return;
      const unlocked = getUnlockedArenaLevel(currentGameLevel);
      if (!force && n > unlocked) return;
      currentArenaLevel = Math.min(n, force ? 5 : unlocked);
      selectedArenaLevels[currentGameLevel] = currentArenaLevel;
      renderArenaLevelUI();
      const spec = getArenaLevelSpec(currentArenaLevel);
      applyOuterRingSize(spec.outerR);
    }

    function setGameLevel(lvl, notifyHook = true) {
      if (!GAME_LEVEL_PROFILES[lvl]) return;
      currentGameLevel = lvl;
      document.querySelectorAll('#game-level-bar .game-lvl-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.gameLevel === lvl);
      });
      const unlocked = getUnlockedArenaLevel(lvl);
      const savedForTier = selectedArenaLevels[lvl] || 1;
      currentArenaLevel = Math.max(1, Math.min(savedForTier, unlocked));
      selectedArenaLevels[lvl] = currentArenaLevel;
      renderArenaLevelUI();
      renderMemoryUI();
      syncDailyThemeLockUI();
      const spec = getArenaLevelSpec(currentArenaLevel);
      applyOuterRingSize(spec.outerR);
      if (notifyHook && typeof hooks.onTierChange === 'function') hooks.onTierChange(lvl);
    }
    document.querySelectorAll('#game-level-bar .game-lvl-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setGameLevel(btn.dataset.gameLevel);
      });
    });
    document.querySelectorAll('#arena-level-bar .arena-lvl-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setArenaLevel(Number(btn.dataset.arenaLevel));
      });
    });
    setGameLevel(currentGameLevel, false);
    setArenaLevel(currentArenaLevel);

    function spawnBots(countOverride = null) {
      disposeObjectTree(botGroup, SHARED_RUNNER_MATS);
      while (botGroup.children.length) botGroup.remove(botGroup.children[0]);
      bots.forEach((b) => b.tagEl && b.tagEl.remove());
      bots = [];
      if (labelsLayer) labelsLayer.querySelectorAll('.bot-tag:not(.coop-human-tag):not(.solo-you-tag)').forEach((el) => el.remove());

      const prof = BOT_LEVEL_PROFILES[currentBotLevel] || BOT_LEVEL_PROFILES.medium;
      const activeDefs = getActiveBotDefs(countOverride);
      activeDefs.forEach((def, bi) => {
        const mat = new THREE.MeshStandardMaterial({
          color: def.color,
          emissive: 0x000000,
          emissiveIntensity: 0,
          roughness: 0.25,
          metalness: 0.25,
          flatShading: true
        });
        const mesh = buildRunner(mat, [0x2B1B10, 0x7A4A1E, 0xC9A24A, 0x888888][bi % 4], [0xD63A3A, 0x38BDF8, 0xFACC15, 0x22C55E][bi % 4], bi % 2 === 0);
        mesh.scale.setScalar(0.58);

        const grp = new THREE.Group();
        grp.add(mesh);
        botGroup.add(grp);

        const botTeamId = (coopSession && coopSession.isBrawl && Array.isArray(coopSession.brawlBotTeams))
          ? (coopSession.brawlBotTeams[bi] ?? (100 + bi))
          : (100 + bi);
        const isAlliedBot = Boolean(
          coopSession && coopSession.isBrawl && (coopSession.teamSize || 1) > 1 && botTeamId === coopSession.localTeamId
        );
        const tagBorderHex = isAlliedBot ? '#22c55e' : ('#' + def.color.toString(16).padStart(6, '0'));
        const tagLabel = isAlliedBot ? `ALLY · ${def.name}` : def.name;
        const tagBgStyle = isAlliedBot ? ';background:rgba(5,46,22,0.92);color:#86efac' : '';
        const tagEl = document.createElement('div');
        tagEl.className = isAlliedBot ? 'bot-tag ally-tag' : 'bot-tag';
        tagEl.innerHTML = `
          <div class="bot-name" style="border-color:${tagBorderHex}${tagBgStyle}">${tagLabel}</div>
          <div class="bot-pips">
            <div class="bot-pip"></div><div class="bot-pip"></div><div class="bot-pip"></div>
          </div>
        `;
        labelsLayer.appendChild(tagEl);

        const spawnSpec = getArenaLevelSpec(currentArenaLevel);
        const startAngle = def.startAng + (Math.random() - 0.5) * 0.65;
        const r = spawnSpec.outerR * 0.44 + Math.random() * (spawnSpec.outerR * 0.14);
        const gxAng = startAngle + 0.65;
        bots.push({
          ...def, teamId: botTeamId, grp, mesh, mat, tagEl,
          x: Math.cos(startAngle) * r, y: 0, z: Math.sin(startAngle) * r,
          prevX: Math.cos(startAngle) * r, prevZ: Math.sin(startAngle) * r,
          vx: 0, vy: 0, vz: 0,
          shields: 3, alive: true, falling: false,
          stunTimer: 0, invulnTimer: 0, hitFlash: 0, bumpCooldown: 0, lastBumpedByPlayer: -99,
          orbitDir: Math.random() > 0.5 ? 1 : -1,
          aiState: 'ROAM',
          stateTimer: 1.0 + Math.random() * 1.4,
          dashCooldown: prof.dashCooldownMin + Math.random() * prof.dashCooldownSpan,
          dashTimer: 0,
          windupTimer: 0,
          dashDirX: 0, dashDirZ: 1,
          goalX: Math.cos(gxAng) * 5.8,
          goalZ: Math.sin(gxAng) * 5.8,
          goalTimer: 0.4 + Math.random() * 0.9,
          jukeSeed: Math.random() * Math.PI * 2,
          aggression: prof.aggressionBase + Math.random() * prof.aggressionRange,
          interpBuf: [],
          bonusScore: 0,
          score: 0
        });
      });
      updateAliveHUD();
      updateLiveScoresUI(true);
    }

    function getLivePlayerScore() {
      return Math.round((player.score + Math.round(elapsed * 10)) * getScoreMultiplier());
    }

    function updateLiveScoresUI() {
      document.getElementById('hud-score').textContent = getLivePlayerScore().toLocaleString();
    }

    function checkRollMilestone(combo) {
      if (combo === 5) {
        player.score += 100;
        sound.playStreakFanfare(2);
        showStreakBanner('ON A ROLL!', '5x STREAK · +100', 2);
        launchFireworkSalvo(2);
        spawnParticles(player.x, 1.0, player.z, 0xFB923C, 16, 7.5);
      } else if (combo === 7) {
        player.score += 150;
        sound.playStreakFanfare(3);
        showStreakBanner('DIVINE!', '7x STREAK · +150', 3);
        launchFireworkSalvo(3);
        spawnParticles(player.x, 1.1, player.z, 0xF472B6, 18, 8.5);
      } else if (combo >= 10 && (combo === 10 || (combo - 10) % 3 === 0)) {
        player.score += 250;
        sound.playStreakFanfare(4);
        showStreakBanner('UNSTOPPABLE!', `${combo}x STREAK · +250`, 4);
        launchFireworkSalvo(4);
        spawnParticles(player.x, 1.2, player.z, 0x38BDF8, 22, 9.0);
      }
    }

    function updateAliveHUD() {
      const aliveBots = bots.filter((b) => b.alive).length;
      if (coopSession) {
        const aliveHumans = coopSession.humans.filter((h) => h.alive).length;
        const totalEntities = coopSession.humans.length + bots.length;
        document.getElementById('hud-alive').textContent = `${aliveBots + aliveHumans}/${totalEntities}`;
        return;
      }
      const aliveTotal = aliveBots + (player.shields > 0 && !player.falling ? 1 : 0);
      document.getElementById('hud-alive').textContent = `${aliveTotal}/5`;
    }

    // =========================================================================
    // 8. GAME STATE, CONTROLS & FX
    // =========================================================================
    let elapsed = 0;
    let rng = createPRNG(DAILY_SEED);

    const LEDGE_GRACE_SEC = 0.5;

    const player = {
      x: 0, y: 0, z: 7.6,
      vx: 0, vy: 0, vz: 0,
      coyoteTimer: 0.12,
      jumpAirGrace: 0,
      ledgeGraceTimer: LEDGE_GRACE_SEC,
      ledgeSaveUsed: false,
      brawlDamageDealt: 0,
      targetX: 0, targetZ: 7.6,
      shields: 3, falling: false, fallTimer: 0,
      dashTimer: 0, dashCooldown: 0,
      dashDirX: 0, dashDirZ: -1,
      stunTimer: 0,
      invulnTimer: 0,
      grazes: 0, ringOuts: 0,
      combo: 0, comboTimer: 0, score: 0
    };

    const boss = { hp: 100, maxHp: 100, flash: 0 };

    let slams = [], beams = [], snipers = [], projectiles = [], zones = [];
    let nextHazardId = 1;
    let particles = [], shockwaves = [], bolts = [], afterimages = [];

    let nextSlamTime = 1.2;
    let nextSniperTime = 3.2;
    let nextBurstTime = 2.8;
    let sniperShotIndex = 0;
    let slamShotIndex = 0;
    let burstShotIndex = 0;
    let beamCountSpawned = 0;
    let hitstopTimer = 0;
    let shakeIntensity = 0;
    let paused = false;
    let introTimer = 0;
    let lastCountdownStep = -1;

    const soloDashHudEl = document.getElementById('solo-dash-hud');
    const soloDashFillEl = document.getElementById('sdh-ring-fill');
    const soloDashStateEl = document.getElementById('sdh-state');
    if (soloDashHudEl) {
      soloDashHudEl.addEventListener('click', () => triggerDash());
    }

    function updateDashSliderUI() {
      const cdMax = getDashCooldownMax();
      const rem = Math.max(0, player.dashCooldown);
      const ratio = 1 - Math.max(0, Math.min(1, rem / cdMax));
      updateCooldownRing(ratio);
      if (soloDashHudEl && soloDashFillEl && soloDashStateEl) {
        const cooling = rem > 0.04;
        soloDashHudEl.classList.toggle('is-cooling', cooling);
        soloDashFillEl.style.height = `${Math.round(ratio * 100)}%`;
        soloDashStateEl.textContent = cooling ? `${rem.toFixed(1)}s` : 'READY';
      }
    }

    // Controls
    const keys = {};
    let usingKeyboardMove = false;
    function clearKeys() {
      for (const k in keys) keys[k] = false;
    }
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        clearKeys();
      } else {
        lastTime = performance.now();
        bgTickLastMs = Date.now();
      }
    });

    function togglePause() {
      if (coopSession) return;
      if (gameState !== 'PLAYING' || introTimer > 0) return;
      paused = !paused;
      sound.setMusicPaused(paused);
      document.getElementById('pause-overlay').classList.toggle('show', paused);
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') setEscPointerHint(false);
      if (typeof hooks.isCoopOpen === 'function' && hooks.isCoopOpen()) {
        if (e.code === 'Escape') {
          e.preventDefault();
          if (typeof hooks.closeCoop === 'function') hooks.closeCoop();
        }
        return;
      }
      if (typeof hooks.isLeaderboardOpen === 'function' && hooks.isLeaderboardOpen()) {
        if (e.code === 'Escape') {
          e.preventDefault();
          if (typeof hooks.closeLeaderboard === 'function') hooks.closeLeaderboard();
        }
        return;
      }
      if (typeof tutorialOpen !== 'undefined' && tutorialOpen) {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight') {
          e.preventDefault();
          advanceTutorial();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          prevTutorial();
        } else if (e.code === 'Escape') {
          e.preventDefault();
          closeTutorialToMenu();
        }
        return;
      }
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        return;
      }
      keys[e.code] = true;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        usingKeyboardMove = true;
      }
      if (e.code === 'KeyV') {
        e.preventDefault();
        cyclePovMode();
        return;
      }
      if (e.code === 'Tab' && coopSession && coopSession.isBrawl && gameState === 'PLAYING') {
        const lh = getLocalHuman();
        if (lh && !lh.alive && !lh.falling) {
          e.preventDefault();
          cycleBrawlSpectate();
          return;
        }
      }
      if (e.code === 'KeyP') {
        togglePause();
      }
      if (e.code === 'KeyQ' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        e.preventDefault();
        if (gameState === 'PLAYING' && !paused) triggerDash();
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (gameState === 'PLAYING' && !paused) {
          const primedObj = (coopSession && coopSession.isBrawl && brawlSession && brawlSession.primedSlot !== null)
            ? brawlSession.skills[brawlSession.primedSlot]
            : null;
          if (primedObj && primedObj.state === 'primed' && primedObj.id === 'hulk_leap') {
            triggerBrawlSkillSlot(brawlSession.primedSlot);
          } else {
            triggerJump();
          }
        }
        else if (gameState === 'ENDED' && !coopSession && !brawlSession) startRun();
        else if (gameState === 'START' && !inspectMode && !coopSession && !brawlSession) {
          if (homeStage === 'hero') enterSetupStage();
          else openTutorial(false);
        }
      }
      if (coopSession && coopSession.isBrawl && gameState === 'PLAYING' && !paused && introTimer <= 0) {
        if (e.code === 'KeyE') {
          e.preventDefault();
          fireBrawlWeapon();
        } else if (e.code === 'Digit1' || e.code === 'Numpad1' || e.key === '1') {
          e.preventDefault();
          if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
          triggerBrawlSkillSlot(0);
        } else if (e.code === 'Digit2' || e.code === 'Numpad2' || e.key === '2') {
          e.preventDefault();
          if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
          triggerBrawlSkillSlot(1);
        } else if (e.code === 'Digit3' || e.code === 'Numpad3' || e.key === '3') {
          e.preventDefault();
          if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
          triggerBrawlSkillSlot(2);
        } else if (e.code === 'Digit4' || e.code === 'Numpad4' || e.key === '4') {
          e.preventDefault();
          if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
          triggerBrawlSkillSlot(3);
        }
      }
      if (e.code === 'KeyR' && gameState === 'ENDED' && !coopSession) {
        startRun();
      }
      if (e.code === 'Escape' && gameState === 'START' && !tutorialOpen && !coopSession) {
        if (inspectMode) document.getElementById('btn-inspect-back').click();
        else if (homeStage === 'setup') enterHeroStage();
      }
      if ((e.code === 'Escape' || e.code === 'KeyM') && gameState === 'ENDED' && !coopSession) {
        goToMenu();
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    const raycaster = new THREE.Raycaster();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const pointerNDC = new THREE.Vector2();
    const hitPt = new THREE.Vector3();

    function updateTargetFromClient(clientX, clientY, isTouch) {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const adjY = isTouch ? clientY - 60 : clientY;
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((adjY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);
      if (raycaster.ray.intersectPlane(floorPlane, hitPt) && Number.isFinite(hitPt.x) && Number.isFinite(hitPt.z)) {
        player.targetX = hitPt.x;
        player.targetZ = hitPt.z;
        usingKeyboardMove = false;
      }
    }

    renderer.domElement.addEventListener('pointermove', (e) => {
      if (gameState !== 'PLAYING' || introTimer > 0 || paused) return;
      if (e.pointerType !== 'touch') return;
      updateTargetFromClient(e.clientX, e.clientY, true);
    });

    renderer.domElement.addEventListener('pointerdown', (e) => {
      sound.init();
      if (gameState !== 'PLAYING' || introTimer > 0 || paused) return;
      if (e.pointerType === 'touch') {
        updateTargetFromClient(e.clientX, e.clientY, true);
      }
    });

    document.getElementById('mobile-dash-btn').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      sound.init();
      triggerDash();
    });

    // FX Helpers (Shared geometries & zero-leak materials)
    const _projVec = new THREE.Vector3();
    const SHOCKWAVE_GEO = new THREE.RingGeometry(0.3, 0.48, 24);
    const PARTICLE_GEO = new THREE.TetrahedronGeometry(0.15, 0);
    const PARTICLE_MAT_CACHE = {};
    function getParticleMat(color) {
      if (!PARTICLE_MAT_CACHE[color]) {
        PARTICLE_MAT_CACHE[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.35, flatShading: true });
      }
      return PARTICLE_MAT_CACHE[color];
    }

    function spawnFloatPopup(x, z, text, cls) {
      const pt = projectWorldToScreen(x, 1.4, z);
      if (!pt) return;
      const el = document.createElement('div');
      el.className = `float-pop ${cls}`;
      el.textContent = text;
      el.style.left = `${pt.x}px`;
      el.style.top = `${pt.y}px`;
      labelsLayer.appendChild(el);
      setTimeout(() => el.remove(), 820);
    }

    function spawnShockwave(x, z, color, maxScale, opts = undefined) {
      vfx.spawnShockwave(x, z, color, maxScale, opts);
    }

    function spawnCounterBolt(px, pz) {
      const pts = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const j = i === 0 || i === 6 ? 0 : 0.55;
        pts.push(new THREE.Vector3(
          px * (1 - t) + (Math.random() - 0.5) * j,
          0.7 + t * 2.8 + (Math.random() - 0.5) * j * 0.5,
          pz * (1 - t) + (Math.random() - 0.5) * j
        ));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: 0xFACC15, transparent: true, opacity: 1.0 });
      const line = new THREE.Line(geo, mat);
      fxGroup.add(line);
      bolts.push({ line, geo, mat, life: 0.22 });
    }

    function spawnParticles(x, y, z, color, count, upward = 4.5) {
      vfx.spawnDebris(x, y, z, color, Math.max(1, Math.round(count * 0.72)), upward * 1.05, 4.8);
      vfx.spawnSparks(x, y, z, color, Math.max(1, Math.round(count * 0.45)), upward * 1.2, 7.6);
    }

    let runId = 0;
    let dashTimers = [];
    const AFTERIMAGE_TORSO_GEO = new THREE.BoxGeometry(0.46, 0.72, 0.28);
    const AFTERIMAGE_HEAD_GEO = new THREE.BoxGeometry(0.40, 0.40, 0.36);
    function spawnAfterimage() {
      const mat = new THREE.MeshBasicMaterial({ color: 0x38BDF8, transparent: true, opacity: 0.56, depthWrite: false });
      const grp = new THREE.Group();
      const torso = new THREE.Mesh(AFTERIMAGE_TORSO_GEO, mat);
      torso.position.y = 0.56;
      const head = new THREE.Mesh(AFTERIMAGE_HEAD_GEO, mat);
      head.position.y = 1.12;
      grp.add(torso, head);
      grp.position.set(player.x, Math.max(0, player.y), player.z);
      grp.rotation.y = playerMesh.rotation.y;
      fxGroup.add(grp);
      afterimages.push({ mesh: grp, mat, life: 0.26 });
    }

    function triggerDash() {
      if (coopSession) {
        const lh = getLocalHuman();
        if (!lh || !lh.alive || lh.falling) return;
      }
      if (gameState !== 'PLAYING' || paused || introTimer > 0) return;

      const activeRNow = getActiveArenaRadius();
      const overFloorNow = activeRNow > 0.12 && Math.hypot(player.x, player.z) <= getOctagonEdgeRadius(player.x, player.z, activeRNow) + 0.12;
      const inLedgeGrace = !overFloorNow && (player.ledgeGraceTimer || 0) > 0 && player.y <= 0.6;
      const allowEmergencySave = inLedgeGrace && !player.ledgeSaveUsed;
      if (player.dashCooldown > 0 && !allowEmergencySave) return;

      let kx = 0, kz = 0;
      if (keys['KeyW'] || keys['ArrowUp']) kz -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) kz += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) kx -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) kx += 1;
      const wmv = screenInputToWorld(kx, kz);
      let dx = wmv.wx, dz = wmv.wz;
      if (dx === 0 && dz === 0) {
        if (inLedgeGrace) {
          dx = -player.x;
          dz = -player.z;
        } else {
          dx = player.vx;
          dz = player.vz;
        }
      } else if (inLedgeGrace && (dx * player.x + dz * player.z) > 0) {
        dx = -player.x;
        dz = -player.z;
      }
      const d = Math.hypot(dx, dz);
      if (d > 0.05) {
        player.dashDirX = dx / d;
        player.dashDirZ = dz / d;
      }

      if (allowEmergencySave) {
        player.ledgeSaveUsed = true;
      }
      if (inLedgeGrace) {
        if (brawlSession) {
          brawlSession.edgeClutches = (brawlSession.edgeClutches || 0) + 1;
          if (getCM().hasEdgeRunner) {
            brawlSession.edgeImmunityTimer = 1.0;
            spawnFloatPopup(player.x, player.z, 'EDGE SHIELD!', 'graze');
          }
        }
        player.ledgeGraceTimer = Math.max(player.ledgeGraceTimer || 0, DASH_DURATION + 0.18 + (getCM().ledgeGraceBonusSec || 0));
        player.vy = Math.max(8.2, -player.y * 4.8 + 6.2);
      }
      player.dashTimer = DASH_DURATION;
      player.dashCooldown = getDashCooldownMax();
      playerSquash.x = 0.76; playerSquash.y = 1.24; playerSquash.z = 1.32;
      shakeIntensity = Math.max(shakeIntensity, 0.14);
      sound.playDash();
      spawnAfterimage();
      spawnShockwave(player.x, player.z, 0x38BDF8, 2.3);
      vfx.spawnSparks(player.x, 0.55 + Math.max(0, player.y), player.z, 0x38BDF8, 8, 2.2, 5.2, { themed: false });
      if (coopSession) {
        coopSession.pendingDash = true;
        sendLocalCoopStateNow(true);
      }
      const myRun = runId;
      dashTimers.push(
        setTimeout(() => {
          if (myRun === runId && gameState === 'PLAYING' && !paused && introTimer <= 0) spawnAfterimage();
        }, 40),
        setTimeout(() => {
          if (myRun === runId && gameState === 'PLAYING' && !paused && introTimer <= 0) spawnAfterimage();
        }, 80),
        setTimeout(() => {
          if (myRun === runId && gameState === 'PLAYING' && !paused && introTimer <= 0) spawnAfterimage();
        }, 120)
      );
    }

    function isPlayerJumpAirborne() {
      return player.y > 0.08 || player.vy > 0.4 || (player.jumpAirGrace || 0) > 0;
    }

    function isPlayerOnSolidPlatform() {
      const activeR = getActiveArenaRadius();
      if (activeR <= 0.12) return false;
      const edgeR = getOctagonEdgeRadius(player.x, player.z, activeR);
      if (Math.hypot(player.x, player.z) > edgeR + 0.12) return false;
      const ring = getRingContainingPoint(player.x, player.z);
      if (!ring || ring.state === 'FALLING' || ring.state === 'GONE') return false;
      if (coopSession && coopSession.isBrawl && brawlSession && brawlSession.gadgets) {
        for (let i = 0; i < brawlSession.gadgets.length; i++) {
          const g = brawlSession.gadgets[i];
          if (g.kind === 'tile_pit' && g.age >= 0.45 && Math.hypot(player.x - g.x, player.z - g.z) < g.radius - 0.25) {
            return false;
          }
        }
      }
      return true;
    }

    function triggerJump() {
      if (coopSession) {
        const lh = getLocalHuman();
        if (!lh || !lh.alive || lh.falling) return;
      }
      if (gameState !== 'PLAYING' || paused || introTimer > 0) return;
      if (!isPlayerOnSolidPlatform()) return;
      if (player.y >= -0.04 && player.y <= 0.06) {
        player.vy = 9.4;
        player.y = Math.max(player.y, 0.03);
        player.coyoteTimer = 0;
        player.jumpAirGrace = 0.28;
        playerSquash.x = 0.88; playerSquash.y = 1.18; playerSquash.z = 0.88;
        sound.playJump();
        vfx.spawnDustPlume(player.x, player.z, 1.1, 0xE2E8F0, false);
        spawnParticles(player.x, 0.15, player.z, 0xE2E8F0, 6, 2.4);
      }
    }

    function triggerGraze(hazardObj, viaDash = false) {
      if (coopSession && coopSession.isBrawl) return;
      if (coopSession && !getLocalHuman()?.alive) return;
      if (isPlayerJumpAirborne()) return;
      if (!hazardObj || hazardObj.grazed || hazardObj.hitPlayer || hazardObj.jumpedOver || player.invulnTimer > 0 || gameState !== 'PLAYING') return;
      hazardObj.grazed = true;
      if (viaDash) hazardObj.dashGrazed = true;
      hazardObj.nearMiss = false;

      if (tutorialSession && tutorialSession.step === 1) {
        sound.playReady();
        spawnFloatPopup(player.x, player.z, 'CLEAN GRAZE!', 'graze');
        advanceTutorialStep(2);
        return;
      }
      player.grazes++;
      player.combo = player.comboTimer > 0 ? player.combo + 1 : 1;
      player.comboTimer = 5.5;
      const pts = 35 + Math.min(6, player.combo - 1) * 10;
      const displayPts = Math.round(pts * getScoreMultiplier());
      player.score += pts;
      const trimmedDash = player.dashCooldown > 0.05;
      if (trimmedDash) {
        player.dashCooldown = Math.max(0, player.dashCooldown - 0.45);
        if (soloDashHudEl) {
          soloDashHudEl.classList.add('is-trimmed');
          setTimeout(() => soloDashHudEl.classList.remove('is-trimmed'), 260);
        }
      }
      document.getElementById('hud-graze').textContent = player.grazes;
      const gPill = document.getElementById('hud-graze-pill');
      if (gPill) {
        gPill.classList.add('graze-pulse');
        setTimeout(() => gPill.classList.remove('graze-pulse'), 240);
      }

      hitstopTimer = 0.032;
      shakeIntensity = Math.max(shakeIntensity, 0.14);
      sound.playGraze(player.combo);
      spawnShockwave(player.x, player.z, 0x38BDF8, 2.9);
      vfx.spawnSparks(player.x, 0.72 + Math.max(0, player.y), player.z, 0x38BDF8, 10, 4.5, 5.2, { themed: false });
      spawnFloatPopup(player.x, player.z, `${viaDash ? 'DASH ' : ''}GRAZE x${player.combo} +${displayPts}${trimmedDash ? ' · DASH+' : ''}`, 'graze');
      checkRollMilestone(player.combo);
      updateLiveScoresUI();
      updateDashSliderUI();
    }

    function damagePlayer(hazardObj = null, ignoreDash = false) {
      if (coopSession && !getLocalHuman()?.alive) return false;
      if ((!ignoreDash && player.dashTimer > 0) || player.invulnTimer > 0 || gameState !== 'PLAYING') return false;
      // Airborne Space-Jump cleanly clears ground beams, bullet streams, slams & zones (NO graze while jumping!)
      if (player.y >= 0.65) {
        return false;
      }
      if (coopSession && coopSession.isBrawl && brawlSession && brawlSession.reflectTimer > 0) {
        if (hazardObj) {
          if (hazardObj.hitPlayer) return false;
          hazardObj.hitPlayer = true;
        }
        brawlSession.reflectStacks = Math.min(6, (brawlSession.reflectStacks || 0) + 1);
        vfx.spawnImpactEffect('kinetic_reflector', player.x, player.z, 2.2, 0xA78BFA);
        spawnFloatPopup(player.x, player.z, `ABSORBED ×${brawlSession.reflectStacks}!`, 'graze');
        sound.playAbsorbSwallow();
        emitBrawlLoadoutHud();
        return false;
      }
      if (hazardObj) {
        if (hazardObj.hitPlayer || (!ignoreDash && hazardObj.dashGrazed)) return false;
        hazardObj.hitPlayer = true;
        hazardObj.nearMiss = false;
        hazardObj.grazed = true;
      }

      // Cancel any pending near-misses from this moment so a hit never also rewards a graze
      slams.forEach((s) => { s.nearMiss = false; });
      beams.forEach((bm) => { bm.nearMiss = false; });
      snipers.forEach((sn) => { sn.nearMiss = false; });
      projectiles.forEach((pr) => { pr.nearMiss = false; });
      zones.forEach((zn) => { zn.nearMiss = false; });

      if (tutorialSession) {
        player.invulnTimer = 0.85;
        sound.playBodyBump(false);
        spawnFloatPopup(player.x, player.z, 'TRY AGAIN!', 'bump');
        return false;
      }
      player.shields--;
      player.combo = 0;
      player.comboTimer = 0;
      player.invulnTimer = 0.95;
      shakeIntensity = 0.45;
      sound.playShieldBreak();
      spawnParticles(player.x, 0.65, player.z, 0x2DD4BF, 18);
      spawnFloatPopup(player.x, player.z, '-1 SHIELD!', 'hit');
      const vig = document.getElementById('hit-vignette');
      if (vig) {
        vig.classList.remove('flash');
        void vig.offsetWidth;
        vig.classList.add('flash');
      }
      updateShieldUI();
      updateLiveScoresUI(true);

      if (player.shields <= 0) {
        if (coopSession) {
          const lh = getLocalHuman();
          if (lh) {
            lh.alive = false;
            lh.shields = 0;
            lh.survived = elapsed;
            markContenderEliminated(lh);
          }
          playerGroup.visible = false;
          const dangerEl = document.getElementById('danger-vignette');
          if (dangerEl && !(coopSession && coopSession.overtime)) dangerEl.classList.remove('active');
          updateAliveHUD();
          emitBrawlSpectateHud();
          sendLocalCoopStateNow(true);
          if (coopSession.role === 'host') checkCoopAutoEnd();
          return true;
        }
        deathHeatmap.push({ x: player.x, z: player.z, isLocal: true });
        recordLocalDeath(player.x, player.z);
        endRun(false, false, false);
      } else if (coopSession) {
        sendLocalCoopStateNow(true);
      }
      return true;
    }

    function damageBot(bot, amount = 1, ignoreDash = false) {
      if (gameState !== 'PLAYING' || !bot.alive || bot.falling || bot.invulnTimer > 0 || (!ignoreDash && bot.dashTimer > 0)) return;
      const prof = BOT_LEVEL_PROFILES[currentBotLevel] || BOT_LEVEL_PROFILES.medium;
      bot.shields = Math.max(0, bot.shields - amount);
      bot.invulnTimer = prof.invulnDur;
      bot.hitFlash = 0.28;
      spawnParticles(bot.x, 0.65, bot.z, 0xF43F5E, 14, 5.5);
      spawnParticles(bot.x, 0.65, bot.z, bot.color, 8);
      spawnFloatPopup(bot.x, bot.z, bot.shields > 0 ? '-1 ♥' : 'KO!', 'hit');

      const pips = bot.tagEl.querySelectorAll('.bot-pip');
      pips.forEach((p, idx) => p.classList.toggle('lost', idx >= bot.shields));

      if (bot.shields <= 0) eliminateBot(bot, false);
    }

    function eliminateBot(bot, isRingOut) {
      if (!bot.alive) return;
      bot.alive = false;
      markContenderEliminated(bot);
      bot.tagEl.style.opacity = '0';
      deathHeatmap.push({ x: bot.x, z: bot.z, isLocal: true });

      if (isRingOut) {
        bot.falling = true;
        bot.vy = Math.max(2.0, bot.vy || 2.0);
        const dOut = Math.hypot(bot.x, bot.z) || 1;
        const nx = bot.x / dOut, nz = bot.z / dOut;
        const outSpd = bot.vx * nx + bot.vz * nz;
        if (outSpd < 5.0) {
          bot.vx += nx * (5.0 - outSpd);
          bot.vz += nz * (5.0 - outSpd);
        }
      } else {
        bot.falling = false;
        bot.grp.visible = false;
        spawnParticles(bot.x, 0.7, bot.z, bot.color, 18, 6.5);
      }

      if (coopSession) {
        const creditedUsername =
          isRingOut && bot.lastBumpedByUsername && (elapsed - (bot.lastBumpedByHumanAt ?? -99)) <= 3.5
            ? bot.lastBumpedByUsername
            : null;
        if (creditedUsername) {
          const attacker = coopSession.humans.find((h) => h.username === creditedUsername);
          if (attacker) {
            if (attacker.isLocal) {
              attacker.ringOuts++;
              const koPts = 100;
              const displayKoPts = Math.round(koPts * getScoreMultiplier());
              attacker.score += koPts;
              player.ringOuts = attacker.ringOuts;
              player.combo = player.comboTimer > 0 ? player.combo + 1 : 1;
              player.comboTimer = 5.5;
              player.score = attacker.score;
              document.getElementById('hud-ko').textContent = player.ringOuts;
              spawnFloatPopup(bot.x, bot.z, `+${displayKoPts} RING OUT!`, 'ringout');
              sound.playRingOut();
              if (player.combo < 5) {
                showStreakBanner('SMASH KO!', `${bot.name} RING-OUT · +${displayKoPts}`, 2);
              }
              checkRollMilestone(player.combo);
            } else {
              spawnFloatPopup(bot.x, bot.z, `${attacker.username} KO!`, 'ringout');
            }
          }
        }
      } else {
        const creditedToPlayer = (elapsed - bot.lastBumpedByPlayer) <= 3.5;
        if (isRingOut && creditedToPlayer) {
          player.ringOuts++;
          player.combo = player.comboTimer > 0 ? player.combo + 1 : 1;
          player.comboTimer = 5.5;
          const koPts = 100;
          const displayKoPts = Math.round(koPts * getScoreMultiplier());
          player.score += koPts;
          document.getElementById('hud-ko').textContent = player.ringOuts;
          const activeStampId = resolveCosmeticId('stamp');
          vfx.spawnSignatureStamp(bot.x, bot.z, activeStampId || 'stamp_coral', getStampColorHex(activeStampId));
          if (brawlSession && bountyTargetKey === `bot:${bot.name}`) {
            brawlSession.bountyKos = (brawlSession.bountyKos || 0) + 1;
            if (!brawlSession.secretTriggers.includes('bounty_hunter')) brawlSession.secretTriggers.push('bounty_hunter');
            spawnFloatPopup(bot.x, bot.z, '+BOUNTY!', 'bump');
          }
          if (brawlSession && brawlSession.lastLeapSlamAt && (elapsed - brawlSession.lastLeapSlamAt) <= 1.8 && brawlSession.lastLeapPeakY >= 5.2) {
            if (!brawlSession.secretTriggers.includes('sky_dunk')) brawlSession.secretTriggers.push('sky_dunk');
          }
          spawnFloatPopup(bot.x, bot.z, `+${displayKoPts} RING OUT!`, 'ringout');
          sound.playRingOut();
          if (player.combo < 5) {
            showStreakBanner('SMASH KO!', `${bot.name} RING-OUT · +${displayKoPts}`, 2);
          }
          checkRollMilestone(player.combo);
        }
      }
      updateAliveHUD();
      updateLiveScoresUI();
      if (coopSession && coopSession.role === 'host') {
        checkCoopAutoEnd();
      }
    }

    function updateShieldUI() {
      const maxSh = 3;
      const pips = document.querySelectorAll('#shield-pips .shield-pip');
      pips.forEach((p, i) => {
        p.style.display = i < maxSh ? '' : 'none';
        p.classList.toggle('lost', i >= player.shields);
      });
      shieldMeshes.forEach((m, i) => { m.visible = i < player.shields; });
      const dangerEl = document.getElementById('danger-vignette');
      if (dangerEl) dangerEl.classList.toggle('active', gameState === 'PLAYING' && (player.shields === 1 || Boolean(coopSession && coopSession.overtime)));
      updateAliveHUD();
    }

    // =========================================================================
    // 9. HIGH-CONTRAST HAZARD SPAWNERS (Crimson/Magenta + White-Hot Cores)
    // =========================================================================
    const SLAM_UNIT_OUTER_GEO = new THREE.RingGeometry(0.88, 1.0, 28);
    const SLAM_UNIT_FILL_GEO = new THREE.CircleGeometry(1.0, 28);
    const BEAM_OUTER_GEO = new THREE.BoxGeometry(0.22, 0.24, 13.6);
    const BEAM_CORE_GEO = new THREE.BoxGeometry(0.08, 0.34, 13.6);
    const SNIPER_GEO = new THREE.BoxGeometry(0.11, 0.16, 13.8);
    const BURST_GEO = new THREE.OctahedronGeometry(0.28, 0);
    const BURST_MAT = new THREE.MeshStandardMaterial({ color: 0xE11D48, emissive: 0xF43F5E, emissiveIntensity: 0.65, flatShading: true });
    // Theme-specific "spew" projectiles
    // Procedural 16x16 pixel-art CanvasTextures (NearestFilter) for crisp voxel attacks
    function mkPixTex(size, drawFn) {
      const cv = document.createElement('canvas');
      cv.width = size; cv.height = size;
      const cx = cv.getContext('2d');
      cx.imageSmoothingEnabled = false;
      drawFn(cx, size);
      const tex = new THREE.CanvasTexture(cv);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      return tex;
    }
    const PTEX = {
      leaf: mkPixTex(16, (c) => {
        c.fillStyle = '#16A34A'; c.fillRect(0, 0, 16, 16);
        c.fillStyle = '#4ADE80'; c.fillRect(2, 2, 12, 12);
        c.fillStyle = '#BBF7D0'; c.fillRect(7, 1, 2, 14);
        c.fillRect(4, 4, 3, 2); c.fillRect(9, 7, 3, 2); c.fillRect(4, 10, 3, 2);
      }),
      bone: mkPixTex(16, (c) => {
        c.fillStyle = '#F5F0E1'; c.fillRect(0, 0, 16, 16);
        c.fillStyle = '#D6CEB8'; c.fillRect(0, 11, 16, 5);
        c.fillStyle = '#FFFFFF'; c.fillRect(2, 2, 12, 3);
      }),
      paper: mkPixTex(16, (c) => {
        c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, 16, 16);
        c.fillStyle = '#CBD5E1'; c.fillRect(0, 0, 16, 1); c.fillRect(0, 15, 16, 1);
        c.fillStyle = '#0284C7'; c.fillRect(2, 3, 10, 2);
        c.fillStyle = '#334155'; c.fillRect(2, 7, 12, 1); c.fillRect(2, 10, 9, 1); c.fillRect(2, 13, 11, 1);
      }),
      ink: mkPixTex(16, (c) => {
        c.fillStyle = '#0B0F19'; c.fillRect(0, 0, 16, 16);
        c.fillStyle = '#1E293B'; c.fillRect(2, 2, 5, 5);
        c.fillStyle = '#38BDF8'; c.fillRect(3, 3, 2, 2);
        c.fillStyle = '#EC4899'; c.fillRect(10, 10, 2, 2);
      }),
      bill: mkPixTex(16, (c) => {
        c.fillStyle = '#15803D'; c.fillRect(0, 0, 16, 16);
        c.fillStyle = '#4ADE80'; c.fillRect(2, 2, 12, 12);
        c.fillStyle = '#DCFCE7'; c.fillRect(5, 4, 6, 8);
        c.fillStyle = '#166534'; c.fillRect(7, 5, 2, 6); c.fillRect(6, 6, 4, 1); c.fillRect(6, 9, 4, 1);
      }),
      coin: mkPixTex(16, (c) => {
        c.fillStyle = '#D97706'; c.fillRect(0, 0, 16, 16);
        c.fillStyle = '#FACC15'; c.fillRect(2, 2, 12, 12);
        c.fillStyle = '#FEF08A'; c.fillRect(3, 3, 4, 4);
        c.fillStyle = '#B45309'; c.fillRect(7, 4, 2, 8);
      })
    };

    const PM = (c, e, ei, map) => new THREE.MeshStandardMaterial({ color: c, emissive: e, emissiveIntensity: ei, flatShading: true, roughness: 0.65, map: map || null });
    const BM = {
      bone:  PM(0xFFFBEB, 0xF59E0B, 0.45, PTEX.bone),
      fire:  PM(0xFF6A1A, 0xFF4400, 1.25),
      fire2: PM(0xFFE066, 0xFFD84A, 1.55),
      fire3: PM(0xDC2626, 0xB91C1C, 0.95),
      fireW: PM(0xFFFBEB, 0xFDE047, 1.65),
      leaf:  PM(0xFFFFFF, 0x15803D, 0.35, PTEX.leaf),
      leaf2: PM(0xD9F99D, 0x4D7C0F, 0.4, PTEX.leaf),
      techHull: new THREE.MeshStandardMaterial({ color: 0x333C56, roughness: 0.34, metalness: 0.65, flatShading: true }),
      techTrim: new THREE.MeshStandardMaterial({ color: 0x1A2033, roughness: 0.42, metalness: 0.72, flatShading: true }),
      techNoseC: new THREE.MeshStandardMaterial({ color: 0x5EEAD4, emissive: 0x06B6D4, emissiveIntensity: 0.85, roughness: 0.25, metalness: 0.5, flatShading: true }),
      techNoseO: new THREE.MeshStandardMaterial({ color: 0xFB923C, emissive: 0xEA580C, emissiveIntensity: 0.85, roughness: 0.25, metalness: 0.5, flatShading: true }),
      techBandC: new THREE.MeshBasicMaterial({ color: 0x67E8F9, toneMapped: false }),
      techBandO: new THREE.MeshBasicMaterial({ color: 0xFF7849, toneMapped: false }),
      techPlumeC: new THREE.MeshBasicMaterial({ color: 0xA5F3FC, toneMapped: false, transparent: true, opacity: 0.92 }),
      techPlumeO: new THREE.MeshBasicMaterial({ color: 0xFDBA74, toneMapped: false, transparent: true, opacity: 0.92 }),
      techCoreW: new THREE.MeshBasicMaterial({ color: 0xFFFFFF, toneMapped: false }),
      paper: PM(0xF8FAFC, 0x0284C7, 0.42, PTEX.paper),
      err:   PM(0xFF2D55, 0xFF2D55, 0.85),
      ink:   new THREE.MeshStandardMaterial({ color: 0xFFFFFF, emissive: 0x38BDF8, emissiveIntensity: 0.45, roughness: 0.2, metalness: 0.3, flatShading: true, map: PTEX.ink }),
      inkC:  PM(0x06B6D4, 0x06B6D4, 0.8),
      inkM:  PM(0xEC4899, 0xEC4899, 0.8),
      coin:  new THREE.MeshStandardMaterial({ color: 0xFFFFFF, emissive: 0xD97706, emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.65, flatShading: true, map: PTEX.coin }),
      coin2: new THREE.MeshStandardMaterial({ color: 0xFEF08A, emissive: 0xF59E0B, emissiveIntensity: 0.75, roughness: 0.2, metalness: 0.7, flatShading: true }),
      bill:  PM(0xFFFFFF, 0x16A34A, 0.4, PTEX.bill)
    };
    const BG = {
      boneShaft: new THREE.BoxGeometry(0.56, 0.14, 0.14),
      boneKnob:  new THREE.BoxGeometry(0.16, 0.16, 0.16),
      fireOuter: new THREE.BoxGeometry(0.42, 0.36, 0.56),
      fireInner: new THREE.BoxGeometry(0.28, 0.24, 0.38),
      fireCore:  new THREE.BoxGeometry(0.16, 0.14, 0.24),
      fireWake1: new THREE.BoxGeometry(0.32, 0.26, 0.34),
      fireWake2: new THREE.BoxGeometry(0.20, 0.16, 0.30),
      fireWake3: new THREE.BoxGeometry(0.11, 0.09, 0.22),
      leafBlade: new THREE.BoxGeometry(0.24, 0.05, 0.62),
      leafSmall: new THREE.BoxGeometry(0.18, 0.05, 0.44),
      paper:     new THREE.BoxGeometry(0.56, 0.04, 0.72),
      paperErr:  new THREE.BoxGeometry(0.28, 0.05, 0.14),
      inkCore:   new THREE.BoxGeometry(0.42, 0.32, 0.42),
      inkDrop:   new THREE.BoxGeometry(0.16, 0.14, 0.16),
      coinDisc:  new THREE.CylinderGeometry(0.32, 0.32, 0.09, 12),
      coinRim:   new THREE.CylinderGeometry(0.22, 0.22, 0.11, 12),
      bill:      new THREE.BoxGeometry(0.72, 0.05, 0.38),
      mslBody:   new THREE.BoxGeometry(0.32, 0.14, 0.72),
      mslSpine:  new THREE.BoxGeometry(0.14, 0.10, 0.64),
      mslNose:   new THREE.ConeGeometry(0.14, 0.34, 4),
      mslWing:   new THREE.BoxGeometry(0.46, 0.045, 0.32),
      mslTrim:   new THREE.BoxGeometry(0.48, 0.055, 0.075),
      mslFin:    new THREE.BoxGeometry(0.05, 0.20, 0.26),
      mslFlame:  new THREE.ConeGeometry(0.145, 0.56, 6),
      mslSmoke:  new THREE.BoxGeometry(0.11, 0.11, 0.11),
      mslSpark:  new THREE.BoxGeometry(0.09, 0.09, 0.09),
      arcCore:   new THREE.BoxGeometry(0.14, 0.14, 1.0),
      arcHot:    new THREE.BoxGeometry(0.06, 0.06, 1.0),
      arcSeg:    new THREE.BoxGeometry(0.055, 0.055, 1.0),
      arcRing:   new THREE.TorusGeometry(0.46, 0.045, 6, 8)
    };

    const SLAM_THEME_COLORS = {
      forest: { outer: 0xF43F5E, fill: 0xFB7185 },
      sunset: { outer: 0xFEF08A, fill: 0xE11D48 },
      office: { outer: 0xE11D48, fill: 0x06B6D4 },
      city:   { outer: 0xEF4444, fill: 0xFACC15 },
      slate:  { outer: 0x22D3EE, fill: 0xE86335 }
    };

    let burstN = 0;
    function makeBurstMesh() {
      burstN++;
      const g = new THREE.Group(), n = burstN, k = currentThemeKey;
      if (k === 'forest') {
        // Pixelated Voxel 3D Bones
        g.add(new THREE.Mesh(BG.boneShaft, BM.bone));
        [[-0.27, -0.07], [-0.27, 0.07], [0.27, -0.07], [0.27, 0.07]].forEach(([x, z]) => {
          const kb = new THREE.Mesh(BG.boneKnob, BM.bone);
          kb.position.set(x, 0, z);
          g.add(kb);
        });
        g.rotation.set(n * 0.5, n * 0.9, n * 1.1);
      } else if (k === 'sunset') {
        // Dragon: Blazing pixelated flame-comet fireballs (oriented along flight path)
        const head = new THREE.Mesh(BG.fireOuter, BM.fire);
        head.position.z = 0.06;
        const mid = new THREE.Mesh(BG.fireInner, BM.fire2);
        mid.position.z = 0.10;
        const core = new THREE.Mesh(BG.fireCore, BM.fireW);
        core.position.z = 0.16;
        const wake1 = new THREE.Mesh(BG.fireWake1, BM.fire2);
        wake1.position.set(0, 0.02, -0.22);
        const wake2 = new THREE.Mesh(BG.fireWake2, BM.fire);
        wake2.position.set(0.03, -0.02, -0.44);
        const wake3 = new THREE.Mesh(BG.fireWake3, BM.fire3);
        wake3.position.set(-0.02, 0.01, -0.62);
        g.add(head, mid, core, wake1, wake2, wake3);
      } else if (k === 'office') {
        // Printer Bomb Shells: Pixelated Voxel Ink Blobs
        g.add(new THREE.Mesh(BG.inkCore, BM.ink));
        const accentMat = n % 2 === 0 ? BM.inkC : BM.inkM;
        [[-0.22, 0.14], [0.22, -0.14], [0.06, 0.24]].forEach(([dx, dz]) => {
          const drop = new THREE.Mesh(BG.inkDrop, accentMat);
          drop.position.set(dx, 0.03, dz);
          g.add(drop);
        });
      } else if (k === 'city') {
        // Businessman Bomb Shells: Pixelated 3D Gold Coins
        const c = new THREE.Mesh(BG.coinDisc, BM.coin);
        c.rotation.x = Math.PI / 2;
        const inner = new THREE.Mesh(BG.coinRim, BM.coin2);
        inner.rotation.x = Math.PI / 2;
        g.add(c, inner);
        g.rotation.z = n * 0.4;
      } else if (k === 'slate') {
        // Slate: High-tech Techno Missile (primary cyan/orange warhead)
        return makeTechnoMissileMesh('primary');
      } else {
        return new THREE.Mesh(BURST_GEO, BURST_MAT);
      }
      g.scale.setScalar(1.26);
      return g;
    }

    // Option C: Wide Angular Stealth Wedge Missile (unmistakable delta silhouette in TOP & 3RD!)
    function makeTechnoMissileMesh(variant) {
      const isSec = variant === 'secondary';
      const g = new THREE.Group();
      const noseMat = isSec ? BM.techNoseC : BM.techNoseO;
      const trimMat = isSec ? BM.techBandO : BM.techBandC;
      const flareMat = isSec ? BM.techBandC : BM.techBandO;

      // Wide flat-winged dark-slate stealth delta body (+Z nose-first)
      const body = new THREE.Mesh(BG.mslBody, BM.techHull);
      body.position.set(0, 0, -0.02);
      g.add(body);

      const spine = new THREE.Mesh(BG.mslSpine, BM.techTrim);
      spine.position.set(0, 0.09, -0.05);
      g.add(spine);

      // Sharp angular burnt-orange (primary) or cyan (secondary) nose tip
      const nose = new THREE.Mesh(BG.mslNose, noseMat);
      nose.rotation.x = Math.PI / 2;
      nose.rotation.z = Math.PI / 4;
      nose.position.set(0, 0, 0.48);
      g.add(nose);

      // Wide swept left & right delta wings + glowing leading-edge trim bars
      [-1, 1].forEach((side) => {
        const wing = new THREE.Group();
        wing.position.set(side * 0.28, -0.01, -0.10);
        wing.rotation.y = side * -0.46;
        const wBody = new THREE.Mesh(BG.mslWing, BM.techHull);
        wing.add(wBody);
        const wTrim = new THREE.Mesh(BG.mslTrim, trimMat);
        wTrim.position.set(0, 0.02, 0.145);
        wing.add(wTrim);
        g.add(wing);

        // Twin swept dorsal tail fins
        const fin = new THREE.Mesh(BG.mslFin, BM.techTrim);
        fin.position.set(side * 0.13, 0.14, -0.28);
        fin.rotation.z = side * -0.28;
        fin.rotation.x = -0.25;
        g.add(fin);
      });

      // Rear animated thruster plasma jet + white-hot core + streaming voxel exhaust cubes
      const flame = new THREE.Mesh(BG.mslFlame, flareMat);
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(0, 0, -0.66);
      g.add(flame);

      const core = new THREE.Mesh(BG.mslSpark, BM.techCoreW);
      core.scale.set(1.15, 0.85, 1.65);
      core.position.set(0, 0, -0.44);
      g.add(core);

      const wakeSpecs = [
        [0.0,   0.01, flareMat,    1.10, 0.00],
        [-0.09, 0.05, trimMat,     0.92, 0.14],
        [0.10, -0.03, BM.techTrim, 1.05, 0.28],
        [-0.05, 0.07, flareMat,    0.88, 0.42],
        [0.06,  0.03, BM.techTrim, 0.98, 0.56],
        [-0.08,-0.04, trimMat,     0.80, 0.70],
        [0.02,  0.06, BM.techTrim, 0.90, 0.84],
      ];
      const wakeCubes = wakeSpecs.map(([wx, wy, mat, sc, phase]) => {
        const cb = new THREE.Mesh(BG.mslSmoke, mat);
        cb.position.set(wx, wy, -0.46 - phase * 1.1);
        cb.scale.setScalar(sc);
        cb.rotation.set(0.2, 0.4, 0.1);
        g.add(cb);
        return { m: cb, baseX: wx, baseY: wy, baseScale: sc, phase };
      });

      g.userData = { flame, core, wakeCubes, seed: Math.random() * 10 };
      animateSlateMissile(g, 0, g.userData.seed);
      g.scale.setScalar(isSec ? 1.14 : 1.32);
      return g;
    }

    function animateSlateMissile(mesh, t, seed = 0) {
      const ud = mesh && mesh.userData;
      if (!ud || !ud.wakeCubes) return;
      const flick = Math.sin(t * 48 + seed);
      const flick2 = Math.cos(t * 56 + seed * 1.7);
      if (ud.flame) {
        ud.flame.scale.set(0.86 + flick * 0.18, 1.0 + flick2 * 0.55, 0.86 + flick * 0.18);
        ud.flame.position.z = -0.64 - (0.08 + flick2 * 0.08);
      }
      if (ud.core) {
        ud.core.scale.set(1.0 + flick * 0.16, 0.85 + flick2 * 0.12, 1.45 + Math.sin(t * 62 + seed) * 0.48);
      }
      ud.wakeCubes.forEach((wc) => {
        const p = (t * 4.8 + wc.phase) % 1;
        wc.m.position.set(
          wc.baseX + Math.sin(t * 15 + wc.phase * 11) * 0.10 * p,
          wc.baseY + Math.cos(t * 12 + wc.phase * 9) * 0.07 * p,
          -0.46 - p * 1.25
        );
        wc.m.scale.setScalar(Math.max(0.18, (1 - p * 0.78) * wc.baseScale));
        wc.m.rotation.set(t * 5.5 + wc.phase * 6, t * 4.2 + wc.phase * 4, t * 3.1);
      });
    }

    const SLATE_DAIS_RIM_R = 2.68;
    const POD_BASE_GEO = new THREE.BoxGeometry(0.76, 0.24, 0.72);
    const POD_BODY_GEO = new THREE.BoxGeometry(0.68, 0.56, 0.80);
    const POD_BARREL_GEO = new THREE.BoxGeometry(0.32, 0.26, 0.62);
    const POD_CORE_GEO = new THREE.BoxGeometry(0.14, 0.26, 0.26);
    const POD_SLIT_GEO = new THREE.BoxGeometry(0.18, 0.08, 0.14);
    const POD_HULL_MAT = new THREE.MeshStandardMaterial({ color: 0x333D54, roughness: 0.48, metalness: 0.38, flatShading: true });
    const POD_DARK_MAT = new THREE.MeshStandardMaterial({ color: 0x181E2E, roughness: 0.55, metalness: 0.45, flatShading: true });
    function makeSlateTurretPod(variant) {
      const isOrg = variant === 'orange';
      const glowMat = isOrg ? BM.techBandO : BM.techBandC;
      const g = new THREE.Group();
      const base = new THREE.Mesh(POD_BASE_GEO, POD_DARK_MAT);
      base.position.set(0, -0.34, -0.06);
      g.add(base);
      const body = new THREE.Mesh(POD_BODY_GEO, POD_HULL_MAT);
      body.position.set(0, 0.02, -0.06);
      g.add(body);
      // Glowing side core squares (exact Option 2 turret silhouette!)
      [-0.36, 0.36].forEach((sx) => {
        const sq = new THREE.Mesh(POD_CORE_GEO, glowMat);
        sq.position.set(sx, 0.04, -0.04);
        g.add(sq);
      });
      // Top armor crest + recessed front rail barrel pointing along +Z
      const barrel = new THREE.Mesh(POD_BARREL_GEO, POD_DARK_MAT);
      barrel.position.set(0, 0.04, 0.52);
      g.add(barrel);
      const slit = new THREE.Mesh(POD_SLIT_GEO, glowMat);
      slit.position.set(0, 0.04, 0.80);
      g.add(slit);
      const hot = new THREE.Mesh(POD_SLIT_GEO, BM.techCoreW);
      hot.scale.set(0.6, 0.6, 0.6);
      hot.position.set(0, 0.04, 0.83);
      g.add(hot);
      g.userData = { glow: slit, variant };
      return g;
    }

    function positionBeamMesh(bm, effLen, active) {
      if (currentThemeKey === 'slate') {
        bossGroup.rotation.y = 0;
        const rStart = SLATE_DAIS_RIM_R + 0.52;
        if (bm.pod) {
          bm.pod.visible = true;
          bm.pod.position.set(Math.cos(bm.angle) * SLATE_DAIS_RIM_R, 0.54, Math.sin(bm.angle) * SLATE_DAIS_RIM_R);
          bm.pod.rotation.set(0, Math.atan2(Math.cos(bm.angle), Math.sin(bm.angle)), 0);
          const ps = active ? 1.06 + Math.sin(bm.age * 20) * 0.04 : 0.96;
          bm.pod.scale.setScalar(ps);
        }
        const segDist = Math.max(0.8, effLen - rStart);
        const midR = rStart + segDist * 0.5;
        bm.mesh.scale.set(active ? 1.48 : 0.45, active ? 1.48 : 0.45, segDist / bm.len);
        bm.mesh.position.set(Math.cos(bm.angle) * midR, 0.58, Math.sin(bm.angle) * midR);
        bm.mesh.rotation.set(0, -bm.angle + Math.PI / 2, 0);
        return;
      }
      if (bm.pod) bm.pod.visible = false;
      bm.mesh.scale.set(active ? 1.55 : 0.5, 1, effLen / bm.len);
      bm.mesh.position.set(Math.cos(bm.angle) * (effLen / 2), 0.58, Math.sin(bm.angle) * (effLen / 2));
      bm.mesh.rotation.set(0, -bm.angle + Math.PI / 2, 0);
    }

    function makeSlateArrowMesh(isDown) {
      // High-velocity interceptor dart missile variant (nose always forward)
      return makeTechnoMissileMesh(isDown ? 'secondary' : 'primary');
    }

    const PAPER_BACK_GEO = new THREE.BoxGeometry(0.66, 0.03, 0.82);
    const PAPER_BACK_MAT = new THREE.MeshBasicMaterial({ color: 0x0F172A });
    function makePaperSheetMesh() {
      const g = new THREE.Group();
      const back = new THREE.Mesh(PAPER_BACK_GEO, PAPER_BACK_MAT);
      back.position.y = -0.02;
      g.add(back);
      g.add(new THREE.Mesh(BG.paper, BM.paper));
      const err = new THREE.Mesh(BG.paperErr, BM.err);
      err.scale.set(1.4, 1.2, 1.3);
      err.position.set(0, 0.04, 0);
      g.add(err);
      g.scale.setScalar(1.28);
      return g;
    }

    const STOMP_SPOKE_GEO = new THREE.BoxGeometry(0.14, 0.08, 1.1);
    function spawnSlam(x, z, radius, telegraphDur) {
      const grp = new THREE.Group();
      grp.position.set(x, 0.08, z);
      const sc = SLAM_THEME_COLORS[currentThemeKey] || { outer: 0xE11D48, fill: 0xF43F5E };

      // Dark backing ring so slams pop cleanly on light & colored arenas alike
      const backMat = new THREE.MeshBasicMaterial({ color: 0x090D16, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
      const backRing = new THREE.Mesh(SLAM_UNIT_OUTER_GEO, backMat);
      backRing.rotation.x = -Math.PI / 2;
      backRing.scale.set(radius * 1.04, radius * 1.04, 1);
      grp.add(backRing);

      const outerMat = new THREE.MeshBasicMaterial({ color: sc.outer, transparent: true, opacity: 0.98, side: THREE.DoubleSide });
      const outer = new THREE.Mesh(SLAM_UNIT_OUTER_GEO, outerMat);
      outer.rotation.x = -Math.PI / 2;
      outer.scale.set(radius, radius, 1);
      outer.position.y = 0.01;
      grp.add(outer);

      if (radius >= 2.4) {
        const outer2 = new THREE.Mesh(SLAM_UNIT_OUTER_GEO, outerMat);
        outer2.rotation.x = -Math.PI / 2;
        outer2.scale.set(radius * 0.72, radius * 0.72, 1);
        outer2.position.y = 0.01;
        grp.add(outer2);
        // Forest Dino Stomp: show 4 diagonal outward scatter spikes so player sees bone directions before detonation
        if (currentThemeKey === 'forest') {
          [0.78, 2.35, 3.92, 5.49].forEach((ang) => {
            const sp = new THREE.Mesh(STOMP_SPOKE_GEO, outerMat);
            sp.position.set(Math.cos(ang) * (radius * 0.85), 0.04, Math.sin(ang) * (radius * 0.85));
            sp.rotation.y = -ang + Math.PI / 2;
            grp.add(sp);
          });
        }
      }

      const fillMat = new THREE.MeshBasicMaterial({ color: sc.fill, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
      const fill = new THREE.Mesh(SLAM_UNIT_FILL_GEO, fillMat);
      fill.rotation.x = -Math.PI / 2;
      fill.scale.set(0.01, 0.01, 1);
      grp.add(fill);

      const lockMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
      const lockRing = new THREE.Mesh(SLAM_UNIT_OUTER_GEO, lockMat);
      lockRing.rotation.x = -Math.PI / 2;
      lockRing.scale.set(radius * 1.42, radius * 1.42, 1);
      lockRing.position.y = 0.02;
      grp.add(lockRing);

      hazardGroup.add(grp);
      slams.push({ id: nextHazardId++, x, z, radius, age: 0, telegraphDur, activeDur: 0.2, impacted: false, grp, fill, fillMat, outerMat, backMat, lockRing, lockMat, grazed: false, hitPlayer: false, nearMiss: false });
    }

    // Primary beam stream (forest grass, sunset fire, office paper, city bills, slate Option C arc-pulse rail!)
    function buildBeamStream(len, variant = 'cyan') {
      const g = new THREE.Group(), k = currentThemeKey;
      g.userData.items = []; g.userData.len = len;
      if (k === 'sunset') return g;
      if (k === 'slate') {
        // Dual-color Option 2 rail-emitter arc-pulse beams (Beam 1 = Cyan, Beam 2 = Burnt-Orange)
        const isOrg = variant === 'orange';
        const priMat = isOrg ? BM.techBandO : BM.techBandC;
        const secMat = isOrg ? BM.techBandC : BM.techBandO;
        const core = new THREE.Mesh(BG.arcCore, priMat);
        core.scale.z = len;
        const hot = new THREE.Mesh(BG.arcHot, BM.techCoreW);
        hot.scale.z = len;
        g.add(core, hot);
        const nRings = Math.max(4, Math.floor(len / 2.2));
        g.userData.rings = [];
        for (let ri = 0; ri < nRings; ri++) {
          const rg = new THREE.Mesh(BG.arcRing, priMat);
          rg.rotation.z = Math.PI / 8;
          g.add(rg);
          g.userData.rings.push(rg);
        }
        const nArcs = Math.max(8, Math.floor(len / 1.15));
        g.userData.arcs = [];
        for (let ai = 0; ai < nArcs; ai++) {
          const seg = new THREE.Mesh(BG.arcSeg, ai % 3 === 0 ? secMat : priMat);
          seg.scale.z = 1.15;
          seg.position.z = -len / 2 + (ai + 0.5) * (len / nArcs);
          g.add(seg);
          g.userData.arcs.push(seg);
        }
        const tip = new THREE.Group();
        tip.position.z = len / 2 - 0.25;
        for (let si = 0; si < 4; si++) {
          const sp = new THREE.Mesh(BG.mslSpark, si % 2 === 0 ? priMat : BM.techCoreW);
          sp.position.set(Math.cos(si * 1.57) * 0.28, Math.sin(si * 1.57) * 0.22, 0);
          tip.add(sp);
        }
        g.add(tip);
        g.userData.tip = tip;
        g.userData.items = g.userData.rings;
        return g;
      }
      const N = Math.ceil(len / 0.85);
      for (let i = 0; i < N; i++) {
        const it = new THREE.Group(), alt = i % 2;
        if (k === 'forest') {
          // T-Rex Primary: Pixelated Grass & Leaf Blades
          const b1 = new THREE.Mesh(BG.leafBlade, alt ? BM.leaf : BM.leaf2);
          b1.rotation.set(0.2, 0.4, 0.25);
          const b2 = new THREE.Mesh(BG.leafSmall, alt ? BM.leaf2 : BM.leaf);
          b2.rotation.set(-0.2, -0.5, -0.3);
          b2.position.set(0.14, 0.05, 0);
          it.add(b1, b2);
        } else if (k === 'office') {
          // Printer Primary: Pixelated Flying Paper Sheets
          it.add(new THREE.Mesh(BG.paper, BM.paper));
          if (i % 3 === 0) {
            const err = new THREE.Mesh(BG.paperErr, BM.err);
            err.position.set(0, 0.03, 0);
            it.add(err);
          }
        } else if (k === 'city') {
          // Businessman Primary: Pixelated Dollar Bills
          it.add(new THREE.Mesh(BG.bill, BM.bill));
        } else {
          it.add(new THREE.Mesh(BG.fireOuter, BM.fire));
        }
        g.add(it); g.userData.items.push(it);
      }
      return g;
    }
    function updateBeamStream(g, time) {
      const items = g.userData.items, len = g.userData.len, k = currentThemeKey;
      if (k === 'sunset' || !items.length) return;
      if (k === 'slate' && g.userData.rings) {
        const rings = g.userData.rings;
        const step = len / rings.length;
        rings.forEach((rg, i) => {
          const u = ((i * step + time * 9.5) % len) / len;
          rg.position.z = -len / 2 + u * len;
          const ps = 0.88 + Math.sin(time * 16 + i * 1.3) * 0.16;
          rg.scale.set(ps, ps, 1);
          rg.rotation.z = time * 4.5 + i * 0.9;
        });
        if (g.userData.arcs) {
          g.userData.arcs.forEach((seg, i) => {
            const jit = Math.sin(time * 38 + i * 3.7);
            const jit2 = Math.cos(time * 43 + i * 2.1);
            seg.position.x = jit * 0.34;
            seg.position.y = jit2 * 0.24;
            seg.rotation.y = jit * 0.36;
            seg.rotation.x = jit2 * 0.26;
          });
        }
        if (g.userData.tip) {
          g.userData.tip.rotation.z = time * 14;
          const ts = 0.9 + Math.sin(time * 28) * 0.25;
          g.userData.tip.scale.setScalar(ts);
        }
        return;
      }
      items.forEach((it, i) => {
        const u = ((i * 0.85 + time * 7.0) % len) / len;
        it.position.z = -len / 2 + u * len;
        it.scale.setScalar(0.85);
        if (k === 'forest' || k === 'office' || k === 'city') {
          it.rotation.z = time * 4.0 + i * 0.8;
        }
      });
    }

    // Secondary animation stream for the yellow random sniper beam (forest = bones, sunset = fireballs, city = gold coins, office = ink blobs, slate = arrows)
    function buildSecondaryBeamStream(len) {
      const g = new THREE.Group(), k = currentThemeKey, N = Math.ceil(len / 1.05);
      g.userData.items = []; g.userData.len = len;
      for (let i = 0; i < N; i++) {
        const it = new THREE.Group();
        if (k === 'forest') {
          // Secondary: Pixelated 3D Bones instead of grass
          it.add(new THREE.Mesh(BG.boneShaft, BM.bone));
          [[-0.27, -0.07], [-0.27, 0.07], [0.27, -0.07], [0.27, 0.07]].forEach(([x, z]) => {
            const kb = new THREE.Mesh(BG.boneKnob, BM.bone);
            kb.position.set(x, 0, z);
            it.add(kb);
          });
        } else if (k === 'sunset') {
          // Secondary: Blazing 3D Fireballs instead of fire stream
          const head = new THREE.Mesh(BG.fireOuter, BM.fire); head.position.z = 0.06;
          const mid = new THREE.Mesh(BG.fireInner, BM.fire2); mid.position.z = 0.10;
          const core = new THREE.Mesh(BG.fireCore, BM.fireW); core.position.z = 0.16;
          const wake1 = new THREE.Mesh(BG.fireWake1, BM.fire2); wake1.position.set(0, 0.02, -0.22);
          const wake2 = new THREE.Mesh(BG.fireWake2, BM.fire); wake2.position.set(0.03, -0.02, -0.44);
          it.add(head, mid, core, wake1, wake2);
        } else if (k === 'city') {
          // Secondary: Spinning Gold Coins instead of bills
          const c = new THREE.Mesh(BG.coinDisc, BM.coin); c.rotation.x = Math.PI / 2;
          const r = new THREE.Mesh(BG.coinRim, BM.coin2); r.rotation.x = Math.PI / 2;
          it.add(c, r);
        } else if (k === 'office') {
          // Secondary: Printer Ink Blobs instead of paper sheets
          it.add(new THREE.Mesh(BG.inkCore, BM.ink));
          const acc = i % 2 === 0 ? BM.inkC : BM.inkM;
          [[-0.22, 0.14], [0.22, -0.14], [0.06, 0.24]].forEach(([dx, dz]) => {
            const drop = new THREE.Mesh(BG.inkDrop, acc);
            drop.position.set(dx, 0.03, dz);
            it.add(drop);
          });
        } else if (k === 'slate') {
          // Secondary: Option C high-velocity interceptor pulse ring + arc dart
          const rg = new THREE.Mesh(BG.arcRing, i % 2 === 0 ? BM.techBandO : BM.techBandC);
          rg.scale.setScalar(0.72);
          it.add(rg);
          const dart = new THREE.Mesh(BG.mslNose, i % 2 === 0 ? BM.techBandC : BM.techBandO);
          dart.rotation.x = Math.PI / 2;
          dart.scale.set(0.75, 1.5, 0.75);
          it.add(dart);
        } else {
          it.add(new THREE.Mesh(BG.fireOuter, BM.fire));
        }
        g.add(it); g.userData.items.push(it);
      }
      return g;
    }

    function updateSecondaryBeamStream(g, time) {
      const items = g.userData.items, len = g.userData.len, k = currentThemeKey;
      if (!items || !items.length) return;
      items.forEach((it, i) => {
        const u = ((i * 1.05 + time * 11.0) % len) / len;
        it.position.z = -len / 2 + u * len;
        it.scale.setScalar(k === 'sunset' ? 1.38 : 1.28);
        if (k === 'forest' || k === 'city' || k === 'office') {
          it.rotation.z = time * 6.5 + i * 0.9;
          it.rotation.y = time * 4.0 + i * 0.5;
        } else if (k === 'sunset') {
          it.rotation.z = time * 10 + i * 1.1;
        } else if (k === 'slate') {
          it.rotation.z = time * 9.0 + i * 0.9;
        }
      });
    }

    function spawnBeam(startAngle, baseSpeed) {
      const len = Math.max(13.6, (ringObjs[3] ? ringObjs[3].outer : 13.4) + 0.2);
      const slateVariant = (beams.length % 2 === 0) ? 'cyan' : 'orange';
      const grp = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: currentThemeKey === 'slate' ? (slateVariant === 'orange' ? 0xF97316 : 0x22D3EE) : 0xE11D48, transparent: true, opacity: 0.35 });
      const outerMesh = new THREE.Mesh(BEAM_OUTER_GEO, mat);
      outerMesh.scale.z = len / 13.6;
      const coreMesh = buildBeamStream(len, slateVariant);
      grp.add(outerMesh, coreMesh);
      grp.position.y = 0.58;
      hazardGroup.add(grp);
      let pod = null;
      if (currentThemeKey === 'slate') {
        pod = makeSlateTurretPod(slateVariant);
        pod.position.set(Math.cos(startAngle) * SLATE_DAIS_RIM_R, 0.54, Math.sin(startAngle) * SLATE_DAIS_RIM_R);
        pod.rotation.set(0, Math.atan2(Math.cos(startAngle), Math.sin(startAngle)), 0);
        hazardGroup.add(pod);
      }
      beams.push({ id: nextHazardId++, angle: startAngle, baseSpeed, len, age: 0, warmup: 1.0, mesh: grp, mat, coreMesh, outer: outerMesh, pod, slateVariant, grazed: false, hitPlayer: false, nearMiss: false, grazeReset: 0 });
    }

    function spawnSniper(tx, tz, telegraphDur, angleOffset = 0) {
      const ang = Math.atan2(tz, tx) + angleOffset;
      const len = Math.max(13.8, (ringObjs[3] ? ringObjs[3].outer : 13.4) + 0.4);
      const mat = new THREE.MeshBasicMaterial({ color: 0xFACC15, transparent: true, opacity: 0.65 });
      const mesh = new THREE.Mesh(SNIPER_GEO, mat);
      const snStart = currentThemeKey === 'slate' ? SLATE_DAIS_RIM_R : 0;
      const snDist = Math.max(1.0, len - snStart);
      const snMid = snStart + snDist * 0.5;
      mesh.scale.z = snDist / 13.8;
      mesh.position.set(Math.cos(ang) * snMid, 0.56, Math.sin(ang) * snMid);
      mesh.rotation.y = -ang + Math.PI / 2;
      hazardGroup.add(mesh);
      snipers.push({ id: nextHazardId++, ang, len, age: 0, telegraph: telegraphDur, activeDur: 0.42, mesh, mat, fired: false, grazed: false, hitPlayer: false, nearMiss: false });
    }

    function spawnBurst(count, speed, offset) {
      bossSpew = 1;
      burstShotIndex++;
      sound.playBossBurst();
      spawnShockwave(0, 0, THEMES[currentThemeKey]?.accentColor || 0xF97316, 2.8);
      vfx.spawnSparks(0, 1.0, 0, 0xFDE047, 8, 3.2, 5.2, { themed: false });
      const symCount = count % 2 === 1 ? count + 1 : count;
      for (let i = 0; i < symCount; i++) {
        const a = offset + (i / symCount) * Math.PI * 2;
        const isDown = currentThemeKey === 'slate' && (i % 2 === 1);
        const orbSpd = speed;
        fxBurstPuff(a, orbSpd);
        const m = currentThemeKey === 'slate' ? makeSlateArrowMesh(isDown) : makeBurstMesh();
        if (currentThemeKey === 'slate') m.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
        m.position.set(Math.cos(a) * 1.1, 0.6, Math.sin(a) * 1.1);
        if (currentThemeKey === 'sunset') m.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
        hazardGroup.add(m);
        projectiles.push({
          id: nextHazardId++,
          x: m.position.x, z: m.position.z,
          vx: Math.cos(a) * orbSpd, vz: Math.sin(a) * orbSpd,
          hitR: 0.44,
          kind: currentThemeKey === 'slate' ? 'arrow' : 'orb',
          isDown,
          mesh: m,
          spin: currentThemeKey !== 'slate' && currentThemeKey !== 'sunset',
          grazed: false, hitPlayer: false, nearMiss: false
        });
      }
      // Office signature: fires a crisp 3-sheet Paper Jam fan toward the player every 2nd burst
      if (currentThemeKey === 'office' && burstShotIndex % 2 === 0) {
        const aimTarget = coopSession ? (pickAliveHumanForBoss() || player) : player;
        const aimAng = Math.atan2(aimTarget.z, aimTarget.x);
        [-0.24, 0, 0.24].forEach((da) => {
          const a = aimAng + da;
          const m = makePaperSheetMesh();
          m.position.set(Math.cos(a) * 1.2, 0.62, Math.sin(a) * 1.2);
          m.rotation.y = -a + Math.PI / 2;
          hazardGroup.add(m);
          projectiles.push({
            id: nextHazardId++,
            x: m.position.x, z: m.position.z,
            vx: Math.cos(a) * speed * 1.12, vz: Math.sin(a) * speed * 1.12,
            hitR: 0.52,
            kind: 'paper',
            isDown: false,
            mesh: m, spin: false, grazed: false, hitPlayer: false, nearMiss: false
          });
        });
      }
    }

    function spawnZone(x, z, radius, dur, kind, ignoreLocal = false) {
      const grp = new THREE.Group();
      grp.position.set(x, 0.09, z);
      const fillCol = kind === 'tax' ? 0xFACC15 : 0xDC2626;
      const rimCol = kind === 'tax' ? 0x0EA5E9 : 0xFEF08A;
      const fillMat = new THREE.MeshBasicMaterial({ color: fillCol, transparent: true, opacity: kind === 'tax' ? 0.44 : 0.52, side: THREE.DoubleSide });
      const fill = new THREE.Mesh(SLAM_UNIT_FILL_GEO, fillMat);
      fill.rotation.x = -Math.PI / 2;
      fill.scale.set(radius, radius, 1);
      const rimMat = new THREE.MeshBasicMaterial({ color: rimCol, transparent: true, opacity: 0.98, side: THREE.DoubleSide });
      const rim = new THREE.Mesh(SLAM_UNIT_OUTER_GEO, rimMat);
      rim.rotation.x = -Math.PI / 2;
      rim.scale.set(radius, radius, 1);
      rim.position.y = 0.02;
      grp.add(fill, rim);

      let marker = null;
      if (kind === 'tax') {
        marker = new THREE.Group();
        const c = new THREE.Mesh(BG.coinDisc, BM.coin); c.rotation.x = Math.PI / 2;
        const r = new THREE.Mesh(BG.coinRim, BM.coin2); r.rotation.x = Math.PI / 2;
        marker.add(c, r);
        marker.scale.setScalar(1.3);
        marker.position.y = 0.42;
        grp.add(marker);
      }

      hazardGroup.add(grp);
      zones.push({ id: nextHazardId++, x, z, radius, age: 0, dur, kind, ignoreLocal: Boolean(ignoreLocal), grp, fillMat, rimMat, marker, grazed: false, hitPlayer: false, nearMiss: false });
    }

    function distPointToRay(px, pz, ang, len) {
      const dx = Math.cos(ang), dz = Math.sin(ang);
      const proj = Math.max(0, Math.min(len, px * dx + pz * dz));
      return Math.hypot(px - dx * proj, pz - dz * proj);
    }

    function distPointToSegment2D(px, pz, ax, az, bx, bz) {
      const vx = bx - ax, vz = bz - az;
      const lenSq = vx * vx + vz * vz;
      if (lenSq <= 1e-8) return Math.hypot(px - ax, pz - az);
      const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
      return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
    }

    function distSegmentToRay(x0, z0, x1, z1, ang, len) {
      const rx = Math.cos(ang) * len, rz = Math.sin(ang) * len;
      const sx = x1 - x0, sz = z1 - z0;
      const denom = sx * rz - sz * rx;
      if (Math.abs(denom) > 1e-6) {
        const t = (x0 * (-rz) - z0 * (-rx)) / denom;
        const u = (sx * z0 - sz * x0) / denom;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
      }
      return Math.min(
        distPointToRay(x0, z0, ang, len),
        distPointToRay(x1, z1, ang, len),
        distPointToSegment2D(0, 0, x0, z0, x1, z1),
        distPointToSegment2D(rx, rz, x0, z0, x1, z1)
      );
    }

    // =========================================================================
    // 10. RUN LIFECYCLE & HEATMAP
    // =========================================================================
    function disposeSlam(s) {
      hazardGroup.remove(s.grp);
      s.outerMat.dispose();
      s.fillMat.dispose();
      if (s.backMat) s.backMat.dispose();
    }
    function disposeBeam(bm) {
      hazardGroup.remove(bm.mesh);
      if (bm.pod) { hazardGroup.remove(bm.pod); bm.pod = null; }
      bm.mat.dispose();
    }
    function disposeSniper(sn) {
      hazardGroup.remove(sn.mesh);
      if (sn.fx) hazardGroup.remove(sn.fx);
      sn.mat.dispose();
    }
    function disposeZone(zn) {
      hazardGroup.remove(zn.grp);
      zn.fillMat.dispose();
      zn.rimMat.dispose();
    }

    function clearHazards() {
      dashTimers.forEach(clearTimeout);
      dashTimers = [];
      slams.forEach(disposeSlam);
      beams.forEach(disposeBeam);
      snipers.forEach(disposeSniper);
      zones.forEach(disposeZone);
      shockwaves.forEach((sw) => sw.mat.dispose());
      bolts.forEach((b) => { b.geo.dispose(); b.mat.dispose(); });
      afterimages.forEach((a) => a.mat.dispose());
      while (hazardGroup.children.length) hazardGroup.remove(hazardGroup.children[0]);
      while (fxGroup.children.length) fxGroup.remove(fxGroup.children[0]);
      slams = []; beams = []; snipers = []; projectiles = []; zones = [];
      nextHazardId = 1;
      particles = []; shockwaves = []; bolts = []; afterimages = [];
      clearGpuParticles();
      clearFireworks();
      vfx.clear();
    }

    function startRun() {
      setEscPointerHint(false);
      cleanupTutorialSession();
      syncLocalCrownVisual();
      runId++;
      disposeCoopRunners();
      brawlSession = null;
      coopSession = null;
      disposeBrawlVisuals();
      clearEquippedWeaponVisual();
      if (labelsLayer) labelsLayer.querySelectorAll('.bot-tag:not(.solo-you-tag)').forEach((el) => el.remove());
      const thisRunId = runId;
      const runTheme = currentThemeKey;
      const runTier = currentGameLevel;
      const runArenaLevel = currentArenaLevel;
      const runBotLevel = currentBotLevel;
      activeRunSession = {
        runId: thisRunId,
        theme: runTheme,
        tier: runTier,
        arenaLevel: runArenaLevel,
        botLevel: runBotLevel,
        submitted: false,
        tokenPromise: typeof hooks.onRunStart === 'function'
          ? hooks.onRunStart(runTier).catch(() => ({ ok: false, guest: true }))
          : Promise.resolve({ ok: false, guest: true })
      };
      sound.init();
      clearHazards();
      resetRings();
      seedBaseHeatmap();
      renderFloorHeatmap(false);
      const startEl = document.getElementById('start-overlay');
      const endEl = document.getElementById('end-modal');
      startEl.classList.add('hidden');
      startEl.inert = true;
      document.getElementById('inspect-bar').classList.remove('show');
      endEl.classList.remove('show');
      endEl.inert = true;
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
      clearStreakBanner();

      rng = createPRNG(DAILY_SEED * 1337 + 11);
      elapsed = 0;
      paused = false;
      introTimer = 2.65;
      lastCountdownStep = -1;
      inspectMode = false;
      gameState = 'PLAYING';
      updateHomeStageUI();
      resizeCamera();
      if (!sound.muted) sound.startMusic();
      else sound.stopMusic();
      document.getElementById('pause-overlay').classList.remove('show');
      const introEl = document.getElementById('intro-banner');
      introEl.textContent = '3';
      introEl.classList.add('show');

      const spawnSpecP = getArenaLevelSpec(currentArenaLevel);
      const spawnZ = 7.6 * (spawnSpecP.outerR / 13.4);
      player.x = 0; player.y = 0; player.z = spawnZ;
      player.vx = 0; player.vy = 0; player.vz = 0;
      player.jumpAirGrace = 0;
      player.targetX = 0; player.targetZ = spawnZ;
      povYaw = Math.atan2(-player.x, -player.z);
      povPitch = -0.14;
      camFollow.y = 0; camFollow.recoilY = 0; camFollow.recoilVel = 0; camFollow.fovOffset = 0;
      playerSquash.x = 1; playerSquash.y = 1; playerSquash.z = 1;
      player.shields = 3;
      player.falling = false;
      player.fallTimer = 0;
      playerGroup.visible = true;
      playerMesh.visible = true;
      cooldownRingMesh.visible = true;
      document.getElementById('hit-vignette').classList.remove('flash');
      playerGroup.position.set(player.x, Math.max(0, player.y), player.z);
      playerMesh.rotation.set(0, 0, 0);
      playerRim.rotation.set(0, 0, 0);
      player.dashTimer = 0;
      player.dashCooldown = 0;
      player.dashDirX = 0;
      player.dashDirZ = -1;
      player.stunTimer = 0;
      player.invulnTimer = 0;
      player.grazes = 0;
      player.ringOuts = 0;
      player.combo = 0;
      player.comboTimer = 0;
      player.score = 0;
      player.coyoteTimer = 0.12;
      player.jumpAirGrace = 0;
      player.ledgeGraceTimer = LEDGE_GRACE_SEC;
      player.ledgeSaveUsed = false;
      player.brawlDamageDealt = 0;

      boss.hp = boss.maxHp;
      boss.flash = 0;
      bossSpew = 0;
      hitstopTimer = 0;
      shakeIntensity = 0;
      usingKeyboardMove = false;
      playerMesh.userData.lx = player.x;
      playerMesh.userData.lz = player.z;
      playerMesh.userData.spd = 0;

      const gProfStart = GAME_LEVEL_PROFILES[currentGameLevel] || GAME_LEVEL_PROFILES.medium;
      const lvlSpecStart = getArenaLevelSpec(currentArenaLevel);
      nextSlamTime = gProfStart.firstSlam * lvlSpecStart.intervalMult;
      nextSniperTime = gProfStart.firstSniper * lvlSpecStart.intervalMult;
      nextBurstTime = gProfStart.firstBurst * lvlSpecStart.intervalMult;
      sniperShotIndex = 0;
      slamShotIndex = 0;
      burstShotIndex = 0;
      beamCountSpawned = 0;
      lastSalvoTime = -99;
      lastBannerTime = -99;

      trailHistory.length = 0;
      for (let i = 0; i < TRAIL_LEN * 3; i++) trailPositions[i] = 0;
      trailLineGeo.attributes.position.needsUpdate = true;
      document.getElementById('hud-score').textContent = '0';
      document.getElementById('hud-graze').textContent = '0';
      document.getElementById('hud-ko').textContent = '0';
      document.getElementById('timer-val').textContent = `${RUN_DURATION.toFixed(1)}s`;
      document.getElementById('pace-pill').textContent = '1.0x';
      document.getElementById('phase-tag').textContent = 'PHASE 1 · FLOW';
      const bhf1 = document.getElementById('boss-hp-fill'); if (bhf1) bhf1.style.width = '100%';
      updateShieldUI();
      updateDashSliderUI();
      spawnBots();
    }

    function goToMenu() {
      setEscPointerHint(false);
      cleanupTutorialSession();
      releasePovPointerLock();
      emitBrawlSpectateHud();
      runId++;
      clearHazards();
      resetRings();
      renderFloorHeatmap(false);
      disposeObjectTree(botGroup, SHARED_RUNNER_MATS);
      while (botGroup.children.length) botGroup.remove(botGroup.children[0]);
      bots.forEach((b) => b.tagEl && b.tagEl.remove());
      bots = [];
      if (labelsLayer) labelsLayer.querySelectorAll('.bot-tag:not(.coop-human-tag):not(.solo-you-tag)').forEach((el) => el.remove());

      inspectMode = false;
      homeStage = 'setup';
      gameState = 'START';
      elapsed = 0;
      paused = false;
      introTimer = 0;
      sound.stopMusic();
      document.getElementById('pause-overlay').classList.remove('show');
      document.getElementById('intro-banner').classList.remove('show');
      document.getElementById('danger-vignette').classList.remove('active');
      trailLine.visible = true;
      playerRim.visible = false;
      clearEquippedWeaponVisual();
      player.falling = false;
      player.fallTimer = 0;
      player.coyoteTimer = 0.12;
      player.jumpAirGrace = 0;
      player.ledgeGraceTimer = LEDGE_GRACE_SEC;
      player.ledgeSaveUsed = false;
      player.brawlDamageDealt = 0;
      player.shields = 3;
      player.combo = 0;
      player.comboTimer = 0;
      player.score = 0;
      const menuSpecP = getArenaLevelSpec(currentArenaLevel);
      const menuZ = 7.6 * (menuSpecP.outerR / 13.4);
      player.x = 0; player.y = 0; player.z = menuZ;
      player.vx = 0; player.vy = 0; player.vz = 0;
      player.targetX = 0; player.targetZ = menuZ;
      player.dashTimer = 0;
      player.dashCooldown = 0;
      player.dashDirX = 0;
      player.dashDirZ = -1;
      player.stunTimer = 0;
      player.invulnTimer = 0;
      player.grazes = 0;
      player.ringOuts = 0;
      boss.hp = boss.maxHp;
      boss.flash = 0;
      bossSpew = 0;
      hitstopTimer = 0;
      shakeIntensity = 0;
      usingKeyboardMove = false;
      clearKeys();
      playerMesh.userData.lx = 0;
      playerMesh.userData.lz = menuZ;
      playerMesh.userData.spd = 0;
      playerGroup.visible = true;
      playerMesh.visible = true;
      cooldownRingMesh.visible = true;
      document.getElementById('hit-vignette').classList.remove('flash');
      playerGroup.position.set(0, 0, menuZ);
      playerMesh.rotation.set(0, 0, 0);
      playerRim.rotation.set(0, 0, 0);
      trailHistory.length = 0;
      for (let i = 0; i < TRAIL_LEN * 3; i++) trailPositions[i] = 0;
      trailLineGeo.attributes.position.needsUpdate = true;

      const endEl = document.getElementById('end-modal');
      endEl.classList.remove('show');
      endEl.inert = true;
      const tutEl = document.getElementById('tutorial-modal');
      if (tutEl) { tutEl.classList.remove('show'); tutEl.inert = true; }
      if (typeof tutorialOpen !== 'undefined') tutorialOpen = false;
      document.getElementById('inspect-bar').classList.remove('show');
      document.getElementById('ring-alert').classList.remove('show');
      clearStreakBanner();
      document.getElementById('timer-val').textContent = `${RUN_DURATION.toFixed(1)}s`;
      document.getElementById('pace-pill').textContent = '1.0x';
      document.getElementById('phase-tag').textContent = 'PHASE 1 · FLOW';
      const bhf1 = document.getElementById('boss-hp-fill'); if (bhf1) bhf1.style.width = '100%';
      document.getElementById('hud-score').textContent = '0';
      document.getElementById('hud-graze').textContent = '0';
      document.getElementById('hud-ko').textContent = '0';
      updateShieldUI();
      updateDashSliderUI();
      renderMemoryUI();
      const startEl = document.getElementById('start-overlay');
      startEl.classList.remove('hidden');
      startEl.inert = false;
      updateHomeStageUI();
      resizeCamera();
      snapCamToPose(getMenuCamPose(0));
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
      sound.init();
      sound.startMenuMusic();
    }

    // =========================================================================
    // 10C. HOST-AUTHORITATIVE CO-OP SIMULATION & GUEST SNAPSHOT SYNC
    // =========================================================================
    function getLocalHuman() {
      if (!coopSession) return null;
      return coopSession.humans.find((h) => h.isLocal) || null;
    }

    function getNearestAliveHuman(x, z, excludeTeamId = null) {
      if (!coopSession) return player;
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < coopSession.humans.length; i++) {
        const h = coopSession.humans[i];
        if (!h.alive || h.falling || h.cloaked) continue;
        if (excludeTeamId !== null && isAlliedPair(h.teamId, excludeTeamId)) continue;
        const d = Math.hypot(h.x - x, h.z - z);
        if (d < bestD) {
          bestD = d;
          best = h;
        }
      }
      return best || player;
    }

    function pickAliveHumanForBoss() {
      if (!coopSession) return player;
      const alive = coopSession.humans.filter((h) => h.alive && !h.falling);
      if (alive.length === 0) return player;
      const idx = (sniperShotIndex + burstShotIndex) % alive.length;
      return alive[idx];
    }

    function disposeCoopRunners() {
      if (coopSession && Array.isArray(coopSession.humans)) {
        coopSession.humans.forEach((h) => {
          if (h.tagEl) h.tagEl.remove();
        });
      }
      if (labelsLayer) labelsLayer.querySelectorAll('.bot-tag:not(.coop-human-tag):not(.solo-you-tag)').forEach((el) => el.remove());
      disposeObjectTree(coopGroup, SHARED_RUNNER_MATS);
      while (coopGroup.children.length) coopGroup.remove(coopGroup.children[0]);
    }

    function computeCoopRank(victory, survived, shields, grazes, ringOuts, rawScore) {
      if (!victory) return survived >= 25 ? 'B' : 'C';
      if (shields >= 3 && (grazes >= 6 || ringOuts >= 1)) return 'S+';
      if (shields >= 2 || rawScore >= 1600) return 'S';
      return 'A';
    }

    function buildCoopResults(victory, bossSlain) {
      const mult = getScoreMultiplier();
      return coopSession.humans.map((h) => {
        const survived = h.alive ? elapsed : h.survived;
        const timePts = Math.round(survived * 10);
        const shieldPts = victory && h.alive ? h.shields * 150 : 0;
        const bossPts = bossSlain ? 400 : 0;
        const rawScore = h.score + timePts + shieldPts + bossPts;
        const finalScore = Math.round(rawScore * mult);
        const rank = computeCoopRank(victory, survived, h.shields, h.grazes, h.ringOuts, rawScore);
        return {
          username: h.username,
          survived: Number(survived.toFixed(1)),
          grazes: h.grazes,
          ringOuts: h.ringOuts,
          score: finalScore,
          rank,
          aliveAtEnd: Boolean(h.alive && !h.falling)
        };
      });
    }

    function checkCoopAutoEnd() {
      if (!coopSession || coopSession.ended) return false;
      if (coopSession.isBrawl) {
        if (coopSession.localPersonalEnded) return false;
        if (elapsed < 1.2 || introTimer > 0) return false;
        if ((coopSession.initialContenders || 0) >= 2) {
          const aliveTeams = new Set();
          coopSession.humans.forEach((h) => {
            if (h.alive && !h.falling) aliveTeams.add(h.teamId ?? 0);
          });
          bots.forEach((b) => {
            if (b.alive || b.falling) aliveTeams.add(b.teamId ?? 999);
          });
          if (aliveTeams.size <= 1) {
            const winTid = aliveTeams.size === 1 ? Array.from(aliveTeams)[0] : null;
            const won = winTid !== null && winTid === coopSession.localTeamId;
            if (won || coopSession.role === 'host') {
              completeBrawlMatchFromHost(winTid);
            }
            coopSession.localPersonalEnded = true;
            sound.stopMusic();
            if (won) sound.playVictory();
            releasePovPointerLock();
            emitBrawlSpectateHud();
            if (typeof hooks.onBrawlPersonalResult === 'function') {
              hooks.onBrawlPersonalResult(buildLocalBrawlPersonalResult(won ? 1 : null));
            }
            return true;
          }
        }
        return false;
      }
      if (coopSession.role !== 'host') return false;
      const anyHumanAlive = coopSession.humans.some((h) => h.alive && !h.falling);
      if (!anyHumanAlive) {
        endCoopMatch(false, false);
        return true;
      }
      if ((coopSession.initialContenders || 0) >= 2) {
        const aliveHumans = coopSession.humans.filter((h) => h.alive && !h.falling).length;
        const aliveBots = bots.filter((b) => b.alive && !b.falling).length;
        const fallingBots = bots.filter((b) => b.falling).length;
        if (aliveBots === 0 && fallingBots === 0 && aliveHumans <= 1) {
          endCoopMatch(aliveHumans === 1, false);
          return true;
        }
      }
      return false;
    }

    function endCoopMatch(victory, bossSlain) {
      if (!coopSession || coopSession.ended) return;
      coopSession.ended = true;
      gameState = 'ENDED';
      paused = false;
      releasePovPointerLock();
      emitBrawlSpectateHud();
      sound.stopMusic();
      document.getElementById('pause-overlay').classList.remove('show');
      document.getElementById('intro-banner').classList.remove('show');
      document.getElementById('danger-vignette').classList.remove('active');
      document.getElementById('ring-alert').classList.remove('show', 'charging');
      if (victory) {
        sound.playVictory();
        launchFireworkSalvo(4, true);
      } else {
        sound.playDeathSound();
      }
      if (coopSession.isBrawl) {
        if (coopSession.role === 'host') {
          completeBrawlMatchFromHost();
        }
        return;
      }
      if (coopSession.role === 'host') {
        const results = buildCoopResults(victory, bossSlain);
        if (typeof hooks.onCoopMatchEnd === 'function') {
          hooks.onCoopMatchEnd(coopSession.roomId, { victory, bossSlain, results });
        }
        if (typeof hooks.onCoopShowEnd === 'function') {
          hooks.onCoopShowEnd(victory, bossSlain, results);
        }
      }
    }

    function screenInputToWorld(kx, kz) {
      if ((gameState === 'PLAYING' || gameState === 'FALLING') && povMode !== 'top') {
        const fx = Math.sin(povYaw);
        const fz = Math.cos(povYaw);
        const rx = -fz;
        const rz = fx;
        return {
          wx: rx * kx + fx * (-kz),
          wz: rz * kx + fz * (-kz)
        };
      }
      if (!coopSession || typeof coopSession.localSpawnAng !== 'number') {
        return { wx: kx, wz: kz };
      }
      const ang = coopSession.localSpawnAng;
      return {
        wx: kx * Math.sin(ang) + kz * Math.cos(ang),
        wz: -kx * Math.cos(ang) + kz * Math.sin(ang)
      };
    }

    function spawnCoopHumans(room, localUsername, spawnZ) {
      disposeCoopRunners();
      const playersList = room.players || [];
      const total = Math.max(1, playersList.length);
      const humans = [];

      playersList.forEach((p, idx) => {
        const ang = Math.PI / 2 + (idx / total) * Math.PI * 2;
        const sx = total === 1 ? 0 : Math.cos(ang) * spawnZ;
        const sz = total === 1 ? spawnZ : Math.sin(ang) * spawnZ;
        const color = COOP_COLORS[p.colorIdx % COOP_COLORS.length] || 0x38BDF8;
        const isLocal = String(p.username || '').toLowerCase() === String(localUsername || '').toLowerCase();

        if (isLocal) {
          if (coopSession) {
            coopSession.localSpawnAng = ang;
            coopSession.camPos = new THREE.Vector3(
              Math.cos(ang) * BASE_CAM_POS.z,
              BASE_CAM_POS.y,
              Math.sin(ang) * BASE_CAM_POS.z
            );
            camera.position.copy(coopSession.camPos);
            camera.lookAt(0, 0, 0);
          }
          player.x = sx; player.y = 0; player.z = sz;
          player.vx = 0; player.vy = 0; player.vz = 0;
          player.targetX = sx; player.targetZ = sz;
          player.shields = 3;
          player.falling = false;
          player.fallTimer = 0;
          player.dashTimer = 0;
          player.dashCooldown = 0;
          player.dashDirX = -Math.cos(ang);
          player.dashDirZ = -Math.sin(ang);
          player.stunTimer = 0;
          player.invulnTimer = 0;
          player.grazes = 0;
          player.ringOuts = 0;
          player.combo = 0;
          player.comboTimer = 0;
          player.score = 0;
          player.coyoteTimer = 0.12;
          player.jumpAirGrace = 0;
          player.ledgeGraceTimer = LEDGE_GRACE_SEC;
          player.ledgeSaveUsed = false;
          player.brawlDamageDealt = 0;
          playerMat.color.setHex(color);
          playerGroup.visible = true;
          playerMesh.visible = true;
          cooldownRingMesh.visible = true;
          playerGroup.position.set(sx, 0, sz);
          playerMesh.rotation.set(0, 0, 0);
          playerRim.rotation.set(0, 0, 0);
          playerMesh.userData.lx = sx;
          playerMesh.userData.lz = sz;
          playerMesh.userData.spd = 0;

          const localTagEl = document.createElement('div');
          localTagEl.className = 'bot-tag coop-human-tag';
          localTagEl.style.zIndex = '14';
          localTagEl.innerHTML = `<div class="bot-name" style="border-color:#22d3ee;background:rgba(8,47,73,0.92);color:#67e8f9;font-weight:800;">▼ YOU</div>`;
          if (labelsLayer) labelsLayer.appendChild(localTagEl);

          humans.push({
            username: p.username,
            teamId: typeof p.teamId === 'number' ? p.teamId : idx,
            colorIdx: p.colorIdx,
            color,
            isLocal: true,
            x: sx, y: 0, z: sz,
            prevX: sx, prevZ: sz,
            vx: 0, vy: 0, vz: 0,
            targetX: sx, targetZ: sz,
            rotY: 0,
            shields: 3,
            alive: true,
            falling: false,
            fallTimer: 0,
            dashTimer: 0,
            dashCooldown: 0,
            dashDirX: 0,
            dashDirZ: -1,
            stunTimer: 0,
            invulnTimer: 0,
            grazes: 0,
            ringOuts: 0,
            combo: 0,
            comboTimer: 0,
            score: 0,
            survived: 0,
            lastBumpedBy: null,
            lastBumpedAt: -99,
            bumpCooldown: 0,
            pushVx: 0,
            pushVz: 0,
            pushDur: 0,
            pushIgnoreUntil: 0,
            lastAppliedStunSeq: 0,
            recvAt: 0,
            baseX: sx,
            baseZ: sz,
            baseVx: 0,
            baseVz: 0,
            localBumpCooldown: 0,
            grp: playerGroup,
            mesh: playerMesh,
            mat: playerMat,
            tagEl: localTagEl
          });
        } else {
          const mat = new THREE.MeshStandardMaterial({
            color,
            emissive: 0x000000,
            emissiveIntensity: 0,
            roughness: 0.25,
            metalness: 0.25,
            flatShading: true
          });
          const mesh = buildRunner(mat, [0x2B1B10, 0x7A4A1E, 0xC9A24A, 0x888888][idx % 4], color, false);
          mesh.scale.setScalar(0.58);
          const grp = new THREE.Group();
          grp.add(mesh);
          grp.position.set(sx, 0, sz);
          coopGroup.add(grp);

          const isAllyHuman = Boolean(
            coopSession && coopSession.isBrawl && (coopSession.teamSize || 1) > 1 && p.teamId === coopSession.localTeamId
          );
          const hBorder = isAllyHuman ? '#22c55e' : ('#' + color.toString(16).padStart(6, '0'));
          const hLabel = isAllyHuman ? `ALLY · ${p.username}` : p.username;
          const hBgStyle = isAllyHuman ? ';background:rgba(5,46,22,0.92);color:#86efac' : '';
          const tagEl = document.createElement('div');
          tagEl.className = isAllyHuman ? 'bot-tag coop-human-tag ally-tag' : 'bot-tag coop-human-tag';
          tagEl.innerHTML = `
            <div class="bot-name" style="border-color:${hBorder}${hBgStyle}">${hLabel}</div>
            <div class="bot-pips">
              <div class="bot-pip"></div><div class="bot-pip"></div><div class="bot-pip"></div>
            </div>
          `;
          labelsLayer.appendChild(tagEl);

          humans.push({
            username: p.username,
            teamId: typeof p.teamId === 'number' ? p.teamId : idx,
            colorIdx: p.colorIdx,
            color,
            isLocal: false,
            x: sx, y: 0, z: sz,
            prevX: sx, prevZ: sz,
            vx: 0, vy: 0, vz: 0,
            targetX: sx, targetZ: sz,
            rotY: 0,
            shields: 3,
            alive: true,
            falling: false,
            fallTimer: 0,
            dashTimer: 0,
            dashCooldown: 0,
            dashDirX: 0,
            dashDirZ: -1,
            stunTimer: 0,
            invulnTimer: 0,
            grazes: 0,
            ringOuts: 0,
            combo: 0,
            comboTimer: 0,
            score: 0,
            survived: 0,
            lastBumpedBy: null,
            lastBumpedAt: -99,
            bumpCooldown: 0,
            pushVx: 0,
            pushVz: 0,
            pushDur: 0,
            pushIgnoreUntil: 0,
            lastAppliedStunSeq: 0,
            recvAt: 0,
            baseX: sx,
            baseZ: sz,
            baseVx: 0,
            baseVz: 0,
            interpBuf: [],
            localBumpCooldown: 0,
            grp,
            mesh,
            mat,
            tagEl
          });
        }
      });

      return humans;
    }

    function startCoopMatch({ room, matchSeed, localUsername, brawlMeta = null }) {
      cleanupTutorialSession();
      runId++;
      const savedSoloConfig = coopSession?.savedSoloConfig || {
        theme: currentThemeKey,
        tier: currentGameLevel,
        arenaLevel: currentArenaLevel,
        botLevel: currentBotLevel
      };

      const cfg = room.config;
      const role = room.host === localUsername ? 'host' : 'guest';
      coopSession = {
        roomId: room.id,
        role,
        localUsername,
        room,
        matchSeed,
        isBrawl: Boolean(brawlMeta),
        brawlMode: brawlMeta ? brawlMeta.mode : null,
        teamSize: brawlMeta ? brawlMeta.teamSize : 1,
        localTeamId: brawlMeta ? brawlMeta.localTeamId : 0,
        brawlBotTeams: brawlMeta ? brawlMeta.botTeams : null,
        humans: [],
        remoteInputs: new Map(),
        lastSnapshotSentMs: 0,
        lastInputSentMs: 0,
        inputSeq: 0,
        pendingDash: false,
        pendingBump: null,
        tick: 0,
        savedSoloConfig,
        ended: false,
        localPersonalEnded: false,
        overtime: false,
        overtimeElapsed: 0,
        brawlShrink: false,
        brawlShrinkElapsed: 0,
        elimCounter: 0,
        spectateTargetId: null,
        seenSmashIds: new Set(),
        smashSeq: 0,
        snapshotTarget: null,
        lastAppliedSnapTick: -1,
        guestRenderT: null,
        lastSnapRecvSec: 0,
        guestJitterDelay: 0.13,
        localSpawnAng: Math.PI / 2,
        camPos: null
      };

      currentGameLevel = cfg.tier;
      currentArenaLevel = cfg.arenaLevel;
      currentBotLevel = cfg.botLevel;
      applyTheme(cfg.theme);
      applyOuterRingSize(getArenaLevelSpec(currentArenaLevel).outerR);

      sound.init();
      clearHazards();
      resetRings();
      renderFloorHeatmap(false);

      const startEl = document.getElementById('start-overlay');
      const endEl = document.getElementById('end-modal');
      startEl.classList.add('hidden');
      startEl.inert = true;
      document.getElementById('inspect-bar').classList.remove('show');
      endEl.classList.remove('show');
      endEl.inert = true;
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
      clearStreakBanner();

      rng = createPRNG(matchSeed || 42);
      elapsed = 0;
      paused = false;
      introTimer = 2.65;
      lastCountdownStep = -1;
      inspectMode = false;
      gameState = 'PLAYING';
      updateHomeStageUI();
      resizeCamera();
      if (!sound.muted) sound.startMusic();
      else sound.stopMusic();
      document.getElementById('pause-overlay').classList.remove('show');
      const introEl = document.getElementById('intro-banner');
      introEl.textContent = '3';
      introEl.classList.add('show');

      const spawnSpecP = getArenaLevelSpec(currentArenaLevel);
      const spawnZ = 7.6 * (spawnSpecP.outerR / 13.4);

      coopSession.humans = spawnCoopHumans(room, localUsername, spawnZ);

      boss.hp = boss.maxHp;
      boss.flash = 0;
      bossSpew = 0;
      hitstopTimer = 0;
      shakeIntensity = 0;
      usingKeyboardMove = false;
      clearKeys();

      const gProfStart = GAME_LEVEL_PROFILES[currentGameLevel] || GAME_LEVEL_PROFILES.medium;
      const lvlSpecStart = getArenaLevelSpec(currentArenaLevel);
      const startCadenceMult = coopSession.isBrawl ? 1.65 : 1.0;
      nextSlamTime = gProfStart.firstSlam * lvlSpecStart.intervalMult * startCadenceMult;
      nextSniperTime = gProfStart.firstSniper * lvlSpecStart.intervalMult * startCadenceMult;
      nextBurstTime = gProfStart.firstBurst * lvlSpecStart.intervalMult * startCadenceMult;
      sniperShotIndex = 0;
      slamShotIndex = 0;
      burstShotIndex = 0;
      beamCountSpawned = 0;
      lastSalvoTime = -99;
      lastBannerTime = -99;

      trailHistory.length = 0;
      for (let i = 0; i < TRAIL_LEN * 3; i++) trailPositions[i] = 0;
      trailLineGeo.attributes.position.needsUpdate = true;
      document.getElementById('hud-score').textContent = '0';
      document.getElementById('hud-graze').textContent = '0';
      document.getElementById('hud-ko').textContent = '0';
      document.getElementById('timer-val').textContent = `${getActiveRunDuration().toFixed(1)}s`;
      document.getElementById('pace-pill').textContent = '1.0x';
      document.getElementById('phase-tag').textContent = 'PHASE 1 · FLOW';
      const bhf1 = document.getElementById('boss-hp-fill'); if (bhf1) bhf1.style.width = '100%';
      updateShieldUI();
      updateDashSliderUI();

      const maxBots = Math.max(0, 10 - coopSession.humans.length);
      const effectiveBots = cfg.botsEnabled ? Math.min(cfg.botCount, maxBots) : 0;
      coopSession.initialContenders = coopSession.humans.length + effectiveBots;
      spawnBots(effectiveBots);
      updateAliveHUD();
    }

    function pushInterpSample(buf, sample) {
      if (!buf) return;
      const last = buf[buf.length - 1];
      if (last && sample.t <= last.t) {
        buf[buf.length - 1] = sample;
      } else {
        buf.push(sample);
        if (buf.length > 12) buf.shift();
      }
    }

    function sampleEntityBuffer(buf, renderT) {
      if (!buf || buf.length === 0) return null;
      if (buf.length === 1 || renderT <= buf[0].t) return buf[0];
      const last = buf[buf.length - 1];
      if (renderT >= last.t) {
        const over = Math.min(0.35, renderT - last.t);
        const decay = (1 - Math.exp(-3.5 * over)) / 3.5;
        return {
          t: renderT,
          x: last.x + (last.vx || 0) * decay,
          y: Math.max(0, (last.y || 0) + (last.vy || 0) * Math.min(0.08, over)),
          z: last.z + (last.vz || 0) * decay,
          vx: (last.vx || 0) * Math.exp(-3.5 * over),
          vz: (last.vz || 0) * Math.exp(-3.5 * over),
          rotY: last.rotY || 0
        };
      }
      for (let i = 0; i < buf.length - 1; i++) {
        const a = buf[i];
        const b = buf[i + 1];
        if (renderT >= a.t && renderT <= b.t) {
          const span = b.t - a.t;
          const u = span > 1e-5 ? (renderT - a.t) / span : 1;
          const dRot = Math.atan2(Math.sin((b.rotY || 0) - (a.rotY || 0)), Math.cos((b.rotY || 0) - (a.rotY || 0)));
          return {
            t: renderT,
            x: a.x + (b.x - a.x) * u,
            y: (a.y || 0) + ((b.y || 0) - (a.y || 0)) * u,
            z: a.z + (b.z - a.z) * u,
            vx: (a.vx || 0) + ((b.vx || 0) - (a.vx || 0)) * u,
            vz: (a.vz || 0) + ((b.vz || 0) - (a.vz || 0)) * u,
            rotY: (a.rotY || 0) + dRot * u
          };
        }
      }
      return last;
    }

    function resetHumanRemoteInput(h) {
      if (!coopSession) return;
      const inp = coopSession.remoteInputs.get(h.username);
      if (!inp) return;
      inp.baseX = h.x;
      inp.baseZ = h.z;
      inp.baseVx = h.vx;
      inp.baseVz = h.vz;
      inp.targetX = h.x;
      inp.targetZ = h.z;
      inp.recvAt = elapsed;
      inp.posBuf = [];
      inp.renderT = null;
    }

    function applyAuthoritativePush(h, vx, vz, stunDur) {
      h.vx = vx;
      h.vz = vz;
      h.stunTimer = Math.max(h.stunTimer, stunDur);
      h.pushVx = vx;
      h.pushVz = vz;
      h.pushDur = stunDur;
      h.stunSeq = (h.stunSeq || 0) + 1;
      h.pushIgnoreUntil = elapsed + stunDur + 0.35;
      if (h.isLocal) {
        syncPlayerFromLocalHuman(h);
      } else {
        resetHumanRemoteInput(h);
      }
    }

    function applyCoopInput(from, packet) {
      if (!coopSession) return;
      const prev = coopSession.remoteInputs.get(from);
      if (prev && typeof packet.seq === 'number' && packet.seq < prev.seq) return;

      const sender = coopSession.humans.find((item) => item.username === from);
      if (!sender || sender.isLocal) return;

      const prevAlive = sender.alive;
      if (typeof packet.shields === 'number') sender.shields = packet.shields;
      if (typeof packet.alive === 'boolean') sender.alive = packet.alive;
      if (typeof packet.falling === 'boolean') sender.falling = packet.falling;
      if (typeof packet.grazes === 'number') sender.grazes = packet.grazes;
      if (typeof packet.ringOuts === 'number') sender.ringOuts = packet.ringOuts;
      if (typeof packet.score === 'number') sender.score = packet.score;
      if (typeof packet.cloaked === 'boolean') sender.cloaked = packet.cloaked;
      if (typeof packet.surfing === 'boolean') sender.surfing = packet.surfing;
      if (typeof packet.absorbing === 'boolean') sender.absorbing = packet.absorbing;
      if (typeof packet.anchored === 'boolean') sender.anchored = packet.anchored;
      if (typeof packet.overclocked === 'boolean') sender.overclocked = packet.overclocked;
      if (packet.weaponId !== undefined) sender.weaponId = packet.weaponId || null;
      const wasDashing = sender.dashTimer > 0;
      sender.dashTimer = packet.dash ? DASH_DURATION : 0;
      if (packet.dash && !wasDashing && sender.alive && !sender.falling) {
        spawnShockwave(sender.x, sender.z, sender.color, 2.6);
      }
      sender.inputMoveX = typeof packet.moveX === 'number' && Number.isFinite(packet.moveX) ? packet.moveX : 0;
      sender.inputMoveZ = typeof packet.moveZ === 'number' && Number.isFinite(packet.moveZ) ? packet.moveZ : 0;

      const lh = getLocalHuman();
      if (
        packet.bump &&
        packet.bump.target === coopSession.localUsername &&
        lh && lh.alive && !lh.falling &&
        !isAlliedPair(sender.teamId, lh.teamId) &&
        (lh.bumpCooldown || 0) <= 0 &&
        (typeof packet.seq !== 'number' || packet.seq > (sender.lastAppliedBumpSeq || 0))
      ) {
        sender.lastAppliedBumpSeq = packet.seq || (sender.lastAppliedBumpSeq || 0) + 1;
        lh.bumpCooldown = packet.bump.isDash ? 0.35 : 0.25;
        let nx = typeof packet.bump.nx === 'number' ? packet.bump.nx : (player.x - sender.x);
        let nz = typeof packet.bump.nz === 'number' ? packet.bump.nz : (player.z - sender.z);
        const len = Math.hypot(nx, nz) || 1;
        nx /= len;
        nz /= len;
        lh.lastBumpedBy = from;
        lh.lastBumpedAt = elapsed;
        if (packet.bump.isDash) {
          player.dashTimer = 0;
          player.vx = nx * 25.0;
          player.vz = nz * 25.0;
          player.stunTimer = Math.max(player.stunTimer, 0.55);
          sound.playBump(true);
          spawnParticles(player.x, 0.65, player.z, 0x38BDF8, 12);
          spawnFloatPopup(player.x, player.z, 'SMASH!', 'bump');
        } else {
          player.vx = player.vx * 0.35 + nx * 8.5;
          player.vz = player.vz * 0.35 + nz * 8.5;
          player.stunTimer = Math.max(player.stunTimer, 0.14);
          sound.playBump(false);
        }
        sendLocalCoopStateNow(true);
      }

      if (prevAlive && !sender.alive) {
        if (!sender.survived) sender.survived = elapsed;
        markContenderEliminated(sender);
        if (sender.falling) {
          sender.fallTimer = 0;
          sender.vy = 2.4;
          spawnFloatPopup(sender.x, sender.z, 'RING OUT!', 'ringout');
          spawnParticles(sender.x, 0.4, sender.z, sender.color, 12, 3.5);
        } else {
          sender.grp.visible = false;
          spawnParticles(sender.x, 0.7, sender.z, sender.color, 18, 6.5);
        }
        if (
          coopSession.role === 'host' &&
          sender.falling &&
          sender.lastBumpedBy &&
          (elapsed - sender.lastBumpedAt) <= 3.5
        ) {
          const attacker = coopSession.humans.find((other) => other.username === sender.lastBumpedBy);
          if (attacker && attacker.username !== sender.username && attacker.isLocal) {
            attacker.ringOuts++;
            attacker.score += 100;
            player.ringOuts = attacker.ringOuts;
            player.score = attacker.score;
            document.getElementById('hud-ko').textContent = String(player.ringOuts);
            spawnFloatPopup(sender.x, sender.z, `${attacker.username} KO!`, 'ringout');
          }
        }
        updateRemoteHumanTag(sender);
        updateAliveHUD();
        if (coopSession.role === 'host') checkCoopAutoEnd();
      }

      if (coopSession.role === 'guest' && from === coopSession.room.host && typeof packet.elapsed === 'number' && introTimer <= 0) {
        const diff = packet.elapsed - elapsed;
        if (Math.abs(diff) > 0.35) {
          elapsed = Math.max(0, elapsed + diff * 0.15);
        }
      }

      const hasCoords = typeof packet.px === 'number' && typeof packet.pz === 'number';
      const nextBaseX = hasCoords ? packet.px : prev?.baseX;
      const nextBaseY = typeof packet.py === 'number' ? packet.py : (prev?.baseY || 0);
      const nextBaseZ = hasCoords ? packet.pz : prev?.baseZ;
      const nextBaseVx = hasCoords ? (typeof packet.pvx === 'number' ? packet.pvx : 0) : (prev?.baseVx || 0);
      const nextBaseVz = hasCoords ? (typeof packet.pvz === 'number' ? packet.pvz : 0) : (prev?.baseVz || 0);
      const hasPos = hasCoords || Boolean(prev?.hasPos);

      const posBuf = prev?.posBuf || [];
      let jitterDelay = typeof prev?.jitterDelay === 'number' ? prev.jitterDelay : 0.11;
      const nowLocalSec = performance.now() / 1000;
      if (hasCoords) {
        const prevRecv = sender.netRecvAt || 0;
        if (prevRecv > 0) {
          const inter = Math.max(0.02, Math.min(0.20, nowLocalSec - prevRecv));
          const curJ = typeof sender.jitterDelay === 'number' ? sender.jitterDelay : 0.068;
          sender.jitterDelay = Math.max(0.055, Math.min(0.11, curJ * 0.8 + inter * 1.15 * 0.2));
        }
        const nextBaseVy = typeof packet.pvy === 'number' ? packet.pvy : 0;
        if (!sender.interpBuf) sender.interpBuf = [];
        const isTeleport = !sender.netInit || Math.hypot(packet.px - sender.x, packet.pz - sender.z) > 7.0;
        if (isTeleport) {
          sender.x = packet.px;
          sender.y = nextBaseY;
          sender.z = packet.pz;
          sender.vx = nextBaseVx;
          sender.vz = nextBaseVz;
          sender.interpBuf = [];
          sender.netRenderT = nowLocalSec - 0.03;
          sender.netInit = true;
        }
        pushInterpSample(sender.interpBuf, {
          t: nowLocalSec,
          x: packet.px,
          y: nextBaseY,
          z: packet.pz,
          vx: nextBaseVx,
          vy: nextBaseVy,
          vz: nextBaseVz,
          rotY: typeof packet.rotY === 'number' ? packet.rotY : (sender.netRotY || 0)
        });
        sender.netX = packet.px;
        sender.netY = nextBaseY;
        sender.netZ = packet.pz;
        sender.netVx = nextBaseVx;
        sender.netVy = nextBaseVy;
        sender.netVz = nextBaseVz;
        sender.netRecvAt = nowLocalSec;
        sender.hasNetPos = true;
        if (typeof packet.rotY === 'number') sender.netRotY = packet.rotY;
      }

      coopSession.remoteInputs.set(from, {
        ...packet,
        hasPos,
        baseX: nextBaseX,
        baseY: nextBaseY,
        baseZ: nextBaseZ,
        baseVx: nextBaseVx,
        baseVz: nextBaseVz,
        recvAt: hasCoords ? elapsed : (prev?.recvAt || elapsed),
        lastSampleLocalAt: hasCoords ? nowLocalSec : prev?.lastSampleLocalAt,
        posBuf,
        renderT: prev?.renderT ?? null,
        jitterDelay,
        targetX: nextBaseX,
        targetZ: nextBaseZ
      });
    }

    function applyCoopSmash(msg) {
      if (!coopSession || coopSession.ended || !msg || !msg.eventId) return;
      if (coopSession.seenSmashIds && coopSession.seenSmashIds.has(msg.eventId)) return;
      if (coopSession.seenSmashIds) coopSession.seenSmashIds.add(msg.eventId);

      if (msg.target === coopSession.localUsername) {
        const lh = getLocalHuman();
        if (!lh || !lh.alive || lh.falling || (lh.bumpCooldown || 0) > 0) return;
        const attackerH = coopSession.humans.find((h) => h.username === msg.attacker);
        if (attackerH && isAlliedPair(attackerH.teamId, lh.teamId)) return;
        lh.bumpCooldown = 0.60;
        lh.lastBumpedBy = msg.attacker;
        lh.lastBumpedAt = elapsed;
        hitstopTimer = Math.max(hitstopTimer, 0.06);
        player.dashTimer = 0;
        player.vx = msg.nx * 24.0;
        player.vz = msg.nz * 24.0;
        player.stunTimer = Math.max(player.stunTimer, 0.50);
        sound.playBump(true);
        spawnShockwave(player.x, player.z, 0x38BDF8, 2.6);
        spawnParticles(player.x, 0.65, player.z, 0x38BDF8, 14);
        spawnFloatPopup(player.x, player.z, 'SMASH!', 'bump');
        sendLocalCoopStateNow(true);
      }
    }

    function applyCoopSnapshot(snapshot) {
      if (!coopSession || coopSession.role !== 'guest') return;
      if (coopSession.snapshotTarget && snapshot.tick < coopSession.snapshotTarget.tick) return;
      coopSession.snapshotTarget = snapshot;
    }

    function applyCoopMatchEnd(payload) {
      if (!coopSession || coopSession.ended) return;
      endCoopMatch(Boolean(payload.victory), Boolean(payload.bossSlain));
    }

    function syncCoopPlayers(activePlayers) {
      if (!coopSession || !Array.isArray(activePlayers)) return;
      const activeSet = new Set(activePlayers.map((p) => p.username));
      let changed = false;

      coopSession.humans.forEach((h) => {
        if (h.isLocal) return;
        if (!activeSet.has(h.username)) {
          if (h.alive || h.falling || (h.grp && h.grp.visible)) {
            h.alive = false;
            h.falling = false;
            if (!h.survived) h.survived = elapsed;
            markContenderEliminated(h);
            if (h.grp) {
              h.grp.visible = false;
              coopGroup.remove(h.grp);
            }
            if (h.tagEl) {
              h.tagEl.remove();
              h.tagEl = null;
            }
            coopSession.remoteInputs.delete(h.username);
            changed = true;
          }
        }
      });

      if (changed) {
        updateAliveHUD();
        checkCoopAutoEnd();
      }
    }

    function exitCoopMatch() {
      const saved = coopSession?.savedSoloConfig;
      disposeCoopRunners();
      coopSession = null;
      if (saved) {
        currentGameLevel = saved.tier;
        currentArenaLevel = saved.arenaLevel;
        currentBotLevel = saved.botLevel;
        applyTheme(saved.theme);
        applyOuterRingSize(getArenaLevelSpec(currentArenaLevel).outerR);
        playerMat.color.setHex(THEMES[currentThemeKey]?.playerColor || 0x38BDF8);
        setGameLevel(currentGameLevel, true);
        setArenaLevel(currentArenaLevel, false);
        setBotLevel(currentBotLevel);
      } else {
        playerMat.color.setHex(THEMES[currentThemeKey]?.playerColor || 0x38BDF8);
      }
      syncDailyThemeLockUI();
      renderDailyMetaUI();
      goToMenu();
    }

    function syncLocalHumanFromPlayer() {
      const lh = getLocalHuman();
      if (!lh) return;
      lh.x = player.x;
      lh.y = player.y;
      lh.z = player.z;
      lh.vx = player.vx;
      lh.vz = player.vz;
      lh.rotY = playerMesh.rotation.y;
      lh.shields = player.shields;
      lh.falling = player.falling;
      lh.dashTimer = player.dashTimer;
      lh.dashCooldown = player.dashCooldown;
      lh.stunTimer = player.stunTimer;
      lh.invulnTimer = player.invulnTimer;
      lh.grazes = player.grazes;
      lh.ringOuts = player.ringOuts;
      lh.score = player.score;
    }

    function updateRemoteHumanTag(h) {
      if (!h.tagEl) return;
      const shouldHide =
        (!h.alive && !h.falling) ||
        (h.isLocal && (povMode === 'first' || isLocalDecoyCloaked())) ||
        (!h.isLocal && Boolean(h.cloaked));
      if (shouldHide) {
        if (h._lastTagOpacity !== '0') {
          h.tagEl.style.opacity = '0';
          h._lastTagOpacity = '0';
        }
        return;
      }
      const tagY = h.isLocal ? 2.25 : 1.65;
      const pt = projectWorldToScreen(h.x, tagY + Math.max(0, h.y), h.z);
      if (!pt) {
        if (h._lastTagOpacity !== '0') {
          h.tagEl.style.opacity = '0';
          h._lastTagOpacity = '0';
        }
        return;
      }
      if (h._lastTagOpacity !== '1') {
        h.tagEl.style.opacity = '1';
        h._lastTagOpacity = '1';
      }
      h.tagEl.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      if (h._lastTagShields !== h.shields) {
        h._lastTagShields = h.shields;
        if (!h._pipEls) h._pipEls = Array.from(h.tagEl.querySelectorAll('.bot-pip'));
        for (let idx = 0; idx < h._pipEls.length; idx++) {
          h._pipEls[idx].classList.toggle('lost', idx >= h.shields);
        }
      }
    }

    function eliminateCoopHuman(h, isRingOut) {
      if (!h.alive) return;
      h.alive = false;
      h.survived = elapsed;
      markContenderEliminated(h);
      if (isRingOut) {
        h.falling = true;
        h.fallTimer = 0;
        h.vy = 2.4;
        const dOut = Math.hypot(h.x, h.z) || 1;
        h.vx = h.vx * 0.45 + (h.x / dOut) * 4.5;
        h.vz = h.vz * 0.45 + (h.z / dOut) * 4.5;
        spawnFloatPopup(h.x, h.z, 'RING OUT!', 'ringout');
        spawnParticles(h.x, 0.4, h.z, h.color, 12, 3.5);
      } else {
        h.falling = false;
        h.grp.visible = false;
        spawnParticles(h.x, 0.7, h.z, h.color, 18, 6.5);
      }
      if (isRingOut && h.lastBumpedBy && (elapsed - h.lastBumpedAt) <= 3.5) {
        const attacker = coopSession.humans.find((other) => other.username === h.lastBumpedBy);
        if (attacker && attacker.username !== h.username) {
          attacker.ringOuts++;
          attacker.score += 100;
          if (attacker.isLocal) {
            player.ringOuts = attacker.ringOuts;
            player.score = attacker.score;
            document.getElementById('hud-ko').textContent = player.ringOuts;
          }
          spawnFloatPopup(h.x, h.z, `${attacker.username} KO!`, 'ringout');
        }
      }
      updateRemoteHumanTag(h);
      updateAliveHUD();
      checkCoopAutoEnd();
    }

    function getCoopHazardState(hazardObj, username) {
      if (!hazardObj._coopState) hazardObj._coopState = new Map();
      let st = hazardObj._coopState.get(username);
      if (!st) {
        st = { grazed: false, hit: false, nearMiss: false, dashGrazed: false, grazeReset: 0 };
        hazardObj._coopState.set(username, st);
      }
      return st;
    }

    function damageCoopRemoteHuman(h, hazardObj = null, ignoreDash = false) {
      if (!h.alive || h.falling || h.invulnTimer > 0 || (!ignoreDash && h.dashTimer > 0)) return false;
      if (hazardObj) {
        const st = getCoopHazardState(hazardObj, h.username);
        if (st.hit || (!ignoreDash && st.dashGrazed)) return false;
        st.hit = true;
        st.nearMiss = false;
        st.grazed = true;
      }
      const clearNM = (arr) => {
        for (let i = 0; i < arr.length; i++) {
          const st = arr[i]._coopState?.get(h.username);
          if (st) st.nearMiss = false;
        }
      };
      clearNM(slams);
      clearNM(beams);
      clearNM(snipers);
      clearNM(projectiles);
      clearNM(zones);

      h.shields = Math.max(0, h.shields - 1);
      h.combo = 0;
      h.comboTimer = 0;
      h.invulnTimer = 0.95;
      spawnParticles(h.x, 0.65, h.z, h.color, 14);
      spawnFloatPopup(h.x, h.z, '-1 SHIELD!', 'hit');
      updateRemoteHumanTag(h);
      if (h.shields <= 0) {
        eliminateCoopHuman(h, false);
      }
      return true;
    }

    function grazeCoopRemoteHuman(h, hazardObj, viaDash = false) {
      if (coopSession && coopSession.isBrawl) return;
      if (!hazardObj || !h.alive || h.falling || h.invulnTimer > 0) return;
      const st = getCoopHazardState(hazardObj, h.username);
      if (st.grazed || st.hit) return;
      st.grazed = true;
      if (viaDash) st.dashGrazed = true;
      st.nearMiss = false;

      h.grazes++;
      h.combo = h.comboTimer > 0 ? h.combo + 1 : 1;
      h.comboTimer = 5.5;
      const pts = 35 + Math.min(6, h.combo - 1) * 10;
      h.score += pts;
      spawnShockwave(h.x, h.z, 0x38BDF8, 2.8);
      vfx.spawnSparks(h.x, 0.72, h.z, 0x38BDF8, 8, 3.8, 4.8, { themed: false });
    }

    function flushRemoteNearMiss(hazardObj) {
      if (!coopSession || coopSession.role !== 'host' || !hazardObj?._coopState) return;
      coopSession.humans.forEach((h) => {
        if (h.isLocal || !h.alive || h.falling) return;
        const st = hazardObj._coopState.get(h.username);
        if (st && st.nearMiss && !st.hit && !st.grazed) {
          grazeCoopRemoteHuman(h, hazardObj, false);
        }
      });
    }

    function stepCoopRemoteHuman(h, dt) {
      if (h.falling) {
        h.fallTimer += dt;
        h.vy -= 34 * dt;
        h.y += h.vy * dt;
        h.x += h.vx * dt;
        h.z += h.vz * dt;
        h.grp.visible = true;
        h.grp.position.set(h.x, h.y, h.z);
        h.mesh.rotation.x += dt * 9.5;
        h.mesh.rotation.z += dt * 7.5;
        if (h.y < -16 || h.fallTimer >= 1.0) {
          h.grp.visible = false;
          h.falling = false;
        }
        updateRemoteHumanTag(h);
        return;
      }
      if (!h.alive) {
        h.grp.visible = false;
        updateRemoteHumanTag(h);
        return;
      }

      if (h.dashCooldown > 0) h.dashCooldown = Math.max(0, h.dashCooldown - dt);
      if (h.invulnTimer > 0) h.invulnTimer = Math.max(0, h.invulnTimer - dt);
      if (h.comboTimer > 0) {
        h.comboTimer = Math.max(0, h.comboTimer - dt);
        if (h.comboTimer === 0) h.combo = 0;
      }
      if (h.stunTimer > 0) h.stunTimer = Math.max(0, h.stunTimer - dt);
      if (h.bumpCooldown > 0) h.bumpCooldown = Math.max(0, h.bumpCooldown - dt);
      if (h.dashTimer > 0) h.dashTimer = Math.max(0, h.dashTimer - dt);

      h.prevX = h.x;
      h.prevZ = h.z;
      const sdt = Math.min(dt, 0.05);
      if (h.hasNetPos) {
        const nowSec = performance.now() / 1000;
        const jDelay = typeof h.jitterDelay === 'number' ? h.jitterDelay : 0.068;
        const targetRenderT = nowSec - jDelay;
        if (typeof h.netRenderT !== 'number' || Math.abs(targetRenderT - h.netRenderT) > 0.35) {
          h.netRenderT = targetRenderT;
        } else {
          h.netRenderT += sdt + (targetRenderT - h.netRenderT) * Math.min(1, sdt * 6.0);
        }
        const samp = (h.interpBuf && h.interpBuf.length > 0) ? sampleEntityBuffer(h.interpBuf, h.netRenderT) : null;
        const tx = samp ? samp.x : h.netX;
        const ty = samp ? samp.y : (h.netY || 0);
        const tz = samp ? samp.z : h.netZ;
        const blend = 1 - Math.exp(-26 * sdt);
        h.x += (tx - h.x) * blend;
        h.y += (ty - h.y) * blend;
        h.z += (tz - h.z) * blend;
        h.vx = (h.x - h.prevX) / Math.max(sdt, 1e-4);
        h.vz = (h.z - h.prevZ) / Math.max(sdt, 1e-4);
      } else {
        if (h.stunTimer > 0) {
          h.vx *= Math.pow(0.14, sdt);
          h.vz *= Math.pow(0.14, sdt);
        } else if ((h.inputMoveX || 0) !== 0 || (h.inputMoveZ || 0) !== 0) {
          const targetVx = h.inputMoveX * 14.2;
          const targetVz = h.inputMoveZ * 14.2;
          h.vx += (targetVx - h.vx) * Math.min(1, sdt * 15);
          h.vz += (targetVz - h.vz) * Math.min(1, sdt * 15);
        } else {
          h.vx *= Math.pow(0.005, sdt);
          h.vz *= Math.pow(0.005, sdt);
        }
        h.x += h.vx * sdt;
        h.z += h.vz * sdt;
      }

      h.grp.visible = !h.cloaked;
      h.grp.position.set(h.x, h.y, h.z);
      const sp = Math.hypot(h.vx, h.vz);
      if (h.mesh.userData) {
        h.mesh.userData.spd = sp;
        if (h.mesh.userData.r) animRunner(h.mesh.userData.r, elapsed, Math.min(1, sp / 3));
      }
      if (h.dashTimer > 0) h.mesh.rotation.y += sdt * 18;
      else if (sp > 0.65) {
        const targetYaw = Math.atan2(h.vx, h.vz);
        const dRot = Math.atan2(Math.sin(targetYaw - h.mesh.rotation.y), Math.cos(targetYaw - h.mesh.rotation.y));
        h.mesh.rotation.y += dRot * (1 - Math.exp(-16 * sdt));
      } else if (typeof h.netRotY === 'number') {
        const dRot = Math.atan2(Math.sin(h.netRotY - h.mesh.rotation.y), Math.cos(h.netRotY - h.mesh.rotation.y));
        h.mesh.rotation.y += dRot * (1 - Math.exp(-16 * sdt));
      }
      h.rotY = h.mesh.rotation.y;
      if (h.mat) {
        if (h.absorbing) { h.mat.emissive.setHex(0xA78BFA); h.mat.emissiveIntensity = 0.72 + Math.sin(elapsed * 14) * 0.2; }
        else if (h.surfing) { h.mat.emissive.setHex(0xF97316); h.mat.emissiveIntensity = 0.65; }
        else if (h.overclocked) { h.mat.emissive.setHex(0x22C55E); h.mat.emissiveIntensity = 0.65; }
        else if (h.anchored) { h.mat.emissive.setHex(0xFACC15); h.mat.emissiveIntensity = 0.55; }
        else { h.mat.emissive.setHex(0x000000); h.mat.emissiveIntensity = 0; }
      }
      if (h.whipArmTimer > 0 && h.mesh.userData && h.mesh.userData.r) {
        h.whipArmTimer = Math.max(0, h.whipArmTimer - sdt);
        h.mesh.userData.r.armL.rotation.x = -1.38;
        h.mesh.userData.r.armR.rotation.x = -1.38;
      }
      h.mesh.visible = h.invulnTimer > 0 ? (Math.floor(elapsed * 22) % 2 === 0) : true;
      updateRemoteHumanTag(h);
    }

    function syncPlayerFromLocalHuman(h) {
      player.x = h.x;
      player.z = h.z;
      player.vx = h.vx;
      player.vz = h.vz;
      player.stunTimer = h.stunTimer;
      player.dashTimer = h.dashTimer;
      playerGroup.position.set(player.x, Math.max(0, player.y), player.z);
    }

    function collideHumanPair(a, b) {
      if (!a.alive || !b.alive || a.falling || b.falling) return;
      if (isAlliedPair(a.teamId, b.teamId)) return;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const minDist = PLAYER_RADIUS * 2;
      if (dist >= minDist) return;

      const nx = dx / dist;
      const nz = dz / dist;
      const ov = (minDist - dist) * 0.5;
      a.x -= nx * ov; a.z -= nz * ov;
      b.x += nx * ov; b.z += nz * ov;
      a.lastBumpedBy = b.username; a.lastBumpedAt = elapsed;
      b.lastBumpedBy = a.username; b.lastBumpedAt = elapsed;

      if (a.bumpCooldown <= 0 && b.bumpCooldown <= 0) {
        if (a.dashTimer > 0 && b.dashTimer > 0) {
          a.bumpCooldown = 0.28; b.bumpCooldown = 0.28;
          a.dashTimer = 0; b.dashTimer = 0;
          applyAuthoritativePush(a, -nx * 16.5, -nz * 16.5, 0.22);
          applyAuthoritativePush(b, nx * 16.5, nz * 16.5, 0.22);
          sound.playBump(true);
          spawnParticles((a.x + b.x) * 0.5, 0.65, (a.z + b.z) * 0.5, 0xFACC15, 14);
        } else if (a.dashTimer > 0) {
          a.bumpCooldown = 0.28;
          b.bumpCooldown = 0.28;
          applyAuthoritativePush(b, nx * 25.0, nz * 25.0, 0.55);
          a.score += 30;
          sound.playBump(true);
          spawnParticles((a.x + b.x) * 0.5, 0.65, (a.z + b.z) * 0.5, 0x38BDF8, 12);
          spawnFloatPopup(b.x, b.z, 'SMASH!', 'bump');
        } else if (b.dashTimer > 0) {
          a.bumpCooldown = 0.28;
          b.bumpCooldown = 0.28;
          applyAuthoritativePush(a, -nx * 25.0, -nz * 25.0, 0.55);
          b.score += 30;
          sound.playBump(true);
          spawnParticles((a.x + b.x) * 0.5, 0.65, (a.z + b.z) * 0.5, 0x38BDF8, 12);
          spawnFloatPopup(a.x, a.z, 'SMASH!', 'bump');
        } else {
          a.bumpCooldown = 0.22; b.bumpCooldown = 0.22;
          const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
          const push = Math.max(6.8, Math.min(11.5, Math.max(0, rel) * 0.55 + 6.8));
          applyAuthoritativePush(a, a.vx * 0.35 - nx * push, a.vz * 0.35 - nz * push, 0.14);
          applyAuthoritativePush(b, b.vx * 0.35 + nx * push, b.vz * 0.35 + nz * push, 0.14);
          sound.playBump(false);
        }
      }

      if (a.isLocal) syncPlayerFromLocalHuman(a);
      else a.grp.position.set(a.x, 0, a.z);
      if (b.isLocal) syncPlayerFromLocalHuman(b);
      else b.grp.position.set(b.x, 0, b.z);
    }

    function collideRemoteHumanWithBots(h, prof) {
      if (!h.alive || h.falling) return;
      const minDist = PLAYER_RADIUS + BOT_RADIUS;
      bots.forEach((b) => {
        if (!b.alive || b.falling) return;
        if (isAlliedPair(h.teamId, b.teamId)) return;
        const dx = b.x - h.x;
        const dz = b.z - h.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        if (dist < minDist) {
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          b.x += nx * overlap * 0.55;
          b.z += nz * overlap * 0.55;
          h.x -= nx * overlap * 0.45;
          h.z -= nz * overlap * 0.45;
          b.lastBumpedByUsername = h.username;
          b.lastBumpedByHumanAt = elapsed;
          if (b.bumpCooldown <= 0) {
            if (h.dashTimer > 0 && b.dashTimer > 0) {
              b.bumpCooldown = 0.28; b.dashTimer = 0;
              b.vx = nx * 16.5; b.vz = nz * 16.5;
              b.stunTimer = 0.22;
              applyAuthoritativePush(h, -nx * 16.5, -nz * 16.5, 0.22);
            } else if (h.dashTimer > 0) {
              b.bumpCooldown = 0.28;
              b.vx = nx * 25.0; b.vz = nz * 25.0;
              b.stunTimer = 0.55;
              h.score += 30;
            } else if (b.dashTimer > 0) {
              b.bumpCooldown = 0.36; b.dashTimer = 0;
              applyAuthoritativePush(h, -nx * prof.shovePower, -nz * prof.shovePower, prof.shoveStun);
            } else {
              b.bumpCooldown = 0.24;
              const relApproach = (h.vx - b.vx) * nx + (h.vz - b.vz) * nz;
              const pushSpd = Math.max(5.5, Math.min(11.5, Math.max(0, relApproach) * 0.55 + 6.5));
              b.vx = b.vx * 0.35 + nx * pushSpd; b.vz = b.vz * 0.35 + nz * pushSpd;
              applyAuthoritativePush(h, h.vx * 0.35 - nx * pushSpd, h.vz * 0.35 - nz * pushSpd, 0.14);
            }
          }
          b.grp.position.set(b.x, 0, b.z);
          h.grp.position.set(h.x, 0, h.z);
        }
      });
    }

    function checkHazardsOnRemoteHumans(dt) {
      if (!coopSession) return;
      const remoteHumans = coopSession.humans.filter((h) => !h.isLocal && h.alive && !h.falling);
      if (remoteHumans.length === 0) return;

      for (let hi = 0; hi < remoteHumans.length; hi++) {
        const h = remoteHumans[hi];
        for (let i = 0; i < slams.length; i++) {
          const s = slams[i];
          if (s.age >= s.telegraphDur && s.age < s.telegraphDur + s.activeDur) {
            const st = getCoopHazardState(s, h.username);
            const d = Math.hypot(h.x - s.x, h.z - s.z);
            if (d < s.radius + PLAYER_RADIUS * 0.45) {
              if (h.dashTimer > 0) grazeCoopRemoteHuman(h, s, true);
              else damageCoopRemoteHuman(h, s, false);
            } else if (d < s.radius + GRAZE_EXTRA && !st.hit && h.invulnTimer <= 0) {
              st.nearMiss = true;
            }
          }
        }
        for (let i = 0; i < beams.length; i++) {
          const bm = beams[i];
          const st = getCoopHazardState(bm, h.username);
          if (st.grazeReset > 0) st.grazeReset -= dt;
          if (st.grazeReset <= 0) {
            st.grazed = false;
            st.hit = false;
          }
          if (bm.age >= bm.warmup) {
            const d = distPointToRay(h.x, h.z, bm.angle, bm.len);
            const ds = distSegmentToRay(h.prevX, h.prevZ, h.x, h.z, bm.angle, bm.len);
            if (Math.min(d, ds) < 0.36 + PLAYER_RADIUS * 0.5) {
              st.nearMiss = false;
              if (damageCoopRemoteHuman(h, bm, true)) st.grazeReset = 0.65;
            } else if (d < 0.36 + GRAZE_EXTRA && !st.hit && h.invulnTimer <= 0) {
              st.nearMiss = true;
            } else if (st.nearMiss && !st.hit && !st.grazed) {
              grazeCoopRemoteHuman(h, bm, false);
              st.grazeReset = 0.45;
            }
          }
        }
        for (let i = 0; i < snipers.length; i++) {
          const sn = snipers[i];
          if (sn.age >= sn.telegraph && sn.age < sn.telegraph + sn.activeDur) {
            const st = getCoopHazardState(sn, h.username);
            const d = distPointToRay(h.x, h.z, sn.ang, sn.len);
            if (d < 0.38 + PLAYER_RADIUS * 0.5) {
              if (h.dashTimer > 0) grazeCoopRemoteHuman(h, sn, true);
              else damageCoopRemoteHuman(h, sn, false);
            } else if (d < 0.38 + GRAZE_EXTRA && !st.hit && h.invulnTimer <= 0) {
              st.nearMiss = true;
            }
          }
        }
        for (let i = 0; i < projectiles.length; i++) {
          const pr = projectiles[i];
          const st = getCoopHazardState(pr, h.username);
          const d = Math.hypot(h.x - pr.x, h.z - pr.z);
          if (d < (pr.hitR || 0.40) + PLAYER_RADIUS * 0.55) {
            if (h.dashTimer > 0) grazeCoopRemoteHuman(h, pr, true);
            else damageCoopRemoteHuman(h, pr, false);
          } else if (d < (pr.hitR || 0.40) + GRAZE_EXTRA && !st.hit && h.invulnTimer <= 0) {
            st.nearMiss = true;
          } else if (st.nearMiss && !st.hit && !st.grazed) {
            grazeCoopRemoteHuman(h, pr, false);
          }
        }
        for (let i = 0; i < zones.length; i++) {
          const zn = zones[i];
          const armTime = zn.kind === 'tax' ? 0.65 : 0.55;
          if (zn.age > armTime && zn.age < zn.dur - 0.15) {
            const st = getCoopHazardState(zn, h.username);
            const d = Math.hypot(h.x - zn.x, h.z - zn.z);
            if (d < zn.radius + PLAYER_RADIUS * 0.25) {
              if (h.dashTimer > 0) grazeCoopRemoteHuman(h, zn, true);
              else damageCoopRemoteHuman(h, zn, false);
            } else if (d < zn.radius + GRAZE_EXTRA && !st.hit && h.invulnTimer <= 0) {
              st.nearMiss = true;
            } else if (st.nearMiss && !st.hit && !st.grazed) {
              grazeCoopRemoteHuman(h, zn, false);
            }
          }
        }
      }
    }

    function broadcastCoopSnapshot(nowMs) {
      if (!coopSession || coopSession.role !== 'host' || typeof hooks.onCoopSnapshot !== 'function') return;
      if (nowMs - coopSession.lastSnapshotSentMs < 80) return;
      coopSession.lastSnapshotSentMs = nowMs;
      coopSession.tick++;

      const snap = {
        tick: coopSession.tick,
        elapsed: Number(elapsed.toFixed(3)),
        introTimer: Number(introTimer.toFixed(3)),
        bossHp: Number(boss.hp.toFixed(2)),
        bossMaxHp: boss.maxHp,
        bossFlash: Number(boss.flash.toFixed(2)),
        rings: ringObjs.map((r) => ({
          id: r.id,
          state: r.state,
          y: Number(r.grp.position.y.toFixed(2)),
          visible: r.grp.visible
        })),
        humans: coopSession.humans.map((h) => ({
          username: h.username,
          x: Number(h.x.toFixed(3)),
          y: Number(h.y.toFixed(3)),
          z: Number(h.z.toFixed(3)),
          vx: Number(h.vx.toFixed(2)),
          vz: Number(h.vz.toFixed(2)),
          rotY: Number((h.rotY || 0).toFixed(3)),
          shields: h.shields,
          alive: h.alive,
          falling: h.falling,
          dashing: h.dashTimer > 0,
          invuln: h.invulnTimer > 0,
          stunned: h.stunTimer > 0,
          stunSeq: h.stunSeq || 0,
          pushVx: Number((h.pushVx || 0).toFixed(2)),
          pushVz: Number((h.pushVz || 0).toFixed(2)),
          pushDur: Number((h.pushDur || 0).toFixed(3)),
          grazes: h.grazes,
          ringOuts: h.ringOuts,
          score: h.score
        })),
        bots: bots.map((b, idx) => ({
          idx,
          name: b.name,
          color: b.color,
          x: Number(b.x.toFixed(3)),
          y: Number(b.y.toFixed(3)),
          z: Number(b.z.toFixed(3)),
          vx: Number(b.vx.toFixed(2)),
          vz: Number(b.vz.toFixed(2)),
          rotY: Number((b.mesh?.rotation?.y || 0).toFixed(3)),
          shields: b.shields,
          alive: b.alive,
          falling: b.falling,
          dashing: b.dashTimer > 0,
          windup: b.windupTimer > 0,
          hitFlash: b.hitFlash > 0
        })),
        beams: beams.map((bm) => ({
          id: bm.id,
          angle: Number(bm.angle.toFixed(4)),
          baseSpeed: bm.baseSpeed,
          len: bm.len,
          age: Number(bm.age.toFixed(3)),
          warmup: bm.warmup
        })),
        slams: slams.map((s) => ({
          id: s.id,
          x: Number(s.x.toFixed(2)),
          z: Number(s.z.toFixed(2)),
          radius: Number(s.radius.toFixed(2)),
          age: Number(s.age.toFixed(3)),
          telegraphDur: s.telegraphDur,
          activeDur: s.activeDur,
          impacted: s.impacted
        })),
        snipers: snipers.map((sn) => ({
          id: sn.id,
          ang: Number(sn.ang.toFixed(4)),
          len: sn.len,
          age: Number(sn.age.toFixed(3)),
          telegraph: sn.telegraph,
          activeDur: sn.activeDur,
          fired: sn.fired
        })),
        projectiles: projectiles.slice(0, 64).map((pr) => ({
          id: pr.id,
          x: Number(pr.x.toFixed(2)),
          z: Number(pr.z.toFixed(2)),
          vx: Number(pr.vx.toFixed(2)),
          vz: Number(pr.vz.toFixed(2)),
          hitR: pr.hitR || 0.44,
          kind: pr.kind || 'orb',
          isDown: Boolean(pr.isDown)
        })),
        zones: zones.map((zn) => ({
          id: zn.id,
          x: Number(zn.x.toFixed(2)),
          z: Number(zn.z.toFixed(2)),
          radius: zn.radius,
          age: Number(zn.age.toFixed(3)),
          dur: zn.dur,
          kind: zn.kind
        }))
      };

      hooks.onCoopSnapshot(coopSession.roomId, snap);
    }

    function sendLocalCoopStateNow(force = false) {
      if (!coopSession || typeof hooks.onCoopInput !== 'function') return;
      let kx = 0, kz = 0;
      if (keys['KeyW'] || keys['ArrowUp']) kz -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) kz += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) kx -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) kx += 1;
      let moveX = 0, moveZ = 0;
      if (kx !== 0 || kz !== 0) {
        const wmv = screenInputToWorld(kx, kz);
        const kl = Math.hypot(wmv.wx, wmv.wz) || 1;
        moveX = Number((wmv.wx / kl).toFixed(2));
        moveZ = Number((wmv.wz / kl).toFixed(2));
      }
      const nowMs = performance.now();
      if (!force && nowMs - coopSession.lastInputSentMs < 33) return;

      const dashFlag = coopSession.pendingDash || player.dashTimer > 0;
      const bumpPayload = coopSession.pendingBump;
      const lhCheck = getLocalHuman();
      const aliveNow = lhCheck ? lhCheck.alive : true;
      const cloakedNow = isLocalDecoyCloaked();
      const rotNow = playerMesh.rotation.y || 0;
      if (
        !force &&
        !dashFlag &&
        !bumpPayload &&
        moveX === 0 &&
        moveZ === 0 &&
        Math.abs(player.x - (coopSession._lastSentPx ?? 9999)) < 0.01 &&
        Math.abs(player.y - (coopSession._lastSentPy ?? 9999)) < 0.01 &&
        Math.abs(player.z - (coopSession._lastSentPz ?? 9999)) < 0.01 &&
        Math.abs(rotNow - (coopSession._lastSentRot ?? 9999)) < 0.025 &&
        coopSession._lastSentAlive === aliveNow &&
        coopSession._lastSentShields === player.shields &&
        coopSession._lastSentCloaked === cloakedNow &&
        nowMs - coopSession.lastInputSentMs < 240
      ) {
        return;
      }

      coopSession._lastSentPx = player.x;
      coopSession._lastSentPy = player.y;
      coopSession._lastSentPz = player.z;
      coopSession._lastSentRot = rotNow;
      coopSession._lastSentAlive = aliveNow;
      coopSession._lastSentShields = player.shields;
      coopSession._lastSentCloaked = cloakedNow;
      coopSession.lastMoveX = moveX;
      coopSession.lastMoveZ = moveZ;
      coopSession.inputSeq++;
      coopSession.pendingDash = false;
      coopSession.pendingBump = null;
      coopSession.lastInputSentMs = nowMs;

      const lh = getLocalHuman();
      const packet = {
        seq: coopSession.inputSeq,
        tx: 0,
        tz: 0,
        px: Number(player.x.toFixed(3)),
        py: Number(player.y.toFixed(3)),
        pz: Number(player.z.toFixed(3)),
        pvx: Number((player.vx || 0).toFixed(2)),
        pvy: Number((player.vy || 0).toFixed(2)),
        pvz: Number((player.vz || 0).toFixed(2)),
        rotY: Number((playerMesh.rotation.y || 0).toFixed(3)),
        shields: player.shields,
        alive: lh ? lh.alive : true,
        falling: lh ? lh.falling : Boolean(player.falling),
        grazes: player.grazes,
        ringOuts: player.ringOuts,
        score: player.score,
        elapsed: Number(elapsed.toFixed(3)),
        moveX,
        moveZ,
        usingKeys: moveX !== 0 || moveZ !== 0,
        dash: dashFlag,
        cloaked: cloakedNow,
        surfing: Boolean(brawlSession && brawlSession.meteorTimer > 0),
        absorbing: Boolean(brawlSession && brawlSession.reflectTimer > 0),
        anchored: Boolean(brawlSession && brawlSession.anchorTimer > 0),
        overclocked: Boolean(brawlSession && brawlSession.overclockTimer > 0),
        weaponId: brawlSession && brawlSession.weapon ? brawlSession.weapon : null,
        sentAtMs: Math.round(nowMs)
      };
      if (bumpPayload) packet.bump = bumpPayload;
      hooks.onCoopInput(coopSession.roomId, packet);
    }

    function sendGuestInputNow() {
      sendLocalCoopStateNow(false);
    }

    function reconcileHazardList(existingList, snapItems, disposeFn, createFn, updateFn) {
      const snapIds = new Set();
      for (let i = 0; i < snapItems.length; i++) snapIds.add(snapItems[i].id);
      const byId = new Map();
      for (let i = 0; i < existingList.length; i++) {
        const item = existingList[i];
        if (snapIds.has(item.id)) byId.set(item.id, item);
        else disposeFn(item);
      }
      const nextList = [];
      for (let i = 0; i < snapItems.length; i++) {
        const snapItem = snapItems[i];
        let item = byId.get(snapItem.id);
        if (!item) {
          item = createFn(snapItem);
          item.id = snapItem.id;
        }
        updateFn(item, snapItem);
        nextList.push(item);
      }
      return nextList;
    }

    function reconcileGuestHazards(snap, dt) {
      // Beams
      beams = reconcileHazardList(
        beams,
        snap.beams,
        disposeBeam,
        (sb) => {
          spawnBeam(sb.angle, sb.baseSpeed);
          return beams.pop();
        },
        (bm, sb) => {
          const dAng = Math.atan2(Math.sin(sb.angle - bm.angle), Math.cos(sb.angle - bm.angle));
          if (Math.abs(dAng) < 0.45) bm.angle += dAng * 0.35;
          else bm.angle = sb.angle;
          bm.age = sb.age;
          const active = bm.age >= bm.warmup;
          bm.mat.opacity = active ? 0.96 : 0.3 + Math.sin(bm.age * 18) * 0.15;
          bm.coreMesh.visible = active;
          bm.outer.visible = !active;
          if (active) updateBeamStream(bm.coreMesh, bm.age);
          const beamWallHit = active
            ? getTectonicWallBlock(0, 0, Math.cos(bm.angle) * bm.len, Math.sin(bm.angle) * bm.len)
            : null;
          const effLen = beamWallHit ? Math.max(1.2, beamWallHit.hitT * bm.len) : bm.len;
          positionBeamMesh(bm, effLen, active, true);
        }
      );

      // Slams
      slams = reconcileHazardList(
        slams,
        snap.slams,
        disposeSlam,
        (ss) => {
          spawnSlam(ss.x, ss.z, ss.radius, ss.telegraphDur);
          return slams.pop();
        },
        (s, ss) => {
          s.x = ss.x; s.z = ss.z;
          if (Math.abs(ss.age - s.age) < 0.25) s.age += (ss.age - s.age) * 0.45;
          else s.age = ss.age;
          s.grp.position.set(ss.x, 0.08, ss.z);
          if (s.age < ss.telegraphDur) {
            const p = Math.min(1, s.age / ss.telegraphDur);
            s.fill.scale.set(p, p, 1);
            s.fillMat.opacity = 0.22 + p * 0.32;
            if (s.age > ss.telegraphDur * 0.72) {
              s.outerMat.color.setHex(Math.floor(s.age * 24) % 2 === 0 ? 0xFFFFFF : (SLAM_THEME_COLORS[currentThemeKey]?.outer || 0xE11D48));
            }
          } else {
            if (!s.impacted && ss.impacted) {
              s.impacted = true;
              const sc = SLAM_THEME_COLORS[currentThemeKey] || { outer: 0xE11D48, fill: 0xF43F5E };
              spawnShockwave(s.x, s.z, sc.outer, s.radius * 1.45);
              spawnParticles(s.x, 0.35, s.z, sc.fill, 12, 5.8);
            }
            s.fill.scale.set(1, 1, 1);
            s.fillMat.opacity = 0.92;
          }
        }
      );

      // Snipers
      snipers = reconcileHazardList(
        snipers,
        snap.snipers,
        disposeSniper,
        (ss) => {
          spawnSniper(Math.cos(ss.ang) * 5, Math.sin(ss.ang) * 5, ss.telegraph);
          return snipers.pop();
        },
        (sn, ss) => {
          sn.ang = ss.ang;
          if (!ss.fired && Math.abs(ss.age - sn.age) < 0.25) sn.age += (ss.age - sn.age) * 0.45;
          else sn.age = ss.age;
          const snStart = currentThemeKey === 'slate' ? SLATE_DAIS_RIM_R : 0;
          const snDist = Math.max(1.0, sn.len - snStart);
          const snMid = snStart + snDist * 0.5;
          sn.mesh.scale.z = snDist / 13.8;
          sn.mesh.position.set(Math.cos(ss.ang) * snMid, 0.56, Math.sin(ss.ang) * snMid);
          sn.mesh.rotation.y = -ss.ang + Math.PI / 2;
          if (!ss.fired) {
            sn.mesh.visible = true;
            if (sn.fx) { hazardGroup.remove(sn.fx); sn.fx = null; }
            sn.mat.opacity = 0.35 + Math.min(1, ss.age / ss.telegraph) * 0.5;
          } else {
            if (!sn.fired) {
              sn.fired = true;
              sound.playSniperSnap();
              sn.mesh.visible = false;
              sn.fx = buildSecondaryBeamStream(sn.len);
              sn.fx.scale.set(1.35, 1.35, 1.0);
              sn.fx.position.copy(sn.mesh.position);
              sn.fx.rotation.y = sn.mesh.rotation.y;
              hazardGroup.add(sn.fx);
            }
            if (sn.fx) updateSecondaryBeamStream(sn.fx, sn.age * 2.5);
          }
        }
      );

      // Projectiles
      projectiles = reconcileHazardList(
        projectiles,
        snap.projectiles,
        (pr) => { hazardGroup.remove(pr.mesh); },
        (sp) => {
          let m;
          let spin = true;
          const ang = Math.atan2(sp.vz, sp.vx);
          if (sp.kind === 'arrow') {
            const isDown = Boolean(sp.isDown);
            m = makeSlateArrowMesh(isDown);
            m.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang));
            spin = false;
          } else if (sp.kind === 'paper') {
            m = makePaperSheetMesh();
            m.rotation.y = -ang + Math.PI / 2;
            spin = false;
          } else {
            m = makeBurstMesh();
            if (currentThemeKey === 'sunset') m.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang));
            spin = currentThemeKey !== 'slate' && currentThemeKey !== 'sunset';
          }
          m.position.set(sp.x, sp.kind === 'paper' ? 0.62 : 0.6, sp.z);
          hazardGroup.add(m);
          return { x: sp.x, z: sp.z, vx: sp.vx, vz: sp.vz, hitR: sp.hitR, kind: sp.kind || 'orb', mesh: m, spin };
        },
        (pr, sp) => {
          pr.vx = sp.vx;
          pr.vz = sp.vz;
          if (Math.hypot(sp.x - pr.x, sp.z - pr.z) < 2.2) {
            pr.x += (sp.x - pr.x) * 0.4;
            pr.z += (sp.z - pr.z) * 0.4;
          } else {
            pr.x = sp.x;
            pr.z = sp.z;
          }
          pr.mesh.position.set(pr.x, pr.kind === 'paper' ? 0.62 : 0.6, pr.z);
        }
      );

      // Zones
      zones = reconcileHazardList(
        zones,
        snap.zones,
        disposeZone,
        (sz) => {
          spawnZone(sz.x, sz.z, sz.radius, sz.dur, sz.kind);
          return zones.pop();
        },
        (zn, sz) => {
          zn.x = sz.x; zn.z = sz.z;
          if (Math.abs(sz.age - zn.age) < 0.25) zn.age += (sz.age - zn.age) * 0.45;
          else zn.age = sz.age;
          zn.grp.position.set(sz.x, 0.09, sz.z);
          const armTime = sz.kind === 'tax' ? 0.65 : 0.55;
          const fade = Math.max(0, 1 - sz.age / sz.dur);
          zn.fillMat.opacity = (sz.age < armTime ? 0.25 : (sz.kind === 'tax' ? 0.50 : 0.56)) * fade;
          zn.rimMat.opacity = 0.98 * fade;
          if (sz.kind === 'tax') {
            zn.rimMat.color.setHex(sz.age < armTime ? (Math.floor(sz.age * 20) % 2 === 0 ? 0xFFFFFF : 0x0EA5E9) : 0xEF4444);
            if (zn.marker) {
              const armed = sz.age > armTime && sz.age < sz.dur - 0.15;
              zn.marker.rotation.y += dt * (armed ? 7.5 : 4.0);
              zn.marker.position.y = 0.42 + Math.sin(sz.age * 5) * 0.1;
            }
          } else if (sz.kind === 'ember') {
            zn.rimMat.color.setHex(sz.age < armTime ? (Math.floor(sz.age * 20) % 2 === 0 ? 0xFFFFFF : 0xFACC15) : 0xFF4500);
          }
        }
      );
    }

    function extrapolateGuestHazards(rawDt, pace) {
      beams.forEach((bm) => {
        bm.age += rawDt;
        bm.angle += bm.baseSpeed * pace * rawDt;
        const active = bm.age >= bm.warmup;
        bm.mat.opacity = active ? 0.96 : 0.3 + Math.sin(bm.age * 18) * 0.15;
        bm.coreMesh.visible = active;
        bm.outer.visible = !active;
        if (active) updateBeamStream(bm.coreMesh, bm.age);
        const beamWallHit = active
          ? getTectonicWallBlock(0, 0, Math.cos(bm.angle) * bm.len, Math.sin(bm.angle) * bm.len)
          : null;
        const effLen = beamWallHit ? Math.max(1.2, beamWallHit.hitT * bm.len) : bm.len;
        positionBeamMesh(bm, effLen, active, bm === beams[0]);
      });
      slams.forEach((s) => {
        s.age += rawDt;
        if (s.age < s.telegraphDur) {
          const p = Math.min(1, s.age / s.telegraphDur);
          s.fill.scale.set(p, p, 1);
          s.fillMat.opacity = 0.22 + p * 0.32;
        }
      });
      snipers.forEach((sn) => {
        sn.age += rawDt;
        if (sn.fx) updateSecondaryBeamStream(sn.fx, sn.age * 2.5);
      });
      projectiles.forEach((pr) => {
        pr.x += (pr.vx || 0) * rawDt;
        pr.z += (pr.vz || 0) * rawDt;
        pr.mesh.position.set(pr.x, pr.kind === 'paper' ? 0.62 : 0.6, pr.z);
        if (currentThemeKey === 'slate') {
          pr.mesh.rotation.z = 0; // Keep Option C stealth delta wings level & wide!
          animateSlateMissile(pr.mesh, elapsed + (pr.id || 0) * 0.13, pr.id || 0);
        } else if (currentThemeKey === 'sunset' && pr.kind !== 'paper' && pr.kind !== 'arrow') {
          pr.mesh.rotation.z += rawDt * 11;
        } else if (pr.spin !== false) {
          pr.mesh.rotation.y += rawDt * 7;
          if (currentThemeKey === 'forest' || currentThemeKey === 'city') pr.mesh.rotation.z += rawDt * 5;
        }
      });
    }

    function stepCoopGuest(rawDt, nowMs) {
      if (!coopSession) return;
      const nowSec = nowMs / 1000;
      if (nowMs - coopSession.lastInputSentMs >= 50 || coopSession.pendingDash || coopSession.pendingBump) {
        sendGuestInputNow();
      }

      if (player.comboTimer > 0) {
        player.comboTimer = Math.max(0, player.comboTimer - rawDt);
        if (player.comboTimer === 0) player.combo = 0;
      }

      const snap = coopSession.snapshotTarget;
      const localHuman = getLocalHuman();
      const hasNewSnap = Boolean(snap && snap.tick !== coopSession.lastAppliedSnapTick);

      // Apply authoritative state deltas only once per incoming snapshot tick
      if (hasNewSnap) {
        if (coopSession.lastSnapRecvSec > 0) {
          const inter = Math.max(0.05, Math.min(0.35, nowSec - coopSession.lastSnapRecvSec));
          const prevJit = typeof coopSession.guestJitterDelay === 'number' ? coopSession.guestJitterDelay : 0.13;
          coopSession.guestJitterDelay = Math.max(0.10, Math.min(0.24, prevJit * 0.85 + Math.min(0.24, inter * 1.1) * 0.15));
        }
        coopSession.lastAppliedSnapTick = snap.tick;
        coopSession.lastSnapRecvSec = nowSec;
        elapsed = snap.elapsed;
        introTimer = snap.introTimer;
        boss.hp = snap.bossHp;
        boss.flash = Math.max(boss.flash, snap.bossFlash || 0);
        const bhfS = document.getElementById('boss-hp-fill');
        if (bhfS) bhfS.style.width = `${(boss.hp / boss.maxHp) * 100}%`;

        const introEl = document.getElementById('intro-banner');
        if (introTimer > 0) {
          let step = -1;
          if (introTimer > 1.25) step = 3;
          else if (introTimer > 0.85) step = 2;
          else if (introTimer > 0.45) step = 1;
          else if (introTimer > 0) step = 0;
          if (step >= 0 && step !== lastCountdownStep) {
            lastCountdownStep = step;
            introEl.textContent = step > 0 ? String(step) : 'DODGE!';
            introEl.classList.add('show');
            sound.playCountdownBeep(step);
            if (step === 0 && !sound.musicPlaying) sound.startMusic();
          }
        } else {
          introEl.classList.remove('show');
        }

        const { pace, label } = getPaceAndPhase(elapsed);
        const remaining = Math.max(0, RUN_DURATION - elapsed);
        document.getElementById('timer-val').textContent = `${remaining.toFixed(1)}s`;
        document.getElementById('pace-pill').textContent = `${pace.toFixed(1)}x`;
        document.getElementById('phase-tag').textContent = (localHuman && !localHuman.alive) ? 'SPECTATING' : label;

        snap.rings.forEach((sr) => {
          const ro = ringObjs.find((r) => r.id === sr.id);
          if (!ro) return;
          if (sr.state === 'GONE') {
            ro.state = 'GONE';
            ro.grp.visible = false;
            ro.loaderGrp.visible = false;
          } else if (sr.state === 'FALLING') {
            if (ro.state !== 'FALLING') {
              ro.state = 'FALLING';
              ro.fallVel = 0;
              ro.tiltX = 0.12;
              ro.tiltZ = -0.12;
              ro.grp.position.x = 0;
              ro.grp.position.z = 0;
              ro.grp.position.y = sr.y;
            } else {
              ro.grp.position.y = sr.y;
            }
            ro.grp.visible = sr.visible;
          } else {
            ro.grp.visible = sr.visible;
          }
        });

        snap.humans.forEach((sh) => {
          const h = coopSession.humans.find((item) => item.username === sh.username);
          if (!h) return;
          const prevShields = h.shields;
          const prevGrazes = h.grazes;
          h.shields = sh.shields;
          h.alive = sh.alive;
          h.falling = sh.falling;
          h.dashing = Boolean(sh.dashing);
          h.grazes = sh.grazes;
          h.ringOuts = sh.ringOuts;
          h.score = sh.score;
          h.snapX = sh.x;
          h.snapY = sh.y;
          h.snapZ = sh.z;
          h.snapVx = sh.vx || 0;
          h.snapVz = sh.vz || 0;
          h.snapRotY = sh.rotY || 0;
          h.baseX = sh.x;
          h.baseZ = sh.z;
          h.baseVx = sh.vx || 0;
          h.baseVz = sh.vz || 0;
          h.recvAt = nowSec;
          if (!h.isLocal) {
            if (!h.interpBuf) h.interpBuf = [];
            pushInterpSample(h.interpBuf, {
              t: snap.elapsed,
              x: sh.x,
              y: sh.y,
              z: sh.z,
              vx: sh.vx || 0,
              vz: sh.vz || 0,
              rotY: sh.rotY || 0
            });
          }

          if (h.isLocal) {
            const lostShield = sh.shields < prevShields;
            const gainedGraze = sh.grazes > prevGrazes;
            player.shields = sh.shields;
            player.grazes = sh.grazes;
            player.ringOuts = sh.ringOuts;
            player.score = sh.score;
            player.invulnTimer = sh.invuln ? 0.2 : 0;
            playerGroup.visible = sh.alive || sh.falling;

            // Only apply Host position to Guest when dead, falling, during countdown, or on a new bump/smash stun event
            if (!sh.alive || sh.falling || introTimer > 0) {
              h.x = sh.x; h.z = sh.z; h.y = sh.y;
            } else if ((sh.stunSeq || 0) > (h.lastAppliedStunSeq || 0)) {
              h.lastAppliedStunSeq = sh.stunSeq || 0;
              const dErr = Math.hypot(sh.x - h.x, sh.z - h.z);
              if (dErr > 4.5) {
                h.x = sh.x;
                h.z = sh.z;
              } else {
                h.x += (sh.x - h.x) * 0.35;
                h.z += (sh.z - h.z) * 0.35;
              }
              player.x = h.x;
              player.z = h.z;
              player.vx = typeof sh.pushVx === 'number' ? sh.pushVx : (sh.vx || player.vx);
              player.vz = typeof sh.pushVz === 'number' ? sh.pushVz : (sh.vz || player.vz);
              const stunDur = typeof sh.pushDur === 'number' && sh.pushDur > 0 ? sh.pushDur : 0.35;
              player.stunTimer = Math.max(player.stunTimer, stunDur);
              player.dashTimer = 0;
              const hard = Math.hypot(player.vx, player.vz) > 13;
              sound.playBump(hard);
              spawnParticles(h.x, 0.65, h.z, hard ? 0x38BDF8 : 0xF8FAFC, hard ? 12 : 6);
              sendGuestInputNow();
            }

            if (gainedGraze) {
              const grazeDelta = sh.grazes - prevGrazes;
              player.combo = player.comboTimer > 0 ? player.combo + grazeDelta : grazeDelta;
              player.comboTimer = 5.5;
              shakeIntensity = Math.max(shakeIntensity, 0.16);
              sound.playGraze(player.combo);
              spawnShockwave(player.x, player.z, 0xFACC15, 3.6);
              spawnCounterBolt(player.x, player.z);
            }
            if (lostShield) {
              player.combo = 0;
              player.comboTimer = 0;
              shakeIntensity = Math.max(shakeIntensity, 0.45);
              sound.playShieldBreak();
              spawnParticles(player.x, 0.65, player.z, 0x2DD4BF, 18);
              spawnFloatPopup(player.x, player.z, '-1 SHIELD!', 'hit');
              const vig = document.getElementById('hit-vignette');
              if (vig) {
                vig.classList.remove('flash');
                void vig.offsetWidth;
                vig.classList.add('flash');
              }
            }

            document.getElementById('hud-score').textContent = getLivePlayerScore().toLocaleString();
            document.getElementById('hud-graze').textContent = String(player.grazes);
            document.getElementById('hud-ko').textContent = String(player.ringOuts);
            updateShieldUI();
          }
        });

        snap.bots.forEach((sb) => {
          const b = bots[sb.idx];
          if (!b) return;
          const shieldsChanged = b.shields !== sb.shields;
          b.shields = sb.shields;
          b.alive = sb.alive;
          b.falling = sb.falling;
          b.snapX = sb.x;
          b.snapY = sb.y;
          b.snapZ = sb.z;
          b.snapVx = sb.vx || 0;
          b.snapVz = sb.vz || 0;
          b.snapRotY = sb.rotY || 0;
          b.baseX = sb.x;
          b.baseZ = sb.z;
          b.baseVx = sb.vx || 0;
          b.baseVz = sb.vz || 0;
          b.recvAt = nowSec;
          if (!b.interpBuf) b.interpBuf = [];
          pushInterpSample(b.interpBuf, {
            t: snap.elapsed,
            x: sb.x,
            y: sb.y,
            z: sb.z,
            vx: sb.vx || 0,
            vz: sb.vz || 0,
            rotY: sb.rotY || 0
          });
          if (shieldsChanged && b.tagEl) {
            b.tagEl.querySelectorAll('.bot-pip').forEach((p, idx) => p.classList.toggle('lost', idx >= b.shields));
          }
        });

        reconcileGuestHazards(snap, rawDt);
        updateAliveHUD();
      } else if (snap) {
        elapsed = Math.min(RUN_DURATION, elapsed + (introTimer <= 0 ? rawDt : 0));
      }

      const { pace } = getPaceAndPhase(elapsed);

      // 60 FPS Smooth Local Prediction & Entity Extrapolation
      if (localHuman && localHuman.alive && !localHuman.falling && introTimer <= 0) {
        if (player.dashCooldown > 0) {
          player.dashCooldown = Math.max(0, player.dashCooldown - rawDt);
          updateDashSliderUI();
        }
        if (player.stunTimer > 0) {
          player.stunTimer = Math.max(0, player.stunTimer - rawDt);
        }
        if (player.dashTimer > 0) {
          player.stunTimer = 0;
          player.dashTimer = Math.max(0, player.dashTimer - rawDt);
          player.vx = player.dashDirX * 28.0;
          player.vz = player.dashDirZ * 28.0;
        } else if (player.stunTimer > 0) {
          player.vx *= Math.pow(0.14, rawDt);
          player.vz *= Math.pow(0.14, rawDt);
        } else {
          let kx = 0, kz = 0;
          if (keys['KeyW'] || keys['ArrowUp']) kz -= 1;
          if (keys['KeyS'] || keys['ArrowDown']) kz += 1;
          if (keys['KeyA'] || keys['ArrowLeft']) kx -= 1;
          if (keys['KeyD'] || keys['ArrowRight']) kx += 1;

          let moveMult = 1.0;
          for (let zi = 0; zi < zones.length; zi++) {
            const zn = zones[zi];
            if (zn.kind === 'tax' && Math.hypot(localHuman.x - zn.x, localHuman.z - zn.z) < zn.radius) {
              moveMult = 0.56;
              break;
            }
          }

          if (kx !== 0 || kz !== 0) {
            const wmv = screenInputToWorld(kx, kz);
            const kl = Math.hypot(wmv.wx, wmv.wz) || 1;
            const targetVx = (wmv.wx / kl) * 14.2 * moveMult;
            const targetVz = (wmv.wz / kl) * 14.2 * moveMult;
            player.vx += (targetVx - player.vx) * Math.min(1, rawDt * 15);
            player.vz += (targetVz - player.vz) * Math.min(1, rawDt * 15);
          } else if (!usingKeyboardMove) {
            const dx = player.targetX - localHuman.x;
            const dz = player.targetZ - localHuman.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0.08) {
              const spd = Math.min(dist * 13.5, 14.8) * moveMult;
              player.vx += ((dx / dist) * spd - player.vx) * Math.min(1, rawDt * 15);
              player.vz += ((dz / dist) * spd - player.vz) * Math.min(1, rawDt * 15);
            } else {
              player.vx *= Math.pow(0.005, rawDt);
              player.vz *= Math.pow(0.005, rawDt);
            }
          } else {
            player.vx *= Math.pow(0.005, rawDt);
            player.vz *= Math.pow(0.005, rawDt);
          }
        }

        localHuman.x += player.vx * rawDt;
        localHuman.z += player.vz * rawDt;

        // Solid local separation & bump feel against remote humans and bots so Guest doesn't phase through
        const hMinDist = PLAYER_RADIUS * 2;
        const hSmashDist = PLAYER_RADIUS * 2.25;
        coopSession.humans.forEach((other) => {
          if (other.isLocal) return;
          if ((other.localBumpCooldown || 0) > 0) {
            other.localBumpCooldown = Math.max(0, other.localBumpCooldown - rawDt);
          }
          if (!other.alive || other.falling) return;
          const dx = other.x - localHuman.x;
          const dz = other.z - localHuman.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          if (dist < hSmashDist && player.dashTimer > 0 && (other.localBumpCooldown || 0) <= 0) {
            const nx = dx / dist;
            const nz = dz / dist;
            other.localBumpCooldown = 0.28;
            coopSession.pendingBump = { target: other.username, nx, nz, isDash: true };
            sound.playBump(true);
            spawnParticles((localHuman.x + other.x) * 0.5, 0.65, (localHuman.z + other.z) * 0.5, 0x38BDF8, 12);
            sendGuestInputNow();
          }
          if (dist < hMinDist) {
            const nx = dx / dist;
            const nz = dz / dist;
            const ov = hMinDist - dist;
            localHuman.x -= nx * ov * 0.7;
            localHuman.z -= nz * ov * 0.7;
            if (other.dashing && player.dashTimer <= 0 && player.stunTimer <= 0) {
              player.vx = -nx * 24.0;
              player.vz = -nz * 24.0;
              player.stunTimer = 0.45;
              sound.playBump(true);
            } else if (player.dashTimer <= 0 && (other.localBumpCooldown || 0) <= 0) {
              other.localBumpCooldown = 0.22;
              player.vx = -nx * 7.5;
              player.vz = -nz * 7.5;
              player.stunTimer = Math.max(player.stunTimer, 0.12);
              sound.playBump(false);
              if (!coopSession.pendingBump) {
                coopSession.pendingBump = { target: other.username, nx, nz, isDash: false };
              }
            }
          }
        });
        const bMinDist = PLAYER_RADIUS + BOT_RADIUS;
        bots.forEach((b) => {
          if (!b.alive || b.falling) return;
          const dx = localHuman.x - b.x;
          const dz = localHuman.z - b.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          if (dist < bMinDist) {
            const nx = dx / dist;
            const nz = dz / dist;
            const ov = bMinDist - dist;
            localHuman.x += nx * ov * 0.7;
            localHuman.z += nz * ov * 0.7;
          }
        });

        player.x = localHuman.x;
        player.y = localHuman.y;
        player.z = localHuman.z;
        const activeR = getActiveArenaRadius();
        const maxPredictR = getOctagonEdgeRadius(localHuman.x, localHuman.z, activeR) + 0.35;
        const curR = Math.hypot(localHuman.x, localHuman.z);
        if (curR > maxPredictR && curR > 0.001) {
          const sc = maxPredictR / curR;
          localHuman.x *= sc;
          localHuman.z *= sc;
          player.x = localHuman.x;
          player.z = localHuman.z;
        }
        playerGroup.position.set(player.x, player.y, player.z);
        const sp = Math.hypot(player.vx, player.vz);
        playerMesh.userData.spd = sp;
        playerMesh.rotation.x = 0;
        playerMesh.rotation.z = 0;
        if (player.dashTimer > 0) playerMesh.rotation.y += rawDt * 18;
        else if (sp > 0.4) playerMesh.rotation.y = Math.atan2(player.vx, player.vz);
        playerRim.rotation.copy(playerMesh.rotation);
        if (cooldownRingMesh) cooldownRingMesh.visible = true;
        playerMesh.visible = player.invulnTimer > 0 ? (Math.floor(elapsed * 22) % 2 === 0) : true;
      } else if (localHuman) {
        if (introTimer > 0) {
          player.vx = 0;
          player.vz = 0;
          player.targetX = localHuman.x;
          player.targetZ = localHuman.z;
        }
        player.x = localHuman.x;
        player.y = localHuman.y;
        player.z = localHuman.z;
        playerGroup.visible = localHuman.alive || localHuman.falling;
        playerGroup.position.set(player.x, player.y, player.z);
        if (localHuman.falling) {
          if (cooldownRingMesh) cooldownRingMesh.visible = false;
          playerMesh.visible = true;
          playerMesh.rotation.x += rawDt * 9.5;
          playerMesh.rotation.y += rawDt * 6.0;
          playerMesh.rotation.z += rawDt * 7.5;
          playerRim.rotation.copy(playerMesh.rotation);
        } else {
          if (cooldownRingMesh) cooldownRingMesh.visible = introTimer <= 0 && localHuman.alive;
          playerMesh.rotation.x = 0;
          playerMesh.rotation.z = 0;
          if (typeof localHuman.snapRotY === 'number') {
            playerMesh.rotation.y = localHuman.snapRotY;
          }
          playerRim.rotation.copy(playerMesh.rotation);
        }
        playerMesh.userData.spd = 0;
      }

      if (introTimer <= 0) {
        updateRings(rawDt);
      }

      const latestSnapT = snap ? snap.elapsed : 0;
      const estHostNow = latestSnapT + (introTimer <= 0 ? Math.max(0, Math.min(0.45, nowSec - (coopSession.lastSnapRecvSec || nowSec))) : 0);
      const targetRenderT = estHostNow - (coopSession.guestJitterDelay || 0.13);
      if (coopSession.guestRenderT == null || Math.abs(targetRenderT - coopSession.guestRenderT) > 0.6) {
        coopSession.guestRenderT = targetRenderT;
      } else {
        coopSession.guestRenderT += rawDt + (targetRenderT - coopSession.guestRenderT) * Math.min(1, rawDt * 4);
      }

      const alpha = 1 - Math.exp(-22 * rawDt);
      const rotAlpha = 1 - Math.exp(-18 * rawDt);
      coopSession.humans.forEach((h) => {
        if (h.isLocal) return;
        const pos = h.interpBuf && h.interpBuf.length > 0 ? sampleEntityBuffer(h.interpBuf, coopSession.guestRenderT) : null;
        if (pos) {
          if (Math.hypot(pos.x - h.x, pos.z - h.z) > 12.0) {
            h.x = pos.x;
            h.z = pos.z;
          } else {
            h.x += (pos.x - h.x) * alpha;
            h.z += (pos.z - h.z) * alpha;
          }
          h.y += (pos.y - h.y) * alpha;
          const dRot = Math.atan2(Math.sin(pos.rotY - h.mesh.rotation.y), Math.cos(pos.rotY - h.mesh.rotation.y));
          h.mesh.rotation.y += dRot * rotAlpha;
          if (h.mesh.userData) {
            const spd = Math.hypot(pos.vx || 0, pos.vz || 0);
            h.mesh.userData.spd = spd;
            if (h.mesh.userData.r) animRunner(h.mesh.userData.r, elapsed, Math.min(1, spd / 3));
          }
        }
        h.grp.visible = (h.alive || h.falling) && !h.cloaked;
        h.grp.position.set(h.x, h.y, h.z);
        updateRemoteHumanTag(h);
      });

      bots.forEach((b) => {
        const pos = b.interpBuf && b.interpBuf.length > 0 ? sampleEntityBuffer(b.interpBuf, coopSession.guestRenderT) : null;
        if (pos) {
          if (Math.hypot(pos.x - b.x, pos.z - b.z) > 12.0) {
            b.x = pos.x;
            b.z = pos.z;
          } else {
            b.x += (pos.x - b.x) * alpha;
            b.z += (pos.z - b.z) * alpha;
          }
          b.y += (pos.y - b.y) * alpha;
          const dRot = Math.atan2(Math.sin(pos.rotY - b.mesh.rotation.y), Math.cos(pos.rotY - b.mesh.rotation.y));
          b.mesh.rotation.y += dRot * rotAlpha;
          if (b.mesh.userData) b.mesh.userData.spd = Math.hypot(pos.vx || 0, pos.vz || 0);
        }
        b.grp.visible = b.alive || b.falling;
        b.grp.position.set(b.x, b.y, b.z);
        if (b.tagEl) {
          if (!b.alive && !b.falling) {
            b.tagEl.style.opacity = '0';
          } else {
            const pt = projectWorldToScreen(b.x, 1.65 + b.y, b.z);
            if (!pt) {
              b.tagEl.style.opacity = '0';
            } else {
              b.tagEl.style.opacity = '1';
              b.tagEl.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
            }
          }
        }
      });

      if (!hasNewSnap && snap && introTimer <= 0) {
        extrapolateGuestHazards(rawDt, pace);
      }
    }

    function drawHeatmapCanvas() {
      const cvs = document.getElementById('heatmap-canvas');
      const ctx = cvs.getContext('2d');
      const W = cvs.width, H = cvs.height, cx = W / 2, cy = H / 2;
      const th = THEMES[currentThemeKey];
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = th.heatmapBg;
      ctx.fillRect(0, 0, W, H);

      const outerR = ringObjs[3] ? ringObjs[3].outer : 13.4;
      const scale = (W * 0.44) / outerR;
      [outerR, 10.4, 7.4, 4.4].forEach((r, idx) => {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const x = cx + Math.cos(a) * r * scale;
          const y = cy + Math.sin(a) * r * scale;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = th.heatmapRings[idx];
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      });

      deathHeatmap.forEach((d) => {
        const px = cx + d.x * scale;
        const py = cy + d.z * scale;
        const sz = d.isLocal ? 6 : 5;
        ctx.fillStyle = d.isLocal ? '#FACC15' : '#EF4444';
        ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
      });
    }

    function endRun(victory, bossSlain, wasRingOut = false) {
      if (gameState === 'ENDED') return;
      gameState = 'ENDED';
      setEscPointerHint(true);
      updateHomeStageUI();
      paused = false;
      sound.stopMusic();
      document.getElementById('pause-overlay').classList.remove('show');
      document.getElementById('intro-banner').classList.remove('show');
      document.getElementById('danger-vignette').classList.remove('active');
      document.getElementById('ring-alert').classList.remove('show', 'charging');
      renderFloorHeatmap(true);

      const survived = Math.min(RUN_DURATION, elapsed);
      const timePts = Math.round(survived * 10);
      const shieldPts = victory ? player.shields * 150 : 0;
      const bossPts = bossSlain ? 400 : 0;
      const rawScore = player.score + timePts + shieldPts + bossPts;
      const finalScore = Math.round(rawScore * getScoreMultiplier());
      const prevBestScore = Math.max(0, Number((runMemory.personalBests && runMemory.personalBests[currentGameLevel]) || runMemory.bestScore || 0));
      const isNewBest = finalScore > prevBestScore && prevBestScore > 0;

      if (victory) {
        sound.playVictory();
        launchFireworkSalvo(4, true);
        showStreakBanner(bossSlain ? 'MONOLITH SHATTERED!' : 'GAUNTLET CLEARED!', 'VICTORY FINALE', 4, true);
      } else {
        if (!wasRingOut) sound.playDeathSound();
        if (isNewBest) {
          launchFireworkSalvo(3, true);
          showStreakBanner('NEW HIGH SCORE!', `${finalScore.toLocaleString()} PTS`, 3, true);
        }
      }

      let rank = 'C';
      let badgeCls = '';
      if (!victory) { rank = survived >= 25 ? 'B' : 'C'; badgeCls = 'rank-dnf'; }
      else if (player.shields >= 3 && (player.grazes >= 6 || player.ringOuts >= 1)) { rank = 'S+'; badgeCls = 'rank-splus'; }
      else if (player.shields >= 2 || rawScore >= 1600) { rank = 'S'; badgeCls = 'rank-splus'; }
      else { rank = 'A'; badgeCls = ''; }

      const prevArenaProgress = normalizeArenaProgress(runMemory.arenaProgress);
      if (victory) unlockNextArenaLevel(currentGameLevel, currentArenaLevel);
      saveRunMemory(finalScore, rank, victory);
      renderArenaLevelUI();
      document.getElementById('hud-score').textContent = finalScore.toLocaleString();

      const themeName = THEMES[currentThemeKey] ? THEMES[currentThemeKey].name : 'Slate';
      const gameLvlLabel = (GAME_LEVEL_PROFILES[currentGameLevel] || GAME_LEVEL_PROFILES.medium).label;
      const lvlLabel = (BOT_LEVEL_PROFILES[currentBotLevel] || BOT_LEVEL_PROFILES.medium).label;
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'RUN_COMPLETE', day: DAILY_NUM, gameLevel: currentGameLevel, arenaLevel: currentArenaLevel, botLevel: currentBotLevel, score: finalScore, rank, victory, grazes: player.grazes, ringOuts: player.ringOuts }, '*');
      }

      document.getElementById('end-kicker').textContent = `DODGE IT / DAILY #${DAILY_NUM} · ${themeName.toUpperCase()} · ${gameLvlLabel.toUpperCase()} LV ${currentArenaLevel}`;
      document.getElementById('end-title').innerHTML = bossSlain
        ? 'Monolith<br>shattered'
        : victory ? 'Gauntlet<br>cleared'
        : wasRingOut ? `Ring-out<br>at ${survived.toFixed(1)}s`
        : `Eliminated<br>at ${survived.toFixed(1)}s`;

      const badge = document.getElementById('rank-badge');
      badge.className = `rank-badge ${badgeCls}`;
      document.getElementById('rank-letter').textContent = rank;

      document.getElementById('end-time').textContent = `${survived.toFixed(1)}s`;
      document.getElementById('end-grazes').textContent = player.grazes;
      document.getElementById('end-ringouts').textContent = player.ringOuts;
      document.getElementById('end-score').textContent = finalScore.toLocaleString();

      const nextLvlBtn = document.getElementById('btn-next-level');
      if (nextLvlBtn) {
        if (victory && currentArenaLevel < 5) {
          nextLvlBtn.style.display = '';
          nextLvlBtn.textContent = `Next Level (Lv ${currentArenaLevel + 1})`;
        } else {
          nextLvlBtn.style.display = 'none';
        }
      }

      drawHeatmapCanvas();

      const endEl = document.getElementById('end-modal');
      endEl.classList.add('show');
      endEl.inert = false;

      const capturedSession = activeRunSession;
      const runTheme = capturedSession ? capturedSession.theme : currentThemeKey;
      const runTier = capturedSession ? capturedSession.tier : currentGameLevel;
      const runArenaLevel = capturedSession ? capturedSession.arenaLevel : currentArenaLevel;
      const runBotLevel = capturedSession ? capturedSession.botLevel : currentBotLevel;
      lastRunMeta = {
        day: DAILY_NUM,
        score: finalScore,
        tier: runTier,
        arenaLevel: runArenaLevel,
        botLevel: runBotLevel,
        rank,
        victory
      };

      const serverMetaEl = document.getElementById('end-server-meta');
      if (serverMetaEl) {
        if (isGuestUser || !serverUsername) {
          serverMetaEl.classList.remove('is-hidden');
          serverMetaEl.innerHTML = '<div class="end-meta-guest">Guest mode — Log in to save your score &amp; climb the daily board</div>';
        } else {
          serverMetaEl.classList.remove('is-hidden');
          serverMetaEl.innerHTML = '<div class="end-meta-guest">Submitting score to Daily &amp; Career boards...</div>';
        }
      }
      if (typeof hooks.onSoloEndLocal === 'function') {
        hooks.onSoloEndLocal({
          score: finalScore,
          prevBest: prevBestScore,
          isNewBest: Boolean(isNewBest),
          survived: Number(survived.toFixed(2)),
          grazes: player.grazes,
          victory,
          isGuest: Boolean(isGuestUser || !serverUsername)
        });
      }

      if (capturedSession && !capturedSession.submitted && typeof hooks.onRunSubmit === 'function') {
        capturedSession.submitted = true;
        Promise.resolve(capturedSession.tokenPromise).then((startRes) => {
          if (!startRes || !startRes.ok || !startRes.token) {
            if (startRes && startRes.guest === true) {
              isGuestUser = true;
              serverUsername = null;
              renderDailyMetaUI();
              if (serverMetaEl) {
                serverMetaEl.classList.remove('is-hidden');
                serverMetaEl.innerHTML = '<div class="end-meta-guest">Log in to save your score</div>';
              }
            } else if (!isGuestUser) {
              runMemory.arenaProgress = prevArenaProgress;
              renderArenaLevelUI();
              if (nextLvlBtn && (runArenaLevel + 1) > getUnlockedArenaLevel(runTier)) {
                nextLvlBtn.style.display = 'none';
              }
              if (serverMetaEl) {
                serverMetaEl.classList.remove('is-hidden');
                const note = document.createElement('div');
                note.className = 'end-meta-guest';
                note.textContent = (startRes && startRes.error)
                  ? `Score not submitted: ${startRes.error}`
                  : 'Score not submitted (server unavailable)';
                serverMetaEl.replaceChildren(note);
              }
            }
            return null;
          }
          return hooks.onRunSubmit({
            token: startRes.token,
            score: finalScore,
            theme: runTheme,
            tier: runTier,
            arenaLevel: runArenaLevel,
            botLevel: runBotLevel,
            survived: Number(survived.toFixed(2)),
            victory,
            rank,
            grazes: player.grazes,
            ringOuts: player.ringOuts
          });
        }).then((submitRes) => {
          if (!submitRes) return;
          if (!submitRes.ok) {
            if (!isGuestUser) {
              runMemory.arenaProgress = prevArenaProgress;
              renderArenaLevelUI();
              if (nextLvlBtn && (runArenaLevel + 1) > getUnlockedArenaLevel(runTier)) {
                nextLvlBtn.style.display = 'none';
              }
            }
            if (submitRes.error && serverMetaEl && !isGuestUser) {
              const note = document.createElement('div');
              note.className = 'end-meta-guest';
              note.textContent = `Score not saved: ${submitRes.error}`;
              serverMetaEl.replaceChildren(note);
            }
            return;
          }
          runMemory.careerScore = submitRes.careerScore;
          runMemory.careerSlots = submitRes.careerSlots;
          runMemory.arenaProgress = normalizeArenaProgress(submitRes.arenaProgress);
          if (nextLvlBtn) {
            if (victory && runArenaLevel < 5 && (runArenaLevel + 1) <= getUnlockedArenaLevel(runTier)) {
              nextLvlBtn.style.display = '';
              nextLvlBtn.textContent = `Next Level (Lv ${runArenaLevel + 1})`;
            } else {
              nextLvlBtn.style.display = 'none';
            }
          }
          runMemory.streak = submitRes.streak;
          if (submitRes.dailyAttemptedByTier && typeof submitRes.dailyAttemptedByTier === 'object') {
            dailyAttemptedByTier = {
              easy: Boolean(submitRes.dailyAttemptedByTier.easy),
              medium: Boolean(submitRes.dailyAttemptedByTier.medium),
              hard: Boolean(submitRes.dailyAttemptedByTier.hard),
            };
            syncDailyThemeLockUI();
          } else if (typeof submitRes.dailyAttempted === 'boolean') {
            dailyAttemptedByTier[runTier] = submitRes.dailyAttempted;
            syncDailyThemeLockUI();
          }
          if (!runMemory.personalBests) runMemory.personalBests = { easy: 0, medium: 0, hard: 0 };
          if (submitRes.personalBests && typeof submitRes.personalBests === 'object') {
            runMemory.personalBests = {
              easy: Math.max(runMemory.personalBests.easy || 0, Number(submitRes.personalBests.easy) || 0),
              medium: Math.max(runMemory.personalBests.medium || 0, Number(submitRes.personalBests.medium) || 0),
              hard: Math.max(runMemory.personalBests.hard || 0, Number(submitRes.personalBests.hard) || 0),
            };
          } else {
            runMemory.personalBests[runTier] = Math.max(runMemory.personalBests[runTier] || 0, submitRes.dailyBest || 0);
          }
          runMemory.bestScore = Math.max(
            runMemory.bestScore || 0,
            runMemory.personalBests.easy || 0,
            runMemory.personalBests.medium || 0,
            runMemory.personalBests.hard || 0
          );
          renderArenaLevelUI();
          renderMemoryUI();
          if (serverMetaEl) {
            serverMetaEl.classList.remove('is-hidden');
            serverMetaEl.innerHTML = '';
            const isFriendly = submitRes.dailyStatus === 'friendly';
            const statusLbl = isFriendly ? 'Daily Status' : 'Daily Rank';
            const statusText = isFriendly
              ? 'CAREER ONLY · DAILY LOCKED'
              : submitRes.dailyStatus === 'died_first_run'
                ? (submitRes.rank ? `#${submitRes.rank} · LOCKED` : 'DAILY LOCKED')
                : (submitRes.rank ? `#${submitRes.rank}` : '—');
            const dailyBestVal = submitRes.dailyBest > 0 ? submitRes.dailyBest.toLocaleString() : '—';
            const items = [
              { lbl: statusLbl, val: statusText },
              { lbl: `${runTier.toUpperCase()} Daily Best`, val: dailyBestVal },
              { lbl: 'Career Score', val: (submitRes.careerScore || 0).toLocaleString() },
              { lbl: 'Streak', val: `${submitRes.streak || 1}d` }
            ];
            items.forEach((item) => {
              const box = document.createElement('div');
              box.className = 'end-meta-item';
              const l = document.createElement('span');
              l.className = 'end-meta-lbl';
              l.textContent = item.lbl;
              const v = document.createElement('span');
              v.className = 'end-meta-val';
              v.textContent = item.val;
              box.append(l, v);
              serverMetaEl.appendChild(box);
            });
          }
        }).catch(() => {});
      }
    }

    // =========================================================================
    // 10B. PRE-GAME 5-SLIDE TUTORIAL POPUP (SHOWN ONCE PER PLAYER)
    // =========================================================================
    const TUTORIAL_SEEN_KEY = 'dodge_diff_tutorial_seen_v2';
    let hasSeenTutorial = false;
    try { hasSeenTutorial = localStorage.getItem(TUTORIAL_SEEN_KEY) === '1'; } catch (e) {}
    let tutorialOpen = false;
    let tutorialSlide = 0;

    const TUTORIAL_SLIDES = [
      {
        title: 'Move, Dash & Jump',
        desc: 'Move with WASD or Arrow Keys. Press Q or Shift to Dash through danger and Space to Jump over hazards. Press V in-game to switch camera modes (Top-Down, 3rd Person, 1st Person).',
        panels: [{ scene: 'arena', label: '' }]
      },
      {
        title: 'Graze to Win',
        desc: 'Skim close or Dash through circles, lines & orbs to Graze and damage the Boss. Never dash through sweeping lasers.',
        panels: [{ scene: 'graze', label: '' }]
      },
      {
        title: 'Rival Bots',
        desc: "Bots can't break shields, but they can shove you. Dash into them to SMASH them off the edge (+100 KO).",
        panels: [{ scene: 'bot', label: '' }]
      },
      {
        title: 'Collapsing Rings',
        desc: 'Outer rings drop over time. Stay inside the safe inner rings and survive 45s—or shatter the Boss.',
        panels: [
          { scene: 'ringsBig', label: 'Full Arena' },
          { scene: 'ringsSmall', label: 'Final Rings' }
        ]
      },
      {
        title: 'Boss Abilities',
        desc: 'Every boss cycles 4 escalating attacks plus an arena twist (bones, embers, paper jams, slow zones, or arrows).',
        panels: [
          { scene: 'bossLaser', label: 'Sweeping Laser' },
          { scene: 'bossSlam', label: 'Circular Slam' },
          { scene: 'bossBurst', label: 'Sniper & Burst' }
        ]
      }
    ];

    function drawTutorialOctagon(ctx, cx, cy, r, fill, stroke, lw = 2) {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r * 0.78;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    }

    function drawTutorialEntity(ctx, x, y, color, rim, label) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(x, y + 7, 10, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.strokeStyle = rim || '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (label) {
        ctx.font = '700 9px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#F8FAFC';
        ctx.fillText(label, x, y - 13);
      }
      ctx.restore();
    }

    function drawTutorialBoss(ctx, cx, cy) {
      ctx.save();
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 28);
      g.addColorStop(0, 'rgba(244, 63, 94, 0.55)');
      g.addColorStop(1, 'rgba(244, 63, 94, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 16);
      ctx.lineTo(cx + 12, cy);
      ctx.lineTo(cx, cy + 16);
      ctx.lineTo(cx - 12, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    function drawTutorialPanel(canvas, sceneType) {
      const rect = canvas.parentElement.getBoundingClientRect();
      const W = Math.max(160, Math.round(rect.width || 220));
      const H = Math.max(130, Math.round(rect.height || 220));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const th = THEMES[currentThemeKey] || THEMES.slate;
      ctx.fillStyle = th.heatmapBg || '#0F172A';
      ctx.fillRect(0, 0, W, H);

      const cx = W * 0.5;
      const cy = H * 0.52;
      const maxR = Math.min(W, H / 0.78) * 0.43;
      const ringRadii = [maxR, maxR * 0.77, maxR * 0.55, maxR * 0.33];

      if (sceneType === 'ringsSmall') {
        // Void chasm background + only inner CORE and RING 1 remaining
        ctx.strokeStyle = 'rgba(225, 29, 72, 0.25)';
        ctx.setLineDash([4, 4]);
        drawTutorialOctagon(ctx, cx, cy, ringRadii[0], null, 'rgba(225, 29, 72, 0.28)', 1.5);
        ctx.setLineDash([]);
        drawTutorialOctagon(ctx, cx, cy, ringRadii[2], th.heatmapRings[2], 'rgba(255,255,255,0.45)', 2);
        drawTutorialOctagon(ctx, cx, cy, ringRadii[3], th.heatmapRings[3], 'rgba(255,255,255,0.4)', 1.5);
        drawTutorialBoss(ctx, cx, cy - 6);
        drawTutorialEntity(ctx, cx + maxR * 0.24, cy + maxR * 0.22, '#38BDF8', '#FFFFFF', 'YOU');
        return;
      }

      ringRadii.forEach((r, idx) => {
        const isWarn = sceneType === 'ringsBig' && idx === 0;
        drawTutorialOctagon(
          ctx, cx, cy, r,
          isWarn ? 'rgba(225, 29, 72, 0.58)' : th.heatmapRings[idx],
          isWarn ? '#F43F5E' : 'rgba(255,255,255,0.28)',
          isWarn ? 2.5 : 1.4
        );
      });

      drawTutorialBoss(ctx, cx, cy - 6);

      if (sceneType === 'arena') {
        const px = cx - maxR * 0.35, py = cy + maxR * 0.32;
        const tx = cx + maxR * 0.35, ty = cy + maxR * 0.14;
        ctx.strokeStyle = '#7DD3FC';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#7DD3FC';
        ctx.beginPath(); ctx.arc(tx, ty, 4, 0, Math.PI * 2); ctx.fill();
        drawTutorialEntity(ctx, px, py, '#38BDF8', '#FFFFFF', 'YOU');
      } else if (sceneType === 'graze') {
        const sx = cx + maxR * 0.26, sy = cy + maxR * 0.24;
        ctx.fillStyle = 'rgba(244, 63, 94, 0.35)';
        ctx.strokeStyle = '#F43F5E';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(sx, sy, 26, 20, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        const px = sx - 32, py = sy + 4;
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(px, py, 16, 13, 0, 0, Math.PI * 2); ctx.stroke();
        // Counter-bolt hitting boss
        ctx.beginPath();
        ctx.moveTo(px, py - 4);
        ctx.lineTo((px + cx) * 0.5 - 8, (py + cy) * 0.5);
        ctx.lineTo(cx, cy);
        ctx.stroke();
        drawTutorialEntity(ctx, px, py, '#38BDF8', '#FACC15', 'GRAZE!');
      } else if (sceneType === 'bot') {
        const bx = cx - maxR * 0.14, by = cy + maxR * 0.28;
        const px = cx + maxR * 0.44, py = cy + maxR * 0.22;
        ctx.strokeStyle = '#F97316';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(bx + 10, by); ctx.lineTo(px - 14, py); ctx.stroke();
        drawTutorialEntity(ctx, bx, by, '#FFFFFF', '#F97316', 'BOT DASH!');
        drawTutorialEntity(ctx, px, py, '#38BDF8', '#FFFFFF', 'YOU');
      } else if (sceneType === 'ringsBig') {
        drawTutorialEntity(ctx, cx, cy + maxR * 0.34, '#38BDF8', '#FFFFFF', 'SAFE');
      } else if (sceneType === 'bossLaser') {
        ctx.strokeStyle = '#F43F5E';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx + maxR * 0.92, cy + maxR * 0.42); ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx + maxR * 0.92, cy + maxR * 0.42); ctx.stroke();
        drawTutorialEntity(ctx, cx - maxR * 0.36, cy + maxR * 0.32, '#38BDF8', '#FFFFFF', '');
      } else if (sceneType === 'bossSlam') {
        const sx = cx + maxR * 0.28, sy = cy + maxR * 0.28;
        ctx.fillStyle = 'rgba(225, 29, 72, 0.38)';
        ctx.strokeStyle = '#F43F5E';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(sx, sy, 28, 21, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        drawTutorialEntity(ctx, cx - maxR * 0.38, cy + maxR * 0.26, '#38BDF8', '#FFFFFF', '');
      } else if (sceneType === 'bossBurst') {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx - maxR * 0.85, cy + maxR * 0.46); ctx.stroke();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.3;
          ctx.fillStyle = '#FB923C';
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * maxR * 0.48, cy + Math.sin(a) * maxR * 0.36, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        drawTutorialEntity(ctx, cx + maxR * 0.34, cy + maxR * 0.36, '#38BDF8', '#FFFFFF', '');
      }
    }

    function renderTutorialSlide(idx) {
      tutorialSlide = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, idx));
      const slide = TUTORIAL_SLIDES[tutorialSlide];
      const visualEl = document.getElementById('tut-visual');
      visualEl.className = `tut-visual cols-${slide.panels.length}`;
      visualEl.innerHTML = '';

      const canvases = [];
      slide.panels.forEach((p) => {
        const wrap = document.createElement('div');
        wrap.className = 'tut-panel';
        const cvs = document.createElement('canvas');
        wrap.appendChild(cvs);
        if (p.label) {
          const lbl = document.createElement('div');
          lbl.className = 'tut-panel-lbl';
          lbl.textContent = p.label;
          wrap.appendChild(lbl);
        }
        visualEl.appendChild(wrap);
        canvases.push({ cvs, scene: p.scene });
      });

      document.getElementById('tut-kicker').textContent = `${tutorialSlide + 1} / ${TUTORIAL_SLIDES.length}`;
      document.getElementById('tut-title').textContent = slide.title;
      document.getElementById('tut-desc').textContent = slide.desc;

      const dotsEl = document.getElementById('tut-dots');
      dotsEl.innerHTML = TUTORIAL_SLIDES.map((_, i) =>
        `<span class="tut-dot${i === tutorialSlide ? ' active' : ''}"></span>`
      ).join('');

      document.getElementById('btn-tut-next').textContent =
        tutorialSlide === TUTORIAL_SLIDES.length - 1
          ? (tutorialManualView ? 'GOT IT' : 'PLAY NOW')
          : 'Next';
      const prevBtnEl = document.getElementById('btn-tut-prev');
      if (prevBtnEl) prevBtnEl.textContent = tutorialSlide === 0 ? '← Menu' : 'Back';

      requestAnimationFrame(() => {
        canvases.forEach(({ cvs, scene }) => drawTutorialPanel(cvs, scene));
      });
    }

    let tutorialManualView = false;
    let tutorialSession = null;

    const TUTORIAL_STEPS_META = [
      { title: 'Dodge an incoming attack', sub: 'Step out of the red slam ring before it lands.', key: 'WASD / ARROWS' },
      { title: 'Graze a projectile', sub: 'Stay grounded and slip close past the slow glowing orb.', key: 'STAY GROUNDED' },
      { title: 'Dash into a rival', sub: 'Dash straight into the TARGET bot to knock it back.', key: 'Q / SHIFT' },
      { title: 'Escape the collapsing ring', sub: 'Move inward inside the green safe ring before the edge drops.', key: 'MOVE INWARD' }
    ];

    function updateTutorialHud() {
      const hud = document.getElementById('tutorial-hud');
      if (!hud) return;
      if (!tutorialSession || tutorialSession.completed) {
        hud.classList.remove('show');
        hud.inert = true;
        return;
      }
      const step = Math.min(3, Math.max(0, tutorialSession.step));
      const meta = TUTORIAL_STEPS_META[step];
      const kicker = document.getElementById('tut-hud-kicker');
      const title = document.getElementById('tut-hud-title');
      const sub = document.getElementById('tut-hud-sub');
      const key = document.getElementById('tut-hud-key');
      const dots = document.getElementById('tut-hud-dots');
      if (kicker) kicker.textContent = `STEP ${step + 1} / 4`;
      if (title) title.textContent = meta.title;
      if (sub) sub.textContent = meta.sub;
      if (key) key.textContent = meta.key;
      if (dots) {
        dots.innerHTML = TUTORIAL_STEPS_META.map((_, idx) =>
          `<span class="tut-hud-dot${idx < step ? ' done' : idx === step ? ' active' : ''}"></span>`
        ).join('');
      }
      hud.classList.add('show');
      hud.inert = false;
    }

    function disposeTutorialSafeRing() {
      if (tutorialSession && tutorialSession.safeRingMesh) {
        scene.remove(tutorialSession.safeRingMesh);
        if (tutorialSession.safeRingMesh.geometry) tutorialSession.safeRingMesh.geometry.dispose();
        if (tutorialSession.safeRingMesh.material) tutorialSession.safeRingMesh.material.dispose();
        tutorialSession.safeRingMesh = null;
      }
    }

    let tutDoneDiorama = null;

    function disposeTutorialCompleteDiorama() {
      if (!tutDoneDiorama) return;
      try {
        if (tutDoneDiorama.raf) cancelAnimationFrame(tutDoneDiorama.raf);
        tutDoneDiorama.scene.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
        tutDoneDiorama.renderer.dispose();
      } catch (e) {}
      tutDoneDiorama = null;
    }

    function mountTutorialCompleteDiorama() {
      disposeTutorialCompleteDiorama();
      const canvas = document.getElementById('tut-done-canvas');
      if (!canvas) return;
      let dRenderer;
      try {
        dRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
      } catch (e) {
        return;
      }
      const w = 300, h = 320;
      dRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      dRenderer.setSize(w, h, false);
      dRenderer.toneMapping = THREE.NoToneMapping;
      dRenderer.setClearColor(0x000000, 0);

      const dScene = new THREE.Scene();
      const frustum = 4.6;
      const aspect = w / h;
      const dCam = new THREE.OrthographicCamera(
        -frustum * aspect / 2,
        frustum * aspect / 2,
        frustum / 2,
        -frustum / 2,
        0.1,
        40
      );
      dCam.position.set(7.5, 6.2, 7.5);
      dCam.lookAt(0, 1.35, 0);

      const amb = new THREE.AmbientLight(0xffffff, 0.78);
      dScene.add(amb);
      const dir = new THREE.DirectionalLight(0xfffbeb, 0.92);
      dir.position.set(6, 12, 5);
      dScene.add(dir);
      const rim = new THREE.DirectionalLight(0x86efac, 0.35);
      rim.position.set(-5, 4, -6);
      dScene.add(rim);

      const root = new THREE.Group();
      dScene.add(root);

      // Isometric green winner's block (light-green top, sage front-left, dark-green shaded right)
      const blockTop = new THREE.Mesh(
        new THREE.BoxGeometry(2.35, 0.34, 2.35),
        new THREE.MeshLambertMaterial({ color: 0x7ae582 })
      );
      blockTop.position.set(0, 0.56, 0);
      root.add(blockTop);

      const blockBody = new THREE.Mesh(
        new THREE.BoxGeometry(2.35, 0.72, 2.35),
        new THREE.MeshLambertMaterial({ color: 0x3f8f61 })
      );
      blockBody.position.set(0, 0.03, 0);
      root.add(blockBody);

      // Contact shadow disc
      const shadow = new THREE.Mesh(
        new THREE.CircleGeometry(0.68, 24),
        new THREE.MeshBasicMaterial({ color: 0x133824, transparent: true, opacity: 0.34 })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(0, 0.74, 0);
      root.add(shadow);

      // 3D voxel runner standing cleanly on the winner's block (top y = 0.73)
      const runner = new THREE.Group();
      runner.position.set(0, 0.74, 0);
      root.add(runner);
      const addVoxel = (sx, sy, sz, col, px, py, pz) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshLambertMaterial({ color: col }));
        m.position.set(px, py, pz);
        runner.add(m);
        return m;
      };
      // Shoes & legs
      addVoxel(0.28, 0.20, 0.24, 0x1e293b, 0.03, 0.10, -0.17);
      addVoxel(0.28, 0.20, 0.24, 0x1e293b, 0.03, 0.10, 0.17);
      addVoxel(0.24, 0.50, 0.22, 0x334155, 0, 0.45, -0.17);
      addVoxel(0.24, 0.50, 0.22, 0x334155, 0, 0.45, 0.17);
      // Shirt & sky-blue tie
      addVoxel(0.38, 0.78, 0.66, 0xf8fafc, 0, 1.09, 0);
      addVoxel(0.05, 0.56, 0.12, 0x38bdf8, 0.20, 1.12, 0);
      // Arms (white sleeve + peach hand)
      addVoxel(0.24, 0.56, 0.20, 0xf1f5f9, 0, 1.18, -0.43);
      addVoxel(0.24, 0.20, 0.20, 0xfdba74, 0, 0.80, -0.43);
      addVoxel(0.24, 0.56, 0.20, 0xf1f5f9, 0, 1.18, 0.43);
      addVoxel(0.24, 0.20, 0.20, 0xfdba74, 0, 0.80, 0.43);
      // Head, eyes, mouth, hair
      addVoxel(0.66, 0.72, 0.78, 0xfed7aa, 0, 1.84, 0);
      addVoxel(0.05, 0.10, 0.10, 0x0f172a, 0.34, 1.88, -0.18);
      addVoxel(0.05, 0.10, 0.10, 0x0f172a, 0.34, 1.88, 0.18);
      addVoxel(0.05, 0.05, 0.20, 0x78350f, 0.34, 1.66, 0);
      addVoxel(0.72, 0.22, 0.84, 0x451a03, -0.02, 2.26, 0);

      const startT = performance.now();
      tutDoneDiorama = { renderer: dRenderer, scene: dScene, raf: 0 };
      const tick = (now) => {
        if (!tutDoneDiorama || tutDoneDiorama.renderer !== dRenderer) return;
        const t = (now - startT) / 1000;
        const dropDur = 0.42;
        root.position.y = t < dropDur ? 0 : Math.sin((t - dropDur) * 2.1) * 0.06;
        if (t < dropDur) {
          const u = t / dropDur;
          const fall = u * u;
          runner.position.y = 4.6 - fall * (4.6 - 0.74);
          runner.scale.set(0.92, 1.12, 0.92);
          shadow.scale.setScalar(0.25 + fall * 0.75);
          shadow.material.opacity = 0.10 + fall * 0.24;
        } else if (t < dropDur + 0.28) {
          const b = (t - dropDur) / 0.28;
          const damp = Math.exp(-b * 5.0) * Math.cos(b * Math.PI * 2.0);
          const sy = 1 - 0.20 * damp;
          const sxz = 1 + 0.18 * damp;
          runner.position.y = 0.74;
          runner.scale.set(sxz, sy, sxz);
          shadow.scale.setScalar(1.0 + 0.12 * damp);
          shadow.material.opacity = 0.34;
        } else {
          const idleT = t - (dropDur + 0.28);
          runner.position.y = 0.74 + Math.abs(Math.sin(idleT * 2.8)) * 0.05;
          runner.scale.set(1, 1, 1);
          shadow.scale.setScalar(1.0 - Math.abs(Math.sin(idleT * 2.8)) * 0.06);
          shadow.material.opacity = 0.34;
        }
        dRenderer.render(dScene, dCam);
        tutDoneDiorama.raf = requestAnimationFrame(tick);
      };
      tutDoneDiorama.raf = requestAnimationFrame(tick);
    }

    function cleanupTutorialSession() {
      disposeTutorialSafeRing();
      disposeTutorialCompleteDiorama();
      tutorialSession = null;
      const hud = document.getElementById('tutorial-hud');
      if (hud) { hud.classList.remove('show'); hud.inert = true; }
      const done = document.getElementById('tutorial-complete-modal');
      if (done) { done.classList.remove('show'); done.inert = true; }
    }

    function spawnTutorialDummyBot() {
      disposeObjectTree(botGroup, SHARED_RUNNER_MATS);
      while (botGroup.children.length) botGroup.remove(botGroup.children[0]);
      bots.forEach((b) => b.tagEl && b.tagEl.remove());
      bots = [];
      if (labelsLayer) labelsLayer.querySelectorAll('.bot-tag:not(.coop-human-tag):not(.solo-you-tag)').forEach((el) => el.remove());

      const mat = new THREE.MeshStandardMaterial({
        color: 0xF59E0B,
        emissive: 0xB45309,
        emissiveIntensity: 0.25,
        roughness: 0.25,
        metalness: 0.25,
        flatShading: true
      });
      const mesh = buildRunner(mat, 0x2B1B10, 0xFACC15, false);
      mesh.scale.setScalar(0.58);
      const grp = new THREE.Group();
      grp.add(mesh);
      botGroup.add(grp);

      const tagEl = document.createElement('div');
      tagEl.className = 'bot-tag';
      tagEl.innerHTML = `<div class="bot-name" style="border-color:#facc15;background:rgba(120,53,15,0.94);color:#fef08a;font-weight:800;">TARGET</div><div class="bot-pips"><div class="bot-pip"></div><div class="bot-pip"></div><div class="bot-pip"></div></div>`;
      if (labelsLayer) labelsLayer.appendChild(tagEl);

      const bx = 0;
      const bz = 3.8;
      grp.position.set(bx, 0, bz);
      const dummy = {
        name: 'TARGET', color: 0xF59E0B, teamId: 999, grp, mesh, mat, tagEl,
        x: bx, y: 0, z: bz, prevX: bx, prevZ: bz, vx: 0, vy: 0, vz: 0,
        shields: 3, alive: true, falling: false,
        stunTimer: 0, invulnTimer: 0, hitFlash: 0, bumpCooldown: 0, lastBumpedByPlayer: -99,
        orbitDir: 1, aiState: 'TUTORIAL_DUMMY', stateTimer: 999, dashCooldown: 999, dashTimer: 0, windupTimer: 0,
        dashDirX: 0, dashDirZ: 1, goalX: bx, goalZ: bz, goalTimer: 999, jukeSeed: 0, aggression: 0,
        interpBuf: [], bonusScore: 0, score: 0
      };
      bots.push(dummy);
      return dummy;
    }

    function advanceTutorialStep(nextStep) {
      if (!tutorialSession || tutorialSession.completed) return;
      tutorialSession.step = nextStep;
      tutorialSession.stepTimer = 0;
      tutorialSession.grazeOrbTimer = 0.2;
      tutorialSession.ringTriggered = false;
      clearHazards();
      disposeTutorialSafeRing();

      if (nextStep === 2) {
        tutorialSession.dummyBot = spawnTutorialDummyBot();
        player.dashCooldown = 0;
        updateDashSliderUI();
        if (Math.hypot(player.x, player.z - 3.8) < 1.8) {
          player.x = 0; player.z = 7.4; player.vx = 0; player.vz = 0;
        }
      } else if (nextStep === 3) {
        disposeObjectTree(botGroup, SHARED_RUNNER_MATS);
        while (botGroup.children.length) botGroup.remove(botGroup.children[0]);
        bots.forEach((b) => b.tagEl && b.tagEl.remove());
        bots = [];
        tutorialSession.dummyBot = null;
        if (Math.hypot(player.x, player.z) < 10.45) {
          player.x = 0; player.z = 11.4; player.y = 0; player.vx = 0; player.vy = 0; player.vz = 0;
        }
        const srGeo = new THREE.RingGeometry(9.2, 9.75, 48);
        const srMat = new THREE.MeshBasicMaterial({ color: 0x22C55E, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false });
        const sr = new THREE.Mesh(srGeo, srMat);
        sr.rotation.x = -Math.PI / 2;
        sr.position.y = 0.1;
        sr.renderOrder = 3;
        scene.add(sr);
        tutorialSession.safeRingMesh = sr;

        const outerR = ringObjs[3];
        if (outerR) {
          outerR.state = 'WARNING';
          outerR.warnBeepTimer = 0;
          outerR.dropAt = elapsed + 2.8;
          outerR.loaderGrp.visible = true;
          sound.playRingLock();
        }
      } else if (nextStep >= 4) {
        tutorialSession.completed = true;
        hasSeenTutorial = true;
        try { localStorage.setItem(TUTORIAL_SEEN_KEY, '1'); } catch (e) {}
        sound.playVictory();
        updateTutorialHud();
        const done = document.getElementById('tutorial-complete-modal');
        if (done) { done.classList.add('show'); done.inert = false; mountTutorialCompleteDiorama(); }
        return;
      }
      updateTutorialHud();
    }

    function startTutorialRun(autoPlayAfter = false) {
      cleanupTutorialSession();
      runId++;
      disposeCoopRunners();
      brawlSession = null;
      coopSession = null;
      activeRunSession = null;
      disposeBrawlVisuals();
      clearEquippedWeaponVisual();
      syncLocalCrownVisual();
      clearHazards();
      resetRings();
      seedBaseHeatmap();
      renderFloorHeatmap(false);

      disposeObjectTree(botGroup, SHARED_RUNNER_MATS);
      while (botGroup.children.length) botGroup.remove(botGroup.children[0]);
      bots.forEach((b) => b.tagEl && b.tagEl.remove());
      bots = [];
      if (labelsLayer) labelsLayer.querySelectorAll('.bot-tag:not(.coop-human-tag):not(.solo-you-tag)').forEach((el) => el.remove());

      sound.init();
      const startEl = document.getElementById('start-overlay');
      const endEl = document.getElementById('end-modal');
      const tutModal = document.getElementById('tutorial-modal');
      startEl.classList.add('hidden'); startEl.inert = true;
      endEl.classList.remove('show'); endEl.inert = true;
      if (tutModal) { tutModal.classList.remove('show'); tutModal.inert = true; }
      document.getElementById('inspect-bar').classList.remove('show');
      document.getElementById('pause-overlay').classList.remove('show');
      document.getElementById('intro-banner').classList.remove('show');
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
      clearStreakBanner();

      tutorialOpen = false;
      inspectMode = false;
      paused = false;
      introTimer = 0;
      elapsed = 0;
      gameState = 'PLAYING';
      updateHomeStageUI();
      resizeCamera();
      if (!sound.muted) sound.startMusic();
      else sound.stopMusic();

      player.x = 0; player.y = 0; player.z = 7.4;
      player.vx = 0; player.vy = 0; player.vz = 0;
      player.targetX = 0; player.targetZ = 7.4;
      player.shields = 3;
      player.falling = false; player.fallTimer = 0;
      player.dashTimer = 0; player.dashCooldown = 0;
      player.stunTimer = 0; player.invulnTimer = 0;
      player.grazes = 0; player.ringOuts = 0; player.combo = 0; player.comboTimer = 0; player.score = 0;
      player.coyoteTimer = 0.12; player.jumpAirGrace = 0;
      player.ledgeGraceTimer = LEDGE_GRACE_SEC; player.ledgeSaveUsed = false;
      playerGroup.visible = true; playerMesh.visible = true; cooldownRingMesh.visible = true;
      playerGroup.position.set(player.x, 0, player.z);
      playerMesh.rotation.set(0, 0, 0);
      povYaw = Math.atan2(-player.x, -player.z);
      povPitch = -0.14;
      updateShieldUI();
      updateDashSliderUI();
      updateAliveHUD();

      tutorialSession = {
        step: 0,
        stepTimer: 0,
        completed: false,
        autoPlayAfter: Boolean(autoPlayAfter),
        grazeOrbTimer: 0,
        dummyBot: null,
        ringTriggered: false,
        safeRingMesh: null
      };
      spawnSlam(player.x, player.z, 2.2, 1.55);
      updateTutorialHud();
    }

    function stepTutorialSession(dt) {
      if (!tutorialSession || tutorialSession.completed) return;
      tutorialSession.stepTimer += dt;
      document.getElementById('timer-val').textContent = 'TRAIN';
      document.getElementById('phase-tag').textContent = `STEP ${tutorialSession.step + 1} / 4`;
      document.getElementById('pace-pill').textContent = '1.0x';

      if (tutorialSession.step === 0) {
        if (slams.length === 0 && tutorialSession.stepTimer > 0.35) {
          spawnSlam(player.x, player.z, 2.2, 1.55);
        }
        for (let i = 0; i < slams.length; i++) {
          if (slams[i].impacted && !slams[i].hitPlayer) {
            sound.playReady();
            spawnFloatPopup(player.x, player.z, 'CLEAN DODGE!', 'graze');
            advanceTutorialStep(1);
            return;
          }
        }
      } else if (tutorialSession.step === 1) {
        tutorialSession.grazeOrbTimer -= dt;
        if (tutorialSession.grazeOrbTimer <= 0 && projectiles.length < 3) {
          tutorialSession.grazeOrbTimer = 1.35;
          const baseAng = Math.atan2(player.z, player.x);
          const dist = Math.max(2.5, Math.hypot(player.x, player.z));
          const sideOffset = (Math.random() > 0.5 ? 1 : -1) * Math.atan2(0.78, dist);
          const ang = baseAng + sideOffset;
          const spd = 4.6;
          const m = makeBurstMesh();
          m.position.set(Math.cos(ang) * 1.1, 0.6, Math.sin(ang) * 1.1);
          if (currentThemeKey === 'slate' || currentThemeKey === 'sunset') m.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang));
          hazardGroup.add(m);
          projectiles.push({
            id: nextHazardId++,
            x: m.position.x, z: m.position.z,
            vx: Math.cos(ang) * spd, vz: Math.sin(ang) * spd,
            hitR: 0.44, kind: 'orb', isDown: false, mesh: m, spin: currentThemeKey !== 'slate' && currentThemeKey !== 'sunset', grazed: false, hitPlayer: false, nearMiss: false
          });
        }
      } else if (tutorialSession.step === 2) {
        const db = tutorialSession.dummyBot;
        if (db && db.alive && db.tagEl) {
          const pt = projectWorldToScreen(db.x, 1.8, db.z);
          if (pt) {
            db.tagEl.style.opacity = '1';
            db.tagEl.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          } else {
            db.tagEl.style.opacity = '0';
          }
        }
      } else if (tutorialSession.step === 3) {
        if (tutorialSession.safeRingMesh) {
          const sc = 1 + 0.025 * Math.sin(elapsed * 7);
          tutorialSession.safeRingMesh.scale.set(sc, sc, 1);
          tutorialSession.safeRingMesh.material.opacity = 0.62 + 0.24 * Math.sin(elapsed * 7);
        }
        const outerR = ringObjs[3];
        if (outerR && (outerR.state === 'FALLING' || outerR.state === 'GONE') && Math.hypot(player.x, player.z) < 10.2) {
          advanceTutorialStep(4);
        }
      }
    }

    function openTutorial(force = false) {
      if (hasSeenTutorial && !force) {
        startRun();
        return;
      }
      startTutorialRun(!force);
      return;
      tutorialManualView = Boolean(force);
      sound.init();
      if (!sound.muted && (!sound.musicPlaying || sound.musicMode !== 'menu')) sound.startMenuMusic();
      tutorialOpen = true;
      tutorialSlide = 0;
      const startEl = document.getElementById('start-overlay');
      startEl.classList.add('hidden');
      startEl.inert = true;
      const tutEl = document.getElementById('tutorial-modal');
      tutEl.classList.add('show');
      tutEl.inert = false;
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
      renderTutorialSlide(0);
    }

    function closeTutorialToMenu() {
      tutorialOpen = false;
      const tutEl = document.getElementById('tutorial-modal');
      tutEl.classList.remove('show');
      tutEl.inert = true;
      const startEl = document.getElementById('start-overlay');
      startEl.classList.remove('hidden');
      startEl.inert = false;
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    }

    function closeTutorialAndStart() {
      hasSeenTutorial = true;
      try { localStorage.setItem(TUTORIAL_SEEN_KEY, '1'); } catch (e) {}
      tutorialOpen = false;
      const tutEl = document.getElementById('tutorial-modal');
      tutEl.classList.remove('show');
      tutEl.inert = true;
      startRun();
    }

    function prevTutorial() {
      if (tutorialSlide > 0) {
        renderTutorialSlide(tutorialSlide - 1);
      } else {
        closeTutorialToMenu();
      }
    }

    function advanceTutorial() {
      if (tutorialSlide < TUTORIAL_SLIDES.length - 1) {
        renderTutorialSlide(tutorialSlide + 1);
      } else if (tutorialManualView) {
        hasSeenTutorial = true;
        try { localStorage.setItem(TUTORIAL_SEEN_KEY, '1'); } catch (e) {}
        closeTutorialToMenu();
      } else {
        closeTutorialAndStart();
      }
    }

    function enterSetupStage() {
      homeStage = 'setup';
      inspectMode = false;
      updateHomeStageUI();
    }

    function enterHeroStage() {
      homeStage = 'hero';
      inspectMode = false;
      updateHomeStageUI();
    }

    document.getElementById('btn-tut-prev').addEventListener('click', prevTutorial);
    document.getElementById('btn-tut-next').addEventListener('click', advanceTutorial);
    document.getElementById('btn-play').addEventListener('click', enterSetupStage);
    document.getElementById('btn-start-run').addEventListener('click', () => openTutorial(false));
    document.getElementById('btn-setup-back').addEventListener('click', enterHeroStage);
    document.getElementById('btn-tutorial').addEventListener('click', () => startTutorialRun(false));
    document.getElementById('btn-pause-tutorial')?.addEventListener('click', () => startTutorialRun(false));
    document.getElementById('btn-tut-hud-skip')?.addEventListener('click', () => {
      hasSeenTutorial = true;
      try { localStorage.setItem(TUTORIAL_SEEN_KEY, '1'); } catch (e) {}
      cleanupTutorialSession();
      goToMenu();
    });
    document.getElementById('btn-tut-hud-exit')?.addEventListener('click', () => {
      cleanupTutorialSession();
      goToMenu();
    });
    document.getElementById('btn-tut-play-daily')?.addEventListener('click', () => {
      hasSeenTutorial = true;
      try { localStorage.setItem(TUTORIAL_SEEN_KEY, '1'); } catch (e) {}
      cleanupTutorialSession();
      startRun();
    });
    document.getElementById('btn-tut-replay')?.addEventListener('click', () => startTutorialRun(false));
    document.getElementById('btn-tut-done-menu')?.addEventListener('click', () => {
      cleanupTutorialSession();
      goToMenu();
    });
    document.getElementById('btn-retry').addEventListener('click', startRun);
    document.getElementById('btn-next-level').addEventListener('click', () => {
      if (currentArenaLevel < 5) {
        setArenaLevel(currentArenaLevel + 1);
        startRun();
      }
    });
    document.getElementById('btn-menu').addEventListener('click', goToMenu);
    function unlockMenuAudio(e) {
      if (gameState !== 'START') return;
      if (e && e.target && typeof e.target.closest === 'function' && (e.target.closest('#btn-retry') || e.target.closest('#btn-next-level') || e.target.closest('#btn-mute'))) return;
      sound.init();
      if (sound.ctx && sound.ctx.state === 'suspended') {
        sound.ctx.resume().then(() => {
          if (gameState === 'START' && !sound.muted && (!sound.musicPlaying || sound.musicMode !== 'menu')) sound.startMenuMusic();
        }).catch(() => {});
      }
      if (!sound.muted && sound.ctx && sound.ctx.state === 'running' && (!sound.musicPlaying || sound.musicMode !== 'menu')) {
        sound.startMenuMusic();
      }
    }
    window.addEventListener('pointerdown', unlockMenuAudio, { capture: true, passive: true });
    window.addEventListener('mousedown', unlockMenuAudio, { capture: true, passive: true });
    window.addEventListener('touchstart', unlockMenuAudio, { capture: true, passive: true });
    window.addEventListener('click', unlockMenuAudio, { capture: true, passive: true });
    window.addEventListener('touchend', unlockMenuAudio, { capture: true, passive: true });
    window.addEventListener('keydown', unlockMenuAudio, { capture: true, passive: true });
    window.addEventListener('wheel', unlockMenuAudio, { capture: true, passive: true });
    window.addEventListener('focus', unlockMenuAudio, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && gameState === 'START' && !sound.muted) unlockMenuAudio();
    });
    if (gameState === 'START' && !sound.muted && (!sound.musicPlaying || sound.musicMode !== 'menu')) {
      sound.startMenuMusic();
    }
    let inspectReturnTheme = null;
    document.getElementById('btn-inspect').addEventListener('click', () => {
      inspectReturnStage = homeStage;
      inspectReturnTheme = currentThemeKey;
      inspectMode = true;
      updateHomeStageUI();
      const startEl = document.getElementById('start-overlay');
      startEl.classList.add('hidden');
      startEl.inert = true;
      document.getElementById('inspect-bar').classList.add('show');
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    });
    document.getElementById('btn-inspect-back').addEventListener('click', () => {
      inspectMode = false;
      homeStage = inspectReturnStage;
      if (inspectReturnTheme && THEMES[inspectReturnTheme] && currentThemeKey !== inspectReturnTheme) {
        applyTheme(inspectReturnTheme);
      }
      inspectReturnTheme = null;
      syncDailyThemeLockUI();
      renderDailyMetaUI();
      updateHomeStageUI();
      document.getElementById('inspect-bar').classList.remove('show');
      const startEl = document.getElementById('start-overlay');
      startEl.classList.remove('hidden');
      startEl.inert = false;
      if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    });
    document.getElementById('btn-mute').addEventListener('click', (e) => {
      sound.init();
      const m = sound.toggleMute();
      document.getElementById('ico-on').style.display = m ? 'none' : 'block';
      document.getElementById('ico-off').style.display = m ? 'block' : 'none';
      if (e.currentTarget && typeof e.currentTarget.blur === 'function') e.currentTarget.blur();
    });

    // =========================================================================
    // 11. GAMEPLAY UPDATE — PROGRESSIVE PACE, RINGS, BOTS & HAZARDS
    // =========================================================================
    function updateRings(dt) {
      let warningText = '';
      let isChargingOnly = false;
      ringObjs.forEach((r) => {
        if (r.id === 0) return;
        if (tutorialSession && (tutorialSession.step !== 3 || r.id !== 3)) return;
        if (typeof coopSession !== 'undefined' && coopSession && !coopSession.isBrawl && r.id !== 3) return;

        if (r.state === 'SOLID' && elapsed >= r.loadAt) {
          r.state = 'LOADING';
          r.loaderGrp.visible = true;
          r.loaderGrp.rotation.y = 0;
        }

        if (r.state === 'LOADING') {
          const loadProgress = Math.min(1, (elapsed - r.loadAt) / r.loadDur);
          if (!warningText) {
            warningText = `${r.label} CHARGING`;
            isChargingOnly = true;
          }

          // Clockwise rotating dotted loader filling toward 360°
          r.loaderGrp.rotation.y -= dt * 0.72;
          const totalDots = r.loaderDots.length;
          const headSpan = 1.8 / totalDots;
          const activeColor = loadProgress > 0.7 ? 0xF43F5E : 0xF59E0B;
          r.loaderDots.forEach((d) => {
            const bx = d.baseScaleX || 1;
            if (d.frac <= loadProgress) {
              const isHead = (loadProgress - d.frac) <= headSpan;
              d.mat.color.setHex(isHead ? 0xFFFFFF : activeColor);
              d.mat.opacity = isHead ? 1.0 : 0.92;
              const sc = isHead ? 1.32 : 1.04;
              d.mesh.scale.set(sc * bx, 1, sc);
            } else {
              d.mat.color.setHex(0xF59E0B);
              d.mat.opacity = 0.14;
              d.mesh.scale.set(0.85 * bx, 1, 0.85);
            }
          });

          r.mat.color.setHex(r.baseColor);
          r.mat.emissive.setHex(0xD97706);
          r.mat.emissiveIntensity = 0.14 + loadProgress * 0.24;

          if (loadProgress >= 1) {
            r.state = 'WARNING';
            r.warnBeepTimer = 0;
            sound.playRingLock();
            r.loaderDots.forEach((d) => {
              const bx = d.baseScaleX || 1;
              d.mat.color.setHex(0xFFFFFF);
              d.mat.opacity = 1.0;
              d.mesh.scale.set(1.2 * bx, 1, 1.2);
            });
          }
        } else if (r.state === 'WARNING') {
          // Circle complete -> wait 2.0s before dropping
          const timeLeft = Math.max(0, r.dropAt - elapsed);
          warningText = `${r.label} DROPPING · ${timeLeft.toFixed(1)}s`;
          isChargingOnly = false;

          r.loaderGrp.rotation.y -= dt * 0.48;
          const lockPulse = 0.5 + 0.5 * Math.sin(elapsed * 22);
          r.loaderDots.forEach((d) => {
            const bx = d.baseScaleX || 1;
            d.mat.color.setHex(lockPulse > 0.55 ? 0xFFFFFF : 0xF43F5E);
            d.mat.opacity = 0.78 + lockPulse * 0.22;
            const sc = 1.05 + lockPulse * 0.2;
            d.mesh.scale.set(sc * bx, 1, sc);
          });

          const pulse = 0.5 + 0.5 * Math.sin(elapsed * 24);
          r.mat.color.setHex(0xE11D48);
          r.mat.emissive.setHex(0xE11D48);
          r.mat.emissiveIntensity = 0.45 + pulse * 0.65;
          r.grp.position.x = (Math.random() - 0.5) * 0.16;
          r.grp.position.z = (Math.random() - 0.5) * 0.16;

          r.warnBeepTimer -= dt;
          if (r.warnBeepTimer <= 0) {
            r.warnBeepTimer = 0.48;
            sound.playRingWarning();
            const a = Math.random() * Math.PI * 2;
            const rad = (r.inner + r.outer) * 0.5;
            spawnParticles(Math.cos(a) * rad, 0.2, Math.sin(a) * rad, 0xE11D48, 4, 6.0);
          }

          if (elapsed >= r.dropAt) {
            r.state = 'FALLING';
            r.fallVel = 0;
            r.tiltX = (Math.random() - 0.5) * 0.35;
            r.tiltZ = (Math.random() - 0.5) * 0.35;
            r.grp.position.x = 0;
            r.grp.position.z = 0;
            shakeIntensity = 0.48;
            sound.playRingDrop();
          }
        } else if (r.state === 'FALLING') {
          const gProfRing = GAME_LEVEL_PROFILES[currentGameLevel] || GAME_LEVEL_PROFILES.medium;
          const ringFallAccel = (typeof coopSession !== 'undefined' && coopSession && coopSession.isBrawl)
            ? 18
            : (gProfRing.fallAccel || 30);
          r.fallVel += ringFallAccel * dt;
          r.grp.position.y -= r.fallVel * dt;
          r.grp.rotation.x += r.tiltX * dt;
          r.grp.rotation.z += r.tiltZ * dt;
          if (r.grp.position.y < -35) {
            r.state = 'GONE';
            r.grp.visible = false;
          }
        }
      });

      const alertEl = document.getElementById('ring-alert');
      if (typeof coopSession !== 'undefined' && coopSession && coopSession.isBrawl && coopSession.brawlShrink) {
        const baseR = getBaseActiveArenaRadius();
        const curR = getActiveArenaRadius();
        const shrinkScale = baseR > 0 ? Math.max(0.001, curR / baseR) : 0.001;
        ringObjs.forEach((r) => {
          if (r.state !== 'FALLING' && r.state !== 'GONE') {
            if (curR <= 0.12) {
              r.grp.visible = false;
            } else {
              r.grp.visible = true;
              r.grp.scale.set(shrinkScale, 1, shrinkScale);
              if (curR < 3.5) {
                const pulse = 0.5 + 0.5 * Math.sin(elapsed * 18);
                r.mat.emissive.setHex(0xE11D48);
                r.mat.emissiveIntensity = 0.25 + pulse * 0.45;
              }
            }
          }
        });
        if (!warningText) {
          warningText = curR > 0.12 ? `FINAL SHRINK · ${curR.toFixed(1)}m LEFT` : 'ARENA GONE · LAST STANDING';
          isChargingOnly = false;
        }
      } else if (typeof coopSession !== 'undefined' && coopSession && coopSession.overtime) {
        const baseR = getBaseActiveArenaRadius();
        const curR = getActiveArenaRadius();
        const shrinkScale = baseR > 0 ? Math.max(0.1, curR / baseR) : 1;
        ringObjs.forEach((r) => {
          if (r.state !== 'FALLING' && r.state !== 'GONE') {
            r.grp.scale.set(shrinkScale, 1, shrinkScale);
          }
        });
        if (!warningText) {
          warningText = 'OVERTIME · PLATFORM SHRINKING';
          isChargingOnly = false;
        }
      }
      if (warningText) {
        alertEl.textContent = warningText;
        alertEl.classList.add('show');
        alertEl.classList.toggle('charging', isChargingOnly);
      } else {
        alertEl.classList.remove('show', 'charging');
      }
    }

    function updateBotsAndCollisions(dt, pace) {
      const activeR = getActiveArenaRadius();
      const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
      let safeR = activeR * Math.cos(Math.PI / 8) - (activeR <= 5.5 ? Math.min(0.85, activeR * 0.25) : 1.45);
      ringObjs.forEach((r) => {
        if (r.id === 0) return;
        if (typeof coopSession !== 'undefined' && coopSession && !coopSession.isBrawl && r.id !== 3) return;
        if (r.state === 'WARNING') {
          safeR = Math.min(safeR, r.inner * Math.cos(Math.PI / 8) - (r.inner <= 5.0 ? 0.75 : 1.15));
        } else if (r.state === 'LOADING' && (elapsed - r.loadAt) / r.loadDur > 0.08) {
          safeR = Math.min(safeR, r.inner * Math.cos(Math.PI / 8) - (r.inner <= 5.0 ? 0.65 : 1.00));
        }
      });
      const isBrawlShrinking = Boolean(coopSession && coopSession.isBrawl && coopSession.brawlShrink);
      safeR = isBrawlShrinking ? Math.max(0.0, safeR) : Math.max(2.4, safeR);
      const minBand = isBrawlShrinking ? Math.min(2.0, activeR * 0.35) : (activeR <= 5.5 ? 2.0 : (activeR > 21.0 ? 5.4 : 3.6));

      function isHazardSpot(px, pz, margin = 0) {
        if (Math.hypot(px, pz) > Math.min(safeR, getOctagonEdgeRadius(px, pz, activeR) - 0.95)) return true;
        for (let i = 0; i < slams.length; i++) {
          if (Math.hypot(px - slams[i].x, pz - slams[i].z) < slams[i].radius + 1.1 + margin) return true;
        }
        for (let i = 0; i < zones.length; i++) {
          if (Math.hypot(px - zones[i].x, pz - zones[i].z) < zones[i].radius + 0.9 + margin) return true;
        }
        const pAng = Math.atan2(pz, px);
        for (let i = 0; i < beams.length; i++) {
          if (distPointToRay(px, pz, beams[i].angle, beams[i].len) < 2.2 + margin) return true;
          const sweepSign = beams[i].baseSpeed >= 0 ? 1 : -1;
          const ad = angleDiff(pAng, beams[i].angle) * sweepSign;
          if (ad > -0.25 && ad < 0.65) return true;
        }
        for (let i = 0; i < snipers.length; i++) {
          if (distPointToRay(px, pz, snipers[i].ang, snipers[i].len) < 1.55 + margin) return true;
        }
        return false;
      }

      function isDashPathSafe(bot, dirX, dirZ, dist = 4.1) {
        for (let f = 0.25; f <= 1.01; f += 0.25) {
          const sx = bot.x + dirX * dist * f;
          const sz = bot.z + dirZ * dist * f;
          if (Math.hypot(sx, sz) > Math.min(safeR, getOctagonEdgeRadius(sx, sz, activeR) - 0.9)) return false;
          for (let i = 0; i < beams.length; i++) {
            if (beams[i].age >= beams[i].warmup && distPointToRay(sx, sz, beams[i].angle, beams[i].len) < 1.25) return false;
          }
          for (let i = 0; i < slams.length; i++) {
            if (Math.hypot(sx - slams[i].x, sz - slams[i].z) < slams[i].radius + 0.75) return false;
          }
        }
        return true;
      }

      const prof = BOT_LEVEL_PROFILES[currentBotLevel] || BOT_LEVEL_PROFILES.medium;
      let activePushers = bots.filter((ob) => ob.alive && !ob.falling && (ob.windupTimer > 0 || (ob.dashTimer > 0 && ob.aiState === 'PRESS'))).length;
      bots.forEach((b, botIdx) => {
        if (!b.alive && !b.falling) return;

        if (b.falling) {
          b.vy -= 30 * dt;
          b.y += b.vy * dt;
          b.x += b.vx * dt;
          b.z += b.vz * dt;
          b.grp.position.set(b.x, b.y, b.z);
          b.mesh.rotation.x += dt * 7;
          b.mesh.rotation.z += dt * 5;
          if (b.y < -18) { b.grp.visible = false; b.falling = false; }
          return;
        }

        if (b.invulnTimer > 0) b.invulnTimer -= dt;
        if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
        if (b.stunTimer > 0) b.stunTimer -= dt;
        if (b.wellPullTimer > 0) b.wellPullTimer = Math.max(0, b.wellPullTimer - dt);
        if (b.chillTimer > 0) b.chillTimer = Math.max(0, b.chillTimer - dt);
        if (b.chillPopCooldown > 0) b.chillPopCooldown = Math.max(0, b.chillPopCooldown - dt);
        if (b.dashCooldown > 0) b.dashCooldown -= dt;
        if (b.bumpCooldown > 0) b.bumpCooldown = Math.max(0, b.bumpCooldown - dt);

        if (b.hitFlash > 0) {
          b.mat.emissive.setHex(0xF43F5E);
          b.mat.emissiveIntensity = 0.75 * (b.hitFlash / 0.28);
        } else if (b.chillTimer > 0) {
          b.mat.emissive.setHex(0x38BDF8);
          b.mat.emissiveIntensity = 0.62;
          if (Math.random() < 0.16) {
            vfx.spawnSparks(b.x, 0.55, b.z, 0xBAE6FD, 1, 1.4, 2.2, { themed: false });
          }
        } else {
          b.mat.emissive.setHex(0x000000);
          b.mat.emissiveIntensity = 0;
        }

        const distCenter = Math.hypot(b.x, b.z) || 0.01;
        const edgeDist = getOctagonEdgeRadius(b.x, b.z, activeR);
        const rx = b.x / distCenter;
        const rz = b.z / distCenter;

        if (b.aiState === 'TUTORIAL_DUMMY') {
          b.vx *= Math.pow(0.06, dt);
          b.vz *= Math.pow(0.06, dt);
        } else if (b.stunTimer > 0) {
          b.aiState = 'ROAM';
          b.dashTimer = 0;
          b.windupTimer = 0;
          b.vx *= Math.pow(0.08, dt);
          b.vz *= Math.pow(0.08, dt);
        } else if (b.windupTimer > 0) {
          const dashDist = (prof.dashSpeed + pace * 2.2) * 0.21;
          if (!isDashPathSafe(b, b.dashDirX, b.dashDirZ, dashDist)) {
            b.windupTimer = 0;
            b.aiState = 'ROAM';
            b.goalTimer = 0;
          } else {
            b.windupTimer -= dt;
            b.vx *= Math.pow(0.04, dt);
            b.vz *= Math.pow(0.04, dt);
            b.mat.emissive.setHex(0xFFFFFF);
            b.mat.emissiveIntensity = 0.55 + Math.sin(elapsed * 38) * 0.25;
            if (b.windupTimer <= 0) {
              b.aiState = 'DASHING';
              b.dashTimer = 0.21;
              b.dashCooldown = prof.dashCooldownMin + Math.random() * prof.dashCooldownSpan;
              sound.playDash();
            }
          }
        } else if (b.dashTimer > 0) {
          b.dashTimer -= dt;
          if (distCenter > edgeDist - 0.95 && (b.dashDirX * rx + b.dashDirZ * rz) > 0.15) {
            b.dashDirX = -rx;
            b.dashDirZ = -rz;
          }
          b.vx = b.dashDirX * (prof.dashSpeed + pace * 2.2);
          b.vz = b.dashDirZ * (prof.dashSpeed + pace * 2.2);
          b.mat.emissive.setHex(b.color);
          b.mat.emissiveIntensity = 0.65;
          if (b.dashTimer <= 0) {
            b.aiState = 'ROAM';
            b.goalTimer = 0;
            b.stateTimer = 1.0 + Math.random() * 1.2;
          }
        } else {
          const radialOutVel = b.vx * rx + b.vz * rz;

          if (b.dashCooldown <= 0 && distCenter > edgeDist - 1.32 && (radialOutVel > 0.65 || distCenter > safeR + 0.45) && Math.random() < prof.saveChance) {
            b.dashDirX = -rx;
            b.dashDirZ = -rz;
            b.aiState = 'DASHING';
            b.dashTimer = 0.20;
            b.dashCooldown = prof.dashCooldownMin + Math.random() * prof.dashCooldownSpan;
            b.vx = b.dashDirX * (prof.dashSpeed + pace * 2.2);
            b.vz = b.dashDirZ * (prof.dashSpeed + pace * 2.2);
          } else {
            b.stateTimer -= dt;
            if (b.stateTimer <= 0) {
              if (Math.random() < b.aggression * prof.huntWeight && Math.hypot(player.x, player.z) > 2.4 && distCenter < safeR - 0.7) {
                b.aiState = 'PRESS';
                b.stateTimer = 1.4 + Math.random() * 1.5;
              } else {
                b.aiState = 'ROAM';
                if (beams.length > 0 && Math.random() < (currentBotLevel === 'easy' ? 0.45 : currentBotLevel === 'medium' ? 0.62 : 0.80)) {
                  b.orbitDir = beams[0].baseSpeed >= 0 ? 1 : -1;
                } else if (Math.random() < 0.28) {
                  b.orbitDir *= -1;
                }
                b.stateTimer = 1.5 + Math.random() * 1.6;
              }
            }

            // Re-pick goal cleanly whenever stale, unsafe, or across an approaching beam ray
            b.goalTimer -= dt;
            let beamBlocksGoal = false;
            const bAng = Math.atan2(b.z, b.x);
            const gAng = Math.atan2(b.goalZ, b.goalX);
            beams.forEach((bm) => {
              const d = distPointToRay(b.x, b.z, bm.angle, bm.len);
              if (d < 3.2) {
                const sweepSign = bm.baseSpeed >= 0 ? 1 : -1;
                const dBot = angleDiff(bAng, bm.angle) * sweepSign;
                const dGoal = angleDiff(gAng, bAng) * sweepSign;
                if (dBot > -0.3 && dBot < 0.85 && dGoal < 0.05) beamBlocksGoal = true;
              }
            });

            const distGoal = Math.hypot(b.goalX - b.x, b.goalZ - b.z);
            const goalR = Math.hypot(b.goalX, b.goalZ);
            if (b.goalTimer <= 0 || distGoal < 1.2 || goalR > safeR || goalR < minBand - 0.2 || beamBlocksGoal || isHazardSpot(b.goalX, b.goalZ, 0.15)) {
              const maxR = Math.max(minBand + 0.35, safeR - 0.55);
              let chosenX = 0, chosenZ = 0, found = false;

              if (b.aiState === 'PRESS') {
                const isAlliedToBot = (entTeam) =>
                  Boolean(coopSession && coopSession.isBrawl && (coopSession.teamSize || 1) > 1 && entTeam === b.teamId);
                let targetObj = coopSession ? getNearestAliveHuman(b.x, b.z, b.teamId) : player;
                if (coopSession && coopSession.isBrawl && brawlSession && Array.isArray(brawlSession.gadgets)) {
                  const baitDecoy = brawlSession.gadgets.find((gd) => gd.kind === 'decoy' && !isAlliedToBot(gd.ownerTeam));
                  if (baitDecoy) {
                    targetObj = { x: baitDecoy.x, z: baitDecoy.z, teamId: baitDecoy.ownerTeam };
                  } else if (isAlliedToBot(targetObj.teamId ?? coopSession.localTeamId)) {
                    const enemyHuman = coopSession.humans.find((eh) => eh.alive && !eh.falling && !eh.cloaked && !isAlliedToBot(eh.teamId));
                    const enemyBot = bots.find((eb) => eb !== b && eb.alive && !eb.falling && !isAlliedToBot(eb.teamId));
                    targetObj = enemyHuman || enemyBot || targetObj;
                  }
                }
                let pDist = Math.hypot(targetObj.x, targetObj.z) || 1;
                if (currentBotLevel !== 'easy' && Math.random() < 0.28) {
                  let bestRival = null, bestR = 0;
                  bots.forEach((rb) => {
                    if (rb !== b && rb.alive && !rb.falling && !isAlliedToBot(rb.teamId)) {
                      const rr = Math.hypot(rb.x, rb.z);
                      if (rr > bestR) { bestR = rr; bestRival = rb; }
                    }
                  });
                  if (bestRival && bestR > pDist) { targetObj = bestRival; pDist = bestR; }
                }
                const flankAng = Math.atan2(targetObj.z, targetObj.x) + (Math.random() - 0.5) * 0.4;
                const flankR = Math.max(minBand, Math.min(maxR - 0.25, pDist - 0.95));
                const fx = Math.cos(flankAng) * flankR;
                const fz = Math.sin(flankAng) * flankR;
                if (!isHazardSpot(fx, fz)) { chosenX = fx; chosenZ = fz; found = true; }
              }

              if (!found) {
                const sweepOrbit = beams.length > 0 ? (beams[0].baseSpeed >= 0 ? 1 : -1) : b.orbitDir;
                for (let attempt = 0; attempt < 12; attempt++) {
                  const step = sweepOrbit * (0.42 + Math.random() * 0.72 + attempt * 0.26);
                  const rad = minBand + Math.random() * (maxR - minBand);
                  const cx = Math.cos(bAng + step) * rad;
                  const cz = Math.sin(bAng + step) * rad;
                  if (!isHazardSpot(cx, cz)) { chosenX = cx; chosenZ = cz; found = true; break; }
                }
              }

              if (!found) {
                const sweepOrbit = beams.length > 0 ? (beams[0].baseSpeed >= 0 ? 1 : -1) : b.orbitDir;
                const safeAng = bAng + sweepOrbit * 0.85;
                const safeRad = (minBand + maxR) * 0.52;
                chosenX = Math.cos(safeAng) * safeRad;
                chosenZ = Math.sin(safeAng) * safeRad;
              }
              b.goalX = chosenX;
              b.goalZ = chosenZ;
              b.goalTimer = (b.aiState === 'PRESS' ? 0.55 : 0.75) + Math.random() * 0.55;
            }

            // Smart offensive dash: only trigger when trajectory stays cleanly on safe ground
            const dashTarget = coopSession ? getNearestAliveHuman(b.x, b.z) : player;
            const distToPlayer = Math.hypot(dashTarget.x - b.x, dashTarget.z - b.z);
            const canPushPlayer = prof.maxSimultaneousPushers > 0
              && activePushers < prof.maxSimultaneousPushers
              && dashTarget.stunTimer <= 0
              && dashTarget.dashTimer <= 0
              && b.dashCooldown <= 0
              && distCenter < safeR - 0.65;

            if (canPushPlayer && distToPlayer < 4.7 && distToPlayer > 1.2) {
              const pDist = Math.hypot(dashTarget.x, dashTarget.z);
              const playerOutside = pDist > distCenter + 0.25 && pDist > activeR * 0.45;
              const chance = (playerOutside ? prof.dashChanceEdge : prof.dashChanceNormal) * (getArenaLevelSpec(currentArenaLevel).botAggroMult || 1.0);
              if (chance > 0 && Math.random() < chance) {
                const leadX = dashTarget.x + dashTarget.vx * 0.13 - b.x;
                const leadZ = dashTarget.z + dashTarget.vz * 0.13 - b.z;
                const ld = Math.hypot(leadX, leadZ) || 1;
                const dx = leadX / ld, dz = leadZ / ld;
                const dashDist = (prof.dashSpeed + pace * 2.2) * 0.21;
                if (isDashPathSafe(b, dx, dz, dashDist)) {
                  b.dashDirX = dx;
                  b.dashDirZ = dz;
                  b.aiState = 'PRESS';
                  b.windupTimer = prof.dashWindup;
                  activePushers++;
                }
              }
            }

            const gDx = b.goalX - b.x;
            const gDz = b.goalZ - b.z;
            const gLen = Math.hypot(gDx, gDz) || 1;
            let goalX = (gDx / gLen) * 8.5;
            let goalZ = (gDz / gLen) * 8.5;
            let evadeX = 0, evadeZ = 0;
            let dangerLevel = 0;

            if (distCenter < minBand) {
              const cPush = (1 - distCenter / minBand) * 16.0;
              evadeX += rx * cPush;
              evadeZ += rz * cPush;
            }

            slams.forEach((s) => {
              const dx = b.x - s.x, dz = b.z - s.z;
              const d = Math.hypot(dx, dz) || 0.01;
              const warnR = s.radius + 1.65;
              if (d < warnR) {
                const urg = 1 - d / warnR;
                const w = urg * prof.hazardAvoid * (s.age > s.telegraphDur * 0.55 ? 1.4 : 1.0);
                if (d < 0.25) {
                  evadeX -= rx * w;
                  evadeZ -= rz * w;
                } else {
                  evadeX += (dx / d) * w;
                  evadeZ += (dz / d) * w;
                }
                dangerLevel += urg;
              }
            });

            zones.forEach((zn) => {
              const dx = b.x - zn.x, dz = b.z - zn.z;
              const d = Math.hypot(dx, dz) || 0.01;
              const warnR = zn.radius + 1.15;
              if (d < warnR) {
                const urg = 1 - d / warnR;
                const w = urg * prof.hazardAvoid * 1.1;
                evadeX += (dx / d) * w;
                evadeZ += (dz / d) * w;
                dangerLevel += 0.8 * urg;
              }
            });

            let triggeredEvadeDash = false;
            beams.forEach((bm) => {
              if (triggeredEvadeDash) return;
              const d = distPointToRay(b.x, b.z, bm.angle, bm.len);
              const baseWarn = currentBotLevel === 'easy' ? 1.85 : (currentBotLevel === 'medium' ? 2.45 : 2.95);
              const warnR = bm.age >= bm.warmup ? baseWarn : baseWarn * 0.72;
              const bx = Math.cos(bm.angle), bz = Math.sin(bm.angle);
              const projAlong = b.x * bx + b.z * bz;
              if (d < warnR && projAlong > -0.8) {
                const sweepSign = bm.baseSpeed >= 0 ? 1 : -1;
                const aheadX = -bz * sweepSign;
                const aheadZ = bx * sweepSign;
                const side = bx * b.z - bz * b.x;
                const isAhead = (side * sweepSign) >= 0;
                const escSign = (isAhead || d < 0.65) ? 1 : -1;
                const escX = aheadX * escSign;
                const escZ = aheadZ * escSign;

                // Only medium/hard bots smartly cancel goal velocity into beams
                if (currentBotLevel !== 'easy') {
                  const opp = goalX * escX + goalZ * escZ;
                  if (opp < 0) {
                    goalX -= escX * opp;
                    goalZ -= escZ * opp;
                  }
                }

                if (prof.beamEvadeDash && bm.age >= bm.warmup && d < 1.15 && b.dashCooldown <= 0 && Math.random() < (currentBotLevel === 'hard' ? 0.72 : 0.42)) {
                  const dashDist = (prof.dashSpeed + pace * 2.2) * 0.21;
                  if (isDashPathSafe(b, escX, escZ, dashDist)) {
                    b.dashDirX = escX;
                    b.dashDirZ = escZ;
                    b.aiState = 'DASHING';
                    b.dashTimer = 0.20;
                    b.dashCooldown = prof.dashCooldownMin + Math.random() * prof.dashCooldownSpan;
                    b.vx = b.dashDirX * (prof.dashSpeed + pace * 2.2);
                    b.vz = b.dashDirZ * (prof.dashSpeed + pace * 2.2);
                    triggeredEvadeDash = true;
                    return;
                  }
                }
                const urg = 1 - d / warnR;
                const mult = currentBotLevel === 'easy' ? 1.05 : (d < 1.2 ? 1.65 : 1.25);
                const w = urg * prof.hazardAvoid * mult;
                evadeX += escX * w;
                evadeZ += escZ * w;
                if (distCenter < minBand + 0.6 && d < 1.6) {
                  evadeX += rx * (w * 0.45);
                  evadeZ += rz * (w * 0.45);
                }
                dangerLevel += urg * 1.4;
              }
            });

            if (!triggeredEvadeDash && prof.dodgesSnipers) {
              const warnR = currentBotLevel === 'easy' ? 1.85 : 2.25;
              snipers.forEach((sn) => {
                if (triggeredEvadeDash) return;
                const d = distPointToRay(b.x, b.z, sn.ang, sn.len);
                if (d < warnR) {
                  const side = Math.cos(sn.ang) * b.z - Math.sin(sn.ang) * b.x >= 0 ? 1 : -1;
                  const urg = 1 - d / warnR;
                  const escX = -Math.sin(sn.ang) * side;
                  const escZ = Math.cos(sn.ang) * side;
                  if (prof.beamEvadeDash && sn.age > sn.telegraph * 0.72 && d < 0.8 && b.dashCooldown <= 0) {
                    const dashDist = (prof.dashSpeed + pace * 2.2) * 0.21;
                    if (isDashPathSafe(b, escX, escZ, dashDist)) {
                      b.dashDirX = escX; b.dashDirZ = escZ; b.aiState = 'DASHING'; b.dashTimer = 0.19;
                      b.dashCooldown = prof.dashCooldownMin + Math.random() * prof.dashCooldownSpan;
                      b.vx = b.dashDirX * (prof.dashSpeed + pace * 2.2);
                      b.vz = b.dashDirZ * (prof.dashSpeed + pace * 2.2);
                      triggeredEvadeDash = true;
                      return;
                    }
                  }
                  const w = urg * prof.hazardAvoid * 1.25;
                  evadeX += escX * w;
                  evadeZ += escZ * w;
                  dangerLevel += urg * 1.1;
                }
              });
            }

            if (!triggeredEvadeDash && prof.dodgesProjectiles) {
              const lookDist = prof.projLookDist || 3.4;
              let bestPr = null, bestT = 99, bestMiss = 99, bestDx = 0, bestDz = 0, bestVSq = 1;
              projectiles.forEach((pr) => {
                const dx = b.x - pr.x, dz = b.z - pr.z;
                const d = Math.hypot(dx, dz);
                if (d < lookDist && d > 0.05) {
                  const dot = dx * pr.vx + dz * pr.vz;
                  if (dot > 0) {
                    const vSq = pr.vx * pr.vx + pr.vz * pr.vz || 1;
                    const tClosest = dot / vSq;
                    if (tClosest < 0.62) {
                      const missDist = Math.hypot(dx - pr.vx * tClosest, dz - pr.vz * tClosest);
                      const threatR = (pr.hitR || 0.44) + BOT_RADIUS + 0.36;
                      if (missDist < threatR && tClosest < bestT) {
                        bestPr = pr; bestT = tClosest; bestMiss = missDist; bestDx = dx; bestDz = dz; bestVSq = vSq;
                      }
                    }
                  }
                }
              });
              if (bestPr) {
                const pLen = Math.sqrt(bestVSq);
                const cross = bestPr.vx * bestDz - bestPr.vz * bestDx;
                const side = Math.abs(cross) > 0.08 ? (cross > 0 ? 1 : -1) : (botIdx % 2 === 0 ? 1 : -1);
                const latX = (-bestPr.vz / pLen) * side;
                const latZ = (bestPr.vx / pLen) * side;
                if (prof.beamEvadeDash && bestT < 0.22 && bestMiss < 0.72 && b.dashCooldown <= 0) {
                  const dashDist = (prof.dashSpeed + pace * 2.2) * 0.20;
                  if (isDashPathSafe(b, latX, latZ, dashDist)) {
                    b.dashDirX = latX; b.dashDirZ = latZ; b.aiState = 'DASHING'; b.dashTimer = 0.18;
                    b.dashCooldown = prof.dashCooldownMin + Math.random() * prof.dashCooldownSpan;
                    b.vx = b.dashDirX * (prof.dashSpeed + pace * 2.2);
                    b.vz = b.dashDirZ * (prof.dashSpeed + pace * 2.2);
                    triggeredEvadeDash = true;
                  }
                }
                if (!triggeredEvadeDash) {
                  const urg = Math.max(0.20, 1 - bestT / 0.62);
                  const w = urg * prof.hazardAvoid * 1.75;
                  evadeX += latX * w + (bestPr.vx / pLen) * (w * 0.2);
                  evadeZ += latZ * w + (bestPr.vz / pLen) * (w * 0.2);
                  dangerLevel += urg * 1.25;
                }
              }
            }

            // Personal-space separation between rival bots so they spread smoothly
            bots.forEach((ob) => {
              if (ob === b || !ob.alive || ob.falling) return;
              const dx = b.x - ob.x, dz = b.z - ob.z;
              const d = Math.hypot(dx, dz) || 0.01;
              if (d < 1.85) {
                const w = (1 - d / 1.85) * 7.0;
                evadeX += (dx / d) * w;
                evadeZ += (dz / d) * w;
              }
            });

            const goalFade = Math.max(0.12, 1 - dangerLevel * 0.75);
            let steerX = goalX * goalFade + evadeX;
            let steerZ = goalZ * goalFade + evadeZ;

            // Boundary Guard: never let hazard evasion steer a bot radially outward past safeR
            if (distCenter > safeR - 0.5) {
              const outSteer = steerX * rx + steerZ * rz;
              if (outSteer > 0) {
                steerX -= rx * outSteer * 1.2;
                steerZ -= rz * outSteer * 1.2;
              }
              const over = Math.max(0, distCenter - (safeR - 0.5));
              steerX -= rx * (10.0 + over * 22.0);
              steerZ -= rz * (10.0 + over * 22.0);
              dangerLevel += over * 0.45;
            }

            if (b.dashTimer <= 0) {
              const mag = Math.hypot(steerX, steerZ);
              if (mag > 0.15) {
                const speedBoost = dangerLevel > 0.25 ? 1.22 : 1.0;
                const arenaBotMult = Math.min(1.18, getArenaLevelSpec(currentArenaLevel).botAggroMult || 1.0);
                const chillMult = b.chillTimer > 0 ? 0.44 : 1.0;
                const wellTrapped = (b.wellPullTimer || 0) > 0;
                const wellMult = wellTrapped ? 0.32 : 1.0;
                const desiredSpd = (prof.baseSpd + (b.aiState === 'PRESS' ? 0.8 : 0)) * prof.spdMult * Math.max(1.0, pace) * speedBoost * arenaBotMult * chillMult * wellMult;
                const steerLerp = wellTrapped ? 2.2 : 11.0;
                b.vx += ((steerX / mag) * desiredSpd - b.vx) * Math.min(1, dt * steerLerp);
                b.vz += ((steerZ / mag) * desiredSpd - b.vz) * Math.min(1, dt * steerLerp);
              } else {
                b.vx *= Math.pow(0.15, dt);
                b.vz *= Math.pow(0.15, dt);
              }

              // Lookahead cliff brake when walking/evading (never fires while player/bot Smash stunned!)
              const lookX = b.x + b.vx * 0.15;
              const lookZ = b.z + b.vz * 0.15;
              const lookR = Math.hypot(lookX, lookZ);
              const lookEdge = getOctagonEdgeRadius(lookX, lookZ, activeR);
              if (lookR > lookEdge - 0.65) {
                const outV = b.vx * rx + b.vz * rz;
                if (outV > 0) {
                  b.vx -= rx * (outV + 3.5);
                  b.vz -= rz * (outV + 3.5);
                }
              }
            }
          }
        }

        b.prevX = b.x;
        b.prevZ = b.z;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        if ((b.y || 0) > 0 || (b.vy || 0) > 0) {
          b.vy = (b.vy || 0) - 24.0 * dt;
          b.y = Math.max(0, (b.y || 0) + b.vy * dt);
          if (b.y === 0) b.vy = 0;
        }
        b.grp.position.set(b.x, b.y || 0, b.z);
        {
          const sp = Math.hypot(b.vx, b.vz);
          b.mesh.userData.spd = sp;
          if (sp > 0.9) {
            const targetYaw = Math.atan2(b.vx, b.vz);
            const diffYaw = Math.atan2(Math.sin(targetYaw - b.mesh.rotation.y), Math.cos(targetYaw - b.mesh.rotation.y));
            b.mesh.rotation.y += diffYaw * Math.min(1, dt * 11.5);
          }
        }

        if (activeR <= 0.12 || Math.hypot(b.x, b.z) > getOctagonEdgeRadius(b.x, b.z, activeR) - 0.12) {
          b.falling = true;
          b.vy = 2.4;
          eliminateBot(b, true);
        }

        const ptTag = projectWorldToScreen(b.x, 1.65 + (b.y || 0), b.z);
        if (!ptTag) {
          b.tagEl.style.opacity = '0';
        } else {
          if (b.alive) b.tagEl.style.opacity = '1';
          b.tagEl.style.transform = `translate3d(${ptTag.x.toFixed(1)}px, ${ptTag.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      });

      // Elastic Circle-Circle Physics: Player <-> Bots (smooth separation + bump cooldown)
      const minDist = PLAYER_RADIUS + BOT_RADIUS;
      const localHostAlive = !coopSession || Boolean(getLocalHuman()?.alive && !getLocalHuman()?.falling);
      if (localHostAlive) {
      bots.forEach((b) => {
        if (!b.alive || b.falling) return;
        if (isAlliedPair(coopSession ? coopSession.localTeamId : -1, b.teamId)) return;
        const dx = b.x - player.x;
        const dz = b.z - player.z;
        const dist = Math.hypot(dx, dz) || 0.001;

        if (dist < minDist) {
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;

          b.x += nx * overlap * 0.55;
          b.z += nz * overlap * 0.55;
          player.x -= nx * overlap * 0.45;
          player.z -= nz * overlap * 0.45;

          b.lastBumpedByPlayer = elapsed;
          if (coopSession) {
            b.lastBumpedByUsername = coopSession.localUsername;
            b.lastBumpedByHumanAt = elapsed;
          }

          if (b.bumpCooldown <= 0) {
            if (player.dashTimer > 0 && b.dashTimer > 0) {
              // Mid-dash CLASH!
              b.bumpCooldown = 0.28;
              b.dashTimer = 0;
              b.vx = nx * 16.5; b.vz = nz * 16.5;
              player.vx = -nx * 16.5; player.vz = -nz * 16.5;
              b.stunTimer = 0.22;
              player.stunTimer = 0.18;
              hitstopTimer = 0.045;
              shakeIntensity = Math.max(shakeIntensity, 0.3);
              sound.playBump(true);
              vfx.spawnImpactEffect('dash_clash', (player.x + b.x) * 0.5, (player.z + b.z) * 0.5, 2.2, 0xFACC15);
            } else if (player.dashTimer > 0) {
              const kb = 25.0 * (coopSession && coopSession.isBrawl ? (getCM().knockbackPowerMult || 1.0) : 1.0);
              if (coopSession && coopSession.isBrawl && getCM().hasImpactRune) trimSkillCooldowns(0.8);
              b.bumpCooldown = 0.28;
              b.x += nx * 0.14;
              b.z += nz * 0.14;
              b.vx = nx * kb;
              b.vz = nz * kb;
              b.stunTimer = 0.55;
              hitstopTimer = 0.038;
              shakeIntensity = Math.max(shakeIntensity, 0.34);
              sound.playBump(true);
              vfx.spawnSparks((player.x + b.x) * 0.5, 0.72, (player.z + b.z) * 0.5, 0x38BDF8, 12, 4.0, 6.8, { themed: false });
              spawnParticles((player.x + b.x) * 0.5, 0.65, (player.z + b.z) * 0.5, 0x38BDF8, 12);
              spawnFloatPopup(b.x, b.z, 'SMASH!', 'bump');
              if (tutorialSession && tutorialSession.step === 2) {
                sound.playReady();
                spawnFloatPopup(b.x, b.z, 'RIVAL SMASHED!', 'ringout');
                advanceTutorialStep(3);
              }
            } else if (b.dashTimer > 0) {
              // Bot Dash-Shoves the Player (scaled cleanly by BOT LEVEL)!
              b.bumpCooldown = 0.36;
              b.dashTimer = 0;
              const isAnchored = Boolean(coopSession && coopSession.isBrawl && brawlSession && brawlSession.anchorTimer > 0);
              const edgeImm = Boolean(brawlSession && (brawlSession.edgeImmunityTimer || 0) > 0);
              const poiseMult = (coopSession && coopSession.isBrawl) ? (1 - (getCM().knockbackResist || 0)) : 1.0;
              const kbMult = (isAnchored || edgeImm) ? 0.10 : poiseMult;
              player.vx = -nx * prof.shovePower * kbMult;
              player.vz = -nz * prof.shovePower * kbMult;
              player.stunTimer = prof.shoveStun * kbMult;
              if (isAnchored) spawnParticles(player.x, 0.35, player.z, 0xF97316, 6, 3.0);
              b.bonusScore += 50;
              hitstopTimer = 0.04;
              shakeIntensity = Math.max(shakeIntensity, 0.34);
              sound.playBump(true);
              spawnParticles((player.x + b.x) * 0.5, 0.65, (player.z + b.z) * 0.5, 0xF97316, 14);
            } else {
              // Clean solid body-bump with cooldown (Easy bumps gently, Hard hits firmly)
              b.bumpCooldown = 0.24;
              const relApproach = (player.vx - b.vx) * nx + (player.vz - b.vz) * nz;
              const pushSpd = Math.max(5.5, Math.min(11.5, Math.max(0, relApproach) * 0.55 + 6.5));
              const playerPushMult = currentBotLevel === 'easy' ? 0.72 : currentBotLevel === 'hard' ? 1.22 : 1.06;
              b.vx = b.vx * 0.35 + nx * pushSpd;
              b.vz = b.vz * 0.35 + nz * pushSpd;
              player.vx = player.vx * 0.35 - nx * (pushSpd * playerPushMult);
              player.vz = player.vz * 0.35 - nz * (pushSpd * playerPushMult);
              player.stunTimer = Math.max(player.stunTimer, currentBotLevel === 'easy' ? 0.05 : 0.09);
              sound.playBump(false);
              spawnParticles((player.x + b.x) * 0.5, 0.65, (player.z + b.z) * 0.5, 0xF8FAFC, 5);
            }
          }
          b.grp.position.set(b.x, 0, b.z);
        }
      });
      }

      if (coopSession) {
        syncLocalHumanFromPlayer();
        const lh = getLocalHuman();
        const hMinDist = PLAYER_RADIUS * 2;
        const hSmashDist = 2.6;
        coopSession.humans.forEach((other) => {
          if (other.isLocal) return;
          if ((other.localBumpCooldown || 0) > 0) {
            other.localBumpCooldown = Math.max(0, other.localBumpCooldown - dt);
          }
          if (!lh || !lh.alive || lh.falling || !other.alive || other.falling) return;
          if (isAlliedPair(lh.teamId, other.teamId)) return;
          const dx = other.x - player.x;
          const dz = other.z - player.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          const nx = dx / dist;
          const nz = dz / dist;
          if (dist < hSmashDist && other.dashTimer > 0 && player.dashTimer <= 0 && (lh.bumpCooldown || 0) <= 0) {
            lh.bumpCooldown = 0.60;
            hitstopTimer = Math.max(hitstopTimer, 0.06);
            player.dashTimer = 0;
            player.vx = -nx * 24.0;
            player.vz = -nz * 24.0;
            player.stunTimer = Math.max(player.stunTimer, 0.50);
            lh.lastBumpedBy = other.username;
            lh.lastBumpedAt = elapsed;
            sound.playBump(true);
            spawnParticles((player.x + other.x) * 0.5, 0.65, (player.z + other.z) * 0.5, 0x38BDF8, 12);
            spawnFloatPopup(player.x, player.z, 'SMASH!', 'bump');
            sendLocalCoopStateNow(true);
          } else if (dist < hSmashDist && player.dashTimer > 0 && other.localBumpCooldown <= 0) {
            other.localBumpCooldown = 0.60;
            hitstopTimer = Math.max(hitstopTimer, 0.06);
            other.vx = nx * 24.0;
            other.vz = nz * 24.0;
            other.netVx = other.vx;
            other.netVz = other.vz;
            other.stunTimer = Math.max(other.stunTimer || 0, 0.50);
            player.score += 30;
            sound.playBump(true);
            spawnParticles((player.x + other.x) * 0.5, 0.65, (player.z + other.z) * 0.5, 0x38BDF8, 12);
            spawnFloatPopup(other.x, other.z, 'SMASH!', 'bump');
            coopSession.smashSeq = (coopSession.smashSeq || 0) + 1;
            const eventId = `${coopSession.localUsername}_${coopSession.smashSeq}_${Date.now()}`;
            if (typeof hooks.onCoopSmash === 'function') {
              hooks.onCoopSmash(coopSession.roomId, {
                eventId,
                target: other.username,
                nx,
                nz,
                originX: player.x,
                originZ: player.z,
                sentAtMs: Date.now()
              });
            }
          }
          if (dist < hMinDist) {
            const ov = hMinDist - dist;
            player.x -= nx * ov * 0.5;
            player.z -= nz * ov * 0.5;
          }
        });
      }

      // Bot <-> Bot Collisions
      for (let i = 0; i < bots.length; i++) {
        for (let j = i + 1; j < bots.length; j++) {
          const a = bots[i], b = bots[j];
          if (!a.alive || !b.alive || a.falling || b.falling) continue;
          if (isAlliedPair(a.teamId, b.teamId)) continue;
          const dx = b.x - a.x, dz = b.z - a.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          if (dist < BOT_RADIUS * 2) {
            const nx = dx / dist, nz = dz / dist;
            const bothInWell = (a.wellPullTimer || 0) > 0 && (b.wellPullTimer || 0) > 0;
            const sepScale = bothInWell ? 0.30 : 1.0;
            const ov = (BOT_RADIUS * 2 - dist) * 0.5 * sepScale;
            a.x -= nx * ov; a.z -= nz * ov;
            b.x += nx * ov; b.z += nz * ov;
            const relApproach = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
            if (a.dashTimer > 0 && b.stunTimer <= 0) {
              a.dashTimer = 0;
              b.vx = nx * 21; b.vz = nz * 21; b.stunTimer = 0.45; a.bonusScore += 40;
            } else if (b.dashTimer > 0 && a.stunTimer <= 0) {
              b.dashTimer = 0;
              a.vx = -nx * 21; a.vz = -nz * 21; a.stunTimer = 0.45; b.bonusScore += 40;
            } else if (relApproach > 0) {
              const jImp = Math.min(7.5, relApproach * 0.5 + 3.0) * sepScale;
              a.vx -= nx * jImp; a.vz -= nz * jImp;
              b.vx += nx * jImp; b.vz += nz * jImp;
            }
            a.grp.position.set(a.x, 0, a.z);
            b.grp.position.set(b.x, 0, b.z);
          }
        }
      }

      bots.forEach((b) => {
        if (b.alive && !b.falling) {
          b.score = b.bonusScore + Math.round(elapsed * 10);
        }
      });
    }

    function updateGameplay(dt) {
      if (introTimer > 0) {
        introTimer = Math.max(0, introTimer - dt);
        const introEl = document.getElementById('intro-banner');
        let step = -1;
        if (coopSession) {
          if (introTimer > 1.95) step = 3;
          else if (introTimer > 1.25) step = 2;
          else if (introTimer > 0.55) step = 1;
          else if (introTimer > 0) step = 0;
        } else {
          if (introTimer > 1.25) step = 3;
          else if (introTimer > 0.85) step = 2;
          else if (introTimer > 0.45) step = 1;
          else if (introTimer > 0) step = 0;
        }

        if (step >= 0 && step !== lastCountdownStep) {
          lastCountdownStep = step;
          introEl.textContent = step > 0 ? String(step) : 'DODGE!';
          introEl.classList.add('show');
          sound.playCountdownBeep(step);
          if (step === 0 && !sound.musicPlaying) sound.startMusic();
        }
        if (introTimer <= 0) {
          introEl.classList.remove('show');
        }
        // Lock player controls until the countdown completes and the match timer begins
        player.vx = 0;
        player.vz = 0;
        player.targetX = player.x;
        player.targetZ = player.z;
        playerGroup.position.set(player.x, Math.max(0, player.y), player.z);
        if (coopSession) {
          syncLocalHumanFromPlayer();
          coopSession.humans.forEach((h) => {
            updateRemoteHumanTag(h);
          });
          sendLocalCoopStateNow(false);
        }
        return;
      }

      const activeRunDur = getActiveRunDuration();
      elapsed += dt;
      if (coopSession && coopSession.isBrawl) {
        const shrinkStartA = getBrawlShrinkStart();
        if (elapsed >= shrinkStartA) {
          if (!coopSession.brawlShrink) {
            coopSession.brawlShrink = true;
            sound.playRingLock();
          }
          coopSession.brawlShrinkElapsed = Math.max(0, elapsed - shrinkStartA);
        }
      } else if (!tutorialSession && elapsed >= activeRunDur) {
        if (!coopSession) {
          elapsed = activeRunDur;
          endRun(true, false, false);
          return;
        }
        if (!coopSession.overtime) {
          coopSession.overtime = true;
          sound.playRingLock();
          updateShieldUI();
        }
        coopSession.overtimeElapsed = Math.max(0, elapsed - activeRunDur);
      }

      const { pace, phase, label } = getPaceAndPhase(Math.min(elapsed, activeRunDur));
      const remaining = Math.max(0, activeRunDur - elapsed);
      const localHuman = coopSession ? getLocalHuman() : null;
      const localAlive = !coopSession || Boolean(localHuman && localHuman.alive && !localHuman.falling);
      if (coopSession && coopSession.isBrawl) {
        document.getElementById('timer-val').textContent = coopSession.brawlShrink
          ? `SHRINK +${Math.floor(coopSession.brawlShrinkElapsed)}s`
          : formatBrawlClock(remaining);
        document.getElementById('phase-tag').textContent = coopSession.brawlShrink
          ? (!localAlive ? 'SPECTATING · SHRINK' : 'FINAL SHRINK · LAST STANDING')
          : (!localAlive ? 'SPECTATING' : label);
      } else {
        document.getElementById('timer-val').textContent = (coopSession && coopSession.overtime)
          ? `OT +${coopSession.overtimeElapsed.toFixed(1)}s`
          : `${remaining.toFixed(1)}s`;
        document.getElementById('phase-tag').textContent = (coopSession && coopSession.overtime)
          ? (!localAlive ? 'SPECTATING · OVERTIME' : 'SUDDEN DEATH · SHRINKING')
          : ((coopSession && !localAlive) ? 'SPECTATING' : label);
      }
      document.getElementById('pace-pill').textContent = `${pace.toFixed(1)}x`;

      if (player.dashCooldown > 0) {
        player.dashCooldown = Math.max(0, player.dashCooldown - dt);
        updateDashSliderUI();
      }
      if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
      if (player.comboTimer > 0) {
        player.comboTimer = Math.max(0, player.comboTimer - dt);
        if (player.comboTimer === 0) player.combo = 0;
      }
      if (player.stunTimer > 0) player.stunTimer = Math.max(0, player.stunTimer - dt);
      if (player.chillTimer > 0) player.chillTimer = Math.max(0, player.chillTimer - dt);
      if (coopSession) {
        const lh = getLocalHuman();
        if (lh && lh.bumpCooldown > 0) lh.bumpCooldown = Math.max(0, lh.bumpCooldown - dt);
      }
      updateLiveScoresUI(false);

      updateRings(dt);

      // Smooth Player Movement (respects knockback stun from bot shoves!)
      if (!localAlive) {
        player.vx = 0;
        player.vz = 0;
      } else if (player.dashTimer > 0) {
        player.stunTimer = 0;
        player.dashTimer = Math.max(0, player.dashTimer - dt);
        player.vx = player.dashDirX * 28.0;
        player.vz = player.dashDirZ * 28.0;
      } else if (player.stunTimer > 0) {
        // Carried by bot shove momentum (you can still burn Dash to recover!)
        player.vx *= Math.pow(0.14, dt);
        player.vz *= Math.pow(0.14, dt);
      } else {
        let kx = 0, kz = 0;
        if (keys['KeyW'] || keys['ArrowUp']) kz -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) kz += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) kx -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) kx += 1;

        let moveMult = 1.0;
        for (let zi = 0; zi < zones.length; zi++) {
          const zn = zones[zi];
          if (zn.kind === 'tax' && Math.hypot(player.x - zn.x, player.z - zn.z) < zn.radius) {
            moveMult = 0.56;
            break;
          }
        }
        if (coopSession && coopSession.isBrawl && brawlSession) {
          if (brawlSession.meteorTimer > 0) moveMult *= 1.52;
          else if (brawlSession.overclockTimer > 0) moveMult *= 1.38;
          else if (brawlSession.frostTimer > 0) moveMult *= 1.30;
          else if (brawlSession.cloakTimer > 0 || isLocalDecoyCloaked()) moveMult *= 1.24;
          moveMult *= (getCM().moveSpeedMult || 1.0);
        }
        if (player.chillTimer > 0) moveMult *= 0.45;

        if (kx !== 0 || kz !== 0) {
          const wmv = screenInputToWorld(kx, kz);
          const kl = Math.hypot(wmv.wx, wmv.wz) || 1;
          const targetVx = (wmv.wx / kl) * 14.2 * moveMult;
          const targetVz = (wmv.wz / kl) * 14.2 * moveMult;
          player.vx += (targetVx - player.vx) * Math.min(1, dt * 15);
          player.vz += (targetVz - player.vz) * Math.min(1, dt * 15);
        } else {
          player.vx *= Math.pow(0.005, dt);
          player.vz *= Math.pow(0.005, dt);
        }
      }

      const prevPlayerX = player.x;
      const prevPlayerZ = player.z;
      if (localAlive) {
        // Carry inertial horizontal momentum naturally across the edge (no sticky rim hovering!)
        if (!(coopSession && coopSession.isBrawl && brawlSession && brawlSession.grappleState && brawlSession.grappleState.phase === 'reeling')) {
          player.x += player.vx * dt;
          player.z += player.vz * dt;
          resolveTectonicWallCollision(player, PLAYER_RADIUS, player.y, prevPlayerX, prevPlayerZ);
        }
      }

      if (coopSession) {
        syncLocalHumanFromPlayer();
        coopSession.humans.forEach((h) => {
          if (h.isLocal) updateRemoteHumanTag(h);
          else stepCoopRemoteHuman(h, dt);
        });
      }

      updateBotsAndCollisions(dt, pace);
      if (localAlive) {
        resolveBossPedestalCollision(player, PLAYER_RADIUS);
        resolveTectonicWallCollision(player, PLAYER_RADIUS, player.y, prevPlayerX, prevPlayerZ);
      }

      // Vertical Jump Physics + Coyote Time + 0.5s Parabolic Ledge-Recovery Grace Window
      const leapOwnsY = Boolean(
        coopSession &&
        coopSession.isBrawl &&
        brawlSession &&
        (
          (brawlSession.leapState && brawlSession.leapState.phase !== 'recovery') ||
          (brawlSession.grappleState && brawlSession.grappleState.phase === 'reeling')
        )
      );
      const activeR = getActiveArenaRadius();
      const edgeR = getOctagonEdgeRadius(player.x, player.z, activeR);
      const playerDist = Math.hypot(player.x, player.z);
      const overSafeFloor = activeR > 0.12 && playerDist <= edgeR + 0.12;
      const nearLedgeGrace = activeR > 0.12 && playerDist <= edgeR + 8.5;
      if (localAlive) {
        if (leapOwnsY) {
          player.coyoteTimer = 0;
          if (overSafeFloor) {
            player.ledgeGraceTimer = LEDGE_GRACE_SEC;
            player.ledgeSaveUsed = false;
          }
        } else if (overSafeFloor) {
          if (player.y > 0 || player.vy > 0) {
            const prevVy = player.vy;
            player.vy -= 24.0 * dt;
            player.y += player.vy * dt;
            if (player.y <= 0) {
              player.y = 0;
              player.vy = 0;
              player.coyoteTimer = 0.12;
              player.ledgeGraceTimer = LEDGE_GRACE_SEC;
              player.ledgeSaveUsed = false;
              if (prevVy < -14) {
                playerSquash.x = 1.28; playerSquash.y = 0.74; playerSquash.z = 1.28;
                sound.playLand();
                vfx.spawnDustPlume(player.x, player.z, 1.8, 0xE2E8F0, true);
              } else {
                playerSquash.x = 1.18; playerSquash.y = 0.84; playerSquash.z = 1.18;
                if (prevVy < -4.5) sound.playLand();
                vfx.spawnDustPlume(player.x, player.z, 1.0, 0xE2E8F0, false);
              }
            }
          } else if (player.y < 0 && player.dashTimer > 0) {
            player.y = Math.min(0, player.y + 18.0 * dt);
            if (player.y >= 0) {
              player.y = 0;
              player.vy = 0;
            }
            player.coyoteTimer = 0.12;
            player.ledgeGraceTimer = LEDGE_GRACE_SEC;
            player.ledgeSaveUsed = false;
          } else {
            player.y = 0;
            player.vy = 0;
            player.coyoteTimer = 0.12;
            player.ledgeGraceTimer = LEDGE_GRACE_SEC;
            player.ledgeSaveUsed = false;
          }
        } else {
          player.coyoteTimer = 0;
          if (player.dashTimer > 0) {
            player.vy -= 24.0 * dt;
            player.y += player.vy * dt;
            player.ledgeGraceTimer = Math.max(player.ledgeGraceTimer || 0, 0.16);
          } else if (player.y > 0.02 || player.vy > 0) {
            player.vy -= 24.0 * dt;
            player.y += player.vy * dt;
          } else {
            // True parabolic walk-off dip during the 0.5s ledge-recovery window
            player.vy -= 18.5 * dt;
            player.y += player.vy * dt;
            if (nearLedgeGrace) {
              player.ledgeGraceTimer = Math.max(0, (player.ledgeGraceTimer || 0) - dt);
            } else {
              player.ledgeGraceTimer = 0;
            }
          }
        }
      }

      if (localAlive) {
        if (player.y > 0.08 || player.vy > 0.4) {
          player.jumpAirGrace = Math.max(player.jumpAirGrace || 0, 0.24);
        } else if ((player.jumpAirGrace || 0) > 0) {
          player.jumpAirGrace = Math.max(0, player.jumpAirGrace - dt);
        }
      }

      const inLedgeSlip = localAlive && !overSafeFloor && player.y <= 0.02 && (player.ledgeGraceTimer || 0) > 0;
      const dangerElSlip = document.getElementById('danger-vignette');
      if (dangerElSlip) {
        if (inLedgeSlip) {
          dangerElSlip.classList.add('active');
        } else if (overSafeFloor && player.shields > 1 && !(coopSession && coopSession.overtime)) {
          dangerElSlip.classList.remove('active');
        }
      }

      // Ring-Out: in Tutorial, safely bounce player back instead of killing them
      if (tutorialSession && localAlive && !overSafeFloor && player.y <= 0.02 && (player.ledgeGraceTimer || 0) <= 0) {
        player.x = 0;
        player.z = tutorialSession.step === 3 ? 6.2 : 7.0;
        player.y = 0; player.vx = 0; player.vy = 0; player.vz = 0;
        player.shields = 3;
        player.ledgeGraceTimer = LEDGE_GRACE_SEC;
        spawnFloatPopup(player.x, player.z, 'TRY AGAIN!', 'bump');
        sound.playBodyBump(false);
        return;
      }

      // Ring-Out: continue seamlessly into void fall preserving current parabolic velocity & y
      if (localAlive && !leapOwnsY && !overSafeFloor && player.y <= 0.02 && (player.ledgeGraceTimer || 0) <= 0) {
        player.falling = true;
        player.fallTimer = 0;
        player.vy = Math.min(player.vy, -4.5);
        if (coopSession) {
          const lh = getLocalHuman();
          if (lh) {
            lh.alive = false;
            lh.falling = true;
            lh.survived = elapsed;
            markContenderEliminated(lh);
          }
        }
        gameState = 'FALLING';
        shakeIntensity = 0.35;
        if (!coopSession) sound.stopMusic();
        sound.playDeathSound();
        spawnFloatPopup(player.x, player.z, 'RING OUT!', 'ringout');
        spawnParticles(player.x, Math.max(0.1, player.y + 0.4), player.z, 0x38BDF8, 12, 3.5);
        if (!coopSession) {
          deathHeatmap.push({ x: player.x, z: player.z, isLocal: true });
          recordLocalDeath(player.x, player.z);
        }
        updateAliveHUD();
        const dangerEl = document.getElementById('danger-vignette');
        if (dangerEl && !(coopSession && coopSession.overtime)) dangerEl.classList.remove('active');
        if (coopSession) {
          syncLocalHumanFromPlayer();
          sendLocalCoopStateNow(true);
          if (coopSession.role === 'host' && checkCoopAutoEnd()) return;
        }
        return;
      }

      playerGroup.position.set(player.x, player.y, player.z);
      const sqK = Math.min(1, dt * 14);
      playerSquash.x += (1 - playerSquash.x) * sqK;
      playerSquash.y += (1 - playerSquash.y) * sqK;
      playerSquash.z += (1 - playerSquash.z) * sqK;
      playerMesh.scale.set(0.58 * playerSquash.x, 0.58 * playerSquash.y, 0.58 * playerSquash.z);
      vfx.updateContactAO(player.x, Math.max(0, player.y), player.z, localAlive && povMode !== 'first' && !isLocalDecoyCloaked() && overSafeFloor);
      { const u = playerMesh.userData, dx = player.x - (u.lx ?? player.x), dz = player.z - (u.lz ?? player.z); u.lx = player.x; u.lz = player.z;
        const sp = Math.hypot(dx, dz) / Math.max(dt, 1e-4); u.spd = u.spd * 0.8 + sp * 0.2 || 0;
        if (player.dashTimer > 0) playerMesh.rotation.y += dt * 18; else if (sp > 0.4) playerMesh.rotation.y = Math.atan2(dx, dz); }
      playerRim.rotation.y = playerMesh.rotation.y;

      // Update Ribbon Trail
      trailHistory.unshift({ x: player.x, z: player.z });
      if (trailHistory.length > TRAIL_LEN) trailHistory.pop();
      for (let i = 0; i < TRAIL_LEN; i++) {
        const p = trailHistory[Math.min(i, trailHistory.length - 1)] || { x: player.x, z: player.z };
        trailPositions[i * 3] = p.x;
        trailPositions[i * 3 + 1] = 0.48;
        trailPositions[i * 3 + 2] = p.z;
      }
      trailLineGeo.attributes.position.needsUpdate = true;

      if (tutorialSession) {
        stepTutorialSession(dt);
        if (!tutorialSession || tutorialSession.completed) return;
      }
      stepBossAndHazards(dt, pace, activeR, prevPlayerX, prevPlayerZ);
      if (coopSession && coopSession.isBrawl && brawlSession) {
        updateBrawlExtras(dt, activeR);
      }
      if (coopSession && !coopSession.ended) {
        syncLocalHumanFromPlayer();
        sendLocalCoopStateNow(false);
      }
    }

    function stepBossAndHazards(dt, pace, activeR, prevPlayerX, prevPlayerZ) {
      const { phase } = getPaceAndPhase(elapsed);
      const localCanInteract =
        gameState === 'PLAYING' &&
        (!coopSession || Boolean(getLocalHuman()?.alive && !getLocalHuman()?.falling));

      // ---- PROGRESSIVE BOSS CHOREOGRAPHY (scaled cleanly by Game Level: Easy / Medium / Hard + Arena Level 1-5) ----
      const isBrawlBoss = Boolean(coopSession && coopSession.isBrawl);
      const outerRingsRemain = activeR > 7.5;
      const gProf = GAME_LEVEL_PROFILES[currentGameLevel] || GAME_LEVEL_PROFILES.medium;
      const lvlSpec = getArenaLevelSpec(currentArenaLevel);
      const brawlBeamTimes = [6.0, 55.0, 108.0];
      const beamSched = isBrawlBoss ? brawlBeamTimes : gProf.beamTimes;
      const effectiveMaxBeams = isBrawlBoss
        ? 2
        : Math.min(gProf.beamTimes.length, Math.max(1, gProf.maxBeams + lvlSpec.beamDelta));
      const arenaSpeedMult = (lvlSpec.speedMult || 1.0) * (isBrawlBoss ? 0.72 : 1.0);
      const arenaTelMult = (lvlSpec.telMult || 1.0) * (isBrawlBoss ? 1.30 : 1.0);
      const brawlCadenceMult = isBrawlBoss ? 1.65 : 1.0;

      if (!tutorialSession && beamCountSpawned < effectiveMaxBeams && elapsed >= beamSched[beamCountSpawned]) {
        const idx = beamCountSpawned;
        beamCountSpawned++;
        let startAng = rng() * Math.PI * 2;
        if (idx === 1 && beams[0]) startAng = beams[0].angle + Math.PI;
        else if (idx === 2 && beams[0]) startAng = beams[0].angle + Math.PI * 0.55;
        else if (idx === 3 && beams[0]) startAng = beams[0].angle + Math.PI * 1.55;
        spawnBeam(startAng, (0.46 + idx * 0.035) * gProf.beamSpeedMult * (isBrawlBoss ? 0.62 : 1.0) * (lvlSpec.speedMult || 1.0));
      }

      if (!tutorialSession && elapsed >= nextSlamTime) {
        slamShotIndex++;
        const maxSpawnR = Math.max(2.0, activeR * Math.cos(Math.PI / 8) - 1.4);
        const isDinoStomp = currentThemeKey === 'forest' && slamShotIndex % 2 === 0;
        const sizeMult = gProf.slamSizeMult;
        const telMult = gProf.telMult * arenaTelMult;
        if (phase === 1) {
          const a = rng() * Math.PI * 2;
          const r = 1.5 + rng() * (maxSpawnR - 1.5);
          spawnSlam(Math.cos(a) * r, Math.sin(a) * r, (isDinoStomp ? 2.75 : 1.9) * sizeMult, (isDinoStomp ? 1.5 : 1.35) * telMult);
          nextSlamTime = elapsed + 2.9 * gProf.slamIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        } else if (outerRingsRemain) {
          const a = rng() * Math.PI * 2;
          const r = rng() * maxSpawnR;
          spawnSlam(Math.cos(a) * r, Math.sin(a) * r, (isDinoStomp ? 2.65 : 1.85) * sizeMult, (isDinoStomp ? 1.25 : 1.15) * telMult);
          if (gProf.doubleSlamInLatePhase && slamShotIndex % 3 === 0) {
            const a2 = a + Math.PI * (0.75 + rng() * 0.5);
            const r2 = Math.max(1.2, rng() * maxSpawnR);
            spawnSlam(Math.cos(a2) * r2, Math.sin(a2) * r2, 1.75 * sizeMult, 1.25 * telMult);
          }
          nextSlamTime = elapsed + 2.3 * gProf.slamIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        } else if (isBrawlBoss && activeR < 3.2) {
          const tinyR = Math.max(0.4, activeR * 0.55);
          const a = rng() * Math.PI * 2;
          const r = rng() * tinyR;
          spawnSlam(Math.cos(a) * r, Math.sin(a) * r, Math.max(0.7, Math.min(1.3, activeR * 0.5)), 1.35 * telMult);
          nextSlamTime = elapsed + 5.8 * gProf.slamIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        } else {
          // Last two rings (RING 1 + CORE): reduced circular slam spawn rate
          const a = rng() * Math.PI * 2;
          const r = rng() * Math.min(maxSpawnR, 4.8);
          spawnSlam(Math.cos(a) * r, Math.sin(a) * r, (isDinoStomp ? 2.45 : 1.7) * sizeMult, (isDinoStomp ? 1.35 : 1.25) * telMult);
          nextSlamTime = elapsed + 6.5 * gProf.slamIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        }
      }

      if (!tutorialSession && elapsed >= nextSniperTime) {
        const tel = (phase === 1 ? 1.25 : 1.05) * gProf.telMult * arenaTelMult;
        sniperShotIndex++;
        let sniperTarget = player;
        if (coopSession) {
          const sAng = rng() * Math.PI * 2;
          sniperTarget = { x: Math.cos(sAng) * 8, z: Math.sin(sAng) * 8 };
        }
        if (phase === 1) {
          spawnSniper(sniperTarget.x, sniperTarget.z, tel);
          nextSniperTime = elapsed + 5.0 * gProf.sniperIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        } else {
          if (gProf.sniperFork && sniperShotIndex % gProf.sniperForkEvery === 0) {
            spawnSniper(sniperTarget.x, sniperTarget.z, tel, -0.24);
            spawnSniper(sniperTarget.x, sniperTarget.z, tel, 0.24);
          } else {
            spawnSniper(sniperTarget.x, sniperTarget.z, tel);
          }
          nextSniperTime = elapsed + 4.0 * gProf.sniperIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        }
      }

      if (!tutorialSession && elapsed >= nextBurstTime) {
        const offset = rng() * Math.PI;
        const slateExtra = currentThemeKey === 'slate' ? 1 : 0;
        if (phase === 1) {
          spawnBurst(Math.max(3, 5 + slateExtra + gProf.burstCountDelta), 3.9 * gProf.burstSpeedMult * arenaSpeedMult * pace, offset);
          nextBurstTime = elapsed + 4.6 * gProf.burstIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        } else {
          spawnBurst(Math.max(4, 6 + slateExtra + gProf.burstCountDelta), 4.2 * gProf.burstSpeedMult * arenaSpeedMult * pace, offset);
          nextBurstTime = elapsed + 3.8 * gProf.burstIntervalMult * lvlSpec.intervalMult * brawlCadenceMult;
        }
      }

      // ---- UPDATE HAZARDS & DAMAGE / GRAZE ----
      for (let i = slams.length - 1; i >= 0; i--) {
        const s = slams[i];
        s.age += dt;
        if (s.age < s.telegraphDur) {
          const p = s.age / s.telegraphDur;
          s.fill.scale.set(p, p, 1);
          s.fillMat.opacity = 0.22 + p * 0.32;
          if (s.lockRing) {
            const lrScale = s.radius * (1.42 - p * 0.42);
            s.lockRing.scale.set(lrScale, lrScale, 1);
            s.lockMat.opacity = 0.25 + p * 0.65;
          }
          if (s.age > s.telegraphDur * 0.72) {
            s.outerMat.color.setHex(Math.floor(s.age * 24) % 2 === 0 ? 0xFFFFFF : (SLAM_THEME_COLORS[currentThemeKey]?.outer || 0xE11D48));
          }
        } else if (s.age < s.telegraphDur + s.activeDur) {
          if (s.lockRing) s.lockRing.visible = false;
          if (!s.impacted) {
            s.impacted = true;
            sound.playBossSlam();
            const sc = SLAM_THEME_COLORS[currentThemeKey] || { outer: 0xE11D48, fill: 0xF43F5E };
            spawnShockwave(s.x, s.z, sc.outer, s.radius * 1.45);
            spawnParticles(s.x, 0.35, s.z, sc.fill, 12, 5.8);
            if (currentThemeKey === 'forest' && s.radius >= 2.4) {
              shakeIntensity = Math.max(shakeIntensity, 0.34);
              // Forest Dino Stomp throws a 4-way bone scatter from impact!
              [0.78, 2.35, 3.92, 5.49].forEach((ang) => {
                const m = makeBurstMesh();
                m.position.set(s.x, 0.55, s.z);
                hazardGroup.add(m);
                projectiles.push({
                  id: nextHazardId++,
                  x: s.x, z: s.z,
                  vx: Math.cos(ang) * 4.4 * arenaSpeedMult * pace,
                  vz: Math.sin(ang) * 4.4 * arenaSpeedMult * pace,
                  hitR: 0.44, kind: 'orb', isDown: false, mesh: m, spin: true, grazed: false, hitPlayer: false, nearMiss: false
                });
              });
            }
          }
          s.fill.scale.set(1, 1, 1);
          s.fillMat.opacity = 0.92;
          if (localCanInteract) {
            const d = Math.hypot(player.x - s.x, player.z - s.z);
            const airborne = isPlayerJumpAirborne();
            if (airborne && d < s.radius + GRAZE_EXTRA) {
              s.jumpedOver = true;
              s.nearMiss = false;
            } else if (d < s.radius + PLAYER_RADIUS * 0.45) {
              const sWall = getTectonicWallBlock(s.x, s.z, player.x, player.z) || getTectonicWallBlock(0, 0, player.x, player.z);
              if (sWall) {
                flashTectonicWallBlock(sWall, s, true);
              } else if (player.dashTimer > 0) triggerGraze(s, true); else damagePlayer(s);
              if (gameState !== 'PLAYING') return;
            } else if (!airborne && !s.jumpedOver && d < s.radius + GRAZE_EXTRA && !s.hitPlayer && player.invulnTimer <= 0) {
              s.nearMiss = true;
            }
          }
          bots.forEach((b) => {
            if (b.alive && !b.falling && Math.hypot(b.x - s.x, b.z - s.z) < s.radius + BOT_RADIUS * 0.45) damageBot(b);
          });
        } else {
          if (localCanInteract && s.nearMiss && !s.jumpedOver && !isPlayerJumpAirborne() && !s.hitPlayer && !s.grazed) {
            triggerGraze(s, false);
            if (gameState !== 'PLAYING') return;
          }
          if (currentThemeKey === 'city') spawnZone(s.x, s.z, s.radius * 0.85, outerRingsRemain ? 3.0 : 2.0, 'tax');
          else if (currentThemeKey === 'sunset') spawnZone(s.x, s.z, s.radius * 0.65, outerRingsRemain ? 2.5 : 1.8, 'ember');
          hazardGroup.remove(s.grp);
          s.outerMat.dispose();
          s.fillMat.dispose();
          if (s.backMat) s.backMat.dispose();
          if (s.lockMat) s.lockMat.dispose();
          slams.splice(i, 1);
        }
      }

      for (let i = 0; i < beams.length; i++) {
        const bm = beams[i];
        bm.age += dt;
        bm.angle += bm.baseSpeed * pace * dt;
        if (bm.grazeReset > 0) bm.grazeReset -= dt;
        if (bm.grazeReset <= 0) {
          bm.grazed = false;
          bm.hitPlayer = false;
        }

        const active = bm.age >= bm.warmup;
        bm.mat.opacity = active ? 0.96 : 0.42 + Math.sin(bm.age * 28) * 0.38;
        bm.coreMesh.visible = active; bm.outer.visible = !active;
        if (!active) {
          bm.mat.color.setHex(Math.floor(bm.age * 18) % 2 === 0 ? 0xFFFFFF : 0xE11D48);
          if (Math.random() < 0.32) {
            vfx.spawnSparks(Math.cos(bm.angle) * 1.35, 0.68, Math.sin(bm.angle) * 1.35, 0xFDA4AF, 1, 2.0, 4.0, { themed: false });
          }
        } else if (currentThemeKey === 'slate') {
          bm.mat.color.setHex(bm.slateVariant === 'orange' ? 0xF97316 : 0x22D3EE);
        } else {
          bm.mat.color.setHex(0xE11D48);
        }
        const beamWallHit = active
          ? getTectonicWallBlock(0, 0, Math.cos(bm.angle) * bm.len, Math.sin(bm.angle) * bm.len)
          : null;
        const effLen = beamWallHit ? Math.max(1.2, beamWallHit.hitT * bm.len) : bm.len;
        if (active) {
          updateBeamStream(bm.coreMesh, bm.age);
          if (currentThemeKey === 'sunset') {
            const auraCount = Math.max(24, Math.round(140 * (effLen / Math.max(1, bm.len))));
            fxBeamAura(bm.angle, effLen, auraCount, 'sunset', !!beamWallHit);
          }
        }
        if (beamWallHit) {
          beamWallHit.wall.flashTimer = Math.max(beamWallHit.wall.flashTimer || 0, 0.14);
          if (Math.random() < 0.35) {
            vfx.spawnSparks(beamWallHit.hitX, 0.95, beamWallHit.hitZ, 0xFDE047, 2, 3.0, 4.5, { themed: false });
          }
        }
        positionBeamMesh(bm, effLen, active, i === 0);

        if (active) {
          if (localCanInteract) {
            const d = distPointToRay(player.x, player.z, bm.angle, bm.len);
            const dSweep = distSegmentToRay(prevPlayerX, prevPlayerZ, player.x, player.z, bm.angle, bm.len);
            const airborne = isPlayerJumpAirborne();
            if (airborne && Math.min(d, dSweep) < 0.36 + GRAZE_EXTRA) {
              bm.jumpedOver = true;
              bm.nearMiss = false;
            } else if (Math.min(d, dSweep) < 0.36 + PLAYER_RADIUS * 0.5) {
              bm.nearMiss = false;
              const bmWall = getTectonicWallBlock(0, 0, player.x, player.z);
              if (bmWall) {
                flashTectonicWallBlock(bmWall, bm, true);
              } else if (damagePlayer(bm, true)) bm.grazeReset = 0.65;
              if (gameState !== 'PLAYING') return;
            } else if (!airborne && !bm.jumpedOver && d < 0.36 + GRAZE_EXTRA && !bm.hitPlayer && player.invulnTimer <= 0) {
              bm.nearMiss = true;
            } else if (bm.nearMiss && !bm.jumpedOver && !airborne && !bm.hitPlayer && !bm.grazed) {
              triggerGraze(bm, false); bm.grazeReset = 0.45;
              if (gameState !== 'PLAYING') return;
            }
            if (!airborne && d > 0.36 + GRAZE_EXTRA + 0.8) bm.jumpedOver = false;
          }
          bots.forEach((b) => {
            if (!b.alive || b.falling) return;
            const bd = distPointToRay(b.x, b.z, bm.angle, bm.len);
            const bdSweep = distSegmentToRay(b.prevX ?? b.x, b.prevZ ?? b.z, b.x, b.z, bm.angle, bm.len);
            if (Math.min(bd, bdSweep) < 0.36 + BOT_RADIUS * 0.5) damageBot(b, 1, true);
          });
        }
      }

      for (let i = snipers.length - 1; i >= 0; i--) {
        const sn = snipers[i];
        sn.age += dt;
        if (sn.age < sn.telegraph) {
          const sp = sn.age / sn.telegraph;
          sn.mat.opacity = 0.35 + sp * 0.6;
          if (sn.age > sn.telegraph - 0.28) {
            const flash = Math.floor(sn.age * 36) % 2 === 0;
            sn.mat.color.setHex(flash ? 0xFFFFFF : 0xFDE047);
            sn.mesh.scale.x = flash ? 1.55 : 0.9;
          } else {
            sn.mesh.scale.x = 1.35 - sp * 0.55;
            sn.mat.color.setHex(0xFACC15);
          }
        } else if (sn.age < sn.telegraph + sn.activeDur) {
          if (!sn.fired) {
            sn.fired = true;
            sound.playSniperSnap();
            sn.mesh.visible = false;
            sn.fx = buildSecondaryBeamStream(sn.len);
            sn.fx.scale.set(1.35, 1.35, 1.0);
            sn.fx.position.copy(sn.mesh.position);
            sn.fx.rotation.y = sn.mesh.rotation.y;
            hazardGroup.add(sn.fx);
          }
          if (sn.fx) { updateSecondaryBeamStream(sn.fx, sn.age * 2.5); }
          if (localCanInteract) {
            const d = distPointToRay(player.x, player.z, sn.ang, sn.len);
            const airborne = isPlayerJumpAirborne();
            if (airborne && d < 0.38 + GRAZE_EXTRA) {
              sn.jumpedOver = true;
              sn.nearMiss = false;
            } else if (d < 0.38 + PLAYER_RADIUS * 0.5) {
              const snWall = getTectonicWallBlock(0, 0, player.x, player.z);
              if (snWall) {
                flashTectonicWallBlock(snWall, sn, true);
              } else if (player.dashTimer > 0) triggerGraze(sn, true); else damagePlayer(sn);
              if (gameState !== 'PLAYING') return;
            } else if (!airborne && !sn.jumpedOver && d < 0.38 + GRAZE_EXTRA && !sn.hitPlayer && player.invulnTimer <= 0) {
              sn.nearMiss = true;
            }
          }
          bots.forEach((b) => {
            if (b.alive && !b.falling && distPointToRay(b.x, b.z, sn.ang, sn.len) < 0.38 + BOT_RADIUS * 0.5) damageBot(b);
          });
        } else {
          if (localCanInteract && sn.nearMiss && !sn.jumpedOver && !isPlayerJumpAirborne() && !sn.hitPlayer && !sn.grazed) {
            triggerGraze(sn, false);
            if (gameState !== 'PLAYING') return;
          }
          hazardGroup.remove(sn.mesh); if (sn.fx) hazardGroup.remove(sn.fx);
          sn.mat.dispose();
          snipers.splice(i, 1);
        }
      }

      function absorbBossProjectile(pr) {
        pr.absorbed = true;
        pr.absorbT = 0;
        pr.absorbStartX = pr.x;
        pr.absorbStartZ = pr.z;
        pr.hitPlayer = true;
        pr.nearMiss = false;
        pr.grazed = true;
        if (brawlSession) {
          brawlSession.reflectStacks = Math.min(6, (brawlSession.reflectStacks || 0) + 1);
        }
        vfx.spawnShockwave(player.x, player.z, 0xA78BFA, 2.0, { heavy: false, themed: false });
        vfx.spawnSparks(pr.x, 0.65, pr.z, 0xC4B5FD, 10, 2.4, 4.4, { themed: false });
        const stacks = brawlSession ? brawlSession.reflectStacks : 1;
        spawnFloatPopup(player.x, player.z, `ABSORBED ×${stacks}!`, 'graze');
        sound.playAbsorbSwallow();
        emitBrawlLoadoutHud();
      }

      const projDespawnR = (ringObjs[3] ? ringObjs[3].outer : 13.4) + 1.6;
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const pr = projectiles[i];
        if (!pr) continue;
        if (pr.absorbed) {
          pr.absorbT += dt * 7.5;
          if (pr.absorbT >= 1.0) {
            hazardGroup.remove(pr.mesh);
            projectiles.splice(i, 1);
            continue;
          }
          const ease = pr.absorbT * pr.absorbT;
          pr.x = pr.absorbStartX + (player.x - pr.absorbStartX) * ease;
          pr.z = pr.absorbStartZ + (player.z - pr.absorbStartZ) * ease;
          pr.mesh.position.set(pr.x, 0.65, pr.z);
          pr.mesh.scale.setScalar(Math.max(0.05, 1 - pr.absorbT));
          continue;
        }
        pr.x += pr.vx * dt;
        pr.z += pr.vz * dt;
        pr.mesh.position.set(pr.x, 0.6, pr.z);
        if (currentThemeKey === 'slate') {
          pr.mesh.rotation.z = 0;
          animateSlateMissile(pr.mesh, elapsed, (pr.id || i) * 1.37);
        } else if (currentThemeKey === 'sunset') {
          pr.mesh.rotation.z += dt * 11;
          const flick = Math.sin(elapsed * 28 + i * 1.7);
          pr.mesh.scale.set(0.96 + flick * 0.10, 0.96 - flick * 0.08, 1.0 + Math.sin(elapsed * 34 + i) * 0.16);
        } else if (pr.spin !== false) {
          pr.mesh.rotation.y += dt * 7;
          if (currentThemeKey === 'forest' || currentThemeKey === 'city') pr.mesh.rotation.z += dt * 5;
        }
        fxTrail(pr.x, pr.z, pr.vx, pr.vz);

        if (localCanInteract && !pr.absorbed) {
          const d = Math.hypot(player.x - pr.x, player.z - pr.z);
          const absorbUp = Boolean(coopSession && coopSession.isBrawl && brawlSession && brawlSession.reflectTimer > 0);
          if (absorbUp && d < (pr.hitR || 0.40) + 2.55) {
            absorbBossProjectile(pr);
          } else {
            const hitRad = (pr.hitR || 0.40) + PLAYER_RADIUS * 0.55;
            const airborne = isPlayerJumpAirborne();
            if (airborne && d < (pr.hitR || 0.40) + GRAZE_EXTRA) {
              pr.jumpedOver = true;
              pr.nearMiss = false;
            } else if (d < hitRad) {
              const prWall = getTectonicWallBlock(pr.x - pr.vx * dt, pr.z - pr.vz * dt, player.x, player.z) || getTectonicWallBlock(0, 0, player.x, player.z);
              if (prWall) {
                flashTectonicWallBlock(prWall, pr, true);
                hazardGroup.remove(pr.mesh);
                projectiles.splice(i, 1);
                continue;
              }
              if (player.dashTimer > 0) triggerGraze(pr, true); else damagePlayer(pr);
              if (gameState !== 'PLAYING') return;
            } else if (!airborne && !pr.jumpedOver && d < (pr.hitR || 0.40) + GRAZE_EXTRA && !pr.hitPlayer && player.invulnTimer <= 0) {
              pr.nearMiss = true;
            } else if (pr.nearMiss && !pr.jumpedOver && !airborne && !pr.hitPlayer && !pr.grazed) {
              triggerGraze(pr, false);
              if (gameState !== 'PLAYING') return;
            }
          }
        }

        bots.forEach((b) => {
          if (b.alive && !b.falling && Math.hypot(b.x - pr.x, b.z - pr.z) < (pr.hitR || 0.40) + BOT_RADIUS * 0.55) damageBot(b);
        });

        if (Math.hypot(pr.x, pr.z) > projDespawnR) {
          hazardGroup.remove(pr.mesh);
          projectiles.splice(i, 1);
          if (localCanInteract && !pr.reflected && pr.nearMiss && !pr.jumpedOver && !isPlayerJumpAirborne() && !pr.hitPlayer && !pr.grazed) {
            triggerGraze(pr, false);
            if (gameState !== 'PLAYING') return;
          }
        }
      }

      // ---- UPDATE SIGNATURE ZONES (City Tax Audit & Sunset Ember Pools) ----
      for (let i = zones.length - 1; i >= 0; i--) {
        const zn = zones[i];
        zn.age += dt;
        const armTime = zn.kind === 'tax' ? 0.65 : 0.55;
        const armed = zn.age > armTime && zn.age < zn.dur - 0.15;
        const fade = Math.max(0, 1 - zn.age / zn.dur);
        const warmP = Math.min(1, zn.age / armTime);
        zn.fillMat.opacity = (zn.age < armTime ? 0.14 + warmP * 0.22 : (zn.kind === 'tax' ? 0.50 : 0.56)) * fade;
        zn.rimMat.opacity = 0.98 * fade;
        if (zn.age < armTime) {
          const pulseScale = 1.0 + (1 - warmP) * 0.08 * Math.sin(zn.age * 24);
          zn.grp.scale.set(pulseScale, 1, pulseScale);
        } else {
          zn.grp.scale.set(1, 1, 1);
        }

        if (zn.kind === 'tax') {
          if (zn.age < armTime) {
            zn.rimMat.color.setHex(Math.floor(zn.age * 20) % 2 === 0 ? 0xFFFFFF : 0x0EA5E9);
          } else {
            zn.rimMat.color.setHex(0xEF4444);
          }
          if (zn.marker) {
            zn.marker.rotation.y += dt * (armed ? 7.5 : 4.0);
            zn.marker.position.y = 0.42 + Math.sin(zn.age * 5) * 0.1;
          }
          if (Math.random() < 0.28) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.random() * zn.radius * 0.85;
            spawnParticles(zn.x + Math.cos(a) * r, 0.2, zn.z + Math.sin(a) * r, armed ? 0xEF4444 : 0xFACC15, 1, 2.6);
          }
        } else if (zn.kind === 'ember') {
          if (zn.age < armTime) {
            zn.rimMat.color.setHex(Math.floor(zn.age * 20) % 2 === 0 ? 0xFFFFFF : 0xFACC15);
          } else {
            zn.rimMat.color.setHex(0xFF4500);
          }
          if (Math.random() < 0.55) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.random() * zn.radius * 0.85;
            fxEmit('fire', zn.x + Math.cos(a) * r, 0.15, zn.z + Math.sin(a) * r, rnd() * 0.8, 1.8, rnd() * 0.8, 0.35, 0.28, 0.06, 2);
          }
        }

        if (armed) {
          if (localCanInteract && !zn.ignoreLocal) {
            const d = Math.hypot(player.x - zn.x, player.z - zn.z);
            const airborne = isPlayerJumpAirborne();
            if (airborne && d < zn.radius + GRAZE_EXTRA) {
              zn.jumpedOver = true;
              zn.nearMiss = false;
            } else if (d < zn.radius + PLAYER_RADIUS * 0.25) {
              const znWall = getTectonicWallBlock(zn.x, zn.z, player.x, player.z) || getTectonicWallBlock(0, 0, player.x, player.z);
              if (znWall) {
                flashTectonicWallBlock(znWall, zn, true);
              } else if (player.dashTimer > 0) triggerGraze(zn, true);
              else damagePlayer(zn);
              if (gameState !== 'PLAYING') return;
            } else if (!airborne && !zn.jumpedOver && d < zn.radius + GRAZE_EXTRA && !zn.hitPlayer && player.invulnTimer <= 0) {
              zn.nearMiss = true;
            } else if (zn.nearMiss && !zn.jumpedOver && !airborne && !zn.hitPlayer && !zn.grazed) {
              triggerGraze(zn, false);
              if (gameState !== 'PLAYING') return;
            }
          }
          bots.forEach((b) => {
            if (zn.ignoreLocal && !isEnemyContender(b.teamId)) return;
            if (b.alive && !b.falling && Math.hypot(b.x - zn.x, b.z - zn.z) < zn.radius + BOT_RADIUS * 0.2) damageBot(b);
          });
        }

        if (zn.age >= zn.dur) {
          hazardGroup.remove(zn.grp);
          zn.fillMat.dispose();
          zn.rimMat.dispose();
          zones.splice(i, 1);
        }
      }

      if (coopSession && coopSession.role === 'host') {
        if (checkCoopAutoEnd()) {
          return;
        }
      }
    }

    // =========================================================================
    // 12. MAIN ANIMATION LOOP
    // =========================================================================
    let lastTime = performance.now();
    let bgTickLastMs = Date.now();

    function stepFallingState(rawDt) {
      playerMesh.visible = povMode !== 'first';
      playerRim.visible = false;
      player.fallTimer += rawDt;
      player.vy -= 34 * rawDt;
      player.y += player.vy * rawDt;
      player.x += player.vx * rawDt;
      player.z += player.vz * rawDt;
      playerGroup.position.set(player.x, player.y, player.z);
      playerMesh.rotation.x += rawDt * 9.5;
      playerMesh.rotation.y += rawDt * 6.0;
      playerMesh.rotation.z += rawDt * 7.5;
      playerRim.rotation.copy(playerMesh.rotation);
      if (cooldownRingMesh) cooldownRingMesh.visible = false;

      updateRings(rawDt);
      if (coopSession && !coopSession.ended) {
        const fallRunDur = getActiveRunDuration();
        elapsed += rawDt;
        if (coopSession.isBrawl) {
          const shrinkStartB = getBrawlShrinkStart();
          if (elapsed >= shrinkStartB) {
            if (!coopSession.brawlShrink) {
              coopSession.brawlShrink = true;
              sound.playRingLock();
            }
            coopSession.brawlShrinkElapsed = Math.max(0, elapsed - shrinkStartB);
          }
          document.getElementById('timer-val').textContent = coopSession.brawlShrink
            ? `SHRINK +${Math.floor(coopSession.brawlShrinkElapsed)}s`
            : formatBrawlClock(Math.max(0, fallRunDur - elapsed));
          document.getElementById('phase-tag').textContent = coopSession.brawlShrink
            ? 'SPECTATING · SHRINK'
            : 'SPECTATING';
        } else {
          if (elapsed >= fallRunDur) {
            if (!coopSession.overtime) {
              coopSession.overtime = true;
              sound.playRingLock();
            }
            coopSession.overtimeElapsed = Math.max(0, elapsed - fallRunDur);
          }
          document.getElementById('timer-val').textContent = coopSession.overtime
            ? `OT +${coopSession.overtimeElapsed.toFixed(1)}s`
            : `${Math.max(0, fallRunDur - elapsed).toFixed(1)}s`;
          document.getElementById('phase-tag').textContent = coopSession.overtime
            ? 'SPECTATING · OVERTIME'
            : 'SPECTATING';
        }
        const { pace: fallPace } = getPaceAndPhase(Math.min(elapsed, fallRunDur));
        coopSession.humans.forEach((h) => {
          if (h.isLocal) updateRemoteHumanTag(h);
          else stepCoopRemoteHuman(h, rawDt);
        });
        updateBotsAndCollisions(rawDt, fallPace);
        stepBossAndHazards(rawDt, fallPace, getActiveArenaRadius(), player.x, player.z);
        if (coopSession.isBrawl && brawlSession) {
          updateBrawlExtras(rawDt, getActiveArenaRadius());
        }
        syncLocalHumanFromPlayer();
        sendLocalCoopStateNow(false);
      }

      if (player.y < -16 || player.fallTimer >= 0.85) {
        playerGroup.visible = false;
        player.falling = false;
        if (coopSession) {
          const lh = getLocalHuman();
          if (lh) {
            lh.alive = false;
            lh.falling = false;
            if (!lh.survived) lh.survived = elapsed;
            markContenderEliminated(lh);
          }
          if (coopSession.isBrawl) {
            releasePovPointerLock();
            updateAliveHUD();
            sendLocalCoopStateNow(true);
            const hasLivingAlly = (coopSession.teamSize || 1) > 1 && coopSession.humans.some(
              (h) => !h.isLocal && h.teamId === coopSession.localTeamId && (h.alive || h.falling)
            );
            if (hasLivingAlly) {
              emitBrawlSpectateHud();
            } else if (!coopSession.localPersonalEnded) {
              coopSession.localPersonalEnded = true;
              sound.stopMusic();
              emitBrawlSpectateHud();
              if (typeof hooks.onBrawlPersonalResult === 'function') {
                hooks.onBrawlPersonalResult(buildLocalBrawlPersonalResult(null));
              }
            }
            gameState = 'PLAYING';
            updateShieldUI();
            return;
          }
          updateAliveHUD();
          emitBrawlSpectateHud();
          sendLocalCoopStateNow(true);
          if (coopSession.role === 'host') {
            if (checkCoopAutoEnd()) {
              return;
            }
            if (!coopSession.humans.some((h) => h.alive || h.falling)) {
              endCoopMatch(false, false);
            } else {
              gameState = 'PLAYING';
              updateShieldUI();
            }
          } else {
            gameState = 'PLAYING';
            updateShieldUI();
          }
        } else {
          endRun(false, false, true);
        }
      }
    }

    // Background-tab wall-clock simulation ticker so Brawl countdown/start/match never pauses while tab is hidden
    setInterval(() => {
      if (!document.hidden || !coopSession || coopSession.ended || paused) {
        bgTickLastMs = Date.now();
        return;
      }
      if (gameState !== 'PLAYING' && gameState !== 'FALLING') {
        bgTickLastMs = Date.now();
        return;
      }
      const nowMs = Date.now();
      let rem = Math.min(1.5, Math.max(0, (nowMs - bgTickLastMs) / 1000));
      bgTickLastMs = nowMs;
      while (rem > 0.004 && coopSession && !coopSession.ended) {
        const stepDt = Math.min(0.05, rem);
        rem -= stepDt;
        if (gameState === 'PLAYING') {
          updateGameplay(stepDt);
        } else if (gameState === 'FALLING') {
          stepFallingState(stepDt);
        } else {
          break;
        }
      }
    }, 100);

    function animate(now) {
      requestAnimationFrame(animate);
      const rawDt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
      lastTime = now;
      bgTickLastMs = Date.now();

      if (paused && gameState === 'PLAYING') {
        updateAndDrawFireworks(rawDt);
        renderFrame(getActiveCamera());
        return;
      }

      if (hitstopTimer > 0) {
        hitstopTimer -= rawDt;
        vfx.update(rawDt * 0.25, now * 0.001);
        updateAndDrawFireworks(rawDt);
        renderFrame(getActiveCamera());
        return;
      }

      const t = now * 0.001;
      const { pace } = (gameState === 'PLAYING' || gameState === 'FALLING') ? getPaceAndPhase(elapsed) : { pace: 1.0 };
      const bossReactive = (gameState === 'PLAYING' || gameState === 'FALLING')
        ? (0.65 + Math.min(1.4, (pace - 1) * 1.1) + (boss.flash > 0 ? 0.95 : 0) + (shakeIntensity > 0.15 ? 0.55 : 0))
        : 0.72;

      // Ambient Preset Animations (all 5 arenas non-static & alive)
      if (envWaterMesh) {
        const baseY = currentThemeKey === 'sunset' ? -6.80 : -3.80;
        envWaterMesh.position.y = baseY + Math.sin(t * 1.8) * 0.06;
        if (currentThemeKey === 'sunset' && lavaRiverTexCache) {
          lavaRiverTexCache.offset.y = (t * 0.08) % 1;
        }
      }
      envWaterGlints.forEach((g) => {
        const glisten = 0.5 + 0.5 * Math.sin(t * g.spd + g.phase);
        g.mesh.position.y = g.baseY + Math.sin(t * 1.8) * 0.1;
        g.mesh.position.x = g.baseX + Math.sin(t * 0.9 + g.phase) * 0.45;
        g.mesh.scale.x = 0.65 + glisten * 0.85;
        g.mat.opacity = 0.3 + glisten * 0.65;
      });
      envForestTrees.forEach((tr) => {
        tr.mesh.rotation.z = Math.sin(t * 1.45 + tr.phase) * 0.045;
        tr.mesh.rotation.x = Math.cos(t * 1.15 + tr.phase * 1.3) * 0.030;
      });
      envWaterfallDrops.forEach((wd) => {
        if (wd.isFoam) {
          const bnc = Math.abs(Math.sin(t * 5.2 + wd.phase));
          wd.mesh.position.y = 0.2 + bnc * 0.75;
          wd.mesh.scale.setScalar(0.75 + bnc * 0.45);
        } else {
          const cyc = (t * 2.2 + wd.phase) % 1.0;
          wd.mesh.position.y = 6.6 - cyc * 6.2;
        }
      });
      envWaterwheels.forEach((ww) => {
        // Undershot wheel rotates with the river current (-Z -> +Z at submerged bottom paddles)
        ww.mesh.rotation.x -= ww.spd * rawDt;
      });
      envWaterShaderMats.forEach((m) => {
        if (m.uniforms && m.uniforms.uTime) m.uniforms.uTime.value = t;
      });
      envWaterwheelSpray.forEach((spSys) => {
        const posArr = spSys.pos;
        spSys.seeds.forEach((sd, idx) => {
          const p = (t * sd.spd + sd.phase) % 1.0;
          const x = sd.x0 + sd.vx * p;
          const y = sd.isMist
            ? sd.y0 + sd.vy * p
            : Math.max(-2.05, sd.y0 + sd.vy * p - 4.6 * p * p);
          const z = sd.z0 + sd.vz * p;
          posArr[idx * 3] = x;
          posArr[idx * 3 + 1] = y;
          posArr[idx * 3 + 2] = z;
        });
        spSys.geo.attributes.position.needsUpdate = true;
      });
      envFireflies.forEach((ff) => {
        ff.mesh.position.x = ff.baseX + Math.sin(t * 1.1 + ff.phase) * 0.9;
        ff.mesh.position.y = ff.baseY + Math.sin(t * 2.1 + ff.phase * 1.4) * 0.6;
        ff.mesh.position.z = ff.baseZ + Math.cos(t * 0.95 + ff.phase) * 0.9;
        ff.mat.opacity = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 4.2 + ff.phase));
      });
      envSunsetPalms.forEach((p) => {
        p.mesh.rotation.z = Math.sin(t * 1.6 + p.phase) * 0.065;
        p.mesh.rotation.x = Math.cos(t * 1.2 + p.phase) * 0.035;
      });
      envSunsetReflects.forEach((r) => {
        const shimmer = 0.5 + 0.5 * Math.sin(t * 2.6 + r.phase);
        r.mesh.position.y = -6.62 + Math.sin(t * 1.8) * 0.06;
        r.mesh.scale.x = 0.78 + shimmer * 0.42;
        r.mat.opacity = 0.35 + shimmer * 0.45;
      });
      envSunsetMagmas.forEach((m) => {
        const pulse = 0.5 + 0.5 * Math.sin(t * (3.4 + bossReactive * 1.4) + m.phase);
        const surge = 1.0 + Math.min(0.28, (bossReactive - 0.65) * 0.18);
        m.mesh.scale.set((0.88 + pulse * 0.22) * surge, 1, (0.88 + pulse * 0.22) * surge);
      });
      envSunsetPlumes.forEach((pl) => {
        const cyc = (t * pl.spd + pl.phase) % 4.0;
        const p = cyc / 4.0;
        pl.mesh.position.set(pl.baseX + Math.sin(t * 0.7 + pl.phase) * 0.9, pl.baseY + p * 6.5, pl.baseZ + Math.cos(t * 0.5 + pl.phase) * 0.6);
        pl.mesh.scale.setScalar(0.85 + p * 1.45);
        pl.mat.opacity = Math.sin(p * Math.PI) * 0.42;
      });
      envForestLeaves.forEach((lf) => {
        const cyc = (t * lf.spd + lf.phase) % 3.6;
        const p = cyc / 3.6;
        lf.mesh.position.set(lf.baseX + Math.sin(t * 1.8 + lf.phase) * 1.4, lf.baseY - p * 6.2, lf.baseZ + Math.cos(t * 1.5 + lf.phase) * 1.1);
        lf.mesh.rotation.set(t * 2.1 + lf.phase, t * 1.4, t * 2.5 + lf.phase);
      });
      envForestBirds.forEach((bd) => {
        const a = bd.ang + t * bd.spd;
        bd.mesh.position.set(Math.cos(a) * bd.rad, bd.baseY + Math.sin(t * 1.4 + bd.phase) * 0.55, Math.sin(a) * bd.rad);
        bd.mesh.rotation.y = -a;
        const flap = Math.sin(t * 9.0 + bd.phase) * 0.42;
        bd.wingL.rotation.z = flap;
        bd.wingR.rotation.z = -flap;
      });
      envSunsetEmbers.forEach((e) => {
        const cyc = (t * e.spd + e.phase) % 4.5;
        e.mesh.position.y = e.baseY + cyc * 1.5;
        e.mat.opacity = Math.sin((cyc / 4.5) * Math.PI) * 0.9;
      });
      envSunsetBalloons.forEach((b) => {
        b.mesh.position.x = b.baseX + Math.sin(t * 0.22 + b.phase) * 2.8;
        b.mesh.position.y = b.baseY + Math.sin(t * 0.9 + b.phase) * 0.55;
      });
      envSlateRings.forEach((r) => {
        if (r.mat) r.mat.opacity = 0.68 + 0.32 * (0.5 + 0.5 * Math.sin(t * 2.8));
        else if (r.mesh) r.mesh.rotation.y += r.spd * rawDt;
      });
      envSlatePillars.forEach((p) => {
        p.mesh.position.y = p.baseY + Math.sin(t * (1.25 + bossReactive * 0.45) + p.phase) * (0.22 + Math.min(0.28, (bossReactive - 0.65) * 0.14));
        if (p.leds) {
          p.leds.forEach((lm, idx) => {
            const wave = 0.5 + 0.5 * Math.sin(t * (4.8 + bossReactive * 2.6) + p.phase - idx * 0.85);
            lm.opacity = 0.28 + 0.72 * wave;
          });
        }
      });
      envSlateWaves.forEach((w) => {
        if (w.mat && w.mat.uniforms) {
          w.mat.uniforms.uTime.value = t;
          w.mat.uniforms.uPulse.value = bossReactive;
        }
      });
      envSlateDrones.forEach((d) => {
        const a = d.ang + t * d.spd * (0.85 + bossReactive * 0.25);
        d.mesh.position.set(Math.cos(a) * d.rad, d.baseY + Math.sin(t * 2.3 + d.phase) * 0.55, Math.sin(a) * d.rad);
        d.mesh.rotation.y = -a;
        d.mesh.rotation.z = Math.sin(t * 1.8 + d.phase) * 0.14;
      });
      envSlateOrbs.forEach((o) => {
        if (o.spd) {
          const a = o.ang + t * o.spd;
          o.mesh.position.x = Math.cos(a) * o.rad;
          o.mesh.position.z = Math.sin(a) * o.rad;
        }
        o.mesh.position.y = o.baseY + Math.sin(t * 2.2 + o.phase) * 0.42;
        o.mesh.rotation.y = t * 1.8 + o.phase;
      });
      envSlateSparks.forEach((s) => {
        const cyc = (t * s.spd + s.phase) % 5.0;
        s.mesh.position.y = s.baseY + cyc * 1.3;
        s.mat.opacity = Math.sin((cyc / 5.0) * Math.PI) * 0.85;
      });
      envOfficePlants.forEach((p) => {
        p.mesh.rotation.z = Math.sin(t * 1.35 + p.phase) * 0.04;
      });
      envOfficeElevators.forEach((ev) => {
        ev.mesh.position.y = ev.baseY + Math.sin(t * 0.72 + ev.phase) * 3.1;
      });
      envOfficePlanes.forEach((pl) => {
        const a = pl.ang + t * pl.spd;
        pl.mesh.position.set(Math.cos(a) * pl.rad, pl.baseY + Math.sin(t * 1.8 + pl.phase) * 0.55, Math.sin(a) * pl.rad);
        pl.mesh.rotation.y = -a;
        pl.mesh.rotation.x = Math.sin(t * 2.2 + pl.phase) * 0.14;
      });
      envOfficeScreens.forEach((sc) => {
        if (sc.isShaft) sc.mat.opacity = 0.07 + 0.11 * (0.5 + 0.5 * Math.sin(t * 0.9 + sc.phase));
        else sc.mat.opacity = 0.72 + 0.25 * Math.sin(t * 2.8 + sc.phase);
      });
      envOfficeLamps.forEach((lp) => {
        lp.mesh.rotation.z = Math.sin(t * 1.15 + lp.phase) * 0.04;
      });
      envOfficeFans.forEach((fn) => {
        fn.mesh.rotation.z += fn.spd * (1.0 + bossReactive * 0.35) * rawDt;
      });
      envOfficePapers.forEach((pp) => {
        const cyc = (t * pp.spd + pp.phase) % 3.8;
        const p = cyc / 3.8;
        pp.mesh.position.set(pp.baseX + Math.sin(t * 1.3 + pp.phase) * 1.6, pp.baseY - p * 5.8, pp.baseZ + Math.cos(t * 1.1 + pp.phase) * 1.2);
        pp.mesh.rotation.set(Math.sin(t * 2.0 + pp.phase) * 0.5, t * 1.2 + pp.phase, Math.cos(t * 1.7 + pp.phase) * 0.4);
      });
      envCityNeons.forEach((n) => {
        n.mat.opacity = 0.52 + 0.46 * (0.5 + 0.5 * Math.sin(t * (3.1 + bossReactive * 1.6) + n.phase));
      });
      envCitySpotlights.forEach((sl) => {
        sl.mesh.rotation.z = Math.sin(t * 0.72 + sl.phase) * 0.58;
        sl.mesh.rotation.x = 0.34 + Math.cos(t * 0.52 + sl.phase) * 0.26;
      });
      envCityFlyingCars.forEach((fc) => {
        const a = fc.ang + t * fc.spd;
        const nextA = a + (fc.spd >= 0 ? 0.08 : -0.08);
        const x = Math.cos(a) * fc.rad, z = Math.sin(a) * fc.rad;
        const nx = Math.cos(nextA) * fc.rad, nz = Math.sin(nextA) * fc.rad;
        fc.mesh.position.set(x, fc.baseY + Math.sin(t * 2.1 + fc.phase) * 0.22, z);
        fc.mesh.rotation.y = Math.atan2(nx - x, nz - z);
        fc.mesh.rotation.z = fc.spd >= 0 ? -0.26 : 0.26;
        fc.mesh.rotation.x = Math.sin(t * 1.7 + fc.phase) * 0.05;
      });
      envCitySpinners.forEach((sp) => {
        sp.mesh.rotation.y += sp.spd * rawDt;
      });
      envCityTrains.forEach((tr) => {
        if (tr.diag) {
          tr.progress = (tr.progress + tr.spd * rawDt) % 1;
          const p = tr.dir > 0 ? tr.progress : 1 - tr.progress;
          tr.mesh.position.x = tr.x0 + (tr.x1 - tr.x0) * p;
          tr.mesh.position.z = tr.z0 + (tr.z1 - tr.z0) * p;
        } else if (tr.vertical) {
          tr.mesh.position.z += tr.dir * tr.spd * rawDt;
          if (tr.mesh.position.z > 21) tr.mesh.position.z = -21;
          if (tr.mesh.position.z < -21) tr.mesh.position.z = 21;
        } else {
          tr.mesh.position.x += tr.dir * tr.spd * rawDt;
          if (tr.mesh.position.x > 21) tr.mesh.position.x = -21;
          if (tr.mesh.position.x < -21) tr.mesh.position.x = 21;
        }
      });
      envSteamPuffs.forEach((p) => {
        const cyc = (t * 0.55 + p.phase) % 2.4;
        p.mesh.position.y = p.baseY + cyc * 1.4;
        p.mesh.material.opacity = Math.sin((cyc / 2.4) * Math.PI) * 0.45;
      });
      envSunsetClouds.forEach((c) => {
        c.mesh.position.x = c.baseX + Math.sin(t * 0.35 + c.phase) * 1.4;
      });
      const envPushCar = getEnvPush();
      const carBoundZ = 25 + envPushCar;
      const carBoundX = 27 + envPushCar;
      envCityCars.forEach((c) => {
        const cSpd = c.spd * (0.95 + bossReactive * 0.28);
        if (c.lane[0] === 'L' || c.lane[0] === 'R') {
          c.mesh.position.z += c.dir * cSpd * rawDt;
          if (c.mesh.position.z > carBoundZ) c.mesh.position.z = -carBoundZ;
          if (c.mesh.position.z < -carBoundZ) c.mesh.position.z = carBoundZ;
        } else {
          c.mesh.position.x += c.dir * cSpd * rawDt;
          if (c.mesh.position.x > carBoundX) c.mesh.position.x = -carBoundX;
          if (c.mesh.position.x < -carBoundX) c.mesh.position.x = carBoundX;
        }
      });

      // Boss Monolith / Character Smooth Hover (uses accumulated phase so pace ramps never cause fast bobbing!)
      bossBobPhase += rawDt * (1.2 + (pace - 1) * 0.25);
      bossCore.rotation.y += rawDt * (0.75 * pace);
      bossWhiteFrame.rotation.y = bossCore.rotation.y;
      const hoverAmp = 0.04;
      bossGroup.position.y = 3.5 + Math.sin(bossBobPhase) * hoverAmp;
      bossRing1.rotation.z += rawDt * (1.2 * pace);
      bossRing2.rotation.y -= rawDt * (1.0 * pace);
      animateBossChar(t, pace, boss.flash, rawDt);
      updateFX(rawDt);
      if (playerMesh.userData.r) {
        const rr = playerMesh.userData.r;
        animRunner(rr, t, Math.min(1, (playerMesh.userData.spd || 0) / 3));
        const hasWeapon = Boolean(coopSession && coopSession.isBrawl && brawlSession && brawlSession.weapon && brawlSession.weaponAmmo > 0);
        const recoil = (brawlSession && brawlSession.weaponRecoil) || 0;
        if (hasWeapon) {
          rr.armR.rotation.x = -1.48 - recoil * 0.48;
          rr.armR.rotation.z = -0.06;
        }
        if (brawlSession && brawlSession.grappleState) {
          rr.armR.rotation.x = -1.55;
        }
        if (brawlSession && brawlSession.whipArmTimer > 0) {
          rr.armL.rotation.x = -1.38;
          rr.armL.rotation.z = 0.16;
          rr.armR.rotation.x = -1.38;
          rr.armR.rotation.z = -0.16;
        }
        fpWeaponAnchor.visible = Boolean(hasWeapon && fpWeaponMesh && povMode === 'first' && gameState === 'PLAYING');
        if (fpWeaponAnchor.visible) {
          fpWeaponAnchor.position.set(0.46, -0.36 + Math.sin(t * 5) * 0.01, -0.78 + recoil * 0.16);
          fpWeaponAnchor.rotation.set(recoil * 0.28, 0, 0);
        }
      }
      bots.forEach((b, i) => { if (b.alive && !b.falling && b.mesh && b.mesh.userData.r) animRunner(b.mesh.userData.r, t + i * 1.7, Math.min(1, (b.mesh.userData.spd || 0) / 3)); });
      if (boss.flash > 0) {
        boss.flash = Math.max(0, boss.flash - rawDt * 5.5);
        bossCoreMat.emissive.setHex(boss.flash > 0.2 ? 0xFACC15 : 0xF43F5E);
        bossCoreMat.emissiveIntensity = 0.35 + boss.flash * 1.25;
      } else {
        bossCoreMat.emissive.setHex(0xF43F5E);
        bossCoreMat.emissiveIntensity = 0.3 + Math.sin(t * 4.5 * pace) * 0.15;
      }

      // Orbiting Shield Pips
      shieldMeshes.forEach((sm, i) => {
        const a = t * 3.2 + (i * Math.PI * 2) / 3;
        sm.position.set(Math.cos(a) * 0.78, 0.68 + Math.sin(t * 4.5 + i) * 0.08, Math.sin(a) * 0.78);
        sm.rotation.y = t * 3.5;
      });

      if (gameState === 'PLAYING') {
        updateGameplay(rawDt);
        const lh = coopSession ? getLocalHuman() : null;
        const selfAlive = !coopSession || Boolean(lh && lh.alive);
        const isFirstSelf = povMode === 'first' && (!coopSession || !lh || lh.alive || lh.falling);
        const decoyCloaked = isLocalDecoyCloaked();
        if (isFirstSelf || decoyCloaked) {
          playerMesh.visible = false;
          playerRim.visible = false;
          cooldownRingMesh.visible = false;
          playerHaloMesh.visible = false;
          trailLine.visible = false;
          shieldMeshes.forEach((m) => { m.visible = false; });
          soloYouTagEl.style.opacity = '0';
        } else {
          playerRim.visible = false;
          cooldownRingMesh.visible = selfAlive;
          playerHaloMesh.visible = selfAlive;
          if (selfAlive) {
            const hp = 0.58 + 0.18 * Math.sin(t * 5.2);
            playerHaloMat.opacity = hp;
            const hs = 1.0 + 0.05 * Math.sin(t * 5.2);
            playerHaloMesh.scale.set(hs, hs, 1);
          }
          trailLine.visible = true;
          shieldMeshes.forEach((m, i) => { m.visible = selfAlive && i < player.shields; });
          playerMesh.visible = selfAlive ? (player.invulnTimer > 0 ? (Math.floor(elapsed * 22) % 2 === 0) : true) : false;
          if (!coopSession && selfAlive) {
            if (labelsLayer && !soloYouTagEl.parentNode) labelsLayer.appendChild(soloYouTagEl);
            const ptYou = projectWorldToScreen(player.x, 2.25 + Math.max(0, player.y), player.z);
            if (ptYou) {
              soloYouTagEl.style.transform = `translate3d(${ptYou.x.toFixed(1)}px, ${ptYou.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
              soloYouTagEl.style.opacity = '1';
            } else {
              soloYouTagEl.style.opacity = '0';
            }
          } else {
            soloYouTagEl.style.opacity = '0';
          }
        }
      } else if (gameState === 'FALLING') {
        playerHaloMesh.visible = false;
        soloYouTagEl.style.opacity = '0';
        stepFallingState(rawDt);
      } else if (gameState === 'START') {
        playerHaloMesh.visible = false;
        soloYouTagEl.style.opacity = '0';
        const pose = getMenuCamPose(t);
        const kCam = Math.min(1, rawDt * 3.0);
        camAnim.azim += (pose.azim - camAnim.azim) * kCam;
        camAnim.elev += (pose.elev - camAnim.elev) * kCam;
        camAnim.dist += (pose.dist - camAnim.dist) * kCam;
        camAnim.tx += (pose.tx - camAnim.tx) * kCam;
        camAnim.ty += (pose.ty - camAnim.ty) * kCam;
        camAnim.tz += (pose.tz - camAnim.tz) * kCam;
        camAnim.halfH += (pose.halfH - camAnim.halfH) * kCam;
        const ch = Math.cos(camAnim.elev);
        camera.position.set(
          camAnim.tx + Math.sin(camAnim.azim) * ch * camAnim.dist,
          camAnim.ty + Math.sin(camAnim.elev) * camAnim.dist,
          camAnim.tz + Math.cos(camAnim.azim) * ch * camAnim.dist
        );
        camera.lookAt(camAnim.tx, camAnim.ty, camAnim.tz);
        applyOrthoFrustum(camAnim.halfH);
      }

      // Update FX
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.vy -= 15 * rawDt;
        p.mesh.position.x += p.vx * rawDt;
        p.mesh.position.y = Math.max(0.08, p.mesh.position.y + p.vy * rawDt);
        p.mesh.position.z += p.vz * rawDt;
        p.life -= rawDt;
        p.mesh.scale.setScalar(Math.max(0.01, p.life));
        if (p.life <= 0) { fxGroup.remove(p.mesh); particles.splice(i, 1); }
      }

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.life -= rawDt * 3.6;
        const sc = 1 + (1 - Math.max(0, sw.life)) * sw.maxScale;
        sw.mesh.scale.set(sc, sc, 1);
        sw.mat.opacity = Math.max(0, sw.life * 0.85);
        if (sw.life <= 0) { fxGroup.remove(sw.mesh); sw.mat.dispose(); shockwaves.splice(i, 1); }
      }

      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.life -= rawDt;
        b.mat.opacity = Math.max(0, b.life / 0.22);
        if (b.life <= 0) { fxGroup.remove(b.line); b.geo.dispose(); b.mat.dispose(); bolts.splice(i, 1); }
      }

      for (let i = afterimages.length - 1; i >= 0; i--) {
        const a = afterimages[i];
        a.life -= rawDt;
        a.mat.opacity = Math.max(0, (a.life / 0.26) * 0.56);
        if (a.life <= 0) { fxGroup.remove(a.mesh); a.mat.dispose(); afterimages.splice(i, 1); }
      }

      // Camera Shake & Spring-Damped POV Positioning (NEVER mutates povMode/povYaw/povPitch)
      camFollow.recoilVel += (-camFollow.recoilY * 180 - camFollow.recoilVel * 18) * rawDt;
      camFollow.recoilY += camFollow.recoilVel * rawDt;
      camFollow.fovOffset *= Math.exp(-rawDt * 7.5);
      if (gameState !== 'START') {
        if ((gameState === 'PLAYING' || gameState === 'FALLING') && povMode !== 'top') {
          const focus = getSpectateTargetOrPlayer();
          const fx = Math.sin(povYaw);
          const fz = Math.cos(povYaw);
          const targetFy = focus.y || 0;
          const dampK = povMode === 'first' ? Math.min(1, rawDt * 16) : Math.min(1, rawDt * 11);
          camFollow.y += (targetFy - camFollow.y) * dampK;
          const fy = camFollow.y + camFollow.recoilY;
          const targetFov = (povMode === 'first' ? 94 : 76) + camFollow.fovOffset;
          if (Math.abs(perspCamera.fov - targetFov) > 0.05) {
            perspCamera.fov = targetFov;
            perspCamera.updateProjectionMatrix();
          }
          const shakeX = shakeIntensity > 0.005 ? (Math.random() - 0.5) * shakeIntensity : 0;
          const shakeY = shakeIntensity > 0.005 ? (Math.random() - 0.5) * shakeIntensity : 0;
          const shakeZ = shakeIntensity > 0.005 ? (Math.random() - 0.5) * shakeIntensity : 0;
          if (shakeIntensity > 0.005) shakeIntensity *= Math.pow(0.015, rawDt);

          if (povMode === 'third') {
            restoreSpectateMesh();
            const dist = 9.2;
            const camY = Math.max(fy + 1.4, fy + 4.4 - Math.sin(povPitch) * 4.5);
            const horizDist = Math.max(3.6, Math.cos(povPitch) * dist);
            perspCamera.position.set(focus.x - fx * horizDist + shakeX, camY + shakeY, focus.z - fz * horizDist + shakeZ);
            perspCamera.lookAt(focus.x + fx * 6.0, fy + 1.3 + Math.sin(povPitch) * 5.2, focus.z + fz * 6.0);
          } else {
            if (focus !== player && focus.mesh) {
              if (hiddenSpectateMesh !== focus.mesh) {
                restoreSpectateMesh();
                hiddenSpectateMesh = focus.mesh;
              }
              focus.mesh.visible = false;
            } else {
              restoreSpectateMesh();
            }
            const cosP = Math.cos(povPitch);
            const sinP = Math.sin(povPitch);
            const eyeY = fy + 1.95;
            perspCamera.position.set(focus.x - fx * 0.65 + shakeX, eyeY + shakeY, focus.z - fz * 0.65 + shakeZ);
            perspCamera.lookAt(focus.x + fx * cosP * 10.0, eyeY + sinP * 10.0, focus.z + fz * cosP * 10.0);
          }
        } else {
          restoreSpectateMesh();
          const activeCamPos = (coopSession && coopSession.camPos) ? coopSession.camPos : BASE_CAM_POS;
          if (shakeIntensity > 0.005) {
            camera.position.set(
              activeCamPos.x + (Math.random() - 0.5) * shakeIntensity,
              activeCamPos.y + (Math.random() - 0.5) * shakeIntensity,
              activeCamPos.z + (Math.random() - 0.5) * shakeIntensity
            );
            shakeIntensity *= Math.pow(0.015, rawDt);
          } else {
            camera.position.copy(activeCamPos);
          }
          camera.lookAt(0, 0, 0);
        }
      }

      vfx.update(rawDt, t);
      updateAndDrawFireworks(rawDt);
      renderFrame(getActiveCamera());
    }

    function applyServerInit(initData) {
      if (!initData || typeof initData !== 'object') return;
      const dayChanged = typeof initData.day === 'number' && initData.day !== DAILY_NUM;
      if (typeof initData.utcDayIndex === 'number') TODAY_UTC_INDEX = initData.utcDayIndex;
      if (typeof initData.day === 'number') DAILY_NUM = initData.day;
      if (typeof initData.seed === 'number') DAILY_SEED = initData.seed;
      if (initData.dailyTheme && THEMES[initData.dailyTheme]) {
        DAILY_THEME_KEY = initData.dailyTheme;
      }
      if (dayChanged) {
        userPickedTheme = false;
      }

      serverUsername = typeof initData.username === 'string' && initData.username ? initData.username : null;
      isGuestUser = !serverUsername;
      if (initData.dailyAttemptedByTier && typeof initData.dailyAttemptedByTier === 'object') {
        dailyAttemptedByTier = {
          easy: Boolean(initData.dailyAttemptedByTier.easy),
          medium: Boolean(initData.dailyAttemptedByTier.medium),
          hard: Boolean(initData.dailyAttemptedByTier.hard),
        };
      } else {
        const legacyAttempted = Boolean(initData.dailyAttempted);
        dailyAttemptedByTier = { easy: legacyAttempted, medium: legacyAttempted, hard: legacyAttempted };
      }
      yesterdayWinnerInfo = initData.yesterdayWinner || null;

      if (initData.personalBests && typeof initData.personalBests === 'object') {
        runMemory.personalBests = {
          easy: Number(initData.personalBests.easy) || 0,
          medium: Number(initData.personalBests.medium) || 0,
          hard: Number(initData.personalBests.hard) || 0
        };
        runMemory.bestScore = Math.max(
          runMemory.personalBests.easy,
          runMemory.personalBests.medium,
          runMemory.personalBests.hard
        );
      }
      if (initData.bestRank) runMemory.bestRank = initData.bestRank;
      if (typeof initData.streak === 'number') runMemory.streak = initData.streak;
      if (typeof initData.runs === 'number') runMemory.runs = initData.runs;
      if (typeof initData.careerScore === 'number') runMemory.careerScore = initData.careerScore;
      if (initData.careerSlots && typeof initData.careerSlots === 'object') {
        runMemory.careerSlots = initData.careerSlots;
      }
      if (initData.arenaProgress) {
        runMemory.arenaProgress = normalizeArenaProgress(initData.arenaProgress);
        ['easy', 'medium', 'hard'].forEach((k) => {
          selectedArenaLevels[k] = Math.max(1, Math.min(selectedArenaLevels[k] || 1, getUnlockedArenaLevel(k)));
        });
        currentArenaLevel = selectedArenaLevels[currentGameLevel] || 1;
      }

      const validRivals = Array.isArray(initData.rivals)
        ? initData.rivals.filter((r) => typeof r === 'string' && r.trim().length > 0).slice(0, 4)
        : [];
      if (validRivals.length >= 4) {
        serverRivals = validRivals;
      } else if (validRivals.length > 0) {
        const shift = DAILY_NUM % DAILY_BOT_POOL.length;
        const merged = [...validRivals];
        for (let i = 0; merged.length < 4 && i < DAILY_BOT_POOL.length; i++) {
          const candidate = DAILY_BOT_POOL[(shift + i * 2) % DAILY_BOT_POOL.length];
          if (!merged.includes(candidate)) merged.push(candidate);
        }
        serverRivals = merged;
      } else {
        serverRivals = null;
      }

      if (!userPickedTheme && gameState === 'START') {
        applyTheme(DAILY_THEME_KEY);
      }
      syncDailyThemeLockUI();
      renderDailyMetaUI();
      renderArenaLevelUI();
      applyOuterRingSize(getArenaLevelSpec(currentArenaLevel).outerR);
      renderMemoryUI();
      seedBaseHeatmap();
    }

    function startRenderLoop() {
      lastTime = performance.now();
      requestAnimationFrame(animate);
      if (gameState === 'START' && !sound.muted && (!sound.musicPlaying || sound.musicMode !== 'menu')) {
        sound.startMenuMusic();
      }
    }

    if (document.readyState === 'complete') {
      startRenderLoop();
    } else {
      window.addEventListener('load', startRenderLoop, { once: true });
    }

    // =========================================================================
    // Multiplayer Brawl Mode — Runs 1:1 on Solo's engine.js updateGameplay loop
    // (Bigger 26.70 arena, slower 2:30 boss & rings, Solo .hud minus GRAZE,
    //  plus 8 Floor Weapons & 6 Two-Stage Yggdrasil Abilities!)
    // =========================================================================
    const BRAWL_MODE_SPECS = {
      solos: { teamCount: 8, teamSize: 1, totalSlots: 8 },
      duos: { teamCount: 4, teamSize: 2, totalSlots: 8 },
      trios: { teamCount: 2, teamSize: 3, totalSlots: 6 },
      squads: { teamCount: 2, teamSize: 4, totalSlots: 8 }
    };

    const BRAWL_WEAPON_POOL = [
      { id: 'rocket_launcher', ammo: 1, color: 0xFF5D3D, label: 'ROCKET!' },
      { id: 'knockback_pistol', ammo: 4, color: 0xFACC15, label: 'PISTOL ×4!' },
      { id: 'tile_breaker', ammo: 1, color: 0xA855F7, label: 'TILE BREAKER!' },
      { id: 'bumper_drone', ammo: 1, color: 0x22D3EE, label: 'BUMPER DRONE!' },
      { id: 'lasso_swap', ammo: 1, color: 0xF472B6, label: 'LASSO SWAP!' },
      { id: 'gravity_well', ammo: 1, color: 0x818CF8, label: 'GRAVITY WELL!' },
      { id: 'pinball_pad', ammo: 1, color: 0x4ADE80, label: 'PINBALL PAD!' },
      { id: 'frost_skates', ammo: 1, color: 0x7DD3FC, label: 'FROST SKATES!' }
    ];

    const BRAWL_SKILL_SPECS = {
      hulk_leap: { primeSec: 2.5, cdSec: 10.0, color: 0xEF4444 },
      anchor_slam: { primeSec: 3.0, cdSec: 12.0, color: 0xF97316 },
      grapple_slingshot: { primeSec: 2.5, cdSec: 9.0, color: 0x22D3EE },
      meteor_surf: { primeSec: 3.0, cdSec: 13.0, color: 0xFACC15 },
      kinetic_reflector: { primeSec: 4.0, cdSec: 11.0, color: 0xA78BFA },
      phantom_decoy: { primeSec: 5.0, cdSec: 15.0, color: 0x4ADE80 },
      chrono_blink: { primeSec: 3.0, cdSec: 11.0, color: 0x38BDF8 },
      shockwave_whip: { primeSec: 1.2, cdSec: 9.0, color: 0xFB7185 },
      tectonic_wall: { primeSec: 3.5, cdSec: 12.0, color: 0xF59E0B },
      overclock_surge: { primeSec: 3.0, cdSec: 11.0, color: 0x22C55E },
      vortex_swap: { primeSec: 2.8, cdSec: 11.0, color: 0xA855F7 }
    };

    function disposeBrawlVisuals() {
      if (bountyRingMesh) {
        brawlGroup.remove(bountyRingMesh);
        vfx.disposeObject(bountyRingMesh);
        bountyRingMesh = null;
      }
      bountyTargetKey = null;
      if (brawlSession) {
        brawlSession.remoteAnchors = [];
        brawlSession.remoteOrbs = [];
      }
      disposeObjectTree(brawlGroup, SHARED_RUNNER_MATS);
      while (brawlGroup.children.length) brawlGroup.remove(brawlGroup.children[0]);
      vfx.updateLeapReticle(0, 0, 1, false, 0);
      vfx.updateSkillAura(0, 0, 0, false, 0);
      grappleVisual.hide();
      anchorVisual.visible = false;
      surfVisual.visible = false;
      reflectVisual.update(0, 0, false);
      frostSkatesVisual.setVisible(false);
      overclockRigVisual.setVisible(false);
      playerMat.transparent = false;
      playerMat.opacity = 1.0;
      playerMat.emissiveIntensity = 0.38;
      clearEquippedWeaponVisual();
    }

    let lastMouseClientX = window.innerWidth * 0.5;
    let lastMouseClientY = window.innerHeight * 0.5;
    window.addEventListener('mousemove', (e) => {
      lastMouseClientX = e.clientX;
      lastMouseClientY = e.clientY;
      if ((gameState === 'PLAYING' || gameState === 'FALLING') && povMode !== 'top') {
        if (document.pointerLockElement === renderer.domElement || povDragActive) {
          povYaw -= (e.movementX || 0) * 0.0024;
          const minPitch = povMode === 'first' ? -1.48 : -1.15;
          const maxPitch = povMode === 'first' ? 1.48 : 0.78;
          povPitch = Math.max(minPitch, Math.min(maxPitch, povPitch - (e.movementY || 0) * 0.0024));
        }
      }
    }, { passive: true });

    window.addEventListener('mouseup', () => {
      povDragActive = false;
    });

    renderer.domElement.addEventListener('contextmenu', (e) => {
      if (povMode !== 'top' && (gameState === 'PLAYING' || gameState === 'FALLING')) {
        e.preventDefault();
      }
    });

    renderer.domElement.addEventListener('mousedown', (e) => {
      if ((gameState === 'PLAYING' || gameState === 'FALLING') && povMode !== 'top') {
        if (e.button === 2 || e.button === 0) {
          povDragActive = true;
          try {
            if (document.pointerLockElement !== renderer.domElement && typeof renderer.domElement.requestPointerLock === 'function') {
              const lockRes = renderer.domElement.requestPointerLock();
              if (lockRes && typeof lockRes.catch === 'function') lockRes.catch(() => {});
            }
          } catch (err) {}
        }
      }
      if (e.button === 0 && coopSession && coopSession.isBrawl && gameState === 'PLAYING' && !paused && introTimer <= 0) {
        lastMouseClientX = e.clientX;
        lastMouseClientY = e.clientY;
        fireBrawlWeapon(true);
      }
    });

    function emitBrawlLoadoutHud() {
      if (!brawlSession || typeof hooks.onBrawlLoadoutHud !== 'function') return;
      hooks.onBrawlLoadoutHud({
        weapon: brawlSession.weapon,
        weaponAmmo: brawlSession.weaponAmmo,
        dashCdSec: Number(Math.max(0, player.dashCooldown).toFixed(2)),
        dashCdMax: getDashCooldownMax(),
        absorbStacks: brawlSession.reflectStacks || 0,
        skills: brawlSession.skills.map((s) => ({
          id: s.id,
          state: s.state,
          remainingSec: Number(Math.max(0, s.timer).toFixed(2)),
          maxSec: s.maxSec
        }))
      });
    }

    function isAlliedPair(teamA, teamB) {
      if (!coopSession || !coopSession.isBrawl) return false;
      if ((coopSession.teamSize || 1) <= 1) return false;
      return typeof teamA === 'number' && typeof teamB === 'number' && teamA === teamB;
    }

    function isEnemyContender(teamId) {
      if (!coopSession || !coopSession.isBrawl) return true;
      if ((coopSession.teamSize || 1) <= 1) return true;
      return teamId !== coopSession.localTeamId;
    }

    function getBrawlAimDir(useMouse = false) {
      if (povMode !== 'top') {
        return { x: Math.sin(povYaw), z: Math.cos(povYaw) };
      }
      if (useMouse) {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointerNDC.x = ((lastMouseClientX - rect.left) / rect.width) * 2 - 1;
          pointerNDC.y = -((lastMouseClientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNDC, camera);
          if (raycaster.ray.intersectPlane(floorPlane, hitPt)) {
            const dx = hitPt.x - player.x;
            const dz = hitPt.z - player.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.2) return { x: dx / d, z: dz / d };
          }
        }
      }
      // Prefer keyboard/movement vector, else auto-aim toward nearest enemy contender!
      const mv = Math.hypot(player.vx, player.vz);
      if (mv > 1.0) return { x: player.vx / mv, z: player.vz / mv };
      let best = null, bestD = Infinity;
      bots.forEach((b) => {
        if (!b.alive || b.falling || !isEnemyContender(b.teamId)) return;
        const d = Math.hypot(b.x - player.x, b.z - player.z);
        if (d < bestD) { bestD = d; best = b; }
      });
      if (coopSession) {
        coopSession.humans.forEach((h) => {
          if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) return;
          const d = Math.hypot(h.x - player.x, h.z - player.z);
          if (d < bestD) { bestD = d; best = h; }
        });
      }
      if (best && bestD > 0.1) {
        return { x: (best.x - player.x) / bestD, z: (best.z - player.z) / bestD };
      }
      return { x: Math.sin(playerMesh.rotation.y), z: Math.cos(playerMesh.rotation.y) };
    }

    function recordAbsorbedBrawlShot(fxX, fxZ, shotId = null) {
      if (!brawlSession) return false;
      brawlSession.absorbHits = (brawlSession.absorbHits || 0) + 1;
      if (shotId && brawlSession.absorbedShotIds) {
        if (brawlSession.absorbedShotIds.has(shotId)) return false;
        if (brawlSession.absorbedShotIds.size > 64) brawlSession.absorbedShotIds.clear();
        brawlSession.absorbedShotIds.add(shotId);
      }
      brawlSession.reflectStacks = Math.min(6, (brawlSession.reflectStacks || 0) + 1);
      vfx.spawnShockwave(player.x, player.z, 0xA78BFA, 2.0, { heavy: false, themed: false });
      vfx.spawnSparks(fxX, 0.68, fxZ, 0xC4B5FD, 10, 2.4, 4.4, { themed: false });
      spawnFloatPopup(player.x, player.z, `ABSORBED ×${brawlSession.reflectStacks}!`, 'graze');
      sound.playAbsorbSwallow();
      emitBrawlLoadoutHud();
      return true;
    }

    function knockbackEnemyTarget(ent, isBot, nx, nz, power, stunDur = 0.48, popText = 'SMASH!', meta = null) {
      if (isBot) {
        ent.vx = nx * power;
        ent.vz = nz * power;
        ent.stunTimer = Math.max(ent.stunTimer || 0, stunDur);
        ent.lastBumpedByPlayer = elapsed;
        if (coopSession) {
          ent.lastBumpedByUsername = coopSession.localUsername;
          ent.lastBumpedByHumanAt = elapsed;
        }
        player.score += 35;
        if (coopSession && coopSession.isBrawl) {
          player.brawlDamageDealt = (player.brawlDamageDealt || 0) + Math.round(power * 8);
        }
        spawnParticles(ent.x, 0.65, ent.z, 0xFACC15, 12);
        if (popText) spawnFloatPopup(ent.x, ent.z, popText, 'bump');
      } else if (ent && !ent.isLocal) {
        ent.vx = nx * power;
        ent.vz = nz * power;
        ent.netVx = ent.vx;
        ent.netVz = ent.vz;
        ent.stunTimer = Math.max(ent.stunTimer || 0, stunDur);
        player.score += 45;
        if (coopSession && coopSession.isBrawl) {
          player.brawlDamageDealt = (player.brawlDamageDealt || 0) + Math.round(power * 8);
        }
        spawnParticles(ent.x, 0.65, ent.z, 0x38BDF8, 12);
        if (popText) spawnFloatPopup(ent.x, ent.z, popText, 'bump');
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_push', {
            target: ent.username,
            nx,
            nz,
            power,
            stunDur,
            attacker: coopSession ? coopSession.localUsername : 'Player',
            popText,
            sourceKind: meta && meta.sourceKind ? meta.sourceKind : null,
            shotId: meta && meta.shotId ? meta.shotId : null
          });
        }
      }
    }

    function radialBrawlBlast(cx, cz, radius, power, colorHex, popText = 'SMASH!', vfxStyle = 'hulk_leap', extraOpts = {}) {
      const clampR = getOctagonEdgeRadius(cx, cz, getActiveArenaRadius()) - 0.35;
      if (vfxStyle === 'hulk_leap') {
        vfx.spawnShockwave(cx, cz, colorHex, radius * 1.15, { heavy: true });
        vfx.spawnGroundCrack(cx, cz, radius, colorHex, { clampRadius: clampR });
        vfx.spawnDustPlume(cx, cz, radius, colorHex, true);
        vfx.spawnDebris(cx, 0.35, cz, colorHex, 20, 7.6, 6.8);
        vfx.spawnSparks(cx, 0.45, cz, colorHex, 16, 8.2, 10.5);
      } else {
        vfx.spawnImpactEffect(vfxStyle, cx, cz, radius, colorHex, { clampRadius: clampR, ...extraOpts });
      }
      shakeIntensity = Math.max(shakeIntensity, 0.36);
      if (vfxStyle === 'rocket_launcher') sound.playRocketExplode();
      else if (vfxStyle === 'anchor_slam') sound.playAnchorDrop();
      else if (vfxStyle === 'meteor_surf') sound.playMeteorCrash();
      else if (vfxStyle === 'kinetic_reflector') sound.playAbsorbDischarge();
      else if (vfxStyle === 'phantom_decoy') sound.playPhantomDecoy();
      else if (vfxStyle === 'overclock_surge') sound.playOverclockSurge();
      else if (vfxStyle === 'hulk_leap') sound.playHulkSlam();
      else sound.playBodyBump(true);

      bots.forEach((b) => {
        if (!b.alive || b.falling || !isEnemyContender(b.teamId)) return;
        const dx = b.x - cx, dz = b.z - cz;
        const d = Math.hypot(dx, dz);
        if (d <= radius) {
          const len = d > 0.05 ? d : 1;
          const falloff = 0.72 + 0.28 * (1 - d / radius);
          knockbackEnemyTarget(b, true, dx / len, dz / len, power * falloff, 0.52, popText);
        }
      });

      if (coopSession) {
        coopSession.humans.forEach((h) => {
          if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) return;
          const dx = h.x - cx, dz = h.z - cz;
          const d = Math.hypot(dx, dz);
          if (d <= radius) {
            const len = d > 0.05 ? d : 1;
            const falloff = 0.72 + 0.28 * (1 - d / radius);
            knockbackEnemyTarget(h, false, dx / len, dz / len, power * falloff, 0.52, popText, {
              sourceKind: vfxStyle,
              shotId: extraOpts && extraOpts.shotId ? extraOpts.shotId : null
            });
          }
        });
      }
    }

    function spawnBrawlGadget(kind, x, z, dur, radius, colorHex, ownerTeam) {
      let mesh;
      if (kind === 'bumper_drone') {
        mesh = createBumperDroneVisual(THREE);
        mesh.position.set(x, 0.85, z);
      } else if (kind === 'decoy') {
        const dMat = new THREE.MeshStandardMaterial({ color: 0x4ADE80, emissive: 0x16A34A, emissiveIntensity: 0.35, flatShading: true });
        mesh = buildRunner(dMat, 0x1E293B, 0xFACC15, false);
        mesh.scale.setScalar(0.58);
        mesh.position.set(x, 0, z);
      } else {
        mesh = vfx.createEnergyFieldMesh(kind, radius, colorHex);
        const yPos = (kind === 'tile_pit' || kind === 'pinball_pad' || kind === 'ice_patch' || kind === 'gravity_well') ? 0 : 0.086;
        mesh.position.set(x, yPos, z);
      }
      brawlGroup.add(mesh);
      brawlSession.gadgets.push({
        id: ++brawlSession.seq,
        kind,
        x,
        z,
        vx: 0,
        vz: 0,
        radius,
        age: 0,
        dur,
        ownerTeam,
        hitCooldown: 0,
        bounceAnim: 0,
        mesh
      });
    }

    function fireBrawlWeapon(useMouse = false) {
      if (!coopSession || !coopSession.isBrawl || !brawlSession) return;
      const lh = getLocalHuman();
      if (!lh || !lh.alive || lh.falling) return;
      if (!brawlSession.weapon || brawlSession.weaponAmmo <= 0) return;

      const wId = brawlSession.weapon;
      if (wId) brawlSession.weaponStats[wId] = (brawlSession.weaponStats[wId] || 0) + 1;
      const dir = getBrawlAimDir(useMouse);
      playerMesh.rotation.y = Math.atan2(dir.x, dir.z);
      brawlSession.weaponRecoil = 1.0;
      playerSquash.x = 1.12; playerSquash.y = 0.90; playerSquash.z = 1.12;
      camFollow.fovOffset = Math.max(camFollow.fovOffset, 1.8);

      // Compute barrel muzzle origin from mounted 3D weapon when available
      let mx = player.x + dir.x * 1.05;
      let my = Math.max(0.65, player.y + 0.78);
      let mz = player.z + dir.z * 1.05;
      if (povMode !== 'first' && mountedWeaponMesh && mountedWeaponMesh.userData.muzzleLocal) {
        mountedWeaponMesh.updateMatrixWorld(true);
        _muzzleWorld.copy(mountedWeaponMesh.userData.muzzleLocal);
        mountedWeaponMesh.localToWorld(_muzzleWorld);
        if (Number.isFinite(_muzzleWorld.x)) {
          mx = _muzzleWorld.x;
          my = Math.max(0.55, _muzzleWorld.y);
          mz = _muzzleWorld.z;
        }
      }

      brawlSession.weaponAmmo--;
      if (brawlSession.weaponAmmo <= 0) {
        brawlSession.weapon = null;
        brawlSession.weaponAmmo = 0;
      }
      emitBrawlLoadoutHud();

      if (wId === 'rocket_launcher' || wId === 'knockback_pistol' || wId === 'lasso_swap') {
        const isRocket = wId === 'rocket_launcher';
        const isSwap = wId === 'lasso_swap';
        const col = isRocket ? 0xFF5D3D : isSwap ? 0xF472B6 : 0xFACC15;
        const rad = isRocket ? 0.46 : 0.30;
        const spd = isRocket ? 22.0 : isSwap ? 26.0 : 28.0;
        const mesh = buildBrawlProjectileModel(THREE, wId, col);
        mesh.position.set(mx, my, mz);
        mesh.rotation.y = Math.atan2(dir.x, dir.z);
        brawlGroup.add(mesh);
        vfx.spawnMuzzleFlash(mx, my, mz, dir.x, dir.z, col);
        const shotId = `${coopSession.localUsername}:${++brawlSession.seq}`;
        brawlSession.shots.push({
          shotId,
          isLocal: true,
          ownerUsername: coopSession.localUsername,
          ownerTeam: coopSession.localTeamId,
          kind: wId,
          x: mx,
          y: my,
          z: mz,
          vx: dir.x * spd,
          vz: dir.z * spd,
          rad,
          age: 0,
          trailAcc: 0,
          maxAge: 1.6,
          color: col,
          mesh
        });
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_shot', {
            shotId,
            kind: wId,
            x: mx,
            z: mz,
            vx: dir.x * spd,
            vz: dir.z * spd,
            rad,
            maxAge: 1.6,
            color: col,
            teamId: coopSession.localTeamId
          });
        }
        if (isRocket) sound.playRocketLaunch();
        else if (wId === 'lasso_swap') sound.playLassoSwap();
        else sound.playPistolShot();
        if (isRocket) shakeIntensity = Math.max(shakeIntensity, 0.22);
      } else if (wId === 'tile_breaker') {
        const pitR = 2.15;
        let px = player.x + dir.x * 2.6;
        let pz = player.z + dir.z * 2.6;
        const maxPitR = Math.max(0.5, getOctagonEdgeRadius(px, pz, getActiveArenaRadius()) - pitR - 0.55);
        const pd = Math.hypot(px, pz);
        if (pd > maxPitR && pd > 0.001) {
          px = (px / pd) * maxPitR;
          pz = (pz / pd) * maxPitR;
        }
        vfx.spawnMuzzleFlash(mx, my, mz, dir.x, dir.z, 0xA855F7);
        spawnBrawlGadget('tile_pit', px, pz, 4.0, pitR, 0x05050A, coopSession.localTeamId);
        { const lg = brawlSession.gadgets[brawlSession.gadgets.length - 1]; const nid = `${coopSession.localUsername}:g:${++brawlSession.seq}`; if (lg) lg.netId = nid; if (typeof hooks.onBrawlRelaySend === 'function') hooks.onBrawlRelaySend('brawl_gadget', { netId: nid, kind: 'tile_pit', x: px, z: pz, dur: 4.0, radius: pitR, ownerTeam: coopSession.localTeamId }); }
        spawnShockwave(px, pz, 0xA855F7, 2.6);
        vfx.spawnDebris(px, 0.25, pz, 0xA855F7, 14, 5.8, 5.2);
        spawnFloatPopup(px, pz, 'PIT OPEN!', 'hit');
        sound.playRingDrop();
      } else if (wId === 'bumper_drone') {
        const dxS = player.x + dir.x * 1.2;
        const dzS = player.z + dir.z * 1.2;
        vfx.spawnMuzzleFlash(mx, my, mz, dir.x, dir.z, 0x22D3EE);
        spawnBrawlGadget('bumper_drone', dxS, dzS, 6.0, 0.72, 0x22D3EE, coopSession.localTeamId);
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_drone', { x: dxS, z: dzS, dur: 6.0, radius: 0.72, ownerTeam: coopSession.localTeamId });
        }
        spawnFloatPopup(player.x, player.z, 'DRONE OUT!', 'bump');
        sound.playDroneBump();
      } else if (wId === 'gravity_well') {
        const wx = player.x + dir.x * 3.8;
        const wz = player.z + dir.z * 3.8;
        vfx.spawnMuzzleFlash(mx, my, mz, dir.x, dir.z, 0x818CF8);
        spawnBrawlGadget('gravity_well', wx, wz, 3.2, 6.2, 0x818CF8, coopSession.localTeamId);
        { const lg = brawlSession.gadgets[brawlSession.gadgets.length - 1]; const nid = `${coopSession.localUsername}:g:${++brawlSession.seq}`; if (lg) lg.netId = nid; if (typeof hooks.onBrawlRelaySend === 'function') hooks.onBrawlRelaySend('brawl_gadget', { netId: nid, kind: 'gravity_well', x: wx, z: wz, dur: 3.2, radius: 6.2, ownerTeam: coopSession.localTeamId }); }
        spawnFloatPopup(wx, wz, 'GRAVITY WELL!', 'graze');
        sound.playGravityWell();
      } else if (wId === 'pinball_pad') {
        vfx.spawnMuzzleFlash(mx, my, mz, dir.x, dir.z, 0x4ADE80);
        spawnBrawlGadget('pinball_pad', player.x, player.z, 10.0, 1.45, 0x4ADE80, -1);
        { const lg = brawlSession.gadgets[brawlSession.gadgets.length - 1]; const nid = `${coopSession.localUsername}:g:${++brawlSession.seq}`; if (lg) lg.netId = nid; if (typeof hooks.onBrawlRelaySend === 'function') hooks.onBrawlRelaySend('brawl_gadget', { netId: nid, kind: 'pinball_pad', x: player.x, z: player.z, dur: 10.0, radius: 1.45, ownerTeam: -1 }); }
        spawnFloatPopup(player.x, player.z, 'PINBALL PAD!', 'graze');
        sound.playPinballBounce();
      } else if (wId === 'frost_skates') {
        vfx.spawnMuzzleFlash(mx, my, mz, dir.x, dir.z, 0x7DD3FC);
        brawlSession.frostTimer = 6.0;
        brawlSession.frostLastX = player.x;
        brawlSession.frostLastZ = player.z;
        spawnBrawlGadget('ice_streak', player.x, player.z, 3.8, 1.15, 0x7DD3FC, coopSession.localTeamId);
        { const lg = brawlSession.gadgets[brawlSession.gadgets.length - 1]; const nid = `${coopSession.localUsername}:g:${++brawlSession.seq}`; if (lg) lg.netId = nid; if (typeof hooks.onBrawlRelaySend === 'function') hooks.onBrawlRelaySend('brawl_gadget', { netId: nid, kind: 'ice_streak', x: player.x, z: player.z, dur: 3.8, radius: 1.15, ownerTeam: coopSession.localTeamId }); }
        spawnFloatPopup(player.x, player.z, 'FROST SKATES!', 'bump');
        sound.playFrostSkate();
      }
      syncEquippedWeaponVisual();
    }

    function executeSkillStage2(slotIdx) {
      if (!brawlSession || !coopSession) return;
      const slot = brawlSession.skills[slotIdx];
      if (!slot) return;
      const spec = getSkillSpecScaled(slot.id);

      if (slot.id === 'hulk_leap') {
        const ls = brawlSession.leapState;
        if (ls) {
          if (ls.phase === 'anticipation' || (ls.phase === 'airborne' && ls.airElapsed < 0.18)) {
            ls.slamBuffered = true;
            return;
          }
          if (ls.phase === 'airborne' && !ls.powerDive) {
            ls.powerDive = true;
            const diveSpd = -32.0 - Math.min(18.0, Math.max(0, (ls.peakY || 5.2) - 5.2) * 2.2);
            player.vy = Math.min(player.vy, diveSpd);
            playerSquash.x = 0.80; playerSquash.y = 1.34; playerSquash.z = 0.80;
            camFollow.fovOffset = 4.6;
            return;
          }
          return;
        }
        // Fallback if invoked without leapState
        const startY = Math.max(0, player.y);
        brawlSession.leapState = {
          slotIdx,
          phase: 'airborne',
          timer: 0,
          airElapsed: 0.4,
          slamBuffered: false,
          powerDive: true,
          startY,
          peakY: startY,
          wasAirborne: startY > 0.15
        };
        const diveSpd = -32.0 - Math.min(18.0, Math.max(0, startY - 5.2) * 2.2);
        player.vy = Math.min(player.vy, diveSpd);
        return;
      } else if (slot.id === 'anchor_slam') {
        const dropH = Math.max(0, player.y);
        const dropStartY = Math.max(3.8, dropH + 2.8);
        const heightMult = Math.min(1.9, 1.0 + dropH * 0.14);
        const slamRadius = 4.2 * (1 + (heightMult - 1) * 0.55);
        const slamPower = 26.0 * heightMult;
        const slamLabel = dropH >= 2.2 ? 'SKY ANCHOR!' : (dropH >= 0.9 ? 'HEAVY DROP!' : 'ANCHOR SLAM!');
        brawlSession.anchorTimer = 0;
        if (player.y > 0.15) player.vy = Math.min(player.vy, -24.0 - dropH * 2.0);
        hitstopTimer = Math.max(hitstopTimer, 0.036 + (heightMult - 1) * 0.025);
        playerSquash.x = 1.30; playerSquash.y = 0.70; playerSquash.z = 1.30;
        camFollow.recoilVel = -3.0 * heightMult;
        radialBrawlBlast(player.x, player.z, slamRadius, slamPower, 0xF97316, slamLabel, 'anchor_slam', { dropStartY, heightMult });
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'anchor_slam', stage: 2, x: player.x, z: player.z, radius: slamRadius, dropStartY, heightMult });
        }
      } else if (slot.id === 'grapple_slingshot') {
        const gs = brawlSession.grappleState;
        if (gs) {
          if (gs.phase === 'tethered' && gs.timer < 0.14) {
            gs.reelBuffered = true;
            return;
          }
          if (gs.phase === 'reeling') return;
          gs.phase = 'reeling';
          gs.timer = 0;
          gs.startX = player.x;
          gs.startZ = player.z;
          gs.startY = Math.max(0, player.y);
          playerSquash.x = 0.80; playerSquash.y = 1.28; playerSquash.z = 0.80;
          camFollow.fovOffset = 4.2;
          vfx.spawnDustPlume(player.x, player.z, 1.8, 0x22D3EE, true);
          spawnFloatPopup(player.x, player.z, 'SLINGSHOT!', 'bump');
          sound.playGrappleFire();
          return;
        }
        return;
      } else if (slot.id === 'meteor_surf') {
        const surfDist = Math.max(0, brawlSession.meteorDist || 0);
        const surfCharge = Math.min(1.5, 1.0 + surfDist * 0.035);
        const crashDir = getBrawlAimDir(false);
        const activeRNow = getActiveArenaRadius();
        const lungeDist = 2.6;
        const candX = player.x + crashDir.x * lungeDist;
        const candZ = player.z + crashDir.z * lungeDist;
        const candEdge = getOctagonEdgeRadius(candX, candZ, activeRNow) - 0.85;
        const candR = Math.hypot(candX, candZ);
        if (candEdge > 1.0 && candR <= candEdge) {
          player.x = candX;
          player.z = candZ;
        } else if (candEdge > 1.0 && candR > 0.01) {
          player.x = (candX / candR) * candEdge;
          player.z = (candZ / candR) * candEdge;
        }
        player.y = 0;
        player.vy = 0;
        player.vx = crashDir.x * 12.0;
        player.vz = crashDir.z * 12.0;
        playerGroup.position.set(player.x, 0, player.z);
        playerMesh.rotation.x = 0;
        playerMesh.rotation.z = 0;
        surfVisual.visible = false;
        surfVisual.rotation.set(0, 0, 0);
        brawlSession.meteorTimer = 0;
        brawlSession.meteorDist = 0;
        hitstopTimer = Math.max(hitstopTimer, 0.044);
        playerSquash.x = 1.34; playerSquash.y = 0.66; playerSquash.z = 1.34;
        camFollow.recoilVel = -3.6;
        const blastR = 4.6 * Math.sqrt(surfCharge);
        let clearedProj = 0;
        for (let pi = projectiles.length - 1; pi >= 0; pi--) {
          const pr = projectiles[pi];
          if (Math.hypot(pr.x - player.x, pr.z - player.z) <= blastR) {
            vfx.spawnSparks(pr.x, 0.62, pr.z, 0xFDE047, 4, 3.2, 5.2, { themed: false });
            hazardGroup.remove(pr.mesh);
            projectiles.splice(pi, 1);
            clearedProj++;
          }
        }
        spawnZone(player.x, player.z, 2.5, 3.6, 'ember', true);
        const crashLabel = clearedProj > 0 ? `METEOR CRASH! ×${clearedProj}` : 'METEOR CRASH!';
        radialBrawlBlast(player.x, player.z, blastR, 28.0 * Math.sqrt(surfCharge), 0xF97316, crashLabel, 'meteor_surf', { dirX: crashDir.x, dirZ: crashDir.z });
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'meteor_surf', stage: 2, x: player.x, z: player.z, radius: blastR, dirX: crashDir.x, dirZ: crashDir.z, ownerTeam: coopSession.localTeamId });
        }
      } else if (slot.id === 'kinetic_reflector') {
        for (let pi = projectiles.length - 1; pi >= 0; pi--) {
          const pr = projectiles[pi];
          if (!pr.absorbed && Math.hypot(pr.x - player.x, pr.z - player.z) < 3.8) {
            brawlSession.reflectStacks = Math.min(6, (brawlSession.reflectStacks || 0) + 1);
            hazardGroup.remove(pr.mesh);
            projectiles.splice(pi, 1);
          }
        }
        for (let si = brawlSession.shots.length - 1; si >= 0; si--) {
          const sh = brawlSession.shots[si];
          const isAbsorbable = sh.kind === 'knockback_pistol' || sh.kind === 'rocket_launcher';
          if (sh.isLocal === false && !sh.absorbed && isEnemyContender(sh.ownerTeam) && isAbsorbable && Math.hypot(sh.x - player.x, sh.z - player.z) < 3.8) {
            if (sh.shotId && brawlSession.absorbedShotIds) {
              if (!brawlSession.absorbedShotIds.has(sh.shotId)) {
                if (brawlSession.absorbedShotIds.size > 64) brawlSession.absorbedShotIds.clear();
                brawlSession.absorbedShotIds.add(sh.shotId);
                brawlSession.reflectStacks = Math.min(6, (brawlSession.reflectStacks || 0) + 1);
              }
            } else {
              brawlSession.reflectStacks = Math.min(6, (brawlSession.reflectStacks || 0) + 1);
            }
            brawlGroup.remove(sh.mesh);
            vfx.disposeObject(sh.mesh);
            brawlSession.shots.splice(si, 1);
          }
        }
        const stacks = Math.max(0, brawlSession.reflectStacks || 0);
        const boltCount = stacks > 0 ? Math.min(6, stacks) : 1;
        const targets = [];
        bots.forEach((b) => {
          if (!b.alive || b.falling || !isEnemyContender(b.teamId)) return;
          targets.push({ x: b.x, z: b.z, d: Math.hypot(b.x - player.x, b.z - player.z) });
        });
        if (coopSession) {
          coopSession.humans.forEach((h) => {
            if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) return;
            targets.push({ x: h.x, z: h.z, d: Math.hypot(h.x - player.x, h.z - player.z) });
          });
        }
        targets.sort((a, b) => a.d - b.d);
        if (targets.length === 0) {
          targets.push({ x: 0, z: 0, d: Math.hypot(player.x, player.z) });
        }
        const spawnReflectBolt = (dirX, dirZ, power) => {
          const boltGrp = new THREE.Group();
          const coreMat = new THREE.MeshBasicMaterial({ color: 0xF5F3FF });
          const jacketMat = new THREE.MeshBasicMaterial({
            color: 0xA78BFA,
            transparent: true,
            opacity: 0.78,
            blending: THREE.AdditiveBlending,
            depthWrite: false
          });
          const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), coreMat);
          core.scale.set(0.75, 0.75, 2.35);
          const jacket = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), jacketMat);
          jacket.scale.set(0.95, 0.95, 2.55);
          const finMat = new THREE.MeshBasicMaterial({ color: 0xDDD6FE, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.42), finMat);
          fin.position.z = -0.18;
          boltGrp.add(core, jacket, fin);
          const sx = player.x + dirX * 0.95;
          const boltY = Math.max(0.72, player.y + 0.85);
          const sz = player.z + dirZ * 0.95;
          boltGrp.position.set(sx, boltY, sz);
          boltGrp.rotation.y = Math.atan2(dirX, dirZ);
          brawlGroup.add(boltGrp);
          const spd = 21.5;
          const rbId = `${coopSession.localUsername}:rb:${++brawlSession.seq}`;
          brawlSession.shots.push({
            shotId: rbId,
            isLocal: true,
            ownerUsername: coopSession.localUsername,
            ownerTeam: coopSession.localTeamId,
            kind: 'reflect_bolt',
            x: sx,
            y: boltY,
            z: sz,
            vx: dirX * spd,
            vz: dirZ * spd,
            rad: 0.45,
            age: 0,
            maxAge: 1.55,
            trailAcc: 0,
            power,
            mesh: boltGrp
          });
          if (typeof hooks.onBrawlRelaySend === 'function') {
            hooks.onBrawlRelaySend('brawl_shot', { shotId: rbId, kind: 'reflect_bolt', x: sx, y: boltY, z: sz, vx: dirX * spd, vz: dirZ * spd, rad: 0.45, maxAge: 1.55, color: 0xA78BFA, teamId: coopSession.localTeamId });
          }
        };
        const basePower = 20.5 + stacks * 2.5;
        for (let k = 0; k < boltCount; k++) {
          const tgt = targets[k % targets.length];
          let dx = tgt.x - player.x;
          let dz = tgt.z - player.z;
          const dLen = Math.hypot(dx, dz) || 1;
          let ang = Math.atan2(dz, dx);
          if (k >= targets.length) {
            const waveIdx = Math.floor(k / targets.length);
            ang += (k % 2 === 0 ? 1 : -1) * 0.14 * waveIdx;
          }
          spawnReflectBolt(Math.cos(ang), Math.sin(ang), basePower);
        }
        const bonus = stacks * 4.5;
        brawlSession.reflectTimer = 0;
        brawlSession.reflectStacks = 0;
        hitstopTimer = Math.max(hitstopTimer, 0.036);
        camFollow.recoilVel = -2.5;
        const popLabel = stacks > 0 ? `DISCHARGE ×${stacks}!` : 'DISCHARGE!';
        radialBrawlBlast(player.x, player.z, 4.2, 25.0 + bonus, 0xA78BFA, popLabel, 'kinetic_reflector');
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'kinetic_reflector', stage: 2, x: player.x, z: player.z, radius: 4.2 });
        }
      } else if (slot.id === 'phantom_decoy') {
        brawlSession.cloakTimer = 0;
        for (let i = brawlSession.gadgets.length - 1; i >= 0; i--) {
          const g = brawlSession.gadgets[i];
          if (g.kind === 'decoy' && !g.isRemote) {
            hitstopTimer = Math.max(hitstopTimer, 0.032);
            radialBrawlBlast(g.x, g.z, 4.2, 26.0, 0x4ADE80, 'DECOY BOOM!', 'phantom_decoy');
            if (typeof hooks.onBrawlRelaySend === 'function') {
              hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'phantom_decoy', stage: 2, netId: g.netId || null, x: g.x, z: g.z });
            }
            brawlGroup.remove(g.mesh);
            brawlSession.gadgets.splice(i, 1);
          }
        }
      } else if (slot.id === 'chrono_blink') {
        if (brawlSession.chronoAnchor) {
          const ax = brawlSession.chronoAnchor.x;
          const az = brawlSession.chronoAnchor.z;
          const fromX = player.x;
          const fromZ = player.z;
          player.x = ax;
          player.z = az;
          player.y = 0;
          player.vx = 0;
          player.vy = 0;
          player.vz = 0;
          player.coyoteTimer = 0.12;
          player.ledgeGraceTimer = LEDGE_GRACE_SEC;
          player.ledgeSaveUsed = false;
          if (brawlSession.leapState) brawlSession.leapState = null;
          vfx.spawnImpactEffect('chrono_blink', ax, az, 3.4, 0x38BDF8, { fromX, fromZ, yaw: playerMesh.rotation.y });
          if (typeof hooks.onBrawlRelaySend === 'function') {
            hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'chrono_blink', stage: 2, netId: brawlSession.chronoAnchor.netId || null, x: ax, z: az, fromX, fromZ, yaw: playerMesh.rotation.y });
          }
          spawnFloatPopup(ax, az, 'BLINK!', 'graze');
          sound.playChronoBlink();
          if (brawlSession.chronoAnchor.mesh) {
            brawlGroup.remove(brawlSession.chronoAnchor.mesh);
            vfx.disposeObject(brawlSession.chronoAnchor.mesh);
          }
          brawlSession.chronoAnchor = null;
        }
      } else if (slot.id === 'overclock_surge') {
        const originY = Math.max(0, player.y);
        brawlSession.overclockTimer = 0;
        overclockRigVisual.setVisible(false);
        vfx.spawnImpactEffect('overclock_surge', player.x, player.z, 4.0 * spec.powerMult, 0x22C55E, { exhaust: true, yaw: playerMesh.rotation.y, originY });
        radialBrawlBlast(player.x, player.z, 4.0 * spec.powerMult, 21.0 * spec.powerMult, 0x22C55E, 'EXHAUST!', 'overclock_surge', { exhaust: true, yaw: playerMesh.rotation.y, originY });
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'overclock_surge', stage: 2, x: player.x, z: player.z, radius: 4.0 * spec.powerMult, yaw: playerMesh.rotation.y, originY });
        }
      } else if (slot.id === 'vortex_swap') {
        const vo = brawlSession.vortexOrb;
        if (vo) {
          const mx = vo.x, mz = vo.z;
          const p1x = player.x, p1z = player.z;
          const p1y = Math.max(1.0, player.y + 1.0);
          const pdx = mx - player.x, pdz = mz - player.z;
          player.vx = pdx * 4.5; player.vz = pdz * 4.5;
          let nearest = null, nearestIsBot = true, bestD = 10.5;
          bots.forEach((b) => {
            if (!b.alive || b.falling || !isEnemyContender(b.teamId)) return;
            const d = Math.hypot(b.x - mx, b.z - mz);
            if (d < bestD) { bestD = d; nearest = b; nearestIsBot = true; }
          });
          if (coopSession) {
            coopSession.humans.forEach((h) => {
              if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) return;
              const d = Math.hypot(h.x - mx, h.z - mz);
              if (d < bestD) { bestD = d; nearest = h; nearestIsBot = false; }
            });
          }
          const p2x = nearest ? nearest.x : mx - pdx;
          const p2z = nearest ? nearest.z : mz - pdz;
          const p2y = nearest ? Math.max(1.0, (nearest.y || 0) + 1.0) : 1.0;
          const originY = Math.max(0, (vo.baseY || 1.45) - 1.25);
          vfx.spawnImpactEffect('vortex_swap', mx, mz, 5.2 * spec.powerMult, 0xA855F7, { p1x, p1y, p1z, p2x, p2y, p2z, originY });
          if (nearest) {
            if (nearestIsBot) {
              nearest.vx = (mx - nearest.x) * 5.8;
              nearest.vz = (mz - nearest.z) * 5.8;
              nearest.stunTimer = Math.max(nearest.stunTimer, 0.35);
            } else if (typeof hooks.onBrawlRelaySend === 'function') {
              const nd = Math.hypot(mx - nearest.x, mz - nearest.z) || 1;
              hooks.onBrawlRelaySend('brawl_pull', { target: nearest.username, nx: (mx - nearest.x) / nd, nz: (mz - nearest.z) / nd, force: Math.min(8.5, Math.max(4.5, nd * 1.35)) });
            }
            spawnFloatPopup(nearest.x, nearest.z, 'VORTEX!', 'bump');
          }
          if (typeof hooks.onBrawlRelaySend === 'function') {
            hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'vortex_swap', stage: 2, netId: vo.netId || null, x: mx, z: mz, originY, p1x, p1y, p1z, p2x, p2y, p2z });
          }
          if (vo.mesh) {
            brawlGroup.remove(vo.mesh);
            vfx.disposeObject(vo.mesh);
          }
          brawlSession.vortexOrb = null;
          sound.playGravityWell();
        }
      } else if (slot.id === 'tectonic_wall') {
        for (let i = brawlSession.gadgets.length - 1; i >= 0; i--) {
          const g = brawlSession.gadgets[i];
          if (g.kind === 'tectonic_wall' && !g.isRemote) {
            vfx.spawnImpactEffect('tectonic_wall', g.x, g.z, 3.6, 0xF59E0B, { rotY: g.rotY, dirX: g.dirX, dirZ: g.dirZ, shatter: true });
            if (typeof hooks.onBrawlRelaySend === 'function') {
              hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'tectonic_wall', stage: 2, netId: g.netId || null, x: g.x, z: g.z, rotY: g.rotY, dirX: g.dirX, dirZ: g.dirZ });
            }
            brawlGroup.remove(g.mesh);
            vfx.disposeObject(g.mesh);
            brawlSession.gadgets.splice(i, 1);
          }
        }
      }

      slot.state = 'cooldown';
      slot.timer = spec.cdSec;
      slot.maxSec = spec.cdSec;
      if (brawlSession.primedSlot === slotIdx) brawlSession.primedSlot = null;
      emitBrawlLoadoutHud();
    }

    function triggerBrawlSkillSlot(slotIdx) {
      if (!coopSession || !coopSession.isBrawl || !brawlSession) return;
      const lh = getLocalHuman();
      if (!lh || !lh.alive || lh.falling) return;
      const slot = brawlSession.skills[slotIdx];
      if (!slot) return;

      if (slot.state === 'primed') {
        executeSkillStage2(slotIdx);
        return;
      }
      if (brawlSession.primedSlot !== null) {
        const curPrimed = brawlSession.skills[brawlSession.primedSlot];
        if (!curPrimed || curPrimed.state !== 'primed') {
          brawlSession.primedSlot = null;
        }
      }
      if (slot.state === 'cooldown' || brawlSession.primedSlot !== null) return;

      brawlSession.skillStats[slot.id] = (brawlSession.skillStats[slot.id] || 0) + 1;
      const spec = getSkillSpecScaled(slot.id);
      slot.state = 'primed';
      slot.timer = spec.primeSec;
      slot.maxSec = spec.primeSec;
      brawlSession.primedSlot = slotIdx;

      if (slot.id === 'hulk_leap') {
        const startY = Math.max(0, player.y);
        const wasAirborne = startY > 0.15;
        brawlSession.leapState = {
          slotIdx,
          phase: 'anticipation',
          timer: 0,
          airElapsed: 0,
          slamBuffered: false,
          powerDive: false,
          startY,
          peakY: startY,
          wasAirborne
        };
        if (wasAirborne) {
          playerSquash.x = 0.90; playerSquash.y = 1.15; playerSquash.z = 0.90;
          vfx.spawnShockwave(player.x, player.z, 0xEF4444, 2.0, { heavy: false });
          spawnFloatPopup(player.x, player.z, 'AIR LEAP!', 'bump');
        } else {
          player.vy = 0;
          playerSquash.x = 1.26; playerSquash.y = 0.72; playerSquash.z = 1.26;
          vfx.spawnDustPlume(player.x, player.z, 1.9, 0xEF4444, false);
          spawnFloatPopup(player.x, player.z, 'LEAP!', 'bump');
        }
      } else if (slot.id === 'anchor_slam') {
        brawlSession.anchorTimer = spec.primeSec;
        const clampR = getOctagonEdgeRadius(player.x, player.z, getActiveArenaRadius()) - 0.35;
        spawnShockwave(player.x, player.z, 0xF97316, 2.4);
        vfx.spawnGroundCrack(player.x, player.z, 2.3, 0xF97316, { clampRadius: clampR });
        vfx.spawnDustPlume(player.x, player.z, 1.8, 0xF97316, false);
        spawnFloatPopup(player.x, player.z, 'ANCHORED!', 'graze');
        sound.playReady();
      } else if (slot.id === 'grapple_slingshot') {
        let targetEnt = null;
        let targetIsBot = true;
        let bestD = 18.0;
        bots.forEach((b) => {
          if (!b.alive || b.falling || !isEnemyContender(b.teamId)) return;
          const d = Math.hypot(b.x - player.x, b.z - player.z);
          if (d < bestD && d > 1.8) { bestD = d; targetEnt = b; targetIsBot = true; }
        });
        if (coopSession) {
          coopSession.humans.forEach((h) => {
            if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) return;
            const d = Math.hypot(h.x - player.x, h.z - player.z);
            if (d < bestD && d > 1.8) { bestD = d; targetEnt = h; targetIsBot = false; }
          });
        }
        let gx = 0, gz = 0;
        if (targetEnt) {
          gx = targetEnt.x;
          gz = targetEnt.z;
        } else {
          const dir = getBrawlAimDir(false);
          const ar = getActiveArenaRadius();
          gx = player.x + dir.x * 9.0;
          gz = player.z + dir.z * 9.0;
          const edgeG = getOctagonEdgeRadius(gx, gz, ar) - 1.4;
          const distG = Math.hypot(gx, gz) || 1;
          if (distG > edgeG && edgeG > 1.0) {
            gx = (gx / distG) * edgeG;
            gz = (gz / distG) * edgeG;
          }
        }
        brawlSession.grappleX = gx;
        brawlSession.grappleZ = gz;
        brawlSession.grappleState = {
          slotIdx,
          phase: 'tethered',
          timer: 0,
          targetEnt,
          targetIsBot,
          x: gx,
          z: gz,
          startX: player.x,
          startZ: player.z,
          reelBuffered: false
        };
        vfx.spawnSparks(gx, 0.75, gz, 0x22D3EE, 12, 4.5, 5.5);
        vfx.spawnDustPlume(gx, gz, 1.3, 0x22D3EE, false);
        spawnFloatPopup(player.x, player.z, 'TETHER LOCKED!', 'bump');
        sound.playGrappleFire();
      } else if (slot.id === 'chrono_blink') {
        if (brawlSession.chronoAnchor && brawlSession.chronoAnchor.mesh) {
          brawlGroup.remove(brawlSession.chronoAnchor.mesh);
          vfx.disposeObject(brawlSession.chronoAnchor.mesh);
        }
        const mesh = createChronoAnchorVisual(THREE);
        mesh.position.set(player.x, 0, player.z);
        brawlGroup.add(mesh);
        const cbNid = `${coopSession.localUsername}:cb:${++brawlSession.seq}`;
        brawlSession.chronoAnchor = { netId: cbNid, x: player.x, z: player.z, timer: spec.primeSec, maxSec: spec.primeSec, mesh };
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'chrono_blink', stage: 1, netId: cbNid, x: player.x, z: player.z, dur: spec.primeSec });
        }
        spawnFloatPopup(player.x, player.z, 'ANCHOR SET', 'graze');
        sound.playChronoAnchor();
      } else if (slot.id === 'shockwave_whip') {
        const aim = getBrawlAimDir(false);
        const range = 6.8 * spec.powerMult;
        const slicedProjectiles = [];
        bots.forEach((b) => {
          if (!b.alive || b.falling || !isEnemyContender(b.teamId)) return;
          const dx = b.x - player.x, dz = b.z - player.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          const dot = (dx / dist) * aim.x + (dz / dist) * aim.z;
          if (dist < range && dot > 0.15) {
            knockbackEnemyTarget(b, true, dx / dist, dz / dist, 24.0 * spec.powerMult, 0.45, 'WHIP!');
          }
        });
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const pr = projectiles[i];
          const dx = pr.x - player.x, dz = pr.z - player.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          const dot = (dx / dist) * aim.x + (dz / dist) * aim.z;
          if (dist < range && dot > 0.1) {
            slicedProjectiles.push({ x: pr.x, z: pr.z });
            if (pr.mesh) hazardGroup.remove(pr.mesh);
            projectiles.splice(i, 1);
          }
        }
        for (let i = brawlSession.shots.length - 1; i >= 0; i--) {
          const sh = brawlSession.shots[i];
          if (sh.ownerTeam === coopSession.localTeamId) continue;
          const dx = sh.x - player.x, dz = sh.z - player.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          const dot = (dx / dist) * aim.x + (dz / dist) * aim.z;
          if (dist < range && dot > 0.1) {
            slicedProjectiles.push({ x: sh.x, z: sh.z });
            brawlGroup.remove(sh.mesh);
            vfx.disposeObject(sh.mesh);
            brawlSession.shots.splice(i, 1);
          }
        }
        if (coopSession) {
          coopSession.humans.forEach((h) => {
            if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) return;
            const dx = h.x - player.x, dz = h.z - player.z;
            const dist = Math.hypot(dx, dz) || 0.001;
            const dot = (dx / dist) * aim.x + (dz / dist) * aim.z;
            if (dist < range && dot > 0.15) {
              knockbackEnemyTarget(h, false, dx / dist, dz / dist, 24.0 * spec.powerMult, 0.45, 'WHIP!', { sourceKind: 'shockwave_whip' });
            }
          });
        }
        const whipOrigY = Math.max(0, player.y);
        vfx.spawnImpactEffect('shockwave_whip', player.x, player.z, range, 0xFB7185, { dirX: aim.x, dirZ: aim.z, originY: whipOrigY, slicedProjectiles });
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'shockwave_whip', stage: 1, x: player.x, z: player.z, originY: whipOrigY, dirX: aim.x, dirZ: aim.z, range });
        }
        brawlSession.whipArmTimer = 0.28;
        slot.state = 'cooldown'; slot.timer = spec.cdSec; slot.maxSec = spec.cdSec; brawlSession.primedSlot = null;
        spawnFloatPopup(player.x, player.z, slicedProjectiles.length > 0 ? 'SLICED!' : 'WHIP!', 'bump');
        sound.playWhipSlash();
      } else if (slot.id === 'tectonic_wall') {
        const aim = getBrawlAimDir(false);
        const wx = player.x + aim.x * 3.1, wz = player.z + aim.z * 3.1;
        const rotY = Math.atan2(aim.x, aim.z);
        const wMesh = createTectonicWallVisual(THREE);
        wMesh.position.set(wx, -3.2, wz);
        wMesh.rotation.y = rotY;
        brawlGroup.add(wMesh);
        vfx.spawnImpactEffect('tectonic_wall', wx, wz, 3.6, 0xF59E0B, { rotY, dirX: aim.x, dirZ: aim.z, shatter: false });
        const twNid = `${coopSession.localUsername}:tw:${++brawlSession.seq}`;
        brawlSession.gadgets.push({
          id: ++brawlSession.seq,
          netId: twNid,
          ownerUsername: coopSession.localUsername,
          kind: 'tectonic_wall',
          x: wx,
          z: wz,
          dur: 3.5,
          age: 0,
          riseAge: 0,
          rotY,
          dirX: aim.x,
          dirZ: aim.z,
          halfW: 2.85,
          halfD: 0.85,
          radius: 2.95,
          flashTimer: 0,
          ownerTeam: coopSession.localTeamId,
          hitCooldown: 0,
          mesh: wMesh
        });
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'tectonic_wall', stage: 1, netId: twNid, x: wx, z: wz, rotY, dirX: aim.x, dirZ: aim.z, dur: 3.5, ownerTeam: coopSession.localTeamId });
        }
        spawnFloatPopup(wx, wz, 'BASTION UP!', 'bump');
        sound.playWallRaise();
      } else if (slot.id === 'overclock_surge') {
        player.dashCooldown = 0;
        brawlSession.overclockTimer = spec.primeSec;
        brawlSession.overclockRibbonTick = 0;
        vfx.spawnImpactEffect('overclock_surge', player.x, player.z, 2.8, 0x22C55E, { exhaust: false, originY: Math.max(0, player.y) });
        spawnFloatPopup(player.x, player.z, 'OVERCLOCK!', 'graze');
        sound.playOverclockSurge();
      } else if (slot.id === 'vortex_swap') {
        if (brawlSession.vortexOrb && brawlSession.vortexOrb.mesh) {
          brawlGroup.remove(brawlSession.vortexOrb.mesh);
          vfx.disposeObject(brawlSession.vortexOrb.mesh);
        }
        const aim = getBrawlAimDir(false);
        const orbY = Math.max(1.45, player.y + 1.45);
        const vMesh = createVortexOrbVisual(THREE);
        vMesh.position.set(player.x + aim.x * 1.4, orbY, player.z + aim.z * 1.4);
        brawlGroup.add(vMesh);
        const vNid = `${coopSession.localUsername}:v:${++brawlSession.seq}`;
        brawlSession.vortexOrb = { netId: vNid, x: vMesh.position.x, z: vMesh.position.z, baseY: orbY, vx: aim.x * 9.5, vz: aim.z * 9.5, mesh: vMesh };
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'vortex_swap', stage: 1, netId: vNid, x: vMesh.position.x, y: orbY, z: vMesh.position.z, vx: aim.x * 9.5, vz: aim.z * 9.5, dur: spec.primeSec });
        }
        spawnFloatPopup(player.x, player.z, 'VORTEX OUT!', 'bump');
        sound.playGravityWell();
      } else if (slot.id === 'meteor_surf') {
        brawlSession.meteorTimer = spec.primeSec;
        brawlSession.meteorTrailTick = 0;
        brawlSession.meteorDist = 0;
        brawlSession.meteorLastX = player.x;
        brawlSession.meteorLastZ = player.z;
        vfx.spawnDustPlume(player.x, player.z, 1.6, 0xFACC15, false);
        vfx.spawnSparks(player.x, 0.45, player.z, 0xF97316, 10, 4.2, 5.0);
        spawnFloatPopup(player.x, player.z, 'METEOR SURF!', 'graze');
        sound.playMeteorSurf();
      } else if (slot.id === 'kinetic_reflector') {
        brawlSession.reflectTimer = spec.primeSec;
        brawlSession.reflectStacks = 0;
        spawnShockwave(player.x, player.z, 0xA78BFA, 2.5);
        vfx.spawnSparks(player.x, 0.65, player.z, 0xA78BFA, 10, 4.5, 5.2);
        spawnFloatPopup(player.x, player.z, 'ABSORB UP!', 'graze');
        sound.playAbsorbPrime();
      } else if (slot.id === 'phantom_decoy') {
        brawlSession.cloakTimer = spec.primeSec;
        spawnBrawlGadget('decoy', player.x, player.z, spec.primeSec + 0.2, 0.9, 0x4ADE80, coopSession.localTeamId);
        const lastDecoy = brawlSession.gadgets[brawlSession.gadgets.length - 1];
        const pdNid = `${coopSession.localUsername}:pd:${++brawlSession.seq}`;
        if (lastDecoy) { lastDecoy.netId = pdNid; lastDecoy.ownerUsername = coopSession.localUsername; if (lastDecoy.mesh) lastDecoy.mesh.rotation.y = playerMesh.rotation.y; }
        vfx.spawnDustPlume(player.x, player.z, 2.1, 0x4ADE80, false);
        if (typeof hooks.onBrawlRelaySend === 'function') {
          hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'phantom_decoy', stage: 1, netId: pdNid, x: player.x, z: player.z, rotY: playerMesh.rotation.y, dur: spec.primeSec + 0.2, ownerTeam: coopSession.localTeamId });
        }
        spawnFloatPopup(player.x, player.z, 'DECOY DROPPED!', 'graze');
        sound.playPhantomDecoy();
      }
      emitBrawlLoadoutHud();
    }

    function spawnFloorWeaponPickup(activeR, forcedWeaponId = null, forcedPos = null) {
      if (!brawlSession || (!forcedWeaponId && brawlSession.pickups.length >= 6)) return;
      const pool = Array.isArray(brawlSession.enabledWeapons)
        ? BRAWL_WEAPON_POOL.filter((w) => brawlSession.enabledWeapons.includes(w.id))
        : BRAWL_WEAPON_POOL;
      if (!forcedWeaponId && pool.length === 0) return;
      let pickedPool = pool;
      if (!forcedWeaponId && progressionCtx.worldDropId === 'all_rockets') {
        const rocketOnly = pool.filter((w) => w.id === 'rocket_launcher');
        if (rocketOnly.length > 0) pickedPool = rocketOnly;
      } else if (!forcedWeaponId && progressionCtx.worldDropId === 'high_bounce' && rng() < 0.45) {
        const padOnly = pool.filter((w) => w.id === 'pinball_pad');
        if (padOnly.length > 0) pickedPool = padOnly;
      }
      const wSpec = forcedWeaponId
        ? (BRAWL_WEAPON_POOL.find((w) => w.id === forcedWeaponId) || BRAWL_WEAPON_POOL[0])
        : pickedPool[Math.floor(rng() * pickedPool.length)];
      let x = 0, z = 0;
      if (forcedPos) {
        x = forcedPos.x;
        z = forcedPos.z;
      } else {
        const maxR = Math.max(3.2, activeR * Math.cos(Math.PI / 8) - 2.0);
        for (let tries = 0; tries < 6; tries++) {
          const ang = rng() * Math.PI * 2;
          const rad = 2.6 + rng() * Math.max(1.0, maxR - 2.6);
          const tx = Math.cos(ang) * rad;
          const tz = Math.sin(ang) * rad;
          x = tx;
          z = tz;
          const tooClose = brawlSession.pickups.some((p) => !p.falling && Math.hypot(p.x - tx, p.z - tz) < 3.4);
          if (!tooClose) break;
        }
      }

      const grpP = new THREE.Group();
      const model = buildFloorPickupModel(THREE, wSpec.id);
      model.position.y = 0.14;
      const ring = vfx.createFresnelHalo(0.76, wSpec.color);
      ring.position.y = -0.62;
      grpP.add(model, ring);
      grpP.position.set(x, 0.72, z);
      brawlGroup.add(grpP);

      brawlSession.pickups.push({
        id: ++brawlSession.seq,
        weaponId: wSpec.id,
        ammo: wSpec.ammo,
        label: wSpec.label,
        color: wSpec.color,
        x,
        z,
        grp: grpP,
        model
      });
    }

    function getRingContainingPoint(x, z) {
      const d = Math.hypot(x, z);
      for (let ri = 0; ri < ringObjs.length; ri++) {
        const r = ringObjs[ri];
        const innerR = r.inner > 0 ? getOctagonEdgeRadius(x, z, r.inner) : 0;
        const outerR = getOctagonEdgeRadius(x, z, r.outer);
        if (d >= innerR - 0.15 && d <= outerR + 0.15) return r;
      }
      return null;
    }

    function updateBrawlExtras(dt, activeR) {
      if (!brawlSession || !coopSession || !coopSession.isBrawl) return;
      const lh = getLocalHuman();
      const localAlive = Boolean(lh && lh.alive && !lh.falling);
      const cloakedLocal = isLocalDecoyCloaked();
      syncLocalCrownVisual();
      if (brawlSession.edgeImmunityTimer > 0) brawlSession.edgeImmunityTimer = Math.max(0, brawlSession.edgeImmunityTimer - dt);
      if (brawlSession.whipArmTimer > 0) brawlSession.whipArmTimer = Math.max(0, brawlSession.whipArmTimer - dt);
      if (brawlSession.overclockTimer > 0) {
        brawlSession.overclockTimer = Math.max(0, brawlSession.overclockTimer - dt);
        const pSpd = Math.hypot(player.vx, player.vz);
        overclockRigVisual.update(elapsed, pSpd, localAlive && !cloakedLocal && povMode !== 'first');
        brawlSession.overclockRibbonTick = (brawlSession.overclockRibbonTick || 0) - dt;
        if (localAlive && pSpd > 1.5 && brawlSession.overclockRibbonTick <= 0) {
          brawlSession.overclockRibbonTick = 0.055;
          vfx.spawnOverclockRibbon(player.x, player.y, player.z, player.vx, player.vz, pSpd);
        }
      } else {
        overclockRigVisual.setVisible(false);
      }
      if (brawlSession.chronoAnchor && brawlSession.chronoAnchor.mesh) {
        const ca = brawlSession.chronoAnchor;
        ca.timer = Math.max(0, (ca.timer || 0) - dt);
        const cud = ca.mesh.userData;
        if (cud.hourHand) cud.hourHand.rotation.y += dt * 1.4;
        if (cud.minHand) cud.minHand.rotation.y += dt * 5.8;
        if (cud.hourglassGrp) {
          cud.hourglassGrp.rotation.y += dt * 1.1;
          cud.hourglassGrp.position.y = 1.62 + Math.sin(elapsed * 3.8) * 0.12;
        }
        const frac = ca.maxSec > 0 ? Math.max(0.08, Math.min(1, ca.timer / ca.maxSec)) : 0.5;
        if (cud.topSand) cud.topSand.scale.set(frac, frac, frac);
        if (cud.botSand) cud.botSand.scale.set(1.12 - frac * 0.4, 1.12 - frac * 0.5, 1.12 - frac * 0.4);
        if (Array.isArray(cud.sandMotes)) {
          cud.sandMotes.forEach((sm) => {
            const cyc = (elapsed * 2.2 + sm.phase) % 1;
            sm.mesh.position.y = 0.05 - cyc * 0.62;
            sm.mesh.scale.setScalar(Math.sin(cyc * Math.PI) * 1.05 + 0.15);
          });
        }
        if (Array.isArray(cud.ripples)) {
          cud.ripples.forEach((rp) => {
            const cyc = (elapsed * 0.9 + rp.phase) % 1;
            const sc = 0.72 + cyc * 1.15;
            rp.mesh.scale.set(sc, sc, 1);
            rp.mat.opacity = Math.sin(cyc * Math.PI) * 0.75;
          });
        }
      }
      if (brawlSession.vortexOrb && brawlSession.vortexOrb.mesh) {
        const vo = brawlSession.vortexOrb;
        vo.x += vo.vx * dt; vo.z += vo.vz * dt;
        vo.vx *= Math.pow(0.45, dt); vo.vz *= Math.pow(0.45, dt);
        vo.mesh.position.set(vo.x, (vo.baseY || 1.45) + Math.sin(elapsed * 4.2) * 0.10, vo.z);
        const vud = vo.mesh.userData;
        if (vud.coreGrp) {
          vud.coreGrp.rotation.y += dt * 2.8;
          vud.coreGrp.rotation.x += dt * 0.9;
        }
        if (vud.ringA) { vud.ringA.rotation.y += dt * 4.6; vud.ringA.rotation.z += dt * 2.1; }
        if (vud.ringB) { vud.ringB.rotation.x -= dt * 4.1; vud.ringB.rotation.y += dt * 2.4; }
        if (vud.ringC) { vud.ringC.rotation.z -= dt * 5.0; vud.ringC.rotation.x += dt * 1.8; }
        if (vud.ribbonA) vud.ribbonA.rotation.z += dt * 3.8;
        if (vud.ribbonB) vud.ribbonB.rotation.z -= dt * 3.2;
        if (Array.isArray(vud.accretionMotes)) {
          vud.accretionMotes.forEach((am, mi) => {
            am.ang += dt * 4.2;
            const cyc = (elapsed * 1.3 + mi * 0.17) % 1;
            const rr = am.startR * (1 - cyc * 0.72);
            am.mesh.position.set(Math.cos(am.ang) * rr, am.yOff * (1 - cyc * 0.6), Math.sin(am.ang) * rr);
            am.mesh.scale.setScalar(0.55 + (1 - cyc) * 0.65);
          });
        }
      }
      if (localAlive && (getCM().pickupMagnetRadius || 0) > 0 && player.y < 0.72) {
        const magR = 1.4 + getCM().pickupMagnetRadius;
        brawlSession.pickups.forEach((p) => {
          const pdx = player.x - p.x, pdz = player.z - p.z;
          const pd = Math.hypot(pdx, pdz);
          if (pd > 0.25 && pd < magR) {
            p.x += (pdx / pd) * 6.5 * dt; p.z += (pdz / pd) * 6.5 * dt;
            if (p.grp) { p.grp.position.x = p.x; p.grp.position.z = p.z; }
          }
        });
      }
      brawlSession.gadgets.forEach((g) => {
        if (g.kind !== 'tectonic_wall') return;
        g.riseAge = (g.riseAge || 0) + dt;
        const riseU = Math.min(1, g.riseAge / 0.18);
        const easeU = 1 - Math.pow(1 - riseU, 3);
        if (g.mesh) {
          g.mesh.position.y = -3.2 * (1 - easeU);
          const wud = g.mesh.userData;
          if (wud && wud.barrierMat) {
            g.flashTimer = Math.max(0, (g.flashTimer || 0) - dt);
            wud.barrierMat.opacity = g.flashTimer > 0
              ? 0.96
              : 0.66 + 0.14 * Math.sin(elapsed * 6.5);
          }
        }
        const cosR = Math.cos(g.rotY || 0);
        const sinR = Math.sin(g.rotY || 0);
        const hw = g.halfW || 2.85;
        const hd = g.halfD || 0.85;
        const insideWallOBB = (px, pz, pad = 0.25) => {
          const rx = px - g.x, rz = pz - g.z;
          const lx = rx * cosR - rz * sinR;
          const lz = rx * sinR + rz * cosR;
          return Math.abs(lx) < hw + pad && Math.abs(lz) < hd + pad;
        };
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const pr = projectiles[i];
          if (insideWallOBB(pr.x, pr.z, 0.35)) {
            g.flashTimer = 0.24;
            vfx.spawnSparks(pr.x, 1.1, pr.z, 0xFBBF24, 9, 4.2, 5.8, { themed: false });
            if (pr.mesh) hazardGroup.remove(pr.mesh);
            projectiles.splice(i, 1);
          }
        }
        for (let i = brawlSession.shots.length - 1; i >= 0; i--) {
          const sh = brawlSession.shots[i];
          if (sh.ownerTeam === g.ownerTeam) continue;
          if (insideWallOBB(sh.x, sh.z, 0.38)) {
            g.flashTimer = 0.24;
            vfx.spawnSparks(sh.x, 1.0, sh.z, 0xFDE047, 10, 4.8, 6.2, { themed: false });
            brawlGroup.remove(sh.mesh);
            vfx.disposeObject(sh.mesh);
            brawlSession.shots.splice(i, 1);
          }
        }
        bots.forEach((b) => {
          if (!b.alive || b.falling) return;
          resolveBossPedestalCollision(b, BOT_RADIUS);
          resolveTectonicWallCollision(b, BOT_RADIUS, b.y || 0);
        });
      });
      if (localCrownMesh) {
        localCrownMesh.rotation.y += dt * 1.35;
        localCrownMesh.position.y = 4.28 + Math.sin(elapsed * 3.4) * 0.14;
        const cud = localCrownMesh.userData;
        if (cud && cud.haloMat) {
          cud.haloMat.opacity = 0.36 + 0.22 * (0.5 + 0.5 * Math.sin(elapsed * 5.2));
        }
        if (cud && cud.halo) {
          cud.halo.scale.setScalar(0.95 + 0.1 * Math.sin(elapsed * 4.0));
        }
        if (cud && Array.isArray(cud.motes)) {
          cud.motes.forEach((mt) => {
            const cyc = (elapsed * 0.95 + mt.phase / (Math.PI * 2)) % 1;
            const ang = elapsed * 2.1 + mt.phase;
            const rr = 0.58 + 0.12 * Math.sin(ang * 2.0);
            mt.mesh.position.set(Math.cos(ang) * rr, -0.05 + cyc * 0.85, Math.sin(ang) * rr);
            mt.mat.opacity = Math.sin(cyc * Math.PI) * 0.9;
            const sc = 0.65 + Math.sin(cyc * Math.PI) * 0.55;
            mt.mesh.scale.setScalar(sc);
          });
        }
      }
      const activeTrail = resolveCosmeticId('trail');
      if ((activeTrail || (progressionCtx.winStreak || 0) >= 3) && Math.hypot(player.vx, player.vz) > 1.8) {
        localTrailTick += dt;
        if (localTrailTick >= 0.11) {
          localTrailTick = 0;
          vfx.spawnSparks(player.x, 0.35 + player.y, player.z, getTrailColorHex(activeTrail || 'trail_gold'), 2, 0.8, 2.2, { themed: false });
        }
      }
      // Mid-Match Bounty Leader Ring
      let topBountyBot = null;
      let topKo = 0;
      bots.forEach((b) => {
        if (!b.alive || b.falling) return;
        const bko = b.ringOuts || (b.bonusScore >= 50 ? Math.floor(b.bonusScore / 50) : 0);
        if (bko >= 1 && bko > topKo && isEnemyContender(b.teamId)) {
          topKo = bko;
          topBountyBot = b;
        }
      });
      if (topBountyBot) {
        bountyTargetKey = `bot:${topBountyBot.name}`;
        if (!bountyRingMesh) {
          bountyRingMesh = buildBountyRing(THREE);
          brawlGroup.add(bountyRingMesh);
        }
        bountyRingMesh.visible = true;
        bountyRingMesh.position.set(topBountyBot.x, 1.95 + (topBountyBot.y || 0) + Math.sin(elapsed * 4.5) * 0.08, topBountyBot.z);
        bountyRingMesh.rotation.y += dt * 2.2;
      } else {
        bountyTargetKey = null;
        if (bountyRingMesh) bountyRingMesh.visible = false;
      }

      // Animate remote Chrono anchors & Vortex orbs
      if (Array.isArray(brawlSession.remoteAnchors)) {
        for (let ai = brawlSession.remoteAnchors.length - 1; ai >= 0; ai--) {
          const ca = brawlSession.remoteAnchors[ai];
          ca.timer -= dt;
          if (ca.mesh && ca.mesh.userData) {
            const cud = ca.mesh.userData;
            if (cud.hourHand) cud.hourHand.rotation.y += dt * 1.4;
            if (cud.minHand) cud.minHand.rotation.y += dt * 5.8;
            if (cud.hourglassGrp) { cud.hourglassGrp.rotation.y += dt * 1.1; cud.hourglassGrp.position.y = 1.62 + Math.sin(elapsed * 3.8) * 0.12; }
          }
          if (ca.timer <= 0) {
            if (ca.mesh) { brawlGroup.remove(ca.mesh); vfx.disposeObject(ca.mesh); }
            brawlSession.remoteAnchors.splice(ai, 1);
          }
        }
      }
      if (Array.isArray(brawlSession.remoteOrbs)) {
        for (let oi = brawlSession.remoteOrbs.length - 1; oi >= 0; oi--) {
          const vo = brawlSession.remoteOrbs[oi];
          vo.timer -= dt;
          vo.x += vo.vx * dt; vo.z += vo.vz * dt;
          vo.vx *= Math.pow(0.45, dt); vo.vz *= Math.pow(0.45, dt);
          if (vo.mesh) {
            vo.mesh.position.set(vo.x, (vo.baseY || 1.45) + Math.sin(elapsed * 4.2) * 0.10, vo.z);
            const vud = vo.mesh.userData;
            if (vud.coreGrp) vud.coreGrp.rotation.y += dt * 2.8;
            if (vud.ringA) { vud.ringA.rotation.y += dt * 4.6; vud.ringA.rotation.z += dt * 2.1; }
            if (vud.ringB) { vud.ringB.rotation.x -= dt * 4.1; vud.ringB.rotation.y += dt * 2.4; }
          }
          if (vo.timer <= 0) {
            if (vo.mesh) { brawlGroup.remove(vo.mesh); vfx.disposeObject(vo.mesh); }
            brawlSession.remoteOrbs.splice(oi, 1);
          }
        }
      }
      // Host-authoritative 10Hz world sync (bots + pickups + elapsed)
      if (coopSession.humans.length > 1 && coopSession.role === 'host' && typeof hooks.onBrawlRelaySend === 'function') {
        brawlSession.worldSyncAcc = (brawlSession.worldSyncAcc || 0) + dt;
        if (brawlSession.worldSyncAcc >= 0.10) {
          brawlSession.worldSyncAcc = 0;
          hooks.onBrawlRelaySend('brawl_world_sync', {
            t: Number(elapsed.toFixed(3)),
            bots: bots.map((b, idx) => ({
              i: idx,
              x: Number(b.x.toFixed(2)),
              y: Number((b.y || 0).toFixed(2)),
              z: Number(b.z.toFixed(2)),
              ry: Number((b.mesh?.rotation?.y || 0).toFixed(2)),
              sh: b.shields,
              al: b.alive ? 1 : 0,
              fa: b.falling ? 1 : 0
            })),
            pickups: brawlSession.pickups.filter((p) => !p.falling).map((p) => ({
              id: p.id,
              w: p.weaponId,
              a: p.ammo,
              x: Number(p.x.toFixed(2)),
              z: Number(p.z.toFixed(2))
            }))
          });
        }
      }
      // Weapon pickup spawner (waves of 3 on Host; Guests reconcile from brawl_world_sync)
      const hostOwnsPickups = coopSession.humans.length <= 1 || coopSession.role === 'host';
      brawlSession.nextPickupAt -= dt;
      if (hostOwnsPickups && brawlSession.nextPickupAt <= 0) {
        brawlSession.nextPickupAt = 10.5;
        for (let i = brawlSession.pickups.length - 1; i >= 0; i--) {
          const oldP = brawlSession.pickups[i];
          if (!oldP.falling) {
            vfx.spawnSparks(oldP.x, 0.75, oldP.z, oldP.color || 0xFACC15, 5, 1.8, 3.2, { themed: false });
          }
          brawlGroup.remove(oldP.grp);
          vfx.disposeObject(oldP.grp);
        }
        brawlSession.pickups.length = 0;
        for (let k = 0; k < 3; k++) {
          spawnFloorWeaponPickup(activeR);
        }
      }

      // Animate & collect floor weapon pickups (1 active weapon at a time; drop cleanly with falling rings!)
      const alreadyHoldingWeapon = Boolean(brawlSession.weapon && brawlSession.weaponAmmo > 0);
      for (let i = brawlSession.pickups.length - 1; i >= 0; i--) {
        const p = brawlSession.pickups[i];
        if (p.model) {
          p.model.rotation.y += dt * (p.falling ? 4.2 : 1.9);
          if (p.model.userData.rotors) {
            p.model.userData.rotors.forEach((rt, rIdx) => { rt.rotation.y += (rIdx % 2 === 0 ? 1 : -1) * dt * 14.0; });
          }
          if (p.model.userData.spinRings) {
            p.model.userData.spinRings[0].rotation.z += dt * 2.8;
            p.model.userData.spinRings[1].rotation.x -= dt * 3.1;
          }
        }
        if (p.grp.children[1]?.material?.uniforms?.uTime) {
          p.grp.children[1].material.uniforms.uTime.value = elapsed;
        }
        const hostRing = getRingContainingPoint(p.x, p.z);
        const maxSafe = getOctagonEdgeRadius(p.x, p.z, activeR) - 0.22;
        if (!p.falling && (!hostRing || hostRing.state === 'FALLING' || hostRing.state === 'GONE' || Math.hypot(p.x, p.z) > maxSafe)) {
          if (hostRing && hostRing.state === 'GONE') {
            brawlGroup.remove(p.grp);
            vfx.disposeObject(p.grp);
            brawlSession.pickups.splice(i, 1);
            continue;
          }
          p.falling = true;
          p.fallY = p.grp.position.y;
          p.fallVy = -2.5;
        }
        if (p.falling) {
          p.fallVy -= 26.0 * dt;
          p.fallY += p.fallVy * dt;
          p.grp.position.y = p.fallY;
          if (p.fallY < -6.5) {
            brawlGroup.remove(p.grp);
            vfx.disposeObject(p.grp);
            brawlSession.pickups.splice(i, 1);
          }
          continue;
        }
        p.grp.position.y = 0.72 + Math.sin(elapsed * 4.2 + p.id) * 0.14;
        if (localAlive && !alreadyHoldingWeapon && player.y < 0.72 && Math.hypot(player.x - p.x, player.z - p.z) < 1.25) {
          brawlSession.weapon = p.weaponId;
          const wGradePick = getWeaponGrade(p.weaponId);
          const bonusAmmo = ((p.weaponId === 'knockback_pistol' || p.weaponId === 'pinball_pad') && wGradePick >= 3) ? 1 : 0;
          brawlSession.weaponAmmo = p.ammo + bonusAmmo;
          syncEquippedWeaponVisual();
          spawnParticles(p.x, 0.65, p.z, p.color, 10);
          spawnFloatPopup(p.x, p.z, p.label, 'graze');
          sound.playPickup();
          const takenId = p.id;
          brawlGroup.remove(p.grp);
          vfx.disposeObject(p.grp);
          brawlSession.pickups.splice(i, 1);
          if (typeof hooks.onBrawlRelaySend === 'function') {
            hooks.onBrawlRelaySend('brawl_pickup_take', { id: takenId });
          }
          emitBrawlLoadoutHud();
        }
      }

      // Decay weapon recoil & sync equipped model visibility
      if (brawlSession.weaponRecoil > 0) {
        brawlSession.weaponRecoil = Math.max(0, brawlSession.weaponRecoil - dt * 5.8);
      }
      if (!localAlive) {
        if (brawlSession.primedSlot !== null) {
          const ps = brawlSession.skills[brawlSession.primedSlot];
          if (ps && ps.state === 'primed') {
            ps.state = 'ready';
            ps.timer = 0;
          }
          brawlSession.primedSlot = null;
        }
        if (mountedWeaponId) clearEquippedWeaponVisual();
      }

      // Per-skill physical voxel attachments & phantom decoy full invisibility
      anchorVisual.visible = Boolean(localAlive && !cloakedLocal && brawlSession.anchorTimer > 0);
      const surfingNow = Boolean(
        localAlive &&
        !cloakedLocal &&
        brawlSession.meteorTimer > 0 &&
        !brawlSession.leapState &&
        !(brawlSession.grappleState && brawlSession.grappleState.phase === 'reeling')
      );
      surfVisual.visible = surfingNow;
      if (surfingNow) {
        const mdx = player.x - (brawlSession.meteorLastX ?? player.x);
        const mdz = player.z - (brawlSession.meteorLastZ ?? player.z);
        brawlSession.meteorDist = (brawlSession.meteorDist || 0) + Math.hypot(mdx, mdz);
        brawlSession.meteorLastX = player.x;
        brawlSession.meteorLastZ = player.z;
        const hoverY = 0.62 + Math.sin(elapsed * 9.5) * 0.09;
        const drawY = Math.max(player.y, hoverY);
        const pEdgeNow = getOctagonEdgeRadius(player.x, player.z, activeR);
        const pOnFloor = activeR > 0.12 && Math.hypot(player.x, player.z) <= pEdgeNow + 0.12;
        if (pOnFloor) {
          playerGroup.position.y = drawY;
          vfx.updateContactAO(player.x, drawY, player.z, povMode !== 'first' && !cloakedLocal);
        }
        const mSpd = Math.hypot(player.vx, player.vz);
        const pitchTilt = Math.min(0.18, mSpd * 0.011);
        const yawCur = playerMesh.rotation.y || 0;
        const rightX = Math.cos(yawCur), rightZ = -Math.sin(yawCur);
        const latVel = player.vx * rightX + player.vz * rightZ;
        const rollTilt = Math.max(-0.22, Math.min(0.22, -latVel * 0.016));
        playerMesh.rotation.x = pitchTilt;
        playerMesh.rotation.z = rollTilt;
        surfVisual.position.set(0, -0.02, 0);
        surfVisual.rotation.set(pitchTilt, yawCur, rollTilt);
        const ths = surfVisual.userData && surfVisual.userData.thrusters;
        if (ths) {
          const fl = 0.85 + Math.sin(elapsed * 42) * 0.28 + Math.min(0.65, mSpd * 0.032);
          ths[0].scale.set(1, fl, 1);
          ths[1].scale.set(1, fl * 0.92, 1);
        }
        if (surfVisual.userData && surfVisual.userData.glowRing) {
          const gPulse = 0.92 + Math.sin(elapsed * 14) * 0.12;
          surfVisual.userData.glowRing.scale.setScalar(gPulse);
          if (surfVisual.userData.glowMat) surfVisual.userData.glowMat.opacity = 0.38 + Math.sin(elapsed * 14) * 0.1;
        }
        if (Math.random() < (mSpd > 1.2 ? 0.72 : 0.42)) {
          vfx.spawnSparks(player.x - Math.sin(yawCur) * 0.65, drawY + 0.05, player.z - Math.cos(yawCur) * 0.65, Math.random() < 0.5 ? 0xF97316 : 0xFEF08A, 1, 2.6, 3.6, { themed: false });
        }
      } else if (surfVisual.rotation.x !== 0 || surfVisual.rotation.z !== 0) {
        surfVisual.rotation.set(0, 0, 0);
        if (localAlive && player.dashTimer <= 0) {
          playerMesh.rotation.x = 0;
          playerMesh.rotation.z = 0;
        }
      }
      reflectVisual.update(elapsed, brawlSession.reflectStacks || 0, Boolean(localAlive && !cloakedLocal && brawlSession.reflectTimer > 0));
      frostSkatesVisual.setVisible(Boolean(localAlive && !cloakedLocal && brawlSession.frostTimer > 0));
      if (mountedWeaponMesh) mountedWeaponMesh.visible = Boolean(localAlive && !cloakedLocal);
      if (localAlive && brawlSession.frostTimer > 0 && Math.hypot(player.vx, player.vz) > 1.2 && Math.random() < 0.45) {
        vfx.spawnSparks(player.x, 0.14, player.z, 0xBAE6FD, 1, 1.8, 2.8, { themed: false });
      }
      if (playerMat.transparent) {
        playerMat.transparent = false;
        playerMat.opacity = 1.0;
      }

      // Grapple Slingshot 3D Tether + Anchor Hook State Machine
      if (brawlSession.grappleState) {
        const gs = brawlSession.grappleState;
        const slot = brawlSession.skills[gs.slotIdx];
        const spec = BRAWL_SKILL_SPECS.grapple_slingshot;
        if (!localAlive) {
          brawlSession.grappleState = null;
          grappleVisual.hide();
        } else {
          gs.timer += dt;
          if (gs.targetEnt && gs.targetEnt.alive && !gs.targetEnt.falling) {
            gs.x = gs.targetEnt.x;
            gs.z = gs.targetEnt.z;
          }
          _grappleStart.set(player.x, Math.max(0.75, player.y + 0.78), player.z);
          _grappleEnd.set(gs.x, 0.78, gs.z);
          if (gs.phase === 'tethered') {
            grappleVisual.update(_grappleStart, _grappleEnd, elapsed, 0.45);
            if ((gs.reelBuffered && gs.timer >= 0.14) || (slot && slot.timer <= 0.30)) {
              gs.phase = 'reeling';
              gs.timer = 0;
              gs.startX = player.x;
              gs.startZ = player.z;
              gs.startY = Math.max(0, player.y);
              playerSquash.x = 0.80; playerSquash.y = 1.28; playerSquash.z = 0.80;
              camFollow.fovOffset = 4.2;
              vfx.spawnDustPlume(player.x, player.z, 1.8, 0x22D3EE, true);
              spawnFloatPopup(player.x, player.z, 'SLINGSHOT!', 'bump');
              sound.playGrappleFire();
            }
          } else if (gs.phase === 'reeling') {
            const u = Math.min(1, gs.timer / 0.30);
            const ease = 1 - Math.pow(1 - u, 2.2);
            player.x = gs.startX + (gs.x - gs.startX) * ease;
            player.z = gs.startZ + (gs.z - gs.startZ) * ease;
            player.y = (gs.startY || 0) * (1 - u) + Math.sin(u * Math.PI) * 2.1;
            _grappleStart.set(player.x, Math.max(0.75, player.y + 0.78), player.z);
            grappleVisual.update(_grappleStart, _grappleEnd, elapsed, 0.95);
            vfx.spawnSparks(player.x, player.y + 0.5, player.z, 0x22D3EE, 1, 1.8, 3.2);
            if (u >= 1 || Math.hypot(gs.x - player.x, gs.z - player.z) < 1.2) {
              player.y = 0;
              player.vy = 0;
              grappleVisual.hide();
              hitstopTimer = Math.max(hitstopTimer, 0.038);
              playerSquash.x = 1.32; playerSquash.y = 0.68; playerSquash.z = 1.32;
              camFollow.recoilVel = -3.4;
              const gDx = gs.x - gs.startX, gDz = gs.z - gs.startZ;
              const gLen = Math.hypot(gDx, gDz) || 1;
              radialBrawlBlast(player.x, player.z, 3.8, 26.5, 0x22D3EE, 'SLINGSHOT!', 'grapple_slingshot', { dirX: gDx / gLen, dirZ: gDz / gLen });
              if (typeof hooks.onBrawlRelaySend === 'function') {
                hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'grapple_slingshot', stage: 2, x: player.x, z: player.z, radius: 3.8, dirX: gDx / gLen, dirZ: gDz / gLen });
              }
              if (slot) {
                slot.state = 'cooldown';
                slot.timer = spec.cdSec;
                slot.maxSec = spec.cdSec;
              }
              if (brawlSession.primedSlot === gs.slotIdx) brawlSession.primedSlot = null;
              brawlSession.grappleState = null;
              emitBrawlLoadoutHud();
            }
          }
        }
      } else {
        grappleVisual.hide();
      }

      // Tick status timers & trails
      if (brawlSession.anchorTimer > 0) brawlSession.anchorTimer = Math.max(0, brawlSession.anchorTimer - dt);
      if (brawlSession.reflectTimer > 0) brawlSession.reflectTimer = Math.max(0, brawlSession.reflectTimer - dt);
      if (brawlSession.cloakTimer > 0) brawlSession.cloakTimer = Math.max(0, brawlSession.cloakTimer - dt);
      if (brawlSession.frostTimer > 0) {
        brawlSession.frostTimer = Math.max(0, brawlSession.frostTimer - dt);
        if (localAlive) {
          const lx = brawlSession.frostLastX ?? player.x;
          const lz = brawlSession.frostLastZ ?? player.z;
          const dx = player.x - lx;
          const dz = player.z - lz;
          const segLen = Math.hypot(dx, dz);
          if (segLen >= 0.56) {
            const mx = (lx + player.x) * 0.5;
            const mz = (lz + player.z) * 0.5;
            const meshLen = segLen + 0.58;
            const yaw = Math.atan2(dx, dz);
            const sMesh = vfx.createEnergyFieldMesh('ice_streak', meshLen, 0x7DD3FC);
            sMesh.position.set(mx, 0, mz);
            sMesh.rotation.y = yaw;
            brawlGroup.add(sMesh);
            const iceNid = `${coopSession.localUsername}:i:${++brawlSession.seq}`;
            brawlSession.gadgets.push({
              id: ++brawlSession.seq,
              netId: iceNid,
              kind: 'ice_streak',
              x: mx,
              z: mz,
              vx: 0,
              vz: 0,
              radius: Math.max(1.05, meshLen * 0.58),
              age: 0,
              dur: 3.8,
              ownerTeam: coopSession.localTeamId,
              hitCooldown: 0,
              bounceAnim: 0,
              mesh: sMesh
            });
            if (typeof hooks.onBrawlRelaySend === 'function') {
              hooks.onBrawlRelaySend('brawl_gadget', { netId: iceNid, kind: 'ice_streak', x: mx, z: mz, dur: 3.8, radius: Math.max(1.05, meshLen * 0.58), yaw, ownerTeam: coopSession.localTeamId });
            }
            brawlSession.frostLastX = player.x;
            brawlSession.frostLastZ = player.z;
          }
        }
      }
      if (brawlSession.meteorTimer > 0) {
        brawlSession.meteorTimer = Math.max(0, brawlSession.meteorTimer - dt);
        brawlSession.meteorTrailTick -= dt;
        if (localAlive && brawlSession.meteorTrailTick <= 0) {
          brawlSession.meteorTrailTick = 0.42;
          spawnZone(player.x, player.z, 1.15, 2.2, 'ember', true);
        }
      }

      // Height- & Momentum-Preserving Ballistic Hulk Leap & Smash (comboable from Jump or Pinball Pad!)
      if (brawlSession.leapState) {
        const ls = brawlSession.leapState;
        const slot = brawlSession.skills[ls.slotIdx];
        const spec = BRAWL_SKILL_SPECS.hulk_leap;
        if (!localAlive) {
          brawlSession.leapState = null;
          vfx.updateLeapReticle(0, 0, 1, false, elapsed);
        } else {
          ls.timer += dt;
          if (ls.phase === 'anticipation') {
            if (ls.wasAirborne) {
              // Mid-air tuck: preserve altitude & upward momentum (ZERO snap to y = 0!)
              player.vy = Math.max(player.vy * 0.55, 2.0);
              player.y += player.vy * dt;
              ls.peakY = Math.max(ls.peakY, player.y);
              playerSquash.x = 0.90; playerSquash.y = 1.15; playerSquash.z = 0.90;
            } else {
              player.y = 0;
              player.vy = 0;
              playerSquash.x = 1.26; playerSquash.y = 0.72; playerSquash.z = 1.26;
            }
            vfx.updateLeapReticle(player.x, player.z, 4.4, true, elapsed, 0.45, 0xEF4444);
            const antDur = ls.wasAirborne ? 0.06 : 0.08;
            if (ls.timer >= antDur) {
              ls.phase = 'airborne';
              ls.timer = 0;
              ls.airElapsed = 0;
              if (ls.wasAirborne) {
                player.vy = Math.max(player.vy * 0.45, 0) + 14.2;
              } else {
                player.vy = 16.8;
                player.y = Math.max(0.05, player.y);
              }
              ls.peakY = Math.max(ls.peakY || 0, player.y);
              playerSquash.x = 0.82; playerSquash.y = 1.30; playerSquash.z = 0.82;
              camFollow.fovOffset = ls.wasAirborne ? 5.2 : 4.0;
              vfx.spawnShockwave(player.x, player.z, 0xEF4444, 2.8, { heavy: false });
              if (!ls.wasAirborne) {
                vfx.spawnDustPlume(player.x, player.z, 2.4, 0xEF4444, true);
                vfx.spawnDebris(player.x, 0.2, player.z, 0xEF4444, 10, 5.2, 4.2);
              }
              sound.playHulkLeap();
            }
          } else if (ls.phase === 'airborne') {
            ls.airElapsed += dt;
            if (ls.slamBuffered && ls.airElapsed >= 0.18 && !ls.powerDive) {
              ls.powerDive = true;
              const diveSpd = -32.0 - Math.min(18.0, Math.max(0, (ls.peakY || 5.2) - 5.2) * 2.2);
              player.vy = Math.min(player.vy, diveSpd);
              playerSquash.x = 0.80; playerSquash.y = 1.34; playerSquash.z = 0.80;
              camFollow.fovOffset = 4.6;
            }
            if (ls.powerDive) {
              player.vy -= 52.0 * dt;
            } else if (Math.abs(player.vy) < 2.2) {
              player.vy -= 13.5 * dt; // brief natural micro-apex (~0.16s, never flat!)
            } else if (player.vy > 0) {
              player.vy -= 27.0 * dt;
            } else {
              player.vy -= 36.0 * dt;
            }
            player.y += player.vy * dt;
            ls.peakY = Math.max(ls.peakY || 0, player.y);

            const extraHNow = Math.max(0, (ls.peakY || 0) - 5.4);
            const comboMultNow = Math.min(1.55, 1.0 + extraHNow * 0.065);
            const scaledRetR = 4.8 * (1 + (comboMultNow - 1) * 0.55);

            if (ls.powerDive || player.vy < -2.2) {
              vfx.spawnSparks(player.x, Math.max(0.2, player.y + 0.3), player.z, 0xF97316, ls.powerDive ? 2 : 1, -2.5, 2.2);
            }
            const retCol = ls.powerDive ? 0xFEF08A : player.vy < 0 ? 0xF97316 : 0xEF4444;
            const retPulse = ls.powerDive ? 1.0 : player.vy < 0 ? 0.85 : 0.65;
            vfx.updateLeapReticle(player.x, player.z, scaledRetR, true, elapsed, retPulse, retCol);

            if (player.y <= 0) {
              player.y = 0;
              player.vy = 0;
              const extraH = Math.max(0, (ls.peakY || 0) - 5.4);
              const comboMult = Math.min(1.55, 1.0 + extraH * 0.065);
              const blastR = 4.8 * (1 + (comboMult - 1) * 0.55);
              const blastPow = 29.0 * comboMult;
              hitstopTimer = Math.max(hitstopTimer, 0.042 + (comboMult - 1) * 0.02);
              playerSquash.x = 1.38; playerSquash.y = 0.62; playerSquash.z = 1.38;
              camFollow.recoilVel = -4.2 * comboMult;
              camFollow.fovOffset = -3.2;
              radialBrawlBlast(
                player.x,
                player.z,
                blastR,
                blastPow,
                0xEF4444,
                comboMult >= 1.18 ? 'SUPER SMASH!' : 'LEAP SMASH!'
              );
              if (typeof hooks.onBrawlRelaySend === 'function') {
                hooks.onBrawlRelaySend('brawl_skill_fx', { skillId: 'hulk_leap', stage: 2, x: player.x, z: player.z, radius: blastR });
              }
              if (slot) {
                slot.state = 'cooldown';
                slot.timer = spec.cdSec;
                slot.maxSec = spec.cdSec;
              }
              if (brawlSession.primedSlot === ls.slotIdx) brawlSession.primedSlot = null;
              emitBrawlLoadoutHud();
              ls.phase = 'recovery';
              ls.timer = 0;
              vfx.updateLeapReticle(0, 0, 1, false, elapsed);
            }
          } else if (ls.phase === 'recovery') {
            if (ls.timer >= 0.14) {
              brawlSession.leapState = null;
            }
          }
        }
      } else {
        vfx.updateLeapReticle(0, 0, 1, false, elapsed);
      }

      // Diegetic Octagonal Prime Gauge + subtle suit emissive pulse while any Brawl skill is primed
      const activePrimed = brawlSession.primedSlot !== null ? brawlSession.skills[brawlSession.primedSlot] : null;
      if (localAlive && !cloakedLocal && activePrimed && activePrimed.state === 'primed') {
        const auraCol = BRAWL_SKILL_SPECS[activePrimed.id]?.color ?? 0xFACC15;
        const pRatio = activePrimed.maxSec > 0 ? Math.max(0, Math.min(1, activePrimed.timer / activePrimed.maxSec)) : 1;
        vfx.updateSkillAura(player.x, player.y, player.z, true, elapsed, auraCol, pRatio);
        playerMat.emissiveIntensity = 0.38 + 0.24 * Math.sin(elapsed * 12);
      } else {
        vfx.updateSkillAura(0, 0, 0, false, elapsed, 0xEF4444, 0);
        playerMat.emissiveIntensity = 0.38;
      }

      // Tick Yggdrasil Two-Stage Skills (auto-triggers Stage 2 on prime timeout!)
      let hudDirty = player.dashCooldown > 0;
      if (brawlSession._dashWasCooling && player.dashCooldown <= 0) hudDirty = true;
      brawlSession._dashWasCooling = player.dashCooldown > 0;
      brawlSession.hudEmitAcc += dt;
      for (let i = 0; i < brawlSession.skills.length; i++) {
        const s = brawlSession.skills[i];
        if (s.state === 'primed') {
          s.timer -= dt;
          hudDirty = true;
          if (s.id === 'hulk_leap' && brawlSession.leapState) {
            continue;
          }
          if (s.id === 'grapple_slingshot' && brawlSession.grappleState) {
            continue;
          }
          if (s.timer <= 0) {
            executeSkillStage2(i);
          }
        } else if (s.state === 'cooldown') {
          s.timer -= dt;
          hudDirty = true;
          if (s.timer <= 0) {
            s.timer = 0;
            s.state = 'ready';
            emitBrawlLoadoutHud();
          }
        }
      }
      if (hudDirty && brawlSession.hudEmitAcc >= 0.1) {
        brawlSession.hudEmitAcc = 0;
        emitBrawlLoadoutHud();
      }

      // Step weapon projectiles (Rocket, Pistol, Lasso Swap)
      for (let i = brawlSession.shots.length - 1; i >= 0; i--) {
        const sh = brawlSession.shots[i];
        if (sh.absorbed) {
          sh.absorbT += dt * 7.5;
          if (sh.absorbT >= 1.0) {
            brawlGroup.remove(sh.mesh);
            vfx.disposeObject(sh.mesh);
            brawlSession.shots.splice(i, 1);
            continue;
          }
          const ease = sh.absorbT * sh.absorbT;
          sh.x = sh.absorbStartX + (player.x - sh.absorbStartX) * ease;
          sh.z = sh.absorbStartZ + (player.z - sh.absorbStartZ) * ease;
          sh.mesh.position.set(sh.x, 0.72, sh.z);
          sh.mesh.scale.setScalar(Math.max(0.05, 1 - sh.absorbT));
          continue;
        }
        sh.age += dt;
        sh.x += sh.vx * dt;
        sh.z += sh.vz * dt;
        const sy = Number.isFinite(sh.y) ? sh.y : 0.72;
        sh.mesh.position.set(sh.x, sy, sh.z);
        sh.mesh.rotation.y = Math.atan2(sh.vx, sh.vz);
        sh.trailAcc = (sh.trailAcc || 0) + dt;
        const trailStep = (sh.kind === 'knockback_pistol' || sh.kind === 'reflect_bolt') ? 0.022 : 0.030;
        if (sh.trailAcc >= trailStep) {
          sh.trailAcc = 0;
          vfx.spawnProjectileTrail(sh.kind, sh.x, sh.z, sh.vx, sh.vz, sy);
        }

        // Incoming remote/enemy Brawl projectile handling
        if (sh.isLocal === false) {
          const dPlayer = Math.hypot(player.x - sh.x, player.z - sh.z);
          const isAbsorbable = sh.kind === 'knockback_pistol' || sh.kind === 'rocket_launcher';
          // Absorb ONLY enemy gun (knockback_pistol) and rocket (rocket_launcher) — NEVER lasso_swap!
          if (
            localAlive &&
            brawlSession.reflectTimer > 0 &&
            isEnemyContender(sh.ownerTeam) &&
            isAbsorbable &&
            dPlayer < (sh.rad || 0.35) + 3.25
          ) {
            sh.absorbed = true;
            sh.absorbT = 0;
            sh.absorbStartX = sh.x;
            sh.absorbStartZ = sh.z;
            recordAbsorbedBrawlShot(sh.x, sh.z, sh.shotId || null);
            continue;
          }
          if (localAlive && dPlayer < (sh.rad || 0.35) + PLAYER_RADIUS + 0.25) {
            if (sh.devSim) {
              const attackerName = sh.ownerUsername || 'test_enemy';
              if (sh.kind === 'lasso_swap') {
                applyBrawlRelay(attackerName, 'brawl_swap', {
                  target: coopSession.localUsername,
                  x: sh.originX,
                  z: sh.originZ
                });
              } else if (isAbsorbable) {
                const sp = Math.hypot(sh.vx, sh.vz) || 1;
                if (sh.kind === 'rocket_launcher') {
                  vfx.spawnImpactEffect('rocket_launcher', sh.x, sh.z, 3.8, 0xFF5D3D);
                } else {
                  vfx.spawnImpactEffect('knockback_pistol', player.x, player.z, 1.8, 0xFACC15, { dirX: sh.vx / sp, dirZ: sh.vz / sp });
                }
                applyBrawlRelay(attackerName, 'brawl_push', {
                  target: coopSession.localUsername,
                  nx: sh.vx / sp,
                  nz: sh.vz / sp,
                  power: sh.kind === 'rocket_launcher' ? 24.0 : 19.5,
                  stunDur: 0.45,
                  attacker: attackerName,
                  popText: sh.kind === 'rocket_launcher' ? 'BOOM!' : 'BANG!',
                  sourceKind: sh.kind,
                  shotId: sh.shotId || null
                });
              }
            }
            brawlGroup.remove(sh.mesh);
            vfx.disposeObject(sh.mesh);
            brawlSession.shots.splice(i, 1);
            continue;
          }
          if (sh.age >= sh.maxAge || Math.hypot(sh.x, sh.z) > activeR + 6.0) {
            brawlGroup.remove(sh.mesh);
            vfx.disposeObject(sh.mesh);
            brawlSession.shots.splice(i, 1);
          }
          continue;
        }

        let hitEnt = null;
        let hitIsBot = true;
        for (let bi = 0; bi < bots.length; bi++) {
          const b = bots[bi];
          if (!b.alive || b.falling || !isEnemyContender(b.teamId)) continue;
          if (Math.hypot(b.x - sh.x, b.z - sh.z) < sh.rad + BOT_RADIUS + 0.25) {
            hitEnt = b;
            hitIsBot = true;
            break;
          }
        }
        if (!hitEnt) {
          for (let hi = 0; hi < coopSession.humans.length; hi++) {
            const h = coopSession.humans[hi];
            if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) continue;
            if (Math.hypot(h.x - sh.x, h.z - sh.z) < sh.rad + PLAYER_RADIUS + 0.25) {
              hitEnt = h;
              hitIsBot = false;
              break;
            }
          }
        }

        const hitBossReflect = sh.kind === 'reflect_bolt' && sh.age > 0.10 && Math.hypot(sh.x, sh.z) < 1.85;
        const outOfBoundsReflect = sh.kind === 'reflect_bolt' && Math.hypot(sh.x, sh.z) > activeR + 3.0;
        if (hitEnt || hitBossReflect || outOfBoundsReflect || sh.age >= sh.maxAge) {
          if (sh.kind === 'rocket_launcher') {
            radialBrawlBlast(sh.x, sh.z, 3.8, 27.5, 0xFF5D3D, 'BOOM!', 'rocket_launcher', { shotId: sh.shotId || null });
          } else if (sh.kind === 'reflect_bolt') {
            if (hitEnt) {
              const sp = Math.hypot(sh.vx, sh.vz) || 1;
              vfx.spawnImpactEffect('kinetic_reflector', hitEnt.x, hitEnt.z, 2.0, 0xA78BFA);
              knockbackEnemyTarget(hitEnt, hitIsBot, sh.vx / sp, sh.vz / sp, sh.power || 22.0, 0.45, 'ZAP!');
              sound.playAbsorbDischarge();
            } else if (hitBossReflect) {
              vfx.spawnImpactEffect('kinetic_reflector', sh.x, sh.z, 1.9, 0xA78BFA);
              spawnFloatPopup(sh.x, sh.z, 'BOLT HIT!', 'graze');
              sound.playAbsorbSwallow();
            } else {
              vfx.spawnSparks(sh.x, 0.72, sh.z, 0xC4B5FD, 6, 2.2, 3.4, { themed: false });
            }
          } else if (sh.kind === 'knockback_pistol' && hitEnt) {
            const sp = Math.hypot(sh.vx, sh.vz) || 1;
            vfx.spawnImpactEffect('knockback_pistol', hitEnt.x, hitEnt.z, 1.8, 0xFACC15, { dirX: sh.vx / sp, dirZ: sh.vz / sp });
            knockbackEnemyTarget(hitEnt, hitIsBot, sh.vx / sp, sh.vz / sp, 19.5, 0.42, 'BANG!', { sourceKind: 'knockback_pistol', shotId: sh.shotId || null });
            sound.playBodyBump(false);
          } else if (sh.kind === 'lasso_swap') {
            if (hitEnt && localAlive) {
              const ox = player.x, oz = player.z;
              const tx = hitEnt.x, tz = hitEnt.z;
              player.x = tx; player.z = tz;
              playerGroup.position.set(player.x, Math.max(0, player.y), player.z);
              if (hitIsBot) {
                hitEnt.x = ox; hitEnt.z = oz;
                hitEnt.grp.position.set(ox, hitEnt.y || 0, oz);
                hitEnt.lastBumpedByPlayer = elapsed;
                hitEnt.lastBumpedByUsername = coopSession.localUsername;
                hitEnt.lastBumpedByHumanAt = elapsed;
              } else if (typeof hooks.onBrawlRelaySend === 'function') {
                hooks.onBrawlRelaySend('brawl_swap', { target: hitEnt.username, x: ox, z: oz });
              }
              vfx.spawnImpactEffect('lasso_swap', ox, oz, 2.2, 0xF472B6, { x2: tx, z2: tz });
              spawnFloatPopup(tx, tz, 'SWAP!', 'bump');
              sound.playLassoSwap();
            } else {
              vfx.spawnSparks(sh.x, 0.72, sh.z, 0xF472B6, 6, 2.0, 3.2, { themed: false });
            }
          }
          brawlGroup.remove(sh.mesh);
          vfx.disposeObject(sh.mesh);
          brawlSession.shots.splice(i, 1);
        }
      }

      // Step active Brawl gadgets (Tile Pit, Bumper Drone, Gravity Well, Pinball Pad, Ice Patch, Decoy)
      for (let i = brawlSession.gadgets.length - 1; i >= 0; i--) {
        const g = brawlSession.gadgets[i];
        g.age += dt;
        if (g.mesh?.material?.uniforms?.uTime) {
          g.mesh.material.uniforms.uTime.value = elapsed;
        }
        if (g.hitCooldown > 0) g.hitCooldown = Math.max(0, g.hitCooldown - dt);

        if (g.kind === 'bumper_drone') {
          if (g.mesh.userData.rotors) {
            g.mesh.userData.rotors.forEach((rt, idx) => { rt.rotation.y += (idx % 2 === 0 ? 1 : -1) * dt * 26.0; });
          }
          if (g.mesh.userData.core) {
            g.mesh.userData.core.rotation.y += dt * 4.5;
          }
          const isRemoteDrone = Boolean(g.isRemote);
          let tgt = null, bestScoreD = Infinity, bestD = Infinity;
          // Strongly prefer enemy real players (0.45x distance weight) so drones don't only chase bots!
          coopSession.humans.forEach((h) => {
            if (!h.alive || h.falling) return;
            if (!isRemoteDrone) {
              if (h.isLocal || !isEnemyContender(h.teamId)) return;
            } else {
              if (h.username === g.ownerUsername) return;
              if ((coopSession.teamSize || 1) > 1 && h.teamId === g.ownerTeam) return;
            }
            const d = Math.hypot(h.x - g.x, h.z - g.z);
            const scoreD = d * 0.45;
            if (scoreD < bestScoreD) { bestScoreD = scoreD; bestD = d; tgt = { ent: h, isBot: false }; }
          });
          bots.forEach((b) => {
            if (!b.alive || b.falling) return;
            if (!isRemoteDrone) {
              if (!isEnemyContender(b.teamId)) return;
            } else if ((coopSession.teamSize || 1) > 1 && b.teamId === g.ownerTeam) {
              return;
            }
            const d = Math.hypot(b.x - g.x, b.z - g.z);
            if (d < bestScoreD) { bestScoreD = d; bestD = d; tgt = { ent: b, isBot: true }; }
          });
          if (tgt && bestD > 0.1) {
            const nx = (tgt.ent.x - g.x) / bestD;
            const nz = (tgt.ent.z - g.z) / bestD;
            g.vx += (nx * 13.5 - g.vx) * Math.min(1, dt * 8);
            g.vz += (nz * 13.5 - g.vz) * Math.min(1, dt * 8);
            g.x += g.vx * dt;
            g.z += g.vz * dt;
            const spD = Math.hypot(g.vx, g.vz);
            g.mesh.position.set(g.x, 0.88 + Math.sin(elapsed * 7) * 0.12, g.z);
            if (spD > 0.3) {
              g.mesh.rotation.y = Math.atan2(g.vx, g.vz);
              g.mesh.rotation.x = Math.min(0.32, spD * 0.022);
              if (Math.random() < 0.35) {
                vfx.spawnSparks(g.x - (g.vx / spD) * 0.45, 0.86, g.z - (g.vz / spD) * 0.45, 0x38BDF8, 1, 0.8, 1.8, { themed: false });
              }
            }
            if (bestD < g.radius + 0.55 && g.hitCooldown <= 0) {
              g.hitCooldown = 0.65;
              const tx = tgt.ent.x, tz = tgt.ent.z;
              const tDist = Math.hypot(tx, tz) || 1;
              const outX = tx / tDist, outZ = tz / tDist;
              const distToEdge = Math.max(0.1, getOctagonEdgeRadius(tx, tz, activeR) - tDist);
              let pushX = outX, pushZ = outZ;
              if (distToEdge > 5.5) {
                let bestHD = distToEdge * 0.85;
                let hx = null, hz = null;
                slams.forEach((s) => {
                  const d = Math.hypot(s.x - tx, s.z - tz);
                  if (d < bestHD && d > 0.35 && d <= 6.5) { bestHD = d; hx = s.x; hz = s.z; }
                });
                zones.forEach((zn) => {
                  if (zn.kind !== 'ember' && zn.kind !== 'tax') return;
                  const d = Math.hypot(zn.x - tx, zn.z - tz);
                  if (d < bestHD && d > 0.35 && d <= 6.5) { bestHD = d; hx = zn.x; hz = zn.z; }
                });
                beams.forEach((bm) => {
                  if (bm.age < bm.warmup * 0.5) return;
                  const bx = Math.cos(bm.angle), bz = Math.sin(bm.angle);
                  const proj = Math.max(0, Math.min(bm.len, tx * bx + tz * bz));
                  const cxB = bx * proj, czB = bz * proj;
                  const d = Math.hypot(cxB - tx, czB - tz);
                  if (d < bestHD && d > 0.35 && d <= 6.5) { bestHD = d; hx = cxB; hz = czB; }
                });
                if (hx !== null && hz !== null) {
                  const dl = Math.hypot(hx - tx, hz - tz) || 1;
                  pushX = (hx - tx) / dl;
                  pushZ = (hz - tz) / dl;
                }
              }
              vfx.spawnImpactEffect('bumper_drone', g.x, g.z, 2.0, 0x22D3EE);
              if (!isRemoteDrone) {
                knockbackEnemyTarget(tgt.ent, tgt.isBot, pushX, pushZ, 23.0, 0.48, 'DRONE RAM!');
                sound.playDroneBump();
              }
            }
          } else {
            g.mesh.position.y = 0.88 + Math.sin(elapsed * 7) * 0.12;
            g.mesh.rotation.y += dt * 1.6;
            g.mesh.rotation.x *= Math.pow(0.05, dt);
          }
        } else if (g.kind === 'decoy') {
          if (g.mesh.userData.r) animRunner(g.mesh.userData.r, elapsed, 1.0);
          g.x += Math.sin(g.mesh.rotation.y) * 5.2 * dt;
          g.z += Math.cos(g.mesh.rotation.y) * 5.2 * dt;
          const maxD = getOctagonEdgeRadius(g.x, g.z, activeR) - 0.8;
          if (Math.hypot(g.x, g.z) > maxD) g.mesh.rotation.y += Math.PI * 0.65;
          g.mesh.position.set(g.x, 0, g.z);
        } else if (g.kind === 'tile_pit') {
          // Animate theme-matched abyss motes rising through the open hole
          if (g.mesh.userData.abyssMotes) {
            g.mesh.userData.abyssMotes.forEach((m) => {
              const cyc = (elapsed * m.spd + m.phase) % 2.8;
              m.mesh.position.y = -3.1 + cyc * 1.1;
              m.mesh.position.x = m.baseX + Math.sin(elapsed * 2.5 + m.phase) * 0.14;
              m.mesh.position.z = m.baseZ + Math.cos(elapsed * 2.2 + m.phase) * 0.14;
              m.mat.opacity = Math.sin((cyc / 2.8) * Math.PI) * 0.9;
            });
          }
          if (g.mesh.userData.abyssRing) {
            g.mesh.userData.abyssRing.rotation.z += dt * 0.9;
          }
          if (g.age >= 0.45) {
            bots.forEach((b) => {
              if (!b.alive || b.falling || (b.y || 0) >= 0.55) return;
              if (Math.hypot(b.x - g.x, b.z - g.z) < g.radius - 0.25) {
                b.lastBumpedByPlayer = elapsed;
                b.lastBumpedByUsername = coopSession.localUsername;
                b.lastBumpedByHumanAt = elapsed;
                b.x += (g.x - b.x) * 0.35;
                b.z += (g.z - b.z) * 0.35;
                b.vx *= 0.35;
                b.vz *= 0.35;
                b.vy = -7.0;
                b.y = -0.2;
                b.falling = true;
                eliminateBot(b, true);
              }
            });
            const pitCanDropLocal = !g.isRemote ? (g.age >= 0.85) : (g.age >= 0.55 && isEnemyContender(g.ownerTeam));
            if (localAlive && pitCanDropLocal && player.y < 0.55 && Math.hypot(player.x - g.x, player.z - g.z) < g.radius - 0.35) {
              if (lh && g.isRemote && g.ownerUsername) { lh.lastBumpedBy = g.ownerUsername; lh.lastBumpedAt = elapsed; }
              player.x += (g.x - player.x) * 0.3;
              player.z += (g.z - player.z) * 0.3;
              player.vx *= 0.3;
              player.vz *= 0.3;
              player.vy = -7.5;
              player.y = -0.2;
              player.falling = true;
              player.fallTimer = 0;
              if (lh) {
                lh.alive = false;
                lh.falling = true;
                lh.survived = elapsed;
                markContenderEliminated(lh);
              }
              gameState = 'FALLING';
              sound.playDeathSound();
              spawnFloatPopup(player.x, player.z, 'PITFALL!', 'ringout');
              updateAliveHUD();
            }
          }
        } else if (g.kind === 'gravity_well') {
          const ud = g.mesh.userData;
          const lifeU = Math.min(1, g.age / g.dur);
          const collapse = lifeU > 0.86 ? (1 - (lifeU - 0.86) / 0.14) : 1.0;
          if (ud.pullMat) ud.pullMat.uniforms.uTime.value = elapsed;
          if (ud.ringA) {
            ud.ringA.rotation.z += dt * (3.2 + lifeU * 4.5);
            ud.ringA.rotation.y += dt * 1.4;
            ud.ringA.scale.setScalar(0.85 + 0.25 * collapse);
          }
          if (ud.ringB) {
            ud.ringB.rotation.z -= dt * (2.6 + lifeU * 4.0);
            ud.ringB.rotation.x += dt * 1.1;
            ud.ringB.scale.setScalar(0.85 + 0.22 * collapse);
          }
          if (ud.core) {
            const pSc = (0.95 + Math.sin(elapsed * 14) * 0.08) * (lifeU > 0.86 ? (0.4 + 1.2 * (1 - collapse)) : 1.0);
            ud.core.scale.setScalar(pSc);
            ud.core.rotation.y += dt * 3.5;
          }
          if (ud.shards) {
            ud.shards.forEach((sh, si) => {
              sh.ang += dt * (2.8 + lifeU * 5.2);
              const cyc = (elapsed * 1.2 + si * 0.25) % 1.0;
              const sr = sh.startR * (1 - cyc * 0.78) * Math.max(0.2, collapse);
              sh.mesh.position.set(Math.cos(sh.ang) * sr, 0.95 + sh.yOff * (1 - cyc * 0.7), Math.sin(sh.ang) * sr);
              sh.mesh.rotation.set(elapsed * 5 + si, elapsed * 4, 0);
              sh.mesh.scale.setScalar(0.65 + (1 - cyc) * 0.55);
            });
          }
          if (lifeU > 0.84 && Math.random() < 0.65) {
            vfx.spawnSparks(g.x, 0.95, g.z, 0xC4B5FD, 2, 2.5, 4.2, { themed: false });
          }
          // Pooled energy tether beams linking every pulled target straight to the vortex core
          if (!ud.tethers) {
            ud.tethers = [];
            for (let ti = 0; ti < 10; ti++) {
              const tMat = new THREE.MeshBasicMaterial({
                color: ti % 2 === 0 ? 0xC084FC : 0x67E8F9,
                transparent: true,
                opacity: 0.82,
                blending: THREE.AdditiveBlending,
                depthWrite: false
              });
              const tm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 1.0), tMat);
              tm.visible = false;
              g.mesh.add(tm);
              ud.tethers.push(tm);
            }
          }
          let tetherIdx = 0;
          ud.tethers.forEach((tm) => { tm.visible = false; });
          const showTether = (tx, tz) => {
            if (tetherIdx >= ud.tethers.length) return;
            const tm = ud.tethers[tetherIdx++];
            const lx = tx - g.x, lz = tz - g.z;
            const len = Math.max(0.2, Math.hypot(lx, 0.23, lz));
            tm.position.set(lx * 0.5, 0.84, lz * 0.5);
            tm.scale.set(1.0 + Math.sin(elapsed * 26 + tetherIdx) * 0.35, 1.0, len);
            tm.lookAt(tx, 0.72, tz);
            tm.visible = true;
          };
          bots.forEach((b) => {
            if (!b.alive || b.falling || !isEnemyContender(b.teamId)) return;
            const dx = g.x - b.x, dz = g.z - b.z;
            const d = Math.hypot(dx, dz);
            if (d < g.radius) {
              if (d > 0.12) {
                const nx = dx / d, nz = dz / d;
                const closeness = 1 - d / g.radius;
                b.wellPullTimer = 0.30;
                // Direct radial displacement so AI steering can never cancel the vortex pull
                const pullSpd = 5.4 + 3.8 * closeness;
                b.x += nx * pullSpd * dt;
                b.z += nz * pullSpd * dt;
                b.vx = Math.max(-13, Math.min(13, b.vx * 0.82 + nx * 9.2 * dt * 10));
                b.vz = Math.max(-13, Math.min(13, b.vz * 0.82 + nz * 9.2 * dt * 10));
                b.grp.position.set(b.x, b.y || 0, b.z);
              } else {
                b.wellPullTimer = 0.30;
              }
              if (d > 0.08) showTether(b.x, b.z);
              if (Math.random() < 0.22) {
                vfx.spawnSparks(b.x, 0.68, b.z, 0xA855F7, 1, 1.6, 2.6, { themed: false });
              }
            }
          });
          if (coopSession && !g.isRemote) {
            let sentPull = false;
            coopSession.humans.forEach((h) => {
              if (h.isLocal || !h.alive || h.falling || !isEnemyContender(h.teamId)) return;
              const dx = g.x - h.x, dz = g.z - h.z;
              const d = Math.hypot(dx, dz);
              if (d < g.radius && d > 0.12) {
                showTether(h.x, h.z);
                if (g.hitCooldown <= 0 && typeof hooks.onBrawlRelaySend === 'function') {
                  hooks.onBrawlRelaySend('brawl_pull', { target: h.username, nx: dx / d, nz: dz / d, force: 7.2 });
                  sentPull = true;
                }
              }
            });
            if (sentPull) g.hitCooldown = 0.15;
          }
        } else if (g.kind === 'pinball_pad') {
          if (g.bounceAnim > 0) g.bounceAnim = Math.max(0, g.bounceAnim - dt * 3.1);
          const ud = g.mesh.userData;
          if (ud.cap && ud.piston) {
            const springOff = Math.sin(g.bounceAnim * Math.PI * 3.0) * g.bounceAnim * 0.55;
            ud.cap.position.y = 0.56 + springOff;
            ud.piston.scale.y = Math.max(0.42, 1.0 + springOff * 1.65);
          }
          if (g.hitCooldown <= 0) {
            bots.forEach((b) => {
              if (!b.alive || b.falling || (b.y || 0) > 0.5) return;
              if (Math.hypot(b.x - g.x, b.z - g.z) < g.radius) {
                g.hitCooldown = 0.35;
                g.bounceAnim = 1.35;
                vfx.spawnImpactEffect('pinball_pad', g.x, g.z, 2.2, 0x4ADE80);
                const dOut = Math.hypot(b.x, b.z) || 1;
                b.vy = 20.5;
                b.y = 0.12;
                knockbackEnemyTarget(b, true, b.x / dOut, b.z / dOut, 19.0, 0.5, 'BOING!');
                sound.playPinballBounce();
              }
            });
            if (localAlive && g.age > (g.isRemote ? 0.15 : 0.55) && player.y < 0.35 && Math.hypot(player.x - g.x, player.z - g.z) < g.radius) {
              g.hitCooldown = 0.35;
              g.bounceAnim = 1.35;
              vfx.spawnImpactEffect('pinball_pad', g.x, g.z, 2.2, 0x4ADE80);
              const padGrade = getWeaponGrade('pinball_pad');
              const padBoost = (1 + (padGrade - 1) * 0.05) * (getCM().padBounceMult || 1.0);
              player.vy = (progressionCtx.worldDropId === 'high_bounce' ? 28.0 : 23.5) * padBoost;
              player.y = 0.12;
              if (brawlSession) {
                brawlSession.padUses = (brawlSession.padUses || 0) + 1;
                brawlSession.lastPadBounceAt = elapsed;
              }
              playerSquash.x = 0.76; playerSquash.y = 1.42; playerSquash.z = 0.76;
              camFollow.fovOffset = 5.2;
              spawnFloatPopup(player.x, player.z, 'BOING!', 'bump');
              sound.playPinballBounce();
            }
          }
        } else if (g.kind === 'ice_streak' || g.kind === 'ice_patch') {
          if (g.mesh.userData.fadeMats && g.age > g.dur - 0.85) {
            const fade = Math.max(0, (g.dur - g.age) / 0.85);
            g.mesh.userData.fadeMats.forEach((m, mi) => {
              m.opacity = fade * (mi === 0 ? 0.86 : mi === 1 ? 0.72 : 0.92);
            });
          }
          bots.forEach((b) => {
            if (!b.alive || b.falling || (b.y || 0) >= 0.45 || !isEnemyContender(b.teamId)) return;
            if (Math.hypot(b.x - g.x, b.z - g.z) < g.radius) {
              b.chillTimer = Math.max(b.chillTimer || 0, 1.45);
              if ((b.chillPopCooldown || 0) <= 0) {
                b.chillPopCooldown = 1.6;
                spawnFloatPopup(b.x, b.z, 'CHILLED!', 'graze');
              }
            }
          });
          if (coopSession && !g.isRemote && g.hitCooldown <= 0) {
            coopSession.humans.forEach((h) => {
              if (h.isLocal || !h.alive || h.falling || (h.y || 0) >= 0.45 || !isEnemyContender(h.teamId)) return;
              if (Math.hypot(h.x - g.x, h.z - g.z) < g.radius && typeof hooks.onBrawlRelaySend === 'function') {
                g.hitCooldown = 0.45;
                hooks.onBrawlRelaySend('brawl_chill', { target: h.username, dur: 1.45 });
              }
            });
          }
        }

        const surfaceBound = g.kind === 'pinball_pad' || g.kind === 'gravity_well' || g.kind === 'ice_patch' || g.kind === 'ice_streak' || g.kind === 'decoy';
        let ringDropped = false;
        if (surfaceBound) {
          const gRing = getRingContainingPoint(g.x, g.z);
          if (!gRing || gRing.state === 'FALLING' || gRing.state === 'GONE' || Math.hypot(g.x, g.z) > getOctagonEdgeRadius(g.x, g.z, activeR) - 0.1) {
            ringDropped = true;
          }
        }
        if (ringDropped || g.age >= g.dur) {
          if (!ringDropped && g.kind === 'gravity_well') {
            if (g.isRemote) vfx.spawnImpactEffect('gravity_well', g.x, g.z, g.radius + 0.6, 0x818CF8);
            else radialBrawlBlast(g.x, g.z, g.radius + 0.6, 25.5, 0x818CF8, 'VORTEX POP!', 'gravity_well');
          } else if (!ringDropped && g.kind === 'tectonic_wall') {
            vfx.spawnImpactEffect('tectonic_wall', g.x, g.z, 3.6, 0xF59E0B, { rotY: g.rotY, dirX: g.dirX, dirZ: g.dirZ, shatter: true });
          }
          brawlGroup.remove(g.mesh);
          vfx.disposeObject(g.mesh);
          brawlSession.gadgets.splice(i, 1);
        }
      }
    }

    function completeBrawlMatchFromHost(overrideWinnerTeamId = null) {
      if (!coopSession || !coopSession.isBrawl) return;
      const mult = getScoreMultiplier();
      const contenders = [];

      coopSession.humans.forEach((h) => {
        const survived = h.alive ? elapsed : (h.eliminatedAt || h.survived || 0);
        const rawScore = (h.score || 0) + Math.round(survived * 10) + (h.alive ? h.shields * 150 : 0);
        contenders.push({
          id: h.username,
          name: h.username,
          isBot: false,
          teamId: h.teamId ?? 0,
          color: '#' + (h.color || 0x38BDF8).toString(16).padStart(6, '0'),
          alive: Boolean(h.alive && !h.falling),
          ko: h.ringOuts || 0,
          stocksLeft: h.alive ? Math.max(1, h.shields) : 0,
          damageDealt: (h.ringOuts || 0) * 100,
          score: Math.round(rawScore * mult),
          elimOrder: h.elimOrder || 0,
          survivedSec: Number(survived.toFixed(1))
        });
      });

      bots.forEach((b, idx) => {
        const survived = b.alive ? elapsed : (b.eliminatedAt || 0);
        contenders.push({
          id: `bot_${idx}`,
          name: b.name,
          isBot: true,
          teamId: b.teamId ?? (100 + idx),
          color: '#' + (b.color || 0xFBBF24).toString(16).padStart(6, '0'),
          alive: Boolean(b.alive && !b.falling),
          ko: Math.round((b.bonusScore || 0) / 50),
          stocksLeft: b.alive ? Math.max(1, b.shields) : 0,
          damageDealt: b.bonusScore || 0,
          score: b.score || 0,
          elimOrder: b.elimOrder || 0,
          survivedSec: Number(survived.toFixed(1))
        });
      });

      // Compute team-level survival for team modes (Duos/Trios/Squads)
      const teamAliveMap = new Map();
      const teamLastElimMap = new Map();
      contenders.forEach((c) => {
        if (c.alive) teamAliveMap.set(c.teamId, true);
        const prev = teamLastElimMap.get(c.teamId) || 0;
        if (c.elimOrder > prev) teamLastElimMap.set(c.teamId, c.elimOrder);
      });

      contenders.sort((a, b) => {
        if ((coopSession.teamSize || 1) > 1) {
          const aTA = Boolean(teamAliveMap.get(a.teamId));
          const bTA = Boolean(teamAliveMap.get(b.teamId));
          if (aTA !== bTA) return aTA ? -1 : 1;
          const aTE = teamLastElimMap.get(a.teamId) || 0;
          const bTE = teamLastElimMap.get(b.teamId) || 0;
          if (!aTA && aTE !== bTE) return bTE - aTE;
        }
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (!a.alive && a.elimOrder !== b.elimOrder) return b.elimOrder - a.elimOrder;
        if (b.ko !== a.ko) return b.ko - a.ko;
        return b.score - a.score;
      });

      const winnerTeamId = overrideWinnerTeamId !== null
        ? overrideWinnerTeamId
        : (contenders[0] ? contenders[0].teamId : null);
      const half = Math.ceil(contenders.length / 2);
      const results = contenders.map((c, i) => ({
        id: c.id,
        name: c.name,
        isBot: c.isBot,
        teamId: c.teamId,
        color: c.color,
        ko: c.ko,
        stocksLeft: c.stocksLeft,
        damageDealt: c.damageDealt,
        score: c.score,
        survivedSec: c.survivedSec,
        placement: i + 1,
        skillPointsEarned: c.teamId === winnerTeamId ? 3 : (i < half ? 2 : 1)
      }));

      if (typeof hooks.onBrawlComplete === 'function') {
        hooks.onBrawlComplete({ winnerTeamId, results });
      }
    }

    function startBrawlMatch({ matchId, mode, botLevel, theme, matchSeed, host, players, localPlayerId, enabledWeapons = null, arenaLevel = 1, tier = 'medium', customBotCount = null, isCustomRoom = false }) {
      cleanupTutorialSession();
      disposeBrawlVisuals();
      const modeSpec = BRAWL_MODE_SPECS[mode] || BRAWL_MODE_SPECS.solos;
      const humanPlayers = Array.isArray(players) && players.length > 0
        ? players
        : [{ username: localPlayerId, teamId: 0, colorIdx: 0, equippedSkills: ['hulk_leap', 'grapple_slingshot'] }];
      const meInfo = humanPlayers.find((p) => String(p.username || '').toLowerCase() === String(localPlayerId || '').toLowerCase()) || humanPlayers[0];
      const localTeamId = typeof meInfo.teamId === 'number' ? meInfo.teamId : 0;

      // Fill remaining team slots evenly with Solo's smart bots (or respect Custom room bot count!)
      const teamCounts = new Array(modeSpec.teamCount).fill(0);
      humanPlayers.forEach((p) => {
        const tid = Math.max(0, Math.min(modeSpec.teamCount - 1, p.teamId ?? 0));
        teamCounts[tid]++;
      });
      const botCount = (typeof customBotCount === 'number' && Number.isFinite(customBotCount))
        ? Math.max(0, Math.min(9, Math.floor(customBotCount)))
        : Math.max(0, modeSpec.totalSlots - humanPlayers.length);
      const botTeams = [];
      for (let b = 0; b < botCount; b++) {
        let chosenTeam = b % modeSpec.teamCount;
        for (let t = 0; t < modeSpec.teamCount; t++) {
          if (teamCounts[t] < modeSpec.teamSize) {
            chosenTeam = t;
            break;
          }
        }
        teamCounts[chosenTeam]++;
        botTeams.push(chosenTeam);
      }

      const maxSlots = (progressionCtx.prestige || 0) >= 1 ? 4 : 3;
      const equippedIds = Array.isArray(meInfo.equippedSkills)
        ? meInfo.equippedSkills.slice(0, maxSlots)
        : ['hulk_leap', 'grapple_slingshot'];

      brawlSession = {
        matchId,
        mode,
        seq: 0,
        weapon: null,
        weaponAmmo: 0,
        weaponRecoil: 0,
        primedSlot: null,
        leapState: null,
        grappleState: null,
        skills: equippedIds.map((sid) => ({
          id: sid,
          state: 'ready',
          timer: 0,
          maxSec: (BRAWL_SKILL_SPECS[sid]?.cdSec) || 10.0
        })),
        pickups: [],
        shots: [],
        gadgets: [],
        nextPickupAt: 4.0,
        enabledWeapons: Array.isArray(enabledWeapons) ? enabledWeapons.slice() : null,
        isCustomRoom: Boolean(isCustomRoom),
        hudEmitAcc: 0,
        anchorTimer: 0,
        reflectTimer: 0,
        reflectStacks: 0,
        absorbedShotIds: new Set(),
        frostTimer: 0,
        frostTrailTick: 0,
        meteorTimer: 0,
        meteorTrailTick: 0,
        meteorDist: 0,
        meteorLastX: 0,
        meteorLastZ: 0,
        cloakTimer: 0,
        grappleX: 0,
        grappleZ: 0,
        skillStats: {},
        weaponStats: {},
        padUses: 0,
        absorbHits: 0,
        edgeClutches: 0,
        bountyKos: 0,
        lastPadBounceAt: -99,
        lastLeapSlamAt: -99,
        lastLeapPeakY: 0,
        secretTriggers: []
      };
      syncLocalCrownVisual();

      const syntheticRoom = {
        id: matchId,
        code: matchId.slice(-6).toUpperCase(),
        host: host || humanPlayers[0].username,
        status: 'playing',
        players: humanPlayers.map((p, idx) => ({
          username: p.username,
          teamId: typeof p.teamId === 'number' ? p.teamId : idx,
          colorIdx: typeof p.colorIdx === 'number' ? p.colorIdx : idx,
          joinedAtMs: Date.now()
        })),
        config: {
          theme: theme || 'slate',
          tier: tier || 'medium',
          arenaLevel: arenaLevel || 1,
          visibility: 'public',
          maxPlayers: Math.max(humanPlayers.length, 4),
          botsEnabled: botCount > 0,
          botCount,
          botLevel: botLevel || 'medium'
        }
      };

      startCoopMatch({
        room: syntheticRoom,
        matchSeed: matchSeed || 1337,
        localUsername: localPlayerId,
        brawlMeta: {
          mode,
          teamSize: modeSpec.teamSize,
          localTeamId,
          botTeams
        }
      });
      povYaw = Math.atan2(-player.x, -player.z);
      povPitch = -0.14;
      camFollow.y = 0; camFollow.recoilY = 0; camFollow.recoilVel = 0; camFollow.fovOffset = 0;
      playerSquash.x = 1; playerSquash.y = 1; playerSquash.z = 1;
      syncPovUI();
      resizeCamera();
      emitBrawlLoadoutHud();
      emitBrawlSpectateHud();
    }

    function applyBrawlRelay(from, kind, payload) {
      if (!coopSession || !coopSession.isBrawl || !payload) return;
      if (kind === 'coop_input') {
        applyCoopInput(from, payload);
      } else if (kind === 'coop_smash') {
        applyCoopSmash({ ...payload, attacker: from });
      } else if (kind === 'brawl_shot' && brawlSession) {
        const validKinds = payload.kind === 'rocket_launcher' || payload.kind === 'knockback_pistol' || payload.kind === 'lasso_swap' || payload.kind === 'reflect_bolt';
        if (!validKinds) return;
        const sx = Number(payload.x), sz = Number(payload.z);
        const sy = typeof payload.y === 'number' && Number.isFinite(payload.y) ? payload.y : 0.72;
        const svx = Number(payload.vx), svz = Number(payload.vz);
        if (!Number.isFinite(sx) || !Number.isFinite(sz) || !Number.isFinite(svx) || !Number.isFinite(svz)) return;
        const col = typeof payload.color === 'number'
          ? payload.color
          : payload.kind === 'rocket_launcher' ? 0xFF5D3D : payload.kind === 'lasso_swap' ? 0xF472B6 : payload.kind === 'reflect_bolt' ? 0xA78BFA : 0xFACC15;
        let mesh;
        if (payload.kind === 'reflect_bolt') {
          mesh = new THREE.Group();
          const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xF5F3FF }));
          core.scale.set(0.75, 0.75, 2.35);
          const jacket = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), new THREE.MeshBasicMaterial({ color: 0xA78BFA, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false }));
          jacket.scale.set(0.95, 0.95, 2.55);
          mesh.add(core, jacket);
        } else {
          mesh = buildBrawlProjectileModel(THREE, payload.kind, col);
        }
        mesh.position.set(sx, sy, sz);
        mesh.rotation.y = Math.atan2(svx, svz);
        brawlGroup.add(mesh);
        brawlSession.shots.push({
          shotId: typeof payload.shotId === 'string' ? payload.shotId : null,
          isLocal: false,
          ownerUsername: from,
          ownerTeam: typeof payload.teamId === 'number' ? payload.teamId : -1,
          kind: payload.kind,
          x: sx,
          z: sz,
          originX: sx,
          originZ: sz,
          vx: svx,
          vz: svz,
          rad: typeof payload.rad === 'number' ? payload.rad : (payload.kind === 'rocket_launcher' ? 0.46 : 0.30),
          age: 0,
          trailAcc: 0,
          maxAge: typeof payload.maxAge === 'number' ? Math.min(2.5, payload.maxAge) : 1.6,
          color: col,
          mesh
        });
      } else if (kind === 'brawl_push' && payload.target === coopSession.localUsername) {
        const lh = getLocalHuman();
        if (!lh || !lh.alive || lh.falling) return;
        const senderH = coopSession.humans.find((h) => h.username === from);
        if ((senderH && isAlliedPair(senderH.teamId, lh.teamId)) || (typeof payload.teamId === 'number' && isAlliedPair(payload.teamId, lh.teamId))) return;
        const isAbsorbableWeapon = payload.sourceKind === 'knockback_pistol' || payload.sourceKind === 'rocket_launcher';
        if (isAbsorbableWeapon && brawlSession) {
          if (payload.shotId && brawlSession.absorbedShotIds && brawlSession.absorbedShotIds.has(payload.shotId)) {
            return;
          }
          if (brawlSession.reflectTimer > 0) {
            recordAbsorbedBrawlShot(player.x, player.z, payload.shotId || null);
            return;
          }
        }
        if (brawlSession && brawlSession.anchorTimer > 0) return;
        lh.lastBumpedBy = payload.attacker || from;
        lh.lastBumpedAt = elapsed;
        player.dashTimer = 0;
        player.vx = (payload.nx || 0) * (payload.power || 22);
        player.vz = (payload.nz || 0) * (payload.power || 22);
        player.stunTimer = Math.max(player.stunTimer, payload.stunDur || 0.45);
        sound.playBump(true);
        spawnParticles(player.x, 0.65, player.z, 0x38BDF8, 12);
        if (payload.popText) spawnFloatPopup(player.x, player.z, payload.popText, 'bump');
        sendLocalCoopStateNow(true);
      } else if (kind === 'brawl_swap' && payload.target === coopSession.localUsername) {
        const lh = getLocalHuman();
        if (!lh || !lh.alive || lh.falling) return;
        const ox = player.x, oz = player.z;
        player.x = payload.x;
        player.z = payload.z;
        playerGroup.position.set(player.x, Math.max(0, player.y), player.z);
        vfx.spawnImpactEffect('lasso_swap', ox, oz, 2.2, 0xF472B6, { x2: player.x, z2: player.z });
        spawnFloatPopup(player.x, player.z, 'SWAPPED!', 'bump');
        sendLocalCoopStateNow(true);
      } else if (kind === 'brawl_chill' && payload.target === coopSession.localUsername) {
        const lh = getLocalHuman();
        if (!lh || !lh.alive || lh.falling) return;
        player.chillTimer = Math.max(player.chillTimer || 0, Math.min(2.5, Number(payload.dur) || 1.45));
        spawnFloatPopup(player.x, player.z, 'CHILLED!', 'graze');
      } else if (kind === 'brawl_drone' && brawlSession) {
        const dx = Number(payload.x), dz = Number(payload.z);
        if (!Number.isFinite(dx) || !Number.isFinite(dz)) return;
        const dur = Math.min(8.0, Math.max(1.0, Number(payload.dur) || 6.0));
        const oTeam = typeof payload.ownerTeam === 'number' ? payload.ownerTeam : -1;
        spawnBrawlGadget('bumper_drone', dx, dz, dur, 0.72, 0x22D3EE, oTeam);
        const lastG = brawlSession.gadgets[brawlSession.gadgets.length - 1];
        if (lastG) {
          lastG.isRemote = true;
          lastG.ownerUsername = from;
        }
      } else if (kind === 'brawl_pull' && payload.target === coopSession.localUsername) {
        const lh = getLocalHuman();
        if (!lh || !lh.alive || lh.falling) return;
        if (brawlSession && brawlSession.anchorTimer > 0) return;
        if (player.dashTimer > 0) return;
        const f = Math.min(8.5, Number(payload.force) || 5.8);
        const nx = Number(payload.nx) || 0, nz = Number(payload.nz) || 0;
        player.x += nx * 0.45;
        player.z += nz * 0.45;
        player.vx += nx * f;
        player.vz += nz * f;
        playerGroup.position.set(player.x, Math.max(0, player.y), player.z);
      } else if (kind === 'brawl_gadget' && brawlSession) {
        const gk = payload.kind;
        if (gk !== 'tile_pit' && gk !== 'gravity_well' && gk !== 'pinball_pad' && gk !== 'ice_streak') return;
        const gx = Number(payload.x), gz = Number(payload.z);
        if (!Number.isFinite(gx) || !Number.isFinite(gz)) return;
        const gDur = Math.min(12.0, Math.max(1.0, Number(payload.dur) || 4.0));
        const gRad = Math.min(8.0, Math.max(0.5, Number(payload.radius) || 1.5));
        const gCol = gk === 'tile_pit' ? 0x05050A : gk === 'gravity_well' ? 0x818CF8 : gk === 'pinball_pad' ? 0x4ADE80 : 0x7DD3FC;
        const gTeam = typeof payload.ownerTeam === 'number' ? payload.ownerTeam : -1;
        spawnBrawlGadget(gk, gx, gz, gDur, gRad, gCol, gTeam);
        const lg = brawlSession.gadgets[brawlSession.gadgets.length - 1];
        if (lg) {
          lg.isRemote = true;
          lg.netId = payload.netId || null;
          lg.ownerUsername = from;
          if (typeof payload.yaw === 'number' && lg.mesh) lg.mesh.rotation.y = payload.yaw;
        }
        if (gk === 'tile_pit') {
          spawnShockwave(gx, gz, 0xA855F7, 2.6);
          vfx.spawnDebris(gx, 0.25, gz, 0xA855F7, 10, 5.2, 4.8);
        }
      } else if (kind === 'brawl_skill_fx' && brawlSession) {
        const sid = payload.skillId;
        const stg = payload.stage;
        const sx = Number(payload.x) || 0, sz = Number(payload.z) || 0;
        if (sid === 'tectonic_wall') {
          if (stg === 1) {
            const rotY = Number(payload.rotY) || 0;
            const wMesh = createTectonicWallVisual(THREE);
            wMesh.position.set(sx, -3.2, sz);
            wMesh.rotation.y = rotY;
            brawlGroup.add(wMesh);
            vfx.spawnImpactEffect('tectonic_wall', sx, sz, 3.6, 0xF59E0B, { rotY, dirX: Number(payload.dirX) || 0, dirZ: Number(payload.dirZ) || 1, shatter: false });
            brawlSession.gadgets.push({
              id: ++brawlSession.seq,
              netId: payload.netId || null,
              isRemote: true,
              ownerUsername: from,
              kind: 'tectonic_wall',
              x: sx, z: sz,
              dur: Math.min(6.0, Number(payload.dur) || 3.5),
              age: 0, riseAge: 0, rotY,
              dirX: Number(payload.dirX) || 0, dirZ: Number(payload.dirZ) || 1,
              halfW: 2.85, halfD: 0.85, radius: 2.95, flashTimer: 0,
              ownerTeam: typeof payload.ownerTeam === 'number' ? payload.ownerTeam : -1,
              hitCooldown: 0, mesh: wMesh
            });
            sound.playWallRaise();
          } else if (stg === 2) {
            for (let i = brawlSession.gadgets.length - 1; i >= 0; i--) {
              const g = brawlSession.gadgets[i];
              if (g.kind === 'tectonic_wall' && ((payload.netId && g.netId === payload.netId) || (!payload.netId && g.isRemote && g.ownerUsername === from))) {
                vfx.spawnImpactEffect('tectonic_wall', g.x, g.z, 3.6, 0xF59E0B, { rotY: g.rotY, dirX: g.dirX, dirZ: g.dirZ, shatter: true });
                brawlGroup.remove(g.mesh); vfx.disposeObject(g.mesh); brawlSession.gadgets.splice(i, 1);
              }
            }
          }
        } else if (sid === 'phantom_decoy') {
          if (stg === 1) {
            spawnBrawlGadget('decoy', sx, sz, Math.min(8.0, Number(payload.dur) || 5.2), 0.9, 0x4ADE80, typeof payload.ownerTeam === 'number' ? payload.ownerTeam : -1);
            const ld = brawlSession.gadgets[brawlSession.gadgets.length - 1];
            if (ld) { ld.isRemote = true; ld.netId = payload.netId || null; ld.ownerUsername = from; if (ld.mesh && typeof payload.rotY === 'number') ld.mesh.rotation.y = payload.rotY; }
            vfx.spawnDustPlume(sx, sz, 2.1, 0x4ADE80, false);
          } else if (stg === 2) {
            for (let i = brawlSession.gadgets.length - 1; i >= 0; i--) {
              const g = brawlSession.gadgets[i];
              if (g.kind === 'decoy' && ((payload.netId && g.netId === payload.netId) || (!payload.netId && g.isRemote && g.ownerUsername === from))) {
                vfx.spawnImpactEffect('phantom_decoy', g.x, g.z, 4.2, 0x4ADE80);
                sound.playPhantomDecoy();
                brawlGroup.remove(g.mesh); brawlSession.gadgets.splice(i, 1);
              }
            }
          }
        } else if (sid === 'chrono_blink') {
          if (!brawlSession.remoteAnchors) brawlSession.remoteAnchors = [];
          if (stg === 1) {
            const cm = createChronoAnchorVisual(THREE);
            cm.position.set(sx, 0, sz);
            brawlGroup.add(cm);
            brawlSession.remoteAnchors.push({ netId: payload.netId || null, owner: from, x: sx, z: sz, timer: Math.min(6.0, Number(payload.dur) || 3.2), mesh: cm });
          } else if (stg === 2) {
            for (let ai = brawlSession.remoteAnchors.length - 1; ai >= 0; ai--) {
              const ca = brawlSession.remoteAnchors[ai];
              if ((payload.netId && ca.netId === payload.netId) || ca.owner === from) {
                if (ca.mesh) { brawlGroup.remove(ca.mesh); vfx.disposeObject(ca.mesh); }
                brawlSession.remoteAnchors.splice(ai, 1);
              }
            }
            vfx.spawnImpactEffect('chrono_blink', sx, sz, 3.4, 0x38BDF8, { fromX: Number(payload.fromX) || sx, fromZ: Number(payload.fromZ) || sz, yaw: Number(payload.yaw) || 0 });
            sound.playChronoBlink();
          }
        } else if (sid === 'shockwave_whip') {
          const sH = coopSession.humans.find((h) => h.username === from);
          if (sH) sH.whipArmTimer = 0.28;
          vfx.spawnImpactEffect('shockwave_whip', sx, sz, Number(payload.range) || 6.8, 0xFB7185, { dirX: Number(payload.dirX) || 0, dirZ: Number(payload.dirZ) || 1, originY: Math.max(0, Number(payload.originY) || 0) });
          sound.playWhipSlash();
        } else if (sid === 'vortex_swap') {
          if (!brawlSession.remoteOrbs) brawlSession.remoteOrbs = [];
          if (stg === 1) {
            const vm = createVortexOrbVisual(THREE);
            const by = Number(payload.y) || 1.45;
            vm.position.set(sx, by, sz);
            brawlGroup.add(vm);
            brawlSession.remoteOrbs.push({ netId: payload.netId || null, owner: from, x: sx, z: sz, baseY: by, vx: Number(payload.vx) || 0, vz: Number(payload.vz) || 0, timer: Math.min(6.0, Number(payload.dur) || 3.2), mesh: vm });
          } else if (stg === 2) {
            for (let oi = brawlSession.remoteOrbs.length - 1; oi >= 0; oi--) {
              const vo = brawlSession.remoteOrbs[oi];
              if ((payload.netId && vo.netId === payload.netId) || vo.owner === from) {
                if (vo.mesh) { brawlGroup.remove(vo.mesh); vfx.disposeObject(vo.mesh); }
                brawlSession.remoteOrbs.splice(oi, 1);
              }
            }
            vfx.spawnImpactEffect('vortex_swap', sx, sz, 5.2, 0xA855F7, { p1x: payload.p1x, p1y: payload.p1y, p1z: payload.p1z, p2x: payload.p2x, p2y: payload.p2y, p2z: payload.p2z, originY: Number(payload.originY) || 0 });
            sound.playGravityWell();
          }
        } else if (sid === 'hulk_leap' && stg === 2) {
          const r = Number(payload.radius) || 4.8;
          vfx.spawnShockwave(sx, sz, 0xEF4444, r * 1.15, { heavy: true });
          vfx.spawnGroundCrack(sx, sz, r, 0xEF4444, { clampRadius: getOctagonEdgeRadius(sx, sz, getActiveArenaRadius()) - 0.35 });
          vfx.spawnDustPlume(sx, sz, r, 0xEF4444, true);
          vfx.spawnDebris(sx, 0.35, sz, 0xEF4444, 14, 7.2, 6.4);
          sound.playHulkSlam();
        } else if (sid === 'anchor_slam' && stg === 2) {
          vfx.spawnImpactEffect('anchor_slam', sx, sz, Number(payload.radius) || 4.2, 0xF97316, { dropStartY: Number(payload.dropStartY) || 4.0, heightMult: Number(payload.heightMult) || 1.0 });
          sound.playAnchorDrop();
        } else if (sid === 'grapple_slingshot' && stg === 2) {
          vfx.spawnImpactEffect('grapple_slingshot', sx, sz, Number(payload.radius) || 3.8, 0x22D3EE, { dirX: Number(payload.dirX) || 0, dirZ: Number(payload.dirZ) || 1 });
        } else if (sid === 'meteor_surf' && stg === 2) {
          vfx.spawnImpactEffect('meteor_surf', sx, sz, Number(payload.radius) || 4.6, 0xF97316, { dirX: Number(payload.dirX) || 0, dirZ: Number(payload.dirZ) || 1 });
          spawnZone(sx, sz, 2.5, 3.6, 'ember', typeof payload.ownerTeam === 'number' && !isEnemyContender(payload.ownerTeam));
          sound.playMeteorCrash();
        } else if (sid === 'kinetic_reflector' && stg === 2) {
          vfx.spawnImpactEffect('kinetic_reflector', sx, sz, Number(payload.radius) || 4.2, 0xA78BFA);
          sound.playAbsorbDischarge();
        } else if (sid === 'overclock_surge' && stg === 2) {
          vfx.spawnImpactEffect('overclock_surge', sx, sz, Number(payload.radius) || 4.0, 0x22C55E, { exhaust: true, yaw: Number(payload.yaw) || 0, originY: Math.max(0, Number(payload.originY) || 0) });
          sound.playOverclockSurge();
        }
      } else if (kind === 'brawl_pickup_take' && brawlSession) {
        const tid = payload.id;
        for (let i = brawlSession.pickups.length - 1; i >= 0; i--) {
          const pk = brawlSession.pickups[i];
          if (pk.id === tid) {
            spawnParticles(pk.x, 0.65, pk.z, pk.color || 0xFACC15, 8);
            brawlGroup.remove(pk.grp); vfx.disposeObject(pk.grp); brawlSession.pickups.splice(i, 1);
            break;
          }
        }
      } else if (kind === 'brawl_world_sync' && brawlSession && coopSession.role === 'guest') {
        if (typeof payload.t === 'number' && Math.abs(payload.t - elapsed) > 0.18 && introTimer <= 0) {
          elapsed = Math.max(0, elapsed + (payload.t - elapsed) * 0.35);
        }
        if (Array.isArray(payload.bots)) {
          payload.bots.forEach((sb) => {
            const b = bots[sb.i];
            if (!b) return;
            b.x += (sb.x - b.x) * 0.45;
            b.y = (b.y || 0) + ((sb.y || 0) - (b.y || 0)) * 0.5;
            b.z += (sb.z - b.z) * 0.45;
            b.shields = sb.sh;
            b.alive = Boolean(sb.al);
            b.falling = Boolean(sb.fa);
            if (b.grp) { b.grp.visible = b.alive || b.falling; b.grp.position.set(b.x, b.y, b.z); }
            if (b.mesh && typeof sb.ry === 'number') b.mesh.rotation.y = sb.ry;
          });
        }
        if (Array.isArray(payload.pickups)) {
          const hostIds = new Set(payload.pickups.map((p) => p.id));
          for (let i = brawlSession.pickups.length - 1; i >= 0; i--) {
            const pk = brawlSession.pickups[i];
            if (!hostIds.has(pk.id)) {
              brawlGroup.remove(pk.grp); vfx.disposeObject(pk.grp); brawlSession.pickups.splice(i, 1);
            }
          }
          const curIds = new Set(brawlSession.pickups.map((p) => p.id));
          const arNow = getActiveArenaRadius();
          payload.pickups.forEach((hp) => {
            if (!curIds.has(hp.id)) {
              spawnFloorWeaponPickup(arNow, hp.w, { x: hp.x, z: hp.z });
              const added = brawlSession.pickups[brawlSession.pickups.length - 1];
              if (added) { added.id = hp.id; added.ammo = hp.a; }
            }
          });
        }
      }
    }

    function syncBrawlPlayers(host, players) {
      if (!coopSession || !coopSession.isBrawl) return;
      if (host) {
        coopSession.room.host = host;
        coopSession.role = host === coopSession.localUsername ? 'host' : 'guest';
      }
      if (Array.isArray(players)) {
        syncCoopPlayers(players);
      }
    }

    function exitBrawlMatch() {
      restoreSpectateMesh();
      brawlSession = null;
      disposeBrawlVisuals();
      clearEquippedWeaponVisual();
      if (coopSession) {
        exitCoopMatch();
      }
      syncLocalCrownVisual();
    }

    if (window.location.hostname === 'localhost' && window.location.search.includes('devtest=1')) {
      const bar = document.createElement('div');
      bar.id = 'dodge-devtest-bar';
      bar.style.cssText = 'position:fixed;top:52px;left:10px;z-index:99999;display:flex;flex-wrap:wrap;gap:4px;max-width:340px;background:rgba(15,23,42,0.85);padding:5px;border:1px solid #38bdf8;font:600 10px monospace;';
      const addBtn = (label, fn) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.style.cssText = 'background:#1e293b;color:#f8fafc;border:1px solid #64748b;padding:3px 6px;cursor:pointer;';
        b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
        bar.appendChild(b);
      };
      const fireW = (id, ammo = 3) => {
        if (!brawlSession) return;
        brawlSession.weapon = id;
        brawlSession.weaponAmmo = ammo;
        syncEquippedWeaponVisual();
        emitBrawlLoadoutHud();
        fireBrawlWeapon(false);
      };
      addBtn('T:FOREST', () => applyTheme('forest'));
      addBtn('T:SUNSET', () => applyTheme('sunset'));
      addBtn('T:CITY', () => applyTheme('city'));
      addBtn('T:OFFICE', () => applyTheme('office'));
      addBtn('T:SLATE', () => applyTheme('slate'));
      addBtn('FIRE:PIT', () => fireW('tile_breaker', 4));
      addBtn('FIRE:DRONE', () => fireW('bumper_drone', 3));
      addBtn('FIRE:PAD', () => fireW('pinball_pad', 3));
      addBtn('FIRE:WELL', () => fireW('gravity_well', 3));
      addBtn('FIRE:SKATES', () => fireW('frost_skates', 3));
      addBtn('FIRE:ROCKET', () => fireW('rocket_launcher', 4));
      addBtn('FIRE:PISTOL', () => fireW('knockback_pistol', 6));
      addBtn('FIRE:LASSO', () => fireW('lasso_swap', 4));
      addBtn('SPAWN:PICKUPS', () => {
        if (!brawlSession) return;
        const rNow = getActiveArenaRadius();
        const specs = [
          ['rocket_launcher', 2.4, 0],
          ['knockback_pistol', -2.4, 0],
          ['bumper_drone', 0, 2.4],
          ['pinball_pad', 0, -2.4]
        ];
        specs.forEach(([wid, dx, dz]) => {
          spawnFloorWeaponPickup(rNow, wid, { x: player.x + dx, z: player.z + dz });
        });
      });
      addBtn('SPAWN:OUTER', () => {
        if (!brawlSession) return;
        const r = ringObjs[3] && ringObjs[3].state === 'SOLID' ? ringObjs[3] : ringObjs[2];
        if (!r) return;
        const midR = (r.inner + r.outer) * 0.5;
        spawnFloorWeaponPickup(getActiveArenaRadius(), 'rocket_launcher', { x: midR, z: 0 });
        spawnFloorWeaponPickup(getActiveArenaRadius(), 'knockback_pistol', { x: -midR, z: 0 });
      });
      addBtn('DROP:RING', () => {
        const r = (ringObjs[3] && ringObjs[3].state !== 'FALLING' && ringObjs[3].state !== 'GONE') ? ringObjs[3] : ringObjs[2];
        if (r && r.state !== 'FALLING' && r.state !== 'GONE') {
          r.state = 'FALLING';
          sound.playRingDrop();
        }
      });
      addBtn('SKILL:1', () => triggerBrawlSkillSlot(0));
      addBtn('SKILL:2', () => triggerBrawlSkillSlot(1));
      addBtn('SKILL:3', () => triggerBrawlSkillSlot(2));
      const spawnEnemyShot = (kind) => {
        if (!brawlSession || !coopSession) return;
        const activeRNow = getActiveArenaRadius();
        const dirToCenter = Math.hypot(player.x, player.z) > 0.5
          ? { x: -player.x / Math.hypot(player.x, player.z), z: -player.z / Math.hypot(player.x, player.z) }
          : { x: 0, z: -1 };
        let sx = player.x + dirToCenter.x * 6.5;
        let sz = player.z + dirToCenter.z * 6.5;
        const maxR = Math.max(2.0, getOctagonEdgeRadius(sx, sz, activeRNow) - 0.8);
        const sd = Math.hypot(sx, sz);
        if (sd > maxR && sd > 0.01) {
          sx = (sx / sd) * maxR;
          sz = (sz / sd) * maxR;
        }
        const dx = player.x - sx, dz = player.z - sz;
        const dl = Math.hypot(dx, dz) || 1;
        const spd = 12.0;
        const col = kind === 'rocket_launcher' ? 0xFF5D3D : kind === 'lasso_swap' ? 0xF472B6 : 0xFACC15;
        const rad = kind === 'rocket_launcher' ? 0.46 : 0.30;
        const shotId = `dev_enemy:${++brawlSession.seq}`;
        const mesh = buildBrawlProjectileModel(THREE, kind, col);
        mesh.position.set(sx, 0.72, sz);
        mesh.rotation.y = Math.atan2(dx / dl, dz / dl);
        brawlGroup.add(mesh);
        brawlSession.shots.push({
          shotId,
          isLocal: false,
          devSim: true,
          ownerUsername: 'test_enemy',
          ownerTeam: 99,
          kind,
          x: sx,
          z: sz,
          originX: sx,
          originZ: sz,
          vx: (dx / dl) * spd,
          vz: (dz / dl) * spd,
          rad,
          age: 0,
          trailAcc: 0,
          maxAge: 2.2,
          color: col,
          mesh
        });
      };
      addBtn('ENEMY:PISTOL', () => spawnEnemyShot('knockback_pistol'));
      addBtn('ENEMY:ROCKET', () => spawnEnemyShot('rocket_launcher'));
      addBtn('ENEMY:LASSO', () => spawnEnemyShot('lasso_swap'));
      addBtn('SPAWN:BOSSPROJ', () => {
        const baseAng = Math.atan2(player.z, player.x);
        [-0.16, 0, 0.16].forEach((da) => {
          const a = baseAng + da;
          const dist = Math.max(2.0, Math.min(6.2, Math.hypot(player.x, player.z) + 5.8));
          const sx = player.x - Math.cos(a) * Math.min(dist, 5.5);
          const sz = player.z - Math.sin(a) * Math.min(dist, 5.5);
          const dirX = Math.cos(a);
          const dirZ = Math.sin(a);
          const spd = 7.2;
          const m = currentThemeKey === 'slate' ? makeSlateArrowMesh(false) : makeBurstMesh();
          if (currentThemeKey === 'slate' || currentThemeKey === 'sunset') m.rotation.y = Math.atan2(dirX, dirZ);
          m.position.set(sx, 0.6, sz);
          hazardGroup.add(m);
          projectiles.push({
            id: nextHazardId++,
            x: sx, z: sz,
            vx: dirX * spd, vz: dirZ * spd,
            hitR: 0.44,
            kind: currentThemeKey === 'slate' ? 'arrow' : 'orb',
            isDown: false,
            mesh: m,
            spin: currentThemeKey !== 'slate' && currentThemeKey !== 'sunset',
            grazed: false, hitPlayer: false, nearMiss: false
          });
        });
      });
      document.body.appendChild(bar);
      window.__dodgeTest = {
        equipWeapon(id, ammo = 3) {
          if (!brawlSession) return false;
          brawlSession.weapon = id;
          brawlSession.weaponAmmo = ammo;
          syncEquippedWeaponVisual();
          emitBrawlLoadoutHud();
          return true;
        },
        triggerWeapon() {
          if (!brawlSession) return false;
          fireBrawlWeapon(false);
          return true;
        },
        setTheme(key) {
          applyTheme(key);
          return currentThemeKey;
        },
        setCrown(variant) {
          progressionCtx.equippedCrown = variant || null;
          syncLocalCrownVisual();
          return Boolean(localCrownMesh && localCrownMesh.visible);
        }
      };
    }

    return {
      applyServerInit,
      setProgressionContext,
      getCurrentTier: () => currentGameLevel,
      getCurrentTheme: () => currentThemeKey,
      getDailyDay: () => DAILY_NUM,
      getDailyTheme: () => DAILY_THEME_KEY,
      setPovMode,
      cyclePovMode,
      getPovMode: () => povMode,
      cycleBrawlSpectate,
      finishBrawlSpectateEarly,
      triggerBrawlSkillSlot,
      triggerDash,
      triggerJump,
      fireBrawlWeapon: () => fireBrawlWeapon(false),
      startBrawlMatch,
      applyBrawlRelay,
      syncBrawlPlayers,
      exitBrawlMatch,
      startCoopMatch,
      applyCoopInput,
      applyCoopSmash,
      applyCoopSnapshot,
      applyCoopMatchEnd,
      syncCoopPlayers,
      exitCoopMatch
    };
}
