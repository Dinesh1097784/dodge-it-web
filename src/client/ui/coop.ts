import { setEscPointerHint } from './escPointerHint';
import { BRAWL_QUEUE_MODES, BRAWL_SKILLS, BRAWL_WEAPON_IDS } from '@shared/brawlConstants';
import {
  ARENA_LEVEL_KEYS,
  ARENA_LEVEL_SPECS,
  BOT_LEVEL_KEYS,
  BOT_LEVELS,
  COOP_MAX_TOTAL_ENTITIES,
  COOP_PLAYER_COLORS,
  DAILY_THEMES,
  THEME_KEYS,
  TIER_KEYS,
  TIERS,
} from '@shared/constants';
import type {
  ArenaLevel,
  BotLevel,
  BrawlQueueMode,
  BrawlWeaponId,
  CoopPlayerInfo,
  CoopPlayerResult,
  CoopRealtimeMessage,
  CoopRoomConfig,
  CoopRoomState,
  CoopThemeChoice,
  PublicRoomSummary,
  RoomVisibility,
  ThemeKey,
  Tier,
} from '@shared/types';
import {
  CoopRealtimeClient,
  createCoopRoom,
  fetchPublicRooms,
  joinCoopRoom,
  leaveCoopRoom,
  leaveCoopRoomKeepalive,
  returnCoopRoomToLobby,
  startCoopMatchOnServer,
  switchCoopTeam,
  syncCoopRoomSkills,
  updateCoopRoomConfig,
} from '../net/coop';

type CoopView = 'menu' | 'create' | 'join' | 'lobby';

export interface CoopControllerCallbacks {
  onStartMatch: (room: CoopRoomState, matchSeed: number, username: string) => void;
  onRemoteInput: (from: string, packet: Extract<CoopRealtimeMessage, { type: 'input' }>) => void;
  onRemoteSmash: (payload: Extract<CoopRealtimeMessage, { type: 'smash' }>) => void;
  onSnapshot: (snapshot: Extract<CoopRealtimeMessage, { type: 'snapshot' }>) => void;
  onRemoteMatchEnd: (payload: Extract<CoopRealtimeMessage, { type: 'match_end' }>) => void;
  onBrawlRelay?: (from: string, kind: string, payload: unknown) => void;
  onPlayersChanged: (players: CoopPlayerInfo[]) => void;
  onExitMatchToMenu: (notice?: string) => void;
  onExitMatchToLobby: (room: CoopRoomState) => void;
  onToast: (msg: string) => void;
}

export class CoopController {
  private callbacks: CoopControllerCallbacks;
  private modalEl: HTMLElement | null;
  private endModalEl: HTMLElement | null;
  private toastEl: HTMLElement | null;

  private username: string | null = null;
  private open = false;
  private endOpen = false;
  private view: CoopView = 'menu';
  private activeRoom: CoopRoomState | null = null;
  private inMatch = false;
  private realtime: CoopRealtimeClient;
  private publicRooms: PublicRoomSummary[] = [];
  private publicHasMore = false;
  private publicLoadingMore = false;
  private publicWindowStart = 0;
  private busy = false;
  private noticeText = '';
  private editingLobbyConfig = false;
  private lastEndedMatchSeed: number | null = null;
  private publicPollTimer: ReturnType<typeof setInterval> | null = null;
  private publicRefreshSeq = 0;

  private draftConfig: CoopRoomConfig = {
    theme: 'slate',
    arenaLevel: 1,
    tier: 'medium',
    botsEnabled: true,
    botCount: 4,
    botLevel: 'medium',
    maxPlayers: 4,
    visibility: 'public',
    enabledWeapons: [...BRAWL_WEAPON_IDS],
    mode: 'solos',
  };

  constructor(callbacks: CoopControllerCallbacks) {
    this.callbacks = callbacks;
    this.modalEl = document.getElementById('coop-modal');
    this.endModalEl = document.getElementById('coop-end-modal');
    this.toastEl = document.getElementById('toast');

    this.realtime = new CoopRealtimeClient({
      onMessage: (msg) => this.handleRealtimeMessage(msg),
      onLobbySync: (room) => this.handleLobbySync(room),
      onRoomMissing: () => this.handleRoomClosed('Host closed the room'),
    });

    this.bindStaticEvents();
    this.renderDraftControls();
  }

  private showNotice(msg: string): void {
    this.noticeText = msg;
    const el = document.getElementById('coop-notice');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('show', msg.length > 0);
  }

  private notify(msg: string): void {
    this.callbacks.onToast(msg);
    if (this.toastEl) {
      this.toastEl.textContent = msg;
      this.toastEl.classList.add('show');
    }
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-action]').forEach((btn) => {
      btn.disabled = busy;
    });
  }

  setUsername(username: string | null): void {
    this.username = username;
    this.renderAuthState();
  }

  isOpen(): boolean {
    return this.open || this.endOpen;
  }

  getActiveRoom(): CoopRoomState | null {
    return this.activeRoom;
  }

  getUsername(): string | null {
    return this.username;
  }

  handleBeforeUnload(): void {
    if (this.activeRoom) {
      leaveCoopRoomKeepalive(this.activeRoom.id);
    }
  }

  openMenu(notice = ''): void {
    this.open = true;
    this.endOpen = false;
    this.hideEndModal();
    if (this.activeRoom && this.activeRoom.status === 'lobby') {
      this.setView('lobby');
    } else {
      this.setView('menu');
    }
    this.showNotice(notice);
    this.renderAuthState();
    if (this.modalEl) {
      this.modalEl.classList.add('show');
      this.modalEl.inert = false;
    }
  }

  openJoinWithCode(code: string): void {
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    this.openMenu();
    this.setView('join');
    const input = document.getElementById('coop-join-code-input') as HTMLInputElement | null;
    if (input) {
      input.value = clean;
    }
    void this.refreshPublicList();
  }

  private isLocalHost(room: CoopRoomState | null = this.activeRoom): boolean {
    return Boolean(room && this.username && room.host === this.username);
  }

  closeModal(): void {
    if (!this.open) return;
    if (
      this.modalEl &&
      document.activeElement instanceof HTMLElement &&
      this.modalEl.contains(document.activeElement)
    ) {
      document.activeElement.blur();
    }
    this.open = false;
    this.stopPublicPolling();
    if (this.modalEl) {
      this.modalEl.classList.remove('show');
      this.modalEl.inert = true;
    }
  }

  closeFromEscape(): void {
    if (!this.open) return;
    if (!this.activeRoom) {
      this.closeModal();
    } else if (this.editingLobbyConfig && this.view === 'create') {
      this.editingLobbyConfig = false;
      this.showNotice('');
      this.setView('lobby');
    }
  }

  private hideEndModal(): void {
    if (
      this.endModalEl &&
      document.activeElement instanceof HTMLElement &&
      this.endModalEl.contains(document.activeElement)
    ) {
      document.activeElement.blur();
    }
    this.endOpen = false;
    if (this.endModalEl) {
      this.endModalEl.classList.remove('show');
      this.endModalEl.inert = true;
    }
    setEscPointerHint(false);
  }

  private stopPublicPolling(): void {
    if (this.publicPollTimer !== null) {
      clearInterval(this.publicPollTimer);
      this.publicPollTimer = null;
    }
  }

  private setView(view: CoopView): void {
    this.stopPublicPolling();
    this.view = view;
    this.modalEl?.querySelectorAll<HTMLElement>('.coop-view').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.coopView === view);
    });
    const titleEl = document.getElementById('coop-modal-title');
    if (titleEl) {
      const titles: Record<CoopView, string> = {
        menu: 'CO-OP MULTIPLAYER',
        create: this.editingLobbyConfig ? 'EDIT ROOM SETTINGS' : 'CREATE CO-OP ROOM',
        join: 'JOIN CO-OP ROOM',
        lobby: 'CO-OP LOBBY',
      };
      titleEl.textContent = titles[view];
    }
    const submitBtn = document.getElementById('coop-btn-create-submit');
    if (submitBtn) {
      submitBtn.textContent = this.editingLobbyConfig ? 'SAVE SETTINGS' : 'CREATE ROOM';
    }
    if (view === 'create') {
      this.renderDraftControls();
    } else if (view === 'join') {
      void this.refreshPublicList();
      this.publicPollTimer = setInterval(() => {
        if (this.open && this.view === 'join' && !this.busy) {
          void this.refreshPublicList();
        }
      }, 2000);
    } else if (view === 'lobby') {
      this.renderLobby();
    }
  }

  private renderAuthState(): void {
    const loggedIn = Boolean(this.username);
    const guestGate = document.getElementById('coop-guest-gate');
    const menuActions = document.getElementById('coop-menu-actions');
    if (guestGate) guestGate.style.display = loggedIn ? 'none' : 'block';
    if (menuActions) menuActions.style.display = loggedIn ? 'grid' : 'none';
  }

  private clampDraft(changed: 'bots' | 'botToggle' | 'maxPlayers'): void {
    if (changed === 'botToggle') {
      if (!this.draftConfig.botsEnabled) {
        this.draftConfig.botCount = 0;
      } else if (this.draftConfig.botCount <= 0) {
        const roomLeft = Math.max(0, COOP_MAX_TOTAL_ENTITIES - this.draftConfig.maxPlayers);
        if (roomLeft === 0) {
          this.draftConfig.maxPlayers = COOP_MAX_TOTAL_ENTITIES - 1;
          this.draftConfig.botCount = 1;
        } else {
          this.draftConfig.botCount = Math.min(4, roomLeft);
        }
      }
    }

    if (!this.draftConfig.botsEnabled) {
      this.draftConfig.botCount = 0;
    }

    const minPlayers =
      this.editingLobbyConfig && this.activeRoom
        ? Math.max(1, this.activeRoom.players.length)
        : 1;

    if (changed === 'maxPlayers') {
      this.draftConfig.maxPlayers = Math.max(
        minPlayers,
        Math.min(COOP_MAX_TOTAL_ENTITIES, this.draftConfig.maxPlayers),
      );
      if (this.draftConfig.botsEnabled) {
        const maxAllowedBots = COOP_MAX_TOTAL_ENTITIES - this.draftConfig.maxPlayers;
        if (this.draftConfig.botCount > maxAllowedBots) {
          this.draftConfig.botCount = Math.max(0, maxAllowedBots);
          if (this.draftConfig.botCount === 0) {
            this.draftConfig.botsEnabled = false;
          }
        }
      }
    }

    if (changed === 'bots') {
      const maxBotsWithCurrentMinPlayers = COOP_MAX_TOTAL_ENTITIES - minPlayers;
      this.draftConfig.botCount = Math.max(
        0,
        Math.min(maxBotsWithCurrentMinPlayers, this.draftConfig.botCount),
      );
      if (this.draftConfig.botCount === 0) {
        this.draftConfig.botsEnabled = false;
      } else {
        this.draftConfig.botsEnabled = true;
        const maxAllowedPlayers = COOP_MAX_TOTAL_ENTITIES - this.draftConfig.botCount;
        if (this.draftConfig.maxPlayers > maxAllowedPlayers) {
          this.draftConfig.maxPlayers = Math.max(minPlayers, maxAllowedPlayers);
        }
      }
    }
  }

  private renderDraftControls(): void {
    const cfg = this.draftConfig;
    const effectiveBots = cfg.botsEnabled ? cfg.botCount : 0;

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coopTheme === cfg.theme);
    });
    const enabledList = Array.isArray(cfg.enabledWeapons) ? cfg.enabledWeapons : BRAWL_WEAPON_IDS;
    const enabledSet = new Set<string>(enabledList);
    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-weapon]').forEach((btn) => {
      const wid = btn.dataset.coopWeapon || '';
      btn.classList.toggle('active', enabledSet.has(wid));
    });
    const weaponsLabel = document.getElementById('coop-weapons-label');
    if (weaponsLabel) {
      weaponsLabel.textContent =
        enabledList.length === 0
          ? 'WEAPONS & GADGETS (OFF)'
          : `WEAPONS & GADGETS (${enabledList.length} / ${BRAWL_WEAPON_IDS.length})`;
    }
    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-arena]').forEach((btn) => {
      const lvl = Number(btn.dataset.coopArena) as ArenaLevel;
      btn.classList.toggle('active', lvl === cfg.arenaLevel);
      btn.disabled = false;
    });
    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-tier]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coopTier === cfg.tier);
    });
    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-bot-lvl]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coopBotLvl === cfg.botLevel);
      btn.disabled = !cfg.botsEnabled;
    });
    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coopMode === (cfg.mode ?? 'solos'));
    });
    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-vis]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coopVis === cfg.visibility);
    });

    const botsToggleBtn = document.getElementById('coop-bots-toggle') as HTMLButtonElement | null;
    if (botsToggleBtn) {
      botsToggleBtn.textContent = cfg.botsEnabled ? 'ON' : 'OFF';
      botsToggleBtn.classList.toggle('active', cfg.botsEnabled);
    }

    const botCountVal = document.getElementById('coop-bot-count-val');
    if (botCountVal) botCountVal.textContent = String(effectiveBots);

    const maxPlayersVal = document.getElementById('coop-max-players-val');
    if (maxPlayersVal) maxPlayersVal.textContent = String(cfg.maxPlayers);

    const botMinus = document.getElementById('coop-bot-minus') as HTMLButtonElement | null;
    const botPlus = document.getElementById('coop-bot-plus') as HTMLButtonElement | null;
    if (botMinus) botMinus.disabled = effectiveBots <= 0;
    if (botPlus) {
      botPlus.disabled =
        effectiveBots >= COOP_MAX_TOTAL_ENTITIES - 1 ||
        effectiveBots + cfg.maxPlayers >= COOP_MAX_TOTAL_ENTITIES;
    }

    const minPlayers =
      this.editingLobbyConfig && this.activeRoom
        ? Math.max(1, this.activeRoom.players.length)
        : 1;
    const playersMinus = document.getElementById('coop-players-minus') as HTMLButtonElement | null;
    const playersPlus = document.getElementById('coop-players-plus') as HTMLButtonElement | null;
    if (playersMinus) playersMinus.disabled = cfg.maxPlayers <= minPlayers;
    if (playersPlus) playersPlus.disabled = cfg.maxPlayers >= COOP_MAX_TOTAL_ENTITIES;

    const capEl = document.getElementById('coop-cap-summary');
    if (capEl) {
      const total = effectiveBots + cfg.maxPlayers;
      capEl.textContent = `TOTAL ENTITIES: ${cfg.maxPlayers} HUMANS + ${effectiveBots} BOTS = ${total} / ${COOP_MAX_TOTAL_ENTITIES}`;
    }
  }

  private renderLobby(): void {
    const room = this.activeRoom;
    if (!room) return;
    const isHost = Boolean(this.username && room.host === this.username);
    const cfg = room.config;
    const themeLabel =
      cfg.theme === 'random'
        ? 'RANDOM'
        : (DAILY_THEMES[cfg.theme]?.name ?? cfg.theme).toUpperCase();
    const tierLabel = TIERS[cfg.tier]?.label ?? cfg.tier;
    const botLabel = BOT_LEVELS[cfg.botLevel]?.label ?? cfg.botLevel;
    const botText = cfg.botsEnabled && cfg.botCount > 0 ? `${cfg.botCount} ${botLabel} Bots` : 'No Bots';
    const wCount = Array.isArray(cfg.enabledWeapons) ? cfg.enabledWeapons.length : BRAWL_WEAPON_IDS.length;
    const wText = wCount === 0 ? 'NO WEAPONS' : `WEAPONS ${wCount}/${BRAWL_WEAPON_IDS.length}`;
    const modeKey = cfg.mode ?? 'solos';
    const modeLabel = BRAWL_QUEUE_MODES[modeKey]?.label ?? 'SOLOS';

    const metaEl = document.getElementById('coop-lobby-meta');
    if (metaEl) {
      metaEl.textContent = `${cfg.visibility.toUpperCase()} · ${modeLabel} · ${themeLabel} · LV ${cfg.arenaLevel} (${ARENA_LEVEL_SPECS[cfg.arenaLevel].scoreMult.toFixed(1)}x) · ${tierLabel.toUpperCase()} · ${botText} · ${wText}`;
    }

    const shareBox = document.getElementById('coop-private-share');
    if (shareBox) {
      if (room.code) {
        shareBox.style.display = 'flex';
        const keyEl = document.getElementById('coop-room-key-val');
        if (keyEl) keyEl.textContent = room.code;
      } else {
        shareBox.style.display = 'none';
      }
    }

    const playersHeader = document.getElementById('coop-players-header');
    if (playersHeader) {
      playersHeader.textContent = `PLAYERS (${room.players.length} / ${cfg.maxPlayers}) · TOTAL ENTITIES ${room.players.length + (cfg.botsEnabled ? cfg.botCount : 0)} / ${COOP_MAX_TOTAL_ENTITIES}`;
    }

    const listEl = document.getElementById('coop-players-list');
    if (listEl) {
      listEl.replaceChildren();
      room.players.forEach((p) => {
        const row = document.createElement('div');
        row.className = 'coop-player-row';
        if (p.username === this.username) row.classList.add('is-me');

        const dot = document.createElement('span');
        dot.className = 'coop-player-dot';
        const hex = (COOP_PLAYER_COLORS[p.colorIdx % COOP_PLAYER_COLORS.length] ?? 0x38bdf8)
          .toString(16)
          .padStart(6, '0');
        dot.style.background = `#${hex}`;

        const name = document.createElement('span');
        name.className = 'coop-player-name';
        const skList = Array.isArray(p.equippedSkills)
          ? p.equippedSkills.map((sid) => BRAWL_SKILLS[sid]?.shortName ?? '').filter(Boolean).join(' · ')
          : '';
        name.textContent = skList ? `${p.username}  (${skList})` : p.username;

        row.append(dot, name);
        if (modeKey !== 'solos') {
          const teamBtn = document.createElement('button');
          teamBtn.type = 'button';
          teamBtn.className = 'coop-host-badge';
          const tIdx = typeof p.teamId === 'number' ? p.teamId : 0;
          teamBtn.textContent = `TEAM ${tIdx + 1}`;
          const canSwitch = isHost || p.username === this.username;
          teamBtn.disabled = !canSwitch;
          teamBtn.style.cursor = canSwitch ? 'pointer' : 'default';
          if (canSwitch) {
            teamBtn.addEventListener('click', () => {
              void switchCoopTeam(room.id, p.username).then((res) => {
                if (res.ok && res.room) {
                  this.activeRoom = res.room;
                  this.renderLobby();
                } else if (res.error) {
                  this.showNotice(res.error);
                }
              });
            });
          }
          row.appendChild(teamBtn);
        }
        if (p.isHost) {
          const badge = document.createElement('span');
          badge.className = 'coop-host-badge';
          badge.textContent = 'HOST';
          row.appendChild(badge);
        }
        listEl.appendChild(row);
      });
    }

    const startBtn = document.getElementById('coop-btn-start-match') as HTMLButtonElement | null;
    const editBtn = document.getElementById('coop-btn-edit-settings') as HTMLButtonElement | null;
    const guestWait = document.getElementById('coop-guest-wait');
    const leaveBtn = document.getElementById('coop-btn-leave-room');
    if (startBtn) {
      startBtn.style.display = isHost ? '' : 'none';
      startBtn.disabled = this.busy || room.players.length < 1;
    }
    if (editBtn) {
      editBtn.style.display = isHost ? '' : 'none';
      editBtn.disabled = this.busy;
    }
    if (guestWait) {
      guestWait.style.display = isHost ? 'none' : '';
    }
    if (leaveBtn) {
      leaveBtn.textContent = isHost ? 'CLOSE ROOM' : 'LEAVE ROOM';
    }
  }

  private renderPublicRooms(): void {
    const listEl = document.getElementById('coop-public-list');
    if (!listEl) return;
    listEl.replaceChildren();

    if (this.publicRooms.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'coop-empty';
      empty.textContent = 'No open public rooms right now. Create one to get started!';
      listEl.appendChild(empty);
      return;
    }

    const WINDOW_SIZE = 8;
    const ROW_HEIGHT = 62;
    const maxStart = Math.max(0, this.publicRooms.length - WINDOW_SIZE);
    const start = Math.max(0, Math.min(this.publicWindowStart, maxStart));
    const end = Math.min(this.publicRooms.length, start + WINDOW_SIZE);

    if (start > 0) {
      const topSpacer = document.createElement('div');
      topSpacer.style.height = `${start * ROW_HEIGHT}px`;
      topSpacer.style.flexShrink = '0';
      listEl.appendChild(topSpacer);
    }

    const slice = this.publicRooms.slice(start, end);
    slice.forEach((rm) => {
      const card = document.createElement('div');
      card.className = 'coop-public-row';

      const info = document.createElement('div');
      info.className = 'coop-public-info';

      const title = document.createElement('div');
      title.className = 'coop-public-title';
      const themeName = rm.theme === 'random' ? 'Random' : (DAILY_THEMES[rm.theme]?.name ?? rm.theme);
      title.textContent = `${rm.host} · ${themeName} Lv ${rm.arenaLevel}`;

      const sub = document.createElement('div');
      sub.className = 'coop-public-sub';
      const tierName = TIERS[rm.tier]?.label ?? rm.tier;
      const botLabel = BOT_LEVELS[rm.botLevel]?.label ?? rm.botLevel;
      const botsStr = rm.botCount > 0 ? `${rm.botCount} ${botLabel} Bots` : 'No Bots';
      sub.textContent = `${rm.playerCount}/${rm.maxPlayers} Players · ${tierName} · ${botsStr}`;

      info.append(title, sub);

      const joinBtn = document.createElement('button');
      joinBtn.className = 'coop-join-btn';
      joinBtn.textContent = rm.playerCount >= rm.maxPlayers ? 'FULL' : 'JOIN';
      joinBtn.disabled = rm.playerCount >= rm.maxPlayers || this.busy;
      joinBtn.addEventListener('click', () => {
        void this.handleJoin({ roomId: rm.id });
      });

      card.append(info, joinBtn);
      listEl.appendChild(card);
    });

    const trailingCount = Math.max(0, this.publicRooms.length - end);
    if (trailingCount > 0) {
      const bottomSpacer = document.createElement('div');
      bottomSpacer.style.height = `${trailingCount * ROW_HEIGHT}px`;
      bottomSpacer.style.flexShrink = '0';
      listEl.appendChild(bottomSpacer);
    }
  }

  async refreshPublicList(): Promise<void> {
    const seq = ++this.publicRefreshSeq;
    const listEl = document.getElementById('coop-public-list');
    if (listEl && this.publicRooms.length === 0) {
      listEl.replaceChildren();
      const loading = document.createElement('div');
      loading.className = 'coop-empty';
      loading.textContent = 'Loading open rooms...';
      listEl.appendChild(loading);
    }
    const res = await fetchPublicRooms(0, 8);
    if (seq !== this.publicRefreshSeq) return;
    if (res.ok && Array.isArray(res.rooms)) {
      this.publicRooms = res.rooms;
      this.publicHasMore = Boolean(res.hasMore);
      if (this.publicWindowStart > Math.max(0, this.publicRooms.length - 8)) {
        this.publicWindowStart = 0;
        if (listEl) listEl.scrollTop = 0;
      }
    }
    this.renderPublicRooms();
  }

  private async loadMorePublicRooms(): Promise<void> {
    if (this.publicLoadingMore || !this.publicHasMore) return;
    this.publicLoadingMore = true;
    try {
      const res = await fetchPublicRooms(this.publicRooms.length, 8);
      if (res.ok && Array.isArray(res.rooms) && res.rooms.length > 0) {
        const seen = new Set(this.publicRooms.map((r) => r.id));
        res.rooms.forEach((r) => {
          if (!seen.has(r.id)) {
            this.publicRooms.push(r);
            seen.add(r.id);
          }
        });
        this.publicHasMore = Boolean(res.hasMore);
        this.renderPublicRooms();
      } else {
        this.publicHasMore = false;
      }
    } finally {
      this.publicLoadingMore = false;
    }
  }

  private async enterLobby(room: CoopRoomState): Promise<void> {
    this.activeRoom = room;
    this.inMatch = false;
    this.lastEndedMatchSeed = null;
    await this.realtime.connect(room.id);
    this.realtime.setLobbyPolling(true, this.isLocalHost(room));
    this.setView('lobby');
    this.showNotice('');
  }

  private async handleCreate(): Promise<void> {
    if (this.busy) return;
    this.setBusy(true);
    this.showNotice('');
    try {
      if (this.activeRoom) {
        const prevId = this.activeRoom.id;
        this.activeRoom = null;
        this.inMatch = false;
        this.lastEndedMatchSeed = null;
        await this.realtime.disconnect();
        await leaveCoopRoom(prevId);
      }
      const res = await createCoopRoom(this.draftConfig);
      if (!res.ok || !res.room) {
        this.showNotice(res.error || 'Could not create room');
        return;
      }
      await this.enterLobby(res.room);
    } finally {
      this.setBusy(false);
    }
  }

  private async handleJoin(params: { roomId?: string; code?: string }): Promise<void> {
    if (this.busy) return;
    this.setBusy(true);
    this.showNotice('');
    try {
      if (this.activeRoom && (!params.roomId || this.activeRoom.id !== params.roomId)) {
        const prevId = this.activeRoom.id;
        this.activeRoom = null;
        this.inMatch = false;
        this.lastEndedMatchSeed = null;
        await this.realtime.disconnect();
        await leaveCoopRoom(prevId);
      }
      const res = await joinCoopRoom(params);
      if (!res.ok || !res.room) {
        this.showNotice(res.error || 'Unable to join room');
        if (this.view === 'join') {
          void this.refreshPublicList();
        }
        return;
      }
      await this.enterLobby(res.room);
    } finally {
      this.setBusy(false);
    }
  }

  private async handleStartMatch(): Promise<void> {
    if (!this.activeRoom || this.busy) return;
    this.setBusy(true);
    this.showNotice('');
    try {
      const res = await startCoopMatchOnServer(this.activeRoom.id);
      if (!res.ok || !res.room || typeof res.matchSeed !== 'number') {
        this.showNotice(res.error || 'Unable to start match');
        return;
      }
      this.beginMatchLocally(res.room, res.matchSeed);
    } finally {
      this.setBusy(false);
    }
  }

  private async handleLeaveRoom(): Promise<void> {
    const room = this.activeRoom;
    const wasInMatchOrEnd = this.inMatch || this.endOpen;
    this.activeRoom = null;
    this.inMatch = false;
    this.lastEndedMatchSeed = null;
    this.hideEndModal();
    await this.realtime.disconnect();
    if (room) {
      void leaveCoopRoom(room.id);
    }
    if (wasInMatchOrEnd) {
      this.callbacks.onExitMatchToMenu();
    }
    this.setView('menu');
    this.showNotice('');
  }

  private transitionToLobbyFromMatch(room: CoopRoomState): void {
    this.activeRoom = room;
    this.lastEndedMatchSeed = null;
    if (!this.inMatch && !this.endOpen) {
      if (this.open && this.view === 'lobby') {
        this.renderLobby();
      }
      return;
    }
    this.inMatch = false;
    this.realtime.setLobbyPolling(true, this.isLocalHost(room));
    this.hideEndModal();
    this.callbacks.onExitMatchToLobby(room);
    this.openMenu();
  }

  private handleLobbySync(room: CoopRoomState): void {
    if (!this.activeRoom || this.activeRoom.id !== room.id) return;
    this.activeRoom = room;
    if (this.inMatch) {
      this.callbacks.onPlayersChanged(room.players);
    }
    if (room.status === 'playing' && !this.inMatch && !this.endOpen && typeof room.matchSeed === 'number' && room.matchSeed !== this.lastEndedMatchSeed) {
      this.beginMatchLocally(room, room.matchSeed);
      return;
    }
    if (room.status === 'ended' && this.inMatch) {
      if (room.lastEnd) {
        this.callbacks.onRemoteMatchEnd({
          type: 'match_end',
          roomId: room.id,
          victory: room.lastEnd.victory,
          bossSlain: room.lastEnd.bossSlain,
          results: room.lastEnd.results,
        });
        this.showEndModal(room.lastEnd.victory, room.lastEnd.bossSlain, room.lastEnd.results);
      }
      return;
    }
    if (room.status === 'lobby' && (this.inMatch || this.endOpen)) {
      this.transitionToLobbyFromMatch(room);
      return;
    }
    if (this.open && this.view === 'lobby') {
      this.renderLobby();
    }
  }

  private handleRoomClosed(reason: string): void {
    const wasInMatch = this.inMatch || this.endOpen;
    this.activeRoom = null;
    this.inMatch = false;
    this.lastEndedMatchSeed = null;
    this.hideEndModal();
    void this.realtime.disconnect();
    if (wasInMatch) {
      this.callbacks.onExitMatchToMenu(reason);
    }
    this.openMenu(reason);
  }

  private beginMatchLocally(room: CoopRoomState, matchSeed: number): void {
    if (!this.username) return;
    if (this.lastEndedMatchSeed !== null && matchSeed === this.lastEndedMatchSeed) return;
    if (this.endOpen && this.activeRoom?.matchSeed === matchSeed) return;
    if (this.inMatch && this.activeRoom?.matchSeed === matchSeed) return;
    this.activeRoom = room;
    this.inMatch = true;
    this.realtime.setLobbyPolling(false);
    this.hideEndModal();
    this.closeModal();
    this.callbacks.onStartMatch(room, matchSeed, this.username);
  }

  private handleRealtimeMessage(msg: CoopRealtimeMessage): void {
    if (!this.activeRoom) return;
    switch (msg.type) {
      case 'room_state':
        this.activeRoom = msg.room;
        if (this.inMatch) {
          this.callbacks.onPlayersChanged(msg.room.players);
        }
        if (this.open && this.view === 'lobby') {
          this.renderLobby();
        }
        break;
      case 'room_closed':
        if (msg.roomId === this.activeRoom.id) {
          this.handleRoomClosed(msg.reason || 'Host closed the room');
        }
        break;
      case 'match_start':
        this.beginMatchLocally(msg.room, msg.matchSeed);
        break;
      case 'return_to_lobby':
        this.transitionToLobbyFromMatch(msg.room);
        break;
      case 'input':
        if (this.inMatch && msg.from !== this.username) {
          this.callbacks.onRemoteInput(msg.from, msg);
        }
        break;
      case 'brawl_relay':
        if (this.inMatch && msg.from !== this.username) {
          this.callbacks.onBrawlRelay?.(msg.from, msg.kind, msg.payload);
        }
        break;
      case 'smash':
        if (this.inMatch && msg.attacker !== this.username) {
          this.callbacks.onRemoteSmash(msg);
        }
        break;
      case 'snapshot':
        if (this.inMatch && this.activeRoom.host !== this.username) {
          this.callbacks.onSnapshot(msg);
        }
        break;
      case 'match_end':
        if (this.inMatch && this.activeRoom.host !== this.username) {
          this.callbacks.onRemoteMatchEnd(msg);
          this.showEndModal(msg.victory, msg.bossSlain, msg.results);
        }
        break;
    }
  }

  showEndModal(victory: boolean, bossSlain: boolean, results: CoopPlayerResult[]): void {
    this.inMatch = false;
    this.endOpen = true;
    this.lastEndedMatchSeed = this.activeRoom?.matchSeed ?? this.lastEndedMatchSeed;
    this.realtime.setLobbyPolling(true, this.isLocalHost(this.activeRoom));

    const room = this.activeRoom;
    const isHost = Boolean(room && this.username && room.host === this.username);

    const kickerEl = document.getElementById('coop-end-kicker');
    if (kickerEl && room) {
      const resolvedTheme: ThemeKey =
        room.activeTheme ?? (room.config.theme === 'random' ? 'slate' : room.config.theme);
      const themeName = DAILY_THEMES[resolvedTheme]?.name ?? resolvedTheme;
      const tierName = TIERS[room.config.tier]?.label ?? room.config.tier;
      kickerEl.textContent = `DODGE IT · CUSTOM · ${themeName.toUpperCase()} · ${tierName.toUpperCase()} LV ${room.config.arenaLevel}`;
    }

    const myResult = this.username
      ? results.find((r) => r.username === this.username) || null
      : null;
    const personalVictory = bossSlain
      ? victory
      : (results.length > 1 && myResult ? Boolean(myResult.aliveAtEnd) : victory);

    const titleEl = document.getElementById('coop-end-title');
    if (titleEl) {
      titleEl.textContent = bossSlain
        ? 'MONOLITH SHATTERED'
        : personalVictory
          ? 'CO-OP VICTORY'
          : (results.length > 1 ? 'YOU WERE ELIMINATED' : 'TEAM ELIMINATED');
      titleEl.classList.toggle('is-victory', personalVictory);
    }

    const bodyEl = document.getElementById('coop-end-rows');
    if (bodyEl) {
      bodyEl.replaceChildren();
      const sorted = [...results].sort((a, b) => b.score - a.score || b.survived - a.survived);
      sorted.forEach((r, idx) => {
        const row = document.createElement('div');
        row.className = 'coop-end-row';
        if (r.username === this.username) row.classList.add('is-me');

        const playerCell = document.createElement('span');
        playerCell.className = 'coop-end-player';
        playerCell.textContent = `#${idx + 1} ${r.username}${r.aliveAtEnd ? ' ★' : ''}`;

        const survCell = document.createElement('span');
        survCell.textContent = `${r.survived.toFixed(1)}s`;

        const grazeCell = document.createElement('span');
        grazeCell.textContent = `${r.grazes}G · ${r.ringOuts}KO`;

        const scoreCell = document.createElement('span');
        scoreCell.className = 'coop-end-score';
        scoreCell.textContent = `${r.score.toLocaleString()} (${r.rank})`;

        row.append(playerCell, survCell, grazeCell, scoreCell);
        bodyEl.appendChild(row);
      });
    }

    const backBtn = document.getElementById('coop-end-lobby-btn') as HTMLButtonElement | null;
    const waitNote = document.getElementById('coop-end-wait-note');
    if (backBtn) {
      backBtn.style.display = isHost ? '' : 'none';
      backBtn.disabled = false;
    }
    if (waitNote) {
      waitNote.style.display = isHost ? 'none' : '';
    }

    if (this.endModalEl) {
      this.endModalEl.classList.add('show');
      this.endModalEl.inert = false;
    }
    setEscPointerHint(true);
  }

  private bindStaticEvents(): void {
    document.getElementById('coop-public-list')?.addEventListener('scroll', (e) => {
      const listEl = e.currentTarget as HTMLElement;
      const ROW_HEIGHT = 62;
      const WINDOW_SIZE = 8;
      const nextStart = Math.max(
        0,
        Math.min(
          Math.max(0, this.publicRooms.length - WINDOW_SIZE),
          Math.floor(listEl.scrollTop / ROW_HEIGHT),
        ),
      );
      if (nextStart !== this.publicWindowStart) {
        this.publicWindowStart = nextStart;
        this.renderPublicRooms();
      }
      if (
        this.publicHasMore &&
        !this.publicLoadingMore &&
        listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 40
      ) {
        void this.loadMorePublicRooms();
      }
    });

    document.getElementById('btn-coop')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openMenu();
    });

    document.getElementById('coop-btn-close')?.addEventListener('click', () => {
      if (this.activeRoom) {
        void this.handleLeaveRoom().then(() => this.closeModal());
      } else {
        this.closeModal();
      }
    });

    this.modalEl?.addEventListener('click', (e) => {
      if (e.target === this.modalEl && !this.activeRoom) {
        this.closeModal();
      }
    });

    document.getElementById('coop-go-create')?.addEventListener('click', () => {
      this.editingLobbyConfig = false;
      this.showNotice('');
      this.setView('create');
    });

    document.getElementById('coop-go-join')?.addEventListener('click', () => {
      this.editingLobbyConfig = false;
      this.showNotice('');
      this.setView('join');
    });

    document.getElementById('coop-create-back')?.addEventListener('click', () => {
      this.showNotice('');
      if (this.editingLobbyConfig && this.activeRoom) {
        this.editingLobbyConfig = false;
        this.setView('lobby');
      } else {
        this.editingLobbyConfig = false;
        this.setView('menu');
      }
    });

    document.getElementById('coop-btn-edit-settings')?.addEventListener('click', () => {
      if (!this.activeRoom || this.activeRoom.host !== this.username) return;
      this.draftConfig = {
        ...this.activeRoom.config,
        enabledWeapons: Array.isArray(this.activeRoom.config.enabledWeapons)
          ? [...this.activeRoom.config.enabledWeapons]
          : [...BRAWL_WEAPON_IDS],
      };
      this.editingLobbyConfig = true;
      this.showNotice('');
      this.setView('create');
    });

    document.getElementById('coop-join-back')?.addEventListener('click', () => {
      this.showNotice('');
      this.setView('menu');
    });

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const theme = btn.dataset.coopTheme as CoopThemeChoice;
        if (theme === 'random' || (THEME_KEYS as readonly string[]).includes(theme)) {
          this.draftConfig.theme = theme;
          this.renderDraftControls();
        }
      });
    });

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-weapon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wid = btn.dataset.coopWeapon as BrawlWeaponId;
        if (!BRAWL_WEAPON_IDS.includes(wid)) return;
        const cur = Array.isArray(this.draftConfig.enabledWeapons)
          ? [...this.draftConfig.enabledWeapons]
          : [...BRAWL_WEAPON_IDS];
        const idx = cur.indexOf(wid);
        if (idx >= 0) cur.splice(idx, 1);
        else cur.push(wid);
        this.draftConfig.enabledWeapons = cur;
        this.renderDraftControls();
      });
    });

    document.getElementById('coop-weapons-all-on')?.addEventListener('click', () => {
      this.draftConfig.enabledWeapons = [...BRAWL_WEAPON_IDS];
      this.renderDraftControls();
    });

    document.getElementById('coop-weapons-all-off')?.addEventListener('click', () => {
      this.draftConfig.enabledWeapons = [];
      this.renderDraftControls();
    });

    document.getElementById('coop-btn-randomize')?.addEventListener('click', () => {
      const altThemes = THEME_KEYS.filter((t) => t !== this.draftConfig.theme);
      const themePool = altThemes.length > 0 ? altThemes : THEME_KEYS;
      const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)] as T;

      this.draftConfig.theme = pick(themePool);
      this.draftConfig.arenaLevel = pick(ARENA_LEVEL_KEYS);
      this.draftConfig.tier = pick(TIER_KEYS);
      this.draftConfig.botLevel = pick(BOT_LEVEL_KEYS);

      const maxBots = Math.max(0, COOP_MAX_TOTAL_ENTITIES - this.draftConfig.maxPlayers);
      if (maxBots > 0) {
        this.draftConfig.botsEnabled = true;
        this.draftConfig.botCount = 1 + Math.floor(Math.random() * maxBots);
      } else {
        this.draftConfig.botsEnabled = false;
        this.draftConfig.botCount = 0;
      }
      this.clampDraft('bots');
      this.renderDraftControls();
      const themeName = DAILY_THEMES[this.draftConfig.theme]?.name ?? this.draftConfig.theme;
      const tierLabel = TIERS[this.draftConfig.tier]?.label ?? this.draftConfig.tier;
      this.notify(`Randomized: ${themeName} · Lv ${this.draftConfig.arenaLevel} · ${tierLabel}`);
    });

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-arena]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lvl = Number(btn.dataset.coopArena) as ArenaLevel;
        if ((ARENA_LEVEL_KEYS as readonly number[]).includes(lvl)) {
          this.draftConfig.arenaLevel = lvl;
          this.renderDraftControls();
        }
      });
    });

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tier = btn.dataset.coopTier as Tier;
        if ((TIER_KEYS as readonly string[]).includes(tier)) {
          this.draftConfig.tier = tier;
          this.renderDraftControls();
        }
      });
    });

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-bot-lvl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const botLevel = btn.dataset.coopBotLvl as BotLevel;
        if ((BOT_LEVEL_KEYS as readonly string[]).includes(botLevel)) {
          this.draftConfig.botLevel = botLevel;
          this.renderDraftControls();
        }
      });
    });

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.coopMode as Exclude<BrawlQueueMode, 'custom'>;
        if (mode === 'solos' || mode === 'duos' || mode === 'trios' || mode === 'squads') {
          this.draftConfig.mode = mode;
          this.renderDraftControls();
        }
      });
    });

    this.modalEl?.querySelectorAll<HTMLButtonElement>('[data-coop-vis]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vis = btn.dataset.coopVis as RoomVisibility;
        if (vis === 'public' || vis === 'private') {
          this.draftConfig.visibility = vis;
          this.renderDraftControls();
        }
      });
    });

    document.getElementById('coop-bots-toggle')?.addEventListener('click', () => {
      this.draftConfig.botsEnabled = !this.draftConfig.botsEnabled;
      this.clampDraft('botToggle');
      this.renderDraftControls();
    });

    document.getElementById('coop-bot-minus')?.addEventListener('click', () => {
      this.draftConfig.botCount -= 1;
      this.clampDraft('bots');
      this.renderDraftControls();
    });

    document.getElementById('coop-bot-plus')?.addEventListener('click', () => {
      this.draftConfig.botCount += 1;
      this.clampDraft('bots');
      this.renderDraftControls();
    });

    document.getElementById('coop-players-minus')?.addEventListener('click', () => {
      this.draftConfig.maxPlayers -= 1;
      this.clampDraft('maxPlayers');
      this.renderDraftControls();
    });

    document.getElementById('coop-players-plus')?.addEventListener('click', () => {
      this.draftConfig.maxPlayers += 1;
      this.clampDraft('maxPlayers');
      this.renderDraftControls();
    });

    document.getElementById('coop-btn-create-submit')?.addEventListener('click', () => {
      if (this.editingLobbyConfig && this.activeRoom) {
        if (this.busy) return;
        this.setBusy(true);
        this.showNotice('');
        void updateCoopRoomConfig(this.activeRoom.id, this.draftConfig)
          .then((res) => {
            if (!res.ok || !res.room) {
              this.showNotice(res.error || 'Unable to update room settings');
              return;
            }
            this.activeRoom = res.room;
            this.editingLobbyConfig = false;
            this.setView('lobby');
          })
          .finally(() => {
            this.setBusy(false);
          });
      } else {
        void this.handleCreate();
      }
    });

    document.getElementById('coop-btn-refresh-public')?.addEventListener('click', () => {
      void this.refreshPublicList();
    });

    document.getElementById('coop-btn-join-code')?.addEventListener('click', () => {
      const input = document.getElementById('coop-join-code-input') as HTMLInputElement | null;
      const code = input?.value ?? '';
      void this.handleJoin({ code });
    });

    document.getElementById('coop-join-code-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const input = e.currentTarget as HTMLInputElement;
        void this.handleJoin({ code: input.value });
      }
    });

    document.getElementById('coop-copy-key-btn')?.addEventListener('click', () => {
      if (!this.activeRoom?.code) return;
      void navigator.clipboard?.writeText(this.activeRoom.code).catch(() => {});
      this.notify(`Room key ${this.activeRoom.code} copied!`);
    });

    document.getElementById('coop-btn-start-match')?.addEventListener('click', () => {
      void this.handleStartMatch();
    });

    document.getElementById('coop-btn-leave-room')?.addEventListener('click', () => {
      void this.handleLeaveRoom();
    });

    document.getElementById('coop-end-lobby-btn')?.addEventListener('click', () => {
      if (!this.activeRoom) return;
      const btn = document.getElementById('coop-end-lobby-btn') as HTMLButtonElement | null;
      if (btn) btn.disabled = true;
      void returnCoopRoomToLobby(this.activeRoom.id).then((res) => {
        if (res.ok && res.room) {
          this.transitionToLobbyFromMatch(res.room);
        } else {
          if (btn) btn.disabled = false;
          if (res.error) this.showNotice(res.error);
        }
      });
    });

    document.getElementById('coop-end-leave-btn')?.addEventListener('click', () => {
      void this.handleLeaveRoom().then(() => {
        this.closeModal();
      });
    });
  }

  async syncLocalSkills(): Promise<void> {
    if (!this.activeRoom || !this.username) return;
    const res = await syncCoopRoomSkills(this.activeRoom.id);
    if (res.ok && res.room) {
      this.activeRoom = res.room;
      if (this.open && this.view === 'lobby') {
        this.renderLobby();
      }
    }
  }

  async returnActiveRoomToLobby(): Promise<void> {
    if (!this.activeRoom) return;
    const room = this.activeRoom;
    if (this.isLocalHost(room)) {
      const res = await returnCoopRoomToLobby(room.id);
      if (res.ok && res.room) {
        this.transitionToLobbyFromMatch(res.room);
        return;
      }
    }
    // Guest (or fallback) exits match into the Custom room lobby waiting for host
    this.inMatch = false;
    this.realtime.setLobbyPolling(true, this.isLocalHost(room));
    this.hideEndModal();
    this.callbacks.onExitMatchToLobby(room);
    this.openMenu();
  }

  // Host can also sync room config updates if needed later.
  async syncHostConfig(roomId: string, config: CoopRoomConfig): Promise<void> {
    const res = await updateCoopRoomConfig(roomId, config);
    if (res.ok && res.room) {
      this.activeRoom = res.room;
      this.renderLobby();
    }
  }
}
