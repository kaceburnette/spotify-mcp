import { clamp, harmonic } from './brain.mjs';

export function requestedEffect(text) {
  if (/stutter|chop|cut it/i.test(text)) return 'Stutter drop';
  if (/beat roll|loop roll|roll it/i.test(text)) return 'Beat roll';
  if (/echo out|echo throw/i.test(text)) return 'Echo out';
  if (/bass swap|swap (the )?bass/i.test(text)) return 'Bass swap';
  if (/filter|sweep/i.test(text)) return 'Filter rise';
  if (/smooth|long blend/i.test(text)) return 'Long blend';
}

// Score bar boundaries in the final section of this particular recording.
// An energy fall is a more natural exit than a new phrase. Avoid trailing silence.
export function exitPoint(t, fade) {
  const bar = 240 / t.bpm;
  const valueAt = (s) =>
    t.wave[clamp(Math.floor((s / t.duration) * t.wave.length), 0, t.wave.length - 1)] || 0;
  let end = t.duration;
  while (end > t.duration * 0.7 && valueAt(end - 0.08) < 7) end -= 0.08;
  const latest = end - Math.min(fade, t.duration * 0.42);
  const bars = Math.floor((latest - t.phase) / bar);
  let best = latest,
    high = -Infinity;
  for (let i = 0; i <= 4; i++) {
    const at = (bars - i) * bar + t.phase;
    if (at < Math.max(t.duration * 0.56, latest - 9)) continue;
    let delta = 0;
    for (let j = 1; j <= 12; j++) delta += valueAt(at - (j * bar) / 12) - valueAt(at + (j * bar) / 12);
    const score = delta / 12 - i * 3 + ((bars - i) % 4 === 0 ? 6 : 0);
    if (score > high) {
      best = at;
      high = score;
    }
  }
  return Math.max(0.1, best);
}

export function transition(a, b, plan, last, level, random = Math.random) {
  const ratio = a.bpm / b.bpm,
    match = Math.abs(1 - ratio) <= 0.1;
  const sharp = plan.technique === 'club';
  const melodic = plan.technique === 'melodic';
  const weight = {
    'Stutter drop': sharp ? 5 : level > 78 ? 2 : 0.15,
    'Bass swap': match ? (sharp ? 6 : 3) : 0,
    'Echo out': match ? 1 : 6,
    'Filter rise': melodic ? 5 : 2,
    'Beat roll': sharp ? 8 : level > 65 ? 3 : 0.6,
    'Long blend': match && harmonic(a.key, b.key) ? (melodic ? 8 : 3) : 0,
  };
  if (last) weight[last] *= 0.12;
  const total = Object.values(weight).reduce((s, v) => s + v, 0);
  let ticket = random() * total;
  const type =
    plan.nextEffect || Object.keys(weight).find((k) => (ticket -= weight[k]) < 0) || 'Echo out';
  const beat = 60 / a.bpm;
  const seconds =
    Math.min(plan.fade, a.duration * 0.45, b.duration * 0.4) *
    (type === 'Stutter drop' || !match ? 0.67 : 1);
  const duration = Math.max(
    0.25,
    Math.min(seconds, Math.max(1, Math.round(seconds / beat / 4)) * beat * 4),
  );
  // Look for a change of intensity near an incoming phrase boundary.
  let cue = b.phase || 0,
    contrast = -Infinity;
  const stride = (60 / b.bpm) * 4;
  for (let t = cue + stride; t < Math.min(34, b.duration * 0.44); t += stride) {
    const bin = Math.round((t / b.duration) * b.wave.length);
    const count = Math.max(1, Math.floor((stride / b.duration) * b.wave.length));
    const sum = (arr) => arr.reduce((a, x) => a + x, 0) / count;
    const delta = sum(b.wave.slice(bin, bin + count)) - sum(b.wave.slice(bin - count, bin));
    if (delta > contrast && delta > 5) {
      contrast = delta;
      cue = t;
    }
  }
  if (type === 'Long blend' || type === 'Filter rise') cue = b.phase || 0;
  return { type, duration, beat, cue, match };
}

export function effects(ctx, input, output) {
  const bass = ctx.createBiquadFilter(),
    sweep = ctx.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 230;
  sweep.type = 'highpass';
  sweep.frequency.value = 20;
  const delay = ctx.createDelay(2),
    send = ctx.createGain(),
    feedback = ctx.createGain(),
    wet = ctx.createGain();
  const dry = ctx.createGain(),
    meter = ctx.createAnalyser();
  meter.fftSize = 1024;
  const samples = new Float32Array(meter.fftSize);
  input.connect(meter).connect(bass).connect(sweep).connect(dry).connect(output);
  input.connect(send).connect(delay).connect(wet).connect(output);
  delay.connect(feedback).connect(delay);
  function set(param, v) {
    param.setTargetAtTime(v, ctx.currentTime, 0.011);
  }
  const reset = () => {
    dry.gain.cancelScheduledValues(ctx.currentTime);
    set(bass.gain, 0);
    set(sweep.frequency, 20);
    set(send.gain, 0);
    set(feedback.gain, 0);
    set(wet.gain, 0);
    set(dry.gain, 1);
  };
  send.gain.value = feedback.gain.value = wet.gain.value = 0;
  return {
    reset,
    level() {
      meter.getFloatTimeDomainData(samples);
      return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
    },
    prepare({ beat, type }) {
      reset();
      delay.delayTime.value = beat * (type === 'Beat roll' ? 0.5 : 0.75);
    },
    // Schedule the cuts on the audio clock. Each half beat becomes quarters
    // and then eighths, even if the UI thread is busy rendering a waveform.
    chop(duration, beat) {
      const start = ctx.currentTime;
      const param = dry.gain;
      param.cancelScheduledValues(start);
      param.setValueAtTime(1, start);
      for (let time = duration * 0.25; time < duration * 0.9; ) {
        const step = beat / (time < duration * 0.5 ? 2 : time < duration * 0.72 ? 4 : 8);
        const at = start + time;
        param.setValueAtTime(1, at);
        param.linearRampToValueAtTime(0.025, at + 0.005);
        param.setValueAtTime(0.025, at + step * 0.45);
        param.linearRampToValueAtTime(1, at + step * 0.45 + 0.005);
        time += step;
      }
    },
    incoming(type, p) {
      set(bass.gain, type === 'Bass swap' && p < 0.5 ? -26 : 0);
      set(sweep.frequency, type === 'Filter rise' ? 20 + 2400 * (1 - p) ** 3 : 20);
    },
    outgoing(type, p) {
      if (type === 'Bass swap') set(bass.gain, p > 0.5 ? -28 : 0);
      if (
        type === 'Echo out' ||
        type === 'Filter rise' ||
        type === 'Beat roll' ||
        type === 'Stutter drop'
      )
        set(sweep.frequency, 20 + 3000 * p ** 3);
      if (type === 'Echo out') {
        set(send.gain, p < 0.65 ? 0.65 : 0);
        set(feedback.gain, 0.54);
        set(wet.gain, clamp(p * 2) * 0.8);
        set(dry.gain, clamp(1.7 - p * 3));
      }
      if (type === 'Beat roll') {
        // Capture the most recent half-beat then recirculate it into the cut.
        set(send.gain, p < 0.52 ? 1 : 0);
        set(feedback.gain, p >= 0.52 ? 0.96 : 0);
        set(wet.gain, p >= 0.52 ? 1 : 0);
        set(dry.gain, p < 0.52 ? 1 : 0);
      }
    },
  };
}
