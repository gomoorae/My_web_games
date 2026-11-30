(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const config = require('./config.js');
    const api = factory(config);
    module.exports = api;
    root.SummonSlotMeta = api;
  } else {
    root.SummonSlotMeta = factory(root.SummonSlotConfig);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG) {
  'use strict';

  const STAGES = CONFIG.stages || [];
  const STAGE_COUNT = STAGES.length;
  const STAGE_BY_ID = {};
  for (let i = 0; i < STAGES.length; i++) {
    STAGE_BY_ID[STAGES[i].id] = STAGES[i];
  }

  const TRAINING_LIST = CONFIG.training || [];
  const TRAINING_BY_ID = {};
  for (let i = 0; i < TRAINING_LIST.length; i++) {
    TRAINING_BY_ID[TRAINING_LIST[i].id] = TRAINING_LIST[i];
  }

  function getStageConfig(stageId) {
    const id = Number(stageId);
    if (!Number.isInteger(id)) return null;
    return STAGE_BY_ID[id] || null;
  }

  function getTrainingDef(id) {
    return TRAINING_BY_ID[id] || null;
  }

  function createDefaultTraining() {
    const out = {};
    for (let i = 0; i < TRAINING_LIST.length; i++) {
      out[TRAINING_LIST[i].id] = 0;
    }
    return out;
  }

  function sanitizeTraining(raw) {
    const out = createDefaultTraining();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return out;
    }
    for (let i = 0; i < TRAINING_LIST.length; i++) {
      const def = TRAINING_LIST[i];
      const val = Number(raw[def.id]);
      if (Number.isFinite(val)) {
        out[def.id] = Math.max(0, Math.min(def.maxLevel, Math.floor(val)));
      }
    }
    return out;
  }

  function getTrainingPreset(mode) {
    const out = createDefaultTraining();
    if (mode === 'none' || !mode) {
      return out;
    }
    for (let i = 0; i < TRAINING_LIST.length; i++) {
      const def = TRAINING_LIST[i];
      if (mode === 'half') {
        out[def.id] = Math.ceil(def.maxLevel / 2);
      } else if (mode === 'full') {
        out[def.id] = def.maxLevel;
      }
    }
    return out;
  }

  function getTrainingEffects(training) {
    const t = sanitizeTraining(training);
    const castleDef = TRAINING_BY_ID.castleHp;
    const coinsDef = TRAINING_BY_ID.startingCoins;
    const incomeDef = TRAINING_BY_ID.passiveIncome;
    const summonDef = TRAINING_BY_ID.summonStats;
    const itemDef = TRAINING_BY_ID.itemEffect;
    const feverDef = TRAINING_BY_ID.startingFeverGauge;
    const consolationDef = TRAINING_BY_ID.consolationBonus;

    const round6 = function (v) {
      return Math.round(v * 1e6) / 1e6;
    };

    return {
      castleHpBonus: castleDef ? t.castleHp * castleDef.perLevel : 0,
      startingCoinsBonus: coinsDef ? t.startingCoins * coinsDef.perLevel : 0,
      passiveIncomeBonus: incomeDef ? round6(t.passiveIncome * incomeDef.perLevel) : 0,
      summonStatMult: summonDef ? round6(1 + t.summonStats * summonDef.perLevel) : 1,
      itemEffectMult: itemDef ? round6(1 + t.itemEffect * itemDef.perLevel) : 1,
      startingFeverGauge: feverDef ? t.startingFeverGauge * feverDef.perLevel : 0,
      consolationBonus: consolationDef ? t.consolationBonus * consolationDef.perLevel : 0,
    };
  }

  function getTrainingCost(id, currentLevel) {
    const def = TRAINING_BY_ID[id];
    if (!def) return null;
    const lvl = Number(currentLevel);
    if (!Number.isInteger(lvl) || lvl < 0 || lvl >= def.maxLevel) {
      return null;
    }
    return def.costs[lvl];
  }

  function sanitizeClearedStages(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const n = raw[i];
      if (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= STAGE_COUNT && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    out.sort(function (a, b) {
      return a - b;
    });
    return out;
  }

  function extractClearedStages(saveOrCleared) {
    if (Array.isArray(saveOrCleared)) {
      return sanitizeClearedStages(saveOrCleared);
    }
    if (saveOrCleared && typeof saveOrCleared === 'object') {
      return sanitizeClearedStages(saveOrCleared.clearedStages);
    }
    return [];
  }

  function isStageUnlocked(saveOrCleared, stageId) {
    if (stageId === 'endless') {
      return isEndlessUnlocked(saveOrCleared);
    }
    const id = Number(stageId);
    if (!Number.isInteger(id) || id < 1 || id > STAGE_COUNT) {
      return false;
    }
    if (id === 1) return true;
    const cleared = extractClearedStages(saveOrCleared);
    return cleared.indexOf(id - 1) >= 0 || cleared.indexOf(id) >= 0;
  }

  function isEndlessUnlocked(saveOrCleared) {
    const unlockStage = (CONFIG.endless && CONFIG.endless.unlockStage) || STAGE_COUNT;
    const cleared = extractClearedStages(saveOrCleared);
    return cleared.indexOf(unlockStage) >= 0;
  }

  function getUnlockedSymbols(saveOrCleared) {
    const cleared = extractClearedStages(saveOrCleared);
    const unlockedSet = new Set();

    const initLow = CONFIG.meta.initialUnlocked.low || [];
    const initHigh = CONFIG.meta.initialUnlocked.high || [];
    for (let i = 0; i < initLow.length; i++) unlockedSet.add(initLow[i]);
    for (let i = 0; i < initHigh.length; i++) unlockedSet.add(initHigh[i]);

    for (let i = 0; i < STAGES.length; i++) {
      const st = STAGES[i];
      if (cleared.indexOf(st.id) >= 0 && Array.isArray(st.firstClearUnlocks)) {
        for (let j = 0; j < st.firstClearUnlocks.length; j++) {
          unlockedSet.add(st.firstClearUnlocks[j]);
        }
      }
    }

    const low = CONFIG.machines.low.pool.filter(function (id) {
      return unlockedSet.has(id);
    });
    const high = CONFIG.machines.high.pool.filter(function (id) {
      return unlockedSet.has(id);
    });

    return {
      low: low,
      high: high,
      all: low.concat(high),
    };
  }

  function isSymbolUnlocked(saveOrCleared, symbolId) {
    const unlocked = getUnlockedSymbols(saveOrCleared);
    return unlocked.all.indexOf(symbolId) >= 0;
  }

  function getSymbolUnlockStage(symbolId) {
    const initLow = CONFIG.meta.initialUnlocked.low || [];
    const initHigh = CONFIG.meta.initialUnlocked.high || [];
    if (initLow.indexOf(symbolId) >= 0 || initHigh.indexOf(symbolId) >= 0) {
      return 0;
    }
    for (let i = 0; i < STAGES.length; i++) {
      const st = STAGES[i];
      if (Array.isArray(st.firstClearUnlocks) && st.firstClearUnlocks.indexOf(symbolId) >= 0) {
        return st.id;
      }
    }
    return null;
  }

  function pickDefaultForMachine(machineId, preferred, unlockedList) {
    const size = CONFIG.slot.loadoutSize;
    const out = [];
    for (let i = 0; i < preferred.length && out.length < size; i++) {
      if (unlockedList.indexOf(preferred[i]) >= 0 && out.indexOf(preferred[i]) < 0) {
        out.push(preferred[i]);
      }
    }
    for (let i = 0; i < unlockedList.length && out.length < size; i++) {
      if (out.indexOf(unlockedList[i]) < 0) {
        out.push(unlockedList[i]);
      }
    }
    return out;
  }

  function getDefaultLoadoutForCleared(saveOrCleared) {
    const unlocked = getUnlockedSymbols(saveOrCleared);
    const preferredLow = CONFIG.machines.low.defaultLoadout;
    const preferredHigh =
      unlocked.high.indexOf('fox') >= 0
        ? ['swordsman', 'general', 'lightning', 'fox']
        : CONFIG.machines.high.defaultLoadout;
    return {
      low: pickDefaultForMachine('low', preferredLow, unlocked.low),
      high: pickDefaultForMachine('high', preferredHigh, unlocked.high),
    };
  }

  function getDefaultLoadoutForStage(stageId) {
    if (stageId === 'endless') {
      return getDefaultLoadoutForEndless();
    }
    const id = Math.max(1, Math.min(STAGE_COUNT, Math.floor(Number(stageId) || 1)));
    const cleared = [];
    for (let s = 1; s < id; s++) {
      cleared.push(s);
    }
    return getDefaultLoadoutForCleared(cleared);
  }

  function getDefaultLoadoutForEndless() {
    const allCleared = [];
    for (let s = 1; s <= STAGE_COUNT; s++) {
      allCleared.push(s);
    }
    return getDefaultLoadoutForCleared(allCleared);
  }

  function sanitizeMachineLoadout(machineId, picks, unlockedList) {
    const mCfg = CONFIG.machines[machineId];
    if (!mCfg || !Array.isArray(picks) || picks.length !== CONFIG.slot.loadoutSize) {
      return null;
    }
    const seen = new Set();
    const out = [];
    for (let i = 0; i < picks.length; i++) {
      const sym = picks[i];
      if (
        typeof sym !== 'string' ||
        seen.has(sym) ||
        mCfg.pool.indexOf(sym) < 0 ||
        unlockedList.indexOf(sym) < 0
      ) {
        return null;
      }
      seen.add(sym);
      out.push(sym);
    }
    return out;
  }

  const TUTORIAL_STEP_IDS = [1, 2, 3, 4, 5, 6];

  function sanitizeTutorialSeen(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const n = raw[i];
      if (
        typeof n === 'number' &&
        Number.isInteger(n) &&
        TUTORIAL_STEP_IDS.indexOf(n) >= 0 &&
        !seen.has(n)
      ) {
        seen.add(n);
        out.push(n);
      }
    }
    out.sort(function (a, b) {
      return a - b;
    });
    return out;
  }

  function sanitizeNonNegInt(raw) {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function createDefaultSave() {
    return {
      version: CONFIG.meta.saveVersion,
      merit: 0,
      training: createDefaultTraining(),
      clearedStages: [],
      stageLoadouts: {},
      tutorialDone: false,
      tutorialSeen: [],
      resultTrainingTipSeen: false,
      endlessBestWave: 0,
      totalRuns: 0,
      totalKills: 0,
      totalMeritEarned: 0,
      endingSeen: false,
    };
  }

  function sanitizeSave(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return createDefaultSave();
    }
    const merit = sanitizeNonNegInt(raw.merit);
    const training = sanitizeTraining(raw.training);
    const clearedStages = sanitizeClearedStages(raw.clearedStages);
    const unlocked = getUnlockedSymbols(clearedStages);
    const defaults = getDefaultLoadoutForCleared(clearedStages);
    const stageLoadouts = {};

    if (raw.stageLoadouts && typeof raw.stageLoadouts === 'object' && !Array.isArray(raw.stageLoadouts)) {
      const loadoutKeys = [];
      for (let s = 1; s <= STAGE_COUNT; s++) {
        loadoutKeys.push(String(s));
      }
      loadoutKeys.push('endless');
      for (let idx = 0; idx < loadoutKeys.length; idx++) {
        const key = loadoutKeys[idx];
        const entry = raw.stageLoadouts[key];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          continue;
        }
        const low = sanitizeMachineLoadout('low', entry.low, unlocked.low);
        const high = sanitizeMachineLoadout('high', entry.high, unlocked.high);
        if (low || high) {
          stageLoadouts[key] = {
            low: low || defaults.low.slice(),
            high: high || defaults.high.slice(),
          };
        }
      }
    }

    const clearedStage1 = clearedStages.indexOf(1) >= 0;
    const tutorialSeen = sanitizeTutorialSeen(raw.tutorialSeen);
    const allStepsSeen = tutorialSeen.length === TUTORIAL_STEP_IDS.length;
    const tutorialDone =
      typeof raw.tutorialDone === 'boolean'
        ? raw.tutorialDone || allStepsSeen
        : clearedStage1 || allStepsSeen;
    const resultTrainingTipSeen =
      typeof raw.resultTrainingTipSeen === 'boolean'
        ? raw.resultTrainingTipSeen
        : clearedStage1;

    return {
      version: CONFIG.meta.saveVersion,
      merit: merit,
      training: training,
      clearedStages: clearedStages,
      stageLoadouts: stageLoadouts,
      tutorialDone: tutorialDone,
      tutorialSeen: tutorialSeen,
      resultTrainingTipSeen: resultTrainingTipSeen,
      endlessBestWave: sanitizeNonNegInt(raw.endlessBestWave),
      totalRuns: sanitizeNonNegInt(raw.totalRuns),
      totalKills: sanitizeNonNegInt(raw.totalKills),
      totalMeritEarned: sanitizeNonNegInt(raw.totalMeritEarned),
      endingSeen: raw.endingSeen === true,
    };
  }

  function markEndingSeen(save) {
    const clean = sanitizeSave(save);
    clean.endingSeen = true;
    return clean;
  }

  function getTotalTrainingLevels(save) {
    const clean = sanitizeSave(save);
    let total = 0;
    for (let i = 0; i < TRAINING_LIST.length; i++) {
      total += clean.training[TRAINING_LIST[i].id] || 0;
    }
    return total;
  }

  function isTutorialDone(save) {
    return sanitizeSave(save).tutorialDone;
  }

  function markTutorialStepSeen(save, stepId) {
    const clean = sanitizeSave(save);
    const id = Number(stepId);
    if (!Number.isInteger(id) || TUTORIAL_STEP_IDS.indexOf(id) < 0) {
      return clean;
    }
    if (clean.tutorialSeen.indexOf(id) < 0) {
      clean.tutorialSeen = sanitizeTutorialSeen(clean.tutorialSeen.concat([id]));
    }
    if (clean.tutorialSeen.length === TUTORIAL_STEP_IDS.length) {
      clean.tutorialDone = true;
    }
    return clean;
  }

  function markTutorialDone(save) {
    const clean = sanitizeSave(save);
    clean.tutorialDone = true;
    return clean;
  }

  function resetTutorial(save) {
    const clean = sanitizeSave(save);
    clean.tutorialDone = false;
    clean.tutorialSeen = [];
    clean.resultTrainingTipSeen = false;
    return clean;
  }

  function markResultTrainingTipSeen(save) {
    const clean = sanitizeSave(save);
    clean.resultTrainingTipSeen = true;
    return clean;
  }

  function parseSaveJson(jsonStr) {
    if (typeof jsonStr !== 'string' || jsonStr.trim().length === 0) {
      return createDefaultSave();
    }
    try {
      const parsed = JSON.parse(jsonStr);
      return sanitizeSave(parsed);
    } catch (_err) {
      return createDefaultSave();
    }
  }

  function serializeSave(save) {
    return JSON.stringify(sanitizeSave(save));
  }

  function getStageLoadout(save, stageId) {
    const clean = sanitizeSave(save);
    const defaults = getDefaultLoadoutForCleared(clean.clearedStages);
    const key = String(stageId);
    const stored = clean.stageLoadouts[key];
    if (!stored) {
      return {
        low: defaults.low.slice(),
        high: defaults.high.slice(),
      };
    }
    return {
      low: stored.low.slice(),
      high: stored.high.slice(),
    };
  }

  function setStageLoadout(save, stageId, loadout) {
    const clean = sanitizeSave(save);
    let key = null;
    if (stageId === 'endless') {
      key = 'endless';
    } else {
      const id = Number(stageId);
      if (!Number.isInteger(id) || id < 1 || id > STAGE_COUNT) {
        return clean;
      }
      key = String(id);
    }
    const unlocked = getUnlockedSymbols(clean.clearedStages);
    const defaults = getDefaultLoadoutForCleared(clean.clearedStages);
    const low = loadout && sanitizeMachineLoadout('low', loadout.low, unlocked.low);
    const high = loadout && sanitizeMachineLoadout('high', loadout.high, unlocked.high);
    clean.stageLoadouts[key] = {
      low: low || defaults.low.slice(),
      high: high || defaults.high.slice(),
    };
    return clean;
  }

  function calculateMerit(bountyEarned, stageId) {
    const bounty = Number(bountyEarned);
    if (!Number.isFinite(bounty) || bounty <= 0) {
      return 0;
    }
    const endlessBase = (CONFIG.endless && CONFIG.endless.baseStage) || STAGE_COUNT;
    const stage =
      stageId === 'endless'
        ? endlessBase
        : Math.max(1, Math.min(STAGE_COUNT, Math.floor(Number(stageId) || 1)));
    const divisor = CONFIG.meta.bountyDivisor;
    const bonusPerStage = CONFIG.meta.stageBonusPerStage;
    const scaledMult = Math.round((1 + bonusPerStage * (stage - 1)) * 1000);
    return Math.floor((bounty * scaledMult) / (divisor * 1000));
  }

  function canBuyTraining(save, id) {
    const clean = sanitizeSave(save);
    const def = TRAINING_BY_ID[id];
    if (!def) return false;
    const current = clean.training[id];
    const cost = getTrainingCost(id, current);
    if (cost === null) return false;
    return clean.merit >= cost;
  }

  function buyTraining(save, id) {
    const clean = sanitizeSave(save);
    const def = TRAINING_BY_ID[id];
    if (!def) {
      return { ok: false, reason: 'unknown_training', save: clean };
    }
    const current = clean.training[id];
    const cost = getTrainingCost(id, current);
    if (cost === null) {
      return { ok: false, reason: 'max_level', save: clean };
    }
    if (clean.merit < cost) {
      return { ok: false, reason: 'insufficient_merit', save: clean, cost: cost };
    }
    clean.merit -= cost;
    clean.training[id] = current + 1;
    return {
      ok: true,
      save: clean,
      id: id,
      cost: cost,
      level: clean.training[id],
    };
  }

  function applyBattleResult(save, result) {
    const clean = sanitizeSave(save);
    const info = result || {};
    const isEndless = info.mode === 'endless' || info.endless === true || info.stage === 'endless';
    const endlessBase = (CONFIG.endless && CONFIG.endless.baseStage) || STAGE_COUNT;
    const stageId = isEndless
      ? endlessBase
      : Math.max(1, Math.min(STAGE_COUNT, Math.floor(Number(info.stage) || 1)));
    const kills = Math.max(0, Math.floor(Number(info.kills) || 0));
    const bountyEarned = Math.max(0, Number(info.bountyEarned) || 0);
    const waveReached = Math.max(1, Math.floor(Number(info.wave) || 1));
    const victory = isEndless ? false : Boolean(info.victory);

    if (info.aborted) {
      return {
        save: clean,
        mode: isEndless ? 'endless' : 'stage',
        stage: stageId,
        waveReached: waveReached,
        isNewRecord: false,
        victory: false,
        aborted: true,
        kills: kills,
        bountyEarned: bountyEarned,
        baseMerit: 0,
        firstClearBonus: 0,
        totalMerit: 0,
        isFirstClear: false,
        newlyUnlockedSymbols: [],
        newlyUnlockedStage: null,
        newlyUnlockedEndless: false,
        shouldPlayEnding: false,
      };
    }

    const baseMerit = calculateMerit(bountyEarned, isEndless ? 'endless' : stageId);
    const alreadyCleared = !isEndless && clean.clearedStages.indexOf(stageId) >= 0;
    const isFirstClear = !isEndless && victory && !alreadyCleared;
    const firstClearBonus = isFirstClear ? CONFIG.meta.firstClearBonus : 0;
    const totalMerit = baseMerit + firstClearBonus;

    clean.merit += totalMerit;
    clean.totalRuns += 1;
    clean.totalKills += kills;
    clean.totalMeritEarned += totalMerit;

    let isNewRecord = false;
    if (isEndless) {
      if (waveReached > clean.endlessBestWave) {
        clean.endlessBestWave = waveReached;
        isNewRecord = true;
      }
    }

    const stageCfg = getStageConfig(stageId);
    let newlyUnlockedSymbols = [];
    let newlyUnlockedStage = null;
    let newlyUnlockedEndless = false;
    let shouldPlayEnding = false;

    if (isFirstClear) {
      clean.clearedStages = sanitizeClearedStages(clean.clearedStages.concat([stageId]));
      if (stageCfg && Array.isArray(stageCfg.firstClearUnlocks)) {
        newlyUnlockedSymbols = stageCfg.firstClearUnlocks.slice();
      }
      if (stageId < STAGE_COUNT) {
        newlyUnlockedStage = stageId + 1;
      }
      const unlockEndlessStage = (CONFIG.endless && CONFIG.endless.unlockStage) || STAGE_COUNT;
      if (stageId === unlockEndlessStage) {
        newlyUnlockedEndless = true;
        if (!clean.endingSeen) {
          shouldPlayEnding = true;
        }
      }
    }

    return {
      save: clean,
      mode: isEndless ? 'endless' : 'stage',
      stage: stageId,
      waveReached: waveReached,
      isNewRecord: isNewRecord,
      victory: victory,
      aborted: false,
      kills: kills,
      bountyEarned: bountyEarned,
      baseMerit: baseMerit,
      firstClearBonus: firstClearBonus,
      totalMerit: totalMerit,
      isFirstClear: isFirstClear,
      newlyUnlockedSymbols: newlyUnlockedSymbols,
      newlyUnlockedStage: newlyUnlockedStage,
      newlyUnlockedEndless: newlyUnlockedEndless,
      shouldPlayEnding: shouldPlayEnding,
    };
  }

  return {
    getStageConfig: getStageConfig,
    getTrainingDef: getTrainingDef,
    createDefaultTraining: createDefaultTraining,
    sanitizeTraining: sanitizeTraining,
    getTrainingPreset: getTrainingPreset,
    getTrainingEffects: getTrainingEffects,
    getTrainingCost: getTrainingCost,
    getTotalTrainingLevels: getTotalTrainingLevels,
    sanitizeClearedStages: sanitizeClearedStages,
    sanitizeTutorialSeen: sanitizeTutorialSeen,
    TUTORIAL_STEP_IDS: TUTORIAL_STEP_IDS,
    isTutorialDone: isTutorialDone,
    markTutorialStepSeen: markTutorialStepSeen,
    markTutorialDone: markTutorialDone,
    resetTutorial: resetTutorial,
    markResultTrainingTipSeen: markResultTrainingTipSeen,
    markEndingSeen: markEndingSeen,
    isStageUnlocked: isStageUnlocked,
    isEndlessUnlocked: isEndlessUnlocked,
    getUnlockedSymbols: getUnlockedSymbols,
    isSymbolUnlocked: isSymbolUnlocked,
    getSymbolUnlockStage: getSymbolUnlockStage,
    getDefaultLoadoutForCleared: getDefaultLoadoutForCleared,
    getDefaultLoadoutForStage: getDefaultLoadoutForStage,
    getDefaultLoadoutForEndless: getDefaultLoadoutForEndless,
    createDefaultSave: createDefaultSave,
    sanitizeSave: sanitizeSave,
    parseSaveJson: parseSaveJson,
    serializeSave: serializeSave,
    getStageLoadout: getStageLoadout,
    setStageLoadout: setStageLoadout,
    calculateMerit: calculateMerit,
    canBuyTraining: canBuyTraining,
    buyTraining: buyTraining,
    applyBattleResult: applyBattleResult,
  };
});
