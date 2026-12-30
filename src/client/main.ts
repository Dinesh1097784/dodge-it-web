import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/ibm-plex-mono/700.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';

import './styles/game.css';
import './styles/app-ui.css';
import './styles/brawl-ui.css';

import { getDailyInfo } from '@shared/constants';
import type { RunSubmitResponse, ThemeKey, Tier } from '@shared/types';
import { bootGame, type GameEngineHandle } from './game/engine.js';
import {
  fetchInit,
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
      document.body.classList.add('brawl-active', 'custom-room-active');
      const resolvedTheme: ThemeKey =
        room.activeTheme ?? (room.config.theme === 'random' ? 'slate' : room.config.theme);
      const localSkills = skillTree.getSkills().equippedSkills;
      const customMode = room.config.mode ?? 'solos';
      gameRef?.startBrawlMatch({
        matchId: room.id,
        mode: customMode,
        botLevel: room.config.botLevel,
        theme: resolvedTheme,
        matchSeed,
        host: room.host,
        players: room.players.map((p, idx) => ({
          username: p.username,
          teamId: typeof p.teamId === 'number' ? p.teamId : idx,
          colorIdx: p.colorIdx,
          equippedSkills:
            p.username.toLowerCase() === username.toLowerCase()
              ? localSkills
              : Array.isArray(p.equippedSkills)
                ? p.equippedSkills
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
      document.body.classList.remove('brawl-active', 'brawl-personal-open', 'custom-room-active');
      gameRef?.exitBrawlMatch();
      if (notice) showToastMessage(notice);
    },
    onExitMatchToLobby: () => {
      activeCustomRoomId = null;
      document.body.classList.remove('brawl-active', 'brawl-personal-open', 'custom-room-active');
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
      if (coop.getActiveRoom()) {
        void coop.syncLocalSkills();
      }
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

  const GUEST_PROG_KEY = 'dodge_it_guest_prog_v1';
  interface GuestProgress {
    runsCompleted: number;
    bestScore: number;
    careerScore: number;
    xp: number;
    coins: number;
    sp: number;
    starterMilestoneLevel: number;
  }
  const loadGuestProgress = (): GuestProgress => {
    try {
      const raw = localStorage.getItem(GUEST_PROG_KEY);
      if (raw) {
        const p = JSON.parse(raw) as Partial<GuestProgress>;
        return {
          runsCompleted: Math.max(0, Math.floor(Number(p.runsCompleted) || 0)),
          bestScore: Math.max(0, Math.floor(Number(p.bestScore) || 0)),
          careerScore: Math.max(0, Math.floor(Number(p.careerScore) || 0)),
          xp: Math.max(0, Math.floor(Number(p.xp) || 0)),
          coins: Math.max(0, Math.floor(Number(p.coins) || 0)),
          sp: Math.max(0, Math.floor(Number(p.sp) || 0)),
          starterMilestoneLevel: Math.max(0, Math.min(3, Math.floor(Number(p.starterMilestoneLevel) || 0))),
        };
      }
    } catch {
      // ignore storage errors
    }
    return { runsCompleted: 0, bestScore: 0, careerScore: 0, xp: 0, coins: 0, sp: 0, starterMilestoneLevel: 0 };
  };
  const saveGuestProgress = (gp: GuestProgress): void => {
    try {
      localStorage.setItem(GUEST_PROG_KEY, JSON.stringify(gp));
    } catch {
      // ignore storage errors
    }
  };
  const clearGuestProgress = (): void => {
    try {
      localStorage.removeItem(GUEST_PROG_KEY);
    } catch {
      // ignore storage errors
    }
  };

  let lastSoloEndInfo: {
    score: number;
    prevBest: number;
    isNewBest: boolean;
    survived: number;
    grazes: number;
    victory: boolean;
    isGuest: boolean;
  } | null = null;

  const renderEndProgressStrip = (opts: {
    score: number;
    prevBest: number;
    xpDelta: number;
    level: number;
    levelProgressPct: number;
    starterRunsCompleted: number;
    starterLabel?: string | null;
    nextObjective: string;
    isGuest: boolean;
    guestSp?: number;
    guestCoins?: number;
  }): void => {
    const el = document.getElementById('end-progress-strip');
    if (!el) return;
    el.classList.remove('is-hidden');
    const pbHtml =
      opts.prevBest <= 0
        ? `<span class="eps-pb">FIRST SCORE: ${opts.score.toLocaleString()}</span>`
        : opts.score > opts.prevBest
          ? `<span class="eps-pb">NEW BEST! +${(opts.score - opts.prevBest).toLocaleString()}</span>`
          : `<span class="eps-pb short">BEST ${opts.prevBest.toLocaleString()} · ${(opts.prevBest - opts.score).toLocaleString()} SHORT</span>`;
    const starterHtml = opts.starterLabel
      ? `<div class="eps-starter">${opts.starterLabel}</div>`
      : opts.starterRunsCompleted < 3
        ? `<div class="eps-starter">STARTER RUNS ${opts.starterRunsCompleted}/3 · Next run awards bonus Coins &amp; SP</div>`
        : '';
    const guestHtml = opts.isGuest
      ? `<div class="eps-guest"><span>Saved locally · ${opts.guestSp ?? 0} SP · ${opts.guestCoins ?? 0} C</span><button type="button" class="eps-guest-btn" id="btn-eps-signin">Sign in to sync</button></div>`
      : '';
    el.innerHTML = `
      <div class="eps-top">
        <span>+${opts.xpDelta} XP · LV ${opts.level} (${Math.round(opts.levelProgressPct)}%)</span>
        ${pbHtml}
      </div>
      <div class="eps-xp-bar"><div class="eps-xp-fill" style="width:${Math.max(4, Math.min(100, Math.round(opts.levelProgressPct)))}%"></div></div>
      ${starterHtml}
      <div class="eps-next">NEXT: ${opts.nextObjective}</div>
      ${guestHtml}
    `;
    el.querySelector<HTMLButtonElement>('#btn-eps-signin')?.addEventListener('click', () => {
      void brawlLobby.openAuth();
    });
  };

  const applyUsernameEverywhere = async (username: string | null) => {
    coop.setUsername(username);
    brawlLobby.setUsername(username);
    const userPill = document.getElementById('daily-user-pill');
    if (userPill) {
      userPill.textContent = username ? username : 'Pick Username';
      userPill.classList.toggle('guest-pill', !username);
    }
    if (username) {
      const gp = loadGuestProgress();
      if (gp.runsCompleted > 0) {
        try {
          const claimRes = await fetch('/api/progression/claim-guest', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              runs: Math.min(3, gp.runsCompleted),
              xp: Math.min(400, gp.xp),
              coins: Math.min(350, gp.coins),
              sp: Math.min(4, gp.sp),
            }),
          });
          if (claimRes.ok) {
            const cj = (await claimRes.json()) as {
              ok?: boolean;
              claimed?: boolean;
              snapshot?: import('@shared/types.js').ProgressionSnapshot;
            };
            if (cj.snapshot) progression.applySnapshot(cj.snapshot);
            if (cj.claimed) {
              showToastMessage('Guest progress synced to your account!');
            }
            clearGuestProgress();
          }
        } catch {
          // keep guest progress locally until next sign-in attempt
        }
      }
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
      document.body.classList.remove('custom-room-active');
      gameRef?.exitBrawlMatch();
    },
    onPlayAgainCustom: () => {
      if (!activeCustomRoomId) return false;
      void coop.returnActiveRoomToLobby();
      return true;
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
    onSoloEndLocal: (info) => {
      lastSoloEndInfo = info;
      const gp = loadGuestProgress();
      if (info.isGuest) {
        const xpGain = Math.max(10, Math.round(info.survived * 2 + info.grazes * 8 + (info.victory ? 80 : 20)));
        let coinGain = (info.victory ? 50 : 20) + info.grazes * 3;
        let spGain = info.victory ? 2 : info.survived >= 25 ? 1 : 0;
        const prevBest = Math.max(gp.bestScore, info.prevBest);
        gp.runsCompleted += 1;
        gp.careerScore += info.score;
        gp.bestScore = Math.max(gp.bestScore, info.score);
        gp.xp += xpGain;
        let starterLabel: string | null = null;
        if (gp.runsCompleted >= 1 && gp.starterMilestoneLevel < 1) {
          gp.starterMilestoneLevel = 1; coinGain += 60; spGain += 1;
          starterLabel = 'STARTER RUN 1/3 UNLOCKED · +60 C · +1 SP';
        } else if (gp.runsCompleted >= 2 && gp.starterMilestoneLevel < 2) {
          gp.starterMilestoneLevel = 2; coinGain += 90; spGain += 1;
          starterLabel = 'STARTER RUN 2/3 UNLOCKED · +90 C · +1 SP';
        } else if (gp.runsCompleted >= 3 && gp.starterMilestoneLevel < 3) {
          gp.starterMilestoneLevel = 3; coinGain += 150; spGain += 2;
          starterLabel = 'STARTER RUN 3/3 COMPLETE · +150 C · +2 SP';
        }
        gp.coins += coinGain;
        gp.sp += spGain;
        saveGuestProgress(gp);
        const lvl = Math.max(1, Math.floor(gp.xp / 200) + 1);
        const pct = ((gp.xp % 200) / 200) * 100;
        const nextObj =
          gp.runsCompleted < 3
            ? `Finish Starter Run ${gp.runsCompleted + 1}/3 for bonus Coins & SP`
            : 'Sign in to claim Daily Bounties & unlock Skills';
        renderEndProgressStrip({
          score: info.score,
          prevBest,
          xpDelta: xpGain,
          level: lvl,
          levelProgressPct: pct,
          starterRunsCompleted: Math.min(3, gp.runsCompleted),
          starterLabel,
          nextObjective: nextObj,
          isGuest: true,
          guestSp: gp.sp,
          guestCoins: gp.coins,
        });
      }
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
          const rw = res.progressionReward;
          const snap = rw.snapshot;
          const nextObj =
            snap.starterRunsCompleted < 3
              ? `Finish Starter Run ${snap.starterRunsCompleted + 1}/3 for bonus Coins & SP`
              : rw.soClose?.label
                ? `${rw.soClose.label} (${rw.soClose.current}/${rw.soClose.target})`
                : 'Complete a Daily Bounty in Vault';
          const starterLabel = rw.starterMilestone
            ? `${rw.starterMilestone.label.toUpperCase()} · +${rw.starterMilestone.coins} C · +${rw.starterMilestone.sp} SP${rw.starterMilestone.crateGranted ? ' · +CRATE' : ''}`
            : null;
          renderEndProgressStrip({
            score: body.score,
            prevBest: lastSoloEndInfo?.prevBest ?? 0,
            xpDelta: rw.xpDelta,
            level: snap.level,
            levelProgressPct: snap.levelProgressPct,
            starterRunsCompleted: snap.starterRunsCompleted,
            starterLabel,
            nextObjective: nextObj,
            isGuest: false,
          });
        }
        if (typeof res.currentDay === 'number' && res.currentDay !== currentDay) {
          await syncRolloverFromServer();
        }
        void leaderboard.refreshAfterSubmit(body.tier);
      }
      return res;
    },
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
      const isCustom = Boolean(activeCustomRoomId);
      const finishPayload = {
        matchId:
          tel?.matchId ||
          (activeCustomRoomId ? `custom_${activeCustomRoomId}_${Date.now()}` : undefined),
        mode: isCustom ? 'custom' : (tel?.mode ?? result.mode),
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
      if (activeCustomRoomId) {
        const room = coop.getActiveRoom();
        if (room && room.host === coop.getUsername()) {
          const results = payload.results.map((r) => ({
            username: r.name,
            survived: r.survivedSec ?? 0,
            grazes: 0,
            ringOuts: r.ko,
            score: r.score,
            rank: (r.placement === 1 ? 'S' : r.placement <= 3 ? 'A' : 'B') as import('@shared/types').RunRank,
            aliveAtEnd: r.stocksLeft > 0,
          }));
          void sendCoopMatchEndToServer(activeCustomRoomId, {
            victory: payload.winnerTeamId !== null,
            bossSlain: false,
            results,
          });
        }
        return;
      }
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
