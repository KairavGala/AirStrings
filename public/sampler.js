// Sample-based instrument playback engine for AirStrings.
// Loads sparse multi-pitch keyzones from /public/samples/<bank>/ (FluidR3_GM, CC BY 3.0),
// decodes via Web Audio AudioContext, and shapes attack, velocity warmth, sustain, and bowing.

import { pitchNorm } from './voices.js';

const GUITAR_ZONES = [
  [40, 'E2'], [43, 'G2'], [46, 'Bb2'], [49, 'Db3'],
  [52, 'E3'], [55, 'G3'], [58, 'Bb3'], [61, 'Db4'],
  [64, 'E4'], [67, 'G4'], [70, 'Bb4'], [73, 'Db5'], [76, 'E5'],
];

const BASS_ZONES = [
  [28, 'E1'], [31, 'G1'], [34, 'Bb1'], [37, 'Db2'],
  [40, 'E2'], [43, 'G2'], [46, 'Bb2'], [49, 'Db3'],
  [52, 'E3'], [55, 'G3'], [58, 'Bb3'], [61, 'Db4'], [64, 'E4'], [67, 'G4'],
];

export const SAMPLE_BANKS = {
  'steel-acoustic': {
    id: 'steel-acoustic',
    name: 'Steel-String Acoustic',
    zones: GUITAR_ZONES,
    attackS: 0.002,
    releaseTau: 1.55,
    trim: 1.12,
    brightBase: 2600,
    brightSpan: 6400,
    octaveShift: 0,
  },
  'nylon-acoustic': {
    id: 'nylon-acoustic',
    name: 'Nylon Acoustic',
    zones: GUITAR_ZONES,
    attackS: 0.005,
    releaseTau: 1.35,
    trim: 1.18,
    brightBase: 1650,
    brightSpan: 3600,
    octaveShift: 0,
  },
  'electric-clean': {
    id: 'electric-clean',
    name: 'Clean Electric Guitar',
    zones: GUITAR_ZONES,
    attackS: 0.005,
    releaseTau: 1.8,
    trim: 1.15,
    brightBase: 1900,
    brightSpan: 4800,
    octaveShift: 0,
  },
  'electric-distortion': {
    id: 'electric-distortion',
    name: 'Distorted Electric Guitar',
    zones: GUITAR_ZONES,
    attackS: 0.002,
    releaseTau: 1.75,
    trim: 0.95,
    brightBase: 2400,
    brightSpan: 5000,
    octaveShift: 0,
  },
  bass: {
    id: 'bass',
    name: 'Bass Guitar',
    zones: BASS_ZONES,
    attackS: 0.004,
    releaseTau: 1.45,
    trim: 1.25,
    brightBase: 900,
    brightSpan: 2400,
    octaveShift: -12,
  },
};

// Cache per AudioContext: bankId -> { zones: Map<midi, AudioBuffer>, status, promise, lastUsed }
const contextBanks = new WeakMap();
const MAX_CACHED_BANKS = 5;

function getBankStore(ac, bankId) {
  let byBank = contextBanks.get(ac);
  if (!byBank) { byBank = new Map(); contextBanks.set(ac, byBank); }
  let store = byBank.get(bankId);
  if (!store) {
    store = { buffers: new Map(), status: 'idle', loaded: 0, total: SAMPLE_BANKS[bankId]?.zones.length || 0, promise: null, lastUsed: performance.now() };
    byBank.set(bankId, store);
  }
  store.lastUsed = performance.now();
  return store;
}

function evictOldBanksIfNeeded(ac, keepBankId) {
  const byBank = contextBanks.get(ac);
  if (!byBank) return;
  const ready = [...byBank.entries()]
    .filter(([id, s]) => id !== keepBankId && s.buffers.size > 0)
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  while (ready.length >= MAX_CACHED_BANKS) {
    const [, victim] = ready.shift();
    victim.buffers.clear();
    victim.loaded = 0;
    victim.status = 'idle';
    victim.promise = null;
  }
}

export function getBankStatus(ac, bankId) {
  if (!ac || !SAMPLE_BANKS[bankId]) return { status: 'idle', loaded: 0, total: 0 };
  const s = getBankStore(ac, bankId);
  return { status: s.status, loaded: s.loaded, total: s.total };
}

export function releaseUnusedBanks(ac, keepBankIds = []) {
  const byBank = contextBanks.get(ac);
  if (!byBank) return 0;
  const keep = new Set(keepBankIds);
  let freed = 0;
  for (const [id, store] of byBank.entries()) {
    if (keep.has(id) || store.buffers.size === 0) continue;
    store.buffers.clear();
    store.loaded = 0;
    store.status = 'idle';
    store.promise = null;
    freed++;
  }
  return freed;
}

/** Preloads and decodes all keyzones for a sampled bank; deduplicated per AudioContext. */
export function preloadBank(ac, bankId) {
  const bank = SAMPLE_BANKS[bankId];
  if (!ac || !bank || typeof fetch !== 'function') return Promise.resolve(null);
  const store = getBankStore(ac, bankId);
  if (store.promise) return store.promise;
  evictOldBanksIfNeeded(ac, bankId);
  store.status = 'loading';
  store.promise = Promise.allSettled(
    bank.zones.map(async ([midi, noteName]) => {
      const url = `/public/samples/${bankId}/${noteName}.mp3`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const arr = await res.arrayBuffer();
      const buf = await ac.decodeAudioData(arr);
      store.buffers.set(midi, buf);
      store.loaded = store.buffers.size;
      if (store.loaded > 0 && store.loaded < store.total) store.status = 'partial';
    })
  ).then(() => {
    store.status = store.buffers.size === store.total ? 'ready' : store.buffers.size > 0 ? 'partial' : 'error';
    return store;
  });
  return store.promise;
}

function nearestZone(buffers, targetMidi) {
  let bestMidi = null, bestBuf = null, bestDiff = Infinity;
  for (const [m, buf] of buffers.entries()) {
    const diff = Math.abs(m - targetMidi);
    if (diff < bestDiff) { bestDiff = diff; bestMidi = m; bestBuf = buf; }
  }
  return bestBuf ? { midi: bestMidi, buf: bestBuf } : null;
}

/**
 * Starts one sampled note into `dest`. Returns null if no buffer is decoded yet
 * (allowing pluck.js to fall back transparently while loading).
 */
export function startSample(ac, dest, bankId, p, vel, t, sym) {
  const bank = SAMPLE_BANKS[bankId];
  if (!bank) return null;
  const store = getBankStore(ac, bankId);
  if (!store.promise) preloadBank(ac, bankId);
  if (store.buffers.size === 0) return null;

  const targetMidi = p.midi + (bank.octaveShift || 0);
  const zone = nearestZone(store.buffers, targetMidi);
  if (!zone) return null;

  const rate = Math.pow(2, (targetMidi - zone.midi) / 12);
  const src = ac.createBufferSource();
  src.buffer = zone.buf;
  src.playbackRate.value = rate;

  // Gentle velocity-shaped tone filter (eliminates harshness on soft/clean plucks).
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  const baseCut = bank.brightBase + bank.brightSpan * vel;
  lp.frequency.setValueAtTime(Math.min(18000, baseCut), t);
  lp.frequency.setTargetAtTime(Math.max(700, baseCut * 0.62), t + 0.08, bank.releaseTau * 0.7);
  lp.Q.value = 0.65;

  const env = ac.createGain();
  const attack = sym ? 0.14 : bank.attackS;
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(1, t + attack);

  const out = ac.createGain();
  out.gain.value = bank.trim * (0.28 + 0.72 * vel) * (sym ? 0.12 : 1);

  const pan = ac.createStereoPanner();
  pan.pan.value = -0.28 + 0.56 * pitchNorm(p);

  src.connect(lp);
  lp.connect(env);
  env.connect(out);
  out.connect(pan);
  pan.connect(dest);

  const naturalDur = Math.max(2.2, Math.min(7.5, (zone.buf.duration || 4.0) / Math.max(0.5, rate)));
  const endAt = t + naturalDur;
  src.start(t);
  src.stop(endAt + 0.05);

  return {
    out,
    env,
    tone: lp,
    pan,
    baseCut,
    srcs: [src],
    src,
    buf: zone.buf,
    rate,
    releaseTau: bank.releaseTau,
    sampled: true,
    metal: false,
    endAt,
  };
}

export function holdSampler(ac, vo) {
  if (!vo.sampled || !vo.buf || !vo.env || !vo.src) return false;
  const t = ac.currentTime;
  if (t >= vo.endAt - 0.05) return false;
  const dur = vo.buf.duration || 3.0;
  if (dur > 0.8) {
    vo.src.loop = true;
    vo.src.loopStart = Math.min(dur * 0.25, 0.35);
    vo.src.loopEnd = Math.max(vo.src.loopStart + 0.2, dur * 0.75);
  }
  vo.env.gain.cancelScheduledValues(t);
  vo.env.gain.setValueAtTime(vo.env.gain.value, t);
  vo.env.gain.setTargetAtTime(0.85, t, 0.12);
  vo.endAt = t + 3600;
  try { vo.src.stop(vo.endAt); } catch {}
  return true;
}

export function toneSampler(ac, vo, pos) {
  if (!vo.tone) return;
  const f = Math.max(500, vo.baseCut * (0.45 + 1.15 * pos));
  vo.tone.frequency.setTargetAtTime(Math.min(18000, f), ac.currentTime, 0.05);
}

export function unholdSampler(ac, vo) {
  if (!vo.sampled || !vo.env) return;
  const t = ac.currentTime;
  if (vo.src) vo.src.loop = false;
  vo.env.gain.cancelScheduledValues(t);
  vo.env.gain.setValueAtTime(vo.env.gain.value, t);
  vo.env.gain.setTargetAtTime(0, t, vo.releaseTau * 0.45);
  vo.endAt = t + vo.releaseTau * 2.5 + 0.1;
  try { if (vo.src) vo.src.stop(vo.endAt + 0.05); } catch {}
}
