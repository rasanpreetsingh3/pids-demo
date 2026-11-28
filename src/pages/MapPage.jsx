import { useState } from 'react';
import { engine } from '../sim/engine';
import { ZONES, zoneById } from '../sim/layout';
import { useEngine } from '../hooks';
import StationMap from '../components/StationMap';
import CameraFeed from '../components/CameraFeed';
import Icon from '../components/Icon';

export default function MapPage({ nav, params }) {
  const eng = useEngine();
  const [zone, setZone] = useState('all');
  const [coverage, setCoverage] = useState(true);
  const [nonPids, setNonPids] = useState(true);
  const [q, setQ] = useState('');
  const sel = params.cam && eng.camById.get(params.cam);
  const select = (id) => nav('map', { cam: id });

  const matches = q.trim()
    ? eng.cameras.filter((c) => `${c.id} ${c.name}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : [];
  const zoneStats = ZONES.map((z) => {
    const cams = eng.cameras.filter((c) => c.zone === z.id);
    const alerts = eng.alerts.filter((a) => a.zone === z.id && a.status === 'new').length;
    return { ...z, n: cams.length, off: cams.filter((c) => c.status === 'offline').length, alerts };
  });

  return (
    <div className="page map-page">
      <div className="toolbar">
        <select value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Sector filter">
          <option value="all">All sectors</option>
          {ZONES.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={coverage} onChange={(e) => setCoverage(e.target.checked)} /> Camera coverage</label>
        <label className="check"><input type="checkbox" checked={nonPids} onChange={(e) => setNonPids(e.target.checked)} /> Non-PIDS cameras</label>
        <div className="search">
          <input placeholder="Find camera (ID or name)…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find camera" />
          {matches.length > 0 && (
            <ul className="search-results">
              {matches.map((c) => <li key={c.id} onClick={() => { select(c.id); setQ(''); }}><b>{c.id}</b> {c.name}</li>)}
            </ul>
          )}
        </div>
      </div>
      <div className="map-layout">
        <section className="panel map-panel">
          <StationMap selectedCamId={sel?.id} onSelectCam={select} zoneFilter={zone} showCoverage={coverage} showNonPids={nonPids} />
          <div className="muted small mt">Offline map: works without internet. Scroll to zoom, drag to pan, click a camera to open it.</div>
        </section>
        <aside className="panel side">
          {sel ? (
            <>
              <div className="panel-head">
                <h3>{sel.id} · {sel.name}</h3>
                <button className="btn icon-btn ghost" onClick={() => nav('map')} aria-label="Close"><Icon name="close" /></button>
              </div>
              <CameraFeed camId={sel.id} fps={20} />
              <dl className="kv mt">
                <dt>Sector</dt><dd>{zoneById[sel.zone].name}</dd>
                <dt>Direction</dt><dd>{Math.round(((sel.dir % 360) + 360) % 360)}° · FOV {sel.fov}°</dd>
                <dt>Status</dt><dd><span className={`badge st-${sel.status}`}>{sel.status}</span></dd>
                <dt>PIDS</dt><dd>{sel.pids ? 'Enabled' : 'Recording only'}</dd>
                <dt>Recorder</dt><dd>{sel.nvr}</dd>
              </dl>
              <div className="col gap mt">
                {sel.pids && <button className="btn danger-outline" onClick={() => engine.simulateIntrusion(sel.id)}><Icon name="target" /> Simulate intrusion here</button>}
                <button className="btn" onClick={() => nav('live', { cam: sel.id })}>Open full screen</button>
                {sel.pids && <button className="btn" onClick={() => nav('zones', { cam: sel.id })}>Configure virtual perimeter</button>}
              </div>
            </>
          ) : (
            <>
              <div className="panel-head"><h3>Sectors</h3></div>
              <table className="table">
                <thead><tr><th>Sector</th><th>Cams</th><th>Offline</th><th>Alerts</th></tr></thead>
                <tbody>
                  {zoneStats.map((z) => (
                    <tr key={z.id} className={zone === z.id ? 'sel' : ''} onClick={() => setZone(zone === z.id ? 'all' : z.id)}>
                      <td><i className="dot" style={{ background: z.color }} /> {z.name}</td>
                      <td>{z.n}</td>
                      <td className={z.off ? 'text-warn' : ''}>{z.off}</td>
                      <td className={z.alerts ? 'text-danger' : ''}>{z.alerts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small mt">Select a camera on the map to see its live feed, direction and coverage.</p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
