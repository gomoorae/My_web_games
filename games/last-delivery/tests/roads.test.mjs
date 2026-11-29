import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import {
  ITEMS,
  ENEMIES,
  KITS,
  BASE_KITS,
  CONTRACTS,
  LEDGER_REWARDS,
  ROADS,
  ROAD_STAGES,
  EVENT_STAGES,
  kitBase,
} from '../dist/data.mjs';
import * as E from '../dist/engine.mjs';
import { createProfile, profileExpectedPayout, profileSettleRun } from '../dist/profile.mjs';
import { campaign, multipleCampaign } from './balance.mjs';

const SIDE_ROADS = ['elite', 'ambush', 'ridge', 'market', 'spring'];

function findSeedForRoad(roadId, stage) {
  for (let seed = 1; seed <= 5000; seed++) {
    if (E.roadSideForStage(seed, stage) === roadId) return seed;
  }
  throw new Error(`No seed found for road ${roadId} at stage ${stage}`);
}

function makeForkRun(roadId, stage, { kit = 'sword', contracts = [], hp = null, gold = 50 } = {}) {
  const seed = findSeedForRoad(roadId, stage);
  const r = E.createRun(kit, seed, contracts);
  r.stage = stage;
  r.phase = 'fork';
  r.gold = gold;
  if (hp != null) r.hp = Math.min(hp, r.maxHp);
  assert.equal(E.validateRun(r), true, `fork fixture ${roadId}@${stage} seed=${seed}`);
  return r;
}

function winOneBattle(r) {
  r.phase = 'combat';
  r.battle = E.createBattle(r);
  r.battle.shield = 100000;
  for (const w of r.battle.weapons) w.effectiveBonuses.damage += 25;
  while (r.battle.status === 'fighting') E.tickBattle(r.battle);
  assert.equal(r.battle.status, 'won');
  assert.equal(E.settleBattle(r), true);
}

function uiHarness(storage = new Map(), seed = 1) {
  let now = 0,
    raf = null,
    timerId = 0;
  const listeners = {},
    timers = new Map(),
    nodes = new Map();
  class Element {
    constructor() {
      this._html = '';
      this.textContent = '';
      this.dataset = {};
      this.className = '';
      this.children = [];
      this.parent = null;
      this.listeners = {};
      this.style = { setProperty() {} };
      this.classes = new Set();
      this.classList = {
        add: (...cs) => cs.forEach((c) => this.classes.add(c)),
        remove: (...cs) => cs.forEach((c) => this.classes.delete(c)),
        toggle: (c, on) => {
          if (on) this.classes.add(c);
          else this.classes.delete(c);
        },
      };
    }
    get innerHTML() {
      return this._html;
    }
    set innerHTML(s) {
      this._html = s;
      this.children = [];
    }
    addEventListener(k, fn) {
      this.listeners[k] = fn;
    }
    querySelector() {
      return new Element();
    }
    querySelectorAll() {
      return [];
    }
    append(...ns) {
      for (const n of ns) {
        n.parent = this;
        this.children.push(n);
      }
    }
    appendChild(n) {
      this.append(n);
      return n;
    }
    remove() {}
    focus() {}
    setAttribute() {}
    scrollIntoView() {}
    animate() {
      return { finished: Promise.resolve(), cancel() {} };
    }
    getBoundingClientRect() {
      return { left: 100, top: 100, right: 700, bottom: 700, width: 600, height: 600 };
    }
  }
  const app = new Element(),
    toast = new Element();
  const doc = {
    hidden: false,
    activeElement: null,
    querySelector(s) {
      if (s === '#app') return app;
      if (s === '#toast') return toast;
      if (!nodes.has(s)) nodes.set(s, new Element());
      return nodes.get(s);
    },
    querySelectorAll() {
      return [];
    },
    getElementById(s) {
      return this.querySelector('#' + s);
    },
    createElement() {
      return new Element();
    },
    addEventListener(k, f) {
      listeners[k] = f;
    },
  };
  const setTimer = (fn, ms = 0) => {
    const id = ++timerId;
    timers.set(id, { fn, due: now + ms });
    return id;
  };
  storage.set('last-delivery.settings.v1', JSON.stringify({ sound: false }));
  const context = {
    Date: class extends Date {
      static now() {
        return seed;
      }
    },
    document: doc,
    window: { scrollY: 0, addEventListener() {}, matchMedia: () => ({ matches: false }), scrollTo() {} },
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
    performance: { now: () => now },
    requestAnimationFrame: (f) => {
      raf = f;
    },
    setTimeout: setTimer,
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => ++timerId,
    queueMicrotask: (f) => f(),
    console,
  };
  vm.runInNewContext(readFileSync(new URL('../dist/game.js', import.meta.url), 'utf8'), context);
  const state = () => JSON.parse(storage.get('last-delivery.run.v2') || 'null');
  const button = (dataset) => {
    const attributes = Object.entries(dataset).map(
      ([k, v]) => `data-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${v}"`,
    );
    const html = [...app.innerHTML.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].find((m) =>
      attributes.every((a) => m[1].includes(a)),
    );
    if (!html) return null;
    return {
      dataset,
      disabled: /\bdisabled\b/.test(html[1]),
      textContent: html[2],
      attrs: html[1],
      closest() {
        return this;
      },
    };
  };
  return {
    app,
    toast,
    storage,
    state,
    button,
    node: (s) => doc.querySelector(s),
    click(dataset) {
      const t = button(dataset);
      assert.ok(t, `missing UI button ${JSON.stringify(dataset)} at ${state()?.phase}`);
      assert.equal(t.disabled, false, `disabled UI button ${JSON.stringify(dataset)} at ${state()?.phase}`);
      app.listeners.click({ target: t });
    },
    advance(ms) {
      for (let t = 0; t < ms; t += 50) {
        now += 50;
        for (const [id, timer] of [...timers])
          if (timer.due <= now) {
            timers.delete(id);
            timer.fn();
          }
        raf(now);
      }
    },
    advanceUntil(predicate, ms = 130000) {
      for (let t = 0; t < ms && !predicate(); t += 50) this.advance(50);
      assert.ok(predicate(), 'controller did not reach expected phase');
    },
  };
}

test('fork appears only on stages 1-8 across a full run, is seed-deterministic, and never repeats consecutively', () => {
  assert.deepEqual(ROAD_STAGES, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(Object.keys(ROADS), ['main', ...SIDE_ROADS]);
  assert.equal(ROADS.main.risky, false);
  assert.equal(ROADS.elite.risky, true);
  assert.equal(ROADS.ambush.risky, false);
  assert.equal(ROADS.ridge.risky, true);
  assert.equal(ROADS.market.risky, true);
  assert.equal(ROADS.spring.risky, false);

  const seen = new Set();
  for (let seed = 1; seed <= 300; seed++) {
    const planA = E.roadSchedule(seed),
      planB = E.roadSchedule(seed);
    assert.deepEqual(planA, planB);
    assert.equal(E.roadSideForStage(seed, 0), null);
    assert.equal(E.roadSideForStage(seed, 9), null);
    for (let i = 0; i < ROAD_STAGES.length; i++) {
      const st = ROAD_STAGES[i],
        id = planA[st];
      assert.ok(SIDE_ROADS.includes(id), `unexpected road ${id}`);
      seen.add(id);
      if (i > 0) assert.notEqual(id, planA[ROAD_STAGES[i - 1]], `consecutive duplicate at seed ${seed} stage ${st}`);
    }
  }
  assert.equal(seen.size, SIDE_ROADS.length);

  // Full 10-stage progression hits fork after event, shop, rest, and story (stages 1..8), never at stage 0 or 9
  const r = E.createRun('sword', 42);
  while (r.phase === 'story') E.advanceStory(r);
  assert.equal(r.stage, 0);
  assert.equal(r.phase, 'prepare', 'stage 0 must skip fork');
  assert.deepEqual(E.roadChoices(r), []);

  const forkStages = [];
  for (let stage = 0; stage < 10; stage++) {
    assert.equal(r.stage, stage);
    assert.equal(r.phase, 'prepare');
    winOneBattle(r);
    if (stage === 9) {
      assert.equal(r.phase, 'story');
      assert.equal(r.scene, 'ending');
      while (r.phase === 'story') E.advanceStory(r);
      break;
    }
    assert.equal(r.phase, 'reward');
    assert.equal(E.selectReward(r, E.rewardChoices(r)[0]), true);
    let sawFork = false;
    while (r.phase !== 'prepare') {
      if (r.phase === 'story') E.advanceStory(r);
      else if (r.phase === 'shop') {
        assert.equal(E.leaveShop(r), true);
        assert.equal(r.phase, 'fork', `stage ${r.stage} shop must lead to fork`);
      } else if (r.phase === 'rest') {
        assert.equal(E.rest(r, 'heal'), true);
        if (r.stage === 9) assert.equal(r.phase, 'story');
        else assert.equal(r.phase, 'fork', `stage ${r.stage} rest must lead to fork`);
      } else if (r.phase === 'event') {
        assert.equal(E.chooseEvent(r, 'pass'), true);
        assert.equal(E.leaveEvent(r), true);
        assert.equal(r.phase, 'fork', `stage ${r.stage} event must lead to fork`);
      } else if (r.phase === 'fork') {
        sawFork = true;
        forkStages.push(r.stage);
        const offered = E.roadChoices(r);
        assert.equal(offered.length, 2);
        assert.equal(offered[0], 'main');
        assert.equal(offered[1], E.roadSideForStage(r.seed, r.stage));
        const unoffered = SIDE_ROADS.find((id) => !offered.includes(id));
        assert.equal(E.chooseRoad(r, unoffered), false, 'unoffered road must be rejected');
        assert.equal(E.chooseRoad(r, 'unknown'), false, 'unknown road must be rejected');
        assert.equal(E.chooseRoad(r, 'main'), true);
        assert.equal(r.roads[r.stage], 'main');
        assert.equal(r.phase, 'prepare');
        assert.equal(E.chooseRoad(r, offered[1]), false, 'cannot change road after choosing');
      } else {
        assert.fail(`unexpected phase ${r.phase}`);
      }
    }
    if (r.stage === 9) assert.equal(sawFork, false, 'stage 9 must skip fork');
    else assert.equal(sawFork, true, `stage ${r.stage} must visit fork`);
    assert.equal(E.validateRun(r), true);
  }
  assert.deepEqual(forkStages, ROAD_STAGES);
  assert.equal(r.phase, 'complete');
  assert.equal(E.validateRun(r), true);

  // Story ending directly on stage 1..8 (without shop/rest) also routes through enterPrepare -> fork
  const storyRun = E.createRun('sword', 12);
  storyRun.stage = 4;
  storyRun.phase = 'story';
  storyRun.scene = 'opening';
  storyRun.sceneIndex = 9;
  assert.equal(E.advanceStory(storyRun), true);
  assert.equal(storyRun.phase, 'fork');
});

test('main-only runs match pre-road runs identically in rewards, shops, enemy loadouts, HP, and battle simulation', () => {
  for (const kit of BASE_KITS) {
    for (const seed of [1, 7, 19]) {
      for (let stage = 0; stage < ENEMIES.length; stage++) {
        const withRoads = E.createRun(kit, seed);
        withRoads.stage = stage;
        withRoads.phase = 'prepare';
        if (ROAD_STAGES.includes(stage)) withRoads.roads[stage] = 'main';

        const withoutRoads = structuredClone(withRoads);
        delete withoutRoads.roads;

        assert.deepEqual(E.rewardChoices(withRoads), E.rewardChoices(withoutRoads), `${kit}:${seed}:${stage} rewards`);
        assert.deepEqual(E.shopChoices(withRoads), E.shopChoices(withoutRoads), `${kit}:${seed}:${stage} shop`);
        assert.deepEqual(E.enemyLoadout(withRoads), E.enemyLoadout(withoutRoads), `${kit}:${seed}:${stage} enemy`);
        assert.equal(
          E.enemyContractHp(stage, withRoads.contracts, E.roadForStage(withRoads, stage)),
          E.enemyContractHp(stage, withoutRoads.contracts),
        );
        assert.equal(E.battleGoldReward(withRoads), E.battleGoldReward(withoutRoads));

        const simA = E.simulate(withRoads),
          simB = E.simulate(withoutRoads);
        assert.deepEqual(simA.result, simB.result, `${kit}:${seed}:${stage} simulate result`);
        assert.deepEqual(simA.events, simB.events, `${kit}:${seed}:${stage} simulate events`);
        assert.equal(simA.rng, simB.rng, `${kit}:${seed}:${stage} simulate rng`);
      }
    }
  }

  // Balance policies complete cleanly with main roads across all kits
  for (const kit of Object.keys(KITS)) {
    const a = campaign(kit, 1);
    const b = multipleCampaign(kit, 1);
    assert.ok(['complete', 'defeat'].includes(a.result));
    assert.ok(['complete', 'defeat'].includes(b.result));
  }
});

test('elite road raises enemy HP (+15%, stacks with rough), upgrades all enemy weapons (+1, max 3), boosts gold (+50%, after empty), and guarantees higher-tier reward', () => {
  // HP & gold stacking across all road stages
  for (const stage of ROAD_STAGES) {
    const baseRun = makeForkRun('elite', stage);
    const roughEmptyRun = makeForkRun('elite', stage, { contracts: ['rough', 'empty'] });
    const mainBag = E.enemyLoadout(baseRun);
    assert.equal(E.chooseRoad(baseRun, 'elite'), true);
    assert.equal(E.chooseRoad(roughEmptyRun, 'elite'), true);

    const eliteBag = E.enemyLoadout(baseRun);
    const roughEliteBag = E.enemyLoadout(roughEmptyRun);
    assert.equal(eliteBag.maxHp, Math.round(mainBag.maxHp * ROADS.elite.enemyHpMultiplier));
    assert.equal(
      roughEliteBag.maxHp,
      Math.round(mainBag.maxHp * CONTRACTS.rough.enemyHpMultiplier * ROADS.elite.enemyHpMultiplier),
    );
    const battle = E.createBattle(roughEmptyRun);
    assert.equal(battle.enemyMaxHp, roughEliteBag.maxHp);

    // Weapon levels: all enemy weapons +1 (max 3)
    const mainWeapons = mainBag.items.filter((i) => ITEMS[i.type].kind === 'weapon');
    const eliteWeapons = eliteBag.items.filter((i) => ITEMS[i.type].kind === 'weapon');
    assert.equal(eliteWeapons.length, mainWeapons.length);
    for (let i = 0; i < mainWeapons.length; i++) {
      assert.equal(eliteWeapons[i].level, Math.min(3, mainWeapons[i].level + 1));
    }

    // Gold: +50% rounded; with empty contract -> contract first, road second
    const baseGold = ENEMIES[stage].gold;
    assert.equal(E.battleGoldReward(baseRun), Math.round(baseGold * ROADS.elite.goldMultiplier));
    const afterEmpty = Math.max(CONTRACTS.empty.minBattleGold, Math.floor(baseGold * CONTRACTS.empty.battleGoldMultiplier));
    assert.equal(E.battleGoldReward(roughEmptyRun), Math.round(afterEmpty * ROADS.elite.goldMultiplier));
  }

  // Dual-weapon enemy gets BOTH weapons upgraded on elite
  let dualSeed = null;
  for (let seed = 1; seed <= 500; seed++) {
    if (E.roadSideForStage(seed, 8) !== 'elite') continue;
    const bag = E.enemyLoadout({ seed, stage: 8 });
    if (bag.items.filter((i) => ITEMS[i.type].kind === 'weapon').length >= 2) {
      dualSeed = seed;
      break;
    }
  }
  assert.ok(dualSeed, 'expected a dual-weapon enemy loadout on stage 8 with elite');
  const dualMain = E.createRun('sword', dualSeed);
  dualMain.stage = 8;
  const dualElite = structuredClone(dualMain);
  dualElite.phase = 'fork';
  assert.equal(E.chooseRoad(dualElite, 'elite'), true);
  const wMain = E.enemyLoadout(dualMain).items.filter((i) => ITEMS[i.type].kind === 'weapon');
  const wElite = E.enemyLoadout(dualElite).items.filter((i) => ITEMS[i.type].kind === 'weapon');
  assert.ok(wMain.length >= 2);
  assert.deepEqual(
    wElite.map((w) => w.level),
    wMain.map((w) => Math.min(3, w.level + 1)),
  );
  // Stage 8 primary weapon starts at +1 and becomes +2
  assert.equal(wMain[0].level, 1);
  assert.equal(wElite[0].level, 2);

  // Guaranteed higher-tier reward replaces 3rd (surprise) slot while preserving slots 0, 1, and medicine
  for (const kit of [...BASE_KITS, 'sword2']) {
    for (const [stage, expectedTier] of [
      [1, 2],
      [2, 3],
      [4, 3],
      [5, 3],
      [8, 3],
    ]) {
      const r = makeForkRun('elite', stage, { kit });
      const mainRewards = E.rewardChoices(r);
      assert.equal(E.chooseRoad(r, 'elite'), true);
      const eliteRewards = E.rewardChoices(r);
      assert.equal(eliteRewards.length, 4);
      assert.equal(new Set(eliteRewards).size, 4);
      assert.equal(eliteRewards[0], mainRewards[0]);
      assert.equal(eliteRewards[1], mainRewards[1]);
      assert.equal(eliteRewards[3], 'medicine');
      const guaranteed = ITEMS[eliteRewards[2]];
      assert.equal(guaranteed.rarity, expectedTier, `${kit}@${stage} guaranteed tier`);
      assert.ok(['weapon', 'art', 'support', 'inner'].includes(guaranteed.kind));
      assert.ok([kitBase(kit), 'any'].includes(guaranteed.tag), `${kit}@${stage} tag ${guaranteed.tag}`);
      assert.equal(Boolean(guaranteed.enemyOnly || guaranteed.eventOnly), false);
      assert.equal(
        r.items.some((i) => i.type === guaranteed.id),
        false,
        `${kit}@${stage} should prefer unowned guaranteed item`,
      );
    }
  }

  // Fallback to owned when all eligible higher-tier items are already owned
  const allOwned = makeForkRun('elite', 2, { kit: 'sword' });
  assert.equal(E.chooseRoad(allOwned, 'elite'), true);
  for (const d of Object.values(ITEMS).filter(
    (x) => !x.enemyOnly && !x.eventOnly && ['weapon', 'art', 'support', 'inner'].includes(x.kind) && x.rarity === 3 && ['sword', 'any'].includes(x.tag),
  ))
    E.addItem(allOwned, d.id);
  const fallbackRewards = E.rewardChoices(allOwned);
  assert.equal(fallbackRewards.length, 4);
  assert.equal(ITEMS[fallbackRewards[2]].rarity, 3);
  assert.ok(['sword', 'any'].includes(ITEMS[fallbackRewards[2]].tag));
});

test('ambush delays enemy first action by exactly 2s, logs ambush at start, and shrinks rewards to 2 without medicine', () => {
  const stage = 2;
  const rAmbush = makeForkRun('ambush', stage, { kit: 'sword' });
  const rMain = structuredClone(rAmbush);
  assert.equal(E.chooseRoad(rMain, 'main'), true);
  assert.equal(E.chooseRoad(rAmbush, 'ambush'), true);

  // Neutralize player damage & grant huge shield so enemy gets to perform first attack cleanly in both
  for (const r of [rMain, rAmbush]) {
    r.items = r.items.filter((i) => ITEMS[i.type].kind === 'weapon');
  }
  const bMain = E.createBattle(rMain);
  const bAmbush = E.createBattle(rAmbush);
  assert.equal(bAmbush.rival.frozenUntil, 2);
  assert.equal(bAmbush.stunnedUntil, 2);
  assert.ok(
    bAmbush.events.some((e) => e.t === 0 && e.text === '야습: 적의 행동이 2초 늦는다'),
    'ambush start log missing',
  );
  assert.equal(
    bMain.events.some((e) => e.text.includes('야습')),
    false,
  );

  for (const b of [bMain, bAmbush]) {
    b.shield = 10000;
    b.rival.shield = 10000;
    for (let n = 0; n < 120; n++) E.tickBattle(b, 0.05);
  }
  const firstMainAttack = bMain.events.find((e) => e.actor === 'enemy' && e.effect === 'attack');
  const firstAmbushAttack = bAmbush.events.find((e) => e.actor === 'enemy' && e.effect === 'attack');
  assert.ok(firstMainAttack && firstAmbushAttack);
  assert.ok(
    Math.abs(firstAmbushAttack.t - firstMainAttack.t - 2) < 0.06,
    `expected +2s delay, got main=${firstMainAttack.t} ambush=${firstAmbushAttack.t}`,
  );

  // Also check rewards: 2 items, no medicine
  const rewards = E.rewardChoices(rAmbush);
  assert.equal(rewards.length, 2);
  assert.equal(new Set(rewards).size, 2);
  assert.equal(rewards.includes('medicine'), false);
});

test('ridge loses 12% maxHp immediately (min 1 HP) and grants +10 maxHp/+10 hp only on victory', () => {
  // Normal HP loss + victory bonus
  const r = makeForkRun('ridge', 3, { hp: 140 });
  const expectedLoss = Math.round(140 * ROADS.ridge.hpLossRatio);
  assert.equal(E.chooseRoad(r, 'ridge'), true);
  assert.equal(r.phase, 'prepare');
  assert.equal(r.hp, 140 - expectedLoss);
  assert.equal(E.validateRun(r), true);

  // Victory increases maxHp +10 and hp +20 + 10 (capped at maxHp)
  r.hp = 80;
  winOneBattle(r);
  assert.equal(r.phase, 'reward');
  assert.equal(r.maxHp, 150);
  assert.equal(r.hp, 110);
  assert.equal(E.validateRun(r), true);

  // Low HP never drops below 1
  for (const startHp of [5, 1]) {
    const low = makeForkRun('ridge', 1, { hp: startHp });
    assert.equal(E.chooseRoad(low, 'ridge'), true);
    assert.equal(low.hp, 1);
    assert.equal(E.validateRun(low), true);
  }

  // Defeat on ridge does NOT grant maxHp bonus
  const lose = makeForkRun('ridge', 3, { hp: 10 });
  assert.equal(E.chooseRoad(lose, 'ridge'), true);
  assert.equal(lose.hp, 1);
  for (const i of lose.items.filter((x) => ITEMS[x.type].kind !== 'weapon')) E.moveItem(lose, i.uid, null, null);
  lose.battle = E.simulate(lose);
  assert.equal(lose.battle.status, 'lost');
  assert.equal(E.settleBattle(lose), true);
  assert.equal(lose.phase, 'defeat');
  assert.equal(lose.maxHp, 140);
  assert.equal(E.validateRun(lose), true);
});

test('market raises enemy HP +10% (stacks with rough) and victory gold +60% (after empty)', () => {
  for (const stage of [1, 4, 7]) {
    const r = makeForkRun('market', stage);
    const rCombo = makeForkRun('market', stage, { contracts: ['rough', 'empty'] });
    const mainBag = E.enemyLoadout(r);
    assert.equal(E.chooseRoad(r, 'market'), true);
    assert.equal(E.chooseRoad(rCombo, 'market'), true);

    assert.equal(E.enemyLoadout(r).maxHp, Math.round(mainBag.maxHp * ROADS.market.enemyHpMultiplier));
    assert.equal(
      E.enemyLoadout(rCombo).maxHp,
      Math.round(mainBag.maxHp * CONTRACTS.rough.enemyHpMultiplier * ROADS.market.enemyHpMultiplier),
    );
    const baseGold = ENEMIES[stage].gold;
    assert.equal(E.battleGoldReward(r), Math.round(baseGold * ROADS.market.goldMultiplier));
    const afterEmpty = Math.max(CONTRACTS.empty.minBattleGold, Math.floor(baseGold * CONTRACTS.empty.battleGoldMultiplier));
    assert.equal(E.battleGoldReward(rCombo), Math.round(afterEmpty * ROADS.market.goldMultiplier));

    // Actual gold paid on victory matches battleGoldReward
    const goldBefore = rCombo.gold;
    winOneBattle(rCombo);
    assert.equal(rCombo.gold, goldBefore + Math.round(afterEmpty * ROADS.market.goldMultiplier));
  }
});

test('spring heals 25% maxHp immediately and yields 0 battle gold even with empty contract', () => {
  const r = makeForkRun('spring', 2, { hp: 70, gold: 40 });
  const expectedHeal = Math.ceil(r.maxHp * ROADS.spring.healRatio);
  assert.equal(E.chooseRoad(r, 'spring'), true);
  assert.equal(r.hp, 70 + expectedHeal);
  assert.equal(E.battleGoldReward(r), 0);
  assert.equal(E.validateRun(r), true);
  winOneBattle(r);
  assert.equal(r.gold, 40, 'spring battle victory must award 0 gold');

  // With empty contract: still 0 gold (not minBattleGold=1)
  const rEmpty = makeForkRun('spring', 2, { contracts: ['empty'], hp: 130, gold: 10 });
  assert.equal(E.chooseRoad(rEmpty, 'spring'), true);
  assert.equal(rEmpty.hp, rEmpty.maxHp, 'spring heal caps at maxHp');
  assert.equal(E.battleGoldReward(rEmpty), 0);
  winOneBattle(rEmpty);
  assert.equal(rEmpty.gold, 10);
});

test('ledger settlement pays +5 funds per risky road on clear only, ignoring non-risky roads and defeats', () => {
  assert.equal(LEDGER_REWARDS.roadBonus, 5);
  let profile = createProfile();

  // Build a valid completed run with a mix of risky and non-risky roads
  const run = E.createRun('sword', 101);
  run.stage = 9;
  run.cleared = true;
  run.phase = 'complete';
  run.deliveryReceipt = {
    version: 1,
    status: 'settled',
    advance: 30,
    balance: 170,
    total: 200,
    receiver: '청하성 구휼소',
    payer: '청하상회',
  };
  run.battles = Array.from({ length: 10 }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 }));
  const plan = E.roadSchedule(run.seed);
  run.roads = {};
  let expectedRisky = 0;
  for (const st of ROAD_STAGES) {
    run.roads[st] = plan[st];
    if (ROADS[plan[st]].risky) expectedRisky++;
  }
  assert.ok(expectedRisky > 0 && expectedRisky < ROAD_STAGES.length, 'seed 101 should have both risky and non-risky roads');
  assert.equal(E.validateRun(run), true);

  const settled = profileSettleRun(profile, run);
  assert.equal(settled.settled, true);
  assert.equal(settled.riskyRoadCount, expectedRisky);
  assert.equal(settled.roadBonus, expectedRisky * LEDGER_REWARDS.roadBonus);
  assert.equal(
    settled.payout,
    LEDGER_REWARDS.clearBalance + LEDGER_REWARDS.kitFirstClearBonus + expectedRisky * LEDGER_REWARDS.roadBonus,
  );
  profile = settled.profile;

  // Run with only non-risky roads (main, ambush, spring) earns 0 road bonus
  const safeSeed = findSeedForRoad('ambush', 1);
  const safeRun = E.createRun('saber', safeSeed);
  safeRun.stage = 9;
  safeRun.cleared = true;
  safeRun.phase = 'complete';
  safeRun.deliveryReceipt = run.deliveryReceipt;
  safeRun.battles = run.battles;
  safeRun.roads = { 1: 'ambush', 2: 'main' };
  for (const st of ROAD_STAGES) {
    if (st > 2 && !ROADS[E.roadSideForStage(safeSeed, st)].risky) safeRun.roads[st] = E.roadSideForStage(safeSeed, st);
  }
  assert.equal(E.validateRun(safeRun), true);
  const safeInfo = profileExpectedPayout(safeRun, profile);
  assert.equal(safeInfo.riskyRoadCount, 0);
  assert.equal(safeInfo.roadBonus, 0);

  // Defeat run with risky roads earns 0 road bonus (defeat payout unchanged)
  const defeatRun = makeForkRun('elite', 1);
  assert.equal(E.chooseRoad(defeatRun, 'elite'), true);
  defeatRun.stage = 3;
  defeatRun.phase = 'defeat';
  defeatRun.battles = [
    { stage: 0, status: 'won', casts: 1, time: 10 },
    { stage: 1, status: 'won', casts: 1, time: 10 },
    { stage: 2, status: 'won', casts: 1, time: 10 },
    { stage: 3, status: 'lost', casts: 1, time: 12 },
  ];
  const defeatSettled = profileSettleRun(profile, defeatRun);
  assert.equal(defeatSettled.riskyRoadCount, 0);
  assert.equal(defeatSettled.roadBonus, 0);
  assert.equal(defeatSettled.payout, 3 * LEDGER_REWARDS.defeatPerBattle);
});

test('legacy saves without roads pass in prepare and combat, while tampered roads and combat stats are rejected', () => {
  // Legacy prepare save on stage 4 without roads field
  const legacyPrep = E.createRun('spear', 33);
  legacyPrep.stage = 4;
  legacyPrep.phase = 'prepare';
  delete legacyPrep.roads;
  const migPrep = E.migrateRun(structuredClone(legacyPrep));
  assert.ok(migPrep);
  assert.equal(migPrep.phase, 'prepare', 'legacy prepare save must not re-open fork');
  assert.equal(E.validateRun(migPrep), true);
  assert.equal(E.roadForStage(migPrep, 4), 'main');

  // Legacy combat save on stage 5 without roads field
  const legacyCombat = E.createRun('dart', 44);
  legacyCombat.stage = 5;
  legacyCombat.phase = 'combat';
  delete legacyCombat.roads;
  legacyCombat.battle = E.createBattle(legacyCombat);
  for (let n = 0; n < 20; n++) E.tickBattle(legacyCombat.battle);
  const migCombat = E.migrateRun(structuredClone(legacyCombat));
  assert.ok(migCombat);
  assert.equal(migCombat.phase, 'combat');
  assert.equal(E.validateRun(migCombat), true);

  // Tampered roads rejected
  const base = E.createRun('sword', 55);
  base.stage = 3;
  base.phase = 'prepare';
  const offeredStage3 = E.roadSideForStage(55, 3);
  const unofferedStage3 = SIDE_ROADS.find((id) => id !== offeredStage3);
  for (const mutate of [
    (r) => (r.roads = { 3: unofferedStage3 }),
    (r) => (r.roads = { 3: 'bogus' }),
    (r) => (r.roads = { 0: 'main' }),
    (r) => (r.roads = { 9: 'main' }),
    (r) => (r.roads = { 4: 'main' }), // future stage
    (r) => (r.roads = null),
    (r) => (r.roads = ['main']),
    (r) => {
      r.stage = 0;
      r.phase = 'fork';
    },
    (r) => {
      r.stage = 9;
      r.phase = 'fork';
    },
    (r) => {
      r.phase = 'fork';
      r.roads = { 3: 'main' }; // already chosen but still in fork
    },
  ]) {
    const bad = structuredClone(base);
    mutate(bad);
    assert.equal(E.validateRun(bad), false);
    assert.equal(E.migrateRun(bad), null);
  }

  // In-combat save on elite validates enemy HP AND enemy weapon levels
  const eliteCombat = makeForkRun('elite', 2);
  assert.equal(E.chooseRoad(eliteCombat, 'elite'), true);
  eliteCombat.phase = 'combat';
  eliteCombat.battle = E.createBattle(eliteCombat);
  assert.equal(E.validateRun(eliteCombat), true);

  // Tampering enemy HP back to base HP fails
  const badHp = structuredClone(eliteCombat);
  const baseHp = E.enemyContractHp(2, []);
  badHp.battle.enemyMaxHp = baseHp;
  badHp.battle.enemyHp = baseHp;
  badHp.battle.rival.maxHp = baseHp;
  badHp.battle.rival.hp = baseHp;
  badHp.battle.enemyLoadout.maxHp = baseHp;
  assert.equal(E.validateRun(badHp), false);

  // Tampering enemy weapon level back to 0 fails
  const badLevel = structuredClone(eliteCombat);
  const wBag = badLevel.battle.enemyLoadout.items.find((i) => ITEMS[i.type].kind === 'weapon');
  wBag.level = 0;
  badLevel.battle.rival.weapon.level = 0;
  badLevel.battle.rival.weapons[0].level = 0;
  assert.equal(E.validateRun(badLevel), false);
});

test('UI shows fork screen with enemy info and two road cards, displays chosen side road in prepare/combat, logs ambush, and shows ledger road bonus', () => {
  const seed = findSeedForRoad('elite', 1);
  const h = uiHarness(new Map(), seed);
  h.click({ action: 'new' });
  h.click({ kit: 'sword' });
  h.click({ action: 'skip-story' });
  assert.equal(h.state().phase, 'prepare');
  // Stage 0 has no chosen side road badge
  assert.doesNotMatch(h.app.innerHTML, /class="[^"]*active-road/);

  h.click({ action: 'fight' });
  h.advanceUntil(() => h.state().phase === 'reward');
  h.click({ reward: E.rewardChoices(h.state())[0] });
  assert.equal(h.state().phase, 'event');
  h.click({ eventChoice: 'pass' });
  h.click({ action: 'leave-event' });

  // Now on fork screen for stage 1
  assert.equal(h.state().phase, 'fork');
  assert.equal(h.state().stage, 1);
  assert.match(h.app.innerHTML, /갈림길/);
  assert.match(h.app.innerHTML, new RegExp(ENEMIES[1].name));
  assert.match(h.app.innerHTML, new RegExp(ENEMIES[1].hint.slice(0, 12)));
  assert.match(h.app.innerHTML, /기혈/);
  assert.match(h.app.innerHTML, /은전/);
  assert.match(h.app.innerHTML, /큰길/);
  assert.match(h.app.innerHTML, /험한 샛길/);
  assert.match(h.app.innerHTML, /\+15%/);
  assert.match(h.app.innerHTML, /\+50%/);
  assert.ok(h.button({ action: 'choose-road', road: 'main' }));
  assert.ok(h.button({ action: 'choose-road', road: 'elite' }));

  // Pick elite -> prepare shows chosen road badge; combat also shows it
  h.click({ action: 'choose-road', road: 'elite' });
  assert.equal(h.state().phase, 'prepare');
  assert.equal(h.state().roads[1], 'elite');
  assert.match(h.app.innerHTML, /active-road/);
  assert.match(h.app.innerHTML, /험한 샛길/);
  h.click({ action: 'fight' });
  assert.equal(h.state().phase, 'combat');
  assert.match(h.app.innerHTML, /active-road/);
  assert.match(h.app.innerHTML, /험한 샛길/);

  // Picking main hides road badge on prepare
  const mainFork = makeForkRun('elite', 1);
  const hMain = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(mainFork)]]), mainFork.seed);
  hMain.click({ action: 'continue' });
  assert.equal(hMain.state().phase, 'fork');
  hMain.click({ action: 'choose-road', road: 'main' });
  assert.equal(hMain.state().phase, 'prepare');
  assert.doesNotMatch(hMain.app.innerHTML, /active-road/);

  // Ambush logs "야습: 적의 행동이 2초 늦는다" in #battle-log on combat start
  const ambushFork = makeForkRun('ambush', 2);
  const hAmbush = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(ambushFork)]]), ambushFork.seed);
  hAmbush.click({ action: 'continue' });
  hAmbush.click({ action: 'choose-road', road: 'ambush' });
  assert.match(hAmbush.app.innerHTML, /야습의 지름길/);
  hAmbush.click({ action: 'fight' });
  assert.match(hAmbush.node('#battle-log').innerHTML, /야습: 적의 행동이 2초 늦는다/);

  // Complete screen ledger settlement line shows "샛길 n곳 +N"
  const clearRun = E.createRun('sword', 101);
  clearRun.stage = 9;
  clearRun.cleared = true;
  clearRun.phase = 'story';
  clearRun.scene = 'ending';
  clearRun.battles = Array.from({ length: 10 }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 }));
  const plan101 = E.roadSchedule(101);
  clearRun.roads = {};
  let riskyCount = 0;
  for (const st of ROAD_STAGES) {
    if (ROADS[plan101[st]].risky) {
      clearRun.roads[st] = plan101[st];
      riskyCount++;
    } else clearRun.roads[st] = 'main';
  }
  const hClear = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(clearRun)]]), 101);
  hClear.click({ action: 'continue' });
  hClear.click({ action: 'skip-story' });
  assert.equal(hClear.state().phase, 'complete');
  assert.match(hClear.app.innerHTML, new RegExp(`샛길 ${riskyCount}곳 \\+${riskyCount * LEDGER_REWARDS.roadBonus}`));
  // Reloading the completed run preserves the road bonus display without double-settling
  const hClearReload = uiHarness(hClear.storage, 102);
  hClearReload.click({ action: 'continue' });
  assert.match(
    hClearReload.app.innerHTML,
    new RegExp(`샛길 ${riskyCount}곳 \\+${riskyCount * LEDGER_REWARDS.roadBonus}`),
  );

  // Mobile CSS stacks road cards in 1 column so 360px portrait never overflows
  const mobileCss = readFileSync(new URL('../dist/mobile.css', import.meta.url), 'utf8');
  assert.match(mobileCss, /\.road-options\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});
