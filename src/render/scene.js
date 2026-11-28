import { scaleAt } from '../sim/layout';

const DAY = {
  skyTop: '#8fbde3', skyBot: '#dbe7ee', hill: '#86a08c', tree: '#3d5833', groundFar: '#9a9b66', groundNear: '#6c7742',
  fence: '#5b6168', mesh: 'rgba(70,75,80,0.22)', road: '#6b6d70', asphalt: '#3c3f44', mark: '#f1f1f1', concrete: '#a9aaa4',
  hangar: '#8c9096', hangarDark: '#5f6368', bunker: '#6f7b4e', door: '#4d5257', bush: '#4c6a30', bldg: '#b9ad97', roof: '#8a4b3a',
};
const NIGHT = {
  skyTop: '#05080a', skyBot: '#141a17', hill: '#1d2420', tree: '#222a24', groundFar: '#30362f', groundNear: '#4b5249',
  fence: '#9aa39a', mesh: 'rgba(170,180,170,0.18)', road: '#3a3f3b', asphalt: '#262a27', mark: '#b9c2b8', concrete: '#5a6058',
  hangar: '#5c635b', hangarDark: '#3a403a', bunker: '#454d42', door: '#2c312c', bush: '#5d665b', bldg: '#5d645b', roof: '#454b44',
};

const bgCache = new Map();

function getBg(cam, def, W, H, night) {
  const key = `${cam.id}|${W}|${H}|${night}`;
  let c = bgCache.get(key);
  if (c) return c;
  if (bgCache.size > 80) bgCache.clear();
  c = document.createElement('canvas');
  c.width = W; c.height = H;
  drawBackground(c.getContext('2d'), W, H, def, night ? NIGHT : DAY);
  bgCache.set(key, c);
  return c;
}

function drawBackground(ctx, W, H, def, P) {
  const hy = def.horizon * H;
  let g = ctx.createLinearGradient(0, 0, 0, hy);
  g.addColorStop(0, P.skyTop); g.addColorStop(1, P.skyBot);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, hy + 1);
  if (def.hills) {
    ctx.fillStyle = P.hill;
    ctx.beginPath(); ctx.moveTo(0, hy);
    for (let x = 0; x <= W; x += W / 12) ctx.lineTo(x, hy - (Math.sin(x / W * 5 + def.variant * 9) * 0.5 + 0.6) * H * 0.07);
    ctx.lineTo(W, hy); ctx.closePath(); ctx.fill();
  }
  g = ctx.createLinearGradient(0, hy, 0, H);
  g.addColorStop(0, P.groundFar); g.addColorStop(1, P.groundNear);
  ctx.fillStyle = g; ctx.fillRect(0, hy, W, H - hy);
  ctx.fillStyle = P.tree;
  for (const t of def.trees) {
    const r = t.s * H * 0.035;
    ctx.beginPath(); ctx.ellipse(t.x * W, hy - r * 0.6, r * 1.2, r, 0, 0, Math.PI * 2); ctx.fill();
  }
  // ground texture
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let i = 0; i < 160; i++) {
    const x = ((i * 97.3) % 1) * W + ((i * 53) % W);
    const y = hy + ((i * 0.6180339) % 1) * (H - hy);
    ctx.fillRect(x % W, y, 2 + (i % 3), 1);
  }
  const X = (x) => x * W, Y = (y) => y * H;
  switch (def.type) {
    case 'fence': drawFence(ctx, W, H, def, def.fence[0], def.fence[1], P); break;
    case 'gate': {
      ctx.fillStyle = P.road;
      ctx.beginPath(); ctx.moveTo(X(0.3), H); ctx.lineTo(X(0.47), Y(def.horizon)); ctx.lineTo(X(0.53), Y(def.horizon)); ctx.lineTo(X(0.7), H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = P.hangar; ctx.fillRect(X(0.66), Y(0.4), X(0.08), Y(0.1));
      ctx.fillStyle = P.hangarDark; ctx.fillRect(X(0.68), Y(0.43), X(0.03), Y(0.03));
      drawFence(ctx, W, H, def, [0, 0.52], [0.41, 0.52], P);
      drawFence(ctx, W, H, def, [0.59, 0.52], [1, 0.52], P);
      // boom barrier (raised)
      ctx.save(); ctx.translate(X(0.42), Y(0.5)); ctx.rotate(-0.9);
      for (let i = 0; i < 6; i++) { ctx.fillStyle = i % 2 ? '#e5e5e5' : '#c81e1e'; ctx.fillRect(i * W * 0.02, -3, W * 0.02, 6); }
      ctx.restore();
      break;
    }
    case 'runway': {
      const s = def.strip;
      ctx.fillStyle = P.asphalt;
      ctx.beginPath(); s.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)))); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = P.mark; ctx.lineWidth = Math.max(1, H / 220);
      ctx.beginPath(); ctx.moveTo(X(0), Y(0.515)); ctx.lineTo(X(1), Y(0.485)); ctx.moveTo(X(0), Y(0.805)); ctx.lineTo(X(1), Y(0.765)); ctx.stroke();
      ctx.lineWidth = Math.max(2, H / 120);
      for (let x = 0.02; x < 1; x += 0.1) { ctx.beginPath(); ctx.moveTo(X(x), Y(0.66 - x * 0.035)); ctx.lineTo(X(x + 0.05), Y(0.66 - (x + 0.05) * 0.035)); ctx.stroke(); }
      ctx.fillStyle = '#ffd166';
      for (let x = 0.03; x < 1; x += 0.08) { ctx.fillRect(X(x), Y(0.5 - x * 0.03) - 2, 3, 3); ctx.fillRect(X(x), Y(0.82 - x * 0.04), 4, 4); }
      break;
    }
    case 'asp': {
      drawFence(ctx, W, H, def, [0, 0.4], [1, 0.39], P, 0.6);
      for (const b of def.bunkers) {
        const cx = X(b.x), cy = Y(0.66), w = X(b.w), h = Y(0.13);
        ctx.fillStyle = P.bunker; ctx.beginPath(); ctx.ellipse(cx, cy, w / 2, h, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = P.door; ctx.fillRect(cx - w * 0.12, cy - h * 0.45, w * 0.24, h * 0.45);
      }
      break;
    }
    case 'tech': {
      ctx.fillStyle = P.concrete; ctx.fillRect(0, Y(0.46), W, H - Y(0.46));
      ctx.fillStyle = P.hangar;
      const hx = X(0.08), hw = X(0.64), top = Y(def.horizon - 0.04), base = Y(0.46);
      ctx.beginPath(); ctx.moveTo(hx, base); ctx.lineTo(hx, top + Y(0.06)); ctx.quadraticCurveTo(hx + hw / 2, top - Y(0.05), hx + hw, top + Y(0.06)); ctx.lineTo(hx + hw, base); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = P.hangarDark; ctx.lineWidth = 1;
      for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(hx + (hw * i) / 8, base); ctx.lineTo(hx + (hw * i) / 8, top + Y(0.1)); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,220,0,0.6)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, Y(0.78)); ctx.lineTo(W, Y(0.76)); ctx.stroke();
      // parked aircraft silhouette
      ctx.fillStyle = P.hangarDark;
      const ax = X(0.78), ay = Y(0.7), s = H * 0.1;
      ctx.beginPath();
      ctx.moveTo(ax - s * 1.6, ay); ctx.lineTo(ax + s * 1.4, ay - s * 0.08); ctx.lineTo(ax + s * 1.7, ay); ctx.lineTo(ax + s * 1.4, ay + s * 0.08); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(ax - s * 0.2, ay); ctx.lineTo(ax - s * 0.7, ay + s * 0.55); ctx.lineTo(ax - s * 0.3, ay + s * 0.55); ctx.lineTo(ax + s * 0.5, ay); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(ax - s * 1.2, ay); ctx.lineTo(ax - s * 1.5, ay - s * 0.45); ctx.lineTo(ax - s * 1.3, ay - s * 0.45); ctx.lineTo(ax - s * 0.9, ay); ctx.closePath(); ctx.fill();
      break;
    }
    case 'admin': {
      ctx.fillStyle = P.road; ctx.fillRect(0, Y(0.66), W, Y(0.12));
      for (let i = 0; i < 3; i++) {
        const bx = X(0.06 + i * 0.32), bw = X(0.24), by = Y(def.horizon + 0.02), bh = Y(0.24);
        ctx.fillStyle = P.bldg; ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = P.roof; ctx.fillRect(bx - 4, by - 6, bw + 8, 8);
        ctx.fillStyle = P.hangarDark;
        for (let wx = 0; wx < 5; wx++) for (let wy = 0; wy < 3; wy++) ctx.fillRect(bx + bw * (0.08 + wx * 0.18), by + bh * (0.15 + wy * 0.28), bw * 0.1, bh * 0.14);
      }
      break;
    }
    default:
  }
}

function drawFence(ctx, W, H, def, a, b, P, k = 1) {
  const n = 14;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    const fh = 0.16 * k * scaleAt(def, y) * H;
    pts.push([x * W, y * H, fh]);
  }
  ctx.fillStyle = P.mesh;
  ctx.beginPath();
  pts.forEach(([x, y, h], i) => (i ? ctx.lineTo(x, y - h) : ctx.moveTo(x, y - h)));
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = P.mesh; ctx.lineWidth = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0, h0] = pts[i], [x1, y1] = pts[i + 1];
    for (let j = 0; j < 6; j++) {
      const f = j / 6;
      ctx.beginPath(); ctx.moveTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f); ctx.lineTo(x0 + (x1 - x0) * (f + 0.16), y0 - h0 + (y1 - y0) * f); ctx.stroke();
    }
  }
  ctx.strokeStyle = P.fence; ctx.lineWidth = Math.max(1.5, H / 260);
  ctx.beginPath();
  pts.forEach(([x, y, h], i) => (i ? ctx.lineTo(x, y - h) : ctx.moveTo(x, y - h)));
  ctx.moveTo(pts[0][0], pts[0][1]);
  pts.forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.stroke();
  ctx.lineWidth = Math.max(2, H / 160);
  for (const [x, y, h] of pts) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h * 1.08); ctx.stroke(); }
  // concertina coil
  ctx.lineWidth = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0, h0] = pts[i], [x1, y1] = pts[i + 1];
    for (let j = 0; j < 4; j++) {
      const f = j / 4;
      ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f - h0 * 1.12, h0 * 0.1, 0, Math.PI * 2); ctx.stroke();
    }
  }
}

function drawBushes(ctx, W, H, def, P, t, wind) {
  ctx.fillStyle = P.bush;
  for (const b of def.bushes) {
    const r = b.s * scaleAt(def, b.y) * H * 0.04;
    const sway = Math.sin(t * 1.8 + b.x * 20) * r * 0.18 * wind;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(b.x * W + (i - 1) * r * 0.8 + sway * (i + 1) * 0.5, b.y * H - r * (0.6 + (i % 2) * 0.3), r, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCloudShadows(ctx, W, H, def, t) {
  ctx.save();
  ctx.beginPath(); ctx.rect(0, def.horizon * H, W, H); ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  for (let i = 0; i < 2; i++) {
    const x = ((t * 0.012 + i * 0.7 + def.variant) % 1.8) - 0.4;
    ctx.beginPath(); ctx.ellipse(x * W, (0.55 + i * 0.2) * H, W * 0.22, H * 0.12, 0.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

const COLORS = {
  intruder: ['#262626', '#3b3a2f', '#43382e', '#22303a'],
  walker: ['#7a5c3e', '#3d5a80', '#8a8a8a', '#5a3d5c'],
  guard: ['#4b5d3a', '#4b5d3a', '#55663f', '#4b5d3a'],
};

function drawHuman(ctx, X, Y, h, e, night) {
  const body = night ? '#dfe6dc' : (COLORS[e.sub] || COLORS.walker)[e.col % 4];
  const skin = night ? '#f4f7f2' : '#b98a64';
  const swing = Math.sin(e.phase) * h * 0.13;
  const hip = Y - h * 0.45;
  ctx.strokeStyle = body; ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, h * 0.09);
  ctx.beginPath(); ctx.moveTo(X, hip); ctx.lineTo(X + swing, Y); ctx.moveTo(X, hip); ctx.lineTo(X - swing, Y); ctx.stroke();
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.roundRect(X - h * 0.12, Y - h * 0.82, h * 0.24, h * 0.42, h * 0.05); ctx.fill();
  ctx.lineWidth = Math.max(1, h * 0.07);
  ctx.beginPath(); ctx.moveTo(X - h * 0.1, Y - h * 0.76); ctx.lineTo(X - h * 0.1 - swing * 0.6, Y - h * 0.46); ctx.moveTo(X + h * 0.1, Y - h * 0.76); ctx.lineTo(X + h * 0.1 + swing * 0.6, Y - h * 0.46); ctx.stroke();
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(X, Y - h * 0.9, h * 0.085, 0, Math.PI * 2); ctx.fill();
  if (e.sub === 'guard' && !night) { ctx.fillStyle = '#2f3b24'; ctx.fillRect(X - h * 0.1, Y - h * 0.99, h * 0.2, h * 0.04); }
}

function drawAnimal(ctx, X, Y, h, e, night) {
  const cattle = e.sub === 'cattle', monkey = e.sub === 'monkey';
  const col = night ? '#cdd5ca' : cattle ? '#d8d2c4' : monkey ? '#7b6a55' : '#8b6b43';
  const w = h * (cattle ? 1.6 : 1.5);
  const dir = e.flip ? -1 : 1;
  const swing = Math.sin(e.phase) * h * 0.12;
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Math.max(1, h * 0.09);
  const by = Y - h * 0.55;
  ctx.beginPath();
  ctx.moveTo(X - w * 0.3, by); ctx.lineTo(X - w * 0.3 + swing, Y);
  ctx.moveTo(X + w * 0.28, by); ctx.lineTo(X + w * 0.28 - swing, Y);
  ctx.stroke();
  ctx.beginPath(); ctx.ellipse(X, by, w * 0.4, h * 0.22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(X + dir * w * 0.45, by - h * 0.22, h * 0.15, h * 0.12, 0, 0, Math.PI * 2); ctx.fill();
}

function drawBird(ctx, X, Y, w, e, night) {
  const flap = Math.sin(e.phase * 1.5) * w * 0.25;
  ctx.strokeStyle = night ? '#cfd6cc' : '#2a2a2a'; ctx.lineWidth = Math.max(1, w * 0.08);
  ctx.beginPath(); ctx.moveTo(X - w / 2, Y - flap); ctx.lineTo(X, Y); ctx.lineTo(X + w / 2, Y - flap); ctx.stroke();
}

function drawVehicle(ctx, X, Y, h, e, night) {
  const w = h * 2.1;
  ctx.fillStyle = night ? '#b6beb3' : '#4f5f2f';
  ctx.beginPath(); ctx.roundRect(X - w / 2, Y - h * 0.75, w, h * 0.5, 3); ctx.fill();
  ctx.beginPath(); ctx.roundRect(X - w * 0.2, Y - h, w * 0.45, h * 0.3, 3); ctx.fill();
  ctx.fillStyle = night ? '#e8f0e5' : '#1c1c1c';
  ctx.beginPath(); ctx.arc(X - w * 0.3, Y - h * 0.18, h * 0.17, 0, Math.PI * 2); ctx.arc(X + w * 0.3, Y - h * 0.18, h * 0.17, 0, Math.PI * 2); ctx.fill();
  if (night) { ctx.fillStyle = 'rgba(255,255,240,0.6)'; ctx.beginPath(); ctx.arc(X + (e.flip ? -1 : 1) * w / 2, Y - h * 0.55, h * 0.12, 0, Math.PI * 2); ctx.fill(); }
}

export function bbox(def, e, W, H) {
  const s = scaleAt(def, e.y);
  const X = e.x * W, Y = e.y * H;
  switch (e.kind) {
    case 'human': { const h = 0.22 * s * H; return [X - h * 0.2, Y - h, h * 0.4, h]; }
    case 'animal': { const h = (e.sub === 'cattle' ? 0.13 : e.sub === 'monkey' ? 0.06 : 0.075) * s * H; const w = h * 1.9; return [X - w / 2, Y - h, w, h]; }
    case 'bird': { const w = 0.035 * W; return [X - w / 2, Y - w * 0.35, w, w * 0.5]; }
    case 'vehicle': { const h = 0.13 * s * H; const w = h * 2.2; return [X - w / 2, Y - h, w, h]; }
    case 'artifact': { const w = e.w * W, h = e.h * H; return [X - w / 2, Y - h / 2, w, h]; }
    default: return [X, Y, 1, 1];
  }
}

function drawEntity(ctx, W, H, def, e, night) {
  const s = scaleAt(def, e.y);
  const X = e.x * W, Y = e.y * H;
  switch (e.kind) {
    case 'human': drawHuman(ctx, X, Y, 0.22 * s * H, e, night); break;
    case 'animal': drawAnimal(ctx, X, Y, (e.sub === 'cattle' ? 0.13 : e.sub === 'monkey' ? 0.06 : 0.075) * s * H, e, night); break;
    case 'bird': drawBird(ctx, X, Y, 0.035 * W, e, night); break;
    case 'vehicle': drawVehicle(ctx, X, Y, 0.13 * s * H, e, night); break;
    case 'artifact':
      if (e.sub === 'shadow') {
        ctx.fillStyle = night ? 'rgba(255,255,230,0.18)' : 'rgba(0,0,0,0.18)';
        ctx.beginPath(); ctx.ellipse(X, Y, e.w * W * 0.5, e.h * H * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      }
      break;
    default:
  }
}

const LABELS = { dog: 'DOG', cattle: 'CATTLE', monkey: 'MONKEY', bird: 'BIRD', vegetation: 'VEGETATION', shadow: 'SHADOW/LIGHT', weather: 'RAIN/FOG' };

function drawBox(ctx, W, H, def, e) {
  const [x, y, w, h] = bbox(def, e, W, H);
  let color, label, dashed = false;
  const pct = `${Math.round((e.conf || 0) * 100)}%`;
  if (e.kind === 'human') {
    if (e.viol) { color = '#ef4444'; label = `INTRUDER ${pct}`; }
    else { color = '#f59e0b'; label = `PERSON ${pct}`; }
  } else if (e.kind === 'vehicle') { color = '#38bdf8'; label = 'VEHICLE · IGNORED'; dashed = true; }
  else if (e.kind === 'artifact') {
    color = e.viol ? '#ef4444' : '#94a3b8'; dashed = !e.viol;
    label = `MOTION: ${LABELS[e.sub]} · ${e.viol ? 'ALERT (UNFILTERED)' : 'SUPPRESSED'}`;
  } else {
    color = e.viol ? '#ef4444' : '#22c55e'; dashed = !e.viol;
    label = `${LABELS[e.sub] || e.sub.toUpperCase()} · ${e.viol ? 'ALERT (UNFILTERED)' : 'FILTERED'}`;
  }
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = e.viol ? Math.max(2, W / 320) : Math.max(1, W / 500);
  if (dashed) ctx.setLineDash([5, 4]);
  ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
  ctx.setLineDash([]);
  const fs = Math.max(9, Math.round(W / 70));
  ctx.font = `600 ${fs}px ui-monospace, Menlo, monospace`;
  const tw = ctx.measureText(label).width + 6;
  const ly = y - 2 - fs - 4 < 0 ? y + h + 2 : y - 2 - fs - 4;
  ctx.fillStyle = color; ctx.globalAlpha = 0.85;
  ctx.fillRect(x - 2, ly, tw, fs + 4);
  ctx.globalAlpha = 1; ctx.fillStyle = '#0b0f14';
  ctx.fillText(label, x + 1, ly + fs);
  ctx.restore();
}

export function drawRules(ctx, W, H, rules, highlightId) {
  const fs = Math.max(9, Math.round(W / 70));
  for (const r of rules) {
    const pts = r.points.map(([x, y]) => [x * W, y * H]);
    const on = r.enabled !== false;
    const hl = r.id === highlightId;
    ctx.save();
    if (r.type === 'zone') {
      ctx.fillStyle = on ? (hl ? 'rgba(239,68,68,0.28)' : 'rgba(239,68,68,0.14)') : 'rgba(148,163,184,0.08)';
      ctx.strokeStyle = on ? '#f87171' : '#94a3b8';
      ctx.lineWidth = hl ? 3 : 1.5;
      ctx.setLineDash([8, 5]);
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      const [[ax, ay], [bx, by]] = pts;
      ctx.strokeStyle = on ? '#facc15' : '#94a3b8';
      ctx.lineWidth = hl ? 4 : 2.5;
      if (!on) ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      for (const [px, py] of pts) { ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill(); }
      // direction arrows point to the side whose entry triggers an alert
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const nx = -(by - ay) / len, ny = (bx - ax) / len;
      const dirs = r.direction === 'both' ? [1, -1] : r.direction === 'reverse' ? [-1] : [1];
      for (const f of [0.25, 0.5, 0.75]) {
        const mx = ax + (bx - ax) * f, my = ay + (by - ay) * f;
        for (const d of dirs) {
          const tx = mx + nx * d * 16, ty = my + ny * d * 16;
          ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(tx, ty); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(tx, ty);
          ctx.lineTo(tx - nx * d * 6 + ny * d * 4, ty - ny * d * 6 - nx * d * 4);
          ctx.lineTo(tx - nx * d * 6 - ny * d * 4, ty - ny * d * 6 + nx * d * 4);
          ctx.closePath(); ctx.fill();
        }
      }
    }
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    const [lx, ly] = pts[0];
    ctx.fillStyle = 'rgba(11,15,20,0.7)';
    const tw = ctx.measureText(r.name).width + 8;
    ctx.fillRect(Math.min(lx, W - tw), Math.max(0, ly - fs - 10), tw, fs + 6);
    ctx.fillStyle = on ? (r.type === 'zone' ? '#fca5a5' : '#fde68a') : '#cbd5e1';
    ctx.fillText(r.name, Math.min(lx, W - tw) + 4, Math.max(fs, ly - 8));
    ctx.restore();
  }
}

function drawWeather(ctx, W, H, weather, t) {
  if (weather === 'rain') {
    ctx.strokeStyle = 'rgba(200,210,225,0.45)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 140; i++) {
      const x = ((i * 73.7 + t * 90) % (W + 40)) - 20;
      const y = ((i * 41.3 + t * 900) % (H + 40)) - 20;
      ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 14);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(120,130,145,0.12)'; ctx.fillRect(0, 0, W, H);
  } else if (weather === 'fog') {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(215,220,225,0.75)'); g.addColorStop(0.5, 'rgba(215,220,225,0.5)'); g.addColorStop(1, 'rgba(215,220,225,0.25)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
}

function drawNightFx(ctx, W, H) {
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  const n = Math.floor((W * H) / 3000);
  for (let i = 0; i < n; i++) ctx.fillRect(Math.random() * W, Math.random() * H, 1, 1);
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

export function fmtTime(ms, withDate = true) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  const t = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  return withDate ? `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${t}` : t;
}

function drawOsd(ctx, W, H, cam, env, t) {
  const fs = Math.max(9, Math.round(W / 60));
  ctx.font = `600 ${fs}px ui-monospace, Menlo, monospace`;
  ctx.textBaseline = 'top';
  const txt = `${cam.id}  ${cam.name}`;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(4, 4, ctx.measureText(txt).width + 10, fs + 8);
  ctx.fillStyle = '#f8fafc'; ctx.fillText(txt, 9, 8);
  const ts = fmtTime(t);
  const tw = ctx.measureText(ts).width;
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(W - tw - 14, 4, tw + 10, fs + 8);
  ctx.fillStyle = '#f8fafc'; ctx.fillText(ts, W - tw - 9, 8);
  ctx.textBaseline = 'alphabetic';
  const tags = [env.night ? 'IR NIGHT' : 'DAY', env.weather !== 'clear' ? env.weather.toUpperCase() : null, 'AI'].filter(Boolean).join(' · ');
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(4, H - fs - 12, ctx.measureText(tags).width + 10, fs + 8);
  ctx.fillStyle = '#a7f3d0'; ctx.fillText(tags, 9, H - 8);
  if (Math.floor(t / 600) % 2 === 0) { ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(W - fs * 3.4, H - fs * 0.9, fs * 0.35, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#f8fafc'; ctx.fillText('REC', W - fs * 2.8, H - 8);
}

function drawNoSignal(ctx, W, H, cam) {
  ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < (W * H) / 400; i++) {
    const v = Math.floor(Math.random() * 90);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  const fs = Math.max(12, Math.round(W / 24));
  ctx.font = `700 ${fs}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.fillStyle = '#f87171';
  ctx.fillText('VIDEO LOSS', W / 2, H / 2);
  ctx.font = `500 ${Math.round(fs / 2)}px ui-monospace, monospace`; ctx.fillStyle = '#e2e8f0';
  ctx.fillText(`${cam.id} · ${cam.name}`, W / 2, H / 2 + fs);
  ctx.textAlign = 'left';
}

/**
 * Draw one camera frame. `ents` are live entities or recorded frame entities (same shape).
 */
export function renderScene(ctx, W, H, cam, def, ents, rules, env, t, opts = {}) {
  if (opts.offline) { drawNoSignal(ctx, W, H, cam); return; }
  const P = env.night ? NIGHT : DAY;
  ctx.drawImage(getBg(cam, def, W, H, env.night), 0, 0);
  const sec = t / 1000;
  drawBushes(ctx, W, H, def, P, sec, env.weather === 'rain' ? 1.8 : 1);
  if (!env.night) drawCloudShadows(ctx, W, H, def, sec);
  const sorted = [...ents].sort((a, b) => a.y - b.y);
  for (const e of sorted) drawEntity(ctx, W, H, def, e, env.night);
  drawWeather(ctx, W, H, env.weather, sec);
  if (env.night) drawNightFx(ctx, W, H);
  if (opts.rules !== false && rules) drawRules(ctx, W, H, rules, opts.highlightRuleId);
  if (opts.ai !== false) for (const e of sorted) drawBox(ctx, W, H, def, e);
  if (opts.osd !== false) drawOsd(ctx, W, H, cam, env, t);
}

export function renderToDataUrl(cam, def, ents, rules, env, t, w = 640, h = 360) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  renderScene(ctx, w, h, cam, def, ents, rules, env, t, {});
  ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, w - 6, h - 6);
  return c.toDataURL('image/jpeg', 0.82);
}
