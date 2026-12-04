(function () {
  const KEYS = {
    muted: 'stc_muted',
    bgmVol: 'stc_bgm_vol',
    sfxVol: 'stc_sfx_vol',
    bgmMuted: 'stc_bgm_muted',
    sfxMuted: 'stc_sfx_muted'
  };

  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let sfxGain = null;
  let streamDest = null;

  let muted = false;
  let bgmMuted = false;
  let sfxMuted = false;
  let bgmVol = 50;
  let sfxVol = 75;

  try {
    muted = localStorage.getItem(KEYS.muted) === '1';
    bgmMuted = localStorage.getItem(KEYS.bgmMuted) === '1';
    sfxMuted = localStorage.getItem(KEYS.sfxMuted) === '1';
    const bv = Number(localStorage.getItem(KEYS.bgmVol));
    if (!Number.isNaN(bv) && localStorage.getItem(KEYS.bgmVol) !== null) bgmVol = Math.max(0, Math.min(100, bv));
    const sv = Number(localStorage.getItem(KEYS.sfxVol));
    if (!Number.isNaN(sv) && localStorage.getItem(KEYS.sfxVol) !== null) sfxVol = Math.max(0, Math.min(100, sv));
  } catch {}

  let currentBgm = 'none'; // 'none' | 'lobby' | 'game'
  let bgmTimer = null;
  let stepIdx = 0;

  function applyGains() {
    if (!ctx) return;
    if (masterGain) masterGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02);
    if (bgmGain) bgmGain.gain.setTargetAtTime(bgmMuted ? 0 : (bgmVol / 100) * 0.48, ctx.currentTime, 0.02);
    if (sfxGain) sfxGain.gain.setTargetAtTime(sfxMuted ? 0 : (sfxVol / 100) * 0.75, ctx.currentTime, 0.02);
  }

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.connect(ctx.destination);
      if (typeof ctx.createMediaStreamDestination === 'function') {
        streamDest = ctx.createMediaStreamDestination();
        masterGain.connect(streamDest);
      }

      bgmGain = ctx.createGain();
      bgmGain.connect(masterGain);

      sfxGain = ctx.createGain();
      sfxGain.connect(masterGain);
      applyGains();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone({ freq = 440, endFreq = null, type = 'triangle', dur = 0.12, vol = 0.2, delay = 0, target = 'sfx', filterFreq = null }) {
    if (muted) return;
    if (target === 'bgm' && (bgmMuted || bgmVol <= 0)) return;
    if (target === 'sfx' && (sfxMuted || sfxVol <= 0)) return;
    const c = ensureContext();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.015, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    if (filterFreq) {
      const flt = c.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(filterFreq, t0);
      osc.connect(flt);
      flt.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(target === 'bgm' ? bgmGain : sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noiseBurst({ dur = 0.08, vol = 0.15, delay = 0, filterFreq = 1200, filterType = 'bandpass' }) {
    if (muted || sfxMuted || sfxVol <= 0) return;
    const c = ensureContext();
    if (!c) return;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;

    const flt = c.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.value = filterFreq;

    const g = c.createGain();
    const t0 = c.currentTime + delay;
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(sfxGain);
    src.start(t0);
  }

  const N = {
    C3: 130.81, D3: 146.83, Eb3: 155.56, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, Bb3: 233.08, B3: 246.94,
    C4: 261.63, D4: 293.66, Eb4: 311.13, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.00, A4: 440.00, Bb4: 466.16, B4: 493.88,
    C5: 523.25, Cs5: 554.37, D5: 587.33, Eb5: 622.25, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, C6: 1046.50
  };

  const LOBBY_BASS = [N.C3, 0, N.G3, 0, N.A3, 0, N.E3, 0, N.F3, 0, N.C3, 0, N.G3, 0, N.G3, 0];
  const LOBBY_MEL  = [N.E4, N.G4, N.C5, 0, N.B4, N.A4, N.E4, 0, N.F4, N.A4, N.C5, N.A4, N.G4, 0, N.D4, N.G4];
  const GAME_BASS  = [N.D3, 0, N.D3, N.A3, N.Bb3, 0, N.F3, 0, N.G3, 0, N.D3, 0, N.A3, N.G3, N.E3, N.A3];
  const GAME_MEL   = [N.D5, 0, N.F5, N.E5, N.D5, 0, N.Bb4, 0, N.G4, N.Bb4, N.D5, 0, N.Cs5, N.A4, N.E4, 0];
  const CHASE_BASS = [N.D3, N.D3, N.A3, N.D3, N.Eb3, N.Eb3, N.Bb3, N.Eb3, N.C3, N.C3, N.G3, N.C3, N.A3, N.Bb3, N.A3, N.G3];
  const CHASE_MEL  = [N.D5, 0, N.Eb5, N.D5, N.F5, 0, N.Eb5, N.D5, N.G5, 0, N.F5, N.Eb5, N.Cs5, N.D5, N.A4, 0];

  function tickBgm() {
    if (muted || bgmMuted || bgmVol <= 0 || currentBgm === 'none' || !ctx || ctx.state !== 'running') return;
    if (currentBgm === 'lobby') {
      const i = stepIdx % LOBBY_BASS.length;
      if (LOBBY_BASS[i]) tone({ freq: LOBBY_BASS[i], type: 'triangle', dur: 0.24, vol: 0.16, target: 'bgm', filterFreq: 700 });
      if (LOBBY_MEL[i]) tone({ freq: LOBBY_MEL[i], type: 'sine', dur: 0.22, vol: 0.13, target: 'bgm', filterFreq: 1800 });
    } else if (currentBgm === 'game') {
      const i = stepIdx % GAME_BASS.length;
      if (GAME_BASS[i]) tone({ freq: GAME_BASS[i], type: 'triangle', dur: 0.18, vol: 0.18, target: 'bgm', filterFreq: 650 });
      if (GAME_MEL[i]) tone({ freq: GAME_MEL[i], type: 'triangle', dur: 0.14, vol: 0.12, target: 'bgm', filterFreq: 1600 });
      if (i % 2 === 1) {
        tone({ freq: 1400, endFreq: 900, type: 'sine', dur: 0.03, vol: 0.03, target: 'bgm' });
      }
    } else if (currentBgm === 'game_chase') {
      const i = stepIdx % CHASE_BASS.length;
      if (CHASE_BASS[i]) tone({ freq: CHASE_BASS[i], type: 'sawtooth', dur: 0.13, vol: 0.15, target: 'bgm', filterFreq: 520 });
      if (CHASE_MEL[i]) tone({ freq: CHASE_MEL[i], type: 'square', dur: 0.11, vol: 0.09, target: 'bgm', filterFreq: 1500 });
      if (i % 2 === 0) {
        tone({ freq: 160, endFreq: 75, type: 'sine', dur: 0.07, vol: 0.12, target: 'bgm' });
      } else {
        tone({ freq: 1900, endFreq: 1100, type: 'sine', dur: 0.025, vol: 0.04, target: 'bgm' });
      }
    }
    stepIdx++;
  }

  function startBgmLoop() {
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
    if (currentBgm === 'none') return;
    const intervalMs = currentBgm === 'game_chase' ? 165 : currentBgm === 'game' ? 225 : 265;
    bgmTimer = setInterval(tickBgm, intervalMs);
  }

  function setBgm(mode) {
    if (!['none', 'lobby', 'game', 'game_chase'].includes(mode)) return;
    if (currentBgm === mode) return;
    currentBgm = mode;
    stepIdx = 0;
    startBgmLoop();
  }

  function play(type) {
    if (muted || sfxMuted || sfxVol <= 0) return;
    switch (type) {
      case 'click':
        tone({ freq: 620, endFreq: 310, type: 'sine', dur: 0.04, vol: 0.14 });
        break;
      case 'mouse_move':
        tone({ freq: 520, endFreq: 740, type: 'sine', dur: 0.055, vol: 0.18 });
        tone({ freq: 620, endFreq: 480, type: 'triangle', dur: 0.06, vol: 0.14, delay: 0.055 });
        break;
      case 'place_cheese':
        tone({ freq: 340, endFreq: 510, type: 'triangle', dur: 0.08, vol: 0.22 });
        tone({ freq: 660, endFreq: 780, type: 'sine', dur: 0.1, vol: 0.18, delay: 0.06 });
        break;
      case 'skill':
        noiseBurst({ dur: 0.14, vol: 0.16, filterFreq: 1600 });
        tone({ freq: 440, endFreq: 880, type: 'triangle', dur: 0.15, vol: 0.2 });
        tone({ freq: 987.77, type: 'sine', dur: 0.12, vol: 0.16, delay: 0.08 });
        break;
      case 'augment':
        tone({ freq: N.C4, type: 'sawtooth', dur: 0.18, vol: 0.12, filterFreq: 1400 });
        tone({ freq: N.G4, type: 'triangle', dur: 0.22, vol: 0.18, delay: 0.06 });
        tone({ freq: N.C5, type: 'sine', dur: 0.28, vol: 0.22, delay: 0.12 });
        break;
      case 'cheese':
        tone({ freq: N.E5, type: 'sine', dur: 0.09, vol: 0.22 });
        tone({ freq: N.G5, type: 'sine', dur: 0.09, vol: 0.22, delay: 0.07 });
        tone({ freq: N.C6, type: 'triangle', dur: 0.2, vol: 0.24, delay: 0.14 });
        break;
      case 'cheese_stolen':
        // Two-cycle theft alarm siren (rise & fall)
        tone({ freq: 540, endFreq: 1020, type: 'sawtooth', dur: 0.22, vol: 0.16, delay: 0.00, filterFreq: 1800 });
        tone({ freq: 1020, endFreq: 520, type: 'sawtooth', dur: 0.22, vol: 0.15, delay: 0.21, filterFreq: 1600 });
        tone({ freq: 540, endFreq: 1060, type: 'sawtooth', dur: 0.22, vol: 0.16, delay: 0.44, filterFreq: 1900 });
        tone({ freq: 1060, endFreq: 500, type: 'sawtooth', dur: 0.26, vol: 0.14, delay: 0.65, filterFreq: 1500 });
        break;
      case 'escape':
        [N.C5, N.E5, N.G5, N.C6].forEach((f, idx) => {
          tone({ freq: f, type: 'triangle', dur: 0.16, vol: 0.22, delay: idx * 0.07 });
        });
        break;
      case 'capture':
        tone({ freq: 160, endFreq: 48, type: 'sine', dur: 0.24, vol: 0.35 });
        noiseBurst({ dur: 0.12, vol: 0.22, filterFreq: 900 });
        tone({ freq: N.G5, type: 'square', dur: 0.12, vol: 0.12, delay: 0.05, filterFreq: 1800 });
        tone({ freq: N.Eb5, type: 'square', dur: 0.22, vol: 0.14, delay: 0.17, filterFreq: 1600 });
        break;
      case 'found':
        tone({ freq: N.A5, type: 'sine', dur: 0.1, vol: 0.2 });
        tone({ freq: N.Cs5 * 2, type: 'sine', dur: 0.18, vol: 0.22, delay: 0.07 });
        break;
      case 'miss':
        tone({ freq: 240, endFreq: 130, type: 'triangle', dur: 0.14, vol: 0.15 });
        break;
      case 'round_end':
        [N.G4, N.B4, N.D5, N.G5].forEach((f, idx) => {
          tone({ freq: f, type: 'triangle', dur: 0.2, vol: 0.2, delay: idx * 0.09 });
        });
        break;
      case 'victory':
        [N.C5, N.E5, N.G5, N.E5, N.C6].forEach((f, idx) => {
          tone({ freq: f, type: 'triangle', dur: idx === 4 ? 0.42 : 0.14, vol: 0.24, delay: idx * 0.09 });
        });
        break;
      case 'defeat':
        [N.E4, N.Eb4, N.D4, N.C4].forEach((f, idx) => {
          tone({ freq: f, type: 'triangle', dur: idx === 3 ? 0.4 : 0.16, vol: 0.2, delay: idx * 0.12 });
        });
        break;
    }
  }

  function syncUI() {
    const btn = document.getElementById('btnToggleAudio');
    const allSilent = muted || ((bgmMuted || bgmVol <= 0) && (sfxMuted || sfxVol <= 0));
    if (btn) {
      btn.textContent = allSilent ? '🔇 음소거' : '🔊 사운드';
      btn.className = allSilent
        ? 'px-2.5 py-1.5 rounded-lg text-xs font-bold bg-stone-900 hover:bg-stone-800 border border-stone-700 text-stone-400'
        : 'px-2.5 py-1.5 rounded-lg text-xs font-bold bg-stone-800 hover:bg-stone-700 border border-amber-500/40 text-amber-200';
    }
    const muteAllBtn = document.getElementById('btnAudioMuteAll');
    if (muteAllBtn) {
      muteAllBtn.textContent = muted ? '음소거 해제' : '전체 음소거';
      muteAllBtn.className = muted
        ? 'px-2 py-0.5 rounded-md bg-red-500/25 hover:bg-red-500/40 border border-red-400/60 text-[10px] font-bold text-red-200'
        : 'px-2 py-0.5 rounded-md bg-stone-800 hover:bg-stone-700 border border-stone-600 text-[10px] font-bold text-stone-200';
    }
    const chkBgm = document.getElementById('chkBgmEnabled');
    const rngBgm = document.getElementById('rngBgmVol');
    const lblBgm = document.getElementById('lblBgmVol');
    if (chkBgm) chkBgm.checked = !bgmMuted;
    if (rngBgm) rngBgm.value = String(bgmVol);
    if (lblBgm) lblBgm.textContent = bgmMuted ? '꺼짐' : `${bgmVol}%`;

    const chkSfx = document.getElementById('chkSfxEnabled');
    const rngSfx = document.getElementById('rngSfxVol');
    const lblSfx = document.getElementById('lblSfxVol');
    if (chkSfx) chkSfx.checked = !sfxMuted;
    if (rngSfx) rngSfx.value = String(sfxVol);
    if (lblSfx) lblSfx.textContent = sfxMuted ? '꺼짐' : `${sfxVol}%`;
  }

  function toggleMute() {
    muted = !muted;
    try { localStorage.setItem(KEYS.muted, muted ? '1' : '0'); } catch {}
    if (!muted) ensureContext();
    applyGains();
    syncUI();
    if (!muted) play('click');
  }

  ['pointerdown', 'keydown'].forEach(ev => {
    window.addEventListener(ev, () => {
      if (!muted) ensureContext();
    }, { passive: true });
  });

  window.addEventListener('DOMContentLoaded', () => {
    syncUI();
    const wrap = document.getElementById('audioMenuWrap');
    const menu = document.getElementById('audioMenu');
    const btn = document.getElementById('btnToggleAudio');

    btn?.addEventListener('click', e => {
      e.stopPropagation();
      if (!muted) ensureContext();
      menu?.classList.toggle('hidden');
      syncUI();
    });

    document.addEventListener('click', e => {
      if (menu && !menu.classList.contains('hidden') && wrap && !wrap.contains(e.target)) {
        menu.classList.add('hidden');
      }
    });

    document.getElementById('btnAudioMuteAll')?.addEventListener('click', toggleMute);

    document.getElementById('chkBgmEnabled')?.addEventListener('change', e => {
      bgmMuted = !e.target.checked;
      try { localStorage.setItem(KEYS.bgmMuted, bgmMuted ? '1' : '0'); } catch {}
      if (!bgmMuted) ensureContext();
      applyGains();
      syncUI();
    });

    document.getElementById('rngBgmVol')?.addEventListener('input', e => {
      bgmVol = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      if (bgmVol > 0 && bgmMuted) {
        bgmMuted = false;
        try { localStorage.setItem(KEYS.bgmMuted, '0'); } catch {}
      }
      try { localStorage.setItem(KEYS.bgmVol, String(bgmVol)); } catch {}
      ensureContext();
      applyGains();
      syncUI();
    });

    document.getElementById('chkSfxEnabled')?.addEventListener('change', e => {
      sfxMuted = !e.target.checked;
      try { localStorage.setItem(KEYS.sfxMuted, sfxMuted ? '1' : '0'); } catch {}
      if (!sfxMuted) ensureContext();
      applyGains();
      syncUI();
      if (!sfxMuted) play('click');
    });

    const rngSfx = document.getElementById('rngSfxVol');
    rngSfx?.addEventListener('input', e => {
      sfxVol = Math.max(0, Math.min(100, Number(e.target.value) || 0));
      if (sfxVol > 0 && sfxMuted) {
        sfxMuted = false;
        try { localStorage.setItem(KEYS.sfxMuted, '0'); } catch {}
      }
      try { localStorage.setItem(KEYS.sfxVol, String(sfxVol)); } catch {}
      ensureContext();
      applyGains();
      syncUI();
    });
    rngSfx?.addEventListener('change', () => play('cheese'));
  });

  function getAudioStream() {
    if (!muted) ensureContext();
    return streamDest ? streamDest.stream : null;
  }

  window.GameAudio = {
    play,
    setBgm,
    toggleMute,
    getAudioStream,
    isMuted: () => muted
  };
})();
