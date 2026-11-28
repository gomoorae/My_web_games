import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { ITEMS, ENEMIES, KITS } from '../dist/data.mjs';
import { ENEMY_SIGNATURES } from '../dist/enemy-loadouts.mjs';
import {
  createRun,
  addItem,
  moveItem,
  canPlace,
  adjacent,
  buildStats,
  enemyLoadout,
  createBattle,
  tickBattle,
  rewardChoices,
  shopChoices,
  validateRun,
  migrateRun,
} from '../dist/engine.mjs';
import { renderReadOnlyBag } from '../dist/inventory-board.mjs';

const EXPECTED_SIGNATURES = [
  null,
  'commandtoken',
  'poison',
  'commandtoken',
  'armor',
  'executionwrit',
  'poison',
  'qidrainseal',
  'commandtoken',
  'sealedmanual',
];

function cleanRun(kit = 'sword', seed = 17) {
  const run = createRun(kit, seed);
  run.items = [];
  run.phase = 'prepare';
  return run;
}

function place(run, type, x, y, rot = 0) {
  const item = addItem(run, type);
  assert.ok(moveItem(run, item.uid, x, y, rot), `failed to place ${type} at ${x},${y}`);
  return item;
}

function isolateFighters(b) {
  for (const f of [b, b.rival]) {
    f.hp = f.maxHp = 10000;
    f.shield = 0;
    f.shieldPools = [];
    f.medicines = [];
    f.energy = 0;
    f.bonuses.dodge = 0;
    f.bonuses.armor = 0;
    f.bonuses.thorns = 0;
    f.bonuses.crit = 0;
    for (const a of [...f.weapons, ...f.arts]) {
      a.crit = 0;
      a.effectiveBonuses.crit = 0;
      a.effectiveBonuses.dodge = 0;
      a.effectiveBonuses.armor = 0;
    }
  }
  b.enemyHp = b.enemyMaxHp = 10000;
  b.enemyShield = 0;
  b.events = [];
  return b;
}

function makeLegacyCombatSave(stage, seed = 21) {
  const run = createRun('saber', seed);
  run.stage = stage;
  run.hp = 91;
  run.gold = 77;
  run.phase = 'combat';
  run.battle = createBattle(run);
  const legacyEnemyBag = {
    stage,
    seed: run.seed,
    cols: stage >= 7 ? 7 : 6,
    rows: stage >= 4 ? 7 : 6,
    items: [
      { uid: `e${stage + 1}-1`, type: 'sword', x: 2, y: 1, rot: 0, level: 0 },
      { uid: `e${stage + 1}-2`, type: 'swordbook', x: 0, y: 1, rot: 0, level: 0 },
    ],
    name: ENEMIES[stage].name,
    tag: 'sword',
    maxHp: run.battle.enemyMaxHp,
    style: '청강검 · 검 · 유운검법',
    occupied: 5,
  };
  const legacy = JSON.parse(JSON.stringify(run));
  const tmpRun = createRun('saber', seed);
  tmpRun.stage = 0;
  tmpRun.items = legacyEnemyBag.items.map((i, idx) => ({ ...i, uid: `i${idx + 1}` }));
  const tmpBattle = createBattle(tmpRun);
  const legacyRival = JSON.parse(JSON.stringify(tmpBattle));
  legacyRival.actor = 'enemy';
  legacyRival.hp = legacyRival.maxHp = legacyEnemyBag.maxHp;
  const remap = (uid) => (uid === 'i1' ? `e${stage + 1}-1` : uid === 'i2' ? `e${stage + 1}-2` : uid);
  legacyRival.weapon.uid = remap(legacyRival.weapon.uid);
  legacyRival.weapons.forEach((w) => (w.uid = remap(w.uid)));
  legacyRival.arts.forEach((a) => {
    a.uid = remap(a.uid);
    a.connectedWeaponUids = a.connectedWeaponUids.map(remap);
  });
  legacyRival.medicines = [];
  legacyRival.shieldPools = [];
  legacyRival.used = [];
  legacyRival.bonusSources = {};
  for (const a of [legacyRival.weapon, ...legacyRival.weapons, ...legacyRival.arts]) a.effectiveBonusSources = {};
  delete legacyRival.signatureVersion;
  delete legacyRival.signatures;
  delete legacyRival.awakened;
  delete legacy.battle.signatureVersion;
  delete legacy.battle.signatures;
  delete legacy.battle.awakened;
  legacy.battle.enemyLoadout = legacyEnemyBag;
  legacy.battle.rival = legacyRival;
  legacy.battle.enemyHp = legacyRival.hp;
  legacy.battle.enemyMaxHp = legacyRival.maxHp;
  legacy.battle.enemyShield = 0;
  legacy.battle.events = [];
  legacy.battle.eventId = 0;
  return legacy;
}

function uiHarness(storage = new Map(), seed = 1) {
  let now = 0;
  const nodes = new Map();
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
      this.classList = { add() {}, remove() {}, toggle() {} };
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
    append() {}
    appendChild(n) {
      return n;
    }
    remove() {}
    focus() {}
    setAttribute() {}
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
    createElement: () => new Element(),
    addEventListener() {},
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
    requestAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    queueMicrotask: (f) => f(),
    console,
  };
  vm.runInNewContext(readFileSync(new URL('../dist/game.js', import.meta.url), 'utf8'), context);
  const button = (dataset) => {
    const attrs = Object.entries(dataset).map(
      ([k, v]) => `data-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${v}"`,
    );
    const match = [...app.innerHTML.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].find((m) =>
      attrs.every((a) => m[1].includes(a)),
    );
    return match ? { dataset, disabled: /\bdisabled\b/.test(match[1]), closest() { return this; } } : null;
  };
  return {
    app,
    node: (s) => doc.querySelector(s),
    click(dataset) {
      const target = button(dataset);
      assert.ok(target, `missing button ${JSON.stringify(dataset)}`);
      app.listeners.click({ target });
    },
  };
}

test('enemy signature items and guaranteed supports are placed, active, unique, and deterministic across seeds 1..40 and stages 0..9', () => {
  assert.deepEqual(ENEMY_SIGNATURES, EXPECTED_SIGNATURES);
  for (const [id, icon, w, h] of [
    ['commandtoken', 60, 1, 1],
    ['executionwrit', 61, 1, 1],
    ['qidrainseal', 62, 1, 1],
    ['sealedmanual', 63, 2, 2],
  ]) {
    const d = ITEMS[id];
    assert.equal(d.kind, 'support');
    assert.equal(d.global, true);
    assert.equal(d.enemyOnly, true);
    assert.equal(d.price, 0);
    assert.equal(d.icon, icon);
    assert.equal(d.w, w);
    assert.equal(d.h, h);
  }
  for (let seed = 1; seed <= 40; seed++) {
    for (let stage = 0; stage < 10; stage++) {
      const run = createRun('sword', seed);
      run.stage = stage;
      const bag = enemyLoadout(run);
      const again = enemyLoadout({ seed, stage });
      assert.deepEqual(again, bag, `non-deterministic bag at seed=${seed} stage=${stage}`);
      const stats = buildStats(bag);
      assert.deepEqual(stats.errors, [], `errors at seed=${seed} stage=${stage}`);
      assert.equal(stats.inactive.length, 0, `inactive items at seed=${seed} stage=${stage}`);
      assert.ok(bag.items.every((i) => canPlace(bag, i.uid, i.x, i.y, i.rot)));
      const expected = EXPECTED_SIGNATURES[stage];
      assert.equal(bag.signature, expected, `signature mismatch at seed=${seed} stage=${stage}`);
      if (stage === 0) {
        assert.equal(bag.signature, null);
        assert.equal(
          bag.items.some((i) => ITEMS[i.type].enemyOnly),
          false,
        );
      } else {
        const matches = bag.items.filter((i) => i.type === expected);
        assert.equal(matches.length, 1, `expected exactly one ${expected} at seed=${seed} stage=${stage}`);
        assert.ok(stats.active.includes(matches[0].uid), `${expected} not active at seed=${seed} stage=${stage}`);
        if (expected === 'poison') {
          assert.ok(
            stats.weapons.some((w) => adjacent(matches[0], w)),
            `poison must touch a weapon at seed=${seed} stage=${stage}`,
          );
        }
      }
      const supports = bag.items.filter((i) => ITEMS[i.type].kind === 'support');
      const baseBudget = (stage < 2 ? 0 : stage < 5 ? 1 : stage < 8 ? 2 : 3) - (bag.equipmentTrade ? 1 : 0);
      const maxExpectedSupports = stage === 1 || stage === 9 ? baseBudget + 1 : baseBudget;
      assert.ok(
        supports.length <= maxExpectedSupports,
        `support budget exceeded at seed=${seed} stage=${stage}: ${supports.length} > ${maxExpectedSupports}`,
      );
    }
  }
});

test('commandtoken empowers only the 3rd, 6th, and 9th weapon attacks by the item multiplier with heavy telegraph', () => {
  const run = cleanRun('sword', 11);
  run.stage = 1;
  place(run, 'sword', 2, 1);
  const b = isolateFighters(createBattle(run));
  b.nextAttack = 9999;
  b.weaponReady = b.weaponReady.map(() => 9999);
  b.skillReady = b.skillReady.map(() => 9999);
  b.rival.skillReady = b.rival.skillReady.map(() => 9999);
  const weapon = b.rival.weapon;
  const baseDamage = weapon.damage * (1 + weapon.effectiveBonuses.damage + (weapon.level || 0) * 0.3);
  const heavyMult = ITEMS.commandtoken.heavyMultiplier;
  assert.equal(ITEMS.commandtoken.heavyEvery, 3);
  assert.equal(heavyMult, ITEMS.commandtoken.heavyMultiplier);
  let steps = 0;
  while (b.rival.attacks < 9 && steps++ < 4000) tickBattle(b);
  assert.equal(b.rival.attacks, 9);
  const attacks = b.events.filter((e) => e.actor === 'enemy' && e.effect === 'attack');
  const telegraphs = b.events.filter((e) => e.actor === 'enemy' && e.type === 'telegraph');
  assert.equal(attacks.length, 9);
  assert.equal(telegraphs.length, 9);
  for (let i = 0; i < 9; i++) {
    const isHeavy = (i + 1) % 3 === 0;
    const expectedDmg = baseDamage * (isHeavy ? heavyMult : 1);
    assert.ok(
      Math.abs(attacks[i].value - expectedDmg) < 1e-6,
      `attack #${i + 1} expected ${expectedDmg}, got ${attacks[i].value}`,
    );
    assert.equal(telegraphs[i].heavy, isHeavy, `telegraph #${i + 1} heavy flag`);
    assert.equal(
      telegraphs[i].text,
      isHeavy ? `${weapon.name} · 강공 준비` : `${weapon.name} · 공격 준비`,
      `telegraph #${i + 1} text`,
    );
  }

  // Symmetry + art independence: hero holding commandtoken gets 3rd/6th heavy attacks and telegraphs,
  // and casting martial arts does not trigger or shift the weapon attack cadence.
  const heroRun = cleanRun('sword', 19);
  place(heroRun, 'sword', 2, 1);
  place(heroRun, 'swordbook', 0, 1);
  place(heroRun, 'commandtoken', 0, 0);
  const hb = isolateFighters(createBattle(heroRun));
  hb.rival.nextAttack = 9999;
  hb.rival.weaponReady = hb.rival.weaponReady.map(() => 9999);
  hb.rival.skillReady = hb.rival.skillReady.map(() => 9999);
  hb.energy = 8;
  let hSteps = 0;
  while (hb.attacks < 6 && hSteps++ < 2000) tickBattle(hb);
  const heroAttacks = hb.events.filter((e) => e.actor === 'hero' && e.effect === 'attack');
  const heroTelegraphs = hb.events.filter((e) => e.actor === 'hero' && e.type === 'telegraph');
  assert.equal(heroAttacks.length, 6);
  assert.equal(heroTelegraphs.length, 2);
  assert.ok(heroTelegraphs.every((e) => e.heavy === true && e.text === '청강검 · 강공 준비'));
  assert.ok(hb.casts >= 1, 'martial art should have cast without disturbing heavy cadence');
  for (let i = 0; i < 6; i++) {
    const expectedDmg = ITEMS.sword.damage * ((i + 1) % 3 === 0 ? heavyMult : 1);
    assert.ok(Math.abs(heroAttacks[i].value - expectedDmg) < 1e-6, `hero attack #${i + 1}`);
  }
});

test('executionwrit amplifies weapon attacks and arts by 1.4x only when target HP is 35% or below', () => {
  const execMult = ITEMS.executionwrit.executeMultiplier;
  assert.equal(ITEMS.executionwrit.executeThreshold, 0.35);
  assert.equal(execMult, 1.4);

  function singleActionDamage(targetHpRatio, artType = null) {
    const run = cleanRun('sword', 23);
    place(run, 'sword', 2, 1);
    if (artType) place(run, artType, 3, 1, artType === 'swordpierce' ? 1 : 0);
    place(run, 'executionwrit', 0, 0);
    const b = isolateFighters(createBattle(run));
    b.rival.nextAttack = 9999;
    b.rival.weaponReady = b.rival.weaponReady.map(() => 9999);
    b.rival.skillReady = b.rival.skillReady.map(() => 9999);
    b.enemyHp = b.rival.hp = b.enemyMaxHp * targetHpRatio;
    if (artType) {
      b.nextAttack = b.weaponReady[0] = 9999;
      b.skillReady[0] = 0;
      b.energy = 8;
    } else {
      b.nextAttack = b.weaponReady[0] = 0;
      b.skillReady = b.skillReady.map(() => 9999);
    }
    tickBattle(b);
    const ev = b.events.find((e) => e.actor === 'hero' && e.effect === (artType ? 'skill' : 'attack'));
    assert.ok(ev);
    return ev.value;
  }

  assert.ok(Math.abs(singleActionDamage(0.36) - ITEMS.sword.damage) < 1e-6);
  assert.ok(Math.abs(singleActionDamage(0.35) - ITEMS.sword.damage * execMult) < 1e-6);
  assert.ok(Math.abs(singleActionDamage(0.2) - ITEMS.sword.damage * execMult) < 1e-6);

  const bookTotal = ITEMS.swordbook.damage * ITEMS.swordbook.hits;
  assert.ok(Math.abs(singleActionDamage(0.5, 'swordbook') - bookTotal) < 1e-6);
  assert.ok(Math.abs(singleActionDamage(0.35, 'swordbook') - bookTotal * execMult) < 1e-6);

  // Built-in execute on swordpierce (1.5) multiplies with executionwrit (1.4)
  assert.ok(Math.abs(singleActionDamage(0.5, 'swordpierce') - ITEMS.swordpierce.damage) < 1e-6);
  assert.ok(
    Math.abs(singleActionDamage(0.35, 'swordpierce') - ITEMS.swordpierce.damage * ITEMS.swordpierce.execute * execMult) <
      1e-6,
  );
});

test('qidrainseal drains 1.5 energy on landed martial art hits without dropping below zero', () => {
  assert.equal(ITEMS.qidrainseal.qiDrain, 1.5);
  const run = cleanRun('sword', 5);
  run.stage = 7;
  place(run, 'sword', 2, 1);
  const b = isolateFighters(createBattle(run));
  assert.ok(b.enemyLoadout.items.some((i) => i.type === 'qidrainseal'));
  b.nextAttack = b.weaponReady[0] = 9999;
  b.rival.nextAttack = 9999;
  b.rival.weaponReady = b.rival.weaponReady.map(() => 9999);
  b.energy = 4;
  b.rival.energy = b.rival.maxEnergy;
  b.rival.skillReady[0] = 0;
  tickBattle(b);
  assert.ok(Math.abs(b.energy - 2.5) < 1e-6, `expected hero energy 2.5, got ${b.energy}`);
  const drainEvents = b.events.filter((e) => e.text === '흡공부 · 내공 소모');
  assert.equal(drainEvents.length, 1);
  assert.equal(drainEvents[0].actor, 'enemy');
  assert.equal(drainEvents[0].target, 'hero');
  assert.equal(drainEvents[0].value, 1.5);

  // Clamps at 0 without going negative
  b.energy = 0.8;
  b.rival.energy = b.rival.maxEnergy;
  b.rival.skillReady[0] = 0;
  tickBattle(b);
  assert.equal(b.energy, 0);

  // Weapon attacks do not drain energy
  b.energy = 5;
  b.rival.skillReady = b.rival.skillReady.map(() => 9999);
  b.rival.nextAttack = b.rival.weaponReady[0] = 0;
  tickBattle(b);
  assert.equal(b.energy, 5);

  // Symmetry: hero holding qidrainseal drains enemy energy on art hit
  const heroRun = cleanRun('sword', 13);
  place(heroRun, 'sword', 2, 1);
  place(heroRun, 'swordbook', 0, 1);
  place(heroRun, 'qidrainseal', 0, 0);
  const hb = isolateFighters(createBattle(heroRun));
  hb.nextAttack = hb.weaponReady[0] = 9999;
  hb.rival.nextAttack = hb.rival.weaponReady[0] = 9999;
  hb.rival.energy = 3;
  hb.energy = hb.maxEnergy;
  hb.skillReady[0] = 0;
  tickBattle(hb);
  assert.ok(Math.abs(hb.rival.energy - 1.5) < 1e-6);
  assert.ok(Math.abs(hb.enemyEnergy - 1.5) < 1e-6);
  assert.ok(hb.events.some((e) => e.actor === 'hero' && e.text === '흡공부 · 내공 소모'));
});

test('sealedmanual is inert above 50% HP, awakens once at or below 50%, is item-driven, and survives JSON save/restore and re-hydration', () => {
  assert.equal(ITEMS.sealedmanual.awakenThreshold, 0.5);
  assert.deepEqual(ITEMS.sealedmanual.awakenBonuses, { speed: 0.2, damage: 0.1 });
  assert.equal(ITEMS.sealedmanual.awakenFullEnergy, true);

  const run = cleanRun('sword', 7);
  run.stage = 9;
  place(run, 'sword', 2, 1);
  run.phase = 'combat';
  run.battle = createBattle(run);
  const b = run.battle;
  const manualItem = b.enemyLoadout.items.find((i) => i.type === 'sealedmanual');
  assert.ok(manualItem);

  const baseSpeed = b.rival.bonuses.speed;
  const baseDamage = b.rival.bonuses.damage;
  const baseWeaponSpeed = b.rival.weapon.effectiveBonuses.speed;
  const baseWeaponDamage = b.rival.weapon.effectiveBonuses.damage;

  // Above 50% HP: inert
  b.shield = 100000;
  b.nextAttack = b.weaponReady[0] = 9999;
  b.enemyHp = b.rival.hp = Math.ceil(b.enemyMaxHp * 0.51);
  b.rival.energy = 1;
  tickBattle(b);
  assert.equal(b.enemyPhase, 1);
  assert.deepEqual(b.rival.awakened, []);
  assert.equal(b.rival.bonuses.speed, baseSpeed);
  assert.equal(b.rival.bonuses.damage, baseDamage);
  assert.equal(b.events.filter((e) => e.type === 'phase').length, 0);

  // Drop to 50% HP: awakens once with +25% speed, +25% damage, full energy, phase event
  b.enemyHp = b.rival.hp = b.enemyMaxHp * 0.5;
  b.rival.energy = 0;
  b.rival.skillReady = b.rival.skillReady.map(() => 9999);
  tickBattle(b);
  assert.equal(b.enemyPhase, 2);
  assert.deepEqual(b.rival.awakened, [manualItem.uid]);
  assert.ok(Math.abs(b.rival.bonuses.speed - (baseSpeed + ITEMS.sealedmanual.awakenBonuses.speed)) < 1e-6);
  assert.ok(Math.abs(b.rival.bonuses.damage - (baseDamage + ITEMS.sealedmanual.awakenBonuses.damage)) < 1e-6);
  assert.ok(Math.abs(b.rival.weapon.effectiveBonuses.speed - (baseWeaponSpeed + ITEMS.sealedmanual.awakenBonuses.speed)) < 1e-6);
  assert.ok(Math.abs(b.rival.weapon.effectiveBonuses.damage - (baseWeaponDamage + ITEMS.sealedmanual.awakenBonuses.damage)) < 1e-6);
  assert.equal(b.rival.energy, b.rival.maxEnergy);
  assert.equal(b.enemyEnergy, b.rival.maxEnergy);
  const phaseEvents = b.events.filter((e) => e.type === 'phase');
  assert.equal(phaseEvents.length, 1);
  assert.equal(phaseEvents[0].fx, 'boss-awaken');
  assert.equal(phaseEvents[0].text, '곽진 · 봉인된 비전이 깨어난다');

  // Healing above 50% and dropping again never awakens a second time
  b.enemyHp = b.rival.hp = b.enemyMaxHp * 0.8;
  b.rival.energy = 1;
  tickBattle(b);
  b.enemyHp = b.rival.hp = b.enemyMaxHp * 0.3;
  tickBattle(b);
  assert.equal(b.events.filter((e) => e.type === 'phase').length, 1);
  assert.ok(Math.abs(b.rival.bonuses.speed - (baseSpeed + ITEMS.sealedmanual.awakenBonuses.speed)) < 1e-6);
  assert.ok(Math.abs(b.rival.bonuses.damage - (baseDamage + ITEMS.sealedmanual.awakenBonuses.damage)) < 1e-6);

  // Restore via game's actual JSON -> migrateRun -> validateRun path
  assert.equal(validateRun(run), true);
  const saved = JSON.parse(JSON.stringify(run));
  const restored = migrateRun(saved);
  assert.ok(restored);
  assert.equal(validateRun(restored), true);
  assert.deepEqual(restored.battle.rival.awakened, [manualItem.uid]);
  assert.ok(Math.abs(restored.battle.rival.bonuses.speed - (baseSpeed + ITEMS.sealedmanual.awakenBonuses.speed)) < 1e-6);
  assert.ok(Math.abs(restored.battle.rival.bonuses.damage - (baseDamage + ITEMS.sealedmanual.awakenBonuses.damage)) < 1e-6);
  for (let n = 0; n < 80; n++) {
    tickBattle(run.battle);
    tickBattle(restored.battle);
  }
  assert.deepEqual(restored.battle, run.battle);
  assert.equal(restored.battle.events.filter((e) => e.type === 'phase').length, 1);

  // Also test re-hydration path (hydrateFighterBonuses via migrateRun)
  const rehydrateInput = JSON.parse(JSON.stringify(saved));
  for (const f of [rehydrateInput.battle, rehydrateInput.battle.rival]) {
    delete f.itemBonusVersion;
    for (const a of [f.weapon, ...f.weapons, ...f.arts, ...f.medicines]) {
      delete a.effectiveBonuses;
      delete a.effectiveBonusSources;
    }
  }
  const rehydrated = migrateRun(rehydrateInput);
  assert.ok(rehydrated);
  assert.equal(validateRun(rehydrated), true);
  assert.deepEqual(rehydrated.battle.rival.awakened, [manualItem.uid]);
  assert.ok(Math.abs(rehydrated.battle.rival.bonuses.speed - (baseSpeed + ITEMS.sealedmanual.awakenBonuses.speed)) < 1e-6);
  assert.ok(Math.abs(rehydrated.battle.rival.bonuses.damage - (baseDamage + ITEMS.sealedmanual.awakenBonuses.damage)) < 1e-6);
  assert.ok(Math.abs(rehydrated.battle.rival.weapon.effectiveBonuses.speed - (baseWeaponSpeed + ITEMS.sealedmanual.awakenBonuses.speed)) < 1e-6);
  assert.ok(Math.abs(rehydrated.battle.rival.weapon.effectiveBonuses.damage - (baseWeaponDamage + ITEMS.sealedmanual.awakenBonuses.damage)) < 1e-6);

  // Item-driven, not stage-hardcoded: hero holding sealedmanual awakens and attacks faster & harder
  const heroRun = cleanRun('sword', 31);
  place(heroRun, 'sword', 2, 1);
  place(heroRun, 'sealedmanual', 0, 0);
  const hb = isolateFighters(createBattle(heroRun));
  hb.rival.nextAttack = hb.rival.weaponReady[0] = 9999;
  hb.hp = hb.maxHp * 0.5;
  hb.energy = 0;
  hb.nextAttack = hb.weaponReady[0] = 0;
  tickBattle(hb);
  assert.equal(hb.awakened.length, 1);
  assert.equal(hb.energy, hb.maxEnergy);
  const atk = hb.events.find((e) => e.actor === 'hero' && e.effect === 'attack');
  assert.ok(Math.abs(atk.value - ITEMS.sword.damage * (1 + ITEMS.sealedmanual.awakenBonuses.damage)) < 1e-6);
  assert.ok(Math.abs(hb.nextAttack - (hb.t + ITEMS.sword.interval / (1 + ITEMS.sealedmanual.awakenBonuses.speed))) < 1e-6);

  // Stage 9 without sealedmanual in signatures does NOT awaken
  const noManual = createBattle(run);
  noManual.shield = 100000;
  noManual.rival.signatures = [];
  noManual.enemyHp = noManual.rival.hp = noManual.enemyMaxHp * 0.4;
  tickBattle(noManual);
  assert.equal(noManual.enemyPhase, 1);
  assert.equal(noManual.events.filter((e) => e.type === 'phase').length, 0);
});

test('signature numeric tuning is read from data.mjs rather than hardcoded in engine.mjs', () => {
  const saved = {
    heavyEvery: ITEMS.commandtoken.heavyEvery,
    heavyMultiplier: ITEMS.commandtoken.heavyMultiplier,
    executeThreshold: ITEMS.executionwrit.executeThreshold,
    executeMultiplier: ITEMS.executionwrit.executeMultiplier,
    qiDrain: ITEMS.qidrainseal.qiDrain,
  };
  try {
    ITEMS.commandtoken.heavyEvery = 2;
    ITEMS.commandtoken.heavyMultiplier = 2.0;
    ITEMS.executionwrit.executeThreshold = 0.6;
    ITEMS.executionwrit.executeMultiplier = 1.5;
    ITEMS.qidrainseal.qiDrain = 2.5;

    const run = cleanRun('sword', 3);
    place(run, 'sword', 2, 1);
    place(run, 'swordbook', 0, 1);
    place(run, 'commandtoken', 0, 0);
    place(run, 'executionwrit', 1, 0);
    place(run, 'qidrainseal', 2, 0);
    const b = isolateFighters(createBattle(run));
    b.rival.nextAttack = b.rival.weaponReady[0] = 9999;
    b.rival.energy = 6;
    b.enemyHp = b.rival.hp = b.enemyMaxHp * 0.55;
    // Attack #1: execute applies (55% <= 60%), not heavy
    b.skillReady[0] = 9999;
    b.nextAttack = b.weaponReady[0] = 0;
    tickBattle(b);
    // Attack #2: both heavy (2.0) and execute (1.5) apply -> 3.0x
    b.nextAttack = b.weaponReady[0] = b.t;
    tickBattle(b);
    const attacks = b.events.filter((e) => e.actor === 'hero' && e.effect === 'attack');
    assert.ok(Math.abs(attacks[0].value - ITEMS.sword.damage * 1.5) < 1e-6);
    assert.ok(Math.abs(attacks[1].value - ITEMS.sword.damage * 2.0 * 1.5) < 1e-6);
    // Art drains 2.5 energy
    b.nextAttack = b.weaponReady[0] = 9999;
    b.energy = 8;
    b.skillReady[0] = b.t;
    tickBattle(b);
    assert.ok(Math.abs(b.rival.energy - 3.5) < 1e-6);
  } finally {
    Object.assign(ITEMS.commandtoken, { heavyEvery: saved.heavyEvery, heavyMultiplier: saved.heavyMultiplier });
    Object.assign(ITEMS.executionwrit, {
      executeThreshold: saved.executeThreshold,
      executeMultiplier: saved.executeMultiplier,
    });
    ITEMS.qidrainseal.qiDrain = saved.qiDrain;
  }
});

test('enemyOnly items never appear in rewardChoices, shopChoices, starter kits, title count, or catalog', () => {
  const enemyOnlyIds = new Set(Object.keys(ITEMS).filter((id) => ITEMS[id].enemyOnly));
  assert.deepEqual(enemyOnlyIds, new Set(['commandtoken', 'executionwrit', 'qidrainseal', 'sealedmanual']));
  for (const kit of Object.keys(KITS)) {
    const run = createRun(kit, 7);
    assert.equal(
      run.items.some((i) => enemyOnlyIds.has(i.type)),
      false,
    );
  }
  for (let seed = 1; seed <= 40; seed++) {
    for (let stage = 0; stage < 10; stage++) {
      const run = createRun('sword', seed);
      run.stage = stage;
      for (const id of rewardChoices(run)) assert.equal(enemyOnlyIds.has(id), false, `reward leaked ${id}`);
      for (let roll = 0; roll < 3; roll++) {
        run.shopRoll = roll;
        for (const id of shopChoices(run)) assert.equal(enemyOnlyIds.has(id), false, `shop leaked ${id}`);
      }
    }
  }
  // UI check: title shows 60 items and catalog excludes enemyOnly items across filters
  const h = uiHarness();
  assert.match(h.app.innerHTML, /60종 아이템/);
  h.click({ action: 'catalog' });
  assert.equal((h.app.innerHTML.match(/class="catalog-card"/g) || []).length, 60);
  for (const id of enemyOnlyIds) assert.equal(h.app.innerHTML.includes(ITEMS[id].name), false, `catalog leaked ${id}`);
  h.click({ filter: 'support' });
  for (const id of enemyOnlyIds)
    assert.equal(h.app.innerHTML.includes(ITEMS[id].name), false, `support catalog leaked ${id}`);
});

test('prepare screen displays enemy signature banner and enemy bag inspects enemyOnly items', () => {
  // Stage 0 has no signature line
  const r0 = createRun('sword', 12);
  r0.phase = 'prepare';
  r0.stage = 0;
  const h0 = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(r0)]]));
  h0.click({ action: 'continue' });
  assert.doesNotMatch(h0.app.innerHTML, /적 고유 기물:/);
  assert.doesNotMatch(h0.app.innerHTML, /적 핵심 장비:/);

  // Stages with enemyOnly items show "적 고유 기물:", guaranteed regular supports show "적 핵심 장비:"
  for (const [stage, expected] of [
    [1, 'commandtoken'],
    [2, 'poison'],
    [4, 'armor'],
    [5, 'executionwrit'],
    [6, 'poison'],
    [7, 'qidrainseal'],
    [9, 'sealedmanual'],
  ]) {
    const r = createRun('sword', 12);
    r.phase = 'prepare';
    r.stage = stage;
    const h = uiHarness(new Map([['last-delivery.run.v2', JSON.stringify(r)]]));
    h.click({ action: 'continue' });
    const sig = ITEMS[expected];
    const expectedLabel = sig.enemyOnly ? '적 고유 기물' : '적 핵심 장비';
    const wrongLabel = sig.enemyOnly ? '적 핵심 장비' : '적 고유 기물';
    assert.ok(
      h.app.innerHTML.includes(`${expectedLabel}: ${sig.name} — ${sig.short}`),
      `stage ${stage} missing ${expectedLabel} line`,
    );
    assert.equal(
      h.app.innerHTML.includes(`${wrongLabel}:`),
      false,
      `stage ${stage} should not display ${wrongLabel}`,
    );
    assert.ok(h.app.innerHTML.includes(ENEMIES[stage].hint), `stage ${stage} missing updated hint`);
    const bag = enemyLoadout(r);
    const sigItem = bag.items.find((i) => i.type === expected);
    assert.ok(sigItem);
    const bagHtml = renderReadOnlyBag(bag, buildStats(bag), { selectedUid: sigItem.uid });
    assert.ok(bagHtml.includes(`data-enemy-item="${sigItem.uid}"`));
    assert.ok(bagHtml.includes(sig.name));
    assert.ok(bagHtml.includes(sig.desc));
  }
});

test('1.11.0 in-combat saves without enemy signature items survive migration into preparation while corrupt saves are rejected', () => {
  for (const stage of [0, 1, 5, 7, 9]) {
    const legacy = makeLegacyCombatSave(stage, 21);
    assert.equal(validateRun(legacy), false, `stage ${stage} legacy combat should fail strict validateRun`);
    const migrated = migrateRun(legacy);
    assert.ok(migrated, `stage ${stage} legacy combat should migrate`);
    assert.equal(validateRun(migrated), true);
    assert.equal(migrated.phase, 'prepare');
    assert.equal(migrated.battle, null);
    assert.equal(migrated.stage, stage);
    assert.equal(migrated.hp, 91);
    assert.equal(migrated.gold, 77);
    assert.deepEqual(migrated.items, legacy.items);
  }

  // Non-combat 1.11.0 saves continue untouched
  for (const phase of ['prepare', 'shop', 'rest', 'reward']) {
    const saved = createRun('spear', 9);
    saved.stage = 5;
    saved.phase = phase;
    const restored = migrateRun(JSON.parse(JSON.stringify(saved)));
    assert.ok(restored);
    assert.equal(validateRun(restored), true);
    assert.equal(restored.phase, phase);
    assert.deepEqual(restored, saved);
  }

  // Corrupt saves and malformed signature/awakened metadata are still rejected
  const corruptLegacy = makeLegacyCombatSave(5, 21);
  corruptLegacy.battle.rival.weapon.damage = 99999;
  assert.equal(migrateRun(corruptLegacy), null);

  const current = createRun('sword', 7);
  current.stage = 9;
  current.phase = 'combat';
  current.battle = createBattle(current);
  assert.equal(validateRun(current), true);
  for (const mutate of [
    (r) => (r.battle.rival.signatureVersion = 99),
    (r) => (r.battle.rival.awakened = ['e10-999']),
    (r) => (r.battle.rival.awakened = [r.battle.rival.weapon.uid]),
    (r) => (r.battle.rival.awakened = [123]),
    (r) => (r.battle.rival.signatures = [null]),
  ]) {
    const bad = JSON.parse(JSON.stringify(current));
    mutate(bad);
    assert.equal(validateRun(bad), false);
    assert.equal(migrateRun(bad), null);
  }
});

test('multi-weapon commandtoken executes ready weapons in (weaponReady, index) order so telegraphed weapon delivers the heavy attack', () => {
  const run = cleanRun('sword', 41);
  const w0 = place(run, 'sword', 0, 0);
  const w1 = place(run, 'saber', 2, 0);
  place(run, 'commandtoken', 5, 0);
  const b = isolateFighters(createBattle(run));
  b.rival.nextAttack = 9999;
  b.rival.weaponReady = b.rival.weaponReady.map(() => 9999);
  b.rival.skillReady = b.rival.skillReady.map(() => 9999);

  // attacks=1, weaponReady=[4.04, 4.02]: weapon 0 gets heavy telegraph and must be the 3rd (heavy) attack
  b.t = 3.95;
  b.attacks = 1;
  b.weaponReady = [4.04, 4.02];
  b.nextAttack = 4.04;
  b.weaponTelegraphs = [false, false];
  b.events = [];

  tickBattle(b, 0.05); // t = 4.00: telegraph window (within 0.6s), neither attacks yet
  const telegraphs = b.events.filter((e) => e.actor === 'hero' && e.type === 'telegraph');
  assert.equal(telegraphs.length, 1);
  assert.equal(telegraphs[0].sourceUid, w0.uid);
  assert.equal(telegraphs[0].heavy, true);
  assert.equal(telegraphs[0].text, `${ITEMS.sword.name} · 강공 준비`);

  tickBattle(b, 0.05); // t = 4.05: both weapons ready on same tick; weapon 1 fires 2nd, weapon 0 fires 3rd (heavy)
  const attacks = b.events.filter((e) => e.actor === 'hero' && e.effect === 'attack');
  assert.equal(attacks.length, 2);
  assert.equal(attacks[0].sourceUid, w1.uid);
  assert.notEqual(attacks[0].heavy, true);
  assert.ok(Math.abs(attacks[0].value - ITEMS.saber.damage) < 1e-6);
  assert.equal(attacks[1].sourceUid, w0.uid);
  assert.equal(attacks[1].heavy, true);
  assert.ok(Math.abs(attacks[1].value - ITEMS.sword.damage * ITEMS.commandtoken.heavyMultiplier) < 1e-6);
  assert.equal(b.attacks, 3);

  // Tie-break on equal weaponReady: index 0 fires first (2nd), index 1 gets heavy telegraph and fires heavy (3rd)
  b.t = 7.95;
  b.attacks = 1;
  b.weaponReady = [8.03, 8.03];
  b.nextAttack = 8.03;
  b.weaponTelegraphs = [false, false];
  b.events = [];
  tickBattle(b, 0.05); // t = 8.00
  const tieTelegraphs = b.events.filter((e) => e.actor === 'hero' && e.type === 'telegraph');
  assert.equal(tieTelegraphs.length, 1);
  assert.equal(tieTelegraphs[0].sourceUid, w1.uid);
  assert.equal(tieTelegraphs[0].heavy, true);
  tickBattle(b, 0.05); // t = 8.05
  const tieAttacks = b.events.filter((e) => e.actor === 'hero' && e.effect === 'attack');
  assert.equal(tieAttacks.length, 2);
  assert.equal(tieAttacks[0].sourceUid, w0.uid);
  assert.notEqual(tieAttacks[0].heavy, true);
  assert.equal(tieAttacks[1].sourceUid, w1.uid);
  assert.equal(tieAttacks[1].heavy, true);
});

test('qidrainseal does not drain energy or emit a debuff event when a martial art kills the target', () => {
  const heroRun = cleanRun('sword', 17);
  place(heroRun, 'sword', 2, 1);
  place(heroRun, 'swordbook', 0, 1);
  place(heroRun, 'qidrainseal', 0, 0);
  const b = isolateFighters(createBattle(heroRun));
  b.nextAttack = b.weaponReady[0] = 9999;
  b.rival.nextAttack = b.rival.weaponReady[0] = 9999;
  b.rival.skillReady = b.rival.skillReady.map(() => 9999);
  b.enemyHp = b.rival.hp = 1;
  b.rival.energy = 5;
  b.energy = b.maxEnergy;
  b.skillReady[0] = 0;

  tickBattle(b);
  assert.equal(b.status, 'won');
  assert.equal(b.rival.hp, 0);
  assert.equal(b.rival.energy, 5);
  assert.equal(
    b.events.some((e) => e.type === 'debuff' || e.text === '흡공부 · 내공 소모'),
    false,
  );
});

test('tickBattle checks awakening right after hero consumables before enemy consumables heal back above threshold', () => {
  const run = cleanRun('sword', 7);
  run.stage = 9;
  place(run, 'sword', 2, 1);
  place(run, 'explosive', 0, 0);
  const b = createBattle(run);
  b.shield = 100000;
  b.nextAttack = b.weaponReady[0] = 9999;
  b.rival.nextAttack = 9999;
  b.rival.weaponReady = b.rival.weaponReady.map(() => 9999);
  b.rival.skillReady = b.rival.skillReady.map(() => 9999);
  b.rival.shield = b.enemyShield = 0;
  b.rival.shieldPools = [];
  b.rival.medicines = [{ ...ITEMS.medicine, id: 'medicine', uid: 'e10-med', level: 0 }];
  b.rival.used = [];
  b.rival.energy = 0;
  // 50% of 280 is 140; explosive deals 36 -> 150 - 36 = 114 (<= 45% threshold 126), then medicine heals +35 -> 149 (> 140)
  b.enemyHp = b.rival.hp = b.enemyMaxHp * 0.5 + 10;

  tickBattle(b, 0.05);
  assert.equal(b.enemyPhase, 2);
  assert.equal(b.rival.awakened.length, 1);
  assert.ok(b.events.some((e) => e.type === 'phase' && e.actor === 'enemy'));
  assert.ok(b.rival.used.includes('e10-med'));
});

test('validFighterSources rejects any tampered signature field or level and validateRun/migrateRun reject enemyOnly items in player bag', () => {
  // Tampered signature effect fields or level on enemy fighter must fail both validateRun and migrateRun
  for (const [stage, mutations] of [
    [
      1,
      [
        (s) => (s.level = 1),
        (s) => (s.level = NaN),
        (s) => delete s.level,
        (s) => (s.heavyEvery = 1),
        (s) => (s.heavyMultiplier = 9),
        (s) => delete s.heavyMultiplier,
        (s) => (s.name = '위조'),
        (s) => (s.qiDrain = 2),
      ],
    ],
    [
      5,
      [
        (s) => (s.executeThreshold = 0.9),
        (s) => (s.executeMultiplier = 5),
        (s) => delete s.executeMultiplier,
      ],
    ],
    [7, [(s) => (s.qiDrain = 9), (s) => delete s.qiDrain]],
    [
      9,
      [
        (s) => (s.awakenThreshold = 0.9),
        (s) => (s.awakenBonuses = { speed: 5, damage: 0.1 }),
        (s) => (s.awakenBonuses = { speed: 0.2, damage: 0.1, armor: 10 }),
        (s) => (s.awakenFullEnergy = false),
        (s) => delete s.awakenFullEnergy,
      ],
    ],
  ]) {
    const base = createRun('sword', 11);
    base.stage = stage;
    base.phase = 'combat';
    base.battle = createBattle(base);
    assert.equal(validateRun(base), true);
    for (const mutate of mutations) {
      const tampered = JSON.parse(JSON.stringify(base));
      mutate(tampered.battle.rival.signatures[0]);
      assert.equal(validateRun(tampered), false, `stage ${stage} tampered signature passed validateRun`);
      assert.equal(migrateRun(tampered), null, `stage ${stage} tampered signature passed migrateRun`);
    }
  }

  // Player run.items containing any enemyOnly item (placed or stowed, current or legacy footprint) is rejected
  for (const id of ['commandtoken', 'executionwrit', 'qidrainseal', 'sealedmanual']) {
    const stowed = createRun('sword', 13);
    addItem(stowed, id);
    assert.equal(validateRun(stowed), false, `stowed ${id} passed validateRun`);
    assert.equal(migrateRun(stowed), null, `stowed ${id} passed migrateRun`);

    const placed = createRun('sword', 13);
    const it = addItem(placed, id);
    assert.ok(moveItem(placed, it.uid, 4, 4, 0));
    assert.equal(validateRun(placed), false, `placed ${id} passed validateRun`);
    assert.equal(migrateRun(placed), null, `placed ${id} passed migrateRun`);

    const legacyFootprint = JSON.parse(JSON.stringify(placed));
    legacyFootprint.footprintVersion = 1;
    assert.equal(migrateRun(legacyFootprint), null, `legacy ${id} passed migrateRun`);
  }
});

test('1.11.0 migration only accepts genuine legacy combat saves (including old stage 7-9 enemy HP) and rejects stripped current saves', () => {
  // Stage 8 (and 7, 9) legacy 1.11.0 in-combat saves with old enemyMaxHp (240/270/300) survive into prepare
  for (const [stage, oldHp] of [
    [7, 240],
    [8, 270],
    [9, 300],
  ]) {
    const legacy = makeLegacyCombatSave(stage, 21);
    delete legacy.contracts;
    delete legacy.battle.timeLimit;
    legacy.battle.enemyLoadout.maxHp = oldHp;
    legacy.battle.rival.maxHp = oldHp;
    legacy.battle.enemyMaxHp = oldHp;
    legacy.battle.rival.hp = oldHp - 40;
    legacy.battle.enemyHp = oldHp - 40;

    assert.equal(validateRun(legacy), false, `stage ${stage} legacy HP ${oldHp} should fail strict validateRun`);
    const migrated = migrateRun(legacy);
    assert.ok(migrated, `stage ${stage} legacy HP ${oldHp} should migrate to prepare`);
    assert.equal(validateRun(migrated), true);
    assert.equal(migrated.phase, 'prepare');
    assert.equal(migrated.battle, null);
    assert.equal(migrated.stage, stage);
    assert.equal(migrated.hp, 91);
    assert.equal(migrated.gold, 77);
    assert.deepEqual(migrated.items, legacy.items);
  }

  // Current 1.12.0 combat saves with stripped signature metadata or mismatched enemyMaxHp are rejected (null)
  const current = createRun('sword', 21);
  current.stage = 8;
  current.phase = 'combat';
  current.battle = createBattle(current);
  assert.equal(validateRun(current), true);

  for (const mutate of [
    (r) => {
      delete r.battle.enemyLoadout.signature;
    },
    (r) => {
      r.battle.enemyLoadout.signature = null;
    },
    (r) => {
      delete r.battle.signatureVersion;
      delete r.battle.enemyLoadout.signature;
    },
    (r) => {
      delete r.battle.rival.signatureVersion;
      delete r.battle.enemyLoadout.signature;
    },
    (r) => {
      delete r.battle.signatureVersion;
      delete r.battle.rival.signatureVersion;
      r.battle.enemyLoadout.signature = null;
    },
    (r) => {
      r.battle.enemyMaxHp = 270;
      r.battle.rival.maxHp = 270;
      r.battle.enemyLoadout.maxHp = 270;
    },
  ]) {
    const tampered = JSON.parse(JSON.stringify(current));
    mutate(tampered);
    assert.equal(validateRun(tampered), false);
    assert.equal(migrateRun(tampered), null);
  }
});

test('enemyLoadout sets equipmentTrade strictly from remaining weapons and inners, including when an inner is dropped for signature', () => {
  // Invariant check across broad seed range
  for (let seed = 1; seed <= 60; seed++) {
    for (let stage = 0; stage < 10; stage++) {
      const bag = enemyLoadout({ seed, stage });
      const weaponCount = bag.items.filter((i) => ITEMS[i.type].kind === 'weapon').length;
      const innerCount = bag.items.filter((i) => ITEMS[i.type].kind === 'inner').length;
      const expectedTrade = weaponCount >= 2 ? 'weapon' : innerCount >= 2 ? 'inner' : null;
      assert.equal(
        bag.equipmentTrade,
        expectedTrade,
        `seed=${seed} stage=${stage} weapons=${weaponCount} inners=${innerCount} trade=${bag.equipmentTrade}`,
      );
    }
  }

  // Deterministic forced-inner-drop scenario: find stage-9 seeds that normally roll 2 inners
  // (equipmentTrade === 'inner'), evict them from enemyBagCache (>160 entries), then enlarge
  // sealedmanual to 3x4 so placing it must evict an inner manual and confirm equipmentTrade becomes null.
  const innerTradeSeeds = [];
  for (let seed = 500; seed <= 700 && innerTradeSeeds.length < 10; seed++) {
    const bag = enemyLoadout({ seed, stage: 9 });
    if (bag.equipmentTrade === 'inner' && bag.items.filter((i) => ITEMS[i.type].kind === 'inner').length === 2) {
      innerTradeSeeds.push(seed);
    }
  }
  assert.ok(innerTradeSeeds.length > 0, 'expected to find stage 9 inner-trade seeds');
  const flushEnemyCache = (offset) => {
    for (let k = 0; k < 165; k++) enemyLoadout({ seed: offset + k, stage: 0 });
  };
  flushEnemyCache(90000);
  const savedW = ITEMS.sealedmanual.w;
  const savedH = ITEMS.sealedmanual.h;
  try {
    ITEMS.sealedmanual.w = 3;
    ITEMS.sealedmanual.h = 4;
    let verifiedDrop = false;
    for (const seed of innerTradeSeeds) {
      const evictedBag = enemyLoadout({ seed, stage: 9 });
      const remainingInners = evictedBag.items.filter((i) => ITEMS[i.type].kind === 'inner').length;
      if (evictedBag.signature === 'sealedmanual' && remainingInners < 2) {
        assert.equal(evictedBag.equipmentTrade, null);
        verifiedDrop = true;
        break;
      }
    }
    assert.equal(verifiedDrop, true, 'expected at least one inner-trade seed to evict an inner for enlarged sealedmanual');
  } finally {
    ITEMS.sealedmanual.w = savedW;
    ITEMS.sealedmanual.h = savedH;
    flushEnemyCache(91000);
  }
});
