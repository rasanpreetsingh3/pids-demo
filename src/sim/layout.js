// Station layout, camera inventory and per-camera scene definitions (all simulated).

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MAP_W = 1000;
export const MAP_H = 700;

export const PERIMETER = [
  [60, 120], [300, 60], [620, 50], [900, 110], [960, 300],
  [940, 520], [760, 640], [420, 660], [140, 600], [50, 380],
];

export const ZONES = [
  { id: 'Z1', name: 'North Sector', short: 'North', color: '#38bdf8' },
  { id: 'Z2', name: 'North-East Sector', short: 'NE', color: '#a78bfa' },
  { id: 'Z3', name: 'East Sector', short: 'East', color: '#f472b6' },
  { id: 'Z4', name: 'South Sector / Main Gate', short: 'South', color: '#fb923c' },
  { id: 'Z5', name: 'South-West Sector', short: 'SW', color: '#facc15' },
  { id: 'Z6', name: 'West Sector', short: 'West', color: '#4ade80' },
  { id: 'Z7', name: 'Runway & Taxiway', short: 'Runway', color: '#64748b' },
  { id: 'Z8', name: 'Ammunition Storage Point', short: 'ASP', color: '#f87171' },
  { id: 'Z9', name: 'Technical Area', short: 'Tech', color: '#2dd4bf' },
  { id: 'Z10', name: 'Admin & Domestic (Non-PIDS)', short: 'Admin', color: '#94a3b8' },
];
export const zoneById = Object.fromEntries(ZONES.map((z) => [z.id, z]));

const SEG_ZONE = ['Z1', 'Z1', 'Z2', 'Z2', 'Z3', 'Z3', 'Z4', 'Z5', 'Z6', 'Z6'];

export const FACILITIES = [
  { type: 'runway', x: 170, y: 290, w: 660, h: 44, label: 'RUNWAY 07/25' },
  { type: 'taxi', x: 250, y: 372, w: 500, h: 12 },
  { type: 'taxi', x: 300, y: 334, w: 12, h: 40 },
  { type: 'taxi', x: 690, y: 334, w: 12, h: 40 },
  { type: 'apron', x: 330, y: 392, w: 260, h: 44, label: 'Apron' },
  { type: 'bldg', x: 340, y: 448, w: 60, h: 40, label: 'Hangar 1' },
  { type: 'bldg', x: 420, y: 448, w: 60, h: 40, label: 'Hangar 2' },
  { type: 'bldg', x: 500, y: 448, w: 60, h: 40, label: 'Hangar 3' },
  { type: 'asp', x: 760, y: 150, w: 120, h: 90, label: 'ASP' },
  { type: 'fuel', x: 190, y: 160, w: 70, h: 50, label: 'Fuel Farm' },
  { type: 'admin', x: 680, y: 450, w: 140, h: 80, label: 'Admin Area' },
  { type: 'domestic', x: 180, y: 450, w: 120, h: 100, label: 'Domestic Area' },
];
export const LANDMARKS = [
  { type: 'tower', x: 620, y: 420, label: 'ATC' },
  { type: 'gate', x: 470, y: 657, label: 'Main Gate' },
];

function deg(dx, dy) {
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export function buildCameras() {
  const r = rng(42);
  const list = [];
  const push = (c) => list.push({ ...c, seed: Math.floor(r() * 1e9) });

  // 250 perimeter cameras evenly along the fence, slightly inside, looking along/outward
  const segs = PERIMETER.map((p, i) => [p, PERIMETER[(i + 1) % PERIMETER.length]]);
  const lens = segs.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  const total = lens.reduce((s, l) => s + l, 0);
  const N = 250;
  const zoneCount = {};
  for (let k = 0; k < N; k++) {
    let d = ((k + 0.5) * total) / N;
    let si = 0;
    while (d > lens[si]) { d -= lens[si]; si++; }
    const [a, b] = segs[si];
    const t = d / lens[si];
    const dx = (b[0] - a[0]) / lens[si];
    const dy = (b[1] - a[1]) / lens[si];
    const nx = -dy, ny = dx; // inward normal
    const x = a[0] + (b[0] - a[0]) * t + nx * 8;
    const y = a[1] + (b[1] - a[1]) * t + ny * 8;
    const along = k % 2 === 0 ? 1 : -1;
    const zone = SEG_ZONE[si];
    const isGate = si === 6 && x > 430 && x < 520;
    const key = isGate ? 'gate' : zone;
    zoneCount[key] = (zoneCount[key] || 0) + 1;
    push({
      zone, x, y,
      dir: deg(dx * along - nx * 0.35, dy * along - ny * 0.35),
      sceneType: isGate ? 'gate' : 'fence',
      label: isGate ? `Main Gate ${String(zoneCount[key]).padStart(2, '0')}` : `${zoneBy(zone).short} Fence ${String(zoneCount[key]).padStart(3, '0')}`,
      pids: true,
    });
  }
  // 20 runway cameras
  for (let i = 0; i < 20; i++) {
    const north = i % 2 === 0;
    const x = 200 + Math.floor(i / 2) * 66;
    push({ zone: 'Z7', x, y: north ? 280 : 346, dir: north ? 90 : -90, sceneType: 'runway', label: `Runway ${north ? 'N' : 'S'}-${String(Math.floor(i / 2) + 1).padStart(2, '0')}`, pids: true });
  }
  // 16 ASP cameras around the storage compound, looking inward
  const asp = FACILITIES.find((f) => f.type === 'asp');
  for (let i = 0; i < 16; i++) {
    const p = i / 16;
    const per = 2 * (asp.w + asp.h);
    let d = p * per, x, y;
    if (d < asp.w) { x = asp.x + d; y = asp.y - 10; }
    else if ((d -= asp.w) < asp.h) { x = asp.x + asp.w + 10; y = asp.y + d; }
    else if ((d -= asp.h) < asp.w) { x = asp.x + asp.w - d; y = asp.y + asp.h + 10; }
    else { d -= asp.w; x = asp.x - 10; y = asp.y + asp.h - d; }
    push({ zone: 'Z8', x, y, dir: deg(asp.x + asp.w / 2 - x, asp.y + asp.h / 2 - y), sceneType: 'asp', label: `ASP ${String(i + 1).padStart(2, '0')}`, pids: true });
  }
  // 14 technical-area cameras (apron, hangars, fuel farm)
  const tech = [
    [330, 388, 60], [400, 388, 90], [470, 388, 90], [540, 388, 90], [596, 400, 150],
    [330, 500, -60], [420, 500, -90], [510, 500, -90], [570, 500, -120],
    [180, 150, 45], [270, 150, 135], [180, 220, -45], [270, 220, -135], [610, 440, 200],
  ];
  tech.forEach(([x, y, dir], i) => push({ zone: 'Z9', x, y, dir, sceneType: 'tech', label: `${i >= 9 && i < 13 ? 'Fuel Farm' : 'Tech Area'} ${String(i + 1).padStart(2, '0')}`, pids: true }));
  // 29 non-PIDS cameras in admin/domestic areas (part of the existing 329)
  for (let i = 0; i < 29; i++) {
    const admin = i < 15;
    const f = FACILITIES.find((ff) => ff.type === (admin ? 'admin' : 'domestic'));
    push({ zone: 'Z10', x: f.x + 8 + r() * (f.w - 16), y: f.y + 8 + r() * (f.h - 16), dir: r() * 360, sceneType: 'admin', label: `${admin ? 'Admin' : 'Domestic'} ${String(admin ? i + 1 : i - 14).padStart(2, '0')}`, pids: false });
  }

  return list.map((c, i) => {
    const nvr = 1 + Math.floor((i * 18) / list.length);
    const tyco = r() < 0.86;
    return {
      ...c,
      id: `CAM-${String(i + 1).padStart(3, '0')}`,
      name: c.label,
      nvr: `NVR-${String(nvr).padStart(2, '0')}`,
      make: tyco ? 'Tyco' : 'Other (ONVIF)',
      model: tyco ? (r() < 0.8 ? 'IP Bullet 4MP IR' : 'IP Dome 4MP IR') : 'ONVIF Bullet 2MP IR',
      ip: `10.20.${nvr}.${10 + (i % 200)}`,
      fov: c.sceneType === 'fence' ? 48 : 70,
      range: c.sceneType === 'fence' ? 46 : 36,
      status: 'online',
      fps: 25,
      bitrate: 4 + r() * 2,
    };
  });
}

function zoneBy(id) {
  return zoneById[id];
}

// ---------- Scene definitions (normalized 0..1 camera image coordinates) ----------

const line = (name, points, direction = 'forward') => ({ type: 'line', name, points, direction });
const zone = (name, points) => ({ type: 'zone', name, points });

export function sceneFor(cam) {
  const r = rng(cam.seed % 100000 + 17);
  const horizon = 0.26 + r() * 0.08;
  const trees = Array.from({ length: 6 + Math.floor(r() * 7) }, () => ({ x: r(), s: 0.5 + r() * 0.9 }));
  const bushes = Array.from({ length: 3 + Math.floor(r() * 4) }, () => ({ x: 0.05 + r() * 0.9, y: horizon + 0.1 + r() * (0.85 - horizon), s: 0.6 + r() * 0.8 }));
  const base = { type: cam.sceneType, horizon, trees, bushes, hills: r() < 0.65, variant: r() };
  switch (cam.sceneType) {
    case 'fence': {
      const y1 = 0.5 + r() * 0.12, y2 = 0.5 + r() * 0.12;
      return { ...base, fence: [[0, y1], [1, y2]], defaultRules: [line('Perimeter Fence Tripwire', [[0.02, y1 + 0.03], [0.98, y2 + 0.03]], 'forward')] };
    }
    case 'gate':
      return {
        ...base, gateY: 0.52,
        defaultRules: [
          line('Fence Left of Gate', [[0.02, 0.55], [0.38, 0.55]], 'forward'),
          line('Fence Right of Gate', [[0.62, 0.55], [0.98, 0.55]], 'forward'),
        ],
      };
    case 'runway': {
      const strip = [[0, 0.5], [1, 0.47], [1, 0.78], [0, 0.82]];
      return { ...base, strip, defaultRules: [zone('Runway Strip — No Entry', strip)] };
    }
    case 'asp':
      return {
        ...base,
        bunkers: [0.22, 0.5, 0.78].map((x) => ({ x: x + (r() - 0.5) * 0.04, w: 0.16 + r() * 0.04 })),
        defaultRules: [zone('ASP Restricted Zone', [[0.08, 0.44], [0.92, 0.42], [0.96, 0.86], [0.04, 0.88]])],
      };
    case 'tech':
      return { ...base, defaultRules: [zone('Aircraft Apron — Restricted', [[0.04, 0.6], [0.96, 0.6], [1, 0.97], [0, 0.97]])] };
    default:
      return { ...base, defaultRules: [] };
  }
}

export function scaleAt(def, y) {
  return Math.max(0.2, Math.min(1.3, 0.3 + (0.95 * (y - def.horizon)) / (1 - def.horizon)));
}

export function scenePath(def, sub, r) {
  const h = def.horizon;
  const far = h + 0.03;
  const lr = (y1, y2) => (r() < 0.5 ? [[-0.05, y1], [1.05, y2]] : [[1.05, y2], [-0.05, y1]]);
  switch (sub) {
    case 'walker':
    case 'guard': {
      switch (def.type) {
        case 'fence': {
          if (sub === 'guard') { const y = 0.86 + r() * 0.1; return lr(y, y); }
          const fy = Math.min(def.fence[0][1], def.fence[1][1]);
          const y = far + r() * Math.max(0.02, fy - far - 0.07);
          return lr(y, y + (r() - 0.5) * 0.02);
        }
        case 'gate': {
          const x = 0.5 + (r() - 0.5) * 0.05;
          return r() < 0.5 ? [[x, 1.05], [0.5, far + 0.02]] : [[0.5, far + 0.02], [x, 1.05]];
        }
        case 'runway': { const y = r() < 0.5 ? far + r() * 0.08 : 0.88 + r() * 0.08; return lr(y, y); }
        case 'asp': { const y = r() < 0.5 ? far + r() * 0.05 : 0.93 + r() * 0.04; return lr(y, y); }
        case 'tech': { const y = 0.49 + r() * 0.06; return lr(y, y); }
        default: { const y = h + 0.12 + r() * (0.82 - h); return lr(y, y + (r() - 0.5) * 0.1); }
      }
    }
    case 'vehicle': {
      if (def.type === 'gate') return r() < 0.5 ? [[0.5, 1.1], [0.5, far]] : [[0.5, far], [0.5, 1.1]];
      if (def.type === 'runway') return lr(0.63, 0.62);
      if (def.type === 'tech') return lr(0.8, 0.8);
      if (def.type === 'admin') return lr(0.72, 0.72);
      return null;
    }
    case 'dog':
    case 'cattle':
    case 'monkey': {
      const y1 = far + 0.04 + r() * (0.95 - far), y2 = far + 0.04 + r() * (0.95 - far);
      return lr(y1, y2);
    }
    case 'bird': { const y = 0.05 + r() * (h - 0.1); return lr(y, y + (r() - 0.5) * 0.08); }
    default:
      return null;
  }
}
