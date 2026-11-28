(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NeonControls = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SWIPE_THRESHOLD = 18;
  const TURN_THRESHOLD = 34;

  const DIRECTIONS = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right'
  };
  const KEY_CODES = {
    ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
    w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', p: 'KeyP', x: 'KeyX',
    f: 'KeyF', m: 'KeyM', ' ': 'Space', Escape: 'Escape', Esc: 'Escape'
  };

  /** Determine cardinal direction from a drag delta once past the pixel threshold. */
  function directionFromSwipe(dx, dy, threshold = SWIPE_THRESHOLD) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(threshold) || threshold <= 0) return null;
    if (Math.hypot(dx, dy) < threshold) return null;
    return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
  }

  function createControls(options = {}) {
    const { pad, canvas } = options;
    const doc = options.document || (pad && pad.ownerDocument) || (canvas && canvas.ownerDocument) ||
      (typeof document !== 'undefined' ? document : null);
    const win = options.window || (doc && doc.defaultView) ||
      (typeof window !== 'undefined' ? window : null);
    const surfaces = [];
    if (pad) surfaces.push(pad);
    if (canvas && canvas !== pad) surfaces.push(canvas);
    const indicators = pad && pad.querySelectorAll ? Array.from(pad.querySelectorAll('[data-dir]')) : [];
    const swipeThreshold = Number.isFinite(options.swipeThreshold) && options.swipeThreshold > 0 ? options.swipeThreshold : SWIPE_THRESHOLD;
    const turnThreshold = Number.isFinite(options.turnThreshold) && options.turnThreshold > 0 ? options.turnThreshold : TURN_THRESHOLD;
    const keys = new Map();
    const removers = [];
    let enabled = true;
    let destroyed = false;
    let sequence = 0;
    let pointer = null;
    let inputMode = 'keyboard';
    let published = null;
    const isPlaying = () => enabled && !destroyed && (options.isPlaying ? options.isPlaying() : true);
    const isPaused = () => enabled && !destroyed && Boolean(options.isPaused && options.isPaused());

    function setInputMode(nextMode) {
      if (nextMode !== inputMode) {
        inputMode = nextMode;
        if (options.onInputMode) options.onInputMode(inputMode);
      }
    }

    function keyboardDirection() {
      let active = null;
      for (const held of keys.values()) if (!active || held.order > active.order) active = held;
      return active ? active.direction : null;
    }

    function touchDirection() {
      if (!isPlaying() || !pointer) return null;
      return pointer.direction;
    }

    function direction() {
      if (!isPlaying()) return null;
      return keyboardDirection() || touchDirection();
    }

    function publish() {
      const next = direction();
      const padDir = keys.size ? null : touchDirection();
      for (const indicator of indicators) {
        if (indicator.classList) indicator.classList.toggle('active', indicator.dataset.dir === padDir);
      }
      if (pad) {
        if (pad.dataset) pad.dataset.dir = padDir || '';
        if (pad.classList) pad.classList.toggle('active', Boolean(padDir));
      }
      if (next !== published) {
        published = next;
        if (options.onChange) options.onChange(next);
      }
    }

    function listen(target, name, handler, listenerOptions) {
      if (!target || !target.addEventListener) return;
      target.addEventListener(name, handler, listenerOptions);
      removers.push(() => target.removeEventListener(name, handler, listenerOptions));
    }

    function releasePointer() {
      const previous = pointer;
      pointer = null;
      // Clear ownership before release: lostpointercapture may dispatch synchronously.
      if (previous && previous.target && previous.target.releasePointerCapture) {
        try {
          if (!previous.target.hasPointerCapture || previous.target.hasPointerCapture(previous.id)) {
            previous.target.releasePointerCapture(previous.id);
          }
        } catch (_) { /* The browser may already have released a cancelled touch. */ }
      }
    }

    function clearTouchDirection() {
      if (pointer) {
        pointer.direction = null;
        pointer.anchorX = pointer.lastX;
        pointer.anchorY = pointer.lastY;
      }
      publish();
    }

    function clear() {
      keys.clear();
      releasePointer();
      publish();
    }

    function editable(target) {
      if (!target) return false;
      if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '')) return true;
      return Boolean(target.closest && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
    }

    function nativeButton(target) {
      return Boolean(target && (target.tagName === 'BUTTON' ||
        (target.closest && target.closest('button, [role="button"]'))));
    }

    function codeOf(event) {
      return event.code || KEY_CODES[event.key] || KEY_CODES[String(event.key || '').toLowerCase()];
    }

    function keydown(event) {
      if (!enabled || destroyed || event.ctrlKey || event.metaKey || event.altKey || editable(event.target)) return;
      const code = codeOf(event);
      const next = DIRECTIONS[code];
      if (next) {
        if (!isPlaying()) return;
        event.preventDefault();
        if (pointer) {
          pointer.direction = null;
          pointer.anchorX = pointer.lastX;
          pointer.anchorY = pointer.lastY;
        }
        setInputMode('keyboard');
        if (!keys.has(code)) keys.set(code, { direction: next, order: ++sequence });
        publish();
        return;
      }
      if (code === 'Space' && nativeButton(event.target)) return;
      let callback = null;
      if (code === 'Space' && isPlaying()) { setInputMode('keyboard'); callback = options.onDraw; }
      else if (code === 'KeyX' && isPlaying()) callback = options.onAbort;
      else if ((code === 'KeyP' || code === 'Escape') && (isPlaying() || isPaused())) callback = options.onPause;
      else if (code === 'KeyF') callback = options.onFullscreen;
      else if (code === 'KeyM') callback = options.onMenu;
      if (callback) {
        event.preventDefault();
        if (!event.repeat) callback();
      }
    }

    function keyup(event) {
      if (keys.delete(codeOf(event))) {
        if (!keys.size && pointer && pointer.direction) setInputMode('touch');
        publish();
      }
    }

    function applySwipeMove(x, y) {
      pointer.lastX = x;
      pointer.lastY = y;
      const dx = x - pointer.anchorX;
      const dy = y - pointer.anchorY;
      const dir = pointer.direction;
      if (!dir) {
        const next = directionFromSwipe(dx, dy, swipeThreshold);
        if (next) {
          pointer.anchorX = x;
          pointer.anchorY = y;
          pointer.direction = next;
          if (!keys.size) setInputMode('touch');
          publish();
        }
        return;
      }
      const horizontal = dir === 'left' || dir === 'right';
      const along = horizontal ? (dir === 'right' ? dx : -dx) : (dir === 'down' ? dy : -dy);
      const perp = horizontal ? dy : dx;
      const across = Math.abs(perp);
      if (along >= swipeThreshold && along >= across) {
        pointer.anchorX = x;
        pointer.anchorY = y;
        return;
      }
      let next = null;
      if (across >= turnThreshold && across >= 1.6 * Math.abs(along)) {
        next = horizontal ? (perp < 0 ? 'up' : 'down') : (perp < 0 ? 'left' : 'right');
      } else if (-along >= turnThreshold && -along >= 1.6 * across) {
        next = horizontal ? (dir === 'right' ? 'left' : 'right') : (dir === 'down' ? 'up' : 'down');
      }
      if (next) {
        pointer.anchorX = x;
        pointer.anchorY = y;
        pointer.direction = next;
        if (!keys.size) setInputMode('touch');
        publish();
      }
    }

    function pointerdown(surface, event) {
      if (!isPlaying() || (event.pointerType === 'mouse' && event.button !== 0)) return;
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      event.preventDefault();
      if (pointer) return; // A second finger can use abort/pause without stealing direction.
      pointer = {
        id: event.pointerId,
        target: surface,
        anchorX: event.clientX,
        anchorY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        direction: null
      };
      if (surface && surface.setPointerCapture) {
        try { surface.setPointerCapture(event.pointerId); } catch (_) { /* Document listeners cover a missing capture. */ }
      }
      if (canvas && canvas.focus) canvas.focus({ preventScroll: true });
    }

    function pointermove(event) {
      if (!pointer || event.pointerId !== pointer.id) return;
      if (!isPlaying()) { clear(); return; }
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      event.preventDefault();
      applySwipeMove(event.clientX, event.clientY);
    }

    function endPointer(event) {
      if (!pointer || event.pointerId !== pointer.id) return;
      if (!isPlaying()) { clear(); return; }
      releasePointer();
      publish();
    }

    listen(doc, 'keydown', keydown);
    listen(doc, 'keyup', keyup);
    for (const surface of surfaces) {
      listen(surface, 'pointerdown', event => pointerdown(surface, event), { passive: false });
      listen(surface, 'lostpointercapture', endPointer);
      listen(surface, 'contextmenu', event => { if (isPlaying()) event.preventDefault(); });
    }
    // Captured events bubble to document. These listeners also work when capture is unavailable.
    listen(doc, 'pointermove', pointermove, { passive: false });
    listen(doc, 'pointerup', endPointer);
    listen(doc, 'pointercancel', endPointer);
    listen(win, 'blur', clear);
    // Mobile browsers fire resize when the address bar slides during a drag, so only rotation clears input.
    listen(win, 'orientationchange', clear);
    listen(doc, 'visibilitychange', () => { if (doc.hidden) clear(); });

    return {
      getDirection: direction,
      getInputMode: () => inputMode,
      clearTouchDirection,
      clear,
      setEnabled(value) {
        enabled = Boolean(value);
        if (!enabled) clear();
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clear();
        for (const remove of removers) remove();
      }
    };
  }

  return { createControls, directionFromSwipe, SWIPE_THRESHOLD, TURN_THRESHOLD };
});
