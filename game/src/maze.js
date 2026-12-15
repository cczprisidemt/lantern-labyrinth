// Maze generation and pathfinding.
//
// A maze is a grid of cells. Each cell records which of its four walls stand:
//   walls[y][x] = { n, e, s, w }  (true = wall present)
// Generation is a recursive-backtracker carve followed by "braiding": knocking
// down extra walls at dead ends so the maze has loops to escape through, which
// matters once sentries start hunting you.

export const DIRS = [
  { name: 'up', dx: 0, dy: -1, wall: 'n', opposite: 's' },
  { name: 'right', dx: 1, dy: 0, wall: 'e', opposite: 'w' },
  { name: 'down', dx: 0, dy: 1, wall: 's', opposite: 'n' },
  { name: 'left', dx: -1, dy: 0, wall: 'w', opposite: 'e' },
];

export function dirByName(name) {
  return DIRS.find((d) => d.name === name);
}

function blankGrid(w, h) {
  const walls = [];
  for (let y = 0; y < h; y++) {
    const row = [];
    for (let x = 0; x < w; x++) row.push({ n: true, e: true, s: true, w: true });
    walls.push(row);
  }
  return walls;
}

// Carve a perfect maze with an iterative recursive backtracker.
function carve(walls, w, h, rng) {
  const visited = new Set(['0,0']);
  const stack = [{ x: 0, y: 0 }];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const options = [];
    for (const d of DIRS) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (!visited.has(nx + ',' + ny)) options.push({ d, nx, ny });
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const { d, nx, ny } = rng.pick(options);
    walls[cur.y][cur.x][d.wall] = false;
    walls[ny][nx][d.opposite] = false;
    visited.add(nx + ',' + ny);
    stack.push({ x: nx, y: ny });
  }
}

// Braiding: remove a fraction of dead-end walls to create loops.
function braid(walls, w, h, rng, factor) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cell = walls[y][x];
      const standing = DIRS.filter((d) => cell[d.wall]);
      if (standing.length !== 3) continue; // only dead ends
      if (!rng.chance(factor)) continue;
      const removable = standing.filter((d) => {
        const nx = x + d.dx;
        const ny = y + d.dy;
        return nx >= 0 && ny >= 0 && nx < w && ny < h;
      });
      if (removable.length === 0) continue;
      const d = rng.pick(removable);
      cell[d.wall] = false;
      walls[y + d.dy][x + d.dx][d.opposite] = false;
    }
  }
}

export function generateMaze(w, h, rng, braidFactor) {
  const walls = blankGrid(w, h);
  carve(walls, w, h, rng);
  braid(walls, w, h, rng, braidFactor);
  return { w, h, walls };
}

export function canWalk(maze, x, y, dir) {
  if (x < 0 || y < 0 || x >= maze.w || y >= maze.h) return false;
  return !maze.walls[y][x][dir.wall];
}

export function neighbors(maze, x, y) {
  const out = [];
  for (const d of DIRS) {
    if (canWalk(maze, x, y, d)) out.push({ x: x + d.dx, y: y + d.dy, dir: d });
  }
  return out;
}

// Breadth-first distances from a start cell; -1 where unreachable (never, in a
// carved maze, but the guard keeps callers honest).
export function bfsDistances(maze, sx, sy) {
  const dist = [];
  for (let y = 0; y < maze.h; y++) dist.push(new Array(maze.w).fill(-1));
  const queue = [{ x: sx, y: sy }];
  dist[sy][sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const n of neighbors(maze, cur.x, cur.y)) {
      if (dist[n.y][n.x] === -1) {
        dist[n.y][n.x] = dist[cur.y][cur.x] + 1;
        queue.push(n);
      }
    }
  }
  return dist;
}

// Shortest path as a list of cells from start (exclusive) to goal (inclusive),
// or null when there is none.
export function bfsPath(maze, sx, sy, gx, gy) {
  if (sx === gx && sy === gy) return [];
  const prev = new Map();
  const seen = new Set([sx + ',' + sy]);
  const queue = [{ x: sx, y: sy }];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const n of neighbors(maze, cur.x, cur.y)) {
      const key = n.x + ',' + n.y;
      if (seen.has(key)) continue;
      seen.add(key);
      prev.set(key, cur);
      if (n.x === gx && n.y === gy) {
        const path = [];
        let step = { x: gx, y: gy };
        while (!(step.x === sx && step.y === sy)) {
          path.push(step);
          step = prev.get(step.x + ',' + step.y);
        }
        path.reverse();
        return path;
      }
      queue.push(n);
    }
  }
  return null;
}

// The cell farthest (by walking distance) from a start cell: where the gate goes.
export function farthestCell(maze, sx, sy) {
  const dist = bfsDistances(maze, sx, sy);
  let best = { x: sx, y: sy, dist: 0 };
  for (let y = 0; y < maze.h; y++) {
    for (let x = 0; x < maze.w; x++) {
      if (dist[y][x] > best.dist) best = { x, y, dist: dist[y][x] };
    }
  }
  return best;
}

// Pick `count` cells that are far from the start and spread away from each
// other, for shards, the key, oil cans and sentry posts.
export function spreadCells(maze, rng, sx, sy, count, minDist, avoid) {
  const dist = bfsDistances(maze, sx, sy);
  const blocked = new Set((avoid || []).map((c) => c.x + ',' + c.y));
  blocked.add(sx + ',' + sy);
  const candidates = [];
  for (let y = 0; y < maze.h; y++) {
    for (let x = 0; x < maze.w; x++) {
      if (dist[y][x] >= minDist && !blocked.has(x + ',' + y)) {
        candidates.push({ x, y, dist: dist[y][x] });
      }
    }
  }
  const shuffled = rng.shuffle(candidates);
  const chosen = [];
  // Greedy maximin: each next pick maximises its distance to earlier picks.
  while (chosen.length < count && shuffled.length > 0) {
    let bestIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < shuffled.length; i++) {
      const c = shuffled[i];
      let nearest = c.dist;
      for (const other of chosen) {
        nearest = Math.min(nearest, Math.abs(c.x - other.x) + Math.abs(c.y - other.y));
      }
      const score = nearest * 1000 + c.dist;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    chosen.push(shuffled.splice(bestIdx, 1)[0]);
  }
  return chosen;
}
