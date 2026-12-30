import { setEscPointerHint } from './escPointerHint';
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
  BrawlWeaponId,
  MapVoteState,
  MatchRewardSummary,
  OnlinePlayerSummary,
  PartyState,
  ProgressionSnapshot,
  ThemeKey,
} from '@shared/types';
import type {
  BrawlLoadoutHudState,
  BrawlPersonalResult,
  BrawlStartMatchOptions,
} from '../game/engine.js';
import { wsClient } from '../net/wsClient';

// Crisp monochrome geometric SVG icon paths (reusing Skill Tree icon style — ZERO emojis)
const SKILL_SVG_PATHS: Record<BrawlSkillId, string> = {
  anchor_slam:
    'M3 0h2v1h-2zM2 2h4v1h-4zM3 1h2v5h-2zM0 4h1v2h-1zM7 4h1v2h-1zM1 6h6v1h-6zM3 7h2v1h-2z',
  meteor_surf:
    'M0 0h2v1h-2zM1 1h2v1h-2zM2 2h2v1h-2zM4 3h3v1h-3zM3 4h5v3h-5zM4 7h3v1h-3z',
  hulk_leap:
    'M3 0h2v2h-2zM0 0h1v1h-1zM7 0h1v1h-1zM1 1h1v1h-1zM6 1h1v1h-1zM0 3h8v2h-8zM3 5h2v3h-2zM1 6h1v1h-1zM6 6h1v1h-1z',
  grapple_slingshot:
    'M4 0h1v6h-1zM1 4h1v2h-1zM2 6h2v1h-2zM1 3h2v1h-2zM3 0h3v1h-3z',
  kinetic_reflector:
    'M1 0h6v4h-6zM2 4h4v2h-4zM3 6h2v2h-2z',
  phantom_decoy:
    'M2 0h4v1h-4zM1 1h6v1h-6zM0 2h2v2h-2zM3 2h2v2h-2zM6 2h2v2h-2zM0 4h8v3h-8zM0 7h2v1h-2zM3 7h2v1h-2zM6 7h2v1h-2z',
  chrono_blink:
    'M2 0h4v1h-4zM1 1h1v6h-1zM6 1h1v6h-1zM2 7h4v1h-4zM3 2h2v2h-2zM4 4h2v1h-2z',
  shockwave_whip:
    'M0 5h2v1h-2zM2 3h2v2h-2zM4 1h2v2h-2zM6 0h2v3h-2zM5 3h2v2h-2zM3 5h2v2h-2z',
  tectonic_wall:
    'M0 1h2v7h-2zM6 1h2v7h-2zM2 2h4v5h-4zM2 0h4v1h-4z',
  overclock_surge:
    'M4 0h2v3h2v1h-4v4h-1v-4h-3v-1h3v-3z',
  vortex_swap:
    'M2 0h4v1h-4zM0 2h2v4h-2zM6 2h2v4h-2zM2 7h4v1h-4zM3 3h2v2h-2z',
};

const WEAPON_SVG_PATHS: Record<BrawlWeaponId, string> = {
  rocket_launcher:
    'M1 3h5v2h-5zM6 2h1v4h-1zM7 3h1v2h-1zM0 2h1v1h-1zM0 5h1v1h-1z',
  knockback_pistol:
    'M1 2h6v2h-6zM1 4h2v3h-2zM3 4h1v1h-1zM7 2.5h1v1h-1z',
  tile_breaker:
    'M0 1h8v1h-8zM0 2h2v5h-2zM6 2h2v5h-2zM2 6h4v1h-4zM3 3h2v2h-2z',
  bumper_drone:
    'M0 1h2v1h-2zM6 1h2v1h-2zM2 2h4v3h-4zM3 3h2v1h-2zM0 5h2v1h-2zM6 5h2v1h-2z',
  lasso_swap:
    'M1 1h5v1h-5zM5 0h1v3h-1zM2 6h5v1h-5zM2 5h1v3h-1z',
  gravity_well:
    'M2 0h4v1h-4zM1 1h1v6h-1zM6 1h1v6h-1zM2 7h4v1h-4zM3 3h2v2h-2z',
  pinball_pad:
    'M2 1h4v1h-4zM1 2h6v2h-6zM3 4h2v2h-2zM1 6h6v1h-6z',
  frost_skates:
    'M3 0h2v8h-2zM0 3h8v2h-8zM1 1h1v1h-1zM6 1h1v1h-1zM1 6h1v1h-1zM6 6h1v1h-1z',
};

function arcPolar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy - r * Math.sin(rad)];
}

function arcSectorPath(cx: number, cy: number, rIn: number, rOut: number, aStart: number, aEnd: number): string {
  const [xOS, yOS] = arcPolar(cx, cy, rOut, aStart);
  const [xOE, yOE] = arcPolar(cx, cy, rOut, aEnd);
  const [xIE, yIE] = arcPolar(cx, cy, rIn, aEnd);
  const [xIS, yIS] = arcPolar(cx, cy, rIn, aStart);
  return `M ${xOS.toFixed(2)} ${yOS.toFixed(2)} A ${rOut} ${rOut} 0 0 1 ${xOE.toFixed(2)} ${yOE.toFixed(2)} L ${xIE.toFixed(2)} ${yIE.toFixed(2)} A ${rIn} ${rIn} 0 0 0 ${xIS.toFixed(2)} ${yIS.toFixed(2)} Z`;
}

function arcRimPath(cx: number, cy: number, r: number, aStart: number, aEnd: number): string {
  const [xS, yS] = arcPolar(cx, cy, r, aStart);
  const [xE, yE] = arcPolar(cx, cy, r, aEnd);
  return `M ${xS.toFixed(2)} ${yS.toFixed(2)} A ${r} ${r} 0 0 1 ${xE.toFixed(2)} ${yE.toFixed(2)}`;
}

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
  onPlayAgainCustom?: () => boolean;
  onSkillPointsUpdated: (sp: number) => void;
  onProgressionSnapshot?: (snapshot: ProgressionSnapshot) => void;
  onMatchReward?: (containerId: string, reward: MatchRewardSummary | null) => void;
  onCycleSpectate?: () => void;
  onSkipSpectate?: () => void;
  onTriggerSkillSlot?: (slotIdx: number) => void;
  onTriggerDash?: () => void;
  onTriggerJump?: () => void;
  onFireWeapon?: () => void;
  getLocalEquippedSkills?: () => BrawlSkillId[];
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
  private queue: BrawlQueueState | null = null;
  private queueEndsAtMs: number | null = null;
  private activeVote: MapVoteState | null = null;
  private voteEndsAtMs: number | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private localPlayerId: string | null = null;
  private activeMatchId: string | null = null;
  private pendingCopyInvite = false;
  private lastHudRenderKey = '';
  private lastHudStructuralKey = '';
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
    document.getElementById('brawl-lobby-close')?.addEventListener('click', () => {
      if (this.queue) return;
      this.closeLobby();
    });

    document.querySelectorAll<HTMLButtonElement>('[data-brawl-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.queue) return;
        const mode = btn.getAttribute('data-brawl-mode') as BrawlQueueMode;
        if (mode === 'custom') {
          this.closeLobby();
          this.callbacks.onOpenCustomCoop();
          return;
        }
        this.selectedMode = mode;
        if (mode === 'solos' && this.party && this.party.members.length === 1) {
          wsClient.send({ type: 'party_leave' });
        } else if (mode === 'solos' && this.party && this.party.members.length > 1) {
          this.showNotice('Leave your party or pick Duos/Trios/Squads to queue with teammates.');
        }
        this.renderModes();
        this.renderParty();
        if (mode !== 'solos' && !this.party && this.username) {
          wsClient.send({ type: 'party_create' });
        }
      });
    });

    document.getElementById('party-create-btn')?.addEventListener('click', () => {
      if (this.queue) return;
      if (!this.requireUsername()) return;
      wsClient.send({ type: 'party_create' });
    });
    document.getElementById('party-leave-btn')?.addEventListener('click', () => {
      if (this.queue) return;
      wsClient.send({ type: 'party_leave' });
    });
    document.getElementById('party-copy-btn')?.addEventListener('click', () => {
      if (this.queue) return;
      this.copyPartyInviteLink();
    });
    document.getElementById('party-join-btn')?.addEventListener('click', () => {
      if (this.queue) return;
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
        if (this.queue) return;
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
      if (this.callbacks.onPlayAgainCustom?.()) {
        return;
      }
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
      setEscPointerHint(false);
      this.openLobby();
    });
    document.getElementById('brawl-end-menu-btn')?.addEventListener('click', () => {
      this.endModal?.classList.remove('open');
      this.endModal?.setAttribute('inert', '');
      setEscPointerHint(false);
    });
  }

  private bindWsEvents(): void {
    wsClient.onStatus((connected) => {
      if (!connected && this.queue) {
        this.queue = null;
        this.queueEndsAtMs = null;
        this.renderQueue();
      }
    });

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

    wsClient.on('presence', () => {
      // Online player box removed so the lobby stays clean at high player counts.
    });

    wsClient.on('party_state', (msg) => {
      this.party = (msg.party as PartyState | null) ?? null;
      this.renderParty();
      if (this.pendingCopyInvite && this.party?.code) {
        this.pendingCopyInvite = false;
        this.writeInviteClipboard(this.party.code);
      }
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
      this.queue = null;
      this.queueEndsAtMs = null;
      this.renderQueue();
      this.closeLobby();
      this.hideMapVote();
      this.closePersonalModal();
      this.endModal?.classList.remove('open');
      this.endModal?.setAttribute('inert', '');
      setEscPointerHint(false);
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
      if (msg.reward) {
        this.callbacks.onMatchReward?.(
          'brawl-personal-reward-box',
          msg.reward as MatchRewardSummary,
        );
      } else if (msg.snapshot) {
        this.callbacks.onProgressionSnapshot?.(msg.snapshot as ProgressionSnapshot);
      }
    });

    wsClient.on('brawl_end', (msg) => {
      if (this.personalModal?.classList.contains('open')) {
        if (typeof msg.skillPoints === 'number') {
          this.callbacks.onSkillPointsUpdated(msg.skillPoints);
        }
        if (msg.reward) {
          this.callbacks.onMatchReward?.(
            'brawl-personal-reward-box',
            msg.reward as MatchRewardSummary,
          );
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
      if (msg.reward) {
        this.callbacks.onMatchReward?.(
          'brawl-end-reward-box',
          msg.reward as MatchRewardSummary,
        );
      }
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
    else if (this.lobbyModal?.classList.contains('open')) {
      if (this.queue) return;
      this.closeLobby();
    }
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
      setEscPointerHint(false);
    }
  }

  private closePersonalModal(): void {
    this.personalModal?.classList.remove('open');
    this.personalModal?.setAttribute('inert', '');
    setEscPointerHint(false);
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
    if (autoPartyCode && this.selectedMode === 'solos') {
      this.selectedMode = 'duos';
    }
    this.lobbyModal?.classList.add('open');
    this.lobbyModal?.removeAttribute('inert');
    this.renderModes();
    this.renderParty();
    this.renderQueue();
    wsClient.ensureConnected();
    if (autoPartyCode) {
      const clean = autoPartyCode.trim().toUpperCase();
      const input = document.getElementById('party-join-input') as HTMLInputElement | null;
      if (input) input.value = clean;
      if (this.username && clean) {
        wsClient.send({ type: 'party_join', code: clean });
      }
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

  private getModeMaxPartySlots(): number {
    if (this.selectedMode === 'solos') return 1;
    if (this.selectedMode === 'duos') return 2;
    if (this.selectedMode === 'trios') return 3;
    return 4;
  }

  private writeInviteClipboard(code: string): void {
    const url = `${window.location.origin}/?party=${encodeURIComponent(code)}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).catch(() => {});
    } else {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch {
        // Ignore clipboard fallback errors
      }
    }
    this.callbacks.onToast('Invite link copied!');
  }

  private copyPartyInviteLink(): void {
    if (!this.requireUsername()) return;
    if (this.party?.code) {
      this.writeInviteClipboard(this.party.code);
      return;
    }
    this.pendingCopyInvite = true;
    wsClient.send({ type: 'party_create' });
  }

  private renderParty(): void {
    const slotsEl = document.getElementById('party-slots');
    const labelEl = document.getElementById('party-section-label');
    const codeEl = document.getElementById('party-code-pill');
    const controlsRow = document.getElementById('party-controls-row');
    const createBtn = document.getElementById('party-create-btn') as HTMLButtonElement | null;
    const leaveBtn = document.getElementById('party-leave-btn') as HTMLButtonElement | null;
    const copyBtn = document.getElementById('party-copy-btn') as HTMLButtonElement | null;

    const maxSlots = this.getModeMaxPartySlots();
    const isSolo = maxSlots === 1;

    if (labelEl) {
      labelEl.textContent = isSolo ? 'SOLO' : `PARTY UP (MAX ${maxSlots})`;
    }
    if (codeEl) {
      codeEl.style.display = isSolo ? 'none' : 'inline-flex';
      codeEl.textContent = this.party ? `CODE: ${this.party.code}` : 'CREATING...';
    }
    if (controlsRow) {
      controlsRow.style.display = isSolo ? 'none' : 'flex';
    }
    if (createBtn) {
      createBtn.style.display = !isSolo && !this.party ? 'inline-flex' : 'none';
    }
    if (leaveBtn) leaveBtn.style.display = !isSolo && this.party ? 'inline-flex' : 'none';
    if (copyBtn) copyBtn.style.display = !isSolo && this.party ? 'inline-flex' : 'none';

    if (!slotsEl) return;
    slotsEl.className = `party-slots cols-${maxSlots}`;
    slotsEl.innerHTML = '';
    const localSkills = this.callbacks.getLocalEquippedSkills?.() ?? [];
    const members = this.party?.members ?? (this.username ? [{ username: this.username, ready: true, isLeader: true, equippedSkills: localSkills }] : []);
    for (let i = 0; i < maxSlots; i++) {
      const m = members[i];
      if (!m) {
        const inv = document.createElement('button');
        inv.type = 'button';
        inv.className = 'party-slot empty invite-slot';
        inv.setAttribute('aria-label', `Copy invite link for slot ${i + 1}`);
        inv.innerHTML = `<div class="party-slot-plus">+</div><div class="party-slot-open">INVITE · SLOT ${i + 1}</div>`;
        inv.addEventListener('click', () => {
          if (this.queue) return;
          this.copyPartyInviteLink();
        });
        slotsEl.appendChild(inv);
      } else {
        const div = document.createElement('div');
        div.className = 'party-slot';
        const isMe = Boolean(this.username && m.username.toLowerCase() === this.username.toLowerCase());
        const eq = (m.equippedSkills && m.equippedSkills.length > 0) ? m.equippedSkills : (isMe ? localSkills : []);
        const skillText = eq
          .map((sid) => BRAWL_SKILLS[sid]?.shortName ?? '')
          .filter(Boolean)
          .join(' · ');
        div.innerHTML = `
          <div class="party-slot-role">${m.isLeader ? 'HOST' : 'MEMBER'}</div>
          <div class="party-slot-name">${m.username}</div>
          <div class="party-slot-skills">${skillText || 'NO SKILLS'}</div>
          <span class="party-ready-badge">READY</span>
        `;
        slotsEl.appendChild(div);
      }
    }
    this.syncQueueLock();
  }

  private syncQueueLock(): void {
    const isQueued = Boolean(this.queue);
    this.lobbyModal?.classList.toggle('is-queued', isQueued);
    const selectors = [
      '[data-brawl-mode]',
      '[data-brawl-bot-lvl]',
      '#party-create-btn',
      '#party-leave-btn',
      '#party-join-btn',
      '#party-copy-btn',
      '#party-join-input',
      '.party-slot.invite-slot',
      '#brawl-lobby-close',
      '#brawl-lobby-economy',
    ].join(', ');
    this.lobbyModal
      ?.querySelectorAll<HTMLButtonElement | HTMLInputElement>(selectors)
      .forEach((el) => {
        el.disabled = isQueued;
      });
  }

  private renderQueue(): void {
    const banner = document.getElementById('brawl-queue-banner');
    const textEl = document.getElementById('brawl-queue-text');
    const queueBtn = document.getElementById('brawl-queue-btn') as HTMLButtonElement | null;
    this.syncQueueLock();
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
    this.renderParty();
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
    const structuralKey = [
      hud.weapon ?? '',
      hud.weaponAmmo,
      hud.skills.length,
      ...hud.skills.slice(0, 4).map((s) => `${s.id}|${s.state}`),
    ].join(';');
    const renderKey = [
      structuralKey,
      Math.round((hud.dashCdSec ?? 0) * 10),
      hud.absorbStacks ?? 0,
      ...hud.skills.slice(0, 4).map((s) => `${Math.ceil(s.remainingSec)}`),
    ].join(';');
    if (renderKey === this.lastHudRenderKey && bar.childElementCount > 0) return;
    this.lastHudRenderKey = renderKey;
    const dashCd = hud.dashCdSec ?? 0;
    const dashMax = hud.dashCdMax ?? 1.4;
    const dashReady = dashCd <= 0.05;
    const dashPct = dashMax > 0 ? Math.max(0, Math.min(1, 1 - dashCd / dashMax)) : 1;
    const dashCirc = (2 * Math.PI * 28).toFixed(2);
    const dashOffset = (Number(dashCirc) * (1 - dashPct)).toFixed(2);

    // Fast incremental DOM update (zero innerHTML teardown during cooldown ticks!)
    if (structuralKey === this.lastHudStructuralKey && bar.childElementCount > 0) {
      const dashBtn = bar.querySelector<HTMLButtonElement>('[data-arc-dash]');
      if (dashBtn) dashBtn.classList.toggle('cooling', !dashReady);
      const dashCircle = bar.querySelector<SVGCircleElement>('[data-dash-prog]');
      if (dashCircle) dashCircle.setAttribute('stroke-dashoffset', dashOffset);
      const dashIco = bar.querySelector<HTMLElement>('[data-dash-ico]');
      if (dashIco) dashIco.textContent = dashReady ? '\u00BB' : `${dashCd.toFixed(1)}s`;
      const isFourSlotInc = hud.skills.length >= 4;
      const wedgesInc: Array<[number, number, number]> = isFourSlotInc
        ? [
            [178, 136, 157],
            [133, 92, 112.5],
            [88, 47, 67.5],
            [44, 2, 23],
          ]
        : [
            [178, 122, 150],
            [118, 62, 90],
            [58, 2, 30],
          ];
      hud.skills.slice(0, isFourSlotInc ? 4 : 3).forEach((s, idx) => {
        const [aStart, aEnd] = wedgesInc[idx] ?? wedgesInc[0];
        const ratio = s.maxSec > 0 ? Math.max(0, Math.min(1, s.remainingSec / s.maxSec)) : 0;
        const rimFrac = s.state === 'primed' ? ratio : s.state === 'cooldown' ? Math.max(0, 1 - ratio) : 1;
        const rimProg = bar.querySelector<SVGPathElement>(`[data-skill-rim="${idx}"]`);
        if (rimProg) {
          if (rimFrac > 0.01) {
            const rimEnd = aStart - (aStart - aEnd) * rimFrac;
            rimProg.setAttribute('d', arcRimPath(160, 160, 151, aStart, rimEnd));
            rimProg.style.display = '';
          } else {
            rimProg.style.display = 'none';
          }
        }
        const timerEl = bar.querySelector<SVGTextElement>(`[data-skill-timer="${idx}"]`);
        if (timerEl) {
          const isAbsorb = s.id === 'kinetic_reflector';
          const stacks = hud.absorbStacks ?? 0;
          const timerTxt =
            s.state === 'cooldown'
              ? `${Math.ceil(s.remainingSec)}s`
              : s.state === 'primed'
                ? isAbsorb && stacks > 0
                  ? `${Math.ceil(s.remainingSec)}s ×${stacks}`
                  : `${Math.ceil(s.remainingSec)}s`
                : '';
          timerEl.textContent = timerTxt;
        }
      });
      return;
    }
    this.lastHudStructuralKey = structuralKey;
    const wDef = hud.weapon ? BRAWL_WEAPONS[hud.weapon] : null;

    // 3 outer curved wedges: [1] left, [2] top-center, [3] right
    const cx = 160;
    const cy = 160;
    const isFourSlot = hud.skills.length >= 4;
    const wedges: Array<[number, number, number]> = isFourSlot
      ? [
          [178, 136, 157],
          [133, 92, 112.5],
          [88, 47, 67.5],
          [44, 2, 23],
        ]
      : [
          [178, 122, 150],
          [118, 62, 90],
          [58, 2, 30],
        ];
    const slotIdxs = isFourSlot ? [0, 1, 2, 3] : [0, 1, 2];

    const wedgesSvg = slotIdxs
      .map((idx) => {
        const s = hud.skills[idx];
        const [aStart, aEnd, aMid] = wedges[idx] ?? wedges[0];
        const sectorD = arcSectorPath(cx, cy, 74, 142, aStart, aEnd);
        const rimTrackD = arcRimPath(cx, cy, 151, aStart, aEnd);
        const [mx, my] = arcPolar(cx, cy, 108, aMid);

        if (!s || !BRAWL_SKILLS[s.id]) {
          return `
            <g class="brawl-arc-wedge empty" aria-label="${idx + 1} Empty">
              <path d="${rimTrackD}" fill="none" stroke="rgba(148, 163, 184, 0.22)" stroke-width="4" stroke-linecap="round" stroke-dasharray="6 5" />
              <path d="${sectorD}" fill="rgba(15, 23, 42, 0.56)" stroke="rgba(148, 163, 184, 0.42)" stroke-width="1.8" stroke-dasharray="6 5" />
              <text x="${mx.toFixed(1)}" y="${(my + 3).toFixed(1)}" text-anchor="middle" fill="rgba(148, 163, 184, 0.65)" font-family="'IBM Plex Mono', monospace" font-size="9" font-weight="700" letter-spacing="0.5">${idx + 1} EMPTY</text>
            </g>
          `;
        }

        const sDef = BRAWL_SKILLS[s.id];
        const ratio = s.maxSec > 0 ? Math.max(0, Math.min(1, s.remainingSec / s.maxSec)) : 0;
        const rimFrac =
          s.state === 'primed' ? ratio : s.state === 'cooldown' ? Math.max(0, 1 - ratio) : 1;
        const rimEnd = aStart - (aStart - aEnd) * rimFrac;
        const rimProgD = rimFrac > 0.01 ? arcRimPath(cx, cy, 151, aStart, rimEnd) : '';

        const isPrimed = s.state === 'primed';
        const isCd = s.state === 'cooldown';
        const fill = isPrimed ? '#facc15' : 'rgba(20, 31, 52, 0.94)';
        const stroke = isPrimed ? '#fde047' : isCd ? 'rgba(148, 163, 184, 0.42)' : '#facc15';
        const ink = isPrimed ? '#0f172a' : '#f8fafc';
        const isAbsorb = s.id === 'kinetic_reflector';
        const stacks = hud.absorbStacks ?? 0;
        const timerTxt = isCd
          ? `${Math.ceil(s.remainingSec)}s`
          : isPrimed
            ? isAbsorb && stacks > 0
              ? `${Math.ceil(s.remainingSec)}s ×${stacks}`
              : `${Math.ceil(s.remainingSec)}s`
            : '';
        const iconOpacity = isCd || (isPrimed && timerTxt) ? '0.18' : '1';
        const lblText = `${idx + 1} ${sDef.shortName}`;

        return `
          <g class="brawl-arc-wedge ${s.state}" role="button" tabindex="-1" data-skill-slot="${idx}" aria-label="${lblText}${timerTxt ? ` ${timerTxt}` : ''}">
            <path d="${rimTrackD}" fill="none" stroke="rgba(15, 23, 42, 0.55)" stroke-width="6" stroke-linecap="round" />
            <path data-skill-rim="${idx}" d="${rimProgD || arcRimPath(cx, cy, 151, aStart, aStart)}" fill="none" stroke="#facc15" stroke-width="6" stroke-linecap="round" style="${rimProgD ? '' : 'display:none;'}" />
            <path d="${sectorD}" fill="${fill}" stroke="${stroke}" stroke-width="2" />
            <g transform="translate(${(mx - 11).toFixed(1)}, ${(my - 23).toFixed(1)}) scale(2.75)" opacity="${iconOpacity}">
              <path d="${SKILL_SVG_PATHS[s.id] || ''}" fill="${ink}" shape-rendering="crispEdges" />
            </g>
            ${
              timerTxt
                ? `<text data-skill-timer="${idx}" x="${mx.toFixed(1)}" y="${(my - 2).toFixed(1)}" text-anchor="middle" fill="${ink}" font-family="'IBM Plex Mono', monospace" font-size="16" font-weight="800">${timerTxt}</text>`
                : ''
            }
            <text x="${mx.toFixed(1)}" y="${(my + 16).toFixed(1)}" text-anchor="middle" fill="${ink}" font-family="'IBM Plex Mono', monospace" font-size="9.5" font-weight="800" letter-spacing="0.4">${lblText}</text>
          </g>
        `;
      })
      .join('');

    const wStroke = '#facc15';
    const wDash = wDef ? '' : 'stroke-dasharray="7 5"';
    const wCenterContent = wDef
      ? `
        <g transform="translate(148, 106) scale(3)">
          <path d="${WEAPON_SVG_PATHS[wDef.id] || ''}" fill="#facc15" shape-rendering="crispEdges" />
        </g>
        <text x="160" y="139" text-anchor="middle" fill="#f8fafc" font-family="'IBM Plex Mono', monospace" font-size="9.5" font-weight="800">${wDef.shortName} ×${hud.weaponAmmo}</text>
        <text x="160" y="153" text-anchor="middle" fill="#facc15" font-family="'IBM Plex Mono', monospace" font-size="8.5" font-weight="700">E / LMB</text>
      `
      : `
        <rect x="150" y="114" width="20" height="4" fill="#f8fafc" />
        <text x="160" y="138" text-anchor="middle" fill="#e2e8f0" font-family="'IBM Plex Mono', monospace" font-size="9.5" font-weight="800">NO WEAPON</text>
        <text x="160" y="153" text-anchor="middle" fill="#facc15" font-family="'IBM Plex Mono', monospace" font-size="8.5" font-weight="700">E / LMB</text>
      `;

    bar.innerHTML = `
      <div class="brawl-arc-side-col">
        <span class="brawl-arc-side-lbl">DASH</span>
        <button type="button" class="brawl-arc-side${dashReady ? '' : ' cooling'}" data-arc-dash aria-label="Dash (Q)">
          <svg class="brawl-side-ring" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="28" fill="none" stroke="rgba(15,23,42,0.45)" stroke-width="3" />
            <circle data-dash-prog cx="32" cy="32" r="28" fill="none" stroke="#facc15" stroke-width="3" stroke-dasharray="${dashCirc}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 32 32)" />
          </svg>
          <span class="brawl-side-ico" data-dash-ico>${dashReady ? '&raquo;' : `${dashCd.toFixed(1)}s`}</span>
          <span class="brawl-side-key">Q</span>
        </button>
      </div>

      <div class="brawl-arc-wrap">
        <svg class="brawl-arc-svg" viewBox="0 0 320 166" role="group" aria-label="Abilities and Weapon">
          ${wedgesSvg}
          <g class="brawl-arc-weapon${wDef ? ' equipped' : ''}" role="button" tabindex="-1" data-arc-weapon aria-label="${wDef ? `${wDef.name} ${hud.weaponAmmo}` : 'No weapon'}">
            <path d="M 94 160 A 66 66 0 0 1 226 160 Z" fill="rgba(18, 28, 48, 0.94)" stroke="${wStroke}" stroke-width="2.5" ${wDash} />
            ${wCenterContent}
          </g>
        </svg>
      </div>

      <div class="brawl-arc-side-col">
        <span class="brawl-arc-side-lbl">JUMP</span>
        <button type="button" class="brawl-arc-side" data-arc-jump aria-label="Jump (Space)">
          <svg class="brawl-side-ring" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="28" fill="none" stroke="#facc15" stroke-width="3" />
          </svg>
          <span class="brawl-side-ico">&uarr;</span>
          <span class="brawl-side-key">SPACE</span>
        </button>
      </div>
    `;

    bar.querySelectorAll<Element>('[data-skill-slot]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const slotIdx = Number(el.getAttribute('data-skill-slot'));
        this.callbacks.onTriggerSkillSlot?.(slotIdx);
        (el as HTMLElement).blur?.();
      });
    });
    bar.querySelector('[data-arc-dash]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onTriggerDash?.();
      (ev.currentTarget as HTMLElement)?.blur?.();
    });
    bar.querySelector('[data-arc-jump]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onTriggerJump?.();
      (ev.currentTarget as HTMLElement)?.blur?.();
    });
    bar.querySelector('[data-arc-weapon]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onFireWeapon?.();
      (ev.currentTarget as HTMLElement)?.blur?.();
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
    setEscPointerHint(true);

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
    setEscPointerHint(true);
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
        { place: 1, cls: 'is-1st', label: '1ST', crown: 'WINNER' },
        { place: 3, cls: 'is-3rd', label: '3RD', crown: '' },
      ];
      podiumEl.innerHTML = order
        .map(({ place, cls, label, crown }) => {
          const r = topByPlace.get(place);
          if (!r) return `<div class="podium-col ${cls} is-empty"></div>`;
          const timeStr = typeof r.survivedSec === 'number' ? `${r.survivedSec.toFixed(0)}s` : `${r.stocksLeft} HP`;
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
        const timeStr = typeof r.survivedSec === 'number' ? `${r.survivedSec.toFixed(0)}s` : `${r.stocksLeft} HP`;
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
