// AirStrings audio router: supports both Sampled instruments (sampler.js) and the
// 7 original synthesized voices (voices.js / metal.js), routed into independent
// guitar/freeform channels in effects.js with per-instrument FX, volume, bowing, and ducking.

import { audioContext, isMuted, noteOwnSound } from './sound.js';
import { NOTES, resolvePitch, startDry, startTrippy, holdVoice, toneVoice, unholdVoice } from './voices.js';
import { buildBus, ECHO_S } from './musicbus.js';
import { followUps, pickStarts, STRUM_MS, ECHO_PHRASE } from './phrase.js';
import { METAL_KINDS, METAL_NAMES, startMetal, holdMetal, toneMetal, unholdMetal, buildMetalBus } from './metal.js';
import { buildEffectsRack, DEFAULT_CHANNEL_FX } from './effects.js';
import { getInstrumentById, getInstrumentByVoiceIndex } from './instruments.js';
import { preloadBank, startSample, holdSampler, toneSampler, unholdSampler, getBankStatus } from './sampler.js';

export { NOTES, resolvePitch, ECHO_S };
export const VOICES = ['clean guitar', 'singing lead', 'analog synth', ...METAL_NAMES];
const FIRST_METAL = 3;
const LINGER = [1.3, 1.5, 1.2, 1.6, 1.3, 1.5, 1.6];
const kindOf = (v) => METAL_KINDS[v - FIRST_METAL];
const isMetalVoice = (v) => v >= FIRST_METAL;
const ECHO_PLAIN = [ECHO_S, 0.44];

const phraseOn = VOICES.map((_, i) => i >= FIRST_METAL);

export const voiceTintFor = (instOrIdx) => {
  if (typeof instOrIdx === 'string') return getInstrumentById(instOrIdx).tint || 'cool';
  const v = Number(instOrIdx) || 0;
  return v >= FIRST_METAL && kindOf(v) !== 'darksynth' ? 'hot' : 'cool';
};
export const voiceTint = () => voiceTintFor(voice);
export const lingerFor = (instOrIdx) => {
  if (typeof instOrIdx === 'string') {
    const inst = getInstrumentById(instOrIdx);
    const base = inst.engine === 'sampled' ? 1.5 : LINGER[inst.voiceIndex ?? 0];
    return base * (trippy ? 1.4 : 1);
  }
  const v = Number(instOrIdx) || 0;
  return LINGER[Math.max(0, Math.min(LINGER.length - 1, v))] * (trippy ? 1.4 : 1);
};
export const linger = () => lingerFor(voice);

const MAX_VOICES = 28;
const SYM_RESERVE = 4;

let voice = 0;
let trippy = true;
let droneOn = false;
let masterVol = 1;
let singleNoteMode = false;
let phrasesAllowed = true;

let rack = null;
const channelBuses = { guitar: null, freeform: null };
const pendingFx = { guitar: {}, freeform: {} };
let echoFeedback = 0.55;
const voices = [];
export const pluckLog = [];
export const symLog = [];

export const voiceIndex = () => voice;
export const voiceName = () => VOICES[voice];
export const isTrippy = () => trippy;
export const isDroneOn = () => droneOn;
export const echoFb = () => echoFeedback;
export const masterVolume = () => masterVol;
export function cycleVoice() { return selectVoice((voice + 1) % VOICES.length); }
export function setSingleNoteMode(on) { singleNoteMode = !!on; }
export function setPhrasesAllowed(on) { phrasesAllowed = !!on; if (!phrasesAllowed) cancelPhrases(); syncEcho(); }

export function setMasterVolume(v) {
  masterVol = Math.max(0, Math.min(1, v));
  if (rack) rack.setMasterVolume(masterVol);
  return masterVol;
}

export function getEffectsState(channel = 'guitar') {
  const ch = channel === 'freeform' ? 'freeform' : 'guitar';
  if (rack) return rack.channels[ch].getState();
  return { ...DEFAULT_CHANNEL_FX(), ...pendingFx[ch] };
}

export function setInstrumentEffects(channel, patch) {
  const ch = channel === 'freeform' ? 'freeform' : 'guitar';
  Object.assign(pendingFx[ch], patch);
  if (rack) rack.channels[ch].applyState(patch);
  return getEffectsState(ch);
}

export function getPlaybackTarget() {
  const ac = audioContext();
  if (!ac) return null;
  ensureRack(ac);
  return { ac, playbackBus: rack.playbackBus, recDest: rack.recDest };
}

export function preloadInstrument(instId) {
  const inst = getInstrumentById(instId);
  if (inst.engine !== 'sampled') return Promise.resolve(null);
  const ac = audioContext();
  return ac ? preloadBank(ac, inst.sampleBankId) : Promise.resolve(null);
}

export function getInstrumentSampleStatus(instId) {
  const inst = getInstrumentById(instId);
  if (inst.engine !== 'sampled') return { status: 'synth', loaded: 0, total: 0 };
  return getBankStatus(audioContext(), inst.sampleBankId);
}

function ensureChannelBus(ac, ch) {
  if (!channelBuses[ch]) {
    const dest = rack.channels[ch].input;
    channelBuses[ch] = {
      std: buildBus(ac, trippy, dest),
      met: buildMetalBus(ac, trippy, dest),
    };
    syncEcho(voice, ch);
  }
  return channelBuses[ch];
}

function ensureRack(ac) {
  if (!rack) {
    rack = buildEffectsRack(ac, pendingFx.guitar, pendingFx.freeform, masterVol);
    ensureChannelBus(ac, 'guitar');
    ensureChannelBus(ac, 'freeform');
    duckBuses();
  }
  return rack;
}

export function prepareStrings(preloadIds = []) {
  const ac = audioContext();
  if (!ac) return false;
  ensureRack(ac);
  for (const id of preloadIds) preloadInstrument(id);
  return true;
}

export function selectVoice(i) {
  const idx = Math.max(0, Math.min(VOICES.length - 1, Math.round(i)));
  const wasMetal = isMetalVoice(voice);
  voice = idx;
  cancelPhrases();
  syncEcho(voice);
  if (droneOn) {
    const ac = audioContext();
    if (ac && ensureRack(ac)) {
      const cb = channelBuses.freeform;
      if (wasMetal !== isMetalVoice(voice)) (wasMetal ? cb.met : cb.std).setDrone(false);
      (isMetalVoice(voice) ? cb.met : cb.std).setDrone(true, kindOf(voice));
    }
  }
  return VOICES[voice];
}

export function setDepth(on) {
  trippy = !!on;
  if (rack) {
    for (const ch of ['guitar', 'freeform']) {
      const cb = channelBuses[ch];
      if (cb) { cb.std.setDepth(trippy); cb.met.setDepth(trippy); }
    }
    duckBuses();
  }
  return trippy ? 'trippy' : 'dry';
}
export function cycleDepth() { return setDepth(!trippy); }

export function setDrone(on) {
  droneOn = !!on;
  const ac = audioContext();
  if (ac && ensureRack(ac)) {
    const cb = channelBuses.freeform;
    if (!droneOn) {
      cb.std.setDrone(false);
      cb.met.setDrone(false);
    } else {
      (isMetalVoice(voice) ? cb.met : cb.std).setDrone(true, kindOf(voice));
      noteOwnSound(performance.now());
    }
  }
  return droneOn;
}
export function toggleDrone() { return setDrone(!droneOn); }

function duckBuses(activeVoice = voice, activeCh = 'freeform') {
  if (!rack) return;
  for (const ch of ['guitar', 'freeform']) {
    const cb = channelBuses[ch];
    if (!cb) continue;
    let stdN = 0, metN = 0;
    for (const v of voices) {
      if ((v.channel || 'freeform') !== ch) continue;
      if (v.metal) metN++;
      else stdN++;
    }
    const fbStd = cb.std.duck(stdN);
    const fbMet = cb.met.duck(metN);
    if (ch === activeCh) echoFeedback = isMetalVoice(activeVoice) ? fbMet : fbStd;
  }
}

function disconnectVoice(v) {
  if (!v || v._disconnected) return;
  v._disconnected = true;
  for (const s of v.srcs || []) { try { s.disconnect(); } catch {} }
  for (const node of [v.out, v.pan, v.tone, v.env]) {
    if (node && typeof node.disconnect === 'function') {
      try { node.disconnect(); } catch {}
    }
  }
}

function release(v, t) {
  v.out.gain.cancelScheduledValues(t);
  v.out.gain.setValueAtTime(v.out.gain.value, t);
  v.out.gain.linearRampToValueAtTime(0, t + 0.05);
  for (const s of v.srcs) {
    try { s.stop(t + 0.06); } catch {}
  }
  setTimeout(() => disconnectVoice(v), 95);
}

function makeRoom(ac, t, sym) {
  for (let i = voices.length - 1; i >= 0; i--) {
    if (ac.currentTime > voices[i].endAt) disconnectVoice(voices.splice(i, 1)[0]);
  }
  if (sym) {
    if (voices.length >= MAX_VOICES - SYM_RESERVE) {
      const si = voices.findIndex((v) => v.sym);
      if (si < 0) return false;
      release(voices.splice(si, 1)[0], t);
    }
    return true;
  }
  while (voices.length >= MAX_VOICES) {
    let i = voices.findIndex((v) => v.sym);
    if (i < 0) i = voices.findIndex((v) => !v.held);
    if (i < 0) i = 0;
    release(voices.splice(i, 1)[0], t);
  }
  return true;
}

function resolveInstrumentSpec(opts) {
  if (opts?.instrumentId) return getInstrumentById(opts.instrumentId);
  if (Number.isInteger(opts?.voice)) return getInstrumentByVoiceIndex(opts.voice);
  return getInstrumentByVoiceIndex(voice);
}

function start(ac, pitch, vel, key, delay, sym, opts = null) {
  const p = resolvePitch(pitch);
  const inst = resolveInstrumentSpec(opts);
  const ch = opts?.channel === 'guitar' ? 'guitar' : 'freeform';
  const cb = ensureChannelBus(ac, ch);
  const channelDest = rack.channels[ch].input;
  const vIdx = inst.engine === 'synth' ? inst.voiceIndex : 0;
  const singleNote = opts?.singleNote ?? singleNoteMode;
  const t = ac.currentTime + delay;

  const old = voices.findIndex((v) => v.key === key);
  if (old >= 0) release(voices.splice(old, 1)[0], t);
  if (!makeRoom(ac, t, sym)) return false;
  noteOwnSound(performance.now() + delay * 1000);

  let v = null;
  if (inst.engine === 'sampled') {
    v = startSample(ac, channelDest, inst.sampleBankId, p, vel, t, sym);
  }
  if (!v) {
    // Either synth instrument, or graceful fallback while a sampled bank is still fetching.
    const fallbackIdx = inst.id === 'sampled-electric-distortion' ? 4 : vIdx;
    v = isMetalVoice(fallbackIdx)
      ? startMetal(ac, cb.met, kindOf(fallbackIdx), p, vel, t, sym, singleNote)
      : trippy
        ? startTrippy(ac, cb.std, fallbackIdx, p, vel, t, sym)
        : { ...startDry(ac, cb.std, fallbackIdx, p, vel, t), endAt: t + 6 };
  }
  voices.push({ ...v, key, start: t, sym, held: false, channel: ch, voiceIndex: vIdx, instrumentId: inst.id });
  duckBuses(vIdx, ch);
  return true;
}

/**
 * Plucks pitch (scale index 0..15 or { midi, freq, label }).
 * opts = { instrumentId, voice, channel, singleNote, allowPhrase }.
 */
export function pluck(pitch, vel, key, delay = 0, opts = null) {
  const p = resolvePitch(pitch ?? key);
  const inst = resolveInstrumentSpec(opts);
  const vIdx = inst.engine === 'synth' ? inst.voiceIndex : inst.id;
  const allowPhrase = opts?.allowPhrase ?? phrasesAllowed;
  pluckLog.push({
    key, note: p.label, midi: p.midi, freq: +p.freq.toFixed(2),
    vel: +vel.toFixed(2), voice: vIdx, instrumentId: inst.id,
    channel: opts?.channel || 'freeform',
    at: performance.now() + delay * 1000,
  });
  if (pluckLog.length > 200) pluckLog.shift();
  const ac = audioContext();
  if (!ac || isMuted() || ac.state !== 'running') return;
  ensureRack(ac);
  start(ac, p, vel, key, delay, false, opts);
  if (allowPhrase && inst.engine === 'synth' && phraseOn[inst.voiceIndex] && key !== 'preview' && p.idx >= 0) {
    collect(ac, p.idx, vel, key, ac.currentTime + delay, inst.voiceIndex, opts);
  }
}

let group = null, groupTimer = 0;
const phraseTimers = new Set();
let followHook = () => {};
export function setFollowHook(fn) { followHook = fn; }

function collect(ac, idx, vel, key, t, vIdx, opts) {
  if (!group) {
    group = [];
    groupTimer = setTimeout(() => {
      const items = group;
      group = null;
      for (const it of pickStarts(items)) schedulePhrase(ac, it);
    }, STRUM_MS);
  }
  group.push({ idx, vel, key, t, vIdx, opts });
}

function schedulePhrase(ac, it) {
  for (const f of followUps(it.idx, it.t, ac.currentTime + 0.02)) {
    const delay = f.t - ac.currentTime;
    start(ac, f.idx, it.vel * f.gain, `${voices.length}:${f.t}`, delay, false, {
      ...(it.opts || {}),
      voice: it.vIdx,
      singleNote: false,
    });
    const tm = setTimeout(() => { phraseTimers.delete(tm); followHook(it.key, f.gain); }, delay * 1000);
    phraseTimers.add(tm);
  }
}

export function cancelPhrases() {
  clearTimeout(groupTimer); group = null;
  for (const tm of phraseTimers) clearTimeout(tm);
  phraseTimers.clear();
  const ac = audioContext();
  if (!ac) return;
  const now = ac.currentTime;
  for (let i = voices.length - 1; i >= 0; i--) if (voices[i].start > now + 0.005) release(voices.splice(i, 1)[0], now);
}

export function setPhraseEnabled(on, vIdx = voice) {
  phraseOn[vIdx] = !!on;
  if (!phraseOn[vIdx]) cancelPhrases();
  syncEcho(vIdx);
  return phraseOn[vIdx];
}
export function togglePhrase(vIdx = voice) { return setPhraseEnabled(!phraseOn[vIdx], vIdx); }
export const phraseState = (vIdx = voice) => phraseOn[vIdx];

function syncEcho(vIdx = voice, ch = null) {
  if (!rack) return;
  const targets = ch ? [ch] : ['guitar', 'freeform'];
  const usePhrase = phrasesAllowed && phraseOn[vIdx];
  for (const name of targets) {
    const cb = channelBuses[name];
    if (!cb) continue;
    cb.std.setEcho(usePhrase && !isMetalVoice(vIdx) ? ECHO_PHRASE : ECHO_PLAIN[0]);
    cb.met.setEcho(usePhrase && isMetalVoice(vIdx) ? ECHO_PHRASE : ECHO_PLAIN[1]);
  }
}

export function sympathetic(pitch, key, delay = 0, opts = null) {
  const inst = resolveInstrumentSpec(opts);
  if (!trippy) return false;
  if (inst.engine === 'synth' && isMetalVoice(inst.voiceIndex) && kindOf(inst.voiceIndex) !== 'darksynth') return false;
  if (inst.id === 'sampled-electric-distortion') return false;
  if (voices.some((v) => v.key === key && !v.sym)) return false;
  const p = resolvePitch(pitch ?? key);
  symLog.push({ key, note: p.label, midi: p.midi, freq: +p.freq.toFixed(2), instrumentId: inst.id, at: performance.now() + delay * 1000 });
  if (symLog.length > 200) symLog.shift();
  const ac = audioContext();
  if (!ac || isMuted() || ac.state !== 'running') return true;
  ensureRack(ac);
  return start(ac, p, 0.6, key, delay, true, opts);
}

const find = (key) => voices.find((v) => v.key === key && !v.sym);

export function hold(key) {
  const ac = audioContext(), v = find(key);
  if (!ac || !v) return false;
  const ok = v.sampled ? holdSampler(ac, v) : v.metal ? holdMetal(ac, v) : holdVoice(ac, v);
  if (!ok) return false;
  v.held = true;
  return true;
}
export function holdTone(key, pos) {
  const ac = audioContext(), v = find(key);
  if (ac && v && v.held) {
    if (v.sampled) toneSampler(ac, v, pos);
    else (v.metal ? toneMetal : toneVoice)(ac, v, pos);
  }
}
export function unhold(key) {
  const ac = audioContext(), v = find(key);
  if (ac && v && v.held) {
    if (v.sampled) unholdSampler(ac, v);
    else (v.metal ? unholdMetal : unholdVoice)(ac, v);
    v.held = false;
  }
}

export const voiceCount = () => voices.length;
export const heldCount = () => voices.filter((v) => v.held).length;
export const maxVoices = MAX_VOICES;

export const voiceList = () => voices;
