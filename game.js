(() => {
  'use strict';

  // Logical arena coordinates (scaled edge-to-edge with anchored ground line)
  const WORLD_W = 1280;
  const WORLD_H = 720;
  const GROUND_Y = 486;
  const GROUND_SCREEN_RATIO = 0.675;
  const ARENA_LEFT = 124;
  const ARENA_RIGHT = 1156;

  // Core match & combat tuning
  const MAX_HP = 100;
  const PUNCH_DAMAGE = 10;
  const ROUNDS_TO_WIN = 2;

  const WALK_SPEED = 148;
  const MIN_BODY_GAP = 64;
  const GRAVITY = 2150;
  const JUMP_VELOCITY = -790;
  const COYOTE_TIME = 0.08;
  const JUMP_BUFFER_TIME = 0.11;
  const PUNCH_BUFFER_TIME = 0.09;

  const PUNCH_WINDUP = 0.055;
  const PUNCH_ACTIVE = 0.12;
  const PUNCH_RECOVERY = 0.145;
  const PUNCH_TOTAL = PUNCH_WINDUP + PUNCH_ACTIVE + PUNCH_RECOVERY;
  const PUNCH_COOLDOWN = 0.52;
  const PUNCH_DASH_GROUND = 590;
  const PUNCH_DASH_AIR = 490;
  const PUNCH_REACH = 98;
  const PUNCH_HIT_HEIGHT = 100;
  const PUNCH_HIT_RADIUS = 24;

  const HURT_HALF_W = 26;
  const HURT_HEIGHT = 152;
  const HITSTUN_TIME = 0.21;
  const HIT_FLASH_TIME = 0.075;
  const KNOCKBACK_X = 395;
  const KNOCKBACK_Y = -195;

  const MUTE_STORAGE_KEY = 'stick-duel-muted';

  const STATES = {
    TITLE: 'TITLE_MENU',
    INTRO: 'ROUND_INTRO',
    PLAYING: 'PLAYING',
    ROUND_KO: 'ROUND_KO',
    MATCH_OVER: 'MATCH_OVER',
    PAUSED: 'PAUSED'
  };

  const TEAMS = [
    {
      id: 0,
      label: 'Player 1',
      tag: 'P1',
      primary: '#1D63ED',
      secondary: '#1241A8',
      highlight: '#60A5FA',
      ribbon: '#3B82F6',
      spawnX: 395,
      facing: 1
    },
    {
      id: 1,
      label: 'Player 2',
      tag: 'P2',
      primary: '#E52E38',
      secondary: '#9F1B24',
      highlight: '#FB7185',
      ribbon: '#F43F5E',
      spawnX: 885,
      facing: -1
    }
  ];

  // Cached DOM references
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  const hudEl = document.getElementById('hud');
  const touchControlsEl = document.getElementById('touch-controls');
  const titleScreenEl = document.getElementById('title-screen');
  const pauseScreenEl = document.getElementById('pause-screen');
  const gameoverScreenEl = document.getElementById('gameover-screen');
  const iosInstallModalEl = document.getElementById('ios-install-modal');
  const offlineBannerEl = document.getElementById('offline-banner');

  const bannerEl = document.getElementById('banner');
  const bannerTitleEl = document.getElementById('banner-title');
  const bannerSubEl = document.getElementById('banner-sub');
  const roundLabelEl = document.getElementById('round-label');

  const p1HpTextEl = document.getElementById('p1-hp-text');
  const p2HpTextEl = document.getElementById('p2-hp-text');
  const p1HpFillEl = document.getElementById('p1-hp-fill');
  const p2HpFillEl = document.getElementById('p2-hp-fill');
  const p1HpTrailEl = document.getElementById('p1-hp-trail');
  const p2HpTrailEl = document.getElementById('p2-hp-trail');
  const p1HpTrackEl = document.getElementById('p1-hp-track');
  const p2HpTrackEl = document.getElementById('p2-hp-track');
  const p1RoundsEl = document.getElementById('p1-rounds');
  const p2RoundsEl = document.getElementById('p2-rounds');
  const p1CooldownEl = document.getElementById('p1-cooldown');
  const p2CooldownEl = document.getElementById('p2-cooldown');

  const winnerTitleEl = document.getElementById('winner-title');
  const winnerScoreEl = document.getElementById('winner-score');
  const winnerBarEl = document.getElementById('winner-bar');

  const playBtn = document.getElementById('play-btn');
  const rematchBtn = document.getElementById('rematch-btn');
  const winnerTitleBtn = document.getElementById('winner-title-btn');
  const hudPauseBtn = document.getElementById('hud-pause-btn');
  const resumeBtn = document.getElementById('resume-btn');
  const pauseRestartBtn = document.getElementById('pause-restart-btn');
  const pauseTitleBtn = document.getElementById('pause-title-btn');
  const installBtn = document.getElementById('install-btn');
  const iosInstallCloseBtn = document.getElementById('ios-install-close');

  const muteButtons = Array.from(document.querySelectorAll('[data-mute-toggle]'));
  const fullscreenButtons = Array.from(document.querySelectorAll('[data-fullscreen-toggle]'));
  const padButtons = Array.from(document.querySelectorAll('.pad-btn'));

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const portraitMedia = window.matchMedia('(orientation: portrait) and (max-width: 900px)');

  // Procedural Web Audio sound engine (zero external audio files)
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.noiseBuffer = null;
      this.muted = false;
      try {
        this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
      } catch (_) {
        this.muted = false;
      }
    }

    unlock() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.noiseBuffer = this.createNoiseBuffer(0.35);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(next) {
      this.muted = Boolean(next);
      try {
        window.localStorage.setItem(MUTE_STORAGE_KEY, this.muted ? '1' : '0');
      } catch (_) {
        // Ignore storage restrictions
      }
      syncMuteUI();
    }

    toggleMute() {
      this.setMuted(!this.muted);
    }

    createNoiseBuffer(durationSec) {
      const length = Math.floor(this.ctx.sampleRate * durationSec);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buffer;
    }

    ready() {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
      return true;
    }

    playJump() {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(215, now);
      osc.frequency.exponentialRampToValueAtTime(495, now + 0.11);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    }

    playLand() {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(56, now + 0.055);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    }

    playPunch() {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const pitchJitter = 0.95 + Math.random() * 0.1;

      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.setValueAtTime(1.8, now);
        filter.frequency.setValueAtTime(920 * pitchJitter, now);
        filter.frequency.exponentialRampToValueAtTime(2100 * pitchJitter, now + 0.035);
        filter.frequency.exponentialRampToValueAtTime(580, now + 0.095);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.105);
      }

      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(260 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.07);
      oscGain.gain.setValueAtTime(0.09, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(oscGain);
      oscGain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    }

    playHit() {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const jitter = 0.94 + Math.random() * 0.12;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(205 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.125);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.135);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);

      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(1150, now);
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.2, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.068);
        src.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.075);
      }
    }

    playClash() {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const freqs = [880, 1340];
      for (let i = 0; i < freqs.length; i++) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freqs[i], now);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, now + 0.14);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      }
    }

    playRoundCue(isFight) {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isFight ? 'triangle' : 'sine';
      const base = isFight ? 784 : 523.25;
      osc.frequency.setValueAtTime(base, now);
      if (isFight) {
        osc.frequency.setValueAtTime(1046.5, now + 0.045);
      }
      gain.gain.setValueAtTime(isFight ? 0.18 : 0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isFight ? 0.24 : 0.14));
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    }

    playKO() {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.34);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, now);
      lp.frequency.exponentialRampToValueAtTime(110, now + 0.32);

      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.38);

      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(900, now);
        filter.Q.setValueAtTime(0.7, now);
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.24, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        src.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.26);
      }
    }

    playVictory() {
      if (!this.ready()) return;
      const now = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.085;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.14, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + (idx === 3 ? 0.38 : 0.18));
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(start);
        osc.stop(start + 0.4);
      });
    }
  }

  const audio = new SoundEngine();

  // Viewport transform cache
  const viewport = {
    w: window.innerWidth,
    h: window.innerHeight,
    dpr: 1,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    visLeft: 0,
    visRight: WORLD_W,
    visTop: 0,
    visBottom: WORLD_H
  };

  function resizeCanvas() {
    viewport.w = Math.max(1, window.innerWidth);
    viewport.h = Math.max(1, window.innerHeight);
    viewport.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewport.w * viewport.dpr);
    canvas.height = Math.round(viewport.h * viewport.dpr);

    viewport.scale = Math.min(viewport.w / WORLD_W, viewport.h / WORLD_H);
    viewport.offsetX = (viewport.w - WORLD_W * viewport.scale) * 0.5;
    viewport.offsetY = viewport.h * GROUND_SCREEN_RATIO - GROUND_Y * viewport.scale;

    viewport.visLeft = -viewport.offsetX / viewport.scale - 40;
    viewport.visRight = (viewport.w - viewport.offsetX) / viewport.scale + 40;
    viewport.visTop = -viewport.offsetY / viewport.scale - 40;
    viewport.visBottom = (viewport.h - viewport.offsetY) / viewport.scale + 40;
  }

  // Fighter factory & reset
  function createFighter(team) {
    return {
      id: team.id,
      team,
      x: team.spawnX,
      y: GROUND_Y,
      vx: 0,
      vy: 0,
      facing: team.facing,
      grounded: true,
      coyoteTimer: 0,
      jumpBuffer: 0,
      punchBuffer: 0,
      hp: MAX_HP,
      punchTimer: 0,
      punchCooldown: 0,
      punchHasHit: false,
      airPunchUsed: false,
      hitstunTimer: 0,
      flashTimer: 0,
      knockedOut: false,
      koAngle: 0,
      koSpin: 0,
      walkPhase: team.id * Math.PI * 0.7,
      idlePhase: team.id * 1.4,
      scaleX: 1,
      scaleY: 1,
      ribbonPhase: team.id * 1.9,
      afterimages: []
    };
  }

  function resetFighterForRound(fighter) {
    fighter.x = fighter.team.spawnX;
    fighter.y = GROUND_Y;
    fighter.vx = 0;
    fighter.vy = 0;
    fighter.facing = fighter.team.facing;
    fighter.grounded = true;
    fighter.coyoteTimer = 0;
    fighter.jumpBuffer = 0;
    fighter.punchBuffer = 0;
    fighter.hp = MAX_HP;
    fighter.punchTimer = 0;
    fighter.punchCooldown = 0;
    fighter.punchHasHit = false;
    fighter.airPunchUsed = false;
    fighter.hitstunTimer = 0;
    fighter.flashTimer = 0;
    fighter.knockedOut = false;
    fighter.koAngle = 0;
    fighter.koSpin = 0;
    fighter.walkPhase = fighter.id * Math.PI * 0.7;
    fighter.scaleX = 1;
    fighter.scaleY = 1;
    fighter.afterimages.length = 0;
  }

  function isPunchWindup(f) {
    return f.punchTimer > 0 && f.punchTimer <= PUNCH_WINDUP;
  }

  function isPunchActive(f) {
    return f.punchTimer > PUNCH_WINDUP && f.punchTimer <= PUNCH_WINDUP + PUNCH_ACTIVE;
  }

  function isPunching(f) {
    return f.punchTimer > 0;
  }

  function getPunchTip(f) {
    return {
      x: f.x + f.facing * PUNCH_REACH,
      y: f.y - PUNCH_HIT_HEIGHT
    };
  }

  // Visual effect collections
  const sparks = [];
  const dusts = [];
  const rings = [];
  const popups = [];
  const clouds = [
    { x: 180, y: 122, w: 190, h: 32, speed: 10 },
    { x: 690, y: 86, w: 230, h: 36, speed: 7.5 },
    { x: 1090, y: 158, w: 165, h: 28, speed: 12.5 }
  ];

  function clearEffects() {
    sparks.length = 0;
    dusts.length = 0;
    rings.length = 0;
    popups.length = 0;
  }

  function spawnHitSparks(x, y, dir, count, isHeavy, isClash) {
    const palette = isClash
      ? ['#FFFBEB', '#FDE68A', '#F59E0B', '#38BDF8']
      : ['#FFFBEB', '#FDE047', '#F59E0B', '#FB923C'];

    for (let i = 0; i < count; i++) {
      const spread = isClash || isHeavy ? Math.PI * 2 : Math.PI * 1.15;
      const baseAngle = isClash || isHeavy ? 0 : Math.atan2(-0.18, dir);
      const angle = baseAngle + (Math.random() - 0.5) * spread;
      const speed = (isHeavy ? 290 : 210) + Math.random() * (isHeavy ? 460 : 320);
      sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (isHeavy ? 90 : 40),
        life: 0,
        maxLife: (isHeavy ? 0.34 : 0.22) + Math.random() * 0.14,
        length: (isHeavy ? 18 : 11) + Math.random() * 12,
        width: (isHeavy ? 4.4 : 3.2) + Math.random() * 1.6,
        color: palette[i % palette.length]
      });
    }

    rings.push({
      x,
      y,
      radius: 10,
      maxRadius: isHeavy ? 108 : isClash ? 76 : 56,
      life: 0,
      maxLife: isHeavy ? 0.32 : 0.2,
      color: isClash ? '#F59E0B' : '#FFFBEB',
      lineWidth: isHeavy ? 6.5 : 4.2
    });

    if (isHeavy) {
      rings.push({
        x,
        y,
        radius: 14,
        maxRadius: 152,
        life: 0,
        maxLife: 0.42,
        color: '#F59E0B',
        lineWidth: 3.5
      });
    }
  }

  function spawnDust(x, y, dirX, count, scale) {
    for (let i = 0; i < count; i++) {
      dusts.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y - 3 - Math.random() * 6,
        vx: dirX * (45 + Math.random() * 110) + (Math.random() - 0.5) * 65,
        vy: -(25 + Math.random() * 75),
        radius: (5 + Math.random() * 7) * scale,
        life: 0,
        maxLife: 0.26 + Math.random() * 0.18
      });
    }
  }

  function spawnPopup(x, y, text, color, size) {
    popups.push({
      x,
      y,
      vy: -78,
      text,
      color,
      size,
      life: 0,
      maxLife: 0.62
    });
  }

  // Main state
  const fighters = [createFighter(TEAMS[0]), createFighter(TEAMS[1])];
  const state = {
    mode: STATES.TITLE,
    pausedFrom: STATES.PLAYING,
    autoPausedByPortrait: false,
    round: 1,
    scores: [0, 0],
    roundWinner: -1,
    matchWinner: -1,
    phaseTimer: 0,
    fightCuePlayed: false,
    matchOverGuard: 0,
    hitstop: 0,
    shakeMag: 0,
    worldTime: 0,
    demoTimers: [0.65, 1.05],
    demoResetTimer: 0
  };

  let bannerTimeout = null;
  let lastHudHp = [MAX_HP, MAX_HP];

  function addShake(amount) {
    const cap = prefersReducedMotion.matches ? amount * 0.2 : amount;
    state.shakeMag = Math.max(state.shakeMag, cap);
  }

  // UI helpers
  function showBanner(title, sub, accentClass) {
    if (bannerTimeout) {
      window.clearTimeout(bannerTimeout);
      bannerTimeout = null;
    }
    bannerTitleEl.textContent = title;
    bannerTitleEl.className = 'banner-title' + (accentClass ? ' ' + accentClass : '');
    bannerSubEl.textContent = sub || '';
    bannerEl.classList.remove('hidden');
    // Restart lightweight pop keyframe
    bannerEl.style.animation = 'none';
    void bannerEl.offsetWidth;
    bannerEl.style.animation = '';
  }

  function hideBanner() {
    if (bannerTimeout) {
      window.clearTimeout(bannerTimeout);
      bannerTimeout = null;
    }
    bannerEl.classList.add('hidden');
  }

  function syncHealthUI(instantTrail) {
    const p1Ratio = Math.max(0, Math.min(1, fighters[0].hp / MAX_HP));
    const p2Ratio = Math.max(0, Math.min(1, fighters[1].hp / MAX_HP));

    if (instantTrail) {
      p1HpTrailEl.style.transition = 'none';
      p2HpTrailEl.style.transition = 'none';
    }

    p1HpFillEl.style.transform = `scaleX(${p1Ratio})`;
    p2HpFillEl.style.transform = `scaleX(${p2Ratio})`;
    p1HpTrailEl.style.transform = `scaleX(${p1Ratio})`;
    p2HpTrailEl.style.transform = `scaleX(${p2Ratio})`;

    if (instantTrail) {
      void p1HpTrailEl.offsetWidth;
      p1HpTrailEl.style.transition = '';
      p2HpTrailEl.style.transition = '';
    }

    if (lastHudHp[0] !== fighters[0].hp || instantTrail) {
      lastHudHp[0] = fighters[0].hp;
      p1HpTextEl.textContent = `${fighters[0].hp} HP`;
      p1HpTrackEl.setAttribute('aria-valuenow', String(fighters[0].hp));
    }

    if (lastHudHp[1] !== fighters[1].hp || instantTrail) {
      lastHudHp[1] = fighters[1].hp;
      p2HpTextEl.textContent = `${fighters[1].hp} HP`;
      p2HpTrackEl.setAttribute('aria-valuenow', String(fighters[1].hp));
    }
  }

  function syncRoundsUI() {
    const isFinal = state.scores[0] === ROUNDS_TO_WIN - 1 && state.scores[1] === ROUNDS_TO_WIN - 1;
    roundLabelEl.textContent = isFinal ? 'Final Round' : `Round ${state.round}`;

    const p1Marks = p1RoundsEl.querySelectorAll('.round-mark');
    p1Marks.forEach((mark, idx) => {
      mark.classList.toggle('won', idx < state.scores[0]);
    });
    p1RoundsEl.setAttribute(
      'aria-label',
      `Player 1 rounds won: ${state.scores[0]} of ${ROUNDS_TO_WIN}`
    );

    const p2Marks = p2RoundsEl.querySelectorAll('.round-mark');
    // Fill inward from right for symmetry
    p2Marks.forEach((mark, idx) => {
      const mirroredIndex = p2Marks.length - 1 - idx;
      mark.classList.toggle('won', mirroredIndex < state.scores[1]);
    });
    p2RoundsEl.setAttribute(
      'aria-label',
      `Player 2 rounds won: ${state.scores[1]} of ${ROUNDS_TO_WIN}`
    );
  }

  function syncCooldownUI() {
    const r1 = Math.max(0, Math.min(1, fighters[0].punchCooldown / PUNCH_COOLDOWN));
    const r2 = Math.max(0, Math.min(1, fighters[1].punchCooldown / PUNCH_COOLDOWN));
    p1CooldownEl.style.transform = `scaleY(${r1.toFixed(3)})`;
    p2CooldownEl.style.transform = `scaleY(${r2.toFixed(3)})`;
    p1CooldownEl.parentElement.classList.toggle('is-cooling', r1 > 0.02);
    p2CooldownEl.parentElement.classList.toggle('is-cooling', r2 > 0.02);
  }

  function syncScreenVisibility() {
    const isTitle = state.mode === STATES.TITLE;
    const isPaused = state.mode === STATES.PAUSED;
    const isOver = state.mode === STATES.MATCH_OVER;
    const inMatch = !isTitle;

    titleScreenEl.classList.toggle('hidden', !isTitle);
    hudEl.classList.toggle('hidden', !inMatch);
    touchControlsEl.classList.toggle('hidden', !inMatch || isOver);
    pauseScreenEl.classList.toggle('hidden', !isPaused);
    gameoverScreenEl.classList.toggle('hidden', !isOver);
  }

  function syncMuteUI() {
    muteButtons.forEach((btn) => {
      const onIcon = btn.querySelector('.icon-sound-on');
      const offIcon = btn.querySelector('.icon-sound-off');
      onIcon.classList.toggle('hidden', audio.muted);
      offIcon.classList.toggle('hidden', !audio.muted);
      btn.setAttribute('aria-pressed', String(audio.muted));
      btn.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
    });
  }

  function syncFullscreenUI() {
    const supported = Boolean(
      document.documentElement.requestFullscreen ||
        document.documentElement.webkitRequestFullscreen
    );
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    fullscreenButtons.forEach((btn) => {
      btn.classList.toggle('hidden', !supported);
      const enterIcon = btn.querySelector('.icon-fs-enter');
      const exitIcon = btn.querySelector('.icon-fs-exit');
      enterIcon.classList.toggle('hidden', isFs);
      exitIcon.classList.toggle('hidden', !isFs);
      btn.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Enter fullscreen');
    });
  }

  function tryLockLandscape() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.lock === 'function') {
      window.screen.orientation.lock('landscape').catch(() => {});
    }
  }

  function toggleFullscreen() {
    audio.unlock();
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (!isFs) {
      const req =
        document.documentElement.requestFullscreen ||
        document.documentElement.webkitRequestFullscreen;
      if (req) {
        Promise.resolve(req.call(document.documentElement))
          .then(() => tryLockLandscape())
          .catch(() => {});
      }
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) {
        Promise.resolve(exit.call(document)).catch(() => {});
      }
    }
  }

  // Match transitions
  function enterTitleScreen() {
    clearActivePadVisuals();
    hideBanner();
    clearEffects();
    state.mode = STATES.TITLE;
    state.autoPausedByPortrait = false;
    state.hitstop = 0;
    state.shakeMag = 0;
    state.demoTimers = [0.55, 0.95];
    resetFighterForRound(fighters[0]);
    resetFighterForRound(fighters[1]);
    syncScreenVisibility();
  }

  function startMatch() {
    audio.unlock();
    tryLockLandscape();
    clearActivePadVisuals();
    state.round = 1;
    state.scores = [0, 0];
    state.roundWinner = -1;
    state.matchWinner = -1;
    state.autoPausedByPortrait = false;
    startRound();
  }

  function startRound() {
    clearEffects();
    clearActivePadVisuals();
    resetFighterForRound(fighters[0]);
    resetFighterForRound(fighters[1]);
    state.mode = STATES.INTRO;
    state.phaseTimer = 0.92;
    state.fightCuePlayed = false;
    state.hitstop = 0;
    state.shakeMag = 0;
    state.roundWinner = -1;
    syncHealthUI(true);
    syncRoundsUI();
    syncCooldownUI();
    syncScreenVisibility();

    const isFinal = state.scores[0] === ROUNDS_TO_WIN - 1 && state.scores[1] === ROUNDS_TO_WIN - 1;
    showBanner(isFinal ? 'Final Round' : `Round ${state.round}`, 'First to knock out wins', '');
    audio.playRoundCue(false);
  }

  function finishRound(winnerIndex) {
    state.mode = STATES.ROUND_KO;
    state.roundWinner = winnerIndex;
    state.scores[winnerIndex] += 1;
    state.phaseTimer = 1.48;
    syncRoundsUI();

    const accent = winnerIndex === 0 ? 'accent-p1' : 'accent-p2';
    showBanner('KO', `${TEAMS[winnerIndex].label} takes the round`, accent);
  }

  function openMatchOver(winnerIndex) {
    state.mode = STATES.MATCH_OVER;
    state.matchWinner = winnerIndex;
    state.matchOverGuard = 0.45;
    hideBanner();
    clearActivePadVisuals();

    const isP1 = winnerIndex === 0;
    winnerTitleEl.textContent = `${TEAMS[winnerIndex].label} Wins`;
    winnerTitleEl.className = `modal-title winner-title ${isP1 ? 'is-p1' : 'is-p2'}`;
    winnerBarEl.className = `winner-bar ${isP1 ? '' : 'is-p2'}`.trim();
    winnerScoreEl.textContent = `${state.scores[0]} – ${state.scores[1]}`;

    syncScreenVisibility();
    audio.playVictory();
  }

  function pauseMatch(byPortrait) {
    if (
      state.mode !== STATES.PLAYING &&
      state.mode !== STATES.INTRO &&
      state.mode !== STATES.ROUND_KO
    ) {
      return;
    }
    state.pausedFrom = state.mode;
    state.mode = STATES.PAUSED;
    state.autoPausedByPortrait = Boolean(byPortrait);
    clearActivePadVisuals();
    syncScreenVisibility();
  }

  function resumeMatch() {
    if (state.mode !== STATES.PAUSED) return;
    audio.unlock();
    state.mode = state.pausedFrom;
    state.autoPausedByPortrait = false;
    syncScreenVisibility();
  }

  // Action triggers (edge-triggered inputs with responsive buffers)
  function queueAction(playerIndex, action) {
    const fighter = fighters[playerIndex];
    if (!fighter || fighter.knockedOut) return;
    if (state.mode !== STATES.PLAYING) return;
    if (action === 'jump') {
      fighter.jumpBuffer = JUMP_BUFFER_TIME;
    } else if (action === 'punch') {
      fighter.punchBuffer = PUNCH_BUFFER_TIME;
    }
  }

  function executeJump(f, silent) {
    f.vy = JUMP_VELOCITY;
    f.grounded = false;
    f.coyoteTimer = 0;
    f.jumpBuffer = 0;
    f.scaleX = 0.84;
    f.scaleY = 1.2;
    spawnDust(f.x, GROUND_Y, 0, 7, 1.0);
    if (!silent) audio.playJump();
  }

  function executePunch(f, silent) {
    f.punchTimer = 0.0001;
    f.punchCooldown = PUNCH_COOLDOWN;
    f.punchHasHit = false;
    f.punchBuffer = 0;
    if (!f.grounded) {
      f.airPunchUsed = true;
    }
    // Slight coil squash during windup telegraph
    f.scaleX = 0.9;
    f.scaleY = 1.1;
    f.vx = -f.facing * 65;
    if (!silent) audio.playPunch();
  }

  function checkPunchHits(demoMode) {
    const p1 = fighters[0];
    const p2 = fighters[1];

    const p1CanHit = !p1.knockedOut && isPunchActive(p1) && !p1.punchHasHit && p1.hitstunTimer <= 0;
    const p2CanHit = !p2.knockedOut && isPunchActive(p2) && !p2.punchHasHit && p2.hitstunTimer <= 0;

    const p1Hits = p1CanHit && doesPunchConnect(p1, p2);
    const p2Hits = p2CanHit && doesPunchConnect(p2, p1);

    if (p1Hits && p2Hits) {
      // Simultaneous clash burst
      p1.punchHasHit = true;
      p2.punchHasHit = true;
      p1.punchTimer = PUNCH_WINDUP + PUNCH_ACTIVE + 0.01;
      p2.punchTimer = PUNCH_WINDUP + PUNCH_ACTIVE + 0.01;
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5 - PUNCH_HIT_HEIGHT;
      const pushDir = p1.x <= p2.x ? -1 : 1;
      p1.vx = pushDir * 340;
      p2.vx = -pushDir * 340;
      spawnHitSparks(midX, midY, 0, 16, false, true);
      if (!demoMode) {
        state.hitstop = 0.055;
        addShake(7);
        spawnPopup(midX, midY - 34, 'CLASH!', '#B45309', 26);
        audio.playClash();
      } else {
        addShake(3);
      }
      return;
    }

    if (p1Hits) applyHit(p1, p2, demoMode);
    if (p2Hits) applyHit(p2, p1, demoMode);
  }

  function doesPunchConnect(attacker, defender) {
    if (defender.knockedOut) return false;
    const tip = getPunchTip(attacker);
    const shoulderX = attacker.x + attacker.facing * 20;
    const minX = Math.min(shoulderX, tip.x) - PUNCH_HIT_RADIUS;
    const maxX = Math.max(shoulderX, tip.x) + PUNCH_HIT_RADIUS;
    const minY = tip.y - PUNCH_HIT_RADIUS;
    const maxY = tip.y + PUNCH_HIT_RADIUS;

    const defLeft = defender.x - HURT_HALF_W;
    const defRight = defender.x + HURT_HALF_W;
    const defTop = defender.y - HURT_HEIGHT;
    const defBottom = defender.y - 6;

    return maxX >= defLeft && minX <= defRight && maxY >= defTop && minY <= defBottom;
  }

  function applyHit(attacker, defender, demoMode) {
    attacker.punchHasHit = true;
    const tip = getPunchTip(attacker);
    const hitX = (tip.x + defender.x) * 0.5;
    const hitY = Math.min(defender.y - 42, Math.max(defender.y - 134, tip.y));
    const dir = attacker.facing;

    defender.flashTimer = HIT_FLASH_TIME;
    defender.punchTimer = 0;
    defender.scaleX = 0.8;
    defender.scaleY = 1.22;

    if (demoMode) {
      defender.hitstunTimer = 0.2;
      defender.vx = dir * (KNOCKBACK_X * 0.88);
      defender.vy = KNOCKBACK_Y * 0.72;
      defender.grounded = false;
      spawnHitSparks(hitX, hitY, dir, 10, false, false);
      addShake(2.5);
      return;
    }

    defender.hp = Math.max(0, defender.hp - PUNCH_DAMAGE);
    syncHealthUI(false);

    const isKO = defender.hp <= 0;
    if (isKO) {
      defender.knockedOut = true;
      defender.hitstunTimer = 0;
      defender.vx = dir * 500;
      defender.vy = -410;
      defender.grounded = false;
      defender.koSpin = dir * 7.2;
      state.hitstop = 0.105;
      addShake(16);
      spawnHitSparks(hitX, hitY, dir, 28, true, false);
      spawnDust(defender.x, GROUND_Y, dir, 12, 1.35);
      spawnPopup(hitX, hitY - 36, 'KO!', attacker.team.primary, 38);
      audio.playKO();
      finishRound(attacker.id);
    } else {
      defender.hitstunTimer = HITSTUN_TIME;
      defender.vx = dir * KNOCKBACK_X;
      defender.vy = KNOCKBACK_Y;
      defender.grounded = false;
      // Subtle attacker recoil stop so punch feels weighty
      attacker.vx *= 0.28;
      state.hitstop = 0.045;
      addShake(7.5);
      spawnHitSparks(hitX, hitY, dir, 14, false, false);
      spawnDust(defender.x, GROUND_Y, dir, 6, 0.9);
      spawnPopup(hitX, hitY - 28, `-${PUNCH_DAMAGE}`, attacker.team.primary, 27);
      audio.playHit();
    }
  }

  function updateFighter(f, opponent, dt, canMove, demoMode) {
    f.idlePhase += dt * 4.6;
    f.ribbonPhase += dt * (9.5 + Math.abs(f.vx) * 0.02);

    // Smooth squash & stretch recovery
    const recover = Math.min(1, dt * 15);
    f.scaleX += (1 - f.scaleX) * recover;
    f.scaleY += (1 - f.scaleY) * recover;

    if (f.flashTimer > 0) f.flashTimer = Math.max(0, f.flashTimer - dt);
    if (f.punchCooldown > 0) f.punchCooldown = Math.max(0, f.punchCooldown - dt);
    if (f.jumpBuffer > 0) f.jumpBuffer = Math.max(0, f.jumpBuffer - dt);
    if (f.punchBuffer > 0) f.punchBuffer = Math.max(0, f.punchBuffer - dt);
    if (f.grounded) {
      f.coyoteTimer = COYOTE_TIME;
      f.airPunchUsed = false;
    } else if (f.coyoteTimer > 0) {
      f.coyoteTimer = Math.max(0, f.coyoteTimer - dt);
    }

    // Fade punch afterimages
    for (let i = f.afterimages.length - 1; i >= 0; i--) {
      f.afterimages[i].alpha -= dt * 5.8;
      if (f.afterimages[i].alpha <= 0) {
        f.afterimages.splice(i, 1);
      }
    }

    if (f.knockedOut) {
      f.vy += GRAVITY * 0.92 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.y < GROUND_Y) {
        f.koAngle += f.koSpin * dt;
        const maxTilt = (f.koSpin >= 0 ? 1 : -1) * (Math.PI * 0.49);
        if (Math.abs(f.koAngle) > Math.abs(maxTilt)) {
          f.koAngle = maxTilt;
        }
      } else {
        if (!f.grounded && Math.abs(f.vy) > 160) {
          spawnDust(f.x, GROUND_Y, Math.sign(f.vx), 9, 1.2);
          f.vy = -f.vy * 0.26;
          f.vx *= 0.56;
          if (!demoMode) addShake(4);
        } else {
          f.y = GROUND_Y;
          f.vy = 0;
          f.grounded = true;
          f.vx *= Math.pow(0.015, dt);
          const targetAngle = (f.koSpin >= 0 ? 1 : -1) * (Math.PI * 0.49);
          f.koAngle += (targetAngle - f.koAngle) * Math.min(1, dt * 16);
        }
      }
      f.x = Math.max(ARENA_LEFT + 32, Math.min(ARENA_RIGHT - 32, f.x));
      return;
    }

    // Auto-face opponent whenever not mid-punch or knocked back
    if (!isPunching(f) && f.hitstunTimer <= 0 && !opponent.knockedOut) {
      const dx = opponent.x - f.x;
      if (Math.abs(dx) > 6) {
        f.facing = dx >= 0 ? 1 : -1;
      }
    }

    // Consume buffered inputs while round is active
    if (canMove && f.hitstunTimer <= 0 && !isPunching(f)) {
      if (f.punchBuffer > 0 && f.punchCooldown <= 0 && (f.grounded || !f.airPunchUsed)) {
        executePunch(f, demoMode);
      } else if (f.jumpBuffer > 0 && f.coyoteTimer > 0) {
        executeJump(f, demoMode);
      }
    }

    // Horizontal motion by state
    if (f.hitstunTimer > 0) {
      f.hitstunTimer = Math.max(0, f.hitstunTimer - dt);
      const drag = f.grounded ? 0.025 : 0.35;
      f.vx *= Math.pow(drag, dt);
    } else if (isPunching(f)) {
      const prevTimer = f.punchTimer;
      f.punchTimer += dt;

      // Transition from windup into active forward dash burst
      if (prevTimer <= PUNCH_WINDUP && f.punchTimer > PUNCH_WINDUP) {
        f.vx = f.facing * (f.grounded ? PUNCH_DASH_GROUND : PUNCH_DASH_AIR);
        if (!f.grounded && f.vy > 0) {
          f.vy *= 0.42;
        }
        f.scaleX = 1.18;
        f.scaleY = 0.88;
        if (f.grounded) {
          spawnDust(f.x - f.facing * 14, GROUND_Y, -f.facing, 6, 0.95);
        }
      }

      if (isPunchActive(f)) {
        if (f.afterimages.length < 4 && Math.random() < dt * 42) {
          f.afterimages.push({
            x: f.x,
            y: f.y,
            facing: f.facing,
            alpha: 0.36
          });
        }
        f.vx *= Math.pow(0.18, dt);
      } else if (f.punchTimer > PUNCH_WINDUP + PUNCH_ACTIVE) {
        f.vx *= Math.pow(0.008, dt);
      }

      if (f.punchTimer >= PUNCH_TOTAL) {
        f.punchTimer = 0;
      }
    } else if (canMove) {
      // Automatic slow approach toward opponent
      const dx = opponent.x - f.x;
      const dist = Math.abs(dx);
      const targetVx = dist > MIN_BODY_GAP ? f.facing * WALK_SPEED : 0;
      const accel = f.grounded ? 14 : 6.5;
      f.vx += (targetVx - f.vx) * Math.min(1, dt * accel);
      if (f.grounded && Math.abs(f.vx) > 22) {
        f.walkPhase += dt * (Math.abs(f.vx) * 0.068);
      }
    } else if (
      (state.mode === STATES.ROUND_KO || state.mode === STATES.MATCH_OVER) &&
      f.id === state.roundWinner
    ) {
      // Celebratory hop on KO
      f.vx *= Math.pow(0.01, dt);
      if (f.grounded) {
        f.vy = -340;
        f.grounded = false;
        f.scaleX = 0.9;
        f.scaleY = 1.12;
      }
    } else {
      f.vx *= Math.pow(0.01, dt);
    }

    // Vertical physics & landing response
    const wasGrounded = f.grounded;
    f.vy += GRAVITY * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;

    if (f.y >= GROUND_Y) {
      if (!wasGrounded) {
        const impact = Math.min(1, Math.abs(f.vy) / 850);
        f.scaleX = 1 + 0.22 * impact;
        f.scaleY = 1 - 0.19 * impact;
        spawnDust(f.x, GROUND_Y, 0, Math.round(4 + impact * 5), 0.75 + impact * 0.4);
        if (!demoMode && impact > 0.35 && state.mode === STATES.PLAYING) {
          audio.playLand();
        }
      }
      f.y = GROUND_Y;
      f.vy = 0;
      f.grounded = true;
    } else {
      f.grounded = false;
    }

    f.x = Math.max(ARENA_LEFT + 28, Math.min(ARENA_RIGHT - 28, f.x));
  }

  function separateFighters() {
    const a = fighters[0];
    const b = fighters[1];
    if (a.knockedOut || b.knockedOut) return;

    // Let jumping fighters sail cleanly overhead for cross-ups
    if (Math.abs(a.y - b.y) > 84) return;

    const dx = b.x - a.x;
    const dist = Math.abs(dx);
    if (dist < MIN_BODY_GAP) {
      const overlap = (MIN_BODY_GAP - dist) * 0.5;
      const dir = dx === 0 ? (a.id === 0 ? 1 : -1) : Math.sign(dx);
      a.x = Math.max(ARENA_LEFT + 28, a.x - dir * overlap);
      b.x = Math.min(ARENA_RIGHT - 28, b.x + dir * overlap);
    }
  }

  function updateDemoAI(dt) {
    const a = fighters[0];
    const b = fighters[1];
    const dist = Math.abs(b.x - a.x);

    for (let i = 0; i < 2; i++) {
      const f = fighters[i];
      const foe = fighters[1 - i];
      state.demoTimers[i] -= dt;
      if (state.demoTimers[i] > 0) continue;

      if (f.hitstunTimer <= 0 && !isPunching(f)) {
        if (isPunching(foe) && dist < 175 && f.grounded && Math.random() < 0.62) {
          executeJump(f, true);
          state.demoTimers[i] = 0.7 + Math.random() * 0.55;
        } else if (dist < 138 && f.punchCooldown <= 0 && Math.random() < 0.72) {
          executePunch(f, true);
          state.demoTimers[i] = 0.75 + Math.random() * 0.65;
        } else if (dist < 190 && f.grounded && Math.random() < 0.45) {
          executeJump(f, true);
          state.demoTimers[i] = 0.65 + Math.random() * 0.5;
        } else {
          state.demoTimers[i] = 0.35 + Math.random() * 0.35;
        }
      } else {
        state.demoTimers[i] = 0.25;
      }
    }
  }

  function updateEffects(dt) {
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x += c.speed * dt;
      if (c.x - c.w * 0.5 > viewport.visRight + 60) {
        c.x = viewport.visLeft - c.w * 0.5 - 60;
      }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        sparks.splice(i, 1);
        continue;
      }
      s.vy += 860 * dt;
      s.vx *= Math.pow(0.18, dt);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }

    for (let i = dusts.length - 1; i >= 0; i--) {
      const d = dusts[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        dusts.splice(i, 1);
        continue;
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= Math.pow(0.08, dt);
      d.vy *= Math.pow(0.15, dt);
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        rings.splice(i, 1);
      }
    }

    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        popups.splice(i, 1);
        continue;
      }
      p.y += p.vy * dt;
      p.vy *= Math.pow(0.16, dt);
    }
  }

  function stepSimulation(dt) {
    if (state.mode === STATES.PAUSED) return;

    state.worldTime += dt;

    if (state.shakeMag > 0.05) {
      state.shakeMag *= Math.pow(0.0005, dt);
    } else {
      state.shakeMag = 0;
    }

    if (state.mode === STATES.MATCH_OVER && state.matchOverGuard > 0) {
      state.matchOverGuard = Math.max(0, state.matchOverGuard - dt);
    }

    if (state.hitstop > 0) {
      state.hitstop = Math.max(0, state.hitstop - dt);
      return;
    }

    updateEffects(dt);

    if (state.mode === STATES.TITLE) {
      updateDemoAI(dt);
      updateFighter(fighters[0], fighters[1], dt, true, true);
      updateFighter(fighters[1], fighters[0], dt, true, true);
      separateFighters();
      checkPunchHits(true);
      return;
    }

    if (state.mode === STATES.INTRO) {
      state.phaseTimer -= dt;
      updateFighter(fighters[0], fighters[1], dt, false, false);
      updateFighter(fighters[1], fighters[0], dt, false, false);
      if (state.phaseTimer <= 0) {
        state.mode = STATES.PLAYING;
        showBanner('Fight!', '', '');
        audio.playRoundCue(true);
        bannerTimeout = window.setTimeout(() => {
          if (state.mode === STATES.PLAYING) {
            hideBanner();
          }
        }, 420);
      }
      return;
    }

    if (state.mode === STATES.PLAYING) {
      updateFighter(fighters[0], fighters[1], dt, true, false);
      updateFighter(fighters[1], fighters[0], dt, true, false);
      separateFighters();
      checkPunchHits(false);
      syncCooldownUI();
      return;
    }

    if (state.mode === STATES.ROUND_KO) {
      state.phaseTimer -= dt;
      updateFighter(fighters[0], fighters[1], dt, false, false);
      updateFighter(fighters[1], fighters[0], dt, false, false);
      syncCooldownUI();
      if (state.phaseTimer <= 0) {
        if (state.scores[state.roundWinner] >= ROUNDS_TO_WIN) {
          openMatchOver(state.roundWinner);
        } else {
          state.round += 1;
          startRound();
        }
      }
      return;
    }

    if (state.mode === STATES.MATCH_OVER) {
      updateFighter(fighters[0], fighters[1], dt, false, false);
      updateFighter(fighters[1], fighters[0], dt, false, false);
    }
  }

  // Rendering
  function drawArenaBackdrop() {
    const left = viewport.visLeft;
    const right = viewport.visRight;
    const top = viewport.visTop;
    const bottom = viewport.visBottom;
    const width = right - left;

    // Bright daylight-to-apricot sky gradient
    const sky = ctx.createLinearGradient(0, top, 0, GROUND_Y);
    sky.addColorStop(0, '#D4ECFA');
    sky.addColorStop(0.58, '#F2F7FA');
    sky.addColorStop(1, '#FDE7CF');
    ctx.fillStyle = sky;
    ctx.fillRect(left, top, width, GROUND_Y - top + 4);

    // Subtle sunlit disc
    const sunX = WORLD_W * 0.5;
    const sunY = GROUND_Y - 120;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, 36, sunX, sunY, 270);
    sunHalo.addColorStop(0, 'rgba(255, 250, 238, 0.92)');
    sunHalo.addColorStop(0.5, 'rgba(255, 245, 224, 0.35)');
    sunHalo.addColorStop(1, 'rgba(255, 245, 224, 0)');
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 270, 0, Math.PI * 2);
    ctx.fill();

    // Soft drifting cloud silhouettes (compatible with older Android WebViews)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      drawCapsuleRect(c.x - c.w * 0.5, c.y, c.w, c.h, c.h * 0.5);
      drawCapsuleRect(c.x - c.w * 0.24, c.y - c.h * 0.45, c.w * 0.48, c.h * 0.72, c.h * 0.36);
    }

    // Far minimalist ridge
    ctx.fillStyle = '#CADEEE';
    ctx.beginPath();
    ctx.moveTo(left, GROUND_Y);
    ctx.lineTo(left, GROUND_Y - 82);
    ctx.lineTo(140, GROUND_Y - 134);
    ctx.lineTo(390, GROUND_Y - 76);
    ctx.lineTo(660, GROUND_Y - 148);
    ctx.lineTo(940, GROUND_Y - 84);
    ctx.lineTo(1180, GROUND_Y - 128);
    ctx.lineTo(right, GROUND_Y - 78);
    ctx.lineTo(right, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Near softer ridge
    ctx.fillStyle = '#B8CFE3';
    ctx.beginPath();
    ctx.moveTo(left, GROUND_Y);
    ctx.lineTo(left, GROUND_Y - 46);
    ctx.lineTo(250, GROUND_Y - 88);
    ctx.lineTo(520, GROUND_Y - 44);
    ctx.lineTo(810, GROUND_Y - 94);
    ctx.lineTo(1060, GROUND_Y - 50);
    ctx.lineTo(right, GROUND_Y - 70);
    ctx.lineTo(right, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Quiet arena corner flags framing the playable horizontal range
    drawCornerPost(ARENA_LEFT, '#1D63ED', '#1241A8', 1);
    drawCornerPost(ARENA_RIGHT, '#E52E38', '#9F1B24', -1);

    // Subtle inlaid ground surface strip
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(left, GROUND_Y, width, 16);

    // Corner tint marks on flat arena top surface
    ctx.fillStyle = 'rgba(29, 99, 237, 0.24)';
    ctx.fillRect(ARENA_LEFT, GROUND_Y, 170, 14);
    ctx.fillStyle = 'rgba(229, 46, 56, 0.24)';
    ctx.fillRect(ARENA_RIGHT - 170, GROUND_Y, 170, 14);

    // Center clash mark
    ctx.fillStyle = '#475569';
    ctx.fillRect(WORLD_W * 0.5 - 3, GROUND_Y, 6, 16);

    // Crisp fighting plane horizon line
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(left, GROUND_Y - 2, width, 6);

    // Solid architectural deck apron (also houses bottom touch controls cleanly)
    const apronGrad = ctx.createLinearGradient(0, GROUND_Y + 14, 0, bottom);
    apronGrad.addColorStop(0, '#334155');
    apronGrad.addColorStop(0.18, '#243244');
    apronGrad.addColorStop(1, '#1A2433');
    ctx.fillStyle = apronGrad;
    ctx.fillRect(left, GROUND_Y + 14, width, bottom - (GROUND_Y + 14));

    // Clean top bevel line on deck apron
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(left, GROUND_Y + 14, width, 2);

    // Subtle distance tick marks along the apron lip
    ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
    for (let x = ARENA_LEFT; x <= ARENA_RIGHT; x += 64) {
      const tall = Math.abs(x - WORLD_W * 0.5) < 4 || x === ARENA_LEFT || x === ARENA_RIGHT;
      ctx.fillRect(x - 1, GROUND_Y + 16, 2, tall ? 18 : 9);
    }

    // Center emblem diamond under the line
    ctx.save();
    ctx.translate(WORLD_W * 0.5, GROUND_Y + 54);
    ctx.rotate(Math.PI * 0.25);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.14)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-11, -11, 22, 22);
    ctx.restore();
  }

  function drawCapsuleRect(x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
    ctx.fill();
  }

  function drawCornerPost(x, color, shade, inwardDir) {
    const postH = 128;
    const sway = Math.sin(state.worldTime * 2.4 + inwardDir) * 5;

    // Pennant cloth
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.86;
    ctx.beginPath();
    ctx.moveTo(x, GROUND_Y - postH + 10);
    ctx.quadraticCurveTo(
      x - inwardDir * 24,
      GROUND_Y - postH + 16 + sway * 0.5,
      x - inwardDir * 44,
      GROUND_Y - postH + 26 + sway
    );
    ctx.lineTo(x - inwardDir * 33, GROUND_Y - postH + 38 + sway * 0.7);
    ctx.lineTo(x - inwardDir * 44, GROUND_Y - postH + 50 + sway * 0.9);
    ctx.lineTo(x, GROUND_Y - postH + 50);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    // Post shaft
    ctx.fillStyle = '#334155';
    ctx.fillRect(x - 3.5, GROUND_Y - postH, 7, postH);

    // Cap finial
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(x, GROUND_Y - postH, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawShadow(f) {
    const height = Math.max(0, GROUND_Y - f.y);
    const factor = Math.max(0.35, 1 - height / 340);
    const rx = (f.knockedOut ? 56 : 32) * factor;
    const ry = 7 * factor;
    ctx.fillStyle = `rgba(15, 23, 42, ${(0.22 * factor).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(f.x, GROUND_Y + 4, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawStickPose(f, overrideColor, alpha, isGhost) {
    const mainColor = overrideColor || f.team.primary;
    const backColor = overrideColor || f.team.secondary;
    const dir = f.facing;

    // Compute clean expressive limb offsets in facing-right local space (origin = feet center)
    const walking = f.grounded && Math.abs(f.vx) > 22 && !isPunching(f) && f.hitstunTimer <= 0 && !f.knockedOut;
    const bob = walking
      ? Math.abs(Math.sin(f.walkPhase)) * 5.5
      : f.grounded && !f.knockedOut
        ? Math.sin(f.idlePhase) * 2.5
        : 0;

    let torsoLean = walking ? 9 : 4;
    let hipY = -62 - bob;
    let shoulderX = torsoLean;
    let shoulderY = -114 - bob;

    // Default athletic stance legs (knee, foot)
    let frontKnee = { x: 14, y: -32 - bob * 0.4 };
    let frontFoot = { x: 18, y: -4 };
    let backKnee = { x: -12, y: -32 - bob * 0.4 };
    let backFoot = { x: -18, y: -4 };

    // Default boxing guard arms (elbow, hand)
    let frontElbow = { x: shoulderX + 16, y: shoulderY + 18 };
    let frontHand = { x: shoulderX + 34, y: shoulderY + 5 };
    let backElbow = { x: shoulderX - 10, y: shoulderY + 20 };
    let backHand = { x: shoulderX + 14, y: shoulderY + 11 };
    let frontFistR = 7.2;
    let showThrust = false;
    let showGlint = false;

    if (f.knockedOut) {
      torsoLean = -12;
      shoulderX = torsoLean;
      shoulderY = -114;
      frontKnee = { x: 14, y: -30 };
      frontFoot = { x: 26, y: -4 };
      backKnee = { x: -16, y: -34 };
      backFoot = { x: -28, y: -8 };
      frontElbow = { x: 24, y: -96 };
      frontHand = { x: 48, y: -110 };
      backElbow = { x: -30, y: -98 };
      backHand = { x: -50, y: -82 };
    } else if (f.hitstunTimer > 0) {
      torsoLean = -19;
      hipY = -60;
      shoulderX = torsoLean;
      shoulderY = -110;
      frontKnee = { x: 12, y: -30 };
      frontFoot = { x: 24, y: -4 };
      backKnee = { x: -14, y: -32 };
      backFoot = { x: -24, y: -6 };
      frontElbow = { x: shoulderX + 20, y: shoulderY - 2 };
      frontHand = { x: shoulderX + 38, y: shoulderY - 14 };
      backElbow = { x: shoulderX - 18, y: shoulderY + 8 };
      backHand = { x: shoulderX - 34, y: shoulderY - 6 };
    } else if (isGhost || isPunchActive(f)) {
      // Committed full-extension dash-punch
      torsoLean = 27;
      hipY = -57;
      shoulderX = torsoLean;
      shoulderY = -104;
      frontKnee = { x: 26, y: -30 };
      frontFoot = { x: 36, y: -4 };
      backKnee = { x: -16, y: -30 };
      backFoot = { x: -40, y: -4 };
      frontElbow = { x: shoulderX + 34, y: shoulderY + 2 };
      frontHand = { x: PUNCH_REACH - 2, y: -PUNCH_HIT_HEIGHT };
      backElbow = { x: shoulderX - 24, y: shoulderY + 12 };
      backHand = { x: shoulderX - 12, y: shoulderY + 28 };
      frontFistR = 10.6;
      showThrust = !isGhost;
    } else if (isPunchWindup(f)) {
      const t = f.punchTimer / PUNCH_WINDUP;
      torsoLean = -12 * t;
      hipY = -56;
      shoulderX = torsoLean;
      shoulderY = -105;
      frontKnee = { x: 18, y: -28 };
      frontFoot = { x: 26, y: -4 };
      backKnee = { x: -16, y: -29 };
      backFoot = { x: -28, y: -4 };
      frontElbow = { x: shoulderX - 24, y: shoulderY + 14 };
      frontHand = { x: shoulderX - 10, y: shoulderY + 20 };
      backElbow = { x: shoulderX + 14, y: shoulderY + 10 };
      backHand = { x: shoulderX + 28, y: shoulderY + 2 };
      showGlint = true;
    } else if (isPunching(f)) {
      const rec = (f.punchTimer - (PUNCH_WINDUP + PUNCH_ACTIVE)) / PUNCH_RECOVERY;
      const ease = 1 - Math.pow(1 - Math.min(1, rec), 2);
      torsoLean = 26 * (1 - ease) + 6 * ease;
      hipY = -57 - 5 * ease;
      shoulderX = torsoLean;
      shoulderY = -104 - 10 * ease;
      frontKnee = { x: 26 - 10 * ease, y: -30 };
      frontFoot = { x: 34 - 14 * ease, y: -4 };
      backKnee = { x: -16 + 4 * ease, y: -30 };
      backFoot = { x: -38 + 18 * ease, y: -4 };
      frontElbow = { x: shoulderX + 34 - 18 * ease, y: shoulderY + 2 + 16 * ease };
      frontHand = { x: shoulderX + 68 - 34 * ease, y: shoulderY + 4 };
      backElbow = { x: shoulderX - 22 + 12 * ease, y: shoulderY + 12 + 8 * ease };
      backHand = { x: shoulderX - 10 + 24 * ease, y: shoulderY + 26 - 15 * ease };
      frontFistR = 10 - 2.8 * ease;
    } else if (
      (state.mode === STATES.ROUND_KO || state.mode === STATES.MATCH_OVER) &&
      f.id === state.roundWinner
    ) {
      // Arms raised triumphantly
      torsoLean = 0;
      shoulderX = 0;
      shoulderY = -115;
      frontKnee = { x: 12, y: -34 };
      frontFoot = { x: 16, y: -8 };
      backKnee = { x: -12, y: -34 };
      backFoot = { x: -16, y: -8 };
      frontElbow = { x: 20, y: -134 };
      frontHand = { x: 28, y: -160 };
      backElbow = { x: -20, y: -134 };
      backHand = { x: -28, y: -160 };
    } else if (!f.grounded) {
      // Athletic airborne tuck
      const rising = f.vy < 0;
      torsoLean = rising ? 11 : 6;
      hipY = -66;
      shoulderX = torsoLean;
      shoulderY = -117;
      frontKnee = { x: rising ? 24 : 18, y: rising ? -46 : -38 };
      frontFoot = { x: rising ? 8 : 16, y: rising ? -20 : -8 };
      backKnee = { x: rising ? -6 : -14, y: rising ? -38 : -36 };
      backFoot = { x: rising ? -26 : -24, y: rising ? -14 : -10 };
      frontElbow = { x: shoulderX + 18, y: shoulderY + (rising ? 2 : 12) };
      frontHand = { x: shoulderX + 32, y: shoulderY + (rising ? -14 : 2) };
      backElbow = { x: shoulderX - 18, y: shoulderY + (rising ? 10 : 0) };
      backHand = { x: shoulderX - 28, y: shoulderY + (rising ? 24 : -14) };
    } else if (walking) {
      const s = Math.sin(f.walkPhase);
      const liftF = Math.max(0, Math.cos(f.walkPhase)) * 13;
      const liftB = Math.max(0, -Math.cos(f.walkPhase)) * 13;
      frontFoot = { x: s * 24 + 2, y: -4 - liftF };
      frontKnee = { x: s * 16 + 9, y: -33 - liftF * 0.55 };
      backFoot = { x: -s * 24 + 2, y: -4 - liftB };
      backKnee = { x: -s * 16 + 9, y: -33 - liftB * 0.55 };

      const guardBob = Math.sin(f.walkPhase * 2) * 3;
      frontElbow = { x: shoulderX + 16 - s * 4, y: shoulderY + 17 + guardBob };
      frontHand = { x: shoulderX + 34 - s * 5, y: shoulderY + 4 + guardBob };
      backElbow = { x: shoulderX - 11 + s * 4, y: shoulderY + 19 - guardBob };
      backHand = { x: shoulderX + 13 + s * 5, y: shoulderY + 10 - guardBob };
    }

    const headX = shoulderX + torsoLean * 0.16;
    const headY = shoulderY - 22;
    const headR = 18;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(f.x, f.y);
    if (f.knockedOut) {
      ctx.translate(0, -14);
      ctx.rotate(f.koAngle);
      ctx.translate(0, 14);
    }
    ctx.scale(dir * f.scaleX, f.scaleY);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Flowing headband tail behind crown
    if (!isGhost) {
      const wave1 = Math.sin(f.ribbonPhase) * 6;
      const wave2 = Math.cos(f.ribbonPhase * 1.15) * 9;
      const trailDrag = Math.min(24, Math.abs(f.vx) * 0.036);
      const knotX = headX - headR * 0.88;
      const knotY = headY - 4;

      ctx.strokeStyle = overrideColor || f.team.ribbon;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(knotX, knotY);
      ctx.quadraticCurveTo(
        knotX - 16 - trailDrag * 0.5,
        knotY - 5 + wave1,
        knotX - 31 - trailDrag,
        knotY - 2 + wave2
      );
      ctx.stroke();

      // Player 2 gets a subtle twin-tail band for instant silhouette clarity
      if (f.id === 1) {
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(knotX, knotY + 2);
        ctx.quadraticCurveTo(
          knotX - 14 - trailDrag * 0.45,
          knotY + 7 - wave1 * 0.7,
          knotX - 25 - trailDrag * 0.85,
          knotY + 11 + wave2 * 0.65
        );
        ctx.stroke();
      }
    }

    // Back leg
    ctx.strokeStyle = backColor;
    ctx.lineWidth = 9.2;
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(backKnee.x, backKnee.y);
    ctx.lineTo(backFoot.x, backFoot.y);
    ctx.stroke();

    // Back arm
    ctx.lineWidth = 8.4;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(backElbow.x, backElbow.y);
    ctx.lineTo(backHand.x, backHand.y);
    ctx.stroke();
    ctx.fillStyle = backColor;
    ctx.beginPath();
    ctx.arc(backHand.x, backHand.y, 6.2, 0, Math.PI * 2);
    ctx.fill();

    // Torso
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 10.6;
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(shoulderX, shoulderY);
    ctx.stroke();

    // Front leg
    ctx.lineWidth = 9.4;
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(frontKnee.x, frontKnee.y);
    ctx.lineTo(frontFoot.x, frontFoot.y);
    ctx.stroke();

    // Head circle
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.arc(headX, headY, headR, 0, Math.PI * 2);
    ctx.fill();

    // Crisp headband stripe & focused eye cue for clear facing direction
    if (!isGhost && !overrideColor) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(headX, headY, headR, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(headX - headR, headY - 7.5, headR * 2, 4.4);
      ctx.restore();

      if (f.knockedOut) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.4;
        const ex = headX + 7;
        const ey = headY + 2;
        ctx.beginPath();
        ctx.moveTo(ex - 3.2, ey - 3.2);
        ctx.lineTo(ex + 3.2, ey + 3.2);
        ctx.moveTo(ex + 3.2, ey - 3.2);
        ctx.lineTo(ex - 3.2, ey + 3.2);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(headX + 7.5, headY + 1.5, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Punch windup star telegraph on cocked fist
    if (showGlint) {
      drawSparkStar(frontHand.x - 4, frontHand.y, 13, 4.2, '#F59E0B');
      drawSparkStar(frontHand.x - 4, frontHand.y, 7, 2.2, '#FFFBEB');
    }

    // Active dash-punch motion flare behind fist
    if (showThrust) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.36)';
      ctx.beginPath();
      ctx.moveTo(frontHand.x + 18, frontHand.y);
      ctx.lineTo(shoulderX + 20, frontHand.y - 16);
      ctx.lineTo(shoulderX + 34, frontHand.y);
      ctx.lineTo(shoulderX + 20, frontHand.y + 16);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(shoulderX + 14, frontHand.y - 9);
      ctx.lineTo(frontHand.x + 6, frontHand.y - 2);
      ctx.moveTo(shoulderX + 14, frontHand.y + 9);
      ctx.lineTo(frontHand.x + 6, frontHand.y + 2);
      ctx.stroke();
    }

    // Front arm & fist circle
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 9.2;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(frontElbow.x, frontElbow.y);
    ctx.lineTo(frontHand.x, frontHand.y);
    ctx.stroke();

    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.arc(frontHand.x, frontHand.y, frontFistR, 0, Math.PI * 2);
    ctx.fill();

    if (showThrust && !overrideColor) {
      ctx.strokeStyle = '#FFFBEB';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(frontHand.x, frontHand.y, frontFistR + 1.5, -0.9, 0.9);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawFighterTag(f) {
    if (state.mode === STATES.TITLE || f.knockedOut) return;
    const tagY = f.y - 174;
    ctx.save();
    ctx.font = "800 15px 'Barlow Condensed', 'Arial Narrow', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = f.team.secondary;
    ctx.fillText(f.team.tag, f.x, tagY);

    ctx.beginPath();
    ctx.moveTo(f.x - 4.5, tagY + 9);
    ctx.lineTo(f.x + 4.5, tagY + 9);
    ctx.lineTo(f.x, tagY + 14.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawSparkStar(cx, cy, outerR, innerR, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    const spikes = 4;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (i * Math.PI) / spikes;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawEffects() {
    // Ground dust puffs
    for (let i = 0; i < dusts.length; i++) {
      const d = dusts[i];
      const t = d.life / d.maxLife;
      ctx.fillStyle = `rgba(255, 252, 245, ${((1 - t) * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.radius * (0.7 + t * 0.85), 0, Math.PI * 2);
      ctx.fill();
    }

    // Impact shockwave rings
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      const t = r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - t, 3);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.75);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius + (r.maxRadius - r.radius) * ease, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Hit spark streaks
    ctx.lineCap = 'round';
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const t = s.life / s.maxLife;
      const speed = Math.hypot(s.vx, s.vy) || 1;
      const nx = s.vx / speed;
      const ny = s.vy / speed;
      const len = s.length * (1 - t * 0.55);
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = s.width * (1 - t * 0.65);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - nx * len, s.y - ny * len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Floating combat popups (-10, CLASH!, KO!)
    for (let i = 0; i < popups.length; i++) {
      const p = popups[i];
      const t = p.life / p.maxLife;
      const alpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
      const popScale = t < 0.14 ? 0.72 + (t / 0.14) * 0.36 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(p.x, p.y);
      ctx.scale(popScale, popScale);
      ctx.font = `italic 800 ${p.size}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
  }

  function render() {
    ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);

    const shakeX = state.shakeMag > 0 ? (Math.random() - 0.5) * 2 * state.shakeMag : 0;
    const shakeY = state.shakeMag > 0 ? (Math.random() - 0.5) * 2 * state.shakeMag : 0;

    ctx.translate(viewport.offsetX + shakeX * viewport.scale, viewport.offsetY + shakeY * viewport.scale);
    ctx.scale(viewport.scale, viewport.scale);

    drawArenaBackdrop();

    // Shadows underneath both stick men
    drawShadow(fighters[0]);
    drawShadow(fighters[1]);

    // Afterimages behind live silhouettes
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      for (let g = 0; g < f.afterimages.length; g++) {
        const ghost = f.afterimages[g];
        const ghostProxy = {
          id: f.id,
          team: f.team,
          x: ghost.x,
          y: ghost.y,
          facing: ghost.facing,
          scaleX: 1.12,
          scaleY: 0.92,
          knockedOut: false,
          hitstunTimer: 0
        };
        drawStickPose(ghostProxy, f.team.highlight, ghost.alpha, true);
      }
    }

    // Draw attacking fighter in front for punch readability
    const order = isPunchActive(fighters[0]) && !isPunchActive(fighters[1])
      ? [fighters[1], fighters[0]]
      : [fighters[0], fighters[1]];

    for (let i = 0; i < order.length; i++) {
      const f = order[i];
      const flash = f.flashTimer > 0 ? '#FFFFFF' : null;
      drawStickPose(f, flash, 1, false);
      drawFighterTag(f);
    }

    drawEffects();
  }

  // Input handling — Keyboard (edge-triggered)
  const heldKeys = new Set();

  function setKeyboardPadHighlight(playerIndex, action, active) {
    for (let i = 0; i < padButtons.length; i++) {
      const btn = padButtons[i];
      if (Number(btn.dataset.player) === playerIndex && btn.dataset.action === action) {
        btn.classList.toggle('is-pressed', active || btn._pointers.size > 0);
      }
    }
  }

  function handleKeyDown(e) {
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (heldKeys.has(code) || e.repeat) return;
    heldKeys.add(code);
    audio.unlock();

    if (code === 'KeyM') {
      audio.toggleMute();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (!iosInstallModalEl.classList.contains('hidden')) {
        iosInstallModalEl.classList.add('hidden');
        return;
      }
      if (state.mode === STATES.PAUSED) {
        resumeMatch();
      } else if (state.mode === STATES.PLAYING || state.mode === STATES.INTRO) {
        pauseMatch(false);
      }
      return;
    }

    if (code === 'Enter' || code === 'Space') {
      if (state.mode === STATES.TITLE && iosInstallModalEl.classList.contains('hidden')) {
        startMatch();
      } else if (state.mode === STATES.MATCH_OVER && state.matchOverGuard <= 0) {
        startMatch();
      } else if (state.mode === STATES.PAUSED && !state.autoPausedByPortrait) {
        resumeMatch();
      }
      return;
    }

    if (code === 'KeyW') {
      setKeyboardPadHighlight(0, 'jump', true);
      queueAction(0, 'jump');
    } else if (code === 'KeyS') {
      setKeyboardPadHighlight(0, 'punch', true);
      queueAction(0, 'punch');
    } else if (code === 'ArrowUp') {
      setKeyboardPadHighlight(1, 'jump', true);
      queueAction(1, 'jump');
    } else if (code === 'ArrowDown') {
      setKeyboardPadHighlight(1, 'punch', true);
      queueAction(1, 'punch');
    }
  }

  function handleKeyUp(e) {
    const code = e.code;
    heldKeys.delete(code);
    if (code === 'KeyW') setKeyboardPadHighlight(0, 'jump', false);
    else if (code === 'KeyS') setKeyboardPadHighlight(0, 'punch', false);
    else if (code === 'ArrowUp') setKeyboardPadHighlight(1, 'jump', false);
    else if (code === 'ArrowDown') setKeyboardPadHighlight(1, 'punch', false);
  }

  function clearActivePadVisuals() {
    heldKeys.clear();
    padButtons.forEach((btn) => {
      if (btn._pointers) btn._pointers.clear();
      btn.classList.remove('is-pressed');
    });
  }

  // Input handling — Independent simultaneous multi-touch via Pointer Events
  padButtons.forEach((btn) => {
    btn._pointers = new Set();
    const playerIndex = Number(btn.dataset.player);
    const action = btn.dataset.action;

    const releasePointer = (e) => {
      if (!btn._pointers.has(e.pointerId)) return;
      btn._pointers.delete(e.pointerId);
      if (btn._pointers.size === 0) {
        btn.classList.remove('is-pressed');
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audio.unlock();
      if (btn._pointers.has(e.pointerId)) return;
      btn._pointers.add(e.pointerId);
      btn.classList.add('is-pressed');
      if (typeof btn.setPointerCapture === 'function') {
        try {
          btn.setPointerCapture(e.pointerId);
        } catch (_) {
          // Safe fallback if synthetic pointer event cannot be captured
        }
      }
      queueAction(playerIndex, action);
    });

    btn.addEventListener('pointerup', releasePointer);
    btn.addEventListener('pointercancel', releasePointer);
    btn.addEventListener('lostpointercapture', releasePointer);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // Wire menu & utility buttons
  playBtn.addEventListener('click', startMatch);
  rematchBtn.addEventListener('click', startMatch);
  winnerTitleBtn.addEventListener('click', enterTitleScreen);
  hudPauseBtn.addEventListener('click', () => pauseMatch(false));
  resumeBtn.addEventListener('click', resumeMatch);
  pauseRestartBtn.addEventListener('click', startMatch);
  pauseTitleBtn.addEventListener('click', enterTitleScreen);
  iosInstallCloseBtn.addEventListener('click', () => iosInstallModalEl.classList.add('hidden'));

  muteButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.unlock();
      audio.toggleMute();
    });
  });

  fullscreenButtons.forEach((btn) => {
    btn.addEventListener('click', toggleFullscreen);
  });

  document.addEventListener('fullscreenchange', syncFullscreenUI);
  document.addEventListener('webkitfullscreenchange', syncFullscreenUI);

  window.addEventListener('keydown', handleKeyDown, { passive: false });
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', () => {
    clearActivePadVisuals();
    if (state.mode === STATES.PLAYING) {
      pauseMatch(false);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearActivePadVisuals();
      if (state.mode === STATES.PLAYING) {
        pauseMatch(false);
      }
    }
  });

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => {
    window.setTimeout(resizeCanvas, 80);
  });

  // Pause automatically if player rotates a phone to portrait mid-match
  function handleOrientationGuard(e) {
    if (e.matches) {
      if (state.mode === STATES.PLAYING || state.mode === STATES.INTRO) {
        pauseMatch(true);
      }
    } else if (state.mode === STATES.PAUSED && state.autoPausedByPortrait) {
      resumeMatch();
    }
  }

  if (typeof portraitMedia.addEventListener === 'function') {
    portraitMedia.addEventListener('change', handleOrientationGuard);
  }

  // Prevent browser drag/context clutter over arena
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // PWA install prompt & offline banner
  let deferredInstallPrompt = null;

  function isStandaloneMode() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.navigator.standalone === true
    );
  }

  function isNativeCapacitor() {
    return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }

  function isIOSBrowser() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }

  function refreshInstallButton() {
    if (isStandaloneMode() || isNativeCapacitor()) {
      installBtn.classList.add('hidden');
      return;
    }
    const canOffer = Boolean(deferredInstallPrompt) || isIOSBrowser();
    installBtn.classList.toggle('hidden', !canOffer);
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    refreshInstallButton();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    refreshInstallButton();
  });

  installBtn.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch (_) {
        // Ignore prompt dismissal errors
      }
      deferredInstallPrompt = null;
      refreshInstallButton();
    } else if (isIOSBrowser()) {
      iosInstallModalEl.classList.remove('hidden');
    }
  });

  function syncOnlineStatus() {
    offlineBannerEl.classList.toggle('hidden', navigator.onLine !== false);
  }

  window.addEventListener('online', syncOnlineStatus);
  window.addEventListener('offline', syncOnlineStatus);

  if ('serviceWorker' in navigator && !isNativeCapacitor()) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
        // Ignore registration failure on unsupported local origins
      });
    });
  }

  // Main fixed-clamped animation loop
  let lastFrameTime = performance.now();

  function frame(now) {
    const rawDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    const dt = Math.max(0, Math.min(rawDt, 0.05));

    stepSimulation(dt);
    render();
    window.requestAnimationFrame(frame);
  }

  // Initial mount
  resizeCanvas();
  syncMuteUI();
  syncFullscreenUI();
  syncOnlineStatus();
  refreshInstallButton();
  syncHealthUI(true);
  syncRoundsUI();
  syncScreenVisibility();
  window.requestAnimationFrame(frame);
})();
