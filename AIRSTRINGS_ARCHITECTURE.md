# AirStrings Architecture Audit — Music Subsystem

> **Audit Scope:** Technical inspection of `public/music.js`, `public/musicdraw.js`, `public/musicbus.js`, `public/musiclook.js`, `public/pluck.js`, `public/metal.js`, `public/voices.js`, `public/phrase.js`, `public/sound.js`, `public/sparks.js`, plus integration points in `public/touch.js`, `public/main.js`, `public/tracking.js`, `public/gestures.js`, and `public/index.html`.
> **Status:** Read-only code audit. No source files were modified.

---

## System Initialization & Integration Overview

1. **DOM & Canvases (`public/index.html`, `public/main.js`)**
   - `index.html` mounts `<video id="cam">`, diagram `<canvas id="fx">`, music `<canvas id="mx" class="faded">`, and `<div id="modeLabel" class="hidden">MUSIC</div>`, then loads `public/main.js` as an ES module.
   - `main.js` initializes webcam + MediaPipe hand tracking via `startTracking(document.getElementById('cam'))` (`tracking.js`), sizes all subsystems (`setStageSize`, `setGestureStage`, `setMusicStage`, etc.), and runs a `requestAnimationFrame(frame)` loop.
2. **AudioContext Unlock (`public/main.js`, `public/sound.js`)**
   - Browser autoplay rules keep `AudioContext` `null` until the first `keydown` or `mousedown` event in `main.js`, which calls `unlockAudio()` (`sound.js`) and `startClapSound(audioContext())` (`clapsound.js`).
3. **Entering & Exiting Music Mode (`public/main.js`, `public/music.js`, `public/pluck.js`)**
   - Toggled by pressing `K` or by a clap (visual `checkClap` in `clap.js` or acoustic `takeSoundClap` in `clapsound.js`, vetoed while `frameBusy()` or holding `Space`).
   - `toggleMusic()` in `main.js` calls `dropGrabs()`, then `enterMusic()` (sets `music.on = true` and calls `prepareStrings()`, which builds both Web Audio buses if `AudioContext` is running) or `leaveMusic()` (sets `music.on = false`, cancels phrases, releases held touches/grabs, cancels active string creation).
   - Visual layers cross-fade via CSS `.faded` / `.hidden` classes (`fx`, Glass DOM panes, `screen`, and `live` fade out; `mx` and `modeLabel` fade in).
   - While `music.on` is `true`, `main.js` skips `updateGestures()` and `updateLevels()`, runs `checkSwipe(..., musicSwipeVeto)` (`clapVeto() || strumVeto(slot, since)`), runs `updateMusic(pointers, now, dt)`, and renders `drawMusic(mctx, now, W, H, fs)` plus optional skeletons/cursors.
4. **Dual-Clock Architecture (`public/tracking.js` -> `public/music.js`)**
   - **Camera clock (`requestVideoFrameCallback`):** MediaPipe `HandLandmarker` runs `detectForVideo` on a `1280px`-wide scaled copy (`DETECT_W = 1280`), assigns hands by handedness (`0` = Right, `1` = Left), mirrors X unless `flipInput` (`X` record mode) is on, filters 21 landmarks with a One Euro filter, and invokes `frameListener(slot, t)` (`onHandSample` in `music.js`).
   - **Render clock (`requestAnimationFrame`):** `updateMusic(pointers, now, dt)` processes pinch-based string creation, grab/move/throw, momentum/friction, sparks, and touch expiration.

---

## Detailed Answers

### 1. How exactly does the existing two-hand pinch-and-pull gesture create a string?

- **Pinch detection (`public/tracking.js`):**
  - `ingest()` computes `gap = dist(p, 4, 8) / slot.size`, where `p[4]` is smoothed thumb tip, `p[8]` is smoothed index tip, and `slot.size` is `dist(p, 0, 9)` (wrist to middle MCP).
  - Hysteresis prevents flicker: `slot.pinching` switches to `true` when `gap < PINCH_ON` (`0.3`) and back to `false` when `gap > PINCH_OFF` (`0.48`).
  - The pinch coordinate is the midpoint `slot.x = (p[8] + p[16]) / 2`, `slot.y = (p[9] + p[17]) / 2`.
- **Initiation (`public/music.js` — `updateMusic`):**
  - `pointers` (`[hands[0], hands[1], mouse]`) are tracked by `grabs[0..2]`.
  - When pointer `i` transitions to pinching (`pinch && !g.was`):
    1. It checks whether it started on an existing string within `fs * GRAB_D` (`0.9 * fs` px) via `distToString()`, unless `i < 2 && touchBusy(i)` (a hand that just plucked or is bowing cannot grab). If it hit a string, it enters `g.pending = { s, at: now }` (must hold `GRAB_HOLD_MS = 120 ms` to grab).
    2. Otherwise, it marks `g.empty = true` and scans all other pointers `j !== i`. If another pointer `j` also has `grabs[j].empty && pointers[j].pinching && !create`:
       - `makeString(q.x / W, q.y / H, p.x / W, p.y / H, noteFor(Math.hypot(p.x - q.x, p.y - q.y)), false)` creates a string spanning both pinch points.
       - `s2.creating = true` is set, `s2` is pushed to `music.strings`, and `create = { a: j, b: i, s: s2 }`.
- **Stretching & Preview (`public/music.js` — `updateCreate`):**
  - Each frame while both pointers remain pinching (`ga.was && gb.was`), `s.ax, s.ay` track `pointers[a]` and `s.bx, s.by` track `pointers[b]`.
  - Faint shimmer sparks (`1` in `arc` look, `2` otherwise) spawn along the string.
  - `n = noteFor(Math.hypot(A.x - B.x, A.y - B.y))` is recomputed; whenever `n !== s.note`, `s.note = n`, `pluck(n, 0.12, 'preview')` plays a quiet tuning preview, and `s.amp = 0.25; s.at = performance.now()`.
- **Lock-in or Cancel (`updateCreate`):**
  - As soon as either pointer stops pinching (`!ga.was || !gb.was`), `s.creating = false`, `ga.empty = gb.empty = false`, and `create = null`.
  - If pixel length `< L_MIN * W * 0.6` (`0.036 * W`), the string is discarded (`music.strings.splice(...)`).
  - Otherwise it stays, plays `'release'` UI sound, and spawns a perpendicular lock-in spark spray (`14` sparks in `arc`, `36` otherwise).

### 2. How are strings represented internally? What properties do they have?

All strings live in the exported `music.strings` array (`export const music = { on: false, strings: [] }` in `public/music.js`).

`makeString(ax, ay, bx, by, note, preset)` initializes the base object, and runtime modules attach interaction/visual properties dynamically:

| Property | Type / Range | Set In | Purpose |
|---|---|---|---|
| `ax`, `ay`, `bx`, `by` | `number` (`0..1` stage fractions) | `music.js` | Normalized endpoints `A` and `B` |
| `note` | `number` (`0..15`) | `music.js` | Index into `NOTES` (`voices.js`) |
| `amp` | `number` (`0..1`) | `music.js` | Visual vibration amplitude from last pluck/preview/follow-up |
| `at` | `number` (`ms`, `performance.now()`) | `music.js` | Timestamp of last pluck/preview/follow-up |
| `held` | `boolean` | `music.js` | `true` while grabbed for moving |
| `vx`, `vy` | `number` (stage fractions / sec) | `music.js` | Glide velocity after a throw or open-hand swipe |
| `creating` | `boolean` | `music.js` | `true` while being stretched by two pinches |
| `preset` | `boolean` | `music.js` | `true` for strings created by `dropPreset()` |
| `last` | `[number, number]` (`ms`) | `music.js` | Per-hand (`[0, 1]`) last pluck timestamp (`PLUCK_COOLDOWN_MS = 120`) |
| `pv` | `number` (`0..1`, init `0.5`) | `music.js` | Normalized pluck intersection position along string |
| `c2`, `c3` | `number` | `music.js` | Standing wave 2nd/3rd harmonic weights: `sin(2πv)/4`, `sin(3πv)/9` |
| `flareX`, `flareY` | `number` (stage px) | `music.js` | Last pluck/follow-up flare origin |
| `gone` | `boolean` (optional) | `music.js` | Marked `true` when thrown out of bounds; filtered out at frame end |
| `bowed` | `number` (optional count) | `touch.js` | Number of hands currently resting on / bowing this string |
| `bowK` | `number` (`0..1`, optional) | `touch.js` | Normalized position along string of the resting finger |
| `symAt` | `number` (`ms`, optional) | `touch.js` | Timestamp of last sympathetic resonance excitation |

In `pluck.js`, the string object reference `s` itself is passed as `key` to `pluck(idx, vel, s, delay)` and `hold(s)`, so `voices[]` identifies per-string audio voices by object identity (`v.key === key`).

### 3. How are strings positioned and rendered?

- **Positioning:**
  - Endpoints are normalized to stage dimensions (`W`, `H`) and converted to canvas pixels (`ax * W`, `ay * H`, `bx * W`, `by * H`) on every update and draw, so strings scale cleanly on window resize (`resize()` in `main.js`).
  - Freeform strings can occupy any position and angle.
  - `dropPreset()` (`P` key) removes existing `s.preset` strings and spawns 8 vertical harp strings (`notes = [0, 4, 7, 8, 10, 12, 13, 15]` = `G2, D3, G3, Bb3, D4, G4, Bb4, D5`), 4 on the left (`x = 0.06..0.225`, step `0.055`) and 4 on the right (`x = 0.775..0.94`, step `0.055`), vertically centered around `y = 0.5 ± lengthFor(n) * W / H / 2`.
- **Rendering (`public/musicdraw.js`, `public/musiclook.js`, `public/sparks.js`):**
  - Drawn onto `<canvas id="mx">` (`mctx`) using `globalCompositeOperation = 'lighter'`.
  - Each string is discretized into `SEGS = 28` segments (`pts` and `offs` `Float32Array`s) displaced along its unit normal `(nx, ny) = (-uy, ux)`.
  - Three visual themes (`musicLook` in `musiclook.js`, cycled via `Z`):
    1. **`'fire'` (default):** Shares `drawString()` geometry with `'spectrum'`, but replaces spectrum RGB colors with `FIRE_CSS` / `EMBER` heat-ramp colors (`HEAT_STOPS` in `sparks.js`) and attenuates glow size/opacity by `dk = 0.67` (`0.67` in `glow()` as well).
    2. **`'arc'` (`drawArcString`):** Crisp white core (`1.2 + 0.6*e` px, `2.5` when `held`) with narrow accent halo (`ACCENT_BLUE` `#2563EB` for cool voices, `ACCENT_AMBER` `#FFB347` for distorted guitar voices via `voiceTint()`). Standing wave uses `modes = 1 + Math.floor(s.note / 4)` and `fv = 2.5 + s.note * 0.9`. Features thin white shockwaves (`300 ms`), small white flares (`160 ms`), welding-spray sparks, and a still white/accent glow dot when bowed.
    3. **`'spectrum'` (`drawString`):** `wave()` sums fundamental + `c2` + `c3` + exponentially decaying (`exp(-age * 6)`) random crackle concentrated near `s.pv`. When loud (`e > 0.02`), renders `BANDS = 5` prism-fanned strands (`hueColor(s.note) = 5..14`), wide glow strokes, white core, flare (`450 ms`), expanding shockwave (`420 ms`), and `ECHOES = 4` traveling light pulses (`PULSE_MS = 300 ms`) synchronized to `ECHO_S` and `echoFb()`.
  - While `s.creating`, strings draw as dashed white lines (`DASH = [fs * 0.45, fs * 0.35]`). Otherwise, `ticksAndLabel` / `drawString` draw perpendicular ruler ticks at every even segment, end caps, and `NOTES[s.note].name` past endpoint `A`.
  - `drawMusic()` finishes with lightning arcs (`drawArcs`), pooled sparks (`drawSparks`), hard-strum frame flash/bloom (`fx.bloomAt`), and white fingertip dots (`hd.pts[16], hd.pts[17]`, radius `3.5`).

### 4. How does fingertip movement trigger a pluck?

- Pluck detection runs inside `onHandSample(slot, t)` (`public/music.js`), registered via `setFrameListener(onHandSample)` and invoked immediately by `tracking.js` after each camera frame's `ingest()`.
- It reads **unsmoothed** index fingertip coordinates (`slot.prevTipX, slot.prevTipY, slot.prevTipT` -> `slot.tipX, slot.tipY, slot.tipT`, landmark `8`) to eliminate One Euro filter latency. *(Note: `mouse` in `gestures.js` is not part of `hands[]` and never triggers `onHandSample`, so mouse users cannot pluck strings.)*
- **Gate checks:**
  1. `music.on` must be `true`.
  2. `updateTouch(slot, hi, t, W, H, fs)` runs first to handle any active bowed string.
  3. Ignores the hand if `slot.pinching` or `t - slot.lastPinchAt < PINCH_QUIET_MS` (`200 ms`), or `dt <= 0`.
- **Intersection & Speed:**
  - Tests the fingertip segment `(prevTipX, prevTipY) -> (tipX, tipY)` against every string `s` where `!s.creating && !s.held && t - s.last[hi] >= PLUCK_COOLDOWN_MS (120 ms) && !isTouching(hi, s)`.
  - Solves 2D line-segment intersection parameters `u` (along finger path) and `v` (along string); requires `0 <= u <= 1` and `0 <= v <= 1`.
  - Computes perpendicular crossing speed: `across = Math.abs(den) / Math.hypot(ex, ey) / dt / W` (stage widths/sec). Requires `across >= PLUCK_MIN_SPEED` (`0.25 W/s`).
- **Execution:**
  - Crossed strings in a single frame are sorted by `u` and staggered by `delay = r * Math.min(0.008, dt / hits.length)` seconds.
  - Velocity `vel = Math.min(1, Math.max(0.15, h.across / 3))`.
  - Calls `pluck(h.s.note, vel, h.s, delay)` and `resonate(h.s, music.strings, t, delay)`.
  - Updates `s.last[hi]`, `lastPluck[hi]`, `s.amp`, `s.at`, `s.pv`, `s.c2`, `s.c3`, `s.flareX/Y`, spawns sparks, emits `arcsFrom` if `vel >= ARC_VEL (0.55)`, tracks `fx.recent` for `BLOOM_PLUCKS (4 within 150 ms)`, and calls `afterPluck(hi, hits[hits.length - 1].s, t)` to arm resting-finger bowing.

### 5. Can multiple strings be played simultaneously?

**Yes**, subject to the following constraints:
- **Two hands simultaneously:** `hands[0]` and `hands[1]` have independent `last[hi]` cooldowns and independent `touch[hi]` bowing state, so both hands can pluck and/or bow different strings at the same time.
- **Multi-string strums:** Crossing multiple strings in one camera frame triggers all of them in crossing order (`u`), staggered by up to `8 ms` per string so chords arpeggiate cleanly within one frame interval.
- **Voice polyphony cap:** `pluck.js` caps active audio voices at `MAX_VOICES = 16` (`voices[]`). When exceeded, `makeRoom()` steals the oldest sympathetic note first, then the oldest unheld note, then the oldest note (50 ms linear release).
- **Per-string replacement:** Re-plucking the same string (`v.key === key`) replaces that string's ringing voice rather than stacking two voices on the same string.
- **Bowing limit:** Only the index fingertip (landmark 8) per hand is tracked (`touch = [null, null]`), so at most 2 strings can be bowed simultaneously, and a single-frame strum only arms `afterPluck` on the *last* string crossed (`hits[hits.length - 1].s`).

### 6. How is pitch calculated?

- **Fixed 16-note scale (`public/voices.js`):**
  - `SCALE` defines 16 notes (`idx = 0..15`) spanning `G2` (MIDI `43`) to `D5` (MIDI `74`): G minor pentatonic with added Dorian 2nd (`A2`) and 6th (`E3`) in the lower register (`G2, A2, Bb2, C3, D3, E3, F3, G3, Bb3, C4, D4, F4, G4, Bb4, C5, D5`).
  - Frequencies are equal-tempered: `freq = 440 * Math.pow(2, (midi - 69) / 12)`.
- **Logarithmic length-to-note mapping (`public/music.js`):**
  - `L_MIN = 0.06` (stage widths -> highest note `idx = 15`, `D5`)
  - `L_MAX = 0.45` (stage widths -> lowest note `idx = 0`, `G2`)
  - `span = Math.log(L_MAX / L_MIN)`
  - `noteFor(lenPx)`:
    ```js
    const t = Math.min(1, Math.max(0, Math.log(Math.max(lenPx / W, 1e-4) / L_MIN) / span));
    return Math.round((1 - t) * (NOTES.length - 1));
    ```
  - Inverse used by `dropPreset()`: `lengthFor(idx) = L_MIN * Math.exp(span * (1 - idx / (NOTES.length - 1)))`.
- **Static after creation:** `s.note` is computed during creation (`updateCreate`) or preset spawn (`dropPreset`) and is never recalculated afterward. Bowing position (`N.k` via `holdTone`) modulates filter brightness only, not pitch.

### 7. Which instrument voices currently exist, and how are they implemented?

`VOICES` in `public/pluck.js` defines 7 voices (`0..6`), selected by `V` (cycle) or `1`–`7` (direct):

| Index | Name | Module | Audio Bus | Synthesis Implementation |
|---|---|---|---|---|
| `0` | `clean guitar` | `voices.js` | `bus.fx` (chorus -> phaser -> `bus.input`) | **Dry:** Cached Karplus-Strong buffer (`damp = 0.9993, 4s`, `playbackRate` pitch correction) -> `3800 Hz` LP. **Trippy:** KS pluck (`0.6`) + e-bow body (`triangle` `f` + `sine` `2f` -> `1800 Hz` LP) + `2f` shimmer partial + `0.13 Hz` drift LFO (active on hold). |
| `1` | `singing lead` | `voices.js` | `bus.fx` | **Dry:** KS (`0.9997, 5s`) -> `3x` drive -> `tanh(4x)` softClip (2x OS) -> `900 Hz` peak (`+6 dB`) -> `3000 Hz` LP -> swell envelope + delayed `5.4 Hz` vibrato. **Trippy:** KS pluck (`0.35`) + detuned `sawtooth`/`triangle` (`±4 cents`) -> `2.5x` drive -> softClip -> `900 Hz` peak (`+5 dB`) -> `2600 Hz` LP + `5.2 Hz` vibrato + `2f` shimmer + `0.13 Hz` drift. |
| `2` | `analog synth` | `voices.js` | `bus.input` (bypasses `fx`) | 2 detuned `sawtooth` (`±9 cents`) + `-1 oct` `square` (`0.3` gain) with `60 ms` portamento glide (when `< 0.5 s` since prior note) -> resonant LP (`Q = 7` dry / `Q = 6` trippy, sweeping `14f` down to `2.5f` / `1.2f`). **Trippy** adds `2f` shimmer + `0.13 Hz` drift. |
| `3` | `doom` | `metal.js` | `metalBus.input` | Power-chord KS (`[1, 1.4983, 2]` with levels `[1, 0.8, 0.45]`, `damp = 0.9996, 6s`) + sustaining `sawtooth` body (`0.05`) summed into `amp()`: `drive = 10` (attenuated above `G4` and by active voice density) -> 4x OS asymmetric `tanh` clipper (`asym = 0.18`) -> `80 Hz` HP -> `160 Hz` `+6 dB` -> `650 Hz` `-5 dB` -> 24 dB `3200 Hz` cabinet LP -> env (`tau = 3.2s`, `level = 0.225`, `4.6 Hz` hold vibrato `0.006`). |
| `4` | `metal` | `metal.js` | `metalBus.input` | Same topology as `doom`: power-chord `[1, 1.4983, 2]` (`[1, 0.85, 0.4]`), `drive = 22`, `asym = 0.12`, `hp = 110 Hz`, `bump = 140 Hz +4 dB`, `scoop = 720 Hz -7 dB`, `lp = 4800 Hz`, `tau = 1.3s`, `level = 0.21`, `vib = 0.004`. |
| `5` | `lead` | `metal.js` | `metalBus.input` | Same topology, single string (`chord = [[1, 1]]`), `drive = 5`, `asym = 0.1`, `hp = 90 Hz`, `bump = 220 Hz +3 dB`, `scoop = 700 Hz -2 dB`, `lp = 4200 Hz`, `tau = 2.6s`, `level = 0.3`, `vib = 0.009`. |
| `6` | `dark synth` | `metal.js` | `metalBus.input` (bypasses clipper) | 3 stereo-spread detuned `sawtooth`s (`[-8, 0, +8]` cents, pans `[-0.5, 0, +0.5]`) -> 24 dB resonant LP (`600 -> 2500 -> 660 Hz`, `Q = 3.5`) + sine sub (`f/2`, `0.35` gain, bypasses LP) -> env (`attack = 15 ms`, `tau = 1.6s`, `level = 0.6`) + `0.9 Hz` hold vibrato (`0.004`). |

### 8. How are volume, velocity, resonance and effects handled?

- **Velocity & Loudness:**
  - `vel = Math.min(1, Math.max(0.15, h.across / 3))` (`music.js`).
  - Output scaling: `(0.3 + 0.7 * vel)` in `voices.js`; `K.level * (0.45 + 0.55 * vel)` in `metal.js`.
  - Stereo pan is pitch-mapped across `[-0.35, +0.35]` (`voices.js`) or `[-0.3, +0.3]` (`metal.js`).
  - Preview plucks use `vel = 0.12`; phrase follow-ups drop `-3 dB` per step (`phrase.js`); sympathetic answers are scaled by `0.1` (`voices.js`) or `0.08` (`metal.js`) at `vel = 0.6`.
- **Density Ducking & Mastering:**
  - `musicbus.js` `duck(n)`: for `n > 4` voices, scales echo feedback and hall shimmer/send by `k = Math.max(0.5, 1 - (n - 4) * 0.07)`. Ends in `-12 dB` compressor -> `0.8` gain -> `28 Hz` HP (`masterTail`).
  - `metal.js` `duck(n)`: tracks `bus.notes = n`, scales `dens.gain` by `Math.max(0.5, Math.sqrt(3 / n))` for `n > 3`, reduces per-voice clipper input via `density = 1 / (1 + 0.06 * Math.max(0, bus.notes - 2))`, and ducks echo feedback + hall wet by `k`. Ends in `-16 dB` compressor -> `0.7` gain -> `28 Hz` HP -> `0.5` gain -> 4x OS soft ceiling (`ceilCurve`, capped at `-1 dBFS` / `0.89`).
- **Sympathetic Resonance & Bowing (`public/touch.js`, `public/pluck.js`):**
  - `resonate()` triggers `sympathetic()` on other non-creating strings `7` (fifth) or `12` (octave) semitones away when `trippy` is on, except for distorted guitars (`doom`, `metal`, `lead`) where it is disabled to avoid clipper mud.
  - **Bowing (`updateTouch`):** Keeping the plucking fingertip within `NEAR = 0.9 * fs` for `HOLD_MS = 150 ms` calls `hold(s)`, sustaining gain and enabling drift/vibrato until the finger moves beyond `LEAVE = 1.4 * fs`, pinches, or leaves frame (`unhold(s)`). Finger position `N.k` (`0..1`) sweeps filter cutoff via `holdTone(s, N.k)` (`toneVoice` / `toneMetal`).
- **Effects Buses (`Y` depth toggle, `J` drone, `A` phrase mode):**
  - `musicbus.js` (`bus`): `fx` chain (`18 ms` chorus -> 4-stage allpass phaser), ping-pong delay (`ECHO_S = 0.41s`, `2600 Hz` LP, `0.55 Hz` wobble, `0.40`/`0.55` FB, stereo drift + `240 Hz` HP in trippy), `1.2 s` plate reverb, `4.5 s` shimmer hall, whole-bus `0.07 Hz` phaser, and `G2/D3/G1` `J` drone.
  - `metalBus` (`metal.js`): dark ping-pong echo (`0.44 s`, `2700 Hz` LP, `0.5` FB in trippy), `4 s` dark hall (trippy) or `0.5 s` room (dry), and amp/synth `J` drone.
  - `phrase.js` (`A` key, default on for voices `3..6`): groups plucks within `STRUM_MS = 150 ms`, picks lowest & highest (`pickStarts`), schedules 3 scale follow-up notes on a `96 BPM` eighth-note grid (`0.3125 s`), and syncs both buses' echo delay to `ECHO_PHRASE = 0.46875 s` (dotted eighth).
- **Clap Self-Rejection (`sound.js`):** `pluck.js` and `sound.js` stamp `noteOwnSound(at)` into `ownSoundTimes` so acoustic clap detection ignores app-generated plucks, UI SFX, and drone starts.

### 9. Can existing strings be repositioned, resized or deleted?

- **Repositioned:** **Yes.** Pinching within `fs * GRAB_D` (`0.9 * fs`) of a string (when `!touchBusy(i)`) and holding for `GRAB_HOLD_MS = 120 ms` (staying within `1.5 * GRAB_D * fs`) grabs the string (`s.held = true`), translating both `(ax, ay)` and `(bx, by)` rigidly by stored offsets `(oax, oay, obx, oby)` until release (`music.js` lines 112–125). Works with both hands and mouse.
- **Resized / Rotated / Retuned:** **No.** Once `s.creating` becomes `false`, there are no endpoint handles, two-hand stretch gestures, or pitch-recalculation paths for existing strings.
- **Deleted:** **Yes**, via:
  1. **Throw out of frame:** Releasing a grabbed string faster than `THROW_MIN` (`0.45 W/s`) applies velocity `(vx, vy)` with exponential damping (`FRICTION = 2.4`); when midpoint `(mx, my)` exits `[-0.02, 1.02]`, `s.gone = true` removes it.
  2. **Open-hand swipe (`flingStrings`):** Horizontal open-hand swipe (not vetoed by clap or strum) flings all non-held, non-creating strings sideways off-screen.
  3. **Clear (`C` key):** `clearStrings()` clears `music.strings = []` immediately, cancels phrases, and releases touches. *(Also, releasing a two-hand creation pinch shorter than `0.6 * L_MIN * W` cancels it before creation, and `dropPreset()` replaces prior `preset: true` strings.)*

### 10. What would need to change to support six fixed guitar strings?

1. **String Model & Interaction Locking (`music.js`):**
   - Add a `locked` / `fixed` property (or fixed-instrument mode flag) so `updateMusic` disables `GRAB_HOLD_MS` grabbing, throwing, `create` stretching, and `flingStrings` / `clearStrings` deletion on fixed guitar strings.
   - Replace/supplement `dropPreset()` with a 6-string guitar geometry (e.g., 6 parallel horizontal or slightly angled strings stacked vertically across a strum zone) tuned to standard guitar MIDI pitches (`E2=40, A2=45, D3=50, G3=55, B3=59, E4=64`).
2. **Decouple Pitch from the 16-Note Pentatonic `SCALE` (`voices.js`, `music.js`, `touch.js`, `phrase.js`, `musicdraw.js`):**
   - `NOTES` currently starts at `G2` (MIDI 43) and lacks `E2` (40), `B3` (59), `E4` (64), and chromatic fret notes.
   - Store `midi` / `freq` / `label` directly on each string (or expand `NOTES` to chromatic `E2..E6`), switch `voices.js` `ks()` to frequency-keyed caching (like `metal.js` `ksString()`), and normalize visual/pan/decay calculations (`tauFor`, `hueColor`, `drawArcString` `modes`/`fv`, `pan.pan`) over MIDI range rather than `0..15` `NOTES` indices.
   - Update `touch.js` `resonate()` to use string MIDI values directly, and guard/adapt `phrase.js` `patternFor()` (currently assumes 16-index pentatonic offsets).
3. **Voicing & Polyphony Adjustments (`metal.js`, `pluck.js`):**
   - `doom` and `metal` hardcode 3-string power chords (`K.chord = [[1, 1], [1.4983, 0.8], [2, 0.45]]`) per pluck. A 6-string strum creates 18 KS buffers + 18 oscillators, colliding with `MAX_VOICES = 16`. Fixed guitar mode should offer single-note voicing (`[[1, 1]]`) or raise/manage `MAX_VOICES` and disable default `phraseOn` for multi-string guitar strums unless explicitly enabled.
4. **Fretting Support (if pitched beyond 6 open notes):**
   - Currently `s.note` is static and `holdTone(s, N.k)` only sweeps filter cutoff. Supporting fretted notes requires designating a fret hand (or neck zone on `ax..bx`), mapping `N.k` to discrete fret offsets (`midi + fret`), drawing fret markers in `musicdraw.js`, and either re-plucking or dynamically updating `osc.frequency` / `src.playbackRate`.

### 11. What would need to change to support unlimited freeform strings?

`music.strings` has no hardcoded array cap, so structural changes center on audio, pitch, editing ergonomics, and rendering scalability:

1. **Audio Voice Budget & Sympathetic Scaling (`pluck.js`, `touch.js`, `musicbus.js`, `metal.js`, `sound.js`):**
   - `MAX_VOICES = 16` (`pluck.js`) will prematurely steal ringing strings in dense freeform fields. Raise `MAX_VOICES` (or separate primary vs. sympathetic budgets), cap sympathetic triggers per pluck (`resonate()` in `touch.js` currently fires on *every* matching octave/fifth string), extend `ownSoundTimes` beyond `64` if needed, and strengthen `duck(n)` past its current `0.5` floor (`n >= 11`) so dense mixes do not saturate.
2. **Continuous / Chromatic Pitch Mapping (`music.js`, `voices.js`):**
   - Extend `noteFor()` and `NOTES` beyond the 16-note `G2..D5` pentatonic set (e.g., full chromatic scale or continuous microtonal length-to-frequency mapping) and unify `voices.js` `ks()` on frequency-based caching (`ksString()`).
3. **Dense-Field Editing & Post-Creation Resizing (`music.js`):**
   - Change `onPinchStart` (`music.strings.find(...)`) to pick the *closest* string within `fs * GRAB_D` so overlapping strings don't grab unpredictably by creation order.
   - Add endpoint handle grabbing (`dist(p, A)` / `dist(p, B)`) to resize, rotate, and live-retune existing strings after `s.creating` ends.
4. **Rendering & Effect Caps (`musicdraw.js`, `sparks.js`, `music.js`):**
   - `drawString()` in `'spectrum'`/`'fire'` runs `5` prism band passes + `3` glow passes + `4` echo pulses + radial sprite blits per ringing string (`SEGS = 28` each). For large string counts, add off-screen culling, adaptive `SEGS` / reduced prism passes when many strings ring, and guard overlapping note labels (`ticksAndLabel`).
   - Note fixed caps: `SPARK_CAP = 1600` (`sparks.js` ring buffer) and `fx.arcs` cap `16` (`music.js`).

### 12. Which existing components can be reused without modification?

- `public/tracking.js` — Unsmoothed `tipX`/`tipY`/`prevTipX`/`prevTipY`, One Euro smoothed landmarks, pinch hysteresis, handedness slots, `setFrameListener`, `setTestHands`, `setFlipInput`.
- `public/sound.js` — `AudioContext` lifecycle, mute state, UI SFX sets, `ownSoundTimes` / `noteOwnSound`.
- `public/clap.js`, `public/clapsound.js`, `public/clap-worklet.js` — Visual + acoustic clap mode switching.
- `public/swipe.js` — Open-hand horizontal swipe detector with veto hook.
- `public/sparks.js` — Zero-allocation typed-array spark pool, sprite glows, and fire/spectrum/arc palettes.
- `public/musicbus.js` — Clean/lead/synth effects graph (chorus, phaser, ping-pong echo, plate, shimmer hall, compressor, drone, `duck`, `setEcho`, `setDepth`).
- `public/musiclook.js` — Look cycling (`fire`, `arc`, `spectrum`) and accent query.
- `public/cursors.js` — Hand skeleton and pinch cursor overlays.
- `public/metal.js` (utilities & bus) — `masterTail`, `buildMetalBus`, `ksString`, `holdMetal`, `toneMetal`, `unholdMetal` are already frequency-agnostic and reusable unmodified.
- `vendor/` — Vendored MediaPipe WASM runtime and `hand_landmarker.task` model.

---

## Proposed Migration Plan for AirStrings

The migration preserves all existing hand tracking (`tracking.js`), gesture/clap/swipe detection, Web Audio effects buses (`musicbus.js`, `metal.js`), and test hooks (`window.__gp`, `window.__test`).

1. **Phase 1 — Frequency/MIDI Decoupling (Backward-Compatible Foundation)**
   - Allow string objects to carry `{ midi, freq, label }` alongside legacy `note` index (`0..15`).
   - Update `voices.js` (`ks`, `startDry`, `startTrippy`), `metal.js` (`startMetal`, `startDarkSynth`), `musicdraw.js`, and `touch.js` (`resonate`) to read `{ freq, midi, label }` when present and fall back to `NOTES[idx]` when omitted.
   - Normalize visual/pan/decay curves over `[MIDI_MIN, MIDI_MAX]` (`40..76`) rather than `NOTES.length`.
2. **Phase 2 — String Capabilities & Interaction Separation (`music.js`)**
   - Add string behavior flags: `locked` (skip grab/throw/swipe-fling) and `editable` (allow endpoint resize/retune).
   - Replace `music.strings.find(...)` in `onPinchStart` with nearest-distance selection within `fs * GRAB_D`.
   - Keep `onHandSample` segment-crossing pluck detection and `touch.js` bowing intact as the shared play engine for both modes.
3. **Phase 3 — Six-String Fixed Guitar Mode**
   - Add a `guitar` preset/mode spawning 6 `locked` strings (`E2, A2, D3, G3, B3, E4`) in a playable horizontal/angled layout.
   - Support single-note guitar voicing (`chord: [[1, 1]]` option on `doom`/`metal`) and disable default `phraseOn` auto-arpeggiation in guitar mode so 6-string strums fit cleanly inside the polyphony budget.
   - Optionally map resting-finger `N.k` (or a dedicated fret hand) to discrete fret pitch shifts + visual fret markers in `musicdraw.js`.
4. **Phase 4 — Unlimited Freeform Strings & Scaling**
   - Add endpoint-handle grabbing on unlocked strings to resize, rotate, and retune existing strings in place.
   - Add chromatic/continuous pitch mapping option in `noteFor()`, cap sympathetic excitations per pluck (`MAX_SYM_PER_PLUCK`), raise `MAX_VOICES` with soft-stealing priority (`sym` -> oldest unheld -> oldest), and extend `duck(n)` scaling for high voice counts.
   - Add `musicdraw.js` LOD/culling (fewer prism passes / skip off-screen strings) when ringing string counts are high.
5. **Phase 5 — Verification**
   - Run existing `window.__gp` / `window.__test` synthetic-hand checks to verify zero regression in default harp/freeform plucking, bowing, clap toggling, and audio output, then add verification cases for 6-string guitar strums, locked-string protection, and dense freeform voice stealing.
