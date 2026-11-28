'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const controlsModule = require('../controls.js');
const { createControls, directionFromSwipe, SWIPE_THRESHOLD } = controlsModule;

class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(name, handler) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(handler);
  }
  removeEventListener(name, handler) { this.listeners.get(name)?.delete(handler); }
  dispatch(name, input = {}) {
    const event = { target: this, pointerType: 'touch', pointerId: 1, button: 0,
      preventDefault() { this.prevented = true; }, ...input };
    for (const handler of this.listeners.get(name) || []) handler(event);
    return event;
  }
}

function setup() {
  const doc = new Target();
  const win = new Target();
  const pad = new Target();
  const canvas = new Target();
  let state = 'playing';
  let focusCount = 0;
  let clock = 1000;
  const callbacks = { draw: 0, abort: 0, pause: 0, menu: 0, fullscreen: 0, changes: [], modes: [] };
  const indicators = ['up', 'down', 'left', 'right'].map(dir => {
    const node = {
      tagName: 'SPAN', dataset: { dir }, active: false,
      classList: { toggle(name, enabled) { if (name === 'active') node.active = Boolean(enabled); } }
    };
    return node;
  });
  const nativeButton = {
    tagName: 'BUTTON',
    closest(selector) { return selector.includes('button') ? this : null; }
  };
  const classes = new Set();
  pad.dataset = {};
  pad.classList = {
    contains: name => classes.has(name),
    toggle: (name, enabled) => { if (enabled) classes.add(name); else classes.delete(name); }
  };
  pad.ownerDocument = doc;
  canvas.ownerDocument = doc;
  doc.defaultView = win;
  pad.querySelectorAll = () => indicators;
  pad.capture = null;
  pad.setPointerCapture = id => { pad.capture = id; };
  pad.hasPointerCapture = id => pad.capture === id;
  pad.releasePointerCapture = id => {
    if (pad.capture === id) pad.capture = null;
    pad.dispatch('lostpointercapture', { pointerId: id });
  };
  canvas.capture = null;
  canvas.focus = () => { focusCount++; };
  canvas.setPointerCapture = id => { canvas.capture = id; };
  canvas.hasPointerCapture = id => canvas.capture === id;
  canvas.releasePointerCapture = id => {
    if (canvas.capture === id) canvas.capture = null;
    canvas.dispatch('lostpointercapture', { pointerId: id });
  };
  const controls = createControls({
    pad, canvas, now: () => clock,
    isPlaying: () => state === 'playing', isPaused: () => state === 'paused',
    onDraw: () => callbacks.draw++, onAbort: () => callbacks.abort++, onPause: () => callbacks.pause++,
    onMenu: () => callbacks.menu++, onFullscreen: () => callbacks.fullscreen++,
    onChange: dir => callbacks.changes.push(dir),
    onInputMode: mode => callbacks.modes.push(mode)
  });
  function swipe(surface, startX, startY, endX, endY, { id = 1, pointerType = 'touch', button = 0, duration = 60, lift = true } = {}) {
    surface.dispatch('pointerdown', { pointerId: id, pointerType, button, clientX: startX, clientY: startY, timeStamp: clock });
    clock += duration;
    doc.dispatch('pointermove', { pointerId: id, pointerType, clientX: endX, clientY: endY, timeStamp: clock });
    if (lift) doc.dispatch('pointerup', { pointerId: id, pointerType, clientX: endX, clientY: endY, timeStamp: clock });
  }
  return {
    doc, win, pad, canvas, indicators, nativeButton, controls, callbacks,
    setState: value => { state = value; },
    advanceTime: ms => { clock += ms; },
    now: () => clock,
    focusCount: () => focusCount,
    indicator: dir => indicators.find(b => b.dataset.dir === dir),
    key: (code, extra = {}) => doc.dispatch('keydown', { code, ...extra }),
    up: code => doc.dispatch('keyup', { code }),
    swipe
  };
}

test('directionFromSwipe enforces threshold, chooses dominant axis, and rejects invalid inputs', () => {
  assert.equal(SWIPE_THRESHOLD, 18);
  assert.equal(controlsModule.TAP_MAX_DIST, undefined);
  assert.equal(controlsModule.TAP_MAX_MS, undefined);
  assert.equal(directionFromSwipe(0, 0), null);
  assert.equal(directionFromSwipe(17.9, 0), null);
  assert.equal(directionFromSwipe(0, -17.9), null);
  assert.equal(directionFromSwipe(12, 12), null); // hypot ~= 16.97 < 18
  assert.equal(directionFromSwipe(18, 0), 'right');
  assert.equal(directionFromSwipe(-18, 0), 'left');
  assert.equal(directionFromSwipe(0, -18), 'up');
  assert.equal(directionFromSwipe(0, 18), 'down');
  assert.equal(directionFromSwipe(20, 12), 'right');
  assert.equal(directionFromSwipe(-20, -10), 'left');
  assert.equal(directionFromSwipe(10, -20), 'up');
  assert.equal(directionFromSwipe(-12, 20), 'down');
  assert.equal(directionFromSwipe(13, 13), 'right'); // hypot ~= 18.38 >= 18
  assert.equal(directionFromSwipe(NaN, 30), null);
  assert.equal(directionFromSwipe(30, Infinity), null);
  assert.equal(directionFromSwipe(30, 0, 0), null);
});

test('drag moves only while held on both pad and canvas and stops immediately on release', () => {
  const s = setup();
  // Below threshold does not start movement.
  s.pad.dispatch('pointerdown', { pointerId: 1, clientX: 50, clientY: 50, timeStamp: s.now() });
  assert.equal(s.pad.capture, 1);
  assert.equal(s.focusCount(), 1);
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 62, clientY: 54, timeStamp: s.now() + 20 });
  assert.equal(s.controls.getDirection(), null);
  assert.equal(s.controls.getInputMode(), 'keyboard');
  assert.equal(s.pad.classList.contains('active'), false);

  // Crossing threshold activates direction, switches to touch mode, and lights up pad indicator.
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 72, clientY: 54, timeStamp: s.now() + 40 });
  assert.equal(s.controls.getDirection(), 'right');
  assert.equal(s.controls.getInputMode(), 'touch');
  assert.equal(s.indicator('right').active, true);
  assert.equal(s.pad.dataset.dir, 'right');
  assert.equal(s.pad.classList.contains('active'), true);

  // Holding finger stationary keeps current direction active.
  s.advanceTime(500);
  assert.equal(s.controls.getDirection(), 'right');
  assert.equal(s.indicator('right').active, true);

  // Lifting finger releases pointer capture and stops movement immediately.
  s.doc.dispatch('pointerup', { pointerId: 1, clientX: 72, clientY: 54, timeStamp: s.now() });
  assert.equal(s.pad.capture, null);
  assert.equal(s.controls.getDirection(), null);
  assert.equal(s.controls.getInputMode(), 'touch');
  assert.ok(s.indicators.every(b => !b.active));
  assert.equal(s.pad.dataset.dir, '');
  assert.equal(s.pad.classList.contains('active'), false);

  // Canvas drag (including pen and primary mouse) moves while held and stops immediately on lift.
  s.swipe(s.canvas, 100, 100, 100, 75, { id: 2, pointerType: 'pen', lift: false });
  assert.equal(s.controls.getDirection(), 'up');
  assert.equal(s.canvas.capture, 2);
  s.doc.dispatch('pointerup', { pointerId: 2, pointerType: 'pen', clientX: 100, clientY: 75, timeStamp: s.now() });
  assert.equal(s.canvas.capture, null);
  assert.equal(s.controls.getDirection(), null);

  s.swipe(s.canvas, 100, 100, 75, 100, { id: 3, pointerType: 'mouse', button: 0, lift: false });
  assert.equal(s.controls.getDirection(), 'left');
  s.doc.dispatch('pointerup', { pointerId: 3, pointerType: 'mouse', clientX: 75, clientY: 100, timeStamp: s.now() });
  assert.equal(s.controls.getDirection(), null);

  // Secondary mouse button is ignored even while held.
  s.swipe(s.canvas, 100, 100, 140, 100, { id: 4, pointerType: 'mouse', button: 2, lift: false });
  assert.equal(s.controls.getDirection(), null);

  // Pointerdown + pointerup without pointermove never emits a direction.
  const changesBefore = s.callbacks.changes.length;
  s.pad.dispatch('pointerdown', { pointerId: 5, clientX: 50, clientY: 50, timeStamp: s.now() });
  s.doc.dispatch('pointerup', { pointerId: 5, clientX: 90, clientY: 50, timeStamp: s.now() + 20 });
  assert.equal(s.controls.getDirection(), null);
  assert.equal(s.callbacks.changes.length, changesBefore);
});

test('continuous drag without lifting keeps direction when still, resets anchor on turns, and stops on lift', () => {
  const s = setup();
  s.pad.dispatch('pointerdown', { pointerId: 1, clientX: 50, clientY: 50, timeStamp: s.now() });
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 70, clientY: 50, timeStamp: s.now() + 20 });
  assert.equal(s.controls.getDirection(), 'right');

  // Holding still without further move events keeps moving right.
  s.advanceTime(300);
  assert.equal(s.controls.getDirection(), 'right');

  // Continue dragging far right: anchor advances along with the finger.
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 150, clientY: 50, timeStamp: s.now() + 40 });
  assert.equal(s.controls.getDirection(), 'right');

  // Moving less than 18px up from the new anchor keeps right.
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 150, clientY: 40, timeStamp: s.now() + 50 });
  assert.equal(s.controls.getDirection(), 'right');

  // Reaching >= 18px up from the new anchor immediately turns up.
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 150, clientY: 30, timeStamp: s.now() + 60 });
  assert.equal(s.controls.getDirection(), 'up');
  assert.equal(s.indicator('up').active, true);
  assert.equal(s.indicator('right').active, false);
  assert.equal(s.pad.dataset.dir, 'up');

  // Another turn left without lifting, then release stops immediately.
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 128, clientY: 30, timeStamp: s.now() + 80 });
  assert.equal(s.controls.getDirection(), 'left');
  assert.equal(s.indicator('left').active, true);
  s.doc.dispatch('pointerup', { pointerId: 1, clientX: 128, clientY: 30, timeStamp: s.now() + 100 });
  assert.equal(s.controls.getDirection(), null);
  assert.ok(s.indicators.every(b => !b.active));
  assert.equal(s.pad.dataset.dir, '');
  assert.equal(s.pad.classList.contains('active'), false);
});

test('pad arrow indicators only show held touch direction and stay off for keyboard or idle touch', () => {
  const s = setup();
  // Small touch jitter below 18px never activates pad indicators.
  s.pad.dispatch('pointerdown', { pointerId: 1, clientX: 60, clientY: 60, timeStamp: s.now() });
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 70, clientY: 65, timeStamp: s.now() + 40 });
  assert.equal(s.controls.getDirection(), null);
  assert.ok(s.indicators.every(b => !b.active));
  assert.ok(!s.pad.dataset.dir);
  assert.equal(s.pad.classList.contains('active'), false);
  s.doc.dispatch('pointerup', { pointerId: 1, clientX: 70, clientY: 65, timeStamp: s.now() + 80 });
  assert.equal(s.pad.dataset.dir, '');

  // Keyboard movement does not light up pad arrow indicators.
  s.key('ArrowUp');
  assert.equal(s.controls.getDirection(), 'up');
  assert.ok(s.indicators.every(b => !b.active));
  assert.equal(s.pad.dataset.dir, '');
  assert.equal(s.pad.classList.contains('active'), false);
  s.up('ArrowUp');

  // Holding touch direction lights only that arrow and clears immediately on lift.
  s.swipe(s.pad, 60, 60, 60, 90, { id: 2, lift: false });
  assert.equal(s.controls.getDirection(), 'down');
  assert.equal(s.indicator('down').active, true);
  assert.equal(s.indicators.filter(b => b.active).length, 1);
  assert.equal(s.pad.dataset.dir, 'down');
  assert.equal(s.pad.classList.contains('active'), true);
  s.doc.dispatch('pointerup', { pointerId: 2, clientX: 60, clientY: 90, timeStamp: s.now() });
  assert.equal(s.controls.getDirection(), null);
  assert.ok(s.indicators.every(b => !b.active));
  assert.equal(s.pad.dataset.dir, '');
  assert.equal(s.pad.classList.contains('active'), false);
});

test('a second finger is ignored while the first finger is held', () => {
  const s = setup();
  s.swipe(s.pad, 80, 80, 50, 80, { id: 9, lift: false });
  assert.equal(s.controls.getDirection(), 'left');
  s.swipe(s.pad, 20, 20, 60, 20, { id: 10, lift: true });
  assert.equal(s.controls.getDirection(), 'left');
  // Touching, dragging, cancelling, or lifting a second finger on canvas must not disturb finger 9.
  s.swipe(s.canvas, 120, 120, 120, 160, { id: 11, lift: false });
  s.doc.dispatch('pointercancel', { pointerId: 11 });
  assert.equal(s.controls.getDirection(), 'left');
  assert.equal(s.pad.capture, 9);

  // Lifting the first finger stops immediately; then a new touch can take over.
  s.doc.dispatch('pointerup', { pointerId: 9, clientX: 50, clientY: 80, timeStamp: s.now() });
  assert.equal(s.controls.getDirection(), null);
  s.swipe(s.pad, 20, 20, 60, 20, { id: 10, lift: false });
  assert.equal(s.controls.getDirection(), 'right');
  s.doc.dispatch('pointerup', { pointerId: 10, clientX: 60, clientY: 20, timeStamp: s.now() });
  assert.equal(s.controls.getDirection(), null);
});

test('clearTouchDirection, clear, pointerup, cancel, lost capture, window lifecycle, and non-playing state stop movement', () => {
  for (const action of ['clearTouchDirection', 'clear', 'up', 'cancel', 'lost', 'blur', 'orientation', 'hidden', 'paused']) {
    const s = setup();
    s.swipe(s.pad, 50, 80, 50, 50, { lift: false });
    assert.equal(s.controls.getDirection(), 'up', action);
    if (action === 'clearTouchDirection') s.controls.clearTouchDirection();
    if (action === 'clear') s.controls.clear();
    if (action === 'up') s.doc.dispatch('pointerup', { pointerId: 1, clientX: 50, clientY: 50 });
    if (action === 'cancel') s.doc.dispatch('pointercancel', { pointerId: 1 });
    if (action === 'lost') s.pad.dispatch('lostpointercapture', { pointerId: 1 });
    if (action === 'blur') s.win.dispatch('blur');
    if (action === 'orientation') s.win.dispatch('orientationchange');
    if (action === 'hidden') { s.doc.hidden = true; s.doc.dispatch('visibilitychange'); }
    if (action === 'paused') s.setState('paused');
    assert.equal(s.controls.getDirection(), null, action);
    if (action !== 'paused') {
      assert.ok(s.indicators.every(b => !b.active), action);
      assert.equal(s.pad.classList.contains('active'), false, action);
    }
  }

  // A plain resize (mobile address bar sliding during a drag) must not interrupt a held finger.
  {
    const r = setup();
    r.swipe(r.pad, 50, 80, 50, 50, { lift: false });
    r.win.dispatch('resize');
    assert.equal(r.controls.getDirection(), 'up', 'resize keeps the held direction');
  }

  // clearTouchDirection stops a held finger and requires a fresh >=18px drag from current position.
  const s = setup();
  s.swipe(s.pad, 50, 50, 80, 50, { lift: false });
  assert.equal(s.controls.getDirection(), 'right');
  s.controls.clearTouchDirection();
  assert.equal(s.controls.getDirection(), null);
  assert.equal(s.pad.classList.contains('active'), false);
  // Moving less than 18px after clearTouchDirection stays stopped.
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 80, clientY: 38, timeStamp: s.now() + 20 });
  assert.equal(s.controls.getDirection(), null);
  // Pushing >= 18px from the reset anchor starts moving again without lifting.
  s.doc.dispatch('pointermove', { pointerId: 1, clientX: 80, clientY: 25, timeStamp: s.now() + 40 });
  assert.equal(s.controls.getDirection(), 'up');
  assert.equal(s.indicator('up').active, true);
  s.doc.dispatch('pointerup', { pointerId: 1, clientX: 80, clientY: 25, timeStamp: s.now() + 60 });
  assert.equal(s.controls.getDirection(), null);

  // clearTouchDirection preserves held keyboard keys.
  s.key('ArrowLeft');
  s.controls.clearTouchDirection();
  assert.equal(s.controls.getDirection(), 'left');
});

test('most recently pressed direction wins; release restores the previous held key', () => {
  const s = setup();
  assert.equal(s.key('ArrowLeft').prevented, true);
  s.key('ArrowRight');
  assert.equal(s.controls.getDirection(), 'right');
  s.key('ArrowLeft', { repeat: true });
  assert.equal(s.controls.getDirection(), 'right');
  s.up('ArrowRight');
  assert.equal(s.controls.getDirection(), 'left');
  s.key('KeyA');
  s.up('ArrowLeft');
  assert.equal(s.controls.getDirection(), 'left');
  s.up('KeyA');
  assert.equal(s.controls.getDirection(), null);
});

test('keyboard input takes priority over held touch drag and resets input mode cleanly', () => {
  const s = setup();
  s.swipe(s.pad, 50, 50, 80, 50, { id: 1, lift: false });
  assert.equal(s.controls.getDirection(), 'right');
  assert.equal(s.controls.getInputMode(), 'touch');
  assert.equal(s.indicator('right').active, true);

  // Keyboard direction overrides held touch, turns off pad indicator, switches mode to keyboard, and stops on keyup.
  s.key('ArrowDown');
  assert.equal(s.controls.getDirection(), 'down');
  assert.equal(s.controls.getInputMode(), 'keyboard');
  assert.ok(s.indicators.every(b => !b.active));
  assert.equal(s.pad.dataset.dir, '');
  s.up('ArrowDown');
  assert.equal(s.controls.getDirection(), null);
  s.doc.dispatch('pointerup', { pointerId: 1, clientX: 80, clientY: 50 });

  // While a keyboard key is held, keyboard retains priority over a concurrent held touch drag.
  s.key('ArrowUp');
  s.swipe(s.pad, 50, 50, 80, 50, { id: 2, lift: false });
  assert.equal(s.controls.getDirection(), 'up');
  assert.ok(s.indicators.every(b => !b.active));
  s.up('ArrowUp');
  assert.equal(s.controls.getDirection(), 'right');
  assert.equal(s.controls.getInputMode(), 'touch');
  assert.equal(s.indicator('right').active, true);
  s.doc.dispatch('pointerup', { pointerId: 2, clientX: 80, clientY: 50 });
  assert.equal(s.controls.getDirection(), null);
  assert.ok(s.indicators.every(b => !b.active));
});

test('action keys fire once and leave native button activation intact', () => {
  const s = setup();
  for (const code of ['Space', 'KeyX', 'KeyP', 'KeyF', 'KeyM']) {
    s.key(code);
    s.key(code, { repeat: true });
  }
  assert.equal(s.callbacks.draw, 1);
  assert.equal(s.callbacks.abort, 1);
  assert.equal(s.callbacks.pause, 1);
  assert.equal(s.callbacks.fullscreen, 1);
  assert.equal(s.callbacks.menu, 1);
  assert.equal(s.key('Space', { target: s.nativeButton }).prevented, undefined);
  assert.equal(s.callbacks.draw, 1);
  assert.equal(s.key('Enter', { target: s.nativeButton }).prevented, undefined);
});

test('editable fields, browser shortcuts, and disabled menus never move the player', () => {
  const s = setup();
  s.key('KeyW', { target: { tagName: 'INPUT' } });
  s.key('KeyD', { target: { isContentEditable: true } });
  s.key('KeyA', { metaKey: true });
  s.key('KeyS', { ctrlKey: true });
  assert.equal(s.controls.getDirection(), null);
  s.swipe(s.pad, 80, 50, 50, 50, { lift: false });
  assert.equal(s.controls.getDirection(), 'left');
  s.controls.setEnabled(false);
  assert.equal(s.controls.getDirection(), null);
  assert.equal(s.key('ArrowUp').prevented, undefined);
  s.key('KeyP');
  assert.equal(s.callbacks.pause, 0);
  s.controls.setEnabled(true);
  assert.equal(s.controls.getDirection(), null);
  s.key('ArrowUp');
  assert.equal(s.controls.getDirection(), 'up');
});

test('paused controls only allow resume and non-movement shortcuts', () => {
  const s = setup();
  s.setState('paused');
  assert.equal(s.key('ArrowUp').prevented, undefined);
  s.key('Space');
  s.key('KeyX');
  s.key('Escape');
  assert.equal(s.controls.getDirection(), null);
  assert.equal(s.callbacks.draw, 0);
  assert.equal(s.callbacks.abort, 0);
  assert.equal(s.callbacks.pause, 1);
});

test('destroy removes listeners, clears captures, and prevents future callbacks', () => {
  const s = setup();
  s.swipe(s.pad, 50, 80, 50, 50, { lift: false });
  s.controls.destroy();
  s.controls.destroy();
  assert.equal(s.controls.getDirection(), null);
  assert.equal(s.pad.capture, null);
  s.swipe(s.pad, 80, 50, 50, 50, { lift: false });
  assert.equal(s.controls.getDirection(), null);
  s.key('Space');
  assert.equal(s.callbacks.draw, 0);
  assert.ok([...s.doc.listeners.values()].every(listeners => listeners.size === 0));
  assert.ok([...s.win.listeners.values()].every(listeners => listeners.size === 0));
  assert.ok([...s.pad.listeners.values()].every(listeners => listeners.size === 0));
  assert.ok([...s.canvas.listeners.values()].every(listeners => listeners.size === 0));
});
