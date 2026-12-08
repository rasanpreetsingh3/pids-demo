import { useEffect, useRef, useState } from 'react';
import { engine, pointInPoly, segIntersect, side } from '../sim/engine';
import { zoneById } from '../sim/layout';
import { drawRules, fmtTime } from '../render/scene';
import { useEngine } from '../hooks';
import { loadDetector, Tracker, CLASS_GROUP, parseYouTubeId } from '../ai/detector';
import { loadYolo } from '../ai/yolo';

const YOLO_FILES = ['yolo11m.onnx', 'yolov8m.onnx', 'yolox_m.onnx'];
import Icon from '../components/Icon';

const CLIP_FPS = 5;
const CLIP_PRE = 20;
const CLIP_POST = 20;
// rAF pauses in background tabs; use a timer then so live monitoring continues.
const nextFrame = () => new Promise((r) => (document.hidden ? setTimeout(r, 60) : requestAnimationFrame(() => r())));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const DEFAULT_RULES = () => [{ id: engine.newRuleId(), type: 'line', name: 'Virtual Tripwire', points: [[0.05, 0.7], [0.95, 0.7]], direction: 'both', enabled: true }];

function boxStyle(t) {
  const pct = `${Math.round(t.score * 100)}%`;
  if (t.group === 'human') return t.viol ? ['#ef4444', `INTRUDER ${pct}`, false] : ['#f59e0b', `PERSON ${pct}`, false];
  if (t.group === 'vehicle') return ['#38bdf8', `${t.cls.toUpperCase()} · IGNORED`, true];
  return t.viol ? ['#ef4444', `${t.cls.toUpperCase()} · ALERT (UNFILTERED)`, false] : ['#22c55e', `${t.cls.toUpperCase()} · FILTERED`, true];
}

export default function VideoAI() {
  const eng = useEngine();
  const [source, setSource] = useState('ipcam');
  const [ytInput, setYtInput] = useState('');
  const [ytId, setYtId] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [camUrl, setCamUrl] = useState(() => localStorage.getItem('pids_cam_url') || '');
  const [camSrc, setCamSrc] = useState('');
  const [camId, setCamId] = useState('CAM-012');
  const [running, setRunning] = useState(false);
  const [modelState, setModelState] = useState('idle');
  const [err, setErr] = useState('');
  const [stats, setStats] = useState({ fps: 0, ms: 0, human: 0, animal: 0, vehicle: 0, backend: '' });
  const [rules, setRules] = useState(DEFAULT_RULES);
  const [tool, setTool] = useState('none');
  const [draft, setDraft] = useState([]);
  const [anchor, setAnchor] = useState('auto');
  const [modelSel, setModelSel] = useState('coco');
  const [yoloFile, setYoloFile] = useState(null);
  const modelCache = useRef({});

  useEffect(() => {
    if (!navigator.gpu) return;
    let alive = true;
    (async () => {
      for (const f of YOLO_FILES) {
        try {
          const r = await fetch(`/models/yolo/${f}`, { method: 'HEAD' });
          if (r.ok && !(r.headers.get('content-type') || '').includes('text/html')) {
            if (alive) setModelSel('yolo');
            break;
          }
        } catch { /* ignore */ }
      }
    })();
    return () => { alive = false; };
  }, []);

  const srcVideoRef = useRef(null);
  const imgRef = useRef(null);
  const capVideoRef = useRef(null);
  const iframeWrapRef = useRef(null);
  const aiCanvasRef = useRef(null);
  const frameCanvasRef = useRef(null);
  const streamRef = useRef(null);
  const runningRef = useRef(false);
  const trackerRef = useRef(new Tracker());
  const clipBufRef = useRef([]);
  const pendingRef = useRef([]);
  const lastClipRef = useRef(0);
  const hasFrameRef = useRef(false);
  const cursorRef = useRef(null);
  const live = useRef({});
  live.current = { rules, draft, tool, camId, anchor };

  const cam = eng.camById.get(camId);

  // ---------- rendering ----------
  const render = (tracks = []) => {
    const c = aiCanvasRef.current;
    if (!c) return;
    const fc = frameCanvasRef.current;
    const W = hasFrameRef.current ? fc.width : 640;
    const H = hasFrameRef.current ? fc.height : 360;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    if (hasFrameRef.current) ctx.drawImage(fc, 0, 0);
    else {
      ctx.fillStyle = '#05080b'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#64748b'; ctx.font = '600 16px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('Choose a source and press "Start AI analysis"', W / 2, H / 2); ctx.textAlign = 'left';
    }
    const { rules: rs, draft: dr, tool: tl, camId: cid } = live.current;
    drawRules(ctx, W, H, rs);
    for (const t of tracks) {
      if (!t.seen) continue;
      const [color, label, dashed] = boxStyle(t);
      const [x, y, w, h] = [t.box[0] * W, t.box[1] * H, t.box[2] * W, t.box[3] * H];
      ctx.save();
      if (t.group !== 'vehicle' && t.trail.length > 1) {
        ctx.strokeStyle = color; ctx.globalAlpha = 0.6; ctx.lineWidth = 2;
        ctx.beginPath(); t.trail.forEach(([fx, fy], i) => (i ? ctx.lineTo(fx * W, fy * H) : ctx.moveTo(fx * W, fy * H))); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = color; ctx.lineWidth = t.viol ? 3 : 2;
      if (dashed) ctx.setLineDash([6, 4]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
      ctx.font = '600 12px ui-monospace, Menlo, monospace';
      const tw = ctx.measureText(`#${t.id} ${label}`).width + 8;
      const ly = y - 18 < 0 ? y + h + 2 : y - 18;
      ctx.fillStyle = color; ctx.fillRect(x, ly, tw, 16);
      ctx.fillStyle = '#0b0f14'; ctx.fillText(`#${t.id} ${label}`, x + 4, ly + 12);
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(t.foot[0] * W, t.foot[1] * H, 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (dr.length) {
      ctx.save();
      ctx.strokeStyle = tl === 'line' ? '#facc15' : '#f87171'; ctx.fillStyle = ctx.strokeStyle;
      ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
      ctx.beginPath(); dr.forEach(([px, py], i) => (i ? ctx.lineTo(px * W, py * H) : ctx.moveTo(px * W, py * H)));
      if (cursorRef.current) ctx.lineTo(cursorRef.current[0] * W, cursorRef.current[1] * H);
      ctx.stroke();
      for (const [px, py] of dr) { ctx.beginPath(); ctx.arc(px * W, py * H, 4, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    ctx.font = '600 12px ui-monospace, Menlo, monospace';
    const osd = `${cid} · ${fmtTime(Date.now())} · ${runningRef.current ? 'LIVE AI' : 'IDLE'}`;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(4, 4, ctx.measureText(osd).width + 10, 20);
    ctx.fillStyle = runningRef.current ? '#a7f3d0' : '#cbd5e1'; ctx.fillText(osd, 9, 18);
  };

  useEffect(() => { if (!runningRef.current) render(); });

  // ---------- rule evaluation ----------
  const evaluate = (tracks) => {
    const s = engine.settings;
    const hits = [];
    for (const t of tracks) {
      if (!t.seen || t.hits < 2 || t.group === 'vehicle') continue;
      for (const rule of live.current.rules) {
        if (!rule.enabled) continue;
        let trig = false;
        if (rule.type === 'line') {
          const [a, b] = rule.points;
          if (t.prevFoot && segIntersect(t.prevFoot, t.foot, a, b)) {
            const s0 = side(a, b, t.prevFoot);
            trig = rule.direction === 'both' || (rule.direction === 'forward' && s0 < 0) || (rule.direction === 'reverse' && s0 > 0);
          }
        } else {
          const ins = pointInPoly(t.foot[0], t.foot[1], rule.points);
          if (ins && !t.inside[rule.id]) trig = true;
          t.inside[rule.id] = ins;
        }
        if (!trig || t.alerted.has(rule.id)) continue;
        t.alerted.add(rule.id);
        if (t.group === 'human') {
          if (t.score < s.threshold) { engine.stats.missed++; continue; }
          if (!s.armed) continue;
          t.viol = true;
          hits.push({ t, rule, cls: 'Human', falseAlarm: false });
        } else if (s.filters.animal) {
          engine.stats.suppressed.animal++;
          engine.logSuppressed(engine.camById.get(live.current.camId), 'animal', `${t.cls} crossed "${rule.name}" (real video)`);
        } else if (s.armed) {
          t.viol = true;
          hits.push({ t, rule, cls: `Animal (${t.cls})`, falseAlarm: true });
        }
      }
    }
    return hits;
  };

  const recordClipFrame = (now) => {
    if (now - lastClipRef.current < 1000 / CLIP_FPS) return;
    lastClipRef.current = now;
    const src = aiCanvasRef.current;
    const small = document.createElement('canvas');
    small.width = 384; small.height = Math.round((384 * src.height) / src.width);
    small.getContext('2d').drawImage(src, 0, 0, small.width, small.height);
    const img = small.toDataURL('image/jpeg', 0.7);
    clipBufRef.current.push(img);
    if (clipBufRef.current.length > CLIP_PRE) clipBufRef.current.shift();
    for (const p of pendingRef.current) {
      p.images.push(img);
      if (--p.remaining <= 0) engine.attachClip(p.id, { images: p.images, trigger: p.trigger, fps: CLIP_FPS });
    }
    pendingRef.current = pendingRef.current.filter((p) => p.remaining > 0);
  };

  // ---------- pipeline ----------
  const loop = async (model, video, crop) => {
    const fc = frameCanvasRef.current || (frameCanvasRef.current = document.createElement('canvas'));
    let frames = 0, t0 = performance.now(), msSum = 0;
    while (runningRef.current) {
      const vw = video.videoWidth || video.naturalWidth || 0;
      const vh = video.videoHeight || video.naturalHeight || 0;
      if (!vw || (video.readyState !== undefined && video.readyState < 2)) { await nextFrame(); continue; }
      const [sx, sy, sw, sh] = crop ? crop(video) : [0, 0, vw, vh];
      if (sw <= 0 || sh <= 0) { await nextFrame(); continue; }
      const W = 640, H = Math.max(1, Math.round((640 * sh) / sw));
      if (fc.width !== W || fc.height !== H) { fc.width = W; fc.height = H; }
      fc.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, W, H);
      hasFrameRef.current = true;
      const s = performance.now();
      const preds = await model.detect(fc, 25, 0.3);
      msSum += performance.now() - s;
      if (!runningRef.current) break;
      const now = Date.now();
      const dets = preds
        .filter((p) => CLASS_GROUP[p.class])
        .map((p) => ({ group: CLASS_GROUP[p.class], cls: p.class, score: p.score, box: [p.bbox[0] / W, p.bbox[1] / H, p.bbox[2] / W, p.bbox[3] / H] }));
      const tracks = trackerRef.current.update(dets, now, live.current.anchor);
      const hits = evaluate(tracks);
      render(tracks);
      if (hits.length) {
        const snapshot = aiCanvasRef.current.toDataURL('image/jpeg', 0.85);
        for (const h of hits) {
          const a = engine.raiseVideoAlert({ camId: live.current.camId, ruleId: h.rule.id, ruleName: h.rule.name, ruleType: h.rule.type, cls: h.cls, conf: h.t.score, falseAlarm: h.falseAlarm, snapshot });
          pendingRef.current.push({ id: a.id, images: [...clipBufRef.current], trigger: clipBufRef.current.length, remaining: CLIP_POST });
        }
      }
      recordClipFrame(now);
      frames++;
      if (performance.now() - t0 > 1000) {
        const seen = tracks.filter((t) => t.seen);
        setStats((st) => ({ ...st, fps: frames / ((performance.now() - t0) / 1000), ms: msSum / frames, human: seen.filter((t) => t.group === 'human').length, animal: seen.filter((t) => t.group === 'animal').length, vehicle: seen.filter((t) => t.group === 'vehicle').length }));
        frames = 0; msSum = 0; t0 = performance.now();
      }
      await nextFrame();
    }
  };

  const stop = () => {
    runningRef.current = false;
    setRunning(false);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (capVideoRef.current) capVideoRef.current.srcObject = null;
    if (source === 'webcam' && srcVideoRef.current) srcVideoRef.current.srcObject = null;
    trackerRef.current = new Tracker();
    setTimeout(() => render(), 0);
  };

  const loadSelected = async () => {
    if (modelSel === 'coco') {
      const d = await loadDetector();
      return { model: d.model, backend: d.backend, name: 'COCO-SSD MobileNetV2' };
    }
    let src, label;
    if (yoloFile) {
      src = new Uint8Array(await yoloFile.arrayBuffer());
      label = yoloFile.name;
    } else {
      for (const f of YOLO_FILES) {
        const r = await fetch(`/models/yolo/${f}`, { method: 'HEAD' });
        if (r.ok && !(r.headers.get('content-type') || '').includes('text/html')) { src = `/models/yolo/${f}`; label = f; break; }
      }
    }
    if (!src) throw new Error(`no YOLO model found. Click "Load .onnx" or put ${YOLO_FILES.join(' / ')} in public/models/yolo/`);
    const key = `${label}:${yoloFile?.size || ''}`;
    if (!modelCache.current[key]) modelCache.current[key] = loadYolo(src, label);
    try { return await modelCache.current[key]; } catch (e) { delete modelCache.current[key]; throw e; }
  };

  const start = async () => {
    setErr('');
    setModelState('loading');
    let det;
    try {
      det = await loadSelected();
      setModelState('ready');
      setStats((st) => ({ ...st, backend: `${det.name} · ${det.backend}` }));
    } catch (e) {
      setModelState('error');
      setErr(`Could not load the AI model: ${e.message}`);
      return;
    }
    try {
      let video, crop = null;
      if (source === 'youtube') {
        if (!ytId) { setErr('Load a YouTube video first.'); return; }
        if (!navigator.mediaDevices?.getDisplayMedia) { setErr('Screen capture is not supported in this browser. Use Google Chrome or Microsoft Edge.'); return; }
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: 'browser', frameRate: 15 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include',
        });
        streamRef.current = stream;
        const [track] = stream.getVideoTracks();
        track.addEventListener('ended', stop);
        let cropped = false;
        if (window.CropTarget && track.cropTo) {
          try { await track.cropTo(await window.CropTarget.fromElement(iframeWrapRef.current)); cropped = true; } catch { /* fall back to manual crop */ }
        }
        if (!cropped) {
          crop = (v) => {
            const r = iframeWrapRef.current.getBoundingClientRect();
            const kx = v.videoWidth / window.innerWidth, ky = v.videoHeight / window.innerHeight;
            return [r.left * kx, r.top * ky, r.width * kx, r.height * ky];
          };
        }
        video = capVideoRef.current;
        video.srcObject = stream;
        await video.play();
      } else if (source === 'ipcam') {
        const v = camUrl.trim();
        if (!camSrc) {
          if (!/^(https?|rtsp):\/\//i.test(v)) { setErr('Enter a valid camera URL starting with http://, https:// or rtsp:// first.'); return; }
          localStorage.setItem('pids_cam_url', v);
          setCamSrc(`/camproxy?url=${encodeURIComponent(v)}&t=${Date.now()}`);
          await new Promise((r) => setTimeout(r, 50));
        }
        video = imgRef.current;
        for (let i = 0; i < 150 && !(video?.naturalWidth > 0); i++) await new Promise((r) => setTimeout(r, 100));
        if (!(video?.naturalWidth > 0)) { setErr('No picture from the camera yet. Check the URL, LAN connection, credentials, or close any player holding the only stream slot.'); return; }
      } else if (source === 'webcam') {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
        streamRef.current = stream;
        video = srcVideoRef.current;
        video.srcObject = stream;
        await video.play();
      } else {
        if (!fileUrl) { setErr('Choose a video file first.'); return; }
        video = srcVideoRef.current;
        await video.play();
      }
      trackerRef.current = new Tracker();
      clipBufRef.current = [];
      runningRef.current = true;
      setRunning(true);
      loop(det.model, video, crop).catch((e) => { setErr(`Analysis stopped: ${e.message}`); stop(); });
    } catch (e) {
      stop();
      setErr(e.name === 'NotAllowedError' ? 'Permission was denied. Allow screen/tab sharing (YouTube) or camera access (webcam) and try again.' : e.message);
    }
  };

  useEffect(() => () => { runningRef.current = false; streamRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);

  const switchSource = (s) => { if (running) stop(); setSource(s); hasFrameRef.current = false; setErr(''); };

  // ---------- rule editing on the AI view ----------
  const norm = (e) => {
    const r = aiCanvasRef.current.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const addRule = (rule) => { setRules((rs) => [...rs, rule]); setDraft([]); setTool('none'); };
  const closeZone = (pts) => {
    const clean = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 0.01);
    if (clean.length >= 3) addRule({ id: engine.newRuleId(), type: 'zone', name: `Restricted Zone ${rules.filter((r) => r.type === 'zone').length + 1}`, points: clean, enabled: true });
  };
  const onPointerDown = (e) => {
    const p = norm(e);
    if (tool === 'line') {
      if (!draft.length) setDraft([p]);
      else if (dist(p, draft[0]) > 0.02) addRule({ id: engine.newRuleId(), type: 'line', name: `Tripwire ${rules.filter((r) => r.type === 'line').length + 1}`, points: [draft[0], p], direction: 'both', enabled: true });
    } else if (tool === 'zone') {
      if (draft.length >= 3 && dist(p, draft[0]) < 0.03) closeZone(draft);
      else setDraft([...draft, p]);
    }
  };
  const onPointerMove = (e) => { cursorRef.current = norm(e); if (!runningRef.current && draft.length) render(); };
  const updateRule = (id, patch) => setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <div className="page video-ai">
      <div className="toolbar">
        <div className="seg">
          <button className={source === 'youtube' ? 'on' : ''} onClick={() => switchSource('youtube')}>YouTube</button>
          <button className={source === 'file' ? 'on' : ''} onClick={() => switchSource('file')}>Video file</button>
          <button className={source === 'webcam' ? 'on' : ''} onClick={() => switchSource('webcam')}>Webcam</button>
          <button className={source === 'ipcam' ? 'on' : ''} onClick={() => switchSource('ipcam')}>IP Camera (Wi-Fi/LAN)</button>
        </div>
        <label className="select-chip">
          <span>Report as</span>
          <select value={camId} onChange={(e) => setCamId(e.target.value)} aria-label="Report alerts as camera">
            {eng.pidsCams.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name}</option>)}
          </select>
        </label>
        <div className="grow" />
        <label className="select-chip" title="Detection model">
          <span>Model</span>
          <select value={modelSel} disabled={running} onChange={(e) => { setModelSel(e.target.value); setModelState('idle'); }} aria-label="Detection model">
            <option value="coco">COCO-SSD (fast, bundled)</option>
            <option value="yolo">YOLO medium (ONNX, more accurate)</option>
          </select>
        </label>
        {modelSel === 'yolo' && (
          <label className="btn small" title="Load a YOLOv8m / YOLO11m / YOLOX-m .onnx file from disk">
            {yoloFile ? yoloFile.name : 'Load .onnx'}
            <input type="file" accept=".onnx" hidden disabled={running} onChange={(e) => { const f = e.target.files?.[0]; if (f) { setYoloFile(f); setModelState('idle'); } }} />
          </label>
        )}
        <span className={`badge ${modelState === 'ready' ? 'st-online' : modelState === 'error' ? 'new' : 'muted'}`}>
          {modelState === 'loading' ? 'Loading model…' : modelState === 'ready' ? `Model ready (${stats.backend})` : modelState === 'error' ? 'Model error' : 'Model not loaded'}
        </span>
        {running
          ? <button className="btn danger" onClick={stop}>Stop analysis</button>
          : <button className="btn primary" onClick={start} disabled={modelState === 'loading'}><Icon name="play" /> Start AI analysis</button>}
      </div>

      {err && <div className="error-box"><Icon name="warn" /> {err}</div>}

      <div className="video-grid-2">
        <section className="panel">
          <div className="panel-head"><h3>Source</h3><span className="muted small">{source === 'youtube' ? 'Embedded YouTube player' : source === 'file' ? fileName || 'Local file' : source === 'ipcam' ? 'Live IP camera' : 'Webcam'}</span></div>
          {source === 'ipcam' && (
            <>
              <form className="row gap mb" onSubmit={(e) => {
                e.preventDefault();
                const v = camUrl.trim();
                if (!/^(https?|rtsp):\/\//i.test(v)) { setErr('Camera URL must start with http://, https:// or rtsp://'); return; }
                setErr('');
                hasFrameRef.current = false;
                localStorage.setItem('pids_cam_url', v);
                setCamSrc(`/camproxy?url=${encodeURIComponent(v)}&t=${Date.now()}`);
              }}>
                <input className="grow" placeholder="http://192.168.1.50:8080/video  or  rtsp://user:pass@192.168.1.64:554/…" value={camUrl} onChange={(e) => setCamUrl(e.target.value)} aria-label="Camera URL" />
                <button className="btn" type="submit">Connect</button>
              </form>
              {camSrc
                ? <img ref={imgRef} src={camSrc} className="src-video" alt="Live IP camera" onError={async () => {
                  let msg = 'Could not load the camera stream. Check the IP address, port, path and LAN connection.';
                  try {
                    const r = await fetch(camSrc, { signal: AbortSignal.timeout(3000) });
                    if (!r.ok) { const t = await r.text(); if (t) msg = t; }
                  } catch { /* keep fallback */ }
                  setErr(msg);
                }} />
                : <div className="yt-empty">Enter the camera's stream URL and click Connect</div>}
              <ul className="muted small mt ip-help">
                <li><b>Phone as camera:</b> install an IP-camera app such as “IP Webcam” (Android) on the same Wi-Fi → <code>http://&lt;phone-ip&gt;:8080/video</code></li>
                <li><b>Hikvision / Tyco / ONVIF (RTSP):</b> <code>rtsp://user:pass@&lt;ip&gt;:554/Streaming/Channels/102</code> (sub-stream; path varies by make)</li>
                <li><b>Generic MJPEG camera:</b> <code>http://&lt;ip&gt;/mjpeg</code> or <code>http://&lt;ip&gt;/video.cgi</code></li>
                <li>Only private LAN addresses (192.168.x, 10.x, 172.16–31.x) are allowed.</li>
              </ul>
            </>
          )}
          {source === 'youtube' && (
            <>
              <form className="row gap mb" onSubmit={(e) => { e.preventDefault(); const id = parseYouTubeId(ytInput); if (id) { setYtId(id); setErr(''); } else setErr('That does not look like a YouTube link or video ID.'); }}>
                <input className="grow" placeholder="Paste a YouTube link, e.g. https://www.youtube.com/watch?v=…" value={ytInput} onChange={(e) => setYtInput(e.target.value)} aria-label="YouTube URL" />
                <button className="btn" type="submit">Load</button>
              </form>
              <div ref={iframeWrapRef} className="yt-wrap">
                {ytId ? (
                  <iframe
                    key={ytId}
                    src={`https://www.youtube.com/embed/${ytId}?autoplay=1&mute=1&playsinline=1&rel=0`}
                    title="YouTube source video"
                    allow="autoplay; encrypted-media; picture-in-picture"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                  />
                ) : <div className="yt-empty">No video loaded</div>}
              </div>
              <video ref={capVideoRef} muted playsInline className="hidden-video" />
              <p className="muted small mt">On Start, Chrome asks to share this tab. Pick <b>this tab</b>. Only the player area is analysed; nothing is downloaded. Keep the player visible while it runs.</p>
            </>
          )}
          {source === 'file' && (
            <>
              <input type="file" accept="video/*" className="mb" aria-label="Choose video file" onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                hasFrameRef.current = false;
                setFileName(f.name);
                setFileUrl(URL.createObjectURL(f));
              }} />
              {fileUrl ? <video ref={srcVideoRef} src={fileUrl} className="src-video" controls muted loop playsInline /> : <div className="yt-empty">Choose an MP4/WebM file, e.g. exported NVR footage or stock CCTV clip</div>}
            </>
          )}
          {source === 'webcam' && (
            <>
              <video ref={srcVideoRef} className="src-video" muted playsInline />
              <p className="muted small mt">Walk across the tripwire in front of the camera to trigger a real alert.</p>
            </>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>AI analytics view</h3>
            <div className="seg">
              <button className={tool === 'line' ? 'on' : ''} onClick={() => { setTool(tool === 'line' ? 'none' : 'line'); setDraft([]); }}>+ Line</button>
              <button className={tool === 'zone' ? 'on' : ''} onClick={() => { setTool(tool === 'zone' ? 'none' : 'zone'); setDraft([]); }}>+ Zone</button>
              <button onClick={() => { setRules([]); setDraft([]); }}>Clear</button>
              <button onClick={() => { setRules(DEFAULT_RULES()); setDraft([]); }}>Default</button>
            </div>
          </div>
          <canvas
            ref={aiCanvasRef}
            className={`ai-canvas ${tool !== 'none' ? 'drawing' : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onDoubleClick={() => tool === 'zone' && closeZone(draft)}
          />
          {tool !== 'none' && <div className="hint">{tool === 'line' ? (draft.length ? 'Click the end point of the line.' : 'Click the start point of the line.') : 'Click to add corners. Click the first corner or double-click to close.'}</div>}
          <div className="stat-row mono small mt">
            <label className="select-chip" title="Which point of the person must cross the line / enter the zone">
              <span>Trigger point</span>
              <select value={anchor} onChange={(e) => setAnchor(e.target.value)} aria-label="Trigger point">
                <option value="auto">Auto (feet, or body centre if cut off)</option>
                <option value="feet">Feet (full-body CCTV)</option>
                <option value="center">Body centre (close-up / webcam)</option>
              </select>
            </label>
            <span>{stats.fps.toFixed(1)} fps</span><span>{Number.isFinite(stats.ms) ? Math.round(stats.ms) : 0} ms/frame</span>
            <span className="text-warn">{stats.human} person</span><span style={{ color: '#22c55e' }}>{stats.animal} animal</span><span style={{ color: '#38bdf8' }}>{stats.vehicle} vehicle</span>
          </div>
          <ul className="rule-list mt">
            {rules.map((r) => (
              <li key={r.id}>
                <div className="row gap wrap">
                  <span className={`badge ${r.type === 'line' ? 'warn' : 'new'}`}>{r.type === 'line' ? 'LINE' : 'ZONE'}</span>
                  <input className="grow" value={r.name} maxLength={40} onChange={(e) => updateRule(r.id, { name: e.target.value })} aria-label="Rule name" />
                  {r.type === 'line' && (
                    <select value={r.direction} onChange={(e) => updateRule(r.id, { direction: e.target.value })} aria-label="Direction">
                      <option value="both">Both directions</option><option value="forward">Arrow side</option><option value="reverse">Reverse</option>
                    </select>
                  )}
                  <label className="check"><input type="checkbox" checked={r.enabled} onChange={(e) => updateRule(r.id, { enabled: e.target.checked })} /> On</label>
                  <button className="btn icon-btn ghost" onClick={() => setRules((rs) => rs.filter((x) => x.id !== r.id))} aria-label="Delete rule"><Icon name="close" size={16} /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>How this works</h3></div>
        <ul className="checklist">
          <li>Real object detection runs in the browser: TensorFlow.js COCO-SSD (bundled) or a YOLO medium ONNX model (YOLOv8m / YOLO11m / YOLOX-m) on WebGPU. No cloud is used.</li>
          <li>Each detection is tracked across frames. A <b>person</b> whose feet cross a tripwire or enter a zone raises an alert as {cam ? `${cam.id} (${zoneById[cam.zone].name})` : camId}.</li>
          <li>Animals are classified and filtered out unless you switch the animal filter off on the AI Settings page. Vehicles are ignored.</li>
          <li>Each alert stores a snapshot and a clip from 4 seconds before to 4 seconds after. Review them under Alerts & Evidence.</li>
          <li>The confidence threshold, armed/disarmed state and filters from AI Settings apply here too.</li>
        </ul>
      </section>
    </div>
  );
}
