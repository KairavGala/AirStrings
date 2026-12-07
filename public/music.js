// AirStrings unified music engine: supports 3 explicit instrument configurations
// ('guitar' | 'freeform' | 'both'), independent state preservation across switches,
// independent per-instrument sampled/synth routing, length-based Freeform pitch,
// and hand-first / mouse-fallback plucking with diagnostics.

import { hands, setFrameListener, detectStats, HIST_LEN } from './tracking.js';
import { NOTES, resolvePitch, pluck, prepareStrings, preloadInstrument, lingerFor, isTrippy, cancelPhrases, setFollowHook, selectVoice } from './pluck.js';
import { midiToFreq, midiToLabel } from './voices.js';
import { buildGuitarStrings, resolveChordFrets, TUNINGS, CHORD_PRESETS, GUITAR_ZONE_BOTH, GUITAR_ZONE_SOLO } from './guitar.js';
import { getInstrumentById, getInstrumentByVoiceIndex } from './instruments.js';
import { spawn, burst, updateSparks, sparkCount } from './sparks.js';
import { play } from './sound.js';
import { musicLook, accentFor } from './musiclook.js';
import { afterPluck, isTouching, updateTouch, checkTouches, releaseAll, resonate, touchBusy } from './touch.js';

const L_MIN = 0.06;
const L_MAX = 0.45;
const PLUCK_COOLDOWN_MS = 120;
const GRAB_D = 0.95;
const GRAB_HOLD_MS = 110;
const BLOOM_PLUCKS = 4;
const ARC_VEL = 0.55;
const THROW_MIN = 0.45;
const FRICTION = 2.4;

export const SENSITIVITY_PRESETS = {
  low: { minSpeed: 0.28, endSlack: 0.0, pinchQuietMs: 180 },
  normal: { minSpeed: 0.16, endSlack: 0.025, pinchQuietMs: 120 },
  high: { minSpeed: 0.10, endSlack: 0.04, pinchQuietMs: 60 },
};

export const hueColor = (note) => 5 + Math.round(9 * Math.max(0, Math.min(NOTES.length - 1, note)) / (NOTES.length - 1));

export const fx = { arcs: [], bloomAt: -1e9, recent: [] };

export const music = { on: false, config: 'both', mode: 'unified', strings: [] };

export const guitarState = {
  visible: true,
  tuning: 'standard',
  chord: 'Open',
  frets: [0, 0, 0, 0, 0, 0],
  lastOpenFrets: [0, 0, 0, 0, 0, 0],
  selectedIndex: 0,
  instrumentId: 'sampled-electric-clean',
  voiceIndex: 0,
};

export const freeformState = {
  autoPitchByLength: true,
  scaleLock: 'chromatic',
  midi: 55,
  label: 'G3',
  selected: null,
  instrumentId: 'synth-clean-guitar',
  voiceIndex: 0,
};

export const diagnostics = {
  sensitivity: 'normal',
  camFps: 0,
  detectMs: 0,
  tipSpeed: 0,
  crossings: 0,
  accepted: 0,
  rejected: { slow: 0, cooldown: 0, pinching: 0, pinchQuiet: 0, touching: 0, muted: 0, uiBlocked: 0 },
  lastEvent: 'idle',
  lastRejectReason: '',
  lastPluckAt: 0,
};

let W = 1, H = 1, fs = 20;
let create = null;
let savedFreeform = [];
let uiHitTest = () => false;
let recordEventHook = null;

const grabs = [0, 1, 2].map(() => ({
  s: null, pending: null, end: 'body',
  oax: 0, oay: 0, obx: 0, oby: 0,
  startX: 0, startY: 0, startAt: 0, was: false, empty: false,
}));

export function setMusicStage(w, h, f) { W = w; H = h; fs = f; }
export function setUiHitTest(fn) { uiHitTest = typeof fn === 'function' ? fn : () => false; }
export function setRecordEventHook(fn) { recordEventHook = typeof fn === 'function' ? fn : null; }
export const isHoldingString = (i) => !!grabs[i].s;
export const hasGuitarActive = () => music.config === 'guitar' || music.config === 'both';
export const hasFreeformActive = () => music.config === 'freeform' || music.config === 'both';

const span = Math.log(L_MAX / L_MIN);
function pitchForLength(lenPx) {
  const t = Math.min(1, Math.max(0, Math.log(Math.max(lenPx / W, 1e-4) / L_MIN) / span));
  if (freeformState.scaleLock === 'pentatonic') {
    const idx = Math.round((1 - t) * (NOTES.length - 1));
    return resolvePitch(idx);
  }
  const midi = Math.round(76 - t * (76 - 40));
  return resolvePitch({ midi });
}
const lengthFor = (idx) => L_MIN * Math.exp(span * (1 - idx / (NOTES.length - 1)));

function makeFreeformString(ax, ay, bx, by, pitch) {
  const p = resolvePitch(pitch);
  return {
    ax, ay, bx, by,
    midi: p.midi, freq: p.freq, label: p.label,
    note: p.idx >= 0 ? p.idx : undefined,
    kind: 'freeform',
    locked: false, editable: true, muted: false, preset: false,
    amp: 0, at: -1e9, pluckFlashAt: -1e9, held: false, vx: 0, vy: 0, creating: false,
    last: [-1e9, -1e9], pv: 0.5, c2: 0, c3: 0,
  };
}

function optsForString(s) {
  if (s.kind === 'guitar') {
    return {
      channel: 'guitar',
      instrumentId: guitarState.instrumentId,
      voice: guitarState.voiceIndex,
      singleNote: true,
      allowPhrase: false,
    };
  }
  return {
    channel: 'freeform',
    instrumentId: freeformState.instrumentId,
    voice: freeformState.voiceIndex,
    singleNote: false,
    allowPhrase: true,
  };
}

function currentFreeformList() {
  return hasFreeformActive() ? music.strings.filter((s) => s.kind !== 'guitar' && !s.gone) : savedFreeform;
}

function syncStringsToConfig() {
  const guitarList = (() => {
    if (!hasGuitarActive()) return [];
    const solo = music.config === 'guitar';
    const zone = solo ? GUITAR_ZONE_SOLO : GUITAR_ZONE_BOTH;
    const existing = music.strings.filter((s) => s.kind === 'guitar');
    if (existing.length === 6) {
      const tuning = TUNINGS[guitarState.tuning] || TUNINGS.standard;
      existing.forEach((s, i) => {
        const st = tuning.strings[i];
        const fret = guitarState.frets[i];
        s.ax = zone.ax; s.bx = zone.bx;
        s.openMidi = st.midi;
        s.openLabel = st.label;
        s.fret = fret;
        s.muted = fret < 0;
        s.midi = s.muted ? st.midi : st.midi + fret;
        s.freq = midiToFreq(s.midi);
        s.label = midiToLabel(s.midi);
      });
      return existing;
    }
    return buildGuitarStrings(guitarState.tuning, guitarState.chord, guitarState.frets, solo);
  })();

  const freeformList = hasFreeformActive() ? savedFreeform : [];
  music.strings = [...guitarList, ...freeformList];
}

function resetInteractions() {
  cancelPhrases();
  releaseAll();
  for (const g of grabs) {
    if (g.s) g.s.held = false;
    g.s = null; g.pending = null; g.empty = false; g.end = 'body';
  }
  if (create) {
    const idx = music.strings.indexOf(create.s);
    if (idx >= 0) music.strings.splice(idx, 1);
    create = null;
  }
}

/** Switches between 'guitar' (Guitar Only), 'freeform' (Freeform Only), and 'both', preserving all strings & settings. */
export function setInstrumentConfig(cfg) {
  const next = cfg === 'guitar' || cfg === 'freeform' || cfg === 'both' ? cfg : 'both';
  if (music.config === next && music.strings.length > 0) return next;
  // Snapshot active freeform strings before clearing transient interactions
  if (hasFreeformActive()) {
    savedFreeform = music.strings.filter((s) => s.kind !== 'guitar' && !s.creating && !s.gone);
  }
  resetInteractions();
  music.config = next;
  guitarState.visible = hasGuitarActive();
  syncStringsToConfig();
  if (!hasFreeformActive()) {
    freeformState.selected = null;
  } else if (freeformState.selected && !music.strings.includes(freeformState.selected)) {
    freeformState.selected = savedFreeform[savedFreeform.length - 1] || null;
  }
  return next;
}

export function setGuitarVisible(on) {
  if (on) return setInstrumentConfig(hasFreeformActive() ? 'both' : 'guitar');
  return setInstrumentConfig('freeform');
}

export function setSensitivity(level) {
  if (!SENSITIVITY_PRESETS[level]) return diagnostics.sensitivity;
  diagnostics.sensitivity = level;
  return level;
}

export function setGuitarTuning(tuningId) {
  if (!TUNINGS[tuningId]) return guitarState.tuning;
  guitarState.tuning = tuningId;
  if (guitarState.chord === 'Custom') guitarState.chord = 'Open';
  guitarState.frets = [...resolveChordFrets(guitarState.tuning, guitarState.chord)];
  if (hasFreeformActive()) savedFreeform = music.strings.filter((s) => s.kind !== 'guitar' && !s.gone);
  syncStringsToConfig();
  return guitarState.tuning;
}

export function setGuitarChord(chordId) {
  if (!CHORD_PRESETS[chordId]) return guitarState.chord;
  guitarState.chord = chordId;
  guitarState.frets = [...resolveChordFrets(guitarState.tuning, guitarState.chord)];
  guitarState.frets.forEach((f, i) => { if (f >= 0) guitarState.lastOpenFrets[i] = f; });
  if (hasFreeformActive()) savedFreeform = music.strings.filter((s) => s.kind !== 'guitar' && !s.gone);
  syncStringsToConfig();
  return guitarState.chord;
}

export function selectGuitarString(idx) {
  guitarState.selectedIndex = Math.max(0, Math.min(5, Math.round(idx)));
  return guitarState.selectedIndex;
}

export function setGuitarStringFret(idx, fret) {
  const i = Math.max(0, Math.min(5, Math.round(idx)));
  const f = Math.max(-1, Math.min(15, Math.round(fret)));
  guitarState.selectedIndex = i;
  guitarState.frets[i] = f;
  if (f >= 0) guitarState.lastOpenFrets[i] = f;
  guitarState.chord = 'Custom';
  if (hasFreeformActive()) savedFreeform = music.strings.filter((s) => s.kind !== 'guitar' && !s.gone);
  syncStringsToConfig();
  const gs = music.strings.find((s) => s.kind === 'guitar' && s.stringIndex === i);
  if (gs && !gs.muted) {
    gs.amp = 0.32;
    gs.at = performance.now();
    pluck(gs, 0.28, 'preview', 0, optsForString(gs));
  }
  return f;
}

export function toggleGuitarStringMute(idx) {
  const i = Math.max(0, Math.min(5, Math.round(idx)));
  const cur = guitarState.frets[i];
  const next = cur < 0 ? (guitarState.lastOpenFrets[i] >= 0 ? guitarState.lastOpenFrets[i] : 0) : -1;
  return setGuitarStringFret(i, next);
}

export function setGuitarInstrument(id) {
  const inst = getInstrumentById(id);
  guitarState.instrumentId = inst.id;
  if (inst.engine === 'synth') guitarState.voiceIndex = inst.voiceIndex;
  else preloadInstrument(inst.id);
  return inst.id;
}

export function setFreeformInstrument(id) {
  const inst = getInstrumentById(id);
  freeformState.instrumentId = inst.id;
  if (inst.engine === 'synth') {
    freeformState.voiceIndex = inst.voiceIndex;
    selectVoice(inst.voiceIndex);
  } else {
    preloadInstrument(inst.id);
  }
  return inst.id;
}

export function setGuitarVoice(voiceIdx) {
  const inst = getInstrumentByVoiceIndex(voiceIdx);
  return setGuitarInstrument(inst.id);
}

export function setFreeformVoice(voiceIdx) {
  const inst = getInstrumentByVoiceIndex(voiceIdx);
  return setFreeformInstrument(inst.id);
}

export function setFreeformNote(midi) {
  const m = Math.max(24, Math.min(96, Math.round(Number(midi))));
  freeformState.midi = m;
  freeformState.label = midiToLabel(m);
  const sel = freeformState.selected;
  if (hasFreeformActive() && sel && sel.kind !== 'guitar' && !sel.locked && music.strings.includes(sel)) {
    sel.midi = m;
    sel.freq = midiToFreq(m);
    sel.label = freeformState.label;
    sel.note = undefined;
    sel.amp = 0.35;
    sel.at = performance.now();
    pluck(sel, 0.25, 'preview', 0, { ...optsForString(sel), allowPhrase: false });
  }
  return freeformState.label;
}

export function setAutoPitchByLength(on) {
  freeformState.autoPitchByLength = !!on;
  return freeformState.autoPitchByLength;
}

export function setFreeformScaleLock(mode) {
  freeformState.scaleLock = mode === 'pentatonic' ? 'pentatonic' : 'chromatic';
  return freeformState.scaleLock;
}

export function addFreeformString(pitch = null) {
  if (!hasFreeformActive()) setInstrumentConfig('both');
  const list = currentFreeformList();
  const baseX = music.config === 'freeform' ? 0.22 : 0.56;
  const spanX = music.config === 'freeform' ? 0.14 : 0.08;
  const x = baseX + (list.length % 5) * spanX;
  const p = pitch ? resolvePitch(pitch) : resolvePitch({ midi: freeformState.midi, label: freeformState.label });
  const half = freeformState.autoPitchByLength
    ? (lengthFor(p.idx >= 0 ? p.idx : Math.round(Math.max(0, Math.min(15, (p.midi - 40) / 36 * 15)))) * W / H / 2)
    : 0.22;
  const cy = 0.52;
  const s = makeFreeformString(x, Math.max(0.16, cy - half), x, Math.min(0.88, cy + half), p);
  music.strings.push(s);
  savedFreeform = music.strings.filter((q) => q.kind !== 'guitar');
  freeformState.selected = s;
  play('release');
  return s;
}

export function deleteSelectedString() {
  const sel = freeformState.selected;
  if (!hasFreeformActive() || !sel || sel.kind === 'guitar' || sel.locked) return false;
  const idx = music.strings.indexOf(sel);
  if (idx < 0) return false;
  music.strings.splice(idx, 1);
  savedFreeform = music.strings.filter((q) => q.kind !== 'guitar');
  freeformState.selected = savedFreeform[savedFreeform.length - 1] || null;
  play('whoosh');
  return true;
}

export function dropPreset() {
  if (!hasFreeformActive()) setInstrumentConfig('both');
  music.strings = music.strings.filter((s) => s.kind === 'guitar' || !s.preset);
  const notes = [0, 4, 7, 8, 10, 12, 13, 15];
  const solo = music.config === 'freeform';
  notes.forEach((n, i) => {
    const x = solo ? (i < 4 ? 0.08 + i * 0.06 : 0.74 + (i - 4) * 0.06) : (0.55 + i * 0.053);
    const half = lengthFor(n) * W / H / 2;
    const s = makeFreeformString(x, 0.52 - half, x, 0.52 + half, n);
    s.preset = true;
    music.strings.push(s);
  });
  savedFreeform = music.strings.filter((q) => q.kind !== 'guitar');
  freeformState.selected = savedFreeform[savedFreeform.length - 1] || null;
  play('open');
}

export function clearFreeformStrings() {
  cancelPhrases();
  releaseAll();
  const hadFreeform = music.strings.some((s) => s.kind !== 'guitar' && !s.locked);
  music.strings = music.strings.filter((s) => s.kind === 'guitar' || s.locked);
  savedFreeform = [];
  freeformState.selected = null;
  if (create) create = null;
  if (hadFreeform) play('whoosh');
}
export const clearStrings = clearFreeformStrings;

function distToString(s, px, py) {
  const ax = s.ax * W, ay = s.ay * H, dx = s.bx * W - ax, dy = s.by * H - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

function nearestEditableString(px, py, maxDist) {
  let best = null, bestD = maxDist;
  for (const q of music.strings) {
    if (q.locked || q.kind === 'guitar' || q.held || q.creating) continue;
    const d = distToString(q, px, py);
    if (d < bestD) { best = q; bestD = d; }
  }
  return best;
}

export function selectNearPoint(px, py) {
  let best = null, bestD = fs * 1.4;
  for (const s of music.strings) {
    if (s.creating) continue;
    const d = distToString(s, px, py);
    if (d < bestD) { best = s; bestD = d; }
  }
  if (!best) return null;
  if (best.kind === 'guitar') selectGuitarString(best.stringIndex);
  else freeformState.selected = best;
  return best;
}

export function startMouseCreate(px, py) {
  if (!hasFreeformActive() || create) return;
  const initPitch = freeformState.autoPitchByLength
    ? pitchForLength(L_MIN * W)
    : resolvePitch({ midi: freeformState.midi, label: freeformState.label });
  const s = makeFreeformString(px / W, py / H, px / W, py / H, initPitch);
  s.creating = true;
  music.strings.push(s);
  create = { a: 2, b: 2, s, mouseOnly: true };
}

export function updateMusic(pointers, now, dt) {
  checkTouches(hands);
  const canEditFreeform = hasFreeformActive();

  for (let i = 0; i < pointers.length; i++) {
    const p = pointers[i], g = grabs[i];
    const overUi = p.visible && uiHitTest(p.x, p.y);
    const pinch = canEditFreeform && p.visible && p.pinching && !overUi && !(create?.mouseOnly && i === 2);
    if (pinch && !g.was) {
      g.startX = p.x; g.startY = p.y; g.startAt = now;
      const s = i < 2 && touchBusy(i) ? null : nearestEditableString(p.x, p.y, fs * GRAB_D * 1.2);
      if (s) {
        freeformState.selected = s;
        const da = Math.hypot(p.x - s.ax * W, p.y - s.ay * H);
        const db = Math.hypot(p.x - s.bx * W, p.y - s.by * H);
        const end = da < fs * 1.3 && da <= db ? 'a' : db < fs * 1.3 ? 'b' : 'body';
        g.pending = { s, at: now, end };
      } else {
        g.empty = true;
        for (let j = 0; j < pointers.length; j++) {
          if (j === i || !grabs[j].empty || !pointers[j].pinching || create) continue;
          const q = pointers[j];
          const initPitch = freeformState.autoPitchByLength
            ? pitchForLength(Math.hypot(p.x - q.x, p.y - q.y))
            : resolvePitch({ midi: freeformState.midi, label: freeformState.label });
          const s2 = makeFreeformString(q.x / W, q.y / H, p.x / W, p.y / H, initPitch);
          s2.creating = true;
          music.strings.push(s2);
          create = { a: j, b: i, s: s2, mouseOnly: false };
        }
      }
    } else if (!pinch && g.was) {
      g.empty = false;
      g.pending = null;
      if (g.s) {
        const s = g.s;
        s.held = false; g.s = null;
        if (g.end === 'body' && Math.hypot(p.vx / W, p.vy / W) > THROW_MIN) {
          s.vx = p.vx / W; s.vy = p.vy / H; play('whoosh');
        } else {
          play('release');
        }
        g.end = 'body';
      }
    }
    if (g.pending && pinch && now - g.pending.at >= GRAB_HOLD_MS) {
      const s = g.pending.s, end = g.pending.end;
      g.pending = null;
      if (!s.held && !s.locked && s.kind !== 'guitar' && distToString(s, p.x, p.y) < fs * GRAB_D * 1.6) {
        g.s = s; g.end = end; s.held = true; s.vx = s.vy = 0;
        g.oax = s.ax * W - p.x; g.oay = s.ay * H - p.y; g.obx = s.bx * W - p.x; g.oby = s.by * H - p.y;
        freeformState.selected = s;
        play('grab');
      }
    }
    if (g.s && pinch) {
      const s = g.s;
      if (g.end === 'a') {
        s.ax = Math.max(0.02, Math.min(0.98, p.x / W));
        s.ay = Math.max(0.08, Math.min(0.95, p.y / H));
      } else if (g.end === 'b') {
        s.bx = Math.max(0.02, Math.min(0.98, p.x / W));
        s.by = Math.max(0.08, Math.min(0.95, p.y / H));
      } else {
        s.ax = (p.x + g.oax) / W; s.ay = (p.y + g.oay) / H; s.bx = (p.x + g.obx) / W; s.by = (p.y + g.oby) / H;
      }
      if ((g.end === 'a' || g.end === 'b') && freeformState.autoPitchByLength) {
        const nextP = pitchForLength(Math.hypot((s.bx - s.ax) * W, (s.by - s.ay) * H));
        if (nextP.midi !== s.midi) {
          s.midi = nextP.midi; s.freq = nextP.freq; s.label = nextP.label;
          s.note = nextP.idx >= 0 ? nextP.idx : undefined;
          pluck(s, 0.14, 'preview', 0, { ...optsForString(s), allowPhrase: false });
          s.amp = 0.25; s.at = now;
        }
      }
    }
    g.was = pinch;
  }

  if (create) updateCreate(pointers);
  let moving = !!create;
  for (const s of music.strings) {
    if (s.held || s.locked || s.kind === 'guitar' || (!s.vx && !s.vy)) continue;
    moving = true;
    s.ax += s.vx * dt; s.bx += s.vx * dt; s.ay += s.vy * dt; s.by += s.vy * dt;
    const f = Math.exp(-FRICTION * dt);
    s.vx *= f; s.vy *= f;
    if (Math.hypot(s.vx, s.vy) < 0.01) s.vx = s.vy = 0;
    const mx = (s.ax + s.bx) / 2, my = (s.ay + s.by) / 2;
    if (mx < -0.02 || mx > 1.02 || my < -0.02 || my > 1.02) s.gone = true;
  }
  if (music.strings.some((s) => s.gone)) {
    music.strings = music.strings.filter((s) => !s.gone);
    if (freeformState.selected && !music.strings.includes(freeformState.selected)) {
      const free = music.strings.filter((s) => s.kind !== 'guitar');
      freeformState.selected = free[free.length - 1] || null;
    }
  }
  if (hasFreeformActive()) {
    savedFreeform = music.strings.filter((s) => s.kind !== 'guitar' && !s.creating && !s.gone);
  }
  updateSparks(dt);
  const ring = isTrippy() ? 12000 : 4000;
  return moving || sparkCount() > 0 || grabs.some((g) => g.s)
    || music.strings.some((s) => now - s.at < ring || s.bowed || now - (s.symAt || -1e9) < ring);
}

function updateCreate(pointers) {
  const { a, b, s, mouseOnly } = create;
  const A = pointers[a], B = pointers[b];
  const stillHolding = mouseOnly ? (B.visible && B.pinching) : (grabs[a].was && grabs[b].was);
  if (!stillHolding) {
    s.creating = false;
    if (Math.hypot((s.bx - s.ax) * W, (s.by - s.ay) * H) < L_MIN * W * 0.6) {
      const idx = music.strings.indexOf(s);
      if (idx >= 0) music.strings.splice(idx, 1);
    } else {
      freeformState.selected = s;
      savedFreeform = music.strings.filter((q) => q.kind !== 'guitar' && !q.creating && !q.gone);
      play('release');
      const ax = s.ax * W, ay = s.ay * H, ex = s.bx * W - ax, ey = s.by * H - ay, len = Math.hypot(ex, ey) || 1;
      const arc = musicLook.arc, n = arc ? 14 : 36, tint = arc ? accentFor(freeformState.instrumentId) : hueColor(s.note ?? 7);
      for (let k = 0; k < n; k++) {
        const f = Math.random(), side = k % 2 ? 1 : -1, sp = W * (arc ? 0.08 + Math.random() * 0.08 : 0.03 + Math.random() * 0.06);
        spawn(ax + ex * f, ay + ey * f, -ey / len * sp * side, ex / len * sp * side, arc ? 0.2 + Math.random() * 0.15 : 0.4 + Math.random() * 0.4, k % 3 ? 0 : tint);
      }
    }
    if (!mouseOnly) grabs[a].empty = grabs[b].empty = false;
    create = null;
    return;
  }
  if (mouseOnly) {
    s.bx = B.x / W; s.by = B.y / H;
  } else {
    s.ax = A.x / W; s.ay = A.y / H; s.bx = B.x / W; s.by = B.y / H;
  }
  const axPx = s.ax * W, ayPx = s.ay * H, bxPx = s.bx * W, byPx = s.by * H;
  for (let k = 0; k < (musicLook.arc ? 1 : 2); k++) {
    const f = Math.random();
    spawn(axPx + (bxPx - axPx) * f, ayPx + (byPx - ayPx) * f, (Math.random() - 0.5) * W * 0.03, -Math.random() * W * 0.03,
      0.3 + Math.random() * 0.3, Math.random() < 0.7 ? 0 : musicLook.arc ? accentFor(freeformState.instrumentId) : hueColor(s.note ?? 7));
  }
  if (freeformState.autoPitchByLength) {
    const nextP = pitchForLength(Math.hypot(bxPx - axPx, byPx - ayPx));
    if (nextP.midi !== s.midi) {
      s.midi = nextP.midi; s.freq = nextP.freq; s.label = nextP.label;
      s.note = nextP.idx >= 0 ? nextP.idx : undefined;
      pluck(s, 0.12, 'preview', 0, { ...optsForString(s), allowPhrase: false });
      s.amp = 0.25; s.at = performance.now();
    }
  }
}

function processSegmentPluck(hi, p0x, p0y, p1x, p1y, dt, t, isPinching, lastPinchAt, usePinchGuard) {
  if (!music.on || dt <= 0) return;
  if (uiHitTest(p0x, p0y) && uiHitTest(p1x, p1y)) {
    diagnostics.rejected.uiBlocked++;
    return;
  }
  const preset = SENSITIVITY_PRESETS[diagnostics.sensitivity] || SENSITIVITY_PRESETS.normal;
  const dx = p1x - p0x, dy = p1y - p0y;
  diagnostics.tipSpeed = Math.hypot(dx, dy) / dt / W;
  const inPinchQuiet = usePinchGuard && (isPinching || t - lastPinchAt < preset.pinchQuietMs);

  const hits = [];
  for (const s of music.strings) {
    if (s.creating || s.held) continue;
    const ax = s.ax * W, ay = s.ay * H, ex = s.bx * W - ax, ey = s.by * H - ay;
    const den = dx * ey - dy * ex;
    if (!den) continue;
    const u = ((ax - p0x) * ey - (ay - p0y) * ex) / den;
    const v = ((ax - p0x) * dy - (ay - p0y) * dx) / den;
    if (u < 0 || u > 1 || v < -preset.endSlack || v > 1 + preset.endSlack) continue;
    if (uiHitTest(p0x + dx * u, p0y + dy * u)) {
      diagnostics.rejected.uiBlocked++;
      continue;
    }
    diagnostics.crossings++;
    if (s.kind !== 'guitar' && inPinchQuiet) {
      if (isPinching) { diagnostics.rejected.pinching++; diagnostics.lastRejectReason = 'pinching'; }
      else { diagnostics.rejected.pinchQuiet++; diagnostics.lastRejectReason = 'pinch quiet window'; }
      continue;
    }
    if (s.kind === 'guitar' && create) { diagnostics.rejected.pinching++; diagnostics.lastRejectReason = 'creating freeform'; continue; }
    if (s.muted) { diagnostics.rejected.muted++; diagnostics.lastRejectReason = `${s.label} muted`; continue; }
    if (t - s.last[hi] < PLUCK_COOLDOWN_MS) { diagnostics.rejected.cooldown++; diagnostics.lastRejectReason = 'cooldown'; continue; }
    if (isTouching(hi, s)) { diagnostics.rejected.touching++; diagnostics.lastRejectReason = 'resting/bowing'; continue; }
    const across = Math.abs(den) / Math.hypot(ex, ey) / dt / W;
    if (across < preset.minSpeed) { diagnostics.rejected.slow++; diagnostics.lastRejectReason = `slow (${across.toFixed(2)} < ${preset.minSpeed})`; continue; }
    hits.push({ s, u, v: Math.max(0, Math.min(1, v)), across });
  }
  if (!hits.length) return;
  hits.sort((h1, h2) => h1.u - h2.u);
  const step = Math.min(0.008, dt / hits.length);
  for (let r = 0; r < hits.length; r++) {
    const h = hits[r];
    const delay = r * step;
    const vel = Math.min(1, Math.max(0.15, h.across / 3));
    const p = resolvePitch(h.s);
    const opts = optsForString(h.s);
    h.s.last[hi] = t;
    lastPluck[hi] = t;
    h.s.amp = vel;
    h.s.at = t + delay * 1000;
    h.s.pluckFlashAt = h.s.at;
    pluck(h.s, vel, h.s, delay, opts);
    if (recordEventHook) {
      recordEventHook({
        kind: h.s.kind,
        label: p.label,
        midi: p.midi,
        vel: +vel.toFixed(2),
        instrumentId: opts.instrumentId,
        config: music.config,
      });
    }
    h.s.pv = h.v;
    h.s.c2 = Math.sin(2 * Math.PI * h.v) / 4;
    h.s.c3 = Math.sin(3 * Math.PI * h.v) / 9;
    const cx = p0x + dx * h.u, cy = p0y + dy * h.u;
    const lm = lingerFor(opts.instrumentId);
    h.s.flareX = cx; h.s.flareY = cy;
    const col = hueColor(p.idx >= 0 ? p.idx : Math.round(Math.max(0, Math.min(15, (p.midi - 43) / 31 * 15))));
    if (musicLook.arc) {
      burst(cx, cy, dx, dy, Math.round(6 + 14 * vel), W * (0.45 + 0.7 * vel), 0.3, accentFor(opts.instrumentId), 0.55, 0.2, false);
    } else {
      burst(cx, cy, dx, dy, Math.round(30 + 80 * vel), W * (0.2 + 0.65 * vel), 0.8, col, lm, 0.75);
      burst(cx, cy, dx, dy, Math.round(10 + 30 * vel), W * (0.1 + 0.25 * vel), Math.PI, col, lm, 0.75);
    }
    if (vel >= ARC_VEL) arcsFrom(h.s, cx, cy, t + delay * 1000, col);
    fx.recent.push(t);
    resonate(h.s, music.strings, t, delay, opts);
    diagnostics.accepted++;
    diagnostics.lastEvent = `${h.s.kind === 'guitar' ? 'guitar' : 'freeform'} ${p.label} (${vel.toFixed(2)})`;
    diagnostics.lastRejectReason = '';
    diagnostics.lastPluckAt = t;
  }
  afterPluck(hi, hits[hits.length - 1].s, t);
  while (fx.recent.length && t - fx.recent[0] > 150) fx.recent.shift();
  if (fx.recent.length >= BLOOM_PLUCKS && t - fx.bloomAt > 400) fx.bloomAt = t;
}

let lastSampleT = 0;
function onHandSample(slot, t) {
  if (!music.on) return;
  if (lastSampleT > 0 && t > lastSampleT) {
    const instFps = 1000 / (t - lastSampleT);
    diagnostics.camFps = diagnostics.camFps ? diagnostics.camFps + 0.15 * (instFps - diagnostics.camFps) : instFps;
  }
  lastSampleT = t;
  diagnostics.detectMs = detectStats.ms;
  const hi = hands.indexOf(slot);
  updateTouch(slot, hi, t, W, H, fs);
  const dt = (slot.tipT - slot.prevTipT) / 1000;
  processSegmentPluck(hi, slot.prevTipX, slot.prevTipY, slot.tipX, slot.tipY, dt, t, slot.pinching, slot.lastPinchAt, true);
}

export function pluckMouseMove(p0x, p0y, p1x, p1y, dt, t) {
  if (!music.on) return;
  processSegmentPluck(0, p0x, p0y, p1x, p1y, dt, t, false, -1e9, false);
}

function arcsFrom(src, x, y, at, col) {
  const near = [];
  for (const s of music.strings) {
    if (s === src || s.creating || s.muted || s.kind !== src.kind) continue;
    const d = distToString(s, x, y);
    if (d < W * 0.18) near.push({ s, d });
  }
  near.sort((a, b) => a.d - b.d);
  for (const n of near.slice(0, 2)) {
    const ax = n.s.ax * W, ay = n.s.ay * H, ex = n.s.bx * W - ax, ey = n.s.by * H - ay;
    const k = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    if (fx.arcs.length >= 16) fx.arcs.shift();
    fx.arcs.push({ x1: x, y1: y, x2: ax + ex * k, y2: ay + ey * k, at, col });
  }
}

const lastPluck = [-1e9, -1e9];
export const lastPluckAt = (hi) => lastPluck[hi];

export function strumVeto(slot, since) {
  const hi = hands.indexOf(slot);
  if (lastPluck[hi] >= since) return true;
  const h = slot.hist, n = Math.min(slot.hn, HIST_LEN);
  for (let a = slot.hn - n; a < slot.hn - 1; a++) {
    const i = (a % HIST_LEN) * 4, j = ((a + 1) % HIST_LEN) * 4;
    if (h[j] < since) continue;
    const px = h[i + 1], py = h[i + 2], dx = h[j + 1] - px, dy = h[j + 2] - py;
    for (const s of music.strings) {
      const ax = s.ax * W, ay = s.ay * H, ex = s.bx * W - ax, ey = s.by * H - ay;
      const den = dx * ey - dy * ex;
      if (!den) continue;
      const u = ((ax - px) * ey - (ay - py) * ex) / den, v = ((ax - px) * dy - (ay - py) * dx) / den;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return true;
    }
  }
  return false;
}

export function flingStrings(dir) {
  if (!hasFreeformActive()) return;
  let flung = 0;
  for (const s of music.strings) {
    if (!s.locked && s.kind !== 'guitar' && !s.held && !s.creating) {
      s.vx = dir * (2.6 + Math.random() * 0.6);
      s.vy = (Math.random() - 0.5) * 0.3;
      flung++;
    }
  }
  if (flung) play('whoosh');
}
setFrameListener(onHandSample);

setFollowHook((s, gain) => {
  if (!s || s.ax === undefined || !music.strings.includes(s)) return;
  const now = performance.now();
  const p = resolvePitch(s);
  const opts = optsForString(s);
  const col = hueColor(p.idx >= 0 ? p.idx : Math.round(Math.max(0, Math.min(15, (p.midi - 43) / 31 * 15))));
  s.amp = Math.max(s.amp * Math.exp(-(now - s.at) / 1500), 0.35 * gain);
  s.at = now;
  const x = (s.ax + (s.bx - s.ax) * s.pv) * W, y = (s.ay + (s.by - s.ay) * s.pv) * H;
  s.flareX = x; s.flareY = y;
  if (musicLook.arc) burst(x, y, 0, -1, 3, W * 0.25 * gain, 1.2, accentFor(opts.instrumentId), 0.45, 0.5, false);
  else burst(x, y, 0, -1, 8, W * 0.15 * gain, 1.4, col, lingerFor(opts.instrumentId) * 0.6, 0.6);
});

export function enterMusic() {
  music.on = true;
  prepareStrings([guitarState.instrumentId, freeformState.instrumentId]);
  syncStringsToConfig();
}

export function leaveMusic() {
  music.on = false;
  resetInteractions();
}
