/**
 * AirStrings hand-first UI controller.
 *
 * Maps webcam hand pointers (hover + stationary pinch-dwell click + horizontal
 * pinch-drag on sliders) onto DOM controls marked with `[data-hand]` or
 * `[data-hand-slider]`. Keeps accidental fast strums from clicking UI and
 * exposes `isPointOverUi` so `music.js` won't pluck behind panels or trays.
 */

const DWELL_MS = 105;
const MAX_DRIFT_PX = 36;
const CLICK_COOLDOWN_MS = 230;
const FAST_SWIPE_PX_S = 1150;

const slots = [
  makeSlot(),
  makeSlot(),
];

function makeSlot() {
  return {
    visible: false,
    x: 0,
    y: 0,
    hoverEl: null,
    targetEl: null,
    sliderEl: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    confirmed: false,
    cancelled: false,
    wasPinching: false,
    cooldownUntil: 0,
    progress: 0,
    sliderLabel: '',
    sliderValue: '',
  };
}

export const handUiState = {
  hovering: false,
  active: false,
  slots,
};

const HOVER_SEL = '[data-hand], [data-hand-slider]';

function isVisibleEl(el) {
  if (!el || !el.isConnected) return false;
  if (el.hidden || el.disabled) return false;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
}

function findHandTarget(clientX, clientY) {
  if (typeof document === 'undefined') return null;
  const hit = document.elementFromPoint(clientX, clientY);
  if (hit) {
    const direct = hit.closest?.(HOVER_SEL);
    if (direct && isVisibleEl(direct)) return direct;
  }
  const candidates = document.querySelectorAll(HOVER_SEL);
  for (let i = candidates.length - 1; i >= 0; i--) {
    const el = candidates[i];
    if (!isVisibleEl(el)) continue;
    const r = el.getBoundingClientRect();
    const padX = 6;
    const padY = el.hasAttribute('data-hand-slider') ? 9 : 6;
    if (clientX >= r.left - padX && clientX <= r.right + padX && clientY >= r.top - padY && clientY <= r.bottom + padY) {
      return el;
    }
  }
  return null;
}

/**
 * Returns true if stage-relative coordinates (px, py) sit over any visible UI
 * surface (HUD, docks, open drawers, open hand trays, exit-clear pill, or active slider drag).
 */
export function isPointOverUi(px, py, stageLeft = 0, stageTop = 0) {
  if (typeof document === 'undefined') return false;
  for (const s of slots) {
    if (s.sliderEl) return true;
  }
  const clientX = stageLeft + px;
  const clientY = stageTop + py;
  const panels = document.querySelectorAll('#hud, #bottom-docks, .drawer.open, .hand-tray.open, #btn-exit-clear, #diag-overlay');
  for (const p of panels) {
    if (!isVisibleEl(p)) continue;
    const r = p.getBoundingClientRect();
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      return true;
    }
  }
  return !!findHandTarget(clientX, clientY);
}

function setSliderFromClientX(slider, clientX) {
  const r = slider.getBoundingClientRect();
  const min = parseFloat(slider.min ?? '0');
  const max = parseFloat(slider.max ?? '1');
  const step = parseFloat(slider.step ?? '0.01') || 0.01;
  const t = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
  let val = min + t * (max - min);
  val = Math.round(val / step) * step;
  val = Math.max(min, Math.min(max, Number(val.toFixed(4))));
  if (String(slider.value) !== String(val)) {
    slider.value = String(val);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return val;
}

function flashActivate(el) {
  el.classList.add('hand-activated');
  setTimeout(() => el.classList.remove('hand-activated'), 240);
}

function syncClasses(prevHoverSet) {
  const nextHover = new Set();
  const nextDrag = new Set();
  for (const s of slots) {
    if (s.visible && s.hoverEl) nextHover.add(s.hoverEl);
    if (s.visible && s.sliderEl) nextDrag.add(s.sliderEl);
  }
  for (const el of prevHoverSet) {
    if (!nextHover.has(el)) el.classList.remove('hand-hover');
  }
  for (const el of nextHover) el.classList.add('hand-hover');
  if (typeof document !== 'undefined') {
    for (const el of document.querySelectorAll('[data-hand-slider].hand-dragging')) {
      if (!nextDrag.has(el)) el.classList.remove('hand-dragging');
    }
    for (const el of nextDrag) el.classList.add('hand-dragging');
  }
  return nextHover;
}

let hoveredCache = new Set();

export function updateHandUI(hands, now, stageLeft = 0, stageTop = 0, isMouseDown = false) {
  let anyHover = false;
  let anyActive = false;

  for (let i = 0; i < 2; i++) {
    const hd = hands[i];
    const s = slots[i];
    if (!hd || !hd.visible || isMouseDown) {
      s.visible = false;
      s.hoverEl = null;
      s.targetEl = null;
      s.sliderEl = null;
      s.wasPinching = false;
      s.confirmed = false;
      s.cancelled = false;
      s.progress = 0;
      continue;
    }

    // Open pointing hand aims with index fingertip; pinching converges on pinch midpoint (hd.x, hd.y).
    const useTip = !hd.pinching && hd.pts && (hd.pts[16] || hd.pts[17]);
    const px = useTip ? hd.pts[16] : (hd.x || (hd.pts ? hd.pts[16] : 0));
    const py = useTip ? hd.pts[17] : (hd.y || (hd.pts ? hd.pts[17] : 0));
    const clientX = stageLeft + px;
    const clientY = stageTop + py;
    s.visible = true;
    s.x = px;
    s.y = py;

    if (!hd.pinching) {
      s.wasPinching = false;
      s.confirmed = false;
      s.cancelled = false;
      s.progress = 0;
      s.targetEl = null;
      s.sliderEl = null;
      s.sliderLabel = '';
      s.sliderValue = '';
      s.hoverEl = findHandTarget(clientX, clientY);
      if (s.hoverEl) anyHover = true;
      continue;
    }

    // Pinching state
    anyActive = !!s.sliderEl || !!s.targetEl;

    // Continuing an active horizontal slider pinch-drag
    if (s.sliderEl && isVisibleEl(s.sliderEl)) {
      const val = setSliderFromClientX(s.sliderEl, clientX);
      s.hoverEl = s.sliderEl;
      s.sliderLabel = s.sliderEl.getAttribute('data-hand-label') || s.sliderEl.getAttribute('aria-label') || 'Level';
      s.sliderValue = formatSliderDisplay(s.sliderEl, val);
      s.progress = 1;
      anyHover = true;
      anyActive = true;
      continue;
    }

    const hit = findHandTarget(clientX, clientY);
    s.hoverEl = hit;
    if (hit) anyHover = true;

    // Newly entered pinch
    if (!s.wasPinching) {
      s.wasPinching = true;
      s.confirmed = false;
      s.cancelled = false;
      s.progress = 0;
      s.startX = clientX;
      s.startY = clientY;
      s.startTime = now;
      if (hit && hit.hasAttribute('data-hand-slider')) {
        s.sliderEl = hit;
        const val = setSliderFromClientX(hit, clientX);
        s.sliderLabel = hit.getAttribute('data-hand-label') || hit.getAttribute('aria-label') || 'Level';
        s.sliderValue = formatSliderDisplay(hit, val);
        s.progress = 1;
        anyActive = true;
        continue;
      }
      if (hit && now >= s.cooldownUntil) {
        const speed = Math.hypot(hd.vx || 0, hd.vy || 0);
        if (speed > FAST_SWIPE_PX_S) {
          s.cancelled = true;
          s.targetEl = null;
        } else {
          s.targetEl = hit;
        }
      } else {
        s.targetEl = null;
      }
      continue;
    }

    // If pinch midpoint was still converging from an open-hand hover, latch target within 75ms
    if (!s.targetEl && !s.sliderEl && !s.confirmed && !s.cancelled && hit && (now - s.startTime) < 75 && now >= s.cooldownUntil) {
      s.startX = clientX;
      s.startY = clientY;
      if (hit.hasAttribute('data-hand-slider')) {
        s.sliderEl = hit;
        const val = setSliderFromClientX(hit, clientX);
        s.sliderLabel = hit.getAttribute('data-hand-label') || hit.getAttribute('aria-label') || 'Level';
        s.sliderValue = formatSliderDisplay(hit, val);
        s.progress = 1;
        anyActive = true;
        continue;
      }
      s.targetEl = hit;
    }

    // Holding pinch over a clickable button/pill: check dwell + low drift
    if (s.targetEl && !s.confirmed && !s.cancelled) {
      const drift = Math.hypot(clientX - s.startX, clientY - s.startY);
      if (drift > MAX_DRIFT_PX || !isVisibleEl(s.targetEl)) {
        s.cancelled = true;
        s.targetEl = null;
        s.progress = 0;
      } else {
        const elapsed = Math.max(0, now - s.startTime);
        s.progress = Math.min(1, elapsed / DWELL_MS);
        anyActive = true;
        if (elapsed >= DWELL_MS) {
          s.confirmed = true;
          s.cooldownUntil = now + CLICK_COOLDOWN_MS;
          const btn = s.targetEl;
          flashActivate(btn);
          btn.click();
        }
      }
    }
  }

  hoveredCache = syncClasses(hoveredCache);
  handUiState.hovering = anyHover;
  handUiState.active = anyActive;
}

function formatSliderDisplay(slider, val) {
  const unit = slider.getAttribute('data-hand-unit') || '';
  if (unit === '%') return `${Math.round(val * 100)}%`;
  if (unit === 'dB') return `${val > 0 ? '+' : ''}${Math.round(val)} dB`;
  return `${Math.round(val * 100) / 100}${unit}`;
}

/**
 * Draw lightweight UI cursor rings, dwell-confirmation arcs, and slider readouts
 * on top of the canvas layer whenever a hand is hovering or dragging UI.
 */
export function drawHandUiCursors(ctx, hands) {
  for (let i = 0; i < 2; i++) {
    const s = slots[i];
    const hd = hands[i];
    if (!s.visible || !hd || !hd.visible) continue;
    if (!s.hoverEl && !s.sliderEl && !s.targetEl) continue;

    ctx.save();
    const r = s.sliderEl ? 15 : (s.targetEl ? 16 : 13);
    // Outer soft halo
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = s.sliderEl || s.targetEl ? 'rgba(232, 188, 108, 0.92)' : 'rgba(212, 168, 87, 0.7)';
    ctx.lineWidth = s.sliderEl || s.targetEl ? 2.4 : 1.6;
    ctx.stroke();

    // Dwell confirmation arc for buttons
    if (s.targetEl && !s.confirmed && s.progress > 0) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.progress);
      ctx.strokeStyle = '#f4d390';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Center dot
    ctx.beginPath();
    ctx.arc(s.x, s.y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#f4d390';
    ctx.fill();

    // Slider value pill tooltip
    if (s.sliderEl && s.sliderValue) {
      const txt = `${s.sliderLabel}: ${s.sliderValue}`;
      ctx.font = '600 11px "Inter", system-ui, sans-serif';
      const tw = ctx.measureText(txt).width + 16;
      const bx = Math.max(8, s.x - tw / 2);
      const by = Math.max(8, s.y - 38);
      ctx.fillStyle = 'rgba(12, 14, 18, 0.92)';
      ctx.strokeStyle = 'rgba(212, 168, 87, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, tw, 22, 6);
      else ctx.rect(bx, by, tw, 22);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f5ecd9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx + tw / 2, by + 11.5);
    }
    ctx.restore();
  }
}
