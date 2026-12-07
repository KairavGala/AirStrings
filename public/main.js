/**
 * AirStrings application wiring.
 * Connects MediaPipe hand tracking + hand-first UI controls, full mouse fallback,
 * 3-mode Instrument Configuration (Guitar / Freeform / Both), Sampled + Synth banks,
 * per-instrument Effects Rack, and Multitrack Recording Studio.
 */

import { hands, startTracking, setStageSize, setTestHands, detectStats, camInfo } from './tracking.js';
import {
  music, fx, guitarState, freeformState, diagnostics,
  setMusicStage, updateMusic, enterMusic,
  setInstrumentConfig, hasGuitarActive, hasFreeformActive,
  setGuitarVisible, setGuitarTuning, setGuitarChord, selectGuitarString,
  setGuitarStringFret, toggleGuitarStringMute,
  setGuitarInstrument, setFreeformInstrument, setGuitarVoice, setFreeformVoice,
  setFreeformNote, setAutoPitchByLength, setFreeformScaleLock,
  addFreeformString, deleteSelectedString, dropPreset, clearFreeformStrings,
  flingStrings, strumVeto, pluckMouseMove, selectNearPoint, startMouseCreate,
  setSensitivity, setUiHitTest, setRecordEventHook,
} from './music.js';
import { TUNINGS, TUNING_ORDER, CHORD_ORDER, CHROMATIC_NOTES } from './guitar.js';
import {
  INSTRUMENTS, SAMPLED_INSTRUMENTS, SYNTH_INSTRUMENTS,
  getInstrumentById, getInstrumentByVoiceIndex,
} from './instruments.js';
import { checkSwipe } from './swipe.js';
import { drawMusic } from './musicdraw.js';
import { musicLook, toggleMusicLook, setMusicLook } from './musiclook.js';
import {
  pluckLog, symLog, voiceCount, maxVoices,
  cycleDepth, setDepth, isTrippy,
  toggleDrone, setDrone, isDroneOn,
  togglePhrase, setPhraseEnabled, phraseState, cancelPhrases,
  setMasterVolume, masterVolume,
  getEffectsState, setInstrumentEffects,
  preloadInstrument, getInstrumentSampleStatus,
} from './pluck.js';
import { DEFAULT_CHANNEL_FX } from './effects.js';
import { unlockAudio, toggleMute, isMuted, soundState } from './sound.js';
import { drawCursors, drawSkeletons } from './cursors.js';
import { updateHandUI, isPointOverUi, drawHandUiCursors, handUiState } from './handui.js';
import { createStudio } from './recorder.js';

const mouse = { visible: false, pinching: false, x: 0, y: 0, vx: 0, vy: 0, lastMove: 0 };
const pointers = [hands[0], hands[1], mouse];

const stageEl = document.getElementById('stage');
const camEl = document.getElementById('cam');
const mcanvas = document.getElementById('mx');
const mctx = mcanvas.getContext('2d');

// Primary HUD & Transport Refs
const btnCamera = document.getElementById('btn-camera');
const camDot = document.getElementById('cam-dot');
const camLabel = document.getElementById('cam-label');
const hudGuitar = document.getElementById('hud-guitar');
const hudFreeform = document.getElementById('hud-freeform');
const guitarDock = document.getElementById('guitar-dock');
const freeformDock = document.getElementById('freeform-dock');

const btnTuning = document.getElementById('btn-tuning');
const lblTuning = document.getElementById('lbl-tuning');
const btnGuitarVoice = document.getElementById('btn-guitar-voice');
const lblGuitarVoice = document.getElementById('lbl-guitar-voice');
const guitarSampleDot = document.getElementById('guitar-sample-dot');

const btnFreeformVoice = document.getElementById('btn-freeform-voice');
const lblFreeformVoice = document.getElementById('lbl-freeform-voice');
const freeformSampleDot = document.getElementById('freeform-sample-dot');
const btnAddString = document.getElementById('btn-add-string');
const btnClearFreeform = document.getElementById('btn-clear-freeform');

const btnFx = document.getElementById('btn-fx');
const btnStudio = document.getElementById('btn-studio');
const studioRecDot = document.getElementById('studio-rec-dot');
const rngMaster = document.getElementById('rng-master');
const btnMute = document.getElementById('btn-mute');
const btnLandmarks = document.getElementById('btn-landmarks');
const btnClearScreen = document.getElementById('btn-clear-screen');
const btnExitClear = document.getElementById('btn-exit-clear');
const btnSettings = document.getElementById('btn-settings');

// Trays
const trayTuning = document.getElementById('tray-tuning');
const tuningList = document.getElementById('tuning-list');
const trayGuitarVoice = document.getElementById('tray-guitar-voice');
const guitarVoiceList = document.getElementById('guitar-voice-list');
const trayFreeformVoice = document.getElementById('tray-freeform-voice');
const freeformVoiceList = document.getElementById('freeform-voice-list');
const trayFreeformNote = document.getElementById('tray-freeform-note');
const btnAutoPitch = document.getElementById('btn-auto-pitch');
const btnOctDown = document.getElementById('btn-oct-down');
const btnOctUp = document.getElementById('btn-oct-up');
const lblFreeformOct = document.getElementById('lbl-freeform-oct');
const noteGrid = document.getElementById('note-grid');

// Guitar & Freeform Docks
const stringTabs = document.getElementById('string-tabs');
const guitarSelLabel = document.getElementById('guitar-sel-label');
const btnFretDown = document.getElementById('btn-fret-down');
const guitarFretVal = document.getElementById('guitar-fret-val');
const btnFretUp = document.getElementById('btn-fret-up');
const btnFretMute = document.getElementById('btn-fret-mute');
const btnFreeformNote = document.getElementById('btn-freeform-note');
const btnChordPreset = document.getElementById('btn-chord-preset');
const btnDelString = document.getElementById('btn-del-string');

// Drawers
const drawerFx = document.getElementById('drawer-fx');
const drawerStudio = document.getElementById('drawer-studio');
const drawerSettings = document.getElementById('drawer-settings');

// FX Drawer Inputs
const fxInputs = {
  volume: document.getElementById('fx-volume'),
  reverb: document.getElementById('fx-reverb'),
  delay: document.getElementById('fx-delay'),
  chorus: document.getElementById('fx-chorus'),
  distortion: document.getElementById('fx-distortion'),
  eqLow: document.getElementById('fx-eqLow'),
  eqMid: document.getElementById('fx-eqMid'),
  eqHigh: document.getElementById('fx-eqHigh'),
};
const fxLabels = {
  volume: document.getElementById('val-fx-volume'),
  reverb: document.getElementById('val-fx-reverb'),
  delay: document.getElementById('val-fx-delay'),
  chorus: document.getElementById('val-fx-chorus'),
  distortion: document.getElementById('val-fx-distortion'),
  eqLow: document.getElementById('val-fx-eqLow'),
  eqMid: document.getElementById('val-fx-eqMid'),
  eqHigh: document.getElementById('val-fx-eqHigh'),
};

// Studio Controls
const btnRec = document.getElementById('btn-rec');
const btnPlay = document.getElementById('btn-play');
const btnStop = document.getElementById('btn-stop');
const btnLoop = document.getElementById('btn-loop');
const btnExportWav = document.getElementById('btn-export-wav');
const btnClearTracks = document.getElementById('btn-clear-tracks');
const studioTime = document.getElementById('studio-time');
const studioTimeline = document.getElementById('studio-timeline');
const studioTracksEl = document.getElementById('studio-tracks');

// Settings & Diagnostics
const btnTrippy = document.getElementById('btn-trippy');
const btnDrone = document.getElementById('btn-drone');
const btnPhrase = document.getElementById('btn-phrase');
const btnLandmarksSetup = document.getElementById('btn-landmarks-setup');
const btnDiagToggle = document.getElementById('btn-diag-toggle');
const btnClearSetup = document.getElementById('btn-clear-setup');
const diagOverlay = document.getElementById('diag-overlay');
const diagTracking = document.getElementById('diag-tracking');
const diagVoices = document.getElementById('diag-voices');
const diagFps = document.getElementById('diag-fps');
const diagSamples = document.getElementById('diag-samples');
const statusPill = document.getElementById('status-pill');

let W = 1, H = 1, fs = 20;
let stageLeft = 0, stageTop = 0;
let dirty = true;
let hadPointer = false;
let lastStrCount = -1;
let lastSelRef = null;
let activeFxChannel = 'guitar';
let freeformOctave = 3;
let camTrackingOn = false;
let showCamPreview = true;
let showLandmarks = false;
let showDiagnostics = false;
let clearScreen = false;
let fpsEst = 60;
let fpsFrames = 0;
let fpsStamp = performance.now();
let hintTimer = 0;

function setShowLandmarks(on) {
  showLandmarks = !!on;
  syncUI();
  dirty = true;
  return showLandmarks;
}

function setShowDiagnostics(on) {
  showDiagnostics = !!on;
  diagOverlay.classList.toggle('open', showDiagnostics && !clearScreen);
  syncUI();
  dirty = true;
  return showDiagnostics;
}

function setClearScreen(on) {
  clearScreen = !!on;
  stageEl.classList.toggle('clear-screen', clearScreen);
  diagOverlay.classList.toggle('open', showDiagnostics && !clearScreen);
  syncUI();
  dirty = true;
  return clearScreen;
}

const studio = createStudio();
setRecordEventHook((ev) => studio.recordEvent(ev));
setUiHitTest((px, py) => isPointOverUi(px, py, stageLeft, stageTop));

function flashStatus(msg, ms = 1800) {
  statusPill.textContent = msg;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    statusPill.textContent = 'Hold pinch to click controls (H: Landmarks · D: Diagnostics · U: Clear Screen)';
  }, ms);
}

function closeAllTrays(exceptId = null) {
  for (const el of document.querySelectorAll('.hand-tray')) {
    if (el.id !== exceptId) el.classList.remove('open');
  }
}

function toggleTray(trayEl) {
  const wasOpen = trayEl.classList.contains('open');
  closeAllTrays();
  if (!wasOpen) {
    closeAllDrawers();
    trayEl.classList.add('open');
  }
  dirty = true;
}

function closeAllDrawers(exceptId = null) {
  for (const el of document.querySelectorAll('.drawer')) {
    if (el.id !== exceptId) el.classList.remove('open');
  }
}

function toggleDrawer(drawerEl) {
  const wasOpen = drawerEl.classList.contains('open');
  closeAllTrays();
  closeAllDrawers();
  if (!wasOpen) drawerEl.classList.add('open');
  syncUI();
  dirty = true;
}

function buildVoiceTray(container, isGuitar) {
  container.innerHTML = '';

  const mkSection = (title, items) => {
    const lbl = document.createElement('div');
    lbl.className = 'tray-section-lbl';
    lbl.textContent = title;
    container.appendChild(lbl);

    const grid = document.createElement('div');
    grid.className = 'tray-grid';
    for (const inst of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill voice-opt';
      btn.dataset.instId = inst.id;
      btn.setAttribute('data-hand', '');
      btn.textContent = inst.short || inst.name;
      btn.addEventListener('click', () => {
        unlockAudio();
        if (isGuitar) {
          setGuitarInstrument(inst.id);
          preloadInstrument(inst.id).then(() => syncSampleDots());
        } else {
          setFreeformInstrument(inst.id);
          preloadInstrument(inst.id).then(() => syncSampleDots());
        }
        closeAllTrays();
        syncUI();
        dirty = true;
      });
      grid.appendChild(btn);
    }
    container.appendChild(grid);
  };

  mkSection('Sampled Instruments', SAMPLED_INSTRUMENTS);
  mkSection('Synthesized Voices', SYNTH_INSTRUMENTS);
}

function buildStaticTrays() {
  // Guitar Tunings
  tuningList.innerHTML = '';
  for (const tid of TUNING_ORDER) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill tuning-opt';
    btn.dataset.tuning = tid;
    btn.setAttribute('data-hand', '');
    btn.textContent = TUNINGS[tid].name;
    btn.addEventListener('click', () => {
      unlockAudio();
      setGuitarTuning(tid);
      closeAllTrays();
      syncUI();
      dirty = true;
    });
    tuningList.appendChild(btn);
  }

  buildVoiceTray(guitarVoiceList, true);
  buildVoiceTray(freeformVoiceList, false);

  // Guitar String Tabs S6..S1
  stringTabs.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill pill-sm str-tab';
    btn.dataset.strIdx = String(i);
    btn.setAttribute('data-hand', '');
    btn.textContent = `S${6 - i}`;
    btn.addEventListener('click', () => {
      unlockAudio();
      selectGuitarString(i);
      syncUI();
      dirty = true;
    });
    stringTabs.appendChild(btn);
  }

  // Freeform Note Grid (12 pitch classes at chosen octave)
  renderNoteGrid();
}

function renderNoteGrid() {
  noteGrid.innerHTML = '';
  const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  for (let pc = 0; pc < 12; pc++) {
    const midi = (freeformOctave + 1) * 12 + pc;
    const entry = CHROMATIC_NOTES.find((n) => n.midi === midi);
    if (!entry) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill pill-sm note-opt';
    btn.dataset.midi = String(midi);
    btn.setAttribute('data-hand', '');
    btn.textContent = `${names[pc]}${freeformOctave}`;
    btn.addEventListener('click', () => {
      unlockAudio();
      setAutoPitchByLength(false);
      setFreeformNote(midi);
      closeAllTrays();
      syncUI();
      dirty = true;
    });
    noteGrid.appendChild(btn);
  }
  lblFreeformOct.textContent = `Octave ${freeformOctave}`;
}

function syncSampleDots() {
  const gInst = getInstrumentById(guitarState.instrumentId);
  const fInst = getInstrumentById(freeformState.instrumentId);
  const gs = getInstrumentSampleStatus(gInst.id);
  const fsStatus = getInstrumentSampleStatus(fInst.id);

  guitarSampleDot.className = `sample-dot ${gInst.engine === 'sampled' && gs.status !== 'ready' ? 'loading' : 'ready'}`;
  freeformSampleDot.className = `sample-dot ${fInst.engine === 'sampled' && fsStatus.status !== 'ready' ? 'loading' : 'ready'}`;

  let readyCount = 0;
  for (const s of SAMPLED_INSTRUMENTS) {
    if (getInstrumentSampleStatus(s.id).status === 'ready') readyCount++;
  }
  diagSamples.textContent = `${readyCount} / ${SAMPLED_INSTRUMENTS.length} cached`;
}

function syncFxInputs() {
  const s = getEffectsState(activeFxChannel);
  for (const [key, input] of Object.entries(fxInputs)) {
    input.value = String(s[key]);
    const lbl = fxLabels[key];
    if (key.startsWith('eq')) {
      const db = Math.round(s[key] * 10) / 10;
      lbl.textContent = `${db > 0 ? '+' : ''}${db} dB`;
    } else {
      lbl.textContent = `${Math.round(s[key] * 100)}%`;
    }
  }
  for (const b of document.querySelectorAll('.fx-ch-tab')) {
    b.classList.toggle('is-active', b.dataset.fxCh === activeFxChannel);
  }
}

function formatTime(sec) {
  const s = Math.max(0, sec || 0);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${String(mins).padStart(2, '0')}:${rem}`;
}

function drawTimeline(st) {
  const ctx = studioTimeline.getContext('2d');
  const w = studioTimeline.width;
  const h = studioTimeline.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0a0c11';
  ctx.fillRect(0, 0, w, h);

  // Subtle center line
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  const dur = Math.max(st.durationSec || 0, 1);
  for (const tr of st.tracks) {
    if (tr.muted) continue;
    ctx.fillStyle = tr.color;
    ctx.globalAlpha = 0.52;
    const peaks = tr.peaks || [];
    const spanW = (tr.durationSec / dur) * w;
    const bw = Math.max(2, spanW / Math.max(1, peaks.length));
    for (let i = 0; i < peaks.length; i++) {
      const ph = peaks[i] * (h * 0.72);
      const x = (i / Math.max(1, peaks.length)) * spanW;
      ctx.fillRect(x, (h - ph) / 2, Math.max(1.5, bw - 1), ph);
    }
    // Recorded gesture event ticks
    ctx.globalAlpha = 0.92;
    for (const ev of tr.events || []) {
      const x = Math.min(w - 2, (ev.t / dur) * w);
      ctx.fillStyle = ev.kind === 'guitar' ? '#f4d390' : '#8fd3ff';
      ctx.fillRect(x, 3, 2, 7);
    }
  }
  ctx.globalAlpha = 1;

  // Playhead
  if (st.durationSec > 0 || st.playing) {
    const px = Math.max(0, Math.min(w - 2, (st.playheadSec / dur) * w));
    ctx.fillStyle = '#f4d390';
    ctx.fillRect(px, 0, 2, h);
  }
}

function renderStudio(st) {
  studioRecDot.classList.toggle('on', st.recording);
  btnRec.classList.toggle('recording', st.recording);
  btnRec.textContent = st.recording ? '■ Stop Rec' : (st.tracks.length ? '● Overdub' : '● Record');
  btnPlay.textContent = st.playing ? '❚❚ Pause' : '▶ Play';
  btnPlay.classList.toggle('is-active', st.playing);
  btnLoop.classList.toggle('is-active', st.loop);
  btnExportWav.disabled = st.tracks.every((t) => t.muted);
  studioTime.textContent = `${formatTime(st.playheadSec)} / ${formatTime(st.durationSec)}`;
  drawTimeline(st);

  // Only rebuild track rows when count or mute/name state changes to avoid disrupting slider drags
  const sig = st.tracks.map((t) => `${t.id}:${t.muted}:${Math.round(t.volume * 100)}`).join('|');
  if (studioTracksEl.dataset.sig === sig) return;
  studioTracksEl.dataset.sig = sig;

  if (!st.tracks.length) {
    studioTracksEl.innerHTML = '<div class="empty-tracks">No recorded takes yet. Press ● Record to capture live guitar or freeform performance.</div>';
    return;
  }

  studioTracksEl.innerHTML = '';
  for (const tr of st.tracks) {
    const row = document.createElement('div');
    row.className = 'track-row';
    row.dataset.trackId = tr.id;

    const meta = document.createElement('div');
    meta.className = 'track-meta';
    const name = document.createElement('div');
    name.className = 'track-name';
    name.style.color = tr.muted ? 'rgba(236,238,243,0.42)' : tr.color;
    name.textContent = tr.name;
    const sub = document.createElement('div');
    sub.className = 'track-sub';
    sub.textContent = `${tr.durationSec.toFixed(1)}s · ${(tr.events || []).length} events`;
    meta.appendChild(name);
    meta.appendChild(sub);

    const vol = document.createElement('input');
    vol.type = 'range';
    vol.min = '0';
    vol.max = '1.4';
    vol.step = '0.02';
    vol.value = String(tr.volume);
    vol.setAttribute('data-hand-slider', '');
    vol.setAttribute('data-hand-label', tr.name);
    vol.setAttribute('data-hand-unit', '%');
    vol.addEventListener('input', () => studio.setTrackVolume(tr.id, parseFloat(vol.value)));

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = `pill pill-sm${tr.muted ? ' is-active' : ''}`;
    muteBtn.setAttribute('data-hand', '');
    muteBtn.textContent = tr.muted ? 'Muted' : 'Mute';
    muteBtn.addEventListener('click', () => studio.toggleTrackMute(tr.id));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'pill pill-sm pill-danger';
    delBtn.setAttribute('data-hand', '');
    delBtn.textContent = 'Del';
    delBtn.addEventListener('click', () => studio.deleteTrack(tr.id));

    row.appendChild(meta);
    row.appendChild(vol);
    row.appendChild(muteBtn);
    row.appendChild(delBtn);
    studioTracksEl.appendChild(row);
  }
}

studio.onChange(renderStudio);

function syncUI() {
  const gOn = hasGuitarActive();
  const fOn = hasFreeformActive();

  for (const b of document.querySelectorAll('.cfg-pill')) {
    b.classList.toggle('is-active', b.dataset.config === music.config);
  }

  hudGuitar.classList.toggle('is-hidden', !gOn);
  guitarDock.classList.toggle('is-hidden', !gOn);
  hudFreeform.classList.toggle('is-hidden', !fOn);
  freeformDock.classList.toggle('is-hidden', !fOn);

  // Tuning & Chords
  lblTuning.textContent = TUNINGS[guitarState.tuning]?.name || guitarState.tuning;
  for (const b of document.querySelectorAll('.tuning-opt')) {
    b.classList.toggle('is-active', b.dataset.tuning === guitarState.tuning);
  }
  for (const b of document.querySelectorAll('.chord-pill')) {
    b.classList.toggle('is-active', b.dataset.chord === guitarState.chord);
  }

  // Instruments
  const gInst = getInstrumentById(guitarState.instrumentId);
  const fInst = getInstrumentById(freeformState.instrumentId);
  lblGuitarVoice.textContent = gInst.short || gInst.name;
  lblFreeformVoice.textContent = fInst.short || fInst.name;
  for (const b of guitarVoiceList.querySelectorAll('.voice-opt')) {
    b.classList.toggle('is-active', b.dataset.instId === gInst.id);
  }
  for (const b of freeformVoiceList.querySelectorAll('.voice-opt')) {
    b.classList.toggle('is-active', b.dataset.instId === fInst.id);
  }
  syncSampleDots();

  // Guitar Selected String & Fret
  const gsList = music.strings.filter((s) => s.kind === 'guitar');
  const selG = gsList.find((s) => s.stringIndex === guitarState.selectedIndex) || gsList[0];
  for (const b of stringTabs.querySelectorAll('.str-tab')) {
    const idx = Number(b.dataset.strIdx);
    const strObj = gsList.find((s) => s.stringIndex === idx);
    b.classList.toggle('is-active', idx === guitarState.selectedIndex);
    b.textContent = strObj ? `S${6 - idx}${strObj.muted ? '×' : (strObj.fret ? `:${strObj.fret}` : '')}` : `S${6 - idx}`;
  }
  if (selG) {
    guitarSelLabel.textContent = `S${6 - selG.stringIndex} · ${selG.muted ? 'MUTED' : selG.label} · Fret ${selG.fret}`;
    guitarFretVal.textContent = selG.muted ? '×' : String(selG.fret);
    btnFretMute.classList.toggle('is-active', !!selG.muted);
  }

  // Freeform Dock & Note Tray
  const selF = freeformState.selected;
  btnFreeformNote.textContent = freeformState.autoPitchByLength
    ? (selF ? `Selected: ${selF.label} · Auto` : 'Pitch: Auto')
    : `Manual: ${freeformState.label}`;
  btnDelString.disabled = !selF;
  btnAutoPitch.classList.toggle('is-active', freeformState.autoPitchByLength);
  for (const b of document.querySelectorAll('.scale-pill')) {
    b.classList.toggle('is-active', b.dataset.scale === freeformState.scaleLock);
  }
  for (const b of noteGrid.querySelectorAll('.note-opt')) {
    b.classList.toggle('is-active', !freeformState.autoPitchByLength && Number(b.dataset.midi) === freeformState.midi);
  }

  // Utility & Drawers
  btnFx.classList.toggle('is-active', drawerFx.classList.contains('open'));
  btnStudio.classList.toggle('is-active', drawerStudio.classList.contains('open'));
  btnSettings.classList.toggle('is-active', drawerSettings.classList.contains('open'));
  btnLandmarks.classList.toggle('is-active', showLandmarks);
  btnLandmarksSetup.classList.toggle('is-active', showLandmarks);
  btnDiagToggle.classList.toggle('is-active', showDiagnostics);
  btnClearScreen.classList.toggle('is-active', clearScreen);
  btnClearSetup.classList.toggle('is-active', clearScreen);
  diagOverlay.classList.toggle('open', showDiagnostics && !clearScreen);
  rngMaster.value = String(masterVolume());
  btnMute.classList.toggle('is-active', isMuted());
  btnMute.textContent = isMuted() ? 'Unmute' : 'Mute';

  // Settings
  const lookName = musicLook.arc ? 'arc' : (musicLook.fire ? 'fire' : 'prism');
  for (const b of document.querySelectorAll('.look-pill')) {
    b.classList.toggle('is-active', b.dataset.look === lookName);
  }
  for (const b of document.querySelectorAll('.sens-pill')) {
    b.classList.toggle('is-active', b.dataset.sens === diagnostics.sensitivity);
  }
  btnTrippy.classList.toggle('is-active', isTrippy());
  btnDrone.classList.toggle('is-active', isDroneOn());
  btnPhrase.classList.toggle('is-active', phraseState(freeformState.voiceIndex).enabled);

  syncFxInputs();
}

function wireControls() {
  // Config selector
  for (const b of document.querySelectorAll('.cfg-pill')) {
    b.addEventListener('click', () => {
      unlockAudio();
      setInstrumentConfig(b.dataset.config);
      closeAllTrays();
      syncUI();
      dirty = true;
    });
  }

  // Camera toggle
  btnCamera.addEventListener('click', async () => {
    unlockAudio();
    if (!camTrackingOn) {
      const s = await startTracking(camEl);
      camTrackingOn = s.startsWith('camera on');
      camDot.classList.toggle('live', camTrackingOn);
      camLabel.textContent = camTrackingOn ? 'Camera Active' : 'Mouse Mode';
      camEl.classList.toggle('live', camTrackingOn && showCamPreview);
      if (!camTrackingOn) flashStatus('No camera permission or device found — Mouse Mode ready');
    } else {
      showCamPreview = !showCamPreview;
      camEl.classList.toggle('live', showCamPreview);
      camLabel.textContent = showCamPreview ? 'Camera Active' : 'Cam (Hidden)';
    }
    dirty = true;
  });

  // Tray triggers & closes
  btnTuning.addEventListener('click', () => toggleTray(trayTuning));
  btnGuitarVoice.addEventListener('click', () => toggleTray(trayGuitarVoice));
  btnFreeformVoice.addEventListener('click', () => toggleTray(trayFreeformVoice));
  btnFreeformNote.addEventListener('click', () => toggleTray(trayFreeformNote));
  for (const b of document.querySelectorAll('[data-close-tray]')) {
    b.addEventListener('click', () => closeAllTrays());
  }

  // Chords
  for (const b of document.querySelectorAll('.chord-pill')) {
    b.addEventListener('click', () => {
      unlockAudio();
      setGuitarChord(b.dataset.chord);
      syncUI();
      dirty = true;
    });
  }

  // Freeform actions
  btnAddString.addEventListener('click', () => {
    unlockAudio();
    addFreeformString();
    syncUI();
    dirty = true;
  });
  btnClearFreeform.addEventListener('click', () => {
    clearFreeformStrings();
    syncUI();
    dirty = true;
  });
  btnChordPreset.addEventListener('click', () => {
    unlockAudio();
    dropPreset();
    syncUI();
    dirty = true;
  });
  btnDelString.addEventListener('click', () => {
    deleteSelectedString();
    syncUI();
    dirty = true;
  });

  btnAutoPitch.addEventListener('click', () => {
    setAutoPitchByLength(!freeformState.autoPitchByLength);
    syncUI();
    dirty = true;
  });
  for (const b of document.querySelectorAll('.scale-pill')) {
    b.addEventListener('click', () => {
      setFreeformScaleLock(b.dataset.scale);
      syncUI();
      dirty = true;
    });
  }
  btnOctDown.addEventListener('click', () => {
    freeformOctave = Math.max(1, freeformOctave - 1);
    renderNoteGrid();
    syncUI();
  });
  btnOctUp.addEventListener('click', () => {
    freeformOctave = Math.min(6, freeformOctave + 1);
    renderNoteGrid();
    syncUI();
  });

  // Guitar Fret Dock
  btnFretDown.addEventListener('click', () => {
    unlockAudio();
    const sel = music.strings.find((s) => s.kind === 'guitar' && s.stringIndex === guitarState.selectedIndex);
    if (!sel) return;
    setGuitarStringFret(sel.stringIndex, Math.max(0, sel.fret - 1));
    syncUI();
    dirty = true;
  });
  btnFretUp.addEventListener('click', () => {
    unlockAudio();
    const sel = music.strings.find((s) => s.kind === 'guitar' && s.stringIndex === guitarState.selectedIndex);
    if (!sel) return;
    setGuitarStringFret(sel.stringIndex, Math.min(12, sel.fret + 1));
    syncUI();
    dirty = true;
  });
  btnFretMute.addEventListener('click', () => {
    unlockAudio();
    toggleGuitarStringMute(guitarState.selectedIndex);
    syncUI();
    dirty = true;
  });

  // Utility Drawers
  btnFx.addEventListener('click', () => toggleDrawer(drawerFx));
  document.getElementById('btn-fx-close').addEventListener('click', () => { drawerFx.classList.remove('open'); syncUI(); });
  btnStudio.addEventListener('click', () => { toggleDrawer(drawerStudio); renderStudio(studio.getState()); });
  document.getElementById('btn-studio-close').addEventListener('click', () => { drawerStudio.classList.remove('open'); syncUI(); });
  btnSettings.addEventListener('click', () => toggleDrawer(drawerSettings));
  document.getElementById('btn-settings-close').addEventListener('click', () => { drawerSettings.classList.remove('open'); syncUI(); });

  rngMaster.addEventListener('input', () => {
    unlockAudio();
    setMasterVolume(parseFloat(rngMaster.value));
  });
  btnMute.addEventListener('click', () => {
    unlockAudio();
    const off = toggleMute();
    if (off) cancelPhrases();
    syncUI();
  });

  // FX Rack Controls
  for (const b of document.querySelectorAll('.fx-ch-tab')) {
    b.addEventListener('click', () => {
      activeFxChannel = b.dataset.fxCh;
      syncFxInputs();
    });
  }
  document.getElementById('btn-fx-reset').addEventListener('click', () => {
    unlockAudio();
    setInstrumentEffects(activeFxChannel, DEFAULT_CHANNEL_FX());
    syncFxInputs();
  });
  for (const [key, input] of Object.entries(fxInputs)) {
    input.addEventListener('input', () => {
      unlockAudio();
      setInstrumentEffects(activeFxChannel, { [key]: parseFloat(input.value) });
      syncFxInputs();
    });
  }

  // Recording Studio Transport
  btnRec.addEventListener('click', () => {
    unlockAudio();
    if (studio.getState().recording) studio.stopRecord();
    else studio.startRecord(music.config);
  });
  btnPlay.addEventListener('click', () => {
    unlockAudio();
    const st = studio.getState();
    if (st.playing) studio.pause();
    else studio.play();
  });
  btnStop.addEventListener('click', () => studio.stop());
  btnLoop.addEventListener('click', () => studio.toggleLoop());
  btnExportWav.addEventListener('click', () => studio.exportMixWavAsync(true));
  btnClearTracks.addEventListener('click', () => studio.clearTracks());

  // Settings
  for (const b of document.querySelectorAll('.look-pill')) {
    b.addEventListener('click', () => {
      setMusicLook(b.dataset.look);
      syncUI();
      dirty = true;
    });
  }
  for (const b of document.querySelectorAll('.sens-pill')) {
    b.addEventListener('click', () => {
      setSensitivity(b.dataset.sens);
      syncUI();
    });
  }
  btnTrippy.addEventListener('click', () => {
    unlockAudio();
    cycleDepth();
    syncUI();
    dirty = true;
  });
  btnDrone.addEventListener('click', () => {
    unlockAudio();
    toggleDrone();
    syncUI();
  });
  btnPhrase.addEventListener('click', () => {
    unlockAudio();
    togglePhrase(freeformState.voiceIndex);
    syncUI();
  });
  btnLandmarks.addEventListener('click', () => setShowLandmarks(!showLandmarks));
  btnLandmarksSetup.addEventListener('click', () => setShowLandmarks(!showLandmarks));
  btnDiagToggle.addEventListener('click', () => setShowDiagnostics(!showDiagnostics));
  btnClearScreen.addEventListener('click', () => setClearScreen(!clearScreen));
  btnClearSetup.addEventListener('click', () => setClearScreen(!clearScreen));
  btnExitClear.addEventListener('click', () => setClearScreen(false));
}

function resize() {
  const r = stageEl.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  W = r.width; H = r.height; stageLeft = r.left; stageTop = r.top;
  mcanvas.width = Math.round(W * dpr);
  mcanvas.height = Math.round(H * dpr);
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  fs = Math.max(14, Math.round(H * 0.026));
  setStageSize(W, H);
  setMusicStage(W, H, fs);
  dirty = true;
}

const perf = {
  frames: 0,
  drawn: 0,
  drawMsTotal: 0,
  drawMsMax: 0,
  reset() { this.frames = this.drawn = this.drawMsTotal = this.drawMsMax = 0; },
};
let lastNow = 0;

function updateDiagReadout(now) {
  fpsFrames++;
  if (now - fpsStamp >= 500) {
    fpsEst = Math.round((fpsFrames * 1000) / Math.max(1, now - fpsStamp));
    fpsFrames = 0;
    fpsStamp = now;
  }
  if (showDiagnostics && !clearScreen && perf.frames % 6 === 0) {
    const r = diagnostics.rejected;
    diagOverlay.textContent = [
      `CONFIG    ${music.config.toUpperCase()}  ·  FPS ${fpsEst}  ·  VOICES ${voiceCount()}/${maxVoices}`,
      `TRACKING  ${camInfo.w ? `${camInfo.w}×${camInfo.h} @ ${diagnostics.camFps.toFixed(0)} Hz` : 'Mouse Fallback'}  ·  ${diagnostics.detectMs.toFixed(1)} ms`,
      `PLUCKS    accepted:${diagnostics.accepted}  crossings:${diagnostics.crossings}  speed:${diagnostics.tipSpeed.toFixed(2)} W/s`,
      `REJECTED  slow:${r.slow} cool:${r.cooldown} pinch:${r.pinching + r.pinchQuiet} ui:${r.uiBlocked} muted:${r.muted}`,
      `LAST      ${diagnostics.lastEvent}${diagnostics.lastRejectReason ? `  (${diagnostics.lastRejectReason})` : ''}`,
    ].join('\n');
  }
  if (!drawerSettings.classList.contains('open')) return;
  diagTracking.textContent = camInfo.w ? `${camInfo.w}×${camInfo.h} (${diagnostics.camFps.toFixed(0)} Hz)` : 'Mouse Fallback';
  diagVoices.textContent = `${voiceCount()} / ${maxVoices}`;
  diagFps.textContent = `${fpsEst} fps · ${diagnostics.accepted} plucks`;
  syncSampleDots();
}

function frame(now) {
  requestAnimationFrame(frame);
  perf.frames++;
  const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0.016;
  lastNow = now;
  const t0 = performance.now();

  updateDiagReadout(now);
  updateHandUI(hands, now, stageLeft, stageTop, mouse.pinching);

  const sd = checkSwipe(now, W, strumVeto);
  if (sd) {
    flingStrings(sd);
    syncUI();
  }
  const busy = updateMusic(pointers, now, dt);
  if (music.strings.length !== lastStrCount || freeformState.selected !== lastSelRef) {
    lastStrCount = music.strings.length;
    lastSelRef = freeformState.selected;
    syncUI();
  }

  const anyPointer = hands[0].visible || hands[1].visible || mouse.pinching;
  if (hadPointer && !anyPointer) dirty = true;
  hadPointer = anyPointer;
  if (!(dirty || busy || anyPointer || handUiState.hovering || handUiState.active)) return;
  dirty = false;

  drawMusic(mctx, now, W, H, fs, clearScreen);
  if (showLandmarks) drawSkeletons(mctx, hands);
  drawCursors(mctx, pointers, mouse, false);
  drawHandUiCursors(mctx, hands);
  mctx.globalAlpha = 1;

  const ms = performance.now() - t0;
  perf.drawn++;
  perf.drawMsTotal += ms;
  if (ms > perf.drawMsMax) perf.drawMsMax = ms;
}

window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (e.repeat || e.metaKey || e.ctrlKey) return;
  const k = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
  if (e.code === 'Space') { e.preventDefault(); btnCamera.click(); }
  else if (k === 'h') { setShowLandmarks(!showLandmarks); }
  else if (k === 'd') { setShowDiagnostics(!showDiagnostics); }
  else if (k === 'u') { setClearScreen(!clearScreen); }
  else if (k === 'escape') {
    if (clearScreen) setClearScreen(false);
    else { closeAllTrays(); closeAllDrawers(); syncUI(); }
  } else if (k === 'p') { dropPreset(); syncUI(); }
  else if (k === 'c') { clearFreeformStrings(); syncUI(); }
  else if (k === 'delete' || k === 'backspace') {
    if (deleteSelectedString()) { e.preventDefault(); syncUI(); }
  } else if (k === 'z') { toggleMusicLook(); syncUI(); }
  else if (k === 'a') { togglePhrase(freeformState.voiceIndex); syncUI(); }
  else if (/^[1-7]$/.test(k)) {
    const v = +k - 1;
    setGuitarVoice(v);
    setFreeformVoice(v);
    syncUI();
  } else if (k === 'y') { cycleDepth(); syncUI(); }
  else if (k === 'j') { toggleDrone(); syncUI(); }
  else if (k === 'm') { const off = toggleMute(); if (off) cancelPhrases(); syncUI(); }
  else if (k === 'r') {
    if (studio.getState().recording) studio.stopRecord();
    else studio.startRecord(music.config);
  }
  dirty = true;
});

const isUiTarget = (el) => !!(el && el.closest && el.closest('#hud, #bottom-docks, .hand-tray, .dock, .drawer, #btn-exit-clear'));

let downX = 0, downY = 0, downAt = 0;
stageEl.addEventListener('mousedown', (e) => {
  unlockAudio();
  if (e.button !== 0) return;
  if (isUiTarget(e.target)) return;
  closeAllTrays();
  const x = e.clientX - stageLeft, y = e.clientY - stageTop;
  downX = x; downY = y; downAt = performance.now();
  mouse.visible = true;
  mouse.pinching = true;
  mouse.x = x; mouse.y = y;
  if (e.shiftKey) {
    startMouseCreate(x, y);
    dirty = true;
  }
});

window.addEventListener('mousemove', (e) => {
  const x = e.clientX - stageLeft, y = e.clientY - stageTop;
  const prevX = mouse.x, prevY = mouse.y;
  const now = performance.now();
  const dt = Math.max((now - mouse.lastMove) / 1000, 0.004);
  if (dt < 0.25) {
    mouse.vx += 0.5 * ((x - prevX) / dt - mouse.vx);
    mouse.vy += 0.5 * ((y - prevY) / dt - mouse.vy);
  }
  const hadLast = mouse.lastMove > 0;
  mouse.x = x; mouse.y = y; mouse.lastMove = now;
  mouse.visible = true;
  if (mouse.pinching && !(e.buttons & 1)) { mouse.pinching = false; dirty = true; }
  const startedInUi = hadLast && isPointOverUi(prevX, prevY, stageLeft, stageTop);
  if (!mouse.pinching && hadLast && dt < 0.45 && !(isUiTarget(e.target) && startedInUi)) {
    pluckMouseMove(prevX, prevY, x, y, dt, now);
    dirty = true;
  }
});

window.addEventListener('mouseup', (e) => {
  const wasPinch = mouse.pinching;
  mouse.pinching = false;
  if (wasPinch && !e.shiftKey && !isUiTarget(e.target)) {
    const dist = Math.hypot((e.clientX - stageLeft) - downX, (e.clientY - stageTop) - downY);
    if (dist < 8 && performance.now() - downAt < 250) {
      selectNearPoint(downX, downY);
      syncUI();
    }
  }
  dirty = true;
});
window.addEventListener('blur', () => { mouse.pinching = false; mouse.lastMove = 0; dirty = true; });
stageEl.addEventListener('mouseleave', () => { mouse.visible = mouse.pinching; mouse.lastMove = 0; dirty = true; });
window.addEventListener('resize', resize);

// Boot
buildStaticTrays();
wireControls();
resize();
enterMusic();
preloadInstrument(guitarState.instrumentId).then(() => syncSampleDots());
syncUI();
requestAnimationFrame(frame);

// Diagnostics & Automated Verification Hooks
window.__gp = {
  perf, soundState, music, guitarState, freeformState, diagnostics,
  pluckLog, symLog, voiceCount, maxVoices, detectStats, camInfo,
  setInstrumentConfig, hasGuitarActive, hasFreeformActive,
  setGuitarVisible, setGuitarTuning, setGuitarChord, selectGuitarString,
  setGuitarStringFret, toggleGuitarStringMute,
  setGuitarInstrument, setFreeformInstrument, setGuitarVoice, setFreeformVoice,
  setFreeformNote, setAutoPitchByLength, setFreeformScaleLock,
  addFreeformString, deleteSelectedString, dropPreset, clearFreeformStrings,
  setSensitivity, setMasterVolume,
  getEffectsState, setInstrumentEffects,
  preloadInstrument, getInstrumentSampleStatus,
  studio, handUiState, setMusicLook,
  getShowLandmarks: () => showLandmarks, setShowLandmarks,
  getShowDiagnostics: () => showDiagnostics, setShowDiagnostics,
  getClearScreen: () => clearScreen, setClearScreen,
  W: () => W, H: () => H,
};
window.__test = { setHands: setTestHands };

startTracking(camEl).then((s) => {
  camTrackingOn = s.startsWith('camera on');
  camDot.classList.toggle('live', camTrackingOn);
  camLabel.textContent = camTrackingOn ? 'Camera Active' : 'Mouse Mode';
  camEl.classList.toggle('live', camTrackingOn && showCamPreview);
  resize();
});
