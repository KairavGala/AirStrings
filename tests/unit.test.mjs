import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '/vendor/vision_bundle.mjs') {
      return { url: 'data:text/javascript,export const FilesetResolver={};export const HandLandmarker={};', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const APP_DIR = 'C:\\Users\\kaira\\Desktop\\jarvis\\AirStrings';

function makeCtx2d(owner) {
  return {
    owner,
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
    globalCompositeOperation: 'source-over', lineCap: 'butt', lineJoin: 'miter',
    font: '', textAlign: 'start', textBaseline: 'alphabetic',
    createRadialGradient() { return { addColorStop() {} }; },
    fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {},
    moveTo() {}, lineTo() {}, arc() {}, stroke() {}, fill() {},
    fillText() {}, setLineDash() {}, drawImage() {},
  };
}
globalThis.document = {
  createElement(tag) { return { width: 64, height: 64, getContext() { return makeCtx2d(tag); } }; },
};

function makeParam(initial = 0) {
  const events = [];
  return {
    value: initial, events,
    setValueAtTime(v, t) { this.value = v; events.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push(['lin', v, t]); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push(['exp', v, t]); },
    setTargetAtTime(v, t, tau) { this.value = v; events.push(['target', v, t, tau]); },
    cancelScheduledValues(t) { events.push(['cancel', t]); },
  };
}

class MockNode {
  constructor(type) { this.type = type; this.connections = []; }
  connect(dest) { this.connections.push(dest); return dest; }
  disconnect() {}
}

class MockAudioContext {
  constructor() {
    this.sampleRate = 48000;
    this.currentTime = 1.0;
    this.state = 'running';
    this.destination = new MockNode('destination');
    this.createdBuffers = 0;
    this.bufferSources = [];
    this.oscillators = [];
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  createGain() { const n = new MockNode('gain'); n.gain = makeParam(1); return n; }
  createBiquadFilter() {
    const n = new MockNode('biquad');
    n.type = 'lowpass'; n.frequency = makeParam(350); n.Q = makeParam(1); n.gain = makeParam(0);
    return n;
  }
  createStereoPanner() { const n = new MockNode('pan'); n.pan = makeParam(0); return n; }
  createDelay(max) { const n = new MockNode('delay'); n.max = max; n.delayTime = makeParam(0); return n; }
  createConvolver() { const n = new MockNode('convolver'); n.buffer = null; return n; }
  createDynamicsCompressor() {
    const n = new MockNode('comp');
    n.threshold = makeParam(-24); n.knee = makeParam(30); n.ratio = makeParam(12);
    n.attack = makeParam(0.003); n.release = makeParam(0.25);
    return n;
  }
  createWaveShaper() { const n = new MockNode('shaper'); n.curve = null; n.oversample = 'none'; return n; }
  createMediaStreamDestination() {
    const n = new MockNode('mediaStreamDest');
    n.stream = { id: 'mock-rec-stream' };
    return n;
  }
  createBuffer(ch, len, sr) {
    this.createdBuffers++;
    const data = Array.from({ length: ch }, () => new Float32Array(len));
    return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: (c) => data[c] };
  }
  createOscillator() {
    const n = new MockNode('osc');
    n.type = 'sine'; n.frequency = makeParam(440); n.detune = makeParam(0);
    n.start = () => {}; n.stop = () => {};
    this.oscillators.push(n);
    return n;
  }
  createBufferSource() {
    const n = new MockNode('bufsrc');
    n.buffer = null; n.playbackRate = makeParam(1);
    n.loop = false; n.loopStart = 0; n.loopEnd = 0;
    n.start = () => {}; n.stop = () => {};
    this.bufferSources.push(n);
    return n;
  }
}

const mockAC = new MockAudioContext();
globalThis.AudioContext = function AudioContext() { return mockAC; };
globalThis.window = { AudioContext: globalThis.AudioContext };

const base = 'file:///C:/Users/kaira/Desktop/jarvis/AirStrings/public/';
const voicesMod = await import(base + 'voices.js');
const guitarMod = await import(base + 'guitar.js');
const instMod = await import(base + 'instruments.js');
const effectsMod = await import(base + 'effects.js');
const samplerMod = await import(base + 'sampler.js');
const pluckMod = await import(base + 'pluck.js');
const touchMod = await import(base + 'touch.js');
const soundMod = await import(base + 'sound.js');
const musicMod = await import(base + 'music.js');
const recorderMod = await import(base + 'recorder.js');
const cursorsMod = await import(base + 'cursors.js');

soundMod.unlockAudio();

// 1. Validate all 4 guitar tunings & 7 chords
assert.equal(guitarMod.TUNING_ORDER.length, 4);
assert.deepEqual(guitarMod.TUNINGS.standard.strings.map((s) => `${s.label}:${s.midi}`), [
  'E2:40', 'A2:45', 'D3:50', 'G3:55', 'B3:59', 'E4:64',
]);
for (const tid of guitarMod.TUNING_ORDER) {
  for (const cid of guitarMod.CHORD_ORDER) {
    const res = guitarMod.validateChord(tid, cid);
    assert.equal(res.valid, true, `Chord ${cid} invalid in ${tid}: ${res.errors.join(', ')}`);
  }
}
const cChord = guitarMod.buildGuitarStrings('standard', 'C');
assert.equal(cChord.length, 6);
assert.equal(cChord[0].muted, true);
assert.equal(cChord[0].fret, -1);
assert.equal(cChord[1].label, 'C3');
assert.equal(cChord[5].label, 'E4');

// 2. Unified Instrument Registry: 5 sampled + 7 synthesized, all implemented
assert.equal(instMod.SAMPLED_INSTRUMENTS.length, 5);
assert.equal(instMod.SYNTH_INSTRUMENTS.length, 7);
assert.equal(instMod.INSTRUMENTS.filter((i) => i.implemented).length, 12);

// Verify downloaded CC-BY-3.0 sample assets & license doc exist cleanly
assert.ok(fs.existsSync(path.join(APP_DIR, 'SAMPLES_LICENSE.md')));
let totalSamples = 0;
for (const [bankId, bank] of Object.entries(samplerMod.SAMPLE_BANKS)) {
  for (const [, noteName] of bank.zones) {
    const filePath = path.join(APP_DIR, 'public', 'samples', bankId, `${noteName}.mp3`);
    assert.ok(fs.existsSync(filePath), `Missing sample file for ${bankId}: ${filePath}`);
    assert.ok(fs.statSync(filePath).size >= 1000, `Sample file too small: ${filePath}`);
    totalSamples++;
  }
}
assert.ok(totalSamples >= 60, `Expected >= 60 sample zones, got ${totalSamples}`);

// 3. M1 pitch descriptor + frequency-keyed KS cache
const pA4 = voicesMod.resolvePitch({ freq: 440 });
assert.equal(pA4.label, 'A4');
assert.ok(Math.abs(pA4.midi - 69) < 1e-9);
const bufsBefore = mockAC.createdBuffers;
pluckMod.pluck({ midi: 40, label: 'E2' }, 0.8, { id: 'ks-a' }, 0, { voice: 0, singleNote: true, allowPhrase: false });
const bufsAfter = mockAC.createdBuffers;
assert.ok(bufsAfter > bufsBefore);
pluckMod.pluck({ midi: 40, label: 'E2' }, 0.8, { id: 'ks-b' }, 0, { voice: 0, singleNote: true, allowPhrase: false });
assert.equal(mockAC.createdBuffers, bufsAfter, 'KS cache should reuse identical arbitrary frequency');

// 4. Per-instrument audio isolation: singleNote guitar vs power-chord freeform on Metal (voice 3)
mockAC.currentTime += 100;
const srcCountBeforeGuitar = mockAC.bufferSources.length;
pluckMod.pluck({ midi: 48, label: 'C3' }, 0.8, { id: 'g-c3' }, 0, { voice: 3, singleNote: true, allowPhrase: false, channel: 'guitar' });
const srcAfterGuitar = mockAC.bufferSources.length;
assert.equal(srcAfterGuitar - srcCountBeforeGuitar, 1, 'Guitar singleNote Metal should spawn 1 KS buffer source, not 3');

pluckMod.pluck({ midi: 48, label: 'C3' }, 0.8, { id: 'f-c3' }, 0, { voice: 3, singleNote: false, allowPhrase: false, channel: 'freeform' });
const srcAfterFreeform = mockAC.bufferSources.length;
assert.equal(srcAfterFreeform - srcAfterGuitar, 3, 'Freeform Metal should preserve 3-string power chord');

// 5. Effects Rack isolation + clean overdub routing
const rack = effectsMod.buildEffectsRack(mockAC);
assert.notEqual(rack.channels.guitar.input, rack.channels.freeform.input);
assert.ok(rack.recDest, 'Effects rack must provide recDest');
assert.ok(rack.playbackBus, 'Effects rack must provide playbackBus');
// Verify playbackBus routes directly to masterGain (NOT into liveMix or recDest)
assert.ok(!rack.playbackBus.connections.includes(rack.recDest), 'playbackBus must never connect into recDest');
assert.ok(rack.playbackBus.connections.includes(rack.masterGain), 'playbackBus must connect to masterGain');

pluckMod.setInstrumentEffects('guitar', { distortion: 0.75, reverb: 0.6, eqLow: 4 });
pluckMod.setInstrumentEffects('freeform', { distortion: 0.05, delay: 0.8, eqHigh: -3 });
assert.equal(pluckMod.getEffectsState('guitar').distortion, 0.75);
assert.equal(pluckMod.getEffectsState('freeform').distortion, 0.05);
assert.equal(pluckMod.getEffectsState('guitar').eqLow, 4);
assert.equal(pluckMod.getEffectsState('freeform').eqHigh, -3);

// 6. All 7 synth voices + graceful sampler fallback when undecoded
assert.equal(pluckMod.setMasterVolume(0.6), 0.6);
for (const depth of ['trippy', 'dry']) {
  pluckMod.setDepth(depth === 'trippy');
  for (let v = 0; v < 7; v++) {
    const key = { id: `v-${depth}-${v}`, midi: 45 + v };
    pluckMod.pluck(key, 0.7, key, 0, { voice: v, singleNote: true, allowPhrase: false });
  }
}
// Sampled instrument pluck before MP3 decode finishes falls back cleanly to synth instead of throwing/dropping
assert.equal(samplerMod.startSample(mockAC, rack.channels.guitar.input, 'steel-acoustic', { midi: 52, freq: 164.81 }, 0.8, 1.0, false), null);
const plucksBeforeFallback = pluckMod.pluckLog.length;
pluckMod.pluck({ midi: 52, label: 'E3' }, 0.8, { id: 'samp-fallback' }, 0, {
  instrumentId: 'sampled-steel-acoustic', channel: 'guitar', singleNote: true, allowPhrase: false,
});
assert.equal(pluckMod.pluckLog.length, plucksBeforeFallback + 1);

// 7. Sympathetic resonance is scoped per instrument group & never evicts primary plucks
mockAC.currentTime += 100;
pluckMod.setDepth(true);
const g0 = { kind: 'guitar', midi: 40, label: 'E2', muted: false, creating: false };
const g1 = { kind: 'guitar', midi: 47, label: 'B2', muted: false, creating: false };
const gMuted = { kind: 'guitar', midi: 52, label: 'E3', muted: true, creating: false };
const f0 = { kind: 'freeform', midi: 52, label: 'E3', muted: false, creating: false };
const all = [g0, g1, gMuted, f0];
pluckMod.pluck(g0, 0.8, g0, 0, { voice: 0, singleNote: true, allowPhrase: false, channel: 'guitar' });
touchMod.resonate(g0, all, 5000, 0, { voice: 0, singleNote: true, allowPhrase: false, channel: 'guitar' });
assert.ok(g1.symAt > 0, 'Unmuted guitar fifth should resonate');
assert.equal(gMuted.symAt, undefined, 'Muted guitar string must never resonate');
assert.equal(f0.symAt, undefined, 'Guitar pluck must not trigger freeform sympathetic resonance');

mockAC.currentTime += 100;
for (let i = 0; i < pluckMod.maxVoices; i++) {
  const k = { id: `p-${i}`, midi: 40 + (i % 12) };
  pluckMod.pluck(k, 0.8, k, 0, { voice: 0, singleNote: true, allowPhrase: false });
}
assert.equal(pluckMod.sympathetic({ midi: 52, label: 'E3' }, { id: 'sym-block' }, 0, { voice: 0 }), false);
assert.ok(pluckMod.voiceList().every((v) => !v.sym));

// 8. Instrument Configuration System preserves strings & settings across guitar/freeform/both
musicMod.setMusicStage(1280, 720, 18);
musicMod.enterMusic();
assert.equal(musicMod.music.config, 'both');
musicMod.setGuitarChord('Am');
const fAdded = musicMod.addFreeformString({ midi: 69, freq: 440, label: 'A4' });
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'guitar').length, 6);
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'freeform').length, 1);

// Switch to Guitar Only: freeform leaves active stage without being deleted
musicMod.setInstrumentConfig('guitar');
assert.equal(musicMod.hasGuitarActive(), true);
assert.equal(musicMod.hasFreeformActive(), false);
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'guitar').length, 6);
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'freeform').length, 0);

// Switch to Freeform Only: saved freeform string returns! No guitar strings active!
musicMod.setInstrumentConfig('freeform');
assert.equal(musicMod.hasGuitarActive(), false);
assert.equal(musicMod.hasFreeformActive(), true);
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'guitar').length, 0);
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'freeform').length, 1);
assert.equal(musicMod.music.strings[0].id, fAdded.id);

// Switch back to Both: both guitar (still Am!) and freeform string coexist!
musicMod.setInstrumentConfig('both');
assert.equal(musicMod.guitarState.chord, 'Am');
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'guitar').length, 6);
assert.equal(musicMod.music.strings.filter((s) => s.kind === 'freeform').length, 1);

// 9. Pure-JS Stereo 16-bit WAV Encoder & Multi-track Mixing
const sr = 8000;
const b1 = mockAC.createBuffer(1, 800, sr);
b1.getChannelData(0).fill(0.5);
const b2 = mockAC.createBuffer(2, 400, sr);
b2.getChannelData(0).fill(0.25);
b2.getChannelData(1).fill(-0.25);

const wav = recorderMod.encodeWavFromTracks([
  { muted: false, volume: 0.8, buffer: b1 },
  { muted: true, volume: 1.0, buffer: b2 },
], sr);
assert.ok(wav);
assert.equal(wav.byteLength, 44 + 800 * 2 * 2);
const dv = new DataView(wav.buffer);
assert.equal(String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)), 'RIFF');
assert.equal(String.fromCharCode(dv.getUint8(8), dv.getUint8(9), dv.getUint8(10), dv.getUint8(11)), 'WAVE');
// First sample L & R should equal muted-excluded track 1 (0.5 * 0.8 = 0.4)
const s0L = dv.getInt16(44, true) / 0x7fff;
assert.ok(Math.abs(s0L - 0.4) < 0.002, `Expected ~0.4 PCM sample, got ${s0L}`);
const wavAsync = await recorderMod.encodeWavAsync([
  { muted: false, volume: 0.8, buffer: b1 },
  { muted: true, volume: 1.0, buffer: b2 },
], sr, 256);
assert.equal(wavAsync.byteLength, wav.byteLength, 'Chunked async WAV length must match synchronous export');
assert.equal(samplerMod.releaseUnusedBanks(mockAC, ['electric-clean']), 0);

// 10. Verify 21-point MediaPipe skeleton connectivity covers all landmarks 0..20
const covered = new Set(cursorsMod.EDGES);
assert.equal(cursorsMod.EDGES.length, 42, '21 hand bone segments = 42 endpoint indices');
for (let i = 0; i < 21; i++) assert.ok(covered.has(i), `Missing hand landmark ${i} in EDGES`);
const skCtx = makeCtx2d('skeleton-test');
const fakeHands = [
  { visible: true, pinching: false, pts: new Float32Array(42).fill(100) },
  { visible: true, pinching: true, pts: new Float32Array(42).fill(200) },
];
skCtx.save = () => {};
skCtx.restore = () => {};
cursorsMod.drawSkeletons(skCtx, fakeHands);

console.log('ALL UNIT TESTS PASSED', {
  tunings: guitarMod.TUNING_ORDER.length,
  chords: guitarMod.CHORD_ORDER.length,
  sampledInstruments: instMod.SAMPLED_INSTRUMENTS.length,
  synthInstruments: instMod.SYNTH_INSTRUMENTS.length,
  sampleZonesVerified: totalSamples,
  wavBytes: wav.byteLength,
});
