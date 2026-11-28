import { engine } from '../sim/engine';
import { zoneById } from '../sim/layout';
import { useEngine, startOfToday, ago } from '../hooks';
import { fmtTime } from '../render/scene';
import CameraFeed from '../components/CameraFeed';
import StationMap from '../components/StationMap';

function Kpi({ label, value, sub, tone }) {
  return (
    <div className={`kpi ${tone || ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

const SUP_LABEL = { animal: 'Animals / birds', vegetation: 'Vegetation movement', shadow: 'Shadows & lighting', weather: 'Rain / fog' };

export default function Dashboard({ nav }) {
  const eng = useEngine();
  const t0 = startOfToday();
  const online = eng.pidsCams.filter((c) => c.status !== 'offline').length;
  const degraded = eng.cameras.filter((c) => c.status === 'degraded').length;
  const newA = eng.alerts.filter((a) => a.status === 'new').length;
  const open = eng.alerts.filter((a) => a.status !== 'resolved').length;
  const intrusions = eng.alerts.filter((a) => !a.falseAlarm && a.time >= t0).length;
  const sup = eng.stats.suppressed;
  const supTotal = Object.values(sup).reduce((a, b) => a + b, 0);
  const acked = eng.alerts.filter((a) => a.ackTime);
  const avgResp = acked.length ? Math.round(acked.reduce((s, a) => s + (a.ackTime - a.time), 0) / acked.length / 1000) : null;
  const focus = eng.alerts[0]?.camId || 'CAM-012';
  const ai = eng.servers.ai.m;

  return (
    <div className="page dashboard">
      <div className="kpis">
        <Kpi label="PIDS cameras online" value={`${online}/${eng.pidsCams.length}`} sub={`of ${eng.cameras.length} existing cameras · ${degraded} degraded`} />
        <Kpi label="Unacknowledged alerts" value={newA} sub={`${open} open in total`} tone={newA ? 'danger' : 'ok'} />
        <Kpi label="Intrusion alerts today" value={intrusions} sub="Human detections on protected rules" tone={intrusions ? 'warn' : ''} />
        <Kpi label="False alarms suppressed" value={supTotal.toLocaleString('en-IN')} sub="by AI filters this session" tone="ok" />
        <Kpi label="Avg. operator response" value={avgResp == null ? '—' : `${avgResp}s`} sub="alert → acknowledgement" />
        <Kpi label="AI engine" value={`${Math.round(ai.inferMs)} ms`} sub={`${ai.streams} streams · GPU ${Math.round(ai.gpu)}%`} />
      </div>

      <div className="dash-grid">
        <section className="panel span-2">
          <div className="panel-head">
            <h3>{eng.alerts[0] ? 'Latest alert camera' : 'Featured camera'} — {focus}</h3>
            <div className="row gap">
              <button className="btn small" onClick={() => engine.simulateIntrusion(focus)}>Simulate here</button>
              {eng.alerts[0] && <button className="btn small" onClick={() => nav('alerts', { id: eng.alerts[0].id })}>Evidence</button>}
            </div>
          </div>
          {eng.alerts[0]?.source === 'video' ? <img src={eng.alerts[0].snapshot} alt="Real video AI snapshot" className="snap" /> : <CameraFeed camId={focus} fps={24} />}
        </section>

        <section className="panel">
          <div className="panel-head"><h3>Recent alerts</h3><button className="btn small ghost" onClick={() => nav('alerts')}>All</button></div>
          <ul className="alert-list">
            {eng.alerts.slice(0, 7).map((a) => (
              <li key={a.id} className={`alert-item ${a.status}`} onClick={() => nav('alerts', { id: a.id })}>
                {a.snapshot ? <img src={a.snapshot} alt="" /> : <div className="thumb" />}
                <div className="grow">
                  <div className="row between"><b>{a.camId}</b><span className={`badge ${a.status}`}>{a.status}</span></div>
                  <div className="small">{a.ruleName}</div>
                  <div className="muted small">{zoneById[a.zone].short} · {a.cls} · {ago(a.time)}</div>
                </div>
              </li>
            ))}
            {!eng.alerts.length && <li className="empty">No alerts yet. Use <b>Simulate intrusion</b> or the <b>Real Video AI</b> page.</li>}
          </ul>
        </section>

        <section className="panel span-2">
          <div className="panel-head"><h3>Station overview</h3><button className="btn small ghost" onClick={() => nav('map')}>Open map</button></div>
          <StationMap compact onSelectCam={(id) => nav('map', { cam: id })} />
        </section>

        <section className="panel">
          <div className="panel-head"><h3>AI false-alarm suppression</h3></div>
          <div className="bars">
            {Object.entries(sup).map(([k, v]) => (
              <div key={k} className="bar-row">
                <span>{SUP_LABEL[k]}</span>
                <div className="bar"><i style={{ width: `${supTotal ? (v / supTotal) * 100 : 0}%` }} /></div>
                <b className="mono">{v}</b>
              </div>
            ))}
          </div>
          <h4 className="mt">Live suppression log</h4>
          <ul className="log">
            {eng.suppressedLog.slice(0, 8).map((l) => (
              <li key={l.id}><span className="mono muted">{fmtTime(l.time, false)}</span> {l.camId} — {l.detail}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
