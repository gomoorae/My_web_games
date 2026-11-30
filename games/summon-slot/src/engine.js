(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const config = require('./config.js');
    const api = factory(config);
    module.exports = api;
    root.SummonSlotEngine = api;
  } else {
    root.SummonSlotEngine = factory(root.SummonSlotConfig);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG) {
  'use strict';

  const EPS = 1e-9;
  const FEVER_SYMBOL = CONFIG.fever.symbolId;

  // Deterministic mulberry32 PRNG stored purely as uint32 state on game.rngState.
  function normalizeSeed(seed) {
    if (seed === undefined || seed === null) {
      return 1;
    }
    const n = Number(seed);
    if (!Number.isFinite(n)) {
      return 1;
    }
    return n >>> 0;
  }

  function nextFloat(game) {
    game.rngState = (game.rngState + 0x6d2b79f5) >>> 0;
    let t = game.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function nextInt(game, max) {
    if (max <= 1) return 0;
    return Math.floor(nextFloat(game) * max);
  }

  function createRng(seed) {
    const holder = { rngState: normalizeSeed(seed) };
    return {
      nextFloat: function () {
        return nextFloat(holder);
      },
      nextInt: function (max) {
        return nextInt(holder, max);
      },
    };
  }

  function validateMachineLoadout(machineId, picks) {
    const mCfg = CONFIG.machines[machineId];
    if (!mCfg) {
      throw new Error('Unknown machine: ' + machineId);
    }
    if (!picks) {
      return mCfg.defaultLoadout.slice();
    }
    if (!Array.isArray(picks) || picks.length !== CONFIG.slot.loadoutSize) {
      throw new Error(
        'Machine ' + machineId + ' requires exactly ' + CONFIG.slot.loadoutSize + ' symbols'
      );
    }
    const seen = new Set();
    for (let i = 0; i < picks.length; i++) {
      const id = picks[i];
      if (!mCfg.pool.includes(id)) {
        throw new Error('Symbol ' + id + ' is not in ' + machineId + ' pool');
      }
      if (seen.has(id)) {
        throw new Error('Duplicate symbol ' + id + ' in ' + machineId + ' loadout');
      }
      seen.add(id);
    }
    return picks.slice();
  }

  function validateLoadout(loadout) {
    const src = loadout || {};
    return {
      low: validateMachineLoadout('low', src.low),
      high: validateMachineLoadout('high', src.high),
    };
  }

  function getUpgradeMultiplier(level) {
    return 1 + level * CONFIG.slot.upgradeBonusPerLevel;
  }

  function getHoldCount(machine) {
    let count = 0;
    for (let i = 0; i < machine.holds.length; i++) {
      if (machine.holds[i]) count += 1;
    }
    return count;
  }

  function isMachineInFever(machine) {
    return Boolean(machine && machine.freeSpinsLeft > 0);
  }

  function getSpinCost(game, machineId) {
    const machine = game.machines[machineId];
    if (!machine) return Infinity;
    if (isMachineInFever(machine)) return 0;
    const holdCount = getHoldCount(machine);
    const perHold = Math.round(machine.baseCost * CONFIG.slot.holdCostRatio);
    return machine.baseCost + holdCount * perHold;
  }

  function evaluateGrid(grid) {
    const winningLines = [];
    const regularWinningLines = [];
    const feverWinningLines = [];
    const lineCountBySymbol = Object.create(null);
    const symbolOrder = [];

    for (let lineIndex = 0; lineIndex < CONFIG.slot.lines.length; lineIndex++) {
      const cells = CONFIG.slot.lines[lineIndex];
      const a = grid[cells[0]];
      if (a && a === grid[cells[1]] && a === grid[cells[2]]) {
        const entry = {
          lineIndex: lineIndex,
          cells: cells.slice(),
          symbolId: a,
        };
        winningLines.push(entry);
        if (a === FEVER_SYMBOL) {
          feverWinningLines.push(entry);
        } else {
          regularWinningLines.push(entry);
          if (!lineCountBySymbol[a]) {
            lineCountBySymbol[a] = 0;
            symbolOrder.push(a);
          }
          lineCountBySymbol[a] += 1;
        }
      }
    }

    const isJackpot =
      Boolean(grid[0]) &&
      grid.length === CONFIG.slot.cellCount &&
      grid.every(function (cell) {
        return cell === grid[0];
      });

    const items = symbolOrder.map(function (symbolId) {
      const lines = lineCountBySymbol[symbolId];
      let lineMultiplier = 1;
      let tier = 'normal';
      let statMultiplier = CONFIG.slot.tiers.normal.statMultiplier;

      if (isJackpot) {
        lineMultiplier = CONFIG.slot.jackpotMultiplier;
        tier = 'legend';
        statMultiplier = CONFIG.slot.tiers.legend.statMultiplier;
      } else if (lines >= 2) {
        lineMultiplier = lines;
        tier = 'elite';
        statMultiplier = CONFIG.slot.tiers.elite.statMultiplier;
      }

      return {
        symbolId: symbolId,
        lines: lines,
        lineMultiplier: lineMultiplier,
        tier: tier,
        statMultiplier: statMultiplier,
      };
    });

    return {
      winningLines: winningLines,
      regularWinningLines: regularWinningLines,
      feverWinningLines: feverWinningLines,
      hasFeverLine: feverWinningLines.length > 0,
      items: items,
      isJackpot: isJackpot,
    };
  }

  function hasLeftOrMidVerticalFever(grid) {
    const col0 = grid[0] === FEVER_SYMBOL && grid[3] === FEVER_SYMBOL && grid[6] === FEVER_SYMBOL;
    const col1 = grid[1] === FEVER_SYMBOL && grid[4] === FEVER_SYMBOL && grid[7] === FEVER_SYMBOL;
    return col0 || col1;
  }

  function detectFeverChance(grid, holds) {
    const lines = [];
    const pairSet = new Set();
    const targetSet = new Set();

    for (let i = 0; i < CONFIG.reel.reachLines.length; i++) {
      const rl = CONFIG.reel.reachLines[i];
      const a = rl.pair[0];
      const b = rl.pair[1];
      const target = rl.target;
      if (holds && holds[target]) continue;
      if (grid[a] === FEVER_SYMBOL && grid[b] === FEVER_SYMBOL) {
        lines.push({
          lineIndex: rl.lineIndex,
          pair: [a, b],
          target: target,
          symbolId: FEVER_SYMBOL,
        });
        pairSet.add(a);
        pairSet.add(b);
        targetSet.add(target);
      }
    }

    const pairCells = Array.from(pairSet).sort(function (x, y) {
      return x - y;
    });
    const targetCells = Array.from(targetSet).sort(function (x, y) {
      return x - y;
    });

    return {
      active: lines.length > 0,
      lines: lines,
      pairCells: pairCells,
      targetCells: targetCells,
    };
  }

  function detectReach(grid, holds) {
    const reachLines = [];
    const cellSet = new Set();
    const targetSet = new Set();

    for (let i = 0; i < CONFIG.reel.reachLines.length; i++) {
      const rl = CONFIG.reel.reachLines[i];
      const a = rl.pair[0];
      const b = rl.pair[1];
      const target = rl.target;
      if (holds && holds[target]) continue;
      // Fever pairs are handled as Fever Chance, never regular reach.
      if (!grid[a] || grid[a] === FEVER_SYMBOL) continue;
      if (grid[a] === grid[b]) {
        reachLines.push({
          lineIndex: rl.lineIndex,
          pair: [a, b],
          target: target,
          symbolId: grid[a],
        });
        cellSet.add(a);
        cellSet.add(b);
        targetSet.add(target);
      }
    }

    const reachCells = Array.from(cellSet).sort(function (x, y) {
      return x - y;
    });
    const reachTargets = Array.from(targetSet).sort(function (x, y) {
      return x - y;
    });

    return {
      reach: reachLines.length >= CONFIG.reel.reachMinLines,
      reachCells: reachCells,
      reachTargets: reachTargets,
      reachLines: reachLines,
    };
  }

  function getRouletteValues() {
    return CONFIG.fever.rouletteOptions.map(function (opt) {
      return opt.spins;
    });
  }

  function rollRoulette(game, forcedResult) {
    const opts = CONFIG.fever.rouletteOptions;
    if (typeof forcedResult === 'number') {
      const idx = opts.findIndex(function (o) {
        return o.spins === forcedResult;
      });
      return {
        spins: forcedResult,
        index: idx >= 0 ? idx : 0,
      };
    }
    const r = nextFloat(game);
    let acc = 0;
    for (let i = 0; i < opts.length; i++) {
      acc += opts[i].weight;
      if (r < acc) {
        return { spins: opts[i].spins, index: i };
      }
    }
    const lastIdx = opts.length - 1;
    return { spins: opts[lastIdx].spins, index: lastIdx };
  }

  function isStorableCharm(symbolId) {
    return Boolean(
      CONFIG.charms &&
        Array.isArray(CONFIG.charms.storable) &&
        CONFIG.charms.storable.indexOf(symbolId) >= 0
    );
  }

  function getCharmMachineId(symbolId) {
    if (CONFIG.charms && Array.isArray(CONFIG.charms.slots)) {
      for (let i = 0; i < CONFIG.charms.slots.length; i++) {
        if (CONFIG.charms.slots[i].symbolId === symbolId) {
          return CONFIG.charms.slots[i].machineId;
        }
      }
    }
    if (CONFIG.machines.low.pool.indexOf(symbolId) >= 0) return 'low';
    if (CONFIG.machines.high.pool.indexOf(symbolId) >= 0) return 'high';
    return 'low';
  }

  function getStageConfig(stageId) {
    const id = Number(stageId);
    if (!Number.isInteger(id)) return null;
    for (let i = 0; i < CONFIG.stages.length; i++) {
      if (CONFIG.stages[i].id === id) return CONFIG.stages[i];
    }
    return null;
  }

  function getStageMultiplier(stageId) {
    return 1 + CONFIG.stageMultiplierPerStage * (stageId - 1);
  }

  function getEndlessStageTheme(waveNumber) {
    const w = Math.max(1, Math.floor(Number(waveNumber) || 1));
    const span = (CONFIG.endless && CONFIG.endless.wavesPerTheme) || 10;
    const stageCount = (CONFIG.stages && CONFIG.stages.length) || 5;
    return (Math.floor((w - 1) / span) % stageCount) + 1;
  }

  function getSkyPhaseForWave(waveNumber, mode) {
    const w = Math.max(1, Math.floor(Number(waveNumber) || 1));
    const span = (CONFIG.endless && CONFIG.endless.wavesPerTheme) || 10;
    const localWave = mode === 'endless' ? ((w - 1) % span) + 1 : w;
    if (localWave <= 3) return 'dusk';
    if (localWave <= 7) return 'night';
    return 'dawn';
  }

  function getEndlessBossSpec(waveNumber) {
    const w = Math.max(1, Math.floor(Number(waveNumber) || 1));
    const eCfg = CONFIG.endless || {};
    const every = eCfg.bossEveryWaves || 5;
    if (w % every !== 0) return null;
    const order = eCfg.bossOrder || [
      'boss',
      'spiderQueen',
      'snowDemon',
      'flameGeneral',
      'demonKing',
    ];
    const k = Math.floor(w / every);
    const bossId = order[(k - 1) % order.length];
    const hpBase = typeof eCfg.bossHpBase === 'number' ? eCfg.bossHpBase : 0.4;
    const hpStep = typeof eCfg.bossHpStep === 'number' ? eCfg.bossHpStep : 0.2;
    const hpScale = Math.round((hpBase + hpStep * (k - 1)) * 1e6) / 1e6;
    return {
      count: 1,
      bossId: bossId,
      bossIndex: k,
      hpScale: hpScale,
    };
  }

  function normalizeTraining(raw) {
    const out = {};
    const list = CONFIG.training || [];
    for (let i = 0; i < list.length; i++) {
      const def = list[i];
      const v = raw && typeof raw === 'object' ? Number(raw[def.id]) : 0;
      out[def.id] = Number.isFinite(v) ? Math.max(0, Math.min(def.maxLevel, Math.floor(v))) : 0;
    }
    return out;
  }

  function computeTrainingEffects(training) {
    const byId = {};
    const list = CONFIG.training || [];
    for (let i = 0; i < list.length; i++) {
      byId[list[i].id] = list[i];
    }
    const round6 = function (v) {
      return Math.round(v * 1e6) / 1e6;
    };
    return {
      castleHpBonus: byId.castleHp ? training.castleHp * byId.castleHp.perLevel : 0,
      startingCoinsBonus: byId.startingCoins ? training.startingCoins * byId.startingCoins.perLevel : 0,
      passiveIncomeBonus: byId.passiveIncome ? round6(training.passiveIncome * byId.passiveIncome.perLevel) : 0,
      summonStatMult: byId.summonStats ? round6(1 + training.summonStats * byId.summonStats.perLevel) : 1,
      itemEffectMult: byId.itemEffect ? round6(1 + training.itemEffect * byId.itemEffect.perLevel) : 1,
      startingFeverGauge: byId.startingFeverGauge ? training.startingFeverGauge * byId.startingFeverGauge.perLevel : 0,
      consolationBonus: byId.consolationBonus ? training.consolationBonus * byId.consolationBonus.perLevel : 0,
    };
  }

  function getWaveComposition(waveNumber, stageId, mode) {
    const n = waveNumber;
    const isEndless = mode === 'endless';
    const endlessBaseStage = (CONFIG.endless && CONFIG.endless.baseStage) || 5;
    const s = isEndless
      ? endlessBaseStage
      : stageId === undefined || stageId === null
      ? 1
      : Number(stageId);
    const stageCfg = getStageConfig(s) || CONFIG.stages[0];
    const wCfg = CONFIG.wave;

    const impBaseCount = wCfg.impBase + wCfg.impPerWave * n;
    const ogre = n >= wCfg.ogreMinWave ? Math.floor(n / 2) + 1 : 0;
    const swift = n >= wCfg.swiftMinWave ? n - 1 : 0;
    const ghostArcher = s >= 2 && n >= 2 ? Math.floor(n / 2) : 0;
    const ironDemon = s >= 3 && n >= 3 ? Math.floor(n / 3) + 1 : 0;
    const fireImp = s >= 4 && n >= 2 ? Math.floor(n / 2) + 2 : 0;
    // Stage-specific small enemies take the place of imps so the head count stays the same.
    const imp = Math.max(wCfg.impMin, impBaseCount - ghostArcher - fireImp);

    let boss = 0;
    let bossHpScale = 0;
    let bossId = stageCfg.bossId || 'boss';
    if (isEndless) {
      const endlessBoss = getEndlessBossSpec(n);
      if (endlessBoss) {
        boss = endlessBoss.count;
        bossHpScale = endlessBoss.hpScale;
        bossId = endlessBoss.bossId;
      }
    } else {
      const bossSpec = wCfg.bossWaves[n] || null;
      boss = bossSpec ? bossSpec.count : 0;
      bossHpScale = bossSpec ? bossSpec.hpScale : 0;
    }
    const hpMultiplier = 1 + wCfg.hpGrowthPerWave * (n - 1);
    const atkMultiplier = 1 + (wCfg.atkGrowthPerWave || 0) * (n - 1);

    const mixed = [];
    const nonBossTypes = [
      { enemyId: 'imp', count: imp, order: 0 },
      { enemyId: 'ogre', count: ogre, order: 1 },
      { enemyId: 'swift', count: swift, order: 2 },
      { enemyId: 'ghostArcher', count: ghostArcher, order: 3 },
      { enemyId: 'ironDemon', count: ironDemon, order: 4 },
      { enemyId: 'fireImp', count: fireImp, order: 5 },
    ];

    for (let t = 0; t < nonBossTypes.length; t++) {
      const entry = nonBossTypes[t];
      for (let i = 0; i < entry.count; i++) {
        mixed.push({
          enemyId: entry.enemyId,
          pos: (i + 0.5) / entry.count,
          order: entry.order,
          hpScale: 1,
        });
      }
    }

    mixed.sort(function (a, b) {
      if (Math.abs(a.pos - b.pos) > EPS) return a.pos - b.pos;
      return a.order - b.order;
    });

    for (let b = 0; b < boss; b++) {
      mixed.push({
        enemyId: bossId,
        pos: 1,
        order: 6,
        hpScale: bossHpScale,
      });
    }

    const totalCount = mixed.length;
    // Later waves arrive in a tighter rush: the spawn window shrinks linearly from
    // spawnDuration (wave 1) to spawnDurationLast (final wave).
    const lastDuration =
      typeof wCfg.spawnDurationLast === 'number' ? wCfg.spawnDurationLast : wCfg.spawnDuration;
    const waveT = wCfg.totalWaves > 1 ? Math.min(1, (n - 1) / (wCfg.totalWaves - 1)) : 0;
    const spawnDuration = wCfg.spawnDuration + (lastDuration - wCfg.spawnDuration) * waveT;
    const schedule = mixed.map(function (item, idx) {
      const offset = totalCount <= 1 ? 0 : (idx / (totalCount - 1)) * spawnDuration;
      return {
        enemyId: item.enemyId,
        offset: offset,
        hpScale: item.hpScale,
        wave: n,
      };
    });

    return {
      stage: stageCfg.id,
      wave: n,
      bossId: bossId,
      counts: {
        imp: imp,
        ogre: ogre,
        swift: swift,
        ghostArcher: ghostArcher,
        ironDemon: ironDemon,
        fireImp: fireImp,
        boss: boss,
      },
      bossHpScale: bossHpScale,
      hpMultiplier: hpMultiplier,
      atkMultiplier: atkMultiplier,
      stageMultiplier: getStageMultiplier(stageCfg.id),
      totalCount: totalCount,
      schedule: schedule,
      spawnDuration: spawnDuration,
    };
  }

  function createMachineState(machineId, selectedSymbols) {
    const mCfg = CONFIG.machines[machineId];
    const symbols = selectedSymbols.concat([CONFIG.slot.fixedSymbolId]);
    return {
      id: machineId,
      name: mCfg.name,
      shortName: mCfg.shortName,
      unlocked: Boolean(mCfg.initiallyUnlocked),
      baseCost: mCfg.baseCost,
      unlockCost: mCfg.unlockCost,
      selectedSymbols: selectedSymbols.slice(),
      symbols: symbols,
      grid: new Array(CONFIG.slot.cellCount).fill(null),
      holds: new Array(CONFIG.slot.cellCount).fill(false),
      hasSpun: false,
      spinning: false,
      spinElapsed: 0,
      spinTimer: 0,
      spinDuration: CONFIG.reel.normalColumnStops[2],
      columnStops: CONFIG.reel.normalColumnStops.slice(),
      stoppedColumns: 0,
      reach: false,
      reachCells: [],
      reachTargets: [],
      reachLines: [],
      hasPendingFeverChance: false,
      pendingFeverChanceInfo: null,
      spinOptions: null,
      freeSpinsLeft: 0,
      spinWasFever: false,
      pendingGrid: null,
      forcedGridQueue: [],
      upgradeLevel: 0,
      pendingReward: null,
      lastWinningLines: [],
      stats: {
        spins: 0,
        wins: 0,
        misses: 0,
        jackpots: 0,
        feverSpins: 0,
        reachCount: 0,
      },
    };
  }

  function emit(game, event) {
    game.events.push(event);
  }

  function drainEvents(game) {
    if (!game.events.length) return [];
    const copy = game.events.slice();
    game.events.length = 0;
    return copy;
  }

  function laneOffsetForId(id) {
    const hash = ((id * 73 + 19) % 97) / 96;
    return hash * 2 - 1;
  }

  function spawnEnemy(game, entry) {
    const eCfg = CONFIG.enemies[entry.enemyId];
    const waveHpMult = 1 + CONFIG.wave.hpGrowthPerWave * (entry.wave - 1);
    const waveAtkMult = 1 + (CONFIG.wave.atkGrowthPerWave || 0) * (entry.wave - 1);
    const stageMult = game.stageMultiplier || 1;
    const hpScale = entry.hpScale === undefined || entry.hpScale === null ? 1 : entry.hpScale;
    const maxHp = Math.max(1, Math.round(eCfg.hp * waveHpMult * stageMult * hpScale));
    const atk = Math.max(1, Math.round(eCfg.atk * waveAtkMult * stageMult));
    const deathExplosionDamage = eCfg.deathExplosionDamage
      ? Math.max(1, Math.round(eCfg.deathExplosionDamage * stageMult))
      : 0;
    const spawnX =
      typeof entry.x === 'number'
        ? Math.max(CONFIG.battle.castleAttackX, Math.min(CONFIG.battle.enemySpawnX, entry.x))
        : CONFIG.battle.enemySpawnX;
    const id = game.nextUnitId++;
    const enemy = {
      id: id,
      type: entry.enemyId,
      name: eCfg.name,
      short: eCfg.short,
      isBoss: Boolean(eCfg.isBoss),
      wave: entry.wave,
      x: spawnX,
      hp: maxHp,
      maxHp: maxHp,
      atk: atk,
      interval: eCfg.interval,
      range: eCfg.range,
      speed: eCfg.speed,
      bounty: eCfg.bounty,
      ranged: Boolean(eCfg.ranged),
      splashRadius: eCfg.splashRadius || 0,
      deathExplosionRadius: eCfg.deathExplosionRadius || 0,
      deathExplosionDamage: deathExplosionDamage,
      summonInterval: eCfg.summonInterval || 0,
      summonSpecs: eCfg.summonSpecs ? eCfg.summonSpecs.slice() : null,
      summonTimer: eCfg.summonInterval || 0,
      halfHpSummon: eCfg.halfHpSummon ? eCfg.halfHpSummon.slice() : null,
      halfHpTriggered: false,
      postHalfHpSummonInterval: eCfg.postHalfHpSummonInterval || 0,
      postHalfHpSummonSpecs: eCfg.postHalfHpSummonSpecs ? eCfg.postHalfHpSummonSpecs.slice() : null,
      summonedByBoss: Boolean(entry.summonedByBoss),
      attackCooldown: 0,
      laneOffset: laneOffsetForId(id),
      dead: false,
    };
    game.enemies.push(enemy);
    if (enemy.isBoss) {
      emit(game, {
        type: 'boss_spawn',
        unitId: enemy.id,
        enemyType: enemy.type,
        name: enemy.name,
        wave: enemy.wave,
        x: enemy.x,
        laneOffset: enemy.laneOffset,
        hp: enemy.maxHp,
        maxHp: enemy.maxHp,
      });
    }
    return enemy;
  }

  function spawnBossMinions(game, boss, specs, reason) {
    if (!specs || !specs.length) return;
    const spawned = [];
    for (let s = 0; s < specs.length; s++) {
      const spec = specs[s];
      for (let k = 0; k < spec.count; k++) {
        const minion = spawnEnemy(game, {
          enemyId: spec.enemyId,
          wave: boss.wave,
          hpScale: 1,
          x: boss.x,
          summonedByBoss: true,
        });
        spawned.push({ id: minion.id, type: minion.type });
      }
    }
    if (spawned.length > 0) {
      emit(game, {
        type: 'boss_summon',
        bossId: boss.id,
        bossType: boss.type,
        bossName: boss.name,
        x: boss.x,
        laneOffset: boss.laneOffset,
        reason: reason || 'periodic',
        count: spawned.length,
        spawned: spawned,
      });
    }
  }

  function flushDueSpawns(game) {
    let i = 0;
    while (i < game.spawnQueue.length) {
      if (game.spawnQueue[i].spawnAt <= game.time + EPS) {
        const entry = game.spawnQueue.splice(i, 1)[0];
        spawnEnemy(game, entry);
      } else {
        i += 1;
      }
    }
  }

  function startWave(game, waveNumber) {
    const comp = getWaveComposition(waveNumber, game.stage, game.mode);
    game.wave = waveNumber;
    game.waveStartTime = game.time;
    game.waveClearElapsed = null;

    for (let i = 0; i < comp.schedule.length; i++) {
      const s = comp.schedule[i];
      game.spawnQueue.push({
        enemyId: s.enemyId,
        spawnAt: game.time + s.offset,
        hpScale: s.hpScale,
        wave: waveNumber,
      });
    }

    flushDueSpawns(game);
    emit(game, { type: 'wave_start', wave: waveNumber, stage: game.stage, mode: game.mode });
  }

  function createGame(options) {
    const opts = options || {};
    const isEndless = opts.mode === 'endless';
    const endlessBaseStage = (CONFIG.endless && CONFIG.endless.baseStage) || 5;
    const stageId = isEndless
      ? endlessBaseStage
      : opts.stage === undefined || opts.stage === null
      ? 1
      : Number(opts.stage);
    const stageCfg = getStageConfig(stageId);
    if (!stageCfg) {
      throw new Error('Unknown stage: ' + stageId);
    }
    const training = normalizeTraining(opts.training);
    const trainingEffects = computeTrainingEffects(training);
    const loadout = validateLoadout(opts.loadout);
    const seed = normalizeSeed(opts.seed);

    const startingCoins = CONFIG.economy.startingCoins + trainingEffects.startingCoinsBonus;
    const castleMaxHp = CONFIG.battle.castleMaxHp + trainingEffects.castleHpBonus;
    const passiveCoinsPerSecond = Math.round((CONFIG.economy.passiveCoinsPerSecond + trainingEffects.passiveIncomeBonus) * 1e6) / 1e6;
    const startingFeverGauge = Math.min(CONFIG.fever.maxGauge, trainingEffects.startingFeverGauge);
    const charms = {};
    const charmCooldowns = {};
    const storableCharms = (CONFIG.charms && CONFIG.charms.storable) || [];
    for (let i = 0; i < storableCharms.length; i++) {
      charms[storableCharms[i]] = 0;
      charmCooldowns[storableCharms[i]] = 0;
    }

    const game = {
      version: CONFIG.version,
      mode: isEndless ? 'endless' : 'stage',
      isEndless: isEndless,
      stage: stageCfg.id,
      stageName: isEndless ? (CONFIG.endless && CONFIG.endless.name) || '끝없는 밤' : stageCfg.name,
      stageMultiplier: getStageMultiplier(stageCfg.id),
      training: training,
      trainingEffects: trainingEffects,
      seed: seed,
      rngState: seed,
      phase: 'playing',
      time: 0,
      coins: startingCoins,
      incomeAccum: 0,
      passiveCoinsPerSecond: passiveCoinsPerSecond,
      castleHp: castleMaxHp,
      castleMaxHp: castleMaxHp,
      feverGauge: startingFeverGauge,
      feverMaxGauge: CONFIG.fever.maxGauge,
      feverChance: null,
      freezeTimer: 0,
      charms: charms,
      charmCooldowns: charmCooldowns,
      wave: 0,
      totalWaves: isEndless ? null : CONFIG.wave.totalWaves,
      waveStartTime: 0,
      waveClearElapsed: null,
      spawnQueue: [],
      nextUnitId: 1,
      allies: [],
      enemies: [],
      loadout: loadout,
      machines: {
        low: createMachineState('low', loadout.low),
        high: createMachineState('high', loadout.high),
      },
      stats: {
        enemiesKilled: 0,
        bountyEarned: 0,
        totalCoinsEarned: startingCoins,
        summonsCreated: 0,
        charmsStored: 0,
        charmsUsed: 0,
        feverChances: 0,
        feverChanceWins: 0,
        feverCount: 0,
        feverFreeSpinsAwarded: 0,
      },
      events: [],
    };

    startWave(game, 1);
    return game;
  }

  function queueGrid(game, machineId, grid) {
    const machine = game.machines[machineId];
    if (!machine) {
      throw new Error('Unknown machine: ' + machineId);
    }
    if (!Array.isArray(grid) || grid.length !== CONFIG.slot.cellCount) {
      throw new Error('Forced grid must have ' + CONFIG.slot.cellCount + ' cells');
    }
    machine.forcedGridQueue.push(grid.slice());
  }

  function estimatePendingCoins(game, machineId) {
    const machine = game.machines[machineId];
    if (!machine || !machine.pendingReward) return 0;
    const pending = machine.pendingReward;
    let level = machine.upgradeLevel;

    for (let i = 0; i < pending.items.length; i++) {
      const item = pending.items[i];
      const sym = CONFIG.symbols[item.symbolId];
      if (sym && sym.kind === 'upgrade') {
        const gain = sym.baseAmount * item.lineMultiplier * pending.doubleMultiplier;
        level = Math.min(CONFIG.slot.maxUpgradeLevel, level + gain);
      }
    }

    const upgradeMult = getUpgradeMultiplier(level);
    const itemEffectMult = game.trainingEffects ? game.trainingEffects.itemEffectMult : 1;
    let coins = 0;
    for (let i = 0; i < pending.items.length; i++) {
      const item = pending.items[i];
      const sym = CONFIG.symbols[item.symbolId];
      if (sym && sym.kind === 'item' && sym.effect === 'coins') {
        coins += Math.round(
          sym.coins * item.lineMultiplier * pending.doubleMultiplier * upgradeMult * itemEffectMult
        );
      }
    }
    return coins;
  }

  function canUnlockMachine(game, machineId) {
    if (game.phase !== 'playing') return { ok: false, reason: 'game_over' };
    if (game.feverChance) return { ok: false, reason: 'fever_chance_active' };
    const machine = game.machines[machineId];
    if (!machine) return { ok: false, reason: 'invalid_machine' };
    if (machine.unlocked) return { ok: false, reason: 'already_unlocked' };
    if (game.coins < machine.unlockCost) {
      return { ok: false, reason: 'insufficient_coins', cost: machine.unlockCost };
    }
    return { ok: true, cost: machine.unlockCost };
  }

  function unlockMachine(game, machineId) {
    const check = canUnlockMachine(game, machineId);
    if (!check.ok) return check;
    const machine = game.machines[machineId];
    game.coins -= machine.unlockCost;
    machine.unlocked = true;
    emit(game, {
      type: 'machine_unlocked',
      machineId: machineId,
      cost: machine.unlockCost,
    });
    return { ok: true, cost: machine.unlockCost };
  }

  function canToggleHold(game, machineId, cellIndex) {
    if (game.phase !== 'playing') return { ok: false, reason: 'game_over' };
    if (game.feverChance) return { ok: false, reason: 'fever_chance_active' };
    const machine = game.machines[machineId];
    if (!machine) return { ok: false, reason: 'invalid_machine' };
    if (!machine.unlocked) return { ok: false, reason: 'machine_locked' };
    if (!machine.hasSpun) return { ok: false, reason: 'not_spun_yet' };
    if (machine.spinning) return { ok: false, reason: 'currently_spinning' };
    if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= CONFIG.slot.cellCount) {
      return { ok: false, reason: 'invalid_cell' };
    }
    if (machine.grid[cellIndex] === FEVER_SYMBOL) {
      return { ok: false, reason: 'fever_symbol_unholdable' };
    }
    if (!machine.holds[cellIndex] && getHoldCount(machine) >= CONFIG.slot.maxHolds) {
      return { ok: false, reason: 'max_holds' };
    }
    // A finished line must not be locked in: holding all three cells of a line that already
    // shows the same symbol would guarantee the same win on every following spin.
    if (!machine.holds[cellIndex]) {
      const lines = CONFIG.slot.lines;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.indexOf(cellIndex) === -1) continue;
        const first = machine.grid[line[0]];
        if (!first || machine.grid[line[1]] !== first || machine.grid[line[2]] !== first) continue;
        let othersHeld = true;
        for (let k = 0; k < line.length; k++) {
          if (line[k] !== cellIndex && !machine.holds[line[k]]) othersHeld = false;
        }
        if (othersHeld) return { ok: false, reason: 'completed_line_unholdable' };
      }
    }
    return { ok: true };
  }

  function toggleHold(game, machineId, cellIndex) {
    const check = canToggleHold(game, machineId, cellIndex);
    if (!check.ok) return check;
    const machine = game.machines[machineId];
    const nextVal = !machine.holds[cellIndex];
    machine.holds[cellIndex] = nextVal;
    const holdCount = getHoldCount(machine);
    emit(game, {
      type: 'hold_toggle',
      machineId: machineId,
      cellIndex: cellIndex,
      held: nextVal,
      holdCount: holdCount,
    });
    return { ok: true, held: nextVal, holdCount: holdCount };
  }

  function rollCellSymbol(game, machine, allowFever) {
    if (allowFever && nextFloat(game) < CONFIG.fever.symbolChance) {
      return FEVER_SYMBOL;
    }
    return machine.symbols[nextInt(game, machine.symbols.length)];
  }

  function applyGuaranteedNonFeverWinLine(game, machine, grid) {
    if (evaluateGrid(grid).regularWinningLines.length > 0) {
      return false;
    }

    const twoHeldLines = [];
    const oneHeldLines = [];
    const zeroHeldLines = [];

    for (let li = 0; li < CONFIG.slot.lines.length; li++) {
      const cells = CONFIG.slot.lines[li];
      const heldSymbols = [];
      let hasInvalidHeld = false;
      for (let k = 0; k < 3; k++) {
        const idx = cells[k];
        if (machine.holds[idx]) {
          if (grid[idx] === FEVER_SYMBOL) {
            hasInvalidHeld = true;
            break;
          }
          heldSymbols.push(grid[idx]);
        }
      }
      if (hasInvalidHeld) continue;
      if (heldSymbols.length === 0) {
        zeroHeldLines.push({ cells: cells, symbolId: null });
      } else if (heldSymbols.length === 1) {
        oneHeldLines.push({ cells: cells, symbolId: heldSymbols[0] });
      } else if (heldSymbols.length === 2 && heldSymbols[0] === heldSymbols[1]) {
        twoHeldLines.push({ cells: cells, symbolId: heldSymbols[0] });
      }
    }

    let chosen = null;
    if (twoHeldLines.length > 0) {
      chosen = twoHeldLines[nextInt(game, twoHeldLines.length)];
    } else if (oneHeldLines.length > 0) {
      chosen = oneHeldLines[nextInt(game, oneHeldLines.length)];
    } else if (zeroHeldLines.length > 0) {
      const picked = zeroHeldLines[nextInt(game, zeroHeldLines.length)];
      chosen = {
        cells: picked.cells,
        symbolId: machine.symbols[nextInt(game, machine.symbols.length)],
      };
    } else {
      const fallbackLine = CONFIG.slot.lines[nextInt(game, CONFIG.slot.lines.length)];
      chosen = {
        cells: fallbackLine,
        symbolId: machine.symbols[nextInt(game, machine.symbols.length)],
      };
    }

    for (let k = 0; k < 3; k++) {
      const idx = chosen.cells[k];
      if (!machine.holds[idx]) {
        grid[idx] = chosen.symbolId;
      }
    }
    return true;
  }

  function canSpin(game, machineId) {
    if (game.phase !== 'playing') return { ok: false, reason: 'game_over' };
    if (game.feverChance) return { ok: false, reason: 'fever_chance_active' };
    const machine = game.machines[machineId];
    if (!machine) return { ok: false, reason: 'invalid_machine' };
    if (!machine.unlocked) return { ok: false, reason: 'machine_locked' };
    if (machine.spinning) return { ok: false, reason: 'already_spinning' };
    const cost = getSpinCost(game, machineId);
    const availableCoins = game.coins + estimatePendingCoins(game, machineId);
    if (availableCoins < cost) {
      return { ok: false, reason: 'insufficient_coins', cost: cost };
    }
    return { ok: true, cost: cost };
  }

  function spin(game, machineId, options) {
    const opts = options || {};
    const check = canSpin(game, machineId);
    if (!check.ok) return check;

    const machine = game.machines[machineId];
    if (machine.pendingReward) {
      acceptReward(game, machineId, { auto: true });
      if (game.phase !== 'playing') {
        return { ok: false, reason: 'game_over' };
      }
    }

    const cost = getSpinCost(game, machineId);
    if (game.coins < cost) {
      return { ok: false, reason: 'insufficient_coins', cost: cost };
    }

    game.coins -= cost;

    const isFeverSpin = isMachineInFever(machine);
    if (isFeverSpin) {
      machine.freeSpinsLeft -= 1;
      emit(game, {
        type: 'fever_spin',
        machineId: machineId,
        remainingSpins: machine.freeSpinsLeft,
      });
    }

    let forcedGrid = opts.forcedGrid || null;
    if (!forcedGrid && machine.forcedGridQueue.length > 0) {
      forcedGrid = machine.forcedGridQueue.shift();
    }

    const nextGrid = new Array(CONFIG.slot.cellCount);
    for (let i = 0; i < CONFIG.slot.cellCount; i++) {
      if (machine.holds[i] && machine.grid[i] !== null && !opts.ignoreHolds) {
        nextGrid[i] = machine.grid[i];
      } else if (forcedGrid) {
        nextGrid[i] = forcedGrid[i];
      } else {
        nextGrid[i] = rollCellSymbol(game, machine, !isFeverSpin);
      }
    }

    if (isFeverSpin && !opts.skipFeverGuarantee) {
      applyGuaranteedNonFeverWinLine(game, machine, nextGrid);
    }

    const effectiveHolds = opts.ignoreHolds ? null : machine.holds;
    let feverChanceInfo = { active: false, lines: [], pairCells: [], targetCells: [] };
    if (!isFeverSpin && !hasLeftOrMidVerticalFever(nextGrid)) {
      feverChanceInfo = detectFeverChance(nextGrid, effectiveHolds);
    }

    let columnStops;
    let reachInfo;
    if (isFeverSpin) {
      columnStops = CONFIG.reel.feverColumnStops.slice();
      reachInfo = {
        reach: false,
        reachCells: [],
        reachTargets: [],
        reachLines: [],
      };
    } else if (feverChanceInfo.active) {
      columnStops = CONFIG.reel.normalColumnStops.slice();
      reachInfo = {
        reach: false,
        reachCells: [],
        reachTargets: [],
        reachLines: [],
      };
    } else {
      reachInfo = detectReach(nextGrid, effectiveHolds);
      const baseStops = CONFIG.reel.normalColumnStops;
      columnStops = [
        baseStops[0],
        baseStops[1],
        baseStops[2] + (reachInfo.reach ? CONFIG.reel.reachExtension : 0),
      ];
    }

    const totalDuration = columnStops[2];

    machine.spinning = true;
    machine.spinElapsed = 0;
    machine.spinDuration = totalDuration;
    machine.spinTimer = totalDuration;
    machine.columnStops = columnStops;
    machine.stoppedColumns = 0;
    machine.reach = reachInfo.reach;
    machine.reachCells = reachInfo.reachCells;
    machine.reachTargets = reachInfo.reachTargets;
    machine.reachLines = reachInfo.reachLines;
    machine.hasPendingFeverChance = feverChanceInfo.active;
    machine.pendingFeverChanceInfo = feverChanceInfo.active ? feverChanceInfo : null;
    machine.spinOptions = {
      forcedChanceSuccess:
        typeof opts.forcedChanceSuccess === 'boolean' ? opts.forcedChanceSuccess : null,
      forcedRouletteResult:
        typeof opts.forcedRouletteResult === 'number' ? opts.forcedRouletteResult : null,
    };
    machine.spinWasFever = isFeverSpin;
    machine.pendingGrid = nextGrid;
    machine.lastWinningLines = [];
    machine.stats.spins += 1;
    if (isFeverSpin) {
      machine.stats.feverSpins += 1;
    }
    if (reachInfo.reach) {
      machine.stats.reachCount += 1;
    }

    emit(game, {
      type: 'spin_start',
      machineId: machineId,
      cost: cost,
      isFever: isFeverSpin,
      duration: totalDuration,
      columnStops: columnStops.slice(),
      reach: reachInfo.reach,
      reachCells: reachInfo.reachCells.slice(),
      reachTargets: reachInfo.reachTargets.slice(),
      reachLines: reachInfo.reachLines.slice(),
      feverChance: feverChanceInfo.active,
    });

    return {
      ok: true,
      cost: cost,
      isFever: isFeverSpin,
      duration: totalDuration,
      columnStops: columnStops.slice(),
      reach: reachInfo.reach,
      reachCells: reachInfo.reachCells.slice(),
      reachTargets: reachInfo.reachTargets.slice(),
      feverChance: feverChanceInfo.active,
    };
  }

  function getVisibleGrid(game, machineId) {
    const machine = game.machines[machineId];
    if (!machine) return null;

    if (!machine.spinning) {
      return {
        cells: machine.grid.slice(),
        columnStopped: [true, true, true],
        reachActive: false,
      };
    }

    const fc = game.feverChance;
    const isChanceMachine = Boolean(fc && fc.machineId === machineId);

    const colStopped = [
      machine.spinElapsed >= machine.columnStops[0] - EPS,
      machine.spinElapsed >= machine.columnStops[1] - EPS,
      isChanceMachine ? false : machine.spinElapsed >= machine.columnStops[2] - EPS,
    ];
    const cells = new Array(CONFIG.slot.cellCount);
    for (let idx = 0; idx < CONFIG.slot.cellCount; idx++) {
      const col = idx % CONFIG.slot.gridSize;
      if (machine.holds[idx]) {
        cells[idx] = machine.grid[idx];
      } else if (colStopped[col]) {
        cells[idx] = machine.pendingGrid ? machine.pendingGrid[idx] : machine.grid[idx];
      } else {
        cells[idx] = null;
      }
    }

    return {
      cells: cells,
      columnStopped: colStopped,
      reachActive: Boolean(!isChanceMachine && machine.reach && colStopped[1] && !colStopped[2]),
    };
  }

  // maxAllies is null (no limit) since 0.5.2: a won summon is never discarded.
  function getAllyRoom(game) {
    const cap = CONFIG.battle.maxAllies;
    if (cap === null || cap === undefined) return Infinity;
    return Math.max(0, cap - game.allies.length);
  }

  function spawnConsolationGrunt(game, machineId) {
    const uCfg = CONFIG.consolationUnits[CONFIG.slot.consolationUnitId];
    const bonus = game.trainingEffects ? game.trainingEffects.consolationBonus : 0;
    const summonMult = game.trainingEffects ? game.trainingEffects.summonStatMult : 1;
    const requested = CONFIG.slot.consolationCount + bonus;
    const available = getAllyRoom(game);
    const toSpawn = Math.min(requested, available);
    const maxHp = Math.max(1, Math.round(uCfg.hp * summonMult));
    const atk = Math.max(1, Math.round(uCfg.atk * summonMult));

    for (let i = 0; i < toSpawn; i++) {
      const id = game.nextUnitId++;
      game.allies.push({
        id: id,
        type: uCfg.id,
        name: uCfg.name,
        short: uCfg.short,
        tier: 'normal',
        x: CONFIG.battle.allySpawnX + (i % 6) * CONFIG.battle.allySpawnSpread,
        hp: maxHp,
        maxHp: maxHp,
        atk: atk,
        interval: uCfg.interval,
        range: uCfg.range,
        speed: uCfg.speed,
        ranged: uCfg.ranged,
        splashRadius: uCfg.splashRadius,
        healInterval: 0,
        healRadius: 0,
        healAmount: 0,
        healCooldown: 0,
        attackCooldown: 0,
        laneOffset: laneOffsetForId(id),
        dead: false,
      });
      game.stats.summonsCreated += 1;
    }

    emit(game, {
      type: 'summon',
      machineId: machineId,
      symbolId: uCfg.id,
      tier: 'normal',
      count: toSpawn,
      requested: requested,
      hp: maxHp,
      atk: atk,
      consolation: true,
    });
  }

  function releaseWinningHolds(machine, winningLines) {
    for (let li = 0; li < winningLines.length; li++) {
      const cells = winningLines[li].cells;
      for (let k = 0; k < 3; k++) {
        machine.holds[cells[k]] = false;
      }
    }
  }

  function executeItemEffect(game, machineId, sym, amountMult, upgradeMult, itemEffectMult) {
    if (sym.effect === 'aoeFront') {
      const damage = Math.round(sym.damage * amountMult * upgradeMult * itemEffectMult);
      let frontEnemy = null;
      for (let eIdx = 0; eIdx < game.enemies.length; eIdx++) {
        const e = game.enemies[eIdx];
        if (!e.dead && (!frontEnemy || e.x < frontEnemy.x)) {
          frontEnemy = e;
        }
      }
      if (frontEnemy) {
        const centerX = frontEnemy.x;
        const enemyCount = game.enemies.length;
        for (let eIdx = 0; eIdx < enemyCount; eIdx++) {
          const e = game.enemies[eIdx];
          if (!e.dead && Math.abs(e.x - centerX) <= sym.radius + EPS) {
            damageEnemy(game, e, damage);
          }
        }
        emit(game, {
          type: 'item_effect',
          machineId: machineId,
          symbolId: sym.id,
          effect: 'aoeFront',
          x: centerX,
          radius: sym.radius,
          damage: damage,
        });
      } else {
        emit(game, {
          type: 'item_effect',
          machineId: machineId,
          symbolId: sym.id,
          effect: 'aoeFront',
          x: CONFIG.battle.width * 0.5,
          radius: sym.radius,
          damage: damage,
          noTarget: true,
        });
      }
    } else if (sym.effect === 'aoeAll') {
      const damage = Math.round(sym.damage * amountMult * upgradeMult * itemEffectMult);
      const enemyCount = game.enemies.length;
      for (let eIdx = 0; eIdx < enemyCount; eIdx++) {
        const e = game.enemies[eIdx];
        if (!e.dead) {
          damageEnemy(game, e, damage);
        }
      }
      emit(game, {
        type: 'item_effect',
        machineId: machineId,
        symbolId: sym.id,
        effect: 'aoeAll',
        damage: damage,
      });
    } else if (sym.effect === 'coins') {
      const gain = Math.round(sym.coins * amountMult * upgradeMult * itemEffectMult);
      game.coins += gain;
      game.stats.totalCoinsEarned += gain;
      emit(game, {
        type: 'item_effect',
        machineId: machineId,
        symbolId: sym.id,
        effect: 'coins',
        coins: gain,
      });
    } else if (sym.effect === 'heal') {
      const castleGain = Math.round(sym.castleHeal * amountMult * upgradeMult * itemEffectMult);
      const prevCastle = game.castleHp;
      game.castleHp = Math.min(game.castleMaxHp, game.castleHp + castleGain);
      const actualCastleHeal = game.castleHp - prevCastle;
      if (actualCastleHeal > 0) {
        emit(game, {
          type: 'heal',
          x: 0,
          amount: actualCastleHeal,
          isCastle: true,
        });
      }

      const pct = sym.allyHealPct * amountMult * upgradeMult * itemEffectMult;
      for (let aIdx = 0; aIdx < game.allies.length; aIdx++) {
        const a = game.allies[aIdx];
        if (!a.dead) {
          const healAmt = Math.round(a.maxHp * pct);
          const beforeHp = a.hp;
          a.hp = Math.min(a.maxHp, a.hp + healAmt);
          if (a.hp > beforeHp) {
            emit(game, {
              type: 'heal',
              unitId: a.id,
              x: a.x,
              laneOffset: a.laneOffset,
              amount: a.hp - beforeHp,
              isCastle: false,
            });
          }
        }
      }

      emit(game, {
        type: 'item_effect',
        machineId: machineId,
        symbolId: sym.id,
        effect: 'heal',
        healCastle: castleGain,
        healAlliesPct: pct,
      });
    } else if (sym.effect === 'freezeAll') {
      const maxDur = sym.maxDuration || 10;
      const duration = Math.min(maxDur, sym.duration * amountMult * upgradeMult * itemEffectMult);
      game.freezeTimer = Math.max(game.freezeTimer, duration);
      emit(game, {
        type: 'item_effect',
        machineId: machineId,
        symbolId: sym.id,
        effect: 'freezeAll',
        duration: duration,
        freezeTimer: game.freezeTimer,
      });
    }
  }

  function canUseCharm(game, symbolId) {
    if (game.phase !== 'playing') return { ok: false, reason: 'game_over' };
    if (game.feverChance) return { ok: false, reason: 'fever_chance_active' };
    if (!isStorableCharm(symbolId)) return { ok: false, reason: 'not_storable_charm' };
    const sym = CONFIG.symbols[symbolId];
    if (!sym) return { ok: false, reason: 'unknown_symbol' };
    if (!game.charms || (game.charms[symbolId] || 0) <= 0) {
      return { ok: false, reason: 'no_charms' };
    }
    const cd = (game.charmCooldowns && game.charmCooldowns[symbolId]) || 0;
    if (cd > EPS) {
      return { ok: false, reason: 'cooldown', remaining: cd };
    }
    const needsEnemy =
      sym.effect === 'aoeFront' || sym.effect === 'aoeAll' || sym.effect === 'freezeAll';
    if (needsEnemy) {
      const hasAliveEnemy = game.enemies.some(function (e) {
        return !e.dead;
      });
      if (!hasAliveEnemy) {
        return { ok: false, reason: 'no_enemies' };
      }
    }
    return { ok: true };
  }

  function useCharm(game, symbolId) {
    const check = canUseCharm(game, symbolId);
    if (!check.ok) return check;
    const sym = CONFIG.symbols[symbolId];
    const machineId = getCharmMachineId(symbolId);
    const machine = game.machines[machineId];
    const upgradeMult = getUpgradeMultiplier(machine ? machine.upgradeLevel : 0);
    const itemEffectMult = game.trainingEffects ? game.trainingEffects.itemEffectMult : 1;

    game.charms[symbolId] -= 1;
    game.charmCooldowns[symbolId] = (CONFIG.charms && CONFIG.charms.cooldown) || 0.4;
    game.stats.charmsUsed += 1;

    emit(game, {
      type: 'charm_used',
      machineId: machineId,
      symbolId: symbolId,
      remaining: game.charms[symbolId],
    });

    executeItemEffect(game, machineId, sym, 1, upgradeMult, itemEffectMult);
    cleanupDead(game);
    checkVictory(game);

    return {
      ok: true,
      symbolId: symbolId,
      machineId: machineId,
      remaining: game.charms[symbolId],
    };
  }

  function applyRewardItems(game, machineId, items, doubleMultiplier, meta) {
    const machine = game.machines[machineId];
    const summonMult = game.trainingEffects ? game.trainingEffects.summonStatMult : 1;
    const itemEffectMult = game.trainingEffects ? game.trainingEffects.itemEffectMult : 1;
    const orderedItems = items
      .filter(function (it) { return CONFIG.symbols[it.symbolId].kind === 'upgrade'; })
      .concat(
        items.filter(function (it) {
          return CONFIG.symbols[it.symbolId].kind !== 'upgrade';
        })
      );

    for (let i = 0; i < orderedItems.length; i++) {
      const item = orderedItems[i];
      const sym = CONFIG.symbols[item.symbolId];
      if (!sym || sym.kind === 'fever') continue;
      const amountMult = item.lineMultiplier * doubleMultiplier;

      if (sym.kind === 'upgrade') {
        const before = machine.upgradeLevel;
        const gain = sym.baseAmount * amountMult;
        machine.upgradeLevel = Math.min(CONFIG.slot.maxUpgradeLevel, machine.upgradeLevel + gain);
        emit(game, {
          type: 'upgrade',
          machineId: machineId,
          delta: machine.upgradeLevel - before,
          requestedDelta: gain,
          level: machine.upgradeLevel,
        });
      } else if (sym.kind === 'summon') {
        const upgradeMult = getUpgradeMultiplier(machine.upgradeLevel);
        const requested = sym.count * amountMult;
        const available = getAllyRoom(game);
        const toSpawn = Math.min(requested, available);
        const maxHp = Math.max(1, Math.round(sym.hp * upgradeMult * item.statMultiplier * summonMult));
        const atk = Math.max(1, Math.round(sym.atk * upgradeMult * item.statMultiplier * summonMult));
        const healInterval = sym.healInterval || 0;
        const healRadius = sym.healRadius || 0;
        const healAmount = healInterval > 0
          ? Math.max(1, Math.round(sym.healAmount * upgradeMult * item.statMultiplier))
          : 0;

        for (let k = 0; k < toSpawn; k++) {
          const id = game.nextUnitId++;
          game.allies.push({
            id: id,
            type: sym.id,
            name: sym.name,
            short: sym.short,
            tier: item.tier,
            // Fan out simultaneous spawns so a doubled summon reads as a crowd.
            x: CONFIG.battle.allySpawnX + (k % 6) * CONFIG.battle.allySpawnSpread,
            hp: maxHp,
            maxHp: maxHp,
            atk: atk,
            interval: sym.interval,
            range: sym.range,
            speed: sym.speed,
            ranged: Boolean(sym.ranged),
            splashRadius: sym.splashRadius || 0,
            healInterval: healInterval,
            healRadius: healRadius,
            healAmount: healAmount,
            healCooldown: healInterval,
            attackCooldown: 0,
            laneOffset: laneOffsetForId(id),
            dead: false,
          });
          game.stats.summonsCreated += 1;
        }

        emit(game, {
          type: 'summon',
          machineId: machineId,
          symbolId: sym.id,
          tier: item.tier,
          count: toSpawn,
          requested: requested,
          hp: maxHp,
          atk: atk,
          consolation: false,
        });
      } else if (sym.kind === 'item') {
        if (isStorableCharm(sym.id)) {
          const count = amountMult;
          game.charms[sym.id] = (game.charms[sym.id] || 0) + count;
          game.stats.charmsStored += count;
          emit(game, {
            type: 'charm_stored',
            machineId: machineId,
            symbolId: sym.id,
            count: count,
            total: game.charms[sym.id],
          });
        } else {
          const upgradeMult = getUpgradeMultiplier(machine.upgradeLevel);
          executeItemEffect(game, machineId, sym, amountMult, upgradeMult, itemEffectMult);
        }
      }
    }

    cleanupDead(game);
    emit(game, {
      type: 'reward_accepted',
      machineId: machineId,
      auto: Boolean(meta && meta.auto),
      reason: meta && meta.reason ? meta.reason : 'manual',
      items: items,
      doubleMultiplier: doubleMultiplier,
      isJackpot: Boolean(meta && meta.isJackpot),
    });
    checkVictory(game);
  }

  function startFeverChanceAnnounce(game, machine) {
    const info = machine.pendingFeverChanceInfo;
    const opts = machine.spinOptions || {};
    const guaranteedByGauge = game.feverGauge >= CONFIG.fever.maxGauge;

    let success;
    if (typeof opts.forcedChanceSuccess === 'boolean') {
      success = opts.forcedChanceSuccess;
    } else if (guaranteedByGauge) {
      success = true;
    } else {
      success = nextFloat(game) < CONFIG.fever.chanceSuccessRate;
    }

    // Apply chance outcome directly to the target right-column cells of pendingGrid.
    for (let i = 0; i < info.targetCells.length; i++) {
      const idx = info.targetCells[i];
      if (success) {
        machine.pendingGrid[idx] = FEVER_SYMBOL;
      } else if (machine.pendingGrid[idx] === FEVER_SYMBOL) {
        machine.pendingGrid[idx] = machine.symbols[nextInt(game, machine.symbols.length)];
      }
    }

    let roulette = null;
    if (success) {
      roulette = rollRoulette(game, opts.forcedRouletteResult);
    }

    machine.hasPendingFeverChance = false;
    machine.pendingFeverChanceInfo = null;
    game.stats.feverChances += 1;

    game.feverChance = {
      machineId: machine.id,
      phase: 'announce',
      timer: CONFIG.fever.chanceAnnounceDuration,
      duration: CONFIG.fever.chanceAnnounceDuration,
      elapsed: 0,
      trigger: 'chance',
      lines: info.lines.slice(),
      pairCells: info.pairCells.slice(),
      targetCells: info.targetCells.slice(),
      guaranteedByGauge: guaranteedByGauge,
      success: success,
      rouletteResult: roulette ? roulette.spins : null,
      rouletteIndex: roulette ? roulette.index : -1,
      rouletteOptions: getRouletteValues(),
    };

    emit(game, {
      type: 'fever_chance_start',
      machineId: machine.id,
      lines: info.lines.slice(),
      pairCells: info.pairCells.slice(),
      targetCells: info.targetCells.slice(),
      guaranteedByGauge: guaranteedByGauge,
      duration: CONFIG.fever.chanceAnnounceDuration,
    });
  }

  function startDirectFeverBanner(game, machine, trigger, evalResult) {
    const opts = machine.spinOptions || {};
    const roulette = rollRoulette(game, opts.forcedRouletteResult);
    machine.spinOptions = null;

    // Immediately grant any regular (non-fever) winning lines on this fever-winning spin.
    if (evalResult.items.length > 0) {
      applyRewardItems(game, machine.id, evalResult.items, 1, {
        auto: true,
        reason: 'fever_trigger',
        isJackpot: evalResult.isJackpot,
      });
      if (game.phase !== 'playing') return;
    }

    game.feverChance = {
      machineId: machine.id,
      phase: 'banner',
      timer: CONFIG.fever.bannerDuration,
      duration: CONFIG.fever.bannerDuration,
      elapsed: 0,
      trigger: trigger,
      lines: evalResult.feverWinningLines.slice(),
      pairCells: [],
      targetCells: [],
      guaranteedByGauge: false,
      success: true,
      rouletteResult: roulette.spins,
      rouletteIndex: roulette.index,
      rouletteOptions: getRouletteValues(),
    };
  }

  function resolveRegularSpinOutcome(game, machine, evalResult, wasFeverSpin) {
    if (evalResult.regularWinningLines.length > 0) {
      releaseWinningHolds(machine, evalResult.winningLines);
      machine.lastWinningLines = evalResult.winningLines;
      machine.stats.wins += 1;
      if (evalResult.isJackpot) {
        machine.stats.jackpots += 1;
      }

      const lineCount = evalResult.regularWinningLines.length;
      const winBanner = evalResult.isJackpot
        ? 'jackpot'
        : lineCount >= 2
        ? 'big'
        : 'normal';

      emit(game, {
        type: 'spin_result',
        machineId: machine.id,
        win: true,
        winBanner: winBanner,
        lineCount: lineCount,
        isJackpot: evalResult.isJackpot,
        winningLines: evalResult.winningLines,
        isFever: wasFeverSpin,
        grid: machine.grid.slice(),
      });

      if (wasFeverSpin) {
        applyRewardItems(game, machine.id, evalResult.items, 1, {
          auto: true,
          reason: 'fever',
          isJackpot: evalResult.isJackpot,
        });
      } else {
        machine.pendingReward = {
          items: evalResult.items,
          winningLines: evalResult.regularWinningLines,
          isJackpot: evalResult.isJackpot,
          winBanner: winBanner,
          doubleCount: 0,
          doubleMultiplier: 1,
          revealTimer: CONFIG.reel.winRevealDuration,
          maxRevealTimer: CONFIG.reel.winRevealDuration,
          timer: CONFIG.slot.pendingTimeout,
          maxTimer: CONFIG.slot.pendingTimeout,
        };
      }
    } else {
      machine.lastWinningLines = [];
      machine.stats.misses += 1;
      spawnConsolationGrunt(game, machine.id);

      emit(game, {
        type: 'spin_result',
        machineId: machine.id,
        win: false,
        winBanner: 'miss',
        lineCount: 0,
        isJackpot: false,
        winningLines: [],
        isFever: wasFeverSpin,
        grid: machine.grid.slice(),
      });
    }
  }

  function finishSpin(game, machine) {
    machine.spinning = false;
    machine.spinElapsed = machine.spinDuration;
    machine.spinTimer = 0;
    machine.stoppedColumns = 3;
    machine.hasSpun = true;
    machine.grid = machine.pendingGrid;
    machine.pendingGrid = null;
    machine.hasPendingFeverChance = false;
    machine.pendingFeverChanceInfo = null;

    const wasFeverSpin = Boolean(machine.spinWasFever);
    machine.spinWasFever = false;

    const evalResult = evaluateGrid(machine.grid);

    // Check direct fever trigger (vertical fever line or 9-cell jackpot)
    if (evalResult.hasFeverLine || evalResult.isJackpot) {
      releaseWinningHolds(machine, evalResult.winningLines);
      machine.lastWinningLines = evalResult.winningLines;
      machine.stats.wins += 1;
      if (evalResult.isJackpot) {
        machine.stats.jackpots += 1;
      }

      emit(game, {
        type: 'spin_result',
        machineId: machine.id,
        win: true,
        winBanner: evalResult.isJackpot ? 'jackpot' : 'fever',
        lineCount: evalResult.winningLines.length,
        isJackpot: evalResult.isJackpot,
        hasFeverLine: evalResult.hasFeverLine,
        winningLines: evalResult.winningLines,
        isFever: wasFeverSpin,
        grid: machine.grid.slice(),
      });

      const trigger = evalResult.isJackpot ? 'jackpot' : 'vertical';
      startDirectFeverBanner(game, machine, trigger, evalResult);
      return;
    }

    machine.spinOptions = null;
    resolveRegularSpinOutcome(game, machine, evalResult, wasFeverSpin);

    if (wasFeverSpin && machine.freeSpinsLeft === 0) {
      emit(game, {
        type: 'fever_end',
        machineId: machine.id,
      });
    }
  }

  function advanceFeverChance(game) {
    const fc = game.feverChance;
    if (!fc) return;
    const machine = game.machines[fc.machineId];

    if (fc.phase === 'announce') {
      fc.phase = 'slow_stop';
      fc.duration = CONFIG.fever.chanceSlowStopDuration;
      fc.timer = fc.duration;
      fc.elapsed = 0;
      return;
    }

    if (fc.phase === 'slow_stop') {
      // Stop right column and reveal final grid.
      machine.spinning = false;
      machine.spinElapsed = machine.spinDuration;
      machine.spinTimer = 0;
      machine.stoppedColumns = 3;
      machine.hasSpun = true;
      machine.grid = machine.pendingGrid;
      machine.pendingGrid = null;
      machine.spinWasFever = false;
      machine.spinOptions = null;

      const evalResult = evaluateGrid(machine.grid);

      emit(game, {
        type: 'fever_chance_result',
        machineId: machine.id,
        success: fc.success,
        lines: fc.lines.slice(),
        targetCells: fc.targetCells.slice(),
        grid: machine.grid.slice(),
      });

      if (fc.success) {
        game.stats.feverChanceWins += 1;
        releaseWinningHolds(machine, evalResult.winningLines);
        machine.lastWinningLines = evalResult.winningLines;
        machine.stats.wins += 1;
        if (evalResult.isJackpot) {
          machine.stats.jackpots += 1;
        }

        emit(game, {
          type: 'spin_result',
          machineId: machine.id,
          win: true,
          winBanner: evalResult.isJackpot ? 'jackpot' : 'fever',
          lineCount: evalResult.winningLines.length,
          isJackpot: evalResult.isJackpot,
          hasFeverLine: true,
          winningLines: evalResult.winningLines,
          isFever: false,
          grid: machine.grid.slice(),
        });

        // Immediately grant any regular (non-fever) winning lines on this spin.
        if (evalResult.items.length > 0) {
          applyRewardItems(game, machine.id, evalResult.items, 1, {
            auto: true,
            reason: 'fever_trigger',
            isJackpot: evalResult.isJackpot,
          });
          if (game.phase !== 'playing') {
            game.feverChance = null;
            return;
          }
        }

        fc.phase = 'banner';
        fc.duration = CONFIG.fever.bannerDuration;
        fc.timer = fc.duration;
        fc.elapsed = 0;
      } else {
        game.feverGauge = Math.min(CONFIG.fever.maxGauge, game.feverGauge + 1);
        emit(game, {
          type: 'fever_gauge',
          delta: 1,
          gauge: game.feverGauge,
          max: CONFIG.fever.maxGauge,
          reason: 'chance_fail',
        });

        fc.phase = 'fail';
        fc.duration = CONFIG.fever.chanceFailDuration;
        fc.timer = fc.duration;
        fc.elapsed = 0;
      }
      return;
    }

    if (fc.phase === 'fail') {
      const evalResult = evaluateGrid(machine.grid);
      game.feverChance = null;
      resolveRegularSpinOutcome(game, machine, evalResult, false);
      return;
    }

    if (fc.phase === 'banner') {
      fc.phase = 'roulette';
      fc.duration = CONFIG.fever.rouletteSpinDuration;
      fc.timer = fc.duration;
      fc.elapsed = 0;

      emit(game, {
        type: 'fever_roulette_start',
        machineId: machine.id,
        result: fc.rouletteResult,
        resultIndex: fc.rouletteIndex,
        options: fc.rouletteOptions.slice(),
        duration: fc.duration,
      });
      return;
    }

    if (fc.phase === 'roulette') {
      fc.phase = 'roulette_result';
      fc.duration = CONFIG.fever.rouletteResultDuration;
      fc.timer = fc.duration;
      fc.elapsed = 0;
      return;
    }

    if (fc.phase === 'roulette_result') {
      const awarded = fc.rouletteResult;
      const trigger = fc.trigger;
      game.feverChance = null;
      game.feverGauge = 0;
      machine.freeSpinsLeft += awarded;
      game.stats.feverCount += 1;
      game.stats.feverFreeSpinsAwarded += awarded;

      emit(game, {
        type: 'fever_start',
        machineId: machine.id,
        trigger: trigger,
        freeSpins: awarded,
        totalFreeSpins: machine.freeSpinsLeft,
      });
    }
  }

  function stepFeverChance(game, dt) {
    const fc = game.feverChance;
    if (!fc) return;
    fc.elapsed += dt;
    fc.timer = Math.max(0, fc.duration - fc.elapsed);
    if (fc.timer <= EPS) {
      advanceFeverChance(game);
    }
  }

  function damageEnemy(game, enemy, amount) {
    if (enemy.dead || amount <= 0) return;
    enemy.hp -= amount;
    emit(game, {
      type: 'damage',
      side: 'enemy',
      unitId: enemy.id,
      x: enemy.x,
      laneOffset: enemy.laneOffset,
      amount: amount,
      isCastle: false,
    });
    if (
      enemy.hp > 0 &&
      enemy.halfHpSummon &&
      !enemy.halfHpTriggered &&
      enemy.hp <= enemy.maxHp * 0.5 + EPS
    ) {
      enemy.halfHpTriggered = true;
      spawnBossMinions(game, enemy, enemy.halfHpSummon, 'half_hp');
      if (enemy.postHalfHpSummonInterval > 0 && enemy.postHalfHpSummonSpecs) {
        enemy.summonInterval = enemy.postHalfHpSummonInterval;
        enemy.summonSpecs = enemy.postHalfHpSummonSpecs.slice();
        enemy.summonTimer = enemy.postHalfHpSummonInterval;
      }
    }
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.dead = true;
      game.coins += enemy.bounty;
      game.stats.totalCoinsEarned += enemy.bounty;
      game.stats.bountyEarned += enemy.bounty;
      game.stats.enemiesKilled += 1;
      emit(game, {
        type: 'enemy_died',
        unitId: enemy.id,
        enemyType: enemy.type,
        isBoss: Boolean(enemy.isBoss),
        x: enemy.x,
        laneOffset: enemy.laneOffset,
        bounty: enemy.bounty,
      });
      if (enemy.deathExplosionRadius > 0 && enemy.deathExplosionDamage > 0) {
        const radius = enemy.deathExplosionRadius;
        const dmg = enemy.deathExplosionDamage;
        for (let aIdx = 0; aIdx < game.allies.length; aIdx++) {
          const a = game.allies[aIdx];
          if (!a.dead && Math.abs(a.x - enemy.x) <= radius + EPS) {
            damageAlly(game, a, dmg);
          }
        }
        emit(game, {
          type: 'enemy_explosion',
          unitId: enemy.id,
          enemyType: enemy.type,
          x: enemy.x,
          laneOffset: enemy.laneOffset,
          radius: radius,
          damage: dmg,
        });
      }
    }
  }

  function damageAlly(game, ally, amount) {
    if (ally.dead || amount <= 0) return;
    ally.hp -= amount;
    emit(game, {
      type: 'damage',
      side: 'ally',
      unitId: ally.id,
      x: ally.x,
      laneOffset: ally.laneOffset,
      amount: amount,
      isCastle: false,
    });
    if (ally.hp <= 0) {
      ally.hp = 0;
      ally.dead = true;
    }
  }

  function cleanupDead(game) {
    if (game.allies.some(function (u) { return u.dead; })) {
      game.allies = game.allies.filter(function (u) { return !u.dead; });
    }
    if (game.enemies.some(function (u) { return u.dead; })) {
      game.enemies = game.enemies.filter(function (u) { return !u.dead; });
    }
  }

  function checkVictory(game) {
    if (game.phase !== 'playing') return;
    if (
      game.mode !== 'endless' &&
      game.wave === game.totalWaves &&
      game.spawnQueue.length === 0 &&
      game.enemies.length === 0 &&
      game.castleHp > 0
    ) {
      game.phase = 'victory';
      emit(game, { type: 'game_over', phase: 'victory' });
      return;
    }
    if ((game.mode === 'endless' || game.wave < game.totalWaves) && game.waveClearElapsed === null) {
      const currentWave = game.wave;
      const hasPending = game.spawnQueue.some(function (s) {
        return s.wave === currentWave;
      });
      const hasAlive = game.enemies.some(function (e) {
        return e.wave === currentWave;
      });
      if (!hasPending && !hasAlive) {
        game.waveClearElapsed = 0;
      }
    }
  }

  function getPendingRewardPreview(game, machineId) {
    const machine = game.machines[machineId];
    if (!machine || !machine.pendingReward) return null;
    const pending = machine.pendingReward;
    let simulatedLevel = machine.upgradeLevel;

    const ordered = pending.items
      .filter(function (it) { return CONFIG.symbols[it.symbolId].kind === 'upgrade'; })
      .concat(
        pending.items.filter(function (it) {
          return CONFIG.symbols[it.symbolId].kind !== 'upgrade';
        })
      );

    const summonMult = game.trainingEffects ? game.trainingEffects.summonStatMult : 1;
    const itemEffectMult = game.trainingEffects ? game.trainingEffects.itemEffectMult : 1;

    const entries = ordered.map(function (item) {
      const sym = CONFIG.symbols[item.symbolId];
      const amountMult = item.lineMultiplier * pending.doubleMultiplier;
      if (sym.kind === 'upgrade') {
        const gain = sym.baseAmount * amountMult;
        const nextLevel = Math.min(CONFIG.slot.maxUpgradeLevel, simulatedLevel + gain);
        const applied = nextLevel - simulatedLevel;
        simulatedLevel = nextLevel;
        return {
          symbolId: item.symbolId,
          name: sym.name,
          kind: 'upgrade',
          lines: item.lines,
          tier: item.tier,
          amount: gain,
          applied: applied,
        };
      }
      const upgradeMult = getUpgradeMultiplier(simulatedLevel);
      if (sym.kind === 'summon') {
        const entry = {
          symbolId: item.symbolId,
          name: sym.name,
          kind: 'summon',
          lines: item.lines,
          tier: item.tier,
          count: sym.count * amountMult,
          hp: Math.max(1, Math.round(sym.hp * upgradeMult * item.statMultiplier * summonMult)),
          atk: Math.max(1, Math.round(sym.atk * upgradeMult * item.statMultiplier * summonMult)),
        };
        if (sym.healInterval > 0) {
          entry.healAmount = Math.max(1, Math.round(sym.healAmount * upgradeMult * item.statMultiplier));
        }
        return entry;
      }
      if (sym.effect === 'coins') {
        return {
          symbolId: item.symbolId,
          name: sym.name,
          kind: 'item',
          effect: 'coins',
          stored: false,
          lines: item.lines,
          tier: item.tier,
          coins: Math.round(sym.coins * amountMult * upgradeMult * itemEffectMult),
        };
      }
      if (isStorableCharm(item.symbolId)) {
        return {
          symbolId: item.symbolId,
          name: sym.name,
          kind: 'item',
          effect: sym.effect,
          stored: true,
          count: amountMult,
          lines: item.lines,
          tier: item.tier,
        };
      }
      if (sym.effect === 'heal') {
        return {
          symbolId: item.symbolId,
          name: sym.name,
          kind: 'item',
          effect: 'heal',
          lines: item.lines,
          tier: item.tier,
          castleHeal: Math.round(sym.castleHeal * amountMult * upgradeMult * itemEffectMult),
          allyHealPct: sym.allyHealPct * amountMult * upgradeMult * itemEffectMult,
        };
      }
      if (sym.effect === 'freezeAll') {
        const maxDur = sym.maxDuration || 10;
        return {
          symbolId: item.symbolId,
          name: sym.name,
          kind: 'item',
          effect: 'freezeAll',
          lines: item.lines,
          tier: item.tier,
          duration: Math.min(maxDur, sym.duration * amountMult * upgradeMult * itemEffectMult),
        };
      }
      return {
        symbolId: item.symbolId,
        name: sym.name,
        kind: 'item',
        effect: sym.effect,
        lines: item.lines,
        tier: item.tier,
        damage: Math.round(sym.damage * amountMult * upgradeMult * itemEffectMult),
        radius: sym.radius || 0,
      };
    });

    return {
      isJackpot: pending.isJackpot,
      winBanner: pending.winBanner,
      doubleCount: pending.doubleCount,
      doubleMultiplier: pending.doubleMultiplier,
      revealTimer: pending.revealTimer,
      maxRevealTimer: pending.maxRevealTimer,
      timer: pending.timer,
      maxTimer: pending.maxTimer,
      canDouble: pending.doubleCount < CONFIG.slot.maxDoubles,
      entries: entries,
    };
  }

  function acceptReward(game, machineId, options) {
    if (game.phase !== 'playing') return { ok: false, reason: 'game_over' };
    if (game.feverChance) return { ok: false, reason: 'fever_chance_active' };
    const machine = game.machines[machineId];
    if (!machine) return { ok: false, reason: 'invalid_machine' };
    if (!machine.pendingReward) return { ok: false, reason: 'no_pending_reward' };

    const pending = machine.pendingReward;
    machine.pendingReward = null;

    applyRewardItems(game, machineId, pending.items, pending.doubleMultiplier, {
      auto: Boolean(options && options.auto),
      reason: options && options.reason ? options.reason : 'manual',
      isJackpot: pending.isJackpot,
    });

    return {
      ok: true,
      doubleMultiplier: pending.doubleMultiplier,
    };
  }

  function doubleReward(game, machineId, options) {
    if (game.phase !== 'playing') return { ok: false, reason: 'game_over' };
    if (game.feverChance) return { ok: false, reason: 'fever_chance_active' };
    const machine = game.machines[machineId];
    if (!machine) return { ok: false, reason: 'invalid_machine' };
    const pending = machine.pendingReward;
    if (!pending) return { ok: false, reason: 'no_pending_reward' };
    if (pending.doubleCount >= CONFIG.slot.maxDoubles) {
      return { ok: false, reason: 'max_doubles' };
    }

    const opts = options || {};
    const success =
      typeof opts.forcedOutcome === 'boolean'
        ? opts.forcedOutcome
        : nextFloat(game) < CONFIG.slot.doubleChance;

    const targetMultiplier = pending.doubleMultiplier * 2;

    if (success) {
      pending.doubleCount += 1;
      pending.doubleMultiplier = targetMultiplier;
      pending.revealTimer = CONFIG.reel.doubleSuspenseDuration;
      pending.maxRevealTimer = CONFIG.reel.doubleSuspenseDuration;
      pending.timer = CONFIG.slot.pendingTimeout;
      emit(game, {
        type: 'double_success',
        machineId: machineId,
        doubleCount: pending.doubleCount,
        doubleMultiplier: pending.doubleMultiplier,
        targetMultiplier: targetMultiplier,
        suspenseDuration: CONFIG.reel.doubleSuspenseDuration,
        resultDuration: CONFIG.reel.doubleResultDuration,
      });
      return {
        ok: true,
        success: true,
        doubleCount: pending.doubleCount,
        doubleMultiplier: pending.doubleMultiplier,
      };
    }

    const attempt = pending.doubleCount + 1;
    machine.pendingReward = null;
    emit(game, {
      type: 'double_fail',
      machineId: machineId,
      doubleCount: attempt,
      targetMultiplier: targetMultiplier,
      suspenseDuration: CONFIG.reel.doubleSuspenseDuration,
      resultDuration: CONFIG.reel.doubleResultDuration,
    });

    return {
      ok: true,
      success: false,
      doubleCount: attempt,
    };
  }

  function findClosestTarget(unit, candidates, preferSmallerX) {
    let best = null;
    let bestDist = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.dead) continue;
      const dist = Math.abs(c.x - unit.x);
      if (dist <= unit.range + EPS) {
        if (
          dist < bestDist - EPS ||
          (Math.abs(dist - bestDist) <= EPS &&
            best &&
            (preferSmallerX ? c.x < best.x : c.x > best.x))
        ) {
          best = c;
          bestDist = dist;
        }
      }
    }
    return best;
  }

  function stepSub(game, dt) {
    if (game.phase !== 'playing' || dt <= 0) return;

    // While a Fever Chance / Roulette sequence is active, freeze everything else.
    if (game.feverChance) {
      stepFeverChance(game, dt);
      return;
    }

    game.time += dt;

    // 0. Charm reuse cooldowns (paused automatically while feverChance freezes the battlefield)
    if (game.charmCooldowns) {
      const charmKeys = Object.keys(game.charmCooldowns);
      for (let i = 0; i < charmKeys.length; i++) {
        const k = charmKeys[i];
        if (game.charmCooldowns[k] > 0) {
          game.charmCooldowns[k] = Math.max(0, game.charmCooldowns[k] - dt);
        }
      }
    }

    // 1. Passive coin income (+3/sec base + training passiveIncome bonus, accumulated fractionally)
    game.incomeAccum += dt * (game.passiveCoinsPerSecond || CONFIG.economy.passiveCoinsPerSecond);
    const gainedCoins = Math.floor(game.incomeAccum + EPS);
    if (gainedCoins > 0) {
      game.coins += gainedCoins;
      game.stats.totalCoinsEarned += gainedCoins;
      game.incomeAccum = Math.max(0, game.incomeAccum - gainedCoins);
    }

    // 2. Machine spin timers & pending reward reveal + auto-accept timers
    const machineIds = ['low', 'high'];
    for (let m = 0; m < machineIds.length; m++) {
      const machine = game.machines[machineIds[m]];
      if (machine.spinning) {
        machine.spinElapsed += dt;
        machine.spinTimer = Math.max(0, machine.spinDuration - machine.spinElapsed);

        while (
          machine.stoppedColumns < 2 &&
          machine.spinElapsed >= machine.columnStops[machine.stoppedColumns] - EPS
        ) {
          const col = machine.stoppedColumns;
          machine.stoppedColumns += 1;
          emit(game, {
            type: 'reel_column_stop',
            machineId: machine.id,
            column: col,
            reachActive: Boolean(col === 1 && machine.reach),
            reachCells: col === 1 && machine.reach ? machine.reachCells.slice() : [],
            reachTargets: col === 1 && machine.reach ? machine.reachTargets.slice() : [],
          });

          if (col === 1 && machine.hasPendingFeverChance) {
            startFeverChanceAnnounce(game, machine);
            return;
          }
        }

        if (machine.spinElapsed >= machine.spinDuration - EPS) {
          finishSpin(game, machine);
          if (game.phase !== 'playing' || game.feverChance) return;
        }
      } else if (machine.pendingReward) {
        const pending = machine.pendingReward;
        if (pending.revealTimer > EPS) {
          const consumed = Math.min(pending.revealTimer, dt);
          pending.revealTimer = Math.max(0, pending.revealTimer - consumed);
          const leftover = dt - consumed;
          if (leftover > EPS) {
            pending.timer -= leftover;
          }
        } else {
          pending.timer -= dt;
        }

        if (pending.timer <= EPS) {
          acceptReward(game, machine.id, { auto: true, reason: 'timeout' });
          if (game.phase !== 'playing') return;
        }
      }
    }

    // 3. Wave spawns
    flushDueSpawns(game);

    // 4. Allies movement, periodic heal (monk), and attacks
    for (let i = 0; i < game.allies.length; i++) {
      const ally = game.allies[i];
      if (ally.dead) continue;
      ally.attackCooldown = Math.max(0, ally.attackCooldown - dt);

      if (ally.healInterval > 0 && ally.healAmount > 0) {
        ally.healCooldown -= dt;
        if (ally.healCooldown <= EPS) {
          ally.healCooldown += ally.healInterval;
          let healedCount = 0;
          for (let hIdx = 0; hIdx < game.allies.length; hIdx++) {
            const a = game.allies[hIdx];
            if (!a.dead && Math.abs(a.x - ally.x) <= ally.healRadius + EPS) {
              const beforeHp = a.hp;
              a.hp = Math.min(a.maxHp, a.hp + ally.healAmount);
              if (a.hp > beforeHp) {
                healedCount += 1;
                emit(game, {
                  type: 'heal',
                  unitId: a.id,
                  x: a.x,
                  laneOffset: a.laneOffset,
                  amount: a.hp - beforeHp,
                  isCastle: false,
                  source: 'monk',
                });
              }
            }
          }
          if (healedCount > 0) {
            emit(game, {
              type: 'monk_heal',
              unitId: ally.id,
              x: ally.x,
              laneOffset: ally.laneOffset,
              radius: ally.healRadius,
              amount: ally.healAmount,
              healedCount: healedCount,
            });
          }
        }
      }

      const target = findClosestTarget(ally, game.enemies, true);
      if (target) {
        if (ally.attackCooldown <= EPS) {
          ally.attackCooldown = ally.interval;
          if (ally.splashRadius > 0) {
            const centerX = target.x;
            const enemyCount = game.enemies.length;
            for (let j = 0; j < enemyCount; j++) {
              const e = game.enemies[j];
              if (!e.dead && Math.abs(e.x - centerX) <= ally.splashRadius + EPS) {
                damageEnemy(game, e, ally.atk);
              }
            }
          } else {
            damageEnemy(game, target, ally.atk);
          }
          emit(game, {
            type: 'attack',
            side: 'ally',
            unitId: ally.id,
            unitType: ally.type,
            x: ally.x,
            laneOffset: ally.laneOffset,
            targetX: target.x,
            targetLaneOffset: target.laneOffset,
            damage: ally.atk,
            ranged: ally.ranged,
            splashRadius: ally.splashRadius,
          });
        }
      } else {
        ally.x = Math.min(CONFIG.battle.allyMaxX, ally.x + ally.speed * dt);
      }
    }

    // 5. Enemies movement, boss summons, and attacks (paused while frozen by frostCharm)
    let enemyDt = dt;
    if (game.freezeTimer > EPS) {
      const frozenUsed = Math.min(game.freezeTimer, dt);
      game.freezeTimer = Math.max(0, game.freezeTimer - frozenUsed);
      enemyDt = dt - frozenUsed;
    }

    if (enemyDt > EPS) {
      const enemyCount = game.enemies.length;
      for (let i = 0; i < enemyCount; i++) {
        const enemy = game.enemies[i];
        if (enemy.dead) continue;

        if (enemy.summonInterval > 0 && enemy.summonSpecs) {
          enemy.summonTimer -= enemyDt;
          if (enemy.summonTimer <= EPS) {
            enemy.summonTimer += enemy.summonInterval;
            spawnBossMinions(game, enemy, enemy.summonSpecs, 'periodic');
          }
        }

        enemy.attackCooldown = Math.max(0, enemy.attackCooldown - enemyDt);

        // Entry zone: allies cannot walk past allyMaxX, so an enemy that out-ranges them must not
        // stop and attack from beyond their reach. It keeps walking until every ally can hit it.
        const engageX = CONFIG.battle.allyMaxX + CONFIG.battle.enemyEngageMargin;
        if (enemy.x > engageX + EPS) {
          enemy.x = Math.max(engageX, enemy.x - enemy.speed * enemyDt);
          continue;
        }

        const castleStopX = enemy.ranged
          ? Math.max(CONFIG.battle.castleAttackX, enemy.range)
          : CONFIG.battle.castleAttackX;
        const target = findClosestTarget(enemy, game.allies, false);
        if (target) {
          if (enemy.attackCooldown <= EPS) {
            enemy.attackCooldown = enemy.interval;
            if (enemy.splashRadius > 0) {
              const centerX = target.x;
              for (let j = 0; j < game.allies.length; j++) {
                const a = game.allies[j];
                if (!a.dead && Math.abs(a.x - centerX) <= enemy.splashRadius + EPS) {
                  damageAlly(game, a, enemy.atk);
                }
              }
            } else {
              damageAlly(game, target, enemy.atk);
            }
            emit(game, {
              type: 'attack',
              side: 'enemy',
              unitId: enemy.id,
              unitType: enemy.type,
              x: enemy.x,
              laneOffset: enemy.laneOffset,
              targetX: target.x,
              targetLaneOffset: target.laneOffset,
              damage: enemy.atk,
              ranged: Boolean(enemy.ranged),
              splashRadius: enemy.splashRadius || 0,
            });
          }
        } else if (enemy.x <= castleStopX + EPS) {
          enemy.x = Math.min(enemy.x, castleStopX);
          if (enemy.attackCooldown <= EPS) {
            enemy.attackCooldown = enemy.interval;
            game.castleHp = Math.max(0, game.castleHp - enemy.atk);
            emit(game, {
              type: 'attack',
              side: 'enemy',
              unitId: enemy.id,
              unitType: enemy.type,
              x: enemy.x,
              laneOffset: enemy.laneOffset,
              targetX: 0,
              damage: enemy.atk,
              ranged: Boolean(enemy.ranged),
              splashRadius: enemy.splashRadius || 0,
              isCastle: true,
            });
            emit(game, {
              type: 'damage',
              side: 'castle',
              x: 0,
              amount: enemy.atk,
              isCastle: true,
            });
            if (game.castleHp <= 0) {
              game.phase = 'defeat';
              emit(game, { type: 'game_over', phase: 'defeat' });
              cleanupDead(game);
              return;
            }
          }
        } else {
          enemy.x = Math.max(castleStopX, enemy.x - enemy.speed * enemyDt);
        }
      }
    }

    cleanupDead(game);

    // 6. Victory & wave transition checks
    if (game.mode !== 'endless' && game.wave === game.totalWaves) {
      checkVictory(game);
      return;
    }

    const currentWave = game.wave;
    const hasPendingCurrentWave = game.spawnQueue.some(function (s) {
      return s.wave === currentWave;
    });
    const hasAliveCurrentWave = game.enemies.some(function (e) {
      return e.wave === currentWave;
    });

    if (!hasPendingCurrentWave && !hasAliveCurrentWave) {
      if (game.waveClearElapsed === null) {
        game.waveClearElapsed = 0;
      } else {
        game.waveClearElapsed += dt;
      }
    }

    const sinceWaveStart = game.time - game.waveStartTime;
    const maxTimeReached = sinceWaveStart >= CONFIG.wave.nextWaveMaxInterval - EPS;
    const clearDelayReached =
      game.waveClearElapsed !== null && game.waveClearElapsed >= CONFIG.wave.clearDelay - EPS;

    if (maxTimeReached || clearDelayReached) {
      startWave(game, game.wave + 1);
    }
  }

  function step(game, dt) {
    if (!Number.isFinite(dt) || dt <= 0 || game.phase !== 'playing') return;
    let remaining = dt;
    const maxStep = CONFIG.battle.maxSubStep;
    while (remaining > EPS && game.phase === 'playing') {
      const chunk = remaining > maxStep ? maxStep : remaining;
      stepSub(game, chunk);
      remaining -= chunk;
    }
  }

  return {
    CONFIG: CONFIG,
    createRng: createRng,
    validateLoadout: validateLoadout,
    getStageConfig: getStageConfig,
    getStageMultiplier: getStageMultiplier,
    getEndlessStageTheme: getEndlessStageTheme,
    getSkyPhaseForWave: getSkyPhaseForWave,
    getEndlessBossSpec: getEndlessBossSpec,
    normalizeTraining: normalizeTraining,
    computeTrainingEffects: computeTrainingEffects,
    createGame: createGame,
    step: step,
    spin: spin,
    toggleHold: toggleHold,
    unlockMachine: unlockMachine,
    acceptReward: acceptReward,
    doubleReward: doubleReward,
    isStorableCharm: isStorableCharm,
    canUseCharm: canUseCharm,
    useCharm: useCharm,
    canSpin: canSpin,
    canToggleHold: canToggleHold,
    canUnlockMachine: canUnlockMachine,
    isMachineInFever: isMachineInFever,
    getSpinCost: getSpinCost,
    getHoldCount: getHoldCount,
    getUpgradeMultiplier: getUpgradeMultiplier,
    getPendingRewardPreview: getPendingRewardPreview,
    getVisibleGrid: getVisibleGrid,
    evaluateGrid: evaluateGrid,
    detectReach: detectReach,
    detectFeverChance: detectFeverChance,
    getWaveComposition: getWaveComposition,
    queueGrid: queueGrid,
    drainEvents: drainEvents,
  };
});
