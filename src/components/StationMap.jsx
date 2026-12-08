import { useEffect, useMemo, useRef, useState } from 'react';
import { useEngine } from '../hooks';
import { MAP_W, MAP_H, PERIMETER, FACILITIES, LANDMARKS, ZONES, zoneById } from '../sim/layout';
import Icon from './Icon';

const FILL = {
  runway: '#334155', taxi: '#334155', apron: '#475569', bldg: '#64748b', asp: '#991b1b', fuel: '#92400e', admin: '#475569', domestic: '#475569',
};
const STROKE = { asp: '#f87171', fuel: '#facc15' };

function wedge(c) {
  const a0 = ((c.dir - c.fov / 2) * Math.PI) / 180;
  const a1 = ((c.dir + c.fov / 2) * Math.PI) / 180;
  const r = c.range;
  return `M${c.x},${c.y} L${c.x + r * Math.cos(a0)},${c.y + r * Math.sin(a0)} A${r},${r} 0 0 1 ${c.x + r * Math.cos(a1)},${c.y + r * Math.sin(a1)} Z`;
}

export default function StationMap({ selectedCamId, onSelectCam, zoneFilter = 'all', showCoverage = true, showNonPids = true, compact = false }) {
  const eng = useEngine();
  const [vb, setVb] = useState({ x: 0, y: 0, w: MAP_W, h: MAP_H });
  const svgRef = useRef(null);
  const drag = useRef(null);
  const vbRef = useRef(vb);
  vbRef.current = vb;

  const alertState = useMemo(() => {
    const m = new Map();
    for (const a of eng.alerts) {
      if (a.status === 'new') m.set(a.camId, 'new');
      else if (a.status === 'ack' && !m.has(a.camId)) m.set(a.camId, 'ack');
    }
    return m;
  }, [eng.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const toMap = (clientX, clientY) => {
    const rect = svgRef.current.getBoundingClientRect();
    const v = vbRef.current;
    const scale = Math.max(v.w / rect.width, v.h / rect.height);
    const ox = (rect.width - v.w / scale) / 2, oy = (rect.height - v.h / scale) / 2;
    return [v.x + (clientX - rect.left - ox) * scale, v.y + (clientY - rect.top - oy) * scale, scale];
  };

  const zoomAt = (mx, my, f) => {
    setVb((v) => {
      const w = Math.max(120, Math.min(MAP_W * 1.2, v.w * f));
      const k = w / v.w;
      return { x: mx - (mx - v.x) * k, y: my - (my - v.y) * k, w, h: v.h * k };
    });
  };

  useEffect(() => {
    const el = svgRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const [mx, my] = toMap(e.clientX, e.clientY);
      zoomAt(mx, my, e.deltaY > 0 ? 1.15 : 1 / 1.15);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e) => {
    drag.current = { x: e.clientX, y: e.clientY, vb: vbRef.current, moved: false };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) { d.moved = true; svgRef.current.setPointerCapture?.(e.pointerId); }
    const [, , scale] = toMap(e.clientX, e.clientY);
    setVb({ ...d.vb, x: d.vb.x - dx * scale, y: d.vb.y - dy * scale });
  };
  const onPointerUp = () => {
    setTimeout(() => { drag.current = null; }, 0);
  };
  const clickCam = (id) => {
    if (drag.current?.moved) return;
    onSelectCam?.(id);
  };

  const zoomed = vb.w < 420;
  const cams = eng.cameras.filter((c) => (zoneFilter === 'all' || c.zone === zoneFilter) && (showNonPids || c.pids));
  const r = compact ? 4 : zoomed ? 3.2 : 3.6;

  return (
    <div className={`map-wrap ${compact ? 'compact' : ''}`}>
      <svg
        ref={svgRef}
        className="station-map"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        role="img"
        aria-label="Offline station map with camera locations"
      >
        <defs>
          <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M50 0H0V50" fill="none" stroke="var(--map-grid)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x={-500} y={-500} width={MAP_W + 1000} height={MAP_H + 1000} fill="var(--map-bg)" />
        <rect x={-500} y={-500} width={MAP_W + 1000} height={MAP_H + 1000} fill="url(#grid)" />
        <polygon points={PERIMETER.map((p) => p.join(',')).join(' ')} fill="var(--map-land)" stroke="none" />
        {PERIMETER.map((p, i) => {
          const q = PERIMETER[(i + 1) % PERIMETER.length];
          const z = ['Z1', 'Z1', 'Z2', 'Z2', 'Z3', 'Z3', 'Z4', 'Z5', 'Z6', 'Z6'][i];
          const dim = zoneFilter !== 'all' && zoneFilter !== z;
          return <line key={i} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={zoneById[z].color} strokeWidth={4} opacity={dim ? 0.25 : 0.9} strokeDasharray="10 3" />;
        })}
        {FACILITIES.map((f, i) => (
          <g key={i}>
            <rect x={f.x} y={f.y} width={f.w} height={f.h} rx={f.type === 'bldg' ? 3 : 2} fill={FILL[f.type]} stroke={STROKE[f.type] || '#3b4a5a'} strokeWidth={1} />
            {f.type === 'runway' && <line x1={f.x + 20} y1={f.y + f.h / 2} x2={f.x + f.w - 20} y2={f.y + f.h / 2} stroke="#cbd5e1" strokeDasharray="14 10" strokeWidth={2} />}
            {f.label && !compact && <text x={f.x + f.w / 2} y={f.y + f.h / 2 + 4} className="map-label" textAnchor="middle">{f.label}</text>}
          </g>
        ))}
        {LANDMARKS.map((l) => (
          <g key={l.label}>
            {l.type === 'tower' ? <circle cx={l.x} cy={l.y} r={8} fill="#334155" stroke="#94a3b8" /> : <rect x={l.x - 16} y={l.y - 6} width={32} height={12} fill="#7c2d12" stroke="#fb923c" />}
            {!compact && <text x={l.x} y={l.y - 12} className="map-label" textAnchor="middle">{l.label}</text>}
          </g>
        ))}
        {showCoverage && cams.map((c) => (
          <path key={`w${c.id}`} d={wedge(c)} fill={c.pids ? zoneById[c.zone].color : '#94a3b8'} opacity={alertState.get(c.id) === 'new' ? 0.4 : compact ? 0.07 : 0.12} className={alertState.get(c.id) === 'new' ? 'wedge-alert' : ''} />
        ))}
        {cams.map((c) => {
          const st = alertState.get(c.id);
          const fill = c.status === 'offline' ? '#64748b' : c.status === 'degraded' ? '#f59e0b' : '#22c55e';
          return (
            <g key={c.id} className="cam-dot" onClick={() => clickCam(c.id)}>
              <title>{`${c.id} · ${c.name}\n${zoneById[c.zone].name}\n${c.pids ? 'PIDS enabled' : 'Non-PIDS (recording only)'} · ${c.status}`}</title>
              {st === 'new' && <circle cx={c.x} cy={c.y} r={r * 2} className="pulse" />}
              <circle cx={c.x} cy={c.y} r={r + 4} fill="transparent" />
              <circle cx={c.x} cy={c.y} r={st ? r * 1.3 : r} fill={st === 'new' ? '#ef4444' : st === 'ack' ? '#f59e0b' : c.pids ? fill : 'var(--map-bg)'} stroke={c.pids ? 'var(--map-bg)' : fill} strokeWidth={c.pids ? 1 : 1.5} />
              {selectedCamId === c.id && <circle cx={c.x} cy={c.y} r={r * 2.6} fill="none" stroke="var(--text)" strokeWidth={1.5} />}
              {zoomed && <text x={c.x + 5} y={c.y - 4} className="cam-label">{c.id.slice(4)}</text>}
            </g>
          );
        })}
        {!compact && (
          <g transform={`translate(${MAP_W - 50},${MAP_H - 60})`}>
            <polygon points="0,-22 7,0 0,-5 -7,0" fill="var(--text)" />
            <text x={0} y={14} textAnchor="middle" className="map-label">N</text>
          </g>
        )}
      </svg>
      <div className="map-controls">
        <button className="btn icon-btn" onClick={() => zoomAt(vb.x + vb.w / 2, vb.y + vb.h / 2, 1 / 1.4)} aria-label="Zoom in"><Icon name="plus" /></button>
        <button className="btn icon-btn" onClick={() => zoomAt(vb.x + vb.w / 2, vb.y + vb.h / 2, 1.4)} aria-label="Zoom out"><Icon name="minus" /></button>
        <button className="btn icon-btn" onClick={() => setVb({ x: 0, y: 0, w: MAP_W, h: MAP_H })} aria-label="Reset view"><Icon name="reset" /></button>
      </div>
      {!compact && (
        <div className="map-legend">
          <span><i className="dot" style={{ background: '#22c55e' }} />Online</span>
          <span><i className="dot" style={{ background: '#f59e0b' }} />Degraded / Ack'd</span>
          <span><i className="dot" style={{ background: '#64748b' }} />Offline</span>
          <span><i className="dot ring" />Non-PIDS</span>
          <span><i className="dot" style={{ background: '#ef4444' }} />Intrusion</span>
        </div>
      )}
    </div>
  );
}

export { ZONES };
