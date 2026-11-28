import { useEffect, useRef, useState } from 'react';
import { engine } from '../sim/engine';
import { renderScene } from '../render/scene';
import Icon from './Icon';

export default function ClipPlayer({ alert }) {
  const ref = useRef(null);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const clip = alert.clip;
  const n = clip ? (clip.images ? clip.images.length : clip.frames.length) : 0;
  const fps = clip?.fps || 10;

  useEffect(() => { setI(0); setPlaying(true); }, [alert.id]);

  useEffect(() => {
    if (!clip || !playing) return undefined;
    const id = setInterval(() => setI((v) => (v + 1) % n), 1000 / fps);
    return () => clearInterval(id);
  }, [clip, playing, n, fps]);

  useEffect(() => {
    const c = ref.current;
    if (!c || !clip || clip.images) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth || 640;
    const W = Math.round(w * dpr), H = Math.round(((w * 9) / 16) * dpr);
    if (c.width !== W) { c.width = W; c.height = H; }
    const f = clip.frames[Math.min(i, clip.frames.length - 1)];
    if (!f) return;
    const s = engine.scene(alert.camId);
    renderScene(c.getContext('2d'), c.width, c.height, s.cam, s.def, f.ents, clip.rules, alert.env, f.t, {});
  }, [i, clip, alert]);

  if (!clip) {
    return (
      <div className="clip-pending">
        {alert.snapshot && <img src={alert.snapshot} alt="Event snapshot" />}
        <div className="clip-pending-msg"><span className="spinner" /> Recording post-event clip…</div>
      </div>
    );
  }
  const rel = (i - clip.trigger) / fps;
  return (
    <div className="clip">
      {clip.images ? <img className="feed" src={clip.images[Math.min(i, n - 1)]} alt="Clip frame" /> : <canvas ref={ref} className="feed" />}
      <div className="clip-controls">
        <button className="btn icon-btn" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <div className="scrub">
          <input type="range" min={0} max={n - 1} value={i} onChange={(e) => { setPlaying(false); setI(+e.target.value); }} aria-label="Clip position" />
          <span className="trigger-mark" style={{ left: `${(clip.trigger / Math.max(1, n - 1)) * 100}%` }} title="Alert trigger" />
        </div>
        <span className={`mono ${rel >= 0 ? 'text-danger' : ''}`}>T{rel >= 0 ? '+' : ''}{rel.toFixed(1)}s</span>
      </div>
    </div>
  );
}
