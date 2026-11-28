import { useEffect, useRef } from 'react';
import { engine } from '../sim/engine';
import { renderScene } from '../render/scene';

export default function CameraFeed({ camId, ai = true, showRules = true, highlightRuleId, overlayRef, fps = 20, className = '', ...rest }) {
  const ref = useRef(null);
  const opts = useRef({});
  opts.current = { ai, showRules, highlightRuleId };

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    let raf;
    let last = 0;
    let visible = true;
    const resize = () => {
      const w = canvas.clientWidth;
      if (!w) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.round(w * dpr), H = Math.round(((w * 9) / 16) * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; });
    io.observe(canvas);
    const frame = (ts) => {
      raf = requestAnimationFrame(frame);
      if (!visible || ts - last < 1000 / fps) return;
      last = ts;
      const s = engine.scene(camId);
      const o = opts.current;
      renderScene(ctx, canvas.width, canvas.height, s.cam, s.def, s.ents, s.rules, engine.envNow, Date.now(), {
        ai: o.ai, rules: o.showRules, highlightRuleId: o.highlightRuleId, offline: s.cam.status === 'offline',
      });
      overlayRef?.current?.(ctx, canvas.width, canvas.height);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [camId, fps, overlayRef]);

  return <canvas ref={ref} className={`feed ${className}`} {...rest} />;
}
