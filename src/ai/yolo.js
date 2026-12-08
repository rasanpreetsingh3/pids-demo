// YOLO (ONNX) detector for the browser via onnxruntime-web (WebGPU, falls back to WASM).
// Auto-detects output format:
//   Ultralytics YOLOv8/YOLO11:  [1, 4+80, N]  boxes cx,cy,w,h + class scores (RGB, 0..1 input)
//   YOLOX (Megvii, Apache-2.0): [1, N, 5+80]  raw grid offsets + obj + class (BGR, 0..255 input)

export const COCO_NAMES = ['person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush'];

const S = 640;

function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a[2] * a[3] + b[2] * b[3] - inter || 1);
}

function nms(cands, maxBoxes, thr = 0.45) {
  cands.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const c of cands) {
    if (keep.length >= maxBoxes) break;
    if (keep.every((k) => k.cls !== c.cls || iou(k.box, c.box) < thr)) keep.push(c);
  }
  return keep;
}

export async function loadYolo(source, label) {
  const ort = await import('onnxruntime-web/webgpu');
  let session, backend, lastErr;
  const eps = navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'];
  for (const ep of eps) {
    try {
      session = await ort.InferenceSession.create(source, { executionProviders: [ep], graphOptimizationLevel: 'all' });
      backend = ep;
      break;
    } catch (e) { lastErr = e; }
  }
  if (!session) throw lastErr;

  const inName = session.inputNames[0];
  const outName = session.outputNames[0];
  const lc = document.createElement('canvas');
  lc.width = S; lc.height = S;
  const lctx = lc.getContext('2d', { willReadFrequently: true });

  // Warm-up with a blank frame and detect the output layout.
  const probe = await session.run({ [inName]: new ort.Tensor('float32', new Float32Array(3 * S * S), [1, 3, S, S]) });
  const dims = probe[outName].dims;
  const format = dims[1] < dims[2] ? 'ultralytics' : 'yolox';
  const nc = format === 'ultralytics' ? dims[1] - 4 : dims[2] - 5;

  let grids = null;
  if (format === 'yolox') {
    grids = [];
    for (const st of [8, 16, 32]) {
      const g = S / st;
      for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) grids.push([x, y, st]);
    }
  }

  // personOnly scores every anchor on the COCO "person" class (index 0) instead of the arg-max class,
  // so a crawling / camouflaged soldier that the model half-confuses with "dog" or "bear" is still kept.
  async function detect(src, maxBoxes = 25, minScore = 0.3, personOnly = false) {
    const W = src.width, H = src.height;
    const k = Math.min(S / W, S / H);
    lctx.fillStyle = 'rgb(114,114,114)';
    lctx.fillRect(0, 0, S, S);
    lctx.drawImage(src, 0, 0, Math.round(W * k), Math.round(H * k));
    const px = lctx.getImageData(0, 0, S, S).data;
    const input = new Float32Array(3 * S * S);
    const plane = S * S;
    for (let i = 0, p = 0; i < plane; i++, p += 4) {
      if (format === 'ultralytics') {
        input[i] = px[p] / 255; input[plane + i] = px[p + 1] / 255; input[2 * plane + i] = px[p + 2] / 255;
      } else {
        input[i] = px[p + 2]; input[plane + i] = px[p + 1]; input[2 * plane + i] = px[p];
      }
    }
    const out = (await session.run({ [inName]: new ort.Tensor('float32', input, [1, 3, S, S]) }))[outName];
    const d = out.data;
    const cands = [];
    if (format === 'ultralytics') {
      const n = out.dims[2];
      for (let i = 0; i < n; i++) {
        let best = 0, cls = -1;
        if (personOnly) { best = d[4 * n + i]; cls = 0; } else for (let c = 0; c < nc; c++) { const v = d[(4 + c) * n + i]; if (v > best) { best = v; cls = c; } }
        if (best < minScore) continue;
        const cx = d[i], cy = d[n + i], w = d[2 * n + i], h = d[3 * n + i];
        cands.push({ cls, score: best, box: [(cx - w / 2) / k, (cy - h / 2) / k, w / k, h / k] });
      }
    } else {
      const n = out.dims[1], stride = 5 + nc;
      for (let i = 0; i < n; i++) {
        const o = i * stride;
        const obj = d[o + 4];
        if (obj < minScore) continue;
        let best = 0, cls = -1;
        if (personOnly) { best = d[o + 5]; cls = 0; } else for (let c = 0; c < nc; c++) { const v = d[o + 5 + c]; if (v > best) { best = v; cls = c; } }
        const score = obj * best;
        if (score < minScore) continue;
        const [gx, gy, st] = grids[i];
        const cx = (d[o] + gx) * st, cy = (d[o + 1] + gy) * st, w = Math.exp(d[o + 2]) * st, h = Math.exp(d[o + 3]) * st;
        cands.push({ cls, score, box: [(cx - w / 2) / k, (cy - h / 2) / k, w / k, h / k] });
      }
    }
    return nms(cands, maxBoxes).map((c) => {
      const x = Math.max(0, c.box[0]), y = Math.max(0, c.box[1]);
      return { class: COCO_NAMES[c.cls] || `class${c.cls}`, score: c.score, bbox: [x, y, Math.min(W - x, c.box[2]), Math.min(H - y, c.box[3])] };
    });
  }

  return { model: { detect }, backend, name: `${label} (${format === 'ultralytics' ? 'YOLOv8/11' : 'YOLOX'})` };
}
