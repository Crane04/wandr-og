// All sound is synthesized live. No audio files.
let ctx = null, master = null, noiseBuf = null, musicGain = null, sfxGain = null;
let engA, engB, engF, engG, skidG, skidF, windG, windF;
let musicOn = true, timer = null, step = 0, nextT = 0;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
    sfxGain = ctx.createGain(); sfxGain.gain.value = 1; sfxGain.connect(master);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.16; musicGain.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    initEngine();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function loopNoise(type, freq, q) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = 0;
  s.connect(f); f.connect(g); g.connect(sfxGain); s.start();
  return { g, f };
}

function initEngine() {
  engA = ctx.createOscillator(); engA.type = 'sawtooth';
  engB = ctx.createOscillator(); engB.type = 'square';
  engF = ctx.createBiquadFilter(); engF.type = 'lowpass'; engF.frequency.value = 500; engF.Q.value = 3;
  engG = ctx.createGain(); engG.gain.value = 0;
  engA.connect(engF); engB.connect(engF); engF.connect(engG); engG.connect(sfxGain);
  engA.start(); engB.start();
  const sk = loopNoise('bandpass', 1800, 2); skidG = sk.g; skidF = sk.f;
  const w = loopNoise('highpass', 900, 0.5); windG = w.g; windF = w.f;
}

// speed in m/s, throttle 0..1
export function engine(speed, throttle, boosting, on) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const rpm = 55 + Math.min(1, speed / 40) * 170 + throttle * 25 + (boosting ? 30 : 0);
  engA.frequency.setTargetAtTime(rpm, t, 0.05);
  engB.frequency.setTargetAtTime(rpm * 0.5, t, 0.05);
  engF.frequency.setTargetAtTime(350 + throttle * 700 + speed * 15, t, 0.08);
  engG.gain.setTargetAtTime(on ? 0.07 + throttle * 0.05 + (boosting ? 0.04 : 0) : 0, t, 0.1);
  windG.gain.setTargetAtTime(on ? Math.min(0.12, (speed / 55) * (speed / 55) * 0.14) : 0, t, 0.1);
}
export function skid(level) {
  if (!ctx) return;
  skidG.gain.setTargetAtTime(level * 0.16, ctx.currentTime, 0.04);
  skidF.frequency.setTargetAtTime(1500 + level * 900, ctx.currentTime, 0.1);
}
export function silence() { if (ctx) { engG.gain.value = 0; windG.gain.value = 0; skidG.gain.value = 0; } }

function noise(dur, type, f0, f1, vol, q = 1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxGain);
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(type, f0, f1, dur, vol, delay = 0, dest) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest || sfxGain); o.start(t); o.stop(t + dur + 0.05);
}

export const honk = () => { tone('square', 392, 388, 0.28, 0.16); tone('square', 494, 490, 0.28, 0.14); tone('sawtooth', 196, 194, 0.28, 0.08); };
export const trafficHonk = (far = 0.5) => { tone('square', 330, 326, 0.22, 0.08 * far); tone('square', 415, 411, 0.22, 0.06 * far); };
export const crash = (s = 0.5) => { noise(0.28, 'lowpass', 2200, 140, 0.35 + s * 0.4); tone('sine', 140, 40, 0.3, 0.5 + s * 0.3); if (s > 0.5) noise(0.4, 'highpass', 4000, 1500, 0.2); };
export const pickup = () => { tone('triangle', 660, 880, 0.12, 0.2); tone('triangle', 880, 1320, 0.16, 0.2, 0.1); };
export const cash = () => { [1318, 1760, 2093, 2637].forEach((f, i) => tone('square', f, f, 0.12, 0.09, i * 0.07)); noise(0.2, 'highpass', 6000, 3000, 0.12); };
export const tip = (n = 1) => { const b = 880 * Math.pow(1.0595, Math.min(12, n * 2)); tone('triangle', b, b * 1.5, 0.1, 0.16); };
export const land = (s = 0.5) => { noise(0.18, 'lowpass', 900, 120, 0.3 + s * 0.3); tone('sine', 110, 45, 0.2, 0.4 * s); };
export const boost = () => { noise(0.5, 'bandpass', 400, 2400, 0.25, 1.2); tone('sawtooth', 120, 420, 0.4, 0.1); };
export const splash = () => { noise(0.7, 'bandpass', 1800, 400, 0.4, 0.8); tone('sine', 220, 70, 0.4, 0.3); };
export const beep = (hi = false) => tone('square', hi ? 1320 : 880, hi ? 1320 : 880, hi ? 0.35 : 0.14, 0.15);
export const fanfare = () => { [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, 0.22, 0.12, i * 0.12)); };
export const clock = (big = false) => { [988, 1319, 1976].forEach((f, i) => tone('sine', f, f * 1.01, 0.14, 0.16, i * 0.06)); if (big) tone('triangle', 2637, 2637, 0.3, 0.1, 0.2); noise(0.15, 'highpass', 7000, 4000, 0.08); };
export const bail = () => { tone('sawtooth', 300, 120, 0.4, 0.2); };

// ---- little funk loop (bass + stab + hats), 112 bpm ----
const BASS = [55, 0, 55, 0, 82.4, 0, 73.4, 0, 65.4, 0, 65.4, 0, 98, 0, 82.4, 0];
const CHORD = [[220, 277, 330], null, null, [220, 277, 330], null, null, [247, 311, 370], null];
export function music(on) {
  musicOn = on;
  if (!ctx) return;
  if (!on) { clearInterval(timer); timer = null; return; }
  if (timer) return;
  step = 0; nextT = ctx.currentTime + 0.1;
  timer = setInterval(() => {
    const spb = 60 / 112 / 4;
    while (nextT < ctx.currentTime + 0.25) {
      const i = step % 16;
      const t = nextT - ctx.currentTime;
      if (BASS[i]) tone('sawtooth', BASS[i], BASS[i], spb * 1.6, 0.5, t, musicGain);
      if (i % 2 === 0) { const c = CHORD[(i / 2) % 8]; if (c) c.forEach((f) => tone('square', f * 2, f * 2, spb * 1.2, 0.12, t, musicGain)); }
      if (i % 4 === 0) tone('sine', 90, 40, 0.12, 0.7, t, musicGain);
      if (i % 2 === 1) { const s = ctx.createBufferSource(); s.buffer = noiseBuf; const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = ctx.createGain(); g.gain.value = 0.12; s.connect(f); f.connect(g); g.connect(musicGain); s.start(nextT, 0.1); s.stop(nextT + 0.05); }
      nextT += spb; step++;
    }
  }, 40);
}
export const musicEnabled = () => musicOn;
