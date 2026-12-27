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
    const vaultDot = s?.vaultReady ? '<span class="eco-dot" title="Daily Vault Ready"></span>' : '';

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
      vaultBtn.classList.toggle('is-ready', Boolean(s?.vaultReady));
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
      .map(
        (b, i) => `
      <div class="wanted-card ${tilts[i % 3]}${b.completed ? ' done' : ''}">
        <span class="wanted-pin" aria-hidden="true"></span>
        <div class="wanted-head">WANTED</div>
        <div class="wanted-ico">
          <svg viewBox="0 0 24 24" aria-hidden="true">${BOUNTY_ICONS[b.metric] || BOUNTY_ICONS.ko}</svg>
        </div>
        <div class="wanted-title">${b.title}</div>
        <div class="wanted-prog">${b.progress} / ${b.target}</div>
        <div class="wanted-rew">+${b.spReward} SP · +${b.coinReward} C</div>
        ${b.completed ? '<span class="wanted-stamp">DONE</span>' : ''}
      </div>`,
      )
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
            } else if (c.crateOnly) {
              btnHtml = `<span class="armory-crate-tag">Crate drop</span>`;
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

  private async claimVault(): Promise<void> {
    if (!this.callbacks.requireUsername()) return;
    const res = await fetch('/api/progression/claim-vault', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      crate?: CrateRewardResult;
      snapshot?: ProgressionSnapshot;
    };
    if (!res.ok || !data.ok || !data.snapshot) {
      this.callbacks.onToast(data.error || 'Could not claim Daily Vault.');
      return;
    }
    this.applySnapshot(data.snapshot);
    this.callbacks.onToast(
      `Vault claimed! +${DAILY_VAULT_SP_REWARD} SP +${DAILY_VAULT_COIN_REWARD} C${
        data.crate ? ` · ${data.crate.label}` : ''
      }`,
    );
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

    const lvlHtml = reward.leveledUp
      ? `<span class="rew-pill levelup">LEVEL ${reward.newLevel}!</span>`
      : '';
    const freezeHtml = reward.streakFreezeUsed
      ? `<span class="rew-pill freeze">STREAK SAVED</span>`
      : '';

    const soCloseHtml = reward.soClose
      ? `
      <div class="rew-soclose">
        <div class="rew-soclose-head">
          <span>${reward.soClose.label}</span>
          <span>${reward.soClose.pct}%</span>
        </div>
        <div class="prog-bar"><div class="prog-bar-fill" style="width:${reward.soClose.pct}%"></div></div>
        <div class="rew-soclose-hint">${reward.soClose.rewardHint}</div>
      </div>`
      : '';

    const crate = reward.crate;
    const crateHtml = crate
      ? `
      <div class="rew-crate tier-${crate.tier}" data-crate-box>
        <button type="button" class="rew-crate-btn" data-crate-open>
          OPEN ${crate.label}
        </button>
        <div class="rew-crate-reveal" data-crate-reveal style="display:none;">
          <strong>${crate.label}</strong> · +${crate.coinsDelta} C${crate.spDelta > 0 ? ` · +${crate.spDelta} SP` : ''}${
            crate.cosmeticName ? ` · ${crate.cosmeticName}` : ''
          }${crate.streakFreezeGranted ? ' · +1 STREAK FREEZE' : ''}
        </div>
      </div>`
      : '';

    const matDropsHtml = Array.isArray(reward.materialDrops) && reward.materialDrops.length > 0
      ? reward.materialDrops
          .map((m) => `<span class="rew-pill mat">+${m.amount} ${m.name}</span>`)
          .join('')
      : '';

    el.style.display = 'block';
    el.innerHTML = `
      <div class="rew-deltas">
        <span class="rew-pill xp">+${reward.xpDelta} XP</span>
        <span class="rew-pill sp">+${reward.spDelta} SP</span>
        <span class="rew-pill coins">+${reward.coinsDelta} COINS</span>
        ${matDropsHtml}
        ${lvlHtml}
        ${freezeHtml}
      </div>
      ${soCloseHtml}
      ${crateHtml}
    `;

    const openBtn = el.querySelector<HTMLButtonElement>('[data-crate-open]');
    const revealEl = el.querySelector<HTMLElement>('[data-crate-reveal]');
    const boxEl = el.querySelector<HTMLElement>('[data-crate-box]');
    openBtn?.addEventListener('click', () => {
      boxEl?.classList.add('opening');
      setTimeout(() => {
        if (openBtn) openBtn.style.display = 'none';
        if (revealEl) revealEl.style.display = 'block';
        boxEl?.classList.remove('opening');
        boxEl?.classList.add('opened');
      }, 360);
    });
  }
}
