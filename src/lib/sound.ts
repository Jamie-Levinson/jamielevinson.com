/**
 * Synthesized UI, chart, and game sound effects using the Web Audio API.
 *
 * Zero audio assets: UI hover/tap pops use crisp pitch-dropping triangle ticks; clicking the
 * contribution chart plays the "Test Drive" theme from How to Train Your Dragon note-by-note on a
 * multi-partial acoustic grand piano routed through a synthetic stereo hall reverb.
 */

export type GameSoundEvent =
  | 'jump'
  | 'shoot'
  | 'bugHit'
  | 'bugKill'
  | 'blockBreak'
  | 'hurt'
  | 'waveClear'
  | 'gameOver'
  | 'win';

interface TuneStep {
  /** One or more note names played together, e.g. ['D5'] or ['D5', 'F#5']. */
  notes: readonly string[];
  /** Optional warm bass root on chord downbeats. */
  bass?: string;
}

const SEMITONES: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

function hz(name: string): number {
  const match = /^([A-G][#b]?)(-?\d)$/.exec(name);
  if (!match) return 440;
  const semi = SEMITONES[match[1]] ?? 9;
  const octave = Number(match[2]);
  const midi = (octave + 1) * 12 + semi;
  return 440 * 2 ** ((midi - 69) / 12);
}

const n = (...notes: string[]): TuneStep => ({ notes });
const nb = (bass: string, ...notes: string[]): TuneStep => ({ notes, bass });

// How to Train Your Dragon — Test Drive (John Powell, D major soaring flying theme on grand piano)
const CHART_TUNE: readonly TuneStep[] = [
  // Pass 1: crisp iconic soaring riff
  nb('D3', 'D5'),
  n('A4'),
  n('D5'),
  n('E5'),
  nb('A2', 'C#5'),
  n('A4'),
  n('C#5'),
  n('D5'),
  nb('B2', 'B4'),
  n('A4'),
  n('A4'),
  nb('G2', 'G4'),
  n('G4'),
  n('F#4'),
  nb('A2', 'E4'),
  nb('D3', 'D4'),
  // Pass 2: richer harmonized reprise
  nb('D3', 'D5', 'F#5'),
  n('A4'),
  n('D5'),
  n('E5'),
  nb('A2', 'C#5', 'E5'),
  n('A4'),
  n('C#5'),
  n('D5'),
  nb('B2', 'B4', 'D5'),
  n('A4'),
  n('A4'),
  nb('G2', 'G4', 'B4'),
  n('G4'),
  n('F#4'),
  nb('A2', 'E4', 'A4'),
  nb('D3', 'D4', 'F#4', 'A4'),
];

const TUNE_RESET_MS = 5000;

let ctx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let musicBus: GainNode | null = null;
let reverbNode: ConvolverNode | null = null;

let lastTickAt = 0;
let lastBlockBreakAt = 0;
let tuneIndex = 0;
let lastTuneAt = 0;
let iosPrimed = false;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx || ctx.state === 'closed') {
    ctx = new Ctor();
    noiseBuffer = null;
    musicBus = null;
    reverbNode = null;
  }
  return ctx;
}

/** Create or resume the shared AudioContext inside a user gesture (including iOS Safari's 'interrupted' state). */
export function unlockAudio(): AudioContext | null {
  const audio = getContext();
  if (!audio) return null;
  if (audio.state !== 'running') {
    audio.resume().catch(() => {});
  }
  if (!iosPrimed) {
    iosPrimed = true;
    try {
      const silent = audio.createBuffer(1, 1, audio.sampleRate);
      const src = audio.createBufferSource();
      src.buffer = silent;
      src.connect(audio.destination);
      src.start(0);
    } catch {
      // Ignore if context cannot start yet.
    }
  }
  return audio;
}

/** Return a ready AudioContext. Passive sounds never wake a suspended context. */
function ready(active: boolean): AudioContext | null {
  const audio = active ? unlockAudio() : ctx;
  if (!audio) return null;
  if (!active && audio.state !== 'running') return null;
  return audio;
}

function getNoiseBuffer(audio: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === audio.sampleRate) return noiseBuffer;
  const length = Math.ceil(audio.sampleRate * 0.5);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    channel[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

/** Shared master compressor + synthetic stereo hall reverb so rapid chart clicks never clip and ring naturally. */
function getMusicNodes(audio: AudioContext): { dry: GainNode; reverb: ConvolverNode } {
  if (musicBus && reverbNode) return { dry: musicBus, reverb: reverbNode };

  const compressor = audio.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.15;
  compressor.connect(audio.destination);

  const dry = audio.createGain();
  dry.gain.value = 1;
  dry.connect(compressor);

  // Build a smooth 1.6s stereo hall impulse response.
  const duration = 1.6;
  const length = Math.ceil(audio.sampleRate * duration);
  const impulse = audio.createBuffer(2, length, audio.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const env = (1 - progress) ** 2.6;
      const white = Math.random() * 2 - 1;
      lp = lp * 0.65 + white * 0.35;
      data[i] = lp * env;
    }
  }

  const reverb = audio.createConvolver();
  reverb.buffer = impulse;
  const wetMaster = audio.createGain();
  wetMaster.gain.value = 0.45;
  reverb.connect(wetMaster).connect(compressor);

  musicBus = dry;
  reverbNode = reverb;
  return { dry, reverb };
}

/** Schedule a short pitch-dropping triangle pop (the core tactile tick). */
function scheduleTick(audio: AudioContext, at: number, freq: number, peak: number): void {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq / 3), at + 0.032);

  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(peak, at + 0.0015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.042);

  osc.connect(gain).connect(audio.destination);
  osc.start(at);
  osc.stop(at + 0.045);
}

/** Tactile hover/tap pop, pitched per element. Pass active=true for touch/click triggers. */
export function playTick(freq = 1100, peak = 0.095, active = false): void {
  const audio = ready(active);
  if (!audio) return;
  const nowMs = performance.now();
  if (nowMs - lastTickAt < 22) return;
  lastTickAt = nowMs;
  scheduleTick(audio, audio.currentTime, freq, peak);
}

/** Two-note soft micro-strum, for hovering/tapping headings that highlight a whole section. */
export function playStrum(baseFreq = 840, active = false): void {
  const audio = ready(active);
  if (!audio) return;
  const nowMs = performance.now();
  if (nowMs - lastTickAt < 35) return;
  lastTickAt = nowMs;
  const t = audio.currentTime;
  scheduleTick(audio, t, baseFreq, 0.065);
  scheduleTick(audio, t + 0.036, baseFreq * 1.25, 0.055);
}

/** Crisp, subtle mechanical click for links and buttons. */
export function playClick(): void {
  const audio = ready(true);
  if (!audio) return;
  const t = audio.currentTime;

  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(680, t);
  osc.frequency.exponentialRampToValueAtTime(220, t + 0.024);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.075, t + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);

  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.032);
}

/** Two-stage tactile switch click (bright = light mode, dark = dark mode). */
export function playToggle(bright: boolean): void {
  const audio = ready(true);
  if (!audio) return;
  const t = audio.currentTime;

  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'triangle';
  const from = bright ? 420 : 620;
  const to = bright ? 740 : 340;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + 0.055);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.085, t + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.08);

  scheduleTick(audio, t, bright ? 1280 : 880, 0.045);
}

/** Connect a voice output to both dry bus and hall reverb with custom wet mix. */
function routeVoice(audio: AudioContext, wetAmount: number): GainNode {
  const { dry, reverb } = getMusicNodes(audio);
  const out = audio.createGain();
  out.connect(dry);
  if (wetAmount > 0) {
    const send = audio.createGain();
    send.gain.value = wetAmount;
    out.connect(send).connect(reverb);
  }
  return out;
}

/** Percussive piano hammer noise transient. */
function scheduleHammer(audio: AudioContext, dest: AudioNode, t: number, freq: number, peak: number): void {
  const src = audio.createBufferSource();
  src.buffer = getNoiseBuffer(audio);
  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 1.4;
  const g = audio.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.0015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
  src.connect(filter).connect(g).connect(dest);
  src.start(t, Math.random() * 0.25, 0.022);
}

/** Multi-partial acoustic grand piano voice. */
function playPianoNote(audio: AudioContext, t: number, freq: number, scale: number): void {
  const out = routeVoice(audio, 0.68);
  const decay = 1.45;
  const partials: readonly [mult: number, amp: number, dec: number, detune: number][] = [
    [1, 0.52, decay, -1.2],
    [1, 0.48, decay, 1.2],
    [2, 0.34, decay * 0.52, 0.6],
    [3, 0.18, decay * 0.28, -0.8],
    [4, 0.09, decay * 0.16, 1.1],
    [5, 0.04, decay * 0.1, 0],
  ];

  const baseGain = 0.16 * scale;

  for (const [mult, amp, dec, detune] of partials) {
    const f = freq * mult;
    if (f > audio.sampleRate * 0.44) continue;
    const osc = audio.createOscillator();
    const g = audio.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    osc.detune.setValueAtTime(detune, t);

    const peak = baseGain * amp;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.0025);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.35), t + Math.min(0.18, dec * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dec);

    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dec + 0.03);
  }

  scheduleHammer(audio, out, t, Math.min(4200, freq * 2.2), 0.055 * scale);
}

/** Warm low piano root bloom on chord downbeats. */
function playPianoBass(audio: AudioContext, t: number, freq: number): void {
  const out = routeVoice(audio, 0.45);
  const osc = audio.createOscillator();
  const h2 = audio.createOscillator();
  const g = audio.createGain();
  const g2 = audio.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  h2.type = 'sine';
  h2.frequency.setValueAtTime(freq * 2, t);

  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.065, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);

  g2.gain.setValueAtTime(0.0001, t);
  g2.gain.linearRampToValueAtTime(0.02, t + 0.01);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);

  osc.connect(g).connect(out);
  h2.connect(g2).connect(out);
  osc.start(t);
  h2.start(t);
  osc.stop(t + 1.2);
  h2.stop(t + 0.55);
}

/** Plays the next note of the contribution chart theme. */
export function playRipple(level: number): void {
  const audio = ready(true);
  if (!audio) return;

  const nowMs = performance.now();
  if (nowMs - lastTuneAt > TUNE_RESET_MS) tuneIndex = 0;
  lastTuneAt = nowMs;

  const step = CHART_TUNE[tuneIndex % CHART_TUNE.length];
  tuneIndex = (tuneIndex + 1) % CHART_TUNE.length;

  const t = audio.currentTime;
  const clamped = Math.max(0, Math.min(4, Math.round(level)));
  const scale = (1 / Math.sqrt(step.notes.length)) * (1 + clamped * 0.04);

  step.notes.forEach((name, idx) => {
    playPianoNote(audio, t + idx * 0.01, hz(name), scale);
  });

  if (step.bass) {
    playPianoBass(audio, t, hz(step.bass));
  }
}

/** Cascading wooden tiles sound when rearranging the contribution chart. */
export function playShuffle(mode: 'calendar' | 'weekday' | 'busiest'): void {
  const audio = ready(true);
  if (!audio) return;
  const t = audio.currentTime;

  const notes =
    mode === 'calendar'
      ? [1160, 1020, 880, 760, 660]
      : mode === 'weekday'
        ? [720, 840, 960, 1100, 1240]
        : [780, 940, 1100, 1280, 1480];

  notes.forEach((freq, index) => {
    scheduleTick(audio, t + index * 0.028, freq, 0.055 - index * 0.004);
  });
}

/** Entering Play mode: crisp three-note chime. */
export function playGameStart(): void {
  const audio = ready(true);
  if (!audio) return;
  const t = audio.currentTime;
  const notes = [392, 493.88, 659.25];

  notes.forEach((freq, i) => {
    const at = t + i * 0.055;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(0.075, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.17);
  });
}

/** Leaving Play mode: soft settling two-note drop. */
export function playGameExit(): void {
  const audio = ready(true);
  if (!audio) return;
  const t = audio.currentTime;
  [523.25, 392].forEach((freq, i) => {
    const at = t + i * 0.05;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(0.06, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.13);
  });
}

/** Minimalist synth SFX for the contribution chart platform shooter. */
export function playGameEvent(event: GameSoundEvent): void {
  const audio = ready(true);
  if (!audio) return;
  const t = audio.currentTime;

  switch (event) {
    case 'jump': {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(260, t);
      osc.frequency.exponentialRampToValueAtTime(580, t + 0.085);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.1);
      return;
    }

    case 'shoot': {
      const jitter = 0.94 + Math.random() * 0.12;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(820 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(220 * jitter, t + 0.048);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.048, t + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.06);
      return;
    }

    case 'bugHit': {
      scheduleTick(audio, t, 520, 0.065);
      return;
    }

    case 'bugKill': {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(480, t);
      osc.frequency.exponentialRampToValueAtTime(920, t + 0.075);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.12);
      scheduleTick(audio, t, 1180, 0.04);
      return;
    }

    case 'blockBreak': {
      const nowMs = performance.now();
      if (nowMs - lastBlockBreakAt < 40) return;
      lastBlockBreakAt = nowMs;

      const source = audio.createBufferSource();
      source.buffer = getNoiseBuffer(audio);
      const filter = audio.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, t);
      filter.frequency.exponentialRampToValueAtTime(110, t + 0.065);
      const gain = audio.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
      source.connect(filter).connect(gain).connect(audio.destination);
      source.start(t, Math.random() * 0.2, 0.08);
      return;
    }

    case 'hurt': {
      const osc = audio.createOscillator();
      const filter = audio.createBiquadFilter();
      const gain = audio.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(185, t);
      osc.frequency.exponentialRampToValueAtTime(68, t + 0.14);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, t);
      filter.frequency.exponentialRampToValueAtTime(140, t + 0.14);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(filter).connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.17);
      return;
    }

    case 'waveClear': {
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const at = t + i * 0.065;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(0.07, at + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
        osc.connect(gain).connect(audio.destination);
        osc.start(at);
        osc.stop(at + 0.19);
      });
      return;
    }

    case 'gameOver': {
      [392, 329.63, 246.94].forEach((freq, i) => {
        const at = t + i * 0.095;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(0.075, at + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
        osc.connect(gain).connect(audio.destination);
        osc.start(at);
        osc.stop(at + 0.23);
      });
      return;
    }

    case 'win': {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const at = t + i * 0.07;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(0.075, at + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.26);
        osc.connect(gain).connect(audio.destination);
        osc.start(at);
        osc.stop(at + 0.27);
      });
      return;
    }
  }
}
