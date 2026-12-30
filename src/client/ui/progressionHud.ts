import * as THREE from 'three';
import { BRAWL_SKILLS, BRAWL_WEAPONS } from '@shared/brawlConstants';
import {
  ARENA_MATERIALS,
  ARMOR_GRADE_LABELS,
  ARMOR_GRADES,
  ARMOR_REROLL_COST,
  ARMOR_SLOT_META,
  ARMOR_SLOTS,
  ARMOR_SUBSTATS,
  COSMETIC_CATALOG,
  DAILY_VAULT_COIN_REWARD,
  DAILY_VAULT_SP_REWARD,
  getArmorGradeCost,
  getArmorGradeIndex,
  getWeaponGradeCost,
  getWorldDropEvent,
  MAX_PRESTIGE,
  PRESTIGE_LEVEL_REQ,
  REFINE_RATIO,
  RUNE_DEFS,
  RUNE_IDS,
  RUNE_SOCKET_UNLOCK_LEVELS,
  SECRET_ACHIEVEMENT_IDS,
  STREAK_FREEZE_COST,
  WEAPON_FORGE_THEME,
} from '@shared/progression';
import { THEME_KEYS } from '@shared/constants';
import type {
  ArmorSlotId,
  BrawlSkillId,
  BrawlWeaponId,
  CosmeticCategory,
  CrateRewardResult,
  DailyBountyMetric,
  MaterialDropEntry,
  MaterialGrade,
  MatchRewardSummary,
  ProgressionSnapshot,
  RuneId,
  SecretAchievementDef,
  ThemeKey,
  WeaponGrade,
} from '@shared/types';
import type { ProgressionEngineContext } from '../game/engine.js';

type ProgTab = 'bounties' | 'armory' | 'forge' | 'mastery' | 'passport';
type ForgeSubTab = 'armor' | 'weapons' | 'runes' | 'prestige';

const THEME_NAMES: Record<string, string> = {
  slate: 'SLATE',
  forest: 'FOREST',
  sunset: 'SUNSET',
  office: 'OFFICE',
  city: 'CITY',
};

const BOUNTY_ICONS: Record<DailyBountyMetric, string> = {
  ko: '<path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  grazes: '<path d="M7 18L13 6M13 18L19 6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  theme_run: '<path d="M4 17h16M7 17a5 5 0 0 1 10 0M12 5v3M6.2 8.2l2 2M17.8 8.2l-2 2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/>',
  survive_sec: '<circle cx="12" cy="13" r="7" stroke="currentColor" stroke-width="2.2" fill="none"/><path d="M12 9v4l2.5 2M9 3h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  pad_or_leap: '<path d="M12 18V7M7 12l5-5 5 5M6 20h12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  absorb_hits: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" stroke="currentColor" stroke-width="2.2" fill="none"/>',
  brawl_top3: '<path d="M8 20h8M12 16v4M7 5h10v5a5 5 0 0 1-10 0V5z" stroke="currentColor" stroke-width="2.2" fill="none"/>',
};

const WEAPON_ICONS: Record<string, string> = {
  rocket_launcher: '<path d="M4 20l4-1 9-9-3-3-9 9-1 4zM14 7l3 3M6 18l-2 2M12 5l2-2 4 4-2 2" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linejoin="round"/>',
  knockback_pistol: '<path d="M4 9h14v4h-6l-1 6H7l1-6H4V9zM18 10h2v2h-2" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linejoin="round"/>',
  tile_breaker: '<rect x="5" y="5" width="14" height="14" stroke="currentColor" stroke-width="1.9" fill="none"/><path d="M13 5l-2 5 3 2-3 7" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linejoin="round"/>',
  bumper_drone: '<rect x="7" y="9" width="10" height="7" rx="1" stroke="currentColor" stroke-width="1.9" fill="none"/><path d="M4 6h5M15 6h5M6.5 6v3M17.5 6v3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  lasso_swap: '<path d="M5 16c0-4 3-7 7-7s7 3 7 7M9 12l-3-3 3-3M15 6l3 3-3 3" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  gravity_well: '<circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 5a7 7 0 0 1 7 7M12 19a7 7 0 0 1-7-7M12 8a4 4 0 0 1 4 4" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round"/>',
  pinball_pad: '<circle cx="12" cy="7" r="2.5" stroke="currentColor" stroke-width="1.9" fill="none"/><path d="M5 18l7-6 7 6M6 20h12" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  frost_skates: '<path d="M12 4v16M4 12h16M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
};

const SKILL_ICONS: Record<string, string> = {
  hulk_leap: '<path d="M12 19V7M7 11c2-4 8-4 10 0M5 17c2-2 12-2 14 0" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round"/>',
  anchor_slam: '<circle cx="12" cy="6" r="2" stroke="currentColor" stroke-width="1.9" fill="none"/><path d="M12 8v11M8 11h8M6 15a6 6 0 0 0 12 0" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round"/>',
  grapple_slingshot: '<path d="M7 5v5a5 5 0 0 0 10 0V5M12 15v5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  meteor_surf: '<circle cx="15" cy="15" r="4" stroke="currentColor" stroke-width="1.9" fill="none"/><path d="M5 7l6 6M8 5l4 4M4 11l4 4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  kinetic_reflector: '<path d="M6 6l12 12M18 6L6 18M12 3v3M12 18v3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  phantom_decoy: '<path d="M7 19V11a5 5 0 0 1 10 0v8l-2.5-2-2.5 2-2.5-2L7 19z" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linejoin="round"/><circle cx="10.2" cy="11" r="1" fill="currentColor"/><circle cx="13.8" cy="11" r="1" fill="currentColor"/>',
  chrono_blink: '<path d="M7 4h10M7 20h10M8 4l4 7 4-7M8 20l4-7 4 7" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linejoin="round"/>',
  shockwave_whip: '<path d="M4 18c4-1 5-6 9-8s5-4 7-5" stroke="currentColor" stroke-width="2.1" fill="none" stroke-linecap="round"/><path d="M14 14l4 2-2 4" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round"/>',
  tectonic_wall: '<rect x="5" y="6" width="14" height="12" stroke="currentColor" stroke-width="1.9" fill="none"/><path d="M5 12h14M10 6v6M15 12v6" stroke="currentColor" stroke-width="1.8"/>',
  overclock_surge: '<path d="M13 3L5 14h6l-1 7 9-11h-6l0-7z" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linejoin="round"/>',
  vortex_swap: '<circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M5 12a7 7 0 0 1 12-4.8M19 12a7 7 0 0 1-12 4.8" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round"/>',
};

const RUNE_ICONS: Record<RuneId, string> = {
  impact_rune: '<path d="M14 2L6 13h6l-1 9 8-11h-6l1-9z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
  edge_runner: '<path d="M4 18h5v-5h5V8h6M16 5l4 3-3 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  scavenger: '<path d="M6 5v7a6 6 0 0 0 12 0V5M4 5h4M16 5h4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
};

const VOXEL_RUNNER_SVG = `
<svg class="forge-runner-svg" viewBox="0 0 120 180" shape-rendering="crispEdges" aria-hidden="true">
  <!-- Hair -->
  <rect x="20" y="10" width="80" height="22" fill="#2b1b12"/>
  <rect x="20" y="30" width="80" height="6" fill="#3a2518"/>
  <!-- Head -->
  <rect x="24" y="32" width="72" height="44" fill="#f3cbb0"/>
  <rect x="36" y="48" width="9" height="9" fill="#18120f"/>
  <rect x="75" y="48" width="9" height="9" fill="#18120f"/>
  <rect x="48" y="64" width="24" height="5" fill="#7c362c"/>
  <!-- Shirt torso -->
  <rect x="24" y="76" width="72" height="54" fill="#f4efe6"/>
  <rect x="57" y="78" width="6" height="36" fill="#67b7f7"/>
  <polygon points="57,114 63,114 60,121" fill="#67b7f7"/>
  <!-- Arms -->
  <rect x="8" y="78" width="16" height="40" fill="#f4efe6"/>
  <rect x="96" y="78" width="16" height="40" fill="#f4efe6"/>
  <!-- Hands -->
  <rect x="8" y="118" width="16" height="16" fill="#f3cbb0"/>
  <rect x="96" y="118" width="16" height="16" fill="#f3cbb0"/>
  <!-- Legs -->
  <rect x="30" y="130" width="26" height="32" fill="#f4efe6"/>
  <rect x="64" y="130" width="26" height="32" fill="#f4efe6"/>
  <!-- Shoes -->
  <rect x="28" y="160" width="28" height="14" fill="#2a3142"/>
  <rect x="64" y="160" width="28" height="14" fill="#2a3142"/>
</svg>`;

const LOCK_ICON_SVG = '<svg viewBox="0 0 24 24" class="rune-lock-svg" aria-hidden="true"><rect x="6" y="11" width="12" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const STAR_ICON_SVG = '<svg viewBox="0 0 24 24" class="prestige-star-svg" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.3l-5.9 3.2 1.2-6.5L2.5 9.4l6.6-.9L12 2.5z" fill="currentColor"/></svg>';
const FLAG_SVG = '<svg viewBox="0 0 42 54" class="prestige-flag-svg" aria-hidden="true"><rect x="34" y="2" width="3.5" height="52" fill="#f8fafc"/><path d="M34 5H4l8 9-8 9h30z" fill="#f5d96f" stroke="#c89f2c" stroke-width="1.5"/></svg>';

const MH_XP_ICON = `
<svg viewBox="0 0 48 48" class="mh-icon" aria-hidden="true">
  <polygon points="24,4 40,24 24,44 8,24" fill="#5ec26f" stroke="#16281c" stroke-width="3.2" stroke-linejoin="round"/>
  <polygon points="24,10 31,24 24,38 17,24" fill="#86efac" opacity="0.45"/>
</svg>`;

const MH_SP_ICON = `
<svg viewBox="0 0 48 48" class="mh-icon" aria-hidden="true">
  <polygon points="24,5 29.8,17.2 43,18.9 33.4,28.1 35.8,41.2 24,34.8 12.2,41.2 14.6,28.1 5,18.9 18.2,17.2" fill="#55a6f7" stroke="#16281c" stroke-width="3.2" stroke-linejoin="round"/>
  <polygon points="24,11 27.6,18.8 36,19.9 29.8,25.8 31.4,34.2 24,30" fill="#93c5fd" opacity="0.42"/>
</svg>`;

const MH_COIN_ICON = `
<svg viewBox="0 0 48 48" class="mh-icon" aria-hidden="true">
  <polygon points="16,6 32,6 42,16 42,32 32,42 16,42 6,32 6,16" fill="#f2c94c" stroke="#16281c" stroke-width="3.2" stroke-linejoin="round"/>
  <polygon points="18,10 30,10 38,18 38,30 30,38 18,38 10,30 10,18" fill="none" stroke="#c8961c" stroke-width="2"/>
  <rect x="20" y="15" width="8" height="18" rx="1.5" fill="#fff3b0" stroke="#16281c" stroke-width="2.8"/>
</svg>`;

const MH_MATERIAL_ICONS: Record<ThemeKey, string> = {
  // Full cylindrical wooden log (complete full-length log with bark grain and end-ring cap)
  forest: `
<svg viewBox="0 0 56 48" class="mh-icon is-wide" aria-hidden="true">
  <path d="M10,14 H44 C49,14 52,18.5 52,24 C52,29.5 49,34 44,34 H10 C5,34 3,29.5 3,24 C3,18.5 5,14 10,14 Z" fill="#9c6234" stroke="#16281c" stroke-width="3.2" stroke-linejoin="round"/>
  <line x1="12" y1="20" x2="29" y2="20" stroke="#16281c" stroke-width="2.4" stroke-linecap="round"/>
  <line x1="19" y1="27" x2="36" y2="27" stroke="#16281c" stroke-width="2.4" stroke-linecap="round"/>
  <line x1="9" y1="24" x2="15" y2="24" stroke="#6b3e1d" stroke-width="2" stroke-linecap="round"/>
  <ellipse cx="44" cy="24" rx="6.5" ry="10" fill="#d9a066" stroke="#16281c" stroke-width="3"/>
  <ellipse cx="44" cy="24" rx="3.2" ry="5" fill="none" stroke="#7c4a21" stroke-width="2"/>
  <circle cx="44" cy="24" r="1.2" fill="#5c3416"/>
</svg>`,
  slate: `
<svg viewBox="0 0 48 48" class="mh-icon" aria-hidden="true">
  <polygon points="18,6 34,8 40,22 30,42 12,38 8,20" fill="#60a5fa" stroke="#16281c" stroke-width="3.2" stroke-linejoin="round"/>
  <path d="M18,16 H28 V24 M22,24 V34" fill="none" stroke="#e0f2fe" stroke-width="2.8" stroke-linecap="round"/>
</svg>`,
  sunset: `
<svg viewBox="0 0 48 48" class="mh-icon" aria-hidden="true">
  <path d="M24,5 C28,14 38,18 38,29 C38,37 32,43 24,43 C16,43 10,37 10,29 C10,21 17,17 19,12 C21,16 23,14 24,5 Z" fill="#fb923c" stroke="#16281c" stroke-width="3.2" stroke-linejoin="round"/>
  <path d="M24,18 C27,23 31,26 31,32 C31,36 28,39 24,39 C20,39 17,36 17,32 C17,27 21,24 24,18 Z" fill="#fde047" stroke="#16281c" stroke-width="2.2"/>
</svg>`,
  office: `
<svg viewBox="0 0 48 48" class="mh-icon" aria-hidden="true">
  <path d="M20,6 H28 L30,11 L35,13 L40,10 L44,15 L41,20 L42,26 L44,31 L39,36 L34,33 L29,36 L28,42 H20 L19,36 L14,33 L9,36 L4,31 L7,26 L6,20 L4,15 L8,10 L13,13 L18,11 Z" fill="#eab308" stroke="#16281c" stroke-width="3" stroke-linejoin="round"/>
  <circle cx="24" cy="24" r="7" fill="#f5f1e6" stroke="#16281c" stroke-width="3"/>
</svg>`,
  city: `
<svg viewBox="0 0 48 48" class="mh-icon" aria-hidden="true">
  <polygon points="24,5 40,14 40,34 24,43 8,34 8,14" fill="#a855f7" stroke="#16281c" stroke-width="3.2" stroke-linejoin="round"/>
  <polygon points="24,13 33,18.5 33,29.5 24,35 15,29.5 15,18.5" fill="#e879f9" stroke="#16281c" stroke-width="2.4"/>
  <circle cx="24" cy="24" r="3.5" fill="#fff"/>
</svg>`,
};

const COSMETIC_ICONS: Record<CosmeticCategory, string> = {
  crown: '<path d="M4 17L6 8l4 4 2-5 2 5 4-4 2 9H4z" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linejoin="round"/>',
  trail: '<path d="M4 16l5-5 3 3 8-8M14 6h6v6" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  stamp: '<circle cx="12" cy="12" r="7" stroke="currentColor" stroke-width="1.9" stroke-dasharray="3 2" fill="none"/><path d="M9 9l6 6M15 9l-6 6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
};

function fmtCountdown(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function getArenaThumbUrl(theme: string): string | null {
  const urls = (window as unknown as { __arenaThumbUrls?: Record<string, string> }).__arenaThumbUrls;
  return urls && urls[theme] ? urls[theme] : null;
}

export interface ProgressionHudCallbacks {
  onToast: (msg: string) => void;
  requireUsername: () => boolean;
  onSnapshotUpdated: (snapshot: ProgressionSnapshot) => void;
}

export class ProgressionController {
  private callbacks: ProgressionHudCallbacks;
  private modal: HTMLElement | null;
  private bodyEl: HTMLElement | null;
  private activeTab: ProgTab = 'bounties';
  private forgeSub: ForgeSubTab = 'armor';
  private snapshot: ProgressionSnapshot | null = null;
  private serverOffsetMs = 0;
  private lastEpoch = -1;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private secretToastTimer: ReturnType<typeof setTimeout> | null = null;
  private openedCrateMatchIds = new Set<string>();

  constructor(callbacks: ProgressionHudCallbacks) {
    this.callbacks = callbacks;
    this.modal = document.getElementById('progression-modal');
    this.bodyEl = document.getElementById('prog-modal-body');

    this.bindEvents();
    this.startDropTicker();
  }

  getSnapshot(): ProgressionSnapshot | null {
    return this.snapshot;
  }

  getEngineContext(): Partial<ProgressionEngineContext> {
    if (!this.snapshot) {
      const drop = getWorldDropEvent(Date.now() + this.serverOffsetMs);
      return { worldDropId: drop.id };
    }
    return {
      worldDropId: this.snapshot.worldDrop.id,
      equippedCrown: this.snapshot.equippedCrown,
      equippedTrail: this.snapshot.equippedTrail,
      equippedStamp: this.snapshot.equippedStamp,
      activeTrialCosmeticId: this.snapshot.activeTrialCosmeticId,
      isDailyWinner: this.snapshot.isDailyWinner,
      winStreak: this.snapshot.winStreak,
      mastery: this.snapshot.mastery,
      prestige: this.snapshot.prestige,
      skillLevels: this.snapshot.skillLevels,
      weaponGrades: this.snapshot.weaponGrades,
      combatModifiers: this.snapshot.combatModifiers,
    };
  }

  syncClockOffset(serverNowMs: number): void {
    this.serverOffsetMs = serverNowMs - Date.now();
    this.updateWorldDropPills();
  }

  isOpen(): boolean {
    return Boolean(this.modal?.classList.contains('open'));
  }

  open(tab: ProgTab = 'bounties'): void {
    this.activeTab = tab;
    this.modal?.classList.add('open');
    this.modal?.removeAttribute('inert');
    this.renderTabs();
    this.renderBody();
    void this.refreshFromServer();
  }

  close(): void {
    this.modal?.classList.remove('open');
    this.modal?.setAttribute('inert', '');
  }

  applySnapshot(snap: ProgressionSnapshot): void {
    this.snapshot = snap;
    this.lastEpoch = snap.worldDrop.epoch;
    this.updateBalancePills();
    this.updateWorldDropPills();
    this.callbacks.onSnapshotUpdated(snap);
    if (this.isOpen()) this.renderBody();
  }

  async refreshFromServer(): Promise<ProgressionSnapshot | null> {
    try {
      const res = await fetch(`/api/progression?_t=${Date.now()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; progression?: ProgressionSnapshot };
      if (data.ok && data.progression) {
        this.applySnapshot(data.progression);
        return data.progression;
      }
      return null;
    } catch {
      return null;
    }
  }

  private bindEvents(): void {
    document.getElementById('prog-close-btn')?.addEventListener('click', () => this.close());
    document.getElementById('btn-vault')?.addEventListener('click', () => this.open('bounties'));
    document.getElementById('menu-economy-bar')?.addEventListener('click', () => this.open('bounties'));
    document.getElementById('brawl-lobby-economy')?.addEventListener('click', (e) => {
      if ((e.currentTarget as HTMLButtonElement | null)?.disabled) return;
      if (document.getElementById('brawl-lobby-modal')?.classList.contains('is-queued')) return;
      this.open('bounties');
    });
    document.getElementById('menu-drop-bar')?.addEventListener('click', () => this.open('bounties'));

    document.querySelectorAll<HTMLButtonElement>('[data-prog-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.getAttribute('data-prog-tab') as ProgTab;
        if (!t) return;
        this.activeTab = t;
        this.renderTabs();
        this.renderBody();
      });
    });
  }

  private startDropTicker(): void {
    this.updateWorldDropPills();
    if (this.tickTimer !== null) return;
    this.tickTimer = setInterval(() => this.updateWorldDropPills(), 1000);
  }

  private updateWorldDropPills(): void {
    const nowMs = Date.now() + this.serverOffsetMs;
    const drop = getWorldDropEvent(nowMs);
    const timeStr = fmtCountdown(drop.secondsRemaining);
    const labelTitle = drop.label
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .replace(/\bSp\b/g, 'SP');

    document.querySelectorAll<HTMLElement>('[data-drop-pill]').forEach((el) => {
      el.textContent = `NEXT DROP · ${timeStr} · ${drop.label}`;
      el.title = drop.description;
      el.classList.toggle('is-rare', drop.isRare);
    });

    document.querySelectorAll<HTMLElement>('[data-menu-drop-label]').forEach((el) => {
      el.textContent = `Next drop: ${labelTitle}`;
    });
    document.querySelectorAll<HTMLElement>('[data-drop-clock]').forEach((el) => {
      el.textContent = timeStr;
    });
    document.querySelectorAll<HTMLElement>('[data-drop-sub]').forEach((el) => {
      el.textContent = `Next drop · ${labelTitle}`;
    });

    const menuDropEl = document.getElementById('menu-drop-bar');
    if (menuDropEl) {
      menuDropEl.classList.toggle('is-rare', drop.isRare);
      menuDropEl.title = drop.description;
    }

    if (this.lastEpoch !== -1 && drop.epoch !== this.lastEpoch) {
      this.lastEpoch = drop.epoch;
      void this.refreshFromServer();
    } else if (this.lastEpoch === -1) {
      this.lastEpoch = drop.epoch;
    }
  }

  private updateBalancePills(): void {
    const s = this.snapshot;
    const sp = s ? s.skillPoints : 3;
    const coins = s ? s.coins : 0;
    const lvl = s ? s.level : 1;
    const pct = s ? s.levelProgressPct : 0;
    const hasClaimableBounty = Boolean(s?.bounties?.some((b) => b.completed && !b.claimed));
    const vaultDot =
      s?.vaultReady || hasClaimableBounty
        ? '<span class="eco-dot" title="Daily Vault or Bounty Ready"></span>'
        : '';

    const menuHtml = `
      <span class="eco-chip eco-lvl"><strong>LV ${lvl}</strong></span>
      <span class="eco-xp-track wide"><span class="eco-xp-fill" style="width:${pct}%"></span></span>
      <span class="eco-chip eco-sp"><strong>${sp}</strong> SP</span>
      <span class="eco-chip eco-coins"><strong>${coins.toLocaleString()}</strong> Coins</span>
      ${vaultDot}
    `;
    const menuEl = document.getElementById('menu-economy-bar');
    if (menuEl) menuEl.innerHTML = menuHtml;

    const brawlEl = document.getElementById('brawl-lobby-economy');
    if (brawlEl) {
      brawlEl.innerHTML = `
        <span class="eco-chip eco-lvl"><strong>LV ${lvl}</strong></span>
        <span class="eco-xp-track"><span class="eco-xp-fill" style="width:${pct}%"></span></span>
        <span class="eco-chip eco-sp"><strong>${sp}</strong> SP</span>
        <span class="eco-chip eco-coins"><strong>${coins.toLocaleString()}</strong> COINS</span>
        ${vaultDot}
      `;
    }

    const vaultBtn = document.getElementById('btn-vault');
    if (vaultBtn) {
      vaultBtn.classList.toggle('is-ready', Boolean(s?.vaultReady || hasClaimableBounty));
    }
  }

  private renderTabs(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-prog-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-prog-tab') === this.activeTab);
    });
  }

  private renderBody(): void {
    if (!this.bodyEl) return;
    const s = this.snapshot;
    if (!s) {
      this.bodyEl.innerHTML = `<div class="prog-empty">Loading progression...</div>`;
      return;
    }
    if (this.activeTab === 'bounties') {
      this.renderBounties(s);
    } else if (this.activeTab === 'armory') {
      this.renderArmory(s);
    } else if (this.activeTab === 'forge') {
      this.renderForge(s);
    } else if (this.activeTab === 'mastery') {
      this.renderMastery(s);
    } else {
      this.renderPassport(s);
    }
  }

  private renderBounties(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const drop = s.worldDrop;
    const dropPretty = drop.label
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .replace(/\bSp\b/g, 'SP');

    const tilts = ['tilt-l', 'tilt-c', 'tilt-r'];
    const wantedCards = s.bounties
      .map((b, i) => {
        const claimable = b.completed && !b.claimed;
        const cardState = claimable ? ' claimable' : b.completed && b.claimed ? ' done' : '';
        const footerHtml = claimable
          ? `<button type="button" class="wanted-claim-btn" data-claim-bounty="${b.id}">COLLECT +${b.spReward} SP · +${b.coinReward} C</button>`
          : b.completed && b.claimed
            ? `<div class="wanted-prog">${b.progress} / ${b.target}</div>
               <div class="wanted-rew">Collected</div>
               <span class="wanted-stamp">COLLECTED</span>`
            : `<div class="wanted-prog">${b.progress} / ${b.target}</div>
               <div class="wanted-rew">+${b.spReward} SP · +${b.coinReward} C</div>`;
        return `
      <div class="wanted-card ${tilts[i % 3]}${cardState}">
        <span class="wanted-pin" aria-hidden="true"></span>
        <div class="wanted-head">WANTED</div>
        <div class="wanted-ico">
          <svg viewBox="0 0 24 24" aria-hidden="true">${BOUNTY_ICONS[b.metric] || BOUNTY_ICONS.ko}</svg>
        </div>
        <div class="wanted-title">${b.title}</div>
        ${footerHtml}
      </div>`;
      })
      .join('');

    const vaultAction = s.vaultClaimed
      ? `<div class="vault-claimed-bar">Vault claimed today — resets at UTC midnight</div>`
      : `<button type="button" class="vault-claim-wide" id="prog-claim-vault" ${s.vaultReady ? '' : 'disabled'}>Claim vault (+${DAILY_VAULT_SP_REWARD} SP · +${DAILY_VAULT_COIN_REWARD} C · Crate)</button>`;

    this.bodyEl.innerHTML = `
      <div class="striped-drop-banner${drop.isRare ? ' is-rare' : ''}">
        <div class="sdb-left">
          <div class="sdb-kicker">Active 5-min world drop</div>
          <div class="sdb-title">${drop.label}</div>
          <div class="sdb-desc">${drop.description}</div>
        </div>
        <div class="sdb-timer-box">
          <div class="sdb-timer-lbl" data-drop-sub>Next drop · ${dropPretty}</div>
          <div class="sdb-timer-val" data-drop-clock>${fmtCountdown(drop.secondsRemaining)}</div>
        </div>
      </div>

      <div class="prog-center-heading">DAILY MICRO-BOUNTIES</div>
      <div class="wanted-grid">${wantedCards}</div>

      <div class="prog-streak-row">
        <div class="prog-streak-card">
          <div class="prog-streak-kicker">Daily streak</div>
          <div class="prog-streak-big">${s.streak} DAY${s.streak === 1 ? '' : 'S'}</div>
          <div class="prog-streak-sub">${s.streakMultiplier.toFixed(1)}x SP &amp; Coins multiplier (max 1.5x)</div>
        </div>
        <div class="prog-streak-card">
          <div class="prog-streak-kicker">Streak freeze (${s.streakFreezes}/1)</div>
          <div class="prog-streak-sub">Automatically saves your streak if you miss 1 day.</div>
          <button type="button" class="prog-freeze-btn" id="prog-buy-freeze" ${
            s.streakFreezes >= 1 || s.coins < STREAK_FREEZE_COST ? 'disabled' : ''
          }>${s.streakFreezes >= 1 ? 'Freeze armed' : `Buy · ${STREAK_FREEZE_COST} coins`}</button>
        </div>
      </div>

      ${vaultAction}
    `;

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-claim-bounty]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bid = btn.getAttribute('data-claim-bounty') || '';
        if (bid) void this.claimBounty(bid);
      });
    });
    this.bodyEl.querySelector('#prog-claim-vault')?.addEventListener('click', () => void this.claimVault());
    this.bodyEl.querySelector('#prog-buy-freeze')?.addEventListener('click', () => void this.buyItem('streak_freeze'));
  }

  private renderArmory(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const trial = s.trialOffer;
    const trialActive = Boolean(trial && s.activeTrialCosmeticId === trial.id);
    const trialHtml = trial
      ? `
      <div class="striped-drop-banner armory-trial-banner">
        <div class="sdb-left">
          <div class="sdb-kicker">1-Match Free Trial</div>
          <div class="sdb-title">${trial.name}</div>
          <div class="sdb-desc">${trial.description}</div>
        </div>
        <button type="button" class="armory-trial-cta" id="prog-trial-btn" ${trialActive ? 'disabled' : ''}>
          ${trialActive ? 'TRIAL ACTIVE' : 'TRY FREE (1 MATCH)'}
        </button>
      </div>`
      : '';

    const categories: Array<{ key: CosmeticCategory; title: string; equipped: string | null }> = [
      { key: 'crown', title: '3D VOXEL CROWNS', equipped: s.equippedCrown },
      { key: 'trail', title: 'STREAK TRAILS', equipped: s.equippedTrail },
      { key: 'stamp', title: 'RING-OUT STAMPS', equipped: s.equippedStamp },
    ];

    const groupsHtml = categories
      .map((cat) => {
        const items = COSMETIC_CATALOG.filter((c) => c.category === cat.key);
        const cards = items
          .map((c) => {
            const owned = s.ownedCosmetics.includes(c.id);
            const eq = cat.equipped === c.id;
            const isTrial = s.activeTrialCosmeticId === c.id;
            let btnHtml = '';
            if (owned) {
              btnHtml = eq
                ? `<button type="button" class="armory-act-btn is-eq" data-prog-equip="${c.category}|">Unequip</button>`
                : `<button type="button" class="armory-act-btn" data-prog-equip="${c.category}|${c.id}">Equip</button>`;
            } else {
              btnHtml = `<button type="button" class="armory-act-btn" data-prog-buy="${c.id}" ${s.coins < c.cost ? 'disabled' : ''}>Buy · ${c.cost} C</button>`;
            }
            return `
            <div class="armory-item-card${eq || isTrial ? ' is-active' : ''}">
              <div class="oct-badge-wrap">
                <div class="oct-badge" style="background:${c.colorHex}">
                  <div class="oct-badge-inner">
                    <svg viewBox="0 0 24 24" style="color:${c.colorHex}" aria-hidden="true">${COSMETIC_ICONS[c.category]}</svg>
                  </div>
                </div>
                <span class="oct-tier-pill rarity-${c.rarity}">${isTrial ? 'Trial' : c.rarity}</span>
              </div>
              <div class="armory-item-name">${c.name}</div>
              ${btnHtml}
            </div>`;
          })
          .join('');
        return `<div class="prog-center-heading">${cat.title}</div><div class="armory-grid">${cards}</div>`;
      })
      .join('');

    this.bodyEl.innerHTML = `${trialHtml}${groupsHtml}`;
    this.bodyEl.querySelector('#prog-trial-btn')?.addEventListener('click', () => void this.activateTrial());
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-prog-buy]').forEach((btn) => {
      btn.addEventListener('click', () => void this.buyItem(btn.getAttribute('data-prog-buy') || ''));
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-prog-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [cat, id] = (btn.getAttribute('data-prog-equip') || '').split('|');
        void this.equipCosmetic(cat as CosmeticCategory, id || null);
      });
    });
  }

  private renderForge(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const subTabsHtml = (
      [
        ['armor', 'Armor'],
        ['weapons', 'Weapons'],
        ['runes', 'Runes'],
        ['prestige', 'Prestige'],
      ] as Array<[ForgeSubTab, string]>
    )
      .map(
        ([k, lbl]) =>
          `<button type="button" class="forge-sub-btn${this.forgeSub === k ? ' active' : ''}" data-forge-sub="${k}">${lbl}</button>`,
      )
      .join('');

    let innerHtml = '';
    if (this.forgeSub === 'armor') {
      const buildArmorCard = (slot: ArmorSlotId) => {
        const meta = ARMOR_SLOT_META[slot];
        const st = s.armor[slot];
        const curIdx = getArmorGradeIndex(st.grade);
        const isMax = curIdx >= ARMOR_GRADES.length - 1;
        const nextGrade = isMax ? st.grade : ARMOR_GRADES[curIdx + 1];
        const cost = getArmorGradeCost(nextGrade);
        const mat = ARENA_MATERIALS[meta.theme];
        const haveMat = s.materials[meta.theme][cost.materialGrade];
        const canUp = !isMax && s.coins >= cost.coins && haveMat >= cost.materialCount;
        const subLbl = st.substat
          ? ARMOR_SUBSTATS.find((x) => x.id === st.substat)?.label ?? st.substat
          : curIdx >= 2
            ? 'Ready to roll'
            : 'Unlocks at Tempered';
        const canReroll = curIdx >= 2 && s.coins >= ARMOR_REROLL_COST;
        return `
        <div class="forge-bp-card grade-${st.grade}">
          <div class="forge-card-head">
            <strong>${meta.name}</strong>
            <span class="forge-grade-pill">${ARMOR_GRADE_LABELS[st.grade]}</span>
          </div>
          <div class="forge-card-sub">${meta.label} · ${meta.desc}</div>
          <div class="forge-substat">Substat: <strong>${subLbl}</strong></div>
          <div class="forge-actions">
            ${
              isMax
                ? '<span class="prog-badge done">MYTHIC MAX</span>'
                : `<button type="button" class="armory-act-btn forge-bp-btn" data-armor-up="${slot}" ${canUp ? '' : 'disabled'}>Grade Up · ${cost.coins} C · ${cost.materialCount} ${cost.materialGrade} ${mat.name}</button>`
            }
            <button type="button" class="armory-act-btn forge-bp-btn is-sec" data-armor-reroll="${slot}" ${canReroll ? '' : 'disabled'}>Reroll · ${ARMOR_REROLL_COST} C</button>
          </div>
        </div>`;
      };
      innerHtml = `
        <div class="forge-blueprint-stage">
          <svg class="forge-bp-lines" viewBox="0 0 1000 420" preserveAspectRatio="none" aria-hidden="true">
            <polyline points="295,88 395,88 452,208" fill="none" stroke="rgba(226,232,240,0.78)" stroke-width="2" stroke-dasharray="6 6"/>
            <polyline points="705,88 575,88 525,180" fill="none" stroke="rgba(226,232,240,0.78)" stroke-width="2" stroke-dasharray="6 6"/>
            <polyline points="295,305 405,305 462,218" fill="none" stroke="rgba(226,232,240,0.78)" stroke-width="2" stroke-dasharray="6 6"/>
            <polyline points="705,305 568,305 518,286" fill="none" stroke="rgba(226,232,240,0.78)" stroke-width="2" stroke-dasharray="6 6"/>
          </svg>
          <div class="forge-bp-col">
            ${buildArmorCard('gauntlets')}
            ${buildArmorCard('core')}
          </div>
          <div class="forge-bp-center">
            ${VOXEL_RUNNER_SVG}
            <div class="forge-bp-caption">RUNNER CHASSIS &amp; ARMOR</div>
          </div>
          <div class="forge-bp-col">
            ${buildArmorCard('chestplate')}
            ${buildArmorCard('boots')}
          </div>
        </div>`;
    } else if (this.forgeSub === 'weapons') {
      const matRows = THEME_KEYS.map((theme) => {
        const m = ARENA_MATERIALS[theme];
        const inv = s.materials[theme];
        return `
        <div class="forge-mat-bin">
          <div class="forge-mat-stacks" style="--mat-col:${m.colorHex}" aria-hidden="true">
            <span class="fms-b s1"></span>
            <span class="fms-b s2"></span>
            <span class="fms-b s3"></span>
            <span class="fms-b s4"></span>
          </div>
          <div class="forge-mat-box">
            <div class="forge-mat-name">${m.name}</div>
            <div class="forge-mat-counts">Scrap <strong>${inv.scrap}</strong> · Refined <strong>${inv.refined}</strong> · Pristine <strong>${inv.pristine}</strong></div>
            <div class="forge-mat-btns">
              <button type="button" class="forge-bin-btn" data-refine="${theme}|scrap" ${inv.scrap >= REFINE_RATIO ? '' : 'disabled'}>5→1 Refined</button>
              <button type="button" class="forge-bin-btn" data-refine="${theme}|refined" ${inv.refined >= REFINE_RATIO ? '' : 'disabled'}>5→1 Pristine</button>
            </div>
          </div>
        </div>`;
      }).join('');

      const roman = ['I', 'II', 'III', 'IV', 'V'];
      const wCards = (Object.keys(BRAWL_WEAPONS) as BrawlWeaponId[])
        .map((wId) => {
          const def = BRAWL_WEAPONS[wId];
          const g = s.weaponGrades[wId] ?? 1;
          const isMax = g >= 5;
          const nextG = Math.min(5, g + 1) as WeaponGrade;
          const cost = getWeaponGradeCost(nextG);
          const theme = WEAPON_FORGE_THEME[wId];
          const mat = ARENA_MATERIALS[theme];
          const canUp = !isMax && s.coins >= cost.coins && s.materials[theme][cost.materialGrade] >= cost.materialCount;
          return `
          <div class="forge-hang-tag">
            <div class="forge-peg-hole" aria-hidden="true"></div>
            <div class="forge-tag-title">${def.name}</div>
            <div class="forge-tag-grade">${roman[g - 1]}</div>
            <div class="forge-tag-mat" style="border-bottom-color:${mat.colorHex}">Uses ${mat.name}</div>
            ${
              isMax
                ? '<span class="prog-badge done">GRADE V MAX</span>'
                : `<button type="button" class="forge-tag-btn" data-weapon-up="${wId}" ${canUp ? '' : 'disabled'}>Forge Grade ${roman[nextG - 1]}<br/><span>${cost.coins} C · ${cost.materialCount} ${cost.materialGrade}</span></button>`
            }
          </div>`;
        })
        .join('');

      innerHtml = `
        <div class="forge-ws-heading">Arena materials (5→1 refine)</div>
        <div class="forge-mat-bins">${matRows}</div>
        <div class="forge-ws-heading">Weapon forge (Grade I → V)</div>
        <div class="forge-pegboard">
          <div class="forge-peg-grid">${wCards}</div>
        </div>
      `;
    } else if (this.forgeSub === 'runes') {
      const socketsHtml = RUNE_SOCKET_UNLOCK_LEVELS.map((reqLvl, idx) => {
        const unlocked = idx < s.unlockedRuneSockets;
        const eq = s.equippedRunes[idx];
        const eqDef = eq ? RUNE_DEFS[eq] : null;
        return `
        <div class="forge-oct-slot-wrap">
          <div class="forge-oct-slot${unlocked ? (eqDef ? ' filled' : ' open') : ' locked'}"${eqDef ? ` style="color:${eqDef.colorHex}"` : ''}>
            <div class="forge-oct-inner">
              ${
                eqDef
                  ? `<svg viewBox="0 0 24 24" class="rune-sock-svg" aria-hidden="true">${RUNE_ICONS[eqDef.id]}</svg>`
                  : unlocked
                    ? '<span class="rune-open-plus">+</span>'
                    : LOCK_ICON_SVG
              }
            </div>
          </div>
          <div class="forge-oct-lbl">SOCKET ${idx + 1} · ${eqDef ? eqDef.name.toUpperCase() : unlocked ? 'OPEN' : `LV ${reqLvl}`}</div>
          ${eqDef ? `<button type="button" class="forge-mini-btn" data-rune-unequip="${idx}">Remove</button>` : ''}
        </div>`;
      }).join('');

      const runeCards = RUNE_IDS.map((rid) => {
        const def = RUNE_DEFS[rid];
        const owned = s.ownedRunes.includes(rid);
        const eqIdx = s.equippedRunes.indexOf(rid);
        const mat = ARENA_MATERIALS[def.theme];
        const canCraft = !owned && s.coins >= def.craftCoins && s.materials[def.theme][def.materialGrade] >= def.materialCount;
        const openSocketIdx = s.equippedRunes.findIndex((x, i) => !x && i < s.unlockedRuneSockets);
        return `
        <div class="forge-monolith${eqIdx >= 0 ? ' is-eq' : ''}">
          <div class="forge-mono-icon" style="color:${def.colorHex}">
            <svg viewBox="0 0 24 24" aria-hidden="true">${RUNE_ICONS[rid]}</svg>
          </div>
          <div class="forge-mono-title" style="color:${def.colorHex}">${def.name}</div>
          <div class="forge-mono-desc">${def.description}</div>
          <div class="forge-mono-status">${owned ? (eqIdx >= 0 ? `Socket ${eqIdx + 1}` : 'Owned') : 'Uncrafted'}</div>
          ${
            !owned
              ? `<button type="button" class="forge-mono-btn" data-rune-craft="${rid}" ${canCraft ? '' : 'disabled'}>Craft · ${def.craftCoins} C</button>`
              : eqIdx >= 0
                ? `<button type="button" class="forge-mono-btn is-eq" data-rune-unequip="${eqIdx}">Unsocket</button>`
                : `<button type="button" class="forge-mono-btn" data-rune-equip="${openSocketIdx >= 0 ? openSocketIdx : 0}|${rid}" ${openSocketIdx >= 0 ? '' : 'disabled'}>${openSocketIdx >= 0 ? `Socket ${openSocketIdx + 1}` : 'No Open Socket'}</button>`
          }
          <div class="forge-mono-cost">${def.materialCount} ${def.materialGrade} ${mat.name}</div>
        </div>`;
      }).join('');

      innerHtml = `
        <div class="forge-altar-frame">
          <div class="forge-rune-altar">
            <div class="forge-altar-title">RUNE SOCKETS (${s.unlockedRuneSockets}/3 OPEN)</div>
            <div class="forge-oct-row">${socketsHtml}</div>
          </div>
        </div>
        <div class="forge-mono-grid">${runeCards}</div>
      `;
    } else {
      const clampedLvl = Math.max(1, Math.min(PRESTIGE_LEVEL_REQ, s.level));
      const stepsHtml = Array.from({ length: PRESTIGE_LEVEL_REQ }, (_, idx) => {
        const stepNum = idx + 1;
        const isDone = stepNum <= s.level;
        const isCur = stepNum === clampedLvl;
        const isTop = stepNum === PRESTIGE_LEVEL_REQ;
        const hPct = 14 + Math.round((idx / (PRESTIGE_LEVEL_REQ - 1)) * 86);
        const cls = ['p-step', isDone ? 'done' : '', isTop ? 'goal' : '', isCur ? 'cur' : '']
          .filter(Boolean)
          .join(' ');
        return `
        <div class="${cls}" style="height:${hPct}%" title="Level ${stepNum}">
          ${isCur ? `<div class="p-step-runner">${VOXEL_RUNNER_SVG}</div>` : ''}
          ${isTop ? `<div class="p-step-flag">${FLAG_SVG}</div>` : ''}
          <span class="p-step-cap"></span>
        </div>`;
      }).join('');

      innerHtml = `
        <div class="forge-prestige-panel">
          <div class="forge-prestige-head">
            <div class="fp-kicker">Prestige / Ascension</div>
            <div class="fp-title">PRESTIGE ${s.prestige} / ${MAX_PRESTIGE}</div>
            <div class="fp-sub">Resets Account Level to 1 while keeping ALL gear, skills, cosmetics, materials, mastery &amp; runes.</div>
            <div class="fp-req">Requirement · LV ${s.level}/${PRESTIGE_LEVEL_REQ}</div>
          </div>
          <div class="forge-stairs" aria-label="Level ${s.level} of ${PRESTIGE_LEVEL_REQ} staircase">${stepsHtml}</div>
          <div class="forge-prestige-cards">
            <div class="forge-star-card is-silver${s.prestige >= 1 ? ' is-done' : ''}">
              <div class="fsc-star">${STAR_ICON_SVG}</div>
              <div class="fsc-body">
                <div class="fsc-title">Prestige I · ${s.prestige >= 1 ? 'ACTIVE' : `LV ${PRESTIGE_LEVEL_REQ}`}</div>
                <div class="fsc-desc">Permanently unlocks +1 Extra Skill Slot (Slot [4]) across Skill Tree, Brawl Lobby, HUD dial, and keybind 4 + Silver Star badge.</div>
              </div>
            </div>
            <div class="forge-star-card is-gold${s.prestige >= 2 ? ' is-done' : ''}">
              <div class="fsc-star">${STAR_ICON_SVG}</div>
              <div class="fsc-body">
                <div class="fsc-title">Prestige II · ${s.prestige >= 2 ? 'ACTIVE' : `LV ${PRESTIGE_LEVEL_REQ}`}</div>
                <div class="fsc-desc">Permanently grants +8% Pushback Tolerance (soft-capped at 24% with Chestplate) and +15% Coins &amp; Arena Material drops.</div>
              </div>
            </div>
          </div>
          <button type="button" class="forge-ascend-bar" id="prog-ascend-btn" ${s.canAscend ? '' : 'disabled'}>
            ${s.prestige >= MAX_PRESTIGE ? 'Max Prestige Reached (II)' : s.canAscend ? `ASCEND TO PRESTIGE ${s.prestige + 1}` : `Reach Level ${PRESTIGE_LEVEL_REQ} to Ascend`}
          </button>
        </div>
      `;
    }

    this.bodyEl.innerHTML = `<div class="forge-sub-bar">${subTabsHtml}</div>${innerHtml}`;

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-forge-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.forgeSub = btn.getAttribute('data-forge-sub') as ForgeSubTab;
        this.renderForge(s);
      });
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-armor-up]').forEach((btn) => {
      btn.addEventListener('click', () => void this.forgePost('/api/progression/armor/upgrade', { slot: btn.getAttribute('data-armor-up') as ArmorSlotId }, 'Armor upgraded!'));
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-armor-reroll]').forEach((btn) => {
      btn.addEventListener('click', () => void this.forgePost('/api/progression/armor/reroll', { slot: btn.getAttribute('data-armor-reroll') as ArmorSlotId }, 'Substat rerolled!'));
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-refine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [theme, fromGrade] = (btn.getAttribute('data-refine') || '').split('|');
        void this.forgePost('/api/progression/materials/refine', { theme: theme as ThemeKey, fromGrade: fromGrade as MaterialGrade }, 'Materials refined!');
      });
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-weapon-up]').forEach((btn) => {
      btn.addEventListener('click', () => void this.forgePost('/api/progression/weapon/upgrade', { weaponId: btn.getAttribute('data-weapon-up') as BrawlWeaponId }, 'Weapon graded up!'));
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-rune-craft]').forEach((btn) => {
      btn.addEventListener('click', () => void this.forgePost('/api/progression/rune/craft', { runeId: btn.getAttribute('data-rune-craft') as RuneId }, 'Rune crafted!'));
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-rune-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [idxStr, rid] = (btn.getAttribute('data-rune-equip') || '').split('|');
        void this.forgePost('/api/progression/rune/equip', { socketIndex: Number(idxStr), runeId: rid as RuneId }, 'Rune equipped!');
      });
    });
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-rune-unequip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void this.forgePost('/api/progression/rune/equip', { socketIndex: Number(btn.getAttribute('data-rune-unequip')), runeId: null }, 'Rune removed.');
      });
    });
    this.bodyEl.querySelector('#prog-ascend-btn')?.addEventListener('click', () => {
      void this.forgePost('/api/progression/prestige/ascend', {}, 'Ascended! Prestige bonus unlocked!');
    });
  }

  private async forgePost(url: string, body: Record<string, unknown>, okMsg: string): Promise<void> {
    if (!this.callbacks.requireUsername()) return;
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; snapshot?: ProgressionSnapshot };
      if (!res.ok || !data.ok || !data.snapshot) {
        this.callbacks.onToast(data.error || 'Action failed.');
        return;
      }
      this.applySnapshot(data.snapshot);
      this.callbacks.onToast(okMsg);
    } catch {
      this.callbacks.onToast('Network error.');
    }
  }

  private renderMastery(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const entries = Object.values(s.mastery);
    const renderOctGrid = (kind: 'skill' | 'weapon', title: string, accent: 'gold' | 'cyan') => {
      const list = entries
        .filter((m) => m.kind === kind)
        .map((m) => {
          const name =
            kind === 'skill'
              ? BRAWL_SKILLS[m.id as BrawlSkillId]?.name ?? m.id
              : BRAWL_WEAPONS[m.id as BrawlWeaponId]?.name ?? m.id;
          const svg =
            kind === 'skill'
              ? SKILL_ICONS[m.id] ?? SKILL_ICONS.hulk_leap
              : WEAPON_ICONS[m.id] ?? WEAPON_ICONS.rocket_launcher;
          const filledSegs = Math.round((m.progressPct / 100) * 4);
          const segsHtml = [0, 1, 2, 3]
            .map((idx) => `<span class="mast-seg${idx < filledSegs ? ' on' : ''}"></span>`)
            .join('');
          const tierLabel = m.label.charAt(0) + m.label.slice(1).toLowerCase();
          return `
          <div class="mast-oct-card tier-${m.tier}">
            <div class="oct-badge-wrap">
              <div class="oct-badge is-${accent}">
                <div class="oct-badge-inner">
                  <svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>
                </div>
              </div>
              <span class="oct-tier-pill tier-${m.tier}">${tierLabel}</span>
            </div>
            <div class="mast-oct-name">${name}</div>
            <div class="mast-segs is-${accent}">${segsHtml}</div>
            <div class="mast-oct-uses">${m.nextThreshold ? `${m.points} / ${m.nextThreshold} uses` : `${m.points} uses · MAX`}</div>
          </div>`;
        })
        .join('');
      return `<div class="prog-center-heading">${title}</div><div class="mast-oct-grid is-${kind}">${list}</div>`;
    };
    this.bodyEl.innerHTML =
      renderOctGrid('weapon', 'WEAPON MASTERY', 'gold') +
      renderOctGrid('skill', 'BRAWL SKILLS', 'cyan');
  }

  private renderPassport(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const stampedCount = s.passport.filter((p) => p.stamped).length;
    const stampsHtml = s.passport
      .map((p) => {
        const thumbUrl = getArenaThumbUrl(p.theme);
        const bgStyle = thumbUrl ? `background-image:url('${thumbUrl}')` : '';
        return `
        <div class="pass-arena-item${p.stamped ? ' is-stamped' : ''}">
          <div class="pass-arena-ring">
            <div class="pass-arena-disc" style="${bgStyle}">
              ${p.stamped ? '<span class="pass-ink-stamp">STAMPED</span>' : ''}
            </div>
          </div>
          <div class="pass-arena-name">${THEME_NAMES[p.theme] ?? p.theme.toUpperCase()}</div>
          <div class="pass-arena-meta">${p.stamped ? 'Stamped' : 'Open'} · ${p.runs} runs · ${p.wins} wins</div>
          <div class="pass-arena-meta">Best ${p.bestScore.toLocaleString()}</div>
        </div>`;
      })
      .join('');

    const unlockedMap = new Map(s.secretAchievements.map((a) => [a.id, a]));
    const secretsHtml = SECRET_ACHIEVEMENT_IDS.map((id) => {
      const a = unlockedMap.get(id);
      if (!a) {
        return `
        <div class="pass-secret-item is-locked">
          <div class="pass-wax-seal">???</div>
          <div class="pass-secret-meta">Hidden until discovered in battle.</div>
        </div>`;
      }
      return `
      <div class="pass-secret-item is-unlocked">
        <div class="pass-wax-seal unlocked">OK</div>
        <div class="pass-secret-name">${a.name}</div>
        <div class="pass-secret-meta">${a.description}</div>
        <div class="pass-secret-rew">+${a.spReward} SP · +${a.coinReward} C</div>
      </div>`;
    }).join('');

    this.bodyEl.innerHTML = `
      <div class="passport-book">
        <div class="passport-page">
          <div class="passport-page-title">ARENA PASSPORT ${stampedCount}/5</div>
          <div class="pass-arena-grid">${stampsHtml}</div>
        </div>
        <div class="passport-spine" aria-hidden="true"></div>
        <div class="passport-page">
          <div class="passport-page-title">SECRET ACHIEVEMENTS ${s.secretAchievements.length}/${SECRET_ACHIEVEMENT_IDS.length}</div>
          <div class="pass-secret-grid">${secretsHtml}</div>
        </div>
      </div>
    `;
  }

  private async claimBounty(bountyId: string): Promise<void> {
    if (!this.callbacks.requireUsername()) return;
    const res = await fetch('/api/progression/claim-bounty', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bountyId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      spDelta?: number;
      coinsDelta?: number;
      snapshot?: ProgressionSnapshot;
    };
    if (!res.ok || !data.ok || !data.snapshot) {
      this.callbacks.onToast(data.error || 'Could not collect bounty.');
      return;
    }
    this.applySnapshot(data.snapshot);
    this.callbacks.onToast(`Bounty collected! +${data.spDelta ?? 0} SP · +${data.coinsDelta ?? 0} C`);
  }

  private async claimVault(): Promise<void> {
    if (!this.callbacks.requireUsername()) return;
    const res = await fetch('/api/progression/claim-vault', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      spDelta?: number;
      coinsDelta?: number;
      crate?: CrateRewardResult;
      snapshot?: ProgressionSnapshot;
    };
    if (!res.ok || !data.ok || !data.snapshot) {
      this.callbacks.onToast(data.error || 'Could not claim Daily Vault.');
      return;
    }
    this.applySnapshot(data.snapshot);
    const spTotal = data.spDelta ?? DAILY_VAULT_SP_REWARD;
    const coinTotal = data.coinsDelta ?? DAILY_VAULT_COIN_REWARD;
    if (data.crate) {
      this.openCrateCeremony(data.crate, {
        title: 'DAILY VAULT UNLOCKED',
        spBonus: Math.max(0, spTotal - data.crate.spDelta),
        coinsBonus: Math.max(0, coinTotal - data.crate.coinsDelta),
      });
    } else {
      this.callbacks.onToast(`Vault claimed! +${spTotal} SP · +${coinTotal} C`);
    }
  }

  openCrateCeremony(
    crate: CrateRewardResult,
    extraBanner?: {
      title: string;
      spBonus?: number;
      coinsBonus?: number;
      materials?: MaterialDropEntry[];
    },
    _autoStart = false,
  ): void {
    document.getElementById('crate-ceremony-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'crate-ceremony-overlay';
    overlay.className = `crate-ceremony tier-${crate.tier}`;

    const tierPalettes: Record<
      CrateRewardResult['tier'],
      { band: number; bandCss: string; accent: string; glowHex: number }
    > = {
      common: { band: 0x94a3b8, bandCss: '#94a3b8', accent: '#cbd5e1', glowHex: 0xcbd5e1 },
      rare: { band: 0x38bdf8, bandCss: '#38bdf8', accent: '#7dd3fc', glowHex: 0x38bdf8 },
      epic: { band: 0x7c4dff, bandCss: '#7c4dff', accent: '#c4b5fd', glowHex: 0x8b5cf6 },
      secret: { band: 0xfacc15, bandCss: '#facc15', accent: '#fef08a', glowHex: 0xfacc15 },
    };
    const matColors: Record<ThemeKey, number> = {
      slate: 0x38bdf8,
      forest: 0xb45309,
      sunset: 0xea580c,
      office: 0xeab308,
      city: 0xa855f7,
    };
    const tierPal = tierPalettes[crate.tier];
    const rarityTitle = crate.tier.charAt(0).toUpperCase() + crate.tier.slice(1);
    const tierKicker = extraBanner?.title
      ? `${extraBanner.title} · ${crate.tier.toUpperCase()} CRATE`
      : `${crate.tier.toUpperCase()} CRATE`;

    const primaryMat = crate.materialDrop ?? extraBanner?.materials?.[0] ?? null;
    const totalCoins = crate.coinsDelta + (extraBanner?.coinsBonus ?? 0);
    const totalSp = crate.spDelta + (extraBanner?.spBonus ?? 0);
    const revealHeadline = crate.label;

    const lootTiles: string[] = [];
    lootTiles.push(
      `<div class="cc-loot-tile" style="--stagger:${lootTiles.length}"><div class="cc-loot-val">+${totalCoins}</div><div class="cc-loot-lbl">Coins</div></div>`,
    );
    if (totalSp > 0) {
      lootTiles.push(
        `<div class="cc-loot-tile" style="--stagger:${lootTiles.length}"><div class="cc-loot-val">+${totalSp}</div><div class="cc-loot-lbl">SP</div></div>`,
      );
    }
    if (primaryMat) {
      const matLabel =
        primaryMat.grade && primaryMat.grade !== 'scrap'
          ? `${primaryMat.grade.charAt(0).toUpperCase() + primaryMat.grade.slice(1)} ${primaryMat.name}`
          : primaryMat.name;
      lootTiles.push(
        `<div class="cc-loot-tile" style="--stagger:${lootTiles.length}"><div class="cc-loot-val">+${primaryMat.amount}</div><div class="cc-loot-lbl">${matLabel}</div></div>`,
      );
    }
    lootTiles.push(
      `<div class="cc-loot-tile" style="--stagger:${lootTiles.length}"><div class="cc-loot-val">${rarityTitle}</div><div class="cc-loot-lbl">Crate</div></div>`,
    );
    if (crate.streakFreezeGranted) {
      lootTiles.push(
        `<div class="cc-loot-tile" style="--stagger:${lootTiles.length}"><div class="cc-loot-val">+1</div><div class="cc-loot-lbl">Freeze</div></div>`,
      );
    }

    overlay.innerHTML = `
      <div class="cc-backdrop" data-cc-close></div>
      <div class="cc-stage" role="dialog" aria-modal="true" aria-label="${crate.tier.toUpperCase()} CRATE">
        <button type="button" class="cc-collect-top" data-cc-close>Collect</button>
        <div class="cc-kicker">${tierKicker}</div>
        <div class="cc-headline" data-cc-headline>Smash it open</div>
        <div class="cc-pips" data-cc-pips aria-label="Hits remaining">
          <span class="cc-pip"></span>
          <span class="cc-pip"></span>
          <span class="cc-pip"></span>
        </div>

        <div class="cc-canvas-wrap" data-cc-smash title="Click crate to smash open">
          <svg class="cc-oct-bg" viewBox="0 0 320 220" aria-hidden="true">
            <polygon points="104,18 216,18 292,74 292,146 216,202 104,202 28,146 28,74" fill="none" stroke="rgba(160, 210, 175, 0.14)" stroke-width="2" stroke-dasharray="10 8"/>
          </svg>
          <canvas class="cc-canvas" width="440" height="310"></canvas>
        </div>

        <div class="cc-loot-panel">
          <div class="cc-loot-grid">${lootTiles.join('')}</div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const headlineEl = overlay.querySelector<HTMLElement>('[data-cc-headline]');
    const pipEls = Array.from(overlay.querySelectorAll<HTMLElement>('.cc-pip'));
    const canvas = overlay.querySelector<HTMLCanvasElement>('.cc-canvas');
    const smashWrap = overlay.querySelector<HTMLElement>('[data-cc-smash]');
    if (!canvas) return;

    const LOG_W = 440;
    const LOG_H = 310;
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(LOG_W, LOG_H, false);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.0;

    const scene = new THREE.Scene();
    const aspect = LOG_W / LOG_H;
    const frustum = 5.4;
    const cam = new THREE.OrthographicCamera(
      (-frustum * aspect) / 2,
      (frustum * aspect) / 2,
      frustum / 2,
      -frustum / 2,
      0.1,
      60,
    );
    cam.position.set(11.5, 9.8, 11.5);
    cam.lookAt(0, 0.85, 0);

    scene.add(new THREE.HemisphereLight(0xfef9ee, 0x1a2625, 0.88));
    const keyLight = new THREE.DirectionalLight(0xfff7e6, 0.92);
    keyLight.position.set(9, 17, 7);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.34);
    rimLight.position.set(-10, 7, -9);
    scene.add(rimLight);

    const coreLight = new THREE.PointLight(0xfde047, 0, 5.5);
    coreLight.position.set(0.35, 0.88, 0.15);
    scene.add(coreLight);

    const islandGroup = new THREE.Group();
    scene.add(islandGroup);

    // 6x6 checkerboard isometric grass island with soil underside
    const tileGeo = new THREE.BoxGeometry(0.68, 0.24, 0.68);
    const soilGeo = new THREE.BoxGeometry(0.68, 0.34, 0.68);
    const grassMatA = new THREE.MeshLambertMaterial({ color: 0x6abf4b });
    const grassMatB = new THREE.MeshLambertMaterial({ color: 0x52a63a });
    const soilMat = new THREE.MeshLambertMaterial({ color: 0x3a2a1e });
    for (let ix = 0; ix < 6; ix++) {
      for (let iz = 0; iz < 6; iz++) {
        const tx = (ix - 2.5) * 0.69;
        const tz = (iz - 2.5) * 0.69;
        const gTile = new THREE.Mesh(tileGeo, (ix + iz) % 2 === 0 ? grassMatA : grassMatB);
        gTile.position.set(tx, -0.12, tz);
        islandGroup.add(gTile);
        const sTile = new THREE.Mesh(soilGeo, soilMat);
        sTile.position.set(tx, -0.41, tz);
        islandGroup.add(sTile);
      }
    }

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0b1612,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(1.32, 24), shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.015;
    islandGroup.add(shadowDisc);

    // Wide rectangular overhanging-lid wooden chest built from fine voxel bricks
    const crateGroup = new THREE.Group();
    islandGroup.add(crateGroup);

    const V = 0.255;
    const brickGeo = new THREE.BoxGeometry(V * 0.99, V * 0.99, V * 0.99);
    const woodLidA = new THREE.MeshLambertMaterial({ color: 0xd9954d });
    const woodLidB = new THREE.MeshLambertMaterial({ color: 0xc8823c });
    const woodSideA = new THREE.MeshLambertMaterial({ color: 0x8f5b2e });
    const woodSideB = new THREE.MeshLambertMaterial({ color: 0x7b4c25 });
    const ironMat = new THREE.MeshLambertMaterial({ color: 0x2f231d });
    const bandMat = new THREE.MeshLambertMaterial({ color: tierPal.band });
    const goldMat = new THREE.MeshLambertMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.35 });

    // Glowing core box inside the broken chest
    const glowCoreMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0 });
    const glowCore = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.92, 1.12), glowCoreMat);
    glowCore.position.set(0, 0.62, 0);
    crateGroup.add(glowCore);

    interface VoxelBrick {
      mesh: THREE.Mesh;
      breakHit: 1 | 2 | 3;
      broken: boolean;
      colorHex: number;
    }
    const crateBricks: VoxelBrick[] = [];

    const nx = 8; // width along X (facing bottom-right)
    const ny = 6; // height
    const nz = 7; // depth along Z (facing bottom-left)
    for (let ix = 0; ix < nx; ix++) {
      for (let iy = 0; iy < ny; iy++) {
        for (let iz = 0; iz < nz; iz++) {
          const isLid = iy >= 4;
          const isOuterShell =
            ix === 0 || ix === nx - 1 || iy === 0 || iy === ny - 1 || iz === 0 || iz === nz - 1;
          if (!isOuterShell) continue;
          const isCornerX = ix === 0 || ix === nx - 1;
          const isCornerZ = iz === 0 || iz === nz - 1;
          const isCornerPillar = isCornerX && isCornerZ;
          const isBaseRail = iy === 0;
          const isMidBand = iy === 2 || iy === 3;
          const isClasp = ix === nx - 1 && (iz === 3) && (iy === 2 || iy === 3);

          let mat: THREE.MeshLambertMaterial = (ix + iz) % 2 === 0 ? woodSideA : woodSideB;
          let colorHex = 0x8f5b2e;
          if (isClasp) {
            mat = goldMat;
            colorHex = 0xfacc15;
          } else if (isCornerPillar || isBaseRail) {
            mat = ironMat;
            colorHex = 0x2f231d;
          } else if (isLid) {
            mat = (iy === 5 && iz % 2 === 0) ? woodLidA : woodLidB;
            colorHex = 0xd9954d;
          } else if (isMidBand) {
            mat = bandMat;
            colorHex = tierPal.band;
          }

          const mesh = new THREE.Mesh(brickGeo, mat);
          const scaleXZ = isLid ? 1.07 : 1.0;
          mesh.position.set(
            (ix - (nx - 1) / 2) * V * scaleXZ + (isClasp ? 0.08 : 0),
            iy * V + V * 0.52,
            (iz - (nz - 1) / 2) * V * scaleXZ,
          );
          crateGroup.add(mesh);

          // Jagged deterministic crack clusters matching the reference recording
          let breakHit: 1 | 2 | 3 = 3;
          if (
            iy === 5 &&
            ix >= 3 && ix <= 6 &&
            iz >= 1 && iz <= 4 &&
            !((ix === 3 && iz === 1) || (ix === 6 && iz === 4))
          ) {
            breakHit = 1;
          } else if (
            (isLid && ix >= 2 && iz >= 1) ||
            isClasp ||
            (isMidBand && ix >= 5 && iz >= 2 && iz <= 5) ||
            (iy === 3 && iz >= 5 && ix >= 3)
          ) {
            breakHit = 2;
          }

          crateBricks.push({ mesh, breakHit, broken: false, colorHex });
        }
      }
    }

    // 3D Voxel Runner (hidden until Hit 3 burst clears)
    const runnerGroup = new THREE.Group();
    runnerGroup.visible = false;
    islandGroup.add(runnerGroup);

    const addPart = (w: number, h: number, d: number, col: number, px: number, py: number, pz: number, parent: THREE.Group = runnerGroup) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshLambertMaterial({ color: col }),
      );
      m.position.set(px, py, pz);
      parent.add(m);
      return m;
    };
    // Facing +X (toward camera bottom-right)
    addPart(0.32, 0.22, 0.26, 0x1e293b, 0.04, 0.11, -0.18);
    addPart(0.32, 0.22, 0.26, 0x1e293b, 0.04, 0.11, 0.18);
    addPart(0.28, 0.56, 0.24, 0x334155, 0, 0.50, -0.18);
    addPart(0.28, 0.56, 0.24, 0x334155, 0, 0.50, 0.18);
    addPart(0.42, 0.86, 0.72, 0xf8fafc, 0, 1.21, 0);
    // Sky-blue tie on +X front chest
    addPart(0.06, 0.62, 0.14, 0x38bdf8, 0.22, 1.24, 0);
    // Arms (articulated shoulder pivots angled forward & inward to cradle reward cube)
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(0, 1.52, -0.46);
    leftArmPivot.rotation.set(0, 0.18, 1.08);
    runnerGroup.add(leftArmPivot);
    addPart(0.26, 0.56, 0.22, 0xf1f5f9, 0, -0.24, 0, leftArmPivot);
    addPart(0.24, 0.22, 0.22, 0xfdba74, 0, -0.60, 0, leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0, 1.52, 0.46);
    rightArmPivot.rotation.set(0, -0.18, 1.08);
    runnerGroup.add(rightArmPivot);
    addPart(0.26, 0.56, 0.22, 0xf1f5f9, 0, -0.24, 0, rightArmPivot);
    addPart(0.24, 0.22, 0.22, 0xfdba74, 0, -0.60, 0, rightArmPivot);

    // Head pivot tilted slightly downward looking directly at the held reward
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 1.66, 0);
    headPivot.rotation.z = -0.34;
    runnerGroup.add(headPivot);
    addPart(0.72, 0.80, 0.86, 0xfed7aa, 0, 0.38, 0, headPivot);
    addPart(0.05, 0.11, 0.11, 0x0f172a, 0.37, 0.42, -0.20, headPivot);
    addPart(0.05, 0.11, 0.11, 0x0f172a, 0.37, 0.42, 0.20, headPivot);
    addPart(0.05, 0.06, 0.22, 0x78350f, 0.37, 0.18, 0, headPivot);
    addPart(0.78, 0.24, 0.92, 0x451a03, -0.02, 0.84, 0, headPivot);

    // Held REAL server-rolled top reward cube cradled in both hands (NO cosmetic, NO hardcoded Jade Crown)
    const rewardGroup = new THREE.Group();
    rewardGroup.visible = false;
    rewardGroup.position.set(0.62, 1.28, 0);
    rewardGroup.rotation.z = -0.10;
    runnerGroup.add(rewardGroup);
    const rwHex = primaryMat ? (matColors[primaryMat.theme] ?? 0xd97706) : tierPal.band;
    const rwCube = new THREE.Mesh(
      new THREE.BoxGeometry(0.50, 0.46, 0.50),
      new THREE.MeshLambertMaterial({ color: rwHex, emissive: rwHex, emissiveIntensity: 0.22 }),
    );
    const rwTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.12, 0.55),
      new THREE.MeshLambertMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.35 }),
    );
    rewardGroup.add(rwCube, rwTrim);

    // 3D tumbling voxel debris list
    interface Debris3D {
      mesh: THREE.Mesh;
      vx: number;
      vy: number;
      vz: number;
      rx: number;
      ry: number;
      rz: number;
      age: number;
      life: number;
    }
    const debrisList: Debris3D[] = [];
    const debrisGeo = new THREE.BoxGeometry(V * 0.88, V * 0.88, V * 0.88);
    const spawnDebris = (pos: THREE.Vector3, colorHex: number, power: number, small = false) => {
      const m = new THREE.Mesh(
        debrisGeo,
        new THREE.MeshLambertMaterial({ color: colorHex, transparent: true, opacity: 1 }),
      );
      m.position.copy(pos);
      if (small) m.scale.setScalar(0.7);
      const len = Math.hypot(pos.x, pos.z) || 0.25;
      const spd = (1.6 + Math.random() * 2.5) * power;
      islandGroup.add(m);
      debrisList.push({
        mesh: m,
        vx: (pos.x / len) * spd + (Math.random() - 0.5) * 1.4,
        vy: (2.8 + Math.random() * 3.0) * power,
        vz: (pos.z / len) * spd + (Math.random() - 0.5) * 1.4,
        rx: (Math.random() - 0.5) * 11,
        ry: (Math.random() - 0.5) * 11,
        rz: (Math.random() - 0.5) * 11,
        age: 0,
        life: 0.75 + Math.random() * 0.45,
      });
    };

    let hits = 0;
    let revealed = false;
    let shakeTimer = 0;
    let shakeAmp = 0;
    let revealTime = 0;
    let elapsed = 0;
    let rafId = 0;
    let lastTs = performance.now();
    let tReveal: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const animate = (now: number) => {
      if (closed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      elapsed += dt;
      if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);

      islandGroup.position.y = Math.sin(elapsed * 2.3) * 0.08;
      if (shakeTimer > 0) {
        const sK = shakeTimer / 0.24;
        islandGroup.position.x = Math.sin(elapsed * 72) * shakeAmp * sK;
        islandGroup.position.z = Math.cos(elapsed * 64) * shakeAmp * 0.7 * sK;
        const sq = 1 + 0.14 * sK;
        crateGroup.scale.set(sq, 1 / sq, sq);
      } else {
        islandGroup.position.x = 0;
        islandGroup.position.z = 0;
        crateGroup.scale.set(1, 1, 1);
      }

      if (hits < 3) {
        crateGroup.position.y = Math.sin(elapsed * 3.0) * 0.04;
        if (hits >= 1) {
          const pulse = 0.78 + 0.22 * Math.sin(elapsed * 13);
          glowCoreMat.opacity = hits === 1 ? 0.58 * pulse : 0.96 * pulse;
          coreLight.intensity = hits === 1 ? 1.5 * pulse : 3.1 * pulse;
        }
      } else {
        coreLight.intensity = Math.max(0, coreLight.intensity - dt * 5.0);
        if (revealed) {
          revealTime += dt;
          const u = Math.min(1, revealTime / 0.36);
          const pop = 1 + 2.0 * Math.pow(u - 1, 3) + 1.0 * Math.pow(u - 1, 2);
          runnerGroup.visible = true;
          runnerGroup.scale.setScalar(Math.max(0.05, pop));
          rewardGroup.visible = true;
          rewardGroup.position.set(0.62, 1.28 + Math.sin(elapsed * 3.0) * 0.03, 0);
          rewardGroup.rotation.set(0, 0, -0.10 + Math.sin(elapsed * 2.2) * 0.04);
          headPivot.rotation.z = -0.34 + Math.sin(elapsed * 2.2) * 0.03;
        }
      }

      for (let i = debrisList.length - 1; i >= 0; i--) {
        const d = debrisList[i];
        d.age += dt;
        if (d.age >= d.life) {
          islandGroup.remove(d.mesh);
          (d.mesh.material as THREE.Material).dispose();
          debrisList.splice(i, 1);
          continue;
        }
        d.vy -= 14.0 * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        d.mesh.rotation.x += d.rx * dt;
        d.mesh.rotation.y += d.ry * dt;
        d.mesh.rotation.z += d.rz * dt;
        if (d.mesh.position.y < 0.12 && d.vy < 0 && Math.abs(d.mesh.position.x) < 2.1 && Math.abs(d.mesh.position.z) < 2.1) {
          d.mesh.position.y = 0.12;
          d.vy *= -0.34;
          d.vx *= 0.7;
          d.vz *= 0.7;
        }
        const mat = d.mesh.material as THREE.MeshLambertMaterial;
        mat.opacity = Math.max(0, 1 - Math.pow(d.age / d.life, 2.2));
      }

      renderer.render(scene, cam);
      rafId = requestAnimationFrame(animate);
    };

    const triggerHit = () => {
      if (closed || hits >= 3) return;
      hits += 1;
      if (pipEls[hits - 1]) pipEls[hits - 1].classList.add('lit');
      if (hits === 1) {
        (window as unknown as { __dodgeItPlayCrateSfx?: (b: string) => void }).__dodgeItPlayCrateSfx?.('hit1');
        overlay.classList.add('hit-1');
        if (headlineEl) headlineEl.textContent = 'Again!';
        shakeTimer = 0.22;
        shakeAmp = 0.14;
        crateBricks.forEach((b) => {
          if (!b.broken && b.breakHit === 1) {
            b.broken = true;
            b.mesh.visible = false;
            spawnDebris(b.mesh.position.clone(), b.colorHex, 0.85);
          }
        });
      } else if (hits === 2) {
        (window as unknown as { __dodgeItPlayCrateSfx?: (b: string) => void }).__dodgeItPlayCrateSfx?.('hit2');
        overlay.classList.add('hit-2');
        if (headlineEl) headlineEl.textContent = 'One more!';
        shakeTimer = 0.24;
        shakeAmp = 0.22;
        crateBricks.forEach((b) => {
          if (!b.broken && b.breakHit === 2) {
            b.broken = true;
            b.mesh.visible = false;
            spawnDebris(b.mesh.position.clone(), b.colorHex, 1.05);
          }
        });
      } else if (hits === 3) {
        (window as unknown as { __dodgeItPlayCrateSfx?: (b: string) => void }).__dodgeItPlayCrateSfx?.('shatter');
        overlay.classList.add('hit-3', 'phase-burst');
        shakeTimer = 0.26;
        shakeAmp = 0.28;
        crateBricks.forEach((b) => {
          if (!b.broken) {
            b.broken = true;
            b.mesh.visible = false;
            spawnDebris(b.mesh.position.clone(), b.colorHex, 1.25);
          }
        });
        glowCore.visible = false;
        const sparkHexes = [0xfacc15, 0x6abf4b, tierPal.band, 0xffffff, 0xd9954d];
        for (let i = 0; i < 24; i++) {
          const ang = (i / 24) * Math.PI * 2;
          const p = new THREE.Vector3(Math.cos(ang) * 0.4, 0.55 + Math.random() * 0.7, Math.sin(ang) * 0.4);
          spawnDebris(p, sparkHexes[i % sparkHexes.length], 1.4, true);
        }
        tReveal = setTimeout(() => {
          if (closed) return;
          revealed = true;
          revealTime = 0;
          (window as unknown as { __dodgeItPlayCrateSfx?: (b: string) => void }).__dodgeItPlayCrateSfx?.('reveal');
          overlay.classList.add('phase-revealed');
          if (headlineEl) headlineEl.textContent = revealHeadline;
          shadowDisc.scale.setScalar(0.68);
        }, 340);
      }
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(rafId);
      if (tReveal) clearTimeout(tReveal);
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const m = mesh.material;
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
          else if (m) m.dispose();
        }
      });
      renderer.dispose();
      overlay.remove();
    };

    smashWrap?.addEventListener('click', triggerHit);
    overlay.querySelectorAll('[data-cc-close]').forEach((node) => {
      node.addEventListener('click', () => {
        if (overlay.classList.contains('phase-revealed')) {
          cleanup();
        } else if (hits < 3) {
          triggerHit();
        }
      });
    });

    rafId = requestAnimationFrame(animate);
  }

  private async buyItem(itemId: string): Promise<void> {
    if (!itemId || !this.callbacks.requireUsername()) return;
    const res = await fetch('/api/progression/buy', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      snapshot?: ProgressionSnapshot;
    };
    if (!res.ok || !data.ok || !data.snapshot) {
      this.callbacks.onToast(data.error || 'Purchase failed.');
      return;
    }
    this.applySnapshot(data.snapshot);
    this.callbacks.onToast(itemId === 'streak_freeze' ? 'Streak Freeze armed!' : 'Cosmetic unlocked & equipped!');
  }

  private async equipCosmetic(category: CosmeticCategory, cosmeticId: string | null): Promise<void> {
    if (!this.callbacks.requireUsername()) return;
    const res = await fetch('/api/progression/equip', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, cosmeticId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      snapshot?: ProgressionSnapshot;
    };
    if (!res.ok || !data.ok || !data.snapshot) {
      this.callbacks.onToast(data.error || 'Could not update cosmetic.');
      return;
    }
    this.applySnapshot(data.snapshot);
  }

  private async activateTrial(): Promise<void> {
    if (!this.callbacks.requireUsername()) return;
    const res = await fetch('/api/progression/trial', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      snapshot?: ProgressionSnapshot;
    };
    if (!res.ok || !data.ok || !data.snapshot) {
      this.callbacks.onToast(data.error || 'Trial unavailable.');
      return;
    }
    this.applySnapshot(data.snapshot);
    this.callbacks.onToast('1-Match Free Trial active for your next match!');
  }

  showSecretToast(defs: SecretAchievementDef[]): void {
    const el = document.getElementById('secret-toast');
    if (!el || defs.length === 0) return;
    const first = defs[0];
    el.innerHTML = `
      <div class="secret-toast-kicker">SECRET UNLOCKED</div>
      <div class="secret-toast-title">${first.name}</div>
      <div class="secret-toast-sub">+${first.spReward} SP · +${first.coinReward} COINS</div>
    `;
    el.classList.add('show');
    if (this.secretToastTimer) clearTimeout(this.secretToastTimer);
    this.secretToastTimer = setTimeout(() => el.classList.remove('show'), 4000);
  }

  renderRewardBox(containerId: string, reward: MatchRewardSummary | null | undefined): void {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (!reward) {
      el.innerHTML = '';
      el.style.display = 'none';
      return;
    }
    this.applySnapshot(reward.snapshot);
    if (reward.newlyUnlockedSecrets.length > 0) {
      this.showSecretToast(reward.newlyUnlockedSecrets);
    }

    const lvlRibbonHtml = reward.leveledUp
      ? `<div class="mh-lvl-ribbon">LEVEL ${reward.newLevel}!</div>`
      : '';
    const freezeHtml = reward.streakFreezeUsed
      ? `<span class="mh-freeze-pill">STREAK SAVED</span>`
      : '';

    const primaryMat =
      Array.isArray(reward.materialDrops) && reward.materialDrops.length > 0
        ? reward.materialDrops[0]
        : null;
    const matColHtml = primaryMat
      ? `
      <div class="mh-col">
        <div class="mh-icon-wrap">${MH_MATERIAL_ICONS[primaryMat.theme] ?? MH_MATERIAL_ICONS.forest}</div>
        <div class="mh-bar"></div>
        <div class="mh-val">+${primaryMat.amount}</div>
        <div class="mh-lbl">${primaryMat.name}</div>
      </div>`
      : '';

    const extraMatsHtml =
      Array.isArray(reward.materialDrops) && reward.materialDrops.length > 1
        ? `<div class="mh-extra-mats">${reward.materialDrops
            .slice(1)
            .map((m) => `<span class="rew-pill mat">+${m.amount} ${m.name}</span>`)
            .join('')}</div>`
        : '';

    // Resolve bottom dark-green mastery bar (prefer server soClose, fall back to closest mastery entry)
    let mastTitle = '';
    let mastPct = 0;
    let mastHint = '';
    let mastIconSvg = WEAPON_ICONS.knockback_pistol;
    if (reward.soClose) {
      mastTitle = reward.soClose.label;
      mastPct = Math.max(0, Math.min(100, Math.round(reward.soClose.pct)));
      mastHint = reward.soClose.rewardHint;
      const lower = mastTitle.toLowerCase();
      for (const [wid, wdef] of Object.entries(BRAWL_WEAPONS)) {
        if (lower.includes(wdef.name.toLowerCase())) {
          mastIconSvg = WEAPON_ICONS[wid] ?? mastIconSvg;
          break;
        }
      }
      for (const [sid, sdef] of Object.entries(BRAWL_SKILLS)) {
        if (lower.includes(sdef.name.toLowerCase()) || lower.includes(sdef.shortName.toLowerCase())) {
          mastIconSvg = SKILL_ICONS[sid] ?? mastIconSvg;
          break;
        }
      }
    } else if (reward.snapshot?.mastery) {
      const candidates = Object.values(reward.snapshot.mastery).filter((m) => m.nextThreshold !== null);
      candidates.sort((a, b) => b.progressPct - a.progressPct);
      const best = candidates[0];
      if (best) {
        const name =
          best.kind === 'weapon'
            ? BRAWL_WEAPONS[best.id as BrawlWeaponId]?.name ?? best.id
            : BRAWL_SKILLS[best.id as BrawlSkillId]?.name ?? best.id;
        mastTitle = `${name} Mastery`;
        mastPct = Math.max(0, Math.min(100, Math.round(best.progressPct)));
        mastHint = best.kind === 'weapon' ? 'Next 3D Weapon Finish' : 'Next Mastery Tier';
        mastIconSvg =
          best.kind === 'weapon'
            ? WEAPON_ICONS[best.id] ?? WEAPON_ICONS.knockback_pistol
            : SKILL_ICONS[best.id] ?? SKILL_ICONS.hulk_leap;
      }
    }

    const filledSegs = Math.round(mastPct / 10);
    const mastSegsHtml = Array.from({ length: 10 }, (_, idx) => `<span class="mh-seg${idx < filledSegs ? ' on' : ''}"></span>`).join('');
    const masteryHtml = mastTitle
      ? `
      <div class="mh-mastery">
        <div class="mh-mast-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">${mastIconSvg}</svg>
        </div>
        <div class="mh-mast-body">
          <div class="mh-mast-head">
            <span>${mastTitle}</span>
            <span>${mastPct}%</span>
          </div>
          <div class="mh-segs" aria-hidden="true">${mastSegsHtml}</div>
          <div class="mh-mast-hint">${mastHint}</div>
        </div>
      </div>`
      : '';

    const crate = reward.crate;
    const crateMatText = crate?.materialDrop
      ? ` · +${crate.materialDrop.amount} ${crate.materialDrop.grade !== 'scrap' ? crate.materialDrop.grade.toUpperCase() + ' ' : ''}${crate.materialDrop.name}`
      : '';
    const crateHtml = crate
      ? `
      <div class="rew-crate mh-crate tier-${crate.tier}" data-crate-box>
        <button type="button" class="rew-crate-btn" data-crate-open>
          OPEN ${crate.label}
        </button>
        <div class="rew-crate-reveal" data-crate-reveal style="display:none;">
          <strong>${crate.label}</strong> · +${crate.coinsDelta} C${crate.spDelta > 0 ? ` · +${crate.spDelta} SP` : ''}${crateMatText}${
            crate.streakFreezeGranted ? ' · +1 STREAK FREEZE' : ''
          }
        </div>
      </div>`
      : '';

    const starterHtml = reward.starterMilestone
      ? `<div class="mh-next-obj">STARTER BONUS: ${reward.starterMilestone.label} (+${reward.starterMilestone.coins} C · +${reward.starterMilestone.sp} SP${reward.starterMilestone.crateGranted ? ' · +CRATE' : ''})</div>`
      : '';
    const nextObjText =
      (reward.snapshot?.starterRunsCompleted ?? 3) < 3
        ? `Starter Runs ${reward.snapshot.starterRunsCompleted}/3 — next run unlocks bonus Coins & SP`
        : reward.soClose?.label
          ? `${reward.soClose.label} (${reward.soClose.current}/${reward.soClose.target})`
          : '';
    const nextObjHtml = nextObjText
      ? `<div class="mh-next-obj">NEXT: ${nextObjText}</div>`
      : '';

    el.style.display = 'block';
    el.innerHTML = `
      <div class="mh-card">
        ${lvlRibbonHtml}
        <div class="mh-top-row">
          <span class="mh-kicker">MATCH HAUL</span>
          ${freezeHtml}
        </div>
        <div class="mh-grid${primaryMat ? ' cols-4' : ' cols-3'}">
          <div class="mh-col">
            <div class="mh-icon-wrap">${MH_XP_ICON}</div>
            <div class="mh-bar"></div>
            <div class="mh-val">+${reward.xpDelta}</div>
            <div class="mh-lbl">XP</div>
          </div>
          <div class="mh-col">
            <div class="mh-icon-wrap">${MH_SP_ICON}</div>
            <div class="mh-bar"></div>
            <div class="mh-val">+${reward.spDelta}</div>
            <div class="mh-lbl">SP</div>
          </div>
          <div class="mh-col">
            <div class="mh-icon-wrap">${MH_COIN_ICON}</div>
            <div class="mh-bar"></div>
            <div class="mh-val">+${reward.coinsDelta}</div>
            <div class="mh-lbl">Coins</div>
          </div>
          ${matColHtml}
        </div>
        ${extraMatsHtml}
        ${masteryHtml}
        ${starterHtml}
        ${nextObjHtml}
        ${crateHtml}
      </div>
    `;

    const openBtn = el.querySelector<HTMLButtonElement>('[data-crate-open]');
    const revealEl = el.querySelector<HTMLElement>('[data-crate-reveal]');
    const boxEl = el.querySelector<HTMLElement>('[data-crate-box]');
    const launchCeremony = () => {
      if (!crate) return;
      boxEl?.classList.add('opening');
      this.openCrateCeremony(
        crate,
        {
          title: 'MATCH CRATE',
          materials: crate.materialDrop
            ? [crate.materialDrop]
            : Array.isArray(reward.materialDrops)
              ? reward.materialDrops
              : undefined,
        },
        false,
      );
      setTimeout(() => {
        if (openBtn) openBtn.style.display = 'none';
        if (revealEl) revealEl.style.display = 'block';
        boxEl?.classList.remove('opening');
        boxEl?.classList.add('opened');
      }, 360);
    };
    openBtn?.addEventListener('click', launchCeremony);

    if (
      crate &&
      !document.body.classList.contains('custom-room-active') &&
      (containerId === 'brawl-personal-reward-box' || containerId === 'brawl-end-reward-box')
    ) {
      const dedupeKey =
        reward.matchId ||
        `${crate.tier}_${reward.xpDelta}_${reward.coinsDelta}_${reward.snapshot.xp}`;
      if (!this.openedCrateMatchIds.has(dedupeKey)) {
        this.openedCrateMatchIds.add(dedupeKey);
        window.setTimeout(() => launchCeremony(), 120);
      }
    }
  }
}
