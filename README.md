# Veyra

**Veyra** is a browser-based, gesture-controlled musical instrument and creative music playground. Play virtual guitar and freeform strings using webcam hand movements (or mouse fallback), layer sampled and synthesized instruments, sculpt tones with a per-instrument effects rack, and record multitrack performances with WAV export.

---

## Key Features

- **Three Instrument Configurations:** Switch seamlessly between **Guitar**, **Freeform**, and **Both** without losing saved strings, tunings, chords, or voices.
- **6-String Guitar Surface:** Standard, Drop D, Open G, and DADGAD tunings; Open, C, G, D, Am, Em, and F chord presets; individual string selection (`S6–S1`), per-string fretting (`0–12`), and muting.
- **Unlimited Freeform Strings:** Create strings in mid-air with a two-hand pinch-and-stretch gesture (or `Shift + Drag` with the mouse). Supports automatic length-based pitch (`shorter = higher`, `longer = lower`) in Chromatic or Pentatonic scales, plus manual octave/note selection (`C2–C6`).
- **Dual Instrument Engine:** 5 sampled guitar & bass banks (`Clean Electric`, `Steel-String Acoustic`, `Nylon Acoustic`, `Distorted Electric`, `Bass Guitar`) alongside 7 real-time synthesized voices.
- **Per-Instrument Effects Rack:** Independent Guitar and Freeform effect chains (Channel Volume, Distortion, 3-band EQ, Chorus, Delay, and Reverb) plus Master Volume.
- **Hand-First Interface:** Control every button, tray, and slider via webcam pointing and stationary pinch-dwell confirmation, with complete mouse and keyboard fallback.
- **21-Point Hand Landmarks (`H`) & Clear Screen (`U`):** Toggle crisp 21-point MediaPipe hand skeleton rendering independently of diagnostics (`D`), or enter Clear Screen mode for an uncluttered performance view.
- **Multitrack Recording Studio:** Record live instruments + effects cleanly with overdubbing (playback isolated from recording capture), looping, per-track volume/mute, gesture event markers, and 16-bit stereo `.wav` export.

---

## Running Locally

### Requirements
- **Node.js 20+** (zero npm packages required — uses Node built-ins only)
- A Chromium-based browser (Chrome, Edge, Brave, Arc)
- Optional webcam (automatically falls back to Mouse Mode if unavailable)

### Start Server
```bash
node server.mjs
```
Then open `http://localhost:4817` in Chrome (or set `PORT` / `HOST` environment variables).

> **Note:** Legacy `/api/diagram` support is disabled by default for public deployments; set `ENABLE_DIAGRAM_API=true` if needed locally.

---

## Controls & Keyboard Shortcuts

| Input | Action |
|---|---|
| Cross string (finger or mouse) | Pluck string (speed controls dynamics; resting finger bows/sustains) |
| Pinch both hands & pull apart (`Shift + Drag` mouse) | Create Freeform string |
| Pinch string body/ends & drag | Move, resize, or throw Freeform string |
| Stationary pinch hold on UI buttons / sliders | Activate HUD buttons or scrub horizontal sliders |
| `Space` | Toggle webcam tracking / camera preview |
| `H` | Toggle 21-point hand landmark skeleton overlay |
| `D` | Toggle live diagnostics telemetry overlay |
| `U` / `Escape` | Toggle / exit Clear Screen presentation mode |
| `R` | Start / stop Recording Studio take |
| `P` / `C` / `Delete` | Drop Freeform preset / Clear Freeform strings / Delete selected string |
| `1–7` | Switch instrument voice preset |
| `Y` / `J` / `A` / `Z` | Toggle sustain depth / ambient drone / arp phrase / visual theme |
| `M` | Mute / unmute audio |

---

## Deploying to Render

1. Push this repository to GitHub (`npm start` runs `node server.mjs` bound to `0.0.0.0:$PORT`).
2. Create a **New Web Service** on Render connected to the repository (`Node` runtime, empty build command, start command `node server.mjs`, Health Check Path `/api/ping`).
3. Render provides automatic HTTPS so webcam permissions and Web Audio work in modern browsers.

---

## Licensing & Attribution

- Application license & third-party notices: [LICENSE.txt](LICENSE.txt)
- Sampled instrument attribution (`FluidR3_GM` / `midi-js-soundfonts`, CC BY 3.0): [SAMPLES_LICENSE.md](SAMPLES_LICENSE.md)
- Bundled MediaPipe files (`vendor/`): [vendor/LICENSE-APACHE-2.0.txt](vendor/LICENSE-APACHE-2.0.txt)
