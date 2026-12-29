/* ==========================================================================
   Kinetic Centrifuge — game.js
   Organized into clear modules: Config, Audio, State, Entities, Input,
   Simulation, Renderer, HUD, and Main Loop.
   ========================================================================== */

(() => {
  "use strict";

  /* ------------------------------------------------------------------------
     1. Configuration & Constants
     ------------------------------------------------------------------------ */
  const SECTORS = [
    { name: "CYAN", color: "#22d3ee", glow: "rgba(34, 211, 238, 0.55)" },
    { name: "AMBER", color: "#fbbf24", glow: "rgba(251, 191, 36, 0.55)" },
    { name: "MAGENTA", color: "#f43f5e", glow: "rgba(244, 63, 94, 0.55)" },
    { name: "EMERALD", color: "#34d399", glow: "rgba(52, 211, 153, 0.55)" },
  ];

  const WILD_COLOR = {
    name: "PLASMA",
    color: "#ffffff",
    glow: "rgba(255, 255, 255, 0.85)",
  };

  const CONFIG = {
    maxIntegrity: 4,
    baseRotationSpeed: 3.4, // rad/s
    boostMultiplier: 1.75,
    baseSpawnInterval: 1.45, // seconds
    minSpawnInterval: 0.52,
    baseRadialSpeed: 68, // logical px/s
    radialAccelBase: 90, // centrifugal push scaling
    storageKey: "kinetic_centrifuge_best_v1",
    twoPi: Math.PI * 2,
  };

  /* ------------------------------------------------------------------------
     2. DOM References
     ------------------------------------------------------------------------ */
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const ui = {
    timer: document.getElementById("hudTimer"),
    momentum: document.getElementById("hudMomentum"),
    momentumBar: document.getElementById("momentumBar"),
    ores: document.getElementById("hudOres"),
    score: document.getElementById("hudScore"),
    best: document.getElementById("hudBest"),
    combo: document.getElementById("hudCombo"),
    rpm: document.getElementById("hudRpm"),
    integrity: document.getElementById("hudIntegrity"),
    btnAudio: document.getElementById("btnAudio"),
    btnPause: document.getElementById("btnPause"),
    btnStart: document.getElementById("btnStart"),
    btnResume: document.getElementById("btnResume"),
    btnRestartFromPause: document.getElementById("btnRestartFromPause"),
    btnRestart: document.getElementById("btnRestart"),
    menuOverlay: document.getElementById("menuOverlay"),
    pauseOverlay: document.getElementById("pauseOverlay"),
    gameOverOverlay: document.getElementById("gameOverOverlay"),
    finalScore: document.getElementById("finalScore"),
    finalBest: document.getElementById("finalBest"),
    finalCaptured: document.getElementById("finalCaptured"),
    finalMaxCombo: document.getElementById("finalMaxCombo"),
    touchLeft: document.getElementById("touchLeft"),
    touchRight: document.getElementById("touchRight"),
    touchBoost: document.getElementById("touchBoost"),
  };

  /* ------------------------------------------------------------------------
     3. Procedural Web Audio Synthesizer
     ------------------------------------------------------------------------ */
  const Sound = {
    ctx: null,
    enabled: true,

    ensure() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },

    playTone(freq, duration, type = "sine", volume = 0.08, slideTo = null) {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration);
    },

    capture(combo) {
      const pitch = Math.min(920, 340 + combo * 36);
      this.playTone(pitch, 0.14, "triangle", 0.09, pitch * 1.35);
    },

    wild() {
      this.playTone(520, 0.12, "sine", 0.09, 880);
      setTimeout(() => this.playTone(760, 0.18, "triangle", 0.07, 1180), 60);
    },

    breach() {
      this.playTone(170, 0.24, "sawtooth", 0.09, 62);
    },
  };

  /* ------------------------------------------------------------------------
     4. Game State & Viewport Metrics
     ------------------------------------------------------------------------ */
  const view = {
    width: 800,
    height: 600,
    dpr: 1,
    cx: 400,
    cy: 300,
    ringRadius: 210,
    ringThickness: 18,
  };

  const state = {
    mode: "menu", // "menu" | "playing" | "paused" | "gameover"
    score: 0,
    best: loadBestScore(),
    combo: 1,
    maxCombo: 1,
    captured: 0,
    integrity: CONFIG.maxIntegrity,
    elapsed: 0,

    // Centrifuge rotor state
    ringAngle: 0,
    angularVelocity: 0,
    idleSpin: 0.25,
    rpmDisplay: 0,

    // Juice / FX
    shake: 0,
    flashColor: null,
    flashAlpha: 0,
    corePulse: 0,

    // Spawner
    spawnTimer: 0.6,

    // Entities
    cores: [],
    particles: [],
    pulses: [],
  };

  const input = {
    left: false,
    right: false,
    boost: false,
    pointerActive: false,
    pointerAngleOffset: 0,
    pointerLastAngle: 0,
  };

  function loadBestScore() {
    try {
      const saved = Number(localStorage.getItem(CONFIG.storageKey));
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      localStorage.setItem(CONFIG.storageKey, String(value));
    } catch {
      // Ignore storage restrictions
    }
  }

  /* ------------------------------------------------------------------------
     5. Responsive Canvas Sizing
     ------------------------------------------------------------------------ */
  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.width = Math.max(200, Math.floor(rect.width));
    view.height = Math.max(200, Math.floor(rect.height));
    view.dpr = dpr;
    view.cx = view.width / 2;
    view.cy = view.height / 2;
    view.ringRadius = Math.max(92, Math.min(view.width, view.height) * 0.37);
    view.ringThickness = Math.max(12, Math.min(22, view.ringRadius * 0.085));

    canvas.width = Math.floor(view.width * dpr);
    canvas.height = Math.floor(view.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* ------------------------------------------------------------------------
     6. Entity Helpers
     ------------------------------------------------------------------------ */
  function normalizeAngle(a) {
    let angle = a % CONFIG.twoPi;
    if (angle < 0) angle += CONFIG.twoPi;
    return angle;
  }

  function spawnCore() {
    const isWild = state.elapsed > 8 && Math.random() < 0.09;
    const sectorIndex = isWild ? -1 : Math.floor(Math.random() * SECTORS.length);
    const angle = Math.random() * CONFIG.twoPi;
    const difficulty = Math.min(1, state.elapsed / 95);
    const speedBoost = 1 + difficulty * 0.65;

    state.cores.push({
      angle,
      angularDrift: (Math.random() - 0.5) * (0.45 + difficulty * 0.35),
      radius: 18,
      radialSpeed: CONFIG.baseRadialSpeed * speedBoost * (0.9 + Math.random() * 0.25),
      size: isWild ? 11 : 9.5,
      sectorIndex,
      isWild,
      trail: [],
    });

    state.corePulse = 1;
  }

  function spawnBurst(x, y, color, count = 16, speedMin = 60, speedMax = 210) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * CONFIG.twoPi;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      state.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        size: 2 + Math.random() * 3.5,
        color,
      });
    }
  }

  function spawnPulse(radius, color, lineWidth = 4) {
    state.pulses.push({
      radius,
      maxRadius: radius + view.ringRadius * 0.28,
      color,
      alpha: 0.85,
      lineWidth,
    });
  }

  /* ------------------------------------------------------------------------
     7. Core Game Actions (Start / Pause / Restart / End)
     ------------------------------------------------------------------------ */
  function resetState() {
    state.score = 0;
    state.combo = 1;
    state.maxCombo = 1;
    state.captured = 0;
    state.integrity = CONFIG.maxIntegrity;
    state.elapsed = 0;
    state.ringAngle = 0;
    state.angularVelocity = 0;
    state.rpmDisplay = 0;
    state.shake = 0;
    state.flashAlpha = 0;
    state.corePulse = 0;
    state.spawnTimer = 0.55;
    state.cores = [];
    state.particles = [];
    state.pulses = [];
    updateHUD();
  }

  function setMode(mode) {
    state.mode = mode;
    ui.menuOverlay.classList.toggle("hidden", mode !== "menu");
    ui.pauseOverlay.classList.toggle("hidden", mode !== "paused");
    ui.gameOverOverlay.classList.toggle("hidden", mode !== "gameover");
    ui.btnPause.disabled = mode !== "playing" && mode !== "paused";
    ui.btnPause.textContent = mode === "paused" ? "▶" : "⏸";
  }

  function startGame() {
    Sound.ensure();
    resetState();
    setMode("playing");
  }

  function togglePause() {
    if (state.mode === "playing") {
      setMode("paused");
    } else if (state.mode === "paused") {
      setMode("playing");
    }
  }

  function triggerGameOver() {
    setMode("gameover");
    if (state.score > state.best) {
      state.best = state.score;
      saveBestScore(state.best);
    }
    ui.finalScore.textContent = String(state.score);
    ui.finalBest.textContent = String(state.best);
    ui.finalCaptured.textContent = String(state.captured);
    ui.finalMaxCombo.textContent = `x${state.maxCombo}`;
    updateHUD();
  }

  /* ------------------------------------------------------------------------
     8. HUD Sync
     ------------------------------------------------------------------------ */
  function formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const mins = String(Math.floor(total / 60)).padStart(2, "0");
    const secs = String(total % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  function updateHUD() {
    const momentumPct = Math.min(100, Math.round((state.rpmDisplay / 360) * 100));
    if (ui.timer) ui.timer.textContent = formatTime(state.elapsed);
    if (ui.momentum) ui.momentum.textContent = `${momentumPct}%`;
    if (ui.momentumBar) ui.momentumBar.style.width = `${momentumPct}%`;
    if (ui.ores) ui.ores.textContent = String(state.captured);
    ui.score.textContent = String(state.score);
    ui.best.textContent = String(state.best);
    ui.combo.textContent = `x${state.combo}`;
    ui.rpm.textContent = String(Math.round(state.rpmDisplay));

    const pips = ui.integrity.querySelectorAll(".pip");
    pips.forEach((pip, idx) => {
      const active = idx < state.integrity;
      pip.classList.toggle("active", active && state.integrity > 1);
      pip.classList.toggle("low", active && state.integrity === 1);
    });
  }

  /* ------------------------------------------------------------------------
     9. Simulation / Physics Update
     ------------------------------------------------------------------------ */
  function getSectorAtAngle(worldAngle) {
    const localAngle = normalizeAngle(worldAngle - state.ringAngle);
    const arcSpan = CONFIG.twoPi / SECTORS.length;
    return Math.floor(localAngle / arcSpan) % SECTORS.length;
  }

  function update(dt) {
    if (state.mode === "menu") {
      state.ringAngle = normalizeAngle(state.ringAngle + state.idleSpin * dt);
      state.corePulse = Math.max(0, state.corePulse - dt * 2.5);
      return;
    }

    if (state.mode !== "playing") {
      return;
    }

    state.elapsed += dt;

    // 1) Ring rotation physics
    const direction = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const boostFactor = input.boost ? CONFIG.boostMultiplier : 1;
    const targetVel = direction * CONFIG.baseRotationSpeed * boostFactor;

    if (!input.pointerActive) {
      const accel = direction !== 0 ? 18 : 10;
      state.angularVelocity += (targetVel - state.angularVelocity) * Math.min(1, accel * dt);
      state.ringAngle = normalizeAngle(state.ringAngle + state.angularVelocity * dt);
    } else {
      // Smoothly decay angular velocity reading when pointer stops moving
      state.angularVelocity *= Math.max(0, 1 - dt * 6);
    }

    const rpmTarget = Math.min(999, Math.abs(state.angularVelocity) * 60 + (input.boost ? 120 : 0));
    state.rpmDisplay += (rpmTarget - state.rpmDisplay) * Math.min(1, dt * 8);

    // 2) Spawning
    const difficulty = Math.min(1, state.elapsed / 95);
    const spawnInterval =
      CONFIG.baseSpawnInterval - (CONFIG.baseSpawnInterval - CONFIG.minSpawnInterval) * difficulty;

    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnCore();
      state.spawnTimer = spawnInterval;
    }

    // 3) Update Isotope Cores with centrifugal outward acceleration
    const omegaSq = Math.min(12, state.angularVelocity * state.angularVelocity);
    const catchRadius = view.ringRadius - view.ringThickness * 0.65;

    for (let i = state.cores.length - 1; i >= 0; i--) {
      const core = state.cores[i];
      const normR = core.radius / view.ringRadius;
      const centrifugalAccel =
        (CONFIG.radialAccelBase + omegaSq * 14 + (input.boost ? 75 : 0)) * (0.35 + normR);

      core.radialSpeed += centrifugalAccel * dt;
      core.radius += core.radialSpeed * dt;
      core.angle = normalizeAngle(core.angle + core.angularDrift * dt);

      const x = view.cx + Math.cos(core.angle) * core.radius;
      const y = view.cy + Math.sin(core.angle) * core.radius;

      core.trail.push({ x, y });
      if (core.trail.length > 10) core.trail.shift();

      if (core.radius >= catchRadius) {
        const hitSector = getSectorAtAngle(core.angle);
        const isMatch = core.isWild || hitSector === core.sectorIndex;
        const hitColor = core.isWild ? WILD_COLOR.color : SECTORS[core.sectorIndex].color;

        if (isMatch) {
          const boostBonus = input.boost ? 1.5 : 1;
          const basePts = core.isWild ? 250 : 100;
          state.score += Math.round(basePts * state.combo * boostBonus);
          state.captured += 1;
          state.combo = Math.min(12, state.combo + 1);
          if (state.combo > state.maxCombo) state.maxCombo = state.combo;

          if (core.isWild && state.integrity < CONFIG.maxIntegrity) {
            state.integrity += 1;
            Sound.wild();
          } else {
            Sound.capture(state.combo);
          }

          spawnBurst(x, y, hitColor, core.isWild ? 24 : 14);
          spawnPulse(view.ringRadius, hitColor, core.isWild ? 6 : 3.5);
          state.shake = Math.min(8, state.shake + (core.isWild ? 4 : 1.5));
        } else {
          state.integrity -= 1;
          state.combo = 1;
          state.shake = 10;
          state.flashColor = "#f43f5e";
          state.flashAlpha = 0.28;
          Sound.breach();
          spawnBurst(x, y, "#f43f5e", 22, 80, 260);
          spawnPulse(view.ringRadius, "#f43f5e", 6);

          if (state.integrity <= 0) {
            state.cores.splice(i, 1);
            updateHUD();
            triggerGameOver();
            return;
          }
        }

        state.cores.splice(i, 1);
        if (state.score > state.best) {
          state.best = state.score;
          saveBestScore(state.best);
        }
        updateHUD();
      }
    }

    // 4) Particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }

    // 5) Pulses
    for (let i = state.pulses.length - 1; i >= 0; i--) {
      const pulse = state.pulses[i];
      pulse.radius += (pulse.maxRadius - pulse.radius) * Math.min(1, dt * 7);
      pulse.alpha -= dt * 2.4;
      if (pulse.alpha <= 0) {
        state.pulses.splice(i, 1);
      }
    }

    // 6) Screen FX decay
    state.shake = Math.max(0, state.shake - dt * 28);
    state.flashAlpha = Math.max(0, state.flashAlpha - dt * 1.1);
    state.corePulse = Math.max(0, state.corePulse - dt * 3.5);
    ui.rpm.textContent = String(Math.round(state.rpmDisplay));
    const liveMomentumPct = Math.min(100, Math.round((state.rpmDisplay / 360) * 100));
    if (ui.timer) ui.timer.textContent = formatTime(state.elapsed);
    if (ui.momentum) ui.momentum.textContent = `${liveMomentumPct}%`;
    if (ui.momentumBar) ui.momentumBar.style.width = `${liveMomentumPct}%`;
  }

  /* ------------------------------------------------------------------------
     10. Canvas Renderer
     ------------------------------------------------------------------------ */
  function render() {
    ctx.clearRect(0, 0, view.width, view.height);

    ctx.save();
    if (state.shake > 0.2) {
      const sx = (Math.random() - 0.5) * state.shake * 1.6;
      const sy = (Math.random() - 0.5) * state.shake * 1.6;
      ctx.translate(sx, sy);
    }

    drawChamberBackground();
    drawPulses();
    drawCentrifugeRing();
    drawEmitterCore();
    drawCores();
    drawParticles();

    ctx.restore();

    if (state.flashAlpha > 0.01 && state.flashColor) {
      ctx.fillStyle = state.flashColor;
      ctx.globalAlpha = state.flashAlpha;
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.globalAlpha = 1;
    }
  }

  function drawChamberBackground() {
    const { cx, cy, ringRadius } = view;

    // Subtle radial chamber glow
    const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, ringRadius * 1.45);
    grad.addColorStop(0, "rgba(34, 211, 238, 0.14)");
    grad.addColorStop(0.55, "rgba(15, 25, 48, 0.18)");
    grad.addColorStop(1, "rgba(6, 9, 17, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius * 1.45, 0, CONFIG.twoPi);
    ctx.fill();

    // Concentric guide rings
    ctx.strokeStyle = "rgba(120, 175, 255, 0.09)";
    ctx.lineWidth = 1;
    for (const ratio of [0.32, 0.56, 0.78, 1.12]) {
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius * ratio, 0, CONFIG.twoPi);
      ctx.stroke();
    }

    // Slowly rotating turbine crosshair behind the chamber
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.ringAngle * 0.35);
    ctx.strokeStyle = "rgba(120, 175, 255, 0.08)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 8; i++) {
      const a = (i * CONFIG.twoPi) / 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 26, Math.sin(a) * 26);
      ctx.lineTo(Math.cos(a) * ringRadius * 0.94, Math.sin(a) * ringRadius * 0.94);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCentrifugeRing() {
    const { cx, cy, ringRadius, ringThickness } = view;
    const arcSpan = CONFIG.twoPi / SECTORS.length;
    const gap = 0.055;

    ctx.lineCap = "round";
    ctx.lineWidth = ringThickness;

    SECTORS.forEach((sector, index) => {
      const start = state.ringAngle + index * arcSpan + gap;
      const end = state.ringAngle + (index + 1) * arcSpan - gap;

      ctx.save();
      ctx.strokeStyle = sector.color;
      ctx.shadowColor = sector.glow;
      ctx.shadowBlur = input.boost ? 22 : 12;
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius, start, end);
      ctx.stroke();
      ctx.restore();
    });

    // Outer metallic housing ring
    ctx.strokeStyle = "rgba(232, 241, 255, 0.16)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius + ringThickness * 0.78, 0, CONFIG.twoPi);
    ctx.stroke();
  }

  function drawEmitterCore() {
    const { cx, cy } = view;
    const baseR = 20 + state.corePulse * 6 + (input.boost ? 3 : 0);

    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, baseR * 1.9);
    grad.addColorStop(0, input.boost ? "rgba(251, 191, 36, 0.95)" : "rgba(232, 241, 255, 0.9)");
    grad.addColorStop(0.45, input.boost ? "rgba(251, 191, 36, 0.4)" : "rgba(34, 211, 238, 0.4)");
    grad.addColorStop(1, "rgba(34, 211, 238, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 1.9, 0, CONFIG.twoPi);
    ctx.fill();

    ctx.fillStyle = "#0b1324";
    ctx.strokeStyle = input.boost ? "#fbbf24" : "#22d3ee";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 0.72, 0, CONFIG.twoPi);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawCores() {
    state.cores.forEach((core) => {
      const palette = core.isWild ? WILD_COLOR : SECTORS[core.sectorIndex];
      const x = view.cx + Math.cos(core.angle) * core.radius;
      const y = view.cy + Math.sin(core.angle) * core.radius;

      // Motion trail
      if (core.trail.length > 1) {
        ctx.save();
        ctx.strokeStyle = palette.color;
        ctx.lineCap = "round";
        for (let i = 1; i < core.trail.length; i++) {
          const prev = core.trail[i - 1];
          const curr = core.trail[i];
          const t = i / core.trail.length;
          ctx.globalAlpha = t * 0.42;
          ctx.lineWidth = core.size * t * 1.1;
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Core orb
      ctx.save();
      ctx.fillStyle = palette.color;
      ctx.shadowColor = palette.glow;
      ctx.shadowBlur = core.isWild ? 22 : 14;
      ctx.beginPath();
      ctx.arc(x, y, core.size, 0, CONFIG.twoPi);
      ctx.fill();

      // Inner specular highlight
      ctx.fillStyle = core.isWild ? "#fbbf24" : "rgba(255, 255, 255, 0.75)";
      ctx.beginPath();
      ctx.arc(x - core.size * 0.25, y - core.size * 0.25, core.size * 0.32, 0, CONFIG.twoPi);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawParticles() {
    state.particles.forEach((p) => {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, CONFIG.twoPi);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawPulses() {
    state.pulses.forEach((pulse) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pulse.alpha);
      ctx.strokeStyle = pulse.color;
      ctx.lineWidth = pulse.lineWidth;
      ctx.beginPath();
      ctx.arc(view.cx, view.cy, pulse.radius, 0, CONFIG.twoPi);
      ctx.stroke();
      ctx.restore();
    });
  }

  /* ------------------------------------------------------------------------
     11. Input Handlers (Keyboard, Pointer Drag, Touch Buttons)
     ------------------------------------------------------------------------ */
  function bindEvents() {
    window.addEventListener("resize", resizeCanvas);

    window.addEventListener("keydown", (e) => {
      if (["ArrowLeft", "ArrowRight", "Space", " "].includes(e.key)) {
        e.preventDefault();
      }
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") input.left = true;
      if (k === "arrowright" || k === "d") input.right = true;
      if (k === " " || k === "shift") input.boost = true;
      if ((k === "p" || k === "escape") && (state.mode === "playing" || state.mode === "paused")) {
        togglePause();
      }
      if (k === "enter" && state.mode === "menu") {
        startGame();
      }
    });

    window.addEventListener("keyup", (e) => {
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") input.left = false;
      if (k === "arrowright" || k === "d") input.right = false;
      if (k === " " || k === "shift") input.boost = false;
    });

    // Pointer drag to rotate ring directly
    const getPointerAngle = (e) => {
      const rect = canvas.getBoundingClientRect();
      return Math.atan2(e.clientY - rect.top - view.cy, e.clientX - rect.left - view.cx);
    };

    canvas.addEventListener("pointerdown", (e) => {
      if (state.mode !== "playing") return;
      input.pointerActive = true;
      const angle = getPointerAngle(e);
      input.pointerLastAngle = angle;
      input.pointerAngleOffset = state.ringAngle - angle;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!input.pointerActive || state.mode !== "playing") return;
      const angle = getPointerAngle(e);
      let delta = angle - input.pointerLastAngle;
      if (delta > Math.PI) delta -= CONFIG.twoPi;
      if (delta < -Math.PI) delta += CONFIG.twoPi;
      state.angularVelocity = delta * 55;
      input.pointerLastAngle = angle;
      state.ringAngle = normalizeAngle(angle + input.pointerAngleOffset);
    });

    const endPointer = () => {
      input.pointerActive = false;
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);

    // UI buttons
    ui.btnStart.addEventListener("click", startGame);
    ui.btnPause.addEventListener("click", togglePause);
    ui.btnResume.addEventListener("click", togglePause);
    ui.btnRestart.addEventListener("click", startGame);
    ui.btnRestartFromPause.addEventListener("click", startGame);

    ui.btnAudio.addEventListener("click", () => {
      Sound.enabled = !Sound.enabled;
      ui.btnAudio.textContent = Sound.enabled ? "🔊" : "🔇";
    });

    // On-screen touch / mouse hold buttons
    const bindHold = (el, prop) => {
      const on = (e) => {
        e.preventDefault();
        input[prop] = true;
        el.classList.add("active");
      };
      const off = () => {
        input[prop] = false;
        el.classList.remove("active");
      };
      el.addEventListener("pointerdown", on);
      el.addEventListener("pointerup", off);
      el.addEventListener("pointerleave", off);
      el.addEventListener("pointercancel", off);
    };

    bindHold(ui.touchLeft, "left");
    bindHold(ui.touchRight, "right");
    bindHold(ui.touchBoost, "boost");
  }

  /* ------------------------------------------------------------------------
     12. Main Game Loop
     ------------------------------------------------------------------------ */
  let lastTime = 0;

  function frame(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.05, Math.max(0.001, (timestamp - lastTime) / 1000));
    lastTime = timestamp;

    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  function init() {
    resizeCanvas();
    bindEvents();
    updateHUD();
    setMode("menu");
    requestAnimationFrame(frame);
  }

  init();
})();
