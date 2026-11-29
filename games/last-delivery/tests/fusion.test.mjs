import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { ITEMS, FUSIONS, KITS, BASE_KITS, LEDGER_REWARDS, EVENTS, ROADS, kitBase } from '../dist/data.mjs';
import * as E from '../dist/engine.mjs';
import {
  PROFILE_STORAGE_KEY,
  createProfile,
  sanitizeProfile,
  profileRecordFusion,
  profileSettleRun,
  profilePurchaseUnlock,
  profileStartRun,
} from '../dist/profile.mjs';
import { campaign, multipleCampaign } from './balance.mjs';

const EXPECTED_SPEC = [
  {
    result: 'meteorblade',
    name: '유성쾌검',
    weapon: 'sword',
    support: 'silkwrap',
    icon: 64,
    price: 42,
    rarity: 2,
    damage: 9,
    interval: 1.6,
    fx: 'sword',
  },
  {
    result: 'demonsaber',
    name: '참마도',
    weapon: 'saber',
    support: 'stone',
    icon: 65,
    price: 42,
    rarity: 2,
    damage: 23,
    interval: 3.0,
    pierce: 2,
    fx: 'saber',
  },
  {
    result: 'armybreaker',
    name: '파군창',
    weapon: 'spear',
    support: 'tassel',
    icon: 66,
    price: 43,
    rarity: 2,
    damage: 17,
    interval: 2.7,
    pierce: 5,
    fx: 'spear',
  },
  {
    result: 'venomdarts',
    name: '천독비도',
    weapon: 'darts',
    support: 'poison',
    icon: 67,
    price: 42,
    rarity: 2,
    damage: 3,
    hits: 4,
    interval: 2.6,
    poison: 1,
    fx: 'dart',
  },
  {
    result: 'springfist',
    name: '회춘권갑',
    weapon: 'gauntlet',
    support: 'herbcase',
    icon: 68,
    price: 48,
    rarity: 2,
    damage: 10,
    interval: 1.7,
    lifesteal: 0.12,
    fx: 'palm',
  },
  {
    result: 'moonflash',
    name: '월광쾌검',
    weapon: 'moonblade',
    support: 'tigerseal',
    icon: 69,
    price: 72,
    rarity: 3,
    damage: 9,
    interval: 1.6,
    crit: 0.35,
    fx: 'moon-thrust',
  },
  {
    result: 'bloodfiend',
    name: '혈마도',
    weapon: 'bloodsaber',
    support: 'redthread',
    icon: 70,
    price: 70,
    rarity: 3,
    damage: 16,
    interval: 2.7,
    bleed: 4,
    lifesteal: 0.08,
    fx: 'blood-river',
  },
  {
    result: 'risingdragon',
    name: '승룡창',
    weapon: 'dragonlance',
    support: 'stone',
    icon: 71,
    price: 64,
    rarity: 3,
    damage: 25,
    interval: 2.9,
    pierce: 6,
    fx: 'armor-break',
  },
  {
    result: 'firerain',
    name: '화우침갑',
    weapon: 'needles',
    support: 'oilflask',
    icon: 72,
    price: 72,
    rarity: 3,
    damage: 2,
    hits: 5,
    interval: 2.8,
    poison: 1,
    burn: 1,
    fx: 'venom-rain',
  },
  {
    result: 'jadehand',
    name: '벽옥신수',
    weapon: 'jadeglove',
    support: 'dragonteeth',
    icon: 73,
    price: 74,
    rarity: 3,
    damage: 11,
    interval: 1.7,
    lifesteal: 0.2,
    fx: 'serene-palm',
  },
];

function emptyPrepareRun(kit = 'sword', seed = 101) {
  const run = E.createRun(kit, seed);
  run.items = [];
  run.phase = 'prepare';
  run.stage = 0;
  run.cols = 6;
  run.rows = 6;
  return run;
}

function placeAdjacent(run, item, anchor) {
  for (const rot of E.orientations(item)) {
    for (let y = 0; y < run.rows; y++) {
      for (let x = 0; x < run.cols; x++) {
        if (E.canPlace(run, item.uid, x, y, rot) && E.adjacent({ ...item, x, y, rot }, anchor)) {
          return E.moveItem(run, item.uid, x, y, rot);
        }
      }
    }
  }
  return false;
}

function winCurrentBattle(run) {
  run.battle = E.createBattle(run);
  run.battle.shield = 100000;
  for (const w of run.battle.weapons) w.effectiveBonuses.damage += 30;
  while (run.battle.status === 'fighting') E.tickBattle(run.battle);
  assert.equal(run.battle.status, 'won');
  assert.equal(E.settleBattle(run), true);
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
  const localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, String(v)),
  };
  const context = {
    Date: class extends Date {
      static now() {
        return seed;
      }
    },
    document: doc,
    window: { scrollY: 0, addEventListener() {}, matchMedia: () => ({ matches: false }), scrollTo() {} },
    localStorage,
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
  const source = readFileSync(new URL('../dist/game.js', import.meta.url), 'utf8').replace(
    /\}\)\(\);\s*$/,
    'globalThis.__testApi={getProfile:()=>profile,getRun:()=>run};})();',
  );
  vm.runInNewContext(source, context);
  const state = () => JSON.parse(storage.get('last-delivery.run.v2') || 'null');
  const savedProfile = () => JSON.parse(storage.get(PROFILE_STORAGE_KEY) || 'null');
  const parseDataset = (attrText) => {
    const out = {};
    for (const m of attrText.matchAll(/\bdata-([a-z0-9-]+)="([^"]*)"/g)) {
      const camel = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      out[camel] = m[2];
    }
    return out;
  };
  const button = (dataset) => {
    const attributes = Object.entries(dataset).map(
      ([k, v]) => `data-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${v}"`,
    );
    const html = [...app.innerHTML.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].find((m) =>
      attributes.every((a) => m[1].includes(a)),
    );
    if (!html) return null;
    return {
      dataset: { ...parseDataset(html[1]), ...dataset },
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
    savedProfile,
    button,
    api: context.__testApi,
    click(dataset) {
      const t = button(dataset);
      assert.ok(t, `missing UI button ${JSON.stringify(dataset)}`);
      assert.equal(t.disabled, false, `disabled UI button ${JSON.stringify(dataset)}`);
      app.listeners.click({ target: t });
    },
  };
}

test('all 10 fusion recipes match specification, preserve footprint/position/rotation/max-level, and remove support', () => {
  assert.equal(FUSIONS.length, 10);
  for (const [idx, spec] of EXPECTED_SPEC.entries()) {
    const recipe = FUSIONS[idx];
    assert.deepEqual(recipe, { result: spec.result, weapon: spec.weapon, support: spec.support });

    const resDef = ITEMS[spec.result];
    const baseDef = ITEMS[spec.weapon];
    const supDef = ITEMS[spec.support];
    assert.ok(resDef, `missing item ${spec.result}`);
    assert.equal(resDef.name, spec.name);
    assert.equal(resDef.kind, 'weapon');
    assert.equal(resDef.tag, baseDef.tag);
    assert.equal(resDef.fused, true);
    assert.equal(resDef.icon, spec.icon);
    assert.equal(Math.floor(resDef.icon / 16), 4);
    assert.equal(resDef.price, spec.price);
    assert.equal(resDef.rarity, spec.rarity);
    assert.equal(resDef.damage, spec.damage);
    assert.equal(resDef.interval, spec.interval);
    assert.equal(resDef.fx, spec.fx);
    assert.equal(resDef.hits, spec.hits);
    assert.equal(resDef.pierce, spec.pierce);
    assert.equal(resDef.crit, spec.crit);
    assert.equal(resDef.lifesteal, spec.lifesteal);
    assert.equal(resDef.poison, spec.poison);
    assert.equal(resDef.bleed, spec.bleed);
    assert.equal(resDef.burn, spec.burn);
    assert.match(resDef.desc, new RegExp(`${baseDef.name}[과와] ${supDef.name}의 합일\\.$`));

    // Footprint matches ingredient weapon across all 4 rotations
    for (const rot of [0, 1, 2, 3]) {
      assert.deepEqual(
        E.localCells({ type: spec.result, rot }),
        E.localCells({ type: spec.weapon, rot }),
        `${spec.result} rot ${rot} footprint mismatch`,
      );
      assert.deepEqual(E.dimensions({ type: spec.result, rot }), E.dimensions({ type: spec.weapon, rot }));
    }

    // Full flow: place adjacent -> win -> ready -> prepare -> fuse
    const run = emptyPrepareRun(baseDef.tag, 200 + idx);
    const w = E.addItem(run, spec.weapon);
    const s = E.addItem(run, spec.support);
    w.level = idx % 2 === 0 ? 1 : 3;
    s.level = idx % 2 === 0 ? 2 : 1;
    const expectedLevel = Math.max(w.level, s.level);
    const rot = idx % 4;
    assert.equal(E.moveItem(run, w.uid, 1, 1, rot), true, `${spec.result} place weapon`);
    assert.equal(placeAdjacent(run, s, w), true, `${spec.result} place adjacent support`);
    const weaponCellsBefore = E.cells(w);
    const supportCellsBefore = E.cells(s);

    winCurrentBattle(run);
    assert.deepEqual(run.fusionReady, [[w.uid, s.uid]], `${spec.result} should be ready after win`);

    // Move to prepare on next stage
    run.stage = 1;
    run.battle = null;
    run.phase = 'prepare';
    assert.equal(E.validateRun(run), true);

    const fused = E.fuseItems(run, w.uid, s.uid);
    assert.equal(fused.ok, true, `${spec.result} fuse failed: ${fused.reason}`);
    assert.equal(fused.item.type, spec.result);
    assert.equal(fused.item.x, w.x);
    assert.equal(fused.item.y, w.y);
    assert.equal(fused.item.rot, rot);
    assert.equal(fused.item.level, expectedLevel);
    assert.deepEqual(E.cells(fused.item), weaponCellsBefore);
    assert.equal(
      run.items.some((i) => i.uid === w.uid || i.uid === s.uid),
      false,
    );
    assert.deepEqual(run.fusionReady, []);
    assert.deepEqual(run.fusionLog, [{ stage: 1, result: spec.result, a: spec.weapon, b: spec.support }]);
    assert.equal(E.validateRun(run), true);

    // Support cells are now empty and usable
    const probe = E.addItem(run, 'medicine');
    for (const [cx, cy] of supportCellsBefore) {
      assert.equal(E.canPlace(run, probe.uid, cx, cy, 0), true, `${spec.result} freed cell (${cx},${cy})`);
    }
  }

  // Verify firerain actually applies both poison and burn in combat
  const fireRun = emptyPrepareRun('dart', 301);
  const fr = E.addItem(fireRun, 'firerain');
  assert.equal(E.moveItem(fireRun, fr.uid, 1, 1, 0), true);
  const b = E.createBattle(fireRun);
  b.enemyHp = b.enemyMaxHp = b.rival.hp = b.rival.maxHp = 5000;
  b.rival.bonuses.dodge = 0;
  while (b.attacks === 0) E.tickBattle(b);
  assert.equal(b.enemyPoison, 5);
  assert.equal(b.enemyBurn, 5);
});

test('non-adjacent, diagonal, defeat, selling, warehouse stowing, single-pair uid priority, and phase gating rules hold', () => {
  // 1. Not adjacent (including diagonal corner) -> NOT ready
  const sep = emptyPrepareRun('sword', 11);
  const sw = E.addItem(sep, 'sword');
  const silk = E.addItem(sep, 'silkwrap');
  assert.equal(E.moveItem(sep, sw.uid, 0, 0, 0), true); // occupies (0,0),(0,1),(0,2)
  assert.equal(E.moveItem(sep, silk.uid, 1, 3, 0), true); // diagonal to (0,2), not orthogonally adjacent
  assert.equal(E.adjacent(sw, silk), false);
  winCurrentBattle(sep);
  assert.deepEqual(sep.fusionReady, []);

  // 2. Adjacent but battle lost -> NOT ready
  const lose = emptyPrepareRun('sword', 12);
  const lw = E.addItem(lose, 'sword');
  const ls = E.addItem(lose, 'silkwrap');
  assert.equal(E.moveItem(lose, lw.uid, 1, 1, 0), true);
  assert.equal(placeAdjacent(lose, ls, lw), true);
  lose.hp = 1;
  lose.battle = E.simulate(lose);
  assert.equal(lose.battle.status, 'lost');
  assert.equal(E.settleBattle(lose), true);
  assert.deepEqual(lose.fusionReady, []);

  // 3. Selling an ingredient clears readiness
  const sellRun = emptyPrepareRun('sword', 13);
  const sw2 = E.addItem(sellRun, 'sword');
  const silk2 = E.addItem(sellRun, 'silkwrap');
  assert.equal(E.moveItem(sellRun, sw2.uid, 1, 1, 0), true);
  assert.equal(placeAdjacent(sellRun, silk2, sw2), true);
  winCurrentBattle(sellRun);
  assert.deepEqual(sellRun.fusionReady, [[sw2.uid, silk2.uid]]);
  sellRun.stage = 1;
  sellRun.battle = null;
  sellRun.phase = 'prepare';
  assert.equal(E.sellItem(sellRun, silk2.uid), true);
  assert.deepEqual(sellRun.fusionReady, []);
  assert.equal(E.validateRun(sellRun), true);

  // 4. Once ready, moving apart on bag board still allows fusion; stowing in warehouse blocks until back in bag
  const apart = emptyPrepareRun('sword', 14);
  const aw = E.addItem(apart, 'sword');
  const as = E.addItem(apart, 'silkwrap');
  assert.equal(E.moveItem(apart, aw.uid, 0, 0, 0), true);
  assert.equal(E.moveItem(apart, as.uid, 1, 0, 0), true);
  winCurrentBattle(apart);
  apart.stage = 1;
  apart.battle = null;
  apart.phase = 'shop';
  // Cannot fuse in non-prepare phase
  assert.equal(E.fuseItems(apart, aw.uid, as.uid).ok, false);
  apart.phase = 'prepare';
  // Stowing one blocks fusion without erasing readiness
  assert.equal(E.moveItem(apart, as.uid, null, null), true);
  assert.deepEqual(apart.fusionReady, [[aw.uid, as.uid]]);
  assert.equal(E.fuseItems(apart, aw.uid, as.uid).ok, false);
  // Placing far away on board (not adjacent) allows fusion
  assert.equal(E.moveItem(apart, as.uid, 5, 4, 0), true);
  assert.equal(E.adjacent(aw, as), false);
  assert.equal(E.fuseItems(apart, aw.uid, as.uid).ok, true);
  assert.equal(apart.items.some((i) => i.type === 'meteorblade'), true);

  // 5. One item in at most one pair; smallest numeric uid wins (including i2 < i10)
  const tie = emptyPrepareRun('saber', 15);
  tie.cols = 8;
  tie.rows = 8;
  // Create filler items to push uids past i9
  const stone = E.addItem(tie, 'stone'); // i1
  const saber = E.addItem(tie, 'saber'); // i2
  for (let k = 0; k < 7; k++) E.addItem(tie, 'medicine'); // i3..i9
  const lance = E.addItem(tie, 'dragonlance'); // i10
  tie.items = [stone, saber, lance];
  assert.equal(E.moveItem(tie, stone.uid, 3, 2, 0), true); // (3,2),(4,2)
  assert.equal(E.moveItem(tie, saber.uid, 1, 0, 0), true); // cells: (1,0),(1,1),(1,2),(2,2) -> touches (3,2)!
  assert.equal(E.moveItem(tie, lance.uid, 5, 1, 0), true); // cells: (5,1),(6,1),(5,2),(5,3),(5,4),(6,4) -> touches (4,2)!
  assert.equal(E.adjacent(saber, stone), true);
  assert.equal(E.adjacent(lance, stone), true);
  winCurrentBattle(tie);
  assert.deepEqual(tie.fusionReady, [[saber.uid, stone.uid]]);

  // Also test weapon touching two supports where second has uid >= 10
  const tieSup = emptyPrepareRun('sword', 16);
  const w1 = E.addItem(tieSup, 'sword'); // i1
  const supSmall = E.addItem(tieSup, 'silkwrap'); // i2
  for (let k = 0; k < 7; k++) E.addItem(tieSup, 'medicine'); // i3..i9
  const supLarge = E.addItem(tieSup, 'silkwrap'); // i10
  tieSup.items = [w1, supLarge, supSmall]; // reverse array order to verify numeric uid sorting
  assert.equal(E.moveItem(tieSup, w1.uid, 2, 1, 0), true);
  assert.equal(E.moveItem(tieSup, supLarge.uid, 1, 1, 0), true);
  assert.equal(E.moveItem(tieSup, supSmall.uid, 3, 1, 0), true);
  assert.equal(E.adjacent(w1, supLarge), true);
  assert.equal(E.adjacent(w1, supSmall), true);
  winCurrentBattle(tieSup);
  assert.deepEqual(tieSup.fusionReady, [[w1.uid, supSmall.uid]]);

  // 6. Fused weapon cannot be fused again
  const refusion = emptyPrepareRun('sword', 17);
  const mb = E.addItem(refusion, 'meteorblade');
  const swrap = E.addItem(refusion, 'silkwrap');
  assert.equal(E.moveItem(refusion, mb.uid, 1, 1, 0), true);
  assert.equal(placeAdjacent(refusion, swrap, mb), true);
  winCurrentBattle(refusion);
  assert.deepEqual(refusion.fusionReady, []);
});

test('fused weapons activate family arts, receive adjacent support bonuses, upgrade/sell normally, and survive combat save round-trips', () => {
  const familyArt = {
    sword: 'swordbook',
    saber: 'saberbook',
    spear: 'spearbook',
    dart: 'dartbook',
    fist: 'fistbook',
  };
  for (const spec of EXPECTED_SPEC) {
    const d = ITEMS[spec.result];
    const run = emptyPrepareRun(d.tag, 400);
    const w = E.addItem(run, spec.result);
    const art = E.addItem(run, familyArt[d.tag]);
    const stone = E.addItem(run, 'stone');
    assert.equal(E.moveItem(run, w.uid, 2, 1, 0), true);
    assert.equal(placeAdjacent(run, art, w), true, `${spec.result} art placement`);
    assert.equal(placeAdjacent(run, stone, w), true, `${spec.result} stone placement`);
    const stats = E.buildStats(run);
    assert.deepEqual(stats.errors, []);
    assert.equal(stats.arts.length, 1, `${spec.result} should activate ${familyArt[d.tag]}`);
    assert.equal(stats.arts[0].uid, art.uid);
    assert.equal(stats.itemBonuses[w.uid].damage, 0.25, `${spec.result} should receive stone +25% damage`);
    assert.equal(stats.itemBonuses[art.uid].damage, 0.25, `${spec.result} linked art should receive stone +25% damage`);

    // Upgrade & sell behave identically to regular weapons
    run.gold = 200;
    const cost0 = E.upgradeCost(w);
    assert.equal(E.upgradeItem(run, w.uid), true);
    assert.equal(w.level, 1);
    assert.equal(run.gold, 200 - cost0);
    // Cannot sell only weapon
    assert.equal(E.sellItem(run, w.uid), false);
    // With a second weapon, sell price = floor(price/2) + level*8
    E.addItem(run, 'sword');
    const goldBeforeSell = run.gold;
    assert.equal(E.sellItem(run, w.uid), true);
    assert.equal(run.gold, goldBeforeSell + Math.floor(d.price * 0.5) + 1 * 8);
  }

  // Combat snapshot round-trip with fused weapon
  const cRun = emptyPrepareRun('sword', 405);
  cRun.stage = 2;
  const w = E.addItem(cRun, 'meteorblade');
  const art = E.addItem(cRun, 'swordbook');
  assert.equal(E.moveItem(cRun, w.uid, 2, 1, 0), true);
  assert.equal(placeAdjacent(cRun, art, w), true);
  cRun.fusionLog = [{ stage: 1, result: 'meteorblade', a: 'sword', b: 'silkwrap' }];
  cRun.phase = 'combat';
  cRun.battle = E.createBattle(cRun);
  for (let n = 0; n < 40; n++) E.tickBattle(cRun.battle);
  assert.equal(E.validateRun(cRun), true);
  const copy = JSON.parse(JSON.stringify(cRun));
  assert.equal(E.validateRun(copy), true);
  assert.ok(E.migrateRun(copy));
});

test('fused weapons never appear in rewards, shops, event pools, elite road guarantees, or enemy loadouts across seeds', () => {
  const fusedIds = new Set(FUSIONS.map((f) => f.result));
  assert.equal(fusedIds.size, 10);

  for (const kit of Object.keys(KITS)) {
    for (let seed = 1; seed <= 25; seed++) {
      for (let stage = 0; stage < 10; stage++) {
        const run = E.createRun(kit, seed);
        run.stage = stage;
        for (const id of E.rewardChoices(run)) {
          assert.equal(fusedIds.has(id), false, `reward leaked ${id} (${kit}/${seed}/${stage})`);
        }
        run.phase = 'shop';
        for (let roll = 0; roll < 2; roll++) {
          run.shopRoll = roll;
          for (const id of E.shopChoices(run)) {
            assert.equal(fusedIds.has(id), false, `shop leaked ${id} (${kit}/${seed}/${stage})`);
          }
        }
        const enemyBag = E.enemyLoadout(run);
        for (const item of enemyBag.items) {
          assert.equal(fusedIds.has(item.type), false, `enemy leaked ${item.type} (${kit}/${seed}/${stage})`);
        }
        // Elite road guaranteed higher-tier reward never picks fused weapons
        if (stage >= 1 && stage <= 8) {
          const plan = E.roadSchedule(seed);
          if (plan[stage] === 'elite') {
            const eliteRun = E.createRun(kit, seed);
            eliteRun.stage = stage;
            eliteRun.phase = 'fork';
            assert.equal(E.chooseRoad(eliteRun, 'elite'), true);
            for (const id of E.rewardChoices(eliteRun)) {
              assert.equal(fusedIds.has(id), false, `elite reward leaked ${id} (${kit}/${seed}/${stage})`);
            }
          }
        }
      }
    }
  }

  // Event pool grants (elder, shrine, cart, blackmarket) never pick fused weapons even when all regular items owned
  const eventPoolCases = [
    ['elder', 'carry', 1],
    ['shrine', 'chest', 1],
    ['cart', 'search', 1],
    ['blackmarket', 'buy', 4],
  ];
  for (const [evId, choiceId, stage] of eventPoolCases) {
    for (const kit of BASE_KITS) {
      for (let seed = 1; seed <= 30; seed++) {
        if (E.eventForStage({ seed }, stage) !== evId) continue;
        const r = E.createRun(kit, seed);
        r.stage = stage;
        r.gold = 200;
        r.phase = 'event';
        r.event = { id: evId, stage, resolved: null };
        assert.equal(E.chooseEvent(r, choiceId), true);
        for (const it of r.items) {
          assert.equal(fusedIds.has(it.type), false, `event ${evId}.${choiceId} leaked ${it.type}`);
        }
      }
    }
  }

  // Enemy bag validation rejects fused weapons
  const run = E.createRun('sword', 1);
  run.stage = 0;
  run.phase = 'combat';
  run.battle = E.createBattle(run);
  const tamperedEnemy = structuredClone(run);
  tamperedEnemy.battle.enemyLoadout.items[0].type = 'meteorblade';
  assert.equal(E.validateRun(tamperedEnemy), false);
});

test('profile tracks discovered fusions, pays +20 once per discovery, preserves fusions across actions, and recovers legacy/broken profiles', () => {
  assert.equal(LEDGER_REWARDS.fusionDiscoveryBonus, 20);
  let p = createProfile();
  assert.deepEqual(p.fusions, []);

  // First discovery -> +20 funds and totalEarned
  const first = profileRecordFusion(p, 'meteorblade');
  assert.equal(first.discovered, true);
  assert.equal(first.bonus, 20);
  assert.equal(first.profile.funds, 20);
  assert.equal(first.profile.totalEarned, 20);
  assert.deepEqual(first.profile.fusions, ['meteorblade']);
  p = first.profile;

  // Rediscovery -> +0
  const repeat = profileRecordFusion(p, 'meteorblade');
  assert.equal(repeat.discovered, false);
  assert.equal(repeat.bonus, 0);
  assert.equal(repeat.profile.funds, 20);
  assert.equal(repeat.profile.totalEarned, 20);
  assert.deepEqual(repeat.profile.fusions, ['meteorblade']);

  // Invalid id -> +0
  const bogus = profileRecordFusion(p, 'sword');
  assert.equal(bogus.discovered, false);
  assert.equal(bogus.bonus, 0);
  assert.equal(bogus.profile.funds, 20);

  // Second distinct discovery -> +20 more
  const second = profileRecordFusion(p, 'demonsaber');
  assert.equal(second.discovered, true);
  assert.equal(second.bonus, 20);
  assert.equal(second.profile.funds, 40);
  assert.deepEqual(second.profile.fusions, ['meteorblade', 'demonsaber']);
  p = second.profile;

  // Profile operations preserve fusions
  const started = profileStartRun(p, 'sword', [], 11);
  assert.equal(started.ok, true);
  assert.deepEqual(started.profile.fusions, ['meteorblade', 'demonsaber']);

  const completedRun = E.createRun('sword', 12);
  completedRun.stage = 9;
  completedRun.cleared = true;
  completedRun.phase = 'story';
  completedRun.scene = 'ending';
  completedRun.battles = Array.from({ length: 10 }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 }));
  while (completedRun.phase === 'story') E.advanceStory(completedRun);
  const settled = profileSettleRun(started.profile, completedRun);
  assert.equal(settled.settled, true);
  assert.deepEqual(settled.profile.fusions, ['meteorblade', 'demonsaber']);

  const unlocked = profilePurchaseUnlock(settled.profile, 'kit-sword2');
  assert.equal(unlocked.ok, true);
  assert.deepEqual(unlocked.profile.fusions, ['meteorblade', 'demonsaber']);

  // Legacy profile without fusions field recovers cleanly
  const legacyProfile = {
    version: 1,
    funds: 120,
    totalEarned: 200,
    runs: { started: 3, completed: 1, failed: 2 },
    kits: Object.fromEntries(BASE_KITS.map((k) => [k, { clears: k === 'sword' ? 1 : 0, bestStage: 10, bestContracts: 0 }])),
    unlocked: ['kit-sword2'],
    settled: ['1:sword:base'],
  };
  const cleanLegacy = sanitizeProfile(legacyProfile);
  assert.equal(cleanLegacy.funds, 120);
  assert.deepEqual(cleanLegacy.unlocked, ['kit-sword2']);
  assert.deepEqual(cleanLegacy.fusions, []);

  // Broken/malicious fusions values are sanitized
  const broken = sanitizeProfile({
    ...legacyProfile,
    fusions: ['meteorblade', 'meteorblade', 'not-a-fusion', 'sword', 123, null, 'firerain'],
  });
  assert.deepEqual(broken.fusions, ['meteorblade', 'firerain']);
  assert.deepEqual(sanitizeProfile({ ...legacyProfile, fusions: 'meteorblade' }).fusions, []);
});

test('save validation rejects tampered fused items/logs/ready pairs and migrates legacy 1.12.0 saves cleanly', () => {
  // 1. Tampered: fused weapon in items without fusionLog
  const noLog = emptyPrepareRun('sword', 50);
  const mw = E.addItem(noLog, 'meteorblade');
  E.moveItem(noLog, mw.uid, 1, 1, 0);
  assert.equal(E.validateRun(noLog), false);
  assert.equal(E.migrateRun(structuredClone(noLog)), null);

  // 2. Tampered: 2 meteorblades in items but only 1 in fusionLog
  const overCount = structuredClone(noLog);
  overCount.stage = 1;
  overCount.fusionLog = [{ stage: 1, result: 'meteorblade', a: 'sword', b: 'silkwrap' }];
  assert.equal(E.validateRun(overCount), true);
  E.addItem(overCount, 'meteorblade');
  assert.equal(E.validateRun(overCount), false);

  // Selling a legitimately fused weapon (0 owned <= 1 logged) remains valid
  const soldFused = structuredClone(noLog);
  soldFused.stage = 1;
  soldFused.fusionLog = [{ stage: 1, result: 'meteorblade', a: 'sword', b: 'silkwrap' }];
  const backup = E.addItem(soldFused, 'sword');
  E.moveItem(soldFused, backup.uid, 4, 1, 0);
  assert.equal(E.sellItem(soldFused, mw.uid), true);
  assert.equal(E.validateRun(soldFused), true);

  // 3. Tampered fusionLog entries
  for (const badLog of [
    'not-array',
    [{ stage: 5, result: 'meteorblade', a: 'sword', b: 'silkwrap' }], // stage > run.stage (1)
    [{ stage: -1, result: 'meteorblade', a: 'sword', b: 'silkwrap' }],
    [{ stage: 1, result: 'sword', a: 'sword', b: 'silkwrap' }],
    [{ stage: 1, result: 'meteorblade', a: 'saber', b: 'silkwrap' }],
    [{ stage: 1, result: 'meteorblade', a: 'sword', b: 'stone' }],
  ]) {
    const r = E.createRun('sword', 51);
    r.stage = 1;
    r.fusionLog = badLog;
    assert.equal(E.validateRun(r), false, `bad fusionLog should fail: ${JSON.stringify(badLog)}`);
  }

  // 4. Tampered fusionReady entries
  const baseReady = emptyPrepareRun('sword', 52);
  const w = E.addItem(baseReady, 'sword'); // i1
  const s1 = E.addItem(baseReady, 'silkwrap'); // i2
  const s2 = E.addItem(baseReady, 'silkwrap'); // i3
  const st = E.addItem(baseReady, 'stone'); // i4
  E.moveItem(baseReady, w.uid, 1, 1, 0);
  for (const badReady of [
    'not-array',
    [[w.uid, 'i999']], // missing uid
    [[w.uid, st.uid]], // not a valid FUSIONS pair (sword + stone)
    [[s1.uid, w.uid]], // reversed order (support, weapon)
    [[w.uid, w.uid]], // self pair
    [
      [w.uid, s1.uid],
      [w.uid, s2.uid],
    ], // duplicate uid across pairs
  ]) {
    const r = structuredClone(baseReady);
    r.fusionReady = badReady;
    assert.equal(E.validateRun(r), false, `bad fusionReady should fail: ${JSON.stringify(badReady)}`);
  }

  // 5. Legacy 1.12.0 saves (prepare & in-combat) without fusionReady/fusionLog/roads/event/eventLog migrate cleanly
  const legacy112Prep = E.createRun('sword', 60);
  legacy112Prep.phase = 'prepare';
  legacy112Prep.stage = 3;
  delete legacy112Prep.fusionReady;
  delete legacy112Prep.fusionLog;
  delete legacy112Prep.roads;
  delete legacy112Prep.event;
  delete legacy112Prep.eventLog;
  const migratedPrep = E.migrateRun(structuredClone(legacy112Prep));
  assert.ok(migratedPrep);
  assert.equal(E.validateRun(migratedPrep), true);
  // Can keep playing and trigger a fusion on the migrated 1.12.0 save
  const legacySilk = E.addItem(migratedPrep, 'silkwrap');
  const legacySword = migratedPrep.items.find((i) => i.type === 'sword');
  for (const it of migratedPrep.items) if (it.uid !== legacySword.uid) E.moveItem(migratedPrep, it.uid, null, null);
  assert.equal(placeAdjacent(migratedPrep, legacySilk, legacySword), true);
  winCurrentBattle(migratedPrep);
  assert.deepEqual(migratedPrep.fusionReady, [[legacySword.uid, legacySilk.uid]]);

  const legacy112Combat = E.createRun('saber', 61);
  legacy112Combat.stage = 2;
  legacy112Combat.phase = 'combat';
  legacy112Combat.battle = E.createBattle(legacy112Combat);
  for (let n = 0; n < 25; n++) E.tickBattle(legacy112Combat.battle);
  delete legacy112Combat.fusionReady;
  delete legacy112Combat.fusionLog;
  delete legacy112Combat.roads;
  delete legacy112Combat.event;
  delete legacy112Combat.eventLog;
  const migratedCombat = E.migrateRun(structuredClone(legacy112Combat));
  assert.ok(migratedCombat);
  assert.equal(E.validateRun(migratedCombat), true);
});

test('UI shows fusion hints, highlights ready pairs, fuses on click with discovery toast, and updates ledger codex', () => {
  // Undiscovered + missing partner: no fusion hint shown
  const aloneRun = emptyPrepareRun('sword', 700);
  const aloneW = E.addItem(aloneRun, 'sword');
  assert.equal(E.moveItem(aloneRun, aloneW.uid, 2, 1, 0), true);
  const hAlone = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(aloneRun)]]), 700);
  hAlone.click({ action: 'continue' });
  hAlone.click({ item: aloneW.uid });
  assert.doesNotMatch(hAlone.app.innerHTML, /서로 어울린다/);
  assert.doesNotMatch(hAlone.app.innerHTML, /합일:/);

  // Setup: prepare screen with sword + silkwrap owned (undiscovered, not yet ready)
  const run = emptyPrepareRun('sword', 701);
  run.stage = 1;
  const w = E.addItem(run, 'sword');
  const s = E.addItem(run, 'silkwrap');
  const art = E.addItem(run, 'swordbook');
  assert.equal(E.moveItem(run, w.uid, 2, 1, 0), true);
  assert.equal(E.moveItem(run, s.uid, 1, 1, 0), true);
  assert.equal(E.moveItem(run, art.uid, 3, 1, 0), true);

  const storage = new Map([['last-delivery.run.v2', JSON.stringify(run)]]);
  const h = uiHarness(storage, 701);

  // Ledger on title before discovery: 합일 도감 0/10, hides support & fused weapon names inside codex section
  h.click({ action: 'ledger' });
  const codexBefore = h.app.innerHTML.match(/<section class="ledger-section" aria-label="합일 도감">[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(codexBefore, /합일 도감 0\/10/);
  assert.match(codexBefore, /청강검 \+ \?/);
  assert.match(codexBefore, /패왕도 \+ \?/);
  assert.doesNotMatch(codexBefore, /유성쾌검/);
  assert.doesNotMatch(codexBefore, /비단검대/);
  h.click({ action: 'close-modal' });

  h.click({ action: 'continue' });

  // Before discovery, owning both ingredients shows the matching hint on BOTH items
  h.click({ item: w.uid });
  assert.match(h.app.innerHTML, /이 둘은 서로 어울린다\. 맞대고 싸워 보라\./);
  assert.equal(h.button({ action: 'fuse' }), null);
  h.click({ item: s.uid });
  assert.match(h.app.innerHTML, /이 둘은 서로 어울린다\. 맞대고 싸워 보라\./);

  // Now simulate a won battle so (w, s) is fusionReady on prepare screen
  const readyRun = structuredClone(run);
  winCurrentBattle(readyRun);
  readyRun.stage = 2;
  readyRun.battle = null;
  readyRun.phase = 'prepare';
  const readyStorage = new Map([['last-delivery.run.v2', JSON.stringify(readyRun)]]);
  const h2 = uiHarness(readyStorage, 702);
  h2.click({ action: 'continue' });

  // Ready pair is visually highlighted on bag board
  assert.match(h2.app.innerHTML, /bag-piece[^>]*fusion-ready/);
  assert.match(h2.app.innerHTML, /합일 가능/);

  // Selecting weapon shows fusion button with result name and support removal text
  h2.click({ item: w.uid });
  const fuseBtn = h2.button({ action: 'fuse' });
  assert.ok(fuseBtn, 'missing fuse button in item details');
  assert.equal(fuseBtn.disabled, false);
  assert.match(fuseBtn.textContent, /유성쾌검/);
  assert.match(fuseBtn.textContent, /비단검대가 사라지고 칸이 빈다/);

  // Click fuse -> result weapon in bag, support gone, immediate ledger save + discovery toast
  h2.click({ action: 'fuse' });
  const afterState = h2.state();
  const fusedInBag = afterState.items.find((i) => i.type === 'meteorblade');
  assert.ok(fusedInBag, 'meteorblade should be in bag after clicking fuse');
  assert.equal(fusedInBag.x, w.x);
  assert.equal(fusedInBag.y, w.y);
  assert.equal(fusedInBag.rot, w.rot);
  assert.equal(
    afterState.items.some((i) => i.uid === s.uid),
    false,
  );
  assert.equal(h2.toast.textContent, '새 합일 발견: 유성쾌검 · 표국 장부에 +20');
  assert.equal(h2.savedProfile().funds, 20);
  assert.deepEqual(h2.savedProfile().fusions, ['meteorblade']);
  assert.match(h2.app.innerHTML, /page-4/);

  // Open ledger via title -> 합일 도감 1/10 shows discovered icon/name/materials and keeps others hidden
  h2.click({ action: 'home' });
  h2.click({ action: 'ledger' });
  const codexAfter = h2.app.innerHTML.match(/<section class="ledger-section" aria-label="합일 도감">[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(codexAfter, /합일 도감 1\/10/);
  assert.match(codexAfter, /유성쾌검/);
  assert.match(codexAfter, /청강검 \+ 비단검대/);
  assert.match(codexAfter, /page-4/);
  assert.match(codexAfter, /패왕도 \+ \?/);
  assert.doesNotMatch(codexAfter, /참마도/);
  assert.doesNotMatch(codexAfter, /숫돌/);
  h2.click({ action: 'close-modal' });

  // After discovery, a fresh run with only sword shows the explicit discovered recipe hint
  const knownRun = emptyPrepareRun('sword', 703);
  const kw = E.addItem(knownRun, 'sword');
  E.moveItem(knownRun, kw.uid, 2, 1, 0);
  const knownStorage = new Map([
    ['last-delivery.run.v2', JSON.stringify(knownRun)],
    [PROFILE_STORAGE_KEY, JSON.stringify(h2.savedProfile())],
  ]);
  const h3 = uiHarness(knownStorage, 703);
  h3.click({ action: 'continue' });
  h3.click({ item: kw.uid });
  assert.match(h3.app.innerHTML, /합일: 비단검대와 맞대고 한 번 이기면 유성쾌검/);

  // Rediscovering meteorblade via selecting the support item pays +0 funds
  const repeatStorage = new Map([
    ['last-delivery.run.v2', JSON.stringify(readyRun)],
    [PROFILE_STORAGE_KEY, JSON.stringify(h2.savedProfile())],
  ]);
  const h4 = uiHarness(repeatStorage, 704);
  h4.click({ action: 'continue' });
  h4.click({ item: s.uid });
  assert.ok(h4.button({ action: 'fuse' }));
  h4.click({ action: 'fuse' });
  assert.equal(h4.savedProfile().funds, 20);
  assert.equal(h4.toast.textContent, '합일 완료: 유성쾌검');
});

test('icons-4 atlas CSS, build order, version 1.13.0, and balance simulator invariants hold', () => {
  const styleCss = readFileSync(new URL('../dist/style.css', import.meta.url), 'utf8');
  const buildSrc = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');
  const indexSrc = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));

  assert.match(styleCss, /\.item-art\.page-4\s*\{\s*background-image:\s*url\('assets\/icons-4\.png'\);/);
  assert.ok(buildSrc.indexOf("'fusion.mjs'") > buildSrc.indexOf("'data.mjs'"));
  assert.ok(buildSrc.indexOf("'fusion.mjs'") < buildSrc.indexOf("'engine.mjs'"));
  assert.equal(pkg.version, '1.13.0');
  assert.equal(lock.version, '1.13.0');
  assert.equal(lock.packages[''].version, '1.13.0');
  assert.match(buildSrc, /Last Delivery v1\.13\.0/);
  assert.match(indexSrc, /vfx\.css\?v=1\.13\.0/);
  assert.match(indexSrc, /audio\.css\?v=1\.13\.0/);
  assert.match(indexSrc, /ledger\.css\?v=1\.13\.0/);
  assert.match(indexSrc, /game\.js\?v=1\.13\.0/);

  // Balance simulator runs cleanly without performing fusions
  const fusedIds = new Set(FUSIONS.map((f) => f.result));
  for (const kit of BASE_KITS) {
    const single = campaign(kit, 1);
    assert.ok(['complete', 'defeat'].includes(single.result));
    for (const entry of single.items) {
      assert.equal(fusedIds.has(entry.split('+')[0]), false);
    }
    const multi = multipleCampaign(kit, 1);
    assert.ok(['complete', 'defeat'].includes(multi.result));
  }
});
