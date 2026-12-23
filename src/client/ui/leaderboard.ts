import { DAILY_THEMES } from '@shared/constants';
import type {
  LeaderboardResponse,
  LeaderboardRow,
  LeaderboardScope,
  RealtimeLeaderboardPayload,
  ThemeKey,
  Tier,
} from '@shared/types';
import { fetchLeaderboard } from '../net/api';

const BOT_ACCENT_COLORS = ['#FBBF24', '#A78BFA', '#FB923C', '#E879F9', '#38BDF8'];

export interface LeaderboardControllerOptions {
  onOpenChange?: (open: boolean) => void;
  beforeRefresh?: () => Promise<void>;
}

export class LeaderboardController {
  private liveBoardEl: HTMLElement | null;
  private modalEl: HTMLElement | null;
  private subtitleEl: HTMLElement | null;
  private tabsEl: HTMLElement | null;
  private totalEl: HTMLElement | null;
  private liveDotEl: HTMLElement | null;
  private listEl: HTMLElement | null;
  private pinnedEl: HTMLElement | null;

  private currentDay = 1;
  private currentTheme: ThemeKey = 'slate';
  private currentTier: Tier = 'medium';
  private activeModalScope: LeaderboardScope = 'medium';
  private username: string | null = null;
  private realtimeConnected = false;
  private open = false;
  private options: LeaderboardControllerOptions;

  private cache: Partial<Record<LeaderboardScope, LeaderboardResponse>> = {};
  private offlineScopes = new Set<LeaderboardScope>();
  private scopeSeq: Record<LeaderboardScope, number> = {
    easy: 0,
    medium: 0,
    hard: 0,
    career: 0,
  };

  constructor(options: LeaderboardControllerOptions = {}) {
    this.options = options;
    this.liveBoardEl = document.getElementById('live-board');
    this.modalEl = document.getElementById('leaderboard-modal');
    this.subtitleEl = document.getElementById('lb-subtitle');
    this.tabsEl = document.getElementById('lb-tabs');
    this.totalEl = document.getElementById('lb-total-players');
    this.liveDotEl = document.getElementById('lb-live-dot');
    this.listEl = document.getElementById('lb-list');
    this.pinnedEl = document.getElementById('lb-pinned-you');

    this.bindEvents();
    this.renderLiveStatus();
  }

  private bindEvents(): void {
    document.getElementById('btn-leaderboard')?.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.openModal(this.currentTier);
    });

    document.getElementById('btn-end-leaderboard')?.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.openModal(this.currentTier);
    });

    document.getElementById('btn-lb-close')?.addEventListener('click', () => {
      this.closeModal();
    });

    this.modalEl?.addEventListener('click', (e) => {
      if (e.target === this.modalEl) {
        this.closeModal();
      }
    });

    this.tabsEl?.querySelectorAll<HTMLButtonElement>('.lb-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const scope = btn.dataset.scope as LeaderboardScope | undefined;
        if (!scope) return;
        this.activeModalScope = scope;
        this.syncTabButtons();
        this.renderModalFromCache();
        void this.refreshScope(scope);
      });
    });
  }

  isOpen(): boolean {
    return this.open;
  }

  setContext(params: {
    day?: number;
    theme?: ThemeKey;
    tier?: Tier;
    username?: string | null;
  }): void {
    if (typeof params.day === 'number') this.currentDay = params.day;
    if (params.theme) this.currentTheme = params.theme;
    if (params.tier) this.currentTier = params.tier;
    if (params.username !== undefined) this.username = params.username;
    this.updateSubtitle();
    this.renderLiveBoard();
    if (this.open) {
      this.renderModalFromCache();
    }
  }

  setRealtimeConnected(connected: boolean): void {
    this.realtimeConnected = connected;
    this.renderLiveStatus();
  }

  async openModal(initialScope?: LeaderboardScope): Promise<void> {
    this.activeModalScope = initialScope ?? this.currentTier;
    this.open = true;
    this.offlineScopes.delete(this.activeModalScope);
    this.syncTabButtons();
    this.updateSubtitle();
    this.renderModalFromCache();

    if (this.modalEl) {
      this.modalEl.classList.add('show');
      this.modalEl.inert = false;
    }
    this.options.onOpenChange?.(true);
    await this.refreshScope(this.activeModalScope);
  }

  closeModal(): void {
    if (!this.open) return;
    this.open = false;
    if (this.modalEl) {
      this.modalEl.classList.remove('show');
      this.modalEl.inert = true;
    }
    this.options.onOpenChange?.(false);
  }

  async refreshActive(): Promise<void> {
    await this.refreshScope(this.currentTier);
    if (this.open && this.activeModalScope !== this.currentTier) {
      await this.refreshScope(this.activeModalScope);
    }
  }

  async refreshAfterSubmit(tier: Tier): Promise<void> {
    const scopes = new Set<LeaderboardScope>([tier, 'career']);
    if (this.open) {
      scopes.add(this.activeModalScope);
    }
    await Promise.all([...scopes].map((s) => this.refreshScope(s)));
  }

  async refreshScope(scope: LeaderboardScope): Promise<void> {
    if (this.options.beforeRefresh) {
      try {
        await this.options.beforeRefresh();
      } catch {
        // Ignore errors from beforeRefresh so leaderboard refresh still proceeds.
      }
    }
    const seq = ++this.scopeSeq[scope];
    const data = await fetchLeaderboard(scope);
    if (seq !== this.scopeSeq[scope]) {
      return;
    }
    if (!data) {
      this.offlineScopes.add(scope);
      if (this.open && scope === this.activeModalScope) {
        this.renderModalFromCache();
      }
      return;
    }
    this.offlineScopes.delete(scope);
    this.cache[scope] = data;
    if (scope === this.currentTier) {
      this.renderLiveBoard();
    }
    if (this.open && scope === this.activeModalScope) {
      this.renderModalFromCache();
    }
  }

  resetDailyCacheForNewDay(day: number, theme: ThemeKey): void {
    this.currentDay = day;
    this.currentTheme = theme;
    delete this.cache.easy;
    delete this.cache.medium;
    delete this.cache.hard;
    this.offlineScopes.delete('easy');
    this.offlineScopes.delete('medium');
    this.offlineScopes.delete('hard');
    this.updateSubtitle();
    this.renderLiveBoard();
    if (this.open) {
      this.renderModalFromCache();
    }
  }

  applyRealtimeTop10(payload: RealtimeLeaderboardPayload): void {
    if (payload.day !== this.currentDay) return;
    const prev = this.cache[payload.tier];
    const rows = payload.top10.map((row) => ({
      ...row,
      isCaller: Boolean(this.username && row.username === this.username) || row.isCaller,
    }));
    const callerInTop = rows.find((r) => r.isCaller) ?? null;
    const wasInTopWindow =
      prev?.callerRow !== null &&
      prev?.callerRow !== undefined &&
      prev.callerRow.rank <= rows.length;
    const knockedOutOfTop = !callerInTop && wasInTopWindow;

    const totalPlayers =
      typeof payload.totalPlayers === 'number' && payload.totalPlayers >= rows.length
        ? payload.totalPlayers
        : Math.max(prev?.totalPlayers ?? 0, rows.length);

    this.cache[payload.tier] = {
      scope: payload.tier,
      day: payload.day,
      totalPlayers,
      rows,
      callerRow: callerInTop ?? (knockedOutOfTop ? null : (prev?.callerRow ?? null)),
    };

    if (payload.tier === this.currentTier) {
      this.renderLiveBoard();
    }
    if (this.open && this.activeModalScope === payload.tier) {
      this.renderModalFromCache();
    }
    if (knockedOutOfTop) {
      void this.refreshScope(payload.tier);
    }
  }

  private renderLiveBoard(): void {
    if (!this.liveBoardEl) return;
    const board = this.cache[this.currentTier];
    const top5 = board?.rows.slice(0, 5) ?? [];

    this.liveBoardEl.replaceChildren();
    if (top5.length === 0) {
      this.liveBoardEl.classList.remove('show');
      return;
    }

    top5.forEach((row, idx) => {
      const chip = document.createElement('div');
      chip.className = 'lb-chip';
      if (row.rank === 1) chip.classList.add('first');
      if (row.isCaller || (this.username && row.username === this.username)) {
        chip.classList.add('me');
      }

      const rankSpan = document.createElement('span');
      rankSpan.className = 'lb-rank';
      rankSpan.textContent = `#${row.rank}`;

      const dotSpan = document.createElement('span');
      dotSpan.className = 'lb-dot';
      dotSpan.style.background = BOT_ACCENT_COLORS[idx % BOT_ACCENT_COLORS.length];

      const nameSpan = document.createElement('span');
      nameSpan.className = 'lb-name';
      nameSpan.textContent = row.username;

      const ptsSpan = document.createElement('span');
      ptsSpan.className = 'lb-pts';
      ptsSpan.textContent = Math.floor(row.score).toLocaleString();

      chip.append(rankSpan, dotSpan, nameSpan, ptsSpan);
      this.liveBoardEl?.appendChild(chip);
    });

    this.liveBoardEl.classList.add('show');
  }

  private syncTabButtons(): void {
    this.tabsEl?.querySelectorAll<HTMLButtonElement>('.lb-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.scope === this.activeModalScope);
    });
  }

  private updateSubtitle(): void {
    if (!this.subtitleEl) return;
    const domTheme = document.documentElement.dataset.theme as ThemeKey | undefined;
    const activeTheme = DAILY_THEMES[this.currentTheme]
      ? this.currentTheme
      : domTheme && DAILY_THEMES[domTheme]
        ? domTheme
        : 'slate';
    const th = DAILY_THEMES[activeTheme] ?? DAILY_THEMES.slate;
    this.subtitleEl.textContent =
      this.activeModalScope === 'career'
        ? `DODGE IT / ALL-TIME CAREER · NON-ADDITIVE`
        : `DODGE IT / DAILY #${this.currentDay} · ${th.name.toUpperCase()} · ${this.activeModalScope.toUpperCase()}`;
  }

  private renderLiveStatus(): void {
    if (!this.liveDotEl) return;
    this.liveDotEl.classList.toggle('connected', this.realtimeConnected);
    this.liveDotEl.textContent = this.realtimeConnected ? 'Live' : '15s Sync';
  }

  private buildRowElement(row: LeaderboardRow): HTMLElement {
    const el = document.createElement('div');
    el.className = 'lb-row';
    if (row.rank >= 1 && row.rank <= 3) el.classList.add(`rank-${row.rank}`);
    if (row.isCaller || (this.username && row.username === this.username)) {
      el.classList.add('is-me');
    }

    const rankEl = document.createElement('span');
    rankEl.className = 'lb-row-rank';
    rankEl.textContent = `#${row.rank}`;

    const userEl = document.createElement('span');
    userEl.className = 'lb-row-user';
    userEl.textContent = row.username;

    const scoreEl = document.createElement('span');
    scoreEl.className = 'lb-row-score';
    scoreEl.textContent = `${Math.floor(row.score).toLocaleString()} PTS`;

    el.append(rankEl, userEl, scoreEl);
    return el;
  }

  private renderModalFromCache(): void {
    this.updateSubtitle();
    this.renderLiveStatus();
    if (!this.listEl || !this.pinnedEl || !this.totalEl) return;

    const data = this.cache[this.activeModalScope];
    this.listEl.replaceChildren();
    this.pinnedEl.replaceChildren();

    if (!data) {
      const isOffline = this.offlineScopes.has(this.activeModalScope);
      const isStandaloneFile =
        typeof window !== 'undefined' && window.location.protocol === 'file:';
      this.totalEl.textContent = isOffline
        ? isStandaloneFile
          ? 'Local mode'
          : 'Unavailable'
        : 'Loading...';
      const empty = document.createElement('div');
      empty.className = 'lb-empty';
      empty.textContent = isOffline
        ? isStandaloneFile
          ? 'Live Reddit leaderboard unavailable in local standalone mode.'
          : 'Temporarily unable to load leaderboard — select a tab to retry.'
        : 'Fetching leaderboard...';
      this.listEl.appendChild(empty);
      return;
    }

    this.totalEl.textContent = `${data.totalPlayers.toLocaleString()} ${data.totalPlayers === 1 ? 'player' : 'players'}`;

    if (data.rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lb-empty';
      empty.textContent =
        this.activeModalScope === 'career'
          ? 'No Career scores recorded yet. Clear an Arena Level to claim #1!'
          : `No ${this.activeModalScope} runs submitted yet today. Set the pace!`;
      this.listEl.appendChild(empty);
    } else {
      data.rows.slice(0, 20).forEach((row) => {
        this.listEl?.appendChild(this.buildRowElement(row));
      });
    }

    const label = document.createElement('div');
    label.className = 'lb-pinned-label';
    label.textContent = 'YOU';
    this.pinnedEl.appendChild(label);

    if (!this.username) {
      const guestNote = document.createElement('div');
      guestNote.className = 'lb-empty';
      guestNote.style.padding = '8px 4px';
      guestNote.textContent = 'Log in to save your score and appear on the leaderboard.';
      this.pinnedEl.appendChild(guestNote);
      return;
    }

    if (data.callerRow) {
      this.pinnedEl.appendChild(this.buildRowElement({ ...data.callerRow, isCaller: true }));
    } else {
      const unranked = document.createElement('div');
      unranked.className = 'lb-empty';
      unranked.style.padding = '8px 4px';
      unranked.textContent =
        this.activeModalScope === 'career'
          ? `${this.username} — Complete a run to post your Career Score.`
          : `${this.username} — Play ${this.activeModalScope} today to post a score.`;
      this.pinnedEl.appendChild(unranked);
    }
  }
}
