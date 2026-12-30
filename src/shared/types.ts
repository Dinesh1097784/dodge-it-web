/**
 * Shared TypeScript contracts for DODGE // DIFF (client, server, and tests).
 */

export type Tier = 'easy' | 'medium' | 'hard';
export type BotLevel = 'easy' | 'medium' | 'hard';
export type ArenaLevel = 1 | 2 | 3 | 4 | 5;
export type ThemeKey = 'slate' | 'forest' | 'sunset' | 'office' | 'city';
export type RunRank = 'C' | 'B' | 'A' | 'S' | 'S+';
export type LeaderboardScope = Tier | 'career';

export type ArenaProgress = Record<Tier, ArenaLevel>;
export type CareerSlots = Record<ThemeKey, Record<ArenaLevel, number>>;
export type BestByTier = Record<Tier, number>;

export interface CareerSlotEntry {
  theme: ThemeKey;
  level: ArenaLevel;
  points: number;
}

export interface CareerBreakdown {
  careerScore: number;
  slots: CareerSlotEntry[];
  byTheme: CareerSlots;
}

export interface RingPhaseSpec {
  loadAt: number;
  loadDur: number;
  waitDur: number;
  dropAt: number;
}

export interface GameLevelProfile {
  label: string;
  maxBeams: number;
  beamTimes: readonly number[];
  beamSpeedMult: number;
  paceMult: number;
  fallAccel: number;
  ringSchedule: Record<1 | 2 | 3, RingPhaseSpec>;
  slamIntervalMult: number;
  slamSizeMult: number;
  sniperIntervalMult: number;
  sniperFork: boolean;
  sniperForkEvery: number;
  telMult: number;
  burstIntervalMult: number;
  burstCountDelta: number;
  burstSpeedMult: number;
  doubleSlamInLatePhase: boolean;
  firstSlam: number;
  firstSniper: number;
  firstBurst: number;
}

export interface ArenaLevelSpec {
  level: ArenaLevel;
  outerR: number;
  intervalMult: number;
  speedMult?: number;
  telMult?: number;
  beamDelta: number;
  botAggroMult?: number;
  scoreMult: number;
}

export interface BotLevelProfile {
  label: string;
  baseSpd: number;
  spdMult: number;
  aggressionBase: number;
  aggressionRange: number;
  huntWeight: number;
  dashChanceNormal: number;
  dashChanceEdge: number;
  dashCooldownMin: number;
  dashCooldownSpan: number;
  dashWindup: number;
  dashSpeed: number;
  shovePower: number;
  shoveStun: number;
  maxSimultaneousPushers: number;
  hazardAvoid: number;
  invulnDur: number;
  saveChance: number;
  dodgesProjectiles: boolean;
  dodgesSnipers: boolean;
  beamEvadeDash: boolean;
  projLookDist: number;
}

export type DailyAttemptedByTier = Record<Tier, boolean>;

export interface YesterdayWinnerInfo {
  day: number;
  username: string;
  score: number;
}

export interface InitResponse {
  day: number;
  utcDayIndex: number;
  seed: number;
  dailyTheme: ThemeKey;
  username: string | null;
  personalBests: BestByTier;
  bestRank: RunRank | '-';
  streak: number;
  runs: number;
  arenaProgress: ArenaProgress;
  careerScore: number;
  careerSlots: CareerSlots;
  rivals: string[];
  dailyAttempted?: boolean;
  dailyAttemptedByTier?: DailyAttemptedByTier;
  yesterdayWinner?: YesterdayWinnerInfo | null;
  skillPoints?: number;
  coins?: number;
  level?: number;
  nowMs: number;
}

export interface DailyTimeResponse {
  nowMs: number;
}

export interface RunStartBody {
  tier: Tier;
}

export type RunStartResponse =
  | {
      ok: true;
      token: string;
      day: number;
      tier: Tier;
      expiresInSeconds: number;
    }
  | {
      ok: false;
      guest: true;
      error?: string;
    };

export interface RunSubmitBody {
  token: string;
  score: number;
  theme: ThemeKey;
  tier: Tier;
  arenaLevel: ArenaLevel;
  botLevel: BotLevel;
  survived: number;
  victory: boolean;
  rank: RunRank;
  grazes: number;
  ringOuts: number;
}

export interface RunSubmitResponse {
  ok: boolean;
  error?: string;
  rank: number | null;
  dailyBest: number;
  isNewDailyBest: boolean;
  careerScore: number;
  careerSlots: CareerSlots;
  arenaProgress: ArenaProgress;
  streak: number;
  slotScore: number;
  dailyAttempted?: boolean;
  dailyAttemptedByTier?: DailyAttemptedByTier;
  dailyStatus?: 'counted' | 'died_first_run' | 'friendly';
  personalBests?: BestByTier;
  day?: number;
  currentDay?: number;
  progressionReward?: MatchRewardSummary;
}

export interface LeaderboardRow {
  rank: number;
  username: string;
  score: number;
  isCaller: boolean;
}

export interface LeaderboardResponse {
  scope: LeaderboardScope;
  day: number;
  totalPlayers: number;
  rows: LeaderboardRow[];
  callerRow: LeaderboardRow | null;
}

export interface RealtimeLeaderboardPayload {
  day: number;
  tier: Tier;
  top10: LeaderboardRow[];
  totalPlayers?: number;
  updatedAtMs: number;
}

export interface ShareRunBody {
  text: string;
  day: number;
  score: number;
  tier: Tier;
  arenaLevel: ArenaLevel;
  botLevel: BotLevel;
  rank: RunRank;
  victory: boolean;
}

export interface ShareRunResponse {
  ok: boolean;
  commentId?: string;
  error?: string;
}

// ============================================================================
// Co-op (Multiplayer) Contracts
// ============================================================================

export type RoomVisibility = 'public' | 'private';
export type RoomStatus = 'lobby' | 'playing' | 'ended';
export type CoopThemeChoice = ThemeKey | 'random';

export interface CoopRoomConfig {
  theme: CoopThemeChoice;
  arenaLevel: ArenaLevel;
  tier: Tier;
  botsEnabled: boolean;
  botCount: number;
  botLevel: BotLevel;
  maxPlayers: number;
  visibility: RoomVisibility;
  enabledWeapons?: BrawlWeaponId[];
}

export interface CoopPlayerInfo {
  username: string;
  colorIdx: number;
  isHost: boolean;
  joinedAtMs: number;
}

export interface CoopMatchEndSummary {
  victory: boolean;
  bossSlain: boolean;
  results: CoopPlayerResult[];
}

export interface CoopRoomState {
  id: string;
  host: string;
  code: string | null;
  status: RoomStatus;
  config: CoopRoomConfig;
  players: CoopPlayerInfo[];
  matchSeed: number | null;
  activeTheme?: ThemeKey | null;
  lastEnd?: CoopMatchEndSummary | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PublicRoomSummary {
  id: string;
  host: string;
  playerCount: number;
  maxPlayers: number;
  botCount: number;
  botLevel: BotLevel;
  theme: CoopThemeChoice;
  arenaLevel: ArenaLevel;
  tier: Tier;
  updatedAtMs: number;
}

export interface CoopBumpIntent {
  target: string;
  nx: number;
  nz: number;
  isDash: boolean;
}

export interface CoopInputPacket {
  seq: number;
  tx: number;
  tz: number;
  px?: number;
  py?: number;
  pz?: number;
  pvx?: number;
  pvz?: number;
  rotY?: number;
  shields?: number;
  alive?: boolean;
  falling?: boolean;
  grazes?: number;
  ringOuts?: number;
  score?: number;
  elapsed?: number;
  moveX: number;
  moveZ: number;
  usingKeys: boolean;
  dash: boolean;
  ackStunSeq?: number;
  bump?: CoopBumpIntent;
  sentAtMs: number;
}

export interface CoopSnapshotHuman {
  username: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  rotY: number;
  shields: number;
  alive: boolean;
  falling: boolean;
  dashing: boolean;
  invuln: boolean;
  stunned?: boolean;
  stunSeq?: number;
  pushVx?: number;
  pushVz?: number;
  pushDur?: number;
  grazes: number;
  ringOuts: number;
  score: number;
}

export interface CoopSnapshotBot {
  idx: number;
  name: string;
  color: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  rotY: number;
  shields: number;
  alive: boolean;
  falling: boolean;
  dashing: boolean;
  windup: boolean;
  hitFlash: boolean;
}

export interface CoopSnapshotRing {
  id: number;
  state: string;
  y: number;
  visible: boolean;
}

export interface CoopSnapshotBeam {
  id: number;
  angle: number;
  baseSpeed: number;
  len: number;
  age: number;
  warmup: number;
}

export interface CoopSnapshotSlam {
  id: number;
  x: number;
  z: number;
  radius: number;
  age: number;
  telegraphDur: number;
  activeDur: number;
  impacted: boolean;
}

export interface CoopSnapshotSniper {
  id: number;
  ang: number;
  len: number;
  age: number;
  telegraph: number;
  activeDur: number;
  fired: boolean;
}

export interface CoopSnapshotProjectile {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  hitR: number;
  kind?: 'arrow' | 'paper' | 'orb';
  isDown?: boolean;
}

export interface CoopSnapshotZone {
  id: number;
  x: number;
  z: number;
  radius: number;
  age: number;
  dur: number;
  kind: 'tax' | 'ember';
}

export interface CoopSnapshotPayload {
  tick: number;
  elapsed: number;
  introTimer: number;
  bossHp: number;
  bossMaxHp: number;
  bossFlash: number;
  rings: CoopSnapshotRing[];
  humans: CoopSnapshotHuman[];
  bots: CoopSnapshotBot[];
  beams: CoopSnapshotBeam[];
  slams: CoopSnapshotSlam[];
  snipers: CoopSnapshotSniper[];
  projectiles: CoopSnapshotProjectile[];
  zones: CoopSnapshotZone[];
}

export interface CoopPlayerResult {
  username: string;
  survived: number;
  grazes: number;
  ringOuts: number;
  score: number;
  rank: RunRank;
  aliveAtEnd: boolean;
}

export interface CoopSmashEvent {
  eventId: string;
  attacker: string;
  target: string;
  nx: number;
  nz: number;
  originX: number;
  originZ: number;
  sentAtMs: number;
}

export type CoopRealtimeMessage =
  | { type: 'room_state'; room: CoopRoomState }
  | { type: 'room_closed'; roomId: string; reason: string }
  | { type: 'match_start'; room: CoopRoomState; matchSeed: number }
  | { type: 'return_to_lobby'; room: CoopRoomState }
  | { type: 'brawl_relay'; from: string; kind: string; payload: unknown }
  | ({ type: 'input'; from: string } & CoopInputPacket)
  | ({ type: 'smash'; roomId: string } & CoopSmashEvent)
  | ({ type: 'snapshot'; roomId: string } & CoopSnapshotPayload)
  | {
      type: 'match_end';
      roomId: string;
      victory: boolean;
      bossSlain: boolean;
      results: CoopPlayerResult[];
    };

// ============================================================================
// Standalone Multiplayer Brawl, Party Up, Map Vote & Yggdrasil Skill Tree
// ============================================================================

export type BrawlQueueMode = 'solos' | 'duos' | 'trios' | 'squads' | 'custom';

export type BrawlWeaponId =
  | 'rocket_launcher'
  | 'knockback_pistol'
  | 'tile_breaker'
  | 'bumper_drone'
  | 'lasso_swap'
  | 'gravity_well'
  | 'pinball_pad'
  | 'frost_skates';

export type BrawlSkillId =
  | 'hulk_leap'
  | 'anchor_slam'
  | 'grapple_slingshot'
  | 'meteor_surf'
  | 'kinetic_reflector'
  | 'phantom_decoy'
  | 'chrono_blink'
  | 'shockwave_whip'
  | 'tectonic_wall'
  | 'overclock_surge'
  | 'vortex_swap';

export type BrawlSkillBranch = 'might' | 'agility' | 'trickery';

export type BrawlSkillSlotState = 'ready' | 'primed' | 'cooldown';

export interface BrawlWeaponDef {
  id: BrawlWeaponId;
  name: string;
  shortName: string;
  ammo: number;
  durationSec: number;
  color: string;
  icon: string;
  description: string;
}

export interface BrawlSkillDef {
  id: BrawlSkillId;
  name: string;
  shortName: string;
  branch: BrawlSkillBranch;
  tier: 1 | 2;
  cost: number;
  requires: BrawlSkillId | null;
  primeWindowSec: number;
  cooldownSec: number;
  icon: string;
  color: string;
  stage1Label: string;
  stage2Label: string;
  description: string;
}

export interface SkillLoadoutState {
  skillPoints: number;
  unlockedSkills: BrawlSkillId[];
  equippedSkills: BrawlSkillId[];
}

export interface PartyMemberInfo {
  username: string;
  ready: boolean;
  isLeader: boolean;
  equippedSkills: BrawlSkillId[];
}

export interface PartyState {
  code: string;
  leader: string;
  members: PartyMemberInfo[];
  maxSize: number;
}

export interface OnlinePlayerSummary {
  username: string;
  status: 'lobby' | 'queue' | 'match';
  partyCode: string | null;
}

export interface BrawlQueueState {
  mode: Exclude<BrawlQueueMode, 'custom'>;
  humansCount: number;
  totalSlots: number;
  botsBackfill: number;
  secondsRemaining: number;
  endsAtMs?: number;
  partyCode: string;
}

export interface MapVoteState {
  voteId: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  options: ThemeKey[];
  votes: Record<string, ThemeKey>;
  counts: Record<ThemeKey, number>;
  secondsRemaining: number;
  endsAtMs?: number;
  selectedTheme: ThemeKey | null;
}

export interface BrawlSkillHudState {
  id: BrawlSkillId;
  state: BrawlSkillSlotState;
  remainingSec: number;
  maxSec: number;
}

export interface BrawlActorSnapshot {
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
  stocks: number;
  alive: boolean;
  respawnTimer: number;
  falling: boolean;
  dashing: boolean;
  jumping: boolean;
  invuln: boolean;
  anchored: boolean;
  reflecting: boolean;
  frostTimer: number;
  meteorTimer: number;
  slateBuffTimer: number;
  weapon: BrawlWeaponId | null;
  weaponAmmo: number;
  skills: BrawlSkillHudState[];
  ko: number;
  deaths: number;
  damageDealt: number;
  score: number;
}

export interface BrawlFloorPickupSnapshot {
  id: number;
  weapon: BrawlWeaponId;
  x: number;
  z: number;
}

export interface BrawlProjectileSnapshot {
  id: number;
  kind: 'rocket' | 'pistol' | 'lasso' | 'fire_wave' | 'boss_orb';
  ownerId: string;
  teamId: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  color: string;
}

export interface BrawlBossBeamSnapshot {
  id: number;
  angle: number;
  len: number;
  age: number;
  warmup: number;
}

export interface BrawlBossSlamSnapshot {
  id: number;
  x: number;
  z: number;
  radius: number;
  age: number;
  telegraphDur: number;
  impacted: boolean;
}

export interface BrawlBossSniperSnapshot {
  id: number;
  angle: number;
  len: number;
  age: number;
  telegraphDur: number;
  fired: boolean;
}

export interface BrawlHazardSnapshot {
  id: number;
  kind:
    | 'tile_pit'
    | 'bumper_drone'
    | 'gravity_well'
    | 'pinball_pad'
    | 'ice_wedge'
    | 'decoy'
    | 'shockwave'
    | 'meteor_ember'
    | 'mega_graze_core';
  ownerId: string;
  teamId: number;
  x: number;
  z: number;
  radius: number;
  age: number;
  dur: number;
}

export interface BrawlRingSnapshot {
  id: number;
  state: 'solid' | 'warn' | 'falling' | 'gone';
  y: number;
}

export interface BrawlBossEventSnapshot {
  active: boolean;
  kind: 'slate_snoo' | 'fire_sweep' | 'meteor_rain' | 'sniper_barrage' | 'drone_swarm';
  label: string;
  remainingSec: number;
}

export type PovMode = 'top' | 'third' | 'first';

export interface BrawlRankProfile {
  rating: number;
  tier: string;
  color: string;
  wins: number;
  matches: number;
  bestPlacement: number;
}

export interface BrawlRankLeaderboardRow {
  rank: number;
  username: string;
  rating: number;
  tier: string;
  color: string;
  wins: number;
  isCaller: boolean;
}

export interface BrawlMatchResultRow {
  id: string;
  name: string;
  isBot: boolean;
  teamId: number;
  color: string;
  stocksLeft: number;
  ko: number;
  deaths: number;
  score: number;
  placement: number;
  skillPointsEarned: number;
  survivedSec?: number;
  ratingDelta?: number;
  newRating?: number;
  rankTier?: string;
  rankColor?: string;
}

export interface BrawlSnapshot {
  matchId: string;
  mode: Exclude<BrawlQueueMode, 'custom'>;
  theme: ThemeKey;
  tick: number;
  elapsed: number;
  duration: number;
  introTimer: number;
  suddenDeath: boolean;
  activeRingRadius: number;
  nextRingLabel: string | null;
  nextRingInSec: number | null;
  rings: BrawlRingSnapshot[];
  actors: BrawlActorSnapshot[];
  pickups: BrawlFloorPickupSnapshot[];
  projectiles: BrawlProjectileSnapshot[];
  hazards: BrawlHazardSnapshot[];
  beams: BrawlBossBeamSnapshot[];
  slams: BrawlBossSlamSnapshot[];
  snipers: BrawlBossSniperSnapshot[];
  bossEvent: BrawlBossEventSnapshot | null;
  winnerTeamId: number | null;
}

export interface BrawlInputMessage {
  type: 'brawl_input';
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  dash: boolean;
  jump: boolean;
  fire: boolean;
  skillSlot: 0 | 1 | 2 | null;
  seq: number;
}

// ============================================================================
// Unified Economy (SP, Coins, XP, Level) & 12 Retention / Progression Hooks
// ============================================================================

export type WorldDropEventId =
  | 'double_sp'
  | 'high_bounce'
  | 'all_rockets'
  | 'fast_shrink'
  | 'golden_crown';

export interface WorldDropEventState {
  id: WorldDropEventId;
  label: string;
  description: string;
  epoch: number;
  endsAtMs: number;
  secondsRemaining: number;
  isRare: boolean;
}

export type CosmeticCategory = 'crown' | 'trail' | 'stamp';
export type CosmeticRarity = 'common' | 'rare' | 'epic' | 'secret';

export interface CosmeticDef {
  id: string;
  name: string;
  category: CosmeticCategory;
  cost: number;
  rarity: CosmeticRarity;
  colorHex: string;
  description: string;
  crateOnly?: boolean;
}

export type MasteryTier = 'none' | 'bronze' | 'silver' | 'gold' | 'obsidian';

export interface MasteryEntry {
  id: string;
  kind: 'skill' | 'weapon';
  points: number;
  tier: MasteryTier;
  label: string;
  nextThreshold: number | null;
  progressPct: number;
  trimHex: string | null;
  coreHex: string | null;
}

export type DailyBountyMetric =
  | 'ko'
  | 'survive_sec'
  | 'theme_run'
  | 'pad_or_leap'
  | 'absorb_hits'
  | 'grazes'
  | 'brawl_top3';

export interface DailyBountyDef {
  id: string;
  metric: DailyBountyMetric;
  title: string;
  target: number;
  spReward: number;
  coinReward: number;
  theme?: ThemeKey;
}

export interface DailyBountyProgress extends DailyBountyDef {
  progress: number;
  completed: boolean;
  claimed: boolean;
}

export interface ArenaPassportEntry {
  theme: ThemeKey;
  runs: number;
  wins: number;
  bestScore: number;
  stamped: boolean;
}

export type SecretAchievementId =
  | 'sky_dunk'
  | 'uno_reverse'
  | 'edge_clutch'
  | 'untouchable'
  | 'bounty_hunter'
  | 'hat_trick';

export interface SecretAchievementDef {
  id: SecretAchievementId;
  name: string;
  description: string;
  spReward: number;
  coinReward: number;
}

export interface UnlockedSecretAchievement extends SecretAchievementDef {
  unlockedAtMs: number;
}

export type CrateTier = 'common' | 'rare' | 'epic' | 'secret';

export interface CrateRewardResult {
  tier: CrateTier;
  label: string;
  coinsDelta: number;
  spDelta: number;
  materialDrop?: MaterialDropEntry;
  streakFreezeGranted?: boolean;
}

export interface SoCloseHighlight {
  label: string;
  current: number;
  target: number;
  pct: number;
  rewardHint: string;
}

export interface ProgressionSnapshot {
  username: string | null;
  skillPoints: number;
  coins: number;
  xp: number;
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  levelProgressPct: number;
  careerScore: number;
  streak: number;
  streakMultiplier: number;
  streakFreezes: number;
  winStreak: number;
  bestWinStreak: number;
  isDailyWinner: boolean;
  worldDrop: WorldDropEventState;
  bounties: DailyBountyProgress[];
  vaultReady: boolean;
  vaultClaimed: boolean;
  ownedCosmetics: string[];
  equippedCrown: string | null;
  equippedTrail: string | null;
  equippedStamp: string | null;
  trialOffer: CosmeticDef | null;
  activeTrialCosmeticId: string | null;
  mastery: Record<string, MasteryEntry>;
  passport: ArenaPassportEntry[];
  secretAchievements: UnlockedSecretAchievement[];
  soClose: SoCloseHighlight | null;
  prestige: number;
  maxSkillSlots: 3 | 4;
  canAscend: boolean;
  skillLevels: Record<BrawlSkillId, number>;
  materials: ArenaMaterialInventory;
  armor: Record<ArmorSlotId, ArmorSlotState>;
  weaponGrades: Record<BrawlWeaponId, WeaponGrade>;
  ownedRunes: RuneId[];
  equippedRunes: Array<RuneId | null>;
  unlockedRuneSockets: number;
  combatModifiers: ComputedCombatModifiers;
  starterRunsCompleted: number;
  starterMilestoneLevel: number;
}

export type MaterialGrade = 'scrap' | 'refined' | 'pristine';
export type ArenaMaterialInventory = Record<ThemeKey, Record<MaterialGrade, number>>;

export interface MaterialDropEntry {
  theme: ThemeKey;
  name: string;
  grade: MaterialGrade;
  amount: number;
}

export type ArmorSlotId = 'boots' | 'chestplate' | 'gauntlets' | 'core';
export type ArmorGrade = 'scrap' | 'alloy' | 'tempered' | 'gilded' | 'mythic';
export type ArmorSubstatId = 'pad_bounce' | 'coin_gain' | 'xp_gain' | 'slow_resist';

export interface ArmorSlotState {
  slot: ArmorSlotId;
  grade: ArmorGrade;
  substat: ArmorSubstatId | null;
}

export type WeaponGrade = 1 | 2 | 3 | 4 | 5;

export type RuneId = 'impact_rune' | 'edge_runner' | 'scavenger';

export interface ComputedCombatModifiers {
  moveSpeedMult: number;
  ledgeGraceBonusSec: number;
  knockbackResist: number;
  knockbackPowerMult: number;
  dashCdMult: number;
  skillCdMult: number;
  padBounceMult: number;
  slowResistMult: number;
  coinGainMult: number;
  xpGainMult: number;
  pickupMagnetRadius: number;
  maxSkillSlots: 3 | 4;
  hasImpactRune: boolean;
  hasEdgeRunner: boolean;
  hasScavenger: boolean;
  armorTrimHex: string | null;
}

export interface MatchRewardTelemetry {
  matchId?: string;
  mode?: BrawlQueueMode;
  theme: ThemeKey;
  placement?: number;
  totalPlayers?: number;
  ko: number;
  survivedSec: number;
  score: number;
  isWinner: boolean;
  grazes?: number;
  bountyKos?: number;
  skillStats?: Record<string, number>;
  weaponStats?: Record<string, number>;
  padUses?: number;
  absorbHits?: number;
  edgeClutches?: number;
  noShieldLost?: boolean;
  secretTriggers?: SecretAchievementId[];
}

export interface StarterMilestoneReward {
  step: number;
  total: number;
  label: string;
  coins: number;
  sp: number;
  crateGranted: boolean;
}

export interface MatchRewardSummary {
  matchId?: string;
  xpDelta: number;
  spDelta: number;
  coinsDelta: number;
  leveledUp: boolean;
  newLevel: number;
  levelUpSpBonus: number;
  levelUpCoinsBonus: number;
  streakMultiplier: number;
  streakFreezeUsed: boolean;
  completedBounties: string[];
  newlyUnlockedSecrets: SecretAchievementDef[];
  crate: CrateRewardResult | null;
  starterMilestone?: StarterMilestoneReward | null;
  soClose: SoCloseHighlight | null;
  materialDrops: MaterialDropEntry[];
  snapshot: ProgressionSnapshot;
}

