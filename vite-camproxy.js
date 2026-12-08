// Dev/preview-server proxy so the browser can analyse LAN IP-camera streams same-origin.
// - http(s)://…  MJPEG / JPEG streams are piped through as-is
// - rtsp://…     transcoded to MJPEG with ffmpeg
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import { spawn } from 'node:child_process';

function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  const v = ip.toLowerCase();
  return v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || (v.startsWith('::ffff:') && isPrivate(v.slice(7)));
}

async function validate(raw) {
  let u;
  try { u = new URL(raw); } catch { return { error: 'Invalid URL' }; }
  if (!['http:', 'https:', 'rtsp:'].includes(u.protocol)) return { error: 'Only http, https and rtsp URLs are allowed' };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  let ips;
  try { ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((r) => r.address); } catch { return { error: 'Camera host not found' }; }
  if (!ips.length || !ips.every(isPrivate)) return { error: 'Only cameras on the local network (private IP addresses) are allowed' };
  return { u };
}

function startRtsp(u, req, res, transport = 'tcp') {
  const ff = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-hwaccel', 'auto',
    '-rtsp_transport', transport,
    '-analyzeduration', '1000000',
    '-probesize', '1000000',
    '-i', u.href,
    '-an',
    '-vf', "scale='min(960,iw)':-2",
    '-q:v', '5',
    '-f', 'mpjpeg',
    '-boundary_tag', 'ffmpeg',
    'pipe:1',
  ]);
  let started = false;
  let closedByClient = false;
  let errText = '';
  const kill = () => {
    closedByClient = true;
    if (!ff.killed) ff.kill();
  };
  req.on('close', kill);
  res.on('close', kill);

  ff.on('error', () => {
    req.off('close', kill);
    res.off('close', kill);
    if (!res.headersSent) { res.statusCode = 500; res.end('ffmpeg not available'); }
  });
  ff.stderr.on('data', (d) => { errText += d; });
  ff.stdout.on('data', (chunk) => {
    if (!started) {
      started = true;
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'multipart/x-mixed-replace;boundary=ffmpeg');
        res.setHeader('Cache-Control', 'no-cache');
        res.flushHeaders();
      }
    }
    res.write(chunk);
  });
  ff.on('close', () => {
    req.off('close', kill);
    res.off('close', kill);
    if (closedByClient) { if (!res.writableEnded) res.end(); return; }
    if (!started && transport === 'tcp') {
      startRtsp(u, req, res, 'udp');
      return;
    }
    if (!started && !res.headersSent) {
      res.statusCode = 502;
      res.end(`Could not open RTSP stream: ${errText.slice(0, 300) || 'no video frames received'}`);
    } else if (!res.writableEnded) {
      res.end();
    }
  });
}

async function handler(req, res) {
  const target = new URL(req.url, 'http://x').searchParams.get('url');
  const { u, error } = await validate(target || '');
  if (error) { res.statusCode = 400; res.end(error); return; }

  if (u.protocol === 'rtsp:') {
    startRtsp(u, req, res, 'tcp');
    return;
  }

  const lib = u.protocol === 'https:' ? https : http;
  const up = lib.get(u, { rejectUnauthorized: false, timeout: 8000 }, (r) => {
    res.statusCode = r.statusCode || 502;
    res.setHeader('Cache-Control', 'no-cache');
    const ct = r.headers['content-type'] || '';
    if (/^(image\/|multipart\/)/i.test(ct)) { res.setHeader('Content-Type', ct); r.pipe(res); return; }
    // Some cameras mislabel MJPEG; infer the multipart boundary from the first bytes.
    r.once('data', (first) => {
      const m = first.toString('latin1', 0, 200).match(/^\r?\n?--([^\r\n]+)\r?\n/);
      if (m) res.setHeader('Content-Type', `multipart/x-mixed-replace;boundary=${m[1]}`);
      else if (ct) res.setHeader('Content-Type', ct);
      res.write(first);
      r.pipe(res);
    });
  });
  up.on('timeout', () => up.destroy(new Error('timeout')));
  up.on('error', (e) => { if (!res.headersSent) { res.statusCode = 502; res.end(`Camera not reachable: ${e.message}`); } else res.end(); });
  req.on('close', () => up.destroy());
}

export default function camProxy() {
  const mount = (server) => {
    server.middlewares.use('/camproxy', (req, res) => { handler(req, res).catch(() => { if (!res.headersSent) { res.statusCode = 500; res.end('Proxy error'); } }); });
  };
  return { name: 'cam-proxy', configureServer: mount, configurePreviewServer: mount };
}
