import { clamp, keys } from './brain.mjs';

// Scan a mono channel in 10 ms windows. Correlate positive transients rather
// than raw samples so that pitch has little influence on the beat estimate.
export function analyze(data, sr) {
  // Use exact frame times even at sample rates like 22.05 kHz.
  const env = [],
    kick = [],
    peaks = Array(480).fill(0),
    levels = [];
  const alpha = 1 - Math.exp((-2 * Math.PI * 130) / sr);
  let prev = 0,
    power = 0,
    low = 0,
    prevBass = 0,
    bucket = 0;
  for (let frame = 0; (frame * sr) / 100 < data.length; frame++) {
    const start = Math.floor((frame * sr) / 100);
    const end = Math.min(data.length, Math.floor(((frame + 1) * sr) / 100));
    let sum = 0,
      bass = 0,
      peak = 0;
    for (let j = start; j < end; j++) {
      const x = data[j];
      low += alpha * (x - low);
      sum += x * x;
      bass += low * low;
      peak = Math.max(peak, Math.abs(x));
    }
    const rms = Math.sqrt(sum / (end - start));
    const sub = Math.sqrt(bass / (end - start));
    const slot = Math.floor((start * peaks.length) / data.length);
    peaks[slot] = Math.max(peaks[slot], peak);
    power += rms;
    bucket += rms * rms;
    if (frame % 25 === 24) {
      levels.push(Math.sqrt(bucket / 25));
      bucket = 0;
    }
    env.push(Math.max(0, rms - prev));
    kick.push(Math.max(0, sub - prevBass));
    prev = rms;
    prevBass = sub;
  }
  const { bpm, phase, confidence } = beatGrid(env, kick);
  const sorted = levels.filter((x) => x > 0.0001).sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.8)] || 0.18;
  const trim = clamp(0.185 / loud, 0.48, 1.8);
  const dynamics = levels.map((x) => Math.min(200, Math.round((x / loud) * 100)));
  const max = Math.max(...peaks, 0.001);
  const wave = peaks.map((v) => Math.round(100 * Math.sqrt(v / max)));
  const energy = Math.round(clamp((bpm - 80) * 0.68 + (power / Math.max(1, env.length)) * 230, 8, 99));
  return {
    bpm,
    phase,
    confidence,
    trim,
    dynamics,
    wave,
    energy,
    key: tonality(data, sr),
    duration: data.length / sr,
  };
}

// Sparse Goertzel analysis over four octaves, then major/minor key profiles.
function tonality(x, sr) {
  const chroma = Array(12).fill(0),
    size = Math.min(x.length, Math.round(sr * 0.16));
  const window = Float32Array.from(
    { length: size },
    (_, j) => 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / size),
  );
  for (let frame = 0; frame < 20; frame++) {
    const start = Math.floor(((x.length - size) * (frame + 0.5)) / 20);
    for (let midi = 36; midi < 84; midi++) {
      const coeff = 2 * Math.cos((2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / sr);
      let a = 0,
        b = 0;
      for (let j = 0; j < size; j++) {
        const v = x[start + j] * window[j] + coeff * a - b;
        b = a;
        a = v;
      }
      chroma[midi % 12] += Math.sqrt(Math.max(0, a * a + b * b - coeff * a * b));
    }
  }
  const profiles = [
    [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
  ];
  let best = -Infinity,
    key = '';
  profiles.forEach((profile, mode) => {
    const mean = profile.reduce((a, b) => a + b) / 12;
    const norm = Math.sqrt(profile.reduce((s, x) => s + (x - mean) ** 2, 0));
    for (let root = 0; root < 12; root++) {
      const score = profile.reduce((s, x, i) => s + (x - mean) * chroma[(root + i) % 12], 0) / norm;
      if (score > best) {
        best = score;
        key = keys[root] + (mode ? 'm' : '');
      }
    }
  });
  return key;
}

// Estimate tempo from repeating attacks. Favor the low end when placing
// beats so an offbeat hat or clap cannot easily displace the kick drum.
function beatGrid(envelope, bass) {
  const n = Math.min(envelope.length, 12000);
  const attacks = new Float64Array(n);
  for (let i = 0; i < n; i++) attacks[i] = envelope[i] + 1.6 * bass[i];
  const corr = new Float64Array(650);
  for (let lag = 30; lag < corr.length; lag++) {
    for (let i = lag; i < n; i++) corr[lag] += attacks[i] * attacks[i - lag];
  }
  let max = 0,
    rough = 120;
  for (let tempo = 75; tempo <= 175; tempo += 0.25) {
    let v = 0;
    for (let i = 1; i <= 8; i++) v += corr[Math.round((i * 6000) / tempo)] / Math.sqrt(i);
    if (v > max) {
      rough = tempo;
      max = v;
    }
  }
  // Sweep a fine interval and fold transients onto one beat. Search for
  // agreement across the track, not just the first few intro bars.
  const bins = new Float64Array(64);
  let best = 0,
    bpm = rough,
    phase = 0,
    total = 0;
  for (let i = 0; i < n; i++) total += attacks[i];
  for (let step = -30; step <= 30; step++) {
    const tempo = rough + step * 0.025,
      period = 6000 / tempo;
    bins.fill(0);
    for (let i = 0; i < n; i++) {
      const index = Math.round(((i / period) % 1) * 64) % 64;
      bins[index] += attacks[i];
    }
    for (let k = 0; k < 64; k++) {
      const v =
        bins[k] +
        0.82 * (bins[(k + 63) % 64] + bins[(k + 1) % 64]) +
        0.4 * (bins[(k + 62) % 64] + bins[(k + 2) % 64]);
      if (v > best) {
        best = v;
        bpm = tempo;
        phase = ((k / 64) * period) / 100;
      }
    }
  }
  return {
    bpm: Math.round(bpm * 100) / 100,
    phase,
    confidence: clamp((best / (total || 1) - 0.08) * 3),
  };
}
