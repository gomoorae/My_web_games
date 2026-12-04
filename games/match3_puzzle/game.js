(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const boardEl = $('board'), gemsEl = $('gems'), effects = $('effects'), dialog = $('overlay');
  const boardShell = boardEl.parentElement || (typeof document.querySelector === 'function' ? document.querySelector('.board-shell') : null);
  const gameCard = (boardShell && typeof boardShell.closest === 'function' ? boardShell.closest('.game-card') : null)
    || (typeof document.querySelector === 'function' ? document.querySelector('.game-card') : null);
  const live = new Match3.LiveRound();
  const names = ['노란 원', '파란 사각형', '초록 마름모', '보라 삼각형', '분홍 별', '주홍 육각형'];
  const powerNames = { row: '가로 라인', column: '세로 라인', bomb: '폭탄', color: '컬러볼' };
  const marks = { row: '↔', column: '↕', bomb: '✦', color: '✧' };
  const colors = ['#f5b301', '#2f7df6', '#1fb86f', '#9b51e0', '#ff5fa8', '#f0562f'];
  const PENDING_TTL_MS = 350, PARTICLE_LIMIT = 40, ARIA_INTERVAL_MS = 200, BANNER_MS = 1300;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STORE = 'gomoorae.match3.v2';
  const RECORD_KEYS = ['bestScore', 'bestChain', 'bestRound'];
  const animations = new Set();
  const banners = new Set();
  const gemMap = new Map();
  const ariaCache = new Array(64).fill('');
  let record = { bestScore: 0, bestChain: 0, bestRound: 0, sound: true }, storageOK = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {};
    for (const key of RECORD_KEYS) if (Number.isSafeInteger(saved[key]) && saved[key] >= 0) record[key] = saved[key];
    if (typeof saved.sound === 'boolean') record.sound = saved.sound;
  } catch { storageOK = false; }

  let selected = null, gesture = null, targetIndex = null, pendingSwap = null;
  let hinted = [], focusIndex = 0, renderGen = 0, lastAriaAt = -Infinity;
  let last = null, lastAction = performance.now(), hintUntil = 0, stripUntil = 0;
  let mode = 'start', previousBest = record.bestScore, resultShown = false, feverCount = 0;
  let audio = null, shakeAnim = null, bankPopAnim = null, cellSize = 40, pitch = 46;
  const hud = {
    score: null, roundText: null, effHidden: null, effText: null, seconds: null, fill: null,
    bankFill: null, bankFull: null, bankValue: null, bonusText: null, bonusWarn: null, bonusFull: null,
    urgent: null, clockTone: null, fever: null, momFill: null, momHot: null, momLabel: null,
    pauseDisabled: null, busy: null
  };

  const buttons = Array.from({ length: 64 }, (_, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cell';
    button.dataset.index = String(i);
    button.tabIndex = i === 0 ? 0 : -1;
    button.setAttribute('aria-pressed', 'false');
    boardEl.appendChild(button);
    return button;
  });

  function formatSec(seconds) {
    const rounded = Math.round(Math.max(0, seconds) * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  function formatClock(ms) {
    const totalSec = Math.floor((Math.max(0, ms) + 1e-6) / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function saveRecord() {
    try {
      let latest = {};
      try { latest = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { /* Replace a damaged record on the next successful save. */ }
      for (const key of RECORD_KEYS) {
        if (Number.isSafeInteger(latest[key]) && latest[key] >= 0) record[key] = Math.max(record[key], latest[key]);
      }
      localStorage.setItem(STORE, JSON.stringify(record));
      storageOK = true;
    } catch { storageOK = false; }
    $('storageNote').textContent = storageOK ? '기록은 이 브라우저에 저장됩니다.' : '이 브라우저에서는 기록을 저장할 수 없어요.';
  }

  function updateRecord() {
    const reachedRound = live.status === 'idle' ? 0 : live.round;
    const changed = live.score > record.bestScore || live.maxChain > record.bestChain || reachedRound > record.bestRound;
    record.bestScore = Math.max(record.bestScore, live.score);
    record.bestChain = Math.max(record.bestChain, live.maxChain);
    record.bestRound = Math.max(record.bestRound, reachedRound);
    if (changed) saveRecord();
    $('bestScore').textContent = record.bestScore.toLocaleString('ko-KR');
    $('bestChain').textContent = record.bestChain ? `${record.bestChain}연쇄` : '—';
    $('currentChain').textContent = live.maxChain ? `${live.maxChain}연쇄` : '—';
    $('bestRound').textContent = record.bestRound ? `${record.bestRound}라운드` : '—';
    $('newBest').hidden = !(live.score > previousBest);
  }

  function enableAudio() {
    if (!record.sound) return;
    try {
      if (!audio) { const Audio = window.AudioContext || window.webkitAudioContext; if (Audio) audio = new Audio(); }
      if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
    } catch { /* Sound is optional; blocked audio never interrupts a round. */ }
  }

  function tone(kind, chain = 1) {
    if (!record.sound || !audio || audio.state !== 'running' || (dialog.open && mode === 'pause')) return;
    try {
      const notes = kind === 'power' ? [0, 4, 7, 12] : kind === 'end' ? [7, 4, 0] : kind === 'wrong' ? [-12] : kind === 'select' ? [0] : [0, 7];
      const base = kind === 'wrong' ? 260 : kind === 'select' ? 460 : 380 * Math.pow(2, Math.min(chain - 1, 9) / 12);
      notes.forEach((note, i) => {
        const at = audio.currentTime + i * .055, osc = audio.createOscillator(), gain = audio.createGain();
        osc.type = 'sine'; osc.frequency.value = base * Math.pow(2, note / 12);
        gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(kind === 'select' ? .025 : .045, at + .008);
        gain.gain.exponentialRampToValueAtTime(.001, at + .17);
        osc.connect(gain); gain.connect(audio.destination); osc.start(at); osc.stop(at + .19);
        osc.onended = () => { osc.disconnect(); gain.disconnect(); };
      });
    } catch { /* Keep play available on devices without Web Audio. */ }
  }

  function updateSoundButton() {
    $('soundBtn').textContent = record.sound ? '소리 켜짐' : '소리 꺼짐';
    $('soundBtn').setAttribute('aria-pressed', String(record.sound));
  }

  function canInput() {
    return live.status === 'running' && !dialog.open;
  }

  function clearSelection() {
    if (!selected) return;
    const btn = buttons[selected.index];
    btn.classList.remove('selected');
    btn.setAttribute('aria-pressed', 'false');
    selected = null;
  }

  function setSelection(index, tileId) {
    if (selected) clearSelection();
    selected = { index, tileId };
    const btn = buttons[index];
    btn.classList.add('selected');
    btn.setAttribute('aria-pressed', 'true');
  }

  function validateSelection() {
    if (!selected) return;
    const tile = live.cells[selected.index];
    if (!tile || tile.id !== selected.tileId || tile.state === 'clear' || tile.state === 'shuffle') {
      clearSelection();
    }
  }

  function clearHint() {
    hintUntil = 0;
    if (!hinted.length) return;
    for (const i of hinted) buttons[i].classList.remove('hint');
    hinted = [];
  }

  function touchAction() {
    lastAction = performance.now();
    clearHint();
  }

  function setStrip(text, active = true, now = null) {
    $('comboText').textContent = text;
    $('comboText').classList.toggle('active', active);
    stripUntil = now !== null ? now + 2000 : 0;
  }

  function motion(element, frames, duration, easing = 'cubic-bezier(.2,.7,.2,1)') {
    if (!element || typeof element.animate !== 'function') return null;
    const animation = element.animate(frames, { duration, easing });
    animations.add(animation);
    animation.finished.catch(() => {}).finally(() => { animations.delete(animation); });
    return animation;
  }

  function removeBanner(entry) {
    if (!banners.has(entry)) return;
    banners.delete(entry);
    if (entry.timer !== null && typeof clearTimeout === 'function') clearTimeout(entry.timer);
    entry.el.remove();
  }

  function clearBanners() {
    for (const entry of [...banners]) removeBanner(entry);
  }

  function cleanupBanners(now) {
    for (const entry of [...banners]) {
      if (now >= entry.removeAt) removeBanner(entry);
    }
  }

  function showBanner(title, sub, kind, durationMs, now) {
    clearBanners();
    const el = document.createElement('div');
    el.className = `banner banner-${kind}`;
    const titleEl = document.createElement('strong');
    titleEl.className = 'banner-title';
    titleEl.textContent = title;
    el.appendChild(titleEl);
    if (sub) {
      const subEl = document.createElement('span');
      subEl.className = 'banner-sub';
      subEl.textContent = sub;
      el.appendChild(subEl);
    }
    effects.appendChild(el);
    const at = now ?? performance.now();
    const waitMs = durationMs + (reduced.matches ? 0 : 80);
    const entry = { el, removeAt: at + waitMs, timer: null };
    banners.add(entry);
    if (!reduced.matches) {
      el.addEventListener('animationend', () => removeBanner(entry), { once: true });
    }
    if (typeof setTimeout === 'function') {
      entry.timer = setTimeout(() => removeBanner(entry), waitMs);
    }
  }

  function popBonusText() {
    if (reduced.matches) return;
    if (bankPopAnim) bankPopAnim.cancel();
    bankPopAnim = motion($('bonusText'), [
      { transform: 'scale(1)' },
      { transform: 'scale(1.18)' },
      { transform: 'scale(1)' }
    ], 220, 'cubic-bezier(.2,.8,.3,1)');
  }

  function cancelMotion() {
    animations.forEach(a => a.cancel());
    animations.clear();
    clearBanners();
    shakeAnim = null;
    bankPopAnim = null;
    effects.replaceChildren();
  }

  function effect(element) {
    effects.appendChild(element);
    element.addEventListener('animationend', () => element.remove(), { once: true });
  }

  function shakeBoard() {
    if (reduced.matches || !boardShell) return;
    if (shakeAnim) shakeAnim.cancel();
    shakeAnim = motion(boardShell, [
      { transform: 'translate3d(0,0,0)' },
      { transform: 'translate3d(-3px,2px,0)' },
      { transform: 'translate3d(3px,-2px,0)' },
      { transform: 'translate3d(-2px,-1px,0)' },
      { transform: 'translate3d(2px,1px,0)' },
      { transform: 'translate3d(0,0,0)' }
    ], 180, 'ease-out');
  }

  function measure(force = false) {
    const r0 = buttons[0].getBoundingClientRect();
    const r7 = buttons[7].getBoundingClientRect();
    if (!(r0.width > 0)) return false;
    const nextSize = r0.width;
    const nextPitch = r7.x > r0.x ? (r7.x - r0.x) / 7 : r0.width;
    const changed = force || Math.abs(nextSize - cellSize) > 0.01 || Math.abs(nextPitch - pitch) > 0.01;
    if (!changed) return false;
    cellSize = nextSize;
    pitch = nextPitch;
    gemsEl.style.setProperty('--gem-size', `${cellSize}px`);
    for (const entry of gemMap.values()) {
      entry.tx = NaN;
      entry.ty = NaN;
    }
    return true;
  }

  function createGemElement(tile) {
    const el = document.createElement('div');
    el.className = 'gem';
    el.dataset.tileId = String(tile.id);
    const face = document.createElement('div');
    const glyph = document.createElement('i');
    const mark = document.createElement('i');
    mark.className = 'power-mark';
    face.append(glyph, mark);
    el.appendChild(face);
    gemsEl.appendChild(el);
    return { el, face, glyph, mark, type: null, special: undefined, tx: NaN, ty: NaN, z: '', clearKey: null, anim: null, gen: 0 };
  }

  function clearGems() {
    for (const entry of gemMap.values()) {
      if (entry.anim) entry.anim.cancel();
    }
    gemMap.clear();
    gemsEl.replaceChildren();
  }

  function renderGems() {
    renderGen++;
    for (const tile of live.tiles) {
      let entry = gemMap.get(tile.id);
      if (!entry) {
        entry = createGemElement(tile);
        gemMap.set(tile.id, entry);
      }
      entry.gen = renderGen;

      if (tile.type !== entry.type || tile.special !== entry.special) {
        entry.type = tile.type;
        entry.special = tile.special;
        entry.el.dataset.type = String(tile.type);
        entry.el.dataset.special = tile.special || '';
        entry.face.className = `face type-${tile.type}${tile.special ? ` special-${tile.special}` : ''}`;
        entry.glyph.className = `glyph shape-${tile.type}`;
        entry.mark.textContent = marks[tile.special] || '';
      }

      const tx = Math.round(tile.x * pitch * 100) / 100;
      const ty = Math.round(tile.y * pitch * 100) / 100;
      if (tx !== entry.tx || ty !== entry.ty) {
        entry.tx = tx;
        entry.ty = ty;
        entry.el.style.transform = `translate3d(${tx}px,${ty}px,0)`;
      }

      const z = tile.state === 'clear' ? '2' : tile.state === 'swap' || tile.state === 'back' ? '1' : '';
      if (z !== entry.z) {
        entry.z = z;
        entry.el.style.zIndex = z;
      }

      if (tile.state === 'clear') {
        if (entry.anim) { entry.anim.cancel(); entry.anim = null; }
        entry.face.classList.remove('born');
        const t = Math.min(1, Math.max(0, tile.t));
        const scale = reduced.matches ? 1 : (t <= 0.3 ? 1 + 0.18 * (t / 0.3) : 1.18 - 0.98 * ((t - 0.3) / 0.7));
        const opacity = Math.max(0, 1 - t * t);
        const bright = reduced.matches ? 1 : (t < 0.45 ? 1 + 0.75 * (1 - t / 0.45) : 1);
        const sStr = scale.toFixed(3);
        const oStr = opacity.toFixed(3);
        const fStr = bright > 1.01 ? `brightness(${bright.toFixed(2)})` : '';
        const clearKey = `${sStr}|${oStr}|${fStr}`;
        if (clearKey !== entry.clearKey) {
          entry.clearKey = clearKey;
          entry.face.style.transform = reduced.matches ? '' : `scale(${sStr})`;
          entry.face.style.opacity = oStr;
          entry.face.style.filter = fStr;
        }
      } else if (entry.clearKey !== null) {
        entry.clearKey = null;
        entry.face.style.transform = '';
        entry.face.style.opacity = '';
        entry.face.style.filter = '';
      }
    }

    for (const [id, entry] of gemMap) {
      if (entry.gen !== renderGen) {
        if (entry.anim) entry.anim.cancel();
        entry.el.remove();
        gemMap.delete(id);
      }
    }
  }

  function cellLabel(i, tile) {
    const pos = `${Math.floor(i / 8) + 1}행 ${i % 8 + 1}열`;
    if (!tile) return `${pos}, 빈 칸`;
    if (tile.special === 'color') return `${pos}, 컬러볼`;
    return `${pos}, ${names[tile.type]}${tile.special ? `, ${powerNames[tile.special]}` : ''}`;
  }

  function syncAriaLabels(force = false, now = 0) {
    if (!force && now - lastAriaAt < ARIA_INTERVAL_MS) return;
    lastAriaAt = now;
    for (let i = 0; i < 64; i++) {
      const label = cellLabel(i, live.cells[i]);
      if (label !== ariaCache[i]) {
        ariaCache[i] = label;
        buttons[i].setAttribute('aria-label', label);
      }
    }
  }

  function resetHudCache() {
    for (const key of Object.keys(hud)) hud[key] = null;
  }

  function applyFeverVisual(on) {
    if (on === hud.fever) return;
    hud.fever = on;
    if (boardShell) boardShell.classList.toggle('fever', on);
    if (document.body && document.body.classList) document.body.classList.toggle('fever', on);
    if (gameCard) gameCard.classList.toggle('fever', on);
    $('clock').classList.toggle('fever', on);
    $('momentumBar').classList.toggle('fever', on);
  }

  function syncBusy() {
    const busy = !live.settled();
    if (busy !== hud.busy) {
      hud.busy = busy;
      boardEl.setAttribute('aria-busy', String(busy));
    }
  }

  function updateHud(now = null) {
    if (live.score !== hud.score) {
      hud.score = live.score;
      $('score').textContent = live.score.toLocaleString('ko-KR');
    }
    const roundText = `${live.round}라운드 · 남은 시간`;
    if (roundText !== hud.roundText) {
      hud.roundText = roundText;
      $('roundLabel').textContent = roundText;
    }
    const effHidden = live.round < 2 || live.gainEfficiency() >= 1;
    if (effHidden !== hud.effHidden) {
      hud.effHidden = effHidden;
      $('effBadge').hidden = effHidden;
    }
    const effText = effHidden ? '' : `시간 획득 ${Math.round(live.gainEfficiency() * 100)}%`;
    if (effText !== hud.effText) {
      hud.effText = effText;
      $('effBadge').textContent = effText;
    }
    const seconds = Math.ceil(live.remainingMs / 1000);
    if (seconds !== hud.seconds) {
      hud.seconds = seconds;
      $('timer').firstChild.textContent = String(seconds);
    }
    const fill = Math.min(1, Math.max(0, live.remainingMs / 60000)).toFixed(4);
    if (fill !== hud.fill) {
      hud.fill = fill;
      $('timeFill').style.transform = `scaleX(${fill})`;
    }

    const bankCap = Match3.LIVE.BANK_CAP || 60;
    const bankFill = Math.min(1, Math.max(0, live.bank / bankCap)).toFixed(4);
    if (bankFill !== hud.bankFill) {
      hud.bankFill = bankFill;
      $('bankFill').style.transform = `scaleX(${bankFill})`;
    }
    const bankFull = live.bank >= bankCap - 1e-9;
    if (bankFull !== hud.bankFull) {
      hud.bankFull = bankFull;
      $('bankTrack').classList.toggle('full', bankFull);
    }
    if (hud.bankValue !== null && live.bank > hud.bankValue + 1e-9) {
      popBonusText();
    }
    hud.bankValue = live.bank;

    const bonusWarn = seconds <= 10 && live.status !== 'idle' && live.bank <= 0;
    const bonusFull = !bonusWarn && bankFull;
    const bonusText = bonusWarn
      ? '시간을 벌지 못하면 끝나요!'
      : bankFull
        ? `다음 라운드 ${formatSec(bankCap)}초 (최대)`
        : `다음 라운드 +${formatSec(live.bank)}초`;
    if (bonusText !== hud.bonusText) {
      hud.bonusText = bonusText;
      $('bonusText').textContent = bonusText;
    }
    if (bonusWarn !== hud.bonusWarn) {
      hud.bonusWarn = bonusWarn;
      $('bonusText').classList.toggle('warn', bonusWarn);
    }
    if (bonusFull !== hud.bonusFull) {
      hud.bonusFull = bonusFull;
      $('bonusText').classList.toggle('full', bonusFull);
    }

    const fever = live.feverMs > 0;
    applyFeverVisual(fever);

    const urgent = seconds <= 10 && live.status !== 'idle' && !fever;
    if (urgent !== hud.urgent) {
      hud.urgent = urgent;
      $('clock').classList.toggle('urgent', urgent);
    }
    const clockTone = fever ? 'fever' : urgent ? 'urgent' : 'normal';
    if (clockTone !== hud.clockTone) {
      hud.clockTone = clockTone;
      $('timeFill').style.background = fever ? '#e4a33b' : urgent ? '#d97e69' : '#6fa895';
    }

    const momRatio = fever
      ? (Match3.LIVE.FEVER_MS > 0 ? Math.min(1, Math.max(0, live.feverMs / Match3.LIVE.FEVER_MS)) : 0)
      : Math.min(1, Math.max(0, live.momentum));
    const momFill = momRatio.toFixed(4);
    if (momFill !== hud.momFill) {
      hud.momFill = momFill;
      $('momentumFill').style.transform = `scaleX(${momFill})`;
    }
    const momHot = !fever && momRatio >= 0.7 - 1e-9;
    if (momHot !== hud.momHot) {
      hud.momHot = momHot;
      $('momentumBar').classList.toggle('hot', momHot);
    }
    const momLabel = fever ? '폭주! 시계 정지 · 점수 ×2' : '기세';
    if (momLabel !== hud.momLabel) {
      hud.momLabel = momLabel;
      $('momentumLabel').textContent = momLabel;
    }

    const pauseDisabled = live.status !== 'running';
    if (pauseDisabled !== hud.pauseDisabled) {
      hud.pauseDisabled = pauseDisabled;
      $('pauseBtn').disabled = pauseDisabled;
    }
    syncBusy();

    if (now === null) return;
    if (canInput() && !gesture) {
      if (hintUntil && now >= hintUntil) {
        clearHint();
        lastAction = now - 3000;
      }
      if (!hintUntil && now - lastAction >= 5000) {
        const hint = Match3.moves(live.idleBoard())[0];
        if (hint) {
          hinted = hint.slice();
          hint.forEach(i => buttons[i].classList.add('hint'));
          hintUntil = now + 1600;
        }
      }
    }
    if (stripUntil && now >= stripUntil) {
      $('comboText').textContent = '좋은 한 수를 찾아보세요';
      $('comboText').classList.remove('active');
      stripUntil = 0;
    }
  }

  function handleEvents(events, now) {
    if (!events.length) return;
    let particlesLeft = PARTICLE_LIMIT;
    let raysLeft = 8;
    let totalRemoved = 0, maxClearChain = 0;
    let bestClear = null, hadClear = false, hadOver = false, hadRound = false;
    const shell = !reduced.matches && events.some(e => e.type === 'clear') ? effects.getBoundingClientRect() : null;

    for (const ev of events) {
      if (ev.type === 'clear') {
        hadClear = true;
        totalRemoved += ev.removed.length;
        if (ev.chain > maxClearChain) maxClearChain = ev.chain;
        if (!bestClear || ev.chain > bestClear.chain || (ev.chain === bestClear.chain && (ev.activated.length > bestClear.activated.length || ev.created.length > bestClear.created.length))) {
          bestClear = ev;
        }

        if (!reduced.matches && shell) {
          let sx = 0, sy = 0;
          const perCell = ev.removed.length > 13 ? 2 : 3;
          for (const rem of ev.removed) {
            const rect = buttons[rem.index].getBoundingClientRect();
            const x = rect.x - shell.x + rect.width / 2;
            const y = rect.y - shell.y + rect.height / 2;
            sx += x; sy += y;
            const count = Math.min(particlesLeft, perCell);
            for (let n = 0; n < count; n++) {
              const p = document.createElement('span');
              p.className = 'particle';
              p.style.left = `${x}px`;
              p.style.top = `${y}px`;
              p.style.setProperty('--particle', colors[rem.type] || '#e0b45b');
              p.style.setProperty('--dx', `${(Math.random() - .5) * 90}px`);
              p.style.setProperty('--dy', `${(Math.random() - .65) * 95}px`);
              effect(p);
              particlesLeft--;
            }
          }
          if (ev.removed.length) {
            const pop = document.createElement('span');
            const isChain = ev.chain >= 2;
            pop.className = `score-pop${isChain ? ' chain' : ''}${ev.fever ? ' fever' : ''}`;
            const ptsText = ev.points.toLocaleString('ko-KR');
            pop.textContent = `${isChain ? `${ev.chain}연쇄 ` : ''}+${ptsText}${ev.fever ? ' ×2' : ''}`;
            const cx = sx / ev.removed.length, cy = sy / ev.removed.length;
            const margin = isChain ? 84 : ev.fever ? 60 : 42;
            const popX = shell.width > margin * 2 ? Math.min(shell.width - margin, Math.max(margin, cx)) : cx;
            const maxPopY = ev.bonusSeconds > 0 && shell.height > 116 ? shell.height - 58 : shell.height;
            const popY = Math.min(maxPopY, Math.max(50, cy));
            pop.style.left = `${popX}px`;
            pop.style.top = `${popY}px`;
            effect(pop);

            if (ev.bonusSeconds > 0) {
              const tPop = document.createElement('span');
              tPop.className = 'time-pop';
              tPop.textContent = `+${formatSec(ev.bonusSeconds)}초`;
              const tMargin = 44;
              const tX = shell.width > tMargin * 2 ? Math.min(shell.width - tMargin, Math.max(tMargin, cx)) : cx;
              tPop.style.left = `${tX}px`;
              tPop.style.top = `${popY + 34}px`;
              effect(tPop);
            }
          }
          for (const blast of (ev.feverBlasts || []).slice(0, raysLeft)) {
            const rect = buttons[blast.index].getBoundingClientRect();
            const x = rect.x - shell.x + rect.width / 2;
            const y = rect.y - shell.y + rect.height / 2;
            const ray = document.createElement('span');
            ray.className = `ray ${blast.direction} fever`;
            ray.style[blast.direction === 'row' ? 'top' : 'left'] = `${blast.direction === 'row' ? y : x}px`;
            effect(ray);
            raysLeft--;
          }
          for (const power of ev.activated.slice(0, raysLeft)) {
            const rect = buttons[power.index].getBoundingClientRect();
            const x = rect.x - shell.x + rect.width / 2;
            const y = rect.y - shell.y + rect.height / 2;
            const ray = document.createElement('span');
            if (power.special === 'row' || power.special === 'column') {
              ray.className = `ray ${power.special}`;
              ray.style[power.special === 'row' ? 'top' : 'left'] = `${power.special === 'row' ? y : x}px`;
            } else {
              ray.className = 'power-wave';
              ray.style.left = `${x}px`;
              ray.style.top = `${y}px`;
            }
            effect(ray);
            raysLeft--;
          }
          for (const item of ev.created) {
            const entry = gemMap.get(item.id);
            if (entry) {
              entry.face.classList.remove('born');
              entry.face.classList.add('born');
              entry.face.addEventListener('animationend', () => entry.face.classList.remove('born'), { once: true });
            }
          }
        }
      } else if (ev.type === 'round') {
        hadRound = true;
        const sub = ev.seconds <= 10 ? '마지막 기회!' : '';
        showBanner(`${ev.round}라운드 · ${formatSec(ev.seconds)}초`, sub, 'round', BANNER_MS, now);
        tone('power');
      } else if (ev.type === 'fever') {
        if (ev.on) {
          feverCount++;
          applyFeverVisual(true);
          showBanner('폭주!', '', 'fever', BANNER_MS, now);
          tone('power', 4);
        } else {
          applyFeverVisual(false);
        }
      } else if (ev.type === 'land') {
        if (!reduced.matches && ev.speed >= 6) {
          const entry = gemMap.get(ev.id);
          const tile = live.cells[ev.index];
          if (entry && tile && tile.id === ev.id && tile.state === 'idle') {
            if (entry.anim) entry.anim.cancel();
            const anim = motion(entry.face, [
              { transform: 'translateY(7%) scaleX(1.08) scaleY(0.86)' },
              { transform: 'translateY(0) scaleX(1) scaleY(1)' }
            ], 140, 'cubic-bezier(.2,.8,.3,1)');
            if (anim) {
              entry.anim = anim;
              anim.finished.catch(() => {}).finally(() => { if (entry.anim === anim) entry.anim = null; });
            }
          }
        }
      } else if (ev.type === 'invalid') {
        tone('wrong');
        setStrip('같은 블록 3개가 이어지도록 바꿔보세요', false, now);
      } else if (ev.type === 'shuffle') {
        setStrip('가능한 수가 없어 보드를 섞었어요', false, now);
      } else if (ev.type === 'over') {
        hadOver = true;
      }
    }

    if (hadClear && bestClear) {
      const label = bestClear.chain > 1
        ? `${bestClear.chain}연쇄 · 점수 ×${bestClear.chain}`
        : bestClear.activated.length
          ? '특수블록 발동!'
          : bestClear.created.length
            ? `${powerNames[bestClear.created[0].special]} 탄생!`
            : '좋아요!';
      setStrip(label, true, now);
      tone(bestClear.activated.length || bestClear.created.length ? 'power' : 'match', bestClear.chain);
      if (totalRemoved >= 9 || maxClearChain >= 3) shakeBoard();
      updateRecord();
    } else if (hadRound) {
      updateRecord();
    }

    if (hadOver) showResult();
  }

  function requestSwap(a, b) {
    if (!canInput() || !Match3.adjacent(a, b)) return false;
    touchAction();
    clearSelection();
    if (live.swap(a, b)) {
      pendingSwap = null;
      syncBusy();
      return true;
    }
    if (live.status === 'running') {
      pendingSwap = { a, b, elapsed: 0 };
    }
    return false;
  }

  function activate(i) {
    if (!canInput()) return;
    enableAudio();
    touchAction();
    validateSelection();
    if (selected && selected.index === i) {
      clearSelection();
      return;
    }
    if (selected && Match3.adjacent(selected.index, i)) {
      const from = selected.index;
      clearSelection();
      requestSwap(from, i);
      return;
    }
    const tile = live.cells[i];
    if (tile && tile.state !== 'clear' && tile.state !== 'shuffle') {
      setSelection(i, tile.id);
      tone('select');
    } else {
      clearSelection();
    }
  }

  function cellIndex(target) {
    const cell = target && typeof target.closest === 'function' ? target.closest('.cell') : null;
    return cell && boardEl.contains(cell) ? Number(cell.dataset.index) : null;
  }

  function setTargetCell(index) {
    if (targetIndex === index) return;
    if (targetIndex !== null) buttons[targetIndex].classList.remove('target');
    targetIndex = index;
    if (targetIndex !== null) buttons[targetIndex].classList.add('target');
  }

  function releaseGesture() {
    if (gesture && boardEl.hasPointerCapture(gesture.id)) boardEl.releasePointerCapture(gesture.id);
    gesture = null;
    setTargetCell(null);
  }

  function directionTarget(from, dx, dy) {
    const next = from + (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : -1) : (dy > 0 ? 8 : -8));
    return Match3.adjacent(from, next) ? next : -1;
  }

  function swipeTarget(event) {
    if (!gesture) return null;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    const threshold = Math.max(10, buttons[gesture.index].offsetWidth * .28);
    if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return null;
    return directionTarget(gesture.index, dx, dy);
  }

  boardEl.addEventListener('pointerdown', event => {
    if (!canInput() || !event.isPrimary || event.button !== 0 || gesture) return;
    const index = cellIndex(event.target);
    if (index === null) return;
    enableAudio();
    touchAction();
    gesture = { id: event.pointerId, index, x: event.clientX, y: event.clientY };
    try { boardEl.setPointerCapture(event.pointerId); } catch { /* Capture is optional; the gesture still works without it. */ }
  });

  boardEl.addEventListener('pointermove', event => {
    if (!gesture || gesture.id !== event.pointerId || event.isPrimary === false) return;
    if (!canInput()) { releaseGesture(); return; }
    const target = swipeTarget(event);
    if (target !== null) {
      if (target >= 0) {
        const from = gesture.index;
        releaseGesture();
        requestSwap(from, target);
      } else {
        setTargetCell(null);
      }
      return;
    }
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 4) {
      const preview = directionTarget(gesture.index, dx, dy);
      setTargetCell(preview >= 0 ? preview : null);
    } else {
      setTargetCell(null);
    }
  });

  boardEl.addEventListener('pointerup', event => {
    if (!gesture || gesture.id !== event.pointerId || event.isPrimary === false) return;
    const from = gesture.index;
    const target = swipeTarget(event);
    releaseGesture();
    if (!canInput()) return;
    if (target !== null) {
      if (target >= 0) requestSwap(from, target);
    } else {
      activate(from);
    }
  });

  boardEl.addEventListener('pointercancel', event => {
    if (gesture && gesture.id === event.pointerId) releaseGesture();
  });

  boardEl.addEventListener('lostpointercapture', event => {
    if (gesture && gesture.id === event.pointerId) {
      gesture = null;
      setTargetCell(null);
    }
  });

  // Native keyboard/assistive clicks have detail 0. Pointer clicks were handled above.
  boardEl.addEventListener('click', event => {
    if (event.detail === 0) {
      const i = cellIndex(event.target);
      if (i !== null) activate(i);
    }
  });

  boardEl.addEventListener('keydown', event => {
    const i = cellIndex(event.target);
    if (i === null) return;
    const changes = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 };
    if (Object.hasOwn(changes, event.key)) {
      event.preventDefault();
      const next = i + changes[event.key];
      if (Match3.adjacent(i, next)) {
        buttons[focusIndex].tabIndex = -1;
        focusIndex = next;
        buttons[next].tabIndex = 0;
        buttons[next].focus();
        touchAction();
      }
    }
  });

  boardEl.addEventListener('focusin', event => {
    const i = cellIndex(event.target);
    if (i === null) return;
    buttons[focusIndex].tabIndex = -1;
    focusIndex = i;
    buttons[i].tabIndex = 0;
  });

  function showDialog(nextMode) {
    mode = nextMode;
    if (!dialog.open) dialog.showModal();
    $('overlayBtn').focus({ preventScroll: true });
  }

  function startRound() {
    live.reset();
    live.start();
    feverCount = 0;
    releaseGesture();
    clearSelection();
    pendingSwap = null;
    cancelMotion();
    clearGems();
    resultShown = false;
    previousBest = record.bestScore;
    mode = 'play';
    if (dialog.open) dialog.close();
    measure(true);
    renderGems();
    syncAriaLabels(true, performance.now());
    resetHudCache();
    updateHud();
    touchAction();
    setStrip('좋은 한 수를 찾아보세요', false);
    updateRecord();
    $('statusText').textContent = '두 칸을 차례로 누르거나, 옆 칸으로 밀어보세요.';
    last = performance.now();
    enableAudio();
  }

  function pause() {
    if (live.status !== 'running' || dialog.open) return;
    releaseGesture();
    clearHint();
    pendingSwap = null;
    $('overlayEyebrow').textContent = 'TAKE A BREATH';
    $('overlayTitle').textContent = '잠깐 쉬어가도 괜찮아요';
    $('overlayDescription').textContent = '시간을 멈췄어요. 준비되면 이어서 플레이하세요.';
    $('resultStats').hidden = true;
    $('overlayBtn').textContent = '계속하기 →';
    $('overlayFootnote').textContent = 'Esc 키로도 이어서 플레이할 수 있어요.';
    showDialog('pause');
  }

  function resume() {
    if (mode !== 'pause') return;
    if (dialog.open) dialog.close();
    mode = 'play';
    last = performance.now();
    touchAction();
    enableAudio();
    updateHud();
  }

  function showResult() {
    if (resultShown) return;
    resultShown = true;
    pendingSwap = null;
    releaseGesture();
    clearSelection();
    clearHint();
    syncAriaLabels(true, performance.now());
    updateRecord();
    const best = live.score > previousBest;
    $('overlayEyebrow').textContent = best ? 'A NEW PERSONAL BEST' : 'NICE LITTLE RUSH';
    $('overlayTitle').textContent = best ? '새로운 최고기록이에요!' : '기분 좋은 한 판, 완료!';
    $('overlayDescription').textContent = best
      ? '방금의 한 수들이 새로운 기록을 만들었어요.'
      : live.score
        ? `최고기록 ${record.bestScore.toLocaleString('ko-KR')}점. 다음 연쇄는 더 크게!`
        : '두 칸을 차례로 눌러 같은 블록 3개를 이어보세요.';
    $('resultScore').textContent = live.score.toLocaleString('ko-KR');
    $('resultRound').textContent = `${live.round}라운드`;
    $('resultTime').textContent = formatClock(live.elapsedMs);
    $('resultChain').textContent = `${live.maxChain}연쇄`;
    $('resultFever').textContent = `${feverCount}회`;
    $('resultStats').hidden = false;
    $('overlayBtn').textContent = '한 판 더 →';
    $('overlayFootnote').textContent = storageOK ? '최고점수·최대 연쇄·최고 라운드를 저장했어요.' : '이번 기록은 이 화면에서 확인할 수 있어요.';
    $('statusText').textContent = '시간 종료! 한 판 더 도전해보세요.';
    tone('end');
    showDialog('result');
  }

  function frame(now) {
    requestAnimationFrame(frame);
    cleanupBanners(now);
    if (dialog.open || (live.status !== 'running' && live.status !== 'ending')) {
      last = now;
      return;
    }
    const dt = last === null ? 0 : Math.min(Math.max(0, now - last), 50);
    last = now;

    const events = live.step(dt);

    if (live.status !== 'running') {
      pendingSwap = null;
      releaseGesture();
      clearSelection();
      clearHint();
    } else if (pendingSwap) {
      pendingSwap.elapsed += dt;
      if (pendingSwap.elapsed > PENDING_TTL_MS) {
        pendingSwap = null;
      } else if (live.swap(pendingSwap.a, pendingSwap.b)) {
        pendingSwap = null;
      }
    }

    validateSelection();
    renderGems();
    handleEvents(events, now);
    if (live.status === 'over' && !resultShown) showResult();
    updateHud(now);
    syncAriaLabels(false, now);
  }

  $('overlayBtn').addEventListener('click', () => { if (mode === 'pause') resume(); else startRound(); });
  $('restartBtn').addEventListener('click', startRound);
  $('pauseBtn').addEventListener('click', pause);
  $('soundBtn').addEventListener('click', () => { record.sound = !record.sound; updateSoundButton(); saveRecord(); enableAudio(); });
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (mode === 'pause') resume(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !dialog.open) { event.preventDefault(); pause(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('blur', () => { if (!document.hidden) pause(); });
  window.addEventListener('pagehide', () => { updateRecord(); });
  window.addEventListener('resize', () => { releaseGesture(); if (measure()) renderGems(); });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => { if (measure()) renderGems(); }).observe(boardEl);
  }

  measure(true);
  renderGems();
  syncAriaLabels(true, 0);
  updateRecord();
  updateSoundButton();
  updateHud();
  if (!storageOK) $('storageNote').textContent = '이 브라우저에서는 기록을 저장할 수 없어요.';
  showDialog('start');
  requestAnimationFrame(frame);
})();
