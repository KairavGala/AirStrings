// Independent per-instrument Web Audio Effects Rack + Master Bus + Recording Tap.
// Guitar and Freeform each have their own Distortion, 3-Band EQ, Chorus, Delay, Reverb, and Volume.
// Both channels sum into liveMix -> (masterGain + recDest), while recorded playback tracks enter
// playbackBus -> masterGain so overdubbing records live instruments without playback bleed.

export const DEFAULT_CHANNEL_FX = () => ({
  volume: 0.9,
  distortion: 0,    // 0..1
  eqLow: 0,         // -12..+12 dB
  eqMid: 0,         // -12..+12 dB
  eqHigh: 0,        // -12..+12 dB
  chorus: 0.12,     // 0..1 wet/dry
  delay: 0.16,      // 0..1 wet/dry
  delayTime: 0.36,  // 0.12..0.75 s
  delayFeedback: 0.32,
  reverb: 0.24,     // 0..1 wet/dry
});

const irCache = new WeakMap();
function getSharedNoiseIR(ac, seconds = 2.2, power = 3.0, dark = 0.45) {
  let ir = irCache.get(ac);
  if (ir) return ir;
  const len = Math.max(1, Math.round(ac.sampleRate * seconds));
  ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += dark * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - i / len, power);
    }
  }
  irCache.set(ac, ir);
  return ir;
}

const distCurveCache = new Map();
function makeDistortionCurve(drive) {
  const k = Math.round(drive * 100);
  if (distCurveCache.has(k)) return distCurveCache.get(k);
  const n = 2048;
  const curve = new Float32Array(n);
  const amt = 1 + drive * 26;
  const norm = Math.tanh(amt);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amt) / norm;
  }
  distCurveCache.set(k, curve);
  return curve;
}

function createInstrumentChannel(ac, dest, initialState) {
  const state = { ...DEFAULT_CHANNEL_FX(), ...initialState };
  const g = (v) => { const n = ac.createGain(); n.gain.value = v; return n; };
  const set = (param, v, tc = 0.03) => param.setTargetAtTime(v, ac.currentTime, tc);

  const input = g(1);

  // 1. Distortion stage (parallel wet/dry around 4x oversampled tanh shaper)
  const distDry = g(1);
  const distWet = g(0);
  const distPre = g(1);
  const shaper = ac.createWaveShaper();
  shaper.curve = makeDistortionCurve(0.2);
  shaper.oversample = '4x';
  const distPost = g(0.65);
  const distOut = g(1);
  input.connect(distDry); distDry.connect(distOut);
  input.connect(distPre); distPre.connect(shaper); shaper.connect(distPost); distPost.connect(distWet); distWet.connect(distOut);

  // 2. 3-Band EQ
  const eqLow = ac.createBiquadFilter();
  eqLow.type = 'lowshelf'; eqLow.frequency.value = 120; eqLow.gain.value = state.eqLow;
  const eqMid = ac.createBiquadFilter();
  eqMid.type = 'peaking'; eqMid.frequency.value = 1000; eqMid.Q.value = 0.9; eqMid.gain.value = state.eqMid;
  const eqHigh = ac.createBiquadFilter();
  eqHigh.type = 'highshelf'; eqHigh.frequency.value = 3800; eqHigh.gain.value = state.eqHigh;
  distOut.connect(eqLow); eqLow.connect(eqMid); eqMid.connect(eqHigh);

  // 3. Chorus (modulated 18ms delay)
  const chorusIn = g(1);
  const chorusDry = g(1);
  const chorusWet = g(state.chorus);
  const chorusDelay = ac.createDelay(0.06);
  chorusDelay.delayTime.value = 0.018;
  const chorusLfo = ac.createOscillator();
  chorusLfo.frequency.value = 0.72;
  const chorusDepth = g(0.003);
  chorusLfo.connect(chorusDepth); chorusDepth.connect(chorusDelay.delayTime);
  chorusLfo.start();
  const chorusOut = g(1);
  eqHigh.connect(chorusIn);
  chorusIn.connect(chorusDry); chorusDry.connect(chorusOut);
  chorusIn.connect(chorusDelay); chorusDelay.connect(chorusWet); chorusWet.connect(chorusOut);

  // 4. Delay (warm low-passed feedback delay)
  const delayDry = g(1);
  const delayWet = g(state.delay * 0.85);
  const delayNode = ac.createDelay(1.2);
  delayNode.delayTime.value = state.delayTime;
  const delayLp = ac.createBiquadFilter();
  delayLp.type = 'lowpass'; delayLp.frequency.value = 2800;
  const delayFb = g(state.delayFeedback);
  const delayOut = g(1);
  chorusOut.connect(delayDry); delayDry.connect(delayOut);
  chorusOut.connect(delayNode);
  delayNode.connect(delayLp); delayLp.connect(delayFb); delayFb.connect(delayNode);
  delayLp.connect(delayWet); delayWet.connect(delayOut);

  // 5. Reverb (2.2s stereo convolution hall)
  const reverbDry = g(1);
  const reverbWet = g(state.reverb * 0.9);
  const convolver = ac.createConvolver();
  convolver.buffer = getSharedNoiseIR(ac, 2.2, 3.0, 0.45);
  const volOut = g(state.volume);
  delayOut.connect(reverbDry); reverbDry.connect(volOut);
  delayOut.connect(convolver); convolver.connect(reverbWet); reverbWet.connect(volOut);
  volOut.connect(dest);

  const channel = {
    input,
    output: volOut,
    getState: () => ({ ...state }),
    setVolume(v) {
      state.volume = Math.max(0, Math.min(1.2, v));
      set(volOut.gain, state.volume);
    },
    setDistortion(v) {
      state.distortion = Math.max(0, Math.min(1, v));
      if (state.distortion > 0.001) shaper.curve = makeDistortionCurve(state.distortion);
      set(distPre.gain, 1 + state.distortion * 4);
      set(distWet.gain, state.distortion);
      set(distDry.gain, 1 - state.distortion * 0.65);
    },
    setEq(band, db) {
      const clamped = Math.max(-12, Math.min(12, db));
      if (band === 'low') { state.eqLow = clamped; set(eqLow.gain, clamped); }
      else if (band === 'mid') { state.eqMid = clamped; set(eqMid.gain, clamped); }
      else if (band === 'high') { state.eqHigh = clamped; set(eqHigh.gain, clamped); }
    },
    setChorus(v) {
      state.chorus = Math.max(0, Math.min(1, v));
      set(chorusWet.gain, state.chorus * 0.7);
      set(chorusDry.gain, 1 - state.chorus * 0.25);
    },
    setDelay(v, time = state.delayTime, fb = state.delayFeedback) {
      state.delay = Math.max(0, Math.min(1, v));
      state.delayTime = Math.max(0.12, Math.min(0.75, time));
      state.delayFeedback = Math.max(0, Math.min(0.75, fb));
      set(delayWet.gain, state.delay * 0.85);
      set(delayNode.delayTime, state.delayTime);
      set(delayFb.gain, state.delayFeedback);
    },
    setReverb(v) {
      state.reverb = Math.max(0, Math.min(1, v));
      set(reverbWet.gain, state.reverb * 0.9);
      set(reverbDry.gain, 1 - state.reverb * 0.22);
    },
    applyState(patch) {
      if (!patch) return;
      if (patch.volume !== undefined) channel.setVolume(patch.volume);
      if (patch.distortion !== undefined) channel.setDistortion(patch.distortion);
      if (patch.eqLow !== undefined) channel.setEq('low', patch.eqLow);
      if (patch.eqMid !== undefined) channel.setEq('mid', patch.eqMid);
      if (patch.eqHigh !== undefined) channel.setEq('high', patch.eqHigh);
      if (patch.chorus !== undefined) channel.setChorus(patch.chorus);
      if (patch.delay !== undefined || patch.delayTime !== undefined || patch.delayFeedback !== undefined) {
        channel.setDelay(patch.delay ?? state.delay, patch.delayTime ?? state.delayTime, patch.delayFeedback ?? state.delayFeedback);
      }
      if (patch.reverb !== undefined) channel.setReverb(patch.reverb);
    },
  };
  channel.applyState(state);
  return channel;
}

export function buildEffectsRack(ac, initialGuitar = {}, initialFreeform = {}, initialMaster = 1) {
  const g = (v) => { const n = ac.createGain(); n.gain.value = v; return n; };

  const liveMix = g(1);
  const playbackBus = g(1);
  const masterGain = g(initialMaster);

  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 10;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.2;

  const dcBlock = ac.createBiquadFilter();
  dcBlock.type = 'highpass';
  dcBlock.frequency.value = 28;
  dcBlock.Q.value = 0.7;

  liveMix.connect(masterGain);
  playbackBus.connect(masterGain);
  masterGain.connect(limiter);
  limiter.connect(dcBlock);
  dcBlock.connect(ac.destination);

  let recDest = null;
  if (typeof ac.createMediaStreamDestination === 'function') {
    try {
      recDest = ac.createMediaStreamDestination();
      // Recording taps liveMix * post-master-volume scaling via a dedicated tap gain so playbackBus never bleeds into overdubs.
      const recTap = g(initialMaster);
      liveMix.connect(recTap);
      recTap.connect(recDest);
      recDest._tap = recTap;
    } catch {
      recDest = null;
    }
  }

  const channels = {
    guitar: createInstrumentChannel(ac, liveMix, initialGuitar),
    freeform: createInstrumentChannel(ac, liveMix, initialFreeform),
  };

  let masterVol = initialMaster;
  return {
    channels,
    liveMix,
    playbackBus,
    masterGain,
    recDest,
    setMasterVolume(v) {
      masterVol = Math.max(0, Math.min(1, v));
      masterGain.gain.setTargetAtTime(masterVol, ac.currentTime, 0.03);
      if (recDest?._tap) recDest._tap.gain.setTargetAtTime(masterVol, ac.currentTime, 0.03);
      return masterVol;
    },
    getMasterVolume: () => masterVol,
  };
}
