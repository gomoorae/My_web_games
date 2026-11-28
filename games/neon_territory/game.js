/* NEON TERRITORY v0.6.2 — presentation, persistence and browser lifecycle. */
(() => {
  'use strict';
  const {Engine, STAGES, W, H, SEA, SAFE, TRAIL} = window.NeonEngine;
  const $ = id => document.getElementById(id);
  const canvas = $('game'), ctx = canvas.getContext('2d');
  const shell = document.querySelector('.shell');
  const dialogCard = document.querySelector('.dialog-card');
  const S = 10, CW = 960, CH = 600, STEP = 1 / 120;
  const CAPTURE_REVEAL_TIME = 0.6, WIN_REVEAL_TIME = 1.5;
  const FREEZE_DURATION = 3, BOOST_DURATION = 6, ITEM_SCORE = 150;
  const MUSIC_LOOKAHEAD = 0.2;
  // Phone speakers drop everything below ~300 Hz, so touch devices get a louder mix with the bass doubled two octaves up.
  const PHONE_SPEAKER = typeof window.matchMedia === 'function' && Boolean((window.matchMedia('(pointer: coarse)') || {}).matches);
  const MUSIC_VOLUME = PHONE_SPEAKER ? 0.13 : 0.055;
  const MUSIC_BASS = [45, 41, 48, 43];
  const MUSIC_ARP = [
    [57, 60, 64, 69, 64, 60, 64, 67, 57, 60, 64, 69, 72, 69, 64, 60],
    [53, 57, 60, 65, 60, 57, 60, 64, 53, 57, 60, 65, 69, 65, 60, 57],
    [60, 64, 67, 72, 67, 64, 67, 71, 60, 64, 67, 72, 76, 72, 67, 64],
    [55, 59, 62, 67, 62, 59, 62, 64, 55, 59, 62, 67, 71, 67, 62, 59]
  ];
  const reduced = (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)')) || {matches: false};
  const colors = {drifter:'#ff719d',ricochet:'#ba9cff',hunter:'#ffb96b',charger:'#72cbff'};
  const medalNames = {gold:'금메달',silver:'은메달',bronze:'동메달'};
  const itemFeedback = {
    freeze: {message:'얼음! 적이 3초 멈춰.',color:'#7ae6ff',sound:'itemFreeze'},
    shield: {message:'방패! 적과 한 번 부딪혀도 기회를 지켜.',color:'#72fbd6',sound:'itemShield'},
    boost: {message:'질주! 6초 동안 선 긋기가 빨라져.',color:'#ffd966',sound:'itemBoost'}
  };
  const ground = document.createElement('canvas'); ground.width=CW; ground.height=CH;
  const g = ground.getContext('2d');
  const glow = document.createElement('canvas'); glow.width=CW; glow.height=CH;
  const glowCtx = glow.getContext('2d');
  const maskCanvas = document.createElement('canvas'); maskCanvas.width=CW; maskCanvas.height=CH;
  const maskCtx = maskCanvas.getContext('2d');
  const revealCanvas = document.createElement('canvas'); revealCanvas.width=CW; revealCanvas.height=CH;
  const revealCtx = revealCanvas.getContext('2d');
  const stageArt = new Array(STAGES.length).fill(null);

  let storage = null;
  try { storage=window.localStorage; } catch (_) { /* Private/blocked storage is optional. */ }
  const store = window.NeonProgress.createStore(storage);
  let progress=store.load(), engine=Engine.fromJSON(progress.snapshot) || new Engine();
  let restored=!!progress.snapshot && engine.state!=='ready';
  let controls, last=0, accumulator=0, lastHUD=0, lastSave=0, lastGroundEngine=null, lastGroundKey='';
  let particles=[], floatingTexts=[], captureGlow=0, toastTime=0, flash=0, flashColor='255,70,110', uiState='';
  let shakeTime=0, shakeDuration=0, shakeStrength=0;
  let activeReveal=null, winReveal=null, lastCapturePos=null, skipRevealKey=null;
  let audioContext=null, audioUnlocked=false, musicPlaying=false, musicGain=null, musicStep=0, musicNextTime=0;
  let dialogReturn=null, confirmAction=null, saveAvailable=true, displayScale=1;
  let lastStatus='';

  function message(text) { if(text!==lastStatus){$('status').textContent=text;lastStatus=text;} }
  function timeText(time) {
    const seconds=Math.max(0,Math.floor(time));
    return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
  }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function midiToHz(note) { return 440 * Math.pow(2, (note - 69) / 12); }
  function stageImagePath(index) { return `assets/stages/stage${String(index + 1).padStart(2, '0')}.jpg`; }
  function groundKey() {
    const art = stageArt[engine.stageIndex];
    const artState = art && art.ready && art.canvas ? 1 : 0;
    const rev = engine.groundRevision ?? `${engine.captures}:${engine.percent}`;
    return `${engine.stageIndex}|${rev}|${artState}|${activeReveal ? 1 : 0}`;
  }
  function invalidateGround() { lastGroundKey = ''; }
  function isOverlayButton(target) {
    return Boolean(target && $('overlay').contains(target) && (target.tagName === 'BUTTON' || target.closest?.('button')));
  }
  function focusGame() { canvas.focus({preventScroll:true}); }
  function resetClock() { last=0; accumulator=0; controls?.clear(); }
  function save() {
    progress.snapshot=engine.toJSON();
    saveAvailable=store.save(progress);
    $('save-status').textContent=saveAvailable?'진행 자동 저장':'이 브라우저에서는 저장할 수 없어';
    return saveAvailable;
  }

  // Stage artwork loading and cover-mode offscreen caching.
  function drawCover(targetCtx, img, w, h) {
    if (!targetCtx) return false;
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (!iw || !ih) return false;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale, dh = ih * scale;
    const dx = (w - dw) / 2, dy = (h - dh) / 2;
    targetCtx.clearRect(0, 0, w, h);
    targetCtx.drawImage(img, dx, dy, dw, dh);
    return true;
  }
  function ensureStageArt(index) {
    if (!Number.isInteger(index) || index < 0 || index >= STAGES.length) return null;
    if (stageArt[index]) return stageArt[index];
    const entry = {status: 'loading', ready: false, canvas: null};
    stageArt[index] = entry;
    const Img = window.Image || (typeof Image === 'function' ? Image : null);
    if (!Img) { entry.status = 'error'; return entry; }
    let settled = false;
    const onError = () => {
      if (settled) return;
      settled = true; entry.status = 'error'; entry.ready = false; entry.canvas = null;
    };
    const onLoad = img => {
      if (settled) return;
      settled = true;
      try {
        const off = document.createElement('canvas'); off.width = CW; off.height = CH;
        const offCtx = off.getContext('2d');
        if (!drawCover(offCtx, img, CW, CH)) { entry.status = 'error'; entry.ready = false; return; }
        entry.canvas = off; entry.ready = true; entry.status = 'ready';
        if (engine.stageIndex === index) {
          if (activeReveal) buildRevealCanvas(activeReveal);
          invalidateGround();
        }
      } catch (_) {
        entry.status = 'error'; entry.ready = false; entry.canvas = null;
      }
    };
    try {
      const img = new Img();
      img.onload = () => onLoad(img);
      img.onerror = onError;
      img.src = stageImagePath(index);
      if (img.complete && (img.naturalWidth || img.width)) onLoad(img);
    } catch (_) {
      onError();
    }
    return entry;
  }

  // Audio unlock, SFX, and procedural WebAudio synthwave BGM.
  function shouldPlayMusic() {
    return Boolean(
      audioUnlocked &&
      progress.settings.music &&
      engine.state === 'playing' &&
      $('dialog').hidden &&
      !document.hidden &&
      audioContext &&
      audioContext.state === 'running'
    );
  }
  function stopMusic() {
    musicPlaying = false;
    if (!musicGain) return;
    const node = musicGain;
    musicGain = null;
    try {
      if (audioContext && Number.isFinite(audioContext.currentTime) && node.gain) {
        const t = audioContext.currentTime;
        if (typeof node.gain.cancelScheduledValues === 'function') node.gain.cancelScheduledValues(t);
        if (typeof node.gain.setValueAtTime === 'function') node.gain.setValueAtTime(Math.max(0.0001, node.gain.value || MUSIC_VOLUME), t);
        if (typeof node.gain.linearRampToValueAtTime === 'function') node.gain.linearRampToValueAtTime(0.0001, t + 0.04);
      }
    } catch (_) { /* Audio teardown must never fail gameplay. */ }
  }
  function startMusic() {
    if (!shouldPlayMusic()) return;
    try {
      if (musicGain) stopMusic();
      const gain = audioContext.createGain();
      const t = audioContext.currentTime;
      if (!Number.isFinite(t)) return;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(MUSIC_VOLUME, t + 0.16);
      gain.connect(audioContext.destination);
      musicGain = gain;
      musicPlaying = true;
      musicNextTime = t + 0.04;
    } catch (_) {
      stopMusic();
    }
  }
  function syncMusic() {
    if (shouldPlayMusic()) {
      if (!musicPlaying) startMusic();
    } else if (musicPlaying) {
      stopMusic();
    }
  }
  function scheduleMusicVoice(type, freq, startTime, duration, peak, cutoff) {
    if (!audioContext || !musicGain) return;
    const osc = audioContext.createOscillator();
    const env = audioContext.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + Math.min(0.018, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    if (cutoff && typeof audioContext.createBiquadFilter === 'function') {
      const filter = audioContext.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff, startTime);
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }
    env.connect(musicGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
  function tickMusic() {
    syncMusic();
    if (!musicPlaying || !musicGain || !audioContext || audioContext.state !== 'running') return;
    try {
      const now = audioContext.currentTime;
      if (!Number.isFinite(now)) return;
      if (musicNextTime < now - 0.1) musicNextTime = now + 0.02;
      const bpm = 96 + engine.stageIndex * 2.5;
      const stepDur = 60 / bpm / 4;
      let scheduled = 0;
      while (musicNextTime < now + MUSIC_LOOKAHEAD && scheduled++ < 8) {
        const bar = Math.floor(musicStep / 16) % MUSIC_BASS.length;
        const sub = musicStep % 16;
        if (sub % 2 === 0) {
          scheduleMusicVoice('sawtooth', midiToHz(MUSIC_BASS[bar]), musicNextTime, stepDur * 1.85, 0.52, 340);
          if (PHONE_SPEAKER) scheduleMusicVoice('triangle', midiToHz(MUSIC_BASS[bar] + 24), musicNextTime, stepDur * 1.6, 0.24, 1400);
        }
        scheduleMusicVoice('triangle', midiToHz(MUSIC_ARP[bar][sub]), musicNextTime, stepDur * 1.32, sub % 4 === 0 ? 0.34 : 0.21, 1800);
        if (sub === 0) {
          scheduleMusicVoice('sine', midiToHz(MUSIC_BASS[bar] + 19), musicNextTime, stepDur * 15, 0.15, 0);
        }
        musicNextTime += stepDur;
        musicStep = (musicStep + 1) % 64;
      }
    } catch (_) {
      stopMusic();
    }
  }
  function unlockAudio() {
    audioUnlocked = true;
    if (!progress.settings.sound && !progress.settings.music) return;
    try {
      // iOS mutes Web Audio under the silent switch unless the page declares a playback session (Safari 17+).
      const session = typeof navigator !== 'undefined' ? navigator.audioSession : null;
      if (session && session.type !== 'playback') session.type = 'playback';
    } catch (_) { /* Older browsers have no audio session API. */ }
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      if (!audioContext) audioContext = new AudioCtor();
      if (audioContext.state !== 'running' && typeof audioContext.resume === 'function') {
        const resumed = audioContext.resume();
        if (resumed && typeof resumed.then === 'function') {
          resumed.then(() => { try { tickMusic(); } catch (_) {} }, () => {});
        } else {
          tickMusic();
        }
      } else {
        syncMusic();
      }
    } catch (_) { /* Audio must never prevent a game from starting. */ }
  }
  function sound(kind,large=false) {
    if(!progress.settings.sound||!audioContext||audioContext.state!=='running')return;
    const profiles={
      win:{notes:[440,554,659,880],type:'sine',peak:.065,step:.065,dur:.19},
      loss:{notes:[190,120],type:'triangle',peak:.065,step:.065,dur:.19},
      capture:{notes:large?[440,659,880]:[440,587],type:'sine',peak:.065,step:.065,dur:.19},
      itemSpawn:{notes:[740,988],type:'sine',peak:.028,step:.045,dur:.11},
      itemFreeze:{notes:[880,1175,1319],type:'sine',peak:.06,step:.055,dur:.18},
      itemShield:{notes:[494,659,784],type:'sine',peak:.065,step:.06,dur:.2},
      itemBoost:{notes:[523,659,784,1047],type:'triangle',peak:.06,step:.045,dur:.16},
      item:{notes:[587,784,1047],type:'sine',peak:.06,step:.055,dur:.18},
      shieldUsed:{notes:[587,440,784],type:'triangle',peak:.068,step:.05,dur:.2}
    };
    const profile=profiles[kind]||{notes:[330],type:'sine',peak:.065,step:.065,dur:.19};
    try {
      profile.notes.forEach((freq,i)=>{
        const osc=audioContext.createOscillator(),gain=audioContext.createGain(),t=audioContext.currentTime+i*profile.step;
        osc.type=profile.type;osc.frequency.setValueAtTime(freq,t);
        gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(profile.peak,t+.012);gain.gain.exponentialRampToValueAtTime(.001,t+profile.dur);
        osc.connect(gain);gain.connect(audioContext.destination);osc.start(t);osc.stop(t+profile.dur+.02);
      });
    } catch (_) { /* Device audio can be interrupted independently. */ }
  }
  function updateSound() {
    $('sound').textContent=progress.settings.sound?'소리 켜짐':'소리 꺼짐';
    $('sound').setAttribute('aria-pressed',String(progress.settings.sound));
  }
  function updateMusic() {
    if (!$('music')) return;
    $('music').textContent=progress.settings.music?'음악 켜짐':'음악 꺼짐';
    $('music').setAttribute('aria-pressed',String(progress.settings.music));
  }

  // Visual feedback: particles, floating score, screen shake, radial reveals.
  function triggerShake(strength, duration) {
    if (reduced.matches) return;
    if (strength >= shakeStrength || shakeTime <= 0) {
      shakeStrength = strength;
      shakeDuration = duration;
      shakeTime = duration;
    }
  }
  function clearShake() {
    shakeTime = 0;
    shakeDuration = 0;
    shakeStrength = 0;
  }
  function floatingHalfWidth(text, size) {
    return text.length * size * 0.34 + 10;
  }
  function spawnFloatingScore(points, pos, large=false) {
    if (!Number.isFinite(points) || points <= 0) return;
    const text = `+${Math.round(points).toLocaleString('ko-KR')}`;
    const size = large ? 22 : 17;
    const halfW = floatingHalfWidth(text, size);
    const x = clamp(((pos?.x ?? engine.player.x) + 0.5) * S, 64, CW - 64);
    const baseY = clamp(((pos?.y ?? engine.player.y) + 0.5) * S - 14, 38, CH - 34);
    const findOverlap = candidateY => floatingTexts.find(ft => {
      if (ft.life <= 0) return false;
      const minX = halfW + floatingHalfWidth(ft.text, ft.size);
      const minY = Math.ceil((size + ft.size) / 2) + 4;
      return Math.abs(x - ft.x) < minX && Math.abs(candidateY - ft.y) < minY;
    });
    let y = baseY;
    for (let i = 0; i < floatingTexts.length; i++) {
      const hit = findOverlap(y);
      if (!hit) break;
      y = hit.y - (Math.ceil((size + hit.size) / 2) + 4);
      if (y < 22) break;
    }
    if (y < 22 || findOverlap(y)) {
      y = baseY;
      for (let i = 0; i < floatingTexts.length; i++) {
        const hit = findOverlap(y);
        if (!hit) break;
        const nextY = hit.y + (Math.ceil((size + hit.size) / 2) + 4);
        if (nextY > CH - 22) break;
        y = nextY;
      }
      y = clamp(y, 22, CH - 22);
    }
    floatingTexts.push({
      text,
      x, y,
      vy: reduced.matches ? 0 : -42,
      life: 1.05,
      duration: 1.05,
      color: large ? '#ffe894' : '#9effe2',
      size
    });
    if (floatingTexts.length > 16) floatingTexts.splice(0, floatingTexts.length - 16);
  }
  function burst(x,y,color,count) {
    if(reduced.matches)return;
    for(let i=0;i<count;i++){
      const angle=Math.random()*Math.PI*2,speed=25+Math.random()*110;
      particles.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:.6+Math.random()*.3,color});
    }
    if(particles.length>120)particles.splice(0,particles.length-120);
  }
  function buildRevealCanvas(reveal) {
    const art = ensureStageArt(engine.stageIndex);
    const hasArt = Boolean(art && art.ready && art.canvas);
    revealCtx.clearRect(0, 0, CW, CH);
    if (hasArt) {
      maskCtx.clearRect(0, 0, CW, CH);
      maskCtx.fillStyle = '#fff';
      for (const cell of reveal.cells) {
        const x = cell % W, y = Math.floor(cell / W);
        if (x > 0 && y > 0 && x < W - 1 && y < H - 1) maskCtx.fillRect(x * S, y * S, S, S);
      }
      maskCtx.globalCompositeOperation = 'source-in';
      maskCtx.drawImage(art.canvas, 0, 0);
      maskCtx.globalCompositeOperation = 'source-over';
      revealCtx.drawImage(maskCanvas, 0, 0);
    } else {
      for (const cell of reveal.cells) {
        const x = cell % W, y = Math.floor(cell / W);
        if (x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1) continue;
        revealCtx.fillStyle = `hsl(${164 + x * .25} 48% ${20 + (x + y) % 9 * .5}%)`;
        revealCtx.fillRect(x * S, y * S, S, S);
      }
    }
    revealCtx.strokeStyle = hasArt ? '#7df3d2cc' : '#7df3d2a0';
    revealCtx.lineWidth = hasArt ? 1.5 : 1;
    revealCtx.beginPath();
    for (const cell of reveal.cells) {
      const x = cell % W, y = Math.floor(cell / W);
      if (x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1) continue;
      if (engine.grid[cell + 1] !== SAFE) { revealCtx.moveTo((x + 1) * S, y * S); revealCtx.lineTo((x + 1) * S, (y + 1) * S); }
      if (engine.grid[cell - 1] !== SAFE) { revealCtx.moveTo(x * S, y * S); revealCtx.lineTo(x * S, (y + 1) * S); }
      if (engine.grid[cell + W] !== SAFE) { revealCtx.moveTo(x * S, (y + 1) * S); revealCtx.lineTo((x + 1) * S, (y + 1) * S); }
      if (engine.grid[cell - W] !== SAFE) { revealCtx.moveTo(x * S, y * S); revealCtx.lineTo((x + 1) * S, y * S); }
    }
    revealCtx.stroke();
  }
  function startCaptureReveal(event, pos) {
    if (reduced.matches || !event.cells || !event.cells.length) {
      activeReveal = null;
      invalidateGround();
      return;
    }
    const ox = (pos.x + 0.5) * S, oy = (pos.y + 0.5) * S;
    let maxDistSq = 0;
    for (const cell of event.cells) {
      const cx = (cell % W) * S, cy = Math.floor(cell / W) * S;
      const dx = Math.max(Math.abs(ox - cx), Math.abs(ox - (cx + S)));
      const dy = Math.max(Math.abs(oy - cy), Math.abs(oy - (cy + S)));
      const d2 = dx * dx + dy * dy;
      if (d2 > maxDistSq) maxDistSq = d2;
    }
    activeReveal = {
      cells: event.cells,
      cellSet: new Set(event.cells),
      ox, oy,
      maxRadius: Math.max(36, Math.sqrt(maxDistSq) + 6),
      elapsed: 0,
      duration: CAPTURE_REVEAL_TIME
    };
    buildRevealCanvas(activeReveal);
    invalidateGround();
  }
  function startWinReveal() {
    activeReveal = null;
    invalidateGround();
    if (reduced.matches) { winReveal = null; return; }
    const pos = lastCapturePos || engine.player;
    const ox = (pos.x + 0.5) * S, oy = (pos.y + 0.5) * S;
    const maxRadius = Math.hypot(Math.max(ox, CW - ox), Math.max(oy, CH - oy)) + 16;
    winReveal = {ox, oy, maxRadius, elapsed: 0, duration: WIN_REVEAL_TIME};
  }
  function finishWinReveal() {
    winReveal = null;
    if (engine.state === 'won' || engine.state === 'complete') {
      $('overlay').hidden = false;
      if ($('dialog').hidden) $('overlay-action').focus({preventScroll:true});
    }
  }
  function showCapture(event) {
    const pos = event.position || engine.player;
    lastCapturePos = {x: pos.x, y: pos.y};
    captureGlow = reduced.matches ? .2 : .85;
    glowCtx.clearRect(0,0,CW,CH);glowCtx.fillStyle='#caffef';
    for(const cell of event.cells||[])glowCtx.fillRect(cell%W*S,Math.floor(cell/W)*S,S,S);
    startCaptureReveal(event, pos);
    $('capture-toast').textContent=event.lineOnly?'구역 분할 완료':`+${event.gain.toFixed(1)}%${event.gain>=10?' · 대규모 확보!':''}`;
    $('capture-toast').hidden=false;$('capture-toast').classList.add('show');toastTime=1.7;
    message(event.lineOnly?'양쪽에 적이 남아 선만 확보했어. 나뉜 구역을 발판으로 넓혀봐.':`${event.gain.toFixed(1)}% 확보! +${event.points}점 · 다음 빈틈을 찾아봐.`);
    spawnFloatingScore(event.points, pos, event.gain >= 10);
    if (event.gain >= 10) triggerShake(4.5, 0.24);
    burst((pos.x+.5)*S,(pos.y+.5)*S,'#8affdb',event.gain>=10?40:20);
    sound('capture',event.gain>=10);
  }
  function processEvents() {
    for(const event of engine.drainEvents()){
      // Reset held touch direction after each capture so auto-draw never re-enters the dark ground unintentionally.
      if(event.type==='capture'){showCapture(event);controls?.clearTouchDirection?.();save();}
      if(event.type==='itemSpawn'){sound('itemSpawn');}
      if(event.type==='itemPickup'){
        const info=itemFeedback[event.kind]||{message:'아이템을 얻었어!',color:'#72fbd6',sound:'item'};
        const ended=engine.state==='won'||engine.state==='complete'||engine.state==='lost';
        if(!ended)message(info.message);
        spawnFloatingScore(ITEM_SCORE,event,false);
        burst((event.x+.5)*S,(event.y+.5)*S,info.color,26);
        sound(info.sound);
        syncEffectsHUD();lastHUD=0;save();
      }
      if(event.type==='shieldUsed'){
        if (activeReveal) { activeReveal = null; invalidateGround(); }
        flash=reduced.matches?0:.38;flashColor='114,251,214';controls.clear();
        triggerShake(4, 0.22);
        message('방패가 막았어! 기회는 그대로야.');
        burst((engine.player.x+.5)*S,(engine.player.y+.5)*S,'#72fbd6',24);
        sound('shieldUsed');
        syncEffectsHUD();lastHUD=0;save();
      }
      if(event.type==='lifeLost'){
        if (activeReveal) { activeReveal = null; invalidateGround(); }
        flash=reduced.matches?0:.35;flashColor='255,70,110';captureGlow=0;controls.clear();
        triggerShake(11, 0.36);
        message(event.reason||'기회가 하나 줄었어. 안전 영역에서 다시 출발해.');
        burst((engine.player.x+.5)*S,(engine.player.y+.5)*S,'#ff719d',28);sound('loss');save();
      }
      if(event.type==='trapped')message('내 선에 갇혔어. 긴급 귀환으로 기회 1개를 쓰고 출발점으로 돌아갈 수 있어.');
      if(event.type==='blocked')message(event.reason||'내 선은 건널 수 없어. 다른 방향으로 돌아가거나 긴급 귀환을 사용해.');
      if(event.type==='win'){
        window.NeonProgress.recordWin(progress,engine.stageIndex,event.result);
        const medal=medalNames[event.result?.medal];
        const summary=`${medal?`${medal} · `:''}${Math.round(event.result?.score??engine.score).toLocaleString('ko-KR')}점.`;
        message(engine.state==='complete'?`모든 스테이지 클리어! ${summary}`:`${engine.stageIndex+1}스테이지 클리어! ${summary}`);
        controls.clear();sound('win');stopMusic();startWinReveal();save();
      }
    }
  }
  function setOverlay(label,title,copy,action,stats='') {
    $('overlay').hidden=false;$('overlay-label').textContent=label;$('overlay-title').textContent=title;
    $('overlay-copy').textContent=copy;$('overlay-action').textContent=action;
    $('overlay-action').disabled=false;$('overlay-stats').textContent=stats;
    $('overlay-help').hidden=engine.state!=='ready';
    $('overlay-secondary').hidden=false;$('overlay-secondary').textContent='스테이지 선택';
  }
  function syncEffectsHUD() {
    const hud=$('hud-effects');
    if(!hud)return;
    const effects=engine.effects||{freeze:0,boost:0,shield:false};
    const freezeOn=effects.freeze>0,boostOn=effects.boost>0,shieldOn=Boolean(effects.shield);
    hud.hidden=!(freezeOn||boostOn||shieldOn);
    if($('effect-freeze')){
      $('effect-freeze').hidden=!freezeOn;
      if(freezeOn){
        const pct=clamp(effects.freeze/FREEZE_DURATION*100,0,100);
        $('effect-freeze-fill').style.width=`${pct.toFixed(1)}%`;
        $('effect-freeze-time').textContent=`${effects.freeze.toFixed(1)}s`;
        $('effect-freeze').setAttribute('aria-label',`얼음 ${effects.freeze.toFixed(1)}초 남음`);
      }
    }
    if($('effect-boost')){
      $('effect-boost').hidden=!boostOn;
      if(boostOn){
        const pct=clamp(effects.boost/BOOST_DURATION*100,0,100);
        $('effect-boost-fill').style.width=`${pct.toFixed(1)}%`;
        $('effect-boost-time').textContent=`${effects.boost.toFixed(1)}s`;
        $('effect-boost').setAttribute('aria-label',`질주 ${effects.boost.toFixed(1)}초 남음`);
      }
    }
    if($('effect-shield'))$('effect-shield').hidden=!shieldOn;
  }
  function syncUI(force=false) {
    const playing=engine.state==='playing',drawing=engine.trail.length>0;
    $('stage-number').textContent=String(engine.stageIndex+1).padStart(2,'0');
    $('stage-badge').textContent=`${String(engine.stageIndex+1).padStart(2,'0')} / 10 · ${engine.stage.title}`;
    $('stage-description').textContent=`${engine.stage.title} · ${engine.stage.hint}`;
    $('goal-inline').textContent=`목표 ${engine.stage.goal}%`;
    $('percent').textContent=`${engine.percent.toFixed(1)}%`;
    $('time').textContent=timeText(engine.elapsed);$('score').textContent=Math.round(engine.score).toLocaleString('ko-KR');
    $('lives').textContent='♥'.repeat(engine.lives)+'♡'.repeat(3-engine.lives);
    $('lives').setAttribute('aria-label',`남은 기회 ${engine.lives}회`);
    syncEffectsHUD();
    $('meter').style.width=`${engine.percent}%`;$('progress').setAttribute('aria-valuenow',engine.percent.toFixed(1));
    $('progress').setAttribute('aria-valuetext',`${engine.percent.toFixed(1)}%, 목표 ${engine.stage.goal}%`);
    $('mode').textContent=drawing?'선 연결 중':engine.armed?'선 긋기 준비':'안전 영역';
    for(const id of ['draw','draw-touch']){
      const el=$(id);if(!el)continue;
      el.disabled=!playing||drawing||engine.respawn>0;
      el.textContent=drawing?'선을 연결해':engine.armed?'선 긋기 끄기':'선 긋기 켜기';
      el.classList.toggle('active',engine.armed);el.setAttribute('aria-pressed',String(engine.armed));
    }
    for(const id of ['abort','abort-touch'])$(id).disabled=!playing||!drawing;
    for(const id of ['pause','pause-touch']){
      $(id).disabled=!['playing','paused'].includes(engine.state);
      $(id).textContent=engine.state==='paused'?'계속':'일시정지';
    }
    syncMusic();
    if(uiState===engine.state&&!force)return;
    uiState=engine.state;document.body.dataset.gameState=engine.state;
    if(playing){$('overlay').hidden=true;return;}
    if(engine.state==='ready')setOverlay(`STAGE ${engine.stageIndex+1} / 10`,engine.stage.title,
      `${engine.stageIndex===0?'PC는 방향키/WASD와 Space로 선을 그어. 모바일은 화면이나 패드를 누른 채 밀면 그 방향으로 움직이고, 손을 떼면 멈춰. 안전 영역 밖으로 나가면 선이 자동으로 그어져.':engine.stage.hint} 목표 ${engine.stage.goal}% · 적 ${engine.stage.count}마리.`,'게임 시작');
    else if(engine.state==='paused')setOverlay(restored?'SAVED GAME':'PAUSED',restored?'하던 곳부터 이어가자.':'잠깐 쉬어가기',
      engine.trail.length?'그리던 선까지 그대로야. 계속하기를 누르면 움직여.':'계속하기를 누르면 멈춘 자리에서 이어져.','계속하기',`${engine.percent.toFixed(1)}% · ${timeText(engine.elapsed)} · ${engine.lives}회 남음`);
    else if(engine.state==='lost')setOverlay('TRY AGAIN','다시 땅을 넓혀볼까?',
      '이 스테이지부터 다시 도전할 수 있어. 해금과 최고 기록은 유지돼.','이 스테이지 재도전',`${engine.percent.toFixed(1)}% 확보 · ${Math.round(engine.score).toLocaleString()}점`);
    else {
      const result=engine.result||{score:engine.score,time:engine.elapsed,lives:engine.lives,medal:'bronze'};
      const complete=engine.state==='complete';
      setOverlay(complete?'ALL CLEAR':'STAGE CLEAR',complete?'열 개의 경계를 모두 넘었어!':`${engine.stageIndex+1}스테이지 클리어!`,
        complete?'스테이지 선택에서 최고 기록과 메달에 다시 도전해봐.':`다음은 ${STAGES[engine.stageIndex+1]?.title}. 기회는 다시 3회야.`,
        complete?'1스테이지 다시 도전':'다음 스테이지',`${medalNames[result.medal]||result.medal} · ${Math.round(result.score).toLocaleString()}점 · ${timeText(result.time)} · 기회 ${result.lives}회`);
      if (winReveal) $('overlay').hidden = true;
    }
  }
  function startStage(index,showIntro=false) {
    engine=new Engine({stageIndex:index,autoDraw:controls?.getInputMode()==='touch'});restored=false;particles=[];floatingTexts=[];captureGlow=0;toastTime=0;flash=0;
    clearShake();activeReveal=null;winReveal=null;lastCapturePos=null;skipRevealKey=null;musicStep=0;
    $('capture-toast').hidden=true;invalidateGround();ensureStageArt(index);resetClock();if(!showIntro)engine.start();
    message(`${engine.stage.title} · 빈 땅을 둘러싸고 안전 영역으로 돌아와. 모바일은 누른 채 밀어서 이동 · 손을 떼면 멈춤.`);
    save();syncUI(true);if(showIntro)$('overlay-action').focus({preventScroll:true});else focusGame();
  }
  function activate() {
    unlockAudio();
    if(engine.state==='ready')engine.start();
    else if(engine.state==='paused')engine.resume();
    else if(engine.state==='lost')return startStage(engine.stageIndex);
    else if(engine.state==='won')return startStage(engine.stageIndex+1,true);
    else if(engine.state==='complete')return startStage(0);
    engine.autoDraw=controls?.getInputMode()==='touch';
    restored=false;resetClock();message(engine.trail.length?'선을 안전 영역에 연결해.':engine.autoDraw?'화면을 누른 채 밀면 그 방향으로 움직이고, 손을 떼면 멈춰. 안전 영역 밖으로 나가면 선이 자동으로 그어져.':engine.armed?'선 긋기가 켜져 있어. 빈 땅으로 출발해.':'PC는 Space로 선 긋기 켜기, 모바일은 누른 채 밀면 선이 자동으로 그어지고 손을 떼면 멈춰.');
    save();syncUI(true);focusGame();
  }
  function pauseGame() {
    clearShake();
    if(engine.state==='playing'){engine.pause();resetClock();stopMusic();save();syncUI(true);}
    else stopMusic();
  }
  function togglePause() {
    if(!$('dialog').hidden)return;
    if(engine.state==='paused')activate();else pauseGame();
  }
  function draw() {
    unlockAudio();
    if(!engine.toggleDraw()){
      if(engine.trail.length)message('그리던 선을 안전 영역에 연결해야 해. 긴급 귀환은 기회 1개를 사용해.');
      return;
    }
    if(engine.state==='playing')message(engine.armed?'선 긋기 준비 완료. 어두운 땅으로 출발해.':'안전 영역에서는 더 빠르게 움직일 수 있어.');
    syncUI();focusGame();
  }
  function doAbort() {
    engine.abortTrail();processEvents();syncUI(true);save();resetClock();focusGame();
  }
  function abort() {
    if(engine.state!=='playing'||!engine.trail.length)return;
    if(engine.lives===1){
      openDialog('마지막 기회를 사용할까?','긴급 귀환하면 이 스테이지가 끝나고 재도전할 수 있어.');
      $('dialog-confirm').hidden=false;$('dialog-confirm').textContent='기회 1개 쓰고 귀환';
      confirmAction=()=>{engine.resume();doAbort();};
    } else doAbort();
  }
  function openDialog(title,copy,options={}) {
    if ($('dialog').hidden) dialogReturn=document.activeElement;
    skipRevealKey=null;clearShake();pauseGame();controls.setEnabled(false);
    dialogCard?.classList.toggle('dialog-wide',Boolean(options.wide));
    $('dialog-title').textContent=title;$('dialog-copy').textContent=copy;
    $('dialog-body').replaceChildren();$('dialog-confirm').hidden=true;confirmAction=null;
    $('dialog').hidden=false;
    if(!$('dialog').closest('.shell'))shell.inert=true;
    $('dialog-close').focus({preventScroll:true});
  }
  function closeDialog() {
    $('dialog').hidden=true;shell.inert=false;dialogCard?.classList.remove('dialog-wide');
    confirmAction=null;controls.setEnabled(true);resetClock();syncMusic();
    if(dialogReturn?.isConnected&&!dialogReturn.disabled)dialogReturn.focus({preventScroll:true});
    else $('overlay-action').focus({preventScroll:true});
  }
  function chooseStage(index) {
    if(index>=progress.unlocked)return;
    if(['playing','paused'].includes(engine.state)&&engine.elapsed>0){
      $('dialog-title').textContent=`${index+1}스테이지에서 새로 시작할까?`;
      $('dialog-copy').textContent='진행 중인 판은 새 판으로 바뀌어. 해금과 최고 기록은 유지돼.';
      $('dialog-confirm').hidden=false;$('dialog-confirm').textContent='새로 시작';
      confirmAction=()=>startStage(index,true);$('dialog-confirm').focus({preventScroll:true});
    } else {closeDialog();startStage(index,true);}
  }
  function stageMenu() {
    openDialog('스테이지 선택','클리어한 다음 스테이지가 열려. 각 판은 기회 3회로 시작해.');
    const actions=document.createElement('div');actions.className='menu-actions';
    for(const [label,action] of [['내 기록',records],['갤러리',gallery],['플레이 방법',help]]){
      const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label;
      button.addEventListener('click',action);actions.append(button);
    }
    const grid=document.createElement('div');grid.className='stage-grid';
    STAGES.forEach((stage,index)=>{
      const button=document.createElement('button'),record=progress.records[index];
      button.type='button';button.className='stage-card';button.disabled=index>=progress.unlocked;
      button.textContent=`${String(index+1).padStart(2,'0')} · ${stage.title}${record?' · '+(medalNames[record.medal]||'클리어'):button.disabled?' · 잠김':''}`;
      button.addEventListener('click',()=>chooseStage(index));grid.append(button);
    });$('dialog-body').append(actions,grid);
  }
  function gallery() {
    const clearedCount = STAGES.reduce((count, _, i) => count + (progress.records[i] ? 1 : 0), 0);
    openDialog(
      '갤러리',
      clearedCount
        ? `클리어한 스테이지 그림 ${clearedCount} / 10. 열린 그림을 눌러 크게 볼 수 있어.`
        : '아직 열린 그림이 없어. 스테이지를 클리어하면 여기에 그림이 하나씩 채워져.',
      {wide: true}
    );
    const toolbar = document.createElement('div'); toolbar.className = 'gallery-toolbar';
    const back = document.createElement('button'); back.type = 'button'; back.className = 'quiet'; back.textContent = '← 스테이지 선택';
    back.addEventListener('click', stageMenu);
    toolbar.append(back);
    const grid = document.createElement('div'); grid.className = 'gallery-grid';
    STAGES.forEach((stage, index) => {
      const record = progress.records[index];
      const card = document.createElement('button');
      card.type = 'button';
      const thumb = document.createElement('div'); thumb.className = 'gallery-thumb';
      const meta = document.createElement('div'); meta.className = 'gallery-meta';
      const title = document.createElement('span');
      title.textContent = `${String(index + 1).padStart(2, '0')} · ${stage.title}`;
      const sub = document.createElement('small');
      if (record) {
        card.className = 'gallery-card unlocked';
        const img = document.createElement('img');
        img.src = stageImagePath(index);
        img.alt = `${index + 1}스테이지 ${stage.title} 그림`;
        img.loading = 'lazy';
        const fallback = document.createElement('span');
        fallback.className = 'gallery-fallback';
        fallback.textContent = '그림 준비 중';
        fallback.hidden = true;
        img.addEventListener('error', () => { img.hidden = true; fallback.hidden = false; });
        thumb.append(img, fallback);
        sub.textContent = `${medalNames[record.medal] || '클리어'} · 크게 보기`;
        card.addEventListener('click', () => galleryView(index));
      } else {
        card.className = 'gallery-card locked';
        card.disabled = true;
        const lock = document.createElement('span'); lock.className = 'gallery-lock';
        const icon = document.createElement('span'); icon.className = 'gallery-lock-icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = '🔒';
        const label = document.createElement('span'); label.textContent = '잠김';
        lock.append(icon, label);
        thumb.append(lock);
        sub.textContent = '잠김 · 클리어 시 해금';
      }
      meta.append(title, sub);
      card.append(thumb, meta);
      grid.append(card);
    });
    $('dialog-body').append(toolbar, grid);
  }
  function galleryView(index) {
    const record = progress.records[index];
    if (!record) return;
    const stage = STAGES[index];
    const clearedIndices = STAGES.map((_, i) => i).filter(i => Boolean(progress.records[i]));
    const pos = clearedIndices.indexOf(index);
    openDialog(
      `${String(index + 1).padStart(2, '0')} · ${stage.title}`,
      `${medalNames[record.medal] || '클리어'} · 최고 ${record.score.toLocaleString('ko-KR')}점 · 최단 ${timeText(record.time)}`,
      {wide: true}
    );
    const nav = document.createElement('div'); nav.className = 'gallery-nav';
    const back = document.createElement('button'); back.type = 'button'; back.className = 'quiet'; back.textContent = '← 갤러리 목록';
    back.addEventListener('click', gallery);
    nav.append(back);
    if (clearedIndices.length > 1) {
      const group = document.createElement('div'); group.className = 'gallery-nav-group';
      const prev = document.createElement('button'); prev.type = 'button'; prev.className = 'quiet'; prev.textContent = '이전';
      prev.disabled = pos <= 0;
      if (pos > 0) prev.addEventListener('click', () => galleryView(clearedIndices[pos - 1]));
      const next = document.createElement('button'); next.type = 'button'; next.className = 'quiet'; next.textContent = '다음';
      next.disabled = pos >= clearedIndices.length - 1;
      if (pos < clearedIndices.length - 1) next.addEventListener('click', () => galleryView(clearedIndices[pos + 1]));
      group.append(prev, next);
      nav.append(group);
    }
    const stageWrap = document.createElement('div'); stageWrap.className = 'gallery-stage';
    const img = document.createElement('img');
    img.className = 'gallery-full';
    img.src = stageImagePath(index);
    img.alt = `${index + 1}스테이지 ${stage.title} 전체 그림`;
    const fallback = document.createElement('span');
    fallback.className = 'gallery-fallback';
    fallback.textContent = '그림 파일을 불러올 수 없어.';
    fallback.hidden = true;
    img.addEventListener('error', () => { img.hidden = true; fallback.hidden = false; });
    stageWrap.append(img, fallback);
    const caption = document.createElement('p'); caption.className = 'gallery-caption';
    caption.textContent = `${stage.name} · ${stage.title}`;
    $('dialog-body').append(nav, stageWrap, caption);
  }
  function records() {
    openDialog('내 최고 기록','금메달: 기회 3회 · 은메달: 2회 · 동메달: 1회로 클리어. 점수와 시간은 각각의 최고 기록이야.');
    const list=document.createElement('div');list.className='record-list';
    STAGES.forEach((stage,index)=>{
      const p=document.createElement('p'),r=progress.records[index];p.className='record-row';
      p.textContent=`${index+1}. ${stage.title} — ${r?`${medalNames[r.medal]} · ${r.score.toLocaleString()}점 · 최단 ${timeText(r.time)} · 최대 한 번 ${r.largestCapture.toFixed(1)}%`:'아직 클리어 기록이 없어'}`;list.append(p);
    });
    const total=document.createElement('p');total.textContent=`스테이지 최고 점수 합계: ${Object.values(progress.records).reduce((sum,r)=>sum+r.score,0).toLocaleString()}점`;
    $('dialog-body').append(total,list);
  }
  function help() {
    openDialog('땅을 넓히는 방법','길게 그린 선도 양쪽에 적이 있으면 선만 확보돼. 적이 없는 쪽을 만들어야 땅이 채워져.');
    const items=[
      '① PC 조작: 방향키 / WASD를 누르는 동안 이동하고, Space로 선 긋기를 켠 뒤 빈 땅으로 출발해.',
      '② 모바일 조작: 게임판이나 스와이프 패드를 누른 채 밀면 그 방향으로 움직이고, 손을 떼면 멈춰. 누른 채 다른 방향으로 밀면 방향이 바뀌고, 안전 영역 밖으로 나가면 선이 자동으로 그어져.',
      '③ 민트색 안전 영역에 선을 연결하면 적이 없는 쪽을 차지해.',
      '적이 미완성 선에 닿으면 기회 1개를 잃어. 내 선은 건널 수 없고, X / 긴급 귀환은 기회 1개를 쓰고 출발점으로 돌아와.',
      '안전 영역에서는 이동이 1.6배 빨라. 처음부터 있던 안전 섬은 확보할 땅의 계산에서 제외돼.',
      '한 번에 크게 확보할수록 추가 점수를 받아. 클리어 때 남은 기회와 시간 보너스가 붙어. 시간제한은 없어.',
      '분홍 유영형은 예고 후 방향 전환, 보라 반사형은 직진하며 벽에서 반사해. 주황 추적형은 선 끝을 겨냥하고, 파랑 돌진형은 예고 방향으로 돌진해.',
      'P / Esc / 일시정지로 쉬어갈 수 있어. 화면 전환·회전 때도 자동으로 멈춰. 진행은 이 브라우저에 저장돼.'
    ];
    const list=document.createElement('ol');list.className='help-list';
    for(const text of items){const li=document.createElement('li');li.textContent=text;list.append(li);}
    const itemHeading=document.createElement('h3');itemHeading.textContent='아이템';
    const itemIntro=document.createElement('p');itemIntro.textContent='아이템을 선으로 둘러싸거나 선을 그리며 지나가면 얻어.';
    const itemList=document.createElement('ul');
    for(const [cls,name,desc] of [
      ['item-freeze','얼음(하늘색 눈송이): ','모든 적이 3초 동안 멈춰.'],
      ['item-shield','방패(민트 방패): ','적과 한 번 부딪혀도 기회를 지켜. (확보하면 해제)'],
      ['item-boost','질주(노란 번개): ','6초 동안 선 긋는 속도가 빨라져.']
    ]){
      const li=document.createElement('li');
      const b=document.createElement('b');b.className=cls;b.textContent=name;
      const span=document.createElement('span');span.textContent=desc;
      li.append(b,span);itemList.append(li);
    }
    $('dialog-body').append(list,itemHeading,itemIntro,itemList);
  }
  async function fullscreen() {
    pauseGame();
    try {
      if(document.fullscreenElement){await document.exitFullscreen();}
      else if(document.documentElement.requestFullscreen){await document.documentElement.requestFullscreen();}
      else document.body.classList.toggle('focus-mode');
    } catch (_) {document.body.classList.toggle('focus-mode');}
    resize();
  }
  function paintGround() {
    const art = ensureStageArt(engine.stageIndex);
    const hasArt = Boolean(art && art.ready && art.canvas);
    const hiddenCells = activeReveal ? activeReveal.cellSet : null;
    const isRevealedSafe = cell => engine.grid[cell] === SAFE && !(hiddenCells && hiddenCells.has(cell));

    // SEA: navy base + grid + faint ~6% stage artwork preview.
    g.fillStyle='#0a1426';g.fillRect(0,0,CW,CH);
    g.strokeStyle='#172a40';g.lineWidth=1;g.beginPath();
    for(let x=0;x<=CW;x+=40){g.moveTo(x+.5,0);g.lineTo(x+.5,CH);}
    for(let y=0;y<=CH;y+=40){g.moveTo(0,y+.5);g.lineTo(CW,y+.5);}g.stroke();
    if (hasArt) {
      g.save();
      g.globalAlpha = 0.06;
      g.drawImage(art.canvas, 0, 0);
      g.restore();

      // Initially safe interior terrain (excluding border): ~75% brightness art + very faint mint tint.
      let hasInitial = false;
      maskCtx.clearRect(0, 0, CW, CH);
      maskCtx.fillStyle = '#091522';
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const cell = y * W + x;
          if (engine.initialSafe?.[cell] && isRevealedSafe(cell)) {
            hasInitial = true;
            maskCtx.fillRect(x * S, y * S, S, S);
          }
        }
      }
      if (hasInitial) {
        g.drawImage(maskCanvas, 0, 0);
        maskCtx.globalCompositeOperation = 'source-in';
        maskCtx.drawImage(art.canvas, 0, 0);
        maskCtx.globalCompositeOperation = 'source-over';
        g.save();
        g.globalAlpha = 0.75;
        g.drawImage(maskCanvas, 0, 0);
        maskCtx.globalCompositeOperation = 'source-in';
        maskCtx.fillStyle = '#72fbd6';
        maskCtx.fillRect(0, 0, CW, CH);
        maskCtx.globalCompositeOperation = 'source-over';
        g.globalAlpha = 0.12;
        g.drawImage(maskCanvas, 0, 0);
        g.restore();
      }

      // Captured land (SAFE && !initialSafe): full 100% brightness art.
      let hasCaptured = false;
      maskCtx.clearRect(0, 0, CW, CH);
      maskCtx.fillStyle = '#fff';
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const cell = y * W + x;
          if (!engine.initialSafe?.[cell] && isRevealedSafe(cell)) {
            hasCaptured = true;
            maskCtx.fillRect(x * S, y * S, S, S);
          }
        }
      }
      if (hasCaptured) {
        maskCtx.globalCompositeOperation = 'source-in';
        maskCtx.drawImage(art.canvas, 0, 0);
        maskCtx.globalCompositeOperation = 'source-over';
        g.drawImage(maskCanvas, 0, 0);
      }

      // Border strip: classic mint.
      g.fillStyle = '#397e78';
      g.fillRect(0, 0, CW, S);
      g.fillRect(0, CH - S, CW, S);
      g.fillRect(0, S, S, CH - S * 2);
      g.fillRect(CW - S, S, S, CH - S * 2);
    } else {
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){
        const cell=y*W+x;
        if(!isRevealedSafe(cell))continue;
        const border=!x||!y||x===W-1||y===H-1;
        g.fillStyle=border?'#397e78':engine.initialSafe?.[cell]?'#285b60':`hsl(${164+x*.25} 48% ${20+(x+y)%9*.5}%)`;
        g.fillRect(x*S,y*S,S,S);
      }
    }

    // Mint boundary outlines along edges of SAFE areas.
    g.strokeStyle=hasArt?'#7df3d2cc':'#7df3d2a0';g.lineWidth=hasArt?1.5:1;g.beginPath();
    for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
      const cell=y*W+x;
      if(!isRevealedSafe(cell))continue;
      if(!isRevealedSafe(cell+1)){g.moveTo((x+1)*S,y*S);g.lineTo((x+1)*S,(y+1)*S);}
      if(!isRevealedSafe(cell-1)){g.moveTo(x*S,y*S);g.lineTo(x*S,(y+1)*S);}
      if(!isRevealedSafe(cell+W)){g.moveTo(x*S,(y+1)*S);g.lineTo((x+1)*S,(y+1)*S);}
      if(!isRevealedSafe(cell-W)){g.moveTo(x*S,y*S);g.lineTo((x+1)*S,y*S);}
    }g.stroke();lastGroundEngine=engine;lastGroundKey=groundKey();
  }
  function drawItem(item) {
    const x = (item.x + 0.5) * S;
    const y = (item.y + 0.5) * S;
    const baseR = Math.min(16, Math.max(13, displayScale * 4.4));
    const expiring = item.life <= 3;
    let alpha = 1, scale = 1;
    if (!reduced.matches) {
      if (expiring) {
        const blink = Math.sin(engine.elapsed * 26);
        alpha = blink >= 0 ? 1 : 0.22;
        scale = blink >= 0 ? 1.07 : 0.94;
      } else {
        const wave = 0.5 + 0.5 * Math.sin(engine.elapsed * 4.5);
        alpha = 0.78 + 0.22 * wave;
        scale = 0.95 + 0.1 * wave;
      }
    } else if (expiring) {
      alpha = 0.85;
    }
    const r = baseR * scale;
    const palette = item.kind === 'freeze'
      ? {stroke: '#7ae6ff', fill: 'rgba(122, 230, 255, 0.22)', glow: '#5cd6ff'}
      : item.kind === 'shield'
        ? {stroke: '#72fbd6', fill: 'rgba(114, 251, 214, 0.24)', glow: '#55f2c8'}
        : {stroke: '#ffd966', fill: 'rgba(255, 217, 102, 0.24)', glow: '#ffcf54'};

    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8, 18, 34, 0.86)';
    ctx.fill();
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = Math.max(1.8, displayScale * 0.75);
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = reduced.matches ? 0 : 12;
    if (expiring) ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    if (item.kind === 'freeze') {
      const arm = r * 0.64, barbPos = arm * 0.58, barbLen = r * 0.24;
      ctx.strokeStyle = '#a8f2ff';
      ctx.lineWidth = Math.max(1.6, r * 0.13);
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        const cos = Math.cos(a), sin = Math.sin(a);
        ctx.moveTo(0, 0);
        ctx.lineTo(cos * arm, sin * arm);
        const bx = cos * barbPos, by = sin * barbPos;
        for (const sign of [-1, 1]) {
          const ba = a + sign * 0.78;
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(ba) * barbLen, by + Math.sin(ba) * barbLen);
        }
      }
      ctx.stroke();
      ctx.fillStyle = '#e5fbff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.kind === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.62);
      ctx.lineTo(r * 0.5, -r * 0.42);
      ctx.lineTo(r * 0.46, r * 0.06);
      ctx.quadraticCurveTo(r * 0.36, r * 0.44, 0, r * 0.64);
      ctx.quadraticCurveTo(-r * 0.36, r * 0.44, -r * 0.46, r * 0.06);
      ctx.lineTo(-r * 0.5, -r * 0.42);
      ctx.closePath();
      ctx.fillStyle = 'rgba(114, 251, 214, 0.36)';
      ctx.fill();
      ctx.strokeStyle = '#72fbd6';
      ctx.lineWidth = Math.max(1.7, r * 0.14);
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.4);
      ctx.lineTo(0, r * 0.4);
      ctx.strokeStyle = 'rgba(224, 255, 246, 0.7)';
      ctx.lineWidth = Math.max(1, r * 0.08);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(r * 0.14, -r * 0.64);
      ctx.lineTo(-r * 0.44, r * 0.06);
      ctx.lineTo(-r * 0.02, r * 0.06);
      ctx.lineTo(-r * 0.16, r * 0.64);
      ctx.lineTo(r * 0.44, -r * 0.06);
      ctx.lineTo(r * 0.02, -r * 0.06);
      ctx.closePath();
      ctx.fillStyle = '#ffe580';
      ctx.fill();
      ctx.strokeStyle = '#fff5cc';
      ctx.lineWidth = Math.max(1, r * 0.08);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }
  function render(dt) {
    if(lastGroundEngine!==engine||lastGroundKey!==groundKey())paintGround();
    const art = ensureStageArt(engine.stageIndex);
    const hasArt = Boolean(art && art.ready && art.canvas);
    const wonState = engine.state === 'won' || engine.state === 'complete';

    let shaking = false;
    if (dt > 0 && shakeTime > 0 && !reduced.matches) {
      const amp = shakeStrength * (shakeTime / Math.max(0.01, shakeDuration));
      const sx = (Math.random() * 2 - 1) * amp;
      const sy = (Math.random() * 2 - 1) * amp;
      shakeTime = Math.max(0, shakeTime - dt);
      ctx.fillStyle = '#0a1426';
      ctx.fillRect(0, 0, CW, CH);
      ctx.save();
      ctx.translate(sx, sy);
      shaking = true;
    }

    ctx.drawImage(ground,0,0);

    if (winReveal) {
      winReveal.elapsed += dt;
      const sweep = Math.min(1, winReveal.elapsed / 1.15);
      const eased = 1 - Math.pow(1 - sweep, 2.2);
      const radius = winReveal.maxRadius * eased;
      if (hasArt) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(winReveal.ox, winReveal.oy, radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(art.canvas, 0, 0);
        ctx.restore();
      }
      if (sweep < 1) {
        ctx.save();
        ctx.strokeStyle = '#c8fff0';
        ctx.lineWidth = 4;
        ctx.globalAlpha = (1 - sweep) * 0.9;
        ctx.shadowColor = '#72fbd6';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(winReveal.ox, winReveal.oy, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (winReveal.elapsed >= winReveal.duration) finishWinReveal();
    } else if (wonState && hasArt) {
      ctx.drawImage(art.canvas, 0, 0);
    } else if (activeReveal) {
      activeReveal.elapsed += dt;
      const p = Math.min(1, activeReveal.elapsed / activeReveal.duration);
      const eased = 1 - Math.pow(1 - p, 2);
      const radius = activeReveal.maxRadius * eased;
      ctx.save();
      ctx.beginPath();
      ctx.arc(activeReveal.ox, activeReveal.oy, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(revealCanvas, 0, 0);
      if (captureGlow > 0) {
        ctx.globalAlpha = Math.min(0.55, captureGlow * 0.7);
        ctx.drawImage(glow, 0, 0);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      if (p < 1) {
        ctx.save();
        ctx.strokeStyle = '#b4ffe8';
        ctx.lineWidth = 3;
        ctx.globalAlpha = (1 - p) * 0.85;
        ctx.shadowColor = '#72fbd6';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(activeReveal.ox, activeReveal.oy, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        activeReveal = null;
        paintGround();
      }
    } else if(captureGlow>0){
      ctx.globalAlpha=Math.min(.7,captureGlow);ctx.drawImage(glow,0,0);ctx.globalAlpha=1;
    }
    if(captureGlow>0)captureGlow=Math.max(0,captureGlow-dt);

    if(engine.trail.length){
      const width=Math.min(10,Math.max(6,displayScale*2.5));ctx.fillStyle='#ffda8a';
      ctx.shadowColor='#ffc15e';ctx.shadowBlur=reduced.matches?0:8;
      for(const cell of engine.trail)ctx.fillRect(cell%W*S+(10-width)/2,Math.floor(cell/W)*S+(10-width)/2,width,width);
      ctx.shadowBlur=0;
    }

    if(engine.item && !wonState) drawItem(engine.item);

    const enemyAlpha = winReveal ? Math.max(0, 1 - winReveal.elapsed / 0.45) : (wonState ? 0 : 1);
    const frozen = Boolean(engine.effects && engine.effects.freeze > 0);
    if (enemyAlpha > 0) {
      for(const e of engine.enemies){
        const x=e.x*S,y=e.y*S,r=Math.max(9,displayScale*4);
        if(e.warning>0&&Number.isFinite(e.intentAngle)){
          ctx.save();ctx.strokeStyle=frozen?'#8cebff':colors[e.kind];ctx.globalAlpha=(frozen?.22:.75)*enemyAlpha;ctx.lineWidth=Math.max(2,displayScale);ctx.setLineDash([7,6]);
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(e.intentAngle)*65,y+Math.sin(e.intentAngle)*65);ctx.stroke();ctx.setLineDash([]);
          if(!frozen){ctx.beginPath();ctx.arc(x,y,r+6+Math.sin(engine.elapsed*18)*2,0,Math.PI*2);ctx.stroke();}
          ctx.restore();
        }
        ctx.save();ctx.globalAlpha=enemyAlpha;ctx.translate(x,y);ctx.strokeStyle=frozen?'#8cebff':(colors[e.kind]||colors.drifter);ctx.fillStyle=frozen?'#153b54':'#0a1426';
        ctx.lineWidth=Math.max(2,displayScale*.8);ctx.shadowColor=ctx.strokeStyle;ctx.shadowBlur=reduced.matches?0:10;
        ctx.beginPath();
        if(e.kind==='charger'){
          ctx.rotate(Math.atan2(e.vy,e.vx));ctx.moveTo(r,0);ctx.lineTo(-r*.7,-r*.7);ctx.lineTo(-r*.4,0);ctx.lineTo(-r*.7,r*.7);ctx.closePath();
        } else if(e.kind==='hunter'){
          ctx.moveTo(0,-r);ctx.lineTo(r,0);ctx.lineTo(0,r);ctx.lineTo(-r,0);ctx.closePath();
        } else if(e.kind==='ricochet'){ctx.rect(-r*.7,-r*.7,r*1.4,r*1.4);}
        else{ctx.arc(0,0,r*.8,0,Math.PI*2);}
        ctx.fill();ctx.stroke();ctx.shadowBlur=0;
        if(frozen){
          ctx.strokeStyle='rgba(216,248,255,0.65)';ctx.lineWidth=Math.max(1.2,displayScale*.45);
          ctx.beginPath();ctx.moveTo(-r*.55,0);ctx.lineTo(r*.55,0);ctx.moveTo(0,-r*.55);ctx.lineTo(0,r*.55);ctx.stroke();
          ctx.fillStyle='#e5fbff';ctx.fillRect(-2,-2,4,4);
        } else {
          ctx.fillStyle=ctx.strokeStyle;ctx.fillRect(-2,-2,4,4);
        }
        ctx.restore();
      }
    }
    if((!wonState || winReveal) && (engine.respawn<=0||Math.floor(engine.respawn*10)%2===0)){
      const r=Math.max(5,displayScale*3.2),margin=r+4;
      const x=Math.max(margin,Math.min(CW-margin,(engine.player.x+.5)*S));
      const y=Math.max(margin,Math.min(CH-margin,(engine.player.y+.5)*S));
      ctx.save();
      if (winReveal) ctx.globalAlpha = Math.max(0, 1 - winReveal.elapsed / 0.6);
      ctx.translate(x,y);ctx.fillStyle=engine.armed?'#ffe5a3':'#e7fff9';ctx.shadowColor=engine.armed?'#ffc76b':'#72fbd6';ctx.shadowBlur=reduced.matches?0:12;
      ctx.fillRect(-r,-r,r*2,r*2);ctx.shadowBlur=0;ctx.strokeStyle='#fff';ctx.lineWidth=Math.max(1,displayScale*.6);
      ctx.strokeRect(-r-3,-r-3,(r+3)*2,(r+3)*2);
      if(engine.effects?.shield){
        ctx.beginPath();ctx.arc(0,0,r+7,0,Math.PI*2);ctx.strokeStyle='rgba(114,251,214,0.85)';ctx.lineWidth=Math.max(1.5,displayScale*.6);ctx.stroke();
      }
      ctx.restore();
    }
    for(const p of particles){p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;ctx.globalAlpha=Math.min(1,p.life*2);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,3,3);}
    particles=particles.filter(p=>p.life>0);ctx.globalAlpha=1;

    if (shaking) ctx.restore();

    if (floatingTexts.length) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const ft of floatingTexts) {
        ft.y += ft.vy * dt;
        ft.life -= dt;
        if (ft.life <= 0) continue;
        const alpha = Math.min(1, (ft.life / ft.duration) * 1.4);
        ctx.globalAlpha = alpha;
        ctx.font = `800 ${ft.size}px ui-monospace,SFMono-Regular,monospace`;
        ctx.strokeStyle = 'rgba(6,14,24,0.88)';
        ctx.lineWidth = 4;
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.restore();
      floatingTexts = floatingTexts.filter(ft => ft.life > 0);
    }

    if(flash>0){ctx.fillStyle=`rgba(${flashColor},${flash*.35})`;ctx.fillRect(0,0,CW,CH);flash=Math.max(0,flash-dt);}
    if(toastTime>0){toastTime-=dt;if(toastTime<=0)$('capture-toast').hidden=true;}
  }
  function resize() {
    displayScale=CW/Math.max(1,canvas.getBoundingClientRect().width);
    resetClock();render(0);
    $('fullscreen').textContent=document.fullscreenElement||document.body.classList.contains('focus-mode')?'화면 복원':'화면 확대';
  }
  controls=window.NeonControls.createControls({
    pad:$('swipe-pad'),canvas,isPlaying:()=>engine.state==='playing',isPaused:()=>engine.state==='paused',
    onDraw:draw,onAbort:abort,onPause:togglePause,onMenu:stageMenu,onFullscreen:fullscreen,
    onInputMode:mode=>{engine.autoDraw=mode==='touch';}
  });
  engine.autoDraw=controls.getInputMode()==='touch';
  $('overlay-action').addEventListener('click',activate);
  $('overlay-secondary').addEventListener('click',stageMenu);
  for(const id of ['draw','draw-touch']){const el=$(id);if(el)el.addEventListener('click',draw);}
  for(const id of ['abort','abort-touch'])$(id).addEventListener('click',abort);
  for(const id of ['pause','pause-touch'])$(id).addEventListener('click',togglePause);
  $('menu').addEventListener('click',stageMenu);$('records').addEventListener('click',records);$('help').addEventListener('click',help);
  $('fullscreen').addEventListener('click',fullscreen);
  $('sound').addEventListener('click',()=>{progress.settings.sound=!progress.settings.sound;unlockAudio();updateSound();save();sound('draw');});
  if ($('music')) {
    $('music').addEventListener('click',()=>{progress.settings.music=!progress.settings.music;unlockAudio();updateMusic();save();syncMusic();});
  }
  document.addEventListener('pointerdown',unlockAudio,{passive:true});
  // Android Chrome only counts a touch as a user gesture on release, so retry the unlock there too.
  document.addEventListener('pointerup',unlockAudio,{passive:true});
  document.addEventListener('touchend',unlockAudio,{passive:true});
  document.addEventListener('keydown',unlockAudio,{passive:true});
  $('dialog-close').addEventListener('click',closeDialog);
  $('dialog-confirm').addEventListener('click',()=>{const action=confirmAction;closeDialog();if(action)action();});
  $('dialog').addEventListener('click',event=>{if(event.target===$('dialog'))closeDialog();});
  document.addEventListener('keydown',event=>{
    const isEnter=event.code==='Enter'||event.code==='NumpadEnter'||event.key==='Enter';
    const isSpace=event.code==='Space'||event.key===' ';
    if(skipRevealKey&&(event.code===skipRevealKey||event.key===skipRevealKey)){
      event.preventDefault();
      return;
    }
    if(event.repeat&&(isEnter||isSpace)&&isOverlayButton(event.target)){
      event.preventDefault();
      return;
    }
    if(!$('dialog').hidden){
      if(event.key==='Escape'){event.preventDefault();closeDialog();}
      if(event.key==='Tab'){
        const nodes=Array.from($('dialog').querySelectorAll('button:not([disabled]),a[href],[tabindex="0"]')).filter(el=>!el.hidden&&el.getClientRects().length);
        const first=nodes[0],end=nodes[nodes.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();end?.focus();}
        else if(!event.shiftKey&&document.activeElement===end){event.preventDefault();first?.focus();}
      }return;
    }
    if(isEnter&&!event.repeat&&event.target.tagName!=='BUTTON'&&engine.state!=='playing'){
      event.preventDefault();
      if(winReveal){skipRevealKey=event.code||event.key;finishWinReveal();return;}
      activate();
    }
  });
  document.addEventListener('keyup',event=>{
    if(!skipRevealKey)return;
    if(event.code===skipRevealKey||event.key===skipRevealKey){
      if(isOverlayButton(event.target))event.preventDefault();
      skipRevealKey=null;
    }
  });
  window.addEventListener('blur',()=>{skipRevealKey=null;pauseGame();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){pauseGame();save();}else syncMusic();});
  window.addEventListener('pagehide',()=>{pauseGame();save();});
  window.addEventListener('orientationchange',()=>{pauseGame();resize();});
  // Resizing a mobile browser address bar should not interrupt a run; actual orientation changes do.
  let orientation=innerWidth>innerHeight;
  window.addEventListener('resize',()=>{const next=innerWidth>innerHeight;if(next!==orientation){pauseGame();orientation=next;}resize();});
  document.addEventListener('fullscreenchange',resize);
  function frame(now) {
    const dt=last?Math.max(0,Math.min((now-last)/1000,.08)):0;last=now;
    if(engine.state==='playing'&&$('dialog').hidden){
      accumulator+=dt;
      while(accumulator>=STEP){engine.step(STEP,controls.getDirection());accumulator-=STEP;processEvents();if(engine.moveBlocked)controls.clearTouchDirection();if(engine.state!=='playing'){controls.clear();accumulator=0;break;}}
      if(now-lastSave>2000){save();lastSave=now;}
    }else accumulator=0;
    if(now-lastHUD>80||uiState!==engine.state){syncUI();lastHUD=now;}
    tickMusic();
    render((engine.state==='paused'||!$('dialog').hidden)?0:dt);requestAnimationFrame(frame);
  }
  updateSound();updateMusic();ensureStageArt(engine.stageIndex);
  message(restored?'저장된 진행을 불러왔어. 준비되면 계속하기를 눌러.':'PC는 방향키/WASD + Space, 모바일은 누른 채 밀어서 이동 · 손을 떼면 멈춰. 안전 영역으로 돌아오면 땅을 차지해.');
  syncUI(true);resize();save();requestAnimationFrame(frame);
})();
