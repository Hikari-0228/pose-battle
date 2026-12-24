// 音效全部用 Web Audio 即時合成，不需要任何音檔。
let ctx, master, noise, beat;
export let muted = false;

export function unlock() {
  if (!ctx) {
    ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(limiter).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  ctx.resume();
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.5;
}

function envelope(dur, volume, at) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(volume, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  g.connect(master);
  return g;
}

function tone(from, to, dur, { type = "sine", volume = 0.4, delay = 0 } = {}) {
  if (!ctx) return;
  const at = ctx.currentTime + delay, o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  o.connect(envelope(dur, volume, at));
  o.start(at);
  o.stop(at + dur);
}

function hiss(from, to, dur, { volume = 0.4, type = "bandpass", q = 1, delay = 0 } = {}) {
  if (!ctx) return;
  const at = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noise;
  s.loop = true;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + dur);
  s.connect(f).connect(envelope(dur, volume, at));
  s.start(at);
  s.stop(at + dur);
}

const drum = (volume = 0.7, delay = 0) => { tone(150, 42, 0.32, { volume, delay }); hiss(900, 200, 0.07, { volume: volume * 0.4, delay }); };

const casts = {
  thunder: () => { hiss(6000, 700, 0.35, { volume: 0.6 }); tone(1800, 90, 0.2, { type: "sawtooth", volume: 0.2 }); },
  fire: () => { hiss(300, 1800, 0.7, { volume: 0.7 }); tone(90, 220, 0.6, { type: "sawtooth", volume: 0.16 }); },
  ice: () => [1319, 1760, 2637].forEach((f, i) => tone(f, f * 1.02, 0.5, { type: "triangle", volume: 0.2, delay: i * 0.06 })),
  shadow: () => { tone(210, 55, 0.9, { type: "sawtooth", volume: 0.3 }); hiss(700, 120, 0.8, { volume: 0.4 }); },
  heal: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.7, { volume: 0.2, delay: i * 0.08 })),
  ultimate: () => { for (let i = 0; i < 4; i++) drum(0.9, 0.12 + i * 0.13); tone(60, 900, 1.3, { type: "sawtooth", volume: 0.2 }); hiss(200, 5000, 1.3, { volume: 0.4 }); },
};

export const play = {
  cast: (id) => ctx && casts[id]?.(),
  hit: (damage) => { drum(0.6 + damage / 60); hiss(2500, 150, 0.3, { volume: 0.6 }); },
  bigHit: () => { tone(120, 24, 1.8, { volume: 0.9 }); hiss(4000, 60, 1.6, { volume: 0.9, type: "lowpass" }); },
  block: () => { tone(520, 300, 0.2, { type: "square", volume: 0.12 }); hiss(3000, 1200, 0.12, { volume: 0.3 }); },
  parry: () => [1568, 2093, 3136].forEach((f) => tone(f, f, 0.9, { type: "triangle", volume: 0.2 })),
  shield: () => tone(330, 660, 0.3, { type: "triangle", volume: 0.22 }),
  break: () => hiss(5000, 500, 0.6, { volume: 0.6, q: 4 }),
  clash: () => { hiss(4500, 400, 0.4, { volume: 0.7 }); tone(900, 200, 0.3, { type: "square", volume: 0.1 }); },
  gong: () => [98, 147, 233, 311].forEach((f) => tone(f, f * 0.98, 2.2, { volume: 0.2 })),
  click: () => tone(700, 900, 0.07, { type: "triangle", volume: 0.2 }),
};

export function music(on) {
  clearInterval(beat);
  if (!on) return;
  let step = 0;
  beat = setInterval(() => {
    const v = [0.34, 0, 0.12, 0.2, 0.3, 0, 0.2, 0.12][step++ % 8];
    if (v && ctx) drum(v);
  }, 230);
}
