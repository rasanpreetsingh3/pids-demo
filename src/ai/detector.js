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

export const CLASS_GROUP = {
  person: 'human',
  dog: 'animal', cat: 'animal', cow: 'animal', horse: 'animal', sheep: 'animal', bird: 'animal', elephant: 'animal', bear: 'animal', zebra: 'animal', giraffe: 'animal',
  car: 'vehicle', truck: 'vehicle', bus: 'vehicle', motorcycle: 'vehicle', bicycle: 'vehicle',
};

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
  update(dets, now, mode = 'auto') {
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
      t.trail.push(t.foot); if (t.trail.length > 20) t.trail.shift();
    }
    dets.forEach((d, di) => {
      if (usedD.has(di)) return;
      const f = foot(d.box);
      this.tracks.push({ id: this.nextId++, group: d.group, cls: d.cls, score: d.score, box: d.box, foot: f, prevFoot: null, trail: [f], last: now, hits: 1, seen: true, alerted: new Set(), inside: {}, viol: false });
    });
    this.tracks = this.tracks.filter((t) => now - t.last < 1500);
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
