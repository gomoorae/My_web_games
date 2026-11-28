'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Engine, STAGES, W, H, SEA, SAFE, TRAIL, ITEM_KINDS } = require('../engine.js');

const cell = (x, y) => y * W + x;
const close = (actual, expected, epsilon = 1e-8) => assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} ≠ ${expected}`);
function begun(stageIndex = 0) {
  const game = new Engine({ stageIndex, rng: () => 0.5 });
  game.start();
  game.drainEvents();
  return game;
}
function walk(game, ...legs) {
  for (const [direction, count] of legs) for (let step = 0; step < count; step++) game.move(direction);
}
function advance(game, seconds, direction = null) {
  for (let i = 0; i < Math.round(seconds * 120); i++) game.step(1 / 120, direction);
}
function captureEvent(game) {
  const captures = game.drainEvents().filter(event => event.type === 'capture');
  assert.equal(captures.length, 1);
  return captures[0];
}

test('ready and paused games do not advance; resuming preserves the active trail', () => {
  const game = new Engine({ rng: () => 0.5 });
  const position = { ...game.player };
  advance(game, 2, 'up');
  assert.equal(game.elapsed, 0);
  assert.deepEqual(game.player, position);
  game.start();
  game.toggleDraw();
  walk(game, ['up', 4]);
  game.pause();
  const frozen = JSON.stringify([game.player, game.enemies, game.trail, game.elapsed]);
  advance(game, 1, 'right');
  assert.equal(JSON.stringify([game.player, game.enemies, game.trail, game.elapsed]), frozen);
  game.resume();
  advance(game, 0.1, 'right');
  assert.ok(game.player.x > position.x);
  assert.ok(game.elapsed > 0);
});

test('a full-height cut with enemies on both sides reports line-only capture', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', H - 1]);
  const event = captureEvent(game);
  assert.equal(event.lineOnly, true);
  assert.equal(event.areaCells, 0);
  assert.equal(event.cells.length, H - 2);
  close(event.gain, 100 / (W - 2));
  close(game.percent, event.gain);
  assert.equal(game.trail.length, 0);
  assert.equal(game.armed, false);
  for (const enemy of game.enemies) assert.equal(game.grid[cell(Math.floor(enemy.x), Math.floor(enemy.y))], SEA);
});

test('closing an empty rectangle captures its interior and gives visible area reward', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', 10], ['left', 20], ['down', 10]);
  const event = captureEvent(game);
  assert.equal(event.lineOnly, false);
  assert.equal(event.cells.length, 210);
  assert.ok(event.areaCells > 0);
  close(game.percent, 210 / ((W - 2) * (H - 2)) * 100);
  assert.ok(event.points > 0);
  assert.equal(game.score, event.points);
  close(game.largestCapture, event.gain);
  assert.equal(game.captures, 1);
  assert.equal(game.grid[cell(38, 55)], SAFE);
  assert.equal(game.grid[cell(48, 48)], SEA);
});

test('drawing cannot begin without arming, and touching one’s own line never removes a life', () => {
  const game = begun();
  game.move('up');
  assert.deepEqual(game.player, { x: 48, y: 59 });
  game.toggleDraw();
  walk(game, ['up', 3]);
  const player = { ...game.player };
  game.move('down');
  assert.deepEqual(game.player, player);
  assert.equal(game.lives, 3);
  assert.equal(game.trail.length, 3);
});

test('self-trapping raises a warning and emergency cancellation restores the anchor at one-life cost', () => {
  const game = begun();
  const anchor = { ...game.player };
  game.toggleDraw();
  walk(game, ['up', 3], ['left', 2], ['down', 2], ['right', 1], ['up', 1]);
  assert.ok(game.drainEvents().some(event => event.type === 'trapped'));
  const stuck = { ...game.player };
  for (const direction of ['up', 'down', 'left', 'right']) game.move(direction);
  assert.deepEqual(game.player, stuck);
  const unfinished = [...game.trail];
  assert.ok(unfinished.length > 0);
  game.abortTrail();
  assert.equal(game.lives, 2);
  assert.deepEqual(game.player, anchor);
  assert.equal(game.trail.length, 0);
  assert.equal(game.armed, false);
  for (const id of unfinished) assert.equal(game.grid[id], SEA);
  assert.ok(game.drainEvents().some(event => event.type === 'lifeLost'));
  game.abortTrail();
  assert.equal(game.lives, 2, 'pressing cancel again must not spend another life');
});

test('emergency cancellation never erases previously captured land', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', 10], ['left', 20], ['down', 10]);
  const owned = Array.from(game.grid, (kind, id) => kind === SAFE ? id : -1).filter(id => id >= 0);
  const percent = game.percent;
  walk(game, ['left', 3]);
  game.toggleDraw();
  walk(game, ['up', 3]);
  assert.ok(game.trail.length > 0);
  game.abortTrail();
  close(game.percent, percent);
  for (const id of owned) assert.equal(game.grid[id], SAFE);
});

test('enemy contact immediately before returning to safety cancels the line instead of claiming land', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', 10], ['left', 20], ['down', 9]);
  game.enemies[0].x = 28.5;
  game.enemies[0].y = 58.5;
  game.move('down');
  assert.equal(game.lives, 2);
  assert.equal(game.percent, 0);
  assert.equal(game.trail.length, 0);
  assert.deepEqual(game.player, { x: 48, y: 59 });
  const events = game.drainEvents();
  assert.ok(events.some(event => event.type === 'lifeLost'));
  assert.equal(events.some(event => event.type === 'capture'), false);
});

test('safe movement is faster but entering the sea uses drawing speed', () => {
  const safe = begun();
  const drawing = begun();
  drawing.toggleDraw();
  // These early routes remain clear of every initial enemy.
  advance(safe, 1, 'left');
  advance(drawing, 1, 'up');
  const safeDistance = 48 - safe.player.x;
  const drawingDistance = 59 - drawing.player.y;
  assert.ok(safeDistance >= 29 && safeDistance <= 31, `safe distance ${safeDistance}`);
  assert.ok(drawingDistance >= 18 && drawingDistance <= 20, `drawing distance ${drawingDistance}`);
  assert.ok(safeDistance >= drawingDistance * 1.45);
  assert.equal(drawing.lives, 3);
});

test('all ten stages start with valid enemies, safe borders, and no automatic progress', () => {
  assert.equal(STAGES.length, 10);
  const layouts = new Set();
  const kinds = new Set();
  for (let stageIndex = 0; stageIndex < STAGES.length; stageIndex++) {
    const game = new Engine({ stageIndex, rng: () => 0.5 });
    assert.equal(game.enemies.length, game.stage.count);
    assert.equal(game.percent, 0);
    assert.equal(game.lives, 3);
    assert.equal(game.grid.length, W * H);
    for (let x = 0; x < W; x++) {
      assert.equal(game.grid[cell(x, 0)], SAFE);
      assert.equal(game.grid[cell(x, H - 1)], SAFE);
    }
    for (let y = 0; y < H; y++) {
      assert.equal(game.grid[cell(0, y)], SAFE);
      assert.equal(game.grid[cell(W - 1, y)], SAFE);
    }
    for (const enemy of game.enemies) {
      assert.ok(enemy.x >= 1 && enemy.x < W - 1 && enemy.y >= 1 && enemy.y < H - 1);
      assert.equal(game.grid[cell(Math.floor(enemy.x), Math.floor(enemy.y))], SEA);
      assert.ok(Number.isFinite(enemy.vx) && Number.isFinite(enemy.vy));
      kinds.add(enemy.kind);
    }
    layouts.add(Array.from(game.grid).join(''));
  }
  assert.ok(layouts.size >= 3, 'later stages need actual terrain variation');
  assert.ok(kinds.size >= 3, 'enemy colors alone must not be the only variation');
});

test('all stage enemy simulations stay out of safe terrain at fixed timestep', () => {
  for (let stageIndex = 0; stageIndex < STAGES.length; stageIndex++) {
    const game = begun(stageIndex);
    const before = game.enemies.map(enemy => [enemy.x, enemy.y]);
    for (let i = 0; i < 120 * 12; i++) {
      game.step(1 / 120);
      for (const enemy of game.enemies) {
        assert.ok(enemy.x >= 1 && enemy.x < W - 1 && enemy.y >= 1 && enemy.y < H - 1);
        assert.equal(game.grid[cell(Math.floor(enemy.x), Math.floor(enemy.y))], SEA, `stage ${stageIndex + 1}`);
      }
    }
    close(game.elapsed, 12, 1e-7);
    assert.notDeepEqual(game.enemies.map(enemy => [enemy.x, enemy.y]), before);
    assert.equal(game.lives, 3);
  }
});

test('a pending line survives save and load, with play safely paused', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', 8], ['left', 6]);
  advance(game, 0.2);
  const snapshot = JSON.parse(JSON.stringify(game.toJSON()));
  const restored = Engine.fromJSON(snapshot);
  assert.ok(restored);
  assert.equal(restored.state, 'paused');
  assert.deepEqual(restored.player, game.player);
  assert.deepEqual(restored.anchor, game.anchor);
  assert.deepEqual(restored.trail, game.trail);
  assert.deepEqual(Array.from(restored.grid), Array.from(game.grid));
  assert.equal(restored.armed, true);
  close(restored.elapsed, game.elapsed);
  const point = { ...restored.player };
  advance(restored, 1, 'down');
  assert.deepEqual(restored.player, point);
  restored.resume();
  walk(restored, ['down', 8]);
  assert.ok(restored.percent > 0);
  assert.equal(restored.trail.length, 0);
});

test('invalid non-snapshot input is rejected without throwing', () => {
  for (const value of [null, undefined, {}, [], '', 0, { version: 999 }]) {
    assert.equal(Engine.fromJSON(value), null);
  }
});

test('corrupted saved board, line, enemy, and numeric data is rejected', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', 5]);
  const mutations = {
    'wrong grid length': data => data.grid.pop(),
    'unknown cell kind': data => { data.grid[cell(10, 10)] = 17; },
    'broken border': data => { data.grid[0] = SEA; },
    'unlisted line': data => { data.grid[cell(10, 10)] = TRAIL; },
    'duplicate line cell': data => data.trail.push(data.trail[0]),
    'line removed from board': data => { data.grid[data.trail[0]] = SEA; },
    'player outside board': data => { data.player.x = W; },
    'invalid anchor': data => { data.anchor = { x: 10, y: 10 }; },
    'enemy inside safe border': data => { data.enemies[0].x = 0.5; },
    'nonfinite enemy speed': data => { data.enemies[0].vx = NaN; },
    'missing enemy': data => data.enemies.pop(),
    'invalid enemy kind': data => { data.enemies[0].kind = 'teleport'; },
    'invalid stage': data => { data.stageIndex = STAGES.length; },
    'negative elapsed time': data => { data.elapsed = -1; },
    'nonfinite score': data => { data.score = Infinity; },
    'invalid lives': data => { data.lives = 4; },
    'premature win': data => { data.state = 'won'; },
    'premature loss': data => { data.state = 'lost'; }
  };
  for (const [reason, mutate] of Object.entries(mutations)) {
    const snapshot = JSON.parse(JSON.stringify(game.toJSON()));
    mutate(snapshot);
    assert.equal(Engine.fromJSON(snapshot), null, reason);
  }
});

test('finishing a stage records one result, stops time, and retains the result on reload', () => {
  const game = begun();
  game.enemies.forEach((enemy, i) => { enemy.x = 3.5 + i * 2; enemy.y = 2.5; });
  walk(game, ['left', 48], ['up', 55]);
  game.toggleDraw();
  walk(game, ['right', W - 1]);
  assert.equal(game.state, 'won');
  assert.ok(game.percent >= game.stage.goal);
  const wins = game.drainEvents().filter(event => event.type === 'win');
  assert.equal(wins.length, 1);
  assert.equal(wins[0].result.score, game.score);
  assert.equal(wins[0].result.lives, 3);
  assert.equal(wins[0].result.medal, 'gold');
  const before = game.elapsed;
  advance(game, 5, 'down');
  assert.equal(game.elapsed, before);
  assert.equal(game.drainEvents().filter(event => event.type === 'win').length, 0);
  const restored = Engine.fromJSON(JSON.parse(JSON.stringify(game.toJSON())));
  assert.ok(restored);
  assert.equal(restored.state, 'won');
  assert.deepEqual(restored.result, game.result);
});

test('using the last life ends the stage and reopening keeps the retry state', () => {
  const game = begun();
  for (let remaining = 2; remaining >= 0; remaining--) {
    game.toggleDraw();
    game.move('up');
    assert.ok(game.trail.length);
    game.abortTrail();
    assert.equal(game.lives, remaining);
    if (remaining > 0) advance(game, 1.1);
  }
  assert.equal(game.state, 'lost');
  assert.equal(game.trail.length, 0);
  const restored = Engine.fromJSON(JSON.parse(JSON.stringify(game.toJSON())));
  assert.ok(restored);
  assert.equal(restored.state, 'lost');
  assert.equal(restored.lives, 0);
  restored.start();
  assert.equal(restored.state, 'lost', 'start cannot revive a completed run');
});

test('the final stage completes the campaign, including after save and reload', () => {
  const game = begun(STAGES.length - 1);
  game.enemies.forEach((enemy, i) => { enemy.x = 3.5 + i * 2; enemy.y = 2.5; });
  walk(game, ['left', 48], ['up', 55]);
  game.toggleDraw();
  walk(game, ['right', W - 1]);
  assert.equal(game.state, 'complete');
  assert.ok(game.percent >= game.stage.goal);
  for (const enemy of game.enemies) assert.equal(game.grid[cell(Math.floor(enemy.x), Math.floor(enemy.y))], SEA);
  const restored = Engine.fromJSON(JSON.parse(JSON.stringify(game.toJSON())));
  assert.ok(restored);
  assert.equal(restored.state, 'complete');
  assert.equal(restored.stageIndex, STAGES.length - 1);
  assert.deepEqual(restored.result, game.result);
});

function seededRng(seed = 12345) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('ITEM_KINDS is exported and items:false disables spawning', () => {
  assert.deepEqual(ITEM_KINDS, ['freeze', 'shield', 'boost']);
  assert.equal(Object.isFrozen(ITEM_KINDS), true);
  const game = new Engine({ rng: () => 0.5, items: false });
  assert.equal(game.item, null);
  assert.deepEqual(game.effects, { freeze: 0, boost: 0, shield: false });
  game.start();
  advance(game, 25);
  assert.equal(game.item, null);
  assert.equal(game.drainEvents().some(event => event.type === 'itemSpawn'), false);
});

test('first item spawns at 8s on a valid SEA cell away from player and enemies, deterministically via rng', () => {
  const first = new Engine({ rng: seededRng(42) });
  const second = new Engine({ rng: seededRng(42) });
  first.start(); second.start();
  first.drainEvents(); second.drainEvents();
  advance(first, 7.9);
  assert.equal(first.item, null);
  assert.equal(first.drainEvents().some(event => event.type === 'itemSpawn'), false);
  advance(first, 0.1);
  advance(second, 8);
  assert.ok(first.item);
  assert.deepEqual(first.item, second.item);
  assert.ok(ITEM_KINDS.includes(first.item.kind));
  close(first.item.life, 12);
  assert.equal(first.grid[cell(first.item.x, first.item.y)], SEA);
  assert.ok(Math.hypot(first.item.x - first.player.x, first.item.y - first.player.y) >= 8);
  for (const enemy of first.enemies) {
    assert.ok(Math.hypot(first.item.x + 0.5 - enemy.x, first.item.y + 0.5 - enemy.y) >= 6);
  }
  const spawns = first.drainEvents().filter(event => event.type === 'itemSpawn');
  assert.equal(spawns.length, 1);
  assert.deepEqual(spawns[0].item, first.item);
  // Pausing freezes item lifetime.
  const lifeBeforePause = first.item.life;
  first.pause();
  advance(first, 5);
  assert.equal(first.item.life, lifeBeforePause);
});

test('item expires after 12s and respawns 10 to 14s later based on rng', () => {
  const mid = begun();
  advance(mid, 8);
  assert.ok(mid.item);
  mid.drainEvents();
  advance(mid, 11.9);
  assert.ok(mid.item);
  assert.ok(mid.item.life > 0);
  advance(mid, 0.1);
  assert.equal(mid.item, null);
  assert.equal(mid.drainEvents().filter(event => event.type === 'itemExpire').length, 1);
  // With rng = () => 0.5, respawn delay is 10 + 0.5 * 4 = 12s.
  advance(mid, 11.9);
  assert.equal(mid.item, null);
  advance(mid, 0.1);
  assert.ok(mid.item);
  assert.equal(mid.drainEvents().filter(event => event.type === 'itemSpawn').length, 1);

  const minDelay = new Engine({ rng: () => 0 });
  minDelay.start();
  advance(minDelay, 8 + 12);
  assert.equal(minDelay.item, null);
  advance(minDelay, 9.9);
  assert.equal(minDelay.item, null);
  advance(minDelay, 0.1);
  assert.ok(minDelay.item);
  assert.equal(minDelay.item.kind, 'freeze');

  const maxDelay = new Engine({ rng: () => 0.999 });
  maxDelay.start();
  advance(maxDelay, 8 + 12);
  assert.equal(maxDelay.item, null);
  advance(maxDelay, 13.9);
  assert.equal(maxDelay.item, null);
  advance(maxDelay, 0.2);
  assert.ok(maxDelay.item);
  assert.equal(maxDelay.item.kind, 'boost');
});

test('enclosing an item in a captured region picks it up for +150 score and applies its effect', () => {
  const game = begun();
  game.item = { kind: 'freeze', x: 38, y: 54, life: 10 };
  game.toggleDraw();
  walk(game, ['up', 10], ['left', 20], ['down', 10]);
  const events = game.drainEvents();
  const capture = events.find(event => event.type === 'capture');
  const pickups = events.filter(event => event.type === 'itemPickup');
  assert.ok(capture);
  assert.equal(pickups.length, 1);
  assert.deepEqual(pickups[0], { type: 'itemPickup', kind: 'freeze', x: 38, y: 54 });
  assert.equal(game.item, null);
  assert.equal(game.score, capture.points + 150);
  assert.equal(game.effects.freeze, 3);
});

test('drawing a trail directly through an item cell picks it up immediately', () => {
  const game = begun();
  game.item = { kind: 'boost', x: 48, y: 55, life: 9 };
  game.toggleDraw();
  walk(game, ['up', 3]);
  assert.ok(game.item);
  game.move('up');
  assert.equal(game.item, null);
  assert.equal(game.score, 150);
  assert.equal(game.effects.boost, 6);
  const pickups = game.drainEvents().filter(event => event.type === 'itemPickup');
  assert.deepEqual(pickups, [{ type: 'itemPickup', kind: 'boost', x: 48, y: 55 }]);
});

test('capturing elsewhere leaves SEA items intact, expires non-SEA items outside the capture, and clears on win', () => {
  const game = begun();
  game.item = { kind: 'boost', x: 75, y: 25, life: 10 };
  game.toggleDraw();
  walk(game, ['up', 10], ['left', 20], ['down', 10]);
  const firstCapture = captureEvent(game);
  assert.ok(game.item, 'item still on SEA survives unrelated capture');
  assert.equal(game.score, firstCapture.points);

  // If an item cell is no longer SEA and not part of this capture, it disappears without pickup.
  game.item = { kind: 'boost', x: 38, y: 54, life: 10 };
  assert.equal(game.grid[cell(38, 54)], SAFE);
  const scoreBefore = game.score;
  walk(game, ['right', 25]);
  game.toggleDraw();
  walk(game, ['up', 6], ['right', 6], ['down', 6]);
  const events = game.drainEvents();
  const secondCapture = events.find(event => event.type === 'capture');
  assert.ok(secondCapture);
  assert.equal(game.item, null);
  assert.equal(events.some(event => event.type === 'itemExpire'), true);
  assert.equal(events.some(event => event.type === 'itemPickup'), false);
  assert.equal(game.score, scoreBefore + secondCapture.points);
  assert.equal(game.effects.boost, 0);

  // Winning clears remaining items and active effects.
  const winGame = begun();
  winGame.enemies.forEach((enemy, i) => { enemy.x = 3.5 + i * 2; enemy.y = 2.5; });
  winGame.item = { kind: 'freeze', x: 10, y: 2, life: 10 };
  winGame.effects.boost = 4;
  winGame.effects.freeze = 2;
  walk(winGame, ['left', 48], ['up', 55]);
  winGame.toggleDraw();
  walk(winGame, ['right', W - 1]);
  assert.equal(winGame.state, 'won');
  assert.equal(winGame.item, null);
  assert.deepEqual(winGame.effects, { freeze: 0, boost: 0, shield: false });
});

test('freeze stops enemy movement and turn, warning, and dash timers for 3 seconds', () => {
  const game = begun(5);
  game.enemies[0].warning = 0.4;
  game.enemies[1].turn = 0.25;
  game.enemies[2].dashTime = 0.35;
  game.item = { kind: 'freeze', x: 48, y: 57, life: 10 };
  game.toggleDraw();
  walk(game, ['up', 2]);
  assert.equal(game.effects.freeze, 3);
  const snapshot = game.enemies.map(e => ({
    x: e.x, y: e.y, vx: e.vx, vy: e.vy, turn: e.turn, warning: e.warning, dashTime: e.dashTime, intentAngle: e.intentAngle
  }));
  advance(game, 3);
  assert.equal(game.effects.freeze, 0);
  assert.deepEqual(game.enemies.map(e => ({
    x: e.x, y: e.y, vx: e.vx, vy: e.vy, turn: e.turn, warning: e.warning, dashTime: e.dashTime, intentAngle: e.intentAngle
  })), snapshot);
  advance(game, 0.2);
  assert.notDeepEqual(game.enemies.map(e => [e.x, e.y]), snapshot.map(e => [e.x, e.y]));
  assert.ok(game.enemies[0].warning < 0.4);
  assert.ok(game.enemies[2].dashTime < 0.35);
});

test('shield blocks one enemy-trail collision without losing a life, does not stack, and clears on capture', () => {
  const game = begun();
  game.item = { kind: 'shield', x: 38, y: 54, life: 10 };
  game.toggleDraw();
  walk(game, ['up', 10], ['left', 20], ['down', 10]);
  game.drainEvents();
  assert.equal(game.effects.shield, true);

  // Picking up a second shield while already shielded only awards +150 score (no stacking).
  const scoreBeforeDup = game.score;
  game.item = { kind: 'shield', x: 48, y: 46, life: 10 };
  walk(game, ['right', 20], ['up', 10]);
  const anchor = { ...game.player };
  assert.deepEqual(anchor, { x: 48, y: 49 });
  game.toggleDraw();
  walk(game, ['up', 3]);
  assert.equal(game.score, scoreBeforeDup + 150);
  assert.equal(game.effects.shield, true);
  game.drainEvents();

  // First enemy collision consumes the shield, clears the trail, returns to anchor, keeps lives and sets respawn.
  const unfinished = [...game.trail];
  game.enemies[0].x = 48.5;
  game.enemies[0].y = 48.5;
  advance(game, 1 / 120);
  assert.equal(game.lives, 3);
  assert.equal(game.effects.shield, false);
  assert.equal(game.trail.length, 0);
  assert.equal(game.armed, false);
  assert.deepEqual(game.player, anchor);
  assert.ok(game.respawn > 0.9 && game.respawn <= 1);
  for (const id of unfinished) assert.equal(game.grid[id], SEA);
  const events = game.drainEvents();
  const used = events.filter(event => event.type === 'shieldUsed');
  assert.equal(used.length, 1);
  assert.equal(typeof used[0].reason, 'string');
  assert.equal(events.some(event => event.type === 'lifeLost'), false);

  // Wait for respawn, then a second collision loses a life (proving shields do not stack).
  advance(game, 1.1);
  game.enemies[0].x = 48.5;
  game.enemies[0].y = 47.5;
  game.toggleDraw();
  walk(game, ['up', 2]);
  assert.equal(game.lives, 2);
  assert.equal(game.drainEvents().some(event => event.type === 'lifeLost'), true);

  // Shield also blocks enemy contact immediately before returning to safety without claiming land.
  advance(game, 1.1);
  game.enemies.forEach((enemy, i) => { enemy.x = 10.5 + i * 3; enemy.y = 10.5; });
  game.effects.shield = true;
  const percentBefore = game.percent;
  game.toggleDraw();
  walk(game, ['up', 4], ['left', 5], ['down', 3]);
  game.enemies[0].x = 43.5;
  game.enemies[0].y = 48.5;
  game.move('down');
  assert.equal(game.lives, 2);
  assert.equal(game.effects.shield, false);
  assert.equal(game.trail.length, 0);
  assert.equal(game.percent, percentBefore);
  const edgeEvents = game.drainEvents();
  assert.equal(edgeEvents.some(event => event.type === 'shieldUsed'), true);
  assert.equal(edgeEvents.some(event => event.type === 'capture'), false);

  // A shield lasts until capture (if not consumed by a hit).
  advance(game, 1.1);
  game.enemies.forEach((enemy, i) => { enemy.x = 10.5 + i * 3; enemy.y = 10.5; });
  game.item = { kind: 'shield', x: 48, y: 47, life: 10 };
  game.toggleDraw();
  walk(game, ['up', 4]);
  assert.equal(game.effects.shield, true);
  walk(game, ['left', 5], ['down', 4]);
  assert.equal(game.trail.length, 0);
  assert.equal(game.effects.shield, false);
});

test('abortTrail still consumes a life even when shield is active, and losing clears effects', () => {
  const game = begun();
  game.item = { kind: 'shield', x: 48, y: 56, life: 10 };
  game.toggleDraw();
  walk(game, ['up', 4]);
  assert.equal(game.effects.shield, true);
  game.drainEvents();
  game.abortTrail();
  assert.equal(game.lives, 2);
  assert.equal(game.effects.shield, true, 'shield is not consumed by abortTrail');
  const events = game.drainEvents();
  assert.equal(events.some(event => event.type === 'lifeLost'), true);
  assert.equal(events.some(event => event.type === 'shieldUsed'), false);

  // Losing on the last life clears active items and effects.
  advance(game, 1.1);
  game.lives = 1;
  game.item = { kind: 'boost', x: 20, y: 20, life: 10 };
  game.effects.freeze = 2;
  game.effects.boost = 4;
  game.toggleDraw();
  game.move('up');
  game.abortTrail();
  assert.equal(game.state, 'lost');
  assert.equal(game.item, null);
  assert.deepEqual(game.effects, { freeze: 0, boost: 0, shield: false });
});

test('boost increases drawing speed by 1.5x for 6 seconds without changing safe speed', () => {
  const normal = new Engine({ rng: () => 0.5, items: false });
  const boosted = new Engine({ rng: () => 0.5, items: false });
  normal.start(); boosted.start();
  for (const g of [normal, boosted]) {
    g.enemies.forEach((enemy, i) => { enemy.x = 10.5 + i * 3; enemy.y = 10.5; });
  }
  boosted.item = { kind: 'boost', x: 48, y: 58, life: 10 };
  boosted.toggleDraw();
  boosted.move('up');
  assert.equal(boosted.effects.boost, 6);
  boosted.move('down');
  assert.equal(boosted.trail.length, 0);

  // Safe movement speed is unchanged while boosted.
  const safeNormal = new Engine({ rng: () => 0.5, items: false });
  safeNormal.start();
  const safeBoosted = new Engine({ rng: () => 0.5, items: false });
  safeBoosted.start();
  safeBoosted.effects.boost = 6;
  advance(safeNormal, 0.5, 'left');
  advance(safeBoosted, 0.5, 'left');
  assert.equal(safeBoosted.player.x, safeNormal.player.x);

  // Drawing speed is 1.5x during boost.
  normal.toggleDraw();
  boosted.toggleDraw();
  advance(normal, 1, 'up');
  advance(boosted, 1, 'up');
  const normalDist = 59 - normal.player.y;
  const boostedDist = 59 - boosted.player.y;
  assert.ok(boostedDist >= 27 && boostedDist <= 30, `boosted distance ${boostedDist}`);
  assert.ok(boostedDist >= normalDist * 1.4 && boostedDist <= normalDist * 1.6, `${boostedDist} vs ${normalDist}`);

  // After the remaining 5 seconds, boost expires and draw speed returns to normal.
  advance(boosted, 5);
  assert.equal(boosted.effects.boost, 0);
  const yBefore = boosted.player.y;
  advance(boosted, 1, 'up');
  const afterDist = yBefore - boosted.player.y;
  assert.ok(afterDist >= 18 && afterDist <= 20, `post-boost distance ${afterDist}`);
});

test('item, effects, and nextItemSpawn survive save and restore', () => {
  const game = begun();
  advance(game, 8);
  assert.ok(game.item);
  advance(game, 2.5);
  game.effects.freeze = 1.75;
  game.effects.boost = 4.25;
  game.effects.shield = true;
  const snapshot = JSON.parse(JSON.stringify(game.toJSON()));
  assert.deepEqual(snapshot.item, game.item);
  assert.deepEqual(snapshot.effects, game.effects);
  assert.equal(snapshot.nextItemSpawn, 0);

  const restored = Engine.fromJSON(snapshot);
  assert.ok(restored);
  assert.equal(restored.state, 'paused');
  assert.deepEqual(restored.item, game.item);
  assert.deepEqual(restored.effects, game.effects);
  // While paused, item and effect timers do not tick.
  advance(restored, 2);
  assert.deepEqual(restored.item, game.item);
  assert.deepEqual(restored.effects, game.effects);
  restored.resume();
  const enemiesBefore = restored.enemies.map(e => [e.x, e.y]);
  advance(restored, 1.75);
  assert.equal(restored.effects.freeze, 0);
  assert.deepEqual(restored.enemies.map(e => [e.x, e.y]), enemiesBefore);
  close(restored.effects.boost, 2.5, 1e-6);
  close(restored.item.life, game.item.life - 1.75, 1e-6);

  // Also verify nextItemSpawn survives save/restore when no item is on the board.
  const waiting = begun();
  advance(waiting, 5);
  const waitingSnap = JSON.parse(JSON.stringify(waiting.toJSON()));
  close(waitingSnap.nextItemSpawn, 3, 1e-6);
  const restoredWaiting = Engine.fromJSON(waitingSnap);
  assert.ok(restoredWaiting);
  restoredWaiting.resume();
  advance(restoredWaiting, 2.9);
  assert.equal(restoredWaiting.item, null);
  advance(restoredWaiting, 0.1);
  assert.ok(restoredWaiting.item);
});

test('legacy version 1 snapshots without item fields load with safe defaults', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', 4]);
  const legacy = JSON.parse(JSON.stringify(game.toJSON()));
  delete legacy.item;
  delete legacy.effects;
  delete legacy.nextItemSpawn;
  const restored = Engine.fromJSON(legacy);
  assert.ok(restored);
  assert.equal(restored.state, 'paused');
  assert.equal(restored.item, null);
  assert.deepEqual(restored.effects, { freeze: 0, boost: 0, shield: false });
  assert.equal(restored.toJSON().nextItemSpawn, 8);
  restored.resume();
  advance(restored, 8);
  assert.ok(restored.item);

  // Terminal legacy snapshots also load cleanly.
  const won = begun();
  won.enemies.forEach((enemy, i) => { enemy.x = 3.5 + i * 2; enemy.y = 2.5; });
  walk(won, ['left', 48], ['up', 55]);
  won.toggleDraw();
  walk(won, ['right', W - 1]);
  const legacyWon = JSON.parse(JSON.stringify(won.toJSON()));
  delete legacyWon.item;
  delete legacyWon.effects;
  delete legacyWon.nextItemSpawn;
  const restoredWon = Engine.fromJSON(legacyWon);
  assert.ok(restoredWon);
  assert.equal(restoredWon.state, 'won');
  assert.equal(restoredWon.item, null);
  assert.deepEqual(restoredWon.effects, { freeze: 0, boost: 0, shield: false });
});

test('invalid item, effects, and nextItemSpawn snapshot fields are rejected', () => {
  const game = begun();
  game.toggleDraw();
  walk(game, ['up', 5]);
  const validItem = { kind: 'freeze', x: 20, y: 20, life: 8 };
  const mutations = {
    'item wrong type': d => { d.item = 'freeze'; },
    'item array': d => { d.item = []; },
    'item unknown kind': d => { d.item = { ...validItem, kind: 'laser' }; },
    'item non-integer coord': d => { d.item = { ...validItem, x: 20.5 }; },
    'item out of bounds': d => { d.item = { ...validItem, x: W }; },
    'item on safe border': d => { d.item = { ...validItem, x: 0, y: 0 }; },
    'item on trail cell': d => { d.item = { ...validItem, x: 48, y: 56 }; },
    'item zero life': d => { d.item = { ...validItem, life: 0 }; },
    'item negative life': d => { d.item = { ...validItem, life: -1 }; },
    'item excessive life': d => { d.item = { ...validItem, life: 12.1 }; },
    'item NaN life': d => { d.item = { ...validItem, life: NaN }; },
    'effects null': d => { d.effects = null; },
    'effects array': d => { d.effects = []; },
    'effects negative freeze': d => { d.effects.freeze = -0.1; },
    'effects excessive freeze': d => { d.effects.freeze = 3.1; },
    'effects negative boost': d => { d.effects.boost = -0.1; },
    'effects excessive boost': d => { d.effects.boost = 6.1; },
    'effects non-boolean shield': d => { d.effects.shield = 1; },
    'effects missing shield': d => { delete d.effects.shield; },
    'nextItemSpawn negative': d => { d.nextItemSpawn = -0.1; },
    'nextItemSpawn excessive': d => { d.nextItemSpawn = 14.1; },
    'nextItemSpawn null': d => { d.nextItemSpawn = null; },
    'nextItemSpawn string': d => { d.nextItemSpawn = '8'; }
  };
  for (const [reason, mutate] of Object.entries(mutations)) {
    const snapshot = JSON.parse(JSON.stringify(game.toJSON()));
    mutate(snapshot);
    assert.equal(Engine.fromJSON(snapshot), null, reason);
  }

  // Terminal states with lingering item or active effects are also rejected.
  const won = begun();
  won.enemies.forEach((enemy, i) => { enemy.x = 3.5 + i * 2; enemy.y = 2.5; });
  walk(won, ['left', 48], ['up', 55]);
  won.toggleDraw();
  walk(won, ['right', W - 1]);
  const terminalMutations = {
    'won with item': d => { d.item = { kind: 'freeze', x: 10, y: 2, life: 5 }; },
    'won with freeze': d => { d.effects.freeze = 1; },
    'won with boost': d => { d.effects.boost = 1; },
    'won with shield': d => { d.effects.shield = true; }
  };
  for (const [reason, mutate] of Object.entries(terminalMutations)) {
    const snapshot = JSON.parse(JSON.stringify(won.toJSON()));
    mutate(snapshot);
    assert.equal(Engine.fromJSON(snapshot), null, reason);
  }
});

test('item expiring on the same tick expires before player movement or capture', () => {
  const setupAtExpiry = () => {
    const game = new Engine({ rng: () => 0.99 });
    game.start();
    advance(game, 8);
    assert.ok(game.item);
    assert.equal(game.item.y, H - 2, 'rng=0.99 spawns an item right above the bottom border');
    const dx = game.item.x - game.player.x;
    walk(game, [dx >= 0 ? 'right' : 'left', Math.abs(dx)]);
    assert.deepEqual(game.player, { x: game.item.x, y: game.item.y + 1 });
    game.toggleDraw();
    // Advance 1439 ticks (12s - 1 tick) so the next 1/120s tick is the exact expiry tick.
    for (let i = 0; i < 12 * 120 - 1; i++) game.step(1 / 120, null);
    assert.ok(game.item);
    assert.ok(game.item.life > 0 && game.item.life <= 1 / 120 + 1e-8);
    game.drainEvents();
    return game;
  };

  // Moving onto the item on its exact expiry tick must yield itemExpire, matching standing still.
  const moving = setupAtExpiry();
  const idle = setupAtExpiry();
  const target = { x: moving.item.x, y: moving.item.y };
  moving.step(1 / 120, 'up');
  idle.step(1 / 120, null);
  assert.deepEqual(moving.player, target);
  assert.equal(moving.item, null);
  assert.equal(idle.item, null);
  assert.equal(moving.score, 0);
  const moveEvents = moving.drainEvents();
  const idleEvents = idle.drainEvents();
  assert.equal(moveEvents.filter(e => e.type === 'itemExpire').length, 1);
  assert.equal(moveEvents.some(e => e.type === 'itemPickup'), false);
  assert.equal(idleEvents.filter(e => e.type === 'itemExpire').length, 1);
  assert.equal(idleEvents.some(e => e.type === 'itemPickup'), false);

  // Moving one tick before expiry still picks up the item normally.
  const early = new Engine({ rng: () => 0.99 });
  early.start();
  advance(early, 8);
  const dx = early.item.x - early.player.x;
  walk(early, [dx >= 0 ? 'right' : 'left', Math.abs(dx)]);
  early.toggleDraw();
  for (let i = 0; i < 12 * 120 - 2; i++) early.step(1 / 120, null);
  early.drainEvents();
  early.step(1 / 120, 'up');
  assert.equal(early.item, null);
  assert.equal(early.score, 150);
  assert.equal(early.drainEvents().filter(e => e.type === 'itemPickup').length, 1);

  // Closing an enclosing capture on the exact expiry tick also expires the item before capture.
  const captureGame = begun();
  captureGame.enemies.forEach((enemy, i) => { enemy.x = 10.5 + i * 3; enemy.y = 10.5; });
  captureGame.item = { kind: 'freeze', x: 38, y: 54, life: 1 / 120 };
  captureGame.toggleDraw();
  walk(captureGame, ['up', 10], ['left', 20], ['down', 9]);
  captureGame.drainEvents();
  captureGame.step(1 / 120, 'down');
  const capEvents = captureGame.drainEvents();
  const cap = capEvents.find(e => e.type === 'capture');
  assert.ok(cap);
  assert.equal(captureGame.item, null);
  assert.equal(capEvents.filter(e => e.type === 'itemExpire').length, 1);
  assert.equal(capEvents.some(e => e.type === 'itemPickup'), false);
  assert.equal(captureGame.score, cap.points);
  assert.equal(captureGame.effects.freeze, 0);
});

test('groundRevision increments only when SAFE cells change or restore, not on trail moves or trail loss', () => {
  const game = begun();
  const initialGroundRev = game.groundRevision;
  const initialRev = game.revision;
  game.toggleDraw();
  walk(game, ['up', 5], ['left', 5]);
  assert.ok(game.revision > initialRev);
  assert.equal(game.groundRevision, initialGroundRev, 'drawing trail does not change SAFE cells');

  game.abortTrail();
  assert.equal(game.groundRevision, initialGroundRev, 'clearing trail back to SEA does not change SAFE cells');

  advance(game, 1.1);
  game.toggleDraw();
  walk(game, ['up', 6], ['left', 6], ['down', 6]);
  assert.equal(game.groundRevision, initialGroundRev + 1, 'capture changes SAFE cells');

  const snapshot = JSON.parse(JSON.stringify(game.toJSON()));
  const restored = Engine.fromJSON(snapshot);
  assert.ok(restored);
  assert.ok(restored.groundRevision > 1);
});

test('autoDraw defaults to false, auto-arms into SEA with armed event when true, and is excluded from snapshots', () => {
  // Default autoDraw=false keeps existing manual arming behavior.
  const manual = begun();
  assert.equal(manual.autoDraw, false);
  assert.equal(manual.move('up'), false);
  assert.equal(manual.armed, false);
  assert.equal(manual.trail.length, 0);
  assert.deepEqual(manual.player, { x: 48, y: 59 });
  assert.ok(manual.drainEvents().some(e => e.type === 'blocked'));

  // autoDraw=true via constructor or property arms automatically only when entering SEA.
  const auto = new Engine({ rng: () => 0.5, autoDraw: true });
  auto.start();
  auto.drainEvents();
  assert.equal(auto.autoDraw, true);
  assert.equal(auto.move('left'), true);
  assert.equal(auto.armed, false, 'moving along SAFE stays unarmed');
  assert.equal(auto.trail.length, 0);
  assert.equal(auto.drainEvents().some(e => e.type === 'armed'), false);

  assert.equal(auto.move('up'), true);
  assert.equal(auto.armed, true);
  assert.equal(auto.trail.length, 1);
  assert.deepEqual(auto.player, { x: 47, y: 58 });
  const events = auto.drainEvents();
  assert.deepEqual(events.filter(e => e.type === 'armed'), [{ type: 'armed', armed: true }]);
  assert.ok(events.some(e => e.type === 'trailStart'));

  // Completing a capture resets armed, and entering SEA beyond the newly captured area auto-arms again.
  walk(auto, ['up', 4], ['left', 6], ['down', 5]);
  assert.equal(auto.armed, false);
  assert.equal(auto.trail.length, 0);
  auto.drainEvents();
  // Step left onto uncaptured border (x=40, y=59), then up into SEA (x=40, y=58).
  assert.equal(auto.move('left'), true);
  assert.equal(auto.armed, false);
  assert.equal(auto.move('up'), true);
  assert.equal(auto.armed, true);
  assert.ok(auto.drainEvents().some(e => e.type === 'armed' && e.armed === true));

  // Save format stays unchanged: autoDraw is not persisted and restores as false.
  const snapshot = JSON.parse(JSON.stringify(auto.toJSON()));
  assert.equal('autoDraw' in snapshot, false);
  const restored = Engine.fromJSON(snapshot);
  assert.ok(restored);
  assert.equal(restored.autoDraw, false);
  restored.autoDraw = true;
  assert.equal(restored.autoDraw, true);
});

test('step reports moveBlocked when hitting the outer wall or own trail without blocking valid movement', () => {
  const game = begun();
  game.autoDraw = true;

  // Moving along SAFE succeeds -> moveBlocked is false.
  game.step(1 / 120, 'left');
  assert.equal(game.moveBlocked, false);
  assert.equal(game.player.x, 47);

  // Turning into the outer wall at y=59 reports moveBlocked once the next move tick fires.
  let blockedWall = false;
  for (let i = 0; i < 6; i++) {
    game.step(1 / 120, 'down');
    if (game.moveBlocked) { blockedWall = true; break; }
  }
  assert.equal(blockedWall, true);
  assert.deepEqual(game.player, { x: 47, y: 59 });

  // From rest, moving immediately into the outer wall reports moveBlocked on the first tick.
  game.step(1 / 120, null);
  game.step(1 / 120, 'down');
  assert.equal(game.moveBlocked, true);

  // Entering SEA and bumping own trail reports moveBlocked even on immediate repeated attempts.
  walk(game, ['up', 3]);
  game.drainEvents();
  game.step(1 / 120, null);
  game.step(1 / 120, 'down');
  assert.equal(game.moveBlocked, true);
  game.step(1 / 120, null);
  game.step(1 / 120, 'down');
  assert.equal(game.moveBlocked, true);
});
