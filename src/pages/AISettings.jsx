import { engine } from '../sim/engine';
import { useEngine } from '../hooks';

const FILTERS = [
  ['animal', 'Animals and birds', 'Dogs, cattle, monkeys and birds crossing virtual lines are classified and ignored.'],
  ['vegetation', 'Vegetation movement', 'Bushes and trees swaying in the wind are ignored.'],
  ['shadow', 'Shadows and lighting changes', 'Cloud shadows, headlights and IR switch-over are ignored.'],
  ['weather', 'Rain and fog', 'Motion from rain streaks and drifting fog is ignored.'],
];

const TUNING_LOG = [
  ['Week 1', 'Baseline model deployed on all 300 cameras', 'Site footage collected per sector'],
  ['Week 2', 'Retrained with site footage (fence lines, IR night clips)', 'False alarms reduced by about 60%'],
  ['Week 3', 'Per-camera sensitivity tuned for runway and ASP', 'Detection range on distant subjects improved'],
  ['Week 4', 'Monsoon and fog augmentation, handover to operators', 'Operators trained and model frozen'],
];

export default function AISettings() {
  const eng = useEngine();
  const s = eng.settings;
  const st = eng.stats;
  return (
    <div className="page ai-page">
      <div className="ai-grid">
        <section className="panel">
          <div className="panel-head"><h3>AI analytics engine</h3><span className="badge st-online">running</span></div>
          <dl className="kv">
            <dt>Model</dt><dd>PIDS human-detection model v2.4 (tuned on site footage)</dd>
            <dt>Classes</dt><dd>Person · vehicle · animal · bird</dd>
            <dt>Runtime</dt><dd>NVIDIA RTX 6000 Ada · FP16 · batched</dd>
            <dt>Streams</dt><dd>{eng.servers.ai.m.streams} cameras · 5 fps analysis each</dd>
            <dt>Latency</dt><dd>{Math.round(eng.servers.ai.m.inferMs)} ms per frame (avg)</dd>
            <dt>Session</dt><dd>{st.humans} human rule hits · {st.missed} below threshold</dd>
          </dl>
        </section>

        <section className="panel">
          <div className="panel-head"><h3>Detection sensitivity</h3></div>
          <label className="slider">
            <span>Confidence threshold: <b className="mono">{Math.round(s.threshold * 100)}%</b></span>
            <input type="range" min={0.3} max={0.95} step={0.01} value={s.threshold} onChange={(e) => engine.update({ threshold: +e.target.value })} />
          </label>
          <p className="muted small">A lower threshold catches more intrusions but may raise more alarms. A higher one is stricter. In fog, confidence drops by about 8%, at night by about 3%. Try setting the threshold above 90% with fog switched on to see detections get missed.</p>
          <div className="panel-head mt"><h3>Alerting</h3></div>
          <label className="check"><input type="checkbox" checked={s.armed} onChange={(e) => engine.update({ armed: e.target.checked })} /> System armed</label>
          <label className="check"><input type="checkbox" checked={s.sound} onChange={(e) => engine.update({ sound: e.target.checked })} /> Audio siren on alert</label>
          <label className="check"><input type="checkbox" checked={s.autoPopup} onChange={(e) => engine.update({ autoPopup: e.target.checked })} /> Pop up the alerting camera automatically</label>
          <label className="check"><input type="checkbox" checked={s.simPopup} onChange={(e) => engine.update({ simPopup: e.target.checked })} /> Siren and popup for simulated (animated) camera alerts</label>
          <label className="check"><input type="checkbox" checked={s.simRandom} onChange={(e) => engine.update({ simRandom: e.target.checked })} /> Random background intrusions on simulated cameras</label>
        </section>

        <section className="panel span-2">
          <div className="panel-head"><h3>False-alarm filters</h3></div>
          <p className="muted small">Turn a filter off to see what the operator would face without AI classification. Every non-human motion event of that type will then raise an alarm.</p>
          <div className="filters">
            {FILTERS.map(([k, name, desc]) => (
              <label key={k} className={`filter-card ${s.filters[k] ? 'on' : 'off'}`}>
                <input type="checkbox" checked={s.filters[k]} onChange={(e) => engine.setFilter(k, e.target.checked)} />
                <div>
                  <b>{name}</b>
                  <div className="muted small">{desc}</div>
                  <div className="mono small mt-s">{st.suppressed[k]} suppressed this session</div>
                </div>
              </label>
            ))}
          </div>
        </section>

        <section className="panel span-2">
          <div className="panel-head"><h3>On-site AI model optimisation (1 month, sample plan)</h3></div>
          <ol className="timeline">
            {TUNING_LOG.map(([w, a, b]) => <li key={w}><b>{w}</b><div>{a}</div><div className="muted small">{b}</div></li>)}
          </ol>
        </section>
      </div>
    </div>
  );
}
