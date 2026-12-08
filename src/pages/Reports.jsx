import { useState } from 'react';
import { ZONES, zoneById } from '../sim/layout';
import { useEngine, startOfToday, downloadCsv, fmtDate } from '../hooks';
import { fmtTime } from '../render/scene';
import Icon from '../components/Icon';

const OUT = [
  ['Genuine intrusion', '#ef4444'],
  ['Authorised personnel', '#38bdf8'],
  ['False alarm', '#94a3b8'],
  ['Drill / exercise', '#a78bfa'],
  ['Under review', '#f59e0b'],
];
const SUP = [['animal', 'Animals / birds', '#22c55e'], ['vegetation', 'Vegetation', '#84cc16'], ['shadow', 'Shadows / lighting', '#eab308'], ['weather', 'Rain / fog', '#60a5fa']];
const DAY = 86400000;

function StackedBars({ data, height = 220 }) {
  const W = 640, H = height, pad = 28;
  const max = Math.max(1, ...data.map((d) => d.total));
  const bw = (W - pad - 8) / data.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Alerts per day">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={pad} x2={W} y1={H - 20 - (H - 40) * f} y2={H - 20 - (H - 40) * f} stroke="var(--border-subtle)" />
          <text x={pad - 6} y={H - 16 - (H - 40) * f} textAnchor="end" className="axis">{Math.round(max * f)}</text>
        </g>
      ))}
      {data.map((d, i) => {
        let y = H - 20;
        return (
          <g key={i}>
            {OUT.map(([k, c]) => {
              const h = ((d[k] || 0) / max) * (H - 40);
              y -= h;
              return h > 0 ? <rect key={k} x={pad + 4 + i * bw} y={y} width={Math.max(2, bw - 4)} height={h} fill={c}><title>{`${d.label}: ${k} ${d[k]}`}</title></rect> : null;
            })}
            {(data.length <= 10 || i % 3 === 0) && <text x={pad + 4 + i * bw + bw / 2} y={H - 4} textAnchor="middle" className="axis">{d.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function HBars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.k} className="bar-row">
          <span>{r.k}</span>
          <div className="bar"><i style={{ width: `${(r.v / max) * 100}%`, background: r.c }} /></div>
          <b className="mono">{r.v}</b>
        </div>
      ))}
    </div>
  );
}

function Donut({ parts }) {
  const total = parts.reduce((s, p) => s + p.v, 0) || 1;
  let a = -Math.PI / 2;
  const R = 70, r = 44, cx = 90, cy = 90;
  return (
    <div className="donut">
      <svg viewBox="0 0 180 180" role="img" aria-label="Suppressed false alarms">
        {parts.map((p) => {
          const a0 = a, a1 = a + (p.v / total) * Math.PI * 2 - 0.0001;
          a = a1;
          const large = a1 - a0 > Math.PI ? 1 : 0;
          const P = (ang, rad) => `${cx + rad * Math.cos(ang)},${cy + rad * Math.sin(ang)}`;
          return <path key={p.k} d={`M${P(a0, R)} A${R},${R} 0 ${large} 1 ${P(a1, R)} L${P(a1, r)} A${r},${r} 0 ${large} 0 ${P(a0, r)} Z`} fill={p.c}><title>{`${p.k}: ${p.v}`}</title></path>;
        })}
        <text x={cx} y={cy - 2} textAnchor="middle" className="donut-total">{total.toLocaleString('en-IN')}</text>
        <text x={cx} y={cy + 16} textAnchor="middle" className="axis">suppressed</text>
      </svg>
      <ul className="legend">
        {parts.map((p) => <li key={p.k}><i className="dot" style={{ background: p.c }} />{p.k} <b className="mono">{p.v.toLocaleString('en-IN')}</b></li>)}
      </ul>
    </div>
  );
}

export default function Reports() {
  const eng = useEngine();
  const [days, setDays] = useState(7);
  const [zone, setZone] = useState('all');
  const t0 = startOfToday();
  const since = t0 - (days - 1) * DAY;
  const recs = eng.reportRecords().filter((r) => r.time >= since && (zone === 'all' || r.zone === zone));

  const daily = Array.from({ length: days }, (_, i) => {
    const d0 = since + i * DAY;
    const row = { label: new Date(d0).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), total: 0 };
    for (const r of recs) if (r.time >= d0 && r.time < d0 + DAY) { row[r.outcome] = (row[r.outcome] || 0) + 1; row.total++; }
    return row;
  });
  const count = (k) => recs.filter((r) => r.outcome === k).length;
  const resp = recs.filter((r) => r.responseSec != null);
  const avgResp = resp.length ? Math.round(resp.reduce((s, r) => s + r.responseSec, 0) / resp.length) : 0;
  const byZone = ZONES.filter((z) => z.id !== 'Z10').map((z) => ({ k: z.name, v: recs.filter((r) => r.zone === z.id).length, c: z.color }));
  const byHour = Array.from({ length: 24 }, (_, h) => recs.filter((r) => new Date(r.time).getHours() === h).length);
  const maxH = Math.max(1, ...byHour);
  const supHist = eng.suppressedDaily.filter((d) => d.day >= since);
  const sup = SUP.map(([k, label, c]) => ({ k: label, c, v: supHist.reduce((s, d) => s + d[k], 0) + eng.stats.suppressed[k] }));
  const supTotal = sup.reduce((s, p) => s + p.v, 0);
  const alarms = recs.length;

  const exportCsv = () => downloadCsv(`pids_report_${days}d.csv`, [
    ['Time', 'Camera', 'Sector', 'Outcome', 'Response (s)'],
    ...recs.sort((a, b) => a.time - b.time).map((r) => [fmtTime(r.time), r.camId, zoneById[r.zone].name, r.outcome, r.responseSec ?? '']),
  ]);

  return (
    <div className="page reports">
      <div className="toolbar no-print">
        <div className="seg">
          {[1, 7, 30].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d === 1 ? 'Today' : `Last ${d} days`}</button>)}
        </div>
        <select value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Sector">
          <option value="all">All sectors</option>
          {ZONES.filter((z) => z.id !== 'Z10').map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
        </select>
        <div className="grow" />
        <button className="btn small" onClick={exportCsv}><Icon name="download" size={14} /> Export CSV</button>
        <button className="btn small" onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      <h2 className="print-only">AI-PIDS Intrusion Report: AF Station Sulur ({fmtDate(since)} to {fmtDate(Date.now())})</h2>

      <div className="kpis">
        <div className="kpi"><div className="kpi-label">Alarms raised</div><div className="kpi-value">{alarms}</div><div className="kpi-sub">{fmtDate(since)} to today</div></div>
        <div className="kpi danger"><div className="kpi-label">Genuine intrusions</div><div className="kpi-value">{count('Genuine intrusion')}</div></div>
        <div className="kpi"><div className="kpi-label">Authorised / drills</div><div className="kpi-value">{count('Authorised personnel') + count('Drill / exercise')}</div></div>
        <div className="kpi warn"><div className="kpi-label">False alarms reaching operator</div><div className="kpi-value">{count('False alarm')}</div><div className="kpi-sub">{alarms ? Math.round((count('False alarm') / alarms) * 100) : 0}% of alarms</div></div>
        <div className="kpi ok"><div className="kpi-label">Filtered by AI</div><div className="kpi-value">{supTotal.toLocaleString('en-IN')}</div><div className="kpi-sub">{supTotal ? `${(supTotal / Math.max(1, alarms)).toFixed(0)}× fewer alarms` : ''}</div></div>
        <div className="kpi"><div className="kpi-label">Avg. response</div><div className="kpi-value">{avgResp}s</div><div className="kpi-sub">alert → acknowledgement</div></div>
      </div>

      <div className="report-grid">
        <section className="panel span-2">
          <div className="panel-head"><h3>Alarms per day by outcome</h3></div>
          <StackedBars data={daily} />
          <ul className="legend inline">{OUT.map(([k, c]) => <li key={k}><i className="dot" style={{ background: c }} />{k}</li>)}</ul>
        </section>
        <section className="panel">
          <div className="panel-head"><h3>False alarms suppressed by AI</h3></div>
          <Donut parts={sup} />
        </section>
        <section className="panel span-2">
          <div className="panel-head"><h3>Time-of-day pattern</h3></div>
          <div className="hours">
            {byHour.map((v, h) => (
              <div key={h} className="hour" title={`${h}:00 · ${v}`}>
                <i style={{ height: `${(v / maxH) * 100}%`, background: h < 6 || h >= 19 ? '#6366f1' : '#38bdf8' }} />
                <span>{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>
              </div>
            ))}
          </div>
          <p className="muted small">Night hours (19:00–06:00) are shown in indigo.</p>
        </section>
        <section className="panel">
          <div className="panel-head"><h3>Alarms by sector</h3></div>
          <HBars rows={byZone} />
        </section>
      </div>
    </div>
  );
}
