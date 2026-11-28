'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Engine } = require('../engine.js');
const { defaultProgress } = require('../progress.js');
const ROOT = path.join(__dirname, '..');
const STORAGE_KEY = 'neon-territory-v1';

class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  dispatch(type, data = {}) {
    const event = { type, target: this, preventDefault() { this.defaultPrevented = true; }, ...data };
    for (let current = this; current; current = current.parentNode) {
      event.currentTarget = current;
      for (const fn of current.listeners?.get(type) || []) fn(event);
    }
    return event;
  }
}

function matches(node, selector) {
  if (selector.includes(',')) return selector.split(',').some(part => matches(node, part.trim()));
  if (selector === '.shell') return node.classList.contains('shell');
  if (selector.startsWith('.')) return node.classList.contains(selector.slice(1));
  if (selector === '[data-dir]') return Boolean(node.dataset.dir);
  if (selector === 'button:not([disabled])') return node.tagName === 'BUTTON' && !node.disabled;
  if (selector === 'a[href]') return node.tagName === 'A' && node.attributes.has('href');
  if (selector === '[tabindex="0"]') return node.attributes.get('tabindex') === '0';
  if (selector === '[role="button"]') return node.attributes.get('role') === 'button';
  if (selector.includes('[contenteditable]')) return Boolean(node.isContentEditable);
  return node.tagName === selector.toUpperCase();
}

class Element extends Target {
  constructor(tag, document) {
    super(); this.tagName = tag.toUpperCase(); this.ownerDocument = document;
    this.attributes = new Map(); this.children = []; this.dataset = {}; this.style = {};
    this.hidden = false; this.disabled = false; this.inert = false; this._classes = new Set(); this._text = '';
    this.classList = {
      add: (...names) => names.forEach(n => this._classes.add(n)),
      remove: (...names) => names.forEach(n => this._classes.delete(n)),
      contains: name => this._classes.has(name),
      toggle: (name, value = !this._classes.has(name)) => { if (value) this._classes.add(name); else this._classes.delete(name); return value; }
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(value) { this._classes = new Set(value.split(/\s+/).filter(Boolean)); }
  get textContent() { return this._text + this.children.map(n => n.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.replaceChildren(); }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === 'id') { this.id = value; this.ownerDocument.ids.set(value, this); }
    if (name === 'class') this.className = value;
    if (name === 'hidden') this.hidden = true;
    if (name === 'disabled') this.disabled = true;
    if (name.startsWith('data-')) this.dataset[name.slice(5)] = value;
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } }
  replaceChildren(...nodes) {
    for (const node of this.children) node.parentNode = null;
    this.children = []; this.append(...nodes);
  }
  closest(selector) {
    for (let node = this; node instanceof Element; node = node.parentNode) if (matches(node, selector)) return node;
    return null;
  }
  contains(other) { for (let node = other; node; node = node.parentNode) if (node === this) return true; return false; }
  querySelectorAll(selector) {
    const result = [];
    for (const child of this.children) { if (matches(child, selector)) result.push(child); result.push(...child.querySelectorAll(selector)); }
    return result;
  }
  get isConnected() { return this.ownerDocument.documentElement?.contains(this) || false; }
  getClientRects() {
    for (let node = this; node instanceof Element; node = node.parentNode) if (node.hidden) return [];
    return [this.getBoundingClientRect()];
  }
  getBoundingClientRect() { return this.id === 'swipe-pad' || this.id === 'dpad' ? { left: 0, top: 0, width: 220, height: 120 } : { left: 0, top: 0, width: 960, height: 600 }; }
  focus() { if (this.getClientRects().length && !this.disabled) this.ownerDocument.activeElement = this; }
  click() { if (!this.disabled) { this.focus(); this.dispatch('click'); } }
  getContext() { return this.context ||= new Proxy({}, { get: (object, key) => object[key] ?? (() => {}), set: (object, key, value) => { object[key] = value; return true; } }); }
  setPointerCapture(id) { this.capture = id; }
  hasPointerCapture(id) { return this.capture === id; }
  releasePointerCapture(id) { if (this.capture === id) { this.capture = null; this.dispatch('lostpointercapture', { pointerId: id }); } }
  async requestFullscreen() { this.ownerDocument.fullscreenElement = this; this.ownerDocument.dispatch('fullscreenchange'); }
}

function createDOM() {
  const doc = new Target();
  doc.ids = new Map(); doc.hidden = false;
  doc.createElement = tag => new Element(tag, doc);
  doc.getElementById = id => doc.ids.get(id);
  doc.querySelector = selector => doc.documentElement.querySelectorAll(selector)[0] || null;
  doc.exitFullscreen = async () => { doc.fullscreenElement = null; doc.dispatch('fullscreenchange'); };
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const stack = [];
  for (const match of html.matchAll(/<(\/)?([a-zA-Z][\w-]*)([^>]*)>/g)) {
    const [, closing, tag, attrs] = match;
    if (closing) { if (stack.at(-1)?.tagName === tag.toUpperCase()) stack.pop(); continue; }
    const element = doc.createElement(tag);
    for (const attr of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) element.setAttribute(attr[1], attr[2] ?? '');
    if (stack.length) stack.at(-1).append(element);
    else { doc.documentElement = element; element.parentNode = doc; }
    if (tag === 'body') doc.body = element;
    if (!['meta', 'link', 'br', 'input', 'img', 'hr'].includes(tag)) stack.push(element);
  }
  doc.activeElement = doc.body;
  return doc;
}

function boot({ progress, raw, storageFailure = false, fullscreen = true, reducedMotion = false, imageMode = 'none', audioMode = 'none' } = {}) {
  const doc = createDOM(), frames = [], win = new Target();
  const data = new Map();
  if (progress) data.set(STORAGE_KEY, JSON.stringify(progress));
  if (raw !== undefined) data.set(STORAGE_KEY, raw);
  const storage = {
    getItem: key => { if (storageFailure) throw new Error('storage blocked'); return data.get(key) ?? null; },
    setItem: (key, value) => { if (storageFailure) throw new Error('quota'); data.set(key, value); }
  };
  const imageRequests = [];
  const pendingImages = [];
  const createdCanvases = [];
  const paintLog = { groundPaints: 0 };
  const origCreateElement = doc.createElement;
  doc.createElement = tag => {
    const el = origCreateElement(tag);
    if (tag === 'canvas') {
      createdCanvases.push(el);
      if (createdCanvases.length === 1) {
        el.getContext('2d').fillRect = (x, y, w, h) => {
          if (x === 0 && y === 0 && w === 960 && h === 600) paintLog.groundPaints++;
        };
      }
    }
    return el;
  };
  const audioLog = { contexts: 0, oscillators: 0, resumes: 0, clock: 0, instance: null };
  Object.assign(win, { document: doc, localStorage: storage, innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: reducedMotion }), requestAnimationFrame: fn => { frames.push(fn); },
    console, TextEncoder, setTimeout, clearTimeout });
  if (imageMode === 'load' || imageMode === 'error' || imageMode === 'deferred') {
    win.Image = class FakeImage {
      constructor() { this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0; }
      set src(value) {
        this._src = value;
        imageRequests.push(value);
        if (imageMode === 'load') {
          this.complete = true; this.naturalWidth = 1200; this.naturalHeight = 750;
          if (typeof this.onload === 'function') this.onload();
        } else if (imageMode === 'error') {
          this.complete = true;
          if (typeof this.onerror === 'function') this.onerror(new Error('load failed'));
        } else {
          pendingImages.push({
            img: this,
            load: () => {
              this.complete = true; this.naturalWidth = 1200; this.naturalHeight = 750;
              if (typeof this.onload === 'function') this.onload();
            },
            error: () => {
              this.complete = true;
              if (typeof this.onerror === 'function') this.onerror(new Error('load failed'));
            }
          });
        }
      }
      get src() { return this._src || ''; }
    };
  }
  if (audioMode === 'throw') {
    win.AudioContext = class BrokenAudioContext {
      constructor() { throw new Error('AudioContext blocked'); }
    };
  } else if (audioMode === 'mock') {
    win.AudioContext = class FakeAudioContext {
      constructor() { audioLog.contexts++; audioLog.instance = this; this.state = 'running'; this.destination = {}; }
      get currentTime() { return audioLog.clock; }
      resume() { audioLog.resumes++; this.state = 'running'; return Promise.resolve(); }
      createGain() {
        return {
          gain: { value: 0.05, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} },
          connect() {}
        };
      }
      createBiquadFilter() {
        return { type: 'lowpass', frequency: { setValueAtTime() {} }, connect() {} };
      }
      createOscillator() {
        audioLog.oscillators++;
        return { type: 'sine', frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} };
      }
    };
  }
  win.window = win; doc.defaultView = win;
  if (!fullscreen) doc.documentElement.requestFullscreen = undefined;
  const context = vm.createContext(win);
  for (const name of ['engine.js', 'controls.js', 'progress.js', 'game.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, name), 'utf8'), context, { filename: name });
  let now = 1;
  const app = {
    doc, win, data, context, imageRequests, pendingImages, createdCanvases, paintLog, audioLog, $: id => doc.getElementById(id),
    saved: () => JSON.parse(data.get(STORAGE_KEY)),
    click: id => doc.getElementById(id).click(),
    key: (code, extra = {}) => doc.dispatch('keydown', { target: doc.activeElement, code,
      key: code === 'Escape' ? 'Escape' : code === 'Space' ? ' ' : code === 'Tab' ? 'Tab' : code, ...extra }),
    release: code => doc.dispatch('keyup', { code }),
    advance(milliseconds) {
      const count = Math.ceil(milliseconds / (1000 / 60));
      for (let i = 0; i < count; i++) {
        now += 1000 / 60;
        audioLog.clock += 1 / 60;
        const frame = frames.shift();
        assert.ok(frame, 'animation frame remains scheduled');
        frame(now);
      }
    }
  };
  return app;
}

function savedEngine(engine) { const progress = defaultProgress(); progress.snapshot = engine.toJSON(); return progress; }
function pendingTrail(lives = 3) {
  const engine = new Engine(); engine.start(); engine.toggleDraw();
  for (let i = 0; i < 3; i++) engine.move('up');
  engine.lives = lives; return engine;
}

test('new game exposes start and stage selection, then keyboard drawing moves and pauses safely', () => {
  const app = boot();
  assert.equal(app.$('overlay').hidden, false);
  assert.equal(app.$('overlay-secondary').hidden, false);
  assert.equal(app.$('draw-touch').disabled, true);
  app.click('overlay-action');
  assert.equal(app.$('overlay').hidden, true);
  app.key('Space'); app.key('ArrowUp'); app.advance(250); app.release('ArrowUp'); app.key('KeyP');
  const saved = app.saved().snapshot;
  assert.equal(saved.state, 'paused');
  assert.ok(saved.player.y < 59);
  assert.ok(saved.trail.length > 0);
  assert.equal(app.$('overlay').hidden, false);
  assert.match(app.$('overlay-copy').textContent, /그리던 선/);
  const before = JSON.stringify(saved.player);
  app.advance(500);
  assert.equal(JSON.stringify(app.saved().snapshot.player), before);
  app.key('Escape');
  assert.equal(app.saved().snapshot.state, 'playing');
});

test('mobile hold-to-move requires draw-touch before leaving safe area, keeps moving while held still, changes direction while held, and stops immediately on release', () => {
  const app = boot(); app.click('overlay-action');
  const pad = app.$('swipe-pad');
  // Hold and drag up on the swipe pad without pressing draw-touch: must NOT enter SEA or start a trail.
  pad.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 90, button: 0, timeStamp: 100 });
  app.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 50, timeStamp: 140 });
  app.advance(200);
  app.doc.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 50, timeStamp: 350 });
  app.click('pause-touch');
  assert.deepEqual(app.saved().snapshot.player, { x: 48, y: 59 });
  assert.equal(app.saved().snapshot.trail.length, 0);
  assert.equal(app.saved().snapshot.armed, false);
  app.click('overlay-action');

  // After clicking #draw-touch, dragging up enters SEA and starts a trail.
  app.click('draw-touch');
  assert.equal(app.$('draw-touch').getAttribute('aria-pressed'), 'true');
  pad.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 90, button: 0, timeStamp: 400 });
  app.doc.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 50, timeStamp: 440 });
  assert.equal(pad.dataset.dir, 'up');
  assert.equal(pad.classList.contains('active'), true);
  app.advance(200);
  const yAfterFirst = app.saved().snapshot.player.y;
  // Keeping the finger stationary while held continues moving up.
  app.advance(150);
  app.click('pause-touch');
  const yWhileHeld = app.saved().snapshot.player.y;
  assert.ok(yWhileHeld < 59 && yWhileHeld <= yAfterFirst);
  assert.ok(app.saved().snapshot.trail.length > 0);
  app.click('overlay-action');

  // Re-touch, drag up then turn right without lifting to switch axis.
  pad.dispatch('pointerdown', { pointerId: 3, pointerType: 'touch', clientX: 80, clientY: 90, button: 0, timeStamp: 500 });
  app.doc.dispatch('pointermove', { pointerId: 3, pointerType: 'touch', clientX: 80, clientY: 50, timeStamp: 540 });
  app.advance(150);
  app.doc.dispatch('pointermove', { pointerId: 3, pointerType: 'touch', clientX: 120, clientY: 50, timeStamp: 700 });
  assert.equal(pad.dataset.dir, 'right');
  app.advance(200);

  // Lifting the finger immediately stops movement and clears pad indicator.
  app.doc.dispatch('pointerup', { pointerId: 3, pointerType: 'touch', clientX: 120, clientY: 50, timeStamp: 920 });
  assert.equal(pad.dataset.dir, '');
  assert.equal(pad.classList.contains('active'), false);
  assert.ok(pad.querySelectorAll('[data-dir]').every(node => !node.classList.contains('active')));
  app.click('pause-touch');
  const posAtRelease = app.saved().snapshot.player;
  assert.ok(posAtRelease.y < 59);
  assert.ok(posAtRelease.x > 48);
  assert.ok(app.saved().snapshot.trail.length > 0);
  app.click('overlay-action');
  // Advancing with no finger held must not move the player.
  app.advance(250);
  app.click('pause-touch');
  assert.deepEqual(app.saved().snapshot.player, posAtRelease);
  assert.equal(app.saved().snapshot.state, 'paused');
});

test('a live trail survives save/reload and resumes only after explicit activation', () => {
  const source = pendingTrail();
  const app = boot({ progress: savedEngine(source) });
  assert.equal(app.$('overlay-label').textContent, 'SAVED GAME');
  assert.equal(app.saved().snapshot.state, 'paused');
  assert.deepEqual(app.saved().snapshot.trail, source.trail);
  app.advance(300);
  assert.deepEqual(app.saved().snapshot.player, source.player);
  app.click('overlay-action');
  assert.equal(app.saved().snapshot.state, 'playing');
  assert.equal(app.$('abort-touch').disabled, false);
  app.click('abort-touch');
  assert.equal(app.saved().snapshot.lives, 2);
  assert.equal(app.saved().snapshot.trail.length, 0);
});

test('menu pauses, disables background shortcuts, traps focus, and closes into paused state', () => {
  const app = boot(); app.click('overlay-action'); app.advance(100); app.click('menu');
  assert.equal(app.$('dialog').hidden, false);
  assert.equal(app.doc.querySelector('.shell').inert, true);
  assert.equal(app.doc.activeElement, app.$('dialog-close'));
  assert.equal(app.saved().snapshot.state, 'paused');
  app.key('Space'); app.key('ArrowUp'); app.advance(100);
  assert.equal(app.saved().snapshot.armed, false);
  const backwards = app.key('Tab', { shiftKey: true });
  assert.equal(backwards.defaultPrevented, true);
  assert.notEqual(app.doc.activeElement, app.$('dialog-close'));
  app.key('Tab'); assert.equal(app.doc.activeElement, app.$('dialog-close'));
  app.key('Escape');
  assert.equal(app.$('dialog').hidden, true);
  assert.equal(app.doc.querySelector('.shell').inert, false);
  assert.equal(app.$('overlay').hidden, false);
  app.key('KeyP'); assert.equal(app.saved().snapshot.state, 'playing');
});

test('records and instructions remain reachable through the menu on landscape mobile', () => {
  const app = boot(); app.click('menu');
  const buttons = app.$('dialog-body').querySelectorAll('button');
  const records = buttons.find(button => button.textContent === '내 기록');
  assert.ok(records); records.click();
  assert.equal(app.$('dialog-title').textContent, '내 최고 기록');
  app.click('dialog-close'); app.click('menu');
  app.$('dialog-body').querySelectorAll('button').find(button => button.textContent === '플레이 방법').click();
  assert.match(app.$('dialog-body').textContent, /누른 채 밀면 그 방향으로 움직이고, 손을 떼면 멈춰/);
  assert.doesNotMatch(app.$('dialog-body').textContent, /톡 치면 멈춰|계속 움직여/);
  assert.doesNotMatch(app.$('dialog-body').textContent, /자동으로 그어져|자동 선 긋기|선이 자동으로/);
  assert.match(app.$('dialog-body').textContent, /선 긋기 켜기/);
  assert.match(app.$('dialog-body').textContent, /기회 1개/);
});

test('stage replacement requires confirmation after play and focuses its confirm action', () => {
  const app = boot(); app.click('overlay-action'); app.advance(150); app.click('menu');
  const stages = app.$('dialog-body').querySelectorAll('.stage-card');
  assert.equal(stages.length, 10);
  assert.equal(stages[1].disabled, true);
  stages[0].click();
  assert.equal(app.$('dialog-confirm').hidden, false);
  assert.equal(app.doc.activeElement, app.$('dialog-confirm'));
  assert.ok(app.saved().snapshot.elapsed > 0);
  app.click('dialog-confirm');
  assert.equal(app.saved().snapshot.elapsed, 0);
  assert.equal(app.saved().snapshot.state, 'ready');
  assert.equal(app.$('dialog').hidden, true);
  assert.equal(app.doc.activeElement, app.$('overlay-action'));
  app.click('overlay-action');
  assert.equal(app.saved().snapshot.state, 'playing');
  assert.equal(app.doc.activeElement, app.$('game'));
});

test('last-life emergency return requires confirmation, then offers current-stage retry', () => {
  const app = boot({ progress: savedEngine(pendingTrail(1)) });
  app.click('overlay-action'); app.click('abort-touch');
  assert.equal(app.saved().snapshot.lives, 1);
  assert.equal(app.saved().snapshot.state, 'paused');
  assert.equal(app.$('dialog-confirm').hidden, false);
  app.click('dialog-close');
  assert.equal(app.saved().snapshot.lives, 1);
  app.click('overlay-action'); app.click('abort-touch'); app.click('dialog-confirm');
  assert.equal(app.saved().snapshot.state, 'lost');
  assert.equal(app.saved().snapshot.lives, 0);
  assert.match(app.$('overlay-action').textContent, /재도전/);
  app.click('overlay-action');
  assert.equal(app.saved().snapshot.state, 'playing');
  assert.equal(app.saved().snapshot.lives, 3);
  assert.equal(app.saved().snapshot.stageIndex, 0);
});

test('capturing land shows the gain toast, increases score, and persists the new board', () => {
  const source = new Engine(); source.start(); source.toggleDraw();
  for (let i = 0; i < 10; i++) source.move('up');
  for (let i = 0; i < 20; i++) source.move('left');
  for (let i = 0; i < 9; i++) source.move('down');
  const app = boot({ progress: savedEngine(source) });
  app.click('overlay-action'); app.key('ArrowDown'); app.advance(150); app.release('ArrowDown');
  assert.equal(app.$('capture-toast').hidden, false);
  assert.equal(app.$('capture-toast').classList.contains('show'), true);
  assert.match(app.$('capture-toast').textContent, /^\+/);
  assert.ok(app.saved().snapshot.score > 0);
  assert.equal(app.saved().snapshot.trail.length, 0);
  app.advance(1800);
  assert.equal(app.$('capture-toast').hidden, true);
});

test('stage clear records the result, unlocks the next stage, and continues with fresh lives', () => {
  const source = new Engine(); source.start();
  for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
  source.toggleDraw(); for (let i = 0; i < 59; i++) source.move('up');
  for (let i = 0; i < 24; i++) source.move('left');
  source.toggleDraw(); for (let i = 0; i < 58; i++) source.move('down');
  assert.equal(source.state, 'playing');
  const app = boot({ progress: savedEngine(source) });
  app.click('overlay-action'); app.key('ArrowDown'); app.advance(150); app.release('ArrowDown');
  assert.equal(app.saved().snapshot.state, 'won');
  assert.equal(app.saved().unlocked, 2);
  assert.equal(app.saved().records[0].medal, 'gold');
  assert.match(app.$('overlay-stats').textContent, /금메달/);
  assert.equal(app.$('overlay-secondary').hidden, false);
  app.click('overlay-action');
  assert.equal(app.saved().snapshot.stageIndex, 1);
  assert.equal(app.saved().snapshot.lives, 3);
  assert.equal(app.saved().snapshot.elapsed, 0);
  assert.equal(app.saved().snapshot.state, 'ready');
  app.click('overlay-action');
  assert.equal(app.saved().snapshot.state, 'playing');
});

test('blur, hidden tab, and rotation pause and save before more movement', () => {
  for (const signal of ['blur', 'hidden', 'orientation']) {
    const app = boot(); app.click('overlay-action'); app.key('ArrowLeft'); app.advance(100);
    if (signal === 'blur') app.win.dispatch('blur');
    if (signal === 'hidden') { app.doc.hidden = true; app.doc.dispatch('visibilitychange'); }
    if (signal === 'orientation') app.win.dispatch('orientationchange');
    assert.equal(app.saved().snapshot.state, 'paused', signal);
    assert.equal(app.$('overlay').hidden, false, signal);
  }
});

test('fullscreen includes the dialog subtree and fallback remains usable', async () => {
  const app = boot(); app.click('overlay-action'); app.click('fullscreen');
  await Promise.resolve();
  assert.equal(app.doc.fullscreenElement, app.doc.documentElement);
  assert.ok(app.doc.fullscreenElement.contains(app.$('dialog')));
  app.click('menu'); assert.equal(app.$('dialog').hidden, false);
  const fallback = boot({ fullscreen: false }); fallback.click('fullscreen');
  await Promise.resolve();
  assert.equal(fallback.doc.body.classList.contains('focus-mode'), true);
  fallback.click('menu'); assert.equal(fallback.$('dialog').hidden, false);
});

test('corrupt or blocked storage does not prevent playing', () => {
  const corrupt = boot({ raw: '{broken' });
  corrupt.click('overlay-action'); assert.equal(corrupt.saved().snapshot.state, 'playing');
  const blocked = boot({ storageFailure: true });
  assert.match(blocked.$('save-status').textContent, /저장할 수 없어/);
  blocked.click('overlay-action'); blocked.key('Space'); blocked.advance(100);
  assert.equal(blocked.doc.body.dataset.gameState, 'playing');
  assert.equal(blocked.$('draw').getAttribute('aria-pressed'), 'true');
});

test('music button saves preference independently, runs BGM after input, pauses safely, and survives audio errors', () => {
  const app = boot({ audioMode: 'mock' });
  assert.equal(app.$('music').textContent, '음악 켜짐');
  assert.equal(app.$('music').getAttribute('aria-pressed'), 'true');
  assert.equal(app.saved().settings.music, true);
  // Audio must not start before user input.
  app.advance(200);
  assert.equal(app.audioLog.contexts, 0);
  assert.equal(app.audioLog.oscillators, 0);

  // Starting the game unlocks audio and begins scheduling BGM voices.
  app.click('overlay-action');
  app.advance(250);
  assert.equal(app.audioLog.contexts, 1);
  assert.ok(app.audioLog.oscillators > 0);

  // Pausing stops scheduling additional BGM voices.
  app.key('KeyP');
  const countAtPause = app.audioLog.oscillators;
  app.advance(300);
  assert.equal(app.audioLog.oscillators, countAtPause);

  // Resuming schedules BGM again, and hiding the tab stops it.
  app.key('KeyP');
  app.advance(250);
  assert.ok(app.audioLog.oscillators > countAtPause);
  app.doc.hidden = true;
  app.doc.dispatch('visibilitychange');
  const countAtHide = app.audioLog.oscillators;
  app.advance(300);
  assert.equal(app.audioLog.oscillators, countAtHide);
  app.doc.hidden = false;

  // Toggling music off persists independently of sound setting.
  app.click('music');
  assert.equal(app.$('music').textContent, '음악 꺼짐');
  assert.equal(app.$('music').getAttribute('aria-pressed'), 'false');
  assert.equal(app.saved().settings.music, false);
  assert.equal(app.saved().settings.sound, true);

  // Reloading restores the saved music=false preference.
  const reloaded = boot({ progress: app.saved(), audioMode: 'mock' });
  assert.equal(reloaded.$('music').textContent, '음악 꺼짐');
  assert.equal(reloaded.$('music').getAttribute('aria-pressed'), 'false');

  // AudioContext construction failure never blocks gameplay.
  const broken = boot({ audioMode: 'throw' });
  broken.click('overlay-action');
  broken.click('music');
  broken.click('music');
  broken.advance(100);
  assert.equal(broken.saved().snapshot.state, 'playing');
});

test('gallery shows locked stages, opens cleared stage art in large view, and traps focus', () => {
  const fresh = boot();
  fresh.click('menu');
  const galleryBtn = fresh.$('dialog-body').querySelectorAll('button').find(b => b.textContent === '갤러리');
  assert.ok(galleryBtn);
  galleryBtn.click();
  assert.equal(fresh.$('dialog-title').textContent, '갤러리');
  const freshCards = fresh.$('dialog-body').querySelectorAll('.gallery-card');
  assert.equal(freshCards.length, 10);
  assert.ok(freshCards.every(card => card.disabled && /잠김/.test(card.textContent)));

  // Progress with stage 1 and stage 3 cleared unlocks exactly those two in the gallery.
  const prog = defaultProgress();
  prog.unlocked = 4;
  prog.records[0] = { score: 3200, time: 60, lives: 3, largestCapture: 25, medal: 'gold' };
  prog.records[2] = { score: 2800, time: 75, lives: 2, largestCapture: 19, medal: 'silver' };
  const cleared = boot({ progress: prog });
  cleared.click('menu');
  cleared.$('dialog-body').querySelectorAll('button').find(b => b.textContent === '갤러리').click();
  const cards = cleared.$('dialog-body').querySelectorAll('.gallery-card');
  assert.equal(cards[0].disabled, false);
  assert.equal(cards[1].disabled, true);
  assert.equal(cards[2].disabled, false);
  assert.match(cards[1].textContent, /잠김/);

  // Clicking a cleared card opens the large view with the stage image.
  cards[0].click();
  assert.match(cleared.$('dialog-title').textContent, /^01 · /);
  const fullImg = cleared.$('dialog-body').querySelectorAll('img').find(img => img.classList.contains('gallery-full'));
  assert.ok(fullImg);
  assert.equal(fullImg.src, 'assets/stages/stage01.jpg');
  assert.equal(cleared.doc.querySelector('.dialog-card').classList.contains('dialog-wide'), true);

  // Image error shows fallback text instead of failing.
  fullImg.dispatch('error');
  assert.equal(fullImg.hidden, true);
  assert.equal(cleared.$('dialog-body').querySelectorAll('.gallery-fallback')[0].hidden, false);

  // Focus trap stays inside dialog, back returns to gallery list, and Escape closes cleanly.
  assert.equal(cleared.doc.activeElement, cleared.$('dialog-close'));
  const backwards = cleared.key('Tab', { shiftKey: true });
  assert.equal(backwards.defaultPrevented, true);
  assert.notEqual(cleared.doc.activeElement, cleared.$('dialog-close'));
  const backBtn = cleared.$('dialog-body').querySelectorAll('button').find(b => b.textContent.includes('갤러리 목록'));
  assert.ok(backBtn);
  backBtn.click();
  assert.equal(cleared.$('dialog-title').textContent, '갤러리');
  cleared.key('Escape');
  assert.equal(cleared.$('dialog').hidden, true);
  assert.equal(cleared.doc.querySelector('.dialog-card').classList.contains('dialog-wide'), false);
});

test('game plays and captures cleanly when stage art fails to load or loads successfully', () => {
  for (const imageMode of ['error', 'load']) {
    const source = new Engine(); source.start(); source.toggleDraw();
    for (let i = 0; i < 10; i++) source.move('up');
    for (let i = 0; i < 20; i++) source.move('left');
    for (let i = 0; i < 9; i++) source.move('down');
    const app = boot({ progress: savedEngine(source), imageMode });
    assert.ok(app.imageRequests.includes('assets/stages/stage01.jpg'), imageMode);
    app.click('overlay-action');
    app.key('ArrowDown'); app.advance(150); app.release('ArrowDown');
    assert.ok(app.saved().snapshot.score > 0, imageMode);
    // Advance past the 0.6s capture radial reveal without error.
    app.advance(750);
    assert.equal(app.saved().snapshot.state, 'playing', imageMode);
  }
});

test('win reveal delays the clear overlay for 1.5s unless reduced-motion is enabled, and footer matches package version', () => {
  const makeNearlyWon = () => {
    const source = new Engine(); source.start();
    for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
    source.toggleDraw(); for (let i = 0; i < 59; i++) source.move('up');
    for (let i = 0; i < 24; i++) source.move('left');
    source.toggleDraw(); for (let i = 0; i < 58; i++) source.move('down');
    return source;
  };
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.version, /^0\.6\.\d+$/);
  const v = pkg.version.replace(/\./g, '\\.');
  assert.match(html, new RegExp(`NEON TERRITORY <b>v${v}</b>`));
  for (const file of ['styles.css', 'engine.js', 'controls.js', 'progress.js', 'game.js']) {
    assert.match(html, new RegExp(`${file.replace('.', '\\.')}\\?v=${v}`));
  }
  const normal = boot({ progress: savedEngine(makeNearlyWon()), imageMode: 'load', audioMode: 'mock', reducedMotion: false });
  normal.click('overlay-action'); normal.key('ArrowDown'); normal.advance(150); normal.release('ArrowDown');
  assert.equal(normal.saved().snapshot.state, 'won');
  assert.equal(normal.$('overlay').hidden, true);
  const countAtWin = normal.audioLog.oscillators;
  normal.advance(1550);
  assert.equal(normal.$('overlay').hidden, false);
  // BGM stops on result screen (no additional oscillators scheduled after win).
  assert.equal(normal.audioLog.oscillators, countAtWin);

  const reduced = boot({ progress: savedEngine(makeNearlyWon()), imageMode: 'load', reducedMotion: true });
  reduced.click('overlay-action'); reduced.key('ArrowDown'); reduced.advance(150); reduced.release('ArrowDown');
  assert.equal(reduced.saved().snapshot.state, 'won');
  assert.equal(reduced.$('overlay').hidden, false);
});

test('active item effects render in HUD bars and shield badge and clear as timers expire', () => {
  const source = new Engine(); source.start();
  source.effects = { freeze: 2.4, boost: 4.5, shield: true };
  const app = boot({ progress: savedEngine(source) });
  assert.equal(app.$('hud-effects').hidden, false);
  assert.equal(app.$('effect-freeze').hidden, false);
  assert.equal(app.$('effect-freeze-fill').style.width, '80.0%');
  assert.equal(app.$('effect-boost').hidden, false);
  assert.equal(app.$('effect-boost-fill').style.width, '75.0%');
  assert.equal(app.$('effect-shield').hidden, false);

  app.click('overlay-action');
  app.advance(2600);
  assert.equal(app.$('effect-freeze').hidden, true);
  assert.equal(app.$('effect-boost').hidden, false);
  assert.equal(app.$('effect-shield').hidden, false);

  app.advance(2200);
  assert.equal(app.$('effect-boost').hidden, true);
  assert.equal(app.$('effect-shield').hidden, false);
  assert.equal(app.$('hud-effects').hidden, false);
});

test('itemPickup updates status text, score, HUD effect indicator, and plays SFX', () => {
  const makeWithItem = (kind, life) => {
    const source = new Engine(); source.start();
    for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
    source.item = { kind, x: 48, y: 58, life };
    const prog = savedEngine(source); prog.settings.music = false;
    return prog;
  };

  const freezeApp = boot({ progress: makeWithItem('freeze', 10), audioMode: 'mock' });
  assert.equal(freezeApp.$('hud-effects').hidden, true);
  freezeApp.click('overlay-action');
  freezeApp.key('Space'); freezeApp.key('ArrowUp'); freezeApp.advance(150); freezeApp.release('ArrowUp');
  assert.equal(freezeApp.$('status').textContent, '얼음! 적이 3초 멈춰.');
  assert.equal(freezeApp.saved().snapshot.score, 150);
  assert.equal(freezeApp.$('hud-effects').hidden, false);
  assert.equal(freezeApp.$('effect-freeze').hidden, false);
  assert.ok(freezeApp.audioLog.oscillators > 0);

  const boostApp = boot({ progress: makeWithItem('boost', 2.5), audioMode: 'mock' });
  boostApp.click('overlay-action');
  boostApp.key('Space'); boostApp.key('ArrowUp'); boostApp.advance(150); boostApp.release('ArrowUp');
  assert.equal(boostApp.$('status').textContent, '질주! 6초 동안 선 긋기가 빨라져.');
  assert.equal(boostApp.$('effect-boost').hidden, false);
  assert.ok(boostApp.audioLog.oscillators > 0);
});

test('shieldUsed blocks enemy collision without losing a life, clears HUD badge, and help describes all items', () => {
  const source = new Engine(); source.start();
  for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
  source.toggleDraw(); source.move('up'); source.move('up');
  source.effects.shield = true;
  const attacker = source.enemies[0];
  attacker.x = 47.1; attacker.y = 57.5; attacker.vx = attacker.baseSpeed; attacker.vy = 0;
  attacker.turn = 5; attacker.warning = 0; attacker.dashTime = 0;

  const prog = savedEngine(source); prog.settings.music = false;
  const app = boot({ progress: prog, audioMode: 'mock' });
  assert.equal(app.$('effect-shield').hidden, false);
  app.click('overlay-action');
  app.advance(150);
  assert.equal(app.saved().snapshot.lives, 3);
  assert.equal(app.saved().snapshot.trail.length, 0);
  assert.equal(app.saved().snapshot.effects.shield, false);
  assert.equal(app.$('status').textContent, '방패가 막았어! 기회는 그대로야.');
  assert.equal(app.$('effect-shield').hidden, true);
  assert.equal(app.$('hud-effects').hidden, true);
  assert.ok(app.audioLog.oscillators > 0);

  app.click('help');
  const helpText = app.$('dialog-body').textContent;
  assert.match(helpText, /아이템을 선으로 둘러싸거나 선을 그리며 지나가면 얻어\./);
  assert.match(helpText, /얼음/);
  assert.match(helpText, /방패/);
  assert.match(helpText, /질주/);

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /아이템을 선으로 둘러싸거나 선을 그리며 지나가면 얻어\./);
  assert.match(html, /얼음/);
  assert.match(html, /방패/);
  assert.match(html, /질주/);
});

test('holding Enter during winReveal skips reveal without activating overlay buttons via repeat or before keyup', () => {
  const source = new Engine(); source.start();
  for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
  source.toggleDraw(); for (let i = 0; i < 59; i++) source.move('up');
  for (let i = 0; i < 24; i++) source.move('left');
  source.toggleDraw(); for (let i = 0; i < 58; i++) source.move('down');

  const app = boot({ progress: savedEngine(source), imageMode: 'load', reducedMotion: false });
  app.click('overlay-action');
  app.key('ArrowDown'); app.advance(150); app.release('ArrowDown');
  assert.equal(app.saved().snapshot.state, 'won');
  assert.equal(app.$('overlay').hidden, true);
  assert.equal(app.doc.activeElement, app.$('game'));

  // First Enter skips winReveal and focuses the result button.
  const first = app.key('Enter');
  assert.equal(first.defaultPrevented, true);
  assert.equal(app.$('overlay').hidden, false);
  assert.equal(app.doc.activeElement, app.$('overlay-action'));

  // Held/repeated Enter before keyup is prevented so native button activation cannot skip ahead.
  const repeated = app.key('Enter', { repeat: true });
  assert.equal(repeated.defaultPrevented, true);
  const beforeRelease = app.key('Enter', { repeat: false });
  assert.equal(beforeRelease.defaultPrevented, true);
  assert.equal(app.saved().snapshot.stageIndex, 0);
  assert.equal(app.saved().snapshot.state, 'won');

  // After keyup, a fresh Enter on the focused button is allowed to activate the next stage ready screen.
  app.release('Enter');
  const nextPress = app.key('Enter', { repeat: false });
  assert.equal(nextPress.defaultPrevented, undefined);
  app.doc.activeElement.click();
  assert.equal(app.saved().snapshot.stageIndex, 1);
  assert.equal(app.saved().snapshot.state, 'ready');
  assert.equal(app.doc.activeElement, app.$('overlay-action'));

  // Repeat Enter or Space on the ready overlay button is also prevented from auto-starting play.
  assert.equal(app.key('Enter', { repeat: true }).defaultPrevented, true);
  assert.equal(app.key('Space', { repeat: true }).defaultPrevented, true);
  assert.equal(app.saved().snapshot.state, 'ready');
});

test('screen shake resets on pause and menu entry and never shakes when dt is 0', () => {
  const app = boot({ progress: savedEngine(pendingTrail(3)), reducedMotion: false });
  const mainCtx = app.$('game').getContext('2d');
  let sawGround = false;
  let shakeTranslates = 0;
  mainCtx.drawImage = () => { sawGround = true; };
  mainCtx.translate = () => { if (!sawGround) shakeTranslates++; };
  const resetFrameProbe = () => { sawGround = false; shakeTranslates = 0; };

  // Trigger a lifeLost shake while playing and verify it shakes when dt > 0.
  app.click('overlay-action');
  app.click('abort-touch');
  resetFrameProbe();
  for (let i = 0; i < 3; i++) { sawGround = false; app.advance(16); }
  assert.ok(shakeTranslates > 0, 'shake should be active on playing frame with dt > 0');

  // Pausing resets shake and produces zero shake offsets while paused (dt = 0) and after resuming.
  app.key('KeyP');
  resetFrameProbe();
  for (let i = 0; i < 6; i++) { sawGround = false; app.advance(16); }
  assert.equal(shakeTranslates, 0, 'no shake while paused');
  app.key('KeyP');
  resetFrameProbe();
  for (let i = 0; i < 4; i++) { sawGround = false; app.advance(16); }
  assert.equal(shakeTranslates, 0, 'shake remains cleared after resuming from pause');

  // Opening menu/dialog also clears shake and never shakes while dt = 0.
  app.advance(1100);
  app.key('Space'); app.key('ArrowUp'); app.advance(120); app.release('ArrowUp');
  app.click('abort-touch');
  app.click('menu');
  resetFrameProbe();
  for (let i = 0; i < 6; i++) { sawGround = false; app.advance(16); }
  assert.equal(shakeTranslates, 0, 'no shake while dialog is open');
  app.click('dialog-close');
  app.click('overlay-action');
  resetFrameProbe();
  for (let i = 0; i < 4; i++) { sawGround = false; app.advance(16); }
  assert.equal(shakeTranslates, 0, 'shake remains cleared after closing menu');

  // Explicit dt = 0 render (via resize) does not shake even when shakeTime > 0.
  const fresh = boot({ progress: savedEngine(pendingTrail(3)), reducedMotion: false });
  const freshCtx = fresh.$('game').getContext('2d');
  let freshSawGround = false, freshShake = 0;
  freshCtx.drawImage = () => { freshSawGround = true; };
  freshCtx.translate = () => { if (!freshSawGround) freshShake++; };
  fresh.click('overlay-action');
  fresh.click('abort-touch');
  freshSawGround = false; freshShake = 0;
  fresh.win.dispatch('resize');
  assert.equal(freshShake, 0, 'dt = 0 render must not apply random shake offset');
});

test('audio resumes from interrupted or suspended AudioContext on user input and swallows resume errors', async () => {
  const app = boot({ audioMode: 'mock' });
  app.click('overlay-action');
  app.advance(250);
  assert.ok(app.audioLog.oscillators > 0);

  // Simulate iOS Safari moving AudioContext to 'interrupted' on background tab.
  app.doc.hidden = true;
  app.doc.dispatch('visibilitychange');
  const ctx = app.audioLog.instance;
  ctx.state = 'interrupted';
  let resolveResume;
  ctx.resume = () => {
    app.audioLog.resumes++;
    return new Promise(resolve => { resolveResume = () => { ctx.state = 'running'; resolve(); }; });
  };
  app.doc.hidden = false;
  app.doc.dispatch('visibilitychange');

  const countBeforeResume = app.audioLog.oscillators;
  app.click('overlay-action');
  assert.equal(app.audioLog.resumes, 1);
  assert.equal(app.saved().snapshot.state, 'playing');
  resolveResume();
  await Promise.resolve();
  await Promise.resolve();
  app.advance(250);
  assert.equal(ctx.state, 'running');
  assert.ok(app.audioLog.oscillators > countBeforeResume, 'BGM scheduler resumes after interrupted context');

  // Also test suspended state recovery on resume.
  app.key('KeyP');
  ctx.state = 'suspended';
  ctx.resume = () => { app.audioLog.resumes++; ctx.state = 'running'; return Promise.resolve(); };
  const countBeforeSuspended = app.audioLog.oscillators;
  app.click('overlay-action');
  await Promise.resolve();
  app.advance(250);
  assert.equal(app.audioLog.resumes, 2);
  assert.ok(app.audioLog.oscillators > countBeforeSuspended, 'BGM scheduler resumes after suspended context');

  // Synchronous throw and rejected promise from resume() are swallowed without blocking play.
  app.key('KeyP');
  ctx.state = 'interrupted';
  ctx.resume = () => { throw new Error('audio blocked'); };
  app.click('overlay-action');
  assert.equal(app.saved().snapshot.state, 'playing');

  app.key('KeyP');
  ctx.state = 'suspended';
  ctx.resume = () => Promise.reject(new Error('resume denied'));
  app.click('overlay-action');
  await Promise.resolve();
  assert.equal(app.saved().snapshot.state, 'playing');
});

test('ground cache skips repaints on trail moves and loss, but repaints on art load, capture, stage change, and restore', () => {
  const app = boot({ imageMode: 'deferred', reducedMotion: true });
  assert.ok(app.paintLog.groundPaints >= 1, 'initial render paints ground');

  app.click('overlay-action');
  const paintsBeforeTrail = app.paintLog.groundPaints;
  app.key('Space');
  app.key('ArrowUp');
  app.advance(350);
  app.release('ArrowUp');
  app.key('KeyP');
  assert.ok(app.saved().snapshot.trail.length >= 4, 'trail grew multiple cells');
  assert.equal(app.paintLog.groundPaints, paintsBeforeTrail, 'drawing trail cells must not repaint ground');
  app.key('KeyP');

  // Clearing a trail on life loss returns cells to SEA without changing SAFE cells.
  app.click('abort-touch');
  app.advance(50);
  assert.equal(app.saved().snapshot.trail.length, 0);
  assert.equal(app.paintLog.groundPaints, paintsBeforeTrail, 'trail loss must not repaint ground');

  // Completing async stage artwork load repaints ground once.
  assert.equal(app.pendingImages.length, 1);
  app.pendingImages[0].load();
  app.advance(34);
  assert.equal(app.paintLog.groundPaints, paintsBeforeTrail + 1, 'artwork load repaints ground');

  // Capturing land updates SAFE cells and repaints ground.
  const capSource = new Engine(); capSource.start(); capSource.toggleDraw();
  for (let i = 0; i < 10; i++) capSource.move('up');
  for (let i = 0; i < 20; i++) capSource.move('left');
  for (let i = 0; i < 9; i++) capSource.move('down');
  const capApp = boot({ progress: savedEngine(capSource), imageMode: 'load', reducedMotion: true });
  assert.ok(capApp.paintLog.groundPaints >= 1, 'restored snapshot paints ground');
  capApp.click('overlay-action');
  const paintsBeforeCapture = capApp.paintLog.groundPaints;
  capApp.key('ArrowDown'); capApp.advance(150); capApp.release('ArrowDown');
  assert.ok(capApp.saved().snapshot.captures >= 1);
  assert.ok(capApp.paintLog.groundPaints > paintsBeforeCapture, 'capture repaints ground');

  // Starting a fresh stage repaints ground.
  const paintsBeforeReset = capApp.paintLog.groundPaints;
  capApp.click('menu');
  capApp.$('dialog-body').querySelectorAll('.stage-card')[0].click();
  capApp.click('dialog-confirm');
  capApp.advance(34);
  assert.ok(capApp.paintLog.groundPaints > paintsBeforeReset, 'stage change repaints ground');
});

test('win reveal without stage art keeps fallback cell display and draws only the expanding glow ring', () => {
  const makeNearlyWon = () => {
    const source = new Engine(); source.start();
    for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
    source.toggleDraw(); for (let i = 0; i < 59; i++) source.move('up');
    for (let i = 0; i < 24; i++) source.move('left');
    source.toggleDraw(); for (let i = 0; i < 58; i++) source.move('down');
    return source;
  };

  const fallbackApp = boot({ progress: savedEngine(makeNearlyWon()), imageMode: 'error', reducedMotion: false });
  const ctx = fallbackApp.$('game').getContext('2d');
  const winFills = [];
  let clipCalls = 0, ringStrokes = 0;
  ctx.fillRect = (x, y, w, h) => { winFills.push({ fillStyle: ctx.fillStyle, x, y, w, h }); };
  ctx.clip = () => { clipCalls++; };
  ctx.stroke = () => { if (ctx.strokeStyle === '#c8fff0') ringStrokes++; };

  fallbackApp.click('overlay-action');
  fallbackApp.key('ArrowDown'); fallbackApp.advance(150); fallbackApp.release('ArrowDown');
  assert.equal(fallbackApp.saved().snapshot.state, 'won');
  assert.equal(fallbackApp.$('overlay').hidden, true);
  winFills.length = 0; clipCalls = 0; ringStrokes = 0;

  fallbackApp.advance(500);
  assert.equal(winFills.some(f => f.fillStyle === '#256b64' || (f.x === 10 && f.y === 10 && f.w === 940 && f.h === 580)), false, 'must not cover fallback board with solid mint fill');
  assert.equal(clipCalls, 0, 'no clipped art overlay when art is unavailable');
  assert.ok(ringStrokes > 0, 'expanding glow ring outline still draws');
  fallbackApp.advance(1100);
  assert.equal(fallbackApp.$('overlay').hidden, false);

  // With art loaded, win reveal still clips and draws the stage art.
  const artApp = boot({ progress: savedEngine(makeNearlyWon()), imageMode: 'load', reducedMotion: false });
  const artCtx = artApp.$('game').getContext('2d');
  let artClips = 0;
  artCtx.clip = () => { artClips++; };
  artApp.click('overlay-action');
  artApp.key('ArrowDown'); artApp.advance(150); artApp.release('ArrowDown');
  artClips = 0;
  artApp.advance(300);
  assert.ok(artClips > 0, 'art win reveal clips expanding stage artwork');
});

test('effect HUD reserves fixed height on narrow portrait layouts and prevents wrapping shifts', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /\.hud\{flex-wrap:nowrap;row-gap:6px\}/);
  assert.match(css, /@media\(max-width:720px\)\{\.hud\{display:grid;[^}]*grid-template-rows:auto 22px[^}]*\}[^@]*\.hud-effects\{[^}]*grid-row:2[^}]*flex-wrap:nowrap[^}]*height:22px;min-height:22px\}/);
  assert.match(css, /@media\(orientation:portrait\) and \(max-width:500px\) and \(max-height:740px\)\{\.hud\{grid-template-rows:auto 20px;row-gap:4px\}\.hud-effects\{height:20px;min-height:20px\}/);
  assert.match(css, /@media\(orientation:landscape\) and \(max-height:540px\) and \(max-width:1100px\)\{\.hud\{display:flex;grid-column:1\/-1;flex-wrap:nowrap/);

  const source = new Engine(); source.start();
  const app = boot({ progress: savedEngine(source) });
  assert.equal(app.$('hud-effects').hidden, true);
  source.effects.freeze = 2;
  const active = boot({ progress: savedEngine(source) });
  assert.equal(active.$('hud-effects').hidden, false);
});

test('enclosing an item stacks nearby floating score labels vertically without overlap', () => {
  const captureDrawnTexts = app => {
    const mainCtx = app.$('game').getContext('2d');
    let frameTexts = [];
    mainCtx.drawImage = () => { frameTexts = []; };
    mainCtx.fillText = (text, x, y) => { frameTexts.push({ text, x, y }); };
    return () => frameTexts.slice();
  };

  // Bottom-border capture with an enclosed item 1 cell (10px) away: both clamp to the same baseY.
  const bottomSource = new Engine(); bottomSource.start();
  for (const enemy of bottomSource.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
  bottomSource.toggleDraw();
  for (let i = 0; i < 10; i++) bottomSource.move('up');
  for (let i = 0; i < 20; i++) bottomSource.move('left');
  for (let i = 0; i < 9; i++) bottomSource.move('down');
  bottomSource.item = { kind: 'freeze', x: 29, y: 58, life: 10 };

  const bottomApp = boot({ progress: savedEngine(bottomSource), reducedMotion: true });
  const getBottomTexts = captureDrawnTexts(bottomApp);
  bottomApp.click('overlay-action');
  bottomApp.key('ArrowDown'); bottomApp.advance(120); bottomApp.release('ArrowDown');
  const bottomTexts = getBottomTexts();
  const itemText = bottomTexts.find(t => t.text === '+150');
  const captureText = bottomTexts.find(t => t.text !== '+150' && t.text.startsWith('+'));
  assert.ok(itemText, 'item +150 floating text renders');
  assert.ok(captureText, 'capture floating text renders');
  assert.equal(Math.abs(itemText.x - captureText.x), 10);
  assert.ok(captureText.y - itemText.y >= 18, `expected stacked y gap >= 18px, got capture=${captureText.y}, item=${itemText.y}`);

  // Top-border capture where upward shift would leave the board falls back to stacking downward in-bounds.
  const topSource = new Engine(); topSource.start();
  for (const enemy of topSource.enemies) { enemy.x = 80.5; enemy.y = 50.5; }
  topSource.player = { x: 48, y: 0 }; topSource.anchor = { x: 48, y: 0 };
  topSource.toggleDraw();
  for (let i = 0; i < 10; i++) topSource.move('down');
  for (let i = 0; i < 20; i++) topSource.move('left');
  for (let i = 0; i < 9; i++) topSource.move('up');
  topSource.item = { kind: 'boost', x: 29, y: 1, life: 10 };

  const topApp = boot({ progress: savedEngine(topSource), reducedMotion: true });
  const getTopTexts = captureDrawnTexts(topApp);
  topApp.click('overlay-action');
  topApp.key('ArrowUp'); topApp.advance(120); topApp.release('ArrowUp');
  const topTexts = getTopTexts();
  const topItem = topTexts.find(t => t.text === '+150');
  const topCapture = topTexts.find(t => t.text !== '+150' && t.text.startsWith('+'));
  assert.ok(topItem && topCapture);
  assert.ok(Math.abs(topItem.y - topCapture.y) >= 18, `expected top-edge separation >= 18px, got capture=${topCapture.y}, item=${topItem.y}`);
  assert.ok(topItem.y >= 22 && topItem.y <= 578, `expected top-edge label in-bounds, got y=${topItem.y}`);

  // Horizontally distant item floating text keeps its own y without shifting.
  const farSource = new Engine(); farSource.start();
  for (const enemy of farSource.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
  farSource.toggleDraw();
  for (let i = 0; i < 10; i++) farSource.move('up');
  for (let i = 0; i < 20; i++) farSource.move('left');
  for (let i = 0; i < 9; i++) farSource.move('down');
  farSource.item = { kind: 'shield', x: 46, y: 58, life: 10 };

  const farApp = boot({ progress: savedEngine(farSource), reducedMotion: true });
  const getFarTexts = captureDrawnTexts(farApp);
  farApp.click('overlay-action');
  farApp.key('ArrowDown'); farApp.advance(120); farApp.release('ArrowDown');
  const farTexts = getFarTexts();
  const farItem = farTexts.find(t => t.text === '+150');
  const farCapture = farTexts.find(t => t.text !== '+150' && t.text.startsWith('+'));
  assert.ok(farItem && farCapture);
  assert.ok(Math.abs(farItem.x - farCapture.x) >= 150);
  assert.equal(farItem.y, farCapture.y);
});

test('itemPickup during final winning capture suppresses effect text and prioritizes win status', () => {
  const makeNearlyWonStage1 = itemKind => {
    const source = new Engine(); source.start();
    for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
    source.toggleDraw(); for (let i = 0; i < 59; i++) source.move('up');
    for (let i = 0; i < 24; i++) source.move('left');
    source.toggleDraw(); for (let i = 0; i < 58; i++) source.move('down');
    if (itemKind) source.item = { kind: itemKind, x: 36, y: 30, life: 10 };
    return source;
  };

  const baselineApp = boot({ progress: savedEngine(makeNearlyWonStage1(null)), reducedMotion: true });
  baselineApp.click('overlay-action');
  baselineApp.key('ArrowDown'); baselineApp.advance(150); baselineApp.release('ArrowDown');
  const baselineScore = baselineApp.saved().snapshot.score;

  for (const kind of ['freeze', 'shield']) {
    const app = boot({ progress: savedEngine(makeNearlyWonStage1(kind)), reducedMotion: true });
    app.click('overlay-action');
    app.key('ArrowDown'); app.advance(150); app.release('ArrowDown');
    const snap = app.saved().snapshot;
    assert.equal(snap.state, 'won', kind);
    assert.equal(snap.score, baselineScore + 150, `${kind} item +150 awarded during winning capture`);
    assert.deepEqual(snap.effects, { freeze: 0, boost: 0, shield: false }, kind);
    assert.equal(app.$('hud-effects').hidden, true, kind);
    assert.doesNotMatch(app.$('status').textContent, /얼음|멈춰|방패|질주|빨라져/, kind);
    assert.match(app.$('status').textContent, /1스테이지 클리어/, kind);
  }

  // Final stage (complete) with enclosed boost item also clears effects and prioritizes all-clear status.
  const makeNearlyComplete = itemKind => {
    const finalSource = new Engine({ stageIndex: 9 }); finalSource.start();
    for (const enemy of finalSource.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
    finalSource.player = { x: 10, y: 0 }; finalSource.anchor = { x: 10, y: 0 };
    finalSource.toggleDraw();
    for (let i = 0; i < 10; i++) finalSource.move('down');
    for (let i = 0; i < 9; i++) finalSource.move('left');
    if (itemKind) finalSource.item = { kind: itemKind, x: 60, y: 40, life: 10 };
    return finalSource;
  };
  const finalBase = boot({ progress: savedEngine(makeNearlyComplete(null)), reducedMotion: true });
  finalBase.click('overlay-action');
  finalBase.key('ArrowLeft'); finalBase.advance(150); finalBase.release('ArrowLeft');
  const finalBaseScore = finalBase.saved().snapshot.score;

  const finalApp = boot({ progress: savedEngine(makeNearlyComplete('boost')), reducedMotion: true });
  finalApp.click('overlay-action');
  finalApp.key('ArrowLeft'); finalApp.advance(150); finalApp.release('ArrowLeft');
  const finalSnap = finalApp.saved().snapshot;
  assert.equal(finalSnap.state, 'complete');
  assert.equal(finalSnap.score, finalBaseScore + 150, 'boost item +150 awarded during final complete capture');
  assert.deepEqual(finalSnap.effects, { freeze: 0, boost: 0, shield: false });
  assert.equal(finalApp.$('hud-effects').hidden, true);
  assert.doesNotMatch(finalApp.$('status').textContent, /얼음|멈춰|방패|질주|빨라져/);
  assert.match(finalApp.$('status').textContent, /모든 스테이지 클리어/);
});

test('short portrait and landscape viewports keep minimum 16:10 arena size and allow vertical scrolling without altering standard viewports', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  function parseRules(source, media = null, out = []) {
    let i = 0;
    while (i < source.length) {
      while (i < source.length && /\s/.test(source[i])) i++;
      if (i >= source.length) break;
      const brace = source.indexOf('{', i);
      if (brace === -1) break;
      const header = source.slice(i, brace).trim();
      let depth = 1, j = brace + 1;
      while (j < source.length && depth > 0) {
        if (source[j] === '{') depth++;
        else if (source[j] === '}') depth--;
        j++;
      }
      const body = source.slice(brace + 1, j - 1);
      if (header.startsWith('@media')) {
        parseRules(body, header.slice('@media'.length).trim(), out);
      } else {
        const decls = {};
        for (const part of body.split(';')) {
          const colon = part.indexOf(':');
          if (colon === -1) continue;
          decls[part.slice(0, colon).trim()] = part.slice(colon + 1).trim();
        }
        for (const selector of header.split(',').map(s => s.trim())) {
          out.push({ media, selector, decls });
        }
      }
      i = j;
    }
    return out;
  }

  function mediaMatches(query, vp) {
    if (!query) return true;
    return query.split(',').some(branch => {
      const clauses = [...branch.matchAll(/\(([^)]+)\)/g)].map(m => m[1].trim());
      return clauses.every(clause => {
        const [prop, rawVal] = clause.split(':').map(s => s.trim());
        if (prop === 'orientation') return rawVal === 'portrait' ? vp.h >= vp.w : vp.w > vp.h;
        if (prop === 'pointer') return rawVal === vp.pointer;
        const px = parseFloat(rawVal);
        if (prop === 'max-width') return vp.w <= px;
        if (prop === 'min-width') return vp.w >= px;
        if (prop === 'max-height') return vp.h <= px;
        if (prop === 'min-height') return vp.h >= px;
        return false;
      });
    });
  }

  function evalWidthExpr(expr, containerW, svh) {
    const normalized = expr
      .replace(/env\([^)]+\)/g, '0')
      .replace(/100svh/g, String(svh))
      .replace(/100%/g, String(containerW))
      .replace(/(\d+(?:\.\d+)?)px/g, '$1')
      .replace(/\bmin\(/g, 'Math.min(')
      .replace(/\bmax\(/g, 'Math.max(')
      .replace(/\bcalc\(/g, '(');
    return vm.runInNewContext(normalized);
  }

  const rules = parseRules(css);
  function computeLayout(vp) {
    const arenaStyle = {};
    const shellStyle = {};
    for (const rule of rules) {
      if (!mediaMatches(rule.media, vp)) continue;
      if (rule.selector === '.arena') Object.assign(arenaStyle, rule.decls);
      if (rule.selector === '.shell') Object.assign(shellStyle, rule.decls);
    }
    const width = evalWidthExpr(arenaStyle.width, vp.containerW, vp.h);
    const height = width * 5 / 8;
    return { width, height, arenaStyle, shellStyle };
  }

  // Short portrait screens (including 390x404) never collapse to 0x0, keep 16:10 (>= 256x160), and allow page vertical scroll.
  for (const vp of [
    { name: '390x404', w: 390, h: 404, pointer: 'coarse', containerW: 362 },
    { name: '390x390', w: 390, h: 390, pointer: 'coarse', containerW: 362 },
    { name: '320x404', w: 320, h: 404, pointer: 'coarse', containerW: 300 }
  ]) {
    const layout = computeLayout(vp);
    assert.equal(layout.width, 256, vp.name);
    assert.equal(layout.height, 160, vp.name);
    assert.equal(layout.arenaStyle['aspect-ratio'], '8/5', vp.name);
    assert.notEqual(layout.shellStyle.overflow, 'hidden', `${vp.name} should scroll vertically`);
    assert.notEqual(layout.shellStyle.height, '100svh', `${vp.name} should not lock shell height to 100svh`);
  }

  // Ultra-short landscape also keeps minimum 256x160 and unlocks shell vertical scroll.
  const ultraShortLandscape = computeLayout({ w: 640, h: 240, pointer: 'coarse', containerW: 376 });
  assert.equal(ultraShortLandscape.width, 256);
  assert.equal(ultraShortLandscape.height, 160);
  assert.equal(ultraShortLandscape.shellStyle.overflow, 'visible');
  assert.equal(ultraShortLandscape.shellStyle.height, 'auto');
  assert.equal(ultraShortLandscape.arenaStyle['max-height'], 'none');

  // Ultra-short desktop window also keeps minimum 256x160.
  const ultraShortDesktop = computeLayout({ w: 1280, h: 220, pointer: 'fine', containerW: 964 });
  assert.equal(ultraShortDesktop.width, 256);
  assert.equal(ultraShortDesktop.height, 160);

  // Existing standard viewports remain completely unchanged.
  const standardCases = [
    { name: '320x568', vp: { w: 320, h: 568, pointer: 'coarse', containerW: 300 }, w: 262.4, h: 164 },
    { name: '390x844', vp: { w: 390, h: 844, pointer: 'coarse', containerW: 362 }, w: 362, h: 226.25 },
    { name: '568x320', vp: { w: 568, h: 320, pointer: 'coarse', containerW: 304 }, w: 304, h: 190 },
    { name: '844x390', vp: { w: 844, h: 390, pointer: 'coarse', containerW: 558 }, w: 403.2, h: 252 },
    { name: '1280x800', vp: { w: 1280, h: 800, pointer: 'fine', containerW: 964 }, w: 921.6, h: 576 }
  ];
  for (const c of standardCases) {
    const layout = computeLayout(c.vp);
    assert.ok(Math.abs(layout.width - c.w) < 0.01, `${c.name} width=${layout.width} expected=${c.w}`);
    assert.ok(Math.abs(layout.height - c.h) < 0.01, `${c.name} height=${layout.height} expected=${c.h}`);
  }

  // Runtime check at 390x404 with a 256x160 canvas rect boots and plays cleanly.
  const app = boot();
  app.$('game').getBoundingClientRect = () => ({ left: 0, top: 0, width: 256, height: 160 });
  app.win.innerWidth = 390; app.win.innerHeight = 404;
  app.win.dispatch('resize');
  app.click('overlay-action');
  app.advance(100);
  assert.equal(app.saved().snapshot.state, 'playing');
});

test('touch drag moves on canvas and pad only while held, stops on release/cancel/capture/lifeLost/wall hit, ignores second finger, and switches cleanly with keyboard', () => {
  // 1. Drag on canvas moves while held and stops immediately on pointerup (and pointercancel on pad).
  const app = boot();
  app.click('overlay-action');
  const canvas = app.$('game');
  const pad = app.$('swipe-pad');
  // Dragging up into SEA before pressing draw-touch must not start a trail.
  canvas.dispatch('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 200, clientY: 200, button: 0, timeStamp: 50 });
  app.doc.dispatch('pointermove', { pointerId: 10, pointerType: 'touch', clientX: 200, clientY: 160, timeStamp: 70 });
  app.advance(150);
  app.doc.dispatch('pointerup', { pointerId: 10, pointerType: 'touch', clientX: 200, clientY: 160, timeStamp: 90 });
  assert.deepEqual(app.saved().snapshot.player, { x: 48, y: 59 });
  assert.equal(app.saved().snapshot.trail.length, 0);

  app.click('draw-touch');
  canvas.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 200, button: 0, timeStamp: 100 });
  app.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 160, timeStamp: 140 });
  assert.equal(pad.dataset.dir, 'up');
  app.advance(200);
  // Second finger dragging on pad/canvas is ignored while finger 1 is held.
  pad.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 60, button: 0, timeStamp: 350 });
  app.doc.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 120, clientY: 60, timeStamp: 370 });
  app.doc.dispatch('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 120, clientY: 60, timeStamp: 390 });
  assert.equal(pad.dataset.dir, 'up');
  app.advance(100);
  app.doc.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 160, timeStamp: 500 });
  assert.equal(pad.dataset.dir, '');
  app.click('pause-touch');
  const afterCanvasLift = app.saved().snapshot;
  assert.equal(afterCanvasLift.player.x, 48, 'second finger never steered player horizontally');
  assert.ok(afterCanvasLift.player.y < 59, 'dragging up on canvas after clicking draw-touch enters SEA');
  assert.ok(afterCanvasLift.trail.length > 0);
  app.click('overlay-action');
  app.advance(200);
  app.click('pause-touch');
  assert.deepEqual(app.saved().snapshot.player, afterCanvasLift.player, 'lifting finger stops movement immediately');

  // Resume, drag left on pad, then verify pointercancel stops movement immediately.
  app.click('overlay-action');
  pad.dispatch('pointerdown', { pointerId: 3, pointerType: 'touch', clientX: 120, clientY: 60, button: 0, timeStamp: 800 });
  app.doc.dispatch('pointermove', { pointerId: 3, pointerType: 'touch', clientX: 80, clientY: 60, timeStamp: 840 });
  assert.equal(pad.dataset.dir, 'left');
  app.advance(180);
  app.doc.dispatch('pointercancel', { pointerId: 3, pointerType: 'touch' });
  assert.equal(pad.dataset.dir, '');
  app.click('pause-touch');
  const posAtCancel = app.saved().snapshot.player;
  assert.ok(posAtCancel.x < afterCanvasLift.player.x);
  app.click('overlay-action');
  app.advance(200);
  app.click('pause-touch');
  assert.deepEqual(app.saved().snapshot.player, posAtCancel, 'pointercancel stops movement immediately');

  // 2. Capture stops a still-held finger in place until pushed >= 18px again, and keeps safe ground without auto-drawing into SEA.
  const capSource = new Engine({ stageIndex: 2 }); capSource.start();
  for (const enemy of capSource.enemies) { enemy.x = 20.5; enemy.y = 5.5; }
  capSource.player = { x: 0, y: 29 }; capSource.anchor = { x: 0, y: 29 };
  capSource.toggleDraw();
  for (let i = 0; i < 43; i++) capSource.move('right');
  assert.equal(capSource.player.x, 43);
  const capApp = boot({ progress: savedEngine(capSource), reducedMotion: true });
  const capPad = capApp.$('swipe-pad');
  capApp.click('overlay-action');
  capPad.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 60, clientY: 60, button: 0, timeStamp: 100 });
  capApp.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 90, clientY: 60, timeStamp: 140 });
  capApp.advance(150);
  // Capture landed on the interior safe island (44, 29) and cleared the held direction.
  assert.equal(capApp.saved().snapshot.captures, 1);
  assert.equal(capApp.saved().snapshot.trail.length, 0);
  assert.deepEqual(capApp.saved().snapshot.player, { x: 44, y: 29 });
  assert.equal(capPad.dataset.dir, '');
  assert.equal(capPad.classList.contains('active'), false);
  // Keeping the finger held still or moving < 18px keeps the player stopped on the island.
  capApp.advance(400);
  capApp.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 102, clientY: 60, timeStamp: 600 });
  capApp.advance(200);
  capApp.click('pause-touch');
  assert.deepEqual(capApp.saved().snapshot.player, { x: 44, y: 29 }, 'held finger stays stopped after capture until pushed >=18px');
  assert.equal(capApp.saved().snapshot.trail.length, 0);
  capApp.click('overlay-action');
  // Re-touch & capture scenario: pushing >= 18px without lifting after capture resumes movement across the safe island, stopping at SEA until draw-touch is clicked.
  const capApp2 = boot({ progress: savedEngine(capSource), reducedMotion: true });
  const capPad2 = capApp2.$('swipe-pad');
  capApp2.click('overlay-action');
  capPad2.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 60, clientY: 60, button: 0, timeStamp: 100 });
  capApp2.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 90, clientY: 60, timeStamp: 140 });
  capApp2.advance(150);
  assert.deepEqual(capApp2.saved().snapshot.player, { x: 44, y: 29 });
  assert.equal(capPad2.dataset.dir, '');
  capApp2.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 112, clientY: 60, timeStamp: 320 });
  assert.equal(capPad2.dataset.dir, 'right');
  capApp2.advance(500);
  capApp2.doc.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 112, clientY: 60, timeStamp: 850 });
  capApp2.click('pause-touch');
  assert.equal(capApp2.saved().snapshot.player.x, 51, 'pushing >=18px after capture resumes movement across safe island without auto-entering SEA');
  assert.equal(capApp2.saved().snapshot.trail.length, 0);
  capApp2.click('overlay-action');
  capApp2.click('draw-touch');
  capPad2.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 60, clientY: 60, button: 0, timeStamp: 900 });
  capApp2.doc.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 90, clientY: 60, timeStamp: 940 });
  capApp2.advance(200);
  capApp2.doc.dispatch('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 90, clientY: 60, timeStamp: 1150 });
  capApp2.click('pause-touch');
  assert.ok(capApp2.saved().snapshot.player.x > 51, 'after clicking draw-touch, dragging leaves safe island into SEA');
  assert.ok(capApp2.saved().snapshot.trail.length > 0);

  // 3. Losing a life stops held movement even if the finger stays down through respawn.
  const hitSource = new Engine(); hitSource.start();
  for (const enemy of hitSource.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
  const attacker = hitSource.enemies[0];
  attacker.x = 47.0; attacker.y = 57.5; attacker.vx = attacker.baseSpeed; attacker.vy = 0;
  attacker.turn = 5; attacker.warning = 0; attacker.dashTime = 0;
  const hitApp = boot({ progress: savedEngine(hitSource) });
  hitApp.click('overlay-action');
  hitApp.click('draw-touch');
  hitApp.$('swipe-pad').dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 90, button: 0, timeStamp: 100 });
  hitApp.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 50, timeStamp: 140 });
  // Keep finger down (no pointerup) through collision and 1s respawn, and even drag further.
  hitApp.advance(1500);
  hitApp.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 10, timeStamp: 1700 });
  hitApp.advance(200);
  hitApp.click('pause-touch');
  const afterLoss = hitApp.saved().snapshot;
  assert.equal(afterLoss.lives, 2);
  assert.equal(afterLoss.trail.length, 0);
  assert.deepEqual(afterLoss.player, { x: 48, y: 59 }, 'held finger stays stopped after lifeLost and respawn');
  assert.equal(hitApp.$('swipe-pad').dataset.dir, '');

  // 4. Pushing into the outer wall clears held touch direction, allows turning without lifting, and keyboard restores manual arming without lighting pad arrows.
  const wallApp = boot();
  wallApp.click('overlay-action');
  const wallPad = wallApp.$('swipe-pad');
  wallPad.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 40, button: 0, timeStamp: 100 });
  wallApp.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 80, clientY: 80, timeStamp: 140 });
  assert.equal(wallPad.dataset.dir, 'down');
  wallApp.advance(50);
  assert.equal(wallPad.dataset.dir, '', 'hitting the wall clears held touch direction');
  wallApp.doc.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 55, clientY: 80, timeStamp: 200 });
  assert.equal(wallPad.dataset.dir, 'left');
  wallApp.advance(120);
  wallApp.doc.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 55, clientY: 80, timeStamp: 340 });
  assert.equal(wallPad.dataset.dir, '');
  wallApp.click('pause-touch');
  const wallPos = wallApp.saved().snapshot.player;
  assert.ok(wallPos.x < 48 && wallPos.y === 59);
  wallApp.click('overlay-action');

  // Switch back to keyboard: ArrowUp without Space must NOT auto-draw into SEA and pad arrows stay off.
  wallApp.key('ArrowUp');
  assert.equal(wallPad.dataset.dir, '');
  assert.ok(wallPad.querySelectorAll('[data-dir]').every(node => !node.classList.contains('active')));
  wallApp.advance(150);
  wallApp.release('ArrowUp');
  wallApp.key('KeyP');
  assert.deepEqual(wallApp.saved().snapshot.player, wallPos);
  assert.equal(wallApp.saved().snapshot.trail.length, 0);
});

test('touch layout shows draw-touch button, removes auto-draw badge, and configures swipe pad hint and touch-action', () => {
  const app = boot();
  assert.equal(app.$('draw-touch').hidden, false);
  assert.equal(app.$('draw-touch').getAttribute('hidden'), null);
  assert.ok(app.$('draw-touch').getClientRects().length > 0);
  assert.equal(app.doc.querySelector('.auto-draw-badge'), null);
  assert.equal(app.$('abort-touch').hidden, false);
  assert.equal(app.$('pause-touch').hidden, false);
  assert.equal(app.$('draw').hidden, false);
  assert.ok(app.$('swipe-pad'));
  assert.equal(app.$('swipe-pad').querySelectorAll('[data-dir]').length, 4);

  assert.doesNotMatch(app.$('overlay-copy').textContent, /자동으로 그어져|자동 선 긋기|선이 자동으로/);
  assert.match(app.$('overlay-copy').textContent, /선 긋기 켜기/);
  app.click('overlay-action');
  assert.doesNotMatch(app.$('status').textContent, /자동으로 그어져|자동 선 긋기|선이 자동으로/);
  assert.match(app.$('status').textContent, /선 긋기 켜기/);

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /누른 채 밀면 그 방향으로 이동 · 손을 떼면 멈춤/);
  assert.match(html, /선 긋기 켜기/);
  assert.doesNotMatch(html, /자동 선 긋기|자동으로 그어져|선이 자동으로/);
  assert.doesNotMatch(html, /톡 치면 멈춤|톡 쳐서 멈춤|톡 멈춤|계속 움직여/);

  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /\.swipe-pad\{[^}]*touch-action:none[^}]*user-select:none/);
  assert.match(css, /\.swipe-pad\.active\{/);
  assert.doesNotMatch(css, /\.swipe-pad\.latched/);
  assert.match(css, /canvas\{[^}]*touch-action:none[^}]*user-select:none/);
  assert.doesNotMatch(css, /\.touch-actions #draw-touch\{display:none\}/);
  assert.doesNotMatch(css, /\.auto-draw-badge/);
  for (const match of css.matchAll(/\.touch-actions button\{[^}]*min-height:(\d+)px/g)) {
    assert.ok(Number(match[1]) >= 44, `touch-actions button min-height must stay >= 44px, got ${match[1]}`);
  }
});
