const canvas = document.getElementById('volcanicCanvas');
const ctx = canvas.getContext('2d');
const statsEl = document.getElementById('stats');

let W = 0;
let H = 0;

function resize() {
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// Movement & physics constants
const WALL_W = 54;
const FLOOR_SLAB_H = 14;
const MAX_SPEED = 310;
const GROUND_ACCEL = 2200;
const GROUND_DECEL = 2600;
const AIR_ACCEL = 1400;
const AIR_DECEL = 520;
const GRAVITY = 1420;
const JUMP_VY = -580;

// Input handling
const keys = {};
const BLOCK_SCROLL = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

window.addEventListener('keydown', (e) => {
  if (BLOCK_SCROLL.has(e.code)) e.preventDefault();
  const wasDown = Boolean(keys[e.code]);
  keys[e.code] = true;
  if (!wasDown && (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space')) {
    player.jumpBuffer = 0.12;
  }
  if (!wasDown && e.code === 'KeyJ') triggerAttack();
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if ((e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') && player.vy < -180) {
    player.vy *= 0.55;
  }
});

window.addEventListener('blur', () => {
  for (const k of Object.keys(keys)) keys[k] = false;
});

canvas.addEventListener('mousedown', () => triggerAttack());

function moveTowards(cur, target, maxDelta) {
  if (cur < target) return Math.min(cur + maxDelta, target);
  if (cur > target) return Math.max(cur - maxDelta, target);
  return target;
}

function getLavaY() {
  return Math.floor(H * 0.8);
}

function getFloorSurfaceY() {
  return getLavaY() - FLOOR_SLAB_H;
}

function getPlatforms() {
  const sy = getFloorSurfaceY();
  return [
    { x: W * 0.14, y: sy - 102, w: 170, h: 20 },
    { x: W * 0.41, y: sy - 178, w: 205, h: 20 },
    { x: W * 0.69, y: sy - 114, w: 170, h: 20 },
  ];
}

// Player state
const player = {
  x: 160,
  y: 220,
  vx: 0,
  vy: 0,
  w: 28,
  h: 44,
  facing: 1,
  onGround: false,
  coyoteTimer: 0,
  jumpBuffer: 0,
  attackTimer: 0,
  attackCooldown: 0,
  walkCycle: 0,
};

// Training dummy state
const dummy = {
  xRatio: 0.76,
  wobble: 0,
  hitTimer: 0,
  hits: 0,
};

function getDummyBox() {
  const sy = getFloorSurfaceY();
  const dx = W * dummy.xRatio;
  return { x: dx - 14, y: sy - 76, w: 28, h: 76 };
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// Particles & ambient embers
const sparks = [];
function spawnSparks(x, y, count, color) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const spd = 60 + Math.random() * 190;
    sparks.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - 65,
      life: 0.35 + Math.random() * 0.45,
      maxLife: 0.8,
      size: 2 + Math.random() * 3,
      color,
    });
  }
}

// Interactive movable basalt bridge (drag with mouse or hold Q/E)
const movableBridge = {
  xRatio: 0.5,
  yOff: 120,
  w: 150,
  h: 22,
  dragging: false,
  dragOffsetX: 0,
};

function getMovableBridgeRect() {
  const sy = getFloorSurfaceY();
  const minX = WALL_W + 40;
  const maxX = W - WALL_W - 40 - movableBridge.w;
  const x = Math.max(minX, Math.min(maxX, W * movableBridge.xRatio - movableBridge.w / 2));
  return { x, y: sy - movableBridge.yOff, w: movableBridge.w, h: movableBridge.h };
}

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const br = getMovableBridgeRect();
  if (mx >= br.x && mx <= br.x + br.w && my >= br.y - 10 && my <= br.y + br.h + 10) {
    movableBridge.dragging = true;
    movableBridge.dragOffsetX = mx - (br.x + br.w / 2);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!movableBridge.dragging) return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  movableBridge.xRatio = Math.max(0.16, Math.min(0.84, (mx - movableBridge.dragOffsetX) / W));
});

window.addEventListener('pointerup', () => {
  movableBridge.dragging = false;
});

// Periodically activating basalt vents with warning indicators
const basaltVents = [
  { xRatio: 0.30, w: 32, h: 26, cycle: 4.4, phase: 0.2, warning: false, warningProgress: 0, active: false },
  { xRatio: 0.52, w: 36, h: 30, cycle: 4.0, phase: 1.9, warning: false, warningProgress: 0, active: false },
  { xRatio: 0.72, w: 32, h: 26, cycle: 4.6, phase: 3.1, warning: false, warningProgress: 0, active: false },
];
const ventPlumes = [];

// Distance-faded puzzle indicators revealed as the player approaches through the fog
const puzzleIndicators = [
  { xRatio: 0.21, yOff: 146, label: '1:2', title: 'Octave' },
  { xRatio: 0.49, yOff: 222, label: '1:3', title: 'Twelfth' },
  { xRatio: 0.76, yOff: 158, label: '2:3', title: 'Fifth' },
  { xRatio: 0.89, yOff: 72, label: '3:4', title: 'Fourth' },
];

const embers = Array.from({ length: 58 }, () => ({
  x: Math.random(),
  y: Math.random(),
  r: 1 + Math.random() * 2.4,
  speed: 0.03 + Math.random() * 0.06,
  drift: (Math.random() - 0.5) * 0.018,
  phase: Math.random() * Math.PI * 2,
}));

const stalactites = Array.from({ length: 24 }, (_, i) => ({
  xRatio: (i + 0.3) / 24,
  w: 18 + (i % 5) * 10,
  h: 32 + ((i * 19) % 68),
}));

// Multiple animated drifting volcanic fog layers
const fogBanks = [
  // Deep smoky back-cavern mist
  ...Array.from({ length: 7 }, (_, i) => ({
    x: i / 7,
    yRatio: 0.28 + (i % 3) * 0.14,
    wRatio: 0.34 + (i % 2) * 0.12,
    h: 95 + (i % 3) * 35,
    speed: 0.012 + (i % 3) * 0.005,
    alpha: 0.08 + (i % 2) * 0.03,
    tint: '140, 82, 70',
    phase: i * 1.1,
  })),
  // Mid-ground warm ash haze
  ...Array.from({ length: 6 }, (_, i) => ({
    x: i / 6,
    yRatio: 0.56 + (i % 2) * 0.1,
    wRatio: 0.30 + (i % 3) * 0.08,
    h: 72 + (i % 2) * 28,
    speed: -0.018 - (i % 3) * 0.006,
    alpha: 0.11 + (i % 2) * 0.03,
    tint: '195, 92, 52',
    phase: i * 1.7,
  })),
  // Low foreground heat fog skimming the lava pool
  ...Array.from({ length: 6 }, (_, i) => ({
    x: i / 6,
    yRatio: 0.74 + (i % 2) * 0.05,
    wRatio: 0.28 + (i % 2) * 0.14,
    h: 58 + (i % 3) * 18,
    speed: 0.028 + (i % 2) * 0.01,
    alpha: 0.14,
    tint: '255, 118, 52',
    phase: i * 2.3,
  })),
];

function triggerAttack() {
  if (player.attackCooldown > 0) return;
  player.attackTimer = 0.18;
  player.attackCooldown = 0.3;

  const reach = 56;
  const hitBox = {
    x: player.facing === 1 ? player.x + player.w : player.x - reach,
    y: player.y,
    w: reach,
    h: player.h,
  };
  const dBox = getDummyBox();
  if (rectsOverlap(hitBox, { x: dBox.x - 10, y: dBox.y, w: dBox.w + 20, h: dBox.h })) {
    dummy.hits += 1;
    dummy.hitTimer = 0.24;
    dummy.wobble = player.facing * 0.36;
    statsEl.textContent = `Dummy Hits: ${dummy.hits}`;
    spawnSparks(dBox.x + dBox.w / 2, dBox.y + 34, 15, '#ffaa44');
  }
}

function update(dt, nowSec) {
  const sy = getFloorSurfaceY();
  const lavaY = getLavaY();
  const platforms = [...getPlatforms(), getMovableBridgeRect()];
  const dBox = getDummyBox();
  const wasOnGround = player.onGround;

  // Move basalt bridge smoothly with Q / E keys
  if (keys['KeyQ']) movableBridge.xRatio = Math.max(0.16, movableBridge.xRatio - 0.32 * dt);
  if (keys['KeyE']) movableBridge.xRatio = Math.min(0.84, movableBridge.xRatio + 0.32 * dt);

  // Update activating basalt vents
  for (const v of basaltVents) {
    const vx = W * v.xRatio;
    const cyclePos = ((nowSec + v.phase) % v.cycle) / v.cycle;
    v.warning = cyclePos >= 0.44 && cyclePos < 0.66;
    v.warningProgress = v.warning ? (cyclePos - 0.44) / 0.22 : 0;
    v.active = cyclePos >= 0.66 && cyclePos < 0.92;

    if (v.warning && Math.random() < 0.2) {
      ventPlumes.push({
        x: vx + (Math.random() - 0.5) * v.w * 0.4,
        y: lavaY - v.h,
        vx: (Math.random() - 0.5) * 18,
        vy: -55 - Math.random() * 45,
        r: 2 + Math.random() * 3,
        life: 0.3 + Math.random() * 0.2,
        maxLife: 0.5,
        hot: true,
      });
    }
    if (v.active && Math.random() < 0.55) {
      ventPlumes.push({
        x: vx + (Math.random() - 0.5) * v.w * 0.5,
        y: lavaY - v.h,
        vx: (Math.random() - 0.5) * 26,
        vy: -165 - Math.random() * 130,
        r: 5 + Math.random() * 8,
        life: 0.65 + Math.random() * 0.45,
        maxLife: 1.1,
        hot: Math.random() < 0.4,
      });
    }

    const px = player.x + player.w / 2;
    if (v.active && Math.abs(px - vx) < v.w * 0.9 && player.y + player.h > lavaY - 240 && player.y < lavaY) {
      player.vy = Math.max(-420, player.vy - 1750 * dt);
    }
  }
  for (let i = ventPlumes.length - 1; i >= 0; i--) {
    const pl = ventPlumes[i];
    pl.x += pl.vx * dt;
    pl.y += pl.vy * dt;
    pl.r += 14 * dt;
    pl.life -= dt;
    if (pl.life <= 0) ventPlumes.splice(i, 1);
  }

  if (player.coyoteTimer > 0) player.coyoteTimer -= dt;
  if (player.jumpBuffer > 0) player.jumpBuffer -= dt;

  // Horizontal smooth movement
  let move = 0;
  if (keys['KeyA'] || keys['ArrowLeft']) move -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) move += 1;

  const accel = player.onGround ? GROUND_ACCEL : AIR_ACCEL;
  const decel = player.onGround ? GROUND_DECEL : AIR_DECEL;
  player.vx = moveTowards(player.vx, move * MAX_SPEED, (move !== 0 ? accel : decel) * dt);
  if (move !== 0) player.facing = move;
  if (player.onGround && Math.abs(player.vx) > 20) {
    player.walkCycle += dt * (4 + Math.abs(player.vx) * 0.025);
  }

  // Jump with coyote time & buffering
  if (player.jumpBuffer > 0 && player.coyoteTimer > 0) {
    player.vy = JUMP_VY;
    player.onGround = false;
    player.coyoteTimer = 0;
    player.jumpBuffer = 0;
    spawnSparks(player.x + player.w / 2, player.y + player.h, 7, '#ff7733');
  }

  player.vy = Math.min(player.vy + GRAVITY * dt, 980);

  // Horizontal integration + wall/dummy collision
  const prevRight = player.x + player.w;
  const prevLeft = player.x;
  player.x += player.vx * dt;

  if (player.x < WALL_W) {
    player.x = WALL_W;
    player.vx = 0;
  } else if (player.x + player.w > W - WALL_W) {
    player.x = W - WALL_W - player.w;
    player.vx = 0;
  }

  if (rectsOverlap(player, dBox)) {
    if (player.vx > 0 && prevRight <= dBox.x + 8) {
      player.x = dBox.x - player.w;
      player.vx = 0;
      dummy.wobble = Math.max(dummy.wobble, 0.06);
    } else if (player.vx < 0 && prevLeft >= dBox.x + dBox.w - 8) {
      player.x = dBox.x + dBox.w;
      player.vx = 0;
      dummy.wobble = Math.min(dummy.wobble, -0.06);
    }
  }

  // Vertical integration + platform/floor collision
  const prevBottom = player.y + player.h;
  player.y += player.vy * dt;
  player.onGround = false;

  if (player.y < 0) {
    player.y = 0;
    if (player.vy < 0) player.vy = 0;
  }

  if (player.vy >= 0) {
    for (const p of platforms) {
      if (
        player.x + player.w > p.x &&
        player.x < p.x + p.w &&
        prevBottom <= p.y + 8 &&
        player.y + player.h >= p.y
      ) {
        if (!wasOnGround && player.vy > 220) spawnSparks(player.x + player.w / 2, p.y, 5, '#cc8866');
        player.y = p.y - player.h;
        player.vy = 0;
        player.onGround = true;
        break;
      }
    }
  }

  if (!player.onGround && player.vy >= 0 && rectsOverlap(player, dBox) && prevBottom <= dBox.y + 10) {
    player.y = dBox.y - player.h;
    player.vy = 0;
    player.onGround = true;
  }

  if (player.y + player.h >= sy) {
    if (!wasOnGround && player.vy > 220) spawnSparks(player.x + player.w / 2, sy, 6, '#cc8866');
    player.y = sy - player.h;
    player.vy = 0;
    player.onGround = true;
  }

  if (player.onGround) player.coyoteTimer = 0.1;

  if (player.attackTimer > 0) player.attackTimer -= dt;
  if (player.attackCooldown > 0) player.attackCooldown -= dt;
  if (dummy.hitTimer > 0) dummy.hitTimer -= dt;
  dummy.wobble *= Math.pow(0.01, dt);

  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 380 * dt;
    p.life -= dt;
    if (p.life <= 0) sparks.splice(i, 1);
  }

  for (const e of embers) {
    e.y -= e.speed * dt;
    e.x += (e.drift + Math.sin(nowSec * 2 + e.phase) * 0.008) * dt;
    if (e.y < 0) {
      e.y = 0.92;
      e.x = Math.random();
    }
  }

  for (const f of fogBanks) {
    f.x += f.speed * dt;
    if (f.x > 1.35) f.x = -0.35;
    if (f.x < -0.35) f.x = 1.35;
  }
}

function drawFog(t, layerFilter) {
  for (const f of fogBanks) {
    if (layerFilter === 'back' && f.yRatio >= 0.56) continue;
    if (layerFilter === 'front' && f.yRatio < 0.56) continue;
    const cx = f.x * W;
    const cy = f.yRatio * H + Math.sin(t * 0.65 + f.phase) * 10;
    const rx = f.wRatio * W * 0.5;
    const ry = f.h * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    grad.addColorStop(0, `rgba(${f.tint}, ${f.alpha})`);
    grad.addColorStop(0.55, `rgba(${f.tint}, ${f.alpha * 0.45})`);
    grad.addColorStop(1, `rgba(${f.tint}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawScenery(t) {
  const lavaY = getLavaY();
  const sy = getFloorSurfaceY();

  // Dark underground cavern gradient
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#050204');
  bg.addColorStop(0.55, '#12070b');
  bg.addColorStop(0.84, '#2a0d0a');
  bg.addColorStop(1, '#54160a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Columnar lava basalt wall across the background
  const colW = 54;
  const cols = Math.ceil(W / colW) + 1;
  for (let i = 0; i < cols; i++) {
    const x = i * colW;
    const shade = 18 + (i % 3) * 6;
    ctx.fillStyle = `rgb(${shade + 9}, ${shade}, ${shade + 4})`;
    ctx.fillRect(x, 0, colW - 2, lavaY);

    // Pulsing molten lava veins between basalt columns
    if (i % 2 === 0) {
      const pulse = 0.38 + Math.sin(t * 2.5 + i) * 0.16;
      ctx.fillStyle = `rgba(255, 92, 22, ${pulse})`;
      ctx.fillRect(x + colW - 3, 28 + (i % 4) * 32, 3, lavaY - 40);
    }
  }

  // Branching glowing fissures on the basalt wall
  ctx.save();
  ctx.strokeStyle = `rgba(255, 115, 35, ${0.32 + Math.sin(t * 2.2) * 0.1})`;
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const fx = W * (0.16 + i * 0.17);
    ctx.beginPath();
    ctx.moveTo(fx, sy);
    ctx.lineTo(fx - 20, sy - 85);
    ctx.lineTo(fx + 12, sy - 165);
    ctx.lineTo(fx - 8, sy - 245);
    ctx.stroke();
  }
  ctx.restore();

  // Ceiling stalactites
  ctx.fillStyle = '#140a0d';
  for (const s of stalactites) {
    const sx = s.xRatio * W;
    ctx.beginPath();
    ctx.moveTo(sx - s.w / 2, 0);
    ctx.lineTo(sx + s.w / 2, 0);
    ctx.lineTo(sx, s.h);
    ctx.closePath();
    ctx.fill();
  }

  // Side basalt walls
  ctx.fillStyle = '#170b0e';
  ctx.fillRect(0, 0, WALL_W, lavaY);
  ctx.fillRect(W - WALL_W, 0, WALL_W, lavaY);

  // Underground bubbling lava pool
  const lavaGrad = ctx.createLinearGradient(0, lavaY, 0, H);
  lavaGrad.addColorStop(0, '#ff5c14');
  lavaGrad.addColorStop(0.32, '#ff8d24');
  lavaGrad.addColorStop(1, '#a01b08');
  ctx.fillStyle = lavaGrad;
  ctx.fillRect(0, lavaY, W, H - lavaY);

  ctx.fillStyle = 'rgba(255, 225, 120, 0.36)';
  for (let x = 0; x < W; x += 48) {
    const wave = Math.sin(t * 3 + x * 0.03) * 3;
    ctx.fillRect(x, lavaY + 6 + wave, 26, 4);
  }

  // Solid basalt training floor slab
  ctx.fillStyle = '#2a1c20';
  ctx.fillRect(WALL_W - 8, sy, W - (WALL_W - 8) * 2, FLOOR_SLAB_H + 4);
  ctx.fillStyle = '#4e333a';
  ctx.fillRect(WALL_W - 8, sy, W - (WALL_W - 8) * 2, 4);
}

function drawMovableBridgeAndVents(t) {
  const lavaY = getLavaY();

  // Rising vent plumes
  for (const pl of ventPlumes) {
    const alpha = Math.max(0, pl.life / pl.maxLife);
    ctx.fillStyle = pl.hot
      ? `rgba(255, 145, 55, ${alpha * 0.52})`
      : `rgba(175, 130, 118, ${alpha * 0.25})`;
    ctx.beginPath();
    ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Basalt vents with warning indicator
  for (const v of basaltVents) {
    const vx = W * v.xRatio;
    const topY = lavaY - v.h;
    if (v.active) {
      const updraft = ctx.createLinearGradient(0, topY, 0, topY - 210);
      updraft.addColorStop(0, 'rgba(255, 130, 45, 0.22)');
      updraft.addColorStop(1, 'rgba(255, 130, 45, 0)');
      ctx.fillStyle = updraft;
      ctx.fillRect(vx - v.w * 0.45, topY - 210, v.w * 0.9, 210);
    }

    ctx.fillStyle = '#221417';
    ctx.beginPath();
    ctx.moveTo(vx - v.w * 0.7, lavaY + 6);
    ctx.lineTo(vx - v.w * 0.35, topY);
    ctx.lineTo(vx + v.w * 0.35, topY);
    ctx.lineTo(vx + v.w * 0.7, lavaY + 6);
    ctx.closePath();
    ctx.fill();

    const blink = 0.55 + Math.sin(t * 22 + v.phase) * 0.45;
    ctx.fillStyle = v.warning
      ? `rgba(255, 70, 35, ${blink})`
      : `rgba(255, 125, 35, ${v.active ? 0.95 : 0.32})`;
    ctx.beginPath();
    ctx.ellipse(vx, topY + 2, v.w * 0.34, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (v.warning) {
      const wy = topY - 24;
      ctx.save();
      ctx.strokeStyle = '#ff6a33';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(vx, wy, 11, -Math.PI / 2, -Math.PI / 2 + v.warningProgress * Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = blink > 0.45 ? '#ffe066' : '#ff6a33';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', vx, wy + 0.5);
      ctx.restore();
    }
  }

  // Interactive movable basalt bridge
  const br = getMovableBridgeRect();
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 165, 80, 0.25)';
  ctx.setLineDash([5, 7]);
  ctx.beginPath();
  ctx.moveTo(WALL_W + 40, br.y + br.h / 2);
  ctx.lineTo(W - WALL_W - 40, br.y + br.h / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#2d1c20';
  ctx.fillRect(br.x, br.y, br.w, br.h);
  ctx.fillStyle = movableBridge.dragging ? '#ffe088' : '#ff9a44';
  ctx.fillRect(br.x, br.y, br.w, 4);
  ctx.fillRect(br.x, br.y + br.h - 3, br.w, 3);
  ctx.fillStyle = '#ffd9b0';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('⇄ BRIDGE (Drag / Q·E)', br.x + br.w / 2, br.y + 14);
  ctx.restore();
}

function drawPlatforms() {
  for (const p of getPlatforms()) {
    ctx.fillStyle = '#26181c';
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = '#ff6f28';
    ctx.fillRect(p.x, p.y + p.h - 3, p.w, 3);
    ctx.fillStyle = '#4d3339';
    ctx.fillRect(p.x, p.y, p.w, 4);
  }
}

function drawPuzzleIndicators(t) {
  const sy = getFloorSurfaceY();
  const px = player.x + player.w / 2;
  const py = player.y + player.h / 2;
  const clearDist = 130;
  const hideDist = Math.max(320, W * 0.42);

  for (let i = 0; i < puzzleIndicators.length; i++) {
    const ind = puzzleIndicators[i];
    const ix = W * ind.xRatio;
    const iy = sy - ind.yOff + Math.sin(t * 2.2 + i) * 4;
    const dist = Math.hypot(px - ix, py - iy);

    // Fog gradually hides distant puzzle indicators
    const rawVis = 1 - (dist - clearDist) / (hideDist - clearDist);
    const vis = Math.max(0.06, Math.min(1, rawVis));

    ctx.save();
    ctx.globalAlpha = vis;

    // Beacon glow
    if (vis > 0.2) {
      ctx.shadowColor = '#ffaa44';
      ctx.shadowBlur = 16 * vis;
    }

    // Diamond rune marker
    ctx.fillStyle = vis > 0.55 ? '#ffdf88' : '#b8683a';
    ctx.beginPath();
    ctx.moveTo(ix, iy - 12);
    ctx.lineTo(ix + 10, iy);
    ctx.lineTo(ix, iy + 12);
    ctx.lineTo(ix - 10, iy);
    ctx.closePath();
    ctx.fill();

    // Ratio badge text
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(14, 7, 9, 0.85)';
    ctx.beginPath();
    ctx.roundRect(ix - 24, iy - 34, 48, 18, 5);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 170, 80, ${0.4 + vis * 0.5})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffe6b8';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ind.label, ix, iy - 21);

    ctx.restore();

    // Soft fog veil thickening over distant indicators
    const fogCover = 1 - vis;
    if (fogCover > 0.08) {
      ctx.save();
      const veil = ctx.createRadialGradient(ix, iy - 10, 6, ix, iy - 10, 52);
      veil.addColorStop(0, `rgba(26, 12, 14, ${fogCover * 0.72})`);
      veil.addColorStop(1, 'rgba(26, 12, 14, 0)');
      ctx.fillStyle = veil;
      ctx.beginPath();
      ctx.arc(ix, iy - 10, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawDummy() {
  const sy = getFloorSurfaceY();
  const dx = W * dummy.xRatio;

  ctx.save();
  ctx.translate(dx, sy);
  ctx.rotate(dummy.wobble);

  ctx.fillStyle = '#4a3228';
  ctx.fillRect(-4, -64, 8, 64);

  ctx.fillStyle = dummy.hitTimer > 0 ? '#ff9955' : '#7a523e';
  ctx.fillRect(-14, -56, 28, 34);

  ctx.fillStyle = dummy.hitTimer > 0 ? '#ffcc88' : '#966850';
  ctx.fillRect(-10, -76, 20, 18);

  ctx.strokeStyle = '#ff5522';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, -39, 7, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawPlayer() {
  const px = player.x;
  const py = player.y;
  const bob = player.onGround && Math.abs(player.vx) > 10 ? Math.abs(Math.sin(player.walkCycle)) * 3 : 0;

  ctx.save();
  const glow = ctx.createRadialGradient(
    px + player.w / 2, py + player.h / 2, 4,
    px + player.w / 2, py + player.h / 2, 46
  );
  glow.addColorStop(0, 'rgba(255, 125, 42, 0.28)');
  glow.addColorStop(1, 'rgba(255, 125, 42, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px - 32, py - 24, player.w + 64, player.h + 48);

  // Cloak / body
  ctx.fillStyle = '#2d2430';
  ctx.fillRect(px + 4, py + 14 - bob, player.w - 8, player.h - 14);
  // Hood
  ctx.fillStyle = '#3d3040';
  ctx.fillRect(px + 5, py - bob, player.w - 10, 16);
  // Glowing visor
  ctx.fillStyle = '#ff9442';
  ctx.fillRect(player.facing === 1 ? px + 14 : px + 6, py + 5 - bob, 8, 4);

  // Attack slash arc
  if (player.attackTimer > 0) {
    ctx.strokeStyle = '#ffbb55';
    ctx.lineWidth = 4;
    ctx.beginPath();
    const cx = player.facing === 1 ? px + player.w + 8 : px - 8;
    const cy = py + 22;
    if (player.facing === 1) ctx.arc(cx, cy, 26, -0.9, 0.9);
    else ctx.arc(cx, cy, 26, Math.PI - 0.9, Math.PI + 0.9);
    ctx.stroke();
  }
  ctx.restore();
}

function drawParticles(t) {
  for (const e of embers) {
    ctx.fillStyle = `rgba(255, 145, 55, ${0.38 + Math.sin(t * 4 + e.phase) * 0.26})`;
    ctx.beginPath();
    ctx.arc(e.x * W, e.y * H, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const p of sparks) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const t = now * 0.001;

  update(dt, t);
  drawScenery(t);
  drawFog(t, 'back');
  drawMovableBridgeAndVents(t);
  drawPlatforms();
  drawPuzzleIndicators(t);
  drawDummy();
  drawPlayer();
  drawFog(t, 'front');
  drawParticles(t);

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
