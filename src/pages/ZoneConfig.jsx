import { useEffect, useRef, useState } from 'react';
import { engine } from '../sim/engine';
import { ZONES } from '../sim/layout';
import { drawRules } from '../render/scene';
import { useEngine } from '../hooks';
import CameraFeed from '../components/CameraFeed';
import Icon from '../components/Icon';

const clone = (rules) => rules.map((r) => ({ ...r, points: r.points.map((p) => [...p]) }));
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = clamp01(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1));
  return dist(p, [a[0] + dx * t, a[1] + dy * t]);
}
function inPoly([x, y], poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

export default function ZoneConfig({ nav, params }) {
  const eng = useEngine();
  const camId = params.cam && eng.camById.get(params.cam)?.pids ? params.cam : eng.pidsCams[0].id;
  const cam = eng.camById.get(camId);
  const [draft, setDraft] = useState(() => clone(engine.scene(camId).rules));
  const [selId, setSelId] = useState(null);
  const [tool, setTool] = useState('select');
  const [pts, setPts] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [zoneF, setZoneF] = useState(cam.zone);
  const cursor = useRef(null);
  const dragV = useRef(null);
  const wrapRef = useRef(null);
  const overlayRef = useRef(null);

  useEffect(() => {
    setDraft(clone(engine.scene(camId).rules));
    setSelId(null); setPts([]); setTool('select'); setDirty(false);
    setZoneF(engine.camById.get(camId).zone);
  }, [camId]);

  overlayRef.current = (ctx, W, H) => {
    drawRules(ctx, W, H, draft, selId);
    const k = W / 800;
    if (pts.length) {
      ctx.save();
      ctx.strokeStyle = tool === 'line' ? '#facc15' : '#f87171';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.setLineDash([6, 4]); ctx.lineWidth = 2 * k;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
      if (cursor.current) ctx.lineTo(cursor.current[0] * W, cursor.current[1] * H);
      ctx.stroke();
      for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x * W, y * H, 5 * k, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    const r = draft.find((x) => x.id === selId);
    if (r) {
      ctx.save();
      for (const [x, y] of r.points) {
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#0b0f14'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.rect(x * W - 6 * k, y * H - 6 * k, 12 * k, 12 * k); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  };

  const edit = (fn) => { setDraft(fn); setDirty(true); };
  const updateRule = (id, patch) => edit((d) => d.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRule = (rule) => { edit((d) => [...d, rule]); setSelId(rule.id); setTool('select'); setPts([]); };

  const finishZone = (points) => {
    const clean = points.filter((p, i) => i === 0 || dist(p, points[i - 1]) > 0.01);
    if (clean.length < 3) return;
    addRule({ id: engine.newRuleId(), type: 'zone', name: `Restricted Zone ${draft.filter((r) => r.type === 'zone').length + 1}`, points: clean, enabled: true, schedule: 'always' });
  };

  const norm = (e) => {
    const r = wrapRef.current.querySelector('canvas').getBoundingClientRect();
    return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)];
  };

  const onPointerDown = (e) => {
    const p = norm(e);
    if (tool === 'line') {
      if (!pts.length) setPts([p]);
      else if (dist(p, pts[0]) > 0.02) {
        addRule({ id: engine.newRuleId(), type: 'line', name: `Tripwire ${draft.filter((r) => r.type === 'line').length + 1}`, points: [pts[0], p], direction: 'both', enabled: true, schedule: 'always' });
      }
      return;
    }
    if (tool === 'zone') {
      if (pts.length >= 3 && dist(p, pts[0]) < 0.03) finishZone(pts);
      else setPts([...pts, p]);
      return;
    }
    const ordered = [...draft.filter((r) => r.id === selId), ...draft.filter((r) => r.id !== selId)];
    for (const r of ordered) {
      const idx = r.points.findIndex((q) => dist(p, q) < 0.03);
      if (idx >= 0) {
        dragV.current = { id: r.id, idx };
        setSelId(r.id);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    const hit = ordered.find((r) => (r.type === 'line' ? distToSeg(p, r.points[0], r.points[1]) < 0.02 : inPoly(p, r.points)));
    setSelId(hit ? hit.id : null);
  };
  const onPointerMove = (e) => {
    const p = norm(e);
    cursor.current = p;
    const d = dragV.current;
    if (d) edit((rules) => rules.map((r) => (r.id === d.id ? { ...r, points: r.points.map((q, i) => (i === d.idx ? p : q)) } : r)));
  };
  const onPointerUp = () => { dragV.current = null; };

  const apply = () => { engine.setRules(camId, draft); setDirty(false); };
  const revert = () => { setDraft(clone(engine.scene(camId).rules)); setDirty(false); setSelId(null); };
  const resetDefaults = () => { engine.resetRules(camId); setDraft(clone(engine.scene(camId).rules)); setDirty(false); setSelId(null); };
  const test = () => { if (dirty) apply(); engine.simulateIntrusion(camId); };

  const zoneCams = eng.pidsCams.filter((c) => c.zone === zoneF);
  const hint = {
    select: 'Click a rule to select it, then drag its white handles to adjust it.',
    line: pts.length ? 'Click to set the end point of the virtual line.' : 'Click to set the start point of the virtual line.',
    zone: pts.length >= 3 ? 'Keep clicking to add points. Click the first point or double-click to close the zone.' : 'Click to add the zone corner points.',
  }[tool];

  return (
    <div className="page zones-page">
      <div className="toolbar">
        <select value={zoneF} onChange={(e) => { setZoneF(e.target.value); const first = eng.pidsCams.find((c) => c.zone === e.target.value); if (first) nav('zones', { cam: first.id }); }} aria-label="Sector">
          {ZONES.filter((z) => z.id !== 'Z10').map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
        </select>
        <select value={camId} onChange={(e) => nav('zones', { cam: e.target.value })} aria-label="Camera">
          {zoneCams.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name}</option>)}
        </select>
        <div className="grow" />
        <div className="seg">
          <button className={tool === 'select' ? 'on' : ''} onClick={() => { setTool('select'); setPts([]); }}>Select / edit</button>
          <button className={tool === 'line' ? 'on' : ''} onClick={() => { setTool('line'); setPts([]); setSelId(null); }}>+ Virtual line</button>
          <button className={tool === 'zone' ? 'on' : ''} onClick={() => { setTool('zone'); setPts([]); setSelId(null); }}>+ Zone</button>
        </div>
      </div>

      <div className="zone-layout">
        <section className="panel">
          <div
            ref={wrapRef}
            className={`editor tool-${tool}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onDoubleClick={() => tool === 'zone' && finishZone(pts)}
          >
            <CameraFeed camId={camId} fps={24} showRules={false} overlayRef={overlayRef} />
          </div>
          <div className="hint"><Icon name="zones" size={14} /> {hint}</div>
        </section>

        <aside className="panel side">
          <div className="panel-head"><h3>Intrusion rules — {camId}</h3>{dirty && <span className="badge warn">Unsaved</span>}</div>
          {!draft.length && <p className="muted">No rules on this camera. Add a virtual line or zone.</p>}
          <ul className="rule-list">
            {draft.map((r) => (
              <li key={r.id} className={r.id === selId ? 'sel' : ''} onClick={() => setSelId(r.id)}>
                <div className="row gap">
                  <span className={`badge ${r.type === 'line' ? 'warn' : 'new'}`}>{r.type === 'line' ? 'LINE' : 'ZONE'}</span>
                  <input className="grow" value={r.name} maxLength={40} onChange={(e) => updateRule(r.id, { name: e.target.value })} aria-label="Rule name" />
                  <button className="btn icon-btn ghost" onClick={(e) => { e.stopPropagation(); edit((d) => d.filter((x) => x.id !== r.id)); }} aria-label="Delete rule"><Icon name="close" size={16} /></button>
                </div>
                <div className="row gap wrap mt-s">
                  <label className="check"><input type="checkbox" checked={r.enabled} onChange={(e) => updateRule(r.id, { enabled: e.target.checked })} /> Enabled</label>
                  {r.type === 'line' && (
                    <select value={r.direction} onChange={(e) => updateRule(r.id, { direction: e.target.value })} aria-label="Crossing direction">
                      <option value="both">Both directions</option>
                      <option value="forward">One way (arrow side)</option>
                      <option value="reverse">One way (reverse)</option>
                    </select>
                  )}
                  <select value={r.schedule || 'always'} onChange={(e) => updateRule(r.id, { schedule: e.target.value })} aria-label="Schedule">
                    <option value="always">Active 24×7</option>
                    <option value="night">Night only (18:30–06:00)</option>
                  </select>
                </div>
              </li>
            ))}
          </ul>
          <div className="col gap mt">
            <div className="row gap">
              <button className="btn primary grow" disabled={!dirty} onClick={apply}>Apply to camera</button>
              <button className="btn" disabled={!dirty} onClick={revert}>Revert</button>
            </div>
            <button className="btn danger-outline" onClick={test}><Icon name="target" /> Test: simulate intrusion</button>
            <button className="btn ghost" onClick={resetDefaults}>Reset to default rules</button>
          </div>
          <p className="muted small mt">Only <b>humans</b> crossing an enabled line (in the configured direction) or entering a zone raise an alarm. Animals, vehicles, vegetation, shadows and weather are filtered out by the AI engine.</p>
        </aside>
      </div>
    </div>
  );
}
