// Instrument registry for AirStrings: maps existing synthesized voices cleanly and
// reserves the interface contract for future sampled instruments (M3+).

export const INSTRUMENTS = [
  // Active synthesized voices (backed by voices.js / metal.js via pluck.js)
  { id: 'synth-clean-guitar', name: 'Clean Guitar (Synth)', category: 'synth', engine: 'synth', voiceIndex: 0, singleNote: true, implemented: true },
  { id: 'synth-singing-lead', name: 'Singing Lead (Synth)', category: 'synth', engine: 'synth', voiceIndex: 1, singleNote: true, implemented: true },
  { id: 'synth-analog', name: 'Analog Synth', category: 'synth', engine: 'synth', voiceIndex: 2, singleNote: true, implemented: true },
  { id: 'synth-doom', name: 'Doom Overdrive (Synth)', category: 'synth', engine: 'synth', voiceIndex: 3, singleNote: true, implemented: true },
  { id: 'synth-metal', name: 'Metal Distortion (Synth)', category: 'synth', engine: 'synth', voiceIndex: 4, singleNote: true, implemented: true },
  { id: 'synth-lead', name: 'Lead Amp (Synth)', category: 'synth', engine: 'synth', voiceIndex: 5, singleNote: true, implemented: true },
  { id: 'synth-dark', name: 'Dark Synth', category: 'synth', engine: 'synth', voiceIndex: 6, singleNote: true, implemented: true },

  // Prepared slots for future sampled instruments (scheduled for M3)
  { id: 'sampled-steel-acoustic', name: 'Steel-String Acoustic (Sampled — M3)', category: 'sampled', engine: 'sampled', sampleBankId: 'steel-acoustic', implemented: false },
  { id: 'sampled-nylon-acoustic', name: 'Nylon Acoustic (Sampled — M3)', category: 'sampled', engine: 'sampled', sampleBankId: 'nylon-acoustic', implemented: false },
  { id: 'sampled-electric-clean', name: 'Electric Clean (Sampled — M3)', category: 'sampled', engine: 'sampled', sampleBankId: 'electric-clean', implemented: false },
  { id: 'sampled-electric-distortion', name: 'Electric Distortion (Sampled — M3)', category: 'sampled', engine: 'sampled', sampleBankId: 'electric-distortion', implemented: false },
  { id: 'sampled-bass', name: 'Bass (Sampled — M3)', category: 'sampled', engine: 'sampled', sampleBankId: 'bass', implemented: false },
];

export const getInstrumentById = (id) => INSTRUMENTS.find((inst) => inst.id === id) || INSTRUMENTS[0];
export const getInstrumentByVoiceIndex = (idx) => INSTRUMENTS.find((inst) => inst.implemented && inst.voiceIndex === idx) || INSTRUMENTS[0];
