import { clamp, keys } from './brain.mjs';

// Scan a mono channel in 10 ms windows. Correlate positive transients rather
// than raw samples so that pitch has little influence on the beat estimate.
export function analyze(data, sr) {
  const hop = Math.round(sr / 100);
  const env = [],
    peaks = Array(480).fill(0);
  let prev = 0,
    power = 0;
  for (let i = 0; i < data.length; i += hop) {
    let sum = 0,
      peak = 0;
    for (let j = i; j < Math.min(i + hop, data.length); j += 2) {
      sum += data[j] ** 2;
      peak = Math.max(peak, Math.abs(data[j]));
    }
    const slot = Math.floor((i * peaks.length) / data.length);
    peaks[slot] = Math.max(peaks[slot], peak);
    const rms = Math.sqrt((sum * 2) / hop);
    power += rms;
    env.push(Math.max(0, rms - prev));
    prev = rms;
  }
  const n = Math.min(env.length, 12000);
  const corr = (lag) => {
    let score = 0;
    for (let i = lag; i < n; i++) score += env[i] * env[i - lag];
    return score;
  };
  let bpm = 120,
    score = 0;
  for (let tempo = 75; tempo <= 175; tempo += 0.25) {
    const period = 6000 / tempo;
    let v = 0;
    for (let i = 1; i <= 8; i++) v += corr(Math.round(i * period)) / Math.sqrt(i);
    if (v > score) {
      score = v;
      bpm = tempo;
    }
  }
  const beat = 6000 / bpm;
  let phase = 0,
    highest = 0;
  for (let off = 0; off < beat; off++) {
    let total = 0;
    for (let b = off; b < Math.min(n, 1800); b += beat) total += env[Math.round(b)] || 0;
    if (total > highest) {
      highest = total;
      phase = off;
    }
  }
  const max = Math.max(...peaks, 0.001);
  const wave = peaks.map((v) => Math.round(100 * Math.sqrt(v / max)));
  const energy = Math.round(clamp((bpm - 80) * 0.68 + (power / Math.max(1, env.length)) * 230, 8, 99));
  return { bpm, phase: phase / 100, wave, energy, key: tonality(data, sr), duration: data.length / sr };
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
