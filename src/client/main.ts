import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/ibm-plex-mono/700.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';

import './styles/game.css';
import './styles/devvit-ui.css';
import './styles/brawl-ui.css';

import { getDailyInfo } from '@shared/constants';
import type { RunSubmitResponse, ThemeKey, Tier } from '@shared/types';
import { bootGame, type GameEngineHandle } from './game/engine.js';
import {
  fetchInit,
  shareRunOnServer,
  startRunOnServer,
  submitRunOnServer,
} from './net/api';
import {
  sendCoopInputToServer,
  sendCoopMatchEndToServer,
  sendCoopSmashToServer,
  sendCoopSnapshotToServer,
} from './net/coop';
import { RealtimeLeaderboardSync } from './net/realtime';
import { wsClient } from './net/wsClient';
import { BrawlLobbyController } from './ui/brawlLobby';
import { CoopController } from './ui/coop';
import { LeaderboardController } from './ui/leaderboard';
import { ProgressionController } from './ui/progressionHud';
import { YggdrasilSkillTreeController } from './ui/yggdrasilTree';

function showToastMessage(msg: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => {
    el.classList.remove('show');
  }, 2000);
}

function setupFullscreenControls(): void {
  const btnMenu = document.getElementById('btn-fullscreen') as HTMLButtonElement | null;
  const btnHud = document.getElementById('btn-hud-fullscreen') as HTMLButtonElement | null;
  const icoEnter = document.getElementById('ico-fs-enter');
  const icoExit = document.getElementById('ico-fs-exit');
  const icoMenuEnter = document.getElementById('ico-menu-fs-enter');
  const icoMenuExit = document.getElementById('ico-menu-fs-exit');

  const syncLabels = () => {
    const isNativeFs = Boolean(document.fullscreenElement);
    const titleText = isNativeFs ? 'Exit Full Screen' : 'Full Screen';
    if (btnMenu) {
      btnMenu.title = titleText;
      btnMenu.setAttribute('aria-label', titleText);
    }
    if (btnHud) {
      btnHud.title = titleText;
      btnHud.setAttribute('aria-label', titleText);
    }
    if (icoEnter && icoExit) {
      icoEnter.style.display = isNativeFs ? 'none' : 'block';
      icoExit.style.display = isNativeFs ? 'block' : 'none';
    }
    if (icoMenuEnter && icoMenuExit) {
      icoMenuEnter.style.display = isNativeFs ? 'none' : 'block';
      icoMenuExit.style.display = isNativeFs ? 'block' : 'none';
    }
  };

  const handleToggle = async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore
      }
      syncLabels();
      return;
    }
    if (document.fullscreenEnabled && document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen();
        syncLabels();
      } catch {
        // Ignore
      }
    }
  };

  btnMenu?.addEventListener('click', () => {
    void handleToggle();
    btnMenu.blur();
  });
  btnHud?.addEventListener('click', () => {
    void handleToggle();
    btnHud.blur();
  });

  document.addEventListener('fullscreenchange', syncLabels);
  syncLabels();
}

function bootstrap(): void {
  setupFullscreenControls();
  let pendingSubmitPromise: Promise<unknown> | null = null;
  const leaderboard = new LeaderboardController({
    beforeRefresh: async () => {
      if (pendingSubmitPromise) {
        try {
          await pendingSubmitPromise;
        } catch {
          // Ignore errors on in-flight submission.
        }
      }
    },
  });
  let currentDay = 1;
  let currentTier: Tier = 'medium';
  let currentTheme: ThemeKey = 'slate';
  let initSettled = false;
  let serverClockOffsetMs = 0;
  let rolloverInFlight = false;
  let gameRef: GameEngineHandle | null = null;
  let activeCustomRoomId: string | null = null;

  const coop = new CoopController({
    onStartMatch: (room, matchSeed, username) => {
      activeCustomRoomId = room.id;
      document.body.classList.add('brawl-active');
      const resolvedTheme: ThemeKey =
        room.activeTheme ?? (room.config.theme === 'random' ? 'slate' : room.config.theme);
      const localSkills = skillTree.getSkills().equippedSkills;
      gameRef?.startBrawlMatch({
        matchId: room.id,
        mode: 'solos',
        botLevel: room.config.botLevel,
        theme: resolvedTheme,
        matchSeed,
        host: room.host,
        players: room.players.map((p, idx) => ({
          username: p.username,
          teamId: idx,
          colorIdx: p.colorIdx,
          equippedSkills:
            p.username.toLowerCase() === username.toLowerCase()
              ? localSkills
              : ['hulk_leap', 'grapple_slingshot'],
        })),
        localPlayerId: username,
        enabledWeapons: room.config.enabledWeapons,
        arenaLevel: room.config.arenaLevel,
        tier: room.config.tier,
        customBotCount: room.config.botsEnabled ? room.config.botCount : 0,
        isCustomRoom: true,
      });
    },
    onRemoteInput: (from, packet) => {
      gameRef?.applyCoopInput(from, packet);
    },
    onRemoteSmash: (payload) => {
      gameRef?.applyCoopSmash(payload);
    },
    onBrawlRelay: (from, kind, payload) => {
      gameRef?.applyBrawlRelay(from, kind, payload);
    },
    onSnapshot: (snapshot) => {
      gameRef?.applyCoopSnapshot(snapshot);
    },
    onRemoteMatchEnd: (payload) => {
      gameRef?.applyCoopMatchEnd(payload);
    },
    onPlayersChanged: (players) => {
      gameRef?.syncCoopPlayers(players);
    },
    onExitMatchToMenu: (notice) => {
      activeCustomRoomId = null;
      document.body.classList.remove('brawl-active', 'brawl-personal-open');
      gameRef?.exitBrawlMatch();
      if (notice) showToastMessage(notice);
    },
    onExitMatchToLobby: () => {
      activeCustomRoomId = null;
      document.body.classList.remove('brawl-active', 'brawl-personal-open');
      gameRef?.exitBrawlMatch();
    },
    onToast: showToastMessage,
  });

  let brawlLobby: BrawlLobbyController;
  let progression: ProgressionController;

  const skillTree = new YggdrasilSkillTreeController({
    onToast: showToastMessage,
    onSkillsChanged: (st) => {
      brawlLobby.notifySkillsChanged();
      const snap = progression?.getSnapshot();
      if (snap) {
        skillTree.setEconomySummary(snap.coins, snap.level, st.skillPoints);
      }
    },
    onProgressionUpdated: (snap) => {
      progression.applySnapshot(snap);
    },
    requireUsername: () => brawlLobby.requireUsername(),
    ensureSignedIn: async () => {
      if (brawlLobby.requireUsername()) return true;
      return brawlLobby.openAuth();
    },
  });

  progression = new ProgressionController({
    onToast: showToastMessage,
    requireUsername: () => brawlLobby.requireUsername(),
    onSnapshotUpdated: (snap) => {
      skillTree.setProgressionData(snap);
      gameRef?.setProgressionContext(progression.getEngineContext());
    },
  });

  const applyUsernameEverywhere = async (username: string | null) => {
    coop.setUsername(username);
    brawlLobby.setUsername(username);
    const userPill = document.getElementById('daily-user-pill');
    if (userPill) {
      userPill.textContent = username ? username : 'Pick Username';
      userPill.classList.toggle('guest-pill', !username);
    }
    if (username) {
      await Promise.all([skillTree.refreshFromServer(), progression.refreshFromServer()]);
      await syncRolloverFromServer();
    }
  };

  brawlLobby = new BrawlLobbyController({
    onOpenCustomCoop: () => {
      coop.openMenu();
    },
    onToast: showToastMessage,
    onAuthChanged: (username) => {
      void applyUsernameEverywhere(username);
    },
    onStartBrawlMatch: (opts) => {
      const localSkills = skillTree.getSkills().equippedSkills;
      const patchedPlayers = opts.players.map((p) =>
        p.username.toLowerCase() === opts.localPlayerId.toLowerCase()
          ? { ...p, equippedSkills: localSkills }
          : p,
      );
      gameRef?.startBrawlMatch({ ...opts, players: patchedPlayers });
    },
    onBrawlRelay: (from, kind, payload) => {
      gameRef?.applyBrawlRelay(from, kind, payload);
    },
    onBrawlPlayersSync: (host, players) => {
      gameRef?.syncBrawlPlayers(host, players);
    },
    onExitBrawlMatch: () => {
      activeCustomRoomId = null;
      gameRef?.exitBrawlMatch();
    },
    onSkillPointsUpdated: (sp) => {
      skillTree.setSkillPoints(sp);
    },
    onProgressionSnapshot: (snap) => {
      progression.applySnapshot(snap);
    },
    onMatchReward: (containerId, reward) => {
      progression.renderRewardBox(containerId, reward);
    },
    onCycleSpectate: () => {
      gameRef?.cycleBrawlSpectate();
    },
    onSkipSpectate: () => {
      gameRef?.finishBrawlSpectateEarly();
    },
    onTriggerSkillSlot: (slotIdx) => {
      gameRef?.triggerBrawlSkillSlot(slotIdx);
    },
    onTriggerDash: () => {
      gameRef?.triggerDash();
    },
    onTriggerJump: () => {
      gameRef?.triggerJump();
    },
    onFireWeapon: () => {
      gameRef?.fireBrawlWeapon();
    },
    getLocalEquippedSkills: () => skillTree.getSkills().equippedSkills,
  });

  // Wire standalone buttons — Skill Tree always tracks the CURRENTLY selected arena theme!
  document.getElementById('btn-pov-toggle')?.addEventListener('click', (e) => {
    gameRef?.cyclePovMode();
    (e.currentTarget as HTMLButtonElement | null)?.blur();
  });
  document.getElementById('btn-skills')?.addEventListener('click', () => {
    skillTree.open(gameRef ? gameRef.getCurrentTheme() : currentTheme);
  });
  document.getElementById('btn-brawl')?.addEventListener('click', () => {
    if (!brawlLobby.requireUsername()) return;
    brawlLobby.openLobby();
  });
  const userPill = document.getElementById('daily-user-pill');
  if (userPill) {
    userPill.classList.add('brawl-user-btn');
    userPill.title = 'Click to pick or switch username';
    userPill.addEventListener('click', () => {
      void brawlLobby.openAuth();
    });
  }

  const realtime = new RealtimeLeaderboardSync({
    onTop10Update: (payload) => {
      leaderboard.applyRealtimeTop10(payload);
    },
    onReconnectRefetch: () => {
      void leaderboard.refreshActive();
    },
    onPollRefetch: () => {
      void leaderboard.refreshActive();
    },
    onConnectionChange: (connected) => {
      leaderboard.setRealtimeConnected(connected);
    },
  });

  async function syncRolloverFromServer(): Promise<void> {
    if (rolloverInFlight) return;
    rolloverInFlight = true;
    try {
      const freshInit = await fetchInit();
      if (!freshInit) return;
      serverClockOffsetMs = freshInit.nowMs - Date.now();
      const prevDay = currentDay;
      gameRef?.applyServerInit(freshInit);
      coop.setUsername(freshInit.username);
      brawlLobby.setUsername(freshInit.username);
      currentDay = freshInit.day;
      currentTheme = freshInit.dailyTheme;
      currentTier = gameRef ? gameRef.getCurrentTier() : currentTier;
      if (freshInit.day !== prevDay) {
        leaderboard.resetDailyCacheForNewDay(freshInit.day, freshInit.dailyTheme);
      }
      leaderboard.setContext({
        day: freshInit.day,
        theme: freshInit.dailyTheme,
        tier: currentTier,
        username: freshInit.username,
      });
      await leaderboard.refreshActive();
      await realtime.subscribe(currentDay, currentTier);
    } finally {
      rolloverInFlight = false;
    }
  }

  function checkUtcDayRollover(): void {
    if (!initSettled || rolloverInFlight) return;
    const expectedDay = getDailyInfo(Date.now() + serverClockOffsetMs).day;
    if (expectedDay !== currentDay) {
      void syncRolloverFromServer();
    }
  }

  const game = bootGame({
    onTierChange: (tier) => {
      currentTier = tier;
      leaderboard.setContext({ tier });
      if (initSettled) {
        void leaderboard.refreshScope(tier);
        void realtime.subscribe(currentDay, tier);
      }
    },
    onRunStart: async (tier) => {
      const res = await startRunOnServer({ tier });
      if (res.ok && res.day !== currentDay) {
        void syncRolloverFromServer();
      }
      return res;
    },
    onRunSubmit: async (body) => {
      const submitPromise = submitRunOnServer(body);
      pendingSubmitPromise = submitPromise;
      let res: RunSubmitResponse | null = null;
      try {
        res = await submitPromise;
      } finally {
        if (pendingSubmitPromise === submitPromise) {
          pendingSubmitPromise = null;
        }
      }
      if (res?.ok) {
        if (res.progressionReward?.snapshot) {
          progression.applySnapshot(res.progressionReward.snapshot);
        }
        if (typeof res.currentDay === 'number' && res.currentDay !== currentDay) {
          await syncRolloverFromServer();
        }
        void leaderboard.refreshAfterSubmit(body.tier);
      }
      return res;
    },
    onShareRun: async (body) => shareRunOnServer(body),
    isLeaderboardOpen: () => leaderboard.isOpen(),
    closeLeaderboard: () => leaderboard.closeModal(),
    isCoopOpen: () =>
      coop.isOpen() || brawlLobby.isOpen() || skillTree.isOpen() || progression.isOpen(),
    closeCoop: () => {
      if (progression.isOpen()) progression.close();
      else if (skillTree.isOpen()) skillTree.close();
      else if (brawlLobby.isOpen()) brawlLobby.closeFromEscape();
      else coop.closeFromEscape();
    },
    onCoopInput: (roomId, packet) => {
      if (roomId.startsWith('brawl_')) {
        wsClient.sendNow({ type: 'brawl_relay', kind: 'coop_input', payload: packet });
        return;
      }
      if (activeCustomRoomId && roomId === activeCustomRoomId) {
        wsClient.sendNow({ type: 'room_relay', roomId, kind: 'coop_input', payload: packet });
        return;
      }
      void sendCoopInputToServer(roomId, packet);
    },
    onCoopSmash: (roomId, payload) => {
      if (roomId.startsWith('brawl_')) {
        wsClient.sendNow({ type: 'brawl_relay', kind: 'coop_smash', payload });
        return;
      }
      if (activeCustomRoomId && roomId === activeCustomRoomId) {
        wsClient.sendNow({ type: 'room_relay', roomId, kind: 'coop_smash', payload });
        return;
      }
      void sendCoopSmashToServer(roomId, payload);
    },
    onCoopSnapshot: (roomId, snapshot) => {
      if (roomId.startsWith('brawl_') || (activeCustomRoomId && roomId === activeCustomRoomId)) return;
      void sendCoopSnapshotToServer(roomId, snapshot);
    },
    onCoopMatchEnd: (roomId, payload) => {
      if (roomId.startsWith('brawl_')) return;
      void sendCoopMatchEndToServer(roomId, payload);
    },
    onCoopShowEnd: (victory, bossSlain, results) => {
      coop.showEndModal(victory, bossSlain, results);
    },
    onBrawlLoadoutHud: (hud) => {
      brawlLobby.renderLoadoutHud(hud);
    },
    onBrawlSpectateHud: (hud) => {
      brawlLobby.renderSpectateHud(hud);
    },
    onBrawlPersonalResult: (result) => {
      const tel = result.telemetry;
      const finishPayload = {
        matchId:
          tel?.matchId ||
          (activeCustomRoomId ? `custom_${activeCustomRoomId}_${Date.now()}` : undefined),
        mode: tel?.mode ?? result.mode,
        placement: result.placement,
        totalPlayers: result.totalPlayers,
        ko: result.ko,
        theme: tel?.theme ?? result.theme,
        survivedSec: tel?.survivedSec ?? result.survivedSec,
        score: tel?.score ?? result.score,
        isWinner: result.placement === 1,
        grazes: tel?.grazes ?? 0,
        bountyKos: tel?.bountyKos ?? 0,
        skillStats: tel?.skillStats,
        weaponStats: tel?.weaponStats,
        padUses: tel?.padUses ?? 0,
        absorbHits: tel?.absorbHits ?? 0,
        edgeClutches: tel?.edgeClutches ?? 0,
        noShieldLost: tel?.noShieldLost ?? false,
        secretTriggers: tel?.secretTriggers,
      };
      const settleViaHttp = async () => {
        try {
          const res = await fetch('/api/progression/brawl-reward', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(finishPayload),
          });
          if (!res.ok) return;
          const data = (await res.json()) as {
            ok?: boolean;
            reward?: import('@shared/types').MatchRewardSummary | null;
            progression?: import('@shared/types').ProgressionSnapshot;
          };
          if (!data.ok) return;
          if (data.reward) {
            skillTree.setSkillPoints(data.reward.snapshot.skillPoints);
            progression.renderRewardBox('brawl-personal-reward-box', data.reward);
          } else if (data.progression) {
            skillTree.setSkillPoints(data.progression.skillPoints);
            progression.applySnapshot(data.progression);
          }
        } catch {
          // Ignore offline network failures
        }
      };

      if (activeCustomRoomId) {
        void settleViaHttp();
      } else {
        wsClient.sendNow({
          type: 'brawl_player_finished',
          ...finishPayload,
        });
        window.setTimeout(() => {
          const box = document.getElementById('brawl-personal-reward-box');
          if (!box || !box.innerHTML.trim()) {
            void settleViaHttp();
          }
        }, 1600);
      }
      document.body.classList.add('brawl-personal-open');
      brawlLobby.renderSpectateHud({ active: false, targetName: '', anyHumanAlive: true });
      brawlLobby.showPersonalResult(result);
    },
    onBrawlRelaySend: (kind, payload) => {
      if (activeCustomRoomId) {
        wsClient.sendNow({ type: 'room_relay', roomId: activeCustomRoomId, kind, payload });
        return;
      }
      wsClient.sendNow({ type: 'brawl_relay', kind, payload });
    },
    onBrawlComplete: (payload) => {
      if (activeCustomRoomId) return;
      wsClient.sendNow({
        type: 'brawl_complete',
        winnerTeamId: payload.winnerTeamId,
        results: payload.results,
      });
    },
  });
  gameRef = game;

  currentDay = game.getDailyDay();
  currentTheme = game.getDailyTheme();
  currentTier = game.getCurrentTier();
  leaderboard.setContext({
    day: currentDay,
    theme: currentTheme,
    tier: currentTier,
    username: null,
  });

  const params = new URLSearchParams(window.location.search);
  const roomCodeParam = params.get('room');
  const partyCodeParam = params.get('party');

  void fetchInit().then((initData) => {
    initSettled = true;
    if (initData) {
      serverClockOffsetMs = initData.nowMs - Date.now();
      progression.syncClockOffset(initData.nowMs);
      game.applyServerInit(initData);
      coop.setUsername(initData.username);
      brawlLobby.setUsername(initData.username);
      currentDay = initData.day;
      currentTheme = initData.dailyTheme;
      currentTier = game.getCurrentTier();
      leaderboard.setContext({
        day: initData.day,
        theme: initData.dailyTheme,
        tier: currentTier,
        username: initData.username,
      });
      if (initData.username) {
        void skillTree.refreshFromServer();
        void progression.refreshFromServer();
      } else {
        void progression.refreshFromServer();
      }
    }
    if (roomCodeParam && roomCodeParam.trim().length > 0) {
      coop.openJoinWithCode(roomCodeParam);
    } else if (partyCodeParam && partyCodeParam.trim().length > 0) {
      brawlLobby.openLobby(partyCodeParam);
    }
    void leaderboard.refreshActive();
    void realtime.subscribe(currentDay, currentTier);
  });

  const rolloverTimer = setInterval(checkUtcDayRollover, 15_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      checkUtcDayRollover();
    }
  });

  window.addEventListener('beforeunload', () => {
    clearInterval(rolloverTimer);
    gameRef?.exitBrawlMatch();
    coop.handleBeforeUnload();
    void realtime.dispose();
    wsClient.dispose();
  });
}

bootstrap();
