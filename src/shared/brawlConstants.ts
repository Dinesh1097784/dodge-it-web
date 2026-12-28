import type {
  BrawlQueueMode,
  BrawlSkillDef,
  BrawlSkillId,
  BrawlWeaponDef,
  BrawlWeaponId,
  SkillLoadoutState,
  ThemeKey,
} from './types.js';

// ============================================================================
// Core 2:30 (150s) Brawl Arena Parameters
// ============================================================================

export const BRAWL_DURATION = 150.0; // 2:30 match timer
export const BRAWL_SUDDEN_DEATH_AT = 120.0; // Last 30s = 1 life remaining, faster hazards
export const BRAWL_START_STOCK = 3; // Lives per player before Sudden Death
export const BRAWL_RESPAWN_DELAY = 2.0; // Seconds before respawning with invuln
export const BRAWL_RESPAWN_INVULN = 1.6;
export const BRAWL_TICK_HZ = 25;
export const BRAWL_TICK_DT = 1 / BRAWL_TICK_HZ;

export const BRAWL_BASE_OUTER_R = 17.8;
// Matches engine.js RING_SPECS [4.4, 7.4, 10.4, 13.4] scaled by (17.8 / 13.4)
export const BRAWL_RING_RADII = [5.84, 9.83, 13.81, 17.8] as const;

export const BRAWL_RING_SCHEDULE = [
  { id: 3, warnAt: 37, dropAt: 45, remainingRadius: 13.81, label: 'OUTER RING' },
  { id: 2, warnAt: 77, dropAt: 85, remainingRadius: 9.83, label: 'MID RING' },
  { id: 1, warnAt: 112, dropAt: 120, remainingRadius: 5.84, label: 'SUDDEN DEATH RING' },
] as const;

// Movement, Q-Dash, and Space-Jump
export const BRAWL_PLAYER_RADIUS = 0.48;
export const BRAWL_BASE_SPEED = 10.2;
export const BRAWL_DASH_CD = 1.45;
export const BRAWL_DASH_DURATION = 0.22;
export const BRAWL_DASH_SPEED = 24.0;
export const BRAWL_JUMP_VELOCITY = 9.4;
export const BRAWL_GRAVITY = 24.0;
export const BRAWL_COYOTE_TIME = 0.1; // 100ms coyote grace after stepping off edge
export const BRAWL_JUMP_CLEAR_Y = 0.65; // Clears beams, bullet streams, slams & fire rings

// Boss Chaos Event (around 65s for 10s)
export const BRAWL_BOSS_EVENT_AT = 65.0;
export const BRAWL_BOSS_EVENT_DURATION = 10.0;
export const BRAWL_SLATE_BUFF_DURATION = 6.0; // Requested 6s Slate Snoo Mega Graze Core buff
export const BRAWL_SLATE_SPEED_MULT = 1.3; // +30% speed
export const BRAWL_SLATE_KNOCKBACK_MULT = 1.5; // +50% knockback

// Matchmaking & Pre-match Map Vote
export const BRAWL_QUEUE_BACKFILL_SEC = 10;
export const BRAWL_MAP_VOTE_SEC = 8;
export const BRAWL_INTRO_SEC = 2.0;
export const BRAWL_MAX_PARTY_SIZE = 4;

export interface QueueModeConfig {
  mode: BrawlQueueMode;
  label: string;
  teamCount: number;
  teamSize: number;
  totalSlots: number;
  maxPartySize: number;
  description: string;
}

export const BRAWL_QUEUE_MODES: Record<Exclude<BrawlQueueMode, 'custom'>, QueueModeConfig> = {
  solos: {
    mode: 'solos',
    label: 'SOLOS',
    teamCount: 8,
    teamSize: 1,
    totalSlots: 8,
    maxPartySize: 1,
    description: '8-player free-for-all chaos',
  },
  duos: {
    mode: 'duos',
    label: 'DUOS',
    teamCount: 4,
    teamSize: 2,
    totalSlots: 8,
    maxPartySize: 2,
    description: '4 teams of 2 players',
  },
  trios: {
    mode: 'trios',
    label: 'TRIOS',
    teamCount: 2,
    teamSize: 3,
    totalSlots: 6,
    maxPartySize: 3,
    description: '2 teams of 3 players',
  },
  squads: {
    mode: 'squads',
    label: 'SQUADS',
    teamCount: 2,
    teamSize: 4,
    totalSlots: 8,
    maxPartySize: 4,
    description: '2 teams of 4 players',
  },
};

export const BRAWL_TEAM_COLORS = [
  '#22d3ee', // Cyan
  '#fb7185', // Coral
  '#facc15', // Gold
  '#4ade80', // Emerald
  '#a78bfa', // Violet
  '#fb923c', // Orange
  '#38bdf8', // Sky
  '#f472b6', // Pink
] as const;

export const BRAWL_BOT_NAMES = [
  'KESTREL',
  'VORTEX',
  'BLITZ',
  'CINDER',
  'NOVA',
  'ORBIT',
  'PISTON',
  'QUARRY',
  'RIPTIDE',
  'STRIDER',
  'TEMPEST',
  'VECTOR',
] as const;

// ============================================================================
// 8 Standalone Smash-Karts Floor Weapons
// ============================================================================

export const BRAWL_WEAPON_SPAWN_INTERVAL = 7.5;
export const BRAWL_MAX_FLOOR_WEAPONS = 4;

export const BRAWL_WEAPONS: Record<BrawlWeaponId, BrawlWeaponDef> = {
  rocket_launcher: {
    id: 'rocket_launcher',
    name: 'Rocket Launcher',
    shortName: 'ROCKET',
    ammo: 1,
    durationSec: 0,
    color: '#ff5d3d',
    icon: '🚀',
    description: 'Fires a heavy explosive rocket that blasts enemies outward.',
  },
  knockback_pistol: {
    id: 'knockback_pistol',
    name: 'Knockback Pistol',
    shortName: 'PISTOL',
    ammo: 4,
    durationSec: 0,
    color: '#facc15',
    icon: '🔫',
    description: '4 rapid-fire kinetic shots with crisp knockback punch.',
  },
  tile_breaker: {
    id: 'tile_breaker',
    name: 'Tile Breaker',
    shortName: 'BREAKER',
    ammo: 1,
    durationSec: 4.0,
    color: '#a855f7',
    icon: '🕳️',
    description: 'Drops a temporary pit beneath you/target for 4 seconds.',
  },
  bumper_drone: {
    id: 'bumper_drone',
    name: 'Bumper Drone',
    shortName: 'DRONE',
    ammo: 1,
    durationSec: 6.0,
    color: '#22d3ee',
    icon: '🛸',
    description: 'Deploys an auto-ramming voxel drone that chases rivals for 6s.',
  },
  lasso_swap: {
    id: 'lasso_swap',
    name: 'Lasso Swap',
    shortName: 'SWAP',
    ammo: 1,
    durationSec: 0,
    color: '#f472b6',
    icon: '🔁',
    description: 'Fires a tether that instantly swaps your position with a hit rival.',
  },
  gravity_well: {
    id: 'gravity_well',
    name: 'Gravity Well',
    shortName: 'WELL',
    ammo: 1,
    durationSec: 2.5,
    color: '#818cf8',
    icon: '🌀',
    description: 'Pulls nearby foes inward for 2.5s, then blasts them radially.',
  },
  pinball_pad: {
    id: 'pinball_pad',
    name: 'Pinball Pad',
    shortName: 'PAD',
    ammo: 1,
    durationSec: 10.0,
    color: '#4ade80',
    icon: '🟢',
    description: 'Drops a glowing spring pad that launches rivals into the abyss (10s).',
  },
  frost_skates: {
    id: 'frost_skates',
    name: 'Frost Skates',
    shortName: 'FROST',
    ammo: 1,
    durationSec: 6.0,
    color: '#7dd3fc',
    icon: '❄️',
    description: 'Boosts slide speed and lays a slippery ice wedge behind you for 6s.',
  },
};

export const BRAWL_WEAPON_IDS = Object.keys(BRAWL_WEAPONS) as BrawlWeaponId[];

// ============================================================================
// 6 Two-Stage Timed Trigger Skills (Yggdrasil Branches)
// ============================================================================

export const BRAWL_SKILLS: Record<BrawlSkillId, BrawlSkillDef> = {
  // Branch 1: MIGHT (Root & Left Canopy)
  hulk_leap: {
    id: 'hulk_leap',
    name: 'Hulk Leap',
    shortName: 'LEAP',
    branch: 'might',
    tier: 1,
    cost: 0,
    requires: null,
    primeWindowSec: 2.5,
    cooldownSec: 10.0,
    icon: '💥',
    color: '#ef4444',
    stage1Label: 'Press skill to soar sky-high',
    stage2Label: 'Press skill or Space within 2.5s to shockwave smash',
    description: 'High airborne leap with a 2.5s slam window; auto-smashes on timeout.',
  },
  anchor_slam: {
    id: 'anchor_slam',
    name: 'Anchor Slam',
    shortName: 'ANCHOR',
    branch: 'might',
    tier: 2,
    cost: 2,
    requires: 'hulk_leap',
    primeWindowSec: 3.0,
    cooldownSec: 12.0,
    icon: '⚓',
    color: '#f97316',
    stage1Label: 'Gain knockback immunity for 3.0s',
    stage2Label: 'Press skill or Space to detonate radial ring-out pulse',
    description: 'Heavy stance absorbs all pushback, then erupts into an outward blast.',
  },

  // Branch 2: AGILITY (Trunk & Center Canopy)
  grapple_slingshot: {
    id: 'grapple_slingshot',
    name: 'Grapple Slingshot',
    shortName: 'GRAPPLE',
    branch: 'agility',
    tier: 1,
    cost: 0,
    requires: null,
    primeWindowSec: 2.5,
    cooldownSec: 9.0,
    icon: '🪝',
    color: '#22d3ee',
    stage1Label: 'Lock tether onto nearest rival or center',
    stage2Label: 'Press skill or Space within 2.5s to slingshot launch',
    description: 'Tether onto a target and launch yourself across gaps on re-press.',
  },
  meteor_surf: {
    id: 'meteor_surf',
    name: 'Meteor Surf',
    shortName: 'METEOR',
    branch: 'agility',
    tier: 2,
    cost: 2,
    requires: 'grapple_slingshot',
    primeWindowSec: 3.0,
    cooldownSec: 13.0,
    icon: '☄️',
    color: '#facc15',
    stage1Label: 'Ride a boosted flame trail for 3.0s',
    stage2Label: 'Press skill or Space to ignite an explosive dismount blast',
    description: 'Blaze across the arena leaving embers, then burst off in a blast.',
  },

  // Branch 3: TRICKERY (Root & Right Canopy)
  kinetic_reflector: {
    id: 'kinetic_reflector',
    name: 'Absorb',
    shortName: 'ABSORB',
    branch: 'trickery',
    tier: 1,
    cost: 1,
    requires: null,
    primeWindowSec: 4.0,
    cooldownSec: 11.0,
    icon: 'ABS',
    color: '#a78bfa',
    stage1Label: 'Raise absorption field for 4.0s',
    stage2Label: 'Press skill key to discharge absorbed bolts outward',
    description: 'Soaks incoming hits & boss projectiles for 4.0s, then discharges stored force as bolts.',
  },
  phantom_decoy: {
    id: 'phantom_decoy',
    name: 'Phantom Decoy',
    shortName: 'DECOY',
    branch: 'trickery',
    tier: 2,
    cost: 2,
    requires: 'kinetic_reflector',
    primeWindowSec: 5.0,
    cooldownSec: 15.0,
    icon: '👻',
    color: '#4ade80',
    stage1Label: 'Drop a decoy clone & stay invisible for 5.0s',
    stage2Label: 'Press skill or Space to swap back & detonate decoy',
    description: 'Leaves a ticking voxel decoy behind while you stay invisible for 5.0s; re-press or timeout detonates it.',
  },

  // 5 New Grindy Expansion Skills
  chrono_blink: {
    id: 'chrono_blink',
    name: 'Chrono Blink',
    shortName: 'CHRONO',
    branch: 'agility',
    tier: 2,
    cost: 2,
    requires: null,
    primeWindowSec: 3.0,
    cooldownSec: 11.0,
    icon: 'CHR',
    color: '#38bdf8',
    stage1Label: 'Drop a holographic anchor marker for 3.0s',
    stage2Label: 'Press skill to snap back cleanly to the marker',
    description: 'Drops a cyan warp anchor; re-press to blink back with clutch edge-save momentum.',
  },
  shockwave_whip: {
    id: 'shockwave_whip',
    name: 'Shockwave Whip',
    shortName: 'WHIP',
    branch: 'might',
    tier: 1,
    cost: 1,
    requires: null,
    primeWindowSec: 1.2,
    cooldownSec: 9.0,
    icon: 'WHP',
    color: '#fb7185',
    stage1Label: 'Sweep a wide frontal shockwave arc',
    stage2Label: 'Knocks rivals sideways & clears projectiles',
    description: 'Lashes a wide directional energy arc that blasts enemies and clears incoming shots.',
  },
  tectonic_wall: {
    id: 'tectonic_wall',
    name: 'Tectonic Wall',
    shortName: 'WALL',
    branch: 'might',
    tier: 2,
    cost: 2,
    requires: null,
    primeWindowSec: 3.5,
    cooldownSec: 12.0,
    icon: 'WLL',
    color: '#f59e0b',
    stage1Label: 'Raise a chunky 3D voxel barricade for 3.5s',
    stage2Label: 'Blocks shots & pushes rivals back',
    description: 'Raises a fortified stone-amber barricade that blocks rockets, shots, and pushes.',
  },
  overclock_surge: {
    id: 'overclock_surge',
    name: 'Overclock Surge',
    shortName: 'SURGE',
    branch: 'agility',
    tier: 1,
    cost: 1,
    requires: null,
    primeWindowSec: 3.0,
    cooldownSec: 11.0,
    icon: 'SRG',
    color: '#22c55e',
    stage1Label: 'Reset Dash CD + sprint boost for 3.0s',
    stage2Label: 'Press again or expire for an exhaust pulse',
    description: 'Instantly resets Dash, boosts sprint speed, and ends with a radial exhaust burst.',
  },
  vortex_swap: {
    id: 'vortex_swap',
    name: 'Vortex Swap',
    shortName: 'VORTEX',
    branch: 'trickery',
    tier: 2,
    cost: 2,
    requires: null,
    primeWindowSec: 2.8,
    cooldownSec: 11.0,
    icon: 'VTX',
    color: '#a855f7',
    stage1Label: 'Lob a slow swirling vortex orb',
    stage2Label: 'Press again to pull you & nearest rival to midpoint',
    description: 'Throws a violet vortex orb; re-press to yank you and a rival toward its center.',
  },
};

export const BRAWL_SKILL_IDS = Object.keys(BRAWL_SKILLS) as BrawlSkillId[];

export function createDefaultSkillLoadout(): SkillLoadoutState {
  return {
    skillPoints: 3,
    unlockedSkills: [...BRAWL_SKILL_IDS],
    equippedSkills: ['hulk_leap', 'grapple_slingshot'],
  };
}

// ============================================================================
// Yggdrasil World Tree Theme Palettes & Live Ambient FX
// ============================================================================

export type YggdrasilFxKind = 'neon_sparks' | 'leaves' | 'embers_fire' | 'paper_notes' | 'rain_neon';

export interface YggdrasilThemeSpec {
  theme: ThemeKey;
  title: string;
  subtitle: string;
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  barkDark: string;
  barkLight: string;
  leafDark: string;
  leafMid: string;
  leafBright: string;
  accent: string;
  glow: string;
  particleColors: string[];
  fxKind: YggdrasilFxKind;
}

export const YGGDRASIL_THEMES: Record<ThemeKey, YggdrasilThemeSpec> = {
  slate: {
    theme: 'slate',
    title: 'SLATE · SNOO CITADEL',
    subtitle: 'Electric midnight roots & glowing runes',
    bgTop: '#070d1c',
    bgMid: '#111c36',
    bgBottom: '#1c294a',
    barkDark: '#232c45',
    barkLight: '#3f4f73',
    leafDark: '#164e63',
    leafMid: '#0891b2',
    leafBright: '#22d3ee',
    accent: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.45)',
    particleColors: ['#22d3ee', '#67e8f9', '#fb7185', '#f8fafc'],
    fxKind: 'neon_sparks',
  },
  forest: {
    theme: 'forest',
    title: 'FOREST · ELDER CANOPY',
    subtitle: 'Lush mossy bark & drifting emerald leaves',
    bgTop: '#0c2419',
    bgMid: '#17402c',
    bgBottom: '#23593a',
    barkDark: '#3f291c',
    barkLight: '#6b4730',
    leafDark: '#14532d',
    leafMid: '#16a34a',
    leafBright: '#86efac',
    accent: '#4ade80',
    glow: 'rgba(74, 222, 128, 0.42)',
    particleColors: ['#4ade80', '#86efac', '#fde047', '#22c55e'],
    fxKind: 'leaves',
  },
  sunset: {
    theme: 'sunset',
    title: 'SUNSET · DRAGON EMBER',
    subtitle: 'Charred world-tree bathed in rising fire',
    bgTop: '#2a0808',
    bgMid: '#6e1d0f',
    bgBottom: '#c2410c',
    barkDark: '#271212',
    barkLight: '#5c261c',
    leafDark: '#9a3412',
    leafMid: '#ea580c',
    leafBright: '#fde047',
    accent: '#fb923c',
    glow: 'rgba(251, 146, 60, 0.55)',
    particleColors: ['#fde047', '#fb923c', '#ef4444', '#fff7ed'],
    fxKind: 'embers_fire',
  },
  office: {
    theme: 'office',
    title: 'OFFICE · ARCHIVE OAK',
    subtitle: 'Warm parchment sky & drifting memos',
    bgTop: '#1e293b',
    bgMid: '#334155',
    bgBottom: '#64748b',
    barkDark: '#475569',
    barkLight: '#94a3b8',
    leafDark: '#1d4ed8',
    leafMid: '#3b82f6',
    leafBright: '#f8fafc',
    accent: '#facc15',
    glow: 'rgba(250, 204, 21, 0.4)',
    particleColors: ['#f8fafc', '#e2e8f0', '#facc15', '#93c5fd'],
    fxKind: 'paper_notes',
  },
  city: {
    theme: 'city',
    title: 'RETRO CITY · CYBER ASH',
    subtitle: 'Vapor skyline roots & falling synth rain',
    bgTop: '#0d0622',
    bgMid: '#24114c',
    bgBottom: '#42186e',
    barkDark: '#1f1638',
    barkLight: '#4c3582',
    leafDark: '#701a75',
    leafMid: '#c026d3',
    leafBright: '#f472b6',
    accent: '#f472b6',
    glow: 'rgba(244, 114, 182, 0.45)',
    particleColors: ['#f472b6', '#22d3ee', '#c084fc', '#fde047'],
    fxKind: 'rain_neon',
  },
};

// ============================================================================
// Last-One-Standing Shrink & Persistent Ranked Rating Tiers
// ============================================================================

export const BRAWL_SHRINK_START = 135.0; // 2m 15s -> very slow shrink begins
export const BRAWL_SHRINK_RATE = 0.14; // world units/sec until everyone falls off
export const BRAWL_DEFAULT_RATING = 1000;

export interface BrawlRankTierSpec {
  tier: string;
  minRating: number;
  color: string;
}

export const BRAWL_RANK_TIERS: readonly BrawlRankTierSpec[] = [
  { tier: 'Champion', minRating: 3400, color: '#fde047' },
  { tier: 'Diamond III', minRating: 3100, color: '#38bdf8' },
  { tier: 'Diamond II', minRating: 2850, color: '#38bdf8' },
  { tier: 'Diamond I', minRating: 2600, color: '#38bdf8' },
  { tier: 'Platinum III', minRating: 2400, color: '#2dd4bf' },
  { tier: 'Platinum II', minRating: 2200, color: '#2dd4bf' },
  { tier: 'Platinum I', minRating: 2000, color: '#2dd4bf' },
  { tier: 'Gold III', minRating: 1850, color: '#facc15' },
  { tier: 'Gold II', minRating: 1700, color: '#facc15' },
  { tier: 'Gold I', minRating: 1550, color: '#facc15' },
  { tier: 'Silver III', minRating: 1450, color: '#cbd5e1' },
  { tier: 'Silver II', minRating: 1350, color: '#cbd5e1' },
  { tier: 'Silver I', minRating: 1250, color: '#cbd5e1' },
  { tier: 'Bronze III', minRating: 1150, color: '#d97706' },
  { tier: 'Bronze II', minRating: 1050, color: '#d97706' },
  { tier: 'Bronze I', minRating: 0, color: '#d97706' },
] as const;

export function getBrawlRankTier(rating: number): { tier: string; color: string; rating: number } {
  const safe = Number.isFinite(rating) ? Math.max(0, Math.round(rating)) : BRAWL_DEFAULT_RATING;
  for (const spec of BRAWL_RANK_TIERS) {
    if (safe >= spec.minRating) {
      return { tier: spec.tier, color: spec.color, rating: safe };
    }
  }
  return { tier: 'Bronze I', color: '#d97706', rating: safe };
}

const BRAWL_BASE_DELTAS_8 = [35, 22, 12, 4, -6, -12, -18, -24] as const;

export function computeBrawlRatingDelta(
  placement: number,
  totalPlayers: number,
  ko: number,
): number {
  const n = Math.max(2, Math.round(totalPlayers || 8));
  const p = Math.max(1, Math.min(n, Math.round(placement || n)));
  let base: number;
  if (n === 8) {
    base = BRAWL_BASE_DELTAS_8[p - 1] ?? -24;
  } else {
    const t = (p - 1) / (n - 1);
    const idx = t * (BRAWL_BASE_DELTAS_8.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.min(BRAWL_BASE_DELTAS_8.length - 1, Math.ceil(idx));
    const frac = idx - lo;
    base = Math.round(BRAWL_BASE_DELTAS_8[lo] * (1 - frac) + BRAWL_BASE_DELTAS_8[hi] * frac);
  }
  const koBonus = Math.min(10, Math.max(0, Math.round(ko || 0)) * 2);
  return base + koBonus;
}
