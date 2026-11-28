import { useState } from 'react';
import { zoneById } from '../sim/layout';
import { useEngine, fmtDate } from '../hooks';
import { fmtTime } from '../render/scene';

function Gauge({ label, value, max = 100, unit = '%', warn = 80 }) {
  const pct = Math.min(100, (value / max) * 100);
  return (
    <div className="gauge">
      <div className="row between small"><span>{label}</span><b className="mono">{unit === '%' ? `${Math.round(value)}%` : `${value.toFixed(1)} / ${max} ${unit}`}</b></div>
      <div className="bar"><i className={pct >= warn ? 'hot' : ''} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function ServerCard({ s, children }) {
  return (
    <section className="panel server">
      <div className="panel-head"><h3>{s.name}</h3><span className="badge st-online">{s.status}</span></div>
      {s.role && <div className="muted small">{s.role}</div>}
      <ul className="spec">{s.spec.map((x) => <li key={x}>{x}</li>)}</ul>
      {s.os && <div className="muted small">OS: {s.os}</div>}
      <div className="gauges">{children}</div>
    </section>
  );
}

export default function Health() {
  const eng = useEngine();
  const [filter, setFilter] = useState('issues');
  const [q, setQ] = useState('');
  const { ai, vms, ws, displays } = eng.servers;
  const counts = { online: 0, degraded: 0, offline: 0 };
  eng.cameras.forEach((c) => counts[c.status]++);
  const cams = eng.cameras.filter((c) => (filter === 'all' || (filter === 'issues' ? c.status !== 'online' : c.status === filter)) && `${c.id} ${c.name} ${c.ip}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="page health">
      <div className="kpis">
        <div className="kpi ok"><div className="kpi-label">Cameras online</div><div className="kpi-value">{counts.online}</div><div className="kpi-sub">of {eng.cameras.length} (300 PIDS + 29 recording only)</div></div>
        <div className="kpi warn"><div className="kpi-label">Degraded</div><div className="kpi-value">{counts.degraded}</div></div>
        <div className={`kpi ${counts.offline ? 'danger' : ''}`}><div className="kpi-label">Video loss</div><div className="kpi-value">{counts.offline}</div></div>
        <div className="kpi ok"><div className="kpi-label">NVRs recording</div><div className="kpi-value">{eng.nvrs.filter((n) => n.status === 'recording').length}/18</div><div className="kpi-sub">existing NVRs, not affected</div></div>
        <div className="kpi ok"><div className="kpi-label">AI streams analysed</div><div className="kpi-value">{ai.m.streams}</div><div className="kpi-sub">{Math.round(ai.m.inferMs)} ms avg inference</div></div>
      </div>

      <div className="health-grid">
        <ServerCard s={ai}>
          <Gauge label="CPU" value={ai.m.cpu} />
          <Gauge label="GPU utilisation" value={ai.m.gpu} />
          <Gauge label="GPU memory" value={ai.m.gpuMem} max={48} unit="GB" warn={90} />
          <Gauge label="RAM" value={ai.m.ram} max={96} unit="GB" />
          <div className="row between small mono"><span>CPU {Math.round(ai.m.cpuTemp)}°C</span><span>GPU {Math.round(ai.m.gpuTemp)}°C</span><span>RAID-1 OK</span></div>
        </ServerCard>
        <ServerCard s={vms}>
          <Gauge label="CPU" value={vms.m.cpu} />
          <Gauge label="RAM" value={vms.m.ram} max={96} unit="GB" />
          <Gauge label="Evidence storage" value={vms.m.disk} />
          <div className="row between small mono"><span>CPU {Math.round(vms.m.cpuTemp)}°C</span><span>{vms.m.clients} clients</span><span>RAID-1 OK</span></div>
        </ServerCard>
        {ws.map((w) => (
          <ServerCard key={w.name} s={w}>
            <Gauge label="CPU" value={w.m.cpu} />
            <Gauge label="RAM" value={w.m.ram} max={32} unit="GB" />
          </ServerCard>
        ))}
        <section className="panel">
          <div className="panel-head"><h3>Display wall</h3></div>
          {displays.map((d) => (
            <div key={d.name} className="row between item"><div><b>{d.name}</b><div className="muted small">{d.duty} duty · {d.input}</div></div><span className="badge st-online">{d.status}</span></div>
          ))}
          <div className="panel-head mt"><h3>Integration with existing CCTV</h3></div>
          <ul className="checklist">
            <li>Vector Unified Client VMS: connected through the integration API</li>
            <li>329 cameras discovered (Tyco and ONVIF), 300 enabled for AI</li>
            <li>18 Tyco NVRs (36 TB each): recording continues as before</li>
            <li>5 existing operator workstations: unchanged</li>
            <li>Streams are read-only; existing surveillance is not disturbed</li>
          </ul>
        </section>
        <section className="panel span-2">
          <div className="panel-head"><h3>10G Layer-2 managed switch</h3><span className="muted small">24× 1GbE + 4× 10GbE SFP+</span></div>
          <div className="ports">
            {eng.switchPorts.map((p) => (
              <div key={p.id} className={`port ${p.up ? 'up' : ''} ${p.speed === '10G' ? 'ten' : ''}`} title={`${p.id} · ${p.to} · ${p.up ? `${Math.round(p.mbps)} Mbps` : 'down'}`}>
                <span>{p.id.split('/').pop()}</span>
              </div>
            ))}
          </div>
          <table className="table mt">
            <thead><tr><th>Uplink</th><th>Connected to</th><th>Throughput</th></tr></thead>
            <tbody>{eng.switchPorts.filter((p) => p.speed === '10G').map((p) => <tr key={p.id}><td className="mono">{p.id}</td><td>{p.to}</td><td className="mono">{p.up ? `${(p.mbps / 1000).toFixed(2)} Gbps` : '—'}</td></tr>)}</tbody>
          </table>
        </section>
      </div>

      <div className="health-grid">
        <section className="panel span-2">
          <div className="panel-head"><h3>Network video recorders (existing)</h3></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>NVR</th><th>Cameras</th><th>Status</th><th>Storage (36 TB)</th><th>Retention</th><th>Write</th></tr></thead>
              <tbody>
                {eng.nvrs.map((n) => (
                  <tr key={n.id}>
                    <td className="mono">{n.id}</td><td>{n.cams}</td><td><span className="badge st-online">{n.status}</span></td>
                    <td><div className="bar sm"><i style={{ width: `${(n.usedTB / 36) * 100}%` }} /></div><span className="small mono">{n.usedTB.toFixed(1)} TB</span></td>
                    <td>{n.retentionDays} days</td><td className="mono">{Math.round(n.writeMbps)} Mbps</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><h3>Licences, warranty and CMC</h3></div>
          <table className="table">
            <thead><tr><th>Item</th><th>Scope</th><th>Valid till</th></tr></thead>
            <tbody>
              {eng.licences.map((l) => <tr key={l.name}><td>{l.name}</td><td>{l.scope}</td><td>{fmtDate(l.validTill)}</td></tr>)}
            </tbody>
          </table>
          <dl className="kv mt">
            <dt>Commissioned</dt><dd>{fmtDate(eng.warranty.start)}</dd>
            <dt>Warranty</dt><dd>1 year, till {fmtDate(eng.warranty.warrantyEnd)}</dd>
            <dt>CMC</dt><dd>4 years, till {fmtDate(eng.warranty.cmcEnd)} (98% uptime SLA)</dd>
            <dt>Operational life</dt><dd>At least 7 years, till {fmtDate(eng.warranty.lifeEnd)}</dd>
            <dt>AV definitions</dt><dd>Updated {fmtDate(Date.now())}</dd>
          </dl>
        </section>
      </div>

      <div className="health-grid">
        <section className="panel span-2">
          <div className="panel-head">
            <h3>Camera health</h3>
            <div className="row gap wrap">
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Status filter">
                <option value="issues">Issues only</option><option value="all">All</option><option value="online">Online</option><option value="degraded">Degraded</option><option value="offline">Offline</option>
              </select>
              <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search cameras" />
            </div>
          </div>
          <div className="table-wrap tall">
            <table className="table">
              <thead><tr><th>Camera</th><th>Sector</th><th>Make / model</th><th>IP</th><th>NVR</th><th>FPS</th><th>Status</th></tr></thead>
              <tbody>
                {cams.slice(0, 120).map((c) => (
                  <tr key={c.id}>
                    <td><b className="mono">{c.id}</b> {c.name}</td><td>{zoneById[c.zone].short}</td><td>{c.make} {c.model}</td>
                    <td className="mono">{c.ip}</td><td>{c.nvr}</td><td>{c.status === 'offline' ? '—' : c.fps}</td>
                    <td><span className={`badge st-${c.status}`}>{c.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><h3>Health events</h3></div>
          <ul className="log tall">
            {eng.healthLog.map((l) => <li key={l.id} className={`sev-${l.sev}`}><span className="mono muted">{fmtTime(l.time, false)}</span> {l.msg}</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
