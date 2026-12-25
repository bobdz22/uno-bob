// Every sound is synthesised, so there are no audio files to load.
let ctx;
let volume = Number(localStorage.getItem('wonky:volume') ?? 60);

export const getVolume = () => volume;
export function setVolume(v) {
  volume = v;
  localStorage.setItem('wonky:volume', v);
}

// Browsers only allow audio after the first tap or key press.
for (const type of ['pointerdown', 'keydown']) {
  addEventListener(type, () => {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
  });
}

function tone(freq, at, length, { type = 'triangle', gain = 0.25, slide = 1 } = {}) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime((gain * volume) / 100, t + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

function swish(at, length, freq, gain) {
  const t = ctx.currentTime + at;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const amp = ctx.createGain();
  amp.gain.value = (gain * volume) / 100;
  src.connect(filter).connect(amp).connect(ctx.destination);
  src.start(t);
}

const SOUNDS = {
  play: () => { swish(0, 0.09, 1600, 1.4); tone(170, 0.02, 0.09, { gain: 0.3, slide: 0.6 }); },
  draw: () => swish(0, 0.13, 3000, 0.9),
  // Each drawn card sounds a little higher than the one before, so a long draw gets more and more tense.
  card: (nth) => { swish(0, 0.2, 2200, 1); tone(220 * 2 ** (Math.min(nth, 24) / 12), 0.42, 0.16, { gain: 0.16 }); },
  slam: () => { swish(0, 0.18, 500, 2); tone(110, 0, 0.35, { gain: 0.4, slide: 0.45 }); },
  turn: () => { tone(660, 0, 0.12); tone(880, 0.1, 0.18); },
  uno: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.08, 0.2, { type: 'square', gain: 0.12 })),
  bad: () => { tone(300, 0, 0.18, { type: 'sawtooth', gain: 0.13, slide: 0.6 }); tone(200, 0.16, 0.28, { type: 'sawtooth', gain: 0.13, slide: 0.5 }); },
  reverse: () => tone(300, 0, 0.25, { slide: 2.2 }),
  flip: () => { swish(0, 0.35, 900, 1.6); tone(180, 0, 0.5, { slide: 3, gain: 0.2 }); tone(90, 0.3, 0.5, { type: 'sawtooth', gain: 0.1, slide: 0.7 }); },
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.28, { gain: 0.28 })),
  lose: () => [392, 349, 294].forEach((f, i) => tone(f, i * 0.18, 0.3)),
  pop: () => tone(520, 0, 0.08, { slide: 1.6, gain: 0.18 }),
};

export function sound(name, detail) {
  if (ctx?.state === 'running' && volume > 0) SOUNDS[name](detail);
}
