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
  BrawlSnapshot,
  MapVoteState,
  OnlinePlayerSummary,
  PartyState,
  ThemeKey,
} from '@shared/types';
import { wsClient } from '../net/wsClient';

export interface BrawlLobbyCallbacks {
  onOpenCustomCoop: () => void;
  onToast: (msg: string) => void;
  onAuthChanged: (username: string | null) => void;
  onStartBrawlMatch: (opts: {
    matchId: string;
    mode: Exclude<BrawlQueueMode, 'custom'>;
    theme: ThemeKey;
    localPlayerId: string;
  }) => void;
  onBrawlSnapshot: (snapshot: BrawlSnapshot) => void;
  onExitBrawlMatch: () => void;
  onSkillPointsUpdated: (sp: number) => void;
}

export class BrawlLobbyController {
  private callbacks: BrawlLobbyCallbacks;
  private authModal: HTMLElement | null;
  private lobbyModal: HTMLElement | null;
  private voteModal: HTMLElement | null;
  private endModal: HTMLElement | null;

  private username: string | null = null;
  private selectedMode: BrawlQueueMode = 'solos';
  private selectedBotLevel: BotLevel = 'medium';
  private party: PartyState | null = null;
  private onlinePlayers: OnlinePlayerSummary[] = [];
  private queue: BrawlQueueState | null = null;
  private activeVote: MapVoteState | null = null;
  private localPlayerId: string | null = null;
  private activeMatchId: string | null = null;
  private authPromiseResolvers: Array<(ok: boolean) => void> = [];

  constructor(callbacks: BrawlLobbyCallbacks) {
    this.callbacks = callbacks;
    this.authModal = document.getElementById('auth-modal');
    this.lobbyModal = document.getElementById('brawl-lobby-modal');
    this.voteModal = document.getElementById('brawl-vote-modal');
    this.endModal = document.getElementById('brawl-end-modal');

    this.bindEvents();
    this.bindWsEvents();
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
      this.activeVote = (msg.vote as MapVoteState | null) ?? null;
      this.renderParty();
      this.renderQueue();
      if (this.activeVote) this.showMapVote(this.activeVote);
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
      this.renderQueue();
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
      this.closeLobby();
      this.hideMapVote();
      this.activeMatchId = String(msg.matchId || '');
      this.localPlayerId = String(msg.localPlayerId || this.username || '');
      document.body.classList.add('brawl-active');
      this.callbacks.onStartBrawlMatch({
        matchId: this.activeMatchId,
        mode: msg.mode as Exclude<BrawlQueueMode, 'custom'>,
        theme: msg.theme as ThemeKey,
        localPlayerId: this.localPlayerId,
      });
    });

    wsClient.on('brawl_snapshot', (msg) => {
      const snap = msg.snapshot as BrawlSnapshot | undefined;
      if (!snap) return;
      if (!this.activeMatchId) return;
      this.updateBrawlHud(snap);
      this.callbacks.onBrawlSnapshot(snap);
    });

    wsClient.on('brawl_end', (msg) => {
      this.activeMatchId = null;
      document.body.classList.remove('brawl-active');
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
        this.endModal?.classList.contains('open'),
    );
  }

  closeFromEscape(): void {
    if (this.authModal?.classList.contains('open')) this.closeAuth(false);
    else if (this.lobbyModal?.classList.contains('open')) this.closeLobby();
    else if (this.endModal?.classList.contains('open')) {
      this.endModal.classList.remove('open');
      this.endModal.setAttribute('inert', '');
    }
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

  private hideMapVote(): void {
    this.activeVote = null;
    this.voteModal?.classList.remove('open');
    this.voteModal?.setAttribute('inert', '');
  }

  private updateBrawlHud(snap: BrawlSnapshot): void {
    const remaining = Math.max(0, snap.duration - snap.elapsed);
    const mm = Math.floor(remaining / 60);
    const ss = Math.floor(remaining % 60).toString().padStart(2, '0');
    const timerEl = document.getElementById('brawl-timer-val');
    if (timerEl) {
      timerEl.textContent = `${mm}:${ss}`;
      timerEl.classList.toggle('sudden', snap.suddenDeath);
    }
    const ringEl = document.getElementById('brawl-ring-tag');
    if (ringEl) {
      ringEl.textContent = snap.suddenDeath
        ? 'SUDDEN DEATH · 1 LIFE LEFT'
        : snap.nextRingLabel
          ? `${snap.nextRingLabel} IN ${snap.nextRingInSec}s`
          : 'FINAL RING';
    }

    const bossBanner = document.getElementById('brawl-boss-banner');
    if (bossBanner) {
      if (snap.bossEvent?.active) {
        bossBanner.textContent = `⚠ ${snap.bossEvent.label} · ${Math.ceil(snap.bossEvent.remainingSec)}s`;
        bossBanner.classList.add('show');
      } else {
        bossBanner.classList.remove('show');
      }
    }

    const me = snap.actors.find((a) => a.id === this.localPlayerId);
    if (!me) return;

    const stocksEl = document.getElementById('brawl-stocks-pill');
    if (stocksEl) {
      stocksEl.textContent = `LIVES ${'♥'.repeat(me.stocks)}${'♡'.repeat(Math.max(0, 3 - me.stocks))}`;
    }
    const scoreEl = document.getElementById('brawl-score-pill');
    if (scoreEl) {
      scoreEl.textContent = `KO ${me.ko} · PTS ${me.score}`;
    }
    const buffEl = document.getElementById('brawl-buff-pill');
    if (buffEl) {
      if (me.slateBuffTimer > 0) {
        buffEl.style.display = 'inline-flex';
        buffEl.textContent = `⚡ SNOO BUFF ${me.slateBuffTimer.toFixed(1)}s`;
      } else {
        buffEl.style.display = 'none';
      }
    }

    // Loadout bar (Weapon + 2–3 Skills)
    const bar = document.getElementById('brawl-loadout-bar');
    if (!bar) return;
    const wDef = me.weapon ? BRAWL_WEAPONS[me.weapon] : null;
    let html = `
      <div class="brawl-slot weapon">
        <div class="brawl-slot-key">[E / LMB]</div>
        <div class="brawl-slot-ico">${wDef ? wDef.icon : '—'}</div>
        <div class="brawl-slot-lbl">${wDef ? `${wDef.shortName} ×${me.weaponAmmo}` : 'EMPTY'}</div>
      </div>
    `;
    me.skills.forEach((s, idx) => {
      const sDef = BRAWL_SKILLS[s.id];
      const pct = s.maxSec > 0 ? Math.max(0, Math.min(100, (s.remainingSec / s.maxSec) * 100)) : 0;
      const lbl =
        s.state === 'primed'
          ? `TRIGGER ${s.remainingSec.toFixed(1)}s`
          : s.state === 'cooldown'
            ? `${s.remainingSec.toFixed(1)}s`
            : sDef.shortName;
      html += `
        <div class="brawl-slot ${s.state}">
          <div class="brawl-slot-key">[${idx + 1}]</div>
          <div class="brawl-slot-ico">${sDef.icon}</div>
          <div class="brawl-slot-lbl">${lbl}</div>
          ${s.state === 'primed' ? `<div class="brawl-slot-fill" style="width:${pct}%"></div>` : ''}
        </div>
      `;
    });
    bar.innerHTML = html;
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
    if (kicker) kicker.textContent = `${mode.toUpperCase()} · ${theme.toUpperCase()} ARENA`;
    const rowsEl = document.getElementById('brawl-end-rows');
    if (!rowsEl) return;
    rowsEl.innerHTML = results
      .map(
        (r) => `
      <div class="brawl-end-row ${r.teamId === winnerTeamId ? 'win' : ''}">
        <strong>#${r.placement}</strong>
        <span style="color:${r.color};font-weight:700;">${r.name}</span>
        <span>♥ ${r.stocksLeft}</span>
        <span>KO ${r.ko}</span>
        <span>${r.score}</span>
        <span style="color:#fde047;">+${r.skillPointsEarned} SP</span>
      </div>`,
      )
      .join('');
  }
}
