// Instrument registry for AirStrings: combines the 5 sampled guitars/bass (FluidR3_GM)
// and the 7 original synthesized voices. Both banks are selectable independently per instrument.

export const INSTRUMENTS = [
  // Sampled instruments (FluidR3_GM, CC BY 3.0)
  { id: 'sampled-electric-clean', name: 'Clean Electric Guitar', category: 'sampled', engine: 'sampled', sampleBankId: 'electric-clean', tint: 'cool', implemented: true },
  { id: 'sampled-steel-acoustic', name: 'Steel-String Acoustic', category: 'sampled', engine: 'sampled', sampleBankId: 'steel-acoustic', tint: 'cool', implemented: true },
  { id: 'sampled-nylon-acoustic', name: 'Nylon Acoustic', category: 'sampled', engine: 'sampled', sampleBankId: 'nylon-acoustic', tint: 'cool', implemented: true },
  { id: 'sampled-electric-distortion', name: 'Distorted Electric Guitar', category: 'sampled', engine: 'sampled', sampleBankId: 'electric-distortion', tint: 'hot', implemented: true },
  { id: 'sampled-bass', name: 'Bass Guitar', category: 'sampled', engine: 'sampled', sampleBankId: 'bass', tint: 'cool', implemented: true },

  // Original synthesized voices (voices.js / metal.js)
  { id: 'synth-clean-guitar', name: 'Clean Guitar (Synth)', category: 'synth', engine: 'synth', voiceIndex: 0, tint: 'cool', implemented: true },
  { id: 'synth-singing-lead', name: 'Singing Lead (Synth)', category: 'synth', engine: 'synth', voiceIndex: 1, tint: 'cool', implemented: true },
  { id: 'synth-analog', name: 'Analog Synth', category: 'synth', engine: 'synth', voiceIndex: 2, tint: 'cool', implemented: true },
  { id: 'synth-doom', name: 'Doom Overdrive (Synth)', category: 'synth', engine: 'synth', voiceIndex: 3, tint: 'hot', implemented: true },
  { id: 'synth-metal', name: 'Metal Distortion (Synth)', category: 'synth', engine: 'synth', voiceIndex: 4, tint: 'hot', implemented: true },
  { id: 'synth-lead', name: 'Lead Amp (Synth)', category: 'synth', engine: 'synth', voiceIndex: 5, tint: 'hot', implemented: true },
  { id: 'synth-dark', name: 'Dark Synth', category: 'synth', engine: 'synth', voiceIndex: 6, tint: 'cool', implemented: true },
];

export const SAMPLED_INSTRUMENTS = INSTRUMENTS.filter((inst) => inst.engine === 'sampled');
export const SYNTH_INSTRUMENTS = INSTRUMENTS.filter((inst) => inst.engine === 'synth');

export const getInstrumentById = (id) => INSTRUMENTS.find((inst) => inst.id === id) || INSTRUMENTS[0];
export const getInstrumentByVoiceIndex = (idx) => INSTRUMENTS.find((inst) => inst.engine === 'synth' && inst.voiceIndex === idx) || INSTRUMENTS[5];
