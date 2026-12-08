import { rng, buildCameras, sceneFor, scenePath, ZONES } from './layout';
import { renderToDataUrl } from '../render/scene';

const TICK_MS = 50;
const CLIP_PRE = 40; // frames @10Hz
const CLIP_POST = 40;
let uid = 1;

export const OUTCOMES = ['Genuine intrusion', 'Authorised personnel', 'False alarm', 'Drill / exercise'];

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
export function segIntersect(p1, p2, a, b) {
  const d1 = side(a, b, p1), d2 = side(a, b, p2), d3 = side(p1, p2, a), d4 = side(p1, p2, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const snapEnt = (e) => ({ id: e.id, kind: e.kind, sub: e.sub, x: e.x, y: e.y, phase: e.phase, viol: e.viol, conf: e.conf, col: e.col, flip: e.flip, w: e.w, h: e.h });

export class Engine {
  constructor() {
    this.r = rng((Date.now() & 0xffffff) + 1);
    this.cameras = buildCameras();
    this.camById = new Map(this.cameras.map((c) => [c.id, c]));
    this.pidsCams = this.cameras.filter((c) => c.pids);
    this.scenes = new Map();
    for (const c of this.cameras) this.scene(c.id);
    this.alerts = [];
    this.alertSeq = 0;
    this.suppressedLog = [];
    this.healthLog = [];
    this.pendingClips = [];
    this.listeners = new Set();
    this.alertListeners = new Set();
    this.version = 0;
    this.time = Date.now();
    this.lastEmit = 0;
    this.tickCount = 0;
    this.settings = {
      armed: true,
      sound: true,
      dayMode: 'auto',
      weather: 'clear',
      threshold: 0.6,
      filters: { animal: true, vegetation: true, shadow: true, weather: true },
      autoPopup: true,
      simPopup: false,
      simRandom: false,
      operator: 'Operator 1',
    };
    this.stats = { humans: 0, missed: 0, suppressed: { animal: 0, vegetation: 0, shadow: 0, weather: 0 }, since: Date.now() };
    this.envNow = this.computeEnv();
    this.initHealth();
    this.history = this.genHistory();
    this.timer = null;
  }

  // ---------- pub/sub ----------
  subscribe = (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  getVersion = () => this.version;
  emit() { this.version++; this.listeners.forEach((f) => f()); }
  onAlert(fn) { this.alertListeners.add(fn); return () => this.alertListeners.delete(fn); }

  start() {
    if (this.timer) return;
    this.time = Date.now();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }
  stop() { clearInterval(this.timer); this.timer = null; }

  update(patch) { Object.assign(this.settings, patch); this.envNow = this.computeEnv(); this.emit(); }
  setFilter(k, v) { this.settings.filters = { ...this.settings.filters, [k]: v }; this.emit(); }

  computeEnv() {
    const d = new Date();
    const h = d.getHours() + d.getMinutes() / 60;
    const m = this.settings.dayMode;
    return { night: m === 'night' || (m === 'auto' && (h < 6 || h >= 18.5)), weather: this.settings.weather };
  }

  scene(camId) {
    let s = this.scenes.get(camId);
    if (!s) {
      const cam = this.camById.get(camId);
      const def = sceneFor(cam);
      s = { cam, def, ents: [], frames: [], rules: def.defaultRules.map((r) => ({ ...r, id: `R${uid++}`, enabled: true })) };
      this.scenes.set(camId, s);
    }
    return s;
  }

  // ---------- simulation ----------
  tick() {
    const now = Date.now();
    const dt = Math.min(0.25, (now - this.time) / 1000);
    this.time = now;
    this.tickCount++;
    if (this.tickCount % 20 === 0) this.envNow = this.computeEnv();
    for (const s of this.scenes.values()) {
      if (s.cam.status === 'offline') { s.ents.length = 0; continue; }
      this.spawn(s, dt);
      for (const e of s.ents) this.move(e, dt);
      if (s.ents.some((e) => e.dead)) s.ents = s.ents.filter((e) => !e.dead);
      if (s.cam.pids) this.checkRules(s);
    }
    this.backgroundArtifacts(dt);
    if (this.tickCount % 2 === 0) this.recordFrames();
    if (this.tickCount % 40 === 0) this.updateHealth();
    if (now - this.lastEmit > 500) { this.lastEmit = now; this.emit(); }
  }

  spawn(s, dt) {
    const r = this.r;
    if (s.ents.length >= 6) return;
    const t = s.def.type;
    const roll = (rate) => r() < rate * dt;
    if (roll(1 / 50)) this.spawnPath(s, 'human', r() < 0.4 ? 'guard' : 'walker', 0.04 + r() * 0.03);
    if (roll(1 / 75)) { const sub = t === 'runway' || t === 'fence' ? (r() < 0.7 ? 'dog' : 'cattle') : r() < 0.6 ? 'dog' : 'monkey'; this.spawnPath(s, 'animal', sub, 0.06 + r() * 0.06); }
    if (roll(1 / 45)) this.spawnPath(s, 'bird', 'bird', 0.18 + r() * 0.1);
    if ((t === 'gate' || t === 'runway' || t === 'tech' || t === 'admin') && roll(1 / 70)) this.spawnPath(s, 'vehicle', 'vehicle', 0.09 + r() * 0.05);
    // ~1 natural intrusion every ~30 s across the 300 PIDS cameras
    if (s.cam.pids && this.settings.simRandom && roll(1 / 9000)) this.spawnIntruder(s, false);
  }

  spawnPath(s, kind, sub, speed) {
    const path = scenePath(s.def, sub, this.r);
    if (!path) return null;
    return this.spawnEnt(s, kind, sub, path[0], path[1], speed);
  }

  spawnEnt(s, kind, sub, p0, p1, speed) {
    const r = this.r;
    const e = {
      id: uid++, kind, sub, x: p0[0], y: p0[1], px: p0[0], py: p0[1], p0, p1, t: 0,
      len: Math.max(0.01, Math.hypot(p1[0] - p0[0], p1[1] - p0[1])), speed,
      phase: r() * 6, conf: kind === 'human' ? 0.84 + r() * 0.14 : 0.7 + r() * 0.25,
      col: Math.floor(r() * 4), flip: p1[0] < p0[0], inside: {}, alerted: new Set(), viol: false,
    };
    for (const rule of s.rules) if (rule.type === 'zone') e.inside[rule.id] = pointInPoly(e.x, e.y, rule.points);
    s.ents.push(e);
    return e;
  }

  crossingPath(rule, def) {
    const r = this.r;
    const minY = def.horizon + 0.03;
    if (rule.type === 'line') {
      const [a, b] = rule.points;
      const f = 0.3 + r() * 0.4;
      const m = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      const d = rule.direction === 'reverse' ? -1 : 1;
      const p0 = [clamp(m[0] - n[0] * 0.3 * d + (r() - 0.5) * 0.1, 0.02, 0.98), clamp(m[1] - n[1] * 0.3 * d, minY, 1.0)];
      const p1 = [clamp(m[0] + n[0] * 0.35 * d, 0.02, 0.98), clamp(m[1] + n[1] * 0.35 * d, 0.05, 1.08)];
      return [p0, p1];
    }
    const pts = rule.points;
    const c = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    for (let tries = 0; tries < 12; tries++) {
      const ang = r() * Math.PI * 2;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      for (let k = 0.02; k < 1.2; k += 0.02) {
        const x = c[0] + dx * k, y = c[1] + dy * k;
        if (x < 0.02 || x > 0.98 || y < minY || y > 1.0) break;
        if (!pointInPoly(x, y, pts)) {
          const p0 = [clamp(x + dx * 0.12, 0.02, 0.98), clamp(y + dy * 0.12, minY, 1.0)];
          return [p0, [c[0] + (r() - 0.5) * 0.1, c[1]]];
        }
      }
    }
    return [[-0.05, c[1]], c];
  }

  spawnIntruder(s, drill) {
    const rules = s.rules.filter((r) => r.enabled);
    if (!rules.length) return null;
    const rule = rules[Math.floor(this.r() * rules.length)];
    const [p0, p1] = this.crossingPath(rule, s.def);
    const e = this.spawnEnt(s, 'human', 'intruder', p0, p1, drill ? 0.075 : 0.05 + this.r() * 0.05);
    e.drill = drill;
    return e;
  }

  simulateIntrusion(camId) {
    let cam = camId ? this.camById.get(camId) : null;
    if (!cam || !cam.pids || cam.status === 'offline') {
      const pool = this.pidsCams.filter((c) => c.status !== 'offline' && this.scene(c.id).rules.some((r) => r.enabled));
      cam = pool[Math.floor(this.r() * pool.length)];
    }
    const s = this.scene(cam.id);
    s.ents = s.ents.filter((e) => e.kind !== 'human');
    this.spawnIntruder(s, true);
    return cam.id;
  }

  move(e, dt) {
    if (e.kind === 'artifact') { e.life -= dt; if (e.life <= 0) e.dead = true; return; }
    e.px = e.x; e.py = e.y;
    e.t += (e.speed * dt) / e.len;
    if (e.t >= 1) { e.dead = true; return; }
    e.x = e.p0[0] + (e.p1[0] - e.p0[0]) * e.t;
    e.y = e.p0[1] + (e.p1[1] - e.p0[1]) * e.t;
    e.phase += dt * (e.kind === 'bird' ? 10 : 7) * Math.min(2, e.speed / 0.05);
  }

  checkRules(s) {
    for (const e of s.ents) {
      if (e.kind === 'artifact' || e.kind === 'vehicle' || e.kind === 'bird') continue;
      for (const rule of s.rules) {
        if (!rule.enabled || (rule.schedule === 'night' && !this.envNow.night)) continue;
        let trig = false;
        if (rule.type === 'line') {
          const [a, b] = rule.points;
          if (segIntersect([e.px, e.py], [e.x, e.y], a, b)) {
            const s0 = side(a, b, [e.px, e.py]);
            trig = rule.direction === 'both' || (rule.direction === 'forward' && s0 < 0) || (rule.direction === 'reverse' && s0 > 0);
          }
        } else {
          const ins = pointInPoly(e.x, e.y, rule.points);
          if (ins && !e.inside[rule.id]) trig = true;
          e.inside[rule.id] = ins;
        }
        if (trig && !e.alerted.has(rule.id)) { e.alerted.add(rule.id); this.onTrigger(s, e, rule); }
      }
    }
  }

  onTrigger(s, e, rule) {
    const env = this.envNow;
    if (e.kind === 'human') {
      this.stats.humans++;
      const conf = clamp(e.conf - (env.night ? 0.03 : 0) - (env.weather === 'fog' ? 0.08 : env.weather === 'rain' ? 0.04 : 0), 0, 0.99);
      e.conf = conf;
      if (conf < this.settings.threshold) { this.stats.missed++; return; }
      if (!this.settings.armed) return;
      e.viol = true;
      this.raiseAlert(s, e, rule, { cls: 'Human', conf, drill: e.drill });
    } else if (this.settings.filters.animal) {
      this.stats.suppressed.animal++;
      this.logSuppressed(s.cam, 'animal', `${e.sub} crossed "${rule.name}"`);
    } else if (this.settings.armed) {
      e.viol = true;
      this.raiseAlert(s, e, rule, { cls: `Animal (${e.sub})`, conf: e.conf, falseAlarm: true });
    }
  }

  backgroundArtifacts(dt) {
    const env = this.envNow;
    const n = this.pidsCams.length;
    const rates = {
      vegetation: env.weather === 'rain' ? 1 / 600 : 1 / 1500,
      shadow: env.night ? 1 / 4000 : 1 / 2500,
      weather: env.weather === 'clear' ? 0 : 1 / 900,
    };
    for (const [type, rate] of Object.entries(rates)) {
      if (this.r() < rate * n * dt) this.artifact(type);
    }
  }

  artifact(type) {
    const cam = this.pidsCams[Math.floor(this.r() * this.pidsCams.length)];
    if (cam.status === 'offline') return;
    const s = this.scene(cam.id);
    const r = this.r;
    let x, y, w, h;
    if (type === 'vegetation' && s.def.bushes.length) {
      const b = s.def.bushes[Math.floor(r() * s.def.bushes.length)];
      x = b.x; y = b.y - 0.03; w = 0.1 * b.s; h = 0.09 * b.s;
    } else {
      x = 0.15 + r() * 0.7; y = s.def.horizon + 0.15 + r() * (0.75 - s.def.horizon); w = 0.12 + r() * 0.1; h = 0.08 + r() * 0.06;
    }
    const e = { id: uid++, kind: 'artifact', sub: type, x, y, w, h, life: 2, conf: 0.35 + r() * 0.25, viol: false, phase: 0, col: 0 };
    s.ents.push(e);
    const label = { vegetation: 'vegetation movement', shadow: s.def && this.envNow.night ? 'headlight / lighting change' : 'cloud shadow / lighting change', weather: `${this.envNow.weather} motion` }[type];
    if (this.settings.filters[type]) {
      this.stats.suppressed[type]++;
      this.logSuppressed(cam, type, label);
    } else if (this.settings.armed) {
      e.viol = true;
      const rule = s.rules[0] || { id: '-', name: 'Motion', type: 'zone' };
      this.raiseAlert(s, e, rule, { cls: `Motion (${label})`, conf: e.conf, falseAlarm: true });
    }
  }

  logSuppressed(cam, type, detail) {
    this.suppressedLog.unshift({ id: uid++, time: this.time, camId: cam.id, camName: cam.name, type, detail });
    if (this.suppressedLog.length > 60) this.suppressedLog.pop();
  }

  raiseAlert(s, e, rule, { cls, conf, falseAlarm = false, drill = false }) {
    const cam = s.cam;
    const a = {
      id: `ALT-${String(++this.alertSeq).padStart(5, '0')}`,
      camId: cam.id, camName: cam.name, zone: cam.zone, nvr: cam.nvr,
      ruleId: rule.id, ruleName: rule.name, ruleType: rule.type,
      cls, conf, time: this.time, status: 'new', outcome: null, notes: [],
      env: { ...this.envNow }, source: drill ? 'drill' : 'ai', falseAlarm,
      snapshot: null, clip: null,
    };
    try {
      a.snapshot = renderToDataUrl(cam, s.def, s.ents.map(snapEnt), s.rules, a.env, this.time);
    } catch { /* snapshot is best-effort */ }
    this.alerts.unshift(a);
    if (this.alerts.length > 400) this.alerts.pop();
    this.pendingClips.push({ a, s, frames: s.frames.slice(), trigger: s.frames.length, remaining: CLIP_POST, rules: s.rules.map((r) => ({ ...r })) });
    this.alertListeners.forEach((f) => f(a));
    this.emit();
  }

  recordFrames() {
    for (const s of this.scenes.values()) {
      if (!s.cam.pids) continue;
      s.frames.push({ t: this.time, ents: s.ents.length ? s.ents.map(snapEnt) : [] });
      if (s.frames.length > CLIP_PRE) s.frames.shift();
    }
    if (!this.pendingClips.length) return;
    let done = false;
    for (const p of this.pendingClips) {
      p.frames.push(p.s.frames[p.s.frames.length - 1]);
      if (--p.remaining <= 0) { p.a.clip = { frames: p.frames, trigger: p.trigger, rules: p.rules }; done = true; }
    }
    if (done) { this.pendingClips = this.pendingClips.filter((p) => p.remaining > 0); this.emit(); }
  }

  // ---------- alerts from real video analytics ----------
  raiseVideoAlert({ camId, ruleId, ruleName, ruleType, cls, conf, falseAlarm = false, snapshot }) {
    const cam = this.camById.get(camId);
    if (cls.startsWith('Human')) this.stats.humans++;
    const a = {
      id: `ALT-${String(++this.alertSeq).padStart(5, '0')}`,
      camId: cam.id, camName: cam.name, zone: cam.zone, nvr: cam.nvr,
      ruleId, ruleName, ruleType, cls, conf, time: Date.now(), status: 'new', outcome: null, notes: [],
      env: { ...this.envNow }, source: 'video', falseAlarm, snapshot, clip: null,
    };
    this.alerts.unshift(a);
    if (this.alerts.length > 400) this.alerts.pop();
    this.alertListeners.forEach((f) => f(a));
    this.emit();
    return a;
  }
  attachClip(id, clip) {
    const a = this.getAlert(id);
    if (a) { a.clip = clip; this.emit(); }
  }

  // ---------- alert workflow ----------
  getAlert(id) { return this.alerts.find((a) => a.id === id); }
  acknowledge(id) {
    const a = this.getAlert(id);
    if (a && a.status === 'new') { a.status = 'ack'; a.ackTime = Date.now(); a.ackBy = this.settings.operator; this.emit(); }
  }
  acknowledgeAll() {
    const now = Date.now();
    for (const a of this.alerts) if (a.status === 'new') { a.status = 'ack'; a.ackTime = now; a.ackBy = this.settings.operator; }
    this.emit();
  }
  resolve(id, outcome, note) {
    const a = this.getAlert(id);
    if (!a) return;
    if (a.status === 'new') { a.ackTime = Date.now(); a.ackBy = this.settings.operator; }
    a.status = 'resolved'; a.outcome = outcome; a.resolvedTime = Date.now();
    if (note) a.notes.push({ time: Date.now(), by: this.settings.operator, text: note });
    this.emit();
  }
  addNote(id, text) {
    const a = this.getAlert(id);
    if (a && text.trim()) { a.notes.push({ time: Date.now(), by: this.settings.operator, text: text.trim() }); this.emit(); }
  }

  // ---------- rules ----------
  setRules(camId, rules) {
    const s = this.scene(camId);
    s.rules = rules.map((r) => ({ ...r, points: r.points.map((p) => [...p]) }));
    for (const e of s.ents) { e.inside = {}; e.alerted = new Set(); for (const rule of s.rules) if (rule.type === 'zone') e.inside[rule.id] = pointInPoly(e.x, e.y, rule.points); }
    this.emit();
  }
  resetRules(camId) {
    const s = this.scene(camId);
    this.setRules(camId, s.def.defaultRules.map((r) => ({ ...r, id: `R${uid++}`, enabled: true })));
  }
  newRuleId() { return `R${uid++}`; }

  // ---------- health ----------
  initHealth() {
    const r = this.r;
    const pick = (n, st) => {
      for (let i = 0; i < n; i++) {
        const c = this.cameras[Math.floor(r() * this.cameras.length)];
        c.status = st;
        if (st === 'degraded') c.fps = 8 + Math.floor(r() * 6);
      }
    };
    pick(2, 'offline');
    pick(5, 'degraded');
    const installed = new Date();
    installed.setDate(installed.getDate() - 3);
    const plusYears = (y) => { const d = new Date(installed); d.setFullYear(d.getFullYear() + y); return d; };
    this.installedOn = installed;
    this.nvrs = Array.from({ length: 18 }, (_, i) => {
      const id = `NVR-${String(i + 1).padStart(2, '0')}`;
      return { id, make: 'Tyco', capacityTB: 36, usedTB: 28 + r() * 6, retentionDays: 28 + Math.floor(r() * 6), status: 'recording', writeMbps: 60 + r() * 20, cams: this.cameras.filter((c) => c.nvr === id).length };
    });
    this.servers = {
      ai: {
        name: 'AI Analytics Processing Server', role: 'PIDS inference engine', status: 'online', os: 'Ubuntu Server 22.04 LTS',
        spec: ['Intel Xeon Gold 6448Y (32C/64T)', '96 GB DDR5 ECC', 'NVIDIA RTX 6000 Ada (48 GB)', '2× 1.92 TB NVMe RAID-1 + 1× 4 TB SATA', 'Dual 10GbE SFP+'],
        m: { cpu: 42, gpu: 71, gpuMem: 31.5, gpuMemTotal: 48, ram: 54, ramTotal: 96, cpuTemp: 58, gpuTemp: 66, inferMs: 18, streams: 0, disk: 37 },
      },
      vms: {
        name: 'Central Video Management & Monitoring Server', role: 'Alerts, map, evidence, reports, VMS integration', status: 'online', os: 'Ubuntu Server 22.04 LTS',
        spec: ['Intel Xeon w5-3423 (12C/24T)', '96 GB DDR5 ECC', '2× 960 GB NVMe RAID-1 + 1× 4 TB SATA', 'Dual 10GbE SFP+'],
        m: { cpu: 23, ram: 31, ramTotal: 96, cpuTemp: 49, disk: 22, clients: 2 },
      },
      ws: [1, 2].map((n) => ({
        name: `PIDS Operator Workstation ${n}`, status: 'online', os: 'Ubuntu Desktop 22.04 LTS',
        spec: ['Intel Core i7 (latest gen)', '32 GB DDR5', '512 GB NVMe SSD', 'PIDS client software'],
        m: { cpu: 18 + n * 4, ram: 11 + n, ramTotal: 32 },
      })),
      displays: [1, 2].map((n) => ({ name: `55" 4K Commercial Display ${n}`, status: 'online', duty: '24×7', input: n === 1 ? 'HDMI-1 (WS-1)' : 'DP-1 (WS-2)', hours: 70 + n * 3 })),
    };
    const uplinks = ['AI Analytics Server', 'Central VMS Server', 'Existing CCTV / NVR core', 'Spare'];
    this.switchPorts = [
      ...Array.from({ length: 24 }, (_, i) => ({ id: `Gi1/0/${i + 1}`, speed: '1G', up: i < 14, mbps: i < 14 ? 50 + r() * 300 : 0, to: i < 2 ? `Workstation ${i + 1}` : i < 4 ? `Display ${i - 1}` : i < 14 ? `Mgmt / IPMI ${i - 3}` : '—' })),
      ...uplinks.map((to, i) => ({ id: `Te1/1/${i + 1}`, speed: '10G', up: i < 3, mbps: i < 3 ? 1800 + r() * 1500 : 0, to })),
    ];
    this.licences = [
      { name: 'PIDS AI analytics licence', scope: '300 cameras', used: () => this.pidsCams.length, total: 300, validTill: plusYears(5) },
      { name: 'Central VMS base licence', scope: '300 cameras + 2 users', used: () => 2, total: 2, validTill: plusYears(5) },
      { name: 'OS licences (servers & workstations)', scope: '4 nodes', used: () => 4, total: 4, validTill: plusYears(5) },
      { name: 'Antivirus / endpoint protection', scope: '4 nodes', used: () => 4, total: 4, validTill: plusYears(5) },
      { name: 'Security patch subscription', scope: 'All nodes', used: () => 4, total: 4, validTill: plusYears(5) },
    ];
    this.warranty = { start: installed, warrantyEnd: plusYears(1), cmcEnd: plusYears(5), lifeEnd: plusYears(7) };
    this.healthLog.push({ id: uid++, time: Date.now(), sev: 'info', msg: 'PIDS services started — AI engine connected to existing VMS (Vector Unified Client)' });
    for (const c of this.cameras.filter((x) => x.status !== 'online')) {
      this.healthLog.push({ id: uid++, time: Date.now() - Math.floor(r() * 3600e3), sev: c.status === 'offline' ? 'critical' : 'warning', msg: `${c.id} ${c.name}: ${c.status === 'offline' ? 'video loss' : `low frame rate (${c.fps} fps)`}` });
    }
    this.healthLog.sort((a, b) => b.time - a.time);
  }

  updateHealth() {
    const r = this.r;
    const j = (v, d, lo, hi) => clamp(v + (r() - 0.5) * d, lo, hi);
    const online = this.pidsCams.filter((c) => c.status !== 'offline').length;
    const ai = this.servers.ai.m;
    Object.assign(ai, {
      cpu: j(ai.cpu, 6, 30, 70), gpu: clamp(online / 300 * 72 + (r() - 0.5) * 8, 20, 95), gpuMem: j(ai.gpuMem, 0.6, 28, 36),
      ram: j(ai.ram, 2, 48, 64), cpuTemp: j(ai.cpuTemp, 2, 52, 68), gpuTemp: j(ai.gpuTemp, 2, 60, 76), inferMs: j(ai.inferMs, 2, 14, 26), streams: online,
    });
    const v = this.servers.vms.m;
    Object.assign(v, { cpu: j(v.cpu, 5, 12, 40), ram: j(v.ram, 1.5, 26, 40), cpuTemp: j(v.cpuTemp, 2, 42, 58) });
    for (const w of this.servers.ws) Object.assign(w.m, { cpu: j(w.m.cpu, 6, 8, 45), ram: j(w.m.ram, 1, 9, 18) });
    for (const n of this.nvrs) { n.writeMbps = j(n.writeMbps, 6, 50, 90); n.usedTB = clamp(n.usedTB + 0.0005, 0, 35.5); }
    for (const p of this.switchPorts) if (p.up) p.mbps = j(p.mbps, p.speed === '10G' ? 300 : 60, 10, p.speed === '10G' ? 6000 : 900);

    // occasional camera faults / recoveries
    if (r() < 0.025) {
      const c = this.cameras[Math.floor(r() * this.cameras.length)];
      if (c.status === 'online') {
        c.status = r() < 0.4 ? 'offline' : 'degraded';
        if (c.status === 'degraded') c.fps = 8 + Math.floor(r() * 6);
        this.healthLog.unshift({ id: uid++, time: Date.now(), sev: c.status === 'offline' ? 'critical' : 'warning', msg: `${c.id} ${c.name}: ${c.status === 'offline' ? 'video loss' : `low frame rate (${c.fps} fps)`}` });
      }
    }
    if (r() < 0.04) {
      const bad = this.cameras.filter((c) => c.status !== 'online');
      if (bad.length > 3) {
        const c = bad[Math.floor(r() * bad.length)];
        c.status = 'online'; c.fps = 25;
        this.healthLog.unshift({ id: uid++, time: Date.now(), sev: 'ok', msg: `${c.id} ${c.name}: video restored` });
      }
    }
    if (this.healthLog.length > 80) this.healthLog.length = 80;
  }

  // ---------- reports ----------
  genHistory() {
    const r = rng(2026);
    const out = [];
    const day = 86400000;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const hourW = Array.from({ length: 24 }, (_, h) => (h < 5 || h >= 21 ? 3 : h < 7 || h >= 18 ? 2 : 1));
    const wSum = hourW.reduce((a, b) => a + b, 0);
    const pickHour = () => { let x = r() * wSum; for (let h = 0; h < 24; h++) { x -= hourW[h]; if (x <= 0) return h; } return 23; };
    this.suppressedDaily = [];
    for (let d = 30; d >= 1; d--) {
      const base = start.getTime() - d * day;
      const n = 3 + Math.floor(r() * 8);
      for (let i = 0; i < n; i++) {
        const cam = this.pidsCams[Math.floor(r() * this.pidsCams.length)];
        const x = r();
        const outcome = x < 0.18 ? 'Genuine intrusion' : x < 0.62 ? 'Authorised personnel' : x < 0.86 ? 'False alarm' : 'Drill / exercise';
        out.push({ time: base + pickHour() * 3600e3 + Math.floor(r() * 3600e3), camId: cam.id, zone: cam.zone, outcome, responseSec: 12 + Math.floor(r() * 90) });
      }
      this.suppressedDaily.push({ day: base, animal: 120 + Math.floor(r() * 220), vegetation: 250 + Math.floor(r() * 500), shadow: 60 + Math.floor(r() * 160), weather: r() < 0.3 ? 100 + Math.floor(r() * 400) : Math.floor(r() * 30) });
    }
    return out;
  }

  reportRecords() {
    const live = this.alerts.map((a) => ({
      time: a.time, camId: a.camId, zone: a.zone,
      outcome: a.outcome || (a.falseAlarm ? 'False alarm' : a.source === 'drill' ? 'Drill / exercise' : 'Under review'),
      responseSec: a.ackTime ? Math.round((a.ackTime - a.time) / 1000) : null,
    }));
    return [...this.history, ...live];
  }
}

export const engine = new Engine();
export { ZONES };
