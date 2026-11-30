(function () {
  'use strict';

  if (typeof window === 'undefined') {
    if (typeof globalThis !== 'undefined') {
      globalThis.SummonSlotAudio = {};
    }
    return;
  }

  const CONFIG = window.SummonSlotConfig || null;
  const AUDIO_CFG = (CONFIG && CONFIG.audio) || {};
  const BGM_CFG = (CONFIG && CONFIG.bgm) || {};
  const BGM_TRACKS = BGM_CFG.tracks || {};
  const MUTE_KEY = AUDIO_CFG.storageMuteKey || 'summonSlot.audio.muted';
  const VOL_KEY = AUDIO_CFG.storageVolumeKey || 'summonSlot.audio.volume';
  const BGM_MUTED_KEY = AUDIO_CFG.storageBgmMutedKey || 'summonSlot.audio.bgmMuted';
  const MAX_HITS_PER_SEC = AUDIO_CFG.maxHitsPerSecond || 8;
  const MAX_CASTLE_HITS_PER_SEC = AUDIO_CFG.maxCastleHitsPerSecond || 5;

  // Eastern pentatonic scale (궁 C · 상 D · 각 E · 치 G · 우 A)
  const NOTE = {
    C3: 130.81,
    D3: 146.83,
    E3: 164.81,
    G3: 196.0,
    A3: 220.0,
    C4: 261.63,
    D4: 293.66,
    E4: 329.63,
    G4: 392.0,
    A4: 440.0,
    C5: 523.25,
    D5: 587.33,
    E5: 659.25,
    G5: 783.99,
    A5: 880.0,
    C6: 1046.5,
    D6: 1174.66,
    E6: 1318.51,
    G6: 1567.98,
    A6: 1760.0,
  };

  function safeStorageGet(key) {
    try {
      if (window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch (_) {
      // Ignore storage failures (private mode / file:// / sandbox)
    }
    return null;
  }

  function safeStorageSet(key, value) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(key, String(value));
      }
    } catch (_) {
      // Ignore storage failures
    }
  }

  function clamp(val, lo, hi) {
    return Math.max(lo, Math.min(hi, val));
  }

  let muted = safeStorageGet(MUTE_KEY) === '1';
  let bgmEnabled = safeStorageGet(BGM_MUTED_KEY) !== '1';
  const savedVol = parseFloat(safeStorageGet(VOL_KEY));
  let masterVolume = Number.isFinite(savedVol)
    ? clamp(savedVol, 0, 1)
    : typeof AUDIO_CFG.masterVolume === 'number'
    ? clamp(AUDIO_CFG.masterVolume, 0, 1)
    : 0.45;

  let audioCtx = null;
  let masterGain = null;
  let noiseBuffer = null;

  // ===== BGM MANAGER (HTMLAudioElement; file:// safe, no fetch/XHR) =====
  const DUCK_FADE_SEC = 0.15;
  let bgmUnlocked = false;
  let needsPlayRetry = false;
  let tabHidden = Boolean(
    typeof document !== 'undefined' &&
      document &&
      (document.hidden || document.visibilityState === 'hidden')
  );
  let pausedByVisibility = false;
  let desiredTrackId = null;
  let activeSlot = null;
  const fadingOutSlots = [];
  const trackElements = Object.create(null);
  let duckCurrent = 1;
  let duckTarget = 1;

  function hasAudioElementCtor() {
    return typeof window.Audio === 'function';
  }

  function setVolumeSafe(el, vol) {
    if (!el) return;
    try {
      el.volume = clamp(vol, 0, 1);
    } catch (_) {
      // Ignore audio volume errors
    }
  }

  function pauseSafe(el) {
    if (!el || typeof el.pause !== 'function') return;
    try {
      el.pause();
    } catch (_) {
      // Ignore pause errors
    }
  }

  function seekSafe(el, sec) {
    if (!el) return;
    const t = Math.max(0, Number.isFinite(sec) ? sec : 0);
    try {
      el.currentTime = t;
    } catch (_) {
      // Some browsers reject seeking before metadata loads
    }
    if (
      t > 0 &&
      typeof el.readyState === 'number' &&
      el.readyState === 0 &&
      typeof el.addEventListener === 'function'
    ) {
      const onMeta = function () {
        if (typeof el.removeEventListener === 'function') {
          el.removeEventListener('loadedmetadata', onMeta);
        }
        try {
          if (el.currentTime < t) {
            el.currentTime = t;
          }
        } catch (_) {
          // Ignore seek errors
        }
      };
      el.addEventListener('loadedmetadata', onMeta);
    }
  }

  function computeSlotVolume(slot) {
    if (!slot || muted || !bgmEnabled || tabHidden) return 0;
    const baseVol = typeof BGM_CFG.volume === 'number' ? BGM_CFG.volume : 0.55;
    const trackGain = slot.cfg && typeof slot.cfg.gain === 'number' ? slot.cfg.gain : 1;
    const fadeMult = clamp(slot.fade, 0, 1) * clamp(slot.loopFade, 0, 1);
    return clamp(baseVol * trackGain * duckCurrent * fadeMult, 0, 1);
  }

  function syncBgmVolumes() {
    if (activeSlot && activeSlot.el) {
      setVolumeSafe(activeSlot.el, activeSlot.stoppedAtEnd ? 0 : computeSlotVolume(activeSlot));
    }
    for (let i = 0; i < fadingOutSlots.length; i++) {
      setVolumeSafe(fadingOutSlots[i].el, computeSlotVolume(fadingOutSlots[i]));
    }
  }

  function safePlay(el) {
    if (!el || typeof el.play !== 'function') return;
    try {
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(
          function () {
            needsPlayRetry = false;
          },
          function () {
            needsPlayRetry = true;
          }
        );
      } else {
        needsPlayRetry = false;
      }
    } catch (_) {
      needsPlayRetry = true;
    }
  }

  function getOrCreateTrackAudio(trackId) {
    if (!hasAudioElementCtor()) return null;
    const cfg = BGM_TRACKS[trackId];
    if (!cfg || !cfg.src) return null;
    if (!trackElements[trackId]) {
      const el = new window.Audio();
      el.preload = 'auto';
      el.loop = false;
      el.src = cfg.src;
      setVolumeSafe(el, 0);
      if (typeof el.addEventListener === 'function') {
        el.addEventListener('ended', function () {
          if (!activeSlot || activeSlot.el !== el) return;
          if (activeSlot.cfg.loop && bgmEnabled && !tabHidden) {
            const loopFadeSec =
              typeof BGM_CFG.loopFadeSeconds === 'number' ? Math.max(0, BGM_CFG.loopFadeSeconds) : 0.6;
            seekSafe(el, activeSlot.cfg.loopStart || 0);
            activeSlot.loopPhase = loopFadeSec > 0 ? 'fadeIn' : 'normal';
            activeSlot.loopTimer = 0;
            activeSlot.loopFade = loopFadeSec > 0 ? 0 : 1;
            setVolumeSafe(el, computeSlotVolume(activeSlot));
            safePlay(el);
          } else {
            activeSlot.stoppedAtEnd = true;
            activeSlot.fade = 0;
            setVolumeSafe(el, 0);
          }
        });
      }
      trackElements[trackId] = el;
    }
    return trackElements[trackId];
  }

  function removeFadingSlotByTrack(trackId) {
    for (let i = fadingOutSlots.length - 1; i >= 0; i--) {
      if (fadingOutSlots[i].trackId === trackId) {
        fadingOutSlots.splice(i, 1);
      }
    }
  }

  function beginTrack(trackId, allowCrossfade) {
    const cfg = BGM_TRACKS[trackId];
    if (!cfg) return;
    const el = getOrCreateTrackAudio(trackId);
    if (!el) return;

    const crossSec =
      typeof BGM_CFG.crossfadeSeconds === 'number' ? Math.max(0, BGM_CFG.crossfadeSeconds) : 1.0;
    const hadPrevAudible = Boolean(
      activeSlot && !activeSlot.stoppedAtEnd && activeSlot.fade > 0.001
    );

    if (activeSlot) {
      if (allowCrossfade && hadPrevAudible && crossSec > 0 && activeSlot.trackId !== trackId) {
        activeSlot.fadeTarget = 0;
        activeSlot.fadeRate = 1 / crossSec;
        fadingOutSlots.push(activeSlot);
      } else {
        pauseSafe(activeSlot.el);
        setVolumeSafe(activeSlot.el, 0);
      }
      activeSlot = null;
    }

    removeFadingSlotByTrack(trackId);
    seekSafe(el, cfg.loopStart || 0);

    const doFadeIn = Boolean(allowCrossfade && hadPrevAudible && crossSec > 0);
    activeSlot = {
      trackId: trackId,
      el: el,
      cfg: cfg,
      fade: doFadeIn ? 0 : 1,
      fadeTarget: 1,
      fadeRate: doFadeIn ? 1 / crossSec : 0,
      loopFade: 1,
      loopPhase: 'normal',
      loopTimer: 0,
      stoppedAtEnd: false,
    };

    setVolumeSafe(el, computeSlotVolume(activeSlot));
    safePlay(el);
  }

  function resumeOrStartDesiredBgm() {
    if (!bgmUnlocked || !bgmEnabled || tabHidden || !desiredTrackId) return;
    if (activeSlot && activeSlot.trackId === desiredTrackId) {
      if (!activeSlot.stoppedAtEnd && (needsPlayRetry || activeSlot.el.paused)) {
        setVolumeSafe(activeSlot.el, computeSlotVolume(activeSlot));
        safePlay(activeSlot.el);
      }
      return;
    }
    beginTrack(desiredTrackId, false);
  }

  function playBgm(trackId) {
    if (!trackId || !BGM_TRACKS[trackId]) return;
    if (desiredTrackId === trackId) {
      if (activeSlot && activeSlot.trackId === trackId) {
        return;
      }
      if (bgmUnlocked && bgmEnabled && !tabHidden) {
        beginTrack(trackId, false);
      }
      return;
    }
    desiredTrackId = trackId;
    if (!bgmUnlocked || !bgmEnabled || tabHidden) {
      if (activeSlot) {
        pauseSafe(activeSlot.el);
        setVolumeSafe(activeSlot.el, 0);
        activeSlot = null;
      }
      for (let i = 0; i < fadingOutSlots.length; i++) {
        pauseSafe(fadingOutSlots[i].el);
        setVolumeSafe(fadingOutSlots[i].el, 0);
      }
      fadingOutSlots.length = 0;
      return;
    }
    beginTrack(trackId, true);
  }

  function stopBgm(fadeSeconds) {
    desiredTrackId = null;
    const dur = typeof fadeSeconds === 'number' && fadeSeconds > 0 ? fadeSeconds : 0;
    if (activeSlot) {
      if (dur > 0 && !activeSlot.stoppedAtEnd && activeSlot.fade > 0.001) {
        activeSlot.fadeTarget = 0;
        activeSlot.fadeRate = 1 / dur;
        fadingOutSlots.push(activeSlot);
      } else {
        pauseSafe(activeSlot.el);
        setVolumeSafe(activeSlot.el, 0);
      }
      activeSlot = null;
    }
    if (dur <= 0) {
      for (let i = 0; i < fadingOutSlots.length; i++) {
        pauseSafe(fadingOutSlots[i].el);
        setVolumeSafe(fadingOutSlots[i].el, 0);
      }
      fadingOutSlots.length = 0;
    }
  }

  function setBgmDuck(ratio) {
    if (!Number.isFinite(ratio)) return;
    duckTarget = clamp(ratio, 0, 1);
  }

  function updateBgm(dt) {
    const stepDt = typeof dt === 'number' && dt > 0 ? Math.min(0.25, dt) : 0;

    if (duckCurrent !== duckTarget) {
      if (stepDt <= 0) {
        duckCurrent = duckTarget;
      } else {
        const diff = duckTarget - duckCurrent;
        const maxStep = stepDt / DUCK_FADE_SEC;
        if (Math.abs(diff) <= maxStep) {
          duckCurrent = duckTarget;
        } else {
          duckCurrent += (diff > 0 ? 1 : -1) * maxStep;
        }
      }
    }

    for (let i = fadingOutSlots.length - 1; i >= 0; i--) {
      const s = fadingOutSlots[i];
      if (s.fadeRate > 0) {
        s.fade = Math.max(0, s.fade - s.fadeRate * stepDt);
      } else {
        s.fade = 0;
      }
      setVolumeSafe(s.el, computeSlotVolume(s));
      if (s.fade <= 0.0001) {
        pauseSafe(s.el);
        setVolumeSafe(s.el, 0);
        fadingOutSlots.splice(i, 1);
      }
    }

    if (activeSlot && !activeSlot.stoppedAtEnd) {
      if (activeSlot.fade < activeSlot.fadeTarget && activeSlot.fadeRate > 0) {
        activeSlot.fade = Math.min(
          activeSlot.fadeTarget,
          activeSlot.fade + activeSlot.fadeRate * stepDt
        );
      }

      if (!tabHidden && bgmEnabled && bgmUnlocked && activeSlot.el && !activeSlot.el.paused) {
        const cfg = activeSlot.cfg;
        const loopFadeSec =
          typeof BGM_CFG.loopFadeSeconds === 'number' ? Math.max(0, BGM_CFG.loopFadeSeconds) : 0.6;
        const loopStart = typeof cfg.loopStart === 'number' ? cfg.loopStart : 0;
        const loopEnd = typeof cfg.loopEnd === 'number' ? cfg.loopEnd : 0;
        const curT = typeof activeSlot.el.currentTime === 'number' ? activeSlot.el.currentTime : 0;

        if (cfg.loop) {
          if (loopEnd > loopStart) {
            const fadeStartT = Math.max(loopStart, loopEnd - loopFadeSec);
            if (activeSlot.loopPhase === 'normal') {
              if (curT >= fadeStartT) {
                if (loopFadeSec > 0) {
                  activeSlot.loopPhase = 'fadeOut';
                  activeSlot.loopTimer = Math.max(0, curT - fadeStartT);
                  if (curT >= loopEnd || activeSlot.loopTimer >= loopFadeSec) {
                    seekSafe(activeSlot.el, loopStart);
                    activeSlot.loopPhase = 'fadeIn';
                    activeSlot.loopTimer = 0;
                    activeSlot.loopFade = 0;
                  } else {
                    const pTime = clamp((loopEnd - curT) / loopFadeSec, 0, 1);
                    const pTimer = clamp(1 - activeSlot.loopTimer / loopFadeSec, 0, 1);
                    activeSlot.loopFade = Math.min(pTime, pTimer);
                  }
                } else {
                  seekSafe(activeSlot.el, loopStart);
                }
              }
            } else if (activeSlot.loopPhase === 'fadeOut') {
              activeSlot.loopTimer += stepDt;
              if (curT >= loopEnd || activeSlot.loopTimer >= loopFadeSec) {
                seekSafe(activeSlot.el, loopStart);
                activeSlot.loopPhase = 'fadeIn';
                activeSlot.loopTimer = 0;
                activeSlot.loopFade = loopFadeSec > 0 ? 0 : 1;
              } else {
                const pTime = clamp((loopEnd - curT) / loopFadeSec, 0, 1);
                const pTimer = clamp(1 - activeSlot.loopTimer / loopFadeSec, 0, 1);
                activeSlot.loopFade = Math.min(pTime, pTimer);
              }
            } else if (activeSlot.loopPhase === 'fadeIn') {
              activeSlot.loopTimer += stepDt;
              if (loopFadeSec <= 0 || activeSlot.loopTimer >= loopFadeSec) {
                activeSlot.loopPhase = 'normal';
                activeSlot.loopFade = 1;
                activeSlot.loopTimer = 0;
              } else {
                activeSlot.loopFade = clamp(activeSlot.loopTimer / loopFadeSec, 0, 1);
              }
            }
          }
        } else if ((loopEnd > 0 && curT >= loopEnd) || activeSlot.el.ended) {
          pauseSafe(activeSlot.el);
          setVolumeSafe(activeSlot.el, 0);
          activeSlot.fade = 0;
          activeSlot.stoppedAtEnd = true;
        }
      }

      if (!activeSlot.stoppedAtEnd) {
        setVolumeSafe(activeSlot.el, computeSlotVolume(activeSlot));
      }
    }
  }

  function handleVisibilityChange() {
    const hidden = Boolean(
      typeof document !== 'undefined' &&
        document &&
        (document.hidden || document.visibilityState === 'hidden')
    );
    if (hidden === tabHidden) return;
    tabHidden = hidden;
    if (tabHidden) {
      if (activeSlot && activeSlot.el && !activeSlot.stoppedAtEnd) {
        pausedByVisibility = !activeSlot.el.paused;
        pauseSafe(activeSlot.el);
        setVolumeSafe(activeSlot.el, 0);
      } else {
        pausedByVisibility = false;
      }
      for (let i = 0; i < fadingOutSlots.length; i++) {
        pauseSafe(fadingOutSlots[i].el);
        setVolumeSafe(fadingOutSlots[i].el, 0);
      }
      fadingOutSlots.length = 0;
    } else {
      if (bgmUnlocked && bgmEnabled && desiredTrackId) {
        if (activeSlot && activeSlot.trackId === desiredTrackId) {
          if (!activeSlot.stoppedAtEnd && pausedByVisibility) {
            setVolumeSafe(activeSlot.el, computeSlotVolume(activeSlot));
            safePlay(activeSlot.el);
          }
        } else {
          beginTrack(desiredTrackId, false);
        }
      }
      pausedByVisibility = false;
    }
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  const hitTimestamps = [];
  const castleHitTimestamps = [];
  let lastReelTickTime = -1;
  let lastCoinTime = -1;
  let lastDeathTime = -1;

  function getAudioContextCtor() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function syncMasterGain() {
    if (!audioCtx || !masterGain) return;
    try {
      const target = muted ? 0 : masterVolume;
      masterGain.gain.setTargetAtTime(target, audioCtx.currentTime, 0.01);
    } catch (_) {
      try {
        masterGain.gain.value = muted ? 0 : masterVolume;
      } catch (__) {
        // Ignore
      }
    }
  }

  function ensureContext() {
    if (audioCtx) return audioCtx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = muted ? 0 : masterVolume;

      if (typeof audioCtx.createDynamicsCompressor === 'function') {
        const comp = audioCtx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.14;
        masterGain.connect(comp);
        comp.connect(audioCtx.destination);
      } else {
        masterGain.connect(audioCtx.destination);
      }

      const sr = audioCtx.sampleRate || 44100;
      const len = Math.floor(sr * 1.2);
      noiseBuffer = audioCtx.createBuffer(1, len, sr);
      const data = noiseBuffer.getChannelData(0);
      let seed = 0x12345678;
      for (let i = 0; i < len; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }
    } catch (_) {
      audioCtx = null;
      masterGain = null;
      noiseBuffer = null;
    }
    return audioCtx;
  }

  function unlock() {
    bgmUnlocked = true;
    resumeOrStartDesiredBgm();
    const ctx = ensureContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {});
        }
      }
    } catch (_) {
      // Ignore autoplay errors
    }
  }

  function ready() {
    if (muted || masterVolume <= 0.001) return null;
    if (!audioCtx) return null;
    if (audioCtx.state === 'suspended') {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (_) {
        return null;
      }
    }
    return audioCtx;
  }

  function allowRate(bucket, maxPerSec, nowSec) {
    while (bucket.length > 0 && nowSec - bucket[0] >= 1.0) {
      bucket.shift();
    }
    if (bucket.length >= maxPerSec) return false;
    bucket.push(nowSec);
    return true;
  }

  function scheduleTone(ctx, opts) {
    try {
      const start = Math.max(ctx.currentTime, opts.start !== undefined ? opts.start : ctx.currentTime);
      const dur = Math.max(0.015, opts.dur || 0.12);
      const attack = Math.min(dur * 0.4, opts.attack !== undefined ? opts.attack : 0.005);
      const peak = Math.max(0.0005, opts.gain || 0.2);

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = opts.type || 'triangle';
      osc.frequency.setValueAtTime(Math.max(20, opts.freq || 440), start);
      if (opts.endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), start + dur);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      if (opts.filterFreq && typeof ctx.createBiquadFilter === 'function') {
        const flt = ctx.createBiquadFilter();
        flt.type = opts.filterType || 'lowpass';
        flt.frequency.setValueAtTime(opts.filterFreq, start);
        osc.connect(flt);
        flt.connect(gain);
      } else {
        osc.connect(gain);
      }
      gain.connect(masterGain);

      osc.start(start);
      osc.stop(start + dur + 0.02);
    } catch (_) {
      // Ignore synthesis errors
    }
  }

  // Soft Eastern plucked chime (fundamental triangle + delicate octave sine shimmer)
  function schedulePluck(ctx, freq, start, dur, gainVal) {
    const g = gainVal || 0.18;
    scheduleTone(ctx, {
      type: 'triangle',
      freq: freq,
      start: start,
      dur: dur,
      attack: 0.004,
      gain: g,
      filterFreq: Math.min(4800, freq * 4.5),
    });
    scheduleTone(ctx, {
      type: 'sine',
      freq: freq * 2,
      start: start,
      dur: dur * 0.65,
      attack: 0.003,
      gain: g * 0.25,
    });
  }

  function scheduleNoise(ctx, opts) {
    if (!noiseBuffer) return;
    try {
      const start = Math.max(ctx.currentTime, opts.start !== undefined ? opts.start : ctx.currentTime);
      const dur = Math.max(0.015, opts.dur || 0.08);
      const attack = Math.min(dur * 0.4, opts.attack !== undefined ? opts.attack : 0.003);
      const peak = Math.max(0.0005, opts.gain || 0.18);

      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      if (typeof ctx.createBiquadFilter === 'function' && opts.filterFreq) {
        const flt = ctx.createBiquadFilter();
        flt.type = opts.filterType || 'bandpass';
        flt.frequency.setValueAtTime(opts.filterFreq, start);
        if (opts.endFilterFreq) {
          flt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFilterFreq), start + dur);
        }
        if (opts.q) flt.Q.value = opts.q;
        src.connect(flt);
        flt.connect(gain);
      } else {
        src.connect(gain);
      }
      gain.connect(masterGain);

      const maxOffset = Math.max(0, noiseBuffer.duration - dur - 0.02);
      const offset = maxOffset > 0 ? (start * 3.17) % maxOffset : 0;
      src.start(start, offset, dur + 0.02);
    } catch (_) {
      // Ignore synthesis errors
    }
  }

  function scheduleDrum(ctx, start, baseFreq, endFreq, dur, gainVal) {
    scheduleTone(ctx, {
      type: 'sine',
      freq: baseFreq,
      endFreq: endFreq,
      start: start,
      dur: dur,
      attack: 0.004,
      gain: gainVal,
    });
    scheduleNoise(ctx, {
      start: start,
      dur: Math.min(0.07, dur * 0.45),
      gain: gainVal * 0.35,
      filterType: 'lowpass',
      filterFreq: 420,
    });
  }

  const api = {
    unlock: unlock,

    isMuted: function () {
      return muted;
    },

    setMuted: function (nextMuted) {
      muted = Boolean(nextMuted);
      safeStorageSet(MUTE_KEY, muted ? '1' : '0');
      syncMasterGain();
      syncBgmVolumes();
      if (!muted) {
        resumeOrStartDesiredBgm();
      }
    },

    toggleMute: function () {
      api.setMuted(!muted);
      return muted;
    },

    isBgmEnabled: function () {
      return bgmEnabled;
    },

    setBgmEnabled: function (nextEnabled) {
      bgmEnabled = Boolean(nextEnabled);
      safeStorageSet(BGM_MUTED_KEY, bgmEnabled ? '0' : '1');
      if (!bgmEnabled) {
        if (activeSlot && activeSlot.el) {
          setVolumeSafe(activeSlot.el, 0);
          pauseSafe(activeSlot.el);
        }
        for (let i = 0; i < fadingOutSlots.length; i++) {
          setVolumeSafe(fadingOutSlots[i].el, 0);
          pauseSafe(fadingOutSlots[i].el);
        }
        fadingOutSlots.length = 0;
      } else if (bgmUnlocked && !tabHidden && desiredTrackId) {
        if (activeSlot && activeSlot.trackId === desiredTrackId) {
          if (!activeSlot.stoppedAtEnd) {
            setVolumeSafe(activeSlot.el, computeSlotVolume(activeSlot));
            safePlay(activeSlot.el);
          }
        } else {
          beginTrack(desiredTrackId, false);
        }
      }
    },

    toggleBgm: function () {
      api.setBgmEnabled(!bgmEnabled);
      return bgmEnabled;
    },

    playBgm: playBgm,
    stopBgm: stopBgm,
    setBgmDuck: setBgmDuck,
    updateBgm: updateBgm,

    getCurrentBgmTrack: function () {
      return desiredTrackId;
    },

    getVolume: function () {
      return masterVolume;
    },

    setVolume: function (vol) {
      if (!Number.isFinite(vol)) return;
      masterVolume = clamp(vol, 0, 1);
      safeStorageSet(VOL_KEY, masterVolume.toFixed(2));
      syncMasterGain();
    },

    // 레버 당김 (철컥)
    playLeverPull: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleNoise(ctx, { start: t, dur: 0.03, gain: 0.22, filterType: 'bandpass', filterFreq: 1400, q: 2.2 });
      scheduleTone(ctx, { type: 'triangle', freq: 240, endFreq: 150, start: t, dur: 0.045, gain: 0.22 });
      scheduleNoise(ctx, { start: t + 0.055, dur: 0.035, gain: 0.26, filterType: 'bandpass', filterFreq: 2100, q: 2.5 });
      scheduleTone(ctx, { type: 'triangle', freq: 420, endFreq: 290, start: t + 0.055, dur: 0.055, gain: 0.2 });
    },

    // 릴 회전 중 짧은 틱
    playReelTick: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (t - lastReelTickTime < 0.048) return;
      lastReelTickTime = t;
      scheduleTone(ctx, { type: 'triangle', freq: 920, endFreq: 520, start: t, dur: 0.022, gain: 0.07 });
      scheduleNoise(ctx, { start: t, dur: 0.016, gain: 0.05, filterType: 'highpass', filterFreq: 2400 });
    },

    // 열 멈춤 ('탁')
    playReelStop: function (col) {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const pitches = [NOTE.C4, NOTE.D4, NOTE.G4];
      const base = pitches[clamp(col || 0, 0, 2)];
      scheduleTone(ctx, { type: 'triangle', freq: base, endFreq: base * 0.68, start: t, dur: 0.065, gain: 0.24 });
      scheduleNoise(ctx, { start: t, dur: 0.032, gain: 0.2, filterType: 'bandpass', filterFreq: 950 + (col || 0) * 220, q: 1.5 });
    },

    // 고정 토글 (부드러운 핀 클릭)
    playHold: function (held) {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      schedulePluck(ctx, held ? NOTE.G5 : NOTE.D5, t, 0.07, 0.12);
    },

    // 리치: 긴장 올리는 상승음 반복
    playReachPulse: function (step) {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const scale = [NOTE.C5, NOTE.D5, NOTE.E5, NOTE.G5, NOTE.A5, NOTE.C6];
      const freq = scale[Math.min(scale.length - 1, Math.max(0, step || 0))];
      scheduleTone(ctx, { type: 'triangle', freq: freq, endFreq: freq * 1.03, start: t, dur: 0.14, gain: 0.2 });
      scheduleTone(ctx, { type: 'sine', freq: freq * 1.5, start: t + 0.01, dur: 0.1, gain: 0.09 });
    },

    // 일반 당첨: 밝은 3음 징글
    playWinNormal: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = [NOTE.C5, NOTE.E5, NOTE.G5];
      for (let i = 0; i < notes.length; i++) {
        schedulePluck(ctx, notes[i], t + i * 0.075, i === 2 ? 0.28 : 0.16, 0.2);
      }
    },

    // 대박(2줄 이상): 더 긴 5음계 아르페지오
    playWinBig: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = [NOTE.C5, NOTE.D5, NOTE.E5, NOTE.G5, NOTE.A5, NOTE.C6];
      for (let i = 0; i < notes.length; i++) {
        schedulePluck(ctx, notes[i], t + i * 0.06, i === notes.length - 1 ? 0.42 : 0.18, 0.21);
      }
      schedulePluck(ctx, NOTE.E6, t + notes.length * 0.06, 0.36, 0.14);
    },

    // 잭팟: 웅장한 5음계 팡파르
    playWinJackpot: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleDrum(ctx, t, 130, 52, 0.28, 0.3);
      const melody = [
        [NOTE.C5, 0.0, 0.16],
        [NOTE.E5, 0.08, 0.16],
        [NOTE.G5, 0.16, 0.18],
        [NOTE.A5, 0.25, 0.18],
        [NOTE.C6, 0.34, 0.52],
        [NOTE.E6, 0.42, 0.5],
        [NOTE.G6, 0.5, 0.55],
      ];
      for (let i = 0; i < melody.length; i++) {
        schedulePluck(ctx, melody[i][0], t + melody[i][1], melody[i][2], 0.22);
      }
      scheduleTone(ctx, { type: 'sawtooth', freq: NOTE.C4, start: t + 0.34, dur: 0.55, gain: 0.1, filterFreq: 1400 });
      scheduleTone(ctx, { type: 'sawtooth', freq: NOTE.G4, start: t + 0.34, dur: 0.55, gain: 0.1, filterFreq: 1600 });
    },

    // 꽝: 낮은 '뿌'
    playMiss: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleTone(ctx, {
        type: 'sawtooth',
        freq: 175,
        endFreq: 118,
        start: t,
        dur: 0.2,
        attack: 0.01,
        gain: 0.14,
        filterFreq: 520,
      });
    },

    // 두 배 두근거림: 심장 박동 2번
    playDoubleHeartbeat: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const beats = [0.0, 0.14, 0.36, 0.5];
      for (let i = 0; i < beats.length; i++) {
        const strong = i % 2 === 0;
        scheduleTone(ctx, {
          type: 'sine',
          freq: strong ? 105 : 88,
          endFreq: 46,
          start: t + beats[i],
          dur: strong ? 0.11 : 0.09,
          attack: 0.006,
          gain: strong ? 0.3 : 0.2,
        });
      }
    },

    // 두 배 성공: 상승 글리산도 + 반짝
    playDoubleSuccess: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleTone(ctx, {
        type: 'triangle',
        freq: NOTE.C5,
        endFreq: NOTE.C6,
        start: t,
        dur: 0.22,
        attack: 0.006,
        gain: 0.2,
      });
      schedulePluck(ctx, NOTE.C6, t + 0.18, 0.32, 0.2);
      schedulePluck(ctx, NOTE.E6, t + 0.24, 0.3, 0.17);
      schedulePluck(ctx, NOTE.G6, t + 0.3, 0.34, 0.15);
    },

    // 두 배 실패: 하강음
    playDoubleFail: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = [NOTE.G4, NOTE.E4, NOTE.D4, NOTE.C4];
      for (let i = 0; i < notes.length; i++) {
        scheduleTone(ctx, {
          type: 'triangle',
          freq: notes[i],
          endFreq: notes[i] * 0.94,
          start: t + i * 0.09,
          dur: 0.16,
          gain: 0.18,
          filterFreq: 1200,
        });
      }
    },

    // 피버 찬스: 경고성 2음 반복
    playFeverChanceAlert: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleTone(ctx, { type: 'triangle', freq: NOTE.G5, start: t, dur: 0.11, gain: 0.22, filterFreq: 3200 });
      scheduleTone(ctx, { type: 'triangle', freq: NOTE.C6, start: t + 0.13, dur: 0.14, gain: 0.24, filterFreq: 3600 });
      scheduleTone(ctx, { type: 'sine', freq: NOTE.G4, start: t, dur: 0.26, gain: 0.12 });
    },

    // 피버 성공: 큰 팡파르
    playFeverSuccess: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleDrum(ctx, t, 125, 50, 0.3, 0.3);
      scheduleDrum(ctx, t + 0.22, 135, 54, 0.28, 0.26);
      const seq = [
        [NOTE.G4, 0.0, 0.16],
        [NOTE.C5, 0.08, 0.16],
        [NOTE.D5, 0.16, 0.16],
        [NOTE.E5, 0.24, 0.18],
        [NOTE.G5, 0.32, 0.22],
        [NOTE.A5, 0.4, 0.24],
        [NOTE.C6, 0.48, 0.56],
      ];
      for (let i = 0; i < seq.length; i++) {
        schedulePluck(ctx, seq[i][0], t + seq[i][1], seq[i][2], 0.22);
      }
      scheduleTone(ctx, { type: 'sine', freq: NOTE.E6, start: t + 0.52, dur: 0.5, gain: 0.13 });
    },

    // 룰렛 틱
    playRouletteTick: function (step) {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = [NOTE.C5, NOTE.D5, NOTE.E5, NOTE.G5];
      const f = notes[Math.abs(step || 0) % notes.length];
      scheduleTone(ctx, { type: 'triangle', freq: f, endFreq: f * 0.85, start: t, dur: 0.045, gain: 0.18 });
      scheduleNoise(ctx, { start: t, dur: 0.02, gain: 0.08, filterType: 'bandpass', filterFreq: 2000, q: 3 });
    },

    // 룰렛 결과: 징 (전통 타악 공명)
    playRouletteResult: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const partials = [
        [165, 0.26, 1.05],
        [248, 0.16, 0.9],
        [372, 0.12, 0.72],
        [523, 0.1, 0.55],
        [784, 0.07, 0.42],
      ];
      for (let i = 0; i < partials.length; i++) {
        scheduleTone(ctx, {
          type: i === 0 ? 'triangle' : 'sine',
          freq: partials[i][0],
          endFreq: partials[i][0] * 0.985,
          start: t,
          dur: partials[i][2],
          attack: 0.008,
          gain: partials[i][1],
        });
      }
      scheduleNoise(ctx, { start: t, dur: 0.16, gain: 0.18, filterType: 'bandpass', filterFreq: 1100, q: 1.2 });
    },

    // 무료 회전: 가벼운 반짝
    playFreeSpin: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      schedulePluck(ctx, NOTE.G5, t, 0.14, 0.14);
      schedulePluck(ctx, NOTE.C6, t + 0.05, 0.16, 0.14);
      schedulePluck(ctx, NOTE.E6, t + 0.1, 0.2, 0.12);
    },

    // 소환: 뾰롱
    playSummon: function (tier) {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      schedulePluck(ctx, NOTE.E5, t, 0.12, 0.16);
      schedulePluck(ctx, NOTE.A5, t + 0.055, 0.18, 0.18);
      if (tier === 'elite' || tier === 'legend') {
        schedulePluck(ctx, NOTE.C6, t + 0.11, 0.28, 0.18);
      }
      if (tier === 'legend') {
        schedulePluck(ctx, NOTE.E6, t + 0.16, 0.36, 0.18);
        scheduleDrum(ctx, t, 140, 58, 0.22, 0.22);
      }
    },

    // 타격: 짧은 노이즈 탁 (초당 최대 8회 제한, 낮은 음량)
    playHit: function (heavy) {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (!allowRate(hitTimestamps, MAX_HITS_PER_SEC, t)) return;
      if (heavy) {
        scheduleNoise(ctx, { start: t, dur: 0.065, gain: 0.16, filterType: 'lowpass', filterFreq: 950 });
        scheduleTone(ctx, { type: 'triangle', freq: 155, endFreq: 72, start: t, dur: 0.08, gain: 0.15 });
      } else {
        scheduleNoise(ctx, { start: t, dur: 0.036, gain: 0.11, filterType: 'bandpass', filterFreq: 1650, q: 1.4 });
        scheduleTone(ctx, { type: 'triangle', freq: 290, endFreq: 140, start: t, dur: 0.035, gain: 0.08 });
      }
    },

    // 사망: 짧은 퍽
    playDeath: function (isBoss) {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (!isBoss && t - lastDeathTime < 0.06) return;
      lastDeathTime = t;
      if (isBoss) {
        scheduleDrum(ctx, t, 135, 38, 0.42, 0.32);
        scheduleNoise(ctx, { start: t, dur: 0.32, gain: 0.26, filterType: 'lowpass', filterFreq: 1100, endFilterFreq: 180 });
        schedulePluck(ctx, NOTE.C5, t + 0.08, 0.22, 0.18);
        schedulePluck(ctx, NOTE.G5, t + 0.16, 0.3, 0.18);
      } else {
        scheduleTone(ctx, { type: 'sine', freq: 280, endFreq: 92, start: t, dur: 0.085, gain: 0.11 });
        scheduleNoise(ctx, { start: t, dur: 0.06, gain: 0.09, filterType: 'lowpass', filterFreq: 720 });
      }
    },

    // 화염부: 폭발 노이즈
    playFire: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleDrum(ctx, t, 145, 38, 0.36, 0.28);
      scheduleNoise(ctx, {
        start: t,
        dur: 0.38,
        attack: 0.008,
        gain: 0.32,
        filterType: 'lowpass',
        filterFreq: 1800,
        endFilterFreq: 200,
      });
      scheduleNoise(ctx, {
        start: t + 0.07,
        dur: 0.24,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 900,
        q: 0.9,
      });
    },

    // 뇌전부: 지직 + 쾅
    playLightning: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleNoise(ctx, { start: t, dur: 0.14, gain: 0.24, filterType: 'highpass', filterFreq: 2600 });
      scheduleTone(ctx, { type: 'sawtooth', freq: 1480, endFreq: 340, start: t, dur: 0.1, gain: 0.12, filterFreq: 3400 });
      scheduleDrum(ctx, t + 0.07, 130, 34, 0.42, 0.32);
      scheduleNoise(ctx, {
        start: t + 0.07,
        dur: 0.44,
        attack: 0.01,
        gain: 0.32,
        filterType: 'lowpass',
        filterFreq: 1500,
        endFilterFreq: 160,
      });
    },

    // 성 피격: 둔탁한 쿵
    playCastleHit: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (!allowRate(castleHitTimestamps, MAX_CASTLE_HITS_PER_SEC, t)) return;
      scheduleDrum(ctx, t, 118, 42, 0.2, 0.26);
    },

    // 엽전: 짤랑
    playCoin: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      if (t - lastCoinTime < 0.06) return;
      lastCoinTime = t;
      schedulePluck(ctx, NOTE.A5, t, 0.14, 0.15);
      schedulePluck(ctx, NOTE.E6, t + 0.055, 0.2, 0.16);
    },

    // 강화: 상승 2음
    playUpgrade: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      schedulePluck(ctx, NOTE.D5, t, 0.18, 0.2);
      schedulePluck(ctx, NOTE.A5, t + 0.085, 0.28, 0.22);
    },

    // 웨이브 시작: 북 2번
    playWaveStart: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleDrum(ctx, t, 128, 56, 0.24, 0.28);
      scheduleDrum(ctx, t + 0.24, 142, 60, 0.3, 0.32);
    },

    // 우두머리 등장: 낮은 뿔피리·북 경고음 3회
    playBossWarning: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const beats = [0.0, 0.36, 0.72];
      for (let i = 0; i < beats.length; i++) {
        const at = t + beats[i];
        scheduleDrum(ctx, at, 96, 38, 0.28, 0.28);
        scheduleTone(ctx, {
          type: 'sawtooth',
          freq: i === 2 ? NOTE.E3 : NOTE.D3,
          endFreq: NOTE.C3,
          start: at,
          dur: 0.26,
          attack: 0.015,
          gain: 0.15,
          filterFreq: 420,
        });
      }
    },

    // 승리 징글 (5음계 개선)
    playVictory: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      scheduleDrum(ctx, t, 128, 54, 0.25, 0.26);
      const notes = [
        [NOTE.C5, 0.0, 0.16],
        [NOTE.D5, 0.1, 0.16],
        [NOTE.E5, 0.2, 0.18],
        [NOTE.G5, 0.32, 0.22],
        [NOTE.A5, 0.44, 0.22],
        [NOTE.C6, 0.56, 0.65],
      ];
      for (let i = 0; i < notes.length; i++) {
        schedulePluck(ctx, notes[i][0], t + notes[i][1], notes[i][2], 0.22);
      }
      schedulePluck(ctx, NOTE.E5, t + 0.56, 0.6, 0.14);
      schedulePluck(ctx, NOTE.G5, t + 0.56, 0.6, 0.14);
    },

    // 패배 징글 (5음계 하강)
    playDefeat: function () {
      const ctx = ready();
      if (!ctx) return;
      const t = ctx.currentTime;
      const notes = [
        [NOTE.A4, 0.0, 0.24],
        [NOTE.G4, 0.18, 0.24],
        [NOTE.E4, 0.36, 0.26],
        [NOTE.D4, 0.54, 0.28],
        [NOTE.C4, 0.72, 0.58],
      ];
      for (let i = 0; i < notes.length; i++) {
        scheduleTone(ctx, {
          type: 'triangle',
          freq: notes[i][0],
          endFreq: notes[i][0] * 0.97,
          start: t + notes[i][1],
          dur: notes[i][2],
          attack: 0.01,
          gain: 0.18,
          filterFreq: 1300,
        });
      }
    },
  };

  window.SummonSlotAudio = api;
})();
