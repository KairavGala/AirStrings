# AirStrings Architecture

> **Current Stage:** Phase 2 Complete (Instrument Configuration System + Sampled Instrument Engine + Per-Instrument Effects Rack + Hand-First UI + Multitrack Recording Studio).
> **Repo Root:** `C:\Users\kaira\Desktop\jarvis\AirStrings`
> **Runtime:** Zero-dependency Node.js static/HTTP server (`server.mjs`) + vanilla ES modules (`public/*.js`) + vendored MediaPipe Hand Landmarker (`vendor/`).

---

## 1. Application Architecture

AirStrings is a gesture-controlled virtual string instrument supporting three explicit operating configurations (**Guitar Only**, **Freeform Only**, and **Both**), a dual audio engine combining 5 keyzoned sampled instruments with 7 synthesized voices, independent per-instrument effects racks, hand-first webcam UI interaction with full mouse fallback, and an isolated multitrack recording studio.

### Module Map

- **Bootstrap & Hand-First UI (`public/index.html`, `public/style.css`, `public/main.js`, `public/handui.js`)**
  - Dark obsidian/metallic HUD (`#hud`), centered inward bottom docks (`#bottom-docks`: `#guitar-dock`, `#freeform-dock`), expandable pill trays (`#tray-tuning`, `#tray-guitar-voice`, `#tray-freeform-voice`, `#tray-freeform-note`), and collapsible drawers (`#drawer-fx`, `#drawer-studio`, `#drawer-settings`). Positioned inward from screen edges and vertically clear of strings (`0.28..0.76`) for reliable webcam reach; no native OS `<select>` elements are used.
  - Independent visibility toggles: **21-Point Hand Landmarks** (`H` / `#btn-landmarks`, rendered per-hand via `cursors.js` `drawSkeletons`), **Live Diagnostics Overlay** (`D` / `#btn-diag-toggle`), and **Clear Screen Mode** (`U` / `Esc` / `#btn-clear-screen` + `#btn-exit-clear`, hiding all HUD/drawers/overlays while keeping strings, audio, hand tracking, and recording active).
  - `public/handui.js` — Maps smoothed MediaPipe hand pointers (`hands[0..1]`) onto `[data-hand]` buttons/trays and `[data-hand-slider]` sliders with 105 ms stationary dwell confirmation + fast-swipe velocity guard (filtering out rapid strums/swipes), horizontal pinch-drag scrubbing, `isPointOverUi` pluck blocking, and canvas brass hover/dwell cursors (`drawHandUiCursors`).
  - Full mouse fallback: hover-pluck across strings, `Shift+Drag` freeform creation, drag move/resize, click selection, tray/drawer clicks, and drag sliders.
- **Hand Tracking Core (`public/tracking.js`, `public/swipe.js`, `public/cursors.js`)**
  - Unchanged MediaPipe `HandLandmarker` (`requestVideoFrameCallback`, `DETECT_W = 1280`), One Euro smoothing (`pts`), pinch hysteresis (`PINCH_ON = 0.3`, `PINCH_OFF = 0.48`), unsmoothed fingertip crossing telemetry (`tipX/Y`), and `window.__test.setHands` synthetic injection hook.
- **Instrument Configuration & Unified String Engine (`public/music.js`, `public/guitar.js`, `public/musicdraw.js`, `public/musiclook.js`)**
  - `music.config`: `'guitar' | 'freeform' | 'both'`. Switching configurations updates active spatial zones (`GUITAR_ZONE_SOLO` vs `GUITAR_ZONE_BOTH` in `guitar.js`) and swaps `savedFreeform` / `guitarState` non-destructively without losing saved strings, tunings, chords, frets, or voice selections.
  - Guitar mode (`guitar.js`): 4 tunings (`standard`, `dropD`, `openG`, `dadgad`), 7 chord presets (`open`, `C`, `G`, `D`, `Am`, `Em`, `F`), individual string selection (`S6..S1`), per-string frets (`0..12`), and per-string muting.
  - Freeform mode (`music.js`): two-hand pinch-stretch creation (`startMouseCreate` fallback), rigid grab/move/throw, endpoint resize/rotation, automatic length-based pitch (`shorter = higher`, `longer = lower`) with Chromatic or Pentatonic lock, plus manual octave/note picker (`C2..C6`).
- **Dual Audio Engine, Sampled Banks & Effects Rack (`public/instruments.js`, `public/sampler.js`, `public/effects.js`, `public/pluck.js`, `public/voices.js`, `public/metal.js`, `public/musicbus.js`, `public/touch.js`)**
  - `public/instruments.js` — Unified catalog of **5 Sampled Instruments** (`sampled-steel-acoustic`, `sampled-nylon-acoustic`, `sampled-electric-clean`, `sampled-electric-distortion`, `sampled-bass`) and **7 Synthesized Voices** (`synth-clean-guitar`..`synth-dark-synth`).
  - `public/sampler.js` — Lazy-loaded CC-BY-3.0 MP3 note keyzones under `public/samples/*` (documented in `SAMPLES_LICENSE.md`), pitch-shifted across octaves from nearest sampled keyzone, velocity-mapped warmth low-pass filter, gentle onset envelope, sustain/loop bowing, and transparent synth fallback before decode completes.
  - `public/effects.js` — Per-instrument signal chains (`channels.guitar`, `channels.freeform`), each providing Channel Volume, Waveshaper Distortion, 3-Band Biquad EQ (Low/Mid/High), LFO Chorus, Feedback Delay, and Algorithmic Reverb -> `liveMix`.
  - **Clean Overdub Isolation:** `effects.js` splits `liveMix * masterGain` into `recDest` (`MediaStreamAudioDestinationNode`), while studio tracks connect exclusively to `playbackBus -> masterGain -> ac.destination`. Overdubbed takes hear existing tracks without recording playback bleed.
- **Multitrack Recording Studio (`public/recorder.js`)**
  - Captures live instrument + FX audio via `MediaRecorder(recDest.stream)` -> decoded `AudioBuffer` takes, synced with timestamped gesture/pluck event markers (`setRecordEventHook`).
  - Transport & mixing: Record/Overdub, Play/Pause, Stop, Loop, per-track Volume slider (`0..140%`), per-track Mute, Delete, interactive visual timeline (`#studio-timeline`), and pure-JS 16-bit stereo PCM `.wav` mixdown exporter (`encodeWavFromTracks`).

---

## 2. Verification & Diagnostics

- **Unit suite (`tests/unit.test.mjs`)**: validates pitch resolution, guitar tunings/chords, 3-mode configuration preservation without string loss, `effects.js` audio node graph & `recDest`/`playbackBus` isolation, `sampler.js` zone lookup & decode/fallback, and `recorder.js` multi-track mixing & RIFF WAV encoding.
- **Headless Chromium E2E suite (`tests/browser.e2e.mjs`)**: boots `server.mjs`, opens `/index.html`, and drives configuration switches, sampled + synthesized banks, FX sliders, multitrack recording/overdub/WAV export, mouse fallback interactions, and `window.__test.setHands` dwell-pinch UI + string plucking, asserting zero page/console errors and smooth frame budgets.
