(function () {
  'use strict';

  const CONFIG = window.SummonSlotConfig;
  const META = window.SummonSlotMeta;
  const ENGINE = window.SummonSlotEngine;

  if (!CONFIG || !META || !ENGINE) {
    throw new Error('SummonSlotConfig, SummonSlotMeta, or SummonSlotEngine is missing.');
  }

  const AUDIO_NOOP = {
    unlock: function () {},
    isMuted: function () { return false; },
    setMuted: function () {},
    toggleMute: function () { return false; },
    isBgmEnabled: function () { return true; },
    setBgmEnabled: function () {},
    toggleBgm: function () { return true; },
    playBgm: function () {},
    stopBgm: function () {},
    setBgmDuck: function () {},
    updateBgm: function () {},
    getCurrentBgmTrack: function () { return null; },
    getVolume: function () { return 0.45; },
    setVolume: function () {},
    playLeverPull: function () {},
    playReelTick: function () {},
    playReelStop: function () {},
    playHold: function () {},
    playReachPulse: function () {},
    playWinNormal: function () {},
    playWinBig: function () {},
    playWinJackpot: function () {},
    playMiss: function () {},
    playDoubleHeartbeat: function () {},
    playDoubleSuccess: function () {},
    playDoubleFail: function () {},
    playFeverChanceAlert: function () {},
    playFeverSuccess: function () {},
    playRouletteTick: function () {},
    playRouletteResult: function () {},
    playFreeSpin: function () {},
    playSummon: function () {},
    playHit: function () {},
    playDeath: function () {},
    playFire: function () {},
    playLightning: function () {},
    playCastleHit: function () {},
    playCoin: function () {},
    playUpgrade: function () {},
    playWaveStart: function () {},
    playBossWarning: function () {},
    playVictory: function () {},
    playDefeat: function () {},
  };
  const AUDIO = window.SummonSlotAudio || AUDIO_NOOP;

  const VFX = CONFIG.vfx || {};
  const FX_SCALES = VFX.scales || {};
  const SHAKE_CFG = VFX.shake || {
    weak: { intensity: 2.0, duration: 0.16 },
    medium: { intensity: 4.5, duration: 0.26 },
    strong: { intensity: 7.5, duration: 0.38 },
  };

  const W = CONFIG.screen.width;
  const H = CONFIG.screen.height;
  const SLOT_W = CONFIG.screen.slotPanelWidth;
  const FONT_FAMILY = '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
  const FEVER_SYMBOL = CONFIG.fever.symbolId;

  // Slot cabinet & reel window layout (narrowed to leave room for right-edge lever + chase bulbs)
  const REEL_FRAME_X = 6;
  const REEL_FRAME_Y = 29;
  const REEL_FRAME_W = 124;
  const REEL_FRAME_H = 129;
  const REEL_WIN_X = 11;
  const REEL_WIN_Y = 34;
  const REEL_WIN_W = 114;
  const REEL_WIN_H = 119;
  const REEL_CENTER_X = REEL_WIN_X + REEL_WIN_W / 2; // 68
  const REEL_CENTER_Y = REEL_WIN_Y + Math.floor(REEL_WIN_H / 2); // 93
  const COL_W = 36;
  const COL_STEP = 38;
  const COL_X0 = 12;
  const ROW_H = 39;
  const ROW_Y0 = 35;

  const REEL_BULBS = (function () {
    const pts = [];
    const xL = REEL_FRAME_X + 2.5;
    const xR = REEL_FRAME_X + REEL_FRAME_W - 2.5;
    const yT = REEL_FRAME_Y + 2.5;
    const yB = REEL_FRAME_Y + REEL_FRAME_H - 2.5;
    const topCount = 11;
    const sideCount = 10;
    for (let i = 0; i < topCount; i++) {
      pts.push({ x: xL + ((xR - xL) * i) / (topCount - 1), y: yT });
    }
    for (let i = 1; i <= sideCount; i++) {
      pts.push({ x: xR, y: yT + ((yB - yT) * i) / (sideCount + 1) });
    }
    for (let i = 0; i < topCount; i++) {
      pts.push({ x: xR - ((xR - xL) * i) / (topCount - 1), y: yB });
    }
    for (let i = 1; i <= sideCount; i++) {
      pts.push({ x: xL, y: yB - ((yB - yT) * i) / (sideCount + 1) });
    }
    return pts;
  })();

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const BATTLE_TOP = 26;
  const BATTLE_BOTTOM = 220;
  const BATTLE_H = BATTLE_BOTTOM - BATTLE_TOP;
  const CHARM_BAR_TOP = BATTLE_BOTTOM;
  const CHARM_BAR_H = 28;
  const FOOTER_TOP = CHARM_BAR_TOP + CHARM_BAR_H; // 248
  const BG_CFG = CONFIG.assets && CONFIG.assets.bg && CONFIG.assets.bg.nightRoad;
  const ROAD_TOP_Y = BATTLE_TOP + BATTLE_H * (BG_CFG ? BG_CFG.roadTopRatio : 0.78);
  const ROAD_BOTTOM_Y = BATTLE_TOP + BATTLE_H * (BG_CFG ? BG_CFG.roadBottomRatio : 0.87);
  const ROAD_CENTER_Y = (ROAD_TOP_Y + ROAD_BOTTOM_Y) / 2;
  const ROAD_HALF_Y = Math.max(4, (ROAD_BOTTOM_Y - ROAD_TOP_Y) / 2 - 1);

  const assets = {
    bg: Object.create(null),
    ui: Object.create(null),
    units: Object.create(null),
    unitsAnim: Object.create(null),
    icons: Object.create(null),
    fx: Object.create(null),
  };

  function isImageReady(img) {
    return Boolean(img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0);
  }

  // On a web server, browsers keep old pictures for a while. Adding the picture revision to the
  // address makes a changed picture load fresh together with the code that expects it.
  function withAssetRev(src) {
    const rev = CONFIG.assetsRev;
    if (!rev || typeof location === 'undefined' || !/^https?:$/.test(String(location.protocol))) return src;
    return src + (src.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(rev);
  }

  function loadImageAsset(src) {
    if (typeof Image === 'undefined') return null;
    const img = new Image();
    img.src = withAssetRev(src);
    return img;
  }

  function preloadAssets() {
    if (!CONFIG.assets || typeof Image === 'undefined') return;
    const groups = ['bg', 'ui', 'units', 'unitsAnim', 'icons', 'fx'];
    for (let g = 0; g < groups.length; g++) {
      const groupName = groups[g];
      const map = CONFIG.assets[groupName];
      if (!map) continue;
      const keys = Object.keys(map);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        assets[groupName][key] = loadImageAsset(map[key].src);
      }
    }
  }

  const tintedCache = Object.create(null);

  function getTintedImage(img, tint, tintAlpha) {
    if (!tint || !isImageReady(img)) return img;
    const alpha = typeof tintAlpha === 'number' ? tintAlpha : 0.42;
    const key = (img.src || '') + '|' + tint + '|' + alpha;
    if (tintedCache[key]) return tintedCache[key];
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return img;
    }
    try {
      const off = document.createElement('canvas');
      off.width = img.naturalWidth;
      off.height = img.naturalHeight;
      const octx = off.getContext('2d');
      if (!octx) return img;
      octx.drawImage(img, 0, 0);
      octx.globalCompositeOperation = 'source-atop';
      octx.globalAlpha = alpha;
      octx.fillStyle = tint;
      octx.fillRect(0, 0, off.width, off.height);
      octx.globalAlpha = 1;
      octx.globalCompositeOperation = 'source-over';
      off.naturalWidth = img.naturalWidth;
      off.naturalHeight = img.naturalHeight;
      off.complete = true;
      off.src = img.src;
      tintedCache[key] = off;
      return off;
    } catch (_err) {
      return img;
    }
  }

  function isBossEnemyType(unitType) {
    return Boolean(CONFIG.enemies && CONFIG.enemies[unitType] && CONFIG.enemies[unitType].isBoss);
  }

  function getUnitSprite(unitType) {
    const cfg = CONFIG.assets && CONFIG.assets.units && CONFIG.assets.units[unitType];
    if (!cfg) return null;
    const rawImg = assets.units[unitType];
    if (!isImageReady(rawImg)) return null;
    const img = cfg.tint ? getTintedImage(rawImg, cfg.tint, cfg.tintAlpha) : rawImg;
    return {
      img: img,
      height: cfg.height,
      flipX: Boolean(cfg.flipX),
    };
  }

  function getUnitAnim(unitType) {
    const unitCfg = CONFIG.assets && CONFIG.assets.units && CONFIG.assets.units[unitType];
    const animCfg = CONFIG.assets && CONFIG.assets.unitsAnim && CONFIG.assets.unitsAnim[unitType];
    if (!unitCfg || !animCfg) return null;
    const rawImg = assets.unitsAnim[unitType];
    if (!isImageReady(rawImg)) return null;
    const img = animCfg.tint ? getTintedImage(rawImg, animCfg.tint, animCfg.tintAlpha) : rawImg;
    return {
      img: img,
      height: unitCfg.height,
      flipX: Boolean(unitCfg.flipX),
      frameW: animCfg.frameW,
      frameH: animCfg.frameH,
      anchorX: animCfg.anchorX,
      anchorY: animCfg.anchorY,
      bodyH: animCfg.bodyH,
    };
  }

  function getSymbolImage(symId) {
    const unitImg = assets.units[symId];
    if (isImageReady(unitImg)) {
      const uCfg = CONFIG.assets && CONFIG.assets.units && CONFIG.assets.units[symId];
      return uCfg && uCfg.tint ? getTintedImage(unitImg, uCfg.tint, uCfg.tintAlpha) : unitImg;
    }
    const iconImg = assets.icons[symId];
    if (isImageReady(iconImg)) {
      const iCfg = CONFIG.assets && CONFIG.assets.icons && CONFIG.assets.icons[symId];
      return iCfg && iCfg.tint ? getTintedImage(iconImg, iCfg.tint, iCfg.tintAlpha) : iconImg;
    }
    return null;
  }

  function getUnitVisualHeight(unitType) {
    const cfg = CONFIG.assets && CONFIG.assets.units && CONFIG.assets.units[unitType];
    if (cfg && cfg.height) return cfg.height;
    if (CONFIG.enemies && CONFIG.enemies[unitType] && CONFIG.enemies[unitType].size) {
      return CONFIG.enemies[unitType].size;
    }
    return 14;
  }

  preloadAssets();

  function loadSave() {
    try {
      if (window.localStorage) {
        const raw = window.localStorage.getItem(CONFIG.meta.saveKey);
        if (raw) {
          return META.parseSaveJson(raw);
        }
      }
    } catch (_err) {
      // Storage unavailable (private mode or headless test)
    }
    return META.createDefaultSave();
  }

  function persistSave(nextSave) {
    ui.save = META.sanitizeSave(nextSave);
    try {
      if (window.localStorage) {
        window.localStorage.setItem(CONFIG.meta.saveKey, META.serializeSave(ui.save));
      }
    } catch (_err) {
      // Graceful fallback when storage cannot be written
    }
  }

  function getHighestUnlockedStage(save) {
    let highest = 1;
    for (let i = 0; i < CONFIG.stages.length; i++) {
      const id = CONFIG.stages[i].id;
      if (META.isStageUnlocked(save, id)) {
        highest = id;
      }
    }
    return highest;
  }

  function getThemeStageForGame(game, waveOverride) {
    if (!game) return 1;
    if (game.mode === 'endless') {
      const w = typeof waveOverride === 'number' ? waveOverride : game.wave || 1;
      return ENGINE.getEndlessStageTheme(w);
    }
    return game.stage || 1;
  }

  function getSkyPhaseForWave(wave, mode) {
    return ENGINE.getSkyPhaseForWave(wave || 1, mode || 'stage');
  }

  function cloneSkyColor(c) {
    if (!c) return { r: 12, g: 18, b: 48, a: 0.2 };
    return { r: c.r, g: c.g, b: c.b, a: c.a };
  }

  function initSkyForStage(stageId, wave, mode) {
    const themeStage = mode === 'endless' ? ENGINE.getEndlessStageTheme(wave || 1) : stageId;
    const stCfg = META.getStageConfig(themeStage) || CONFIG.stages[0];
    const phase = getSkyPhaseForWave(wave || 1, mode);
    const col = stCfg && stCfg.skyTints && stCfg.skyTints[phase];
    const base = cloneSkyColor(col);
    const dur = CONFIG.skyTransitionDuration || 3.0;
    ui.effects.sky = {
      themeStage: themeStage,
      phase: phase,
      fromColor: cloneSkyColor(base),
      toColor: cloneSkyColor(base),
      current: cloneSkyColor(base),
      elapsed: dur,
      duration: dur,
    };
    ui.effects.currentBgId = (stCfg && stCfg.bgId) || 'nightRoad';
    ui.effects.bgTransition = null;
  }

  function transitionSkyForWave(stageId, wave, mode) {
    const themeStage = mode === 'endless' ? ENGINE.getEndlessStageTheme(wave || 1) : stageId;
    const stCfg = META.getStageConfig(themeStage) || CONFIG.stages[0];
    const nextBgId = (stCfg && stCfg.bgId) || 'nightRoad';
    if (ui.effects.currentBgId && ui.effects.currentBgId !== nextBgId) {
      ui.effects.bgTransition = {
        fromBgId: ui.effects.currentBgId,
        toBgId: nextBgId,
        elapsed: 0,
        duration: CONFIG.skyTransitionDuration || 3.0,
      };
      ui.effects.currentBgId = nextBgId;
    } else if (!ui.effects.currentBgId) {
      ui.effects.currentBgId = nextBgId;
    }

    const sky = ui.effects.sky;
    if (!sky) {
      initSkyForStage(stageId, wave, mode);
      return;
    }
    const nextPhase = getSkyPhaseForWave(wave || 1, mode);
    if (nextPhase === sky.phase && themeStage === sky.themeStage) return;
    const targetCol = stCfg && stCfg.skyTints && stCfg.skyTints[nextPhase];
    sky.themeStage = themeStage;
    sky.phase = nextPhase;
    sky.fromColor = cloneSkyColor(sky.current);
    sky.toColor = cloneSkyColor(targetCol);
    sky.elapsed = 0;
    sky.duration = CONFIG.skyTransitionDuration || 3.0;
  }

  function createReelCols() {
    const cols = [];
    for (let c = 0; c < 3; c++) {
      cols.push({
        scroll: 0,
        speed: 0,
        lastTickRow: 0,
        bounceTimer: 0,
        bounceDuration: VFX.reelBounceDuration || 0.12,
        strip: [],
        reachLastStep: -1,
        chanceLastStep: -1,
      });
    }
    return cols;
  }

  const initialSave = loadSave();
  const initialStage = getHighestUnlockedStage(initialSave);
  const initialLoadout = META.getStageLoadout(initialSave, initialStage);

  const ui = {
    screen: 'title', // 'title' | 'stageSelect' | 'training' | 'loadout' | 'help' | 'battle' | 'ending' | 'result'
    save: initialSave,
    selectedStage: initialStage,
    trainingReturnScreen: 'stageSelect',
    helpReturnScreen: 'stageSelect',
    helpPage: 0,
    resetConfirmTimer: 0,
    exitConfirmTimer: 0,
    siteExitConfirmTimer: 0,
    lastResult: null,
    endSequence: null, // { phase: 'victory' | 'defeat', elapsed, duration, secondBurstDone, playEndingAfter }
    ending: null, // { elapsed, duration, returnTo, fxTimer, parade }
    pendingStageUnlockId: null,
    pendingEndlessUnlock: false,
    activeTutorial: null, // { id, lines, spotlight, box }
    tutorialFlags: { missMachineId: null, storedCharmId: null },
    showResultTrainingTip: false,
    loadout: {
      low: initialLoadout.low.slice(),
      high: initialLoadout.high.slice(),
    },
    activeMachine: 'low',
    game: null,
    clock: 0,
    hitAreas: [],
    hoverId: null,
    effects: {
      floats: [],
      projectiles: [],
      fxList: [],
      hitFxCooldown: Object.create(null),
      prevAllies: Object.create(null),
      dyingUnits: [],
      slotParticles: [],
      burstParticles: [],
      slotParticleAcc: 0,
      reels: { low: createReelCols(), high: createReelCols() },
      leverAnim: {
        low: { active: false, elapsed: 0 },
        high: { active: false, elapsed: 0 },
      },
      winLineTimer: { low: 0, high: 0 },
      battleShake: { timer: 0, maxTimer: 0.2, intensity: 0 },
      displayCoins: CONFIG.economy.startingCoins,
      coinFlashTimer: 0,
      coinFlashDir: 0,
      feverFireworkTimer: VFX.feverFireworkInterval || 2.0,
      lastFeverPhase: null,
      feverJustEnded: false,
      feverAlertTimer: 0,
      lastRouletteIdx: -1,
      lightningTimer: 0,
      castleFlash: 0,
      jackpotBanner: 0,
      screenFlash: null, // { color, timer, maxTimer }
      winFlash: 0,
      slotFlash: null, // { color, timer, maxTimer }
      slotShake: 0,
      feverGaugeFlash: 0,
      colStopFlash: { low: [0, 0, 0], high: [0, 0, 0] },
      reelBanner: { low: null, high: null }, // { kind, text, sub, timer, maxTimer, elapsed }
      doubleAnim: { low: null, high: null }, // { phase, timer, suspenseDuration, resultDuration, success, targetMultiplier }
      hitUnits: Object.create(null),
      attackUnits: Object.create(null),
      unitPrevX: Object.create(null),
      unitMoving: Object.create(null),
      unitTypeById: Object.create(null),
      battleClock: 0,
      waveBanner: null, // { text, elapsed, duration }
      bossWarning: null, // { bossName, elapsed, duration, flashes }
      bossRageBanner: null, // { text, elapsed, duration }
      freezeMaxDuration: 0,
      resultElapsed: 0,
      unlockSoundCount: 0,
      unlockBurstCount: 0,
      trainingBuyAnim: Object.create(null),
      stageUnlockAnim: null, // { stageId, elapsed, duration }
      monkHealFxCooldown: Object.create(null),
      toast: null, // { text, color, timer }
      sky: null,
      currentBgId: null,
      bgTransition: null,
      charmFlash: Object.create(null),
    },
  };

  function makeSeed() {
    const raw = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    return raw === 0 ? 1 : raw;
  }

  function resetEffects() {
    ui.effects.floats = [];
    ui.effects.projectiles = [];
    ui.effects.fxList = [];
    ui.effects.hitFxCooldown = Object.create(null);
    ui.effects.prevAllies = Object.create(null);
    ui.effects.dyingUnits = [];
    ui.effects.slotParticles = [];
    ui.effects.burstParticles = [];
    ui.effects.slotParticleAcc = 0;
    ui.effects.reels = { low: createReelCols(), high: createReelCols() };
    ui.effects.leverAnim = {
      low: { active: false, elapsed: 0 },
      high: { active: false, elapsed: 0 },
    };
    ui.effects.winLineTimer = { low: 0, high: 0 };
    ui.effects.battleShake = { timer: 0, maxTimer: 0.2, intensity: 0 };
    ui.effects.displayCoins = CONFIG.economy.startingCoins;
    ui.effects.coinFlashTimer = 0;
    ui.effects.coinFlashDir = 0;
    ui.effects.feverFireworkTimer = VFX.feverFireworkInterval || 2.0;
    ui.effects.lastFeverPhase = null;
    ui.effects.feverJustEnded = false;
    ui.effects.feverAlertTimer = 0;
    ui.effects.lastRouletteIdx = -1;
    ui.effects.lightningTimer = 0;
    ui.effects.castleFlash = 0;
    ui.effects.jackpotBanner = 0;
    ui.effects.screenFlash = null;
    ui.effects.winFlash = 0;
    ui.effects.slotFlash = null;
    ui.effects.slotShake = 0;
    ui.effects.feverGaugeFlash = 0;
    ui.effects.colStopFlash = { low: [0, 0, 0], high: [0, 0, 0] };
    ui.effects.reelBanner = { low: null, high: null };
    ui.effects.doubleAnim = { low: null, high: null };
    ui.effects.hitUnits = Object.create(null);
    ui.effects.attackUnits = Object.create(null);
    ui.effects.unitPrevX = Object.create(null);
    ui.effects.unitMoving = Object.create(null);
    ui.effects.unitTypeById = Object.create(null);
    ui.effects.battleClock = 0;
    ui.effects.waveBanner = null;
    ui.effects.bossWarning = null;
    ui.effects.bossRageBanner = null;
    ui.effects.freezeMaxDuration = 0;
    ui.effects.resultElapsed = 0;
    ui.effects.unlockSoundCount = 0;
    ui.effects.unlockBurstCount = 0;
    ui.effects.trainingBuyAnim = Object.create(null);
    ui.effects.stageUnlockAnim = null;
    ui.effects.monkHealFxCooldown = Object.create(null);
    ui.effects.toast = null;
    ui.effects.sky = null;
    ui.effects.currentBgId = null;
    ui.effects.bgTransition = null;
    ui.effects.charmFlash = Object.create(null);
    ui.exitConfirmTimer = 0;
    ui.endSequence = null;
    ui.activeTutorial = null;
    ui.tutorialFlags = { missMachineId: null, storedCharmId: null };
  }

  function isCharmInLoadout(game, symbolId) {
    if (!game || !game.loadout) return false;
    return (
      game.loadout.low.indexOf(symbolId) >= 0 || game.loadout.high.indexOf(symbolId) >= 0
    );
  }

  function getCharmSlotRect(slotIndex) {
    const slotW = 76;
    const gap = 5;
    const startX = SLOT_W + 6;
    return {
      x: startX + slotIndex * (slotW + gap),
      y: CHARM_BAR_TOP + 3,
      w: slotW,
      h: 22,
    };
  }

  function triggerUseCharm(game, symbolId) {
    if (!game || game.phase !== 'playing' || game.feverChance) return;
    if (!isCharmInLoadout(game, symbolId)) return;
    const res = ENGINE.useCharm(game, symbolId);
    if (!res.ok) {
      if (res.reason === 'no_enemies') {
        showToast('전장에 적이 없습니다.', '#fbbf24');
      } else if (res.reason === 'no_charms') {
        const sym = CONFIG.symbols[symbolId];
        showToast((sym ? sym.name : '부적') + '가 없습니다.', '#9ca3af');
      }
      return;
    }
    consumeEngineEvents();
  }

  function showToast(text, color) {
    ui.effects.toast = {
      text: text,
      color: color || '#f3e7c9',
      timer: 2.0,
    };
  }

  // ===== FIRST-RUN TUTORIAL (DESIGN.md 13절) =====
  const TUTORIAL_COPY = {
    1: ['부적함을 당겨 병사를 불러 성을 지키세요.', '엽전이 듭니다.'],
    2: ['받으면 바로 나옵니다. 두 배 도전은 절반 확률로', '두 배, 실패하면 사라집니다.'],
    3: ['칸을 누르면 고정됩니다. 같은 그림 두 개를 고정하고', '다시 당겨 보세요. 고정한 만큼 값이 오릅니다.'],
    4: ['부적은 모아 두었다가 원할 때 누르면 터집니다.'],
    5: ['피버 그림 셋이 한 줄에 서면 무료 회전이 터집니다.'],
    6: ['상급 부적함을 열면 강한 장수와 주술이 나옵니다.'],
  };

  function hasSeenTutorialStep(stepId) {
    return Boolean(
      ui.save &&
        Array.isArray(ui.save.tutorialSeen) &&
        ui.save.tutorialSeen.indexOf(stepId) >= 0
    );
  }

  function findStoredCharmSlotRect(preferredId) {
    const slots = (CONFIG.charms && CONFIG.charms.slots) || [];
    if (preferredId) {
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].symbolId === preferredId) {
          const r = getCharmSlotRect(i);
          return { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 };
        }
      }
    }
    if (ui.game && ui.game.charms) {
      for (let i = 0; i < slots.length; i++) {
        if ((ui.game.charms[slots[i].symbolId] || 0) > 0) {
          const r = getCharmSlotRect(i);
          return { x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 };
        }
      }
    }
    return { x: SLOT_W + 2, y: CHARM_BAR_TOP, w: CONFIG.screen.battleWidth - 4, h: CHARM_BAR_H };
  }

  function buildTutorialState(stepId, extra) {
    const lines = TUTORIAL_COPY[stepId] || [];
    if (stepId === 1) {
      return {
        id: 1,
        lines: lines,
        spotlight: { x: 6, y: 209, w: 137, h: 42 },
        box: { x: 162, y: 152, w: 296, h: 74 },
      };
    }
    if (stepId === 2) {
      return {
        id: 2,
        lines: lines,
        spotlight: { x: 6, y: 215, w: 137, h: 31 },
        box: { x: 162, y: 150, w: 296, h: 74 },
      };
    }
    if (stepId === 3) {
      return {
        id: 3,
        lines: lines,
        spotlight: { x: REEL_WIN_X - 2, y: REEL_WIN_Y - 2, w: REEL_WIN_W + 4, h: REEL_WIN_H + 4 },
        box: { x: 158, y: 58, w: 304, h: 74 },
      };
    }
    if (stepId === 4) {
      return {
        id: 4,
        lines: lines,
        spotlight: findStoredCharmSlotRect(extra && extra.charmId),
        box: { x: 162, y: 126, w: 296, h: 70 },
      };
    }
    if (stepId === 5) {
      const idx = extra && typeof extra.cellIndex === 'number' ? extra.cellIndex : 0;
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      return {
        id: 5,
        lines: lines,
        spotlight: {
          x: COL_X0 + col * COL_STEP - 1,
          y: ROW_Y0 + row * ROW_H - 1,
          w: COL_W + 2,
          h: ROW_H + 1,
        },
        box: { x: 162, y: 58, w: 296, h: 70 },
      };
    }
    return {
      id: 6,
      lines: lines,
      spotlight: { x: 74, y: 2, w: 72, h: 26 },
      box: { x: 162, y: 34, w: 296, h: 70 },
    };
  }

  function setScreen(nextScreen) {
    if (ui.screen !== nextScreen) {
      ui.effects.toast = null;
      ui.siteExitConfirmTimer = 0;
      ui.resetConfirmTimer = 0;
    }
    ui.screen = nextScreen;
  }

  function hasAnySaveProgress(save) {
    if (!save) return false;
    if ((save.merit || 0) > 0) return true;
    if (Array.isArray(save.clearedStages) && save.clearedStages.length > 0) return true;
    if ((save.totalRuns || 0) > 0) return true;
    if ((save.totalKills || 0) > 0) return true;
    if ((save.totalMeritEarned || 0) > 0) return true;
    if ((save.endlessBestWave || 0) > 0) return true;
    if (META.getTotalTrainingLevels(save) > 0) return true;
    return false;
  }

  function hasBlockingScreenFx() {
    const list = ui.effects.fxList;
    for (let i = 0; i < list.length; i++) {
      if (list[i].name === 'impact-frame') {
        return true;
      }
    }
    return false;
  }

  function evaluateTutorials() {
    if (ui.activeTutorial) return;
    if (ui.screen !== 'battle' || !ui.game) return;
    if (ui.game.mode === 'endless' || ui.game.stage !== 1 || ui.game.phase !== 'playing') return;
    if (ui.endSequence || ui.game.feverChance || ui.effects.feverJustEnded || hasBlockingScreenFx()) return;
    if (META.isTutorialDone(ui.save)) return;

    const game = ui.game;
    const mIds = ['low', 'high'];

    // 1. 전투 시작 직후: 당기기 버튼
    if (!hasSeenTutorialStep(1)) {
      ui.activeMachine = 'low';
      ui.activeTutorial = buildTutorialState(1);
      return;
    }

    // 2. 처음 당첨됐을 때: 받기·두 배 도전 버튼 (당첨 연출 끝나고 버튼이 활성화된 시점)
    if (!hasSeenTutorialStep(2)) {
      for (let i = 0; i < mIds.length; i++) {
        const m = game.machines[mIds[i]];
        if (m && m.pendingReward && m.pendingReward.revealTimer <= 1e-6) {
          ui.activeMachine = m.id;
          ui.activeTutorial = buildTutorialState(2);
          return;
        }
      }
    }

    // 3. 처음 꽝이 난 뒤 릴이 멈췄을 때: 릴 칸
    if (!hasSeenTutorialStep(3) && ui.tutorialFlags.missMachineId) {
      const missM = game.machines[ui.tutorialFlags.missMachineId];
      if (missM && !missM.spinning) {
        ui.activeMachine = missM.id;
        ui.activeTutorial = buildTutorialState(3);
        return;
      }
    }

    // 4. 처음 부적이 보관됐을 때: 보관 칸
    if (!hasSeenTutorialStep(4)) {
      let charmId = ui.tutorialFlags.storedCharmId;
      if (!charmId && game.charms) {
        const keys = Object.keys(game.charms);
        for (let i = 0; i < keys.length; i++) {
          if (game.charms[keys[i]] > 0) {
            charmId = keys[i];
            break;
          }
        }
      }
      if (charmId) {
        ui.activeTutorial = buildTutorialState(4, { charmId: charmId });
        return;
      }
    }

    // 5. 처음 피버 그림이 릴에 멈췄을 때: 그 칸
    if (!hasSeenTutorialStep(5)) {
      for (let i = 0; i < mIds.length; i++) {
        const m = game.machines[mIds[i]];
        if (m && !m.spinning && m.hasSpun && Array.isArray(m.grid)) {
          const cellIdx = m.grid.indexOf(FEVER_SYMBOL);
          if (cellIdx >= 0) {
            ui.activeMachine = m.id;
            ui.activeTutorial = buildTutorialState(5, { cellIndex: cellIdx });
            return;
          }
        }
      }
    }

    // 6. 상급 부적함을 열 수 있게 됐을 때(잠겨 있고 엽전이 여는 값 이상): 상급 탭
    if (!hasSeenTutorialStep(6)) {
      const highM = game.machines.high;
      if (highM && !highM.unlocked && game.coins >= highM.unlockCost) {
        ui.activeTutorial = buildTutorialState(6);
        return;
      }
    }
  }

  function dismissActiveTutorial() {
    if (!ui.activeTutorial) return;
    const stepId = ui.activeTutorial.id;
    ui.activeTutorial = null;
    persistSave(META.markTutorialStepSeen(ui.save, stepId));
    evaluateTutorials();
  }

  function skipAllTutorials() {
    ui.activeTutorial = null;
    persistSave(META.markTutorialDone(ui.save));
    showToast('첫 판 안내를 껐습니다.', '#cbd5e1');
  }

  function syncBgmState() {
    const bgmCfg = CONFIG.bgm || {};
    const duckRatio = typeof bgmCfg.feverChanceDuck === 'number' ? bgmCfg.feverChanceDuck : 0.5;
    if (
      ui.screen === 'title' ||
      ui.screen === 'stageSelect' ||
      ui.screen === 'training' ||
      ui.screen === 'loadout' ||
      ui.screen === 'help'
    ) {
      AUDIO.setBgmDuck(1);
      AUDIO.playBgm('menu');
      return;
    }
    if (ui.screen === 'ending') {
      AUDIO.setBgmDuck(1);
      AUDIO.playBgm('victory');
      return;
    }
    if (ui.screen === 'battle' && ui.game) {
      if (ui.endSequence) {
        AUDIO.setBgmDuck(1);
        return;
      }
      AUDIO.setBgmDuck(ui.game.feverChance ? duckRatio : 1);
      if (ui.game.phase !== 'playing') {
        return;
      }
      let livingBoss = null;
      for (let i = 0; i < ui.game.enemies.length; i++) {
        const e = ui.game.enemies[i];
        if (e.isBoss && e.hp > 0) {
          if (!livingBoss || e.type === 'demonKing') {
            livingBoss = e;
          }
        }
      }
      let trackId;
      if (livingBoss) {
        trackId = livingBoss.type === 'demonKing' ? 'demonking' : 'boss';
      } else {
        const musicStage = getThemeStageForGame(ui.game);
        trackId = 'stage' + musicStage;
      }
      AUDIO.playBgm(trackId);
      return;
    }
    if (ui.screen === 'result') {
      AUDIO.setBgmDuck(1);
    }
  }

  function buildEndingParade(save) {
    const unlocked = META.getUnlockedSymbols(save ? save.clearedStages : []).all;
    const heroes = [];
    for (let i = 0; i < unlocked.length; i++) {
      const sym = CONFIG.symbols[unlocked[i]];
      if (sym && sym.kind === 'summon') {
        heroes.push(sym.id);
      }
    }
    if (heroes.length === 0) {
      heroes.push('spearman', 'archer', 'shield');
    }
    const parade = [];
    for (let i = 0; i < heroes.length; i++) {
      parade.push({
        type: heroes[i],
        id: 100 + i,
        x: -24 - i * 44,
        speed: 30,
      });
    }
    return parade;
  }

  function openEnding(returnTo) {
    const endCfg = CONFIG.ending || {};
    ui.ending = {
      elapsed: 0,
      duration: endCfg.duration || 25,
      returnTo: returnTo || 'stageSelect',
      fxTimer: 1.1,
      parade: buildEndingParade(ui.save),
    };
    if (!ui.save.endingSeen) {
      persistSave(META.markEndingSeen(ui.save));
    }
    ui.effects.fxList = [];
    spawnFx('firework-burst', 96, 56, {
      scale: FX_SCALES.fireworkBurst || 0.72,
      delay: 0.1,
      layer: 'screen',
    });
    spawnFx('confetti', 180, 74, {
      scale: FX_SCALES.victoryConfetti || 0.56,
      delay: 0.25,
      layer: 'screen',
    });
    spawnFx('firework-rocket', 360, 196, {
      scale: FX_SCALES.fireworkRocket || 0.62,
      delay: 0.4,
      layer: 'screen',
    });
    spawnFx('firework-burst', 310, 50, {
      scale: FX_SCALES.fireworkBurst || 0.72,
      delay: 0.65,
      layer: 'screen',
    });
    setScreen('ending');
    AUDIO.setBgmDuck(1);
    AUDIO.playBgm('victory');
    syncBgmState();
  }

  function finishEnding() {
    if (!ui.ending) return;
    const returnTo = ui.ending.returnTo;
    ui.ending = null;
    ui.effects.fxList = [];
    if (returnTo === 'result' && ui.game) {
      ui.effects.resultElapsed = 0;
      ui.effects.unlockSoundCount = 0;
      ui.effects.unlockBurstCount = 0;
      if (!ui.save.resultTrainingTipSeen) {
        ui.showResultTrainingTip = true;
        persistSave(META.markResultTrainingTipSeen(ui.save));
      } else {
        ui.showResultTrainingTip = false;
      }
      setScreen('result');
    } else {
      openStageSelect();
    }
  }

  function openStageSelect() {
    const pendingUnlock = ui.pendingStageUnlockId;
    const pendingEndless = ui.pendingEndlessUnlock;
    setScreen('stageSelect');
    ui.game = null;
    ui.lastResult = null;
    ui.ending = null;
    ui.showResultTrainingTip = false;
    ui.resetConfirmTimer = 0;
    ui.exitConfirmTimer = 0;
    resetEffects();
    if (pendingEndless && META.isEndlessUnlocked(ui.save)) {
      ui.pendingEndlessUnlock = false;
      ui.pendingStageUnlockId = null;
      ui.selectedStage = 'endless';
      ui.effects.stageUnlockAnim = {
        stageId: 'endless',
        elapsed: 0,
        duration: VFX.stageUnlockAnimDuration || 0.65,
      };
      AUDIO.playUpgrade();
      showToast((CONFIG.ending && CONFIG.ending.unlockToast) || '끝없는 밤이 열렸습니다', '#fde047');
    } else if (pendingUnlock && META.isStageUnlocked(ui.save, pendingUnlock)) {
      ui.pendingStageUnlockId = null;
      ui.selectedStage = pendingUnlock;
      ui.effects.stageUnlockAnim = {
        stageId: pendingUnlock,
        elapsed: 0,
        duration: VFX.stageUnlockAnimDuration || 0.65,
      };
      AUDIO.playUpgrade();
    } else if (!META.isStageUnlocked(ui.save, ui.selectedStage)) {
      ui.selectedStage = getHighestUnlockedStage(ui.save);
    }
    syncBgmState();
  }

  function openTitle() {
    setScreen('title');
    ui.game = null;
    ui.lastResult = null;
    ui.ending = null;
    ui.showResultTrainingTip = false;
    ui.resetConfirmTimer = 0;
    ui.exitConfirmTimer = 0;
    ui.siteExitConfirmTimer = 0;
    resetEffects();
    syncBgmState();
  }

  function triggerExitToSiteList() {
    const confirmDur =
      CONFIG.title && typeof CONFIG.title.exitConfirmSeconds === 'number'
        ? CONFIG.title.exitConfirmSeconds
        : 2.5;
    if (ui.siteExitConfirmTimer > 0) {
      ui.siteExitConfirmTimer = 0;
      const targetUrl = CONFIG.siteListUrl;
      if (targetUrl) {
        try {
          if (typeof window !== 'undefined' && window.location) {
            window.location.href = targetUrl;
          }
        } catch (_err) {
          // Ignore navigation errors in headless/test environments
        }
      }
    } else {
      ui.siteExitConfirmTimer = confirmDur;
    }
  }

  function openTraining(returnScreen) {
    ui.trainingReturnScreen = returnScreen || 'stageSelect';
    ui.showResultTrainingTip = false;
    ui.resetConfirmTimer = 0;
    setScreen('training');
    syncBgmState();
  }

  function openHelp(pageIndex, returnScreen) {
    ui.helpPage = Math.max(0, Math.min(3, Number(pageIndex) || 0));
    ui.helpReturnScreen =
      returnScreen || (ui.screen === 'title' ? 'title' : 'stageSelect');
    ui.resetConfirmTimer = 0;
    setScreen('help');
    syncBgmState();
  }

  function closeHelp() {
    if (ui.helpReturnScreen === 'title') {
      openTitle();
    } else {
      openStageSelect();
    }
  }

  function openLoadout(stageId) {
    const targetStage = stageId || ui.selectedStage || 1;
    if (!META.isStageUnlocked(ui.save, targetStage)) {
      const reqStage = targetStage === 'endless' ? 5 : Number(targetStage) - 1;
      showToast(reqStage + '스테이지를 먼저 클리어해 주세요.', '#f87171');
      return;
    }
    ui.selectedStage = targetStage;
    const savedLoadout = META.getStageLoadout(ui.save, targetStage);
    ui.loadout = {
      low: savedLoadout.low.slice(),
      high: savedLoadout.high.slice(),
    };
    ui.resetConfirmTimer = 0;
    ui.game = null;
    ui.lastResult = null;
    ui.ending = null;
    ui.showResultTrainingTip = false;
    resetEffects();
    setScreen('loadout');
    syncBgmState();
  }

  function startBattle() {
    if (
      ui.loadout.low.length !== CONFIG.slot.loadoutSize ||
      ui.loadout.high.length !== CONFIG.slot.loadoutSize
    ) {
      showToast('하급·상급 각각 4종을 골라 주세요.', '#f87171');
      return;
    }
    const isEndless = ui.selectedStage === 'endless';
    persistSave(META.setStageLoadout(ui.save, ui.selectedStage, ui.loadout));
    ui.pendingStageUnlockId = null;
    ui.pendingEndlessUnlock = false;
    ui.showResultTrainingTip = false;
    ui.ending = null;
    resetEffects();
    ui.lastResult = null;
    ui.activeMachine = 'low';
    ui.game = ENGINE.createGame(
      isEndless
        ? {
            mode: 'endless',
            seed: makeSeed(),
            training: ui.save.training,
            loadout: {
              low: ui.loadout.low.slice(),
              high: ui.loadout.high.slice(),
            },
          }
        : {
            seed: makeSeed(),
            stage: ui.selectedStage,
            training: ui.save.training,
            loadout: {
              low: ui.loadout.low.slice(),
              high: ui.loadout.high.slice(),
            },
          }
    );
    ui.effects.displayCoins = ui.game.coins;
    initSkyForStage(ui.game.stage, ui.game.wave, ui.game.mode);
    setScreen('battle');
    consumeEngineEvents();
    evaluateTutorials();
    syncBgmState();
  }

  const MAX_FX = VFX.maxFx || 60;

  function battleXToCanvas(bx) {
    return SLOT_W + bx;
  }

  function unitJitterX(unitId) {
    if (unitId === undefined || unitId === null) return 0;
    return ((Math.abs(unitId) * 5 + 3) % 13) - 6;
  }

  function battleUnitXToCanvas(bx, unitId) {
    return Math.round(battleXToCanvas(bx)) + unitJitterX(unitId);
  }

  function laneToCanvasY(laneOffset) {
    const offset = typeof laneOffset === 'number' ? laneOffset : 0;
    return Math.round(ROAD_CENTER_Y + offset * ROAD_HALF_Y);
  }

  function buildReelStrip(machine, col, spinCount) {
    const pool = machine.spinWasFever
      ? machine.symbols.slice()
      : machine.symbols.concat([FEVER_SYMBOL]);
    const strip = [];
    let seed = ((spinCount || 1) * 97 + col * 31 + Math.floor(ui.clock * 100)) >>> 0;
    for (let i = 0; i < 20; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      let pick = pool[seed % pool.length];
      if (i > 0 && pick === strip[i - 1] && pool.length > 1) {
        pick = pool[(seed + 1) % pool.length];
      }
      strip.push(pick);
    }
    return strip;
  }

  function addBattleShake(presetOrIntensity, duration) {
    let intensity = 0;
    let dur = 0.2;
    if (typeof presetOrIntensity === 'string') {
      const p = SHAKE_CFG[presetOrIntensity] || SHAKE_CFG.weak;
      intensity = p.intensity;
      dur = p.duration;
    } else {
      intensity = presetOrIntensity || 0;
      dur = duration || 0.2;
    }
    const cur = ui.effects.battleShake;
    if (cur.timer <= 0 || intensity >= cur.intensity * (cur.timer / Math.max(0.01, cur.maxTimer))) {
      cur.intensity = intensity;
      cur.timer = dur;
      cur.maxTimer = dur;
    }
  }

  function spawnFx(name, x, y, opts) {
    const def = CONFIG.assets && CONFIG.assets.fx && CONFIG.assets.fx[name];
    if (!def) return;
    const o = opts || {};
    const list = ui.effects.fxList;
    while (list.length >= MAX_FX) {
      list.shift();
    }
    list.push({
      name: name,
      x: x,
      y: y,
      scale: typeof o.scale === 'number' ? o.scale : 1,
      flipX: Boolean(o.flipX),
      delay: typeof o.delay === 'number' && o.delay > 0 ? o.delay : 0,
      elapsed: 0,
      layer: o.layer || 'battle',
      machineId: o.machineId || null,
      alpha: typeof o.alpha === 'number' ? o.alpha : 1,
    });
  }

  function drawLoopingFx(name, x, y, scale, alpha) {
    const def = CONFIG.assets && CONFIG.assets.fx && CONFIG.assets.fx[name];
    const img = assets.fx[name];
    if (!def || !isImageReady(img)) return;
    const frameIdx = Math.floor(ui.clock * def.fps) % def.frames;
    const col = frameIdx % def.columns;
    const row = Math.floor(frameIdx / def.columns);
    const sc = typeof scale === 'number' ? scale : 1;

    ctx.save();
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    if (typeof alpha === 'number' && alpha < 1) {
      ctx.globalAlpha = alpha;
    }
    ctx.translate(Math.round(x), Math.round(y));
    ctx.drawImage(
      img,
      col * def.frameW,
      row * def.frameH,
      def.frameW,
      def.frameH,
      -def.pivotX * sc,
      -def.pivotY * sc,
      def.frameW * sc,
      def.frameH * sc
    );
    ctx.imageSmoothingEnabled = prevSmooth;
    ctx.restore();
  }

  function spawnCelebrationFireworks(count, layer) {
    const n = Math.max(2, count || 5);
    const targetLayer = layer || 'battle';
    const skyY = Math.round(BATTLE_TOP + BATTLE_H / 3);
    const horizonY = Math.round(ROAD_BOTTOM_Y + 6);
    const rocketScale = FX_SCALES.fireworkRocket || 0.62;
    const burstScale = FX_SCALES.fireworkBurst || 0.72;
    const xs = [68, 122, 178, 232, 276, 150];
    const yOffs = [-6, -16, -2, -14, -8, -18];
    for (let i = 0; i < n; i++) {
      const fxX = SLOT_W + xs[i % xs.length];
      const delay = i * 0.2;
      if (i % 2 === 0) {
        spawnFx('firework-rocket', fxX, horizonY, {
          scale: rocketScale,
          delay: delay,
          layer: targetLayer,
        });
      } else {
        spawnFx('firework-burst', fxX, skyY + yOffs[i % yOffs.length], {
          scale: burstScale,
          delay: delay,
          layer: targetLayer,
        });
      }
    }
  }

  function spawnBigWinParticleStream(count) {
    const n = count || 28;
    const colors = ['#fef08a', '#fde047', '#facc15', '#fb923c', '#ffffff'];
    for (let i = 0; i < n; i++) {
      const seed = (i * 73 + Math.floor(ui.clock * 1000)) % 997;
      const frac1 = (seed % 100) / 100;
      const frac2 = ((seed * 17) % 100) / 100;
      const frac3 = ((seed * 37) % 100) / 100;
      ui.effects.burstParticles.push({
        x: REEL_CENTER_X + 10 + frac1 * 32,
        y: REEL_CENTER_Y - 26 + frac2 * 52,
        vx: 210 + frac3 * 220,
        vy: -78 + frac1 * 150,
        size: 1.5 + (i % 3) * 0.7,
        life: 0.42 + frac2 * 0.4,
        maxLife: 0.42 + frac2 * 0.4,
        color: colors[i % colors.length],
      });
    }
  }

  function fxPivotYForCenter(name, centerY, scale) {
    const def = CONFIG.assets && CONFIG.assets.fx && CONFIG.assets.fx[name];
    if (!def) return centerY;
    const sc = typeof scale === 'number' ? scale : 1;
    return centerY + Math.round((def.pivotY - def.frameH / 2) * sc);
  }

  function canPlayHitFx(key) {
    if (ui.effects.hitFxCooldown[key] > 0) return false;
    ui.effects.hitFxCooldown[key] = 0.12;
    return true;
  }

  function renderFxLayer(layer, machineId, includeOverlay) {
    const list = ui.effects.fxList;
    if (!list.length) return;
    const fxDefs = CONFIG.assets && CONFIG.assets.fx;
    if (!fxDefs) return;

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item.delay > 0) continue;
      const matchesLayer = item.layer === layer || (includeOverlay && item.layer === 'overlay');
      if (!matchesLayer) continue;
      if (machineId && item.machineId && item.machineId !== machineId) continue;

      const def = fxDefs[item.name];
      const img = assets.fx[item.name];
      if (!def || !isImageReady(img)) continue;

      const frameIdx = Math.floor(item.elapsed * def.fps);
      if (frameIdx < 0 || frameIdx >= def.frames) continue;

      const col = frameIdx % def.columns;
      const row = Math.floor(frameIdx / def.columns);
      const sx = col * def.frameW;
      const sy = row * def.frameH;

      ctx.save();
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      if (item.alpha < 1) {
        ctx.globalAlpha = item.alpha;
      }
      ctx.translate(Math.round(item.x), Math.round(item.y));
      if (item.flipX) {
        ctx.scale(-1, 1);
      }
      ctx.drawImage(
        img,
        sx,
        sy,
        def.frameW,
        def.frameH,
        -def.pivotX * item.scale,
        -def.pivotY * item.scale,
        def.frameW * item.scale,
        def.frameH * item.scale
      );
      ctx.imageSmoothingEnabled = prevSmooth;
      ctx.restore();
    }
  }

  function spawnVictoryConfetti(delayBase) {
    const base = typeof delayBase === 'number' ? delayBase : 0;
    const sc = FX_SCALES.victoryConfetti || 0.56;
    const spots = [
      { x: SLOT_W + 64, y: BATTLE_TOP + 104, d: 0 },
      { x: SLOT_W + 134, y: BATTLE_TOP + 88, d: 0.14 },
      { x: SLOT_W + 204, y: BATTLE_TOP + 108, d: 0.28 },
      { x: SLOT_W + 270, y: BATTLE_TOP + 92, d: 0.42 },
    ];
    for (let i = 0; i < spots.length; i++) {
      spawnFx('confetti', spots[i].x, spots[i].y, {
        scale: sc,
        delay: base + spots[i].d,
        layer: 'battle',
      });
    }
  }

  function addFloatText(x, y, text, color, opts) {
    const o = opts || {};
    const dur = typeof o.duration === 'number' ? o.duration : 0.65;
    if (ui.effects.floats.length > 60) {
      ui.effects.floats.shift();
    }
    ui.effects.floats.push({
      x: x,
      y: y,
      text: text,
      color: color,
      size: typeof o.size === 'number' ? o.size : 8,
      alpha: typeof o.alpha === 'number' ? o.alpha : 1,
      timer: dur,
      maxTimer: dur,
    });
  }

  function isDoubleSuspenseActive(machineId) {
    const anim = ui.effects.doubleAnim[machineId];
    return Boolean(anim && anim.phase === 'suspense');
  }

  function isRevealBlockingButtons(machine) {
    if (!machine) return false;
    if (isDoubleSuspenseActive(machine.id)) return true;
    if (machine.pendingReward && machine.pendingReward.revealTimer > 1e-6) return true;
    return false;
  }

  function syncUnitTypeCache(events) {
    const map = ui.effects.unitTypeById;
    if (ui.game) {
      for (let i = 0; i < ui.game.allies.length; i++) {
        const a = ui.game.allies[i];
        map[a.id] = a.type;
      }
      for (let i = 0; i < ui.game.enemies.length; i++) {
        const e = ui.game.enemies[i];
        map[e.id] = e.type;
      }
    }
    if (events) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === 'enemy_died' && ev.unitId !== undefined && ev.enemyType) {
          map[ev.unitId] = ev.enemyType;
        } else if (ev.type === 'attack' && ev.unitId !== undefined && ev.unitType) {
          map[ev.unitId] = ev.unitType;
        }
      }
    }
  }

  function heightForEventUnit(unitId, fallbackType) {
    const type =
      fallbackType || (unitId !== undefined && ui.effects.unitTypeById[unitId]) || null;
    return type ? getUnitVisualHeight(type) : 32;
  }

  function findTargetVisualHeight(attackerSide, targetX, targetLaneOffset, events) {
    if (ui.game) {
      const list = attackerSide === 'ally' ? ui.game.enemies : ui.game.allies;
      for (let i = 0; i < list.length; i++) {
        const u = list[i];
        if (Math.abs(u.x - targetX) < 0.5 && Math.abs(u.laneOffset - targetLaneOffset) < 0.5) {
          return getUnitVisualHeight(u.type);
        }
      }
    }
    if (events) {
      const targetSide = attackerSide === 'ally' ? 'enemy' : 'ally';
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (
          (e.type === 'enemy_died' && targetSide === 'enemy') ||
          (e.type === 'damage' && !e.isCastle && e.side === targetSide)
        ) {
          if (Math.abs(e.x - targetX) < 0.5 && Math.abs(e.laneOffset - targetLaneOffset) < 0.5) {
            return heightForEventUnit(e.unitId, e.enemyType || null);
          }
        }
      }
    }
    return 32;
  }

  function consumeEngineEvents() {
    if (!ui.game) return;
    const events = ENGINE.drainEvents(ui.game);
    syncUnitTypeCache(events);
    const pendingDamageBatch = [];
    const allyDamagePos = Object.create(null);
    let summonFxSpawned = 0;
    const deathFlashDur = VFX.deathFlashDuration || 0.1;
    const bounceDur = VFX.reelBounceDuration || 0.12;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'wave_start') {
        const waveDur = VFX.waveBannerDuration || 0.9;
        transitionSkyForWave(ui.game.stage, ev.wave, ui.game.mode);
        ui.effects.waveBanner = {
          text: '웨이브 ' + ev.wave,
          elapsed: 0,
          duration: waveDur,
        };
        AUDIO.playWaveStart();
      } else if (ev.type === 'boss_spawn') {
        const warnDur = VFX.bossWarningDuration || 1.2;
        const bossName = ev.name || '우두머리';
        ui.effects.bossWarning = {
          bossName: bossName,
          elapsed: 0,
          duration: warnDur,
          flashes: VFX.bossWarningFlashes || 3,
        };
        const exScale = FX_SCALES.bossWarningExclamation || 0.42;
        const bossH = heightForEventUnit(ev.unitId, ev.enemyType);
        const bossX = battleUnitXToCanvas(ev.x, ev.unitId);
        const bossFootY = laneToCanvasY(ev.laneOffset);
        spawnFx('exclamation', bossX, bossFootY - bossH - 4, {
          scale: exScale,
          layer: 'battle',
        });
        spawnFx(
          'exclamation',
          SLOT_W + CONFIG.screen.battleWidth / 2 - 86,
          BATTLE_TOP + 104,
          {
            scale: exScale,
            layer: 'battle',
          }
        );
        AUDIO.playBossWarning();
      } else if (ev.type === 'hold_toggle') {
        AUDIO.playHold(ev.held);
      } else if (ev.type === 'spin_start') {
        ui.effects.reelBanner[ev.machineId] = null;
        ui.effects.doubleAnim[ev.machineId] = null;
        ui.effects.colStopFlash[ev.machineId] = [0, 0, 0];
        ui.effects.winLineTimer[ev.machineId] = 0;

        const m = ui.game.machines[ev.machineId];
        const cols = ui.effects.reels[ev.machineId];
        if (m && cols) {
          for (let c = 0; c < 3; c++) {
            cols[c].strip = buildReelStrip(m, c, m.stats.spins);
            cols[c].scroll = 0;
            cols[c].lastTickRow = 0;
            cols[c].bounceTimer = 0;
            cols[c].reachLastStep = -1;
            cols[c].chanceLastStep = -1;
          }
        }
        ui.effects.leverAnim[ev.machineId] = { active: true, elapsed: 0 };
        AUDIO.playLeverPull();
        if (ev.isFever) {
          AUDIO.playFreeSpin();
        }
      } else if (ev.type === 'reel_column_stop') {
        if (ui.effects.colStopFlash[ev.machineId]) {
          ui.effects.colStopFlash[ev.machineId][ev.column] = 0.14;
        }
        if (ui.effects.reels[ev.machineId] && ui.effects.reels[ev.machineId][ev.column]) {
          const rc = ui.effects.reels[ev.machineId][ev.column];
          rc.bounceTimer = bounceDur;
          rc.bounceDuration = bounceDur;
        }
        AUDIO.playReelStop(ev.column);
        if (ev.reachActive && ev.machineId === ui.activeMachine) {
          ui.effects.slotFlash = { color: '#f97316', timer: 0.22, maxTimer: 0.22 };
          AUDIO.playReachPulse(0);
          if (ui.effects.reels[ev.machineId] && ui.effects.reels[ev.machineId][2]) {
            ui.effects.reels[ev.machineId][2].reachLastStep = 0;
          }
        }
      } else if (ev.type === 'fever_chance_start') {
        ui.activeMachine = ev.machineId;
        ui.effects.screenFlash = { color: '#facc15', timer: 0.35, maxTimer: 0.35 };
        ui.effects.feverAlertTimer = 0.55;
        AUDIO.playFeverChanceAlert();
      } else if (ev.type === 'fever_chance_result') {
        if (ui.effects.colStopFlash[ev.machineId]) {
          ui.effects.colStopFlash[ev.machineId][2] = 0.18;
        }
        if (ui.effects.reels[ev.machineId] && ui.effects.reels[ev.machineId][2]) {
          const rc2 = ui.effects.reels[ev.machineId][2];
          rc2.bounceTimer = bounceDur;
          rc2.bounceDuration = bounceDur;
        }
        AUDIO.playReelStop(2);
        if (ev.success) {
          ui.effects.screenFlash = { color: '#fde047', timer: 0.55, maxTimer: 0.55 };
          ui.effects.slotFlash = { color: '#fde047', timer: 0.5, maxTimer: 0.5 };
          AUDIO.playFeverSuccess();
        } else {
          ui.effects.slotFlash = { color: '#94a3b8', timer: 0.3, maxTimer: 0.3 };
          AUDIO.playDoubleFail();
        }
      } else if (ev.type === 'fever_roulette_start') {
        ui.activeMachine = ev.machineId;
        ui.effects.lastRouletteIdx = -1;
      } else if (ev.type === 'fever_start') {
        ui.activeMachine = ev.machineId;
        ui.effects.slotFlash = { color: '#fde047', timer: 0.5, maxTimer: 0.5 };
        ui.effects.feverFireworkTimer = VFX.feverFireworkInterval || 2.0;
        const mName = CONFIG.machines[ev.machineId].shortName;
        showToast(mName + ' 피버 시작! 무료 ' + ev.freeSpins + '회', '#fde047');
        spawnFx('impact-frame', W / 2, H / 2, { scale: 1.5, layer: 'screen', alpha: 0.6 });
        spawnCelebrationFireworks(6, 'battle');
        addBattleShake('strong');
      } else if (ev.type === 'fever_end') {
        const mName = CONFIG.machines[ev.machineId].shortName;
        showToast(mName + ' 피버 종료', '#cbd5e1');
      } else if (ev.type === 'spin_result') {
        if (ui.effects.colStopFlash[ev.machineId]) {
          ui.effects.colStopFlash[ev.machineId][2] = 0.16;
        }
        if (ui.effects.reels[ev.machineId] && ui.effects.reels[ev.machineId][2]) {
          const rc2 = ui.effects.reels[ev.machineId][2];
          rc2.bounceTimer = bounceDur;
          rc2.bounceDuration = bounceDur;
        }
        AUDIO.playReelStop(2);
        if (ev.win) {
          ui.effects.winFlash = 1.2;
          ui.effects.winLineTimer[ev.machineId] = VFX.winLineFlashDuration || 0.5;
          const bannerDur = ev.isFever ? 0.38 : CONFIG.reel.winRevealDuration;
          if (ev.winBanner === 'fever') {
            ui.effects.screenFlash = { color: '#fde047', timer: 0.5, maxTimer: 0.5 };
            AUDIO.playFeverSuccess();
          } else if (ev.isJackpot) {
            ui.effects.jackpotBanner = 1.8;
            ui.effects.screenFlash = { color: '#fde047', timer: 0.5, maxTimer: 0.5 };
            ui.effects.reelBanner[ev.machineId] = {
              kind: 'jackpot',
              text: '잭팟!',
              sub: '전설 보상 x5',
              timer: Math.max(bannerDur, 0.9),
              maxTimer: Math.max(bannerDur, 0.9),
              elapsed: 0,
            };
            ui.effects.slotFlash = { color: '#fde047', timer: 0.45, maxTimer: 0.45 };
            showToast('잭팟! 전설 보상 x5', '#fde047');
            AUDIO.playWinJackpot();
            const jackSc = FX_SCALES.slotWinJackpot || 1.05;
            spawnFx('crit-hit', REEL_CENTER_X, fxPivotYForCenter('crit-hit', REEL_CENTER_Y, jackSc), {
              scale: jackSc,
              layer: 'slot',
              machineId: ev.machineId,
            });
            spawnFx('impact-frame', W / 2, H / 2, { scale: 1.5, layer: 'screen', alpha: 0.6 });
            spawnCelebrationFireworks(5, 'battle');
            spawnBigWinParticleStream(38);
            addBattleShake('strong');
          } else if (ev.winBanner === 'big') {
            ui.effects.reelBanner[ev.machineId] = {
              kind: 'big',
              text: '대박!',
              sub: ev.lineCount + '줄 동시 당첨',
              timer: bannerDur,
              maxTimer: bannerDur,
              elapsed: 0,
            };
            ui.effects.slotFlash = { color: '#fb923c', timer: 0.3, maxTimer: 0.3 };
            AUDIO.playWinBig();
            const bigSc = FX_SCALES.slotWinBig || 0.78;
            spawnFx('crit-hit', REEL_CENTER_X, fxPivotYForCenter('crit-hit', REEL_CENTER_Y, bigSc), {
              scale: bigSc,
              layer: 'slot',
              machineId: ev.machineId,
            });
            spawnBigWinParticleStream(28);
            addBattleShake('weak');
          } else {
            ui.effects.reelBanner[ev.machineId] = {
              kind: 'normal',
              text: '당첨!',
              sub: '',
              timer: bannerDur,
              maxTimer: bannerDur,
              elapsed: 0,
            };
            ui.effects.slotFlash = { color: '#facc15', timer: 0.22, maxTimer: 0.22 };
            AUDIO.playWinNormal();
            const normSc = FX_SCALES.slotWinNormal || 0.85;
            spawnFx(
              'collect-burst',
              REEL_CENTER_X,
              fxPivotYForCenter('collect-burst', REEL_CENTER_Y, normSc),
              {
                scale: normSc,
                layer: 'slot',
                machineId: ev.machineId,
              }
            );
          }
        } else {
          ui.tutorialFlags.missMachineId = ev.machineId;
          const gruntCount =
            CONFIG.slot.consolationCount +
            (ui.game.trainingEffects ? ui.game.trainingEffects.consolationBonus : 0);
          ui.effects.reelBanner[ev.machineId] = {
            kind: 'miss',
            text: '꽝',
            sub: '잡졸 ' + gruntCount + '명 소환',
            timer: CONFIG.reel.missRevealDuration,
            maxTimer: CONFIG.reel.missRevealDuration,
            elapsed: 0,
          };
          AUDIO.playMiss();
          showToast('잡졸 ' + gruntCount + '명 소환', '#9ca3af');
        }
      } else if (ev.type === 'double_success' || ev.type === 'double_fail') {
        ui.effects.reelBanner[ev.machineId] = null;
        ui.effects.doubleAnim[ev.machineId] = {
          phase: 'suspense',
          timer: ev.suspenseDuration || CONFIG.reel.doubleSuspenseDuration,
          suspenseDuration: ev.suspenseDuration || CONFIG.reel.doubleSuspenseDuration,
          resultDuration: ev.resultDuration || CONFIG.reel.doubleResultDuration,
          success: ev.type === 'double_success',
          targetMultiplier: ev.targetMultiplier || 2,
        };
        AUDIO.playDoubleHeartbeat();
      } else if (ev.type === 'reward_accepted') {
        if (ev.reason === 'manual') {
          ui.effects.doubleAnim[ev.machineId] = null;
        }
      } else if (ev.type === 'fever_gauge') {
        ui.effects.feverGaugeFlash = 0.45;
      } else if (ev.type === 'upgrade') {
        ui.effects.slotFlash = { color: '#f5cb75', timer: 0.28, maxTimer: 0.28 };
        const mName = CONFIG.machines[ev.machineId].shortName;
        AUDIO.playUpgrade();
        showToast(mName + ' 강화 +' + ev.level + '단계', '#fde68a');
      } else if (ev.type === 'machine_unlocked') {
        ui.effects.slotFlash = { color: '#facc15', timer: 0.35, maxTimer: 0.35 };
        AUDIO.playUpgrade();
        showToast('상급 부적함을 열었습니다!', '#fde047');
      } else if (ev.type === 'summon') {
        if (ev.count > 0) {
          const sym = CONFIG.symbols && CONFIG.symbols[ev.symbolId];
          const label = (sym && sym.name ? sym.name + ' ' : '') + '+' + ev.count + '명';
          addFloatText(SLOT_W + 34, 150, label, ev.consolation ? '#cbd5e1' : '#fde047');
          AUDIO.playSummon(ev.tier);
          const sumSc = FX_SCALES.summonBurst || 0.55;
          if (ev.count >= 2 && summonFxSpawned === 0) {
            spawnFx('collect-burst', SLOT_W + 20, Math.round(ROAD_CENTER_Y - 2), { scale: sumSc });
            spawnFx('collect-burst', SLOT_W + 30, Math.round(ROAD_CENTER_Y + 4), {
              scale: sumSc,
              delay: 0.06,
            });
            summonFxSpawned = 2;
          } else if (summonFxSpawned < 2) {
            const sfxX = summonFxSpawned === 0 ? SLOT_W + 24 : SLOT_W + 30;
            const sfxY =
              summonFxSpawned === 0 ? Math.round(ROAD_CENTER_Y + 2) : Math.round(ROAD_CENTER_Y - 2);
            spawnFx('collect-burst', sfxX, sfxY, { scale: sumSc, delay: summonFxSpawned * 0.06 });
            summonFxSpawned += 1;
          }
          if (ev.tier === 'elite') {
            spawnFx('mana-burst', SLOT_W + 30, Math.round(ROAD_CENTER_Y + 4), {
              scale: FX_SCALES.eliteSummonMana || 0.5,
            });
          } else if (ev.tier === 'legend') {
            spawnFx('mana-burst', SLOT_W + 32, Math.round(ROAD_CENTER_Y + 4), {
              scale: FX_SCALES.legendSummonMana || 0.8,
            });
            spawnFx(
              'impact-frame',
              SLOT_W + CONFIG.screen.battleWidth / 2,
              BATTLE_TOP + BATTLE_H / 2,
              { scale: 1.22, layer: 'battle', alpha: 0.55 }
            );
            addBattleShake('medium');
          }
        }
        if (!ev.consolation && ev.count < ev.requested && CONFIG.battle.maxAllies) {
          showToast('아군 상한(' + CONFIG.battle.maxAllies + '명) 초과분 소멸', '#fb923c');
        }
      } else if (ev.type === 'attack') {
        if (ev.unitId !== undefined && ev.unitId !== null) {
          ui.effects.attackUnits[ev.unitId] = {
            timer: 0.22,
            maxTimer: 0.22,
            lungeDur: 0.15,
            dir: ev.side === 'ally' ? 1 : -1,
          };
        }
        const ax = battleUnitXToCanvas(ev.x, ev.unitId);
        const ay = laneToCanvasY(ev.laneOffset);
        const attackerH = heightForEventUnit(ev.unitId, ev.unitType);

        if (ev.isCastle) {
          if (ev.ranged) {
            const isGhost = ev.unitType === 'ghostArcher';
            ui.effects.projectiles.push({
              kind: 'arrow',
              dir: -1,
              x1: ax,
              y1: ay - Math.round(attackerH * 0.52),
              x2: SLOT_W + 16,
              y2: Math.round(ROAD_CENTER_Y - 12),
              color: isGhost ? '#2dd4bf' : '#fca5a5',
              tipColor: isGhost ? '#ccfbf1' : '#ffffff',
              timer: isGhost ? 0.18 : 0.16,
              maxTimer: isGhost ? 0.18 : 0.16,
            });
          }
          AUDIO.playCastleHit();
          addBattleShake('weak');
          if (canPlayHitFx('castle')) {
            spawnFx('blunt-hit', SLOT_W + 22, Math.round(ROAD_CENTER_Y), {
              scale: FX_SCALES.heavyHit || 0.68,
              flipX: true,
            });
          }
        } else {
          const targetSide = ev.side === 'ally' ? 'enemy' : 'ally';
          let targetDmg = null;
          for (let d = pendingDamageBatch.length - 1; d >= 0; d--) {
            const cand = pendingDamageBatch[d];
            if (cand.side !== targetSide) continue;
            if (
              Math.abs(cand.x - ev.targetX) < 0.5 &&
              Math.abs(cand.laneOffset - ev.targetLaneOffset) < 0.5
            ) {
              targetDmg = cand;
              break;
            }
            if (!targetDmg) targetDmg = cand;
          }
          pendingDamageBatch.length = 0;

          const targetId = targetDmg ? targetDmg.unitId : null;
          const targetH =
            targetId !== null
              ? heightForEventUnit(targetId, null)
              : findTargetVisualHeight(ev.side, ev.targetX, ev.targetLaneOffset, events);
          const tx = battleUnitXToCanvas(ev.targetX, targetId);
          const ty = laneToCanvasY(ev.targetLaneOffset);

          if (ev.ranged) {
            if (ev.unitType === 'cannoneer') {
              const muzzleX = ax + 10;
              const muzzleY = ay - Math.round(attackerH * 0.44);
              const arcDur = VFX.cannonArcDuration || 0.24;
              const arcH = VFX.cannonArcHeight || 20;
              spawnFx('muzzle-shotgun', muzzleX, muzzleY, {
                scale: FX_SCALES.cannonMuzzle || 0.28,
                layer: 'battle',
              });
              ui.effects.projectiles.push({
                kind: 'cannonball',
                dir: 1,
                x1: muzzleX,
                y1: muzzleY,
                x2: tx,
                y2: ty - Math.round(targetH * 0.32),
                arcHeight: arcH,
                color: '#fb923c',
                timer: arcDur,
                maxTimer: arcDur,
              });
            } else {
              const isFox = ev.unitType === 'fox';
              const isGhost = ev.unitType === 'ghostArcher';
              const projColor = isFox
                ? '#f472b6'
                : isGhost
                ? '#2dd4bf'
                : '#fef08a';
              const tipColor = isFox
                ? '#fdf2f8'
                : isGhost
                ? '#ccfbf1'
                : '#ffffff';
              const pDur = isFox || isGhost ? 0.18 : 0.16;
              ui.effects.projectiles.push({
                kind: isFox ? 'orb' : 'arrow',
                dir: ev.side === 'ally' ? 1 : -1,
                x1: ax,
                y1: ay - Math.round(attackerH * 0.52),
                x2: tx,
                y2: ty - Math.round(targetH * 0.52),
                color: projColor,
                tipColor: tipColor,
                timer: pDur,
                maxTimer: pDur,
              });
            }
          }

          const isHeavy =
            ev.unitType === 'general' ||
            ev.unitType === 'cannoneer' ||
            ev.unitType === 'ironDemon' ||
            isBossEnemyType(ev.unitType);
          AUDIO.playHit(isHeavy);
          if (isHeavy) {
            addBattleShake('weak');
          }
          const hitKey =
            (isHeavy ? 'heavy_' : 'hit_') +
            (targetId !== null ? targetId : Math.round(tx) + '_' + Math.round(ty));
          if (canPlayHitFx(hitKey)) {
            if (ev.unitType === 'cannoneer') {
              const arcDur = VFX.cannonArcDuration || 0.24;
              spawnFx('dirt-explosion', tx, ty + 2, {
                scale: FX_SCALES.cannonDirt || 0.34,
                delay: arcDur * 0.82,
                layer: 'battle',
              });
            } else if (isHeavy) {
              spawnFx('blunt-hit', tx, ty - Math.round(targetH * 0.35), {
                scale: FX_SCALES.heavyHit || 0.68,
                flipX: ev.side === 'enemy',
              });
            } else {
              spawnFx('hit-spark', tx, ty - Math.round(targetH * 0.45), {
                scale: ev.ranged ? FX_SCALES.rangedHit || 0.4 : FX_SCALES.meleeHit || 0.5,
                flipX: ev.side === 'enemy',
              });
            }
          }
        }
      } else if (ev.type === 'damage') {
        if (ev.isCastle) {
          ui.effects.castleFlash = 0.25;
          addFloatText(SLOT_W + 26, 152, '-' + ev.amount, '#ef4444');
        } else {
          pendingDamageBatch.push(ev);
          if (ev.side === 'ally' && ev.unitId !== undefined && ev.unitId !== null) {
            allyDamagePos[ev.unitId] = { x: ev.x, laneOffset: ev.laneOffset };
          }
          ui.effects.hitUnits[ev.unitId] = 0.12;
          const unitH = heightForEventUnit(ev.unitId, null);
          const dx = battleUnitXToCanvas(ev.x, ev.unitId);
          const dy = laneToCanvasY(ev.laneOffset) - unitH - 8;
          addFloatText(dx, dy, '-' + ev.amount, ev.side === 'enemy' ? '#fef08a' : '#fca5a5');
        }
      } else if (ev.type === 'heal') {
        if (ev.isCastle) {
          addFloatText(SLOT_W + 26, 144, '+' + ev.amount, '#4ade80');
        } else {
          const unitH = heightForEventUnit(ev.unitId, null);
          const isMonkHeal = ev.source === 'monk';
          addFloatText(
            battleUnitXToCanvas(ev.x, ev.unitId),
            laneToCanvasY(ev.laneOffset) - unitH - (isMonkHeal ? 6 : 8),
            '+' + ev.amount,
            isMonkHeal
              ? (VFX.colors && VFX.colors.monkHealText) || '#86efac'
              : '#86efac',
            isMonkHeal ? { size: 7, alpha: 0.82, duration: 0.55 } : null
          );
        }
      } else if (ev.type === 'monk_heal') {
        const monkKey = ev.unitId !== undefined && ev.unitId !== null ? String(ev.unitId) : 'monk';
        if (!(ui.effects.monkHealFxCooldown[monkKey] > 0)) {
          ui.effects.monkHealFxCooldown[monkKey] = 0.45;
          const mx = battleUnitXToCanvas(ev.x, ev.unitId);
          const my = laneToCanvasY(ev.laneOffset);
          spawnFx('heal-aoe', mx, my + 2, {
            scale: FX_SCALES.monkHealAoe || 0.24,
            alpha: 0.35,
            layer: 'battle',
          });
        }
      } else if (ev.type === 'enemy_explosion') {
        const ex = battleUnitXToCanvas(ev.x, ev.unitId);
        const ey = laneToCanvasY(ev.laneOffset) + 4;
        const baseRadius =
          (CONFIG.enemies.fireImp && CONFIG.enemies.fireImp.deathExplosionRadius) || 22;
        const radiusRatio = Math.max(0.7, Math.min(1.6, (ev.radius || baseRadius) / baseRadius));
        spawnFx('small-explosion', ex, ey, {
          scale: (FX_SCALES.fireImpExplosionBase || 0.34) * radiusRatio,
          layer: 'battle',
        });
        AUDIO.playFire();
        addBattleShake('weak');
      } else if (ev.type === 'boss_summon') {
        const bx = battleUnitXToCanvas(ev.x, ev.bossId);
        const by = laneToCanvasY(ev.laneOffset);
        spawnFx('spawn-portal', bx, by + 2, {
          scale: FX_SCALES.bossSummonPortal || 0.42,
          layer: 'battle',
        });
        if (ev.reason === 'half_hp') {
          spawnFx('dark-explosion', bx, by + 2, {
            scale: FX_SCALES.bossRageExplosion || 0.58,
            layer: 'battle',
          });
          spawnFx('impact-frame', W / 2, H / 2, {
            scale: 1.5,
            layer: 'screen',
            alpha: 0.72,
          });
          ui.effects.screenFlash = { color: '#7e22ce', timer: 0.32, maxTimer: 0.32 };
          ui.effects.bossRageBanner = {
            text: (ev.bossName || '요왕') + '이 분노했다!',
            elapsed: 0,
            duration: VFX.bossRageDuration || 1.4,
          };
          addBattleShake('strong');
          AUDIO.playBossWarning();
          AUDIO.playSummon('legend');
        } else {
          addFloatText(bx, by - 46, '소환!', '#c084fc');
          AUDIO.playSummon('elite');
          addBattleShake('weak');
        }
      } else if (ev.type === 'enemy_died') {
        const unitH = heightForEventUnit(ev.unitId, ev.enemyType);
        const ux = battleUnitXToCanvas(ev.x, ev.unitId);
        const footY = laneToCanvasY(ev.laneOffset);
        const isBoss = Boolean(ev.isBoss || isBossEnemyType(ev.enemyType));
        addFloatText(ux, footY - unitH - 15, '+' + ev.bounty + '엽', '#fbbf24');
        AUDIO.playDeath(isBoss);
        ui.effects.dyingUnits.push({
          id: ev.unitId,
          side: 'enemy',
          type: ev.enemyType,
          tier: 'normal',
          x: ev.x,
          laneOffset: ev.laneOffset,
          frameIdx: ui.effects.attackUnits[ev.unitId] ? 2 : 0,
          timer: deathFlashDur,
          maxTimer: deathFlashDur,
        });
        if (isBoss) {
          const bossPoofSc = FX_SCALES.bossDeathPoof || 1.15;
          const bossCritSc = FX_SCALES.bossDeathCrit || 0.95;
          spawnFx('poof', ux, footY, { scale: bossPoofSc, delay: deathFlashDur });
          spawnFx(
            'crit-hit',
            ux,
            fxPivotYForCenter('crit-hit', footY - Math.round(unitH * 0.5), bossCritSc),
            { scale: bossCritSc, delay: deathFlashDur }
          );
          spawnFx('coin-collect', ux, footY, {
            scale: FX_SCALES.coinCollectBoss || 0.65,
            delay: deathFlashDur + 0.04,
          });
          AUDIO.playCoin();
          addBattleShake('strong');
        } else {
          spawnFx('poof', ux, footY, { scale: FX_SCALES.deathPoof || 0.6, delay: deathFlashDur });
        }
      } else if (ev.type === 'charm_stored') {
        ui.tutorialFlags.storedCharmId = ev.symbolId;
        ui.effects.charmFlash[ev.symbolId] = 0.45;
        const sym = CONFIG.symbols[ev.symbolId];
        const label = (sym ? sym.name : ev.symbolId) + ' +' + ev.count + '장';
        AUDIO.playCoin();
        showToast(label, '#fde047');
        const slots = (CONFIG.charms && CONFIG.charms.slots) || [];
        let slotIdx = -1;
        for (let si = 0; si < slots.length; si++) {
          if (slots[si].symbolId === ev.symbolId) {
            slotIdx = si;
            break;
          }
        }
        if (slotIdx >= 0) {
          const rect = getCharmSlotRect(slotIdx);
          addFloatText(rect.x + rect.w / 2, CHARM_BAR_TOP - 4, '+' + ev.count + '장', '#fde047');
        }
      } else if (ev.type === 'item_effect') {
        if (ev.effect === 'aoeFront') {
          pendingDamageBatch.length = 0;
          const fireCfg = CONFIG.symbols.fire;
          const m = ui.game.machines[ev.machineId];
          const upgMult = m ? 1 + m.upgradeLevel * CONFIG.slot.upgradeBonusPerLevel : 1;
          const rewardMult =
            fireCfg && fireCfg.damage > 0 ? ev.damage / (fireCfg.damage * upgMult) : 1;
          const scaleBoost = 1 + Math.min(0.55, Math.log2(Math.max(1, rewardMult)) * 0.22);
          const baseFireSc = FX_SCALES.fireBase || 0.85;
          const fireScale = baseFireSc * scaleBoost;
          const fxX = battleXToCanvas(ev.x);
          const fxY = Math.round(ROAD_CENTER_Y - 12);
          spawnFx('blast-bloom', fxX, fxY, { scale: fireScale });
          const chainOffsetX = fxX > W - 50 ? -18 : 18;
          spawnFx('blast-chain', fxX + chainOffsetX, fxY - 6, {
            scale: fireScale,
            delay: 0.08,
          });
          if (rewardMult >= 2) {
            spawnFx('blast-chain', fxX - chainOffsetX, fxY + 4, {
              scale: fireScale * 0.95,
              delay: 0.16,
            });
          }
          addBattleShake('medium');
          AUDIO.playFire();
          showToast('화염부 피해 ' + ev.damage, '#fb923c');
        } else if (ev.effect === 'aoeAll') {
          const struckEnemies = [];
          for (let d = 0; d < pendingDamageBatch.length; d++) {
            if (pendingDamageBatch[d].side === 'enemy') {
              struckEnemies.push(pendingDamageBatch[d]);
            }
          }
          pendingDamageBatch.length = 0;

          // Up to 3 front-most enemies get towering lightning-strike pillars
          const frontSorted = struckEnemies.slice().sort(function (a, b) {
            return a.x - b.x;
          });
          const strikeScale = FX_SCALES.lightningStrike || 0.5;
          const strikeCount = Math.min(3, frontSorted.length);
          if (strikeCount > 0) {
            for (let s = 0; s < strikeCount; s++) {
              const st = frontSorted[s];
              spawnFx(
                'lightning-strike',
                battleUnitXToCanvas(st.x, st.unitId),
                laneToCanvasY(st.laneOffset),
                { scale: strikeScale, delay: s * 0.06 }
              );
            }
          } else {
            spawnFx('lightning-strike', SLOT_W + 165, Math.round(ROAD_CENTER_Y), {
              scale: strikeScale,
            });
          }

          // Up to 12 enemies get staggered zap-hit sparks
          const zapScale = FX_SCALES.lightningZap || 0.6;
          const maxZaps = Math.min(12, struckEnemies.length);
          for (let z = 0; z < maxZaps; z++) {
            const idx =
              maxZaps === struckEnemies.length
                ? z
                : Math.floor((z * struckEnemies.length) / maxZaps);
            const t = struckEnemies[idx];
            const zux = battleUnitXToCanvas(t.x, t.unitId);
            const zfootY = laneToCanvasY(t.laneOffset);
            const zh = heightForEventUnit(t.unitId, null);
            spawnFx('zap-hit', zux, zfootY - Math.round(zh * 0.5), {
              scale: zapScale,
              delay: z * 0.03,
            });
          }
          ui.effects.lightningTimer = 0.42;
          addBattleShake('medium');
          AUDIO.playLightning();
          showToast('뇌전부 전체 피해 ' + ev.damage, '#38bdf8');
        } else if (ev.effect === 'coins') {
          addFloatText(SLOT_W + 46, 26, '+' + ev.coins + '엽전', '#fde047');
          const hudCoinSc = FX_SCALES.coinHudBurst || 0.48;
          spawnFx('collect-burst', SLOT_W + 34, fxPivotYForCenter('collect-burst', 13, hudCoinSc), {
            scale: hudCoinSc,
            layer: 'hud',
          });
          spawnFx('coin-collect', SLOT_W + 58, 92, {
            scale: FX_SCALES.coinCollectItem || 0.55,
            layer: 'battle',
          });
          AUDIO.playCoin();
          showToast('엽전 +' + ev.coins, '#fde047');
        } else if (ev.effect === 'heal') {
          spawnFx('heal-aoe', SLOT_W + 44, Math.round(ROAD_CENTER_Y + 6), {
            scale: FX_SCALES.healAoe || 0.78,
          });
          AUDIO.playUpgrade();
          showToast('약초 회복', '#4ade80');
        } else if (ev.effect === 'freezeAll') {
          ui.effects.screenFlash = { color: '#38bdf8', timer: 0.35, maxTimer: 0.35 };
          ui.effects.freezeMaxDuration = Math.max(
            ui.effects.freezeMaxDuration || 0,
            ui.game ? ui.game.freezeTimer : 0,
            ev.duration || 3
          );
          spawnFx(
            'frost-nova',
            SLOT_W + CONFIG.screen.battleWidth / 2,
            Math.round(ROAD_CENTER_Y + 8),
            { scale: FX_SCALES.frostNova || 0.72, layer: 'battle' }
          );
          AUDIO.playLightning();
          showToast('빙결부! 적 전체 ' + Number(ev.duration.toFixed(1)) + '초 빙결', '#38bdf8');
        }
      } else if (ev.type === 'game_over') {
        ui.activeTutorial = null;
        ui.exitConfirmTimer = 0;
        const resultInfo = META.applyBattleResult(ui.save, {
          mode: ui.game.mode,
          stage: ui.game.stage,
          wave: ui.game.wave,
          victory: ev.phase === 'victory',
          bountyEarned: ui.game.stats.bountyEarned,
          kills: ui.game.stats.enemiesKilled,
        });
        ui.lastResult = resultInfo;
        persistSave(resultInfo.save);
        ui.pendingStageUnlockId = resultInfo.newlyUnlockedStage || null;
        ui.pendingEndlessUnlock = Boolean(resultInfo.newlyUnlockedEndless);
        if (ev.phase === 'victory') {
          ui.endSequence = {
            phase: 'victory',
            elapsed: 0,
            duration: VFX.victoryClearDuration || 2.2,
            secondBurstDone: false,
            playEndingAfter: Boolean(resultInfo.shouldPlayEnding),
          };
          spawnVictoryConfetti(0);
          spawnCelebrationFireworks(6, 'battle');
          AUDIO.setBgmDuck(1);
          AUDIO.playBgm('victory');
          AUDIO.playVictory();
        } else {
          ui.endSequence = {
            phase: 'defeat',
            elapsed: 0,
            duration: VFX.defeatFadeDuration || 0.8,
            secondBurstDone: true,
            playEndingAfter: false,
          };
          addBattleShake('medium');
          AUDIO.setBgmDuck(1);
          AUDIO.stopBgm(VFX.defeatFadeDuration || 0.8);
          AUDIO.playDefeat();
        }
      }
    }

    // Detect ally deaths (engine removes dead allies without emitting ally_died)
    const aliveAllyIds = new Set();
    const nextPrevAllies = Object.create(null);
    for (let i = 0; i < ui.game.allies.length; i++) {
      const a = ui.game.allies[i];
      aliveAllyIds.add(a.id);
      nextPrevAllies[a.id] = { x: a.x, laneOffset: a.laneOffset, type: a.type, tier: a.tier };
    }
    const prevAllyKeys = Object.keys(ui.effects.prevAllies);
    for (let i = 0; i < prevAllyKeys.length; i++) {
      const idNum = Number(prevAllyKeys[i]);
      if (!aliveAllyIds.has(idNum)) {
        const prevInfo = ui.effects.prevAllies[prevAllyKeys[i]];
        const pos = allyDamagePos[idNum] || prevInfo;
        ui.effects.dyingUnits.push({
          id: idNum,
          side: 'ally',
          type: prevInfo.type || ui.effects.unitTypeById[idNum] || 'grunt',
          tier: prevInfo.tier || 'normal',
          x: pos.x,
          laneOffset: pos.laneOffset,
          frameIdx: ui.effects.attackUnits[idNum] ? 2 : 0,
          timer: deathFlashDur,
          maxTimer: deathFlashDur,
        });
        spawnFx('poof', battleUnitXToCanvas(pos.x, idNum), laneToCanvasY(pos.laneOffset), {
          scale: FX_SCALES.deathPoof || 0.6,
          delay: deathFlashDur,
        });
        AUDIO.playDeath(false);
      }
    }
    const dmgAllyKeys = Object.keys(allyDamagePos);
    for (let i = 0; i < dmgAllyKeys.length; i++) {
      const idNum = Number(dmgAllyKeys[i]);
      if (!aliveAllyIds.has(idNum) && !ui.effects.prevAllies[dmgAllyKeys[i]]) {
        const pos = allyDamagePos[dmgAllyKeys[i]];
        ui.effects.dyingUnits.push({
          id: idNum,
          side: 'ally',
          type: ui.effects.unitTypeById[idNum] || 'grunt',
          tier: 'normal',
          x: pos.x,
          laneOffset: pos.laneOffset,
          frameIdx: ui.effects.attackUnits[idNum] ? 2 : 0,
          timer: deathFlashDur,
          maxTimer: deathFlashDur,
        });
        spawnFx('poof', battleUnitXToCanvas(pos.x, idNum), laneToCanvasY(pos.laneOffset), {
          scale: FX_SCALES.deathPoof || 0.6,
          delay: deathFlashDur,
        });
        AUDIO.playDeath(false);
      }
    }
    ui.effects.prevAllies = nextPrevAllies;
  }

  function updateEffects(dt) {
    const fx = ui.effects;
    const game = ui.game;
    const fc = game ? game.feverChance : null;
    const pausedByChance = Boolean(fc);

    // Track fever chance phase transitions (engine transitions roulette -> roulette_result silently)
    const curPhase = fc ? fc.phase : null;
    if (curPhase !== fx.lastFeverPhase) {
      if (curPhase === 'roulette_result') {
        AUDIO.playRouletteResult();
        spawnFx('impact-frame', W / 2, H / 2, { scale: 1.5, layer: 'screen', alpha: 0.6 });
        spawnCelebrationFireworks(4, 'overlay');
      } else if (curPhase === 'roulette') {
        fx.lastRouletteIdx = -1;
      }
      fx.lastFeverPhase = curPhase;
    }

    // Repeat urgent 2-tone alert once during fever chance announce
    if (fc && fc.phase === 'announce' && fx.feverAlertTimer > 0) {
      fx.feverAlertTimer -= dt;
      if (fx.feverAlertTimer <= 0) {
        AUDIO.playFeverChanceAlert();
      }
    }

    // Decelerating roulette tick sound on every card change
    if (fc && fc.phase === 'roulette') {
      const opts = fc.rouletteOptions;
      const totalSteps = 24 + fc.rouletteIndex;
      const p = Math.min(1, Math.max(0, fc.elapsed / Math.max(0.01, fc.duration)));
      const eased = 1 - Math.pow(1 - p, 3);
      const step = Math.min(totalSteps, Math.floor(eased * (totalSteps + 0.999)));
      const activeIdx = step % opts.length;
      if (step !== fx.lastRouletteIdx) {
        fx.lastRouletteIdx = step;
        AUDIO.playRouletteTick(activeIdx);
      }
    }

    // Rolling coin counter
    if (game) {
      const coinDiff = game.coins - fx.displayCoins;
      if (Math.abs(coinDiff) > 0.01) {
        const dir = coinDiff > 0 ? 1 : -1;
        if (fx.coinFlashDir !== dir || fx.coinFlashTimer <= 0) {
          fx.coinFlashDir = dir;
          fx.coinFlashTimer = 0.35;
        }
        const rate = Math.max(55, Math.abs(coinDiff) * 14);
        const step = dir * rate * dt;
        if (Math.abs(step) >= Math.abs(coinDiff)) {
          fx.displayCoins = game.coins;
        } else {
          fx.displayCoins += step;
        }
      } else {
        fx.displayCoins = game.coins;
      }
      if (fx.coinFlashTimer > 0) {
        fx.coinFlashTimer = Math.max(0, fx.coinFlashTimer - dt);
      }
    }

    // Sprite-sheet FX: pause battlefield layer while fever chance pauses the battlefield
    for (let i = fx.fxList.length - 1; i >= 0; i--) {
      const item = fx.fxList[i];
      if (pausedByChance && item.layer === 'battle') continue;
      if (item.delay > 0) {
        item.delay -= dt;
        if (item.delay > 0) continue;
        item.elapsed += -item.delay;
        item.delay = 0;
      } else {
        item.elapsed += dt;
      }
      const def = CONFIG.assets && CONFIG.assets.fx && CONFIG.assets.fx[item.name];
      if (!def || Math.floor(item.elapsed * def.fps) >= def.frames) {
        fx.fxList.splice(i, 1);
      }
    }

    // Dying unit white silhouettes & battlefield shake pause during fever chance
    if (!pausedByChance) {
      for (let i = fx.dyingUnits.length - 1; i >= 0; i--) {
        fx.dyingUnits[i].timer -= dt;
        if (fx.dyingUnits[i].timer <= 0) {
          fx.dyingUnits.splice(i, 1);
        }
      }
      if (fx.battleShake.timer > 0) {
        fx.battleShake.timer = Math.max(0, fx.battleShake.timer - dt);
      }
    }

    // Big-win golden particle stream (slot -> battlefield)
    for (let i = fx.burstParticles.length - 1; i >= 0; i--) {
      const p = fx.burstParticles[i];
      p.life -= dt;
      if (p.life <= 0) {
        fx.burstParticles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      p.vx *= 1 - 0.8 * dt;
    }

    // Periodic sky fireworks & rising slot gold sparkles during fever
    if (game && ui.screen === 'battle') {
      const anyFever =
        ENGINE.isMachineInFever(game.machines.low) ||
        ENGINE.isMachineInFever(game.machines.high);
      if (anyFever && !pausedByChance) {
        fx.feverFireworkTimer -= dt;
        if (fx.feverFireworkTimer <= 0) {
          fx.feverFireworkTimer = VFX.feverFireworkInterval || 2.0;
          const seed = Math.floor(ui.clock * 137);
          const rx = SLOT_W + 70 + (seed % 195);
          if (seed % 2 === 0) {
            spawnFx('firework-burst', rx, Math.round(BATTLE_TOP + BATTLE_H / 3) - (seed % 16), {
              scale: FX_SCALES.fireworkBurst || 0.72,
            });
          } else {
            spawnFx('firework-rocket', rx, Math.round(ROAD_BOTTOM_Y + 6), {
              scale: FX_SCALES.fireworkRocket || 0.62,
            });
          }
        }
      }

      const activeM = game.machines[ui.activeMachine];
      const activeInFever =
        activeM && (ENGINE.isMachineInFever(activeM) || Boolean(activeM.spinning && activeM.spinWasFever));
      if (activeInFever) {
        fx.slotParticleAcc += dt * 18;
        while (fx.slotParticleAcc >= 1 && fx.slotParticles.length < 34) {
          fx.slotParticleAcc -= 1;
          const s = (Math.floor(ui.clock * 997) + fx.slotParticles.length * 47) % 1000;
          fx.slotParticles.push({
            x: 6 + (s % (SLOT_W - 14)),
            y: H - 4,
            vy: 28 + (s % 26),
            phase: (s % 62) / 10,
            size: s % 3 === 0 ? 2 : 1.3,
            life: 1.4 + (s % 10) * 0.1,
            maxLife: 1.4 + (s % 10) * 0.1,
            color: s % 3 === 0 ? '#ffffff' : s % 2 === 0 ? '#fef08a' : '#facc15',
          });
        }
      } else {
        fx.slotParticleAcc = 0;
      }
      for (let i = fx.slotParticles.length - 1; i >= 0; i--) {
        const sp = fx.slotParticles[i];
        sp.life -= dt;
        sp.y -= sp.vy * dt;
        sp.x += Math.sin(ui.clock * 4 + sp.phase) * 8 * dt;
        if (sp.life <= 0 || sp.y < 2) {
          fx.slotParticles.splice(i, 1);
        }
      }
    }

    if (ui.resetConfirmTimer > 0) {
      ui.resetConfirmTimer = Math.max(0, ui.resetConfirmTimer - dt);
    }
    if (ui.exitConfirmTimer > 0) {
      ui.exitConfirmTimer = Math.max(0, ui.exitConfirmTimer - dt);
    }
    if (ui.siteExitConfirmTimer > 0) {
      ui.siteExitConfirmTimer = Math.max(0, ui.siteExitConfirmTimer - dt);
    }

    if (!pausedByChance) {
      fx.battleClock += dt;
      if (fx.sky && fx.sky.elapsed < fx.sky.duration) {
        fx.sky.elapsed = Math.min(fx.sky.duration, fx.sky.elapsed + dt);
        const t = fx.sky.duration > 0 ? fx.sky.elapsed / fx.sky.duration : 1;
        const fc0 = fx.sky.fromColor;
        const tc0 = fx.sky.toColor;
        fx.sky.current = {
          r: fc0.r + (tc0.r - fc0.r) * t,
          g: fc0.g + (tc0.g - fc0.g) * t,
          b: fc0.b + (tc0.b - fc0.b) * t,
          a: fc0.a + (tc0.a - fc0.a) * t,
        };
      }
      if (fx.bgTransition) {
        fx.bgTransition.elapsed += dt;
        if (fx.bgTransition.elapsed >= fx.bgTransition.duration) {
          fx.bgTransition = null;
        }
      }
      for (let i = fx.floats.length - 1; i >= 0; i--) {
        const f = fx.floats[i];
        f.timer -= dt;
        f.y -= 18 * dt;
        if (f.timer <= 0) fx.floats.splice(i, 1);
      }
      for (let i = fx.projectiles.length - 1; i >= 0; i--) {
        fx.projectiles[i].timer -= dt;
        if (fx.projectiles[i].timer <= 0) fx.projectiles.splice(i, 1);
      }
      if (fx.lightningTimer > 0) fx.lightningTimer = Math.max(0, fx.lightningTimer - dt);
      if (fx.castleFlash > 0) fx.castleFlash = Math.max(0, fx.castleFlash - dt);
      if (fx.waveBanner) {
        fx.waveBanner.elapsed += dt;
        if (fx.waveBanner.elapsed >= fx.waveBanner.duration) fx.waveBanner = null;
      }
      if (fx.bossWarning) {
        fx.bossWarning.elapsed += dt;
        if (fx.bossWarning.elapsed >= fx.bossWarning.duration) fx.bossWarning = null;
      }
      if (fx.bossRageBanner) {
        fx.bossRageBanner.elapsed += dt;
        if (fx.bossRageBanner.elapsed >= fx.bossRageBanner.duration) fx.bossRageBanner = null;
      }
      const mhKeys = Object.keys(fx.monkHealFxCooldown);
      for (let i = 0; i < mhKeys.length; i++) {
        const k = mhKeys[i];
        fx.monkHealFxCooldown[k] -= dt;
        if (fx.monkHealFxCooldown[k] <= 0) {
          delete fx.monkHealFxCooldown[k];
        }
      }
    }

    if (!game || !(game.freezeTimer > 1e-6)) {
      fx.freezeMaxDuration = 0;
    }

    // End-of-battle clear / defeat cutscene sequence before opening Result overlay
    if (ui.screen === 'battle' && ui.endSequence) {
      ui.endSequence.elapsed += dt;
      if (
        ui.endSequence.phase === 'victory' &&
        !ui.endSequence.secondBurstDone &&
        ui.endSequence.elapsed >= 0.9
      ) {
        ui.endSequence.secondBurstDone = true;
        spawnVictoryConfetti(0);
      }
      if (ui.endSequence.elapsed >= ui.endSequence.duration) {
        const shouldOpenEnding = Boolean(ui.endSequence.playEndingAfter);
        ui.endSequence = null;
        fx.waveBanner = null;
        fx.bossWarning = null;
        fx.bossRageBanner = null;
        if (shouldOpenEnding) {
          openEnding('result');
        } else {
          fx.resultElapsed = 0;
          fx.unlockSoundCount = 0;
          fx.unlockBurstCount = 0;
          if (!ui.save.resultTrainingTipSeen) {
            ui.showResultTrainingTip = true;
            persistSave(META.markResultTrainingTipSeen(ui.save));
          } else {
            ui.showResultTrainingTip = false;
          }
          setScreen('result');
        }
      }
    }

    // Ending celebration parade, periodic sky fireworks/confetti, & 25s auto-complete
    if (ui.screen === 'ending' && ui.ending) {
      const ed = ui.ending;
      ed.elapsed += dt;
      for (let i = 0; i < ed.parade.length; i++) {
        const p = ed.parade[i];
        p.x += p.speed * dt;
        if (p.x > W + 40) {
          p.x = -36 - ed.parade.length * 10;
        }
      }
      ed.fxTimer -= dt;
      if (ed.fxTimer <= 0) {
        ed.fxTimer = 1.35;
        const seed = Math.floor(ed.elapsed * 100);
        const rx = 56 + ((seed * 67) % 368);
        const ry = 42 + ((seed * 29) % 58);
        if (seed % 3 === 0) {
          spawnFx('confetti', rx, ry + 34, {
            scale: FX_SCALES.victoryConfetti || 0.56,
            layer: 'screen',
          });
        } else if (seed % 3 === 1) {
          spawnFx('firework-burst', rx, ry, {
            scale: FX_SCALES.fireworkBurst || 0.72,
            layer: 'screen',
          });
        } else {
          spawnFx('firework-rocket', rx, 196, {
            scale: FX_SCALES.fireworkRocket || 0.62,
            layer: 'screen',
          });
        }
      }
      if (ed.elapsed >= ed.duration) {
        finishEnding();
      }
    }

    // Result screen sequential newly-unlocked symbol reveal timers & chime
    if (ui.screen === 'result') {
      fx.resultElapsed += dt;
      const newSyms = ui.lastResult && ui.lastResult.newlyUnlockedSymbols;
      if (newSyms && newSyms.length > 0) {
        const delayStep = VFX.unlockCardDelay || 0.28;
        for (let i = 0; i < newSyms.length; i++) {
          const startT = 0.16 + i * delayStep;
          if (fx.resultElapsed >= startT && i >= fx.unlockSoundCount) {
            fx.unlockSoundCount = i + 1;
            AUDIO.playFreeSpin();
          }
        }
      }
    }

    // Training purchase card flash & pip animation timers
    const tbKeys = Object.keys(fx.trainingBuyAnim);
    for (let i = 0; i < tbKeys.length; i++) {
      const k = tbKeys[i];
      fx.trainingBuyAnim[k].elapsed += dt;
      if (fx.trainingBuyAnim[k].elapsed >= fx.trainingBuyAnim[k].duration) {
        delete fx.trainingBuyAnim[k];
      }
    }

    // Stage Select newly unlocked padlock animation timer
    if (fx.stageUnlockAnim) {
      fx.stageUnlockAnim.elapsed += dt;
      if (fx.stageUnlockAnim.elapsed >= fx.stageUnlockAnim.duration) {
        fx.stageUnlockAnim = null;
      }
    }

    if (fx.jackpotBanner > 0) fx.jackpotBanner = Math.max(0, fx.jackpotBanner - dt);
    if (fx.winFlash > 0) fx.winFlash = Math.max(0, fx.winFlash - dt);
    if (fx.slotShake > 0) fx.slotShake = Math.max(0, fx.slotShake - dt);
    if (fx.feverGaugeFlash > 0) fx.feverGaugeFlash = Math.max(0, fx.feverGaugeFlash - dt);
    const cfKeys = Object.keys(fx.charmFlash);
    for (let i = 0; i < cfKeys.length; i++) {
      const k = cfKeys[i];
      fx.charmFlash[k] -= dt;
      if (fx.charmFlash[k] <= 0) {
        delete fx.charmFlash[k];
      }
    }
    if (fx.slotFlash) {
      fx.slotFlash.timer -= dt;
      if (fx.slotFlash.timer <= 0) fx.slotFlash = null;
    }
    if (fx.screenFlash) {
      fx.screenFlash.timer -= dt;
      if (fx.screenFlash.timer <= 0) fx.screenFlash = null;
    }
    if (fx.toast) {
      fx.toast.timer -= dt;
      if (fx.toast.timer <= 0) fx.toast = null;
    }

    const leverTotal = (VFX.leverDownDuration || 0.15) + (VFX.leverUpDuration || 0.25);
    const mIds = ['low', 'high'];
    for (let m = 0; m < mIds.length; m++) {
      const id = mIds[m];
      const machine = game ? game.machines[id] : null;
      const vis = game ? ENGINE.getVisibleGrid(game, id) : null;
      const cols = fx.reels[id];

      // Lever animation
      if (fx.leverAnim[id] && fx.leverAnim[id].active) {
        fx.leverAnim[id].elapsed += dt;
        if (fx.leverAnim[id].elapsed >= leverTotal) {
          fx.leverAnim[id].active = false;
          fx.leverAnim[id].elapsed = 0;
        }
      }

      if (fx.winLineTimer[id] > 0) {
        fx.winLineTimer[id] = Math.max(0, fx.winLineTimer[id] - dt);
      }

      // Per-column vertical reel scroll & stop bounce
      for (let c = 0; c < 3; c++) {
        if (fx.colStopFlash[id][c] > 0) {
          fx.colStopFlash[id][c] = Math.max(0, fx.colStopFlash[id][c] - dt);
        }
        const rc = cols[c];
        if (rc.bounceTimer > 0) {
          rc.bounceTimer = Math.max(0, rc.bounceTimer - dt);
        }
        if (machine && vis && machine.spinning && !vis.columnStopped[c]) {
          const isChanceThis = Boolean(fc && fc.machineId === id);
          if (isChanceThis && c === 2) {
            if (fc.phase === 'announce') {
              rc.speed = 2.6;
              rc.scroll += rc.speed * dt;
            } else if (fc.phase === 'slow_stop') {
              const p = Math.min(1, Math.max(0, fc.elapsed / Math.max(0.01, fc.duration)));
              const totalSteps = 6;
              const eased = 1 - Math.pow(1 - p, 2.5);
              const stepPos = eased * totalSteps;
              const whole = Math.floor(stepPos);
              const sub = stepPos - whole;
              const notched = whole + Math.min(1, sub * 1.45);
              rc.speed = (1 - p) * 5;
              rc.scroll = notched;
              if (whole > rc.chanceLastStep) {
                rc.chanceLastStep = whole;
                AUDIO.playReachPulse(whole);
              }
            }
          } else if (vis.reachActive && c === 2) {
            const t0 = machine.columnStops[1] || 0.9;
            const t1 = machine.columnStops[2] || 2.2;
            const p = Math.min(1, Math.max(0, (machine.spinElapsed - t0) / Math.max(0.05, t1 - t0)));
            const totalSteps = 5;
            const eased = 1 - Math.pow(1 - p, 2.1);
            const stepPos = eased * totalSteps;
            const whole = Math.floor(stepPos);
            const sub = stepPos - whole;
            const notched = whole + Math.min(1, sub * 1.45);
            rc.speed = (1 - p) * 6;
            rc.scroll = notched;
            if (whole > rc.reachLastStep) {
              rc.reachLastStep = whole;
              if (id === ui.activeMachine) {
                AUDIO.playReachPulse(whole);
              }
            }
          } else if (!pausedByChance) {
            const stopAt = (machine.columnStops && machine.columnStops[c]) || 1.0;
            const remain = Math.max(0, stopAt - machine.spinElapsed);
            const cruise = machine.spinWasFever ? 22 : 17;
            rc.speed = remain < 0.18 ? 7 + (remain / 0.18) * (cruise - 7) : cruise;
            rc.scroll += rc.speed * dt;
            const curRow = Math.floor(rc.scroll);
            if (curRow > rc.lastTickRow) {
              rc.lastTickRow = curRow;
              if (id === ui.activeMachine) {
                AUDIO.playReelTick();
              }
            }
          }
        } else {
          rc.speed = 0;
        }
      }

      if (!pausedByChance && fx.reelBanner[id]) {
        fx.reelBanner[id].timer -= dt;
        fx.reelBanner[id].elapsed = (fx.reelBanner[id].elapsed || 0) + dt;
        if (fx.reelBanner[id].timer <= 0) {
          fx.reelBanner[id] = null;
        }
      }
      if (!pausedByChance && fx.doubleAnim[id]) {
        const anim = fx.doubleAnim[id];
        anim.timer -= dt;
        if (anim.timer <= 0) {
          if (anim.phase === 'suspense') {
            anim.phase = 'result';
            anim.timer = anim.resultDuration;
            if (anim.success) {
              const dsSc = FX_SCALES.doubleSuccess || 0.68;
              spawnFx('crit-hit', REEL_CENTER_X, fxPivotYForCenter('crit-hit', REEL_CENTER_Y, dsSc), {
                scale: dsSc,
                layer: 'slot',
                machineId: id,
              });
              AUDIO.playDoubleSuccess();
            } else {
              const dfSc = FX_SCALES.doubleFail || 0.78;
              spawnFx('poof', REEL_CENTER_X, fxPivotYForCenter('poof', REEL_CENTER_Y, dfSc), {
                scale: dfSc,
                layer: 'slot',
                machineId: id,
              });
              AUDIO.playDoubleFail();
            }
            if (id === ui.activeMachine) {
              if (anim.success) {
                fx.slotFlash = { color: '#fde047', timer: 0.35, maxTimer: 0.35 };
              } else {
                fx.slotFlash = { color: '#ef4444', timer: 0.42, maxTimer: 0.42 };
                fx.slotShake = 0.36;
              }
            }
          } else {
            fx.doubleAnim[id] = null;
          }
        }
      }
    }

    if (!pausedByChance) {
      const cdKeys = Object.keys(fx.hitFxCooldown);
      for (let i = 0; i < cdKeys.length; i++) {
        const k = cdKeys[i];
        fx.hitFxCooldown[k] -= dt;
        if (fx.hitFxCooldown[k] <= 0) {
          delete fx.hitFxCooldown[k];
        }
      }

      const keys = Object.keys(fx.hitUnits);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        fx.hitUnits[k] -= dt;
        if (fx.hitUnits[k] <= 0) {
          delete fx.hitUnits[k];
        }
      }

      const atkKeys = Object.keys(fx.attackUnits);
      for (let i = 0; i < atkKeys.length; i++) {
        const k = atkKeys[i];
        fx.attackUnits[k].timer -= dt;
        if (fx.attackUnits[k].timer <= 0) {
          delete fx.attackUnits[k];
        }
      }

      if (dt > 0 && ui.screen === 'battle' && ui.game) {
        const nextPrevX = Object.create(null);
        const nextMoving = Object.create(null);
        const groups = [ui.game.allies, ui.game.enemies];
        for (let g = 0; g < groups.length; g++) {
          const list = groups[g];
          for (let i = 0; i < list.length; i++) {
            const u = list[i];
            const prev = fx.unitPrevX[u.id];
            nextMoving[u.id] = prev !== undefined && Math.abs(u.x - prev) > 1e-4;
            nextPrevX[u.id] = u.x;
          }
        }
        fx.unitPrevX = nextPrevX;
        fx.unitMoving = nextMoving;
      }
    }
  }

  function registerHit(id, x, y, w, h, action) {
    ui.hitAreas.push({ id: id, x: x, y: y, w: w, h: h, action: action });
  }

  function drawRect(x, y, w, h, fill, stroke, lineWidth) {
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth || 1;
      ctx.strokeRect(
        Math.round(x) + 0.5,
        Math.round(y) + 0.5,
        Math.round(w) - 1,
        Math.round(h) - 1
      );
    }
  }

  // Stretch a ui plate picture (assets.ui[key]) over a rectangle.
  // Returns false when the picture is not loaded so callers can fall back.
  function drawUiPlate(key, x, y, w, h, hover) {
    const img = assets.ui[key];
    if (!isImageReady(img)) return false;
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    ctx.imageSmoothingEnabled = prevSmooth;
    if (hover) {
      ctx.fillStyle = 'rgba(255, 244, 214, 0.16)';
      ctx.fillRect(Math.round(x) + 2, Math.round(y) + 2, Math.round(w) - 4, Math.round(h) - 4);
    }
    return true;
  }

  function drawText(text, x, y, size, color, align, weight) {
    ctx.font = (weight || 'normal') + ' ' + size + 'px ' + FONT_FAMILY;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, Math.round(x), Math.round(y));
  }

  function drawVersionTag() {
    drawText('v' + CONFIG.version, W - 5, H - 7, 8, '#8a8199', 'right', 'normal');
  }

  function drawPadlock(cx, cy, color, openLift) {
    const lift = typeof openLift === 'number' ? Math.max(0, Math.min(1, openLift)) : 0;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (lift > 0) {
      ctx.save();
      ctx.translate(cx + 2.5, cy - 2 - lift * 3.5);
      if (ctx.rotate) ctx.rotate(lift * 0.7);
      ctx.arc(-2.5, 0, 2.5, Math.PI, 0);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.arc(cx, cy - 2, 2.5, Math.PI, 0);
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.fillRect(cx - 3, cy - 2, 6, 5);
    ctx.restore();
  }

  function drawCoverImage(img, dx, dy, dw, dh) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const imgAspect = iw / ih;
    const boxAspect = dw / dh;
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (imgAspect > boxAspect) {
      sw = ih * boxAspect;
      sx = (iw - sw) / 2;
    } else {
      sh = iw / boxAspect;
      sy = (ih - sh) / 2;
    }
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    ctx.imageSmoothingEnabled = prevSmooth;
  }

  function drawFittedImage(img, x, y, w, h, pad) {
    const p = pad || 0;
    const availW = Math.max(1, w - p * 2);
    const availH = Math.max(1, h - p * 2);
    const scale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = x + p + (availW - dw) / 2;
    const dy = y + p + (availH - dh) / 2;
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.imageSmoothingEnabled = prevSmooth;
  }

  function drawOval(cx, cy, rx, ry, fill, stroke, lineWidth) {
    if (rx <= 0 || ry <= 0) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth || 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBgmButton() {
    const bx = W - 37;
    const by = 5;
    const bw = 15;
    const bh = 16;
    const bgmOn = AUDIO.isBgmEnabled();
    const masterMuted = AUDIO.isMuted();
    const hovered = ui.hoverId === 'btn_bgm';

    drawRect(
      bx,
      by,
      bw,
      bh,
      hovered ? '#382a1e' : '#211812',
      !bgmOn ? '#a14338' : '#9e7838',
      1
    );

    const col = !bgmOn || masterMuted ? '#a89684' : '#fde68a';
    ctx.save();
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    // Two beamed eighth notes
    ctx.beginPath();
    ctx.arc(bx + 4.8, by + 11.6, 1.8, 0, Math.PI * 2);
    ctx.arc(bx + 10.2, by + 10.4, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(bx + 6.3, by + 11.4);
    ctx.lineTo(bx + 6.3, by + 4.4);
    ctx.moveTo(bx + 11.7, by + 10.2);
    ctx.lineTo(bx + 11.7, by + 3.4);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx + 5.9, by + 4.6);
    ctx.lineTo(bx + 12.1, by + 3.4);
    ctx.stroke();

    if (!bgmOn) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx + 2.5, by + 13.5);
      ctx.lineTo(bx + 12.5, by + 2.5);
      ctx.stroke();
    }
    ctx.restore();

    registerHit('btn_bgm', bx, by, bw, bh, function () {
      const nextOn = AUDIO.toggleBgm();
      AUDIO.unlock();
      showToast(nextOn ? '음악 켬 (B)' : '음악 끔 (B)', nextOn ? '#fde68a' : '#fca5a5');
    });
  }

  function drawSpeakerButton() {
    const bx = W - 19;
    const by = 5;
    const bw = 15;
    const bh = 16;
    const muted = AUDIO.isMuted();
    const hovered = ui.hoverId === 'btn_mute';

    drawRect(
      bx,
      by,
      bw,
      bh,
      hovered ? '#382a1e' : '#211812',
      muted ? '#a14338' : '#9e7838',
      1
    );

    const col = muted ? '#a89684' : '#fde68a';
    ctx.save();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(bx + 3, by + 6);
    ctx.lineTo(bx + 5.5, by + 6);
    ctx.lineTo(bx + 8.5, by + 3.5);
    ctx.lineTo(bx + 8.5, by + 12.5);
    ctx.lineTo(bx + 5.5, by + 10);
    ctx.lineTo(bx + 3, by + 10);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = muted ? '#ef4444' : '#fde047';
    ctx.lineWidth = 1.2;
    if (muted) {
      ctx.beginPath();
      ctx.moveTo(bx + 10, by + 5.5);
      ctx.lineTo(bx + 13.5, by + 10.5);
      ctx.moveTo(bx + 13.5, by + 5.5);
      ctx.lineTo(bx + 10, by + 10.5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(bx + 9.2, by + 8, 2.2, -0.8, 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx + 9.2, by + 8, 4.1, -0.75, 0.75);
      ctx.stroke();
    }
    ctx.restore();

    registerHit('btn_mute', bx, by, bw, bh, function () {
      const nextMuted = AUDIO.toggleMute();
      AUDIO.unlock();
      showToast(nextMuted ? '소리 끔 (M)' : '소리 켬 (M)', nextMuted ? '#fca5a5' : '#fde68a');
    });
  }

  function drawSlotParticles() {
    const list = ui.effects.slotParticles;
    if (!list.length) return;
    ctx.save();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const alpha = Math.min(1, p.life / (p.maxLife * 0.4)) * (0.6 + 0.4 * Math.sin(ui.clock * 14 + p.phase));
      ctx.globalAlpha = Math.max(0, alpha * 0.85);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), Math.round(p.size), Math.round(p.size));
    }
    ctx.restore();
  }

  function drawBurstParticles() {
    const list = ui.effects.burstParticles;
    if (!list.length) return;
    ctx.save();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const alpha = Math.max(0, Math.min(1, p.life / (p.maxLife * 0.45)));
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.032, p.y - p.vy * 0.032);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 2, 2);
    }
    ctx.restore();
  }

  function drawReelCell(symId, cx, cy, cw, ch, opts) {
    const o = opts || {};
    if (!symId) {
      drawRect(cx, cy, cw, ch, '#151b2b', '#4a3d28');
      drawText('?', cx + cw / 2, cy + ch / 2, 13, '#806b49', 'center', 'bold');
      return;
    }

    const sym = CONFIG.symbols[symId];
    const isFeverTile = symId === FEVER_SYMBOL;
    const cellImg = getSymbolImage(symId);
    let borderColor = isFeverTile ? '#fde047' : cellImg ? '#3f4b66' : '#120e1a';
    let borderW = isFeverTile ? 1.5 : 1;

    if (o.isChancePair) {
      borderColor = Math.sin(ui.clock * 24) > 0 ? '#ffffff' : '#fde047';
      borderW = 2.5;
    } else if (o.isChanceTarget) {
      borderColor = Math.sin(ui.clock * 18) > 0 ? '#fde047' : '#f97316';
      borderW = 2.5;
    } else if (o.isReachPair) {
      borderColor = Math.sin(ui.clock * 22) > 0 ? '#fef08a' : '#fb923c';
      borderW = 2.5;
    } else if (o.isReachTarget) {
      borderColor = '#fb923c';
      borderW = 2;
    } else if (o.held) {
      borderColor = '#fde047';
      borderW = 2;
    } else if (o.isWinCell) {
      borderColor = '#ffffff';
      borderW = 2;
    } else if (o.colFlash) {
      borderColor = '#fef08a';
      borderW = 1.5;
    }

    const cellBg = cellImg ? (isFeverTile ? '#3b2407' : '#161d30') : sym.color;
    drawRect(cx, cy, cw, ch, cellBg, borderColor, borderW);

    if (isFeverTile) {
      drawRect(cx + 2, cy + 2, cw - 4, ch - 4, null, '#fef08a', 1);
    }

    if (o.isReachPair || o.isChancePair) {
      const glow = 0.22 + 0.22 * Math.sin(ui.clock * 22);
      ctx.save();
      ctx.globalAlpha = glow;
      drawRect(cx + 1, cy + 1, cw - 2, ch - 2, '#fef08a');
      ctx.restore();
    }

    if (cellImg) {
      if (o.fastBlur) {
        ctx.save();
        ctx.globalAlpha = 0.26;
        drawFittedImage(cellImg, cx, cy - 6, cw, 28, 3);
        ctx.globalAlpha = 0.14;
        drawFittedImage(cellImg, cx, cy - 12, cw, 28, 3);
        ctx.restore();
      }
      drawFittedImage(cellImg, cx, cy, cw, 28, 3);
      drawText(
        sym.name.slice(0, 3),
        cx + cw / 2,
        cy + 32,
        7,
        isFeverTile ? '#fef08a' : '#f5efe0',
        'center'
      );
    } else {
      drawText(sym.short, cx + cw / 2, cy + 15, 14, sym.textColor, 'center', 'bold');
      drawText(sym.name.slice(0, 3), cx + cw / 2, cy + 31, 7, sym.textColor, 'center');
    }

    if (o.held) {
      // Gold padlock pin on top-left + '고정' badge on top-right
      drawRect(cx + 1, cy + 1, 9, 10, '#fde047');
      drawPadlock(cx + 5.5, cy + 7, '#1a1004');
      drawRect(cx + cw - 16, cy + 1, 15, 9, '#fde047');
      drawText('고정', cx + cw - 8.5, cy + 6, 6, '#1a1004', 'center', 'bold');
    }
  }

  function drawReelBulbs(mode) {
    const rainbow = ['#fde047', '#fb923c', '#f472b6', '#38bdf8', '#4ade80', '#fef08a'];
    const total = REEL_BULBS.length;
    ctx.save();
    for (let i = 0; i < total; i++) {
      const b = REEL_BULBS[i];
      let lit = false;
      let color = '#fde047';
      let glowAlpha = 0.35;

      if (mode === 'fever') {
        lit = true;
        const ci = Math.floor(i / 2 - ui.clock * 14);
        color = rainbow[((ci % rainbow.length) + rainbow.length) % rainbow.length];
        glowAlpha = 0.45;
      } else if (mode === 'win') {
        const blink = Math.floor(ui.clock * 14) % 2 === 0;
        lit = blink || i % 2 === 0;
        color = blink ? '#ffffff' : '#fde047';
        glowAlpha = 0.5;
      } else if (mode === 'reach') {
        const head = Math.floor(ui.clock * 34) % total;
        const dist = (head - i + total) % total;
        lit = dist < 5 || (dist >= Math.floor(total / 2) && dist < Math.floor(total / 2) + 5);
        color = dist === 0 ? '#ffffff' : '#fb923c';
        glowAlpha = 0.45;
      } else if (mode === 'spin') {
        const head = Math.floor(ui.clock * 26) % total;
        const dist = (head - i + total) % total;
        lit = dist < 4 || (dist >= Math.floor(total / 2) && dist < Math.floor(total / 2) + 4);
        color = dist === 0 ? '#fef9c3' : '#fde047';
      } else {
        const head = Math.floor(ui.clock * 5) % total;
        const dist = (head - i + total) % total;
        lit = dist % 4 === 0;
        color = '#f5cb75';
        glowAlpha = 0.28;
      }

      if (lit) {
        ctx.fillStyle = color;
        ctx.globalAlpha = glowAlpha;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(b.x) - 0.5, Math.round(b.y) - 0.5, 1, 1);
      } else {
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#3a2b17';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawLever(game, machine, fc) {
    const downDur = VFX.leverDownDuration || 0.15;
    const upDur = VFX.leverUpDuration || 0.25;
    const anim = ui.effects.leverAnim[machine.id];
    let pull = 0; // 0 = top rest, 1 = fully pulled down
    if (anim && anim.active) {
      if (anim.elapsed < downDur) {
        const t = anim.elapsed / Math.max(0.01, downDur);
        pull = 1 - Math.pow(1 - t, 2);
      } else {
        const t = Math.min(1, (anim.elapsed - downDur) / Math.max(0.01, upDur));
        // Spring overshoot returning to 0
        const back = 1 + 2.1 * Math.pow(t - 1, 3) + 1.1 * Math.pow(t - 1, 2);
        pull = 1 - back;
      }
    }

    const baseX = REEL_FRAME_X + REEL_FRAME_W; // 130
    const pivotY = REEL_CENTER_Y; // 93
    const shaftX = 140;
    const knobTopY = 50;
    const knobBotY = 134;
    const knobY = Math.round(knobTopY + (knobBotY - knobTopY) * pull);
    const hovered = ui.hoverId === 'btn_lever';
    const canPull = !fc && machine.unlocked && !isRevealBlockingButtons(machine) && ENGINE.canSpin(game, machine.id).ok;

    // Brass mount socket attached to cabinet right side
    drawRect(baseX, pivotY - 12, 6, 24, '#5e431a', '#d4a349', 1);
    drawRect(baseX + 5, pivotY - 7, 5, 14, '#7d5b24', '#f5cb75', 1);

    // Metallic rod connecting pivot hub to knob
    ctx.save();
    ctx.strokeStyle = '#6b7280';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(baseX + 8, pivotY);
    ctx.lineTo(shaftX, knobY);
    ctx.stroke();
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(baseX + 7.5, pivotY);
    ctx.lineTo(shaftX - 0.5, knobY);
    ctx.stroke();

    // Glossy crimson ball knob
    const knobR = hovered && canPull ? 6.2 : 5.5;
    ctx.fillStyle = canPull ? (hovered ? '#ef4444' : '#c81e1e') : '#5c2b27';
    ctx.beginPath();
    ctx.arc(shaftX, knobY, knobR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hovered && canPull ? '#fef08a' : '#f5cb75';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Specular highlight dot on red knob
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.arc(shaftX - 1.8, knobY - 1.8, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (!fc && machine.unlocked) {
      registerHit('btn_lever', baseX, 38, SLOT_W - baseX - 1, 114, function () {
        if (isRevealBlockingButtons(machine)) return;
        const spinCost = ENGINE.getSpinCost(game, machine.id);
        const res = ENGINE.spin(game, machine.id);
        if (!res.ok && res.reason === 'insufficient_coins') {
          showToast('엽전이 부족합니다 (' + spinCost + ' 필요).', '#f87171');
        }
        consumeEngineEvents();
      });
    }
  }

  function drawDyingUnits() {
    const list = ui.effects.dyingUnits;
    if (!list.length) return;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      const footY = laneToCanvasY(d.laneOffset);
      const ux = battleUnitXToCanvas(d.x, d.id);
      const ratio = Math.max(0, d.timer / Math.max(0.01, d.maxTimer));
      const popScale = 0.94 + ratio * 0.14;
      const anim = getUnitAnim(d.type);
      const sprite = anim ? null : getUnitSprite(d.type);

      ctx.save();
      if (anim) {
        const sc = (anim.height / anim.bodyH) * popScale;
        const frameIdx = typeof d.frameIdx === 'number' ? d.frameIdx : 0;
        const sx = frameIdx * anim.frameW;
        ctx.translate(ux, footY);
        if (anim.flipX) {
          ctx.scale(-1, 1);
        }
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        ctx.filter = 'brightness(0) invert(1)';
        ctx.globalAlpha = Math.min(1, ratio * 1.4);
        ctx.drawImage(
          anim.img,
          sx,
          0,
          anim.frameW,
          anim.frameH,
          -anim.anchorX * sc,
          -anim.anchorY * sc,
          anim.frameW * sc,
          anim.frameH * sc
        );
        ctx.imageSmoothingEnabled = prevSmooth;
      } else if (sprite) {
        const drawH = sprite.height * popScale;
        const drawW = drawH * (sprite.img.naturalWidth / sprite.img.naturalHeight);
        ctx.translate(ux, footY);
        if (sprite.flipX) {
          ctx.scale(-1, 1);
        }
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        ctx.filter = 'brightness(0) invert(1)';
        ctx.globalAlpha = Math.min(1, ratio * 1.4);
        ctx.drawImage(sprite.img, -drawW / 2, -drawH, drawW, drawH);
        ctx.imageSmoothingEnabled = prevSmooth;
      } else {
        const size =
          d.side === 'enemy' && CONFIG.enemies[d.type]
            ? CONFIG.enemies[d.type].size
            : 10;
        const half = Math.floor(size / 2);
        ctx.globalAlpha = Math.min(1, ratio * 1.4);
        drawRect(ux - half, footY - size, size, size, '#ffffff');
      }
      ctx.restore();
    }
  }

  function hasAffordableTraining(save) {
    for (let i = 0; i < CONFIG.training.length; i++) {
      if (META.canBuyTraining(save, CONFIG.training[i].id)) return true;
    }
    return false;
  }

  function formatTrainingTotal(def, level) {
    if (level <= 0) return '미강화';
    if (def.id === 'castleHp') return '+' + level * def.perLevel;
    if (def.id === 'startingCoins') return '+' + level * def.perLevel;
    if (def.id === 'passiveIncome') return '+' + level * 10 + '%';
    if (def.id === 'summonStats') return '+' + Math.round(level * def.perLevel * 100) + '%';
    if (def.id === 'itemEffect') return '+' + Math.round(level * def.perLevel * 100) + '%';
    if (def.id === 'startingFeverGauge') return '+' + level + '칸';
    if (def.id === 'consolationBonus') return '+' + level + '명';
    return 'Lv.' + level;
  }

  function formatUnlockNames(symbolIds, compact) {
    if (!symbolIds || !symbolIds.length) return '없음';
    return symbolIds
      .map(function (id) {
        const sym = CONFIG.symbols[id];
        if (!sym) return id;
        if (compact && sym.id === 'coinPouch') return '엽전주머니';
        return sym.name;
      })
      .join('·');
  }

  function drawMeritPill(xRight, yCenter) {
    const pillW = 86;
    const px = xRight - pillW;
    const py = yCenter - 9;
    drawRect(px, py, pillW, 18, '#261b0e', '#d4a349', 1);
    drawText('공덕 ' + ui.save.merit, xRight - 6, yCenter, 9, '#fde047', 'right', 'bold');
  }

  // ===== TITLE SCREEN (0.10.0) =====
  function renderTitle() {
    const titleCfg = CONFIG.title || {};
    const titleImg = assets.bg.title;
    const fallbackImg = assets.bg.nightRoad;

    if (isImageReady(titleImg)) {
      drawCoverImage(titleImg, 0, 0, W, H);
    } else if (isImageReady(fallbackImg)) {
      drawCoverImage(fallbackImg, 0, 0, W, H);
      ctx.save();
      ctx.fillStyle = 'rgba(10, 8, 18, 0.42)';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    } else {
      drawRect(0, 0, W, H, '#13111c');
    }

    // Smooth top and bottom dark gradients so logo and buttons stay readable without hard seams
    if (typeof ctx.createLinearGradient === 'function') {
      ctx.save();
      const topGrad = ctx.createLinearGradient(0, 0, 0, 108);
      topGrad.addColorStop(0, 'rgba(8, 6, 14, 0.56)');
      topGrad.addColorStop(0.55, 'rgba(8, 6, 14, 0.22)');
      topGrad.addColorStop(1, 'rgba(8, 6, 14, 0)');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, W, 108);

      const botGrad = ctx.createLinearGradient(0, 174, 0, H);
      botGrad.addColorStop(0, 'rgba(8, 6, 14, 0)');
      botGrad.addColorStop(0.45, 'rgba(8, 6, 14, 0.48)');
      botGrad.addColorStop(1, 'rgba(8, 6, 14, 0.86)');
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, 174, W, H - 174);
      ctx.restore();
    }

    // Logo & subtitle inside the top third (y: 0..90) with gentle vertical float
    const floatY = Math.sin(ui.clock * 1.4) * 2.0;
    const logoText = titleCfg.logo || '소환 슬롯';
    const subText = titleCfg.subtitle || '부적함을 당겨 성을 지켜라';
    const logoX = W / 2;
    const logoY = Math.round(38 + floatY);
    const subY = Math.round(66 + floatY * 0.7);

    // Subtle warm golden glow + thick dark outline + gold gradient fill
    ctx.save();
    ctx.font = 'bold 32px ' + FONT_FAMILY;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (typeof ctx.strokeText === 'function') {
      ctx.save();
      ctx.shadowColor = 'rgba(251, 191, 36, 0.52)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.34)';
      ctx.strokeText(logoText, logoX, logoY);
      ctx.restore();

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.90)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(22, 11, 6, 0.95)';
      ctx.strokeText(logoText, logoX, logoY);
      ctx.restore();
    }
    if (typeof ctx.createLinearGradient === 'function') {
      const goldGrad = ctx.createLinearGradient(0, logoY - 16, 0, logoY + 16);
      goldGrad.addColorStop(0, '#fffbeb');
      goldGrad.addColorStop(0.38, '#fde047');
      goldGrad.addColorStop(0.75, '#f59e0b');
      goldGrad.addColorStop(1, '#d97706');
      ctx.fillStyle = goldGrad;
    } else {
      ctx.fillStyle = '#fde047';
    }
    ctx.fillText(logoText, logoX, logoY);
    ctx.restore();

    drawEndingText(subText, logoX, subY, 10.5, '#fef3c7', 'center', 'bold');

    // Bottom 3 horizontal buttons (y: 218..246, height 28 >= 26)
    const btnY = 218;
    const btnH = 28;

    // 1) [게임 시작] (emphasized primary button, Enter / Space)
    const startX = 46;
    const startW = 136;
    const startHover = ui.hoverId === 'btn_title_start';
    if (!drawUiPlate('btnGold', startX, btnY, startW, btnH, startHover)) {
      drawRect(
        startX,
        btnY,
        startW,
        btnH,
        startHover ? '#e0a122' : '#c78c18',
        '#fef08a',
        1.8
      );
    } else if (startHover) {
      drawRect(startX, btnY, startW, btnH, null, '#fef08a', 1.5);
    }
    drawEndingText('게임 시작', startX + startW / 2, btnY + 11, 11, '#fffbeb', 'center', 'bold');
    drawText('Enter · Space', startX + startW / 2, btnY + 21.5, 6.5, '#fef3c7', 'center');
    registerHit('btn_title_start', startX, btnY, startW, btnH, openStageSelect);

    // 2) [도움말] (H)
    const helpX = 192;
    const helpW = 104;
    const helpHover = ui.hoverId === 'btn_title_help';
    drawRect(
      helpX,
      btnY,
      helpW,
      btnH,
      helpHover ? '#36281c' : 'rgba(30, 22, 16, 0.90)',
      helpHover ? '#fef08a' : '#d4a349',
      1.2
    );
    drawText('도움말', helpX + helpW / 2, btnY + 11, 10, '#f8e5b6', 'center', 'bold');
    drawText('H', helpX + helpW / 2, btnY + 21.5, 6.5, '#cbbca3', 'center');
    registerHit('btn_title_help', helpX, btnY, helpW, btnH, function () {
      openHelp(0, 'title');
    });

    // 3) [게임 목록] (L, 2-step confirm within 2.5s)
    const listX = 306;
    const listW = 128;
    const listHover = ui.hoverId === 'btn_title_list';
    const confirmExit = ui.siteExitConfirmTimer > 0;
    if (confirmExit) {
      if (!drawUiPlate('btnRed', listX, btnY, listW, btnH, listHover)) {
        drawRect(
          listX,
          btnY,
          listW,
          btnH,
          listHover ? '#bd2d22' : '#9e241b',
          '#fca5a5',
          1.5
        );
      } else {
        drawRect(listX, btnY, listW, btnH, null, '#fca5a5', 1.5);
      }
      drawEndingText(
        '한 번 더 누르면 나갑니다',
        listX + listW / 2,
        btnY + btnH / 2,
        8,
        '#ffffff',
        'center',
        'bold'
      );
    } else {
      drawRect(
        listX,
        btnY,
        listW,
        btnH,
        listHover ? '#33211d' : 'rgba(26, 19, 16, 0.90)',
        listHover ? '#fde68a' : '#8f6b32',
        1.2
      );
      drawText('게임 목록', listX + listW / 2, btnY + 11, 10, '#f5e4bc', 'center', 'bold');
      drawText('L', listX + listW / 2, btnY + 21.5, 6.5, '#cbbca3', 'center');
    }
    registerHit('btn_title_list', listX, btnY, listW, btnH, triggerExitToSiteList);

    // Top-left low-profile [기록 지우기] button (hidden on fresh empty save, no keyboard shortcut)
    if (hasAnySaveProgress(ui.save)) {
      const confirmReset = ui.resetConfirmTimer > 0;
      const resetHover = ui.hoverId === 'btn_reset_save';
      const rx = 6;
      const ry = 5;
      const rw = confirmReset ? 88 : 58;
      const rh = 18;
      drawRect(
        rx,
        ry,
        rw,
        rh,
        confirmReset
          ? resetHover
            ? '#bd2d22'
            : '#9e241b'
          : resetHover
          ? 'rgba(42, 26, 24, 0.86)'
          : 'rgba(18, 13, 14, 0.62)',
        confirmReset ? '#fca5a5' : resetHover ? '#9c5a52' : 'rgba(110, 82, 74, 0.55)',
        confirmReset ? 1.5 : 1
      );
      drawText(
        confirmReset ? '한 번 더: 모두 삭제' : '기록 지우기',
        rx + rw / 2,
        ry + rh / 2,
        confirmReset ? 7.2 : 7,
        confirmReset ? '#ffffff' : resetHover ? '#e2b4ad' : '#9c8a84',
        'center',
        confirmReset ? 'bold' : 'normal'
      );
      registerHit('btn_reset_save', rx, ry, rw, rh, function () {
        if (ui.resetConfirmTimer > 0) {
          ui.resetConfirmTimer = 0;
          ui.pendingStageUnlockId = null;
          ui.pendingEndlessUnlock = false;
          persistSave(META.createDefaultSave());
          ui.selectedStage = 1;
          const defLoadout = META.getStageLoadout(ui.save, 1);
          ui.loadout = { low: defLoadout.low.slice(), high: defLoadout.high.slice() };
          showToast('기록을 지웠습니다', '#fca5a5');
        } else {
          ui.resetConfirmTimer = 4.0;
          showToast('한 번 더 누르면 공덕·수련·스테이지 기록이 모두 지워집니다.', '#fb923c');
        }
      });
    }

    // Toast (e.g., B/M toggles, reset notice) or subtle shortcut hint
    if (ui.effects.toast) {
      drawEndingText(ui.effects.toast.text, W / 2, 258, 8, ui.effects.toast.color, 'center', 'bold');
    } else {
      drawText('Enter·Space 시작 · H 도움말 · L 게임 목록', W / 2, 258, 7, '#cbbca3', 'center');
    }

    drawVersionTag();
  }

  // ===== STAGE SELECT SCREEN (0.5 / 0.9: 5 stages + Endless Night) =====
  function renderStageSelect() {
    drawRect(0, 0, W, H, '#120e0b');
    drawRect(0, 0, W, 28, '#1c1510');
    drawRect(0, 28, W, 1, '#9e7838');

    const titleBackHover = ui.hoverId === 'btn_stage_to_title';
    drawRect(6, 5, 56, 18, titleBackHover ? '#36281c' : '#241b14', '#997336');
    drawText('← 타이틀', 34, 14, 8, '#f3e5c8', 'center', 'bold');
    registerHit('btn_stage_to_title', 6, 5, 56, 18, openTitle);

    drawText('스테이지 선택', 70, 14, 10.5, '#f8e5b6', 'left', 'bold');
    if (ui.save.endingSeen) {
      const endHover = ui.hoverId === 'btn_view_ending';
      drawRect(
        152,
        5,
        74,
        18,
        endHover ? '#3f2c14' : '#261b10',
        endHover ? '#fef08a' : '#d4a349',
        1
      );
      drawText('엔딩 보기', 189, 14, 8, '#fde68a', 'center', 'bold');
      registerHit('btn_view_ending', 152, 5, 74, 18, function () {
        openEnding('stageSelect');
      });
    }
    drawMeritPill(W - 42, 14);

    const cleared = ui.save.clearedStages;
    const stages = CONFIG.stages;
    const cardW = 73;
    const cardH = 138;
    const gap = 4;
    const startX = 11;
    const cardY = 36;
    const badgeW = 51;
    const badgeOffX = Math.floor((cardW - badgeW) / 2);

    for (let i = 0; i < stages.length; i++) {
      const st = stages[i];
      const cx = startX + i * (cardW + gap);
      const unlocked = META.isStageUnlocked(ui.save, st.id);
      const isCleared = cleared.indexOf(st.id) >= 0;
      const isSelected = ui.selectedStage === st.id;
      const hitId = 'stage_' + st.id;
      const hovered = ui.hoverId === hitId;

      const bg = !unlocked
        ? '#110e0c'
        : isSelected
        ? '#2e1e13'
        : hovered
        ? '#231912'
        : '#18130f';
      const border = !unlocked
        ? '#3f3428'
        : isSelected
        ? '#fde047'
        : isCleared
        ? '#6ea873'
        : '#8f6b32';

      drawRect(cx, cardY, cardW, cardH, bg, border, isSelected ? 2 : 1);

      drawText(
        st.id + '스테이지',
        cx + cardW / 2,
        cardY + 10,
        8,
        unlocked ? (isSelected ? '#fef08a' : '#f5e4bc') : '#786b5b',
        'center',
        'bold'
      );

      // Status badge
      const badgeText = !unlocked ? '잠김' : isCleared ? '클리어' : '도전 가능';
      const badgeBg = !unlocked ? '#1e1916' : isCleared ? '#144726' : '#4a310e';
      const badgeColor = !unlocked ? '#78716c' : isCleared ? '#86efac' : '#fde047';
      drawRect(cx + badgeOffX, cardY + 18, badgeW, 11, badgeBg);
      drawText(badgeText, cx + cardW / 2, cardY + 23.5, 6.3, badgeColor, 'center', 'bold');

      // Stage name
      drawText(
        st.name,
        cx + cardW / 2,
        cardY + 37.5,
        7.5,
        unlocked ? '#f8f2e4' : '#786b5b',
        'center',
        'bold'
      );

      // Boss preview box
      const bx = cx + 5;
      const by = cardY + 45;
      const bw = cardW - 10;
      const bh = 48;
      drawRect(bx, by, bw, bh, '#111622', unlocked ? '#6e542d' : '#2f2720');
      if (unlocked && st.bgTint) {
        drawRect(bx + 1, by + 1, bw - 2, bh - 2, st.bgTint);
      }
      const bossCfg = CONFIG.enemies[st.bossId];
      if (unlocked) {
        const bossSprite = getUnitSprite(st.bossId);
        if (bossSprite) {
          drawFittedImage(bossSprite.img, bx, by, bw, bh, 4);
        } else if (bossCfg) {
          drawRect(bx + bw / 2 - 12, by + bh / 2 - 12, 24, 24, bossCfg.color, '#fde047', 1.5);
          drawText(bossCfg.short, bx + bw / 2, by + bh / 2, 12, bossCfg.textColor, 'center', 'bold');
        }
        drawText(
          bossCfg ? bossCfg.name : '',
          cx + cardW / 2,
          cardY + 103,
          7,
          '#fde68a',
          'center',
          'bold'
        );
      } else {
        drawPadlock(bx + bw / 2, by + 17, '#8a7c6a');
        drawText((st.id - 1) + '스테이지', bx + bw / 2, by + 30, 6.2, '#9c8f7d', 'center');
        drawText('클리어 시 열림', bx + bw / 2, by + 39, 6, '#786b5b', 'center');
        drawText('???', cx + cardW / 2, cardY + 103, 7, '#6e6253', 'center');
      }

      // One-time unlock animation when entering Stage Select right after unlocking a new stage
      const unlockAnim = ui.effects.stageUnlockAnim;
      if (unlocked && unlockAnim && unlockAnim.stageId === st.id) {
        const up = Math.min(1, unlockAnim.elapsed / Math.max(0.01, unlockAnim.duration));
        const glowAlpha = (1 - up) * 0.55;
        ctx.save();
        ctx.globalAlpha = glowAlpha;
        drawRect(
          cx,
          cardY,
          cardW,
          cardH,
          (VFX.colors && VFX.colors.stageUnlockGlow) || '#fde047',
          '#ffffff',
          2
        );
        ctx.restore();

        // Expanding golden burst ring over boss preview box
        const ringR = 8 + up * 26;
        ctx.save();
        ctx.globalAlpha = Math.max(0, (1 - up) * 0.85);
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx + bw / 2, by + bh / 2, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Animated padlock shaking then popping open and fading out
        const lockCx = bx + bw / 2;
        const lockCy = by + bh / 2;
        if (up < 0.35) {
          const shake = Math.sin(up * 64) * 2.5;
          drawPadlock(lockCx + shake, lockCy, '#fef08a', 0);
        } else {
          const openP = (up - 0.35) / 0.65;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - openP);
          drawPadlock(lockCx, lockCy - openP * 10, '#fef08a', openP);
          ctx.restore();
        }
        if (up >= 0.25) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, (1 - up) * 2.2);
          drawRect(cx + badgeOffX, cardY + 18, badgeW, 11, '#ca8a04', '#fef08a', 1);
          drawText('새로 열림!', cx + cardW / 2, cardY + 23.5, 6.3, '#ffffff', 'center', 'bold');
          ctx.restore();
        }
      }

      // First clear reward info
      drawRect(cx + 5, cardY + 111, cardW - 10, 1, unlocked ? '#4a3822' : '#29221c');
      if (isCleared) {
        drawText('첫 보상 획득', cx + cardW / 2, cardY + 124, 6.8, '#4ade80', 'center', 'bold');
      } else {
        drawText('첫 보상', cx + cardW / 2, cardY + 118, 6.2, unlocked ? '#cbbca3' : '#6e6253', 'center');
        drawText(
          formatUnlockNames(st.firstClearUnlocks, true),
          cx + cardW / 2,
          cardY + 129,
          6.5,
          unlocked ? '#fde047' : '#786b5b',
          'center',
          'bold'
        );
      }

      registerHit(hitId, cx, cardY, cardW, cardH, function () {
        if (!unlocked) {
          showToast((st.id - 1) + '스테이지를 먼저 클리어해 주세요.', '#f87171');
          return;
        }
        if (ui.selectedStage === st.id) {
          openLoadout(st.id);
        } else {
          ui.selectedStage = st.id;
          ui.resetConfirmTimer = 0;
        }
      });
    }

    // 6th Card: Endless Mode ("끝없는 밤")
    const endCx = startX + stages.length * (cardW + gap);
    const endlessUnlocked = META.isEndlessUnlocked(ui.save);
    const endlessSelected = ui.selectedStage === 'endless';
    const endlessHitId = 'stage_endless';
    const endlessHovered = ui.hoverId === endlessHitId;
    const endlessName = (CONFIG.endless && CONFIG.endless.name) || '끝없는 밤';
    const bestWave = ui.save.endlessBestWave || 0;

    const endBg = !endlessUnlocked
      ? '#110e0c'
      : endlessSelected
      ? '#2b193d'
      : endlessHovered
      ? '#211530'
      : '#171022';
    const endBorder = !endlessUnlocked
      ? '#3f3428'
      : endlessSelected
      ? '#fde047'
      : '#9333ea';

    drawRect(endCx, cardY, cardW, cardH, endBg, endBorder, endlessSelected ? 2 : 1);
    drawText(
      endlessName,
      endCx + cardW / 2,
      cardY + 10,
      8,
      endlessUnlocked ? (endlessSelected ? '#fef08a' : '#e9d5ff') : '#786b5b',
      'center',
      'bold'
    );

    const endBadgeText = !endlessUnlocked ? '잠김' : '무한';
    const endBadgeBg = !endlessUnlocked ? '#1e1916' : '#4c1d95';
    const endBadgeCol = !endlessUnlocked ? '#78716c' : '#e9d5ff';
    drawRect(endCx + badgeOffX, cardY + 18, badgeW, 11, endBadgeBg);
    drawText(endBadgeText, endCx + cardW / 2, cardY + 23.5, 6.3, endBadgeCol, 'center', 'bold');

    drawText(
      '무한 모드',
      endCx + cardW / 2,
      cardY + 37.5,
      7.5,
      endlessUnlocked ? '#f8f2e4' : '#786b5b',
      'center',
      'bold'
    );

    const ebx = endCx + 5;
    const eby = cardY + 45;
    const ebw = cardW - 10;
    const ebh = 48;
    drawRect(ebx, eby, ebw, ebh, endlessUnlocked ? '#1a0f2e' : '#111622', endlessUnlocked ? '#a855f7' : '#2f2720');
    if (endlessUnlocked) {
      const dkSprite = getUnitSprite('demonKing');
      if (dkSprite) {
        drawFittedImage(dkSprite.img, ebx, eby, ebw, ebh, 4);
      } else {
        drawText('∞', ebx + ebw / 2, eby + ebh / 2, 18, '#e9d5ff', 'center', 'bold');
      }
      drawText('무한 웨이브', endCx + cardW / 2, cardY + 103, 7, '#d8b4fe', 'center', 'bold');
    } else {
      drawPadlock(ebx + ebw / 2, eby + 17, '#8a7c6a');
      drawText('5스테이지 클리어', ebx + ebw / 2, eby + 33, 6, '#9c8f7d', 'center');
      drawText('???', endCx + cardW / 2, cardY + 103, 7, '#6e6253', 'center');
    }

    const unlockAnimEndless = ui.effects.stageUnlockAnim;
    if (endlessUnlocked && unlockAnimEndless && unlockAnimEndless.stageId === 'endless') {
      const up = Math.min(1, unlockAnimEndless.elapsed / Math.max(0.01, unlockAnimEndless.duration));
      ctx.save();
      ctx.globalAlpha = (1 - up) * 0.55;
      drawRect(
        endCx,
        cardY,
        cardW,
        cardH,
        (VFX.colors && VFX.colors.stageUnlockGlow) || '#fde047',
        '#ffffff',
        2
      );
      ctx.restore();

      const ringR = 8 + up * 26;
      ctx.save();
      ctx.globalAlpha = Math.max(0, (1 - up) * 0.85);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ebx + ebw / 2, eby + ebh / 2, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const lockCx = ebx + ebw / 2;
      const lockCy = eby + ebh / 2;
      if (up < 0.35) {
        const shake = Math.sin(up * 64) * 2.5;
        drawPadlock(lockCx + shake, lockCy, '#fef08a', 0);
      } else {
        const openP = (up - 0.35) / 0.65;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - openP);
        drawPadlock(lockCx, lockCy - openP * 10, '#fef08a', openP);
        ctx.restore();
      }
      if (up >= 0.25) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - up) * 2.2);
        drawRect(endCx + badgeOffX, cardY + 18, badgeW, 11, '#ca8a04', '#fef08a', 1);
        drawText('새로 열림!', endCx + cardW / 2, cardY + 23.5, 6.3, '#ffffff', 'center', 'bold');
        ctx.restore();
      }
    }

    drawRect(endCx + 5, cardY + 111, cardW - 10, 1, endlessUnlocked ? '#582c83' : '#29221c');
    if (endlessUnlocked) {
      drawText('최고 기록', endCx + cardW / 2, cardY + 118, 6.2, '#cbbca3', 'center');
      drawText(
        bestWave > 0 ? '최고 ' + bestWave + '웨이브' : '기록 없음',
        endCx + cardW / 2,
        cardY + 129,
        6.8,
        bestWave > 0 ? '#fde047' : '#a8967c',
        'center',
        'bold'
      );
    } else {
      drawText('무한 웨이브', endCx + cardW / 2, cardY + 124, 6.5, '#6e6253', 'center');
    }

    registerHit(endlessHitId, endCx, cardY, cardW, cardH, function () {
      if (!endlessUnlocked) {
        showToast('5스테이지를 먼저 클리어해 주세요.', '#f87171');
        return;
      }
      if (ui.selectedStage === 'endless') {
        openLoadout('endless');
      } else {
        ui.selectedStage = 'endless';
        ui.resetConfirmTimer = 0;
      }
    });

    // Selected stage summary strip
    drawRect(10, 180, W - 20, 40, '#19130f', ui.selectedStage === 'endless' ? '#9333ea' : '#8f6b32');
    if (ui.selectedStage === 'endless') {
      const mult5 = ENGINE.getStageMultiplier((CONFIG.endless && CONFIG.endless.baseStage) || 5);
      drawText(
        endlessName + ' · 무한 모드  |  5웨이브마다 우두머리 순환',
        18,
        192,
        8.5,
        '#e9d5ff',
        'left',
        'bold'
      );
      drawText(
        '적 체력·공격 x' + mult5.toFixed(2) + ' (5스테이지 기준)',
        W - 18,
        192,
        7.5,
        '#fbbf24',
        'right',
        'bold'
      );
      drawText('10웨이브마다 배경·음악 순환 · 공덕 x2.2 (첫 보상 없음)', 18, 209, 7.5, '#d4c6ae', 'left');
      drawText(
        bestWave > 0 ? '최고 기록: 최고 ' + bestWave + '웨이브' : '최고 기록: 기록 없음',
        W - 18,
        209,
        7.5,
        bestWave > 0 ? '#fde047' : '#a8967c',
        'right',
        'bold'
      );
    } else {
      const selStage = META.getStageConfig(ui.selectedStage) || stages[0];
      const selBoss = CONFIG.enemies[selStage.bossId];
      const selCleared = cleared.indexOf(selStage.id) >= 0;
      const mult = ENGINE.getStageMultiplier(selStage.id);
      const enemyNames =
        selStage.id === 5
          ? '앞 스테이지 적 전부'
          : selStage.newEnemies
              .map(function (eid) {
                return CONFIG.enemies[eid] ? CONFIG.enemies[eid].name : eid;
              })
              .join('·');

      drawText(
        selStage.id + '스테이지 · ' + selStage.name + '  |  우두머리: ' + (selBoss ? selBoss.name : ''),
        18,
        192,
        8.5,
        '#f8e5b6',
        'left',
        'bold'
      );
      drawText(
        '적 체력·공격 x' + mult.toFixed(2),
        W - 18,
        192,
        8,
        '#fbbf24',
        'right',
        'bold'
      );
      drawText('새 적: ' + enemyNames, 18, 209, 7.5, '#d4c6ae', 'left');
      drawText(
        selCleared
          ? '첫 클리어 보상 완료 (' + formatUnlockNames(selStage.firstClearUnlocks, false) + ')'
          : '첫 클리어: 공덕 +' +
              CONFIG.meta.firstClearBonus +
              ' · ' +
              formatUnlockNames(selStage.firstClearUnlocks, false),
        W - 18,
        209,
        7.5,
        selCleared ? '#86efac' : '#fde047',
        'right'
      );
    }

    // Toast or hint
    if (ui.effects.toast) {
      drawText(ui.effects.toast.text, W / 2, 228, 8, ui.effects.toast.color, 'center', 'bold');
    } else {
      drawText('카드를 한 번 더 누르거나 [편성 · 출전]으로 시작 · 1~6 선택 · T 수련 · H 도움말 · Esc 타이틀', W / 2, 228, 7.2, '#b5a284', 'center');
    }

    // Bottom buttons (3 buttons: 수련 · 도움말 · 편성/출전; clear of version tag on right)
    const trainHover = ui.hoverId === 'btn_training';
    const canAffordAny = hasAffordableTraining(ui.save);
    drawRect(
      10,
      236,
      125,
      26,
      trainHover ? '#3b2b18' : '#261b11',
      canAffordAny ? '#fde047' : '#997336',
      canAffordAny ? 1.5 : 1
    );
    drawText('수련 (T)', 72.5, 249, 9, '#fde68a', 'center', 'bold');
    if (canAffordAny) {
      const pulse = Math.sin(ui.clock * 8) > 0;
      drawRect(125, 240, 6, 6, pulse ? '#fde047' : '#f59e0b');
    }
    registerHit('btn_training', 10, 236, 125, 26, function () {
      openTraining('stageSelect');
    });

    const helpHover = ui.hoverId === 'btn_help';
    drawRect(
      141,
      236,
      125,
      26,
      helpHover ? '#2a2234' : '#1b1624',
      helpHover ? '#fde68a' : '#8f6b32',
      1
    );
    drawText('도움말 (H)', 203.5, 249, 9, '#f5e4bc', 'center', 'bold');
    registerHit('btn_help', 141, 236, 125, 26, function () {
      openHelp(0, 'stageSelect');
    });

    const playHover = ui.hoverId === 'btn_to_loadout';
    drawRect(272, 235, 166, 28, playHover ? '#e0a122' : '#c78c18', '#fef08a', 1.5);
    drawText('편성 · 출전', 355, 249, 11, '#1a1004', 'center', 'bold');
    registerHit('btn_to_loadout', 272, 235, 166, 28, function () {
      openLoadout(ui.selectedStage);
    });

    drawVersionTag();
  }

  // ===== HELP SCREEN (DESIGN.md 13절: 4쪽 도움말 + 첫 판 안내 다시 보기) =====
  const HELP_PAGES = [
    {
      title: '1. 흐름',
      lines: [
        '부적함을 당겨 병사를 부르고 요괴로부터 성을 지키세요.',
        '흐름: 당기기 → 소환 → 전투 → 엽전 획득 → 다시 당기기',
        '적을 처치하면 엽전을 얻어 부적함을 계속 당길 수 있습니다.',
        '성의 체력이 0이 되면 패배합니다.',
        '10웨이브의 적과 우두머리를 모두 막아 내면 승리합니다.',
      ],
    },
    {
      title: '2. 부적함',
      lines: [
        '3x3 부적함은 가로 3·세로 3·대각선 2, 모두 8줄을 판정합니다.',
        '여러 줄이 한꺼번에 맞으면 배율이 오르고 정예·전설이 나옵니다.',
        '릴이 멈춘 뒤 칸을 눌러 고정할 수 있습니다(최대 4칸, 추가 엽전).',
        '당첨 후 [두 배 도전]은 절반 확률로 두 배(최대 x8), 실패하면 소멸합니다.',
        '강화 그림이 맞으면 그 부적함의 소환수·부적 위력이 영구히 오릅니다.',
      ],
    },
    {
      title: '3. 피버와 부적',
      lines: [
        '피버 그림 둘이 한 줄에 서면 피버 찬스가 열리고 전장이 잠시 멈춥니다.',
        '피버가 터지면 룰렛으로 무료 회전(3·5·7·10회)을 뽑아 확정 당첨됩니다.',
        '찬스에 실패해도 피버 게이지가 1칸 차고, 3칸이면 다음 찬스는 확정입니다.',
        '화염부·뇌전부·빙결부·약초는 당첨 시 전장 아래 보관 칸에 쌓입니다.',
        '보관된 부적은 원할 때 칸을 누르거나 Q·W·E·R 키로 사용합니다.',
      ],
    },
    {
      title: '4. 수련과 스테이지',
      lines: [
        '판이 끝나면 처치한 적의 현상금에 비례해 공덕을 얻습니다(중도 포기 제외).',
        '스테이지를 처음 깨면 첫 클리어 보너스 공덕 +50과 새 그림이 열립니다.',
        '수련에서 공덕으로 7종 영구 강화(성벽·밑천·봉록·단련·부적·길운·지원군)를 삽니다.',
        '편성 화면에서 열린 그림 중 하급 4종·상급 4종을 골라 출전합니다.',
        '막히는 스테이지가 있으면 수련으로 강해진 뒤 다시 도전해 보세요.',
      ],
    },
  ];

  function drawHelpIconBox(symId, x, y, size, label) {
    const sym = CONFIG.symbols[symId];
    const img = getSymbolImage(symId);
    drawRect(x, y, size, size, '#151b2b', '#c49645', 1);
    if (img) {
      drawFittedImage(img, x, y, size, size, 2);
    } else if (sym) {
      drawRect(x + 1, y + 1, size - 2, size - 2, sym.color);
      drawText(sym.short, x + size / 2, y + size / 2, 10, sym.textColor, 'center', 'bold');
    }
    if (label) {
      drawText(label, x + size / 2, y + size + 8, 7, '#f5e4bc', 'center', 'bold');
    }
  }

  function drawHelpSpriteBox(unitId, x, y, w, h, label, labelSize) {
    const sp = getUnitSprite(unitId);
    drawRect(x, y, w, h, '#151b2b', '#8f6b32', 1);
    if (sp) {
      drawFittedImage(sp.img, x, y, w, h, 3);
    } else {
      const cfg = CONFIG.symbols[unitId] || CONFIG.enemies[unitId];
      if (cfg) {
        drawRect(x + w / 2 - 8, y + h / 2 - 8, 16, 16, cfg.color);
        drawText(cfg.short, x + w / 2, y + h / 2, 9, cfg.textColor, 'center', 'bold');
      }
    }
    if (label) {
      drawText(label, x + w / 2, y + h + 8, labelSize || 7, '#f5e4bc', 'center', 'bold');
    }
  }

  function renderHelp() {
    drawRect(0, 0, W, H, '#120e0b');
    drawRect(0, 0, W, 28, '#1c1510');
    drawRect(0, 28, W, 1, '#9e7838');

    const closeTopHover = ui.hoverId === 'btn_help_close_top';
    drawRect(6, 5, 58, 18, closeTopHover ? '#36281c' : '#241b14', '#997336');
    drawText('← 닫기', 35, 14, 8, '#f3e5c8', 'center', 'bold');
    registerHit('btn_help_close_top', 6, 5, 58, 18, closeHelp);

    const pageIdx = Math.max(0, Math.min(HELP_PAGES.length - 1, ui.helpPage));
    const page = HELP_PAGES[pageIdx];
    drawText('도움말 — ' + page.title, 72, 14, 10.5, '#f8e5b6', 'left', 'bold');
    drawText((pageIdx + 1) + ' / ' + HELP_PAGES.length, W - 46, 14, 9.5, '#fde047', 'right', 'bold');

    // Main content panel
    const px = 14;
    const py = 35;
    const pw = W - 28;
    const ph = 185;
    drawRect(px, py, pw, ph, '#19130f', '#9e7838', 1.2);

    // Visual showcase strip inside top of content card (y: 43..108)
    const vx = px + 10;
    const vy = py + 8;
    const vw = pw - 20;
    const vh = 64;
    drawRect(vx, vy, vw, vh, '#120f17', '#5e4727', 1);

    if (pageIdx === 0) {
      // Flow: 당기기 -> 소환 -> 전투 -> 엽전
      if (!drawUiPlate('btnRed', vx + 10, vy + 14, 64, 24, false)) {
        drawRect(vx + 10, vy + 14, 64, 24, '#9e2a1c', '#f5cb75', 1);
      }
      drawText('당기기', vx + 42, vy + 26, 8.5, '#fef3c7', 'center', 'bold');
      drawText('1. 당기기', vx + 42, vy + 52, 7, '#f5e4bc', 'center', 'bold');
      drawText('→', vx + 88, vy + 26, 11, '#fde047', 'center', 'bold');

      drawHelpSpriteBox('spearman', vx + 104, vy + 8, 38, 36, '2. 소환');
      drawText('→', vx + 158, vy + 26, 11, '#fde047', 'center', 'bold');

      drawHelpSpriteBox('imp', vx + 174, vy + 8, 38, 36, '3. 전투');
      drawText('→', vx + 228, vy + 26, 11, '#fde047', 'center', 'bold');

      drawHelpIconBox('coinPouch', vx + 244, vy + 10, 32, '4. 엽전');
      drawText('→', vx + 292, vy + 26, 11, '#fde047', 'center', 'bold');

      drawHelpSpriteBox('boss', vx + 308, vy + 8, 42, 36, '10웨이브 승리', 6.8);
      drawText('성 지키기', vx + 392, vy + 26, 8, '#86efac', 'center', 'bold');
      drawText('성 체력 > 0', vx + 392, vy + 40, 7, '#cbbca3', 'center');
    } else if (pageIdx === 1) {
      // Slot rules: mini 3x3 8-line diagram + 받기/두 배 판 + 강화 아이콘
      const gx = vx + 14;
      const gy = vy + 7;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const lit = r === 1;
          drawRect(gx + c * 15, gy + r * 14, 13, 12, lit ? '#593a10' : '#1b2030', lit ? '#fde047' : '#6b5434', 1);
        }
      }
      drawText('8줄 판정·고정', gx + 22, gy + 49, 7, '#f5e4bc', 'center', 'bold');

      if (!drawUiPlate('btnGold', vx + 86, vy + 14, 62, 24, false)) {
        drawRect(vx + 86, vy + 14, 62, 24, '#a87414', '#fef08a', 1);
      }
      drawText('받기', vx + 117, vy + 26, 8.5, '#ffffff', 'center', 'bold');
      drawText('즉시 수령', vx + 117, vy + 52, 7, '#fde68a', 'center', 'bold');

      if (!drawUiPlate('btnRed', vx + 162, vy + 14, 68, 24, false)) {
        drawRect(vx + 162, vy + 14, 68, 24, '#9e241b', '#f5cb75', 1);
      }
      drawText('두 배 도전', vx + 196, vy + 26, 8.5, '#ffffff', 'center', 'bold');
      drawText('50% x2~x8', vx + 196, vy + 52, 7, '#fca5a5', 'center', 'bold');

      drawHelpIconBox('upgrade', vx + 252, vy + 10, 32, '강화 +20%');
      drawHelpSpriteBox('general', vx + 312, vy + 8, 38, 36, '정예·전설');
      drawText('2줄 정예 / 9칸 전설', vx + 394, vy + 28, 7, '#fde047', 'center', 'bold');
    } else if (pageIdx === 2) {
      // Fever + 4 storable charms
      drawHelpIconBox('fever', vx + 16, vy + 10, 32, '피버 그림');
      drawText('한 줄에 셋 → 무료 회전', vx + 101, vy + 28, 7.2, '#fef08a', 'center', 'bold');
      drawRect(vx + 154, vy + 10, 1, vh - 20, '#5e4727');

      drawHelpIconBox('fire', vx + 172, vy + 10, 32, 'Q 화염부');
      drawHelpIconBox('lightning', vx + 234, vy + 10, 32, 'W 뇌전부');
      drawHelpIconBox('frostCharm', vx + 296, vy + 10, 32, 'E 빙결부');
      drawHelpIconBox('herb', vx + 358, vy + 10, 32, 'R 약초');
    } else {
      // Training + 5 stages & unlock icons
      drawHelpIconBox('goldBar', vx + 16, vy + 10, 32, '공덕·수련');
      drawText('→', vx + 62, vy + 26, 11, '#fde047', 'center', 'bold');
      drawHelpSpriteBox('monk', vx + 78, vy + 8, 38, 36, '승병 해금');
      drawHelpSpriteBox('cannoneer', vx + 132, vy + 8, 38, 36, '화포병 해금');
      drawHelpSpriteBox('fox', vx + 186, vy + 8, 38, 36, '요호 해금');
      drawRect(vx + 240, vy + 10, 1, vh - 20, '#5e4727');
      drawHelpSpriteBox('spiderQueen', vx + 252, vy + 8, 38, 36, '스테이지 우두머리', 6.5);
      drawHelpSpriteBox('demonKing', vx + 316, vy + 8, 40, 36, '5스테이지 요왕', 6.5);
      drawText('첫 클리어 +50', vx + 396, vy + 28, 7.5, '#4ade80', 'center', 'bold');
    }

    // Text lines (max 6 lines, cleanly spaced inside y: 118..212)
    const textStartY = vy + vh + 16;
    const lineStep = 19;
    for (let i = 0; i < page.lines.length; i++) {
      drawText(
        '• ' + page.lines[i],
        px + 14,
        textStartY + i * lineStep,
        8.5,
        i === 0 ? '#fef08a' : '#e6d8be',
        'left',
        i === 0 ? 'bold' : 'normal'
      );
    }

    // Toast or navigation hint
    if (ui.effects.toast) {
      drawText(ui.effects.toast.text, W / 2, 227, 8, ui.effects.toast.color, 'center', 'bold');
    } else {
      drawText('← → 키로 쪽 넘기기 · Esc 닫기', W / 2, 227, 7.5, '#b5a284', 'center');
    }

    // Bottom navigation & reset-tutorial button row
    const hasPrev = pageIdx > 0;
    const prevHover = ui.hoverId === 'btn_help_prev';
    drawRect(
      14,
      236,
      74,
      26,
      hasPrev ? (prevHover ? '#36281c' : '#241b14') : '#17120e',
      hasPrev ? '#d4a349' : '#4a3b2a',
      1
    );
    drawText('◀ 이전', 51, 249, 8.5, hasPrev ? '#f8e5b6' : '#6e6253', 'center', 'bold');
    if (hasPrev) {
      registerHit('btn_help_prev', 14, 236, 74, 26, function () {
        ui.helpPage = Math.max(0, ui.helpPage - 1);
      });
    }

    const replayHover = ui.hoverId === 'btn_help_replay_tut';
    drawRect(
      96,
      236,
      142,
      26,
      replayHover ? '#3b2b18' : '#261b11',
      replayHover ? '#fef08a' : '#d4a349',
      1
    );
    drawText('첫 판 안내 다시 보기', 167, 249, 8.5, '#fde68a', 'center', 'bold');
    registerHit('btn_help_replay_tut', 96, 236, 142, 26, function () {
      persistSave(META.resetTutorial(ui.save));
      ui.activeTutorial = null;
      ui.tutorialFlags = { missMachineId: null, storedCharmId: null };
      showToast('첫 판 안내를 다시 보도록 설정했습니다.', '#4ade80');
    });

    const closeHover = ui.hoverId === 'btn_help_close';
    drawRect(
      246,
      236,
      92,
      26,
      closeHover ? '#e0a122' : '#c78c18',
      '#fef08a',
      1.5
    );
    drawText('닫기 (Esc)', 292, 249, 9, '#1a1004', 'center', 'bold');
    registerHit('btn_help_close', 246, 236, 92, 26, closeHelp);

    const hasNext = pageIdx < HELP_PAGES.length - 1;
    const nextHover = ui.hoverId === 'btn_help_next';
    drawRect(
      346,
      236,
      74,
      26,
      hasNext ? (nextHover ? '#36281c' : '#241b14') : '#17120e',
      hasNext ? '#d4a349' : '#4a3b2a',
      1
    );
    drawText('다음 ▶', 383, 249, 8.5, hasNext ? '#f8e5b6' : '#6e6253', 'center', 'bold');
    if (hasNext) {
      registerHit('btn_help_next', 346, 236, 74, 26, function () {
        ui.helpPage = Math.min(HELP_PAGES.length - 1, ui.helpPage + 1);
      });
    }

    drawVersionTag();
  }

  function renderTutorialOverlay() {
    const tut = ui.activeTutorial;
    if (!tut) return;

    const sp = tut.spotlight;
    const sx = Math.max(0, Math.round(sp.x));
    const sy = Math.max(0, Math.round(sp.y));
    const sw = Math.max(4, Math.min(W - sx, Math.round(sp.w)));
    const sh = Math.max(4, Math.min(H - sy, Math.round(sp.h)));

    // Dim everything EXCEPT the spotlight rectangle
    ctx.save();
    ctx.fillStyle = 'rgba(6, 5, 11, 0.72)';
    if (sy > 0) ctx.fillRect(0, 0, W, sy);
    if (sy + sh < H) ctx.fillRect(0, sy + sh, W, H - (sy + sh));
    if (sx > 0) ctx.fillRect(0, sy, sx, sh);
    if (sx + sw < W) ctx.fillRect(sx + sw, sy, W - (sx + sw), sh);

    // Pulsing golden spotlight frame
    const pulse = 0.7 + 0.3 * Math.sin(ui.clock * 8);
    ctx.strokeStyle = pulse > 0.85 ? '#ffffff' : '#fde047';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
    ctx.restore();

    // Dialog box (placed clear of spotlight, inside 480x270)
    const box = tut.box;
    const bx = Math.max(6, Math.min(W - box.w - 6, Math.round(box.x)));
    const by = Math.max(6, Math.min(H - box.h - 6, Math.round(box.y)));
    const bw = box.w;
    const bh = box.h;

    if (!drawUiPlate('notice', bx, by, bw, bh, false)) {
      drawRect(bx, by, bw, bh, 'rgba(26, 18, 12, 0.96)', '#fde047', 2);
    } else {
      drawRect(bx + 3, by + 3, bw - 6, bh - 6, 'rgba(20, 14, 10, 0.86)', '#d4a349', 1);
    }

    drawText('첫 판 안내 (' + tut.id + '/6)', bx + 12, by + 13, 7.5, '#f5cb75', 'left', 'bold');

    const lines = tut.lines || [];
    const textY0 = lines.length === 1 ? by + 33 : by + 27;
    for (let i = 0; i < lines.length; i++) {
      drawText(lines[i], bx + 12, textY0 + i * 13, 8.2, '#f8f2e4', 'left', 'bold');
    }

    // [안내 끄기] button (bottom-left of box)
    const skipW = 68;
    const skipH = 18;
    const skipX = bx + 12;
    const skipY = by + bh - skipH - 7;
    const skipHover = ui.hoverId === 'btn_tut_skip';
    drawRect(skipX, skipY, skipW, skipH, skipHover ? '#3a261e' : '#241914', '#8f6b32', 1);
    drawText('안내 끄기', skipX + skipW / 2, skipY + skipH / 2, 7.5, '#d4c6ae', 'center', 'bold');
    registerHit('btn_tut_skip', skipX, skipY, skipW, skipH, skipAllTutorials);

    // [확인] button (bottom-right of box)
    const okW = 64;
    const okH = 18;
    const okX = bx + bw - okW - 12;
    const okY = by + bh - okH - 7;
    const okHover = ui.hoverId === 'btn_tut_ok';
    drawRect(okX, okY, okW, okH, okHover ? '#e0a122' : '#c78c18', '#fef08a', 1.2);
    drawText('확인', okX + okW / 2, okY + okH / 2, 8.5, '#1a1004', 'center', 'bold');
    registerHit('btn_tut_ok', okX, okY, okW, okH, dismissActiveTutorial);
  }

  // ===== TRAINING SCREEN (0.5) =====
  function renderTraining() {
    drawRect(0, 0, W, H, '#120e0b');
    drawRect(0, 0, W, 28, '#1c1510');
    drawRect(0, 28, W, 1, '#9e7838');

    const backHover = ui.hoverId === 'btn_train_back_top';
    drawRect(6, 5, 58, 18, backHover ? '#36281c' : '#241b14', '#997336');
    drawText('← 뒤로', 35, 14, 8, '#f3e5c8', 'center', 'bold');
    registerHit('btn_train_back_top', 6, 5, 58, 18, function () {
      setScreen(ui.trainingReturnScreen || 'stageSelect');
      syncBgmState();
    });

    drawText('수련 — 영구 강화', 72, 14, 11, '#f8e5b6', 'left', 'bold');
    drawMeritPill(W - 42, 14);

    const list = CONFIG.training;
    const cardW = 226;
    const cardH = 44;
    const colXs = [10, 244];
    const rowY0 = 34;
    const rowStep = 48;
    let totalLevels = 0;
    let maxTotalLevels = 0;

    for (let i = 0; i < list.length; i++) {
      const def = list[i];
      const lvl = ui.save.training[def.id] || 0;
      totalLevels += lvl;
      maxTotalLevels += def.maxLevel;
      const cost = META.getTrainingCost(def.id, lvl);
      const isMax = cost === null;
      const canBuy = !isMax && ui.save.merit >= cost;

      const col = i % 2;
      const row = Math.floor(i / 2);
      const cx = colXs[col];
      const cy = rowY0 + row * rowStep;
      const hitId = 'train_buy_' + def.id;
      const hovered = ui.hoverId === hitId;
      const buyAnim = ui.effects.trainingBuyAnim[def.id] || null;
      const buyP = buyAnim ? Math.min(1, buyAnim.elapsed / Math.max(0.01, buyAnim.duration)) : 0;

      drawRect(
        cx,
        cy,
        cardW,
        cardH,
        isMax ? '#1d1a11' : hovered && canBuy ? '#2b1f14' : '#18130f',
        buyAnim ? '#fef08a' : isMax ? '#9e7838' : canBuy ? '#d4a349' : '#5e4727',
        buyAnim ? 2 : canBuy ? 1.5 : 1
      );

      if (buyAnim) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, (1 - buyP) * 0.42);
        drawRect(
          cx + 1,
          cy + 1,
          cardW - 2,
          cardH - 2,
          (VFX.colors && VFX.colors.trainingFlash) || '#fde047'
        );
        ctx.restore();
      }

      // Name & level
      drawText(def.name, cx + 8, cy + 11, 9.5, '#f8f2e4', 'left', 'bold');
      drawText(
        'Lv.' + lvl + '/' + def.maxLevel,
        cx + 76,
        cy + 11,
        8,
        buyAnim ? '#ffffff' : isMax ? '#fde047' : lvl > 0 ? '#86efac' : '#9c8f7d',
        'left',
        'bold'
      );

      // Effect label + current total
      const curStr = lvl > 0 ? ' (현재 ' + formatTrainingTotal(def, lvl) + ')' : '';
      drawText(def.label + curStr, cx + 8, cy + 24, 7.5, '#d4c6ae', 'left');

      // Progress pips (with animated newly filled pip on purchase)
      const pipsAreaW = 140;
      const pipGap = def.maxLevel >= 8 ? 2 : 3;
      const pipW = Math.floor((pipsAreaW - pipGap * (def.maxLevel - 1)) / def.maxLevel);
      for (let p = 0; p < def.maxLevel; p++) {
        const px = cx + 8 + p * (pipW + pipGap);
        const isJustFilled = Boolean(buyAnim && p === buyAnim.newLevel - 1);
        if (isJustFilled) {
          const fillP = Math.min(1, buyP / 0.55);
          const popScale = fillP < 0.7 ? 1 + (fillP / 0.7) * 0.45 : 1.45 - ((fillP - 0.7) / 0.3) * 0.45;
          drawRect(px, cy + 34, pipW, 5, '#261e17', '#fef08a', 0.5);
          const animW = Math.max(1, Math.round(pipW * fillP));
          const animH = Math.round(5 * popScale);
          const animY = cy + 34 - Math.round((animH - 5) / 2);
          drawRect(px, animY, animW, animH, buyP < 0.4 ? '#ffffff' : '#fde047', '#fef08a', 0.8);
        } else {
          drawRect(
            px,
            cy + 34,
            pipW,
            5,
            p < lvl ? '#f5cb75' : '#261e17',
            p < lvl ? '#fef08a' : '#4a3a28',
            0.5
          );
        }
      }

      // Buy button on right side of card
      const bx = cx + 156;
      const by = cy + 7;
      const bw = 64;
      const bh = 30;
      if (isMax) {
        drawRect(bx, by, bw, bh, '#2a2112', '#9e7838');
        drawText('최대', bx + bw / 2, by + bh / 2, 9, '#fde047', 'center', 'bold');
      } else {
        drawRect(
          bx,
          by,
          bw,
          bh,
          canBuy ? (hovered ? '#e0a122' : '#c78c18') : '#211a15',
          canBuy ? '#fef08a' : '#4f4030',
          canBuy ? 1.5 : 1
        );
        drawText(
          canBuy ? '강화' : '공덕 부족',
          bx + bw / 2,
          by + 10,
          8,
          canBuy ? '#1a1004' : '#786b5b',
          'center',
          'bold'
        );
        drawText(
          '공덕 ' + cost,
          bx + bw / 2,
          by + 22,
          7.5,
          canBuy ? '#2b1903' : '#9c8f7d',
          'center',
          'bold'
        );
      }

      registerHit(hitId, cx, cy, cardW, cardH, function () {
        if (isMax) {
          showToast(def.name + '은(는) 이미 최대 단계입니다.', '#fde68a');
          return;
        }
        const res = META.buyTraining(ui.save, def.id);
        if (!res.ok) {
          showToast('공덕이 부족합니다 (' + cost + ' 필요).', '#f87171');
          return;
        }
        persistSave(res.save);
        ui.effects.trainingBuyAnim[def.id] = {
          elapsed: 0,
          duration: VFX.trainingBuyFlashDuration || 0.45,
          newLevel: res.level,
        };
        const newPipX = cx + 8 + (res.level - 1) * (pipW + pipGap) + pipW / 2;
        const burstSc = 0.42;
        spawnFx(
          'collect-burst',
          newPipX,
          fxPivotYForCenter('collect-burst', cy + 36, burstSc),
          { scale: burstSc, layer: 'screen' }
        );
        AUDIO.playUpgrade();
        showToast(def.name + ' Lv.' + res.level + ' 강화 완료!', '#fde047');
      });
    }

    // Slot 8: summary info card
    const sx = colXs[1];
    const sy = rowY0 + 3 * rowStep;
    drawRect(sx, sy, cardW, cardH, '#16110e', '#5e4727');
    drawText('총 수련 단계: ' + totalLevels + ' / ' + maxTotalLevels, sx + 10, sy + 14, 9, '#f5e4bc', 'left', 'bold');
    drawText('구매한 강화는 되돌릴 수 없으며', sx + 10, sy + 27, 7.5, '#cbbca3', 'left');
    drawText('모든 스테이지 전투에 영구 적용됩니다.', sx + 10, sy + 37, 7.5, '#cbbca3', 'left');

    if (ui.effects.toast) {
      drawText(ui.effects.toast.text, W / 2, 230, 8, ui.effects.toast.color, 'center', 'bold');
    } else {
      drawText('카드를 눌러 공덕으로 영구 강화를 구매합니다 (Esc 뒤로)', W / 2, 230, 7.5, '#b5a284', 'center');
    }

    const doneHover = ui.hoverId === 'btn_train_done';
    drawRect(176, 238, 128, 24, doneHover ? '#36281c' : '#241b14', '#d4a349', 1.5);
    drawText('돌아가기', W / 2, 250, 9.5, '#f8e5b6', 'center', 'bold');
    registerHit('btn_train_done', 176, 238, 128, 24, function () {
      setScreen(ui.trainingReturnScreen || 'stageSelect');
      syncBgmState();
    });

    drawVersionTag();
  }

  // ===== LOADOUT SCREEN =====
  function renderLoadout() {
    drawRect(0, 0, W, H, '#120e0b');
    drawRect(0, 0, W, 28, '#1c1510');
    drawRect(0, 28, W, 1, '#9e7838');

    const backHover = ui.hoverId === 'btn_loadout_back';
    drawRect(6, 5, 68, 18, backHover ? '#36281c' : '#241b14', '#997336');
    drawText('← 스테이지', 40, 14, 8, '#f3e5c8', 'center', 'bold');
    registerHit('btn_loadout_back', 6, 5, 68, 18, openStageSelect);

    const isEndlessLoadout = ui.selectedStage === 'endless';
    const stCfg = META.getStageConfig(ui.selectedStage) || CONFIG.stages[0];
    const loadoutTitle = isEndlessLoadout
      ? ((CONFIG.endless && CONFIG.endless.name) || '끝없는 밤') + ' — 부적 편성'
      : stCfg.id + '스테이지 ' + stCfg.name + ' — 부적 편성';
    drawText(loadoutTitle, 82, 14, 10, '#f8e5b6', 'left', 'bold');
    drawText('머신별 4종 선택', W - 42, 14, 8, '#cbbca3', 'right');

    const unlockedInfo = META.getUnlockedSymbols(ui.save.clearedStages);

    const panels = [
      {
        machineId: 'low',
        title: '하급 부적함 (비용 10)',
        x: 10,
        y: 33,
        w: 226,
        h: 186,
      },
      {
        machineId: 'high',
        title: '상급 부적함 (열기 120 / 비용 40)',
        x: 244,
        y: 33,
        w: 226,
        h: 186,
      },
    ];

    for (let p = 0; p < panels.length; p++) {
      const panel = panels[p];
      const mCfg = CONFIG.machines[panel.machineId];
      const picks = ui.loadout[panel.machineId];
      const unlockedList = unlockedInfo[panel.machineId];
      const countOk = picks.length === CONFIG.slot.loadoutSize;

      drawRect(panel.x, panel.y, panel.w, panel.h, '#19130f', '#8f6b32');
      drawText(panel.title, panel.x + 7, panel.y + 10, 8.5, '#f5e4bc', 'left', 'bold');
      drawText(
        picks.length + '/' + CONFIG.slot.loadoutSize,
        panel.x + panel.w - 7,
        panel.y + 10,
        8.5,
        countOk ? '#4ade80' : '#f87171',
        'right',
        'bold'
      );

      const pool = mCfg.pool;
      const cw = 104;
      const ch = 38;
      for (let i = 0; i < pool.length; i++) {
        const symId = pool[i];
        const sym = CONFIG.symbols[symId];
        const col = i % 2;
        const row = Math.floor(i / 2);
        const cx = panel.x + 6 + col * 108;
        const cy = panel.y + 19 + row * 41;
        const isUnlocked = unlockedList.indexOf(symId) >= 0;
        const selected = isUnlocked && picks.includes(symId);
        const hitId = 'pick_' + panel.machineId + '_' + symId;
        const hovered = ui.hoverId === hitId;

        if (!isUnlocked) {
          const reqStage = META.getSymbolUnlockStage(symId);
          drawRect(cx, cy, cw, ch, '#110d0b', '#3d3124');
          drawRect(cx + 4, cy + 5, 20, 20, '#181412', '#4a3c2c');
          drawPadlock(cx + 14, cy + 16, '#9c8c72');
          drawText(sym.name, cx + 28, cy + 11, 8.5, '#8a7c6a', 'left', 'bold');
          drawText(
            (reqStage || '?') + '스테이지 클리어',
            cx + 28,
            cy + 23,
            7,
            '#d4a349',
            'left',
            'bold'
          );
          drawText(sym.kind === 'summon' ? '잠긴 소환수' : '잠긴 아이템', cx + 4, cy + 32, 6.5, '#6e6253', 'left');
          registerHit(hitId, cx, cy, cw, ch, function () {
            showToast(sym.name + ': ' + (reqStage || '?') + '스테이지 클리어 시 해금', '#fbbf24');
          });
          continue;
        }

        drawRect(
          cx,
          cy,
          cw,
          ch,
          selected ? '#2e1e14' : hovered ? '#231a13' : '#130f0c',
          selected ? '#f5cb75' : '#5e4727',
          selected ? 1.5 : 1
        );

        const cardImg = getSymbolImage(symId);
        if (cardImg) {
          drawRect(cx + 4, cy + 4, 20, 20, '#161d30', selected ? '#f5cb75' : '#6e542d');
          drawFittedImage(cardImg, cx + 4, cy + 4, 20, 20, 2);
        } else {
          drawRect(cx + 4, cy + 4, 20, 20, sym.color, selected ? '#fef08a' : '#0f0c14');
          drawText(sym.short, cx + 14, cy + 14, 11, sym.textColor, 'center', 'bold');
        }

        const storableCharm = ENGINE.isStorableCharm(symId);
        drawText(sym.name, cx + 28, cy + 10, 8.5, '#f8f2e4', 'left', 'bold');
        drawText(
          sym.kind === 'summon' ? '소환' : storableCharm ? '아이템·보관' : '아이템',
          cx + 28,
          cy + 20,
          6.5,
          sym.kind === 'summon' ? '#93c5fd' : storableCharm ? '#fde68a' : '#fca5a5',
          'left'
        );
        drawText(sym.desc, cx + 4, cy + 32, 6.5, '#d4c6ae', 'left');

        if (selected) {
          drawRect(cx + cw - 22, cy + 3, 19, 10, '#e0a229');
          drawText('선택', cx + cw - 12.5, cy + 8.5, 6.5, '#1a1004', 'center', 'bold');
        }

        registerHit(hitId, cx, cy, cw, ch, function () {
          const list = ui.loadout[panel.machineId];
          const idx = list.indexOf(symId);
          if (idx >= 0) {
            list.splice(idx, 1);
          } else if (list.length < CONFIG.slot.loadoutSize) {
            list.push(symId);
          } else {
            showToast('최대 4종까지 선택 가능합니다. 먼저 하나를 해제하세요.', '#fbbf24');
          }
        });
      }

      // 8th slot in 4x2 grid: fixed info card (Fever on low, Upgrade on high)
      const fx = panel.x + 6 + 108;
      const fy = panel.y + 19 + 3 * 41;
      if (panel.machineId === 'low') {
        const fev = CONFIG.symbols.fever;
        const fevImg = getSymbolImage('fever');
        drawRect(fx, fy, cw, ch, '#261b0c', '#c79a3b');
        if (fevImg) {
          drawRect(fx + 4, fy + 4, 20, 20, '#3b2407', '#fde047');
          drawFittedImage(fevImg, fx + 4, fy + 4, 20, 20, 2);
        } else {
          drawRect(fx + 4, fy + 4, 20, 20, fev.color, '#fde047');
          drawText(fev.short, fx + 14, fy + 14, 11, fev.textColor, 'center', 'bold');
        }
        drawText('피버 (공통)', fx + 28, fy + 10, 8.5, '#fef08a', 'left', 'bold');
        drawText('고정 불가', fx + 28, fy + 20, 6.5, '#fde68a', 'left');
        drawText('칸당 12% · 3칸 피버', fx + 4, fy + 32, 6.5, '#e2cfa8', 'left');
      } else {
        const upg = CONFIG.symbols.upgrade;
        const upgImg = getSymbolImage('upgrade');
        drawRect(fx, fy, cw, ch, '#211811', '#9e7838');
        if (upgImg) {
          drawRect(fx + 4, fy + 4, 20, 20, '#161d30', '#d4a349');
          drawFittedImage(upgImg, fx + 4, fy + 4, 20, 20, 2);
        } else {
          drawRect(fx + 4, fy + 4, 20, 20, upg.color, '#d4a349');
          drawText(upg.short, fx + 14, fy + 14, 11, upg.textColor, 'center', 'bold');
        }
        drawText('강화 (고정)', fx + 28, fy + 10, 8.5, '#f8e5b6', 'left', 'bold');
        drawText('양 머신 공통', fx + 28, fy + 20, 6.5, '#d4be94', 'left');
        drawText(upg.desc, fx + 4, fy + 32, 6.5, '#e2cfa8', 'left');
      }
    }

    if (ui.effects.toast) {
      drawText(ui.effects.toast.text, 240, 226, 8, ui.effects.toast.color, 'center', 'bold');
    } else {
      drawText(
        '피버 그림: 모든 머신에 칸당 ' + Math.round(CONFIG.fever.symbolChance * 100) + '% 출현 (고정 불가) · 한 줄 완성 시 무료 회전 룰렛',
        240,
        226,
        7.5,
        '#fde047',
        'center'
      );
    }

    const ready =
      ui.loadout.low.length === CONFIG.slot.loadoutSize &&
      ui.loadout.high.length === CONFIG.slot.loadoutSize;

    const resetHover = ui.hoverId === 'btn_default';
    drawRect(10, 235, 84, 26, resetHover ? '#36281c' : '#241b14', '#997336');
    drawText('기본 편성', 52, 248, 9, '#f3e5c8', 'center', 'bold');
    registerHit('btn_default', 10, 235, 84, 26, function () {
      const defLoadout = META.getDefaultLoadoutForCleared(ui.save.clearedStages);
      ui.loadout.low = defLoadout.low.slice();
      ui.loadout.high = defLoadout.high.slice();
      showToast('기본 편성으로 되돌렸습니다.', '#cbd5e1');
    });

    const startHover = ui.hoverId === 'btn_start';
    drawRect(
      172,
      234,
      136,
      28,
      ready ? (startHover ? '#e0a122' : '#c78c18') : '#29211b',
      ready ? '#fef08a' : '#594832',
      1.5
    );
    drawText(
      '전투 시작',
      240,
      248,
      12,
      ready ? '#1a1004' : '#8a7c6a',
      'center',
      'bold'
    );
    registerHit('btn_start', 172, 234, 136, 28, startBattle);

    drawText('Space 당기기 · 1/2 전환 · Enter 받기 · D 두배 · QWER 부적', 312, 244, 6.5, '#b5a284', 'left');

    drawVersionTag();
  }

  // ===== BATTLE SCREEN =====
  function renderSlotPanel(game) {
    const fc = game.feverChance;
    const machine = game.machines[ui.activeMachine];
    const vis = ENGINE.getVisibleGrid(game, machine.id);
    const machineInFever =
      ENGINE.isMachineInFever(machine) || Boolean(machine.spinning && machine.spinWasFever);
    const isChanceOnThisMachine = Boolean(fc && fc.machineId === machine.id);
    const isChanceHighlight =
      isChanceOnThisMachine && (fc.phase === 'announce' || fc.phase === 'slow_stop');

    ctx.save();
    if (!ui.activeTutorial && ui.effects.slotShake > 0) {
      const mag = (ui.effects.slotShake / 0.36) * 4;
      const sx = Math.round(Math.sin(ui.clock * 65) * mag);
      ctx.translate(sx, 0);
    }

    // Panel background (lacquer panel.jpg when loaded, golden shimmer during fever)
    const panelImg = assets.ui.panel;
    const hasPanelBg = isImageReady(panelImg);
    if (hasPanelBg) {
      drawCoverImage(panelImg, 0, 0, SLOT_W, H);
    } else {
      drawRect(0, 0, SLOT_W, H, machineInFever ? '#2d210b' : '#16110e');
    }
    if (machineInFever) {
      const shimmer = 0.16 + 0.12 * Math.sin(ui.clock * 12);
      ctx.save();
      ctx.globalAlpha = shimmer;
      drawRect(0, 0, SLOT_W - 1, H, '#facc15');
      ctx.restore();
      drawSlotParticles();
      drawRect(1, 1, SLOT_W - 3, H - 2, null, '#fde047', 2);
    } else if (ui.effects.slotParticles.length > 0) {
      drawSlotParticles();
    }
    drawRect(SLOT_W - 1, 0, 1, H, machineInFever ? '#fde047' : '#9e7838');

    if (ui.effects.slotFlash) {
      const alpha = (ui.effects.slotFlash.timer / ui.effects.slotFlash.maxTimer) * 0.32;
      ctx.save();
      ctx.globalAlpha = alpha;
      drawRect(0, 0, SLOT_W - 1, H, ui.effects.slotFlash.color);
      ctx.restore();
    }

    // Dark translucent backing behind tabs so text stays crisp over top talisman ornaments
    if (hasPanelBg) {
      drawRect(4, 3, 142, 24, 'rgba(12, 9, 7, 0.80)');
    }

    // 1. Machine tabs (y: 4..26)
    const tabs = [
      { id: 'low', label: '1 하급', x: 5, w: 68 },
      { id: 'high', label: '2 상급', x: 76, w: 68 },
    ];
    for (let i = 0; i < tabs.length; i++) {
      const t = tabs[i];
      const m = game.machines[t.id];
      const mFever = ENGINE.isMachineInFever(m);
      const active = ui.activeMachine === t.id;
      const hitId = 'tab_' + t.id;
      drawRect(
        t.x,
        4,
        t.w,
        22,
        active ? (mFever ? '#6b470c' : '#631d19') : mFever ? '#422c09' : 'rgba(22, 16, 13, 0.94)',
        active || mFever ? '#f5cb75' : '#8c6a32',
        active ? 1.5 : 1
      );
      drawText(
        t.label,
        t.x + (m.unlocked ? t.w / 2 : t.w / 2 - 5),
        15,
        9,
        active || mFever ? '#fef08a' : '#d6c6ac',
        'center',
        'bold'
      );
      if (!m.unlocked) {
        drawPadlock(t.x + t.w - 11, 16, active ? '#f5cb75' : '#a89474');
      }
      if (!active && mFever) {
        drawRect(t.x + t.w - 12, 6, 10, 10, '#facc15');
        drawText('피', t.x + t.w - 7, 11, 7, '#3b1c00', 'center', 'bold');
      } else if (m.pendingReward && !active) {
        const pulse = Math.sin(ui.clock * 10) > 0;
        drawRect(t.x + t.w - 10, 6, 6, 6, pulse ? '#fbbf24' : '#f97316');
      }
      if (!fc) {
        registerHit(hitId, t.x, 4, t.w, 22, function () {
          ui.activeMachine = t.id;
        });
      }
    }

    // 2. 3x3 Slot Cabinet Frame + Real Scrolling Reels + Chase Bulbs + Lever
    const reachActive = vis.reachActive;
    const reelBorder =
      machineInFever || isChanceHighlight
        ? '#fde047'
        : reachActive
        ? Math.sin(ui.clock * 20) > 0
          ? '#f97316'
          : '#fde047'
        : '#c49645';

    // Outer cabinet bezel (holds the 42 chase bulbs)
    drawRect(
      REEL_FRAME_X,
      REEL_FRAME_Y,
      REEL_FRAME_W,
      REEL_FRAME_H,
      '#1a130c',
      reelBorder,
      machineInFever || reachActive || isChanceHighlight ? 1.5 : 1
    );
    // Inner reel window background
    drawRect(
      REEL_WIN_X,
      REEL_WIN_Y,
      REEL_WIN_W,
      REEL_WIN_H,
      '#0b0e18',
      '#7d5d28',
      1
    );

    const winningCellSet = new Set();
    const linesToHighlight = machine.lastWinningLines || [];
    for (let li = 0; li < linesToHighlight.length; li++) {
      const cells = linesToHighlight[li].cells;
      for (let k = 0; k < 3; k++) winningCellSet.add(cells[k]);
    }

    const reachCellSet = new Set(reachActive ? machine.reachCells : []);
    const reachTargetSet = new Set(reachActive ? machine.reachTargets : []);
    const chancePairSet = new Set(isChanceHighlight ? fc.pairCells : []);
    const chanceTargetSet = new Set(isChanceHighlight ? fc.targetCells : []);
    const winLineTimer = ui.effects.winLineTimer[machine.id] || 0;
    const winLineActive = winLineTimer > 0;
    const colsState = ui.effects.reels[machine.id];
    const fallbackPool = machine.spinWasFever
      ? machine.symbols
      : machine.symbols.concat([FEVER_SYMBOL]);

    const cellCenters = new Array(9);
    for (let idx = 0; idx < 9; idx++) {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      cellCenters[idx] = {
        x: COL_X0 + col * COL_STEP + COL_W / 2,
        y: ROW_Y0 + row * ROW_H + Math.floor((ROW_H - 1) / 2),
      };
    }

    // Clip to inner reel window so vertically scrolling strips stay cleanly inside
    ctx.save();
    ctx.beginPath();
    ctx.rect(REEL_WIN_X, REEL_WIN_Y, REEL_WIN_W, REEL_WIN_H);
    ctx.clip();

    for (let col = 0; col < 3; col++) {
      const cx = COL_X0 + col * COL_STEP;
      const colFlash = ui.effects.colStopFlash[machine.id][col] > 0;
      const rc = colsState[col];
      const isColSpinning = machine.spinning && !vis.columnStopped[col];

      if (!machine.unlocked) {
        for (let row = 0; row < 3; row++) {
          drawRect(cx, ROW_Y0 + row * ROW_H, COL_W, ROW_H - 1, '#141826', '#333a4f');
        }
        continue;
      }

      if (isColSpinning) {
        const strip = rc.strip && rc.strip.length > 0 ? rc.strip : fallbackPool;
        const baseIdx = Math.floor(rc.scroll);
        const frac = rc.scroll - baseIdx;
        const fastBlur = rc.speed > 9;

        // Vertically scrolling strip (top -> bottom)
        for (let r = -1; r <= 2; r++) {
          const stripIdx = (((baseIdx - r) % strip.length) + strip.length) % strip.length;
          const symId = strip[stripIdx];
          const cy = Math.round(ROW_Y0 + (r + frac) * ROW_H);
          drawReelCell(symId, cx, cy, COL_W, ROW_H - 1, {
            fastBlur: fastBlur,
          });
        }

        if (fastBlur) {
          ctx.save();
          ctx.fillStyle = 'rgba(255, 250, 230, 0.08)';
          ctx.fillRect(cx + 6, REEL_WIN_Y, 2, REEL_WIN_H);
          ctx.fillRect(cx + COL_W - 8, REEL_WIN_Y, 2, REEL_WIN_H);
          ctx.restore();
        }

        // Draw target-cell highlight border & pinned held cells stationary on top
        for (let row = 0; row < 3; row++) {
          const idx = row * 3 + col;
          const cy = ROW_Y0 + row * ROW_H;
          if (machine.holds[idx]) {
            drawReelCell(vis.cells[idx], cx, cy, COL_W, ROW_H - 1, {
              held: true,
              isReachPair: reachCellSet.has(idx),
              isChancePair: chancePairSet.has(idx),
            });
          } else if (chanceTargetSet.has(idx)) {
            const borderC = Math.sin(ui.clock * 18) > 0 ? '#fde047' : '#f97316';
            drawRect(cx, cy, COL_W, ROW_H - 1, null, borderC, 2);
          } else if (reachTargetSet.has(idx)) {
            drawRect(cx, cy, COL_W, ROW_H - 1, null, '#fb923c', 2);
          }
        }
      } else {
        // Stopped column: 0.12s mechanical downward overshoot bounce
        let stopBounceY = 0;
        if (rc.bounceTimer > 0) {
          const bp = 1 - rc.bounceTimer / Math.max(0.01, rc.bounceDuration);
          stopBounceY = Math.round(Math.cos(bp * Math.PI * 1.5) * (1 - bp) * 6.5);
        }

        for (let row = 0; row < 3; row++) {
          const idx = row * 3 + col;
          const held = machine.holds[idx];
          const symId = vis.cells[idx];
          const isWinCell = !machine.spinning && winningCellSet.has(idx);
          const hopY = isWinCell
            ? -Math.round(Math.abs(Math.sin(ui.clock * 16 + idx * 0.8)) * (winLineActive ? 4 : 1.5))
            : 0;
          const cy = ROW_Y0 + row * ROW_H + (held ? 0 : stopBounceY) + hopY;

          drawReelCell(symId, cx, cy, COL_W, ROW_H - 1, {
            held: held,
            isWinCell: isWinCell,
            isReachPair: reachCellSet.has(idx),
            isReachTarget: reachTargetSet.has(idx),
            isChancePair: chancePairSet.has(idx),
            isChanceTarget: chanceTargetSet.has(idx),
            colFlash: colFlash,
          });
        }
      }

      // Register hold click hits on stationary cells
      if (!fc && machine.unlocked && machine.hasSpun && !machine.spinning) {
        for (let row = 0; row < 3; row++) {
          const cellIndex = row * 3 + col;
          const cy = ROW_Y0 + row * ROW_H;
          registerHit('cell_' + cellIndex, cx, cy, COL_W, ROW_H - 1, function () {
            const res = ENGINE.toggleHold(game, machine.id, cellIndex);
            if (!res.ok) {
              if (res.reason === 'max_holds') {
                showToast('고정은 최대 ' + CONFIG.slot.maxHolds + '칸까지 가능합니다.', '#fbbf24');
              } else if (res.reason === 'fever_symbol_unholdable') {
                showToast('피버 그림은 고정할 수 없습니다.', '#fde047');
              } else if (res.reason === 'completed_line_unholdable') {
                showToast('이미 맞은 줄은 통째로 고정할 수 없습니다.', '#fbbf24');
              }
            }
            consumeEngineEvents();
          });
        }
      }
    }

    // Gold vertical column separators between reels
    for (let d = 0; d < 2; d++) {
      const divX = COL_X0 + (d + 1) * COL_W + d * 2;
      drawRect(divX, REEL_WIN_Y, 2, REEL_WIN_H, '#7d5b24');
      drawRect(divX, REEL_WIN_Y, 1, REEL_WIN_H, '#f5cb75');
    }

    // Cylinder depth: top & bottom inner shadows + subtle center highlight band
    const topShades = [
      [0, 3, 'rgba(4, 3, 8, 0.54)'],
      [3, 3, 'rgba(4, 3, 8, 0.34)'],
      [6, 4, 'rgba(4, 3, 8, 0.16)'],
      [10, 4, 'rgba(4, 3, 8, 0.06)'],
    ];
    for (let s = 0; s < topShades.length; s++) {
      ctx.fillStyle = topShades[s][2];
      ctx.fillRect(REEL_WIN_X, REEL_WIN_Y + topShades[s][0], REEL_WIN_W, topShades[s][1]);
      ctx.fillRect(
        REEL_WIN_X,
        REEL_WIN_Y + REEL_WIN_H - topShades[s][0] - topShades[s][1],
        REEL_WIN_W,
        topShades[s][1]
      );
    }
    ctx.fillStyle = 'rgba(255, 248, 220, 0.05)';
    ctx.fillRect(REEL_WIN_X, REEL_CENTER_Y - 12, REEL_WIN_W, 24);

    // Winning line flashing glow overlays (0.5s animated draw-in & flash, then steady pulse)
    if (!machine.spinning && linesToHighlight.length > 0) {
      const flashDur = VFX.winLineFlashDuration || 0.5;
      const elapsed = Math.max(0, flashDur - winLineTimer);
      const drawProg = winLineActive ? Math.min(1, elapsed / 0.15) : 1;
      const blink = winLineActive ? (Math.sin(ui.clock * 38) > -0.2 ? 1 : 0.35) : 0.65 + 0.35 * Math.sin(ui.clock * 14);

      ctx.save();
      for (let li = 0; li < linesToHighlight.length; li++) {
        const cells = linesToHighlight[li].cells;
        const p0 = cellCenters[cells[0]];
        const p1 = cellCenters[cells[1]];
        const p2 = cellCenters[cells[2]];
        const ex = p0.x + (p2.x - p0.x) * drawProg;
        const ey = p0.y + (p2.y - p0.y) * drawProg;

        // Outer golden glow stroke
        ctx.globalAlpha = blink * (winLineActive ? 0.65 : 0.4);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = winLineActive ? 5.5 : 4;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Crisp bright white/gold core line
        ctx.globalAlpha = blink;
        ctx.strokeStyle = winLineActive ? '#ffffff' : '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        if (winLineActive) {
          const pts = [p0, p1, p2];
          ctx.fillStyle = '#ffffff';
          for (let k = 0; k < pts.length; k++) {
            if (drawProg >= k * 0.45) {
              ctx.beginPath();
              ctx.arc(pts[k].x, pts[k].y, 2.4, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
      ctx.restore();
    }

    // End inner reel window clip
    ctx.restore();

    // Chase light bulbs around the reel cabinet bezel
    const bulbMode = machineInFever
      ? 'fever'
      : (!machine.spinning && (linesToHighlight.length > 0 || ui.effects.winFlash > 0)) || isChanceHighlight
      ? 'win'
      : reachActive
      ? 'reach'
      : machine.spinning
      ? 'spin'
      : 'idle';
    drawReelBulbs(bulbMode);

    // Right-edge mechanical pull lever
    drawLever(game, machine, fc);

    // Double-or-nothing or Win/Big/Jackpot/Miss overlays over 3x3 reel (not during feverChance)
    const reelBanner = ui.effects.reelBanner[machine.id];
    const doubleAnim = ui.effects.doubleAnim[machine.id];

    const hideMissOverlayForTut = Boolean(ui.activeTutorial && ui.activeTutorial.id === 3);

    // Dim backdrop behind slot FX & banner boxes
    if (!fc && doubleAnim) {
      ctx.save();
      ctx.fillStyle = 'rgba(12, 9, 20, 0.72)';
      ctx.fillRect(REEL_WIN_X, REEL_WIN_Y, REEL_WIN_W, REEL_WIN_H);
      ctx.restore();
    } else if (!fc && !hideMissOverlayForTut && reelBanner && !machine.spinning && reelBanner.kind === 'miss') {
      ctx.save();
      ctx.fillStyle = 'rgba(10, 8, 16, 0.45)';
      ctx.fillRect(REEL_WIN_X, REEL_WIN_Y, REEL_WIN_W, REEL_WIN_H);
      ctx.restore();
    }

    // Slot FX layer (and looping sunburst behind win banners): above 3x3 reel, below big banner text
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, SLOT_W - 1, H);
    ctx.clip();
    if (!fc && reelBanner && !machine.spinning && reelBanner.kind !== 'miss') {
      const sunScale =
        reelBanner.kind === 'jackpot' ? 1.15 : reelBanner.kind === 'big' ? 1.0 : 0.85;
      drawLoopingFx('sunburst', REEL_CENTER_X, REEL_CENTER_Y, sunScale, 0.92);
    }
    renderFxLayer('slot', machine.id);
    ctx.restore();

    // Regular reach banner over reel window (2+ non-fever reach lines)
    if (reachActive) {
      const pulse = Math.sin(ui.clock * 22) > 0;
      drawRect(
        REEL_CENTER_X - 46,
        REEL_CENTER_Y - 13,
        92,
        26,
        'rgba(124, 25, 12, 0.92)',
        pulse ? '#fde047' : '#fb923c',
        2
      );
      drawText('리치!', REEL_CENTER_X, REEL_CENTER_Y, 15, '#fef08a', 'center', 'bold');
    }

    if (!fc && doubleAnim) {
      if (doubleAnim.phase === 'suspense') {
        const beat = Math.sin(ui.clock * 28);
        const boxW = 98 + Math.round(beat * 4);
        const boxH = 44 + Math.round(beat * 3);
        const bx = Math.round(REEL_CENTER_X - boxW / 2);
        const by = Math.round(REEL_CENTER_Y - boxH / 2);
        drawRect(bx, by, boxW, boxH, '#2e1d08', '#fde047', 2);
        drawText('x' + doubleAnim.targetMultiplier + ' ?', REEL_CENTER_X, REEL_CENTER_Y - 4, 16, '#fef08a', 'center', 'bold');
        drawText('두근두근...', REEL_CENTER_X, REEL_CENTER_Y + 14, 8, '#fdba74', 'center');
      } else if (doubleAnim.success) {
        drawRect(REEL_CENTER_X - 54, REEL_CENTER_Y - 26, 108, 52, 'rgba(66, 38, 4, 0.95)', '#fde047', 2.5);
        drawText('성공! x' + doubleAnim.targetMultiplier, REEL_CENTER_X, REEL_CENTER_Y - 6, 15, '#fde047', 'center', 'bold');
        drawText('보상량 두 배!', REEL_CENTER_X, REEL_CENTER_Y + 13, 8, '#fef9c3', 'center');
      } else {
        drawRect(REEL_CENTER_X - 54, REEL_CENTER_Y - 26, 108, 52, 'rgba(82, 12, 18, 0.95)', '#f87171', 2.5);
        drawText('실패…', REEL_CENTER_X, REEL_CENTER_Y - 6, 16, '#fecaca', 'center', 'bold');
        drawText('보상이 사라졌습니다', REEL_CENTER_X, REEL_CENTER_Y + 13, 8, '#fca5a5', 'center');
      }
    } else if (!fc && reelBanner && !machine.spinning) {
      if (reelBanner.kind === 'miss') {
        if (!hideMissOverlayForTut) {
          drawRect(REEL_CENTER_X - 34, REEL_CENTER_Y - 15, 68, 30, 'rgba(24, 20, 34, 0.92)', '#6b7280', 1.5);
          drawText('꽝', REEL_CENTER_X, REEL_CENTER_Y - 4, 12, '#d1d5db', 'center', 'bold');
          drawText(reelBanner.sub, REEL_CENTER_X, REEL_CENTER_Y + 8, 6.5, '#9ca3af', 'center');
        }
      } else {
        const isJack = reelBanner.kind === 'jackpot';
        const isBig = reelBanner.kind === 'big';
        const bg = isJack
          ? 'rgba(80, 42, 4, 0.94)'
          : isBig
          ? 'rgba(102, 32, 8, 0.93)'
          : 'rgba(30, 22, 48, 0.92)';
        const border = isJack ? '#fef08a' : isBig ? '#fb923c' : '#fde047';
        const textCol = isJack ? '#fef08a' : isBig ? '#fed7aa' : '#fde047';

        // Scale-pop entrance animation (big pop -> slight undershoot -> settle at 1.0)
        const popT = Math.min(1, (reelBanner.elapsed || 0) / 0.22);
        let popScale = 1;
        if (popT < 0.6) {
          const u = popT / 0.6;
          popScale = 1.58 - (1.58 - 0.94) * (1 - Math.pow(1 - u, 2));
        } else {
          const u = (popT - 0.6) / 0.4;
          popScale = 0.94 + 0.06 * u;
        }

        ctx.save();
        ctx.translate(REEL_CENTER_X, REEL_CENTER_Y);
        ctx.scale(popScale, popScale);
        drawRect(-54, -23, 108, 46, bg, border, 2.5);
        drawText(
          reelBanner.text,
          0,
          reelBanner.sub ? -6 : 0,
          isJack ? 18 : 16,
          textCol,
          'center',
          'bold'
        );
        if (reelBanner.sub) {
          drawText(reelBanner.sub, 0, 12, 8, '#fef3c7', 'center');
        }
        ctx.restore();
      }
    }

    // Locked overlay over upper machine reel window
    if (!machine.unlocked) {
      ctx.save();
      ctx.fillStyle = 'rgba(14, 11, 20, 0.78)';
      ctx.fillRect(REEL_WIN_X, REEL_WIN_Y, REEL_WIN_W, REEL_WIN_H);
      ctx.restore();
      drawPadlock(REEL_CENTER_X, REEL_CENTER_Y - 21, '#f5cb75');
      drawText('상급 부적함 잠김', REEL_CENTER_X, REEL_CENTER_Y - 2, 9.5, '#f8e5b6', 'center', 'bold');
      drawText('엽전 ' + machine.unlockCost + '으로 열기', REEL_CENTER_X, REEL_CENTER_Y + 13, 8, '#cfc6dc', 'center');
      drawText('정예 소환 · 강력 주술', REEL_CENTER_X, REEL_CENTER_Y + 26, 7, '#9c91b0', 'center');
    }

    // 3. Fever Status (remaining free spins) OR 3-pip Fever Gauge (y: 160..176)
    if (machineInFever) {
      drawRect(8, 160, 133, 15, '#593607', '#fde047', 1.5);
      const label =
        machine.freeSpinsLeft > 0
          ? '피버! 남은 ' + machine.freeSpinsLeft + '회'
          : '피버! 마지막 회전';
      drawText(label, 74, 168, 9, '#fef08a', 'center', 'bold');
    } else {
      const gaugeMax = game.feverMaxGauge;
      const gauge = game.feverGauge;
      const full = gauge >= gaugeMax;
      const flash = ui.effects.feverGaugeFlash > 0;
      drawText('피버', 10, 168, 8, flash || full ? '#fde047' : '#f5cb75', 'left', 'bold');
      for (let s = 0; s < gaugeMax; s++) {
        const filled = s < gauge;
        const sx = 34 + s * 22;
        drawRect(
          sx,
          163,
          18,
          9,
          filled ? (full ? '#fde047' : '#d97706') : '#1a1411',
          full || flash ? '#fef08a' : '#8c6a32'
        );
      }
      drawText(
        full ? '찬스 확정!' : gauge + '/' + gaugeMax,
        140,
        168,
        8,
        full ? '#fde047' : '#e6d6bc',
        'right',
        full ? 'bold' : 'normal'
      );
    }

    // 4. Machine Upgrade Level (y: 178..192)
    const upgPct = Math.round(machine.upgradeLevel * CONFIG.slot.upgradeBonusPerLevel * 100);
    drawText('강화', 10, 185, 8, '#f5cb75', 'left', 'bold');
    drawRect(32, 181, 62, 7, '#1a1411', '#7d5f2e');
    const upgFill = Math.round((machine.upgradeLevel / CONFIG.slot.maxUpgradeLevel) * 60);
    if (upgFill > 0) {
      drawRect(33, 182, upgFill, 5, '#e5a93c');
    }
    drawText(
      '+' + machine.upgradeLevel + ' (+' + upgPct + '%)',
      140,
      185,
      8,
      '#f5ecd8',
      'right'
    );

    // 5. Action Area (y: 196..266)
    if (fc) {
      drawRect(8, 211, 133, 38, '#3b2408', '#fde047', 1.5);
      const phaseLabel =
        fc.phase === 'announce'
          ? '피버 찬스!'
          : fc.phase === 'slow_stop'
          ? '마지막 열 정지 중…'
          : fc.phase === 'fail'
          ? '아쉽…'
          : fc.phase === 'banner'
          ? '피버 돌입!'
          : fc.phase === 'roulette'
          ? '룰렛 회전 중…'
          : '무료 ' + fc.rouletteResult + '회!';
      drawText(phaseLabel, 74, 230, 10, '#fef08a', 'center', 'bold');
      ctx.restore();
      return;
    }

    if (!machine.unlocked) {
      const canUnlock = ENGINE.canUnlockMachine(game, machine.id).ok;
      const hovered = ui.hoverId === 'btn_unlock';
      drawRect(
        8,
        202,
        133,
        38,
        canUnlock ? (hovered ? '#e0a122' : '#c78c18') : '#211b18',
        canUnlock ? '#fef08a' : '#594832',
        1.5
      );
      drawText(
        '상급 열기 (' + machine.unlockCost + ' 엽전)',
        74,
        221,
        10,
        canUnlock ? '#1a1004' : '#8a7c6a',
        'center',
        'bold'
      );
      registerHit('btn_unlock', 8, 202, 133, 38, function () {
        const res = ENGINE.unlockMachine(game, machine.id);
        if (!res.ok) {
          showToast('엽전이 부족합니다 (' + machine.unlockCost + ' 필요).', '#f87171');
        }
        consumeEngineEvents();
      });
      drawText('언제든 엽전 120으로 개방', 74, 253, 7, '#b5a284', 'center');
      ctx.restore();
      return;
    }

    if (machine.pendingReward) {
      const preview = ENGINE.getPendingRewardPreview(game, machine.id);
      const summaryParts = preview.entries.map(function (entry) {
        if (entry.kind === 'upgrade') return '강화+' + entry.amount;
        if (entry.kind === 'summon') {
          const tierTag =
            entry.tier === 'legend' ? '전설' : entry.tier === 'elite' ? '정예' : '';
          return (tierTag ? tierTag + ' ' : '') + entry.name + ' ' + entry.count + '명';
        }
        if (entry.stored) return entry.name + ' +' + entry.count + '장';
        if (entry.effect === 'coins') return '+' + entry.coins + '엽';
        if (entry.effect === 'heal') return '회복';
        if (entry.effect === 'freezeAll') return '빙결 ' + Number(entry.duration.toFixed(1)) + '초';
        return entry.name + ' ' + entry.damage;
      });
      const summaryText =
        (preview.doubleMultiplier > 1 ? '[x' + preview.doubleMultiplier + '] ' : '') +
        summaryParts.join(' · ');

      drawText(summaryText.slice(0, 22), 74, 201, 8, '#fde047', 'center', 'bold');

      if (isRevealBlockingButtons(machine)) {
        drawRect(8, 214, 133, 36, '#261a10', '#f5cb75', 1);
        drawText(
          isDoubleSuspenseActive(machine.id) ? '두 배 판정 중...' : '당첨 확인 중...',
          74,
          232,
          9,
          '#fef08a',
          'center',
          'bold'
        );
        ctx.restore();
        return;
      }

      const ratio = Math.max(0, Math.min(1, preview.timer / preview.maxTimer));
      drawRect(8, 209, 133, 5, '#1a1411', '#7d5f2e');
      drawRect(9, 210, Math.round(131 * ratio), 3, ratio < 0.3 ? '#f87171' : '#f5cb75');

      const acceptHover = ui.hoverId === 'btn_accept';
      if (!drawUiPlate('btnGold', 8, 217, 64, 27, acceptHover)) {
        drawRect(8, 217, 64, 27, acceptHover ? '#c98e1b' : '#a87414', '#fef08a', 1.5);
      }
      drawText('받기', 40, 227, 9, '#ffffff', 'center', 'bold');
      drawText('Enter', 40, 237, 7, '#fef3c7', 'center');
      registerHit('btn_accept', 8, 217, 64, 27, function () {
        ENGINE.acceptReward(game, machine.id);
        consumeEngineEvents();
      });

      const canDouble = preview.canDouble;
      const doubleHover = ui.hoverId === 'btn_double';
      if (!canDouble || !drawUiPlate('btnRed', 77, 217, 64, 27, doubleHover)) {
        drawRect(
          77,
          217,
          64,
          27,
          canDouble ? (doubleHover ? '#bd2d22' : '#9e241b') : '#211b18',
          canDouble ? '#f5cb75' : '#594832',
          1.5
        );
      }
      drawText(
        canDouble ? '두 배 도전' : '최대 x8',
        109,
        227,
        9,
        canDouble ? '#ffffff' : '#8a7c6a',
        'center',
        'bold'
      );
      drawText(
        canDouble ? 'D (50%)' : '받기만 가능',
        109,
        237,
        7,
        canDouble ? '#fde68a' : '#6e6253',
        'center'
      );
      if (canDouble) {
        registerHit('btn_double', 77, 217, 64, 27, function () {
          ENGINE.doubleReward(game, machine.id);
          consumeEngineEvents();
        });
      }

      const spinCheck = ENGINE.canSpin(game, machine.id);
      const spinHover = ui.hoverId === 'btn_spin_auto';
      const spinCost = ENGINE.getSpinCost(game, machine.id);
      drawRect(
        8,
        248,
        133,
        17,
        spinCheck.ok ? (spinHover ? '#3d2a1b' : '#291d14') : '#1c1714',
        spinCheck.ok ? '#997336' : '#4a3c2a'
      );
      drawText(
        '바로 당기기 (' + (spinCost === 0 ? '무료' : spinCost + '엽전') + ' · 자동받기)',
        74,
        257,
        7,
        spinCheck.ok ? '#f3e5c8' : '#786b5b',
        'center'
      );
      registerHit('btn_spin_auto', 8, 248, 133, 17, function () {
        const res = ENGINE.spin(game, machine.id);
        if (!res.ok && res.reason === 'insufficient_coins') {
          showToast('엽전이 부족합니다.', '#f87171');
        }
        consumeEngineEvents();
      });
      ctx.restore();
      return;
    }

    if (isDoubleSuspenseActive(machine.id)) {
      drawRect(8, 214, 133, 36, '#261a10', '#f87171', 1);
      drawText('두 배 판정 중...', 74, 232, 9, '#fef08a', 'center', 'bold');
      ctx.restore();
      return;
    }

    const holdCount = ENGINE.getHoldCount(machine);
    const spinCost = ENGINE.getSpinCost(game, machine.id);
    const spinCheck = ENGINE.canSpin(game, machine.id);

    if (machine.spinning) {
      drawText(
        reachActive
          ? '리치! 마지막 열 회전 중...'
          : machine.spinWasFever
          ? '피버 고속 회전!'
          : '릴 회전 중...',
        74,
        202,
        8,
        reachActive ? '#fb923c' : '#fde047',
        'center',
        'bold'
      );
    } else if (machineInFever) {
      drawText('피버: 무료 · 확정 당첨 · 즉시 지급', 74, 202, 7, '#fde047', 'center', 'bold');
    } else if (!machine.hasSpun) {
      drawText('첫 당기기 후 칸 고정 가능', 74, 202, 7, '#cbbba0', 'center');
    } else if (holdCount > 0) {
      const extra = spinCost - machine.baseCost;
      drawText(
        '고정 ' + holdCount + '/' + CONFIG.slot.maxHolds + ' (+' + extra + ' 엽전)',
        74,
        202,
        8,
        '#fde047',
        'center'
      );
    } else {
      drawText('릴 칸 눌러 고정 (최대 4칸)', 74, 202, 7, '#cbbba0', 'center');
    }

    const spinHover = ui.hoverId === 'btn_spin';
    const btnFill = machine.spinning
      ? '#362210'
      : spinCheck.ok
      ? machineInFever
        ? spinHover
          ? '#f5b935'
          : '#e09f1f'
        : spinHover
        ? '#b83423'
        : '#9e2a1c'
      : '#211b18';
    const btnStroke = machine.spinning
      ? reachActive
        ? '#fb923c'
        : '#d99f3b'
      : spinCheck.ok
      ? machineInFever
        ? '#fef08a'
        : '#f5cb75'
      : '#594832';

    drawRect(8, 211, 133, 38, btnFill, btnStroke, 1.5);

    if (machine.spinning) {
      const prog = Math.min(1, Math.max(0, machine.spinElapsed / Math.max(0.01, machine.spinDuration)));
      drawRect(10, 243, Math.round(129 * prog), 4, reachActive ? '#fb923c' : '#facc15');
      drawText(reachActive ? '리치!!' : '회전 중...', 74, 228, 11, '#fef3c7', 'center', 'bold');
    } else {
      drawText(
        machineInFever ? '무료 당기기' : '당기기  ' + spinCost + ' 엽전',
        74,
        226,
        11,
        spinCheck.ok ? (machineInFever ? '#1f1204' : '#fef3c7') : '#8a7c6a',
        'center',
        'bold'
      );
      drawText(
        machineInFever ? 'Space (남은 ' + machine.freeSpinsLeft + '회)' : 'Space',
        74,
        241,
        7,
        spinCheck.ok ? (machineInFever ? '#4a3306' : '#f5cb75') : '#6e6253',
        'center'
      );
    }

    registerHit('btn_spin', 8, 211, 133, 38, function () {
      const res = ENGINE.spin(game, machine.id);
      if (!res.ok && res.reason === 'insufficient_coins') {
        showToast('엽전이 부족합니다 (' + spinCost + ' 필요).', '#f87171');
      }
      consumeEngineEvents();
    });

    ctx.restore();
  }

  function renderBattlefield(game) {
    const bx0 = SLOT_W;
    const bw = CONFIG.screen.battleWidth;
    const themeStage = getThemeStageForGame(game);
    const stageCfg = META.getStageConfig(themeStage) || CONFIG.stages[0];
    const bgKey = ui.effects.currentBgId || (stageCfg && stageCfg.bgId) || 'nightRoad';
    const bgImg = assets.bg[bgKey] || assets.bg.nightRoad;
    const hasBg = isImageReady(bgImg);

    // Battlefield-only damped screen shake (slot panel & HUD bars stay steady; pauses during feverChance)
    let shakeX = 0;
    let shakeY = 0;
    const bs = ui.effects.battleShake;
    if (!game.feverChance && !ui.activeTutorial && bs.timer > 0 && bs.maxTimer > 0) {
      const mag = bs.intensity * (bs.timer / bs.maxTimer);
      shakeX = Math.round(Math.sin(ui.effects.battleClock * 73) * mag);
      shakeY = Math.round(Math.cos(ui.effects.battleClock * 89) * mag * 0.72);
    }

    // Clip entire battlefield scene (bg, castle, units, projectiles, battle FX, lightning flash)
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx0, BATTLE_TOP, bw, BATTLE_H);
    ctx.clip();

    if (shakeX !== 0 || shakeY !== 0) {
      ctx.translate(shakeX, shakeY);
    }

    const pad = 10;
    const bgTrans = ui.effects.bgTransition;
    if (bgTrans && bgTrans.elapsed < bgTrans.duration) {
      const fromImg = assets.bg[bgTrans.fromBgId] || bgImg;
      const toImg = assets.bg[bgTrans.toBgId] || bgImg;
      const blendAlpha = Math.max(0, Math.min(1, bgTrans.elapsed / Math.max(0.01, bgTrans.duration)));
      if (isImageReady(fromImg)) {
        drawCoverImage(fromImg, bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, BATTLE_H + pad * 2);
      }
      if (isImageReady(toImg)) {
        ctx.save();
        ctx.globalAlpha = blendAlpha;
        drawCoverImage(toImg, bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, BATTLE_H + pad * 2);
        ctx.restore();
      }
    } else if (hasBg) {
      drawCoverImage(bgImg, bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, BATTLE_H + pad * 2);
    } else {
      drawRect(bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, 108 + pad, '#1a2033');
      ctx.fillStyle = '#232a42';
      ctx.beginPath();
      ctx.moveTo(bx0 - pad, 134);
      ctx.lineTo(bx0 + 65, 90);
      ctx.lineTo(bx0 + 140, 124);
      ctx.lineTo(bx0 + 225, 82);
      ctx.lineTo(bx0 + 305, 118);
      ctx.lineTo(bx0 + bw + pad, 102);
      ctx.lineTo(bx0 + bw + pad, 134);
      ctx.closePath();
      ctx.fill();

      drawRect(bx0 - pad, 134, bw + pad * 2, 112 + pad, '#27312a');
      drawRect(bx0 - pad, 134, bw + pad * 2, 2, '#3a4a3f');
      drawRect(
        bx0 - pad,
        Math.round(ROAD_TOP_Y - 4),
        bw + pad * 2,
        Math.round(ROAD_BOTTOM_Y - ROAD_TOP_Y + 8),
        '#3b372c'
      );
    }

    // Stage temporary color tint over base background (stages 2..5)
    if (stageCfg && stageCfg.bgTint) {
      ctx.fillStyle = stageCfg.bgTint;
      ctx.fillRect(bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, BATTLE_H + pad * 2);
    }

    // 3-phase sky tint (waves 1-3 dusk -> 4-7 night -> 8-10 dawn, blended over 3.0s)
    if (!ui.effects.sky) {
      initSkyForStage(game.stage, game.wave, game.mode);
    }
    const skyCur = ui.effects.sky && ui.effects.sky.current;
    if (skyCur && skyCur.a > 0.001) {
      ctx.fillStyle =
        'rgba(' +
        Math.round(skyCur.r) +
        ',' +
        Math.round(skyCur.g) +
        ',' +
        Math.round(skyCur.b) +
        ',' +
        skyCur.a.toFixed(3) +
        ')';
      ctx.fillRect(bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, BATTLE_H + pad * 2);
    }

    const stopX = battleXToCanvas(CONFIG.battle.allyMaxX);
    ctx.save();
    ctx.strokeStyle = hasBg ? 'rgba(255, 248, 220, 0.22)' : 'rgba(255, 255, 255, 0.14)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(stopX, Math.round(ROAD_TOP_Y - 2));
    ctx.lineTo(stopX, Math.round(ROAD_BOTTOM_Y + 2));
    ctx.stroke();
    ctx.restore();

    const castleHit = ui.effects.castleFlash > 0;
    const castleImg = assets.bg.castle;
    const castleCfg = CONFIG.assets && CONFIG.assets.bg && CONFIG.assets.bg.castle;
    if (isImageReady(castleImg)) {
      const targetH = castleCfg ? castleCfg.height : 120;
      const offsetX = castleCfg ? castleCfg.offsetX : -34;
      const bottomY = Math.round(ROAD_BOTTOM_Y) + (castleCfg ? castleCfg.bottomOffsetY : 0);
      const topY = bottomY - targetH;
      const fullW = targetH * (castleImg.naturalWidth / castleImg.naturalHeight);
      const cropLeftLogical = Math.max(0, -offsetX);
      const visibleW = Math.max(1, fullW - cropLeftLogical);
      const sx = (cropLeftLogical / fullW) * castleImg.naturalWidth;
      const sw = castleImg.naturalWidth - sx;
      const dx = bx0 + Math.max(0, offsetX);

      ctx.save();
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = true;
      if (castleHit) {
        ctx.filter = 'sepia(1) saturate(6) hue-rotate(-50deg) brightness(1.35)';
      }
      ctx.drawImage(castleImg, sx, 0, sw, castleImg.naturalHeight, dx, topY, visibleW, targetH);
      if (castleHit) {
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.38;
        ctx.drawImage(castleImg, sx, 0, sw, castleImg.naturalHeight, dx, topY, visibleW, targetH);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      ctx.imageSmoothingEnabled = prevSmooth;
      ctx.restore();
    } else {
      const castleFill = castleHit ? '#dc2626' : hasBg ? '#3d4559' : '#64748b';
      const castleStroke = castleHit ? '#fca5a5' : hasBg ? '#7c89a6' : '#cbd5e1';
      const merlonFill = castleHit ? '#ef4444' : hasBg ? '#525d75' : '#94a3b8';
      const cBottom = Math.round(ROAD_BOTTOM_Y) + 4;
      const cTop = cBottom - 84;
      drawRect(bx0, cTop, 16, 84, castleFill, castleStroke);
      for (let y = cTop + 2; y <= cBottom - 10; y += 16) {
        drawRect(bx0 + 13, y, 4, 9, merlonFill);
      }
      drawRect(bx0 + 4, cBottom - 30, 10, 24, '#2a1c15', '#78553b');
      drawText('성', bx0 + 8, cTop + 28, 9, '#f1f5f9', 'center', 'bold');
    }

    const drawUnits = [];
    for (let i = 0; i < game.allies.length; i++) {
      const a = game.allies[i];
      drawUnits.push({ side: 'ally', unit: a, y: laneToCanvasY(a.laneOffset) });
    }
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i];
      drawUnits.push({ side: 'enemy', unit: e, y: laneToCanvasY(e.laneOffset) });
    }
    drawUnits.sort(function (a, b) {
      if (a.y !== b.y) return a.y - b.y;
      return a.unit.id - b.unit.id;
    });

    const pausedByChance = Boolean(game.feverChance);
    const enemiesFrozen = game.freezeTimer > 1e-6;

    for (let i = 0; i < drawUnits.length; i++) {
      const item = drawUnits[i];
      const u = item.unit;
      const isUnitFrozen = enemiesFrozen && item.side === 'enemy';
      const isBossUnit = item.side === 'enemy' && Boolean(u.isBoss || isBossEnemyType(u.type));
      const footY = item.y;
      const flashing = Boolean(ui.effects.hitUnits[u.id]);
      const atkState = isUnitFrozen ? null : ui.effects.attackUnits[u.id];
      const isAttacking = Boolean(atkState);
      let lungeX = 0;
      if (atkState) {
        const atkElapsed = atkState.maxTimer - atkState.timer;
        const lungeDur = atkState.lungeDur || 0.15;
        if (atkElapsed < lungeDur) {
          lungeX = Math.round(atkState.dir * 3 * (1 - atkElapsed / lungeDur));
        }
      }
      const isMoving =
        !pausedByChance && !isUnitFrozen && !isAttacking && Boolean(ui.effects.unitMoving[u.id]);

      let animFrameIdx = 0; // 0 = walkA, 1 = walkB, 2 = attack
      let walkBobY = 0;
      let breatheY = 0;
      if (isUnitFrozen) {
        animFrameIdx = 0;
      } else if (isAttacking) {
        animFrameIdx = 2;
      } else if (isMoving) {
        const speed = Math.max(8, u.speed || 26);
        const stepPeriod = 0.32 * (26 / speed);
        const phaseOffset = ((u.id * 37) % 100) / 100;
        const walkPhase = (ui.effects.battleClock / stepPeriod + phaseOffset) % 1;
        animFrameIdx = walkPhase < 0.5 ? 0 : 1;
        walkBobY = animFrameIdx === 1 ? -1 : 0;
      } else {
        animFrameIdx = 0;
        breatheY = Math.sin(ui.effects.battleClock * 2.4 + u.id * 1.3) * 0.5;
      }

      const ux = battleUnitXToCanvas(u.x, u.id) + lungeX;
      const anim = getUnitAnim(u.type);
      const sprite = anim ? null : getUnitSprite(u.type);

      if (anim || sprite) {
        const unitH = anim ? anim.height : sprite.height;
        const bodyW = anim
          ? unitH * 0.88
          : unitH * (sprite.img.naturalWidth / sprite.img.naturalHeight);
        const topY = footY - unitH + walkBobY - Math.round(breatheY);

        // Ground shadow oval under feet
        drawOval(
          ux,
          footY - 0.5,
          Math.max(6, bodyW * 0.34),
          Math.max(2, unitH * 0.09),
          'rgba(0, 0, 0, 0.42)'
        );

        // Frost ring under frozen enemies
        if (isUnitFrozen) {
          drawOval(
            ux,
            footY - 0.5,
            Math.max(8, bodyW * 0.44),
            3.4,
            'rgba(56, 189, 248, 0.35)',
            '#7dd3fc',
            1.2
          );
        }

        // Elite / Legend tier indicator oval under feet
        if (item.side === 'ally' && u.tier === 'elite') {
          drawOval(
            ux,
            footY - 0.5,
            Math.max(8, bodyW * 0.42),
            3.2,
            'rgba(253, 224, 71, 0.25)',
            '#fde047',
            1.2
          );
        } else if (item.side === 'ally' && u.tier === 'legend') {
          drawOval(
            ux,
            footY - 0.5,
            Math.max(9, bodyW * 0.48),
            3.6,
            'rgba(56, 189, 248, 0.32)',
            '#38bdf8',
            1.5
          );
        }

        // Character sprite (3-frame anim anchored at foot, or static sprite fallback)
        ctx.save();
        ctx.translate(ux, footY + walkBobY);
        const flipX = anim ? anim.flipX : sprite.flipX;
        const scaleY = breatheY !== 0 ? (unitH + breatheY) / unitH : 1;
        if (flipX || scaleY !== 1) {
          ctx.scale(flipX ? -1 : 1, scaleY);
        }
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;

        if (anim) {
          const sc = anim.height / anim.bodyH;
          const sx = animFrameIdx * anim.frameW;
          const dx = -anim.anchorX * sc;
          const dy = -anim.anchorY * sc;
          const dw = anim.frameW * sc;
          const dh = anim.frameH * sc;
          if (flashing) {
            ctx.filter = 'brightness(3.2)';
          } else if (isUnitFrozen) {
            ctx.filter = 'hue-rotate(155deg) saturate(1.4) brightness(1.15)';
          }
          ctx.drawImage(anim.img, sx, 0, anim.frameW, anim.frameH, dx, dy, dw, dh);
          if (flashing) {
            ctx.filter = 'none';
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.72;
            ctx.drawImage(anim.img, sx, 0, anim.frameW, anim.frameH, dx, dy, dw, dh);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
          }
        } else {
          const drawH = sprite.height;
          const drawW = drawH * (sprite.img.naturalWidth / sprite.img.naturalHeight);
          if (flashing) {
            ctx.filter = 'brightness(3.2)';
          } else if (isUnitFrozen) {
            ctx.filter = 'hue-rotate(155deg) saturate(1.4) brightness(1.15)';
          }
          ctx.drawImage(sprite.img, -drawW / 2, -drawH, drawW, drawH);
          if (flashing) {
            ctx.filter = 'none';
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.72;
            ctx.drawImage(sprite.img, -drawW / 2, -drawH, drawW, drawH);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
          }
        }
        ctx.imageSmoothingEnabled = prevSmooth;
        ctx.restore();

        // Small overhead tier marker for elite / legend allies
        const hasTierPip = item.side === 'ally' && u.tier !== 'normal';
        if (hasTierPip) {
          const pipColor = u.tier === 'legend' ? '#38bdf8' : '#fde047';
          drawRect(ux - 2, topY - 4, 4, 3, pipColor, '#14111d', 0.5);
        }

        // Crisp frost crystal glint overlay for frozen enemies (visible even if ctx.filter is ignored)
        if (isUnitFrozen) {
          ctx.save();
          ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
          const glY = Math.round(footY - unitH * 0.55);
          ctx.fillRect(ux - Math.round(bodyW * 0.28), glY - 1, 2, 2);
          ctx.fillRect(ux + Math.round(bodyW * 0.22), glY + 3, 2, 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
          ctx.fillRect(Math.round(ux - bodyW * 0.34), Math.round(topY + 2), Math.round(bodyW * 0.68), Math.max(4, Math.round(unitH - 3)));
          ctx.restore();
        }

        // HP bar above head
        if (u.hp < u.maxHp || isBossUnit) {
          const hpW = isBossUnit ? 32 : Math.max(14, Math.min(24, Math.round(bodyW * 0.72)));
          const hpH = isBossUnit ? 3 : 2;
          const hpY = Math.round(topY - (hasTierPip ? 9 : 5));
          const ratio = Math.max(0, u.hp / u.maxHp);
          const hpColor = item.side === 'ally' ? '#4ade80' : '#ef4444';
          drawRect(ux - Math.floor(hpW / 2), hpY, hpW, hpH, '#111827');
          drawRect(ux - Math.floor(hpW / 2), hpY, Math.ceil(hpW * ratio), hpH, hpColor);
        }
      } else if (item.side === 'ally') {
        const cfg =
          u.type === 'grunt'
            ? CONFIG.consolationUnits.grunt
            : CONFIG.symbols[u.type];
        const size =
          u.type === 'grunt'
            ? 8
            : u.tier === 'legend'
            ? 14
            : u.tier === 'elite'
            ? 12
            : 10;
        const half = Math.floor(size / 2);
        const topY = footY - size + walkBobY;
        const border =
          u.tier === 'legend'
            ? '#38bdf8'
            : u.tier === 'elite'
            ? '#fde047'
            : '#e2e8f0';

        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(ux - half, footY - 1, size, 3);

        drawRect(
          ux - half,
          topY,
          size,
          size,
          flashing ? '#ffffff' : cfg.color,
          border,
          u.tier === 'normal' ? 1 : 1.5
        );
        drawText(
          u.short,
          ux,
          topY + size / 2 + 0.5,
          size >= 12 ? 9 : 7,
          flashing ? '#111111' : cfg.textColor,
          'center',
          'bold'
        );

        if (u.hp < u.maxHp) {
          const hpW = size + 2;
          const ratio = Math.max(0, u.hp / u.maxHp);
          drawRect(ux - Math.floor(hpW / 2), topY - 4, hpW, 2, '#1f2937');
          drawRect(ux - Math.floor(hpW / 2), topY - 4, Math.ceil(hpW * ratio), 2, '#4ade80');
        }
      } else {
        const eCfg = CONFIG.enemies[u.type];
        const size = eCfg.size;
        const half = Math.floor(size / 2);
        const topY = footY - size + walkBobY;

        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(ux - half, footY - 1, size, 3);

        drawRect(
          ux - half,
          topY,
          size,
          size,
          flashing ? '#ffffff' : isUnitFrozen ? '#38bdf8' : eCfg.color,
          isUnitFrozen ? '#e0f2fe' : isBossUnit ? '#fde047' : '#fca5a5',
          isBossUnit ? 2 : 1
        );
        drawText(
          u.short,
          ux,
          topY + size / 2 + 0.5,
          isBossUnit ? 12 : 8,
          flashing || isUnitFrozen ? '#082032' : eCfg.textColor,
          'center',
          'bold'
        );

        if (u.hp < u.maxHp || isBossUnit) {
          const hpW = isBossUnit ? 28 : size + 2;
          const ratio = Math.max(0, u.hp / u.maxHp);
          drawRect(ux - Math.floor(hpW / 2), topY - 5, hpW, 3, '#1f2937');
          drawRect(ux - Math.floor(hpW / 2), topY - 5, Math.ceil(hpW * ratio), 3, '#ef4444');
        }
      }
    }

    // 0.1s white silhouette flash for dying units right before poof
    drawDyingUnits();

    for (let i = 0; i < ui.effects.projectiles.length; i++) {
      const p = ui.effects.projectiles[i];
      const maxT = Math.max(0.01, p.maxTimer);
      const prog = Math.max(0, Math.min(1, 1 - p.timer / maxT));
      ctx.save();
      if (p.kind === 'cannonball') {
        const arcH = p.arcHeight || 20;
        const cx = p.x1 + (p.x2 - p.x1) * prog;
        const cy = p.y1 + (p.y2 - p.y1) * prog - Math.sin(prog * Math.PI) * arcH;
        // Smoke & ember trail along the parabolic arc
        for (let tStep = 1; tStep <= 3; tStep++) {
          const tp = Math.max(0, prog - tStep * 0.11);
          const tx0 = p.x1 + (p.x2 - p.x1) * tp;
          const ty0 = p.y1 + (p.y2 - p.y1) * tp - Math.sin(tp * Math.PI) * arcH;
          ctx.globalAlpha = Math.max(0, 0.45 - tStep * 0.12);
          ctx.fillStyle = tStep === 1 ? '#fb923c' : '#94a3b8';
          ctx.beginPath();
          ctx.arc(tx0, ty0, Math.max(1, 2.3 - tStep * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#1f2937';
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(Math.round(cx - 1), Math.round(cy - 1), 1.5, 1.5);
      } else if (p.kind === 'orb') {
        const tailP = Math.max(0, prog - 0.35);
        const hx = p.x1 + (p.x2 - p.x1) * prog;
        const hy = p.y1 + (p.y2 - p.y1) * prog;
        const tx0 = p.x1 + (p.x2 - p.x1) * tailP;
        const ty0 = p.y1 + (p.y2 - p.y1) * tailP;
        ctx.globalAlpha = Math.max(0.25, p.timer / maxT);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tx0, ty0);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(hx, hy, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = p.tipColor || '#ffffff';
        ctx.beginPath();
        ctx.arc(hx, hy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Travelling arrow shaft + bright arrowhead tip (archer, ghostArcher, etc.)
        const dx = p.x2 - p.x1;
        const dy = p.y2 - p.y1;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / dist;
        const uy = dy / dist;
        const shaftLen = Math.min(14, dist * 0.48);
        const hx = p.x1 + dx * prog;
        const hy = p.y1 + dy * prog;
        const tx0 = hx - ux * shaftLen;
        const ty0 = hy - uy * shaftLen;
        ctx.globalAlpha = Math.max(0.35, Math.min(1, (p.timer / maxT) * 1.4));
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tx0, ty0);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        // Crisp arrowhead
        const px = -uy;
        const py = ux;
        ctx.fillStyle = p.tipColor || '#ffffff';
        ctx.beginPath();
        ctx.moveTo(hx + ux * 2, hy + uy * 2);
        ctx.lineTo(hx - ux * 2.5 + px * 2, hy - uy * 2.5 + py * 2);
        ctx.lineTo(hx - ux * 2.5 - px * 2, hy - uy * 2.5 - py * 2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Battle FX layer: above units & projectiles, below floating numbers, clipped to battlefield
    renderFxLayer('battle', null, !game.feverChance);

    if (enemiesFrozen) {
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fillRect(bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, BATTLE_H + pad * 2);
      ctx.restore();
    }

    if (ui.effects.lightningTimer > 0) {
      const alpha = ui.effects.lightningTimer / 0.42;
      ctx.save();
      ctx.globalAlpha = alpha * 0.3;
      drawRect(bx0 - pad, BATTLE_TOP - pad, bw + pad * 2, BATTLE_H + pad * 2, '#38bdf8');
      ctx.restore();
    }

    // End battlefield clip & shake transform
    ctx.restore();

    // Battlefield perimeter frost border while enemies are frozen (stays steady on all 4 edges)
    if (enemiesFrozen) {
      const frostPulse = 0.72 + 0.28 * Math.sin(ui.effects.battleClock * 6);
      const borderCol = (VFX.colors && VFX.colors.freezeBorder) || '#7dd3fc';
      ctx.save();
      ctx.globalAlpha = frostPulse;
      drawRect(bx0, BATTLE_TOP, bw, 3, borderCol);
      drawRect(bx0, BATTLE_BOTTOM - 3, bw, 3, borderCol);
      drawRect(bx0, BATTLE_TOP, 3, BATTLE_H, borderCol);
      drawRect(bx0 + bw - 3, BATTLE_TOP, 3, BATTLE_H, borderCol);
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx0 + 3.5, BATTLE_TOP + 3.5, bw - 7, BATTLE_H - 7);
      ctx.restore();
    }

    // Red battlefield edge flashes during boss spawn warning (3 pulses)
    if (ui.effects.bossWarning && !game.feverChance) {
      const bwWarn = ui.effects.bossWarning;
      const wp = Math.min(1, bwWarn.elapsed / Math.max(0.01, bwWarn.duration));
      const pulse = Math.abs(Math.sin(wp * Math.PI * (bwWarn.flashes || 3)));
      const redCol = (VFX.colors && VFX.colors.bossWarningEdge) || '#ef4444';
      ctx.save();
      ctx.globalAlpha = pulse * 0.72;
      drawRect(bx0, BATTLE_TOP, bw, 5, redCol);
      drawRect(bx0, BATTLE_BOTTOM - 5, bw, 5, redCol);
      drawRect(bx0, BATTLE_TOP, 5, BATTLE_H, redCol);
      drawRect(bx0 + bw - 5, BATTLE_TOP, 5, BATTLE_H, redCol);
      ctx.globalAlpha = pulse * 0.2;
      drawRect(bx0 + 5, BATTLE_TOP + 5, bw - 10, BATTLE_H - 10, redCol);
      ctx.restore();
    }

    // Compact Stage Name badge (top-left of battlefield) & Freeze countdown + bar (top-right)
    const stageBadgeLabel =
      game.mode === 'endless'
        ? (CONFIG.endless && CONFIG.endless.name) || '끝없는 밤'
        : game.stage + '. ' + game.stageName;
    drawRect(
      bx0 + 6,
      BATTLE_TOP + 2,
      86,
      13,
      'rgba(18, 13, 10, 0.78)',
      game.mode === 'endless' ? '#a855f7' : '#8f6b32'
    );
    drawText(
      stageBadgeLabel,
      bx0 + 11,
      BATTLE_TOP + 8.5,
      7.5,
      game.mode === 'endless' ? '#e9d5ff' : '#f5e4bc',
      'left',
      'bold'
    );

    if (enemiesFrozen) {
      const fBoxW = 76;
      const fBoxX = bx0 + bw - fBoxW - 6;
      const fBoxY = BATTLE_TOP + 2;
      const maxDur = Math.max(game.freezeTimer, ui.effects.freezeMaxDuration || 3);
      const fRatio = Math.max(0, Math.min(1, game.freezeTimer / Math.max(0.1, maxDur)));
      drawRect(fBoxX, fBoxY, fBoxW, 14, 'rgba(8, 34, 58, 0.90)', '#7dd3fc');
      drawText(
        '빙결 ' + game.freezeTimer.toFixed(1) + '초',
        fBoxX + fBoxW / 2,
        fBoxY + 5.5,
        7,
        '#e0f2fe',
        'center',
        'bold'
      );
      drawRect(fBoxX + 3, fBoxY + 10, fBoxW - 6, 3, '#0c4a6e');
      drawRect(
        fBoxX + 3,
        fBoxY + 10,
        Math.round((fBoxW - 6) * fRatio),
        3,
        (VFX.colors && VFX.colors.freezeBar) || '#38bdf8'
      );
    }

    // Front-most living boss HP bar below stage name badge
    let frontBoss = null;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i];
      if (e.isBoss && e.hp > 0) {
        if (!frontBoss || e.x < frontBoss.x) {
          frontBoss = e;
        }
      }
    }
    if (frontBoss) {
      const bbX = bx0 + 6;
      const bbY = BATTLE_TOP + 17;
      const bbW = bw - 12;
      const bbH = 15;
      const bossRatio = Math.max(0, Math.min(1, frontBoss.hp / Math.max(1, frontBoss.maxHp)));
      drawRect(bbX, bbY, bbW, bbH, 'rgba(22, 10, 14, 0.90)', '#b91c1c', 1);
      drawRect(bbX + 3, bbY + 3, 30, 9, '#991b1b');
      drawText('우두머리', bbX + 18, bbY + 7.5, 6.2, '#fef08a', 'center', 'bold');
      drawText(frontBoss.name, bbX + 37, bbY + 7.5, 7.5, '#fef08a', 'left', 'bold');
      const barX = bbX + 96;
      const barW = bbW - 158;
      const barY = bbY + 4;
      drawRect(barX, barY, barW, 7, '#261215', '#7f1d1d', 0.8);
      const fillW = Math.round((barW - 2) * bossRatio);
      if (fillW > 0) {
        drawRect(
          barX + 1,
          barY + 1,
          fillW,
          5,
          (VFX.colors && VFX.colors.bossHpFill) || '#dc2626'
        );
        drawRect(barX + 1, barY + 1, fillW, 2, '#f87171');
      }
      drawText(
        Math.ceil(frontBoss.hp) + '/' + Math.ceil(frontBoss.maxHp),
        bbX + bbW - 5,
        bbY + 7.5,
        7,
        '#fecaca',
        'right',
        'bold'
      );
    }

    // Charm storage tray bar directly below battlefield (y: 220..248, 4 slots: Q/W/E/R)
    drawRect(bx0, CHARM_BAR_TOP, bw, CHARM_BAR_H, '#18120e');
    drawRect(bx0, CHARM_BAR_TOP, bw, 1, '#9e7838');
    const charmSlots = (CONFIG.charms && CONFIG.charms.slots) || [];
    const charmCooldownMax = (CONFIG.charms && CONFIG.charms.cooldown) || 0.4;
    for (let si = 0; si < charmSlots.length; si++) {
      const slot = charmSlots[si];
      if (!isCharmInLoadout(game, slot.symbolId)) {
        continue;
      }
      const sym = CONFIG.symbols[slot.symbolId];
      if (!sym) continue;
      const rect = getCharmSlotRect(si);
      const count = (game.charms && game.charms[slot.symbolId]) || 0;
      const cd = (game.charmCooldowns && game.charmCooldowns[slot.symbolId]) || 0;
      const flashTimer = ui.effects.charmFlash[slot.symbolId] || 0;
      const useCheck = ENGINE.canUseCharm(game, slot.symbolId);
      const hitId = 'charm_' + slot.symbolId;
      const hovered = ui.hoverId === hitId;
      const hasAny = count > 0;
      const ready = hasAny && useCheck.ok;

      const bg = !hasAny
        ? '#120e0b'
        : ready
        ? hovered
          ? '#3d2a18'
          : '#2b1e12'
        : '#1e1712';
      const border =
        flashTimer > 0
          ? '#fef08a'
          : !hasAny
          ? '#3d3124'
          : ready
          ? hovered
            ? '#fef08a'
            : '#d4a349'
          : '#6b5434';

      drawRect(rect.x, rect.y, rect.w, rect.h, bg, border, flashTimer > 0 || ready ? 1.5 : 1);

      if (flashTimer > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.45, (flashTimer / 0.45) * 0.45);
        drawRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, '#fde047');
        ctx.restore();
      }

      ctx.save();
      if (!hasAny) {
        ctx.globalAlpha = 0.46;
      }

      // Charm icon
      const iconX = rect.x + 3;
      const iconY = rect.y + 2;
      const iconImg = getSymbolImage(slot.symbolId);
      if (iconImg) {
        drawRect(iconX, iconY, 18, 18, '#141a2b', hasAny ? '#8f6b32' : '#3a3026');
        drawFittedImage(iconImg, iconX, iconY, 18, 18, 1);
      } else {
        drawRect(iconX, iconY, 18, 18, sym.color, '#120e0b');
        drawText(sym.short, iconX + 9, iconY + 9, 9, sym.textColor, 'center', 'bold');
      }

      // Key badge on top-left corner of icon
      drawRect(rect.x + 1, rect.y + 1, 9, 9, hasAny ? '#fde047' : '#2f261e');
      drawText(
        slot.key,
        rect.x + 5.5,
        rect.y + 5.5,
        6.5,
        hasAny ? '#1a1004' : '#9c8f7d',
        'center',
        'bold'
      );

      // Charm name & sub-status
      drawText(
        sym.name,
        rect.x + 24,
        rect.y + 7.5,
        7.5,
        hasAny ? '#f8f2e4' : '#8a7c6a',
        'left',
        'bold'
      );
      const subText = !hasAny
        ? '보관 0'
        : cd > 1e-6
        ? '대기…'
        : useCheck.reason === 'no_enemies'
        ? '적 없음'
        : '사용';
      drawText(
        subText,
        rect.x + 24,
        rect.y + 16,
        6.5,
        ready ? '#86efac' : '#a8967c',
        'left'
      );

      // Remaining count on right
      drawText(
        count + '장',
        rect.x + rect.w - 4,
        rect.y + 11.5,
        8.5,
        hasAny ? '#fde047' : '#6e6253',
        'right',
        'bold'
      );

      ctx.restore();

      // Reuse cooldown bar along bottom edge
      if (cd > 1e-6) {
        const cdRatio = Math.max(0, Math.min(1, cd / charmCooldownMax));
        drawRect(
          rect.x + 1,
          rect.y + rect.h - 3,
          Math.round((rect.w - 2) * cdRatio),
          2,
          '#38bdf8'
        );
      }

      if (!game.feverChance && !ui.endSequence) {
        registerHit(hitId, rect.x, rect.y, rect.w, rect.h, function () {
          triggerUseCharm(game, slot.symbolId);
        });
      }
    }

    // Bottom footer strip (y: 248..270, stays steady during battlefield shake)
    drawRect(bx0, FOOTER_TOP, bw, H - FOOTER_TOP, '#14100d');
    drawRect(bx0, FOOTER_TOP, bw, 1, '#5e4727');

    for (let i = 0; i < ui.effects.floats.length; i++) {
      const f = ui.effects.floats[i];
      const fSize = f.size || 8;
      const baseAlpha = typeof f.alpha === 'number' ? f.alpha : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, f.timer / (f.maxTimer * 0.5))) * baseAlpha;
      drawText(f.text, f.x + 1, f.y + 1, fSize, 'rgba(8, 6, 14, 0.85)', 'center', 'bold');
      drawText(f.text, f.x, f.y, fSize, f.color, 'center', 'bold');
      ctx.restore();
    }

    // Top HUD bar (x: 150..480, y: 0..26)
    drawRect(bx0, 0, bw, 26, '#14100d');
    drawRect(bx0, 25, bw, 1, '#9e7838');

    const shownCoins = Math.floor(ui.effects.displayCoins + 1e-6);
    const coinFlashing = ui.effects.coinFlashTimer > 0;
    const coinColor = coinFlashing
      ? ui.effects.coinFlashDir > 0
        ? Math.sin(ui.clock * 36) > 0
          ? '#ffffff'
          : '#fef08a'
        : '#fb923c'
      : '#fde047';
    drawText('엽전 ' + shownCoins, bx0 + 6, 13, coinFlashing ? 10 : 9.5, coinColor, 'left', 'bold');

    const hpRatio = Math.max(0, game.castleHp / game.castleMaxHp);
    drawText('성', bx0 + 68, 13, 8.5, '#f5ecd8', 'left', 'bold');
    drawRect(bx0 + 81, 9, 46, 8, '#211812', '#8a6830');
    drawRect(
      bx0 + 82,
      10,
      Math.round(44 * hpRatio),
      6,
      hpRatio > 0.4 ? '#22c55e' : hpRatio > 0.2 ? '#f59e0b' : '#ef4444'
    );
    drawText(game.castleHp + '/' + game.castleMaxHp, bx0 + 131, 13, 8, '#f5ecd8', 'left');

    const waveHudText =
      game.mode === 'endless' ? game.wave + '웨이브' : '웨이브 ' + game.wave + '/' + game.totalWaves;
    drawText(waveHudText, bx0 + 180, 13, 8.5, '#fde68a', 'left', 'bold');

    drawText(
      CONFIG.battle.maxAllies
        ? '아군 ' + game.allies.length + '/' + CONFIG.battle.maxAllies
        : '아군 ' + game.allies.length,
      W - 42,
      13,
      8,
      CONFIG.battle.maxAllies && game.allies.length >= CONFIG.battle.maxAllies ? '#fb923c' : '#e6d8be',
      'right'
    );

    // HUD FX layer (coin gain sparkles near top HUD, clipped to battlefield X range)
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx0, 0, bw, H);
    ctx.clip();
    renderFxLayer('hud');
    ctx.restore();

    if (ui.effects.waveBanner && !game.feverChance && !ui.endSequence) {
      const wb = ui.effects.waveBanner;
      const slideDur = Math.min(wb.duration * 0.35, VFX.waveBannerSlideDuration || 0.18);
      const t = wb.elapsed;
      const rem = wb.duration - t;
      let slideOffset = 0;
      let alpha = 1;
      if (t < slideDur) {
        const p = t / Math.max(0.01, slideDur);
        const eased = 1 - Math.pow(1 - p, 2);
        slideOffset = (1 - eased) * -18;
        alpha = eased;
      } else if (rem < slideDur) {
        const p = Math.max(0, rem / Math.max(0.01, slideDur));
        const eased = p * p;
        slideOffset = (1 - eased) * -14;
        alpha = eased;
      }
      const baseY = frontBoss ? BATTLE_TOP + 36 : BATTLE_TOP + 18;
      const wy = Math.round(baseY + slideOffset);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      if (!drawUiPlate('notice', bx0 + 97, wy - 3, 136, 28)) {
        drawRect(bx0 + 103, wy, 124, 22, 'rgba(20, 15, 11, 0.90)', '#d4a349', 1.2);
      }
      drawText(wb.text, bx0 + 165, wy + 11, 11, '#fef08a', 'center', 'bold');
      ctx.restore();
    }

    if (ui.effects.bossWarning && !game.feverChance && !ui.endSequence) {
      const bwWarn = ui.effects.bossWarning;
      const wp = Math.min(1, bwWarn.elapsed / Math.max(0.01, bwWarn.duration));
      const pulse = Math.abs(Math.sin(wp * Math.PI * (bwWarn.flashes || 3)));
      const fadeIn = Math.min(1, bwWarn.elapsed / 0.1);
      const fadeOut = Math.min(1, (bwWarn.duration - bwWarn.elapsed) / 0.18);
      const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
      const wy = 96;
      ctx.save();
      ctx.globalAlpha = alpha;
      drawRect(
        bx0 + 50,
        wy,
        230,
        36,
        'rgba(52, 10, 12, 0.92)',
        pulse > 0.5 ? '#fca5a5' : '#ef4444',
        2
      );
      drawText('우두머리 출현!', bx0 + 165, wy + 12, 12, '#fde047', 'center', 'bold');
      drawText(bwWarn.bossName, bx0 + 165, wy + 27, 9.5, '#ffffff', 'center', 'bold');
      ctx.restore();
    }

    if (ui.effects.bossRageBanner && !game.feverChance && !ui.endSequence) {
      const br = ui.effects.bossRageBanner;
      const fadeIn = Math.min(1, br.elapsed / 0.12);
      const fadeOut = Math.min(1, (br.duration - br.elapsed) / 0.25);
      const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
      const ry = ui.effects.bossWarning ? 138 : 100;
      const pop = br.elapsed < 0.2 ? 0.9 + (br.elapsed / 0.2) * 0.15 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx0 + 165, ry + 15);
      ctx.scale(pop, pop);
      drawRect(
        -114,
        -15,
        228,
        30,
        'rgba(46, 10, 62, 0.94)',
        (VFX.colors && VFX.colors.bossRageBorder) || '#e879f9',
        2
      );
      drawText(br.text, 0, 0, 12, '#fef08a', 'center', 'bold');
      ctx.restore();
    }

    if (ui.effects.jackpotBanner > 0 && !game.feverChance && !ui.endSequence) {
      const alpha = Math.min(1, ui.effects.jackpotBanner / 0.4);
      const jy = ui.effects.bossWarning || ui.effects.bossRageBanner ? 150 : 84;
      ctx.save();
      ctx.globalAlpha = alpha;
      drawRect(bx0 + 52, jy, 226, 30, 'rgba(66, 32, 6, 0.92)', '#fde047', 2);
      drawText('잭팟! 전설 등급 보상 x5!', bx0 + 165, jy + 15, 12, '#fde047', 'center', 'bold');
      ctx.restore();
    }

    // End-of-battle clear / defeat cutscene overlay (before Result modal opens)
    if (ui.endSequence && ui.screen === 'battle') {
      const es = ui.endSequence;
      const ep = Math.min(1, es.elapsed / Math.max(0.01, es.duration));
      if (es.phase === 'victory') {
        const glowA = Math.min(0.16, ep * 0.45);
        ctx.save();
        ctx.fillStyle = 'rgba(253, 224, 71, ' + glowA.toFixed(3) + ')';
        ctx.fillRect(bx0, BATTLE_TOP, bw, BATTLE_H);
        const popT = Math.min(1, es.elapsed / 0.34);
        const scale =
          popT < 0.65
            ? 0.35 + (popT / 0.65) * 0.8
            : 1.15 - ((popT - 0.65) / 0.35) * 0.15;
        const cx = bx0 + bw / 2;
        const cy = BATTLE_TOP + Math.round(BATTLE_H / 2) - 8;
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        if (!drawUiPlate('notice', -124, -32, 248, 66)) {
          drawRect(-118, -30, 236, 60, 'rgba(34, 21, 6, 0.92)', '#fde047', 2.5);
          drawRect(-112, -24, 224, 48, null, '#f59e0b', 1);
        }
        drawText('스테이지 클리어!', 1, -5, 17, 'rgba(0, 0, 0, 0.8)', 'center', 'bold');
        drawText('스테이지 클리어!', 0, -6, 17, '#fef08a', 'center', 'bold');
        drawText(
          game.stage + '스테이지 · ' + game.stageName,
          0,
          15,
          8.5,
          '#fde68a',
          'center',
          'bold'
        );
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = 'rgba(92, 10, 16, ' + (ep * 0.65).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(10, 4, 8, ' + (ep * 0.45).toFixed(3) + ')';
        ctx.fillRect(bx0, BATTLE_TOP, bw, BATTLE_H);
        if (ep > 0.2) {
          ctx.globalAlpha = Math.min(1, (ep - 0.2) / 0.35);
          const cx = bx0 + bw / 2;
          const cy = BATTLE_TOP + Math.round(BATTLE_H / 2) - 4;
          drawText('성 함락...', cx + 1, cy + 1, 16, 'rgba(0, 0, 0, 0.85)', 'center', 'bold');
          drawText('성 함락...', cx, cy, 16, '#fca5a5', 'center', 'bold');
        }
        ctx.restore();
      }
    }

    if (ui.effects.toast) {
      drawText(ui.effects.toast.text, bx0 + 8, FOOTER_TOP + 11, 7.5, ui.effects.toast.color, 'left');
    } else {
      const elapsedSec = Math.floor(game.time);
      drawText(
        '처치 ' + game.stats.enemiesKilled + ' | 피버 ' + game.stats.feverCount + '회 | ' + elapsedSec + '초',
        bx0 + 8,
        FOOTER_TOP + 11,
        8,
        '#c9b89c',
        'left'
      );
    }

    // Mid-battle exit button (2-click confirm, awards 0 merit)
    if (!game.feverChance && !ui.endSequence) {
      const confirmingExit = ui.exitConfirmTimer > 0;
      const exitHover = ui.hoverId === 'btn_battle_exit';
      drawRect(
        W - 92,
        FOOTER_TOP + 2,
        48,
        17,
        confirmingExit ? (exitHover ? '#bd2d22' : '#9e241b') : exitHover ? '#36261d' : '#211812',
        confirmingExit ? '#fca5a5' : '#7a5a2c',
        confirmingExit ? 1.5 : 1
      );
      drawText(
        confirmingExit ? '확인?' : '나가기',
        W - 68,
        FOOTER_TOP + 10.5,
        7.5,
        confirmingExit ? '#ffffff' : '#dfd1b8',
        'center',
        'bold'
      );
      registerHit('btn_battle_exit', W - 92, FOOTER_TOP + 2, 48, 17, function () {
        if (ui.exitConfirmTimer > 0) {
          openStageSelect();
        } else {
          ui.exitConfirmTimer = 3.5;
          showToast('한 번 더 누르면 나갑니다 (공덕 0)', '#fb923c');
        }
      });
    }

    drawVersionTag();
  }

  // ===== FEVER CHANCE & ROULETTE FULL-SCREEN OVERLAY (0.3) =====
  function renderFeverChanceOverlay(game) {
    const fc = game.feverChance;
    if (!fc) return;

    const bx0 = SLOT_W;
    const bw = CONFIG.screen.battleWidth;
    const mName = CONFIG.machines[fc.machineId].name;

    // Dim battlefield (keep slot panel clearly visible during announce/slow_stop/fail)
    ctx.save();
    if (fc.phase === 'roulette' || fc.phase === 'roulette_result' || fc.phase === 'banner') {
      ctx.fillStyle = 'rgba(8, 6, 15, 0.78)';
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = 'rgba(8, 6, 15, 0.72)';
      ctx.fillRect(bx0, 0, bw, H);
    }
    ctx.restore();

    // Global flash if active
    if (ui.effects.screenFlash) {
      const alpha = (ui.effects.screenFlash.timer / ui.effects.screenFlash.maxTimer) * 0.45;
      ctx.save();
      ctx.globalAlpha = alpha;
      drawRect(0, 0, W, H, ui.effects.screenFlash.color);
      ctx.restore();
    }

    // Roulette-result fireworks behind the overlay card
    renderFxLayer('overlay');

    if (fc.phase === 'announce') {
      const pulse = Math.sin(ui.clock * 18) > 0;
      // Ribbon over the battlefield only, so the chance cells on the reel stay visible
      const acx = bx0 + bw / 2;
      drawRect(bx0 + 10, 92, bw - 20, 76, 'rgba(68, 24, 6, 0.94)', pulse ? '#fef08a' : '#f59e0b', 3);
      drawRect(bx0 + 16, 98, bw - 32, 64, null, '#fde047', 1);
      drawText('피버 찬스!', acx, 122, 24, '#fef08a', 'center', 'bold');
      drawText(
        fc.guaranteedByGauge
          ? mName + ' · 게이지 가득! 피버 확정!'
          : mName + ' · 마지막 칸이 피버면 룰렛 돌입!',
        acx,
        149,
        10,
        '#fed7aa',
        'center',
        'bold'
      );
      drawText('전장 일시 정지', W - 42, 14, 8, '#fde047', 'right', 'bold');
      return;
    }

    if (fc.phase === 'slow_stop') {
      const cx = bx0 + bw / 2;
      const pulse = Math.sin(ui.clock * 20) > 0;
      const p = Math.min(1, Math.max(0, fc.elapsed / Math.max(0.01, fc.duration)));
      drawRect(bx0 + 34, 84, bw - 68, 90, 'rgba(38, 18, 8, 0.92)', pulse ? '#fde047' : '#fb923c', 2);
      drawText('피버 찬스!', cx, 110, 18, '#fef08a', 'center', 'bold');
      drawText(
        fc.guaranteedByGauge ? '게이지 MAX — 피버 확정!' : '오른쪽 열 정지 중…',
        cx,
        134,
        10,
        '#fed7aa',
        'center'
      );
      drawRect(bx0 + 62, 150, bw - 124, 8, '#1f140d', '#f59e0b');
      drawRect(bx0 + 63, 151, Math.round((bw - 126) * p), 6, '#facc15');
      drawText('전장 일시 정지', W - 42, 14, 8, '#fde047', 'right', 'bold');
      return;
    }

    if (fc.phase === 'fail') {
      const cx = bx0 + bw / 2;
      drawRect(bx0 + 52, 88, bw - 104, 84, 'rgba(26, 22, 36, 0.94)', '#94a3b8', 2);
      drawText('아쉽…', cx, 118, 22, '#e2e8f0', 'center', 'bold');
      drawText(
        '피버 게이지 +1 (' + game.feverGauge + '/' + game.feverMaxGauge + ')',
        cx,
        148,
        10,
        '#fde047',
        'center',
        'bold'
      );
      return;
    }

    if (fc.phase === 'banner') {
      const pulse = 0.85 + 0.15 * Math.sin(ui.clock * 24);
      ctx.save();
      ctx.globalAlpha = pulse;
      drawRect(56, 76, W - 112, 112, 'rgba(92, 48, 4, 0.96)', '#fef08a', 3);
      ctx.restore();
      drawRect(64, 84, W - 128, 96, null, '#facc15', 1.5);
      drawText('피버!', W / 2, 122, 32, '#fef08a', 'center', 'bold');
      const sub =
        fc.trigger === 'jackpot'
          ? mName + ' 9칸 잭팟! 무료 회전 룰렛 시작!'
          : mName + ' 피버 달성! 무료 회전 룰렛 시작!';
      drawText(sub, W / 2, 160, 10, '#fef3c7', 'center', 'bold');
      return;
    }

    if (fc.phase === 'roulette' || fc.phase === 'roulette_result') {
      const opts = fc.rouletteOptions; // [3, 5, 7, 10]
      const weights = CONFIG.fever.rouletteOptions.map(function (o) {
        return Math.round(o.weight * 100) + '%';
      });

      let activeIdx = fc.rouletteIndex;
      if (fc.phase === 'roulette') {
        const totalSteps = 24 + fc.rouletteIndex;
        const p = Math.min(1, Math.max(0, fc.elapsed / Math.max(0.01, fc.duration)));
        const eased = 1 - Math.pow(1 - p, 3);
        const step = Math.min(totalSteps, Math.floor(eased * (totalSteps + 0.999)));
        activeIdx = step % opts.length;
      }

      const px = 48;
      const py = 36;
      const pw = W - 96; // 384
      const ph = 198;
      drawRect(px, py, pw, ph, '#1c1409', '#fde047', 2.5);
      drawRect(px + 4, py + 4, pw - 8, ph - 8, null, '#a16207', 1);

      drawText(mName + ' 피버 룰렛', W / 2, py + 24, 13, '#fef08a', 'center', 'bold');
      drawText(
        fc.phase === 'roulette' ? '무료 회전 횟수를 정하는 중…' : '무료 회전 확정!',
        W / 2,
        py + 42,
        9,
        '#fed7aa',
        'center'
      );

      // 4 big roulette slots (3 / 5 / 7 / 10)
      const cardW = 78;
      const cardH = 82;
      const gap = 12;
      const startX = Math.round(W / 2 - (cardW * 4 + gap * 3) / 2);
      const cardY = py + 62;

      for (let i = 0; i < opts.length; i++) {
        const cx = startX + i * (cardW + gap);
        const lit = i === activeIdx;
        const isResult = fc.phase === 'roulette_result' && lit;

        if (lit) {
          // Downward pointer arrow above active card
          const midX = cx + cardW / 2;
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.moveTo(midX, cardY - 3);
          ctx.lineTo(midX - 6, cardY - 12);
          ctx.lineTo(midX + 6, cardY - 12);
          ctx.closePath();
          ctx.fill();
        }

        drawRect(
          cx,
          cardY,
          cardW,
          cardH,
          isResult ? '#ca8a04' : lit ? '#854d0e' : '#241a10',
          isResult ? '#ffffff' : lit ? '#fef08a' : '#57422a',
          lit ? 2.5 : 1
        );

        drawText(
          String(opts[i]),
          cx + cardW / 2,
          cardY + 34,
          lit ? 26 : 22,
          lit ? '#ffffff' : '#d6c7b2',
          'center',
          'bold'
        );
        drawText(
          '무료 회전',
          cx + cardW / 2,
          cardY + 58,
          8,
          lit ? '#fef9c3' : '#a3927d',
          'center'
        );
        drawText(
          weights[i],
          cx + cardW / 2,
          cardY + 71,
          7,
          lit ? '#fde047' : '#786857',
          'center'
        );
      }

      if (fc.phase === 'roulette_result') {
        const pulse = Math.sin(ui.clock * 20) > 0;
        drawRect(
          px + 54,
          py + 154,
          pw - 108,
          32,
          '#713f12',
          pulse ? '#ffffff' : '#fde047',
          2
        );
        drawText('무료 ' + fc.rouletteResult + '회!', W / 2, py + 170, 17, '#fef08a', 'center', 'bold');
      } else {
        const p = Math.min(1, Math.max(0, fc.elapsed / Math.max(0.01, fc.duration)));
        drawRect(px + 60, py + 164, pw - 120, 8, '#2b1e0e', '#a16207');
        drawRect(px + 61, py + 165, Math.round((pw - 122) * p), 6, '#facc15');
      }
    }
  }

  function drawEndingText(text, x, y, size, color, align, weight) {
    ctx.save();
    ctx.font = (weight || 'normal') + ' ' + size + 'px ' + FONT_FAMILY;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (typeof ctx.strokeText === 'function') {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, size * 0.24);
      ctx.strokeStyle = 'rgba(20, 10, 6, 0.86)';
      ctx.strokeText(text, rx, ry);
    }
    ctx.shadowColor = 'rgba(12, 6, 4, 0.85)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = color;
    ctx.fillText(text, rx, ry);
    ctx.restore();
  }

  // ===== ENDING SCREEN (DESIGN.md 14절) =====
  function renderEnding() {
    const ed = ui.ending;
    if (!ed) return;
    const endCfg = CONFIG.ending || {};
    const st1 = META.getStageConfig(endCfg.stageId || 1) || CONFIG.stages[0];
    const bgImg = assets.bg[(st1 && st1.bgId) || 'nightRoad'] || assets.bg.nightRoad;

    if (isImageReady(bgImg)) {
      drawCoverImage(bgImg, 0, 0, W, H);
    } else {
      drawRect(0, 0, W, 150, '#1e2136');
      drawRect(0, 150, W, 120, '#2a332b');
      drawRect(0, 212, W, 38, '#3f382d');
    }

    // Seamless full-screen dawn tint (Stage 1 wave 8~10 dawn base + smooth vertical warm glow)
    const dawnTint =
      st1 && st1.skyTints && st1.skyTints[endCfg.skyPhase || 'dawn']
        ? st1.skyTints[endCfg.skyPhase || 'dawn']
        : { r: 235, g: 160, b: 105, a: 0.22 };
    ctx.save();
    ctx.fillStyle =
      'rgba(' +
      Math.round(dawnTint.r) +
      ',' +
      Math.round(dawnTint.g) +
      ',' +
      Math.round(dawnTint.b) +
      ',' +
      dawnTint.a.toFixed(3) +
      ')';
    ctx.fillRect(0, 0, W, H);
    if (typeof ctx.createLinearGradient === 'function') {
      const dawnGrad = ctx.createLinearGradient(0, 0, 0, H);
      dawnGrad.addColorStop(0, 'rgba(255, 196, 128, 0.34)');
      dawnGrad.addColorStop(0.38, 'rgba(255, 168, 102, 0.22)');
      dawnGrad.addColorStop(0.72, 'rgba(245, 148, 92, 0.08)');
      dawnGrad.addColorStop(1, 'rgba(245, 148, 92, 0)');
      ctx.fillStyle = dawnGrad;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();

    // Castle on the left
    const castleImg = assets.bg.castle;
    const castleCfg = CONFIG.assets && CONFIG.assets.bg && CONFIG.assets.bg.castle;
    const footY = 232;
    if (isImageReady(castleImg)) {
      const targetH = castleCfg ? castleCfg.height : 120;
      const offsetX = castleCfg ? castleCfg.offsetX : -34;
      const bottomY = footY + 6;
      const topY = bottomY - targetH;
      const fullW = targetH * (castleImg.naturalWidth / castleImg.naturalHeight);
      const cropLeftLogical = Math.max(0, -offsetX);
      const visibleW = Math.max(1, fullW - cropLeftLogical);
      const sx = (cropLeftLogical / fullW) * castleImg.naturalWidth;
      const sw = castleImg.naturalWidth - sx;
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(castleImg, sx, 0, sw, castleImg.naturalHeight, 0, topY, visibleW, targetH);
      ctx.imageSmoothingEnabled = prevSmooth;
    } else {
      drawRect(0, footY - 84, 24, 88, '#475569', '#cbd5e1');
      drawText('성', 12, footY - 52, 10, '#f8fafc', 'center', 'bold');
    }

    // Marching unlocked summon heroes left -> right with walk animation
    for (let i = 0; i < ed.parade.length; i++) {
      const hero = ed.parade[i];
      if (hero.x < -36 || hero.x > W + 36) continue;
      const stepPhase = (ed.elapsed / 0.24 + i * 0.27) % 1;
      const frameIdx = stepPhase < 0.5 ? 0 : 1;
      const walkBobY = frameIdx === 1 ? -1 : 0;
      const hx = Math.round(hero.x);
      const anim = getUnitAnim(hero.type);
      const sprite = anim ? null : getUnitSprite(hero.type);

      if (anim || sprite) {
        const unitH = anim ? anim.height : sprite.height;
        const bodyW = anim
          ? unitH * 0.88
          : unitH * (sprite.img.naturalWidth / sprite.img.naturalHeight);
        drawOval(
          hx,
          footY - 0.5,
          Math.max(6, bodyW * 0.34),
          Math.max(2, unitH * 0.09),
          'rgba(0, 0, 0, 0.42)'
        );
        ctx.save();
        ctx.translate(hx, footY + walkBobY);
        const flipX = anim ? anim.flipX : sprite.flipX;
        if (flipX) {
          ctx.scale(-1, 1);
        }
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        if (anim) {
          const sc = anim.height / anim.bodyH;
          const sx = frameIdx * anim.frameW;
          ctx.drawImage(
            anim.img,
            sx,
            0,
            anim.frameW,
            anim.frameH,
            -anim.anchorX * sc,
            -anim.anchorY * sc,
            anim.frameW * sc,
            anim.frameH * sc
          );
        } else {
          const drawH = sprite.height;
          const drawW = drawH * (sprite.img.naturalWidth / sprite.img.naturalHeight);
          ctx.drawImage(sprite.img, -drawW / 2, -drawH, drawW, drawH);
        }
        ctx.imageSmoothingEnabled = prevSmooth;
        ctx.restore();
      } else {
        const symCfg = CONFIG.symbols[hero.type];
        if (symCfg) {
          drawRect(hx - 6, footY - 12 + walkBobY, 12, 12, symCfg.color, '#fde047', 1);
          drawText(symCfg.short, hx, footY - 6 + walkBobY, 8, symCfg.textColor, 'center', 'bold');
        }
      }
    }

    // Sequential story lines
    const lines = endCfg.lines || [
      '요왕이 쓰러지고 긴 밤이 끝났다.',
      '부적함은 조용해졌지만, 고갯길 너머에는 아직 요괴가 남아 있다.',
    ];
    if (ed.elapsed >= 0.8 && lines[0]) {
      const a1 = Math.min(1, (ed.elapsed - 0.8) / 1.0);
      ctx.save();
      ctx.globalAlpha = a1;
      drawEndingText(lines[0], W / 2, 34, 12, '#fef08a', 'center', 'bold');
      ctx.restore();
    }
    if (ed.elapsed >= 4.2 && lines[1]) {
      const a2 = Math.min(1, (ed.elapsed - 4.2) / 1.0);
      ctx.save();
      ctx.globalAlpha = a2;
      drawEndingText(lines[1], W / 2, 55, 9, '#fff7ed', 'center', 'bold');
      ctx.restore();
    }

    // 4 lifetime records panel
    if (ed.elapsed >= 8.2) {
      const aRec = Math.min(1, (ed.elapsed - 8.2) / 1.0);
      let maxTrain = 0;
      for (let i = 0; i < CONFIG.training.length; i++) {
        maxTrain += CONFIG.training[i].maxLevel;
      }
      const totalTrain = META.getTotalTrainingLevels(ui.save);
      const rx = 104;
      const ry = 76;
      const rw = 272;
      const rh = 76;

      ctx.save();
      ctx.globalAlpha = aRec;
      drawRect(rx, ry, rw, rh, 'rgba(20, 14, 11, 0.84)', '#d4a349', 1.5);
      drawText('지금까지의 기록', W / 2, ry + 13, 8.5, '#fde047', 'center', 'bold');
      drawRect(rx + 12, ry + 23, rw - 24, 1, '#5e4727');

      const midX = rx + rw / 2;
      drawText('전체 판 수', rx + 14, ry + 39, 8, '#cbbca3', 'left');
      drawText(ui.save.totalRuns + '판', midX - 10, ry + 39, 8.5, '#f8f2e4', 'right', 'bold');

      drawText('처치한 적 수', midX + 10, ry + 39, 8, '#cbbca3', 'left');
      drawText(ui.save.totalKills + '마리', rx + rw - 14, ry + 39, 8.5, '#f8f2e4', 'right', 'bold');

      drawText('얻은 공덕 합계', rx + 14, ry + 59, 8, '#cbbca3', 'left');
      drawText(String(ui.save.totalMeritEarned), midX - 10, ry + 59, 8.5, '#fde047', 'right', 'bold');

      drawText('수련 단계 합', midX + 10, ry + 59, 8, '#cbbca3', 'left');
      drawText(totalTrain + ' / ' + maxTrain, rx + rw - 14, ry + 59, 8.5, '#86efac', 'right', 'bold');
      ctx.restore();
    }

    const skipGuard = typeof endCfg.skipGuardSeconds === 'number' ? endCfg.skipGuardSeconds : 1.0;
    if (ed.elapsed >= skipGuard) {
      const hintAlpha = 0.55 + 0.35 * Math.sin(ui.clock * 4);
      ctx.save();
      ctx.globalAlpha = hintAlpha;
      drawEndingText('아무 키나 화면을 눌러 넘기기', W / 2, H - 11, 7.5, '#fff7ed', 'center', 'bold');
      ctx.restore();
    }
  }

  // ===== RESULT OVERLAY =====
  function renderResult(game) {
    renderSlotPanel(game);
    renderBattlefield(game);
    ui.hitAreas.length = 0;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 8, 15, 0.80)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    const isEndless = game.mode === 'endless';
    const won = !isEndless && game.phase === 'victory';
    const res = ui.lastResult || {
      kills: game.stats.enemiesKilled,
      baseMerit: META.calculateMerit(game.stats.bountyEarned, isEndless ? 'endless' : game.stage),
      firstClearBonus: 0,
      newlyUnlockedSymbols: [],
      newlyUnlockedStage: null,
      newlyUnlockedEndless: false,
      isNewRecord: false,
    };

    const newSymbols = (res.newlyUnlockedSymbols && res.newlyUnlockedSymbols.slice()) || [];
    const hasNewSymbols = newSymbols.length > 0;
    const mx = hasNewSymbols ? 56 : 68;
    const my = hasNewSymbols ? 10 : 16;
    const mw = hasNewSymbols ? 368 : 344;
    const mh = hasNewSymbols ? 250 : 238;

    const frameBorder = isEndless
      ? res.isNewRecord
        ? '#fde047'
        : '#a855f7'
      : won
      ? '#fde047'
      : '#d9483b';
    drawRect(mx, my, mw, mh, '#1a130e', frameBorder, 2);
    drawText(
      isEndless ? ((CONFIG.endless && CONFIG.endless.name) || '끝없는 밤') : won ? '승리!' : '패배...',
      W / 2,
      my + (hasNewSymbols ? 15 : 20),
      hasNewSymbols ? 16 : 17,
      isEndless ? (res.isNewRecord ? '#fde047' : '#e9d5ff') : won ? '#fde047' : '#f87171',
      'center',
      'bold'
    );
    drawText(
      isEndless
        ? game.wave + '웨이브에서 무너졌습니다'
        : game.stage + '스테이지 · ' + game.stageName + (won ? ' 클리어!' : ' — 성이 무너졌습니다.'),
      W / 2,
      my + (hasNewSymbols ? 30 : 37),
      isEndless ? 9.5 : 8.5,
      isEndless ? '#f5e4bc' : '#dfd1b8',
      'center',
      isEndless ? 'bold' : 'normal'
    );

    // Merit summary box
    const hasBonus = res.firstClearBonus > 0;
    const meritBoxY = my + (hasNewSymbols ? 39 : 48);
    const meritBoxH = hasNewSymbols ? (hasBonus ? 34 : 28) : hasBonus ? 52 : 38;
    drawRect(mx + 14, meritBoxY, mw - 28, meritBoxH, '#251b10', '#d4a349', 1);
    if (hasNewSymbols) {
      drawText(
        '처치 ' +
          res.kills +
          '마리 · 공덕 +' +
          res.baseMerit +
          (hasBonus ? '  (첫 클리어 +' + res.firstClearBonus + ')' : ''),
        W / 2,
        meritBoxY + 10,
        8.5,
        '#fde047',
        'center',
        'bold'
      );
      drawText(
        '가진 공덕: ' + ui.save.merit,
        W / 2,
        meritBoxY + (hasBonus ? 23 : 20),
        8,
        '#f5e4bc',
        'center'
      );
    } else {
      drawText(
        '처치 ' + res.kills + '마리 · 공덕 +' + res.baseMerit,
        W / 2,
        meritBoxY + 13,
        10,
        '#fde047',
        'center',
        'bold'
      );
      if (hasBonus) {
        drawText(
          '첫 클리어 보너스: 공덕 +' + res.firstClearBonus,
          W / 2,
          meritBoxY + 27,
          8.5,
          '#4ade80',
          'center',
          'bold'
        );
        drawText('가진 공덕: ' + ui.save.merit, W / 2, meritBoxY + 41, 8.5, '#f5e4bc', 'center');
      } else {
        drawText('가진 공덕: ' + ui.save.merit, W / 2, meritBoxY + 27, 8.5, '#f5e4bc', 'center');
      }
    }

    // Newly unlocked symbols sequential bouncing card showcase / stage banner / endless record
    let cursorY = meritBoxY + meritBoxH + (hasNewSymbols ? 6 : 8);
    if (hasNewSymbols) {
      const boxH = 82;
      drawRect(mx + 14, cursorY, mw - 28, boxH, '#121d2e', '#38bdf8', 1.5);
      if (res.newlyUnlockedStage) {
        drawText('★ 새 그림! ★', mx + 22, cursorY + 10, 9.5, '#fde047', 'left', 'bold');
        drawText(
          res.newlyUnlockedStage + '스테이지 개방!',
          mx + mw - 22,
          cursorY + 10,
          8,
          '#7dd3fc',
          'right',
          'bold'
        );
      } else if (res.newlyUnlockedEndless) {
        drawText('★ 새 그림! ★', mx + 22, cursorY + 10, 9.5, '#fde047', 'left', 'bold');
        drawText('끝없는 밤 개방!', mx + mw - 22, cursorY + 10, 8, '#e9d5ff', 'right', 'bold');
      } else {
        drawText('★ 새 그림! ★', W / 2, cursorY + 10, 9.5, '#fde047', 'center', 'bold');
      }

      const count = newSymbols.length;
      const innerW = mw - 36;
      const cardGap = 8;
      const cardH = 54;
      const cardY = cursorY + 21;
      const cardW =
        count === 1
          ? 248
          : count === 2
          ? 162
          : Math.floor((innerW - cardGap * (count - 1)) / count);
      const totalW = cardW * count + cardGap * (count - 1);
      const startX = Math.round(W / 2 - totalW / 2);
      const delayStep = VFX.unlockCardDelay || 0.28;
      const popDur = VFX.unlockCardPopDuration || 0.32;
      const highPool = (CONFIG.machines && CONFIG.machines.high && CONFIG.machines.high.pool) || [];

      for (let i = 0; i < count; i++) {
        const symId = newSymbols[i];
        const sym = CONFIG.symbols[symId];
        if (!sym) continue;
        const cx = startX + i * (cardW + cardGap);
        const startT = 0.16 + i * delayStep;
        const localT = ui.effects.resultElapsed - startT;
        if (localT < 0) {
          drawRect(cx, cardY, cardW, cardH, 'rgba(20, 28, 44, 0.55)', '#2d4466', 1);
          continue;
        }
        if (i >= ui.effects.unlockBurstCount) {
          ui.effects.unlockBurstCount = i + 1;
          const bSc = 0.44;
          spawnFx(
            'collect-burst',
            cx + 19,
            fxPivotYForCenter('collect-burst', cardY + cardH / 2, bSc),
            { scale: bSc, layer: 'screen' }
          );
        }
        const p = Math.min(1, localT / Math.max(0.01, popDur));
        const sc =
          p < 0.65
            ? 0.32 + (p / 0.65) * 0.82
            : 1.14 - ((p - 0.65) / 0.35) * 0.14;
        const isHigh = highPool.indexOf(symId) >= 0;

        ctx.save();
        ctx.translate(cx + cardW / 2, cardY + cardH / 2);
        ctx.scale(sc, sc);
        const lx = -cardW / 2;
        const ly = -cardH / 2;
        drawRect(lx, ly, cardW, cardH, '#221810', p < 1 ? '#ffffff' : '#fde047', 1.5);
        if (p < 1) {
          ctx.save();
          ctx.globalAlpha = (1 - p) * 0.38;
          drawRect(lx + 1, ly + 1, cardW - 2, cardH - 2, '#fef08a');
          ctx.restore();
        }

        // Symbol icon on left
        const iconSize = 30;
        const ix = lx + 6;
        const iy = ly + Math.round((cardH - iconSize) / 2);
        const iconImg = getSymbolImage(symId);
        if (iconImg) {
          drawRect(ix, iy, iconSize, iconSize, '#141a2b', '#d4a349');
          drawFittedImage(iconImg, ix, iy, iconSize, iconSize, 2);
        } else {
          drawRect(ix, iy, iconSize, iconSize, sym.color, '#fef08a');
          drawText(sym.short, ix + iconSize / 2, iy + iconSize / 2, 12, sym.textColor, 'center', 'bold');
        }

        // Name + machine tier pill + 1-line description
        const tx = ix + iconSize + 6;
        drawText(sym.name, tx, ly + 16, 9, '#fef08a', 'left', 'bold');
        const pillW = 24;
        drawRect(
          lx + cardW - pillW - 5,
          ly + 10,
          pillW,
          11,
          isHigh ? '#4c1d95' : '#1e3a5f',
          isHigh ? '#c084fc' : '#60a5fa',
          0.7
        );
        drawText(
          isHigh ? '상급' : '하급',
          lx + cardW - pillW / 2 - 5,
          ly + 15.5,
          6.5,
          '#f8fafc',
          'center',
          'bold'
        );
        drawText(sym.desc || '', tx, ly + 36, 6.8, '#e6d8be', 'left');
        ctx.restore();
      }
      cursorY += boxH + 6;
    } else if (isEndless && res.isNewRecord) {
      drawRect(mx + 14, cursorY, mw - 28, 20, '#3b2608', '#fde047', 1.5);
      drawText(
        '★ 최고 기록! (' + game.wave + '웨이브) ★',
        W / 2,
        cursorY + 10,
        9.5,
        '#fef08a',
        'center',
        'bold'
      );
      cursorY += 26;
    } else if (res.newlyUnlockedStage) {
      drawRect(mx + 14, cursorY, mw - 28, 18, '#132433', '#38bdf8', 1);
      drawText(res.newlyUnlockedStage + '스테이지 개방!', W / 2, cursorY + 9, 8, '#7dd3fc', 'center', 'bold');
      cursorY += 24;
    } else if (res.newlyUnlockedEndless) {
      drawRect(mx + 14, cursorY, mw - 28, 18, '#261438', '#c084fc', 1.2);
      drawText('무한 모드 "끝없는 밤" 개방!', W / 2, cursorY + 9, 8.5, '#e9d5ff', 'center', 'bold');
      cursorY += 24;
    }

    // Compact 2-column battle stats
    const totalSpins = game.machines.low.stats.spins + game.machines.high.stats.spins;
    const totalWins = game.machines.low.stats.wins + game.machines.high.stats.wins;
    const leftStats = isEndless
      ? [
          ['도달 웨이브', game.wave + '웨이브'],
          ['최고 기록', (ui.save.endlessBestWave || game.wave) + '웨이브'],
        ]
      : [
          ['도달 웨이브', game.wave + ' / ' + game.totalWaves],
          ['남은 성 체력', game.castleHp + ' / ' + game.castleMaxHp],
        ];
    const rightStats = [
      ['당기기 / 당첨', totalSpins + '회 / ' + totalWins + '회'],
      ['피버 / 시간', game.stats.feverCount + '회 · ' + Math.floor(game.time) + '초'],
    ];

    const statsY = cursorY + (hasNewSymbols ? 5 : 6);
    const statRowStep = hasNewSymbols ? 14 : 16;
    for (let i = 0; i < leftStats.length; i++) {
      const ry = statsY + i * statRowStep;
      drawText(leftStats[i][0], mx + 18, ry, 8.5, '#c7b699', 'left');
      drawText(leftStats[i][1], mx + mw / 2 - 10, ry, 8.5, '#f8f2e4', 'right', 'bold');
      drawText(rightStats[i][0], mx + mw / 2 + 10, ry, 8.5, '#c7b699', 'left');
      drawText(rightStats[i][1], mx + mw - 18, ry, 8.5, '#f8f2e4', 'right', 'bold');
    }

    // Bottom action buttons
    const btnY = my + mh - 34;
    const btnH = 26;
    const nextStageId = game.stage + 1;
    const hasNextStage =
      !isEndless &&
      nextStageId <= CONFIG.stages.length &&
      META.isStageUnlocked(ui.save, nextStageId);
    const canAffordTrain = hasAffordableTraining(ui.save);
    const tipHighlight = Boolean(ui.showResultTrainingTip);
    const tipPulse = tipHighlight && Math.sin(ui.clock * 10) > 0;
    let trainBtnX = 0;
    let trainBtnW = 0;

    if (hasNextStage) {
      const b1w = 68;
      const b2w = 92;
      const b3w = 72;
      const b4w = 70;
      const gap = 6;
      const x0 = Math.round(W / 2 - (b1w + b2w + b3w + b4w + gap * 3) / 2);
      trainBtnX = x0;
      trainBtnW = b1w;

      const trHover = ui.hoverId === 'btn_res_training';
      drawRect(
        x0,
        btnY,
        b1w,
        btnH,
        tipHighlight ? (trHover ? '#593d12' : '#422c0c') : trHover ? '#3b2b18' : '#261b11',
        tipHighlight ? (tipPulse ? '#ffffff' : '#fde047') : canAffordTrain ? '#fde047' : '#997336',
        tipHighlight ? 2.5 : canAffordTrain ? 1.5 : 1
      );
      drawText('수련', x0 + b1w / 2, btnY + btnH / 2, 9, tipHighlight ? '#fef08a' : '#fde68a', 'center', 'bold');
      registerHit('btn_res_training', x0, btnY, b1w, btnH, function () {
        openTraining('result');
      });

      const x1 = x0 + b1w + gap;
      const nextHover = ui.hoverId === 'btn_res_next';
      drawRect(x1, btnY, b2w, btnH, nextHover ? '#e0a122' : '#c78c18', '#fef08a', 1.5);
      drawText('다음 스테이지', x1 + b2w / 2, btnY + btnH / 2, 9, '#1a1004', 'center', 'bold');
      registerHit('btn_res_next', x1, btnY, b2w, btnH, function () {
        openLoadout(nextStageId);
      });

      const x2 = x1 + b2w + gap;
      const retryHover = ui.hoverId === 'btn_retry';
      drawRect(x2, btnY, b3w, btnH, retryHover ? '#36281c' : '#241b14', '#997336', 1.5);
      drawText('다시 하기', x2 + b3w / 2, btnY + btnH / 2, 9, '#f3e5c8', 'center', 'bold');
      registerHit('btn_retry', x2, btnY, b3w, btnH, startBattle);

      const x3 = x2 + b3w + gap;
      const stageHover = ui.hoverId === 'btn_res_stages';
      drawRect(x3, btnY, b4w, btnH, stageHover ? '#36281c' : '#241b14', '#8f6b32', 1);
      drawText('스테이지 선택', x3 + b4w / 2, btnY + btnH / 2, 8.5, '#dfd1b8', 'center', 'bold');
      registerHit('btn_res_stages', x3, btnY, b4w, btnH, openStageSelect);
    } else {
      const b1w = 94;
      const b2w = 108;
      const b3w = 106;
      const gap = 6;
      const x0 = Math.round(W / 2 - (b1w + b2w + b3w + gap * 2) / 2);
      trainBtnX = x0;
      trainBtnW = b1w;

      const trHover = ui.hoverId === 'btn_res_training';
      drawRect(
        x0,
        btnY,
        b1w,
        btnH,
        tipHighlight ? (trHover ? '#593d12' : '#422c0c') : trHover ? '#3b2b18' : '#261b11',
        tipHighlight ? (tipPulse ? '#ffffff' : '#fde047') : canAffordTrain ? '#fde047' : '#997336',
        tipHighlight ? 2.5 : canAffordTrain ? 1.5 : 1
      );
      drawText('수련', x0 + b1w / 2, btnY + btnH / 2, 9.5, tipHighlight ? '#fef08a' : '#fde68a', 'center', 'bold');
      registerHit('btn_res_training', x0, btnY, b1w, btnH, function () {
        openTraining('result');
      });

      const x1 = x0 + b1w + gap;
      const retryHover = ui.hoverId === 'btn_retry';
      drawRect(x1, btnY, b2w, btnH, retryHover ? '#e0a122' : '#c78c18', '#fef08a', 1.5);
      drawText('다시 하기', x1 + b2w / 2, btnY + btnH / 2, 9.5, '#1a1004', 'center', 'bold');
      registerHit('btn_retry', x1, btnY, b2w, btnH, startBattle);

      const x2 = x1 + b2w + gap;
      const stageHover = ui.hoverId === 'btn_res_stages';
      drawRect(x2, btnY, b3w, btnH, stageHover ? '#36281c' : '#241b14', '#8f6b32', 1.5);
      drawText('스테이지 선택', x2 + b3w / 2, btnY + btnH / 2, 9, '#f3e5c8', 'center', 'bold');
      registerHit('btn_res_stages', x2, btnY, b3w, btnH, openStageSelect);
    }

    if (tipHighlight) {
      const tipY = btnY - (hasNewSymbols ? 19 : 21);
      const tipH = 15;
      drawRect(mx + 14, tipY, mw - 28, tipH, '#362409', tipPulse ? '#ffffff' : '#fde047', 1.2);
      drawText(
        '공덕으로 수련하면 다음 판이 쉬워집니다',
        W / 2,
        tipY + tipH / 2,
        8,
        '#fef08a',
        'center',
        'bold'
      );
      const arrowX = trainBtnX + trainBtnW / 2;
      ctx.save();
      ctx.fillStyle = tipPulse ? '#ffffff' : '#fde047';
      ctx.beginPath();
      ctx.moveTo(arrowX, btnY - 1);
      ctx.lineTo(arrowX - 4, tipY + tipH);
      ctx.lineTo(arrowX + 4, tipY + tipH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    drawVersionTag();
  }

  // Match the backing store to the displayed size so text stays sharp on
  // high-density screens; drawing code keeps using the 480x270 logical space.
  function fitBackingStore() {
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
    if (!rect || !rect.width || !ctx.setTransform) return;
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.max(W, Math.round(rect.width * dpr));
    const bh = Math.max(H, Math.round(rect.height * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(bw / W, 0, 0, bh / H, 0, 0);
    ctx.imageSmoothingEnabled = false;
  }

  function render() {
    ui.hitAreas.length = 0;
    fitBackingStore();
    ctx.clearRect(0, 0, W, H);

    let drawTutorialOnTop = false;
    if (ui.screen === 'title') {
      renderTitle();
    } else if (ui.screen === 'stageSelect') {
      renderStageSelect();
    } else if (ui.screen === 'training') {
      renderTraining();
    } else if (ui.screen === 'loadout') {
      renderLoadout();
    } else if (ui.screen === 'help') {
      renderHelp();
    } else if (ui.screen === 'ending' && ui.ending) {
      renderEnding();
    } else if (ui.screen === 'battle' && ui.game) {
      if (ui.game.feverChance) {
        ui.activeMachine = ui.game.feverChance.machineId;
      }
      renderSlotPanel(ui.game);
      renderBattlefield(ui.game);
      if (ui.game.feverChance) {
        ui.hitAreas.length = 0;
        renderFeverChanceOverlay(ui.game);
      } else if (ui.endSequence) {
        ui.hitAreas.length = 0;
      } else if (ui.activeTutorial) {
        drawTutorialOnTop = true;
      }
    } else if (ui.screen === 'result' && ui.game) {
      renderResult(ui.game);
    }

    // Cross-panel golden particle stream (big win / jackpot) & full-screen impact frame
    drawBurstParticles();
    renderFxLayer('screen');
    if (
      ui.effects.toast &&
      !drawTutorialOnTop &&
      (ui.screen === 'result' || (ui.screen === 'battle' && ui.game && ui.game.feverChance))
    ) {
      drawRect(W - 102, 24, 98, 15, 'rgba(20, 15, 11, 0.92)', '#9e7838', 1);
      drawText(ui.effects.toast.text, W - 53, 31.5, 7.5, ui.effects.toast.color, 'center', 'bold');
    }
    // First-battle tutorial overlay ALWAYS draws above every effect, banner, particle, and shake
    if (drawTutorialOnTop) {
      ui.hitAreas.length = 0;
      renderTutorialOverlay();
    }
    drawBgmButton();
    drawSpeakerButton();
  }

  // ===== INPUT =====
  function clientToCanvas(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  }

  function findHitArea(x, y) {
    for (let i = ui.hitAreas.length - 1; i >= 0; i--) {
      const a = ui.hitAreas[i];
      if (x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h) {
        return a;
      }
    }
    return null;
  }

  canvas.addEventListener('pointermove', function (e) {
    const pt = clientToCanvas(e.clientX, e.clientY);
    const hit = findHitArea(pt.x, pt.y);
    ui.hoverId = hit ? hit.id : null;
  });

  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    const pt = clientToCanvas(e.clientX, e.clientY);
    const hit = findHitArea(pt.x, pt.y);
    if (hit && (hit.id === 'btn_mute' || hit.id === 'btn_bgm') && typeof hit.action === 'function') {
      if (ui.screen === 'title' && ui.resetConfirmTimer > 0) {
        ui.resetConfirmTimer = 0;
      }
      hit.action();
      return;
    }
    AUDIO.unlock();
    if (ui.screen === 'ending' && ui.ending) {
      const skipGuard =
        CONFIG.ending && typeof CONFIG.ending.skipGuardSeconds === 'number'
          ? CONFIG.ending.skipGuardSeconds
          : 1.0;
      if (ui.ending.elapsed >= skipGuard) {
        finishEnding();
      }
      return;
    }
    if (ui.screen === 'battle' && ui.activeTutorial) {
      if (hit && hit.id === 'btn_tut_skip') {
        skipAllTutorials();
      } else {
        dismissActiveTutorial();
      }
      return;
    }
    if (ui.screen === 'battle' && ((ui.game && ui.game.feverChance) || ui.endSequence)) {
      return;
    }
    if (ui.screen === 'title' && ui.resetConfirmTimer > 0 && (!hit || hit.id !== 'btn_reset_save')) {
      ui.resetConfirmTimer = 0;
      if (!hit) {
        ui.effects.toast = null;
      }
    }
    if (hit && typeof hit.action === 'function') {
      hit.action();
      evaluateTutorials();
    }
  });

  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;

    if (e.code === 'KeyM') {
      e.preventDefault();
      const nextMuted = AUDIO.toggleMute();
      AUDIO.unlock();
      showToast(nextMuted ? '소리 끔 (M)' : '소리 켬 (M)', nextMuted ? '#fca5a5' : '#fde68a');
      return;
    }

    if (e.code === 'KeyB') {
      e.preventDefault();
      const nextOn = AUDIO.toggleBgm();
      AUDIO.unlock();
      showToast(nextOn ? '음악 켬 (B)' : '음악 끔 (B)', nextOn ? '#fde68a' : '#fca5a5');
      return;
    }

    AUDIO.unlock();

    if (ui.screen === 'ending' && ui.ending) {
      e.preventDefault();
      const skipGuard =
        CONFIG.ending && typeof CONFIG.ending.skipGuardSeconds === 'number'
          ? CONFIG.ending.skipGuardSeconds
          : 1.0;
      if (ui.ending.elapsed >= skipGuard) {
        finishEnding();
      }
      return;
    }

    if (ui.screen === 'battle' && ui.activeTutorial) {
      e.preventDefault();
      if (e.code === 'Space' || e.code === 'Enter') {
        dismissActiveTutorial();
      }
      return;
    }

    if (ui.screen === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        openStageSelect();
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        openHelp(0, 'title');
      } else if (e.code === 'KeyL') {
        e.preventDefault();
        ui.resetConfirmTimer = 0;
        triggerExitToSiteList();
      }
      return;
    }

    if (ui.screen === 'stageSelect') {
      const stageSlots = [];
      for (let s = 1; s <= CONFIG.stages.length; s++) {
        stageSlots.push(s);
      }
      stageSlots.push('endless');
      const curIdx = stageSlots.indexOf(ui.selectedStage);

      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        openLoadout(ui.selectedStage);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        openTitle();
      } else if (e.code === 'KeyT') {
        e.preventDefault();
        openTraining('stageSelect');
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        openHelp(0, 'stageSelect');
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        for (let idx = curIdx - 1; idx >= 0; idx--) {
          if (META.isStageUnlocked(ui.save, stageSlots[idx])) {
            ui.selectedStage = stageSlots[idx];
            break;
          }
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        for (let idx = curIdx + 1; idx < stageSlots.length; idx++) {
          if (META.isStageUnlocked(ui.save, stageSlots[idx])) {
            ui.selectedStage = stageSlots[idx];
            break;
          }
        }
      } else if (e.code && e.code.indexOf('Digit') === 0) {
        const num = Number(e.code.slice(5));
        if (num >= 1 && num <= CONFIG.stages.length) {
          e.preventDefault();
          if (META.isStageUnlocked(ui.save, num)) {
            ui.selectedStage = num;
          } else {
            showToast((num - 1) + '스테이지를 먼저 클리어해 주세요.', '#f87171');
          }
        } else if (num === CONFIG.stages.length + 1) {
          e.preventDefault();
          if (META.isEndlessUnlocked(ui.save)) {
            ui.selectedStage = 'endless';
          } else {
            showToast('5스테이지를 먼저 클리어해 주세요.', '#f87171');
          }
        }
      }
      return;
    }

    if (ui.screen === 'help') {
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        ui.helpPage = Math.max(0, ui.helpPage - 1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        ui.helpPage = Math.min(HELP_PAGES.length - 1, ui.helpPage + 1);
      } else if (e.code === 'Escape' || e.code === 'KeyH') {
        e.preventDefault();
        closeHelp();
      }
      return;
    }

    if (ui.screen === 'training') {
      if (e.code === 'Escape') {
        e.preventDefault();
        setScreen(ui.trainingReturnScreen || 'stageSelect');
        syncBgmState();
      }
      return;
    }

    if (ui.screen === 'loadout') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        startBattle();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        openStageSelect();
      }
      return;
    }

    if (ui.screen === 'result') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        startBattle();
      } else if (e.code === 'KeyT') {
        e.preventDefault();
        openTraining('result');
      } else if (e.code === 'Escape') {
        e.preventDefault();
        openStageSelect();
      }
      return;
    }

    if (ui.screen === 'battle' && ui.game) {
      const game = ui.game;
      if (game.feverChance || ui.endSequence) {
        if (
          e.code === 'Space' ||
          e.code === 'Enter' ||
          e.code === 'KeyD' ||
          e.code === 'Digit1' ||
          e.code === 'Digit2' ||
          e.code === 'KeyQ' ||
          e.code === 'KeyW' ||
          e.code === 'KeyE' ||
          e.code === 'KeyR'
        ) {
          e.preventDefault();
        }
        return;
      }

      const charmSlots = (CONFIG.charms && CONFIG.charms.slots) || [];
      for (let si = 0; si < charmSlots.length; si++) {
        if (charmSlots[si].keyCode === e.code) {
          e.preventDefault();
          triggerUseCharm(game, charmSlots[si].symbolId);
          evaluateTutorials();
          return;
        }
      }

      const mId = ui.activeMachine;
      const machine = game.machines[mId];
      if (e.code === 'Space') {
        e.preventDefault();
        if (!machine.unlocked) {
          showToast('먼저 상급 부적함을 열어 주세요 (120 엽전).', '#fbbf24');
          return;
        }
        if (isRevealBlockingButtons(machine)) {
          return;
        }
        const res = ENGINE.spin(game, mId);
        if (!res.ok && res.reason === 'insufficient_coins') {
          showToast('엽전이 부족합니다.', '#f87171');
        }
        consumeEngineEvents();
        evaluateTutorials();
      } else if (e.code === 'Digit1') {
        e.preventDefault();
        ui.activeMachine = 'low';
      } else if (e.code === 'Digit2') {
        e.preventDefault();
        ui.activeMachine = 'high';
      } else if (e.code === 'Enter') {
        e.preventDefault();
        if (isRevealBlockingButtons(machine)) return;
        ENGINE.acceptReward(game, mId);
        consumeEngineEvents();
        evaluateTutorials();
      } else if (e.code === 'KeyD') {
        e.preventDefault();
        if (isRevealBlockingButtons(machine)) return;
        ENGINE.doubleReward(game, mId);
        consumeEngineEvents();
        evaluateTutorials();
      }
    }
  });

  // ===== MAIN LOOP =====
  let lastTimestamp = null;
  function frame(timestamp) {
    if (lastTimestamp === null) {
      lastTimestamp = timestamp;
    }
    const dt = Math.min(0.1, Math.max(0, (timestamp - lastTimestamp) / 1000));
    lastTimestamp = timestamp;
    ui.clock += dt;

    if (ui.screen === 'battle' && ui.activeTutorial) {
      // Freeze engine & battle/reel timers while tutorial modal is up; keep BGM running
      syncBgmState();
      AUDIO.updateBgm(dt);
      render();
      window.requestAnimationFrame(frame);
      return;
    }

    if (ui.screen === 'battle' && ui.game && !ui.endSequence) {
      const wasFeverPaused = Boolean(ui.game.feverChance);
      ENGINE.step(ui.game, dt);
      consumeEngineEvents();
      if (ui.game.feverChance) {
        ui.effects.feverJustEnded = false;
      } else if (wasFeverPaused) {
        ui.effects.feverJustEnded = true;
      } else if (dt > 0) {
        ui.effects.feverJustEnded = false;
      }
    }
    updateEffects(dt);
    evaluateTutorials();
    syncBgmState();
    AUDIO.updateBgm(dt);
    render();
    window.requestAnimationFrame(frame);
  }

  // ===== QA HOOK (?qa query parameter only) =====
  function isQaModeEnabled() {
    try {
      const search =
        window.location && typeof window.location.search === 'string'
          ? window.location.search
          : '';
      if (!search) return false;
      if (typeof URLSearchParams === 'function') {
        return new URLSearchParams(search).has('qa');
      }
      return /(?:^\?|&)qa(?:=|&|$)/.test(search);
    } catch (_) {
      return false;
    }
  }

  if (isQaModeEnabled()) {
    const qaApi = {
      get screen() {
        return ui.screen;
      },
      get game() {
        return ui.game;
      },
      get ending() {
        return ui.ending;
      },
      get activeTutorial() {
        return ui.activeTutorial ? ui.activeTutorial.id : null;
      },
      get save() {
        return ui.save;
      },
      setSave: function (rawSave) {
        const clean = META.sanitizeSave(rawSave);
        persistSave(clean);
        ui.pendingStageUnlockId = null;
        ui.pendingEndlessUnlock = false;
        ui.showResultTrainingTip = false;
        ui.selectedStage = getHighestUnlockedStage(ui.save);
        const ld = META.getStageLoadout(ui.save, ui.selectedStage);
        ui.loadout = { low: ld.low.slice(), high: ld.high.slice() };
        setScreen('stageSelect');
        ui.game = null;
        ui.lastResult = null;
        ui.ending = null;
        ui.resetConfirmTimer = 0;
        ui.exitConfirmTimer = 0;
        resetEffects();
        syncBgmState();
        render();
        return ui.save;
      },
      startStage: function (stageId, options) {
        const opts = options || {};
        const isEndless = stageId === 'endless';
        const totalStages = CONFIG.stages.length;
        const targetStage = isEndless
          ? 'endless'
          : Math.max(1, Math.min(totalStages, Math.floor(Number(stageId) || 1)));
        ui.selectedStage = targetStage;
        const baseLoadout = opts.loadout
          ? opts.loadout
          : META.isStageUnlocked(ui.save, targetStage)
          ? META.getStageLoadout(ui.save, targetStage)
          : isEndless
          ? META.getDefaultLoadoutForEndless()
          : META.getDefaultLoadoutForStage(targetStage);
        ui.loadout = {
          low: baseLoadout.low.slice(),
          high: baseLoadout.high.slice(),
        };
        ui.pendingStageUnlockId = null;
        ui.pendingEndlessUnlock = false;
        ui.showResultTrainingTip = false;
        ui.ending = null;
        resetEffects();
        ui.lastResult = null;
        ui.activeMachine = 'low';
        ui.game = ENGINE.createGame(
          isEndless
            ? {
                mode: 'endless',
                seed: opts.seed !== undefined ? opts.seed : makeSeed(),
                training: opts.training || ui.save.training,
                loadout: {
                  low: ui.loadout.low.slice(),
                  high: ui.loadout.high.slice(),
                },
              }
            : {
                seed: opts.seed !== undefined ? opts.seed : makeSeed(),
                stage: targetStage,
                training: opts.training || ui.save.training,
                loadout: {
                  low: ui.loadout.low.slice(),
                  high: ui.loadout.high.slice(),
                },
              }
        );
        if (typeof opts.coins === 'number') ui.game.coins = opts.coins;
        if (typeof opts.castleHp === 'number') ui.game.castleHp = opts.castleHp;
        if (opts.charms && typeof opts.charms === 'object') {
          const cKeys = Object.keys(opts.charms);
          for (let i = 0; i < cKeys.length; i++) {
            ui.game.charms[cKeys[i]] = opts.charms[cKeys[i]];
          }
        }
        ui.effects.displayCoins = ui.game.coins;
        initSkyForStage(ui.game.stage, ui.game.wave, ui.game.mode);
        setScreen('battle');
        consumeEngineEvents();
        if (!opts.skipTutorial) {
          evaluateTutorials();
        }
        syncBgmState();
        render();
        return ui.game;
      },
      startEndless: function (options) {
        return qaApi.startStage('endless', options);
      },
      showTitle: function () {
        openTitle();
        render();
        return ui.screen;
      },
      showEnding: function (options) {
        const opts = options || {};
        openEnding(opts.returnTo || 'stageSelect');
        render();
        return ui.ending;
      },
      finish: function (outcome) {
        if (ui.screen !== 'battle' || !ui.game || ui.game.phase !== 'playing') {
          return { ok: false, reason: 'not_in_active_battle' };
        }
        const wantWin = outcome === 'win' || outcome === 'victory';
        if (wantWin && ui.game.mode === 'endless') {
          return { ok: false, reason: 'endless_no_victory' };
        }
        ui.activeTutorial = null;
        ui.game.feverChance = null;
        if (wantWin) {
          ui.game.phase = 'victory';
          ui.game.spawnQueue = [];
          ui.game.enemies = [];
          ui.game.events.push({ type: 'game_over', phase: 'victory' });
        } else {
          ui.game.castleHp = 0;
          ui.game.phase = 'defeat';
          ui.game.events.push({ type: 'game_over', phase: 'defeat' });
        }
        consumeEngineEvents();
        syncBgmState();
        render();
        return {
          ok: true,
          phase: ui.game.phase,
          screen: ui.screen,
          endSequence: ui.endSequence,
        };
      },
      advance: function (seconds) {
        const total = Math.max(0, Number(seconds) || 0);
        const stepSize = CONFIG.battle.maxSubStep || 0.05;
        let rem = total;
        while (rem > 1e-9) {
          const dt = Math.min(stepSize, rem);
          rem -= dt;
          ui.clock += dt;
          if (ui.screen === 'battle' && ui.activeTutorial) {
            syncBgmState();
            AUDIO.updateBgm(dt);
            continue;
          }
          if (ui.screen === 'battle' && ui.game && !ui.endSequence) {
            const wasFeverPaused = Boolean(ui.game.feverChance);
            ENGINE.step(ui.game, dt);
            consumeEngineEvents();
            if (ui.game.feverChance) {
              ui.effects.feverJustEnded = false;
            } else if (wasFeverPaused) {
              ui.effects.feverJustEnded = true;
            } else if (dt > 0) {
              ui.effects.feverJustEnded = false;
            }
          }
          updateEffects(dt);
          evaluateTutorials();
          syncBgmState();
          AUDIO.updateBgm(dt);
        }
        render();
      },
    };
    window.__summonSlotQA = qaApi;
  }

  syncBgmState();
  render();
  window.requestAnimationFrame(frame);
})();
