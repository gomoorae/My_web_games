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
  getBoundingClientRect() { return this.id === 'dpad' ? { left: 0, top: 0, width: 150, height: 150 } : { left: 0, top: 0, width: 960, height: 600 }; }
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

test('mobile direction drag moves along both axes without releasing the pad', () => {
  const app = boot(); app.click('overlay-action'); app.click('draw-touch');
  const pad = app.$('dpad'), up = pad.querySelectorAll('[data-dir]').find(node => node.dataset.dir === 'up');
  up.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 75, clientY: 10, button: 0 });
  app.advance(250);
  app.doc.dispatch('pointermove', { pointerId: 1, clientX: 140, clientY: 75 });
  app.advance(250);
  app.doc.dispatch('pointerup', { pointerId: 1 });
  app.click('pause-touch');
  const saved = app.saved().snapshot;
  assert.ok(saved.player.y < 59);
  assert.ok(saved.player.x > 48);
  assert.equal(saved.state, 'paused');
  assert.ok(pad.querySelectorAll('[data-dir]').every(node => !node.classList.contains('pressed')));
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
  assert.match(app.$('dialog-body').textContent, /손가락을 밀어/);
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

test('win reveal delays the clear overlay for 1.5s unless reduced-motion is enabled, and footer shows v0.6.0', () => {
  const makeNearlyWon = () => {
    const source = new Engine(); source.start();
    for (const enemy of source.enemies) { enemy.x = 2.5; enemy.y = 2.5; }
    source.toggleDraw(); for (let i = 0; i < 59; i++) source.move('up');
    for (let i = 0; i < 24; i++) source.move('left');
    source.toggleDraw(); for (let i = 0; i < 58; i++) source.move('down');
    return source;
  };
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /NEON TERRITORY <b>v0\.6\.0<\/b>/);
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
