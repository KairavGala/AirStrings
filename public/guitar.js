// Guitar tuning tables, validated chord voicings, and chromatic note catalog for AirStrings.

import { midiToFreq, midiToLabel } from './voices.js';

/** Standard and alternate 6-string guitar tunings (ordered low string 0 to high string 5). */
export const TUNINGS = {
  standard: {
    id: 'standard',
    name: 'Standard (E A D G B E)',
    strings: [
      { stringIndex: 0, midi: 40, label: 'E2' },
      { stringIndex: 1, midi: 45, label: 'A2' },
      { stringIndex: 2, midi: 50, label: 'D3' },
      { stringIndex: 3, midi: 55, label: 'G3' },
      { stringIndex: 4, midi: 59, label: 'B3' },
      { stringIndex: 5, midi: 64, label: 'E4' },
    ],
  },
  dropD: {
    id: 'dropD',
    name: 'Drop D (D A D G B E)',
    strings: [
      { stringIndex: 0, midi: 38, label: 'D2' },
      { stringIndex: 1, midi: 45, label: 'A2' },
      { stringIndex: 2, midi: 50, label: 'D3' },
      { stringIndex: 3, midi: 55, label: 'G3' },
      { stringIndex: 4, midi: 59, label: 'B3' },
      { stringIndex: 5, midi: 64, label: 'E4' },
    ],
  },
  openG: {
    id: 'openG',
    name: 'Open G (D G D G B D)',
    strings: [
      { stringIndex: 0, midi: 38, label: 'D2' },
      { stringIndex: 1, midi: 43, label: 'G2' },
      { stringIndex: 2, midi: 50, label: 'D3' },
      { stringIndex: 3, midi: 55, label: 'G3' },
      { stringIndex: 4, midi: 59, label: 'B3' },
      { stringIndex: 5, midi: 62, label: 'D4' },
    ],
  },
  dadgad: {
    id: 'dadgad',
    name: 'DADGAD (D A D G A D)',
    strings: [
      { stringIndex: 0, midi: 38, label: 'D2' },
      { stringIndex: 1, midi: 45, label: 'A2' },
      { stringIndex: 2, midi: 50, label: 'D3' },
      { stringIndex: 3, midi: 55, label: 'G3' },
      { stringIndex: 4, midi: 57, label: 'A3' },
      { stringIndex: 5, midi: 62, label: 'D4' },
    ],
  },
};

/**
 * Genuine guitar chord shapes:
 * -1 = muted string, 0 = open string, positive integer = fret offset.
 * `pitchClasses` lists valid MIDI pitch classes (mod 12) for validation against any tuning.
 */
export const CHORD_PRESETS = {
  Open: {
    id: 'Open',
    name: 'Open',
    pitchClasses: null,
    frets: {
      standard: [0, 0, 0, 0, 0, 0],
      dropD: [0, 0, 0, 0, 0, 0],
      openG: [0, 0, 0, 0, 0, 0],
      dadgad: [0, 0, 0, 0, 0, 0],
    },
  },
  C: {
    id: 'C',
    name: 'C Major',
    pitchClasses: [0, 4, 7], // C, E, G
    frets: {
      standard: [-1, 3, 2, 0, 1, 0],
      dropD: [-1, 3, 2, 0, 1, 0],
      openG: [-1, 5, 2, 0, 1, 2],
      dadgad: [-1, 3, 2, 0, 3, 2],
    },
  },
  G: {
    id: 'G',
    name: 'G Major',
    pitchClasses: [7, 11, 2], // G, B, D
    frets: {
      standard: [3, 2, 0, 0, 0, 3],
      dropD: [5, 2, 0, 0, 0, 3],
      openG: [5, 0, 0, 0, 0, 5],
      dadgad: [5, 2, 0, 0, 2, 5],
    },
  },
  D: {
    id: 'D',
    name: 'D Major',
    pitchClasses: [2, 6, 9], // D, F#, A
    frets: {
      standard: [-1, -1, 0, 2, 3, 2],
      dropD: [0, 0, 0, 2, 3, 2],
      openG: [0, -1, 0, 2, 3, 0],
      dadgad: [0, 0, 0, 2, 0, 0],
    },
  },
  Am: {
    id: 'Am',
    name: 'A Minor',
    pitchClasses: [9, 0, 4], // A, C, E
    frets: {
      standard: [-1, 0, 2, 2, 1, 0],
      dropD: [-1, 0, 2, 2, 1, 0],
      openG: [-1, 2, 2, 2, 1, 2],
      dadgad: [-1, 0, 2, 2, 0, 2],
    },
  },
  Em: {
    id: 'Em',
    name: 'E Minor',
    pitchClasses: [4, 7, 11], // E, G, B
    frets: {
      standard: [0, 2, 2, 0, 0, 0],
      dropD: [2, 2, 2, 0, 0, 0],
      openG: [2, 0, 2, 0, 0, 2],
      dadgad: [2, 2, 2, 0, 2, 2],
    },
  },
  F: {
    id: 'F',
    name: 'F Major',
    pitchClasses: [5, 9, 0], // F, A, C
    frets: {
      standard: [1, 3, 3, 2, 1, 1],
      dropD: [3, 3, 3, 2, 1, 1],
      openG: [3, -1, 3, 2, 1, 3],
      dadgad: [3, 3, 3, 2, 3, 3],
    },
  },
};

export const CHORD_ORDER = ['Open', 'C', 'G', 'D', 'Am', 'Em', 'F'];
export const TUNING_ORDER = ['standard', 'dropD', 'openG', 'dadgad'];

/** Resolves a fret array for a given tuning and chord id. */
export function resolveChordFrets(tuningId, chordId) {
  const chord = CHORD_PRESETS[chordId] || CHORD_PRESETS.Open;
  return chord.frets[tuningId] || chord.frets.standard;
}

/**
 * Validates that a chord's non-muted strings produce valid chord tones against the tuning table.
 * Returns { valid, notes, errors }.
 */
export function validateChord(tuningId, chordId, frets = resolveChordFrets(tuningId, chordId)) {
  const tuning = TUNINGS[tuningId];
  const chord = CHORD_PRESETS[chordId];
  const errors = [];
  if (!tuning) return { valid: false, notes: [], errors: [`Unknown tuning: ${tuningId}`] };
  if (!chord) return { valid: false, notes: [], errors: [`Unknown chord: ${chordId}`] };
  if (!Array.isArray(frets) || frets.length !== 6) {
    return { valid: false, notes: [], errors: ['Chord must define 6 string fret entries'] };
  }
  const notes = tuning.strings.map((st, idx) => {
    const fret = frets[idx];
    if (!Number.isInteger(fret) || fret < -1 || fret > 24) {
      errors.push(`String ${idx}: invalid fret ${fret}`);
      return null;
    }
    if (fret === -1) return { stringIndex: idx, fret: -1, muted: true, midi: st.midi, freq: midiToFreq(st.midi), label: st.label };
    const midi = st.midi + fret;
    const pc = ((midi % 12) + 12) % 12;
    if (chord.pitchClasses && !chord.pitchClasses.includes(pc)) {
      errors.push(`String ${idx} (${st.label} + fret ${fret} -> ${midiToLabel(midi)}) is outside ${chordId}`);
    }
    return { stringIndex: idx, fret, muted: false, midi, freq: midiToFreq(midi), label: midiToLabel(midi) };
  });
  return { valid: errors.length === 0, notes, errors };
}

export const GUITAR_ZONE_BOTH = { ax: 0.08, bx: 0.45, yTop: 0.28, yBottom: 0.76 };
export const GUITAR_ZONE_SOLO = { ax: 0.14, bx: 0.86, yTop: 0.27, yBottom: 0.77 };
export const GUITAR_ZONE = GUITAR_ZONE_BOTH;

/** Builds the 6 fixed guitar string descriptors for music.strings. */
export function buildGuitarStrings(tuningId = 'standard', chordId = 'Open', fretsOverride = null, solo = false) {
  const tuning = TUNINGS[tuningId] || TUNINGS.standard;
  const frets = Array.isArray(fretsOverride) && fretsOverride.length === 6
    ? fretsOverride
    : resolveChordFrets(tuning.id, chordId);
  const { ax, bx, yTop, yBottom } = solo ? GUITAR_ZONE_SOLO : GUITAR_ZONE_BOTH;
  const step = (yBottom - yTop) / 5;
  return tuning.strings.map((st, i) => {
    const fret = frets[i];
    const muted = fret < 0;
    const midi = muted ? st.midi : st.midi + fret;
    const freq = midiToFreq(midi);
    const label = midiToLabel(midi);
    const y = yTop + i * step;
    return {
      ax, ay: y, bx, by: y,
      midi, freq, label,
      openMidi: st.midi,
      openLabel: st.label,
      kind: 'guitar',
      stringIndex: i,
      fret,
      muted,
      locked: true,
      editable: false,
      preset: true,
      creating: false,
      held: false,
      vx: 0, vy: 0,
      amp: 0, at: -1e9, pluckFlashAt: -1e9,
      last: [-1e9, -1e9],
      pv: 0.5, c2: 0, c3: 0,
    };
  });
}

/** Full chromatic catalog from C2 (MIDI 36) to C6 (MIDI 84) for Freeform note selection. */
export const CHROMATIC_NOTES = Array.from({ length: 84 - 36 + 1 }, (_, i) => {
  const midi = 36 + i;
  return { midi, freq: midiToFreq(midi), label: midiToLabel(midi) };
});
