import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { ITEMS, EVENTS, EVENT_STAGES, KITS, BASE_KITS, kitBase } from '../dist/data.mjs';
import * as E from '../dist/engine.mjs';
import { campaign } from './balance.mjs';

function findSeedForEvent(eventId, stage, desiredOutcome = undefined, choiceId = undefined) {
  for (let seed = 1; seed <= 5000; seed++) {
    const plan = E.eventSchedule(seed);
    if (plan[stage] !== eventId) continue;
    if (desiredOutcome !== undefined) {
      const outcome = E.eventChoiceOutcome({ seed }, stage, eventId, choiceId);
      if (outcome !== desiredOutcome) continue;
    }
    return seed;
  }
  throw new Error(`No seed found for ${eventId}@${stage} outcome=${desiredOutcome}`);
}

function makeEventRun(eventId, stage, { kit = 'sword', desiredOutcome, choiceId, gold = 50, hp = 100 } = {}) {
  const seed = findSeedForEvent(eventId, stage, desiredOutcome, choiceId);
  const r = E.createRun(kit, seed);
  r.stage = stage;
  r.phase = 'event';
  r.event = { id: eventId, stage, resolved: null };
  r.gold = gold;
  r.hp = Math.min(hp, r.maxHp);
  assert.equal(E.validateRun(r), true, `fixture ${eventId}@${stage} seed=${seed}`);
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

test('events occur at stages 1, 4, 7 with no duplicates per run, deterministic by seed, respecting minStage/maxStage', () => {
  assert.deepEqual(EVENT_STAGES, [1, 4, 7]);
  assert.equal(Object.keys(EVENTS).length, 10);
  const seenAtStage = { 1: new Set(), 4: new Set(), 7: new Set() };
  for (let seed = 1; seed <= 250; seed++) {
    const planA = E.eventSchedule(seed),
      planB = E.eventSchedule(seed);
    assert.deepEqual(planA, planB);
    const ids = EVENT_STAGES.map((stage) => planA[stage]);
    assert.equal(new Set(ids).size, 3, `duplicate event on seed ${seed}: ${ids}`);
    for (const stage of EVENT_STAGES) {
      const id = planA[stage],
        ev = EVENTS[id];
      assert.ok(ev, `unknown event ${id}`);
      if (ev.minStage != null) assert.ok(stage >= ev.minStage, `${id} violated minStage at ${stage}`);
      if (ev.maxStage != null) assert.ok(stage <= ev.maxStage, `${id} violated maxStage at ${stage}`);
      seenAtStage[stage].add(id);
    }
  }
  assert.equal(seenAtStage[1].has('blackmarket'), false);
  assert.equal(seenAtStage[7].has('rusty'), false);
  assert.equal(seenAtStage[1].has('rusty'), true);
  assert.equal(seenAtStage[4].has('rusty'), true);
  assert.equal(seenAtStage[4].has('blackmarket'), true);
  assert.equal(seenAtStage[7].has('blackmarket'), true);
  const allSeen = new Set([...seenAtStage[1], ...seenAtStage[4], ...seenAtStage[7]]);
  assert.equal(allSeen.size, 10);

  // Real progression hits event phase on stages 1, 4, 7 with matching event id
  const r = E.createRun('sword', 42);
  while (r.phase === 'story') E.advanceStory(r);
  const encountered = [];
  for (let stage = 0; stage < 9; stage++) {
    winOneBattle(r);
    assert.equal(r.phase, 'reward');
    assert.equal(E.selectReward(r, E.rewardChoices(r)[0]), true);
    if (EVENT_STAGES.includes(r.stage)) {
      assert.equal(r.phase, 'event');
      assert.deepEqual(r.event, { id: E.eventForStage(r, r.stage), stage: r.stage, resolved: null });
      encountered.push(r.event.id);
      assert.equal(E.leaveEvent(r), false, 'cannot leave before choosing');
      assert.equal(E.chooseEvent(r, 'pass'), true);
      assert.equal(E.chooseEvent(r, 'pass'), false, 'cannot choose twice');
      assert.equal(E.leaveEvent(r), true);
      assert.equal(r.phase, 'fork');
      assert.equal(r.event, null);
      assert.equal(E.chooseRoad(r, 'main'), true);
      assert.equal(r.phase, 'prepare');
    } else {
      while (r.phase !== 'prepare') {
        if (r.phase === 'story') E.advanceStory(r);
        else if (r.phase === 'shop') E.leaveShop(r);
        else if (r.phase === 'rest') E.rest(r, 'heal');
        else if (r.phase === 'fork') E.chooseRoad(r, 'main');
        else assert.fail(`unexpected phase ${r.phase}`);
      }
    }
  }
  assert.equal(encountered.length, 3);
  assert.equal(new Set(encountered).size, 3);
  assert.equal(r.eventLog.length, 3);
});

test('events and rustyblade do not alter existing RNG pools for rewards, shops, or enemy loadouts', () => {
  for (const kit of BASE_KITS) {
    for (const seed of [1, 7, 17, 42]) {
      const r = E.createRun(kit, seed);
      for (let stage = 0; stage < 10; stage++) {
        r.stage = stage;
        const rewards = E.rewardChoices(r),
          shop = E.shopChoices(r),
          enemy = E.enemyLoadout(r);
        assert.equal(rewards.includes('rustyblade'), false);
        assert.equal(shop.includes('rustyblade'), false);
        assert.equal(enemy.items.some((i) => i.type === 'rustyblade'), false);
      }
      // Passing through events leaves reward/shop/enemy rolls identical to skipping event phase
      const withEvent = E.createRun(kit, seed),
        withoutEvent = E.createRun(kit, seed);
      while (withEvent.phase === 'story') E.advanceStory(withEvent);
      while (withoutEvent.phase === 'story') E.advanceStory(withoutEvent);
      winOneBattle(withEvent);
      winOneBattle(withoutEvent);
      const firstReward = E.rewardChoices(withEvent)[0];
      assert.deepEqual(E.rewardChoices(withEvent), E.rewardChoices(withoutEvent));
      E.selectReward(withEvent, firstReward);
      assert.equal(withEvent.phase, 'event');
      assert.equal(E.chooseEvent(withEvent, 'pass'), true);
      assert.equal(E.leaveEvent(withEvent), true);
      assert.equal(withEvent.phase, 'fork');
      assert.equal(E.chooseRoad(withEvent, 'main'), true);

      // Manually emulate pre-event direct transition on withoutEvent
      E.addItem(withoutEvent, firstReward);
      withoutEvent.stage++;
      withoutEvent.battle = null;
      withoutEvent.shopBought = [];
      withoutEvent.shopRoll = 0;
      withoutEvent.shopOwned = withoutEvent.items.map((i) => i.type);
      withoutEvent.restChoice = null;
      withoutEvent.phase = 'prepare';

      assert.deepEqual(E.rewardChoices(withEvent), E.rewardChoices(withoutEvent));
      assert.deepEqual(E.shopChoices(withEvent), E.shopChoices(withoutEvent));
      assert.deepEqual(E.enemyLoadout(withEvent), E.enemyLoadout(withoutEvent));
    }
  }
  // Balance simulator completes cleanly across all kits passing all events
  for (const kit of Object.keys(KITS)) {
    const res = campaign(kit, 1);
    assert.ok(['complete', 'defeat'].includes(res.result), `${kit} simulator terminated`);
  }
});

test('all 10 events apply exact table effects, reject unmet conditions, and test both probabilistic outcomes', () => {
  // 1. elder: carry (family art2, fallback to any, fallback to owned) & medicine
  for (const kit of BASE_KITS) {
    const r = makeEventRun('elder', 1, { kit, hp: 100 });
    assert.equal(E.chooseEvent(r, 'carry'), true);
    assert.equal(r.hp, 82);
    assert.equal(r.event.resolved.outcome, null);
    const added = r.items.at(-1);
    assert.equal(ITEMS[added.type].kind, 'art');
    assert.equal(ITEMS[added.type].rarity, 2);
    assert.equal(ITEMS[added.type].tag, kit);
    assert.equal(E.validateRun(r), true);
  }
  // saber2 already owns its only saber rarity-2 art (saberbleed) -> falls back to any rarity-2 art (ironpalm)
  const elderFallback = makeEventRun('elder', 1, { kit: 'saber2', hp: 100 });
  assert.equal(E.chooseEvent(elderFallback, 'carry'), true);
  assert.equal(elderFallback.items.at(-1).type, 'ironpalm');
  // When both family and any rarity-2 arts are already owned -> still enabled, grants a rarity-2 art
  const elderAllOwned = makeEventRun('elder', 1, { kit: 'saber2', hp: 100 });
  E.addItem(elderAllOwned, 'ironpalm');
  assert.equal(E.chooseEvent(elderAllOwned, 'carry'), true);
  assert.equal(ITEMS[elderAllOwned.items.at(-1).type].kind, 'art');
  assert.equal(ITEMS[elderAllOwned.items.at(-1).type].rarity, 2);
  // elder medicine: rejected without medicine, succeeds with medicine
  const elderNoMed = makeEventRun('elder', 1, { hp: 100 });
  elderNoMed.items = elderNoMed.items.filter((i) => i.type !== 'medicine');
  assert.equal(E.chooseEvent(elderNoMed, 'medicine'), false);
  const elderWithMed = makeEventRun('elder', 1, { hp: 100 });
  const medCountBefore = elderWithMed.items.filter((i) => i.type === 'medicine').length;
  assert.equal(E.chooseEvent(elderWithMed, 'medicine'), true);
  assert.equal(elderWithMed.items.filter((i) => i.type === 'medicine').length, medCountBefore - 1);
  assert.equal(elderWithMed.maxHp, 152);
  assert.equal(elderWithMed.hp, 112);
  assert.equal(E.validateRun(elderWithMed), true);

  // 2. gamble: bet20 & bet40 share one single roll, win/lose both tested, gold checks enforced
  const gWin20 = makeEventRun('gamble', 1, { desiredOutcome: 'win', choiceId: 'bet20', gold: 50 });
  const gWin40 = structuredClone(gWin20);
  assert.equal(E.chooseEvent(gWin20, 'bet20'), true);
  assert.equal(gWin20.event.resolved.outcome, 'win');
  assert.equal(gWin20.gold, 50 - 20 + 45);
  assert.equal(E.chooseEvent(gWin40, 'bet40'), true);
  assert.equal(gWin40.event.resolved.outcome, 'win');
  assert.equal(gWin40.gold, 50 - 40 + 90);

  const gLose20 = makeEventRun('gamble', 1, { desiredOutcome: 'lose', choiceId: 'bet20', gold: 50 });
  const gLose40 = structuredClone(gLose20);
  assert.equal(E.chooseEvent(gLose20, 'bet20'), true);
  assert.equal(gLose20.event.resolved.outcome, 'lose');
  assert.equal(gLose20.gold, 30);
  assert.equal(E.chooseEvent(gLose40, 'bet40'), true);
  assert.equal(gLose40.event.resolved.outcome, 'lose');
  assert.equal(gLose40.gold, 10);

  const gPoor = makeEventRun('gamble', 1, { gold: 19 });
  assert.equal(E.chooseEvent(gPoor, 'bet20'), false);
  assert.equal(E.chooseEvent(gPoor, 'bet40'), false);
  gPoor.gold = 39;
  assert.equal(E.chooseEvent(gPoor, 'bet40'), false);
  assert.equal(E.chooseEvent(gPoor, 'bet20'), true);

  // 3. rusty: take rustyblade, scrap +8 gold
  const rustyTake = makeEventRun('rusty', 1);
  assert.equal(E.chooseEvent(rustyTake, 'take'), true);
  const blade = rustyTake.items.at(-1);
  assert.equal(blade.type, 'rustyblade');
  assert.equal(blade.wins, 0);
  assert.equal(E.inBag(blade), false);
  assert.equal(E.validateRun(rustyTake), true);
  const rustyScrap = makeEventRun('rusty', 4, { gold: 12 });
  assert.equal(E.chooseEvent(rustyScrap, 'scrap'), true);
  assert.equal(rustyScrap.gold, 20);

  // 4. smith: forge lowest-level weapon (25g) & buy stone (10g)
  const smithLow = makeEventRun('smith', 1, { gold: 24 });
  assert.equal(E.chooseEvent(smithLow, 'forge'), false);
  const smithMaxed = makeEventRun('smith', 1, { gold: 50 });
  for (const i of smithMaxed.items) if (ITEMS[i.type].kind === 'weapon') i.level = 3;
  assert.equal(E.chooseEvent(smithMaxed, 'forge'), false);
  const smithOk = makeEventRun('smith', 1, { gold: 40 });
  const w1 = smithOk.items.find((i) => ITEMS[i.type].kind === 'weapon');
  w1.level = 2;
  const w2 = E.addItem(smithOk, 'saber');
  w2.level = 1;
  assert.equal(E.chooseEvent(smithOk, 'forge'), true);
  assert.equal(smithOk.gold, 15);
  assert.equal(w1.level, 2);
  assert.equal(w2.level, 2);
  assert.equal(E.validateRun(smithOk), true);
  const smithStoneFail = makeEventRun('smith', 1, { gold: 9 });
  assert.equal(E.chooseEvent(smithStoneFail, 'stone'), false);
  const smithStoneOk = makeEventRun('smith', 1, { gold: 10 });
  assert.equal(E.chooseEvent(smithStoneOk, 'stone'), true);
  assert.equal(smithStoneOk.gold, 0);
  assert.equal(smithStoneOk.items.at(-1).type, 'stone');

  // 5. shrine: incense (10g -> maxHp+10, hp+10), chest (60% support2 / 40% hp-22)
  const shrineNoGold = makeEventRun('shrine', 1, { gold: 9 });
  assert.equal(E.chooseEvent(shrineNoGold, 'incense'), false);
  const shrineIncense = makeEventRun('shrine', 1, { gold: 10, hp: 90 });
  assert.equal(E.chooseEvent(shrineIncense, 'incense'), true);
  assert.equal(shrineIncense.gold, 0);
  assert.equal(shrineIncense.maxHp, 150);
  assert.equal(shrineIncense.hp, 100);

  const shrineWin = makeEventRun('shrine', 1, { desiredOutcome: 'win', choiceId: 'chest', hp: 100 });
  const lenBefore = shrineWin.items.length;
  assert.equal(E.chooseEvent(shrineWin, 'chest'), true);
  assert.equal(shrineWin.event.resolved.outcome, 'win');
  assert.equal(shrineWin.hp, 100);
  assert.equal(shrineWin.items.length, lenBefore + 1);
  const supportGain = shrineWin.items.at(-1);
  assert.equal(ITEMS[supportGain.type].kind, 'support');
  assert.equal(ITEMS[supportGain.type].rarity, 2);
  assert.equal(Boolean(ITEMS[supportGain.type].enemyOnly || ITEMS[supportGain.type].eventOnly), false);
  // Fallback when all 8 tier-2 supports are owned
  const shrineAllOwned = makeEventRun('shrine', 1, { desiredOutcome: 'win', choiceId: 'chest' });
  for (const d of Object.values(ITEMS).filter((x) => x.kind === 'support' && x.rarity === 2 && !x.enemyOnly && !x.eventOnly))
    E.addItem(shrineAllOwned, d.id);
  assert.equal(E.chooseEvent(shrineAllOwned, 'chest'), true);
  assert.equal(ITEMS[shrineAllOwned.items.at(-1).type].kind, 'support');
  assert.equal(ITEMS[shrineAllOwned.items.at(-1).type].rarity, 2);

  const shrineLose = makeEventRun('shrine', 1, { desiredOutcome: 'lose', choiceId: 'chest', hp: 100 });
  const loseLenBefore = shrineLose.items.length;
  assert.equal(E.chooseEvent(shrineLose, 'chest'), true);
  assert.equal(shrineLose.event.resolved.outcome, 'lose');
  assert.equal(shrineLose.hp, 78);
  assert.equal(shrineLose.items.length, loseLenBefore);

  // 6. herbalist: heal (15g -> 40% maxHp) & carry (hp-10 -> medicine + antidote)
  const herbPoor = makeEventRun('herbalist', 1, { gold: 14, hp: 50 });
  assert.equal(E.chooseEvent(herbPoor, 'heal'), false);
  const herbHeal = makeEventRun('herbalist', 1, { gold: 15, hp: 50 });
  assert.equal(E.chooseEvent(herbHeal, 'heal'), true);
  assert.equal(herbHeal.gold, 0);
  assert.equal(herbHeal.hp, 50 + Math.ceil(140 * 0.4));
  const herbCarry = makeEventRun('herbalist', 1, { hp: 80 });
  assert.equal(E.chooseEvent(herbCarry, 'carry'), true);
  assert.equal(herbCarry.hp, 70);
  assert.deepEqual(
    herbCarry.items.slice(-2).map((i) => i.type),
    ['medicine', 'antidote'],
  );

  // 7. hermit: lesson (maxHp-12, clamp hp, lowest art +1) & breathe (20g -> maxHp+16, hp+16)
  const hermitNoArt = makeEventRun('hermit', 1);
  hermitNoArt.items = hermitNoArt.items.filter((i) => ITEMS[i.type].kind !== 'art');
  assert.equal(E.chooseEvent(hermitNoArt, 'lesson'), false);
  const hermitMaxArt = makeEventRun('hermit', 1);
  for (const i of hermitMaxArt.items) if (ITEMS[i.type].kind === 'art') i.level = 3;
  assert.equal(E.chooseEvent(hermitMaxArt, 'lesson'), false);
  const hermitOk = makeEventRun('hermit', 1, { hp: 140 });
  const art1 = hermitOk.items.find((i) => ITEMS[i.type].kind === 'art');
  art1.level = 2;
  const art2 = E.addItem(hermitOk, 'cloudstep');
  assert.equal(E.chooseEvent(hermitOk, 'lesson'), true);
  assert.equal(hermitOk.maxHp, 128);
  assert.equal(hermitOk.hp, 128);
  assert.equal(art1.level, 2);
  assert.equal(art2.level, 1);
  assert.equal(E.validateRun(hermitOk), true);
  const hermitPoor = makeEventRun('hermit', 1, { gold: 19 });
  assert.equal(E.chooseEvent(hermitPoor, 'breathe'), false);
  const hermitBreathe = makeEventRun('hermit', 1, { gold: 25, hp: 100 });
  assert.equal(E.chooseEvent(hermitBreathe, 'breathe'), true);
  assert.equal(hermitBreathe.gold, 5);
  assert.equal(hermitBreathe.maxHp, 156);
  assert.equal(hermitBreathe.hp, 116);

  // 8. cart: search (2 distinct 1~2 tier consumables + 30% ambush hp-15)
  const cartWin = makeEventRun('cart', 1, { desiredOutcome: 'win', choiceId: 'search', hp: 100 });
  assert.equal(E.chooseEvent(cartWin, 'search'), true);
  assert.equal(cartWin.event.resolved.outcome, 'win');
  assert.equal(cartWin.hp, 100);
  const gainedWin = cartWin.items.slice(-2).map((i) => i.type);
  assert.notEqual(gainedWin[0], gainedWin[1]);
  for (const t of gainedWin) {
    assert.equal(ITEMS[t].kind, 'consumable');
    assert.ok(ITEMS[t].rarity >= 1 && ITEMS[t].rarity <= 2);
  }
  const cartLose = makeEventRun('cart', 1, { desiredOutcome: 'lose', choiceId: 'search', hp: 100 });
  assert.equal(E.chooseEvent(cartLose, 'search'), true);
  assert.equal(cartLose.event.resolved.outcome, 'lose');
  assert.equal(cartLose.hp, 85);
  const gainedLose = cartLose.items.slice(-2).map((i) => i.type);
  assert.notEqual(gainedLose[0], gainedLose[1]);
  for (const t of gainedLose) {
    assert.equal(ITEMS[t].kind, 'consumable');
    assert.ok(ITEMS[t].rarity >= 1 && ITEMS[t].rarity <= 2);
  }

  // 9. blackmarket (minStage 4): buy (30g -> tier3, family art prioritized) & blood (maxHp-15 -> gold+35)
  const bmPoor = makeEventRun('blackmarket', 4, { gold: 29 });
  assert.equal(E.chooseEvent(bmPoor, 'buy'), false);
  const bmSaber = makeEventRun('blackmarket', 4, { kit: 'saber', gold: 35 });
  assert.equal(E.chooseEvent(bmSaber, 'buy'), true);
  assert.equal(bmSaber.gold, 5);
  assert.equal(bmSaber.items.at(-1).type, 'saberexecute');
  const bmSword = makeEventRun('blackmarket', 7, { kit: 'sword', gold: 30 });
  assert.equal(E.chooseEvent(bmSword, 'buy'), true);
  assert.equal(bmSword.gold, 0);
  assert.equal(ITEMS[bmSword.items.at(-1).type].rarity, 3);
  assert.equal(ITEMS[bmSword.items.at(-1).type].tag, 'any');
  // Fallback when all tier-3 items are already owned
  const bmAllOwned = makeEventRun('blackmarket', 4, { kit: 'spear', gold: 30 });
  for (const d of Object.values(ITEMS).filter((x) => x.rarity === 3 && !x.enemyOnly && !x.eventOnly))
    E.addItem(bmAllOwned, d.id);
  assert.equal(E.chooseEvent(bmAllOwned, 'buy'), true);
  assert.equal(ITEMS[bmAllOwned.items.at(-1).type].rarity, 3);

  const bmBlood = makeEventRun('blackmarket', 4, { gold: 10, hp: 140 });
  assert.equal(E.chooseEvent(bmBlood, 'blood'), true);
  assert.equal(bmBlood.maxHp, 125);
  assert.equal(bmBlood.hp, 125);
  assert.equal(bmBlood.gold, 45);
  assert.equal(E.validateRun(bmBlood), true);

  // 10. spar: accept (hp-25 -> gold+30, maxHp+6 without healing current hp)
  const sparAccept = makeEventRun('spar', 1, { gold: 20, hp: 100 });
  assert.equal(E.chooseEvent(sparAccept, 'accept'), true);
  assert.equal(sparAccept.hp, 75);
  assert.equal(sparAccept.gold, 50);
  assert.equal(sparAccept.maxHp, 146);
  assert.equal(E.validateRun(sparAccept), true);

  // All 10 events allow 'pass' with zero state delta
  for (const ev of Object.values(EVENTS)) {
    const stage = ev.minStage ?? 1;
    const r = makeEventRun(ev.id, stage, { gold: 33, hp: 77 });
    const itemsBefore = r.items.length;
    assert.equal(E.chooseEvent(r, 'pass'), true, ev.id);
    assert.equal(r.gold, 33);
    assert.equal(r.hp, 77);
    assert.equal(r.maxHp, 140);
    assert.equal(r.items.length, itemsBefore);
    assert.deepEqual(r.event.resolved, { choice: 'pass', outcome: null });
    assert.deepEqual(r.eventLog.at(-1), { stage, id: ev.id, choice: 'pass', outcome: null });
    assert.equal(E.leaveEvent(r), true);
    assert.equal(r.phase, 'fork');
    assert.equal(r.event, null);
    assert.equal(E.chooseRoad(r, 'main'), true);
    assert.equal(r.phase, 'prepare');
  }
});

test('reloading the same save before choosing produces the exact same event and probabilistic outcome', () => {
  for (const [id, choiceId, desiredOutcome] of [
    ['gamble', 'bet20', 'win'],
    ['gamble', 'bet20', 'lose'],
    ['shrine', 'chest', 'win'],
    ['shrine', 'chest', 'lose'],
    ['cart', 'search', 'win'],
    ['cart', 'search', 'lose'],
  ]) {
    const original = makeEventRun(id, 1, { desiredOutcome, choiceId, gold: 50, hp: 100 });
    const saved = JSON.stringify(original);
    const copyA = E.migrateRun(JSON.parse(saved)),
      copyB = E.migrateRun(JSON.parse(saved));
    assert.ok(copyA && copyB);
    assert.equal(E.chooseEvent(copyA, choiceId), true);
    assert.equal(E.chooseEvent(copyB, choiceId), true);
    assert.deepEqual(copyA.event, copyB.event);
    assert.equal(copyA.gold, copyB.gold);
    assert.equal(copyA.hp, copyB.hp);
    assert.deepEqual(
      copyA.items.map((i) => i.type),
      copyB.items.map((i) => i.type),
    );
  }
});

test('rustyblade evolves into each family tier-2 weapon after 3 bag wins, ignores storage/defeat, and sells for 2', () => {
  const expected = {
    sword: 'moonblade',
    saber: 'bloodsaber',
    spear: 'dragonlance',
    dart: 'needles',
    fist: 'jadeglove',
  };
  for (const kit of Object.keys(KITS)) {
    const r = E.createRun(kit, 11);
    while (r.phase === 'story') E.advanceStory(r);
    const rusty = E.addItem(r, 'rustyblade');
    assert.equal(rusty.wins, 0);
    assert.equal(E.autoPlace(r, rusty.uid), true, `place rustyblade for ${kit}`);
    assert.equal(E.buildStats(r).inactive.some((i) => i.uid === rusty.uid), false);
    assert.equal(E.validateRun(r), true);
    for (let win = 1; win <= 2; win++) {
      winOneBattle(r);
      assert.equal(r.items.find((i) => i.uid === rusty.uid)?.wins, win);
      assert.equal(E.validateRun(r), true);
      r.stage++;
      r.battle = null;
      r.phase = 'prepare';
    }
    winOneBattle(r);
    assert.equal(
      r.items.some((i) => i.type === 'rustyblade'),
      false,
      `${kit} rustyblade should be removed`,
    );
    const evolved = r.items.at(-1);
    assert.equal(evolved.type, expected[kitBase(kit)], `${kit} -> ${expected[kitBase(kit)]}`);
    assert.equal(E.inBag(evolved), false, 'evolved weapon enters storage via addItem');
    assert.equal(E.validateRun(r), true);
  }

  // Storage (off-board) wins do not count
  const stowedRun = E.createRun('sword', 12);
  while (stowedRun.phase === 'story') E.advanceStory(stowedRun);
  const stowedBlade = E.addItem(stowedRun, 'rustyblade');
  assert.equal(E.inBag(stowedBlade), false);
  for (let n = 0; n < 3; n++) {
    winOneBattle(stowedRun);
    assert.equal(stowedBlade.wins, 0);
    stowedRun.stage++;
    stowedRun.battle = null;
    stowedRun.phase = 'prepare';
  }
  assert.equal(
    stowedRun.items.some((i) => i.uid === stowedBlade.uid),
    true,
  );

  // Defeat does not increment wins
  const defeatRun = E.createRun('sword', 13);
  while (defeatRun.phase === 'story') E.advanceStory(defeatRun);
  const defeatBlade = E.addItem(defeatRun, 'rustyblade');
  assert.equal(E.autoPlace(defeatRun, defeatBlade.uid), true);
  for (const i of defeatRun.items.filter((x) => ITEMS[x.type].kind === 'consumable'))
    E.moveItem(defeatRun, i.uid, null, null);
  defeatRun.hp = 1;
  defeatRun.battle = E.simulate(defeatRun);
  assert.equal(defeatRun.battle.status, 'lost');
  assert.equal(E.settleBattle(defeatRun), true);
  assert.equal(defeatBlade.wins, 0);

  // Sell price is exactly 2 gold
  const sellRun = E.createRun('sword', 14);
  sellRun.phase = 'prepare';
  const sellBlade = E.addItem(sellRun, 'rustyblade');
  const goldBefore = sellRun.gold;
  assert.equal(E.sellItem(sellRun, sellBlade.uid), true);
  assert.equal(sellRun.gold, goldBefore + 2);
});

test('HP loss from events never kills the player (minimum 1 HP)', () => {
  const cases = [
    ['elder', 1, 'carry', undefined],
    ['shrine', 1, 'chest', 'lose'],
    ['herbalist', 1, 'carry', undefined],
    ['cart', 1, 'search', 'lose'],
    ['spar', 1, 'accept', undefined],
  ];
  for (const [id, stage, choiceId, desiredOutcome] of cases) {
    for (const startHp of [5, 1]) {
      const r = makeEventRun(id, stage, { desiredOutcome, choiceId, hp: startHp });
      assert.equal(E.chooseEvent(r, choiceId), true, `${id}.${choiceId} at hp=${startHp}`);
      assert.equal(r.hp, 1, `${id}.${choiceId} must clamp HP to 1`);
      assert.equal(E.validateRun(r), true);
    }
  }
});

test('legacy 1.12.0 saves pass migration/validation while tampered events, logs, maxHp, and rustyblade wins fail', () => {
  // Legacy save without event or eventLog fields
  const legacy = E.createRun('dart', 88);
  delete legacy.event;
  delete legacy.eventLog;
  const migrated = E.migrateRun(structuredClone(legacy));
  assert.ok(migrated);
  assert.equal(E.validateRun(migrated), true);

  // Valid maxHp bounds from events + rests
  const minHpRun = E.createRun('sword', 5);
  minHpRun.maxHp = 113;
  minHpRun.hp = 113;
  assert.equal(E.validateRun(minHpRun), true);
  minHpRun.maxHp = 112;
  minHpRun.hp = 112;
  assert.equal(E.validateRun(minHpRun), false);

  const maxHpRun = E.createRun('sword', 5);
  maxHpRun.maxHp = 232;
  maxHpRun.hp = 232;
  assert.equal(E.validateRun(maxHpRun), true);
  maxHpRun.maxHp = 233;
  maxHpRun.hp = 232;
  assert.equal(E.validateRun(maxHpRun), false);

  // Tampered event saves rejected
  const validEv = makeEventRun('gamble', 1, { desiredOutcome: 'lose', choiceId: 'bet20', gold: 50 });
  const wrongId = structuredClone(validEv);
  wrongId.event.id = 'elder';
  assert.equal(E.validateRun(wrongId), false);

  const unknownId = structuredClone(validEv);
  unknownId.event.id = 'bogus';
  assert.equal(E.validateRun(unknownId), false);

  const badStage = structuredClone(validEv);
  badStage.stage = 2;
  badStage.event.stage = 2;
  assert.equal(E.validateRun(badStage), false);

  const unknownChoice = structuredClone(validEv);
  unknownChoice.event.resolved = { choice: 'cheat', outcome: null };
  assert.equal(E.validateRun(unknownChoice), false);

  const forgedOutcome = structuredClone(validEv);
  forgedOutcome.event.resolved = { choice: 'bet20', outcome: 'win' };
  assert.equal(E.validateRun(forgedOutcome), false);

  const nonNullOutsideEvent = E.createRun('sword', 9);
  nonNullOutsideEvent.phase = 'prepare';
  nonNullOutsideEvent.event = { id: E.eventForStage(nonNullOutsideEvent, 1), stage: 1, resolved: null };
  assert.equal(E.validateRun(nonNullOutsideEvent), false);

  const forgedLog = E.createRun('sword', validEv.seed);
  forgedLog.stage = 4;
  forgedLog.phase = 'prepare';
  forgedLog.eventLog = [{ stage: 1, id: 'gamble', choice: 'bet20', outcome: 'win' }];
  assert.equal(E.validateRun(forgedLog), false);

  // Tampered rustyblade wins rejected
  for (const badWins of [-1, 3, 1.5, '1', undefined, NaN]) {
    const r = E.createRun('sword', 10);
    const blade = E.addItem(r, 'rustyblade');
    blade.wins = badWins;
    assert.equal(E.validateRun(r), false, `wins=${String(badWins)} should be rejected`);
  }
  const spuriousWins = E.createRun('sword', 10);
  spuriousWins.items[0].wins = 1;
  assert.equal(E.validateRun(spuriousWins), false);
});

test('UI flows from battle 1 reward into event screen, shows vitals/disabled options, resolves, reloads, and continues to prepare', () => {
  const seed = findSeedForEvent('smith', 1);
  const h = uiHarness(new Map(), seed);
  h.click({ action: 'new' });
  h.click({ kit: 'sword' });
  h.click({ action: 'skip-story' });
  assert.equal(h.state().phase, 'prepare');
  h.click({ action: 'fight' });
  h.advanceUntil(() => h.state().phase === 'reward');
  const firstReward = E.rewardChoices(h.state())[0];
  h.click({ reward: firstReward });

  // Landed on stage 1 event (smith)
  assert.equal(h.state().phase, 'event');
  assert.equal(h.state().stage, 1);
  assert.equal(h.state().event.id, 'smith');
  assert.match(h.app.innerHTML, /길 위의 기연/);
  assert.match(h.app.innerHTML, /떠돌이 대장장이/);
  assert.match(h.app.innerHTML, /기혈/);
  assert.match(h.app.innerHTML, /은전/);
  assert.ok(h.button({ eventChoice: 'forge' }));
  assert.ok(h.button({ eventChoice: 'stone' }));
  assert.ok(h.button({ eventChoice: 'pass' }));

  // Verify insufficient gold disables expensive choice
  const poorRun = h.state();
  poorRun.gold = 5;
  const hPoor = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(poorRun)]]), seed);
  hPoor.click({ action: 'continue' });
  assert.equal(hPoor.button({ eventChoice: 'forge' }).disabled, true);
  assert.equal(hPoor.button({ eventChoice: 'stone' }).disabled, true);
  assert.equal(hPoor.button({ eventChoice: 'pass' }).disabled, false);

  // Choose stone on normal run -> result screen with "길을 재촉한다" button
  const goldBefore = h.state().gold;
  h.click({ eventChoice: 'stone' });
  assert.equal(h.state().phase, 'event');
  assert.deepEqual(h.state().event.resolved, { choice: 'stone', outcome: null });
  assert.equal(h.state().gold, goldBefore - 10);
  assert.equal(h.state().items.at(-1).type, 'stone');
  assert.match(h.app.innerHTML, /길을 재촉한다/);
  assert.match(h.app.innerHTML, /숫돌 획득/);

  // Reloading on result screen preserves result and still lets player continue
  const reload = uiHarness(h.storage, seed);
  reload.click({ action: 'continue' });
  assert.equal(reload.state().phase, 'event');
  assert.match(reload.app.innerHTML, /길을 재촉한다/);
  reload.click({ action: 'leave-event' });
  assert.equal(reload.state().phase, 'fork');
  assert.equal(reload.state().event, null);
  reload.click({ action: 'choose-road', road: 'main' });
  assert.equal(reload.state().phase, 'prepare');
  assert.equal(E.validateRun(reload.state()), true);

  // Rusty blade UI shows remaining wins and muted icon class, and is excluded from catalog
  const rustyRun = makeEventRun('rusty', 1);
  const hRusty = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(rustyRun)]]), rustyRun.seed);
  hRusty.click({ action: 'continue' });
  hRusty.click({ eventChoice: 'take' });
  hRusty.click({ action: 'leave-event' });
  hRusty.click({ action: 'choose-road', road: 'main' });
  const rustyItem = hRusty.state().items.find((i) => i.type === 'rustyblade');
  hRusty.click({ item: rustyItem.uid });
  assert.match(hRusty.app.innerHTML, /앞으로 3승/);
  hRusty.click({ action: 'autoplace' });
  assert.match(hRusty.app.innerHTML, /muted-art/);
  hRusty.click({ action: 'catalog' });
  const catalogHtml = hRusty.app.innerHTML.match(/<div class="catalog-grid">([\s\S]*?)<\/div><\/section>/)?.[1] || '';
  assert.equal((catalogHtml.match(/class="catalog-card"/g) || []).length, 60);
  assert.doesNotMatch(catalogHtml, /녹슨 검/);
  // Also verify "앞으로 2승" and "앞으로 1승" display as wins accrue
  const r2 = hRusty.state();
  r2.items.find((i) => i.type === 'rustyblade').wins = 1;
  const h2 = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(r2)]]), rustyRun.seed);
  h2.click({ action: 'continue' });
  h2.click({ item: rustyItem.uid });
  assert.match(h2.app.innerHTML, /앞으로 2승/);
  const r3 = h2.state();
  r3.items.find((i) => i.type === 'rustyblade').wins = 2;
  const h3 = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(r3)]]), rustyRun.seed);
  h3.click({ action: 'continue' });
  h3.click({ item: rustyItem.uid });
  assert.match(h3.app.innerHTML, /앞으로 1승/);
});
