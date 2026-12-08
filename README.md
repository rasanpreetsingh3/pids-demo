# AI-PIDS Demo — AI-Based Perimeter Intrusion Detection System

Browser-based demo of an AI Perimeter Intrusion Detection System (PIDS) control room for AF Station Sulur:
dashboard, live camera view, station map, alerts & evidence, zone configuration, reports, health, and a
**Real Video AI** page that detects people — including **soldiers crawling** — entering a red (restricted)
zone in real video.

All AI runs **locally in the browser** (no cloud). Works on macOS, Windows and Linux.

---

## 1. Requirements

| Item | Version / notes |
| --- | --- |
| **Node.js** | 18 or newer (LTS 20/22 recommended) — <https://nodejs.org> |
| **Git** | Any recent version |
| **Browser** | **Google Chrome** or **Microsoft Edge** (needed for WebGPU and YouTube tab capture) |
| **YOLOX-X model** | `yolox_x.onnx`, 378 MB — strongly recommended, see [step 3](#3-add-the-yolox-x-model-recommended) |
| ffmpeg *(optional)* | Only for RTSP IP cameras (Hikvision / ONVIF). Not needed for YouTube, video files, webcam or MJPEG cameras |

Check Node:

```bash
node -v    # should print v18.x or higher
npm -v
```

---

## 2. Install and run

```bash
git clone https://github.com/rasanpreetsingh3/pids-demo.git
cd pids-demo
npm install
npm run dev
```

Open **<http://localhost:5173/>** in Chrome/Edge.

To stop the app press `Ctrl + C` in the terminal.

---

## 3. Add the YOLOX-X model (recommended)

The app ships with **COCO-SSD** (small, fast, bundled) so it works out of the box, but it is weak on
small, distant, camouflaged or **crawling** people. For real accuracy use **YOLOX-X** — the largest
YOLOX model (Megvii, **Apache-2.0** licence, safe for commercial / government use).

Model files are **not** stored in git (too large) — download once per laptop:

1. Download **`yolox_x.onnx`** (378 MB):
   <https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_x.onnx>
   (release page: <https://github.com/Megvii-BaseDetection/YOLOX/releases/tag/0.1.1rc0>)
2. Put it here (keep the exact file name):

   ```text
   pids-demo/public/models/yolo/yolox_x.onnx
   ```

   macOS / Linux, from the project folder:

   ```bash
   curl -L -o public/models/yolo/yolox_x.onnx \
     https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_x.onnx
   ```

   Windows (PowerShell), from the project folder:

   ```powershell
   Invoke-WebRequest -Uri https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_x.onnx -OutFile public\models\yolo\yolox_x.onnx
   ```

3. Restart `npm run dev` and refresh the browser. On the **Real Video AI** page the **Model** selector
   switches to **YOLO high-accuracy** automatically and the badge shows
   `Model ready (yolox_x.onnx (YOLOX) · webgpu)`.

> **Corporate / restricted network?** GitHub release downloads (`release-assets.githubusercontent.com`)
> are often blocked. Download the file on another network (e.g. a phone hotspot) and copy it into
> `public/models/yolo/`, or use **Model → YOLO high-accuracy → Load .onnx** and pick the file from disk.

**Other supported models** — the app uses the first file it finds, in this order:

| File (in `public/models/yolo/`) | Size | Licence | Notes |
| --- | --- | --- | --- |
| `yolox_x.onnx` | 378 MB | Apache-2.0 | **Best accuracy (recommended)** |
| `yolox_l.onnx` | 207 MB | Apache-2.0 | Faster; for slower laptops |
| `yolo11x.onnx` / `yolov8x.onnx` | ~220 MB | AGPL-3.0 | Ultralytics export (`imgsz=640`); check licence before redistribution |
| `yolo11m.onnx` / `yolov8m.onnx` / `yolox_m.onnx` | 50–100 MB | AGPL / Apache | Medium models |

All YOLOX files are on the same release page. Speed: on an Apple M-series / recent NVIDIA GPU, YOLOX-X runs
at a few frames per second with WebGPU; without WebGPU it falls back to WASM (CPU) and is much slower —
use YOLOX-L then.

---

## 4. Detect a person crawling in the red zone (quick test)

1. Open **Real Video AI** (left menu).
2. Pick a source:
   - **YouTube** – paste a link (e.g. an "army crawl" video), click **Load**. On *Start*, Chrome asks to
     share a tab — choose **this tab**. Keep the player visible.
   - **Video file** – any MP4/WebM (NVR export, CCTV clip).
   - **Webcam** – laptop camera.
   - **IP Camera (Wi-Fi/LAN)** – see [section 6](#6-ip-cameras).
3. Click **+ Zone** above the AI view and click the corners of the red zone; click the first corner (or
   double-click) to close it. Use **+ Line** for a tripwire. *No rules exist by default — nothing alerts
   until you draw one.*
4. Settings under the AI view:
   - **Small-object boost** – `2×2 tiles` (default) or `3×3` for far-away people / multi-camera grid footage.
   - **Auto contrast** – keep on for hazy, washed-out or low-light video.
   - **Trigger point** – *Auto* is fine for most CCTV.
5. Click **Start AI analysis**.

When a person is inside the red zone an alert pops up (**Human (crawling)**, **Human (crouching)** or
**Human**) with a snapshot and an 8-second clip. Review them under **Alerts & Evidence**.

### How detection works

- **Person only** – animals and vehicles are ignored. With YOLO, every candidate is scored on the
  *person* class directly, so a camouflaged crawler the model half-confuses with an animal is still caught.
- **Small-object boost** – the zone/tripwire area is re-scanned in overlapping full-resolution tiles
  (SAHI-style), giving small or low-profile people many more pixels.
- **Posture** – box shape over time: wider than tall → *crawling*, roughly square → *crouching*.
- **False-alarm control** – confidence is smoothed over frames; inside a red zone the threshold drops to
  40 % **only if the box shows real motion**, otherwise the AI Settings threshold (default 60 %) applies.
  A track must be confirmed over 3+ frames. Weak (< 30 %) boxes are hidden.
- **AI Settings** page – confidence threshold and Armed/Disarmed state also apply to Real Video AI.

---

## 5. Build for production (optional)

```bash
npm run build      # output in dist/
npm run preview    # serves dist/ on http://localhost:4173 (camera proxy included)
```

If you build after adding the model, `dist/models/yolo/yolox_x.onnx` is included too.

---

## 6. IP cameras

Enter the stream URL on **Real Video AI → IP Camera (Wi-Fi/LAN)** and click **Connect**.
Only private LAN addresses (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`) are allowed.

| Camera | Example URL |
| --- | --- |
| Android phone with "IP Webcam" app | `http://<phone-ip>:8080/video` |
| Generic MJPEG camera | `http://<ip>/mjpeg` or `http://<ip>/video.cgi` |
| Hikvision / Tyco / ONVIF (RTSP) | `rtsp://user:pass@<ip>:554/Streaming/Channels/102` |

RTSP needs **ffmpeg** on the laptop running `npm run dev`:

- macOS: `brew install ffmpeg`
- Windows: `winget install Gyan.FFmpeg` (then reopen the terminal)
- Ubuntu/Debian: `sudo apt install ffmpeg`

---

## 7. Troubleshooting

| Problem | Fix |
| --- | --- |
| `Could not load the AI model: no YOLO model found` | `yolox_x.onnx` is missing or misnamed in `public/models/yolo/` — see [step 3](#3-add-the-yolox-x-model-recommended), or switch **Model** to COCO-SSD |
| Model badge shows `wasm` instead of `webgpu` | Use latest Chrome/Edge; check `chrome://gpu` that WebGPU is enabled. Or use `yolox_l.onnx` |
| YouTube: "Not supported" / nothing analysed | Use Chrome or Edge, pick **this tab** when sharing, keep the player visible |
| Alerts from a yellow line you did not want | Untick **On** or delete the line in the rule list under the AI view |
| False alerts on furniture / static objects | Raise the threshold on **AI Settings**; use YOLOX-X instead of COCO-SSD |
| Person not detected (small / far) | Use YOLOX-X, set **Small-object boost** to `3×3`, keep **Auto contrast** on, use higher video quality |
| `ffmpeg not available` | Install ffmpeg (section 6) — RTSP only |
| Port 5173 already in use | `npm run dev -- --port 5174` |
| `npm install` fails | Check Node ≥ 18 (`node -v`); delete `node_modules` and retry |

---

## Project structure

```text
pids-demo/
├── public/models/coco-ssd/   # bundled COCO-SSD weights (works offline)
├── public/models/yolo/       # put yolox_x.onnx here (not in git)
├── src/ai/detector.js        # COCO-SSD loader, tracker, posture, tiling, auto-contrast, motion map
├── src/ai/yolo.js            # YOLOX / YOLOv8 / YOLO11 ONNX runner (WebGPU → WASM fallback)
├── src/pages/VideoAI.jsx     # Real Video AI page (sources, zones, rules, alerts)
├── src/pages/                # Dashboard, Live View, Map, Alerts, Zones, Reports, Health, AI Settings
├── src/sim/                  # simulated station layout & event engine
└── vite-camproxy.js          # local proxy for LAN IP cameras (MJPEG / RTSP via ffmpeg)
```

## Licences

- App code: this repository.
- COCO-SSD (TensorFlow.js): Apache-2.0.
- YOLOX models (Megvii): Apache-2.0.
- Ultralytics YOLOv8 / YOLO11: AGPL-3.0 (commercial licence needed for closed redistribution).
