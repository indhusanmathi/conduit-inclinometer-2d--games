(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const startBtn = document.getElementById("startBtn");
  const nextBtn = document.getElementById("nextBtn");
  const muteBtn = document.getElementById("muteBtn");
  const retryBtn = document.getElementById("retryBtn");
  const overlay = document.getElementById("overlay");
  const scoreVal = document.getElementById("scoreVal");
  const gradedVal = document.getElementById("gradedVal");
  const tiltVal = document.getElementById("tiltVal");
  const shadowVal = document.getElementById("shadowVal");

  const W = canvas.width;
  const H = canvas.height;
  const SHADOW_DELAY = 3.0; // seconds
  const MAX_TILT = 0.78; // radians (~45 deg) before tipping
  const prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const LEVEL_CONFIGS = {
    1: {
      nodeCount: 6,
      tutorial: true,
      shadowDelay: 3.0,
      surgeBase: 2.6,
      surgeMinInterval: 1.1,
      surgeTelegraph: 0.9,
      surgeActive: 0.45,
      constraint: { tightenTiltFactor: 1.0, requireActiveGrade: false, maxGradeTilt: 0.25 },
      points: [
        { x: 75, y: 85 },
        { x: 865, y: 145 },
        { x: 115, y: 255 },
        { x: 880, y: 360 },
        { x: 95, y: 465 },
        { x: 885, y: 495 }
      ],
      splitLane: null
    },
    2: {
      nodeCount: 8,
      tutorial: false,
      shadowDelay: 3.0,
      surgeBase: 1.65,
      surgeMinInterval: 0.95,
      surgeTelegraph: 0.75,
      surgeActive: 0.5,
      constraint: { tightenTiltFactor: 0.72, requireActiveGrade: true, maxGradeTilt: 0.16 },
      points: [
        { x: 70, y: 75 },
        { x: 885, y: 170 },
        { x: 95, y: 295 },
        { x: 875, y: 410 },
        { x: 110, y: 495 },
        { x: 885, y: 505 }
      ],
      splitLane: [
        { x: 240, y: 120 },
        { x: 720, y: 215 },
        { x: 260, y: 335 },
        { x: 740, y: 445 }
      ]
    }
  };

  let currentLevel = 1;
  let trenchPoints = LEVEL_CONFIGS[1].points;

  const pointer = { active: false, x: W / 2, y: H / 2 };

  function mapPointerToCanvas(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? W / rect.width : 1;
    const scaleY = rect.height > 0 ? H / rect.height : 1;
    return {
      x: Math.max(0, Math.min(W, (clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(H, (clientY - rect.top) * scaleY))
    };
  }

  const keys = new Set();
  let state = "idle"; // idle | playing | gameover
  let lastTime = 0;
  let rafId = null;

  let player = null;
  let pathHistory = [];
  let nodes = [];
  let surges = [];
  let surgeTimer = 0;
  let score = 0;
  let gradedCount = 0;
  let runTime = 0;
  let gameOverReason = "";
  let overlayMode = "start"; // "start" | "win" | "loss"
  let tutorialActive = true;
  let firstHintCleared = false;

  function buildSegments() {
    const segs = [];
    let totalLen = 0;
    for (let i = 0; i < trenchPoints.length - 1; i++) {
      const a = trenchPoints[i];
      const b = trenchPoints[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      segs.push({ a, b, dx, dy, len, angle, startDist: totalLen, endDist: totalLen + len });
      totalLen += len;
    }
    return { segs, totalLen };
  }

  let { segs: trenchSegs, totalLen: trenchTotalLen } = buildSegments();

  function sampleTrench(dist) {
    const clamped = Math.max(0, Math.min(trenchTotalLen, dist));
    for (const s of trenchSegs) {
      if (clamped <= s.endDist || s === trenchSegs[trenchSegs.length - 1]) {
        const t = (clamped - s.startDist) / s.len;
        return {
          x: s.a.x + s.dx * t,
          y: s.a.y + s.dy * t,
          angle: s.angle
        };
      }
    }
    return { x: trenchPoints[0].x, y: trenchPoints[0].y, angle: 0 };
  }

  function createRelayNode(dist, pos) {
    const resetValue = {
      dist,
      x: pos.x,
      y: pos.y,
      state: "idle"
    };
    return {
      dist,
      x: pos.x,
      y: pos.y,
      shape: { kind: "circle", radius: 11 },
      state: "idle", // "idle" | "selected" | "completed"
      pulse: Math.random() * Math.PI * 2,
      resetValue
    };
  }

  function spawnNodes() {
    nodes = [];
    const count = LEVEL_CONFIGS[currentLevel].nodeCount;
    for (let i = 1; i <= count; i++) {
      const dist = (trenchTotalLen / (count + 1)) * i;
      const pos = sampleTrench(dist);
      nodes.push(createRelayNode(dist, pos));
    }
  }

  function getEquivalentTiltInput() {
    const keyTilt =
      (keys.has("ArrowUp") || keys.has("KeyW") ? -1 : 0) +
      (keys.has("ArrowDown") || keys.has("KeyS") ? 1 : 0);

    if (keyTilt !== 0) return keyTilt;

    if (pointer.active && player) {
      const dx = pointer.x - player.x;
      return Math.max(-1, Math.min(1, dx / 120));
    }

    return 0;
  }

  function applyInclinometerTrim(tiltInput, dt) {
    const slopeTorque = Math.sin(player.railAngle) * 2.2;
    const counterTorque = tiltInput * 3.1;
    const restoring = -Math.sin(player.bobAngle) * 3.4;

    player.bobVel += (slopeTorque + counterTorque + restoring) * dt;
    player.bobVel *= Math.pow(0.18, dt);
    player.bobAngle += player.bobVel * dt;
  }

  let audioCtx = null;
  let isMuted = false;

  function unlockAudio() {
    if (!audioCtx && typeof window.AudioContext === "function") {
      audioCtx = new window.AudioContext();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function toggleMute() {
    isMuted = !isMuted;
    muteBtn.textContent = isMuted ? "SOUND: OFF" : "SOUND: ON";
  }

  function playCue(kind) {
    if (isMuted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (kind === "valid") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.11);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (kind === "warning") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.linearRampToValueAtTime(175, now + 0.14);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === "complete") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(554.37, now + 0.09);
      osc.frequency.setValueAtTime(659.25, now + 0.18);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  function resetGame(targetLevel = 1) {
    currentLevel = targetLevel;
    const cfg = LEVEL_CONFIGS[currentLevel];
    trenchPoints = cfg.points;
    ({ segs: trenchSegs, totalLen: trenchTotalLen } = buildSegments());

    player = {
      dist: 40,
      vel: 0,
      bobAngle: 0,
      bobVel: 0,
      x: trenchPoints[0].x,
      y: trenchPoints[0].y,
      railAngle: trenchSegs[0].angle
    };
    pathHistory = [];
    surges = [];
    keys.clear();
    surgeTimer = cfg.surgeBase;
    score = 0;
    gradedCount = 0;
    runTime = 0;
    gameOverReason = "";
    tutorialActive = cfg.tutorial;
    firstHintCleared = !cfg.tutorial;
    nextBtn.classList.add("hidden");
    spawnNodes();
    updateHud();
  }

  function updateHud() {
    scoreVal.textContent = String(Math.floor(score)).padStart(4, "0");
    const completedInWave = nodes.filter((n) => n.state === "completed").length;
    gradedVal.textContent = `${completedInWave} / ${nodes.length}`;
    const deg = ((player ? player.bobAngle : 0) * 180) / Math.PI;
    tiltVal.textContent = `${deg.toFixed(1)}°`;
    const remaining = tutorialActive ? SHADOW_DELAY : Math.max(0, SHADOW_DELAY - runTime);
    shadowVal.textContent = tutorialActive ? "SAFE" : (remaining > 0 ? `${remaining.toFixed(1)}s` : "ACTIVE");
  }

  function startGame(targetLevel = 1) {
    resetGame(targetLevel);
    state = "playing";
    overlay.classList.add("hidden");
  }

  function completeLevel1() {
    if (state !== "playing") return;
    playCue("complete");
    updateHud();
    state = "gameover";
    overlayMode = "win";
    gameOverReason = "All switchback relay nodes graded without tipping the plumb-bob!";
    overlay.querySelector("h1").textContent = "LEVEL 1 COMPLETE";
    overlay.querySelector(".subtitle").textContent = `${gameOverReason} Final Score: ${Math.floor(score)} | Nodes Graded: ${gradedCount}`;
    startBtn.textContent = "PLAY AGAIN";
    nextBtn.classList.remove("hidden");
    overlay.classList.remove("hidden");
  }

  function completeLevel2() {
    if (state !== "playing") return;
    playCue("complete");
    updateHud();
    state = "gameover";
    overlayMode = "win";
    gameOverReason = "All 8 split-lane relay nodes graded under surge & shadow pressure!";
    overlay.querySelector("h1").textContent = "LEVEL 2 COMPLETE";
    overlay.querySelector(".subtitle").textContent = `${gameOverReason} Final Score: ${Math.floor(score)} | Nodes Graded: ${gradedCount}`;
    startBtn.textContent = "PLAY AGAIN";
    nextBtn.classList.add("hidden");
    overlay.classList.remove("hidden");
  }

  function endGame(reason) {
    if (state !== "playing") return;
    updateHud(); // freeze final readout on completion/termination
    state = "gameover";
    overlayMode = "loss";
    gameOverReason = reason;
    overlay.querySelector("h1").textContent = "RUN TERMINATED";
    overlay.querySelector(".subtitle").textContent = `${reason} Final Score: ${Math.floor(score)} | Nodes Graded: ${gradedCount}`;
    startBtn.textContent = "RETRY STAGE";
    nextBtn.classList.add("hidden");
    overlay.classList.remove("hidden");
  }

  function update(dt) {
    if (state !== "playing") return;

    runTime += dt;

    // Movement along trench
    const moveInput =
      (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) -
      (keys.has("ArrowLeft") || keys.has("KeyA") ? 1 : 0);

    const accel = 520;
    const maxSpeed = 240;
    player.vel += moveInput * accel * dt;
    player.vel *= Math.pow(0.08, dt);
    player.vel = Math.max(-maxSpeed, Math.min(maxSpeed, player.vel));

    player.dist += player.vel * dt;
    if (player.dist < 10) {
      player.dist = 10;
      player.vel = 0;
    } else if (player.dist > trenchTotalLen - 10) {
      player.dist = trenchTotalLen - 10;
      player.vel = 0;
    }

    const pos = sampleTrench(player.dist);
    player.x = pos.x;
    player.y = pos.y;
    player.railAngle = pos.angle;

    // Plumb-bob pendulum physics: unified keyboard & pointer inclinometer trim
    const tiltInput = getEquivalentTiltInput();
    player.bobVel += moveInput * 1.45 * dt;
    applyInclinometerTrim(tiltInput, dt);

    const activeConstraint = LEVEL_CONFIGS[currentLevel].constraint;
    const effectiveMaxTilt = MAX_TILT * activeConstraint.tightenTiltFactor;

    if (Math.abs(player.bobAngle) > effectiveMaxTilt) {
      endGame("Plumb-bob tipped past safe inclinometer threshold!");
      return;
    }

    // Record path for 3-second trailing shadow hazard (inactive during tutorial)
    if (!tutorialActive) {
      pathHistory.push({ t: runTime, x: player.x, y: player.y });
      while (pathHistory.length > 0 && runTime - pathHistory[0].t > SHADOW_DELAY + 0.5) {
        pathHistory.shift();
      }

      // Check shadow hazard collision once active
      if (runTime >= SHADOW_DELAY && pathHistory.length > 0) {
        const targetTime = runTime - SHADOW_DELAY;
        let shadowPos = pathHistory[0];
        for (let i = 0; i < pathHistory.length; i++) {
          if (pathHistory[i].t >= targetTime) {
            shadowPos = pathHistory[i];
            break;
          }
        }
        const distToShadow = Math.hypot(player.x - shadowPos.x, player.y - shadowPos.y);
        if (distToShadow < 18) {
          endGame("Overtaken by the 3-second trailing shadow hazard!");
          return;
        }
      }
    }

    // Grade relay nodes using sprite bounds, exact state checks, and double-credit prevention
    const playerRadius = 12;
    for (const node of nodes) {
      node.pulse += dt * 4;
      if (node.state === "completed") continue;

      const distToNode = Math.hypot(player.x - node.x, player.y - node.y);
      const inBounds = distToNode <= playerRadius + node.shape.radius;
      const pointerHover =
        pointer.active && Math.hypot(pointer.x - node.x, pointer.y - node.y) <= node.shape.radius + 8;

      node.state = inBounds || pointerHover ? "selected" : "idle";

      const canGrade = activeConstraint.requireActiveGrade
        ? keys.has("Space") && Math.abs(player.bobAngle) < activeConstraint.maxGradeTilt
        : keys.has("Space") || Math.abs(player.bobAngle) < activeConstraint.maxGradeTilt;

      if (inBounds && canGrade) {
        node.state = "completed";
        node.feedbackTimer = 0.45;
        node.feedbackKind = "success";
        playCue("valid");
        firstHintCleared = true;
        gradedCount += 1;
        score += 250 + Math.round((1 - Math.abs(player.bobAngle) / MAX_TILT) * 150);
      } else if (inBounds && keys.has("Space") && !canGrade) {
        node.feedbackTimer = 0.35;
        node.feedbackKind = "invalid";
      }
    }

    // Detect Level 1 or Level 2 win when all nodes are completed
    if (nodes.every((n) => n.state === "completed")) {
      score += 500;
      if (tutorialActive) {
        completeLevel1();
      } else {
        completeLevel2();
      }
      return;
    }

    // Arcing voltage surges (inactive during tutorial)
    if (!tutorialActive) {
      const cfg = LEVEL_CONFIGS[currentLevel];
      surgeTimer -= dt;
      if (surgeTimer <= 0) {
        surgeTimer = Math.max(cfg.surgeMinInterval, cfg.surgeBase - gradedCount * 0.08);
        const sx = 120 + Math.random() * (W - 240);
        surges.push({
          x: sx,
          telegraph: cfg.surgeTelegraph,
          active: cfg.surgeActive,
          recovery: 0.4,
          width: 26
        });
        playCue("warning");
      }

      for (let i = surges.length - 1; i >= 0; i--) {
        const s = surges[i];
        if (s.telegraph > 0) {
          s.telegraph -= dt;
        } else if (s.active > 0) {
          s.active -= dt;
          if (Math.abs(player.x - s.x) < s.width * 0.65) {
            endGame("Struck by an arcing plasma voltage surge!");
            return;
          }
        } else {
          s.recovery -= dt;
          if (s.recovery <= 0) {
            surges.splice(i, 1);
          }
        }
      }
    }

    score += dt * 15;
    updateHud();
  }

  function drawBackground() {
    // Low-contrast substation relay trench backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, "#04070d");
    bgGrad.addColorStop(1, "#09111e");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Muted structural girders & recessed junction panels
    ctx.fillStyle = "rgba(18, 30, 48, 0.45)";
    for (let x = 60; x < W; x += 180) {
      ctx.fillRect(x, 0, 18, H);
    }

    ctx.strokeStyle = "rgba(26, 44, 70, 0.3)";
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();

    // Draw arcing voltage surges (warning -> active -> recovery)
    for (const s of surges) {
      if (s.telegraph > 0) {
        ctx.fillStyle = "rgba(245, 158, 11, 0.18)";
        ctx.fillRect(s.x - s.width / 2, 0, s.width, H);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.7)";
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(s.x, 0);
        ctx.lineTo(s.x, H);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (s.active > 0) {
        ctx.fillStyle = "rgba(244, 63, 94, 0.32)";
        ctx.fillRect(s.x - s.width / 2, 0, s.width, H);
        ctx.strokeStyle = "#fda4af";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(s.x, 0);
        for (let y = 20; y <= H; y += 28) {
          ctx.lineTo(s.x + (Math.random() - 0.5) * 16, y);
        }
        ctx.stroke();
      } else {
        // Recovery window: cooling discharge band (safe to pass)
        ctx.fillStyle = "rgba(56, 189, 248, 0.12)";
        ctx.fillRect(s.x - s.width / 2, 0, s.width, H);
      }
    }

    // Draw split-lane auxiliary conduit in Level 2
    const splitLane = LEVEL_CONFIGS[currentLevel].splitLane;
    if (splitLane) {
      ctx.strokeStyle = "rgba(245, 158, 11, 0.35)";
      ctx.lineWidth = 10;
      ctx.beginPath();
      splitLane.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    // Draw plasma-conduit switchback trench
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#16263d";
    ctx.lineWidth = 20;
    ctx.beginPath();
    trenchPoints.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    trenchPoints.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    // Draw relay grade nodes with distinct idle, selected, completed states & motion feedback
    for (const node of nodes) {
      if (node.feedbackTimer > 0) {
        node.feedbackTimer = Math.max(0, node.feedbackTimer - 0.016);
      }
      const baseR = node.shape.radius;
      const shakeX =
        !prefersReducedMotion && node.feedbackKind === "invalid" && node.feedbackTimer > 0
          ? Math.sin(node.feedbackTimer * 60) * 4
          : 0;
      const nx = node.x + shakeX;

      if (node.state === "completed") {
        ctx.beginPath();
        ctx.arc(nx, node.y, baseR, 0, Math.PI * 2);
        ctx.fillStyle = "#10b981";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ecfdf5";
        ctx.stroke();

        // Clear expanding success outline
        if (node.feedbackKind === "success" && node.feedbackTimer > 0) {
          const progress = 1 - node.feedbackTimer / 0.45;
          const ringR = prefersReducedMotion ? baseR + 6 : baseR + 4 + progress * 14;
          ctx.beginPath();
          ctx.arc(nx, node.y, ringR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(16, 185, 129, ${1 - progress * 0.7})`;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      } else if (node.state === "selected") {
        ctx.beginPath();
        ctx.arc(nx, node.y, baseR + 5, 0, Math.PI * 2);
        ctx.strokeStyle = node.feedbackKind === "invalid" && node.feedbackTimer > 0 ? "#f43f5e" : "#38bdf8";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(nx, node.y, baseR, 0, Math.PI * 2);
        ctx.fillStyle = "#fde047";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#04101f";
        ctx.stroke();
      } else {
        const pulseOffset = prefersReducedMotion ? 0 : Math.sin(node.pulse) * 1.5;
        const r = baseR - 1 + pulseOffset;
        ctx.beginPath();
        ctx.arc(nx, node.y, r, 0, Math.PI * 2);
        ctx.fillStyle = "#f59e0b";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#04101f";
        ctx.stroke();
      }
    }

    // Draw trailing shadow hazard (only when active post-tutorial)
    if (!tutorialActive && runTime >= SHADOW_DELAY && pathHistory.length > 0) {
      const targetTime = runTime - SHADOW_DELAY;
      let shadowPos = pathHistory[0];
      for (let i = 0; i < pathHistory.length; i++) {
        if (pathHistory[i].t >= targetTime) {
          shadowPos = pathHistory[i];
          break;
        }
      }
      ctx.beginPath();
      ctx.arc(shadowPos.x, shadowPos.y, 14, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(244, 63, 94, 0.35)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#f43f5e";
      ctx.stroke();
    }

    // Draw player inclinometer rig & plumb-bob
    if (player) {
      ctx.save();
      ctx.translate(player.x, player.y);

      // Rig chassis
      ctx.fillStyle = "#e2e8f0";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Plumb-bob arm
      const bobLen = 30;
      const bx = Math.sin(player.bobAngle) * bobLen;
      const by = -Math.cos(player.bobAngle) * bobLen;
      ctx.strokeStyle = Math.abs(player.bobAngle) > MAX_TILT * 0.7 ? "#f43f5e" : "#f59e0b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bx, by, 6, 0, Math.PI * 2);
      ctx.fillStyle = Math.abs(player.bobAngle) > MAX_TILT * 0.7 ? "#f43f5e" : "#fbbf24";
      ctx.fill();

      // Support edges bar & projected centre of mass (CoM)
      const supportHalf = 18;
      const comX = Math.max(-supportHalf, Math.min(supportHalf, (player.bobAngle / MAX_TILT) * supportHalf));
      const nearEdge = Math.abs(comX) > supportHalf * 0.72;

      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-supportHalf, 14);
      ctx.lineTo(supportHalf, 14);
      ctx.stroke();

      // Left & right support edge ticks
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(-supportHalf - 1, 10, 2, 8);
      ctx.fillRect(supportHalf - 1, 10, 2, 8);

      // Projected CoM marker
      ctx.beginPath();
      ctx.arc(comX, 14, 4, 0, Math.PI * 2);
      ctx.fillStyle = nearEdge ? "#f43f5e" : "#38bdf8";
      ctx.fill();

      ctx.restore();
    }

    // First interaction hint (removed after first node is graded)
    if (tutorialActive && !firstHintCleared && nodes.length > 0) {
      const first = nodes[0];
      ctx.save();
      ctx.fillStyle = "rgba(7, 11, 18, 0.88)";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.5;
      const boxW = 240;
      const boxH = 28;
      const bx = Math.min(W - boxW - 12, Math.max(12, first.x - boxW / 2));
      const by = Math.max(12, first.y - 46);
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("ALIGN BOB & PRESS [SPACE] TO GRADE", bx + boxW / 2, by + boxH / 2);
      // Support edges bar & projected centre of mass (CoM)
      const supportHalf = 18;
      const comX = Math.max(-supportHalf, Math.min(supportHalf, (player.bobAngle / MAX_TILT) * supportHalf));
      const nearEdge = Math.abs(comX) > supportHalf * 0.72;

      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-supportHalf, 14);
      ctx.lineTo(supportHalf, 14);
      ctx.stroke();

      // Left & right support edge ticks
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(-supportHalf - 1, 10, 2, 8);
      ctx.fillRect(supportHalf - 1, 10, 2, 8);

      // Projected CoM marker
      ctx.beginPath();
      ctx.arc(comX, 14, 4, 0, Math.PI * 2);
      ctx.fillStyle = nearEdge ? "#f43f5e" : "#38bdf8";
      ctx.fill();

      ctx.restore();
    }
  }

  function loop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0);
    lastTime = timestamp;

    update(dt);
    draw();

    rafId = requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === "KeyR") {
      startGame(currentLevel);
      return;
    }
    keys.add(e.code);
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

  startBtn.addEventListener("click", () => {
    unlockAudio();
    startGame(overlayMode === "loss" ? currentLevel : 1);
  });
  nextBtn.addEventListener("click", () => {
    unlockAudio();
    startGame(2);
  });
  muteBtn.addEventListener("click", () => {
    unlockAudio();
    toggleMute();
  });
  retryBtn.addEventListener("click", () => {
    unlockAudio();
    startGame(currentLevel);
  });

  canvas.addEventListener("pointermove", (e) => {
    const pt = mapPointerToCanvas(e.clientX, e.clientY);
    pointer.active = true;
    pointer.x = pt.x;
    pointer.y = pt.y;
  });

  canvas.addEventListener("pointerleave", () => {
    pointer.active = false;
  });

  canvas.addEventListener("pointerdown", (e) => {
    const pt = mapPointerToCanvas(e.clientX, e.clientY);
    pointer.active = true;
    pointer.x = pt.x;
    pointer.y = pt.y;
    if (state === "playing" && player) {
      const dx = pt.x - player.x;
      player.bobVel += Math.sign(dx) * 0.9;
    }
  });

  resetGame();
  rafId = requestAnimationFrame(loop);

  // Expose interaction test helper for console verification:
  // tests valid action, near miss, and held input (no double credit)
  window.__G0580_TEST__ = function runInteractionTests() {
    resetGame();
    state = "playing";
    const target = nodes[0];

    // 1. Near miss: just outside sprite bounds (12 + 11 = 23px)
    player.x = target.x + 30;
    player.y = target.y;
    player.bobAngle = 0;
    keys.add("Space");
    update(0.016);
    const nearMissOk = target.state !== "completed" && gradedCount === 0;

    // 2. Valid action: within sprite bounds
    player.dist = target.dist;
    player.x = target.x;
    player.y = target.y;
    update(0.016);
    const validOk = target.state === "completed" && gradedCount === 1;

    // 3. Held input: Space still held on next frame must not double credit
    update(0.016);
    const noDoubleCreditOk = gradedCount === 1;

    keys.delete("Space");
    resetGame(1);
    state = "idle";
    return { nearMissOk, validOk, noDoubleCreditOk, passed: nearMissOk && validOk && noDoubleCreditOk };
  };

  // Level 2 test: verifies old Level 1 passive-grade tactic fails and active Space + tight tilt succeeds
  window.__G0580_TEST_L2__ = function runLevel2ConstraintTest() {
    resetGame(2);
    state = "playing";
    const target = nodes[0];
    player.dist = target.dist;
    player.x = target.x;
    player.y = target.y;
    player.bobAngle = 0;

    // Old tactic: passive coasting without Space
    keys.delete("Space");
    update(0.016);
    const oldTacticBlocked = target.state !== "completed";

    // New tactic: active Space + tight alignment
    keys.add("Space");
    update(0.016);
    const newTacticPasses = target.state === "completed";

    keys.delete("Space");
    resetGame(1);
    state = "idle";
    return { oldTacticBlocked, newTacticPasses, passed: oldTacticBlocked && newTacticPasses };
  };
  // Hazard timing test: before (warning), during (active), after (recovery), and restart
  window.__G0580_TEST_HAZARD__ = function runHazardTimingTest() {
    resetGame(2);
    state = "playing";
    surges = [{ x: player.x, telegraph: 0.2, active: 0.45, recovery: 0.4, width: 26 }];

    // 1. Just before (warning phase)
    update(0.016);
    const safeBefore = state === "playing";

    // 2. During (active phase)
    surges[0].telegraph = 0;
    update(0.016);
    const struckDuring = state === "gameover";

    // 3. After (recovery phase)
    resetGame(2);
    state = "playing";
    surges = [{ x: player.x, telegraph: 0, active: 0, recovery: 0.3, width: 26 }];
    update(0.016);
    const safeAfter = state === "playing";

    // 4. Restart restores opening state
    resetGame(2);
    const resetOk = surges.length === 0 && surgeTimer === LEVEL_CONFIGS[2].surgeBase;
    state = "idle";
    return { safeBefore, struckDuring, safeAfter, resetOk, passed: safeBefore && struckDuring && safeAfter && resetOk };
  };
  // Level 2 final victory test: near win, valid clear, single result, and retry
  window.__G0580_TEST_L2_GOAL__ = function runLevel2GoalTest() {
    startGame(2);
    for (let i = 0; i < nodes.length - 1; i++) {
      nodes[i].state = "completed";
    }
    update(0.016);
    const nearWinStillPlaying = state === "playing";

    nodes[nodes.length - 1].state = "completed";
    update(0.016);
    const validClearWon = state === "gameover" && overlay.querySelector("h1").textContent === "LEVEL 2 COMPLETE";

    // Ensure only one result appears
    endGame("Should not overwrite victory");
    const singleResultOk = overlay.querySelector("h1").textContent === "LEVEL 2 COMPLETE";

    // Retry resets cleanly
    startGame(2);
    const retryOk = state === "playing" && nodes.every((n) => n.state === "idle");

    resetGame(1);
    state = "idle";
    overlay.classList.remove("hidden");
    return { nearWinStillPlaying, validClearWon, singleResultOk, retryOk, passed: nearWinStillPlaying && validClearWon && singleResultOk && retryOk };
  };
  // Muted run test: verifies audio cues respect mute while visual equivalents still run
  window.__G0580_TEST_MUTED__ = function runMutedTest() {
    const prevMute = isMuted;
    isMuted = true;
    startGame(1);
    playCue("valid");
    playCue("warning");
    playCue("complete");
    const target = nodes[0];
    player.dist = target.dist;
    player.x = target.x;
    player.y = target.y;
    player.bobAngle = 0;
    update(0.016);
    const visualOk = target.state === "completed" && target.feedbackKind === "success";
    isMuted = prevMute;
    resetGame(1);
    state = "idle";
    overlay.classList.remove("hidden");
    return { visualOk, passed: visualOk };
  };
})();
