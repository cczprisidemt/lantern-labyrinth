// Lantern Labyrinth — game state, movement, sentries, pickups and screens.
//
// You are a lantern-bearer lost in twelve depths of dark. Each depth hides
// three star shards and a gate key; gather them all and the exit gate opens.
// Oil feeds your light, coins chain into combos, and the sentries patrol.

import { Rng } from './rng.js';
import {
  DIRS, dirByName, generateMaze, canWalk, bfsDistances, bfsPath,
  farthestCell, spreadCells,
} from './maze.js';
import { campaignLevel, dailyLevel, endlessLevel, formatTime } from './levels.js';
import { Renderer, titleMenuRects, BOARD } from './render.js';
import { SoundBank } from './audio.js';

const SAVE_KEY = 'lantern-labyrinth-save-v1';
const WALK_SPEED = 4.6;      // cells per second
const SPRINT_SPEED = 6.9;
const SENTRY_PATROL = 2.1;
const SENTRY_CHASE = 3.45;   // slower than your walk: escape is always possible
const HINT_COST = 150;
const COMBO_WINDOW = 2.6;    // seconds to keep a coin chain alive

const boardCanvas = document.getElementById('board');
const minimapCanvas = document.getElementById('minimap');
const renderer = new Renderer(boardCanvas, minimapCanvas);
const sound = new SoundBank();
const hud = {};
for (const id of ['level-title', 'level-par', 'timer', 'score', 'hearts', 'shards',
  'key-state', 'coins', 'oil-fill', 'oil-pct', 'stamina-fill', 'objective']) {
  hud[id] = document.getElementById(id);
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return { unlocked: 1, stars: [], muted: false, ...JSON.parse(raw) };
  } catch (err) { /* private mode: play without saving */ }
  return { unlocked: 1, stars: [], muted: false };
}

function storeSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      unlocked: state.unlocked, stars: state.stars, muted: sound.muted,
    }));
  } catch (err) { /* ignore */ }
}

const save = loadSave();
sound.setMuted(save.muted);

let state = null;
const heldDirs = [];       // stack of currently held directions, last wins
let sprintHeld = false;
let lastFrame = performance.now();
let distMapCache = { at: -1, map: null };

// ---------------------------------------------------------------------------
// Level construction
// ---------------------------------------------------------------------------

function buildLevel(level, carry) {
  const rng = new Rng(level.seed);
  const maze = generateMaze(level.w, level.h, rng, level.braid);
  const start = { x: 0, y: level.h - 1 };
  const gateCell = farthestCell(maze, start.x, start.y);
  const gate = { x: gateCell.x, y: gateCell.y, open: false };

  const shardCells = spreadCells(maze, rng, start.x, start.y, 3, 6, [gate]);
  const shards = shardCells.map((c) => ({ x: c.x, y: c.y, taken: false }));
  const keyCell = spreadCells(maze, rng, start.x, start.y, 1, 8, [gate, ...shards])[0];
  const keyItem = { x: keyCell.x, y: keyCell.y, taken: false };
  const oilCans = spreadCells(maze, rng, start.x, start.y, 3, 5, [gate, ...shards, keyItem])
    .map((c) => ({ x: c.x, y: c.y, taken: false }));
  let heartItem = null;
  if (level.sentries + level.spikes > 0) {
    const cell = spreadCells(maze, rng, start.x, start.y, 1, 7,
      [gate, ...shards, keyItem, ...oilCans])[0];
    if (cell) heartItem = { x: cell.x, y: cell.y, taken: false };
  }

  const reserved = new Set([start, gate, ...shards, keyItem, ...oilCans,
    ...(heartItem ? [heartItem] : [])].map((c) => c.x + ',' + c.y));
  const distFromStart = bfsDistances(maze, start.x, start.y);

  const spikes = [];
  const spikeCandidates = [];
  for (let y = 0; y < maze.h; y++) {
    for (let x = 0; x < maze.w; x++) {
      if (!reserved.has(x + ',' + y) && distFromStart[y][x] >= 4) {
        spikeCandidates.push({ x, y });
      }
    }
  }
  for (const cell of rng.shuffle(spikeCandidates).slice(0, level.spikes)) {
    spikes.push({ x: cell.x, y: cell.y, phase: rng.float() * 2.4 });
    reserved.add(cell.x + ',' + cell.y);
  }

  const sentryPosts = spreadCells(maze, rng, start.x, start.y, level.sentries, 9,
    [gate, ...shards, keyItem]);
  const sentries = sentryPosts.map((c) => ({
    x: c.x, y: c.y, postX: c.x, postY: c.y,
    mode: 'patrol', face: 'down', path: [], repathAt: 0, stunUntil: 0,
    waypoint: null,
  }));

  const coins = [];
  for (let y = 0; y < maze.h; y++) {
    for (let x = 0; x < maze.w; x++) {
      if (reserved.has(x + ',' + y)) continue;
      if (rng.chance(0.17)) coins.push({ x, y, taken: false });
    }
  }

  return {
    screen: 'play',
    level,
    theme: level.theme,
    maze,
    start,
    gate,
    shards,
    keyItem,
    oilCans,
    heartItem,
    spikes,
    sentries,
    coins,
    coinsTotal: coins.length,
    coinsTaken: 0,
    player: {
      x: start.x, y: start.y, cellX: start.x, cellY: start.y,
      dir: null, face: 'right', moving: false, walkPhase: 0,
      invulnUntil: 0,
    },
    hearts: carry && carry.hearts ? carry.hearts : 3,
    maxHearts: 5,
    oil: 100,
    stamina: 100,
    exhausted: false,
    score: carry && carry.score ? carry.score : 0,
    combo: 0,
    comboTimer: 0,
    time: 0,
    damageTaken: 0,
    explored: new Set(),
    trail: [{ x: start.x, y: start.y }],
    hintPath: null,
    hintUntil: 0,
    particles: [],
    floaters: [],
    banner: null,
    fogOn: true,
    fogRadius: level.fog,
    frozen: false,
    hoverId: null,
    unlocked: save.unlocked,
    stars: save.stars,
    win: null,
    loseReason: '',
    rng,
  };
}

function showTitle() {
  // The title floats over a real depth, fully charted, lantern lit.
  const backdrop = buildLevel(campaignLevel(4));
  backdrop.screen = 'title';
  backdrop.fogRadius = 9;
  backdrop.player.x = Math.floor(backdrop.maze.w / 2);
  backdrop.player.y = Math.floor(backdrop.maze.h / 2);
  backdrop.player.cellX = backdrop.player.x;
  backdrop.player.cellY = backdrop.player.y;
  for (let y = 0; y < backdrop.maze.h; y++) {
    for (let x = 0; x < backdrop.maze.w; x++) backdrop.explored.add(x + ',' + y);
  }
  backdrop.trail = [];
  state = backdrop;
  updateHud(true);
}

function startLevel(level, carry) {
  state = buildLevel(level, carry);
  markExplored();
  state.banner = { text: level.title, until: performance.now() + 2600 };
  updateHud(true);
}

// ---------------------------------------------------------------------------
// Exploration, pickups, damage
// ---------------------------------------------------------------------------

function markExplored() {
  const r = Math.ceil(state.fogRadius);
  const cx = Math.round(state.player.x);
  const cy = Math.round(state.player.y);
  for (let y = Math.max(0, cy - r); y <= Math.min(state.maze.h - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(state.maze.w - 1, cx + r); x++) {
      const dx = x - state.player.x;
      const dy = y - state.player.y;
      if (dx * dx + dy * dy <= state.fogRadius * state.fogRadius * 0.92) {
        state.explored.add(x + ',' + y);
      }
    }
  }
}

function burst(x, y, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const v = (0.4 + Math.random() * 0.6) * (speed || 1.6);
    state.particles.push({
      x, y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - 0.7,
      life: 0.55 + Math.random() * 0.5,
      maxLife: 1.05,
      color,
      size: 0.045 + Math.random() * 0.05,
    });
  }
}

function floater(x, y, text, color) {
  state.floaters.push({ x, y, text, color: color || '#ffe9bb', life: 1.25 });
}

function addScore(points, x, y, label) {
  state.score = Math.max(0, state.score + points);
  if (label) floater(x, y, label, points >= 0 ? '#ffe9bb' : '#ff9a7a');
}

function gateReady() {
  return state.shards.every((s) => s.taken) && state.keyItem.taken;
}

function collectAt(cx, cy) {
  for (const coin of state.coins) {
    if (!coin.taken && coin.x === cx && coin.y === cy) {
      coin.taken = true;
      state.coinsTaken++;
      state.combo = state.comboTimer > 0 ? state.combo + 1 : 1;
      state.comboTimer = COMBO_WINDOW;
      const points = 25 + Math.min(state.combo - 1, 10) * 5;
      addScore(points, cx, cy, '+' + points + (state.combo >= 3 ? '  ×' + state.combo : ''));
      burst(cx, cy, '#ffd76e', 7, 1.2);
      sound.coin(state.combo);
    }
  }
  for (const shard of state.shards) {
    if (!shard.taken && shard.x === cx && shard.y === cy) {
      shard.taken = true;
      const got = state.shards.filter((s) => s.taken).length;
      addScore(300, cx, cy, '◆ shard ' + got + '/3  +300');
      burst(cx, cy, '#8fd8ff', 22, 2.2);
      sound.shard();
      maybeOpenGate();
    }
  }
  if (!state.keyItem.taken && state.keyItem.x === cx && state.keyItem.y === cy) {
    state.keyItem.taken = true;
    addScore(200, cx, cy, '🗝 gate key  +200');
    burst(cx, cy, '#ffd76e', 18, 2);
    sound.key();
    maybeOpenGate();
  }
  for (const can of state.oilCans) {
    if (!can.taken && can.x === cx && can.y === cy) {
      can.taken = true;
      state.oil = Math.min(100, state.oil + 45);
      addScore(50, cx, cy, 'oil +45');
      burst(cx, cy, '#ffab4c', 12, 1.5);
      sound.oil();
    }
  }
  if (state.heartItem && !state.heartItem.taken &&
      state.heartItem.x === cx && state.heartItem.y === cy) {
    state.heartItem.taken = true;
    state.hearts = Math.min(state.maxHearts, state.hearts + 1);
    addScore(150, cx, cy, '♥ +1');
    burst(cx, cy, '#ff8a7a', 16, 1.8);
    sound.heart();
  }
}

function maybeOpenGate() {
  if (!state.gate.open && gateReady()) {
    state.gate.open = true;
    state.banner = { text: 'The gate stands open — run for the light!', until: performance.now() + 3000 };
    burst(state.gate.x, state.gate.y, '#ffe28a', 30, 2.6);
    sound.gateOpen();
  }
}

function damage(source, now) {
  if (now < state.player.invulnUntil || state.screen !== 'play') return;
  state.hearts--;
  state.damageTaken++;
  state.combo = 0;
  state.comboTimer = 0;
  state.player.invulnUntil = now + 1600;
  burst(state.player.x, state.player.y, '#ff6b5e', 16, 2);
  floater(state.player.x, state.player.y, '−1 ♥', '#ff8a7a');
  sound.hurt();
  if (state.hearts <= 0) {
    state.screen = 'lose';
    state.loseReason = source === 'spike'
      ? 'The spikes find you in the dark.'
      : 'A sentry snuffs your lantern out.';
    sound.lose();
  }
}

// ---------------------------------------------------------------------------
// Movement: smooth cell-to-cell gliding with input buffering, Pac-Man style.
// ---------------------------------------------------------------------------

function desiredDir() {
  return heldDirs.length ? dirByName(heldDirs[heldDirs.length - 1]) : null;
}

function updatePlayer(dt, now) {
  const p = state.player;
  const want = desiredDir();
  const sprinting = sprintHeld && !state.exhausted && state.stamina > 0;
  if (sprinting && p.moving) {
    state.stamina = Math.max(0, state.stamina - 27 * dt);
    if (state.stamina <= 0) state.exhausted = true;
  } else {
    state.stamina = Math.min(100, state.stamina + 17 * dt);
    if (state.exhausted && state.stamina >= 30) state.exhausted = false;
  }
  const speed = sprinting ? SPRINT_SPEED : WALK_SPEED;

  // Instant reverse, so a wrong turn never feels like the game ignoring you.
  // The cell we were gliding toward becomes the new origin.
  if (p.dir && want && want.dx === -p.dir.dx && want.dy === -p.dir.dy) {
    p.cellX += p.dir.dx;
    p.cellY += p.dir.dy;
    p.dir = want;
    p.face = want.name;
  }

  let remaining = speed * dt;
  let guard = 0;
  while (remaining > 0 && guard++ < 4) {
    if (!p.dir) {
      // At rest on a cell centre: start toward the wanted direction.
      p.x = p.cellX;
      p.y = p.cellY;
      if (want && canWalk(state.maze, p.cellX, p.cellY, want)) {
        p.dir = want;
        p.face = want.name;
      } else {
        p.moving = false;
        break;
      }
    }
    const targetX = p.cellX + p.dir.dx;
    const targetY = p.cellY + p.dir.dy;
    const distLeft = Math.abs(targetX - p.x) + Math.abs(targetY - p.y);
    if (remaining < distLeft) {
      p.x += p.dir.dx * remaining;
      p.y += p.dir.dy * remaining;
      p.moving = true;
      p.walkPhase += remaining * 6.2;
      remaining = 0;
    } else {
      // Arrive at the next cell.
      remaining -= distLeft;
      p.x = targetX;
      p.y = targetY;
      p.cellX = targetX;
      p.cellY = targetY;
      p.walkPhase += distLeft * 6.2;
      onEnterCell(targetX, targetY, now);
      if (state.screen !== 'play') return;
      const next = desiredDir();
      if (next && canWalk(state.maze, p.cellX, p.cellY, next)) {
        p.dir = next;
        p.face = next.name;
      } else if (!canWalk(state.maze, p.cellX, p.cellY, p.dir)) {
        p.dir = null;
        p.moving = false;
      }
      if (!next && !p.dir) p.moving = false;
      if (!next && p.dir && !sprintHeld && heldDirs.length === 0) {
        // No keys held: glide to a stop at this centre.
        p.dir = null;
        p.moving = false;
      }
    }
  }
  if (p.dir) p.moving = true;
}

function onEnterCell(cx, cy, now) {
  const last = state.trail[state.trail.length - 1];
  if (!last || last.x !== cx || last.y !== cy) {
    state.trail.push({ x: cx, y: cy });
    if (state.trail.length > 240) state.trail.shift();
  }
  collectAt(cx, cy);
  sound.step(sprintHeld);
  if (cx === state.gate.x && cy === state.gate.y) {
    if (state.gate.open) {
      winLevel();
    } else if (!state.gateWarnedAt || now - state.gateWarnedAt > 4000) {
      state.gateWarnedAt = now;
      const missing = [];
      const shardsLeft = state.shards.filter((s) => !s.taken).length;
      if (shardsLeft) missing.push(shardsLeft + ' shard' + (shardsLeft > 1 ? 's' : ''));
      if (!state.keyItem.taken) missing.push('the key');
      floater(cx, cy, 'Sealed — needs ' + missing.join(' + '), '#ffcf6e');
      sound.ui();
    }
  }
}

// ---------------------------------------------------------------------------
// Sentries: patrol a beat, chase by shortest path when your light gets close.
// ---------------------------------------------------------------------------

function playerDistMap(now) {
  if (now - distMapCache.at > 250 || !distMapCache.map) {
    distMapCache = {
      at: now,
      map: bfsDistances(state.maze, state.player.cellX, state.player.cellY),
    };
  }
  return distMapCache.map;
}

function updateSentries(dt, now) {
  const distMap = playerDistMap(now);
  for (const s of state.sentries) {
    if (now < s.stunUntil) continue;
    const cellX = Math.round(s.x);
    const cellY = Math.round(s.y);
    const distToPlayer = distMap[cellY] ? distMap[cellY][cellX] : 99;
    const wasMode = s.mode;
    if (s.mode === 'patrol' && distToPlayer <= 4) {
      s.mode = 'chase';
      s.path = [];
      floater(s.x, s.y, '!', '#ff5040');
      sound.sentryAlarm();
    } else if (s.mode === 'chase' && distToPlayer > 7) {
      s.mode = 'patrol';
      s.path = [];
      s.waypoint = null;
    }
    if (wasMode !== s.mode) s.repathAt = 0;

    if (now >= s.repathAt || s.path.length === 0) {
      s.repathAt = now + 420;
      if (s.mode === 'chase') {
        s.path = bfsPath(state.maze, cellX, cellY,
          state.player.cellX, state.player.cellY) || [];
      } else {
        if (!s.waypoint ||
            (cellX === s.waypoint.x && cellY === s.waypoint.y)) {
          // Wander to a cell a few steps from the post.
          const options = [];
          for (let y = 0; y < state.maze.h; y++) {
            for (let x = 0; x < state.maze.w; x++) {
              const d = Math.abs(x - s.postX) + Math.abs(y - s.postY);
              if (d >= 2 && d <= 6) options.push({ x, y });
            }
          }
          s.waypoint = state.rng.pick(options);
        }
        s.path = bfsPath(state.maze, cellX, cellY, s.waypoint.x, s.waypoint.y) || [];
      }
    }

    const speed = s.mode === 'chase' ? SENTRY_CHASE : SENTRY_PATROL;
    let remaining = speed * dt;
    while (remaining > 0 && s.path.length > 0) {
      const target = s.path[0];
      const dx = target.x - s.x;
      const dy = target.y - s.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= remaining) {
        s.x = target.x;
        s.y = target.y;
        s.path.shift();
        remaining -= dist;
      } else {
        s.x += (dx / dist) * remaining;
        s.y += (dy / dist) * remaining;
        if (Math.abs(dx) > Math.abs(dy)) s.face = dx > 0 ? 'right' : 'left';
        else s.face = dy > 0 ? 'down' : 'up';
        remaining = 0;
      }
    }

    // Contact: a heart for you, a long walk home for the sentry.
    const gap = Math.hypot(s.x - state.player.x, s.y - state.player.y);
    if (gap < 0.55 && now >= state.player.invulnUntil) {
      damage('sentry', now);
      s.x = s.postX;
      s.y = s.postY;
      s.mode = 'patrol';
      s.path = [];
      s.waypoint = null;
      s.stunUntil = now + 2200;
    }
  }
}

function updateSpikes(now) {
  const p = state.player;
  for (const spike of state.spikes) {
    if (spike.x !== p.cellX || spike.y !== p.cellY) continue;
    const t = (state.time + spike.phase) % 2.4;
    if (t >= 1.6 && t < 2.05) damage('spike', now);
  }
}

// ---------------------------------------------------------------------------
// Winning, hints, the main loop
// ---------------------------------------------------------------------------

function winLevel() {
  const level = state.level;
  const coinShare = state.coinsTotal ? state.coinsTaken / state.coinsTotal : 1;
  let stars = 1;
  if (state.time <= level.par) stars++;
  if (coinShare >= 0.7 || state.damageTaken === 0) stars++;
  const timeBonus = Math.max(0, Math.round(level.par - state.time)) * 10;
  const heartBonus = state.hearts * 200;
  state.score += 500 + timeBonus + heartBonus;
  const lines = [
    'Time  ' + formatTime(state.time) + '   (par ' + formatTime(level.par) + ')' +
      (timeBonus ? '   +' + timeBonus : ''),
    'Coins  ' + state.coinsTaken + ' / ' + state.coinsTotal +
      '   (' + Math.round(coinShare * 100) + '%)',
    'Hearts kept  ' + state.hearts + '   +' + heartBonus,
    state.damageTaken === 0 ? 'Untouched — not a scratch on the lantern.'
      : 'Hits taken  ' + state.damageTaken,
  ];
  let nextLabel = 'Press Enter or click to continue';
  if (level.mode === 'campaign') {
    if (level.index + 1 < 12) {
      nextLabel = 'Press Enter for Depth ' + (level.index + 2);
      state.unlocked = Math.max(state.unlocked, level.index + 2);
    } else {
      nextLabel = 'The Starless Heart is lit. You win the Labyrinth!';
      state.unlocked = 12;
    }
    state.stars[level.index] = Math.max(state.stars[level.index] || 0, stars);
    save.unlocked = state.unlocked;
    save.stars = state.stars;
    storeSave();
  } else if (level.mode === 'endless') {
    nextLabel = 'Press Enter to descend to Floor ' + (level.index + 2);
  } else {
    nextLabel = 'Daily maze cleared — press Enter for the title';
  }
  state.win = { stars, lines, score: state.score, nextLabel };
  state.screen = 'win';
  state.fogOn = false;
  burst(state.gate.x, state.gate.y, '#ffe28a', 46, 3);
  sound.win();
}

function nextAfterWin() {
  const level = state.level;
  if (level.mode === 'campaign' && level.index + 1 < 12) {
    startLevel(campaignLevel(level.index + 1));
  } else if (level.mode === 'endless') {
    startLevel(endlessLevel(level.index + 2), {
      score: state.score,
      hearts: Math.min(state.maxHearts, state.hearts + 1),
    });
  } else {
    showTitle();
  }
}

function useHint(now) {
  if (state.screen !== 'play' || state.frozen) return;
  const targets = [
    ...state.shards.filter((s) => !s.taken),
    ...(state.keyItem.taken ? [] : [state.keyItem]),
  ];
  const goal = targets.length
    ? targets.reduce((best, t) => {
        const d = Math.abs(t.x - state.player.cellX) + Math.abs(t.y - state.player.cellY);
        return !best || d < best.d ? { t, d } : best;
      }, null).t
    : state.gate;
  const path = bfsPath(state.maze, state.player.cellX, state.player.cellY, goal.x, goal.y);
  if (!path || path.length === 0) return;
  state.score = Math.max(0, state.score - HINT_COST);
  state.hintPath = path;
  state.hintUntil = now + 6000;
  floater(state.player.x, state.player.y, 'hint −' + HINT_COST, '#ffcf6e');
  sound.hint();
}

function update(dt, now) {
  // Particles and floaters always drift, even behind overlays.
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 2.4 * dt;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const f of state.floaters) {
    f.y -= dt * 0.55;
    f.life -= dt;
  }
  state.floaters = state.floaters.filter((f) => f.life > 0);

  if (state.screen !== 'play' || state.frozen) return;
  state.time += dt;
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 0;
  }
  // Oil burns down over roughly twice the par time; cans top it back up.
  state.oil = Math.max(0, state.oil - (100 / (state.level.par * 2.1)) * dt);
  state.fogRadius = Math.max(0.95,
    state.level.fog * (0.32 + 0.68 * (state.oil / 100)));
  if (state.hintPath && now > state.hintUntil) state.hintPath = null;

  updatePlayer(dt, now);
  if (state.screen !== 'play') return;
  updateSentries(dt, now);
  updateSpikes(now);
  markExplored();
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  update(dt, now);
  state.player.invuln = now < state.player.invulnUntil;
  renderer.draw(state, now);
  updateHud(false);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

const hudCache = {};
function setHud(id, value) {
  if (hudCache[id] !== value) {
    hudCache[id] = value;
    hud[id].textContent = value;
  }
}

function updateHud(force) {
  if (force) for (const k of Object.keys(hudCache)) delete hudCache[k];
  setHud('level-title', state.level.title.replace(/^Depth \d+ · /, ''));
  setHud('level-par', 'par ' + formatTime(state.level.par));
  setHud('timer', formatTime(state.time));
  setHud('score', state.score.toLocaleString('en-US') +
    (state.combo >= 3 ? '  ×' + state.combo : ''));
  let hearts = '';
  for (let i = 0; i < Math.max(3, state.hearts); i++) {
    hearts += i < state.hearts ? '♥' : '♡';
  }
  if (hudCache.hearts !== hearts) {
    hudCache.hearts = hearts;
    hud.hearts.innerHTML = hearts.split('').map((c) =>
      c === '♥' ? '♥' : '<span class="lost">♡</span>').join('');
  }
  const got = state.shards.filter((s) => s.taken).length;
  const shardHtml = '◆'.repeat(got) +
    '<span class="missing">' + '◆'.repeat(3 - got) + '</span>';
  if (hudCache.shards !== shardHtml) {
    hudCache.shards = shardHtml;
    hud.shards.innerHTML = shardHtml;
  }
  const keyText = state.keyItem.taken ? '🗝 in hand' : '🗝 not yet';
  if (hudCache.key !== keyText) {
    hudCache.key = keyText;
    hud['key-state'].textContent = keyText;
    hud['key-state'].classList.toggle('missing', !state.keyItem.taken);
  }
  setHud('coins', '◉ ' + state.coinsTaken + ' / ' + state.coinsTotal);
  const oilPct = Math.round(state.oil);
  hud['oil-fill'].style.width = oilPct + '%';
  setHud('oil-pct', oilPct + '%');
  hud['stamina-fill'].style.width = Math.round(state.stamina) + '%';
  let objective;
  if (state.screen === 'title') {
    objective = 'Gather <b>3 star shards</b> and the <b>gate key</b>, then slip through the glowing gate.';
  } else if (state.gate.open) {
    objective = 'The gate stands <b>open</b> — follow the light and escape!';
  } else {
    const missing = [];
    if (got < 3) missing.push('<b>' + (3 - got) + ' more shard' + (3 - got > 1 ? 's' : '') + '</b>');
    if (!state.keyItem.taken) missing.push('the <b>gate key</b>');
    objective = 'Still sealed. Find ' + missing.join(' and ') +
      '. Oil at ' + oilPct + '% — ' +
      (oilPct < 30 ? 'your light is dying, find a can!' : 'keep the lantern fed.');
  }
  if (hudCache.objective !== objective) {
    hudCache.objective = objective;
    hud.objective.innerHTML = objective;
  }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const KEY_DIRS = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowRight: 'right', KeyD: 'right',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
};

function pressDir(name) {
  const i = heldDirs.indexOf(name);
  if (i >= 0) heldDirs.splice(i, 1);
  heldDirs.push(name);
}

function releaseDir(name) {
  const i = heldDirs.indexOf(name);
  if (i >= 0) heldDirs.splice(i, 1);
}

window.addEventListener('keydown', (event) => {
  sound.ensureStarted();
  const dir = KEY_DIRS[event.code];
  if (dir) {
    pressDir(dir);
    event.preventDefault();
    return;
  }
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') sprintHeld = true;
  if (event.repeat) return;
  const now = performance.now();
  if (event.code === 'KeyH') useHint(now);
  if (event.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    storeSave();
    floater(state.player.x, state.player.y, sound.muted ? 'muted' : 'sound on', '#cbbd97');
  }
  if (event.code === 'KeyP') {
    if (state.screen === 'play') state.screen = 'pause';
    else if (state.screen === 'pause') state.screen = 'play';
  }
  if (event.code === 'KeyR' && state.screen !== 'title') {
    startLevel(state.level.mode === 'endless'
      ? endlessLevel(state.level.index + 1) : state.level);
  }
  if (event.code === 'Escape') showTitle();
  if (event.code === 'Enter' || event.code === 'Space') {
    if (state.screen === 'win') nextAfterWin();
    else if (state.screen === 'lose') startLevel(state.level);
    else if (state.screen === 'title') startLevel(campaignLevel(Math.min(save.unlocked, 12) - 1));
  }
});

window.addEventListener('keyup', (event) => {
  const dir = KEY_DIRS[event.code];
  if (dir) releaseDir(dir);
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') sprintHeld = false;
});

function canvasPoint(event) {
  const rect = boardCanvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (BOARD / rect.width),
    y: (event.clientY - rect.top) * (BOARD / rect.height),
  };
}

boardCanvas.addEventListener('mousemove', (event) => {
  if (state.screen !== 'title') return;
  const p = canvasPoint(event);
  const hit = titleMenuRects(state.unlocked).find((r) =>
    p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
  state.hoverId = hit ? hit.id : null;
  boardCanvas.style.cursor = hit && !hit.locked ? 'pointer' : 'default';
});

boardCanvas.addEventListener('click', (event) => {
  sound.ensureStarted();
  if (state.screen === 'win') { nextAfterWin(); return; }
  if (state.screen === 'lose') { startLevel(state.level); return; }
  if (state.screen !== 'title') return;
  const p = canvasPoint(event);
  const hit = titleMenuRects(state.unlocked).find((r) =>
    p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
  if (!hit || hit.locked) return;
  sound.ui();
  if (hit.id === 'daily') startLevel(dailyLevel(new Date()));
  else if (hit.id === 'endless') startLevel(endlessLevel(1));
  else startLevel(campaignLevel(Number(hit.id.split('-')[1])));
});

// Touch: swipe on the board to steer.
let touchStart = null;
boardCanvas.addEventListener('touchstart', (event) => {
  sound.ensureStarted();
  const t = event.changedTouches[0];
  touchStart = { x: t.clientX, y: t.clientY };
}, { passive: true });
boardCanvas.addEventListener('touchmove', (event) => {
  if (!touchStart) return;
  const t = event.changedTouches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  if (Math.hypot(dx, dy) < 24) return;
  const name = Math.abs(dx) > Math.abs(dy)
    ? (dx > 0 ? 'right' : 'left')
    : (dy > 0 ? 'down' : 'up');
  heldDirs.length = 0;
  pressDir(name);
  touchStart = { x: t.clientX, y: t.clientY };
  event.preventDefault();
}, { passive: false });
boardCanvas.addEventListener('touchend', () => { touchStart = null; });

for (const btn of document.querySelectorAll('#dpad button')) {
  const name = btn.dataset.dir;
  btn.addEventListener('pointerdown', (e) => { sound.ensureStarted(); pressDir(name); e.preventDefault(); });
  btn.addEventListener('pointerup', () => releaseDir(name));
  btn.addEventListener('pointerleave', () => releaseDir(name));
}
document.getElementById('btn-hint').addEventListener('click', () => {
  sound.ensureStarted();
  useHint(performance.now());
});
document.getElementById('btn-pause').addEventListener('click', () => {
  if (state.screen === 'play') state.screen = 'pause';
  else if (state.screen === 'pause') state.screen = 'play';
});
document.getElementById('btn-restart').addEventListener('click', () => {
  if (state.screen !== 'title') startLevel(state.level);
});
document.getElementById('btn-mute').addEventListener('click', () => {
  sound.ensureStarted();
  sound.setMuted(!sound.muted);
  storeSave();
});

// ---------------------------------------------------------------------------
// Screenshot staging (?shot=title|play|dark|win): real game states, walked
// into place by the same pathfinding the sentries use, then frozen.
// ---------------------------------------------------------------------------

function walkRoute(targets, stopAfterSteps) {
  let steps = 0;
  for (const target of targets) {
    const path = bfsPath(state.maze, state.player.cellX, state.player.cellY,
      target.x, target.y) || [];
    for (const cell of path) {
      if (stopAfterSteps && steps >= stopAfterSteps) return steps;
      const dx = cell.x - state.player.cellX;
      const dy = cell.y - state.player.cellY;
      state.player.face = dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up';
      state.player.x = cell.x;
      state.player.y = cell.y;
      state.player.cellX = cell.x;
      state.player.cellY = cell.y;
      state.player.walkPhase += 1.4;
      state.trail.push({ x: cell.x, y: cell.y });
      // Walking time passes: coin chains cool down between pickups.
      if (state.comboTimer > 0) {
        state.comboTimer -= 0.3;
        if (state.comboTimer <= 0) state.combo = 0;
      }
      collectAt(cell.x, cell.y);
      markExplored();
      steps++;
    }
  }
  return steps;
}

function stageShot(kind) {
  if (kind === 'title') {
    showTitle();
    state.unlocked = Math.max(state.unlocked, 7);
    state.stars = [3, 3, 2, 3, 2, 1];
    state.hoverId = 'level-6';
    state.frozen = true;
    return;
  }
  if (kind === 'play') {
    startLevel(campaignLevel(1));
    state.banner = null;
    walkRoute([state.shards[0], state.keyItem], 46);
    state.floaters = state.floaters.slice(-1);
    state.particles = [];
    state.time = 71;
    state.oil = 78;
    state.fogRadius = state.level.fog * (0.32 + 0.68 * 0.78);
    markExplored();
    state.frozen = true;
    return;
  }
  if (kind === 'dark') {
    startLevel(campaignLevel(7));
    state.banner = null;
    walkRoute([state.shards[0], state.keyItem, state.shards[1]]);
    const remaining = state.shards.find((s) => !s.taken);
    walkRoute([remaining], 11);
    state.floaters = [];
    state.particles = [];
    state.hearts = 2;
    state.time = 161;
    state.oil = 36;
    state.fogRadius = state.level.fog * (0.32 + 0.68 * 0.36);
    markExplored();
    const goal = state.shards.find((s) => !s.taken);
    state.hintPath = bfsPath(state.maze, state.player.cellX, state.player.cellY,
      goal.x, goal.y);
    state.hintUntil = performance.now() + 60000;
    // A sentry closing in just behind the lantern light.
    if (state.sentries.length) {
      const behind = state.trail[Math.max(0, state.trail.length - 4)];
      state.sentries[0].x = behind.x;
      state.sentries[0].y = behind.y;
      state.sentries[0].mode = 'chase';
    }
    state.frozen = true;
    return;
  }
  if (kind === 'win') {
    startLevel(campaignLevel(2));
    state.banner = null;
    walkRoute([state.shards[0], state.shards[1], state.shards[2], state.keyItem]);
    state.time = 104;
    state.player.x = state.gate.x;
    state.player.y = state.gate.y;
    state.player.cellX = state.gate.x;
    state.player.cellY = state.gate.y;
    markExplored();
    winLevel();
    state.banner = null;
    state.floaters = [];
    state.combo = 0;
    state.frozen = true;
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) {
  stageShot(shot);
  updateHud(true);
} else if (params.get('level')) {
  startLevel(campaignLevel(Math.max(0, Math.min(11, Number(params.get('level')) - 1))));
} else {
  showTitle();
}
requestAnimationFrame(frame);
