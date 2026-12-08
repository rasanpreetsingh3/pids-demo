import { useCallback, useEffect, useState } from 'react';
import { engine } from './sim/engine';
import { zoneById } from './sim/layout';
import { useEngine } from './hooks';
import { playSiren, unlockAudio } from './audio';
import { fmtTime } from './render/scene';
import Icon from './components/Icon';
import CameraFeed from './components/CameraFeed';
import Dashboard from './pages/Dashboard';
import LiveView from './pages/LiveView';
import MapPage from './pages/MapPage';
import AlertsPage from './pages/AlertsPage';
import ZoneConfig from './pages/ZoneConfig';
import Reports from './pages/Reports';
import Health from './pages/Health';
import AISettings from './pages/AISettings';
import VideoAI from './pages/VideoAI';

const PAGES = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', C: Dashboard },
  { id: 'live', label: 'Live Monitoring', icon: 'live', C: LiveView },
  { id: 'video', label: 'Real Video AI', icon: 'play', C: VideoAI },
  { id: 'map', label: 'Station Map', icon: 'map', C: MapPage },
  { id: 'alerts', label: 'Alerts & Evidence', icon: 'alerts', C: AlertsPage },
  { id: 'zones', label: 'Zone Configuration', icon: 'zones', C: ZoneConfig },
  { id: 'reports', label: 'Reports', icon: 'reports', C: Reports },
  { id: 'health', label: 'System Health', icon: 'health', C: Health },
  { id: 'ai', label: 'AI Settings', icon: 'ai', C: AISettings },
];

function parseHash() {
  const h = window.location.hash.replace(/^#\/?/, '');
  const [page, qs] = h.split('?');
  const params = Object.fromEntries(new URLSearchParams(qs || ''));
  return { page: PAGES.some((p) => p.id === page) ? page : 'dashboard', params };
}

function Clock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return <span className="clock mono">{fmtTime(now)}</span>;
}

function AlertPopup({ alert, onClose, nav }) {
  const eng = useEngine();
  const a = eng.getAlert(alert.id) || alert;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal alert-modal ${a.falseAlarm ? 'false' : ''}`} onClick={(e) => e.stopPropagation()} role="alertdialog" aria-labelledby="popup-title">
        <div className="alert-modal-head">
          <Icon name="warn" size={22} />
          <h2 id="popup-title">{a.falseAlarm ? 'UNFILTERED MOTION ALERT' : 'PERIMETER INTRUSION DETECTED'}</h2>
          {a.source === 'drill' && <span className="badge info">DEMO</span>}
          {a.source === 'video' && <span className="badge st-online">REAL VIDEO AI</span>}
          <button className="btn icon-btn ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="alert-modal-body">
          <div className="alert-modal-feed">
            {a.source === 'video' ? (
              <>
                <div className="label">AI SNAPSHOT — {a.camId}</div>
                <img src={a.snapshot} alt="Event snapshot" className="snap" />
              </>
            ) : (
              <>
                <div className="label">LIVE — {a.camId}</div>
                <CameraFeed camId={a.camId} fps={24} />
              </>
            )}
          </div>
          <div className="alert-modal-info">
            {a.snapshot && a.source !== 'video' && <img src={a.snapshot} alt="Event snapshot" className="snap" />}
            <dl className="kv">
              <dt>Alert</dt><dd className="mono">{a.id}</dd>
              <dt>Time</dt><dd className="mono">{fmtTime(a.time)}</dd>
              <dt>Camera</dt><dd>{a.camId} · {a.camName}</dd>
              <dt>Sector</dt><dd>{zoneById[a.zone].name}</dd>
              <dt>Rule</dt><dd>{a.ruleName}</dd>
              <dt>Detected</dt><dd>{a.cls} · {Math.round(a.conf * 100)}%</dd>
              <dt>Status</dt><dd><span className={`badge ${a.status}`}>{a.status === 'new' ? 'NEW' : a.status === 'ack' ? 'ACKNOWLEDGED' : 'RESOLVED'}</span></dd>
            </dl>
          </div>
        </div>
        <div className="modal-actions">
          {a.status === 'new' && <button className="btn danger" onClick={() => engine.acknowledge(a.id)}>Acknowledge</button>}
          <button className="btn" onClick={() => { nav('alerts', { id: a.id }); onClose(); }}>Open evidence</button>
          <button className="btn" onClick={() => { nav('map', { cam: a.camId }); onClose(); }}>Show on map</button>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const eng = useEngine();
  const [route, setRoute] = useState(parseHash);
  const [menuOpen, setMenuOpen] = useState(false);
  const [popup, setPopup] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('pids_theme') || 'light');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('pids_theme', theme);
  }, [theme]);

  useEffect(() => {
    engine.start();
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock);
    const off = engine.onAlert((a) => {
      if (a.source !== 'video' && !engine.settings.simPopup) return;
      if (engine.settings.sound) playSiren();
      if (engine.settings.autoPopup) setPopup((p) => p || a);
    });
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('pointerdown', unlock); off(); };
  }, []);

  const nav = useCallback((page, params = {}) => {
    const qs = new URLSearchParams(params).toString();
    window.location.hash = `/${page}${qs ? `?${qs}` : ''}`;
    setMenuOpen(false);
  }, []);

  const s = eng.settings;
  const newAlerts = eng.alerts.filter((a) => a.status === 'new');
  const Page = PAGES.find((p) => p.id === route.page).C;

  return (
    <div className={`app ${menuOpen ? 'menu-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <Icon name="shield" size={30} className="brand-icon" />
          <div>
            <div className="brand-title">AI-PIDS</div>
            <div className="brand-sub">Air Force Station Sulur</div>
          </div>
        </div>
        <nav>
          {PAGES.map((p) => (
            <a key={p.id} href={`#/${p.id}`} className={route.page === p.id ? 'active' : ''} onClick={() => setMenuOpen(false)}>
              <Icon name={p.icon} />
              <span>{p.label}</span>
              {p.id === 'alerts' && newAlerts.length > 0 && <span className="count">{newAlerts.length}</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="demo-tag">DEMO · SIMULATED DATA</div>
          <div className="muted small">300 of 329 cameras under AI · 18 NVRs</div>
          <div className="muted small">Logged in: {s.operator}</div>
        </div>
      </aside>
      <div className="scrim" onClick={() => setMenuOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="btn icon-btn ghost hamburger" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
          <h1 className="page-title">{PAGES.find((p) => p.id === route.page).label}</h1>
          <Clock />
          <div className="top-controls">
            <button className={`chip ${s.armed ? 'armed' : 'disarmed'}`} onClick={() => engine.update({ armed: !s.armed })} title="Arm / disarm alerting">
              <span className="led" />{s.armed ? 'ARMED' : 'DISARMED'}
            </button>
            <label className="select-chip" title="Day / night (IR) mode">
              <span>Mode</span>
              <select value={s.dayMode} onChange={(e) => engine.update({ dayMode: e.target.value })}>
                <option value="auto">Auto ({eng.envNow.night ? 'Night' : 'Day'})</option>
                <option value="day">Day</option>
                <option value="night">Night (IR)</option>
              </select>
            </label>
            <label className="select-chip" title="Simulated weather">
              <span>Weather</span>
              <select value={s.weather} onChange={(e) => engine.update({ weather: e.target.value })}>
                <option value="clear">Clear</option>
                <option value="rain">Rain</option>
                <option value="fog">Fog</option>
              </select>
            </label>
            <button className="btn icon-btn ghost" onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))} aria-label="Toggle light/dark theme" title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}>
              <Icon name={theme === 'light' ? 'moon' : 'sun'} />
            </button>
            <button className="btn icon-btn ghost" onClick={() => { unlockAudio(); engine.update({ sound: !s.sound }); }} aria-label="Toggle sound" title="Audio alerts">
              <Icon name={s.sound ? 'sound' : 'mute'} />
            </button>
            <button className="btn danger-outline" onClick={() => { unlockAudio(); const id = engine.simulateIntrusion(route.params.cam); if (!['live', 'zones', 'video'].includes(route.page)) nav('live', { cam: id }); }} title="Spawn an intruder on a random (or the selected) camera">
              <Icon name="target" /> <span className="hide-sm">Simulate intrusion</span>
            </button>
            <button className="btn icon-btn ghost bell" onClick={() => nav('alerts')} aria-label="Open alerts">
              <Icon name="alerts" />{newAlerts.length > 0 && <span className="count">{newAlerts.length}</span>}
            </button>
          </div>
        </header>

        {newAlerts.length > 0 && (
          <div className="alert-banner" role="alert">
            <Icon name="warn" />
            <span className="grow">
              <b>{newAlerts.length} unacknowledged alert{newAlerts.length > 1 ? 's' : ''}</b>
              <span className="hide-sm"> — latest: {newAlerts[0].camId} {newAlerts[0].camName} · {newAlerts[0].ruleName} · {fmtTime(newAlerts[0].time, false)}</span>
            </span>
            <button className="btn small" onClick={() => nav('alerts', { id: newAlerts[0].id })}>View</button>
            <button className="btn small" onClick={() => engine.acknowledgeAll()}>Acknowledge all</button>
          </div>
        )}

        <main className="content">
          <Page nav={nav} params={route.params} />
        </main>
      </div>

      {popup && <AlertPopup alert={popup} nav={nav} onClose={() => setPopup(null)} />}
    </div>
  );
}
