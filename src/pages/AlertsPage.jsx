import { useState } from 'react';
import { engine, OUTCOMES } from '../sim/engine';
import { ZONES, zoneById } from '../sim/layout';
import { useEngine, ago, downloadCsv } from '../hooks';
import { fmtTime } from '../render/scene';
import ClipPlayer from '../components/ClipPlayer';
import Icon from '../components/Icon';

function AlertDetail({ a, nav }) {
  const [outcome, setOutcome] = useState(OUTCOMES[0]);
  const [note, setNote] = useState('');
  return (
    <div className="alert-detail">
      <div className="panel-head">
        <h3>{a.id} <span className={`badge ${a.status}`}>{a.status === 'new' ? 'NEW' : a.status === 'ack' ? 'ACKNOWLEDGED' : 'RESOLVED'}</span> {a.source === 'drill' && <span className="badge info">DEMO</span>} {a.source === 'video' && <span className="badge st-online">REAL VIDEO AI</span>} {a.falseAlarm && <span className="badge muted">UNFILTERED</span>}</h3>
      </div>
      <div className="evidence">
        <div>
          <h4>Event snapshot</h4>
          {a.snapshot ? <img src={a.snapshot} alt="Event snapshot" className="snap" /> : <div className="thumb big" />}
          {a.snapshot && <a className="btn small mt" href={a.snapshot} download={`${a.id}_${a.camId}.jpg`}><Icon name="download" size={14} /> Download snapshot</a>}
        </div>
        <div>
          <h4>Video clip (−4 s / +4 s)</h4>
          <ClipPlayer alert={a} />
        </div>
      </div>
      <dl className="kv two mt">
        <dt>Time</dt><dd className="mono">{fmtTime(a.time)}</dd>
        <dt>Camera</dt><dd>{a.camId} · {a.camName}</dd>
        <dt>Sector</dt><dd>{zoneById[a.zone].name}</dd>
        <dt>Recorder</dt><dd>{a.nvr}</dd>
        <dt>Rule</dt><dd>{a.ruleName} ({a.ruleType === 'line' ? 'virtual line' : 'zone'})</dd>
        <dt>Detection</dt><dd>{a.cls} · confidence {Math.round(a.conf * 100)}%</dd>
        <dt>Conditions</dt><dd>{a.env.night ? 'Night (IR)' : 'Day'} · {a.env.weather}</dd>
        <dt>Acknowledged</dt><dd>{a.ackTime ? `${fmtTime(a.ackTime, false)} by ${a.ackBy} (${Math.round((a.ackTime - a.time) / 1000)}s)` : '—'}</dd>
        {a.outcome && (<><dt>Outcome</dt><dd><b>{a.outcome}</b></dd></>)}
      </dl>
      <div className="actions mt">
        {a.status === 'new' && <button className="btn danger" onClick={() => engine.acknowledge(a.id)}>Acknowledge</button>}
        {a.status !== 'resolved' && (
          <div className="resolve">
            <select value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="Outcome">
              {OUTCOMES.map((o) => <option key={o}>{o}</option>)}
            </select>
            <input placeholder="Action taken / remarks" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label="Remarks" />
            <button className="btn primary" onClick={() => { engine.resolve(a.id, outcome, note); setNote(''); }}>Resolve</button>
          </div>
        )}
        <button className="btn" onClick={() => nav('live', { cam: a.camId })}>Open live camera</button>
        <button className="btn" onClick={() => nav('map', { cam: a.camId })}>Show on map</button>
      </div>
      {a.notes.length > 0 && (
        <ul className="log mt">
          {a.notes.map((n, i) => <li key={i}><span className="mono muted">{fmtTime(n.time, false)}</span> <b>{n.by}:</b> {n.text}</li>)}
        </ul>
      )}
    </div>
  );
}

export default function AlertsPage({ nav, params }) {
  const eng = useEngine();
  const [tab, setTab] = useState('alerts');
  const [status, setStatus] = useState('all');
  const [zone, setZone] = useState('all');
  const list = eng.alerts.filter((a) => (status === 'all' || a.status === status) && (zone === 'all' || a.zone === zone));
  const sel = (params.id && eng.getAlert(params.id)) || list[0];

  const exportCsv = () => downloadCsv(`pids_alerts_${Date.now()}.csv`, [
    ['Alert ID', 'Time', 'Camera', 'Camera name', 'Sector', 'Rule', 'Detection', 'Confidence', 'Status', 'Outcome', 'Ack time', 'Ack by', 'Notes'],
    ...eng.alerts.map((a) => [a.id, fmtTime(a.time), a.camId, a.camName, zoneById[a.zone].name, a.ruleName, a.cls, Math.round(a.conf * 100) + '%', a.status, a.outcome || '', a.ackTime ? fmtTime(a.ackTime) : '', a.ackBy || '', a.notes.map((n) => n.text).join(' | ')]),
  ]);

  return (
    <div className="page alerts-page">
      <div className="toolbar">
        <div className="seg">
          <button className={tab === 'alerts' ? 'on' : ''} onClick={() => setTab('alerts')}>Alerts ({eng.alerts.length})</button>
          <button className={tab === 'suppressed' ? 'on' : ''} onClick={() => setTab('suppressed')}>AI-suppressed ({Object.values(eng.stats.suppressed).reduce((a, b) => a + b, 0)})</button>
        </div>
        {tab === 'alerts' && (
          <>
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="all">All statuses</option><option value="new">New</option><option value="ack">Acknowledged</option><option value="resolved">Resolved</option>
            </select>
            <select value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Sector">
              <option value="all">All sectors</option>
              {ZONES.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
            <div className="grow" />
            <button className="btn small" onClick={() => engine.acknowledgeAll()}>Acknowledge all</button>
            <button className="btn small" onClick={exportCsv}><Icon name="download" size={14} /> Export CSV</button>
          </>
        )}
      </div>

      {tab === 'suppressed' ? (
        <section className="panel">
          <p className="muted">These motion events were classified by the AI engine as non-human, so no alarm was raised. This is how false alarms from animals, vegetation, shadows, lighting changes, rain and fog are kept down.</p>
          <table className="table">
            <thead><tr><th>Time</th><th>Camera</th><th>Category</th><th>Detail</th></tr></thead>
            <tbody>
              {eng.suppressedLog.map((l) => (
                <tr key={l.id}><td className="mono">{fmtTime(l.time, false)}</td><td>{l.camId} {l.camName}</td><td><span className="badge muted">{l.type}</span></td><td>{l.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <div className="split">
          <section className="panel list-panel">
            <ul className="alert-list">
              {list.map((a) => (
                <li key={a.id} className={`alert-item ${a.status} ${sel?.id === a.id ? 'sel' : ''}`} onClick={() => nav('alerts', { id: a.id })}>
                  {a.snapshot ? <img src={a.snapshot} alt="" /> : <div className="thumb" />}
                  <div className="grow">
                    <div className="row between"><b className="mono">{a.id}</b><span className={`badge ${a.status}`}>{a.status}</span></div>
                    <div className="small">{a.camId} · {a.ruleName}</div>
                    <div className="muted small">{zoneById[a.zone].short} · {a.cls} · {ago(a.time)}</div>
                  </div>
                </li>
              ))}
              {!list.length && <li className="empty">No alerts match the filters.</li>}
            </ul>
          </section>
          <section className="panel detail-panel">
            {sel ? <AlertDetail key={sel.id} a={sel} nav={nav} /> : <div className="empty">Select an alert to view its evidence.</div>}
          </section>
        </div>
      )}
    </div>
  );
}
