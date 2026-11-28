let ctx = null;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function playSiren() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'square';
  for (let i = 0; i < 6; i++) o.frequency.setValueAtTime(i % 2 ? 660 : 920, t + i * 0.2);
  g.gain.setValueAtTime(0.05, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + 1.3);
}
