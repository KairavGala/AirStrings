// Pinch cursors and the 21-point MediaPipe hand landmark skeleton overlay (H).

// Standard MediaPipe 21-landmark hand bone connections as index pairs.
export const EDGES = [
  0, 1, 1, 2, 2, 3, 3, 4,       // Thumb
  0, 5, 5, 6, 6, 7, 7, 8,       // Index
  5, 9, 9, 10, 10, 11, 11, 12,  // Middle
  9, 13, 13, 14, 14, 15, 15, 16,// Ring
  13, 17, 17, 18, 18, 19, 19, 20, // Pinky
  0, 17,                        // Palm heel
];

const KEY_TIPS = new Set([0, 4, 8, 12, 16, 20]);

/** Reticle: a thin ring with four ticks; pinching tightens it and lights the centre. */
function reticle(ctx, x, y, pinching) {
  const r = pinching ? 7 : 10;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.moveTo(x - r - 6, y); ctx.lineTo(x - r - 2, y);
  ctx.moveTo(x + r + 2, y); ctx.lineTo(x + r + 6, y);
  ctx.moveTo(x, y - r - 6); ctx.lineTo(x, y - r - 2);
  ctx.moveTo(x, y + r + 2); ctx.lineTo(x, y + r + 6);
  ctx.globalAlpha = pinching ? 0.95 : 0.6;
  ctx.stroke();
  if (pinching) { ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill(); }
}

export function drawCursors(ctx, pointers, mouse, holo) {
  const color = holo ? 'rgb(170, 228, 255)' : '#fff';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.2;
  for (const p of pointers) {
    if (!p.visible || (p === mouse && !p.pinching)) continue;
    if (holo) { reticle(ctx, p.x, p.y, p.pinching); continue; }
    ctx.beginPath();
    if (p.pinching) {
      ctx.globalAlpha = 0.9;
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.globalAlpha = 0.25;
      ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
    } else {
      ctx.globalAlpha = 0.5;
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
}

/**
 * Renders all 21 MediaPipe landmarks and bone connections for both visible hands
 * independently with crisp contrast and highlighted fingertips/wrist.
 */
export function drawSkeletons(ctx, hands) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let hi = 0; hi < hands.length; hi++) {
    const h = hands[hi];
    if (!h || !h.visible) continue;
    const p = h.pts;
    if (!p || p.length < 42) continue;

    // Slot 0 (Right): warm brass/ivory; Slot 1 (Left): cool cyan/ivory
    const boneCol = hi === 0 ? 'rgba(244, 211, 144, 0.72)' : 'rgba(154, 214, 255, 0.72)';
    const dotCol = hi === 0 ? '#f4d390' : '#9ad6ff';
    const ringCol = h.pinching ? '#ffdfb0' : 'rgba(255, 255, 255, 0.85)';

    // Bone connections
    ctx.strokeStyle = 'rgba(10, 12, 16, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let e = 0; e < EDGES.length; e += 2) {
      const a = EDGES[e] * 2, b = EDGES[e + 1] * 2;
      ctx.moveTo(p[a], p[a + 1]);
      ctx.lineTo(p[b], p[b + 1]);
    }
    ctx.stroke();

    ctx.strokeStyle = boneCol;
    ctx.lineWidth = 2;
    ctx.stroke();

    // All 21 landmark nodes
    for (let idx = 0; idx < 21; idx++) {
      const x = p[idx * 2], y = p[idx * 2 + 1];
      const isKey = KEY_TIPS.has(idx);
      const r = isKey ? 4.6 : 3.2;
      ctx.beginPath();
      ctx.arc(x, y, r + 1.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8, 10, 14, 0.85)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = isKey ? ringCol : dotCol;
      ctx.fill();
    }
  }
  ctx.restore();
}
