// Canvas rendering: the maze, its lantern fog, the charted minimap and the
// title / settlement overlays. Everything is drawn with paths and gradients —
// the game ships no image assets at all.

import { hashSeed } from './rng.js';
import { formatTime } from './levels.js';

export const BOARD = 760;

// Clickable rectangles on the title screen, shared with the input handler.
export function titleMenuRects(unlocked) {
  const rects = [];
  const box = 62;
  const gap = 10;
  const gridW = box * 6 + gap * 5;
  const startX = (BOARD - gridW) / 2;
  for (let i = 0; i < 12; i++) {
    rects.push({
      id: 'level-' + i,
      x: startX + (i % 6) * (box + gap),
      y: 318 + Math.floor(i / 6) * (box + gap),
      w: box,
      h: box,
      label: String(i + 1),
      locked: i >= unlocked,
    });
  }
  rects.push({ id: 'daily', x: BOARD / 2 - 222, y: 486, w: 212, h: 54, label: '☀ Daily Maze', locked: false });
  rects.push({ id: 'endless', x: BOARD / 2 + 10, y: 486, w: 212, h: 54, label: '∞ Endless Descent', locked: false });
  return rects;
}

export class Renderer {
  constructor(boardCanvas, minimapCanvas) {
    this.ctx = boardCanvas.getContext('2d');
    this.mapCtx = minimapCanvas.getContext('2d');
    this.mapSize = minimapCanvas.width;
  }

  // Geometry for the current maze: cell size and centring offsets.
  layout(maze) {
    const cs = BOARD / Math.max(maze.w, maze.h);
    return {
      cs,
      ox: (BOARD - cs * maze.w) / 2,
      oy: (BOARD - cs * maze.h) / 2,
    };
  }

  cellCenter(layout, x, y) {
    return {
      px: layout.ox + (x + 0.5) * layout.cs,
      py: layout.oy + (y + 0.5) * layout.cs,
    };
  }

  draw(state, now) {
    const ctx = this.ctx;
    const { maze, theme } = state;
    const layout = this.layout(maze);
    ctx.fillStyle = '#060403';
    ctx.fillRect(0, 0, BOARD, BOARD);
    this.drawFloor(state, layout);
    this.drawTrail(state, layout);
    if (state.hintPath) this.drawHintPath(state, layout, now);
    this.drawGate(state, layout, now);
    this.drawItems(state, layout, now);
    this.drawSpikes(state, layout);
    this.drawSentries(state, layout, now);
    this.drawPlayer(state, layout, now);
    this.drawWalls(state, layout);
    if (state.fogOn) this.drawFog(state, layout, now);
    this.drawParticles(state, layout);
    this.drawFloaters(state, layout);
    if (state.banner && now < state.banner.until) this.drawBanner(state, now);
    if (state.screen === 'title') this.drawTitle(state, now);
    if (state.screen === 'win') this.drawSettlement(state, true);
    if (state.screen === 'lose') this.drawSettlement(state, false);
    if (state.screen === 'pause') this.drawPause();
    this.drawMinimap(state);
  }

  drawFloor(state, layout) {
    const ctx = this.ctx;
    const { maze, theme } = state;
    const { cs, ox, oy } = layout;
    for (let y = 0; y < maze.h; y++) {
      for (let x = 0; x < maze.w; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? theme.floorA : theme.floorB;
        ctx.fillRect(ox + x * cs, oy + y * cs, cs + 1, cs + 1);
        // Deterministic stone speckle so corridors feel worn, not flat.
        const h = hashSeed(x + ':' + y + ':' + state.level.seed);
        ctx.fillStyle = 'rgba(255,240,210,0.05)';
        const sx = ox + x * cs + ((h % 70) / 100 + 0.15) * cs;
        const sy = oy + y * cs + (((h >> 8) % 70) / 100 + 0.15) * cs;
        ctx.fillRect(sx, sy, Math.max(1.5, cs * 0.05), Math.max(1.5, cs * 0.05));
      }
    }
  }

  drawTrail(state, layout) {
    const ctx = this.ctx;
    const { cs } = layout;
    ctx.fillStyle = 'rgba(255,214,140,0.35)';
    const trail = state.trail;
    for (let i = 0; i < trail.length; i++) {
      const { px, py } = this.cellCenter(layout, trail[i].x, trail[i].y);
      const r = cs * 0.07 * (0.4 + 0.6 * (i / Math.max(1, trail.length)));
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawHintPath(state, layout, now) {
    const ctx = this.ctx;
    const path = state.hintPath;
    if (!path || path.length === 0) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,207,110,0.95)';
    ctx.lineWidth = Math.max(2.5, layout.cs * 0.12);
    ctx.setLineDash([layout.cs * 0.34, layout.cs * 0.24]);
    ctx.lineDashOffset = -(now / 40) % (layout.cs * 0.58);
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255,180,60,0.9)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    const start = this.cellCenter(layout, state.player.x, state.player.y);
    ctx.moveTo(start.px, start.py);
    for (const step of path) {
      const { px, py } = this.cellCenter(layout, step.x, step.y);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawGate(state, layout, now) {
    const ctx = this.ctx;
    const { gate, theme } = state;
    const { cs } = layout;
    const { px, py } = this.cellCenter(layout, gate.x, gate.y);
    const w = cs * 0.78;
    const h = cs * 0.94;
    const x0 = px - w / 2;
    const y0 = py - h / 2;
    const pulse = 0.5 + 0.5 * Math.sin(now / 380);

    // Light spilling from the gate, brighter once it stands open.
    const glowR = cs * (gate.open ? 2.1 : 1.15);
    const glow = ctx.createRadialGradient(px, py, 2, px, py, glowR);
    glow.addColorStop(0, gate.open ? 'rgba(255,226,150,0.55)' : 'rgba(255,200,110,0.22)');
    glow.addColorStop(1, 'rgba(255,200,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(px - glowR, py - glowR, glowR * 2, glowR * 2);

    // Stone arch.
    ctx.fillStyle = '#241a10';
    ctx.beginPath();
    ctx.moveTo(x0 - cs * 0.07, y0 + h);
    ctx.lineTo(x0 - cs * 0.07, y0 + h * 0.34);
    ctx.quadraticCurveTo(px, y0 - cs * 0.22, x0 + w + cs * 0.07, y0 + h * 0.34);
    ctx.lineTo(x0 + w + cs * 0.07, y0 + h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = theme.wallEdge;
    ctx.lineWidth = Math.max(1.5, cs * 0.045);
    ctx.stroke();

    // Door leaves, or open light.
    ctx.beginPath();
    ctx.moveTo(x0, y0 + h);
    ctx.lineTo(x0, y0 + h * 0.36);
    ctx.quadraticCurveTo(px, y0 - cs * 0.1, x0 + w, y0 + h * 0.36);
    ctx.lineTo(x0 + w, y0 + h);
    ctx.closePath();
    if (gate.open) {
      const inner = ctx.createLinearGradient(0, y0, 0, y0 + h);
      inner.addColorStop(0, '#fff6d8');
      inner.addColorStop(1, '#ffb85c');
      ctx.fillStyle = inner;
    } else {
      ctx.fillStyle = '#4a3220';
    }
    ctx.fill();
    if (!gate.open) {
      ctx.strokeStyle = 'rgba(20,12,6,0.8)';
      ctx.lineWidth = Math.max(1, cs * 0.03);
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(x0 + (w * i) / 4, y0 + h * 0.3);
        ctx.lineTo(x0 + (w * i) / 4, y0 + h);
        ctx.stroke();
      }
      // Chains and a padlock while the gate is sealed.
      ctx.strokeStyle = '#c9c9d4';
      ctx.lineWidth = Math.max(1.5, cs * 0.05);
      ctx.beginPath();
      ctx.moveTo(x0 + 2, y0 + h * 0.42);
      ctx.lineTo(x0 + w - 2, y0 + h * 0.72);
      ctx.moveTo(x0 + w - 2, y0 + h * 0.42);
      ctx.lineTo(x0 + 2, y0 + h * 0.72);
      ctx.stroke();
      ctx.fillStyle = '#e8c766';
      const lw = cs * 0.3;
      ctx.fillRect(px - lw / 2, py - lw * 0.1, lw, lw * 0.85);
      ctx.strokeStyle = '#e8c766';
      ctx.beginPath();
      ctx.arc(px, py - lw * 0.12, lw * 0.32, Math.PI, 0);
      ctx.stroke();
    }

    // A small EXIT plaque so the way out reads at a glance.
    ctx.font = 'bold ' + Math.max(9, cs * 0.3) + 'px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = 'EXIT';
    const tw = ctx.measureText(label).width + 10;
    ctx.fillStyle = 'rgba(12,8,4,0.85)';
    ctx.fillRect(px - tw / 2, y0 - cs * 0.52, tw, cs * 0.4);
    ctx.strokeStyle = gate.open ? '#ffe28a' : theme.wallEdge;
    ctx.lineWidth = 1;
    ctx.strokeRect(px - tw / 2, y0 - cs * 0.52, tw, cs * 0.4);
    ctx.fillStyle = gate.open ? '#fff3cf' : '#e8d9b0';
    if (gate.open) {
      ctx.shadowColor = 'rgba(255,210,110,' + (0.6 + 0.4 * pulse) + ')';
      ctx.shadowBlur = 10;
    }
    ctx.fillText(label, px, y0 - cs * 0.31);
    ctx.shadowBlur = 0;
  }

  drawItems(state, layout, now) {
    const ctx = this.ctx;
    const { cs } = layout;
    // Coins: spinning gold discs.
    for (const coin of state.coins) {
      if (coin.taken) continue;
      const { px, py } = this.cellCenter(layout, coin.x, coin.y);
      const squash = Math.abs(Math.cos(now / 420 + (coin.x * 7 + coin.y * 13)));
      const r = cs * 0.21;
      ctx.save();
      ctx.translate(px, py + Math.sin(now / 500 + coin.x) * cs * 0.03);
      ctx.scale(0.35 + 0.65 * squash, 1);
      ctx.fillStyle = '#f7c948';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b97e14';
      ctx.lineWidth = Math.max(1, cs * 0.035);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,244,200,0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // Oil cans.
    for (const can of state.oilCans) {
      if (can.taken) continue;
      const { px, py } = this.cellCenter(layout, can.x, can.y);
      const w = cs * 0.42;
      const h = cs * 0.56;
      ctx.fillStyle = 'rgba(255,150,50,0.16)';
      ctx.beginPath();
      ctx.arc(px, py, cs * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c96a1e';
      ctx.fillRect(px - w / 2, py - h / 2 + cs * 0.08, w, h - cs * 0.08);
      ctx.fillStyle = '#8a4510';
      ctx.fillRect(px - w * 0.28, py - h / 2, w * 0.56, cs * 0.14);
      ctx.fillStyle = '#ffd98a';
      ctx.beginPath();
      ctx.moveTo(px, py - cs * 0.05);
      ctx.quadraticCurveTo(px + cs * 0.13, py + cs * 0.14, px, py + cs * 0.24);
      ctx.quadraticCurveTo(px - cs * 0.13, py + cs * 0.14, px, py - cs * 0.05);
      ctx.fill();
    }
    // A spare heart, when the depth offers one.
    if (state.heartItem && !state.heartItem.taken) {
      const { px, py } = this.cellCenter(layout, state.heartItem.x, state.heartItem.y);
      const s = cs * (0.3 + 0.03 * Math.sin(now / 300));
      ctx.save();
      ctx.translate(px, py);
      ctx.fillStyle = '#ff6b5e';
      ctx.shadowColor = 'rgba(255,90,70,0.8)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.85);
      ctx.bezierCurveTo(-s * 1.25, -s * 0.1, -s * 0.62, -s * 1.05, 0, -s * 0.38);
      ctx.bezierCurveTo(s * 0.62, -s * 1.05, s * 1.25, -s * 0.1, 0, s * 0.85);
      ctx.fill();
      ctx.restore();
    }
    // Star shards: turning cyan diamonds.
    for (const shard of state.shards) {
      if (shard.taken) continue;
      const { px, py } = this.cellCenter(layout, shard.x, shard.y);
      const bob = Math.sin(now / 460 + shard.x * 2 + shard.y) * cs * 0.06;
      const r = cs * 0.34;
      const glow = ctx.createRadialGradient(px, py + bob, 1, px, py + bob, cs * 0.85);
      glow.addColorStop(0, 'rgba(140,220,255,0.5)');
      glow.addColorStop(1, 'rgba(140,220,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(px - cs * 0.85, py + bob - cs * 0.85, cs * 1.7, cs * 1.7);
      ctx.save();
      ctx.translate(px, py + bob);
      ctx.rotate(Math.sin(now / 700 + shard.x) * 0.35);
      ctx.fillStyle = '#bdefff';
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.55, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.55, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#5db9e8';
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.55, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // The gate key.
    if (!state.keyItem.taken) {
      const { px, py } = this.cellCenter(layout, state.keyItem.x, state.keyItem.y);
      const bob = Math.sin(now / 520) * cs * 0.05;
      const glow = ctx.createRadialGradient(px, py + bob, 1, px, py + bob, cs * 0.8);
      glow.addColorStop(0, 'rgba(255,215,110,0.5)');
      glow.addColorStop(1, 'rgba(255,215,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(px - cs * 0.8, py + bob - cs * 0.8, cs * 1.6, cs * 1.6);
      ctx.save();
      ctx.translate(px, py + bob);
      ctx.rotate(-0.6);
      ctx.strokeStyle = '#ffd76e';
      ctx.fillStyle = '#ffd76e';
      ctx.lineWidth = Math.max(2, cs * 0.09);
      ctx.beginPath();
      ctx.arc(-cs * 0.2, 0, cs * 0.17, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-cs * 0.05, 0);
      ctx.lineTo(cs * 0.34, 0);
      ctx.stroke();
      ctx.fillRect(cs * 0.2, 0, cs * 0.08, cs * 0.18);
      ctx.fillRect(cs * 0.32, 0, cs * 0.08, cs * 0.24);
      ctx.restore();
    }
  }

  // Spike traps breathe on a 2.4s cycle: rest, shudder as a warning, strike.
  spikeHeight(state, spike) {
    const t = (state.time + spike.phase) % 2.4;
    if (t < 1.2) return 0.12;
    if (t < 1.6) return 0.12 + ((t - 1.2) / 0.4) * 0.3;
    if (t < 1.75) return 1;
    return Math.max(0.12, 1 - ((t - 1.75) / 0.65) * 0.88);
  }

  drawSpikes(state, layout) {
    const ctx = this.ctx;
    const { cs } = layout;
    for (const spike of state.spikes) {
      const { px, py } = this.cellCenter(layout, spike.x, spike.y);
      const hgt = this.spikeHeight(state, spike);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(px - cs * 0.4, py + cs * 0.3, cs * 0.8, cs * 0.12);
      ctx.fillStyle = hgt > 0.9 ? '#e8e8f2' : '#9a9ab0';
      for (let i = -1; i <= 1; i++) {
        const bx = px + i * cs * 0.26;
        ctx.beginPath();
        ctx.moveTo(bx - cs * 0.1, py + cs * 0.34);
        ctx.lineTo(bx, py + cs * 0.34 - cs * 0.62 * hgt);
        ctx.lineTo(bx + cs * 0.1, py + cs * 0.34);
        ctx.closePath();
        ctx.fill();
      }
      if (hgt > 0.2 && hgt < 0.9) {
        ctx.fillStyle = 'rgba(255,120,80,0.85)';
        ctx.font = 'bold ' + Math.max(9, cs * 0.34) + 'px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('!', px, py - cs * 0.34);
      }
    }
  }

  drawSentries(state, layout, now) {
    const ctx = this.ctx;
    const { cs } = layout;
    for (const s of state.sentries) {
      const { px, py } = this.cellCenter(layout, s.x, s.y);
      const hover = Math.sin(now / 340 + s.x * 3 + s.y) * cs * 0.045;
      const w = cs * 0.62;
      const h = cs * 0.98;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.ellipse(px, py + cs * 0.44, w * 0.55, cs * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tattered cloak.
      ctx.fillStyle = s.mode === 'chase' ? '#2a1020' : '#191423';
      ctx.beginPath();
      ctx.moveTo(px, py - h / 2 + hover);
      ctx.quadraticCurveTo(px + w / 2, py - h * 0.28 + hover, px + w / 2, py + h * 0.34 + hover);
      for (let i = 0; i < 4; i++) {
        const tx = px + w / 2 - (w / 4) * (i + 0.5);
        ctx.lineTo(tx, py + h * (i % 2 === 0 ? 0.5 : 0.36) + hover);
      }
      ctx.lineTo(px - w / 2, py + h * 0.34 + hover);
      ctx.quadraticCurveTo(px - w / 2, py - h * 0.28 + hover, px, py - h / 2 + hover);
      ctx.fill();
      ctx.strokeStyle = s.mode === 'chase' ? 'rgba(255,90,90,0.55)' : 'rgba(150,130,200,0.4)';
      ctx.lineWidth = Math.max(1, cs * 0.035);
      ctx.stroke();
      // Hood shadow and burning eyes.
      ctx.fillStyle = '#050308';
      ctx.beginPath();
      ctx.ellipse(px, py - h * 0.26 + hover, w * 0.3, h * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      const eye = s.mode === 'chase' ? '#ff5040' : '#ffb35c';
      ctx.fillStyle = eye;
      ctx.shadowColor = eye;
      ctx.shadowBlur = 9;
      const lookX = s.face === 'left' ? -cs * 0.05 : s.face === 'right' ? cs * 0.05 : 0;
      ctx.beginPath();
      ctx.arc(px - w * 0.14 + lookX, py - h * 0.27 + hover, Math.max(1.6, cs * 0.05), 0, Math.PI * 2);
      ctx.arc(px + w * 0.14 + lookX, py - h * 0.27 + hover, Math.max(1.6, cs * 0.05), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  drawPlayer(state, layout, now) {
    const ctx = this.ctx;
    const { cs } = layout;
    const p = state.player;
    const { px, py } = this.cellCenter(layout, p.x, p.y);
    const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * cs * 0.06 : Math.sin(now / 600) * cs * 0.02;
    ctx.save();
    if (p.invuln && Math.floor(now / 90) % 2 === 0) ctx.globalAlpha = 0.45;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(px, py + cs * 0.42, cs * 0.3, cs * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();

    // Lantern glow first, so the figure stands inside its own light.
    const flicker = 1 + Math.sin(now / 90) * 0.04 + Math.sin(now / 37) * 0.03;
    const glowR = cs * 1.5 * flicker;
    const glow = ctx.createRadialGradient(px, py - bob, 2, px, py - bob, glowR);
    glow.addColorStop(0, 'rgba(255,205,110,0.5)');
    glow.addColorStop(0.55, 'rgba(255,170,70,0.18)');
    glow.addColorStop(1, 'rgba(255,170,70,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(px - glowR, py - bob - glowR, glowR * 2, glowR * 2);

    const w = cs * 0.63;
    const h = cs * 0.95;
    const top = py - h / 2 - bob;
    // Cloak.
    ctx.fillStyle = '#1f5f5b';
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.quadraticCurveTo(px + w / 2, top + h * 0.3, px + w * 0.44, top + h);
    ctx.lineTo(px - w * 0.44, top + h);
    ctx.quadraticCurveTo(px - w / 2, top + h * 0.3, px, top);
    ctx.fill();
    ctx.strokeStyle = '#123c39';
    ctx.lineWidth = Math.max(1, cs * 0.04);
    ctx.stroke();
    // Scarf.
    ctx.fillStyle = '#e8a33d';
    ctx.fillRect(px - w * 0.3, top + h * 0.34, w * 0.6, h * 0.11);
    // Hood and face.
    ctx.fillStyle = '#174743';
    ctx.beginPath();
    ctx.arc(px, top + h * 0.2, w * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2c99a';
    ctx.beginPath();
    ctx.arc(px, top + h * 0.23, w * 0.23, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a1c10';
    const lookX = p.face === 'left' ? -w * 0.07 : p.face === 'right' ? w * 0.07 : 0;
    const lookY = p.face === 'up' ? -h * 0.02 : h * 0.015;
    ctx.beginPath();
    ctx.arc(px - w * 0.09 + lookX, top + h * 0.23 + lookY, Math.max(1.3, cs * 0.035), 0, Math.PI * 2);
    ctx.arc(px + w * 0.09 + lookX, top + h * 0.23 + lookY, Math.max(1.3, cs * 0.035), 0, Math.PI * 2);
    ctx.fill();

    // The lantern itself, swung toward the facing side.
    const side = p.face === 'left' ? -1 : 1;
    const lx = px + side * w * 0.52;
    const ly = top + h * 0.62 + Math.sin(p.walkPhase * 0.9) * cs * 0.03;
    ctx.strokeStyle = '#3a2a16';
    ctx.lineWidth = Math.max(1.5, cs * 0.045);
    ctx.beginPath();
    ctx.moveTo(px + side * w * 0.3, top + h * 0.48);
    ctx.lineTo(lx, ly - cs * 0.16);
    ctx.stroke();
    ctx.fillStyle = '#2c2013';
    ctx.fillRect(lx - cs * 0.13, ly - cs * 0.16, cs * 0.26, cs * 0.34);
    ctx.fillStyle = '#ffd98a';
    ctx.shadowColor = 'rgba(255,190,80,0.95)';
    ctx.shadowBlur = 16;
    ctx.fillRect(lx - cs * 0.085, ly - cs * 0.1, cs * 0.17, cs * 0.22);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  drawWalls(state, layout) {
    const ctx = this.ctx;
    const { maze, theme } = state;
    const { cs, ox, oy } = layout;
    const segments = [];
    for (let y = 0; y < maze.h; y++) {
      for (let x = 0; x < maze.w; x++) {
        const cell = maze.walls[y][x];
        if (cell.n) segments.push([ox + x * cs, oy + y * cs, ox + (x + 1) * cs, oy + y * cs]);
        if (cell.w) segments.push([ox + x * cs, oy + y * cs, ox + x * cs, oy + (y + 1) * cs]);
        if (x === maze.w - 1 && cell.e) segments.push([ox + (x + 1) * cs, oy + y * cs, ox + (x + 1) * cs, oy + (y + 1) * cs]);
        if (y === maze.h - 1 && cell.s) segments.push([ox + x * cs, oy + (y + 1) * cs, ox + (x + 1) * cs, oy + (y + 1) * cs]);
      }
    }
    const passes = [
      { width: cs * 0.34, color: 'rgba(5,3,2,0.9)' },
      { width: cs * 0.24, color: theme.wall },
      { width: cs * 0.09, color: theme.wallEdge },
    ];
    ctx.lineCap = 'round';
    for (const pass of passes) {
      ctx.strokeStyle = pass.color;
      ctx.lineWidth = Math.max(1.2, pass.width);
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of segments) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }
  }

  // Lantern fog: darkness falls off with distance from the player. Cells you
  // have already charted stay dimly remembered instead of going fully black,
  // so the map visibly fills in as you explore.
  drawFog(state, layout, now) {
    const ctx = this.ctx;
    const { maze, theme } = state;
    const { cs, ox, oy } = layout;
    const radius = state.fogRadius;
    const inner = radius * 0.52;
    for (let y = 0; y < maze.h; y++) {
      for (let x = 0; x < maze.w; x++) {
        const dx = x - state.player.x;
        const dy = y - state.player.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= inner) continue;
        let alpha = Math.min(1, (dist - inner) / Math.max(0.001, radius - inner));
        alpha = alpha * alpha * (3 - 2 * alpha); // smoothstep
        if (state.explored.has(x + ',' + y)) alpha *= 0.72;
        if (alpha <= 0.01) continue;
        ctx.fillStyle = 'rgba(' + theme.fog + ',' + (alpha * 0.97).toFixed(3) + ')';
        ctx.fillRect(ox + x * cs - 1, oy + y * cs - 1, cs + 2, cs + 2);
      }
    }
    // Warm light pool around the lantern.
    const { px, py } = this.cellCenter(layout, state.player.x, state.player.y);
    const flicker = 1 + Math.sin(now / 110) * 0.03;
    const r = radius * cs * 0.95 * flicker;
    const warm = ctx.createRadialGradient(px, py, 4, px, py, r);
    warm.addColorStop(0, 'rgba(255,196,100,0.20)');
    warm.addColorStop(0.6, 'rgba(255,170,80,0.07)');
    warm.addColorStop(1, 'rgba(255,170,80,0)');
    ctx.fillStyle = warm;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
    // Vignette.
    const vig = ctx.createRadialGradient(BOARD / 2, BOARD / 2, BOARD * 0.42, BOARD / 2, BOARD / 2, BOARD * 0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, BOARD, BOARD);
  }

  drawParticles(state, layout) {
    const ctx = this.ctx;
    for (const p of state.particles) {
      const { px, py } = this.cellCenter(layout, p.x, p.y);
      const a = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.size * layout.cs, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawFloaters(state, layout) {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    ctx.font = 'bold ' + Math.max(12, layout.cs * 0.42) + 'px Georgia, serif';
    for (const f of state.floaters) {
      const { px, py } = this.cellCenter(layout, f.x, f.y);
      ctx.globalAlpha = Math.min(1, f.life * 1.6);
      ctx.fillStyle = f.color;
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 5;
      ctx.fillText(f.text, px, py - layout.cs * 0.7);
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  drawBanner(state, now) {
    const ctx = this.ctx;
    const remain = (state.banner.until - now) / 1000;
    ctx.globalAlpha = Math.min(1, remain * 1.4);
    ctx.textAlign = 'center';
    ctx.font = 'italic 30px Georgia, serif';
    ctx.fillStyle = '#ffe9bb';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 12;
    ctx.fillText(state.banner.text, BOARD / 2, 58);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  panel(x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(14,10,6,0.88)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,207,110,0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  drawTitle(state, now) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(5,3,2,0.45)';
    ctx.fillRect(0, 0, BOARD, BOARD);
    this.panel(70, 52, BOARD - 140, 648);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffcf6e';
    ctx.shadowColor = 'rgba(255,180,70,0.65)';
    ctx.shadowBlur = 26;
    ctx.font = 'bold 58px Georgia, serif';
    ctx.fillText('Lantern Labyrinth', BOARD / 2, 138);
    ctx.shadowBlur = 0;
    ctx.font = 'italic 19px Georgia, serif';
    ctx.fillStyle = '#e8d9b0';
    ctx.fillText('Twelve depths of dark. One small light. Find the gate.', BOARD / 2, 176);
    ctx.font = '16px Georgia, serif';
    ctx.fillStyle = '#cbbd97';
    ctx.fillText('Gather 3 star shards ◆ and the gate key 🗝 — mind the sentries,', BOARD / 2, 216);
    ctx.fillText('feed your lantern with oil, and chart the maze as you go.', BOARD / 2, 240);

    ctx.font = '13px Georgia, serif';
    ctx.fillStyle = '#b8a888';
    ctx.fillText('C A M P A I G N   D E P T H S', BOARD / 2, 300);
    for (const rect of titleMenuRects(state.unlocked)) {
      const hovered = state.hoverId === rect.id && !rect.locked;
      ctx.fillStyle = rect.locked ? 'rgba(40,32,22,0.7)' : hovered ? 'rgba(120,84,30,0.9)' : 'rgba(66,48,24,0.9)';
      ctx.beginPath();
      ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 12);
      ctx.fill();
      ctx.strokeStyle = rect.locked ? 'rgba(120,100,70,0.4)' : '#d99a2b';
      ctx.lineWidth = hovered ? 2.5 : 1.4;
      ctx.stroke();
      ctx.fillStyle = rect.locked ? '#6e5f45' : '#ffe9bb';
      if (rect.id.startsWith('level-')) {
        ctx.font = 'bold 26px Georgia, serif';
        ctx.fillText(rect.locked ? '🔒' : rect.label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 9);
        const stars = state.stars[Number(rect.label) - 1] || 0;
        if (stars > 0) {
          ctx.font = '13px Georgia, serif';
          ctx.fillStyle = '#ffcf6e';
          ctx.fillText('★★★'.slice(0, stars), rect.x + rect.w / 2, rect.y + rect.h - 7);
        }
      } else {
        ctx.font = 'bold 19px Georgia, serif';
        ctx.fillText(rect.label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 7);
      }
    }
    ctx.font = '15px Georgia, serif';
    ctx.fillStyle = '#cbbd97';
    ctx.fillText('WASD / arrows to walk · Shift sprint · H hint · P pause · R restart', BOARD / 2, 592);
    ctx.fillText('Coins chain into combos. Wrong turns cost oil, time — and sometimes hearts.', BOARD / 2, 620);
    const flicker = 0.75 + 0.25 * Math.sin(now / 300);
    ctx.fillStyle = 'rgba(255,207,110,' + flicker.toFixed(2) + ')';
    ctx.font = 'italic 17px Georgia, serif';
    ctx.fillText('Choose a depth to begin', BOARD / 2, 662);
  }

  drawSettlement(state, won) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(5,3,2,0.55)';
    ctx.fillRect(0, 0, BOARD, BOARD);
    this.panel(150, 150, BOARD - 300, 460);
    ctx.textAlign = 'center';
    if (won) {
      const info = state.win;
      ctx.fillStyle = '#ffcf6e';
      ctx.shadowColor = 'rgba(255,190,80,0.7)';
      ctx.shadowBlur = 24;
      ctx.font = 'bold 46px Georgia, serif';
      ctx.fillText('Through the Gate!', BOARD / 2, 232);
      ctx.shadowBlur = 0;
      ctx.font = '52px Georgia, serif';
      ctx.fillStyle = '#ffcf6e';
      ctx.fillText('★★★'.slice(0, info.stars), BOARD / 2, 300);
      ctx.fillStyle = '#4a3d28';
      ctx.fillText('★★★'.slice(info.stars), BOARD / 2 + ctx.measureText('★★★'.slice(0, info.stars)).width / 2 + ctx.measureText('★★★'.slice(info.stars)).width / 2, 300);
      ctx.font = '19px Georgia, serif';
      ctx.fillStyle = '#f3e9d2';
      let y = 356;
      for (const line of info.lines) {
        ctx.fillText(line, BOARD / 2, y);
        y += 32;
      }
      ctx.font = 'bold 24px Georgia, serif';
      ctx.fillStyle = '#ffe9bb';
      ctx.fillText('Score  ' + info.score.toLocaleString('en-US'), BOARD / 2, y + 8);
      ctx.font = 'italic 17px Georgia, serif';
      ctx.fillStyle = '#cbbd97';
      ctx.fillText(info.nextLabel, BOARD / 2, 572);
    } else {
      ctx.fillStyle = '#ff8a7a';
      ctx.font = 'bold 44px Georgia, serif';
      ctx.fillText('The Dark Takes You', BOARD / 2, 250);
      ctx.font = 'italic 19px Georgia, serif';
      ctx.fillStyle = '#e8d9b0';
      ctx.fillText(state.loseReason || 'Your lantern gutters and dies.', BOARD / 2, 300);
      ctx.font = '18px Georgia, serif';
      ctx.fillStyle = '#f3e9d2';
      ctx.fillText('Survived ' + formatTime(state.time) + ' · Score ' + state.score.toLocaleString('en-US'), BOARD / 2, 356);
      ctx.fillText('Shards gathered: ' + state.shards.filter((s) => s.taken).length + ' of 3', BOARD / 2, 390);
      ctx.font = 'italic 17px Georgia, serif';
      ctx.fillStyle = '#cbbd97';
      ctx.fillText('Press R or click to try this depth again · Esc for the title', BOARD / 2, 540);
    }
  }

  drawPause() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(5,3,2,0.55)';
    ctx.fillRect(0, 0, BOARD, BOARD);
    this.panel(BOARD / 2 - 170, BOARD / 2 - 80, 340, 160);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9bb';
    ctx.font = 'bold 36px Georgia, serif';
    ctx.fillText('Paused', BOARD / 2, BOARD / 2 - 6);
    ctx.font = 'italic 16px Georgia, serif';
    ctx.fillStyle = '#cbbd97';
    ctx.fillText('The lantern waits. Press P to walk on.', BOARD / 2, BOARD / 2 + 34);
  }

  // The charted map: only what your light has touched, filling in as you go.
  drawMinimap(state) {
    const ctx = this.mapCtx;
    const { maze, theme } = state;
    const size = this.mapSize;
    const cs = size / Math.max(maze.w, maze.h);
    const ox = (size - cs * maze.w) / 2;
    const oy = (size - cs * maze.h) / 2;
    ctx.fillStyle = '#070503';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < maze.h; y++) {
      for (let x = 0; x < maze.w; x++) {
        if (!state.explored.has(x + ',' + y)) continue;
        ctx.fillStyle = (x + y) % 2 === 0 ? '#3a2c1c' : '#32261a';
        ctx.fillRect(ox + x * cs, oy + y * cs, cs + 0.5, cs + 0.5);
      }
    }
    ctx.strokeStyle = theme.wallEdge;
    ctx.lineWidth = Math.max(1, cs * 0.22);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let y = 0; y < maze.h; y++) {
      for (let x = 0; x < maze.w; x++) {
        if (!state.explored.has(x + ',' + y)) continue;
        const cell = maze.walls[y][x];
        if (cell.n) { ctx.moveTo(ox + x * cs, oy + y * cs); ctx.lineTo(ox + (x + 1) * cs, oy + y * cs); }
        if (cell.w) { ctx.moveTo(ox + x * cs, oy + y * cs); ctx.lineTo(ox + x * cs, oy + (y + 1) * cs); }
        if (cell.e) { ctx.moveTo(ox + (x + 1) * cs, oy + y * cs); ctx.lineTo(ox + (x + 1) * cs, oy + (y + 1) * cs); }
        if (cell.s) { ctx.moveTo(ox + x * cs, oy + (y + 1) * cs); ctx.lineTo(ox + (x + 1) * cs, oy + (y + 1) * cs); }
      }
    }
    ctx.stroke();
    const dot = (x, y, color, r) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(ox + (x + 0.5) * cs, oy + (y + 0.5) * cs, r, 0, Math.PI * 2);
      ctx.fill();
    };
    if (state.explored.has(state.gate.x + ',' + state.gate.y)) {
      dot(state.gate.x, state.gate.y, state.gate.open ? '#ffe28a' : '#7fce8e', Math.max(2.5, cs * 0.42));
    }
    for (const shard of state.shards) {
      if (!shard.taken && state.explored.has(shard.x + ',' + shard.y)) {
        dot(shard.x, shard.y, '#8fd8ff', Math.max(2, cs * 0.3));
      }
    }
    if (!state.keyItem.taken && state.explored.has(state.keyItem.x + ',' + state.keyItem.y)) {
      dot(state.keyItem.x, state.keyItem.y, '#ffd76e', Math.max(2, cs * 0.3));
    }
    for (const s of state.sentries) {
      if (state.explored.has(Math.round(s.x) + ',' + Math.round(s.y))) {
        dot(s.x, s.y, s.mode === 'chase' ? '#ff5040' : '#c65a86', Math.max(2, cs * 0.3));
      }
    }
    dot(state.player.x, state.player.y, '#fff3cf', Math.max(2.8, cs * 0.4));
    ctx.strokeStyle = 'rgba(255,207,110,0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(ox + (state.player.x + 0.5) * cs, oy + (state.player.y + 0.5) * cs, Math.max(4.5, cs * 0.62), 0, Math.PI * 2);
    ctx.stroke();
  }
}
