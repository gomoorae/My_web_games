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
  DELIVERY_CONTRACT,
  BATTLE_TIME_LIMIT,
  LEDGER_REWARDS,
  kitBase,
} from '../dist/data.mjs';
import * as E from '../dist/engine.mjs';
import {
  PROFILE_VERSION,
  PROFILE_STORAGE_KEY,
  PROFILE_SETTLED_LIMIT,
  createProfile,
  sanitizeProfile,
  profileUnlockCatalog,
  profileContractsUnlocked,
  profileIsUnlocked,
  profileRunId,
  profileSettleRun,
  profilePurchaseUnlock,
  profileCanStartRun,
  profileStartRun,
} from '../dist/profile.mjs';

function uiHarness(storage = new Map(), seed = 1, { throwingStorage = false } = {}) {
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
  if (!throwingStorage) storage.set('last-delivery.settings.v1', JSON.stringify({ sound: false }));
  const localStorage = throwingStorage
    ? {
        getItem() {
          throw new Error('storage disabled');
        },
        setItem() {
          throw new Error('storage disabled');
        },
      }
    : {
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
    'globalThis.__testApi={startNewRun,getProfile:()=>profile,getRun:()=>run};})();',
  );
  vm.runInNewContext(source, context);
  const state = () => (throwingStorage ? context.__testApi.getRun() : JSON.parse(storage.get('last-delivery.run.v2') || 'null'));
  const savedProfile = () =>
    throwingStorage ? context.__testApi.getProfile() : JSON.parse(storage.get(PROFILE_STORAGE_KEY) || 'null');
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
    savedProfile,
    button,
    api: context.__testApi,
    node: (s) => doc.querySelector(s),
    click(dataset) {
      const t = button(dataset);
      assert.ok(t, `missing UI button ${JSON.stringify(dataset)}`);
      assert.equal(t.disabled, false, `disabled UI button ${JSON.stringify(dataset)}`);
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
  };
}

function makeCompletedRun(kit = 'sword', seed = 101, contracts = []) {
  const run = E.createRun(kit, seed, contracts);
  run.stage = ENEMIES.length - 1;
  run.battles = Array.from({ length: ENEMIES.length }, (_, stage) => ({
    stage,
    status: 'won',
    casts: 2,
    time: 12,
  }));
  run.cleared = true;
  run.phase = 'story';
  run.scene = 'ending';
  while (run.phase === 'story') E.advanceStory(run);
  assert.equal(run.phase, 'complete');
  return run;
}

function makeDefeatRun(kit = 'sword', seed = 202, wonCount = 3, contracts = []) {
  const run = E.createRun(kit, seed, contracts);
  run.stage = wonCount;
  run.phase = 'defeat';
  run.cleared = false;
  run.battles = [
    ...Array.from({ length: wonCount }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 })),
    { stage: wonCount, status: 'lost', casts: 1, time: 14 },
  ];
  return run;
}

test('broken, empty, and malicious profile values are safely recovered', () => {
  const fresh = createProfile();
  assert.equal(fresh.version, PROFILE_VERSION);
  assert.equal(fresh.funds, 0);
  assert.deepEqual(Object.keys(fresh.kits), BASE_KITS);

  for (const bad of [null, undefined, 0, 'broken', true, [], {}, { version: 2, funds: 999 }, { version: NaN }]) {
    assert.deepEqual(sanitizeProfile(bad), fresh);
  }

  const malicious = JSON.parse(
    '{"version":1,"funds":-50,"totalEarned":"999","__proto__":{"polluted":true},"evil":123,"runs":{"started":-2,"completed":2.9,"failed":"bad"},"kits":{"sword":{"clears":2,"bestStage":99,"bestContracts":99},"saber":{"clears":-1,"bestStage":5,"bestContracts":3},"bogus":{"clears":9}},"unlocked":["kit-sword2","kit-sword2","fake-id",42],"settled":["r1","","r2","r1"]}',
  );
  malicious.funds = NaN;
  malicious.totalEarned = Infinity;
  const recovered = sanitizeProfile(malicious);
  assert.equal(recovered.version, 1);
  assert.equal(recovered.funds, 0);
  assert.equal(recovered.totalEarned, 0);
  assert.deepEqual(recovered.runs, { started: 2, completed: 2, failed: 0 });
  assert.deepEqual(recovered.kits.sword, { clears: 2, bestStage: 10, bestContracts: 3 });
  assert.deepEqual(recovered.kits.saber, { clears: 0, bestStage: 5, bestContracts: 0 });
  assert.equal(Object.hasOwn(recovered.kits, 'bogus'), false);
  assert.equal(Object.hasOwn(recovered, 'evil'), false);
  assert.equal(({}).polluted, undefined);
  assert.deepEqual(recovered.unlocked, ['kit-sword2']);
  assert.deepEqual(recovered.settled, ['r2', 'r1']);

  const overflow = sanitizeProfile({
    version: 1,
    settled: Array.from({ length: 45 }, (_, i) => `run-${i}`),
  });
  assert.equal(overflow.settled.length, PROFILE_SETTLED_LIMIT);
  assert.equal(overflow.settled[0], 'run-15');
  assert.equal(overflow.settled.at(-1), 'run-44');
});

test('clear and defeat settlements pay exact funds, update base-kit records, and never double-settle', () => {
  let profile = createProfile();

  // First clear without contracts: +170 + 80 (first sword clear) = +250 and unlocks crisis contracts
  const clear0 = makeCompletedRun('sword', 11, []);
  const r1 = profileSettleRun(profile, clear0);
  assert.equal(r1.settled, true);
  assert.equal(r1.firstClearBonus, LEDGER_REWARDS.kitFirstClearBonus);
  assert.equal(r1.payout, DELIVERY_CONTRACT.balance + LEDGER_REWARDS.kitFirstClearBonus);
  assert.deepEqual(r1.newlyUnlocked, ['contracts']);
  assert.equal(r1.profile.funds, 250);
  assert.equal(r1.profile.totalEarned, 250);
  assert.equal(r1.profile.runs.completed, 1);
  assert.deepEqual(r1.profile.kits.sword, { clears: 1, bestStage: 10, bestContracts: 0 });
  assert.equal(profileContractsUnlocked(r1.profile), true);

  // Re-settling the same run (reload / re-enter) is blocked
  const dup = profileSettleRun(r1.profile, clear0);
  assert.equal(dup.settled, false);
  assert.equal(dup.alreadySettled, true);
  assert.equal(dup.profile.funds, 250);
  assert.equal(dup.profile.runs.completed, 1);
  assert.equal(dup.profile.kits.sword.clears, 1);

  // Second clear using second kit (sword2) + 2 contracts: +170 + 80 (no first-clear bonus), recorded under base 'sword'
  const clear2 = makeCompletedRun('sword2', 22, ['rough', 'rush']);
  const r2 = profileSettleRun(r1.profile, clear2);
  assert.equal(r2.settled, true);
  assert.equal(r2.firstClearBonus, 0);
  assert.equal(r2.payout, 170 + 2 * 40);
  assert.deepEqual(r2.newlyUnlocked, []);
  assert.equal(r2.profile.funds, 500);
  assert.equal(r2.profile.totalEarned, 500);
  assert.deepEqual(r2.profile.kits.sword, { clears: 2, bestStage: 10, bestContracts: 2 });

  // Defeat after 4 won battles: 4 * 6 = 24
  const defeat4 = makeDefeatRun('dart', 33, 4);
  const r3 = profileSettleRun(r2.profile, defeat4);
  assert.equal(r3.settled, true);
  assert.equal(r3.firstClearBonus, 0);
  assert.equal(r3.payout, 24);
  assert.equal(r3.profile.funds, 524);
  assert.equal(r3.profile.runs.failed, 1);
  assert.deepEqual(r3.profile.kits.dart, { clears: 0, bestStage: 5, bestContracts: 0 });

  // Same defeat cannot settle twice
  const dupDefeat = profileSettleRun(r3.profile, defeat4);
  assert.equal(dupDefeat.settled, false);
  assert.equal(dupDefeat.profile.funds, 524);

  // Defeat at stage 0 (0 won battles): +0, still recorded once
  const defeat0 = makeDefeatRun('fist', 44, 0);
  const r4 = profileSettleRun(r3.profile, defeat0);
  assert.equal(r4.settled, true);
  assert.equal(r4.payout, 0);
  assert.equal(r4.profile.runs.failed, 2);
  assert.deepEqual(r4.profile.kits.fist, { clears: 0, bestStage: 1, bestContracts: 0 });

  // In-progress run and legacy completion are not settled
  const ongoing = E.createRun('spear', 55);
  assert.equal(profileSettleRun(r4.profile, ongoing).settled, false);
  const legacy = makeCompletedRun('spear', 66);
  legacy.deliveryReceipt = { version: 1, status: 'legacy', balance: 0, total: null };
  assert.equal(profileSettleRun(r4.profile, legacy).settled, false);
});

test('unlock purchases enforce funds, deduct cost, persist unlock, and reject duplicates', () => {
  let profile = createProfile();
  profile.funds = 149;
  profile.totalEarned = 149;

  // Insufficient funds
  const tooPoor = profilePurchaseUnlock(profile, 'kit-sword2');
  assert.equal(tooPoor.ok, false);
  assert.equal(tooPoor.profile.funds, 149);
  assert.equal(profileIsUnlocked(tooPoor.profile, 'sword2'), false);

  // Exact purchase succeeds
  profile.funds = LEDGER_REWARDS.kitUnlockCost;
  profile.totalEarned = LEDGER_REWARDS.kitUnlockCost;
  const bought = profilePurchaseUnlock(profile, 'kit-sword2');
  assert.equal(bought.ok, true);
  assert.equal(bought.profile.funds, 0);
  assert.equal(profileIsUnlocked(bought.profile, 'kit-sword2'), true);
  assert.equal(profileIsUnlocked(bought.profile, 'sword2'), true);

  // Duplicate purchase rejected even with plenty of funds
  bought.profile.funds = 500;
  const again = profilePurchaseUnlock(bought.profile, 'kit-sword2');
  assert.equal(again.ok, false);
  assert.equal(again.profile.funds, 500);

  // Unknown unlock rejected
  assert.equal(profilePurchaseUnlock(bought.profile, 'kit-unknown').ok, false);
});

test('locked second kits and pre-clear contracts cannot start a run', () => {
  const fresh = createProfile();
  assert.equal(profileCanStartRun(fresh, 'sword', []).ok, true);
  assert.equal(profileStartRun(fresh, 'sword2', [], 10).ok, false);
  assert.equal(profileStartRun(fresh, 'sword', ['rough'], 10).ok, false);
  assert.equal(profileStartRun(fresh, 'sword', ['unknown'], 10).ok, false);

  // Starting a valid base run increments runs.started
  const started = profileStartRun(fresh, 'sword', [], 10);
  assert.equal(started.ok, true);
  assert.equal(started.profile.runs.started, 1);
  assert.equal(started.run.kit, 'sword');

  // After first clear, contracts unlock but locked second kits remain blocked
  const cleared = profileSettleRun(started.profile, makeCompletedRun('sword', 10)).profile;
  assert.equal(profileStartRun(cleared, 'sword', ['rough', 'empty'], 20).ok, true);
  assert.equal(profileStartRun(cleared, 'sword', ['rough', 'rough'], 20).ok, false);
  assert.equal(profileStartRun(cleared, 'sword2', [], 20).ok, false);

  // After unlocking sword2, starting sword2 with contracts succeeds
  const unlocked = profilePurchaseUnlock(cleared, 'kit-sword2').profile;
  const started2 = profileStartRun(unlocked, 'sword2', ['rush'], 30);
  assert.equal(started2.ok, true);
  assert.equal(started2.run.kit, 'sword2');
  assert.deepEqual(started2.run.contracts, ['rush']);
});

test('all five second kits obey price budget, activation, family affinity, and validation rules', () => {
  const catalog = profileUnlockCatalog();
  assert.equal(catalog.length, 5);
  for (const base of BASE_KITS) {
    const first = KITS[base];
    const secondKey = `${base}2`;
    const second = KITS[secondKey];
    assert.ok(second, `missing second kit for ${base}`);
    assert.equal(second.base, base);
    assert.equal(kitBase(secondKey), base);
    assert.equal(second.weapon, first.weapon);
    assert.equal(ITEMS[second.weapon].rarity, 1);
    assert.notEqual(second.art, first.art);
    assert.notEqual(second.support, first.support);
    assert.ok([base, 'any'].includes(ITEMS[second.art].tag), `${secondKey} art tag mismatch`);
    for (const id of [second.weapon, second.art, second.support]) {
      assert.ok(ITEMS[id], `${secondKey} missing item ${id}`);
      assert.notEqual(ITEMS[id].enemyOnly, true, `${secondKey} uses enemyOnly ${id}`);
    }
    const baseSum = ITEMS[first.weapon].price + ITEMS[first.art].price + ITEMS[first.support].price;
    const secondSum = ITEMS[second.weapon].price + ITEMS[second.art].price + ITEMS[second.support].price;
    const ratio = Math.abs(secondSum - baseSum) / baseSum;
    assert.ok(ratio <= 0.3 + 1e-9, `${secondKey} price ${secondSum} outside ±30% of ${baseSum}`);

    const run = E.createRun(secondKey, 77);
    assert.equal(E.validateRun(run), true, `${secondKey} validateRun failed`);
    assert.equal(run.shopTag, base);
    const stats = E.buildStats(run);
    assert.deepEqual(stats.errors, [], `${secondKey} buildStats errors`);
    assert.equal(stats.inactive.length, 0, `${secondKey} has inactive starter items`);
    assert.equal(stats.arts.length, 1, `${secondKey} starter art inactive`);
    const supportItem = run.items.find((i) => i.type === second.support);
    assert.ok(stats.active.includes(supportItem.uid), `${secondKey} starter support inactive`);
  }
});

test('crisis contracts apply exact enemy HP, gold, and time limit rules and validate strictly', () => {
  // 험로: enemy HP +20% rounded on every stage
  for (let stage = 0; stage < ENEMIES.length; stage++) {
    const baseRun = E.createRun('sword', 19);
    const roughRun = E.createRun('sword', 19, ['rough']);
    baseRun.stage = roughRun.stage = stage;
    const baseBag = E.enemyLoadout(baseRun);
    const roughBag = E.enemyLoadout(roughRun);
    const expected = Math.round(baseBag.maxHp * CONTRACTS.rough.enemyHpMultiplier);
    assert.equal(roughBag.maxHp, expected, `stage ${stage} rough HP`);
    const b = E.createBattle(roughRun);
    assert.equal(b.enemyMaxHp, expected);
    assert.equal(b.enemyHp, expected);
    roughRun.phase = 'combat';
    roughRun.battle = b;
    assert.equal(E.validateRun(roughRun), true);
    // Mismatched enemy HP fails validation
    const tampered = structuredClone(roughRun);
    tampered.battle.enemyMaxHp = baseBag.maxHp;
    tampered.battle.enemyHp = Math.min(tampered.battle.enemyHp, baseBag.maxHp);
    tampered.battle.rival.maxHp = baseBag.maxHp;
    tampered.battle.rival.hp = tampered.battle.enemyHp;
    tampered.battle.enemyLoadout.maxHp = baseBag.maxHp;
    assert.equal(E.validateRun(tampered), false);
  }

  // 빈 전대: start gold 0, battle win gold -25% floored (min 1; boss remains 0)
  const emptyRun = E.createRun('sword', 23, ['empty']);
  assert.equal(emptyRun.gold, 0);
  for (let stage = 0; stage < ENEMIES.length; stage++) {
    emptyRun.stage = stage;
    const baseGold = ENEMIES[stage].gold;
    const expected = baseGold > 0 ? Math.max(1, Math.floor(baseGold * 0.75)) : 0;
    assert.equal(E.battleGoldReward(emptyRun), expected);
  }
  emptyRun.stage = 0;
  emptyRun.battle = E.simulate(emptyRun);
  assert.equal(emptyRun.battle.status, 'won');
  assert.equal(E.settleBattle(emptyRun), true);
  assert.equal(emptyRun.gold, Math.floor(ENEMIES[0].gold * 0.75));

  // 급행: battle times out at 85s instead of 120s
  const rushRun = E.createRun('sword', 29, ['rush']);
  assert.equal(E.battleTimeLimit(rushRun), 85);
  assert.equal(E.battleTimeLimit(E.createRun('sword', 29)), BATTLE_TIME_LIMIT);
  const rb = E.createBattle(rushRun);
  assert.equal(rb.timeLimit, 85);
  // Prevent either side from dying so we hit the time limit
  rb.hp = rb.maxHp = 100000;
  rb.enemyHp = rb.enemyMaxHp = rb.rival.hp = rb.rival.maxHp = 100000;
  while (rb.status === 'fighting') E.tickBattle(rb, 0.05);
  assert.equal(rb.status, 'lost');
  assert.equal(rb.result.time, 85);
  assert.ok(rb.events.some((e) => e.type === 'timeout'));

  // Invalid / duplicate contracts rejected by validateRun
  for (const badContracts of [['bogus'], ['rough', 'rough'], 'rough', null, [123]]) {
    const bad = E.createRun('sword', 5);
    bad.contracts = badContracts;
    assert.equal(E.validateRun(bad), false);
  }
});

test('basic runs without contracts simulate identically regardless of contracts field presence', () => {
  for (const kit of BASE_KITS) {
    for (const seed of [1, 7, 42]) {
      const withField = E.createRun(kit, seed);
      const withoutField = structuredClone(withField);
      delete withoutField.contracts;
      const a = E.simulate(withField);
      const b = E.simulate(withoutField);
      assert.deepEqual(
        [a.result.status, a.result.hp, a.result.time],
        [b.result.status, b.result.hp, b.result.time],
        `${kit} seed ${seed}`,
      );
    }
  }
});

test('legacy saves without contracts field pass migrateRun and validateRun', () => {
  const legacyPrep = E.createRun('saber', 71);
  delete legacyPrep.contracts;
  const migratedPrep = E.migrateRun(structuredClone(legacyPrep));
  assert.ok(migratedPrep);
  assert.equal(E.validateRun(migratedPrep), true);

  const legacyCombat = E.createRun('dart', 83);
  legacyCombat.phase = 'combat';
  legacyCombat.stage = 2;
  legacyCombat.battle = E.createBattle(legacyCombat);
  delete legacyCombat.contracts;
  delete legacyCombat.battle.timeLimit;
  for (let n = 0; n < 30; n++) E.tickBattle(legacyCombat.battle);
  const migratedCombat = E.migrateRun(structuredClone(legacyCombat));
  assert.ok(migratedCombat);
  assert.equal(E.validateRun(migratedCombat), true);
});

test('UI ledger opens from title, unlocks second kits, gates contracts until first clear, and settles once', () => {
  const storage = new Map();
  const h = uiHarness(storage, 500);

  // Title has ledger button
  assert.ok(h.button({ action: 'ledger' }), 'missing ledger button on title');
  assert.match(h.button({ action: 'ledger' }).textContent, /표국 장부/);

  // Open ledger modal: 0 funds, buy buttons disabled, contracts locked, first-clear note visible
  h.click({ action: 'ledger' });
  assert.match(h.app.innerHTML, /표국 장부/);
  assert.match(h.app.innerHTML, /계열마다 첫 완주 시 자금 \+80/);
  assert.match(h.app.innerHTML, /첫 완주 뒤 열린다/);
  assert.equal(h.button({ unlock: 'kit-sword2' }).disabled, true);
  h.click({ action: 'close-modal' });

  // Kit picker shows locked second kit and blocks starting locked kit / contracts
  h.click({ action: 'new' });
  assert.equal(h.button({ kit: 'sword2' }).disabled, true);
  assert.match(h.app.innerHTML, /표국 장부에서 해금/);
  assert.equal(h.button({ contract: 'rough' }), null);
  assert.equal(h.api.startNewRun('sword2', []), false);
  assert.equal(h.api.startNewRun('sword', ['rough']), false);
  assert.equal(h.state(), null);
  h.click({ action: 'close-modal' });

  // Finish a run ending through the UI -> settles +250 (170 + 80 first clear) once and unlocks contracts
  const endingRun = E.createRun('sword', 501);
  endingRun.stage = 9;
  endingRun.cleared = true;
  endingRun.phase = 'story';
  endingRun.scene = 'ending';
  endingRun.battles = Array.from({ length: 10 }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 }));
  storage.set('last-delivery.run.v2', JSON.stringify(endingRun));

  const h2 = uiHarness(storage, 501);
  h2.click({ action: 'continue' });
  h2.click({ action: 'skip-story' });
  assert.equal(h2.state().phase, 'complete');
  assert.match(h2.app.innerHTML, /표국 장부에 \+250 자금/);
  assert.match(h2.app.innerHTML, /계열 첫 완주 \+80/);
  assert.match(h2.app.innerHTML, /위기 계약 3종/);
  assert.equal(h2.savedProfile().funds, 250);
  assert.equal(h2.savedProfile().runs.completed, 1);

  // Reloading complete screen does not double-settle
  const reload = uiHarness(storage, 502);
  reload.click({ action: 'continue' });
  assert.equal(reload.savedProfile().funds, 250);
  assert.equal(reload.savedProfile().runs.completed, 1);
  assert.match(reload.app.innerHTML, /표국 장부에 \+250 자금/);
  assert.match(reload.app.innerHTML, /계열 첫 완주 \+80/);

  // Open ledger, buy sword2 (150 funds), remaining 100 funds
  reload.click({ action: 'ledger' });
  assert.equal(reload.button({ unlock: 'kit-sword2' }).disabled, false);
  reload.click({ unlock: 'kit-sword2' });
  assert.equal(reload.savedProfile().funds, 100);
  assert.ok(reload.savedProfile().unlocked.includes('kit-sword2'));
  assert.match(reload.app.innerHTML, /해금됨/);
  assert.equal(reload.button({ unlock: 'kit-saber2' }).disabled, true);
  reload.click({ action: 'close-modal' });

  // Start a new run with unlocked sword2 + rough & rush contracts
  reload.click({ action: 'new' });
  assert.equal(reload.button({ kit: 'sword2' }).disabled, false);
  assert.ok(reload.button({ contract: 'rough' }));
  assert.ok(reload.button({ contract: 'rush' }));
  reload.click({ contract: 'rough' });
  reload.click({ contract: 'rush' });
  reload.click({ kit: 'sword2' });
  assert.equal(reload.state().kit, 'sword2');
  assert.deepEqual(reload.state().contracts, ['rough', 'rush']);

  // Prepare and combat screens show active contract names and 85s limit
  reload.click({ action: 'skip-story' });
  assert.equal(reload.state().phase, 'prepare');
  assert.match(reload.app.innerHTML, /험로/);
  assert.match(reload.app.innerHTML, /급행/);
  assert.match(reload.app.innerHTML, /85초/);
  // Assembly guide resolves second kit to its base family ('sword')
  reload.click({ action: 'assembly-guide' });
  assert.match(reload.app.innerHTML, /data-assembly-family="sword" aria-pressed="true"/);
  reload.click({ action: 'close-modal' });
  reload.click({ action: 'fight' });
  assert.equal(reload.state().phase, 'combat');
  assert.match(reload.app.innerHTML, /험로/);
  assert.match(reload.app.innerHTML, /급행/);
  assert.match(reload.node('#battle-clock').textContent, /\/ 85초/);

  // Completing the sword2 + 2 contracts run pays +250 (no repeat first-clear bonus) and records under base 'sword'
  const clear2Storage = new Map(reload.storage);
  const run2 = JSON.parse(clear2Storage.get('last-delivery.run.v2'));
  run2.stage = 9;
  run2.cleared = true;
  run2.phase = 'story';
  run2.scene = 'ending';
  run2.battle = null;
  run2.battles = Array.from({ length: 10 }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 }));
  clear2Storage.set('last-delivery.run.v2', JSON.stringify(run2));
  const hClear2 = uiHarness(clear2Storage, 503);
  hClear2.click({ action: 'continue' });
  hClear2.click({ action: 'skip-story' });
  assert.equal(hClear2.state().phase, 'complete');
  assert.match(hClear2.app.innerHTML, /표국 장부에 \+250 자금/);
  assert.doesNotMatch(hClear2.app.innerHTML, /계열 첫 완주/);
  assert.equal(hClear2.savedProfile().funds, 350);
  assert.deepEqual(hClear2.savedProfile().kits.sword, { clears: 2, bestStage: 10, bestContracts: 2 });

  // Defeat screen settles wonBattles * 6 and displays ledger line
  const defeatStorage = new Map();
  const losingRun = E.createRun('fist', 777);
  losingRun.stage = 3;
  losingRun.phase = 'prepare';
  losingRun.hp = 1;
  losingRun.battles = Array.from({ length: 3 }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 }));
  for (const i of losingRun.items.filter((i) => ITEMS[i.type].kind !== 'weapon')) E.moveItem(losingRun, i.uid, null, null);
  defeatStorage.set('last-delivery.run.v2', JSON.stringify(losingRun));
  const hDefeat = uiHarness(defeatStorage, 777);
  hDefeat.click({ action: 'continue' });
  hDefeat.click({ action: 'fight' });
  for (let i = 0; i < 600 && hDefeat.state().phase !== 'defeat'; i++) hDefeat.advance(100);
  assert.equal(hDefeat.state().phase, 'defeat');
  assert.equal(hDefeat.savedProfile().funds, 18);
  assert.match(hDefeat.app.innerHTML, /표국 장부에 \+18 자금/);
});

test('throwing localStorage never crashes startup, ledger, or run creation', () => {
  const h = uiHarness(new Map(), 999, { throwingStorage: true });
  assert.match(h.app.innerHTML, /표국 장부/);
  h.click({ action: 'ledger' });
  assert.match(h.app.innerHTML, /표국 자금/);
  h.click({ action: 'close-modal' });
  h.click({ action: 'new' });
  h.click({ kit: 'sword' });
  assert.equal(h.state().kit, 'sword');
});

test('each base family grants the +80 first-clear bonus once across primary and second kits and surfaces it in UI', () => {
  assert.equal(LEDGER_REWARDS.kitFirstClearBonus, 80);
  let profile = createProfile();

  // First clear of saber using its second kit (saber2) counts as saber's first clear (+80)
  const saberFirst = profileSettleRun(profile, makeCompletedRun('saber2', 801, []));
  assert.equal(saberFirst.settled, true);
  assert.equal(saberFirst.firstClearBonus, 80);
  assert.equal(saberFirst.payout, LEDGER_REWARDS.clearBalance + 80);
  assert.equal(saberFirst.profile.kits.saber.clears, 1);
  profile = saberFirst.profile;

  // Subsequent clear with primary saber kit does not pay the bonus again
  const saberSecond = profileSettleRun(profile, makeCompletedRun('saber', 802, []));
  assert.equal(saberSecond.settled, true);
  assert.equal(saberSecond.firstClearBonus, 0);
  assert.equal(saberSecond.payout, LEDGER_REWARDS.clearBalance);
  assert.equal(saberSecond.profile.kits.saber.clears, 2);
  profile = saberSecond.profile;

  // Every other base family still earns its own +80 first-clear bonus exactly once
  for (const [idx, kit] of ['sword', 'spear2', 'dart', 'fist2'].entries()) {
    const first = profileSettleRun(profile, makeCompletedRun(kit, 810 + idx, ['rough']));
    assert.equal(first.firstClearBonus, 80, `${kit} should earn first-clear bonus`);
    assert.equal(first.payout, LEDGER_REWARDS.clearBalance + LEDGER_REWARDS.contractBonus + 80);
    profile = first.profile;
    const base = kitBase(kit);
    const second = profileSettleRun(profile, makeCompletedRun(base, 820 + idx, []));
    assert.equal(second.firstClearBonus, 0, `${base} repeat clear should not earn bonus again`);
    assert.equal(second.payout, LEDGER_REWARDS.clearBalance);
    profile = second.profile;
  }

  // UI check: first clear of a new base family using second kit shows "계열 첫 완주 +80"
  const storage = new Map();
  const baseProfile = profileSettleRun(createProfile(), makeCompletedRun('sword', 901, [])).profile;
  storage.set(PROFILE_STORAGE_KEY, JSON.stringify(baseProfile));
  const saber2Ending = E.createRun('saber2', 902);
  saber2Ending.stage = 9;
  saber2Ending.cleared = true;
  saber2Ending.phase = 'story';
  saber2Ending.scene = 'ending';
  saber2Ending.battles = Array.from({ length: 10 }, (_, stage) => ({ stage, status: 'won', casts: 1, time: 10 }));
  storage.set('last-delivery.run.v2', JSON.stringify(saber2Ending));

  const h = uiHarness(storage, 902);
  h.click({ action: 'continue' });
  h.click({ action: 'skip-story' });
  assert.equal(h.state().phase, 'complete');
  assert.match(h.app.innerHTML, /표국 장부에 \+250 자금/);
  assert.match(h.app.innerHTML, /계열 첫 완주 \+80/);
  assert.doesNotMatch(h.app.innerHTML, /위기 계약 3종/);
  assert.equal(h.savedProfile().funds, 500);
  assert.equal(h.savedProfile().kits.saber.clears, 1);
  assert.match(h.app.innerHTML, /v1\.12\.0/);
});

test('build, index, and export wire profile.mjs and ledger.css in proper order', () => {
  const buildSrc = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');
  const indexSrc = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const exportSrc = readFileSync(new URL('../export.mjs', import.meta.url), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '1.12.0');
  assert.match(buildSrc, /Last Delivery v1\.12\.0/);
  assert.ok(buildSrc.indexOf("'profile.mjs'") > buildSrc.indexOf("'engine.mjs'"));
  assert.ok(buildSrc.indexOf("'profile.mjs'") < buildSrc.indexOf("'app.mjs'"));
  assert.match(indexSrc, /href="ledger\.css\?v=1\.12\.0"/);
  assert.match(indexSrc, /src="game\.js\?v=1\.12\.0"/);
  assert.ok(exportSrc.includes("'ledger.css'"));
  assert.match(exportSrc, /ledger/);
});

