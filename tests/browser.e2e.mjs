import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP_DIR = 'C:\\Users\\kaira\\Desktop\\jarvis\\AirStrings';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 4897;
const CDP_PORT = 9297;
const userData = mkdtempSync(path.join(tmpdir(), 'airstrings-e2e-'));

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: APP_DIR,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${userData}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required',
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  `http://127.0.0.1:${PORT}/`,
], { stdio: ['ignore', 'pipe', 'pipe'] });

async function waitForJson(url, tries = 45) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') {
        this.errors.push(msg.params.entry.text);
      } else if (msg.method === 'Network.responseReceived') {
        const res = msg.params.response;
        if (res?.url?.includes('.mp3')) {
          this.mp3Debug = this.mp3Debug || [];
          this.mp3Debug.push({ status: res.status, fromDiskCache: res.fromDiskCache, fromServiceWorker: res.fromServiceWorker, remoteIP: res.remoteIPAddress, headers: res.headers, url: res.url });
        }
        if (res?.status >= 400) this.errors.push(`HTTP ${res.status}: ${res.url}`);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ': ' + (r.exceptionDetails.exception?.description || ''));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrames = (cdp, n = 2) => cdp.eval(`new Promise(res => { let k = ${n}; const step = () => (--k <= 0 ? res() : requestAnimationFrame(step)); requestAnimationFrame(step); })`);
let cdp;

try {
  const ping = await waitForJson(`http://127.0.0.1:${PORT}/api/ping`);
  assert.equal(ping.app, 'veyra');

  // Verify production Render server behavior: HEAD requests, cache headers, and legacy /api/diagram disabled by default
  const headPing = await fetch(`http://127.0.0.1:${PORT}/api/ping`, { method: 'HEAD' });
  assert.equal(headPing.status, 200);
  const headRoot = await fetch(`http://127.0.0.1:${PORT}/`, { method: 'HEAD' });
  assert.equal(headRoot.status, 200);
  assert.equal(headRoot.headers.get('cache-control'), 'no-cache');
  const headSample = await fetch(`http://127.0.0.1:${PORT}/public/samples/electric-clean/E2.mp3`, { method: 'HEAD' });
  assert.equal(headSample.status, 200);
  assert.equal(headSample.headers.get('cache-control'), 'public, max-age=604800');
  const headVendor = await fetch(`http://127.0.0.1:${PORT}/vendor/vision_bundle.mjs`, { method: 'HEAD' });
  assert.equal(headVendor.status, 200);
  assert.equal(headVendor.headers.get('cache-control'), 'public, max-age=604800');
  const diagramDisabled = await fetch(`http://127.0.0.1:${PORT}/api/diagram`, { method: 'POST', body: '{}' });
  assert.equal(diagramDisabled.status, 404);

  const targets = await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const page = targets.find((t) => t.type === 'page' && t.url.includes(`127.0.0.1:${PORT}`));
  assert.ok(page, 'Chrome page target opened');

  cdp = new CDP(page.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  let booted = false;
  for (let i = 0; i < 40; i++) {
    if (await cdp.eval('Boolean(window.__gp && window.__test)')) { booted = true; break; }
    await sleep(120);
  }
  assert.ok(booted, `App failed to boot (__gp missing). Errors: ${cdp.errors.join(' | ')}`);

  // Unlock AudioContext via stage click
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 360, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 360, button: 'left', clickCount: 1 });
  await sleep(140);

  // 1. Clean boot directly into AirStrings ('both' config) with 6 standard guitar strings & AudioContext ready
  const boot = await cdp.eval(`({
    title: document.title,
    brand: document.querySelector('.brand-name')?.textContent,
    hasAirStringsText: document.body.innerText.includes('AirStrings') || document.body.innerText.includes('AIRSTRINGS'),
    on: __gp.music.on,
    config: __gp.music.config,
    strings: __gp.music.strings.map(s => ({ kind: s.kind, label: s.label, midi: s.midi, locked: s.locked })),
    soundReady: __gp.soundState().ready,
    hasSelect: document.querySelectorAll('select').length
  })`);
  assert.ok(boot.title.includes('Veyra'));
  assert.equal(boot.brand, 'VEYRA');
  assert.equal(boot.hasAirStringsText, false, 'Rendered UI must not show old AirStrings branding');
  assert.equal(boot.on, true);
  assert.equal(boot.config, 'both');
  assert.equal(boot.soundReady, true);
  assert.equal(boot.hasSelect, 0, 'Hand-first UI must have zero OS <select> elements');
  assert.deepEqual(boot.strings.map((s) => s.label), ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
  assert.ok(boot.strings.every((s) => s.kind === 'guitar' && s.locked));

  // 2. Strum all 6 open guitar strings downward via synthetic hand
  await cdp.eval(`__test.setHands([{ x: 0.26, y: 0.22, open: true, tip: true }, null]);`);
  await sleep(40);
  await cdp.eval(`__test.setHands([{ x: 0.26, y: 0.82, open: true, tip: true }, null]);`);
  await sleep(160);
  const strumOpen = await cdp.eval(`__gp.pluckLog.slice(-6).map(p => p.note)`);
  if (!strumOpen.length) {
    const dbg = await cdp.eval(`({ w: __gp.W(), h: __gp.H(), diag: __gp.diagnostics, hud: document.getElementById('hud').getBoundingClientRect().toJSON(), gdock: document.getElementById('guitar-dock').getBoundingClientRect().toJSON() })`);
    console.error('STRUM DEBUG:', JSON.stringify(dbg));
  }
  assert.deepEqual(strumOpen, ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);

  // 3. Switch to C Major chord & check muted S6 diagnostics + per-string fret controls
  await cdp.eval(`document.querySelector('[data-chord="C"]').click();`);
  await sleep(60);
  const mutedBefore = await cdp.eval(`__gp.diagnostics.rejected.muted`);
  await cdp.eval(`__test.setHands([{ x: 0.28, y: 0.22, open: true, tip: true }, null]);`);
  await sleep(140);
  await cdp.eval(`__test.setHands([{ x: 0.28, y: 0.82, open: true, tip: true }, null]);`);
  await sleep(160);
  const afterC = await cdp.eval(`({
    notes: __gp.pluckLog.slice(-5).map(p => p.note),
    mutedAfter: __gp.diagnostics.rejected.muted
  })`);
  assert.deepEqual(afterC.notes, ['C3', 'E3', 'G3', 'C4', 'E4']);
  assert.ok(afterC.mutedAfter > mutedBefore);

  await cdp.eval(`
    document.querySelector('#string-tabs button[data-str-idx="0"]').click();
    document.getElementById('btn-fret-mute').click();
    document.getElementById('btn-fret-up').click();
    document.getElementById('btn-fret-up').click();
  `);
  await sleep(60);
  const customFret = await cdp.eval(`({
    fret0: __gp.guitarState.frets[0],
    s0Label: __gp.music.strings[0].label
  })`);
  assert.equal(customFret.fret0, 2);
  assert.equal(customFret.s0Label, 'F#2');

  // 4. Two-hand pinch-and-pull creates 2 Freeform strings (shorter = higher, longer = lower)
  await cdp.eval(`__test.setHands([{ x: 0.65, y: 0.45, pinch: true }, { x: 0.75, y: 0.45, pinch: true }]);`);
  await nextFrames(cdp, 3);
  await cdp.eval(`__test.setHands([{ x: 0.65, y: 0.45, open: true }, { x: 0.75, y: 0.45, open: true }]);`);
  await nextFrames(cdp, 3);
  await cdp.eval(`__test.setHands([{ x: 0.54, y: 0.68, pinch: true }, { x: 0.94, y: 0.68, pinch: true }]);`);
  await nextFrames(cdp, 3);
  await cdp.eval(`__test.setHands([{ x: 0.54, y: 0.68, open: true }, { x: 0.94, y: 0.68, open: true }]);`);
  await nextFrames(cdp, 3);
  await cdp.eval(`__test.setHands([null, null]);`);
  await sleep(80);

  const freeCreate = await cdp.eval(`
    __gp.music.strings.filter(s => s.kind === 'freeform').map(s => ({ id: s.id, label: s.label, midi: s.midi }))
  `);
  assert.equal(freeCreate.length, 2);
  assert.ok(freeCreate[0].midi > freeCreate[1].midi, 'Shorter freeform string must be higher pitched');

  // 5. Instrument Configuration System: Guitar Only -> Freeform Only -> Both preserves everything
  await cdp.eval(`document.querySelector('[data-config="guitar"]').click();`);
  await sleep(60);
  const cfgGuitar = await cdp.eval(`({
    cfg: __gp.music.config,
    gCount: __gp.music.strings.filter(s => s.kind === 'guitar').length,
    fCount: __gp.music.strings.filter(s => s.kind === 'freeform').length,
    freeHidden: document.getElementById('hud-freeform').classList.contains('is-hidden')
  })`);
  assert.equal(cfgGuitar.cfg, 'guitar');
  assert.equal(cfgGuitar.gCount, 6);
  assert.equal(cfgGuitar.fCount, 0);
  assert.equal(cfgGuitar.freeHidden, true);

  await cdp.eval(`document.querySelector('[data-config="freeform"]').click();`);
  await sleep(60);
  const cfgFree = await cdp.eval(`({
    cfg: __gp.music.config,
    gCount: __gp.music.strings.filter(s => s.kind === 'guitar').length,
    fMidis: __gp.music.strings.filter(s => s.kind === 'freeform').map(s => s.midi),
    gtrHidden: document.getElementById('hud-guitar').classList.contains('is-hidden')
  })`);
  assert.equal(cfgFree.cfg, 'freeform');
  assert.equal(cfgFree.gCount, 0);
  assert.deepEqual(cfgFree.fMidis, freeCreate.map((s) => s.midi));
  assert.equal(cfgFree.gtrHidden, true);

  await cdp.eval(`document.querySelector('[data-config="both"]').click();`);
  await sleep(60);
  const cfgBoth = await cdp.eval(`({
    cfg: __gp.music.config,
    s0Label: __gp.music.strings.find(s => s.kind === 'guitar')?.label,
    fCount: __gp.music.strings.filter(s => s.kind === 'freeform').length
  })`);
  assert.equal(cfgBoth.cfg, 'both');
  assert.equal(cfgBoth.s0Label, 'F#2');
  assert.equal(cfgBoth.fCount, 2);

  // 6. Sampled Instruments loading (real HTTP MP3 fetch + decode) & FX Rack independence
  await cdp.eval(`
    document.getElementById('btn-guitar-voice').click();
    document.querySelector('#guitar-voice-list [data-inst-id="sampled-steel-acoustic"]').click();
  `);
  await cdp.eval(`Promise.all([
    __gp.preloadInstrument('sampled-steel-acoustic'),
    __gp.preloadInstrument('sampled-nylon-acoustic'),
    __gp.preloadInstrument('sampled-electric-clean'),
    __gp.preloadInstrument('sampled-electric-distortion'),
    __gp.preloadInstrument('sampled-bass'),
  ])`);
  const sampleStatuses = await cdp.eval(`['sampled-steel-acoustic','sampled-nylon-acoustic','sampled-electric-clean','sampled-electric-distortion','sampled-bass'].map(id => ({ id, ...__gp.getInstrumentSampleStatus(id) }))`);
  if (!sampleStatuses.every((s) => s.status === 'ready' && s.loaded >= 13)) {
    const sampleErr = await cdp.eval(`(async () => { try { const r = await fetch('/public/samples/steel-acoustic/E2.mp3'); const b = await r.arrayBuffer(); return { status: r.status, type: r.type, redirected: r.redirected, len: b.byteLength }; } catch (e) { return 'ERR: ' + (e?.stack || e?.message || e); } })()`);
    console.error('SAMPLE DEBUG:', JSON.stringify(sampleErr), 'MP3 NET:', JSON.stringify((cdp.mp3Debug || []).slice(0, 3)));
  }
  assert.ok(sampleStatuses.every((s) => s.status === 'ready' && s.loaded >= 13), `Sample load failure: ${JSON.stringify(sampleStatuses)}`);

  await cdp.eval(`
    document.getElementById('btn-fx').click();
    const gReverb = document.getElementById('fx-reverb');
    gReverb.value = '0.68'; gReverb.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-fx-ch="freeform"]').click();
    const fDist = document.getElementById('fx-distortion');
    fDist.value = '0.54'; fDist.dispatchEvent(new Event('input', { bubbles: true }));
  `);
  await sleep(60);
  const fxStates = await cdp.eval(`({
    g: __gp.getEffectsState('guitar'),
    f: __gp.getEffectsState('freeform')
  })`);
  assert.ok(Math.abs(fxStates.g.reverb - 0.68) < 0.03);
  assert.ok(Math.abs(fxStates.f.distortion - 0.54) < 0.03);

  // Close FX drawer
  await cdp.eval(`document.getElementById('btn-fx-close').click();`);

  // 7. Hand-First UI Interaction via setTestHands: dwell pinch triggers button + horizontal pinch drags slider
  const freeBtnNorm = await cdp.eval(`(() => {
    const s = document.getElementById('stage').getBoundingClientRect();
    const b = document.querySelector('[data-config="freeform"]').getBoundingClientRect();
    return { x: (b.left + b.width / 2 - s.left) / s.width, y: (b.top + b.height / 2 - s.top) / s.height };
  })()`);
  await cdp.eval(`__test.setHands([{ x: ${freeBtnNorm.x}, y: ${freeBtnNorm.y}, open: true, tip: true }, null]);`);
  await nextFrames(cdp, 2);
  const hoverCheck = await cdp.eval(`document.querySelector('[data-config="freeform"]').classList.contains('hand-hover')`);
  assert.equal(hoverCheck, true, 'Hand hovering Freeform config button should apply .hand-hover');

  // Pinch stationary past 105ms dwell threshold -> triggers click!
  await cdp.eval(`__test.setHands([{ x: ${freeBtnNorm.x}, y: ${freeBtnNorm.y}, pinch: true }, null]);`);
  await sleep(45);
  await cdp.eval(`__test.setHands([{ x: ${freeBtnNorm.x}, y: ${freeBtnNorm.y}, pinch: true }, null]);`);
  await sleep(175);
  await nextFrames(cdp, 2);
  const afterHandPinchConfig = await cdp.eval(`__gp.music.config`);
  assert.equal(afterHandPinchConfig, 'freeform', 'Hand stationary pinch dwell should switch config to freeform');

  // Release pinch (open fingers) cleanly, then open FX Drawer and test hand pinch-drag on Delay slider
  await cdp.eval(`__test.setHands([{ x: ${freeBtnNorm.x}, y: ${freeBtnNorm.y}, open: true }, null]);`);
  await sleep(40);
  await cdp.eval(`__test.setHands([null, null]);`);
  await sleep(280);
  await cdp.eval(`__test.setHands([null, null]);`);
  await nextFrames(cdp, 2);
  await cdp.eval(`
    document.querySelector('[data-config="both"]').click();
    document.getElementById('btn-fx').click();
    document.querySelector('[data-fx-ch="guitar"]').click();
  `);
  await nextFrames(cdp, 2);
  const sliderPos = await cdp.eval(`(() => {
    const s = document.getElementById('stage').getBoundingClientRect();
    const r = document.getElementById('fx-delay').getBoundingClientRect();
    return {
      xStart: (r.left + r.width * 0.25 - s.left) / s.width,
      xEnd: (r.left + r.width * 0.85 - s.left) / s.width,
      y: (r.top + r.height / 2 - s.top) / s.height
    };
  })()`);
  await cdp.eval(`__test.setHands([{ x: ${sliderPos.xStart}, y: ${sliderPos.y}, pinch: true }, null]);`);
  await sleep(45);
  await cdp.eval(`__test.setHands([{ x: ${(sliderPos.xStart + sliderPos.xEnd) / 2}, y: ${sliderPos.y}, pinch: true }, null]);`);
  await sleep(45);
  await cdp.eval(`__test.setHands([{ x: ${sliderPos.xEnd}, y: ${sliderPos.y}, pinch: true }, null]);`);
  await sleep(45);
  await cdp.eval(`__test.setHands([{ x: ${sliderPos.xEnd}, y: ${sliderPos.y}, pinch: true }, null]);`);
  await nextFrames(cdp, 2);
  await cdp.eval(`__test.setHands([null, null]);`);
  await sleep(280);
  const delayAfterDrag = await cdp.eval(`__gp.getEffectsState('guitar').delay`);
  if (delayAfterDrag <= 0.7) {
    const dbg = await cdp.eval(`({ sliderPos: ${JSON.stringify(sliderPos)}, hand: { v: __gp.handUiState.slots[0].visible, x: __gp.handUiState.slots[0].x, y: __gp.handUiState.slots[0].y, sl: __gp.handUiState.slots[0].sliderEl?.id, hv: __gp.handUiState.slots[0].hoverEl?.id, tgt: __gp.handUiState.slots[0].targetEl?.id }, fxDelay: document.getElementById('fx-delay').value, rect: document.getElementById('fx-delay').getBoundingClientRect().toJSON() })`);
    console.error('SLIDER DEBUG:', JSON.stringify(dbg));
  }
  assert.ok(delayAfterDrag > 0.7, `Hand slider drag should set delay near 0.85, got ${delayAfterDrag}`);
  await cdp.eval(`document.getElementById('btn-fx-close').click();`);

  // 8. Multitrack Recording Studio: Record Take 1 -> Overdub Take 2 -> Loop/Mute/Volume -> WAV export
  await cdp.eval(`
    document.getElementById('btn-studio').click();
    document.getElementById('btn-rec').click();
  `);
  await sleep(120);
  await cdp.eval(`__test.setHands([{ x: 0.25, y: 0.22, open: true, tip: true }, null]);`);
  await sleep(40);
  await cdp.eval(`__test.setHands([{ x: 0.25, y: 0.80, open: true, tip: true }, null]);`);
  await sleep(260);
  await cdp.eval(`__gp.studio.stopRecord()`);
  await sleep(80);

  // Overdub Take 2 on freeform side
  await cdp.eval(`document.getElementById('btn-rec').click();`);
  await sleep(100);
  await cdp.eval(`__test.setHands([{ x: 0.70, y: 0.35, open: true, tip: true }, null]);`);
  await sleep(40);
  await cdp.eval(`__test.setHands([{ x: 0.70, y: 0.72, open: true, tip: true }, null]);`);
  await sleep(220);
  await cdp.eval(`__gp.studio.stopRecord()`);
  await cdp.eval(`__test.setHands([null, null]);`);
  await sleep(80);

  const studioCheck = await cdp.eval(`(() => {
    const st = __gp.studio.getState();
    __gp.studio.toggleLoop();
    if (st.tracks[0]) __gp.studio.setTrackVolume(st.tracks[0].id, 0.7);
    if (st.tracks[1]) __gp.studio.toggleTrackMute(st.tracks[1].id);
    const wav = __gp.studio.exportMixWav(false);
    return {
      trackCount: st.tracks.length,
      events0: st.tracks[0]?.events.length || 0,
      loop: __gp.studio.getState().loop,
      muted1: __gp.studio.getState().tracks[1]?.muted,
      wavBytes: wav?.byteLength || 0,
    };
  })()`);
  assert.equal(studioCheck.trackCount, 2, 'Studio should hold 2 recorded takes');
  assert.ok(studioCheck.events0 > 0, 'Take 1 should log gesture events');
  assert.equal(studioCheck.loop, true);
  assert.equal(studioCheck.muted1, true);
  assert.ok(studioCheck.wavBytes > 44, `Expected non-empty WAV export, got ${studioCheck.wavBytes} bytes`);

  await cdp.eval(`document.getElementById('btn-studio-close').click();`);

  // 9. Mouse Fallback: clear freeform -> hover pluck guitar -> Shift+Drag create -> manual retune -> delete
  await cdp.eval(`document.getElementById('btn-clear-freeform').click();`);
  await sleep(140);
  const beforeMouseCount = await cdp.eval(`__gp.pluckLog.length`);
  const rect = await cdp.eval(`(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()`);
  const mx = Math.round(rect.left + rect.width * 0.25);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: Math.round(rect.top + rect.height * 0.24) });
  await sleep(25);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: Math.round(rect.top + rect.height * 0.52) });
  await sleep(25);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: Math.round(rect.top + rect.height * 0.79) });
  await sleep(120);
  const afterMouseCount = await cdp.eval(`__gp.pluckLog.length`);
  assert.ok(afterMouseCount > beforeMouseCount, 'Mouse hover fallback should pluck guitar strings');

  const sx0 = Math.round(rect.left + rect.width * 0.62), sy0 = Math.round(rect.top + rect.height * 0.48);
  const sx1 = Math.round(rect.left + rect.width * 0.80), sy1 = Math.round(rect.top + rect.height * 0.48);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx0, y: sy0, button: 'left', buttons: 1, clickCount: 1, modifiers: 8 });
  await nextFrames(cdp, 2);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx1, y: sy1, button: 'left', buttons: 1, modifiers: 8 });
  await nextFrames(cdp, 2);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx1, y: sy1, button: 'left', buttons: 0, clickCount: 1, modifiers: 8 });
  await nextFrames(cdp, 2);
  assert.equal(await cdp.eval(`__gp.music.strings.filter(s => s.kind === 'freeform').length`), 1);

  await cdp.eval(`
    document.getElementById('btn-freeform-note').click();
    document.getElementById('btn-oct-up').click();
    document.querySelector('#note-grid [data-midi="66"]').click();
  `);
  await sleep(40);
  assert.equal(await cdp.eval(`__gp.freeformState.selected?.label`), 'F#4');

  await cdp.eval(`document.getElementById('btn-del-string').click();`);
  await sleep(40);
  assert.equal(await cdp.eval(`__gp.music.strings.filter(s => s.kind === 'freeform').length`), 0);
  assert.equal(await cdp.eval(`__gp.music.strings.filter(s => s.kind === 'guitar').length`), 6);

  // 10. Layout Insets, Independent Landmarks (H) & Diagnostics (D), Clear Screen Mode (U/hand/mouse), & Zero Errors
  const layout = await cdp.eval(`({
    hud: document.getElementById('hud').getBoundingClientRect().toJSON(),
    docks: document.getElementById('bottom-docks').getBoundingClientRect().toJSON(),
    w: __gp.W(), h: __gp.H()
  })`);
  assert.ok(layout.hud.top >= 18 && layout.hud.left >= 40 && layout.hud.right <= layout.w - 40, `HUD should be lower & inset: ${JSON.stringify(layout.hud)}`);
  assert.ok(layout.hud.bottom < layout.h * 0.28, `HUD must stay above guitar strings (${layout.hud.bottom} vs ${layout.h * 0.28})`);
  assert.ok(layout.docks.top > layout.h * 0.76 && layout.docks.left >= 40 && layout.docks.right <= layout.w - 40, `Bottom docks should be inset below strings: ${JSON.stringify(layout.docks)}`);

  // Independent 21-point landmarks (H) vs Diagnostics (D)
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'h', code: 'KeyH' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'h', code: 'KeyH' });
  await sleep(40);
  assert.equal(await cdp.eval(`__gp.getShowLandmarks()`), true, 'H key should enable 21-point landmarks');
  assert.equal(await cdp.eval(`__gp.getShowDiagnostics()`), false, 'H key must not toggle diagnostics');
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', code: 'KeyD' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd', code: 'KeyD' });
  await sleep(140);
  assert.equal(await cdp.eval(`__gp.getShowDiagnostics()`), true, 'D key should independently enable diagnostics overlay');
  assert.equal(await cdp.eval(`document.getElementById('diag-overlay').classList.contains('open')`), true);

  // Render two hands with landmarks active & verify Clear Screen preserves strings & allows playing
  const stringsBeforeClear = await cdp.eval(`__gp.music.strings.length`);
  await cdp.eval(`document.getElementById('btn-clear-screen').click();`);
  await sleep(60);
  const clearCheck = await cdp.eval(`({
    on: __gp.getClearScreen(),
    hasClass: document.getElementById('stage').classList.contains('clear-screen'),
    hudDisplay: getComputedStyle(document.getElementById('hud')).display,
    exitDisplay: getComputedStyle(document.getElementById('btn-exit-clear')).display,
    stringsCount: __gp.music.strings.length
  })`);
  assert.equal(clearCheck.on, true);
  assert.equal(clearCheck.hasClass, true);
  assert.equal(clearCheck.hudDisplay, 'none');
  assert.notEqual(clearCheck.exitDisplay, 'none');
  assert.equal(clearCheck.stringsCount, stringsBeforeClear, 'Clear Screen must preserve all strings');

  // Pluck still works while Clear Screen is active
  const plucksInClearBefore = await cdp.eval(`__gp.pluckLog.length`);
  await cdp.eval(`__test.setHands([{ x: 0.25, y: 0.22, open: true, tip: true }, { x: 0.72, y: 0.50, open: true, tip: true }]);`);
  await sleep(45);
  await cdp.eval(`__test.setHands([{ x: 0.25, y: 0.78, open: true, tip: true }, { x: 0.72, y: 0.50, open: true, tip: true }]);`);
  await sleep(140);
  assert.ok((await cdp.eval(`__gp.pluckLog.length`)) > plucksInClearBefore, 'Strings must still pluck during Clear Screen');

  // Exit Clear Screen via U key and verify previous overlays restore
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'u', code: 'KeyU' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'u', code: 'KeyU' });
  await sleep(60);
  assert.equal(await cdp.eval(`__gp.getClearScreen()`), false);
  assert.equal(await cdp.eval(`document.getElementById('diag-overlay').classList.contains('open')`), true, 'Diagnostics overlay should restore cleanly after exiting Clear Screen');

  // Settings Drawer + Sensitivity + Zero console/page errors
  await cdp.eval(`
    document.getElementById('btn-settings').click();
    document.querySelector('[data-look="arc"]').click();
    document.querySelector('[data-sens="high"]').click();
  `);
  await sleep(100);
  const finalCheck = await cdp.eval(`({
    sens: __gp.diagnostics.sensitivity,
    framesDrawn: __gp.perf.drawn,
    diagVoices: document.getElementById('diag-voices').textContent,
    diagSamples: document.getElementById('diag-samples').textContent,
  })`);
  assert.equal(finalCheck.sens, 'high');
  assert.ok(finalCheck.framesDrawn > 0);
  assert.equal(finalCheck.diagSamples, '5 / 5 cached');
  assert.equal(cdp.errors.length, 0, `Browser errors: ${cdp.errors.join('; ')}`);

  console.log('ALL E2E BROWSER TESTS PASSED', {
    strumOpen,
    freeformPitches: freeCreate.map((s) => s.label),
    sampledLoaded: sampleStatuses.length,
    delayAfterHandDrag: Number(delayAfterDrag.toFixed(2)),
    studioTracks: studioCheck.trackCount,
    wavBytes: studioCheck.wavBytes,
    mousePlucksDelta: afterMouseCount - beforeMouseCount,
    framesDrawn: finalCheck.framesDrawn,
    browserErrors: cdp.errors.length,
  });
} finally {
  if (cdp) cdp.close();
  try { chrome.kill(); } catch {}
  try { server.kill(); } catch {}
  try { rmSync(userData, { recursive: true, force: true }); } catch {}
}
