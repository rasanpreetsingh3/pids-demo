import { useEffect, useState } from 'react';
import { engine } from '../sim/engine';
import { ZONES, zoneById } from '../sim/layout';
import { useEngine } from '../hooks';
import CameraFeed from '../components/CameraFeed';
import Icon from '../components/Icon';

function CameraModal({ camId, onClose, nav }) {
  const eng = useEngine();
  const s = eng.scene(camId);
  const c = s.cam;
  const [ai, setAi] = useState(true);
  const [rules, setRules] = useState(true);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal cam-modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h3>{c.id} · {c.name}</h3>
          <button className="btn icon-btn ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="cam-modal-body">
          <div>
            <CameraFeed camId={camId} fps={30} ai={ai} showRules={rules} />
            <div className="row gap wrap mt">
              <label className="check"><input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} /> AI overlay</label>
              <label className="check"><input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} /> Virtual perimeters</label>
            </div>
          </div>
          <div className="cam-info">
            <dl className="kv">
              <dt>Sector</dt><dd>{zoneById[c.zone].name}</dd>
              <dt>PIDS</dt><dd>{c.pids ? 'Enabled' : 'Not enabled (recording only)'}</dd>
              <dt>Status</dt><dd><span className={`badge st-${c.status}`}>{c.status}</span> {c.fps} fps</dd>
              <dt>Make / model</dt><dd>{c.make} {c.model}</dd>
              <dt>IP</dt><dd className="mono">{c.ip}</dd>
              <dt>Recorder</dt><dd>{c.nvr} (existing)</dd>
              <dt>Rules</dt><dd>{s.rules.length ? s.rules.map((r) => r.name).join(', ') : '—'}</dd>
            </dl>
            <div className="col gap mt">
              {c.pids && <button className="btn danger-outline" onClick={() => engine.simulateIntrusion(camId)}><Icon name="target" /> Simulate intrusion here</button>}
              {c.pids && <button className="btn" onClick={() => nav('zones', { cam: camId })}>Configure virtual perimeter</button>}
              <button className="btn" onClick={() => nav('map', { cam: camId })}>Show on map</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LiveView({ nav, params }) {
  const eng = useEngine();
  const [layout, setLayout] = useState(9);
  const [zone, setZone] = useState('all');
  const [page, setPage] = useState(0);
  const [alertFirst, setAlertFirst] = useState(true);
  const [ai, setAi] = useState(true);
  const [expanded, setExpanded] = useState(params.cam || null);

  useEffect(() => { if (params.cam) setExpanded(params.cam); }, [params.cam]);

  const alertCams = new Map();
  for (const a of eng.alerts) if (a.status !== 'resolved' && !alertCams.has(a.camId)) alertCams.set(a.camId, a.status);
  let cams = eng.cameras.filter((c) => zone === 'all' || c.zone === zone);
  if (alertFirst) cams = [...cams].sort((a, b) => (alertCams.get(a.id) === 'new' ? 0 : alertCams.has(a.id) ? 1 : 2) - (alertCams.get(b.id) === 'new' ? 0 : alertCams.has(b.id) ? 1 : 2));
  const pages = Math.max(1, Math.ceil(cams.length / layout));
  const p = Math.min(page, pages - 1);
  const shown = cams.slice(p * layout, p * layout + layout);
  const cols = Math.sqrt(layout);

  return (
    <div className="page live">
      <div className="toolbar">
        <div className="seg">
          {[1, 4, 9, 16].map((n) => (
            <button key={n} className={layout === n ? 'on' : ''} onClick={() => { setLayout(n); setPage(0); }}>{n === 1 ? '1×1' : `${Math.sqrt(n)}×${Math.sqrt(n)}`}</button>
          ))}
        </div>
        <select value={zone} onChange={(e) => { setZone(e.target.value); setPage(0); }} aria-label="Sector">
          <option value="all">All sectors ({eng.cameras.length})</option>
          {ZONES.map((z) => <option key={z.id} value={z.id}>{z.name} ({eng.cameras.filter((c) => c.zone === z.id).length})</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={alertFirst} onChange={(e) => setAlertFirst(e.target.checked)} /> Alerting cameras first</label>
        <label className="check"><input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} /> AI overlay</label>
        <div className="grow" />
        <div className="pager">
          <button className="btn small" disabled={p === 0} onClick={() => setPage(p - 1)}>Prev</button>
          <span className="mono">{p + 1}/{pages}</span>
          <button className="btn small" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>Next</button>
        </div>
      </div>
      <div className="video-grid" style={{ '--cols': cols }}>
        {shown.map((c) => {
          const st = alertCams.get(c.id);
          return (
            <div key={c.id} className={`tile ${st === 'new' ? 'alerting' : st ? 'acked' : ''}`} onClick={() => setExpanded(c.id)}>
              <CameraFeed camId={c.id} fps={layout >= 16 ? 8 : layout >= 9 ? 12 : 24} ai={ai} />
              <div className="tile-bar">
                <span className="mono">{c.id}</span>
                <span className="grow ellipsis">{c.name}</span>
                {!c.pids && <span className="badge muted">NON-PIDS</span>}
                {st === 'new' && <span className="badge new">ALERT</span>}
              </div>
            </div>
          );
        })}
      </div>
      {expanded && <CameraModal camId={expanded} nav={nav} onClose={() => { setExpanded(null); if (params.cam) nav('live'); }} />}
    </div>
  );
}
