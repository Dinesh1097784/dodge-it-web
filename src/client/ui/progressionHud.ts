import { BRAWL_SKILLS, BRAWL_WEAPONS } from '@shared/brawlConstants';
import {
  COSMETIC_CATALOG,
  DAILY_VAULT_COIN_REWARD,
  DAILY_VAULT_SP_REWARD,
  getWorldDropEvent,
  SECRET_ACHIEVEMENT_IDS,
  STREAK_FREEZE_COST,
} from '@shared/progression';
import type {
  BrawlSkillId,
  BrawlWeaponId,
  CosmeticCategory,
  CrateRewardResult,
  MatchRewardSummary,
  ProgressionSnapshot,
  SecretAchievementDef,
} from '@shared/types';
import type { ProgressionEngineContext } from '../game/engine.js';

type ProgTab = 'bounties' | 'armory' | 'mastery' | 'passport';

const THEME_NAMES: Record<string, string> = {
  slate: 'SLATE',
  forest: 'FOREST',
  sunset: 'SUNSET',
  office: 'OFFICE',
  city: 'CITY',
};

function fmtCountdown(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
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
    document.getElementById('brawl-lobby-economy')?.addEventListener('click', () => this.open('bounties'));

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
    const text = `NEXT DROP · ${timeStr} · ${drop.label}`;

    document.querySelectorAll<HTMLElement>('[data-drop-pill]').forEach((el) => {
      el.textContent = text;
      el.title = drop.description;
      el.classList.toggle('is-rare', drop.isRare);
    });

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

    const html = `
      <span class="eco-chip eco-sp"><strong>${sp}</strong> SP</span>
      <span class="eco-chip eco-lvl">
        <strong>LV ${lvl}</strong>
        <span class="eco-xp-track"><span class="eco-xp-fill" style="width:${pct}%"></span></span>
      </span>
      <span class="eco-chip eco-coins"><strong>${coins.toLocaleString()}</strong> COINS</span>
      ${vaultDot}
    `;

    ['menu-economy-bar', 'brawl-lobby-economy'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = html;
    });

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
    } else if (this.activeTab === 'mastery') {
      this.renderMastery(s);
    } else {
      this.renderPassport(s);
    }
  }

  private renderBounties(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const drop = s.worldDrop;
    const bountyRows = s.bounties
      .map(
        (b) => `
      <div class="prog-bounty-row${b.completed ? ' done' : ''}">
        <div class="prog-bounty-main">
          <div class="prog-bounty-title">${b.title}</div>
          <div class="prog-bar"><div class="prog-bar-fill" style="width:${Math.min(100, Math.round((b.progress / b.target) * 100))}%"></div></div>
        </div>
        <div class="prog-bounty-meta">
          <span class="prog-bounty-count">${b.progress}/${b.target}</span>
          <span class="prog-bounty-rew">+${b.spReward} SP · +${b.coinReward} C</span>
        </div>
      </div>`,
      )
      .join('');

    const vaultAction = s.vaultClaimed
      ? `<span class="prog-badge done">CLAIMED TODAY</span>`
      : `<button type="button" class="brawl-primary-btn" id="prog-claim-vault" ${s.vaultReady ? '' : 'disabled'}>CLAIM VAULT (+${DAILY_VAULT_SP_REWARD} SP · +${DAILY_VAULT_COIN_REWARD} C · CRATE)</button>`;

    this.bodyEl.innerHTML = `
      <div class="prog-drop-card${drop.isRare ? ' is-rare' : ''}">
        <div>
          <div class="prog-kicker">ACTIVE 5-MIN WORLD DROP</div>
          <div class="prog-drop-title">${drop.label}</div>
          <div class="prog-sub">${drop.description}</div>
        </div>
        <div class="prog-drop-timer" data-drop-pill>NEXT DROP · ${fmtCountdown(drop.secondsRemaining)} · ${drop.label}</div>
      </div>

      <div class="prog-streak-row">
        <div class="prog-stat-card">
          <div class="prog-kicker">DAILY STREAK</div>
          <div class="prog-stat-big">${s.streak} DAY${s.streak === 1 ? '' : 'S'}</div>
          <div class="prog-sub">${s.streakMultiplier.toFixed(1)}x SP &amp; Coins multiplier (max 1.5x)</div>
        </div>
        <div class="prog-stat-card">
          <div class="prog-kicker">STREAK FREEZE (${s.streakFreezes}/1)</div>
          <div class="prog-sub">Automatically saves your streak if you miss 1 day.</div>
          <button type="button" class="brawl-mini-btn" id="prog-buy-freeze" ${
            s.streakFreezes >= 1 || s.coins < STREAK_FREEZE_COST ? 'disabled' : ''
          }>${s.streakFreezes >= 1 ? 'FREEZE ARMED' : `BUY · ${STREAK_FREEZE_COST} COINS`}</button>
        </div>
      </div>

      <div class="prog-section-title">DAILY MICRO-BOUNTIES</div>
      <div class="prog-bounty-list">${bountyRows}</div>
      <div class="prog-vault-bar">${vaultAction}</div>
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
      <div class="prog-trial-card">
        <div>
          <div class="prog-kicker">1-MATCH FREE TRIAL</div>
          <div class="prog-drop-title" style="color:${trial.colorHex}">${trial.name}</div>
          <div class="prog-sub">${trial.description}</div>
        </div>
        <button type="button" class="brawl-primary-btn" id="prog-trial-btn" ${trialActive ? 'disabled' : ''}>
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
                ? `<button type="button" class="brawl-mini-btn active" data-prog-equip="${c.category}|">UNEQUIP</button>`
                : `<button type="button" class="brawl-mini-btn" data-prog-equip="${c.category}|${c.id}">EQUIP</button>`;
            } else if (c.crateOnly) {
              btnHtml = `<span class="prog-badge">CRATE DROP</span>`;
            } else {
              btnHtml = `<button type="button" class="brawl-mini-btn" data-prog-buy="${c.id}" ${s.coins < c.cost ? 'disabled' : ''}>BUY · ${c.cost} C</button>`;
            }
            return `
            <div class="prog-item-card${eq || isTrial ? ' is-active' : ''}">
              <div class="prog-item-swatch" style="background:${c.colorHex}"></div>
              <div class="prog-item-name">${c.name}</div>
              <div class="prog-item-meta">${c.rarity.toUpperCase()}${isTrial ? ' · TRIAL' : ''}</div>
              ${btnHtml}
            </div>`;
          })
          .join('');
        return `<div class="prog-section-title">${cat.title}</div><div class="prog-item-grid">${cards}</div>`;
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

  private renderMastery(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const entries = Object.values(s.mastery);
    const renderGroup = (kind: 'skill' | 'weapon', title: string) => {
      const list = entries
        .filter((m) => m.kind === kind)
        .map((m) => {
          const name =
            kind === 'skill'
              ? BRAWL_SKILLS[m.id as BrawlSkillId]?.name ?? m.id
              : BRAWL_WEAPONS[m.id as BrawlWeaponId]?.name ?? m.id;
          return `
          <div class="prog-mastery-card tier-${m.tier}">
            <div class="prog-mastery-head">
              <strong>${name}</strong>
              <span class="prog-tier-pill tier-${m.tier}">${m.label}</span>
            </div>
            <div class="prog-bar"><div class="prog-bar-fill" style="width:${m.progressPct}%"></div></div>
            <div class="prog-sub">${m.nextThreshold ? `${m.points} / ${m.nextThreshold} uses` : `${m.points} uses · MAX`}</div>
          </div>`;
        })
        .join('');
      return `<div class="prog-section-title">${title}</div><div class="prog-mastery-grid">${list}</div>`;
    };
    this.bodyEl.innerHTML =
      renderGroup('weapon', 'WEAPON MASTERY (UPGRADES 3D FINISH)') +
      renderGroup('skill', 'BRAWL SKILL MASTERY');
  }

  private renderPassport(s: ProgressionSnapshot): void {
    if (!this.bodyEl) return;
    const stampsHtml = s.passport
      .map(
        (p) => `
      <div class="prog-stamp-card${p.stamped ? ' stamped' : ''}">
        <div class="prog-stamp-seal">${p.stamped ? 'STAMPED' : 'OPEN'}</div>
        <div class="prog-stamp-theme">${THEME_NAMES[p.theme] ?? p.theme.toUpperCase()}</div>
        <div class="prog-sub">${p.runs} runs · ${p.wins} wins</div>
        <div class="prog-sub">Best ${p.bestScore.toLocaleString()}</div>
      </div>`,
      )
      .join('');

    const unlockedMap = new Map(s.secretAchievements.map((a) => [a.id, a]));
    const secretsHtml = SECRET_ACHIEVEMENT_IDS.map((id) => {
      const a = unlockedMap.get(id);
      if (!a) {
        return `
        <div class="prog-secret-card locked">
          <strong>???</strong>
          <div class="prog-sub">Hidden until discovered in battle.</div>
        </div>`;
      }
      return `
      <div class="prog-secret-card unlocked">
        <strong>${a.name}</strong>
        <div class="prog-sub">${a.description}</div>
        <div class="prog-bounty-rew">+${a.spReward} SP · +${a.coinReward} C</div>
      </div>`;
    }).join('');

    this.bodyEl.innerHTML = `
      <div class="prog-section-title">ARENA PASSPORT (${s.passport.filter((p) => p.stamped).length}/5)</div>
      <div class="prog-passport-grid">${stampsHtml}</div>
      <div class="prog-section-title">SECRET ACHIEVEMENTS (${s.secretAchievements.length}/${SECRET_ACHIEVEMENT_IDS.length})</div>
      <div class="prog-secrets-grid">${secretsHtml}</div>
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

    el.style.display = 'block';
    el.innerHTML = `
      <div class="rew-deltas">
        <span class="rew-pill xp">+${reward.xpDelta} XP</span>
        <span class="rew-pill sp">+${reward.spDelta} SP</span>
        <span class="rew-pill coins">+${reward.coinsDelta} COINS</span>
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
