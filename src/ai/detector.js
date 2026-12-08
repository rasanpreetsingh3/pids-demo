// Real in-browser object detection (TensorFlow.js COCO-SSD, Apache-2.0) + a lightweight tracker.

let modelPromise = null;

export function loadDetector() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const tf = await import('@tensorflow/tfjs');
      try { await tf.setBackend('webgl'); } catch { await tf.setBackend('cpu'); }
      await tf.ready();
      const cocoSsd = await import('@tensorflow-models/coco-ssd');
      // Weights are bundled in /public so detection works offline / behind proxies.
      const model = await cocoSsd.load({ base: 'mobilenet_v2', modelUrl: '/models/coco-ssd/model.json' });
      return { model, backend: tf.getBackend() };
    })();
    modelPromise.catch(() => { modelPromise = null; });
  }
  return modelPromise;
}

export function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a[2] * a[3] + b[2] * b[3] - inter || 1);
}

// Share of box a that lies inside box b.
function coverage(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  return (Math.max(0, x2 - x1) * Math.max(0, y2 - y1)) / (a[2] * a[3] || 1);
}

// Merge full-frame and tile detections (normalized boxes); the higher-scoring duplicate wins.
// A box mostly inside a kept box (e.g. a body cut in half by a tile edge) is also dropped.
export function mergeDetections(dets, thr = 0.5) {
  const keep = [];
  for (const d of [...dets].sort((a, b) => b.score - a.score)) {
    if (keep.every((k) => iou(k.box, d.box) < thr && coverage(d.box, k.box) < 0.7)) keep.push(d);
  }
  return keep;
}

// Auto-levels for washed-out / hazy / low-light footage: stretch the 1st–99th luminance percentile
// to full range (gain capped so noise is not amplified too much). Modifies the canvas in place.
export function autoLevels(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = img.data;
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < px.length; i += 16) { hist[(px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8]++; n++; }
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255; lo++) { acc += hist[lo]; if (acc > n * 0.01) break; }
  acc = 0;
  for (; hi > 0; hi--) { acc += hist[hi]; if (acc > n * 0.01) break; }
  if (hi - lo > 200 || hi <= lo) return;
  const gain = Math.min(3, 255 / (hi - lo));
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = (v - lo) * gain;
  for (let i = 0; i < px.length; i += 4) { px[i] = lut[px[i]]; px[i + 1] = lut[px[i + 1]]; px[i + 2] = lut[px[i + 2]]; }
  ctx.putImageData(img, 0, 0);
}

// Overlapping tiles (normalized frame coords) covering region r = [x, y, w, h].
// n is the tile density across a full frame; a small region gets a single upscaled crop.
export function tileRegion(r, n, overlap = 0.15) {
  const cols = Math.max(1, Math.min(n, Math.ceil(r[2] * n - 0.05)));
  const rows = Math.max(1, Math.min(n, Math.ceil(r[3] * n - 0.05)));
  const tw = r[2] / cols, th = r[3] / rows;
  const tiles = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x0 = Math.max(0, r[0] + i * tw - (i ? tw * overlap : 0));
      const y0 = Math.max(0, r[1] + j * th - (j ? th * overlap : 0));
      const x1 = Math.min(1, r[0] + (i + 1) * tw + (i < cols - 1 ? tw * overlap : 0));
      const y1 = Math.min(1, r[1] + (j + 1) * th + (j < rows - 1 ? th * overlap : 0));
      tiles.push([x0, y0, x1 - x0, y1 - y0]);
    }
  }
  return tiles;
}

// A prone / crawling body gives a box wider than it is tall; crouching is roughly square.
// aspect = box width / box height in pixels.
export function postureOf(aspect) {
  if (aspect >= 1.15) return 'crawling';
  if (aspect >= 0.75) return 'crouching';
  return 'upright';
}

// Frame-difference motion map: lets the rules tell a moving (crawling) person from a static object
// (furniture, rocks, bushes) that the detector weakly scores as "person".
export class MotionMap {
  constructor(width = 160) { this.w = width; this.h = 0; this.prev = null; this.mask = null; this.c = null; }

  update(src) {
    const w = this.w, h = Math.max(1, Math.round((w * src.height) / src.width));
    if (!this.c) { this.c = document.createElement('canvas'); }
    if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; this.prev = null; }
    const ctx = this.c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (px[p] * 77 + px[p + 1] * 150 + px[p + 2] * 29) >> 8;
    const mask = new Uint8Array(w * h);
    // threshold above typical video-compression noise
    if (this.prev) for (let i = 0; i < gray.length; i++) mask[i] = Math.abs(gray[i] - this.prev[i]) > 18 ? 1 : 0;
    this.prev = gray; this.mask = mask; this.h = h;
  }

  // Fraction of pixels inside a normalized box that changed since the previous frame.
  fraction(b) {
    if (!this.mask) return 0;
    const { w, h, mask } = this;
    const x0 = Math.max(0, Math.floor(b[0] * w)), x1 = Math.min(w, Math.ceil((b[0] + b[2]) * w));
    const y0 = Math.max(0, Math.floor(b[1] * h)), y1 = Math.min(h, Math.ceil((b[1] + b[3]) * h));
    let n = 0, on = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; on += mask[y * w + x]; }
    return n ? on / n : 0;
  }
}

// Feet suit full-body CCTV views; when the person is cut off at the bottom (close-up), use body centre.
export function anchorPoint(b, mode = 'auto') {
  const cut = b[1] + b[3] > 0.97;
  if (mode === 'center' || (mode === 'auto' && cut)) return [b[0] + b[2] / 2, b[1] + b[3] / 2];
  return [b[0] + b[2] / 2, b[1] + b[3]];
}
const center = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];

export class Tracker {
  constructor() { this.tracks = []; this.nextId = 1; }

  // dets: [{ group, cls, score, box: [x, y, w, h] }] in normalized 0..1 coordinates
  // frameAspect = frame width / height, used to turn normalized boxes back into a pixel aspect ratio.
  update(dets, now, mode = 'auto', frameAspect = 16 / 9) {
    const aspectOf = (b) => (b[2] * frameAspect) / (b[3] || 1e-6);
    const foot = (b) => anchorPoint(b, mode);
    const pairs = [];
    dets.forEach((d, di) => this.tracks.forEach((t, ti) => {
      if (t.group !== d.group) return;
      const [cx, cy] = center(d.box), [tx, ty] = center(t.box);
      const dist = Math.hypot(cx - tx, cy - ty);
      if (dist < Math.max(0.08, Math.max(t.box[2], t.box[3]) * 0.8)) pairs.push([dist, di, ti]);
    }));
    pairs.sort((a, b) => a[0] - b[0]);
    const usedD = new Set(), usedT = new Set();
    for (const t of this.tracks) t.seen = false;
    for (const [, di, ti] of pairs) {
      if (usedD.has(di) || usedT.has(ti)) continue;
      usedD.add(di); usedT.add(ti);
      const t = this.tracks[ti], d = dets[di];
      t.prevFoot = t.foot;
      t.box = d.box; t.foot = foot(d.box); t.score = d.score; t.cls = d.cls;
      t.last = now; t.hits++; t.seen = true;
      t.best = Math.max(t.best, d.score);
      // Smoothed confidence: one lucky frame on a static object should not trigger an alert.
      t.conf = t.conf * 0.6 + d.score * 0.4;
      t.aspect = t.aspect * 0.6 + aspectOf(d.box) * 0.4;
      t.posture = postureOf(t.aspect);
      t.trail.push(t.foot); if (t.trail.length > 20) t.trail.shift();
    }
    dets.forEach((d, di) => {
      if (usedD.has(di)) return;
      const f = foot(d.box);
      const aspect = aspectOf(d.box);
      this.tracks.push({ id: this.nextId++, group: d.group, cls: d.cls, score: d.score, best: d.score, conf: d.score, motion: 0, aspect, posture: postureOf(aspect), box: d.box, foot: f, prevFoot: null, trail: [f], last: now, hits: 1, seen: true, alerted: new Set(), inside: {}, viol: false, missed: false });
    });
    // Crawlers are often detected intermittently (grass, camouflage), so keep tracks alive a bit longer.
    this.tracks = this.tracks.filter((t) => now - t.last < 2500);
    return this.tracks;
  }
}

export function parseYouTubeId(input) {
  const s = (input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.slice(1, 12);
    else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      id = u.searchParams.get('v') || (u.pathname.match(/\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/) || [])[1];
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
