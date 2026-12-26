import {
  BRAWL_QUEUE_MODES,
  BRAWL_SKILLS,
  BRAWL_WEAPONS,
  YGGDRASIL_THEMES,
} from '@shared/brawlConstants';
import type {
  BotLevel,
  BrawlMatchResultRow,
  BrawlQueueMode,
  BrawlQueueState,
  BrawlSkillId,
  MapVoteState,
  OnlinePlayerSummary,
  PartyState,
  ThemeKey,
} from '@shared/types';
import type {
  BrawlLoadoutHudState,
  BrawlPersonalResult,
  BrawlStartMatchOptions,
} from '../game/engine.js';
import { wsClient } from '../net/wsClient';

export interface BrawlLobbyCallbacks {
  onOpenCustomCoop: () => void;
  onToast: (msg: string) => void;
  onAuthChanged: (username: string | null) => void;
  onStartBrawlMatch: (opts: BrawlStartMatchOptions) => void;
  onBrawlRelay: (from: string, kind: string, payload: unknown) => void;
  onBrawlPlayersSync: (
    host: string,
    players: Array<{
      username: string;
      teamId: number;
      colorIdx: number;
      equippedSkills: BrawlSkillId[];
    }>,
  ) => void;
  onExitBrawlMatch: () => void;
  onSkillPointsUpdated: (sp: number) => void;
  onCycleSpectate?: () => void;
  onSkipSpectate?: () => void;
  onTriggerSkillSlot?: (slotIdx: number) => void;
}

export class BrawlLobbyController {
  private callbacks: BrawlLobbyCallbacks;
  private authModal: HTMLElement | null;
  private lobbyModal: HTMLElement | null;
  private voteModal: HTMLElement | null;
  private endModal: HTMLElement | null;
  private personalModal: HTMLElement | null;

  private username: string | null = null;
  private selectedMode: BrawlQueueMode = 'solos';
  private selectedBotLevel: BotLevel = 'medium';
  private party: PartyState | null = null;
  private onlinePlayers: OnlinePlayerSummary[] = [];
  private queue: BrawlQueueState | null = null;
  private queueEndsAtMs: number | null = null;
  private activeVote: MapVoteState | null = null;
  private voteEndsAtMs: number | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private localPlayerId: string | null = null;
  private activeMatchId: string | null = null;
  private authPromiseResolvers: Array<(ok: boolean) => void> = [];

  constructor(callbacks: BrawlLobbyCallbacks) {
    this.callbacks = callbacks;
    this.authModal = document.getElementById('auth-modal');
    this.lobbyModal = document.getElementById('brawl-lobby-modal');
    this.voteModal = document.getElementById('brawl-vote-modal');
    this.endModal = document.getElementById('brawl-end-modal');
    this.personalModal = document.getElementById('brawl-personal-modal');

    this.bindEvents();
    this.bindWsEvents();
    this.bindVisibilitySync();
  }

  private bindVisibilitySync(): void {
    const syncNow = () => {
      if (this.username) {
        wsClient.ensureConnected();
        wsClient.send({ type: 'sync_state', activeMatchId: this.activeMatchId });
      }
      this.tickWallClockCountdowns();
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncNow();
    });
    window.addEventListener('focus', syncNow);
  }

  private ensureCountdownTicker(): void {
    if (!this.queue && !this.activeVote) {
      if (this.countdownTimer !== null) {
        clearInterval(this.countdownTimer);
        this.countdownTimer = null;
      }
      return;
    }
    if (this.countdownTimer !== null) return;
    this.countdownTimer = setInterval(() => this.tickWallClockCountdowns(), 250);
  }

  private tickWallClockCountdowns(): void {
    const now = Date.now();
    if (this.queue && this.queueEndsAtMs !== null) {
      const rem = Math.max(0, Math.ceil((this.queueEndsAtMs - now) / 1000));
      if (rem !== this.queue.secondsRemaining) {
        this.queue = { ...this.queue, secondsRemaining: rem };
        const textEl = document.getElementById('brawl-queue-text');
        if (textEl) {
          textEl.textContent = `QUEUED FOR ${this.queue.mode.toUpperCase()} · ${this.queue.humansCount}/${this.queue.totalSlots} HUMANS · BOT BACKFILL IN ${rem}s`;
        }
      }
    }
    if (this.activeVote && this.voteEndsAtMs !== null) {
      const rem = Math.max(0, Math.ceil((this.voteEndsAtMs - now) / 1000));
      if (rem !== this.activeVote.secondsRemaining) {
        this.activeVote = { ...this.activeVote, secondsRemaining: rem };
        const timerEl = document.getElementById('brawl-vote-timer');
        if (timerEl) timerEl.textContent = `${rem}s`;
      }
    }
  }

  private bindEvents(): void {
    // Auth modal
    document.getElementById('auth-close-btn')?.addEventListener('click', () => {
      this.closeAuth(false);
    });
    document.getElementById('auth-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.submitLogin();
    });

    // Lobby modal
    document.getElementById('brawl-lobby-close')?.addEventListener('click', () => this.closeLobby());

    document.querySelectorAll<HTMLButtonElement>('[data-brawl-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-brawl-mode') as BrawlQueueMode;
        if (mode === 'custom') {
          this.closeLobby();
          this.callbacks.onOpenCustomCoop();
          return;
        }
        this.selectedMode = mode;
        this.renderModes();
      });
    });

    document.getElementById('party-create-btn')?.addEventListener('click', () => {
      if (!this.requireUsername()) return;
      wsClient.send({ type: 'party_create' });
    });
    document.getElementById('party-leave-btn')?.addEventListener('click', () => {
      wsClient.send({ type: 'party_leave' });
    });
    document.getElementById('party-copy-btn')?.addEventListener('click', () => {
      if (!this.party) return;
      const url = `${window.location.origin}/?party=${encodeURIComponent(this.party.code)}`;
      void navigator.clipboard?.writeText(url).catch(() => {});
      this.callbacks.onToast(`Copied party invite (${this.party.code})!`);
    });
    document.getElementById('party-join-btn')?.addEventListener('click', () => {
      if (!this.requireUsername()) return;
      const input = document.getElementById('party-join-input') as HTMLInputElement | null;
      const code = input?.value.trim().toUpperCase() || '';
      if (!code) {
        this.showNotice('Enter a party code first.');
        return;
      }
      wsClient.send({ type: 'party_join', code });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-brawl-bot-lvl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lvl = btn.getAttribute('data-brawl-bot-lvl') as BotLevel;
        if (lvl === 'easy' || lvl === 'medium' || lvl === 'hard') {
          this.selectedBotLevel = lvl;
          this.renderBotLevels();
        }
      });
    });

    document.getElementById('brawl-queue-btn')?.addEventListener('click', () => {
      if (!this.requireUsername()) return;
      if (this.queue) {
        wsClient.send({ type: 'queue_leave' });
        return;
      }
      if (this.selectedMode === 'custom') {
        this.closeLobby();
        this.callbacks.onOpenCustomCoop();
        return;
      }
      wsClient.send({ type: 'queue_join', mode: this.selectedMode, botLevel: this.selectedBotLevel });
    });

    document.getElementById('brawl-queue-cancel')?.addEventListener('click', () => {
      wsClient.send({ type: 'queue_leave' });
    });

    document.getElementById('brawl-hud-exit')?.addEventListener('click', () => {
      wsClient.send({ type: 'brawl_leave' });
      this.activeMatchId = null;
      document.body.classList.remove('brawl-active');
      this.renderSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
      this.callbacks.onExitBrawlMatch();
    });

    document.getElementById('brawl-spec-next')?.addEventListener('click', (e) => {
      this.callbacks.onCycleSpectate?.();
      (e.currentTarget as HTMLButtonElement | null)?.blur();
    });
    document.getElementById('brawl-spec-skip')?.addEventListener('click', (e) => {
      this.callbacks.onSkipSpectate?.();
      (e.currentTarget as HTMLButtonElement | null)?.blur();
    });

    document.getElementById('brawl-personal-play-again')?.addEventListener('click', () => {
      this.activeMatchId = null;
      document.body.classList.remove('brawl-personal-open', 'brawl-active');
      this.renderSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
      this.closePersonalModal();
      this.callbacks.onExitBrawlMatch();
      this.openLobby();
    });
    document.getElementById('brawl-personal-exit')?.addEventListener('click', () => {
      this.activeMatchId = null;
      document.body.classList.remove('brawl-personal-open', 'brawl-active');
      this.renderSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
      this.closePersonalModal();
      this.callbacks.onExitBrawlMatch();
    });

    document.getElementById('brawl-end-lobby-btn')?.addEventListener('click', () => {
      this.endModal?.classList.remove('open');
      this.endModal?.setAttribute('inert', '');
      this.openLobby();
    });
    document.getElementById('brawl-end-menu-btn')?.addEventListener('click', () => {
      this.endModal?.classList.remove('open');
      this.endModal?.setAttribute('inert', '');
    });
  }

  private bindWsEvents(): void {
    wsClient.on('welcome', (msg) => {
      this.party = (msg.party as PartyState | null) ?? null;
      this.queue = (msg.queue as BrawlQueueState | null) ?? null;
      this.queueEndsAtMs = this.queue
        ? (typeof this.queue.endsAtMs === 'number' ? this.queue.endsAtMs : Date.now() + this.queue.secondsRemaining * 1000)
        : null;
      this.activeVote = (msg.vote as MapVoteState | null) ?? null;
      this.voteEndsAtMs = this.activeVote
        ? (typeof this.activeVote.endsAtMs === 'number' ? this.activeVote.endsAtMs : Date.now() + this.activeVote.secondsRemaining * 1000)
        : null;
      this.renderParty();
      this.renderQueue();
      if (this.activeVote) this.showMapVote(this.activeVote);
      this.ensureCountdownTicker();
    });

    wsClient.on('presence', (msg) => {
      this.onlinePlayers = Array.isArray(msg.players)
        ? (msg.players as OnlinePlayerSummary[])
        : [];
      this.renderOnline();
    });

    wsClient.on('party_state', (msg) => {
      this.party = (msg.party as PartyState | null) ?? null;
      this.renderParty();
    });

    wsClient.on('party_invite_received', (msg) => {
      const from = String(msg.from || 'Player');
      const code = String(msg.code || '');
      this.callbacks.onToast(`${from} invited you! Code: ${code}`);
      const input = document.getElementById('party-join-input') as HTMLInputElement | null;
      if (input) input.value = code;
      this.showNotice(`${from} invited you to join party ${code}. Click JOIN to accept!`);
    });

    wsClient.on('queue_state', (msg) => {
      this.queue = (msg.queue as BrawlQueueState | null) ?? null;
      this.queueEndsAtMs = this.queue
        ? (typeof this.queue.endsAtMs === 'number' ? this.queue.endsAtMs : Date.now() + this.queue.secondsRemaining * 1000)
        : null;
      this.renderQueue();
      this.ensureCountdownTicker();
    });

    wsClient.on('map_vote_state', (msg) => {
      const vote = msg.vote as MapVoteState | null;
      if (vote) this.showMapVote(vote);
    });

    wsClient.on('brawl_error', (msg) => {
      const err = String(msg.error || 'Matchmaking error');
      this.showNotice(err);
      this.callbacks.onToast(err);
    });

    wsClient.on('brawl_start', (msg) => {
      const incomingMatchId = String(msg.matchId || '');
      if (this.activeMatchId && this.activeMatchId === incomingMatchId) return;
      this.closeLobby();
      this.hideMapVote();
      this.closePersonalModal();
      this.endModal?.classList.remove('open');
      this.endModal?.setAttribute('inert', '');
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      this.activeMatchId = incomingMatchId;
      this.localPlayerId = String(msg.localPlayerId || this.username || '');
      document.body.classList.add('brawl-active');
      const players: BrawlStartMatchOptions['players'] = Array.isArray(msg.players)
        ? (msg.players as BrawlStartMatchOptions['players'])
        : [
            {
              username: this.localPlayerId,
              teamId: 0,
              colorIdx: 0,
              equippedSkills: ['hulk_leap', 'grapple_slingshot'],
            },
          ];
      this.callbacks.onStartBrawlMatch({
        matchId: this.activeMatchId,
        mode: (msg.mode as Exclude<BrawlQueueMode, 'custom'>) || 'solos',
        botLevel: (msg.botLevel as BotLevel) || this.selectedBotLevel,
        theme: (msg.theme as ThemeKey) || 'slate',
        matchSeed: typeof msg.matchSeed === 'number' ? msg.matchSeed : 1337,
        host: String(msg.host || players[0]?.username || this.localPlayerId),
        players,
        localPlayerId: this.localPlayerId,
      });
    });

    wsClient.on('brawl_relay', (msg) => {
      if (!this.activeMatchId) return;
      const from = String(msg.from || '');
      const kind = String(msg.kind || '');
      this.callbacks.onBrawlRelay(from, kind, msg.payload);
    });

    wsClient.on('brawl_players_sync', (msg) => {
      if (!this.activeMatchId) return;
      const host = String(msg.host || '');
      const players = Array.isArray(msg.players)
        ? (msg.players as BrawlStartMatchOptions['players'])
        : [];
      this.callbacks.onBrawlPlayersSync(host, players);
    });

    wsClient.on('brawl_sp_sync', (msg) => {
      if (typeof msg.skillPoints === 'number') {
        this.callbacks.onSkillPointsUpdated(msg.skillPoints);
      }
    });

    wsClient.on('brawl_end', (msg) => {
      if (this.personalModal?.classList.contains('open')) {
        if (typeof msg.skillPoints === 'number') {
          this.callbacks.onSkillPointsUpdated(msg.skillPoints);
        }
        return;
      }
      this.activeMatchId = null;
      document.body.classList.remove('brawl-active', 'brawl-personal-open');
      this.renderSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
      this.callbacks.onExitBrawlMatch();
      if (typeof msg.skillPoints === 'number') {
        this.callbacks.onSkillPointsUpdated(msg.skillPoints);
      }
      this.showEndModal(
        msg.mode as string,
        msg.theme as ThemeKey,
        (msg.winnerTeamId as number | null) ?? null,
        (msg.results as BrawlMatchResultRow[]) ?? [],
      );
    });
  }

  setUsername(username: string | null): void {
    this.username = username;
    wsClient.setUsername(username);
  }

  isOpen(): boolean {
    return Boolean(
      this.authModal?.classList.contains('open') ||
        this.lobbyModal?.classList.contains('open') ||
        this.voteModal?.classList.contains('open') ||
        this.endModal?.classList.contains('open') ||
        this.personalModal?.classList.contains('open'),
    );
  }

  closeFromEscape(): void {
    if (this.authModal?.classList.contains('open')) this.closeAuth(false);
    else if (this.lobbyModal?.classList.contains('open')) this.closeLobby();
    else if (this.personalModal?.classList.contains('open')) {
      this.activeMatchId = null;
      document.body.classList.remove('brawl-personal-open', 'brawl-active');
      this.renderSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
      this.closePersonalModal();
      this.callbacks.onExitBrawlMatch();
    }
    else if (this.endModal?.classList.contains('open')) {
      this.endModal.classList.remove('open');
      this.endModal.setAttribute('inert', '');
    }
  }

  private closePersonalModal(): void {
    this.personalModal?.classList.remove('open');
    this.personalModal?.setAttribute('inert', '');
  }

  requireUsername(): boolean {
    if (this.username) return true;
    this.openAuth();
    return false;
  }

  openAuth(): Promise<boolean> {
    this.authModal?.classList.add('open');
    this.authModal?.removeAttribute('inert');
    const errEl = document.getElementById('auth-err');
    if (errEl) errEl.textContent = '';
    const input = document.getElementById('auth-username-input') as HTMLInputElement | null;
    if (input) {
      input.value = this.username || '';
      setTimeout(() => input.focus(), 40);
    }
    return new Promise((resolve) => {
      this.authPromiseResolvers.push(resolve);
    });
  }

  private closeAuth(ok: boolean): void {
    this.authModal?.classList.remove('open');
    this.authModal?.setAttribute('inert', '');
    const list = this.authPromiseResolvers.splice(0);
    for (const r of list) r(ok);
  }

  private async submitLogin(): Promise<void> {
    const input = document.getElementById('auth-username-input') as HTMLInputElement | null;
    const errEl = document.getElementById('auth-err');
    const raw = input?.value.trim() || '';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: raw }),
      });
      const data = (await res.json()) as { ok?: boolean; username?: string; error?: string };
      if (!res.ok || !data.ok || !data.username) {
        if (errEl) errEl.textContent = data.error || 'Invalid username';
        return;
      }
      this.setUsername(data.username);
      this.callbacks.onAuthChanged(data.username);
      this.callbacks.onToast(`Signed in as ${data.username}`);
      this.closeAuth(true);
    } catch {
      if (errEl) errEl.textContent = 'Network error signing in.';
    }
  }

  openLobby(autoPartyCode?: string): void {
    this.lobbyModal?.classList.add('open');
    this.lobbyModal?.removeAttribute('inert');
    this.renderModes();
    this.renderParty();
    this.renderOnline();
    this.renderQueue();
    wsClient.ensureConnected();
    if (autoPartyCode) {
      const input = document.getElementById('party-join-input') as HTMLInputElement | null;
      if (input) input.value = autoPartyCode.toUpperCase();
    }
  }

  closeLobby(): void {
    this.lobbyModal?.classList.remove('open');
    this.lobbyModal?.setAttribute('inert', '');
  }

  private showNotice(text: string): void {
    const el = document.getElementById('brawl-notice-bar');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    setTimeout(() => {
      if (el.textContent === text) el.classList.remove('show');
    }, 4500);
  }

  private renderModes(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-brawl-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-brawl-mode') === this.selectedMode);
    });
    const queueBtn = document.getElementById('brawl-queue-btn') as HTMLButtonElement | null;
    if (queueBtn && !this.queue && this.selectedMode !== 'custom') {
      queueBtn.textContent = `FIND ${BRAWL_QUEUE_MODES[this.selectedMode].label} MATCH`;
    }
    this.renderBotLevels();
  }

  private renderBotLevels(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-brawl-bot-lvl]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-brawl-bot-lvl') === this.selectedBotLevel);
    });
  }

  private renderParty(): void {
    const slotsEl = document.getElementById('party-slots');
    const codeEl = document.getElementById('party-code-pill');
    const leaveBtn = document.getElementById('party-leave-btn') as HTMLButtonElement | null;
    const copyBtn = document.getElementById('party-copy-btn') as HTMLButtonElement | null;

    if (codeEl) {
      codeEl.textContent = this.party ? `CODE: ${this.party.code}` : 'SOLO PARTY';
    }
    if (leaveBtn) leaveBtn.style.display = this.party ? 'inline-flex' : 'none';
    if (copyBtn) copyBtn.style.display = this.party ? 'inline-flex' : 'none';

    if (!slotsEl) return;
    slotsEl.innerHTML = '';
    const members = this.party?.members ?? (this.username ? [{ username: this.username, ready: true, isLeader: true, equippedSkills: [] }] : []);
    for (let i = 0; i < 4; i++) {
      const m = members[i];
      const div = document.createElement('div');
      if (!m) {
        div.className = 'party-slot empty';
        div.textContent = `SLOT ${i + 1} · OPEN`;
      } else {
        div.className = 'party-slot';
        const badges = (m.equippedSkills || [])
          .map((sid) => `<span class="party-skill-chip">${BRAWL_SKILLS[sid]?.icon ?? ''}</span>`)
          .join('');
        div.innerHTML = `
          <div class="party-slot-name">${m.isLeader ? '👑 ' : ''}${m.username}</div>
          <div class="party-slot-badges">${badges || '<span class="party-skill-chip">READY</span>'}</div>
        `;
      }
      slotsEl.appendChild(div);
    }
  }

  private renderOnline(): void {
    const listEl = document.getElementById('brawl-online-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    const others = this.onlinePlayers.filter((p) => p.username !== this.username);
    if (others.length === 0) {
      listEl.innerHTML = `<span style="font-size:11px;color:#64748b;font-family:'IBM Plex Mono',monospace;">Only you are online right now — queues backfill with smart bots in 10s!</span>`;
      return;
    }
    for (const p of others) {
      const chip = document.createElement('div');
      chip.className = 'online-chip';
      chip.innerHTML = `<span class="online-dot"></span><span>${p.username}</span>`;
      const invBtn = document.createElement('button');
      invBtn.type = 'button';
      invBtn.className = 'brawl-mini-btn';
      invBtn.textContent = 'INVITE';
      invBtn.style.padding = '2px 6px';
      invBtn.addEventListener('click', () => {
        wsClient.send({ type: 'party_invite', to: p.username });
        this.callbacks.onToast(`Invited ${p.username}!`);
      });
      chip.appendChild(invBtn);
      listEl.appendChild(chip);
    }
  }

  private renderQueue(): void {
    const banner = document.getElementById('brawl-queue-banner');
    const textEl = document.getElementById('brawl-queue-text');
    const queueBtn = document.getElementById('brawl-queue-btn') as HTMLButtonElement | null;
    if (!this.queue) {
      banner?.classList.remove('active');
      if (queueBtn && this.selectedMode !== 'custom') {
        queueBtn.textContent = `FIND ${BRAWL_QUEUE_MODES[this.selectedMode].label} MATCH`;
      }
      return;
    }
    banner?.classList.add('active');
    if (textEl) {
      textEl.textContent = `QUEUED FOR ${this.queue.mode.toUpperCase()} · ${this.queue.humansCount}/${this.queue.totalSlots} HUMANS · BOT BACKFILL IN ${this.queue.secondsRemaining}s`;
    }
    if (queueBtn) queueBtn.textContent = 'CANCEL QUEUE';
  }

  private showMapVote(vote: MapVoteState): void {
    this.activeVote = vote;
    this.voteEndsAtMs = typeof vote.endsAtMs === 'number' ? vote.endsAtMs : Date.now() + vote.secondsRemaining * 1000;
    this.ensureCountdownTicker();
    this.closeLobby();
    this.voteModal?.classList.add('open');
    this.voteModal?.removeAttribute('inert');
    const timerEl = document.getElementById('brawl-vote-timer');
    if (timerEl) timerEl.textContent = `${vote.secondsRemaining}s`;
    const grid = document.getElementById('brawl-vote-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const myChoice = this.username ? vote.votes[this.username] : undefined;
    for (const theme of vote.options) {
      const spec = YGGDRASIL_THEMES[theme];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `vote-card${myChoice === theme ? ' selected' : ''}`;

      // Pull the REAL 3D arena snapshot photo rendered by engine.js!
      const srcCanvas = document.querySelector<HTMLCanvasElement>(
        `.start-theme-bar .theme-btn[data-theme="${theme}"] canvas.map-thumb`,
      );
      let thumbHtml = `<div class="vote-swatch" style="background:linear-gradient(135deg, ${spec.bgTop}, ${spec.bgMid}, ${spec.accent});"></div>`;
      if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
        try {
          const dataUrl = srcCanvas.toDataURL('image/png');
          thumbHtml = `<img class="vote-thumb" src="${dataUrl}" alt="${theme.toUpperCase()} Arena" />`;
        } catch {
          // Keep gradient fallback if canvas tainted
        }
      }

      btn.innerHTML = `
        ${thumbHtml}
        <div class="vote-theme-name">${theme.toUpperCase()}</div>
        <div class="vote-count-pill">${vote.counts[theme] ?? 0} VOTE${(vote.counts[theme] ?? 0) === 1 ? '' : 'S'}</div>
      `;
      btn.addEventListener('click', () => {
        wsClient.send({ type: 'map_vote', theme });
      });
      grid.appendChild(btn);
    }
  }

  notifySkillsChanged(): void {
    wsClient.send({ type: 'skills_sync' });
  }

  private hideMapVote(): void {
    this.activeVote = null;
    this.voteEndsAtMs = null;
    this.ensureCountdownTicker();
    this.voteModal?.classList.remove('open');
    this.voteModal?.setAttribute('inert', '');
  }

  renderLoadoutHud(hud: BrawlLoadoutHudState): void {
    const bar = document.getElementById('brawl-loadout-bar');
    if (!bar) return;
    const wDef = hud.weapon ? BRAWL_WEAPONS[hud.weapon] : null;
    let html = `
      <div class="brawl-slot weapon">
        <div class="brawl-slot-key">[E / LMB]</div>
        <div class="brawl-slot-ico">${wDef ? wDef.icon : '—'}</div>
        <div class="brawl-slot-lbl">${wDef ? `${wDef.shortName} ×${hud.weaponAmmo}` : 'EMPTY'}</div>
      </div>
    `;
    hud.skills.forEach((s, idx) => {
      const sDef = BRAWL_SKILLS[s.id];
      if (!sDef) return;
      const pct = s.maxSec > 0 ? Math.max(0, Math.min(100, (s.remainingSec / s.maxSec) * 100)) : 0;
      const lbl =
        s.state === 'primed'
          ? `TRIGGER ${s.remainingSec.toFixed(1)}s`
          : s.state === 'cooldown'
            ? `${s.remainingSec.toFixed(1)}s`
            : sDef.shortName;
      html += `
        <button type="button" class="brawl-slot ${s.state}" data-skill-slot="${idx}">
          <div class="brawl-slot-key">[${idx + 1}]</div>
          <div class="brawl-slot-ico">${sDef.icon}</div>
          <div class="brawl-slot-lbl">${lbl}</div>
          ${s.state === 'primed' ? `<div class="brawl-slot-fill" style="width:${pct}%"></div>` : ''}
        </button>
      `;
    });
    bar.innerHTML = html;
    bar.querySelectorAll<HTMLButtonElement>('[data-skill-slot]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const slotIdx = Number(btn.getAttribute('data-skill-slot'));
        this.callbacks.onTriggerSkillSlot?.(slotIdx);
        btn.blur();
      });
    });
  }

  renderSpectateHud(hud: { active: boolean; targetName: string; anyHumanAlive: boolean }): void {
    const bar = document.getElementById('brawl-spec-bar');
    if (!bar) return;
    bar.classList.toggle('show', hud.active);
    const lbl = document.getElementById('brawl-spec-target');
    if (lbl && hud.active) {
      lbl.textContent = `SPECTATING · ${hud.targetName}`;
    }
    const skipBtn = document.getElementById('brawl-spec-skip') as HTMLButtonElement | null;
    if (skipBtn) {
      skipBtn.style.display = hud.active ? 'inline-flex' : 'none';
    }
  }

  showPersonalResult(res: BrawlPersonalResult): void {
    this.closeLobby();
    this.hideMapVote();
    this.endModal?.classList.remove('open');
    this.endModal?.setAttribute('inert', '');
    this.personalModal?.classList.add('open');
    this.personalModal?.removeAttribute('inert');

    const ordinal = (n: number): string => {
      const mod100 = n % 100;
      if (mod100 >= 11 && mod100 <= 13) return `${n}TH`;
      const mod10 = n % 10;
      if (mod10 === 1) return `${n}ST`;
      if (mod10 === 2) return `${n}ND`;
      if (mod10 === 3) return `${n}RD`;
      return `${n}TH`;
    };

    const kicker = document.getElementById('brawl-personal-kicker');
    if (kicker) kicker.textContent = `${res.mode.toUpperCase()} · ${res.theme.toUpperCase()} ARENA`;

    const placeEl = document.getElementById('brawl-personal-place');
    if (placeEl) placeEl.textContent = `${ordinal(res.placement)} PLACE`;

    const ofEl = document.getElementById('brawl-personal-of');
    if (ofEl) ofEl.textContent = `OUT OF ${res.totalPlayers}`;

    const nameEl = document.getElementById('brawl-personal-name');
    if (nameEl) nameEl.textContent = res.username;

    const timeEl = document.getElementById('brawl-personal-time');
    if (timeEl) timeEl.textContent = `${res.survivedSec.toFixed(1)}s`;

    const koEl = document.getElementById('brawl-personal-ko');
    if (koEl) koEl.textContent = String(res.ko);

    const dmgEl = document.getElementById('brawl-personal-dmg');
    if (dmgEl) dmgEl.textContent = String(res.damageDealt);

    const scoreEl = document.getElementById('brawl-personal-score');
    if (scoreEl) scoreEl.textContent = String(res.score);

    this.drawPersonalAvatar(res.playerColorHex || '#38BDF8');
  }

  private drawPersonalAvatar(suitColor: string): void {
    const canvas = document.getElementById('brawl-personal-avatar') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle ground shadow matching the blocky arena vibe
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fillRect(46, 174, 88, 12);

    // Legs & shoes
    ctx.fillStyle = suitColor;
    ctx.fillRect(62, 128, 22, 38);
    ctx.fillRect(96, 128, 22, 38);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(60, 162, 26, 16);
    ctx.fillRect(94, 162, 26, 16);

    // Arms
    ctx.fillStyle = suitColor;
    ctx.fillRect(36, 78, 20, 44);
    ctx.fillRect(124, 78, 20, 44);
    ctx.fillStyle = '#F2C49B';
    ctx.fillRect(38, 120, 16, 12);
    ctx.fillRect(126, 120, 16, 12);

    // Torso, shirt, tie
    ctx.fillStyle = suitColor;
    ctx.fillRect(58, 76, 64, 54);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(80, 78, 20, 40);
    ctx.fillStyle = '#0EA5E9';
    ctx.fillRect(87, 82, 6, 34);

    // Neck
    ctx.fillStyle = '#F2C49B';
    ctx.fillRect(80, 68, 20, 10);

    // Head
    ctx.fillStyle = '#F2C49B';
    ctx.fillRect(60, 26, 60, 44);

    // Hair (matches buildRunner dark brown hair)
    ctx.fillStyle = '#2B1B10';
    ctx.fillRect(56, 16, 68, 18);
    ctx.fillRect(56, 26, 10, 14);
    ctx.fillRect(114, 26, 10, 14);

    // Eyes & mouth
    ctx.fillStyle = '#111827';
    ctx.fillRect(72, 42, 8, 9);
    ctx.fillRect(100, 42, 8, 9);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(73, 43, 3, 3);
    ctx.fillRect(101, 43, 3, 3);
    ctx.fillStyle = '#7F1D1D';
    ctx.fillRect(82, 56, 16, 5);
  }

  private showEndModal(
    mode: string,
    theme: ThemeKey,
    winnerTeamId: number | null,
    results: BrawlMatchResultRow[],
  ): void {
    this.endModal?.classList.add('open');
    this.endModal?.removeAttribute('inert');
    const kicker = document.getElementById('brawl-end-kicker');
    if (kicker) kicker.textContent = `${mode.toUpperCase()} · ${theme.toUpperCase()} · LAST STANDING`;

    const sorted = [...results].sort((a, b) => a.placement - b.placement);
    const podiumEl = document.getElementById('brawl-podium');
    if (podiumEl) {
      const topByPlace = new Map<number, BrawlMatchResultRow>();
      for (const r of sorted) {
        if (r.placement >= 1 && r.placement <= 3 && !topByPlace.has(r.placement)) {
          topByPlace.set(r.placement, r);
        }
      }
      const order: Array<{ place: 1 | 2 | 3; cls: string; label: string; crown: string }> = [
        { place: 2, cls: 'is-2nd', label: '2ND', crown: '' },
        { place: 1, cls: 'is-1st', label: '1ST', crown: '👑' },
        { place: 3, cls: 'is-3rd', label: '3RD', crown: '' },
      ];
      podiumEl.innerHTML = order
        .map(({ place, cls, label, crown }) => {
          const r = topByPlace.get(place);
          if (!r) return `<div class="podium-col ${cls} is-empty"></div>`;
          const timeStr = typeof r.survivedSec === 'number' ? `${r.survivedSec.toFixed(0)}s` : `♥${r.stocksLeft}`;
          const isMe = Boolean(this.username && r.name === this.username);
          const isWin = winnerTeamId !== null ? r.teamId === winnerTeamId : r.placement === 1;
          return `
        <div class="podium-col ${cls}${isMe ? ' is-me' : ''}${isWin ? ' is-win' : ''}">
          <div class="podium-meta">
            ${crown ? `<div class="podium-crown" aria-hidden="true">${crown}</div>` : ''}
            <div class="podium-name" title="${r.name}">${r.name}${isMe ? ' (YOU)' : ''}</div>
            <div class="podium-stats">${timeStr} · KO ${r.ko}</div>
            <div class="podium-sp">+${r.skillPointsEarned} SP</div>
          </div>
          <div class="podium-step">
            <span class="podium-place">${label}</span>
          </div>
        </div>`;
        })
        .join('');
    }

    const rowsEl = document.getElementById('brawl-end-rows');
    if (!rowsEl) return;
    const rest = sorted.filter((r) => r.placement > 3);
    rowsEl.innerHTML = rest
      .map((r) => {
        const timeStr = typeof r.survivedSec === 'number' ? `${r.survivedSec.toFixed(0)}s` : `♥${r.stocksLeft}`;
        const isMe = Boolean(this.username && r.name === this.username);
        const isWin = winnerTeamId !== null && r.teamId === winnerTeamId;
        return `
      <div class="brawl-end-row${isWin ? ' win' : ''}${isMe ? ' me' : ''}">
        <strong>#${r.placement}</strong>
        <span class="brawl-end-name" style="color:${isMe ? '#0369a1' : '#111827'};">${r.name}${isMe ? ' (YOU)' : ''}</span>
        <span>${timeStr}</span>
        <span>KO ${r.ko}</span>
        <span class="brawl-end-score">${r.score} PTS</span>
        <span class="brawl-end-sp">+${r.skillPointsEarned} SP</span>
      </div>`;
      })
      .join('');
  }
}
