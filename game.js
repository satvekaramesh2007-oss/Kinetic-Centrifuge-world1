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
    objective: document.getElementById("hudObjective"),
    score: document.getElementById("hudScore"),
    best: document.getElementById("hudBest"),
    combo: document.getElementById("hudCombo"),
    rpm: document.getElementById("hudRpm"),
    integrity: document.getElementById("hudIntegrity"),
    btnAudio: document.getElementById("btnAudio"),
    btnPause: document.getElementById("btnPause"),
    btnStart: document.getElementById("btnStart"),
    btnTutorial: document.getElementById("btnTutorial"),
    btnLevel2: document.getElementById("btnLevel2"),
    btnHowToPlay: document.getElementById("btnHowToPlay"),
    btnCloseHowTo: document.getElementById("btnCloseHowTo"),
    howToOverlay: document.getElementById("howToOverlay"),
    btnSoundSettings: document.getElementById("btnSoundSettings"),
    btnCloseSound: document.getElementById("btnCloseSound"),
    btnToggleSfx: document.getElementById("btnToggleSfx"),
    btnPauseSound: document.getElementById("btnPauseSound"),
    btnMainMenu: document.getElementById("btnMainMenu"),
    soundOverlay: document.getElementById("soundOverlay"),
    btnExitTutorial: document.getElementById("btnExitTutorial"),
    tutorialCard: document.getElementById("tutorialCard"),
    tutStepNum: document.getElementById("tutStepNum"),
    tutTitle: document.getElementById("tutTitle"),
    tutDesc: document.getElementById("tutDesc"),
    tutDots: document.getElementById("tutDots"),
    btnResume: document.getElementById("btnResume"),
    btnRestartFromPause: document.getElementById("btnRestartFromPause"),
    btnRestart: document.getElementById("btnRestart"),
    menuOverlay: document.getElementById("menuOverlay"),
    pauseOverlay: document.getElementById("pauseOverlay"),
    victoryOverlay: document.getElementById("victoryOverlay"),
    victoryScore: document.getElementById("victoryScore"),
    victoryOres: document.getElementById("victoryOres"),
    victoryTime: document.getElementById("victoryTime"),
    victoryCombo: document.getElementById("victoryCombo"),
    btnContinue: document.getElementById("btnContinue"),
    gameOverOverlay: document.getElementById("gameOverOverlay"),
    finalScore: document.getElementById("finalScore"),
    finalBest: document.getElementById("finalBest"),
    finalCaptured: document.getElementById("finalCaptured"),
    finalMaxCombo: document.getElementById("finalMaxCombo"),
    touchLeft: document.getElementById("touchLeft"),
    touchRight: document.getElementById("touchRight"),
    touchBoost: document.getElementById("touchBoost"),
    drumInspector: document.getElementById("drumInspector"),
    drumName: document.getElementById("drumName"),
    drumRotation: document.getElementById("drumRotation"),
    drumSpeed: document.getElementById("drumSpeed"),
    drumSpeedSlider: document.getElementById("drumSpeedSlider"),
    btnDrumCCW: document.getElementById("btnDrumCCW"),
    btnDrumStop: document.getElementById("btnDrumStop"),
    btnDrumCW: document.getElementById("btnDrumCW"),
    drumOresList: document.getElementById("drumOresList"),
    btnCloseInspector: document.getElementById("btnCloseInspector"),
  };

  /* ------------------------------------------------------------------------
     Interactive Density Drums with mixed ore colors & shapes
     ------------------------------------------------------------------------ */
  const ORE_SHAPES = ["circle", "diamond", "triangle", "hex"];

  function createDrumOres(count) {
    const ores = [];
    for (let i = 0; i < count; i++) {
      const sectorIdx = i % SECTORS.length;
      ores.push({
        sectorIdx,
        color: SECTORS[sectorIdx].color,
        name: SECTORS[sectorIdx].name,
        shape: ORE_SHAPES[i % ORE_SHAPES.length],
        rFrac: 0.22 + Math.random() * 0.56,
        localAngle: Math.random() * Math.PI * 2,
        drift: (Math.random() - 0.5) * 0.7,
        size: 4 + Math.random() * 2.5,
      });
    }
    return ores;
  }

  const drums = [
    { id: "drum-a", name: "DRUM A • WEST", x: 140, y: 420, radius: 44, angle: 0, rotSpeed: 0.85, ejectTimer: 1.8, flash: 0, stalled: false, ores: createDrumOres(10) },
    { id: "drum-b", name: "DRUM B • EAST", x: 660, y: 420, radius: 44, angle: 1.2, rotSpeed: -0.7, ejectTimer: 2.2, flash: 0, stalled: false, ores: createDrumOres(12) },
  ];
  let selectedDrumId = null;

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

    gearTick() {
      this.playTone(110, 0.05, "square", 0.025, 85);
    },

    separate() {
      this.playTone(460, 0.09, "sine", 0.05, 720);
    },

    windGust() {
      this.playTone(140, 0.45, "triangle", 0.03, 95);
    },

    ambientNode: null,
    ambientGain: null,
    startAmbient() {
      const ac = this.ensure();
      if (!ac || this.ambientNode) return;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(58, ac.currentTime);
      gain.gain.setValueAtTime(0.018, ac.currentTime);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      this.ambientNode = osc;
      this.ambientGain = gain;
    },
    setMuted(muted) {
      this.enabled = !muted;
      if (this.ambientGain && this.ctx) {
        this.ambientGain.gain.setValueAtTime(muted ? 0 : 0.018, this.ctx.currentTime);
      }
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
    momentum: 0, // 0..100 kinetic momentum meter

    // Juice / FX
    shake: 0,
    flashColor: null,
    flashAlpha: 0,
    transitionAlpha: 0,
    corePulse: 0,

    // Level & Tutorial Room state
    level: 0, // 0 = Endless, 1 = Tutorial Room, 2 = Dual-Sculpture Split Chamber
    tutorial: false,
    tutStep: 0, // 0..4 (4 = complete)
    levelTimeLeft: 90,
    levelTarget: 5,
    laneWestCollected: 0,
    laneEastCollected: 0,
    laneTarget: 6,

    // Spawner
    spawnTimer: 0.6,

    // Entities
    cores: [],
    particles: [],
    pulses: [],
    floatingTexts: [],
    sectorFlash: [0, 0, 0, 0],
  };

  const input = {
    left: false,
    right: false,
    up: false,
    down: false,
    boost: false,
    interact: false,
    pointerActive: false,
    pointerAngleOffset: 0,
    pointerLastAngle: 0,
    hoverMechanism: null,
  };

  /* ------------------------------------------------------------------------
     Wind System (Periodic Gusts & Lulls influencing momentum & visuals)
     ------------------------------------------------------------------------ */
  const wind = {
    direction: 1, // 1 = East/Right, -1 = West/Left
    strength: 0.65,
    targetStrength: 0.65,
    phase: "BREEZE", // "GUST" | "BREEZE" | "LULL"
    timer: 6,
    streaks: Array.from({ length: 18 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 35 + Math.random() * 55,
      speed: 0.6 + Math.random() * 0.8,
      alpha: 0.08 + Math.random() * 0.14,
    })),
  };

  /* ------------------------------------------------------------------------
     Player Character (Wind-Wright Engineer exploring the mechanical deck)
     ------------------------------------------------------------------------ */
  const player = {
    x: 400,
    y: 500,
    vx: 0,
    vy: 0,
    speed: 220, // logical px/s
    accel: 11,
    direction: 1, // 1 = right, -1 = left
    state: "idle", // "idle" | "walking" | "interacting"
    animTime: 0,
    interactTimer: 0,
    activeMechanism: null,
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

    // Anchor player on the lower mechanical deck
    const deckY = Math.min(view.height - 18, view.cy + view.ringRadius * 0.88);
    player.y = deckY;
    if (player.x < 40 || player.x > view.width - 40) {
      player.x = view.cx;
    }

    // Position flanking interactive density drums inside the viewport
    const drumR = Math.max(32, Math.min(50, view.ringRadius * 0.22));
    const drumOffsetX = Math.min(view.width * 0.36, view.ringRadius * 1.48);
    const drumY = Math.min(deckY - drumR - 14, view.cy + view.ringRadius * 0.28);
    drums[0].x = Math.max(drumR + 22, view.cx - drumOffsetX);
    drums[0].y = drumY;
    drums[0].radius = drumR;
    drums[1].x = Math.min(view.width - drumR - 22, view.cx + drumOffsetX);
    drums[1].y = drumY;
    drums[1].radius = drumR;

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
    state.momentum = 0;
    state.shake = 0;
    state.flashAlpha = 0;
    state.corePulse = 0;
    state.spawnTimer = 0.55;
    state.cores = [];
    state.particles = [];
    state.pulses = [];
    state.floatingTexts = [];
    state.sectorFlash = [0, 0, 0, 0];
    updateHUD();
  }

  function setMode(mode) {
    state.mode = mode;
    state.transitionAlpha = 0.75;
    ui.menuOverlay.classList.toggle("hidden", mode !== "menu");
    ui.pauseOverlay.classList.toggle("hidden", mode !== "paused");
    if (ui.victoryOverlay) ui.victoryOverlay.classList.toggle("hidden", mode !== "victory");
    ui.gameOverOverlay.classList.toggle("hidden", mode !== "gameover");
    ui.btnPause.disabled = mode !== "playing" && mode !== "paused";
    ui.btnPause.textContent = mode === "paused" ? "▶" : "⏸";
  }

  function startLevel2() {
    Sound.ensure();
    resetState();
    state.level = 2;
    state.tutorial = false;
    state.levelTimeLeft = 60; // stricter Level 2 timer
    state.levelTarget = 12;
    state.laneWestCollected = 0;
    state.laneEastCollected = 0;
    state.laneTarget = 6;
    state.integrity = 3; // stricter starting lives (3/4)
    selectedDrumId = "drum-a";
    drums[0].ores = createDrumOres(10);
    drums[1].ores = createDrumOres(10);
    drums[0].rotSpeed = 1.05;
    drums[1].rotSpeed = -0.9;
    drums[0].stalled = false;
    drums[1].stalled = false;
    wind.phase = "GUST";
    wind.targetStrength = 1.9;
    wind.timer = 3.5;
    if (ui.tutorialCard) {
      ui.tutorialCard.classList.remove("hidden");
      ui.tutStepNum.textContent = "L2";
      ui.tutTitle.textContent = "Dual-Lane Challenge (60s • 3 Hull)";
      ui.tutDesc.textContent = "Collect 6 West ores (Cyan/Amber) and 6 East ores (Magenta/Emerald). Manage strong gusts!";
    }
    setMode("playing");
  }

  function startTutorial() {
    Sound.ensure();
    resetState();
    state.level = 1;
    state.tutorial = true;
    state.tutStep = 0;
    state.levelTimeLeft = 90;
    state.levelTarget = 5;
    state.integrity = CONFIG.maxIntegrity;
    selectedDrumId = null;
    drums[0].ores = createDrumOres(6).map((o, i) => ({
      ...o,
      sectorIdx: i % 2,
      color: SECTORS[i % 2].color,
      name: SECTORS[i % 2].name,
    }));
    drums[0].rotSpeed = 0.5;
    drums[0].stalled = false;
    drums[1].rotSpeed = 0;
    if (ui.tutorialCard) ui.tutorialCard.classList.remove("hidden");
    updateTutorialUI();
    setMode("playing");
  }

  function updateTutorialUI() {
    if (!ui.tutorialCard) return;
    const steps = [
      { title: "Drum Alignment", desc: "Click DRUM A to select and inspect its angle." },
      { title: "Rotation", desc: "Spin DRUM A faster using Q / R, the slider, or ⟲ / ⟳." },
      { title: "Momentum", desc: "Keep spinning until Momentum reaches 25%+." },
      { title: "Ore Separation", desc: "Match 3 separated ores to the outer collector ring." },
      { title: "Tutorial Complete!", desc: "You mastered alignment, rotation, momentum, and separation." },
    ];
    const info = steps[Math.min(4, state.tutStep)];
    ui.tutStepNum.textContent = String(Math.min(4, state.tutStep + 1));
    ui.tutTitle.textContent = info.title;
    ui.tutDesc.textContent = info.desc;
    const dots = ui.tutDots.querySelectorAll(".tut-dot");
    dots.forEach((dot, idx) => {
      dot.classList.toggle("done", idx < state.tutStep);
      dot.classList.toggle("active", idx === state.tutStep);
    });
  }

  function startGame() {
    Sound.ensure();
    resetState();
    state.tutorial = false;
    if (ui.tutorialCard) ui.tutorialCard.classList.add("hidden");
    setMode("playing");
  }

  function togglePause() {
    if (state.mode === "playing") {
      setMode("paused");
    } else if (state.mode === "paused") {
      setMode("playing");
    }
  }

  function triggerVictory() {
    setMode("victory");
    Sound.wild();
    if (ui.tutorialCard) ui.tutorialCard.classList.add("hidden");
    if (state.score > state.best) {
      state.best = state.score;
      saveBestScore(state.best);
    }
    if (ui.victoryScore) ui.victoryScore.textContent = String(state.score);
    if (ui.victoryOres) ui.victoryOres.textContent = String(state.captured);
    if (ui.victoryTime) ui.victoryTime.textContent = formatTime(state.levelTimeLeft);
    if (ui.victoryCombo) ui.victoryCombo.textContent = `x${state.maxCombo}`;
    updateHUD();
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
    const momentumPct = Math.round(state.momentum);
    if (ui.timer) ui.timer.textContent = formatTime(state.elapsed);
    if (ui.momentum) ui.momentum.textContent = `${momentumPct}%`;
    if (ui.momentumBar) ui.momentumBar.style.width = `${momentumPct}%`;
    if (ui.ores) ui.ores.textContent = String(state.captured);
    if (ui.objective) ui.objective.textContent = getCurrentObjective();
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
          if (state.level === 2 && !core.isWild) {
            if (core.sectorIndex <= 1) state.laneWestCollected += 1;
            else state.laneEastCollected += 1;
          }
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
          state.sectorFlash[hitSector] = 1;
          state.floatingTexts.push({
            x,
            y,
            text: core.isWild ? "+PLASMA" : "+1 ORE",
            color: hitColor,
            life: 0.85,
            maxLife: 0.85,
          });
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

    // 5b) Floating collection texts & collector arc flashes
    for (let i = 0; i < state.sectorFlash.length; i++) {
      state.sectorFlash[i] = Math.max(0, state.sectorFlash[i] - dt * 3.2);
    }
    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.life -= dt;
      ft.y -= dt * 42;
      if (ft.life <= 0) state.floatingTexts.splice(i, 1);
    }

    // 6) Screen FX decay
    state.shake = Math.max(0, state.shake - dt * 28);
    state.flashAlpha = Math.max(0, state.flashAlpha - dt * 1.1);
    state.transitionAlpha = Math.max(0, state.transitionAlpha - dt * 2.2);
    state.corePulse = Math.max(0, state.corePulse - dt * 3.5);
    ui.rpm.textContent = String(Math.round(state.rpmDisplay));
    const liveMomentumPct = Math.round(state.momentum);
    if (ui.timer) ui.timer.textContent = formatTime(state.elapsed);
    if (ui.momentum) ui.momentum.textContent = `${liveMomentumPct}%`;
    if (ui.momentumBar) ui.momentumBar.style.width = `${liveMomentumPct}%`;
    if (ui.objective) ui.objective.textContent = getCurrentObjective();

    // 7) Update animated player character on the mechanical deck
    updatePlayer(dt);

    // 8) Update interactive density drums & gear-train momentum transfer
    updateDrums(dt);

    // 9) Update wind gusts & lulls
    updateWind(dt);

    // 10) Level timers & victory checks
    if (state.level === 1 || state.level === 2) {
      state.levelTimeLeft = Math.max(0, state.levelTimeLeft - dt);
      if (ui.timer) ui.timer.textContent = formatTime(state.levelTimeLeft);
      if (state.level === 1 && state.tutorial) {
        if (state.tutStep === 0 && selectedDrumId === "drum-a") state.tutStep = 1;
        else if (state.tutStep === 1 && Math.abs(drums[0].rotSpeed) >= 1.2) state.tutStep = 2;
        else if (state.tutStep === 2 && state.momentum >= 25) state.tutStep = 3;
        else if (state.tutStep === 3 && state.captured >= state.levelTarget) state.tutStep = 4;
        updateTutorialUI();
      }
      const levelDone =
        state.level === 2
          ? state.laneWestCollected >= state.laneTarget && state.laneEastCollected >= state.laneTarget
          : state.captured >= state.levelTarget;
      if (levelDone) {
        triggerVictory();
        return;
      }
      if (state.levelTimeLeft <= 0) {
        triggerGameOver();
        return;
      }
    }
  }

  function updateWind(dt) {
    wind.timer -= dt;
    if (wind.timer <= 0) {
      const roll = Math.random();
      if (roll < 0.35) {
        wind.phase = "GUST";
        wind.targetStrength = 1.35 + Math.random() * 0.45;
        wind.timer = 4.5 + Math.random() * 2.5;
        wind.direction = Math.random() < 0.5 ? 1 : -1;
        Sound.windGust();
      } else if (roll < 0.68) {
        wind.phase = "LULL";
        wind.targetStrength = 0.12 + Math.random() * 0.18;
        wind.timer = 4.0 + Math.random() * 2.5;
      } else {
        wind.phase = "BREEZE";
        wind.targetStrength = 0.55 + Math.random() * 0.3;
        wind.timer = 5.0 + Math.random() * 2.5;
      }
    }

    wind.strength += (wind.targetStrength - wind.strength) * Math.min(1, dt * 1.4);

    // Wind influences centrifuge momentum
    if (state.mode === "playing") {
      if (wind.phase === "GUST") {
        state.momentum = Math.min(100, state.momentum + wind.strength * 4.5 * dt);
      } else if (wind.phase === "LULL") {
        state.momentum = Math.max(0, state.momentum - 3.0 * dt);
      }
    }

    // Move animated wind streaks across the canvas
    wind.streaks.forEach((s) => {
      s.x += (wind.direction * wind.strength * s.speed * 0.22) * dt;
      if (s.x > 1.15) s.x = -0.15;
      if (s.x < -0.15) s.x = 1.15;
    });
  }

  function transferGearMomentum(sourceDrumId, deltaSpeed) {
    const src = drums.find((d) => d.id === sourceDrumId);
    const dst = drums.find((d) => d.id !== sourceDrumId);
    if (!src || !dst) return;
    // Interlocking gear transfer ratio (counter-rotation coupling)
    const coupling = -0.65;
    dst.rotSpeed = Math.max(-5, Math.min(5, dst.rotSpeed + deltaSpeed * coupling));
  }

  function updateDrums(dt) {
    // Gentle continuous gear coupling so connected drums respond to each other
    const a = drums[0];
    const b = drums[1];
    if (a && b) {
      const targetB = -a.rotSpeed * 0.72;
      const diff = (targetB - b.rotSpeed) * Math.min(1, dt * 0.45);
      b.rotSpeed += diff;
    }

    let totalDrumSpin = 0;
    drums.forEach((d) => {
      // Stalling drag during weak wind lulls or very low momentum
      if (state.mode === "playing" && (wind.phase === "LULL" || state.momentum < 18)) {
        const drag = wind.phase === "LULL" ? 0.34 : 0.18;
        if (Math.abs(d.rotSpeed) > 0) {
          d.rotSpeed *= Math.max(0, 1 - drag * dt);
          if (Math.abs(d.rotSpeed) < 0.22) {
            d.rotSpeed = 0;
            d.stalled = true;
          }
        }
      } else if (Math.abs(d.rotSpeed) >= 0.25) {
        d.stalled = false;
      }

      const boostFactor = input.boost ? 1.5 : 1;
      d.angle = normalizeAngle(d.angle + d.rotSpeed * boostFactor * dt);
      totalDrumSpin += Math.abs(d.rotSpeed);
      d.ores.forEach((o) => {
        o.localAngle = normalizeAngle(o.localAngle + o.drift * dt);
      });
      d.flash = Math.max(0, (d.flash || 0) - dt * 2.8);

      // Separate & launch mixed ores from spinning drums toward the outer collector ring
      if (state.mode === "playing" && Math.abs(d.rotSpeed) >= 0.45) {
        d.ejectTimer -= dt * (0.65 + Math.abs(d.rotSpeed) * 0.45);
        if (d.ejectTimer <= 0) {
          d.ejectTimer = 2.4;
          if (d.ores.length > 0) {
            const separated = d.ores.shift();
            d.flash = 1;
            Sound.separate();
            spawnBurst(d.x, d.y, separated.color, 8, 35, 110);
            spawnPulse(d.radius + 6, separated.color, 2.5);
            // Launch ore from center outward with matching sector color
            const sectorIdx = separated.sectorIdx;
            const arcSpan = CONFIG.twoPi / SECTORS.length;
            const targetAngle = state.ringAngle + (sectorIdx + 0.5) * arcSpan + (Math.random() - 0.5) * 0.25;
            state.cores.push({
              angle: normalizeAngle(targetAngle),
              angularDrift: 0,
              radius: 22,
              radialSpeed: CONFIG.baseRadialSpeed * 1.15,
              size: 9.5,
              sectorIndex: sectorIdx,
              isWild: false,
              shape: separated.shape,
              trail: [],
            });
            // Replenish drum so separation continues smoothly
            if (d.ores.length < 4) {
              d.ores.push(...createDrumOres(4));
            }
          }
        }
      }
    });

    // Build momentum when ring or drums are actively spinning; decay when idle
    const isActivelySpinning =
      input.left || input.right || input.boost || Math.abs(state.angularVelocity) > 0.35 || totalDrumSpin > 0.4;
    if (isActivelySpinning) {
      const buildRate = 10 + totalDrumSpin * 4 + (input.boost ? 16 : 0) + Math.abs(state.angularVelocity) * 3;
      state.momentum = Math.min(100, state.momentum + buildRate * dt);
    } else {
      state.momentum = Math.max(0, state.momentum - 14 * dt);
    }

    if (selectedDrumId) {
      updateDrumInspector();
    }
  }

  function updateDrumInspector() {
    const drum = drums.find((d) => d.id === selectedDrumId);
    if (!drum || !ui.drumInspector) return;
    ui.drumInspector.classList.remove("hidden");
    ui.drumName.textContent = drum.name;
    const deg = Math.round((drum.angle * 180) / Math.PI) % 360;
    ui.drumRotation.textContent = `${deg}°`;
    const rpm = Math.round(Math.abs(drum.rotSpeed) * (input.boost ? 1.5 : 1) * 60);
    ui.drumSpeed.textContent = drum.stalled ? "STALLED" : `${rpm} RPM`;
    ui.drumSpeed.style.color = drum.stalled ? "#f43f5e" : "";
    if (ui.drumSpeedSlider && document.activeElement !== ui.drumSpeedSlider) {
      ui.drumSpeedSlider.value = String(Math.max(-5, Math.min(5, drum.rotSpeed)));
    }

    const counts = {};
    drum.ores.forEach((o) => {
      counts[o.name] = counts[o.name] || { count: 0, color: o.color };
      counts[o.name].count += 1;
    });
    ui.drumOresList.innerHTML = Object.entries(counts)
      .map(
        ([name, info]) =>
          `<div class="ore-chip"><span class="ore-swatch" style="background:${info.color}"></span><span>${name}</span><strong>${info.count}</strong></div>`
      )
      .join("");
  }

  function updatePlayer(dt) {
    const deckTop = Math.min(view.height - 40, view.cy + view.ringRadius * 0.72);
    const deckBottom = view.height - 16;
    const minX = 32;
    const maxX = Math.max(minX + 10, view.width - 32);

    const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const moveY = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const activeSpeed = player.speed * (input.boost ? 1.35 : 1);

    // Normalize diagonal movement
    let len = Math.hypot(moveX, moveY);
    const targetVx = len > 0 ? (moveX / len) * activeSpeed : 0;
    const targetVy = len > 0 ? (moveY / len) * (activeSpeed * 0.7) : 0;

    // Smooth acceleration / deceleration
    const blend = Math.min(1, player.accel * dt);
    player.vx += (targetVx - player.vx) * blend;
    player.vy += (targetVy - player.vy) * blend;

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    // Strictly clamp inside playable area (platform bounds)
    player.x = Math.max(minX, Math.min(maxX, player.x));
    player.y = Math.max(deckTop, Math.min(deckBottom, player.y));

    // Collision resolution: player vs density drums & nearby gears
    const playerRadius = 16;
    const playerCenterY = player.y - 16;
    drums.forEach((d) => {
      const dx = player.x - d.x;
      const dy = playerCenterY - d.y;
      const dist = Math.hypot(dx, dy);
      const minDist = d.radius + playerRadius;
      if (dist > 0.001 && dist < minDist) {
        const push = minDist - dist;
        player.x += (dx / dist) * push;
        player.y += (dy / dist) * push * 0.4;
      }
    });
    player.x = Math.max(minX, Math.min(maxX, player.x));
    player.y = Math.max(deckTop, Math.min(deckBottom, player.y));

    const speedMag = Math.hypot(player.vx, player.vy);
    player.animTime += dt * (speedMag > 12 ? 0.8 + speedMag / player.speed : 1);

    if (moveX !== 0) {
      player.direction = moveX > 0 ? 1 : -1;
    }

    if (player.interactTimer > 0) {
      player.interactTimer = Math.max(0, player.interactTimer - dt);
      player.state = "interacting";
    } else if (speedMag > 12) {
      player.state = "walking";
    } else {
      player.state = "idle";
    }
  }

  function getMechanismAt(px, py) {
    const { cx, cy, ringRadius } = view;
    if (Math.hypot(px - cx, py - cy) < 34) {
      return { id: "core", label: "EMITTER CORE", x: cx, y: cy };
    }
    const leftGear = { id: "gear-l", label: "LEFT GEAR", x: cx - ringRadius * 1.16, y: cy - ringRadius * 0.42 };
    const rightGear = { id: "gear-r", label: "RIGHT GEAR", x: cx + ringRadius * 1.16, y: cy + ringRadius * 0.42 };
    for (const g of [leftGear, rightGear]) {
      if (Math.hypot(px - g.x, py - g.y) < Math.max(30, ringRadius * 0.24)) {
        return g;
      }
    }
    return null;
  }

  function activateMechanism(mech) {
    player.activeMechanism = mech.id;
    player.direction = mech.x >= player.x ? 1 : -1;
    triggerPlayerInteract();
    spawnPulse(mech.id === "core" ? 32 : view.ringRadius * 0.2, "#4ade80", 4);
    spawnBurst(mech.x, mech.y, "#4ade80", 14, 50, 160);
    if (mech.id === "core") {
      state.corePulse = 1;
      state.rpmDisplay = Math.min(999, state.rpmDisplay + 65);
    } else {
      state.angularVelocity += (mech.id === "gear-l" ? -1 : 1) * 1.8;
    }
  }

  function getCurrentObjective() {
    if (drums.some((d) => d.stalled)) return "⚠ RESTART STALLED DRUM";
    if (state.level === 2) {
      return `W:${Math.min(state.laneTarget, state.laneWestCollected)}/${state.laneTarget} • E:${Math.min(state.laneTarget, state.laneEastCollected)}/${state.laneTarget}`;
    }
    if (state.momentum < 25) return "BUILD MOMENTUM (25%+)";
    if (state.captured < 10) return `COLLECT ORES ${state.captured}/10`;
    if (state.captured < 25) return `REFINE ORES ${state.captured}/25`;
    return `OVERDRIVE • ${state.captured} ORES`;
  }

  function triggerPlayerInteract() {
    if (player.interactTimer > 0.05) return;
    player.interactTimer = 0.55;
    player.state = "interacting";
    spawnBurst(player.x + player.direction * 14, player.y - 24, "#4ade80", 12, 40, 120);
    Sound.playTone(620, 0.12, "sine", 0.06, 920);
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
    drawEnvironmentGearsAndSculptures();
    drawDensityDrums();
    drawPulses();
    drawCentrifugeRing();
    drawEmitterCore();
    drawCores();
    drawParticles();
    drawFloatingTexts();
    drawPlayer();
    drawWindOverlay();

    ctx.restore();

    if (state.flashAlpha > 0.01 && state.flashColor) {
      ctx.fillStyle = state.flashColor;
      ctx.globalAlpha = state.flashAlpha;
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.globalAlpha = 1;
    }

    // Smooth fade transition between menu and levels
    if (state.transitionAlpha > 0.01) {
      ctx.fillStyle = "#060b09";
      ctx.globalAlpha = state.transitionAlpha;
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.globalAlpha = 1;
    }
  }

  function drawChamberBackground() {
    const { width, height, cx, cy, ringRadius } = view;

    // 1) Atmospheric nature-industrial gradient backdrop
    const bgGrad = ctx.createRadialGradient(cx, cy * 0.88, ringRadius * 0.12, cx, cy, Math.max(width, height) * 0.78);
    bgGrad.addColorStop(0, "rgba(38, 86, 56, 0.36)");
    bgGrad.addColorStop(0.45, "rgba(18, 36, 28, 0.55)");
    bgGrad.addColorStop(1, "rgba(6, 11, 9, 0.96)");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // 2) Subtle diagonal wind-current ribbons in the background
    ctx.save();
    ctx.strokeStyle = "rgba(134, 239, 172, 0.055)";
    ctx.lineWidth = 1.5;
    const windShift = (state.elapsed * 32 + state.ringAngle * 40) % 180;
    for (let i = -2; i < 10; i++) {
      const y = (i * height) / 7;
      ctx.beginPath();
      ctx.moveTo(-60, y + 18);
      ctx.bezierCurveTo(
        width * 0.33,
        y - 24 + Math.sin(windShift * 0.03 + i) * 14,
        width * 0.66,
        y + 24 - Math.cos(windShift * 0.03 + i) * 14,
        width + 60,
        y - 12
      );
      ctx.stroke();
    }
    ctx.restore();

    // 3) Lower mechanical deck / horizon platform (split lands in Level 2)
    const deckY = Math.min(height - 18, cy + ringRadius * 0.88);
    ctx.save();
    const deckGrad = ctx.createLinearGradient(0, deckY, 0, height);
    deckGrad.addColorStop(0, "rgba(42, 56, 50, 0.85)");
    deckGrad.addColorStop(1, "rgba(12, 18, 15, 0.96)");
    ctx.fillStyle = deckGrad;
    if (state.level === 2) {
      const gapW = Math.min(180, width * 0.22);
      const leftW = cx - gapW / 2;
      ctx.fillRect(0, deckY, leftW, height - deckY);
      ctx.fillRect(cx + gapW / 2, deckY, width - (cx + gapW / 2), height - deckY);
      // Glowing emerald chasm conduit bridging the split platforms
      ctx.strokeStyle = "rgba(74, 222, 128, 0.45)";
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(leftW, deckY + 8);
      ctx.lineTo(cx + gapW / 2, deckY + 8);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillRect(0, deckY, width, height - deckY);
    }

    // Top metallic rail & green energy conduit on deck
    ctx.fillStyle = "rgba(184, 149, 93, 0.5)";
    ctx.fillRect(0, deckY, width, 2);
    ctx.fillStyle = "rgba(74, 222, 128, 0.35)";
    ctx.fillRect(0, deckY + 6, width, 2);

    // Vertical truss supports rising to the collector ring
    ctx.strokeStyle = "rgba(120, 146, 132, 0.25)";
    ctx.lineWidth = 4;
    for (const side of [-1, 1]) {
      const x1 = cx + side * ringRadius * 0.58;
      const x2 = cx + side * ringRadius * 0.95;
      ctx.beginPath();
      ctx.moveTo(x1, cy + ringRadius * 0.68);
      ctx.lineTo(x2, deckY);
      ctx.stroke();

      ctx.strokeStyle = "rgba(74, 222, 128, 0.16)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x1, cy + ringRadius * 0.68);
      ctx.lineTo(x2, deckY);
      ctx.stroke();
      ctx.strokeStyle = "rgba(120, 146, 132, 0.25)";
      ctx.lineWidth = 4;
    }
    ctx.restore();

    // 4) Recessed chamber floor & concentric measurement guides
    ctx.save();
    const chamberGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, ringRadius * 1.02);
    chamberGrad.addColorStop(0, "rgba(26, 62, 42, 0.42)");
    chamberGrad.addColorStop(0.75, "rgba(9, 17, 13, 0.82)");
    chamberGrad.addColorStop(1, "rgba(6, 11, 9, 0.92)");
    ctx.fillStyle = chamberGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius * 1.02, 0, CONFIG.twoPi);
    ctx.fill();

    ctx.strokeStyle = "rgba(134, 239, 172, 0.11)";
    ctx.lineWidth = 1;
    for (const ratio of [0.3, 0.55, 0.78]) {
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius * ratio, 0, CONFIG.twoPi);
      ctx.stroke();
    }

    // Inner rotating turbine spokes behind flying ores
    ctx.translate(cx, cy);
    ctx.rotate(state.ringAngle * 0.35);
    ctx.strokeStyle = "rgba(184, 149, 93, 0.13)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i * CONFIG.twoPi) / 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
      ctx.lineTo(Math.cos(a) * ringRadius * 0.92, Math.sin(a) * ringRadius * 0.92);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawGear(x, y, radius, teeth, angle, metalColor = "#2f3d37") {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Gear teeth silhouette
    const outerR = radius + 6;
    const innerR = radius - 3;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * CONFIG.twoPi;
      const a1 = ((i + 0.28) / teeth) * CONFIG.twoPi;
      const a2 = ((i + 0.52) / teeth) * CONFIG.twoPi;
      const a3 = ((i + 0.78) / teeth) * CONFIG.twoPi;
      if (i === 0) ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
      else ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
      ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
      ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
      ctx.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
    }
    ctx.closePath();

    ctx.fillStyle = metalColor;
    ctx.fill();
    ctx.strokeStyle = "rgba(184, 149, 93, 0.42)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner hub cutout & spokes
    ctx.fillStyle = "#101915";
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.58, 0, CONFIG.twoPi);
    ctx.fill();
    ctx.strokeStyle = "rgba(74, 222, 128, 0.28)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = metalColor;
    ctx.lineWidth = Math.max(3, radius * 0.14);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * radius * 0.62, Math.sin(a) * radius * 0.62);
      ctx.stroke();
    }

    // Center brass axle bolt
    ctx.fillStyle = "#b8955d";
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(4, radius * 0.14), 0, CONFIG.twoPi);
    ctx.fill();
    ctx.restore();
  }

  function drawWindSculpture(x, y, radius, bladeCount, angle) {
    ctx.save();
    ctx.translate(x, y);

    // Tall metallic mast / pedestal
    ctx.strokeStyle = "rgba(110, 130, 120, 0.35)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, radius * 2.2);
    ctx.stroke();

    // Outer sculptural halo
    ctx.strokeStyle = "rgba(74, 222, 128, 0.2)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.08, 0, CONFIG.twoPi);
    ctx.stroke();

    ctx.rotate(angle);
    for (let i = 0; i < bladeCount; i++) {
      ctx.save();
      ctx.rotate((i * CONFIG.twoPi) / bladeCount);

      // Curved metallic wind-vane sail
      const grad = ctx.createLinearGradient(0, 0, radius, 0);
      grad.addColorStop(0, "rgba(45, 62, 54, 0.9)");
      grad.addColorStop(0.7, "rgba(74, 222, 128, 0.35)");
      grad.addColorStop(1, "rgba(184, 149, 93, 0.55)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(radius * 0.45, -radius * 0.34, radius, -radius * 0.08);
      ctx.quadraticCurveTo(radius * 0.52, radius * 0.18, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(184, 149, 93, 0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Glowing emerald center hub
    ctx.fillStyle = "#4ade80";
    ctx.shadowColor = "rgba(74, 222, 128, 0.7)";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, CONFIG.twoPi);
    ctx.fill();
    ctx.restore();
  }

  function drawOreShape(x, y, size, shape, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    if (shape === "circle") {
      ctx.arc(0, 0, size, 0, CONFIG.twoPi);
    } else if (shape === "diamond") {
      ctx.moveTo(0, -size * 1.15);
      ctx.lineTo(size, 0);
      ctx.lineTo(0, size * 1.15);
      ctx.lineTo(-size, 0);
      ctx.closePath();
    } else if (shape === "triangle") {
      ctx.moveTo(0, -size * 1.1);
      ctx.lineTo(size * 1.05, size * 0.9);
      ctx.lineTo(-size * 1.05, size * 0.9);
      ctx.closePath();
    } else {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = Math.cos(a) * size;
        const py = Math.sin(a) * size;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  function drawGearBridge() {
    const a = drums[0];
    const b = drums[1];
    if (!a || !b) return;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);

    // Metallic drive shaft conduit linking Drum A and Drum B
    ctx.save();
    ctx.strokeStyle = "rgba(184, 149, 93, 0.32)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    ctx.strokeStyle = state.momentum > 10 ? "rgba(74, 222, 128, 0.55)" : "rgba(74, 222, 128, 0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();

    // 3 interlocking transfer gears along the shaft
    const gearR = Math.max(15, Math.min(26, dist * 0.045));
    const linkAngle = a.angle * 1.15;
    drawGear(a.x + (midX - a.x) * 0.38, midY, gearR, 10, -linkAngle, "#2b3b34");
    drawGear(midX, midY, gearR * 1.25, 12, linkAngle * 0.85, "#33443c");
    drawGear(b.x + (midX - b.x) * 0.38, midY, gearR, 10, -linkAngle, "#2b3b34");
  }

  function drawDensityDrums() {
    drawGearBridge();
    drums.forEach((d) => {
      const isSelected = d.id === selectedDrumId;
      ctx.save();
      ctx.translate(d.x, d.y);

      // Selection halo, stalled warning, or ejection flash
      if (d.stalled) {
        const pulse = 0.55 + Math.sin(state.elapsed * 8) * 0.45;
        ctx.strokeStyle = `rgba(244, 63, 94, ${pulse})`;
        ctx.lineWidth = 3.5;
        ctx.shadowColor = "rgba(244, 63, 94, 0.85)";
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(0, 0, d.radius + 7, 0, CONFIG.twoPi);
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else if (isSelected || d.flash > 0.05) {
        ctx.strokeStyle = d.flash > 0.05 ? "#86efac" : "#4ade80";
        ctx.lineWidth = d.flash > 0.05 ? 4 : 3;
        ctx.shadowColor = "rgba(74, 222, 128, 0.85)";
        ctx.shadowBlur = d.flash > 0.05 ? 24 : 16;
        ctx.beginPath();
        ctx.arc(0, 0, d.radius + 7 + (d.flash || 0) * 5, 0, CONFIG.twoPi);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Metallic drum casing
      ctx.fillStyle = "#121b17";
      ctx.strokeStyle = isSelected ? "#4ade80" : "#b8955d";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, d.radius, 0, CONFIG.twoPi);
      ctx.fill();
      ctx.stroke();

      // Rotating inner vane spokes
      ctx.save();
      ctx.rotate(d.angle);
      ctx.strokeStyle = "rgba(184, 149, 93, 0.25)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = (i * CONFIG.twoPi) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * (d.radius - 4), Math.sin(a) * (d.radius - 4));
        ctx.stroke();
      }
      ctx.restore();

      // Mixed ore particles inside drum
      d.ores.forEach((o) => {
        const a = d.angle + o.localAngle;
        const ox = Math.cos(a) * d.radius * o.rFrac;
        const oy = Math.sin(a) * d.radius * o.rFrac;
        drawOreShape(ox, oy, o.size, o.shape, o.color);
      });

      // Center cap
      ctx.fillStyle = "#b8955d";
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, CONFIG.twoPi);
      ctx.fill();

      // Label below drum
      ctx.fillStyle = d.stalled ? "#f43f5e" : isSelected ? "#86efac" : "#98aea1";
      ctx.font = "700 9px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(d.name.split(" • ")[0], 0, d.radius + 16);

      // Warning badge above stalled drum
      if (d.stalled) {
        ctx.fillStyle = "rgba(244, 63, 94, 0.92)";
        ctx.beginPath();
        ctx.roundRect(-34, -d.radius - 26, 68, 16, 4);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = "800 8px ui-monospace, monospace";
        ctx.fillText("⚠ STALLED", 0, -d.radius - 15);
      }
      ctx.restore();
    });
  }

  function drawEnvironmentGearsAndSculptures() {
    const { width, cx, cy, ringRadius } = view;
    const gearAngle = state.ringAngle * 1.2 + state.elapsed * 0.35;

    // Interlocking perimeter gears hugging the collector housing
    const leftGearX = cx - ringRadius * 1.16;
    const rightGearX = cx + ringRadius * 1.16;
    const gearSize = Math.max(24, ringRadius * 0.21);

    drawGear(leftGearX, cy - ringRadius * 0.42, gearSize, 12, -gearAngle, "#27352f");
    drawGear(rightGearX, cy + ringRadius * 0.42, gearSize, 12, gearAngle, "#27352f");
    drawGear(cx - ringRadius * 1.08, cy + ringRadius * 0.58, gearSize * 0.68, 9, gearAngle * 1.4, "#313e36");
    drawGear(cx + ringRadius * 1.08, cy - ringRadius * 0.58, gearSize * 0.68, 9, -gearAngle * 1.4, "#313e36");

    // Flanking wind-powered kinetic sculptures (only when screen is wide enough)
    if (width > ringRadius * 3.1) {
      const sculptOffset = Math.min(width * 0.4, ringRadius * 1.72);
      const sculptR = Math.max(36, ringRadius * 0.32);
      drawWindSculpture(cx - sculptOffset, cy - ringRadius * 0.12, sculptR, 6, state.elapsed * 0.9 + state.ringAngle * 0.5);
      drawWindSculpture(cx + sculptOffset, cy - ringRadius * 0.12, sculptR, 6, -state.elapsed * 0.9 - state.ringAngle * 0.5);
    }
  }

  function drawCentrifugeRing() {
    const { cx, cy, ringRadius, ringThickness } = view;
    const arcSpan = CONFIG.twoPi / SECTORS.length;
    const gap = 0.065;

    // 1) Heavy dark metallic collector housing track (clear outer boundary)
    ctx.save();
    ctx.strokeStyle = "#16201c";
    ctx.lineWidth = ringThickness + 16;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, 0, CONFIG.twoPi);
    ctx.stroke();

    // Outer bronze-steel bevel ring
    ctx.strokeStyle = "rgba(184, 149, 93, 0.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius + ringThickness * 0.85, 0, CONFIG.twoPi);
    ctx.stroke();

    // Inner emerald energy rim
    ctx.strokeStyle = input.boost ? "rgba(134, 239, 172, 0.85)" : "rgba(74, 222, 128, 0.38)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius - ringThickness * 0.78, 0, CONFIG.twoPi);
    ctx.stroke();

    // Precision degree tick marks around outer housing
    ctx.translate(cx, cy);
    ctx.strokeStyle = "rgba(238, 245, 240, 0.22)";
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 36; i++) {
      const a = (i * CONFIG.twoPi) / 36;
      const r0 = ringRadius + ringThickness * 0.95;
      const r1 = r0 + (i % 3 === 0 ? 9 : 5);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();

    // 2) Active color-coded collector gate arcs
    ctx.lineCap = "round";
    SECTORS.forEach((sector, index) => {
      const start = state.ringAngle + index * arcSpan + gap;
      const end = state.ringAngle + (index + 1) * arcSpan - gap;
      const flash = state.sectorFlash[index] || 0;

      ctx.save();
      ctx.lineWidth = ringThickness + flash * 8;
      ctx.strokeStyle = flash > 0.35 ? "#ffffff" : sector.color;
      ctx.shadowColor = sector.glow;
      ctx.shadowBlur = (input.boost ? 24 : 14) + flash * 22;
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius, start, end);
      ctx.stroke();
      ctx.restore();
    });

    // 3) Metallic brass clamp brackets dividing each gate sector
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.ringAngle);
    for (let i = 0; i < SECTORS.length; i++) {
      const a = i * arcSpan;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = "#b8955d";
      ctx.strokeStyle = "#101714";
      ctx.lineWidth = 2;
      ctx.fillRect(ringRadius - ringThickness * 0.65, -4, ringThickness * 1.35, 8);
      ctx.strokeRect(ringRadius - ringThickness * 0.65, -4, ringThickness * 1.35, 8);
      ctx.restore();
    }
    ctx.restore();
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

  function drawPlayer() {
    const t = player.animTime;
    const isWalking = player.state === "walking";
    const isInteracting = player.state === "interacting";

    // Idle breathing bob vs walking stride bob
    const bobY = isWalking
      ? -Math.abs(Math.sin(t * 12)) * 4
      : isInteracting
        ? -2
        : Math.sin(t * 3.2) * 1.5;

    const legSwing = isWalking ? Math.sin(t * 12) * 7 : 0;
    const armSwing = isWalking ? -Math.sin(t * 12) * 6 : 0;
    const lean = isWalking ? 0.09 * player.direction : 0;

    ctx.save();
    ctx.translate(player.x, player.y);

    // Ground contact shadow on metallic deck
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.ellipse(0, 2, 12, 3.5, 0, 0, CONFIG.twoPi);
    ctx.fill();

    // Expanding green kinetic ring during interaction animation
    if (isInteracting) {
      const p = 1 - player.interactTimer / 0.55;
      ctx.save();
      ctx.strokeStyle = "#4ade80";
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(player.direction * 14, -22, 10 + p * 26, 0, CONFIG.twoPi);
      ctx.stroke();
      ctx.restore();
    }

    ctx.translate(0, bobY);
    ctx.rotate(lean);
    ctx.scale(player.direction, 1);

    // Legs
    ctx.strokeStyle = "#2b3833";
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-3, -12);
    ctx.lineTo(-3 - legSwing, -2);
    ctx.moveTo(3, -12);
    ctx.lineTo(3 + legSwing, -2);
    ctx.stroke();

    // Green energy backpack canister
    ctx.fillStyle = "#18241e";
    ctx.strokeStyle = "#b8955d";
    ctx.lineWidth = 1.2;
    ctx.fillRect(-11, -26, 6, 12);
    ctx.strokeRect(-11, -26, 6, 12);
    ctx.fillStyle = "#4ade80";
    ctx.fillRect(-9.5, -24, 3, 7);

    // Metallic torso / coat
    ctx.fillStyle = "#3c4d45";
    ctx.strokeStyle = "#b8955d";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-6, -28, 12, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Head / helmet
    ctx.fillStyle = "#d8e4dc";
    ctx.beginPath();
    ctx.arc(0, -34, 7.5, 0, CONFIG.twoPi);
    ctx.fill();
    ctx.strokeStyle = "#283430";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Glowing emerald visor
    ctx.fillStyle = "#4ade80";
    ctx.shadowColor = "rgba(74, 222, 128, 0.85)";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.roundRect(1, -37, 6, 4, 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Front arm + tool wrench (raises when interacting)
    ctx.strokeStyle = "#2f3d37";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(3, -24);
    if (isInteracting) {
      ctx.lineTo(13, -30 + Math.sin(t * 28) * 3);
    } else {
      ctx.lineTo(6 + armSwing, -15);
    }
    ctx.stroke();

    if (isInteracting) {
      ctx.strokeStyle = "#b8955d";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(13, -30);
      ctx.lineTo(19, -36);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawWindOverlay() {
    const { width, height } = view;

    // 1) Animated wind streak particles across the environment
    ctx.save();
    ctx.lineCap = "round";
    wind.streaks.forEach((s) => {
      const sx = s.x * width;
      const sy = s.y * height;
      const len = s.len * (0.6 + wind.strength * 0.7);
      const color =
        wind.phase === "GUST" ? "rgba(134, 239, 172," : wind.phase === "LULL" ? "rgba(148, 175, 160," : "rgba(74, 222, 128,";
      ctx.strokeStyle = `${color} ${s.alpha * Math.min(1.3, 0.4 + wind.strength)})`;
      ctx.lineWidth = wind.phase === "GUST" ? 2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + wind.direction * len, sy);
      ctx.stroke();
    });
    ctx.restore();

    // 2) Compact top-left wind direction & strength badge
    ctx.save();
    ctx.translate(16, 16);
    ctx.fillStyle = "rgba(14, 22, 18, 0.82)";
    ctx.strokeStyle = wind.phase === "GUST" ? "rgba(74, 222, 128, 0.75)" : "rgba(184, 149, 93, 0.42)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(0, 0, 142, 42, 8);
    ctx.fill();
    ctx.stroke();

    const arrow = wind.direction > 0 ? "→" : "←";
    ctx.fillStyle = wind.phase === "GUST" ? "#86efac" : wind.phase === "LULL" ? "#98aea1" : "#4ade80";
    ctx.font = "800 10px ui-monospace, monospace";
    ctx.fillText(`WIND ${arrow} ${wind.phase}`, 10, 17);

    // Strength bar
    const barW = 122;
    const pct = Math.min(1, wind.strength / 1.8);
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(10, 26, barW, 6);
    ctx.fillStyle = wind.phase === "GUST" ? "#4ade80" : wind.phase === "LULL" ? "#64748b" : "#22c55e";
    ctx.fillRect(10, 26, barW * pct, 6);
    ctx.restore();
  }

  function drawFloatingTexts() {
    state.floatingTexts.forEach((ft) => {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.shadowColor = ft.color;
      ctx.shadowBlur = 10;
      ctx.font = "800 12px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(ft.text, ft.x, ft.y);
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
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", " "].includes(e.key)) {
        e.preventDefault();
      }
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") input.left = true;
      if (k === "arrowright" || k === "d") input.right = true;
      if (k === "arrowup" || k === "w") input.up = true;
      if (k === "arrowdown" || k === "s") input.down = true;
      if (k === " " || k === "shift") input.boost = true;
      if ((k === "e" || k === "f") && state.mode === "playing") {
        triggerPlayerInteract();
      }
      if (k === "q" && selectedDrumId) {
        const d = drums.find((item) => item.id === selectedDrumId);
        if (d) {
          d.rotSpeed = Math.max(-5, d.rotSpeed - 0.5);
          transferGearMomentum(d.id, -0.5);
        }
      }
      if (k === "r" && selectedDrumId) {
        const d = drums.find((item) => item.id === selectedDrumId);
        if (d) {
          d.rotSpeed = Math.min(5, d.rotSpeed + 0.5);
          transferGearMomentum(d.id, 0.5);
        }
      }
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
      if (k === "arrowup" || k === "w") input.up = false;
      if (k === "arrowdown" || k === "s") input.down = false;
      if (k === " " || k === "shift") input.boost = false;
    });

    // Pointer drag to rotate ring directly
    const getPointerAngle = (e) => {
      const rect = canvas.getBoundingClientRect();
      return Math.atan2(e.clientY - rect.top - view.cy, e.clientX - rect.left - view.cx);
    };

    canvas.addEventListener("pointerdown", (e) => {
      if (state.mode !== "playing") return;
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      // Check interactive density drums first
      for (const drum of drums) {
        if (Math.hypot(px - drum.x, py - drum.y) <= drum.radius + 8) {
          selectedDrumId = drum.id;
          const nudge = drum.stalled ? (drum.id === "drum-a" ? 1.1 : -1.1) : drum.rotSpeed >= 0 ? 0.35 : -0.35;
          drum.stalled = false;
          drum.rotSpeed = Math.max(-5, Math.min(5, drum.rotSpeed + nudge));
          state.momentum = Math.min(100, state.momentum + 8);
          transferGearMomentum(drum.id, nudge);
          player.direction = drum.x >= player.x ? 1 : -1;
          triggerPlayerInteract();
          updateDrumInspector();
          return;
        }
      }

      const mech = getMechanismAt(px, py);
      if (mech) {
        activateMechanism(mech);
        return;
      }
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
    if (ui.btnTutorial) ui.btnTutorial.addEventListener("click", startTutorial);
    if (ui.btnLevel2) ui.btnLevel2.addEventListener("click", startLevel2);
    if (ui.btnHowToPlay) {
      ui.btnHowToPlay.addEventListener("click", () => ui.howToOverlay.classList.remove("hidden"));
    }
    if (ui.btnCloseHowTo) {
      ui.btnCloseHowTo.addEventListener("click", () => ui.howToOverlay.classList.add("hidden"));
    }
    const openSoundModal = () => {
      if (ui.btnToggleSfx) ui.btnToggleSfx.textContent = Sound.enabled ? "SFX: ON" : "SFX: OFF";
      ui.soundOverlay.classList.remove("hidden");
    };
    if (ui.btnSoundSettings) ui.btnSoundSettings.addEventListener("click", openSoundModal);
    if (ui.btnPauseSound) ui.btnPauseSound.addEventListener("click", openSoundModal);
    if (ui.btnCloseSound) {
      ui.btnCloseSound.addEventListener("click", () => ui.soundOverlay.classList.add("hidden"));
    }
    if (ui.btnToggleSfx) {
      ui.btnToggleSfx.addEventListener("click", () => {
        Sound.setMuted(Sound.enabled);
        ui.btnAudio.textContent = Sound.enabled ? "🔊" : "🔇";
        ui.btnToggleSfx.textContent = Sound.enabled ? "SFX: ON" : "SFX: OFF";
      });
    }
    if (ui.btnMainMenu) {
      ui.btnMainMenu.addEventListener("click", () => {
        if (ui.tutorialCard) ui.tutorialCard.classList.add("hidden");
        setMode("menu");
      });
    }
    if (ui.btnContinue) {
      ui.btnContinue.addEventListener("click", () => {
        if (state.level === 1) startLevel2();
        else startGame();
      });
    }
    if (ui.btnExitTutorial) ui.btnExitTutorial.addEventListener("click", startGame);
    ui.btnPause.addEventListener("click", togglePause);
    ui.btnResume.addEventListener("click", togglePause);
    ui.btnRestart.addEventListener("click", startGame);
    ui.btnRestartFromPause.addEventListener("click", startGame);

    ui.btnAudio.addEventListener("click", () => {
      Sound.setMuted(Sound.enabled);
      ui.btnAudio.textContent = Sound.enabled ? "🔊" : "🔇";
      if (ui.btnToggleSfx) ui.btnToggleSfx.textContent = Sound.enabled ? "SFX: ON" : "SFX: OFF";
    });

    if (ui.btnCloseInspector) {
      ui.btnCloseInspector.addEventListener("click", () => {
        selectedDrumId = null;
        ui.drumInspector.classList.add("hidden");
      });
    }

    if (ui.drumSpeedSlider) {
      ui.drumSpeedSlider.addEventListener("input", () => {
        const d = drums.find((item) => item.id === selectedDrumId);
        if (d) d.rotSpeed = Number(ui.drumSpeedSlider.value);
      });
    }
    if (ui.btnDrumCCW) {
      ui.btnDrumCCW.addEventListener("click", () => {
        const d = drums.find((item) => item.id === selectedDrumId);
        if (d) d.rotSpeed = Math.max(-5, d.rotSpeed - 0.75);
      });
    }
    if (ui.btnDrumStop) {
      ui.btnDrumStop.addEventListener("click", () => {
        const d = drums.find((item) => item.id === selectedDrumId);
        if (d) d.rotSpeed = 0;
      });
    }
    if (ui.btnDrumCW) {
      ui.btnDrumCW.addEventListener("click", () => {
        const d = drums.find((item) => item.id === selectedDrumId);
        if (d) d.rotSpeed = Math.min(5, d.rotSpeed + 0.75);
      });
    }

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
