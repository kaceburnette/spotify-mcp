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

// Quarter-second RMS windows make a sparse intro distinguishable from a
// strong drop even when both contain peaks at full scale.
function levelAt(track, position, seconds) {
  const samples = track.dynamics;
  if (!samples?.length) return 1;
  const begin = Math.floor(Math.max(0, position) * 4);
  const slice = samples.slice(begin, begin + Math.max(1, Math.round(seconds * 4)));
  return slice.reduce((sum, n) => sum + n, 0) / Math.max(1, slice.length) / 100;
}

export function entryPoint(track, seconds, type, rate = 1) {
  const beat = 60 / track.bpm;
  const start = track.phase || 0;
  const drop = ['Beat roll', 'Stutter drop'].includes(type);
  const reveal = drop
    ? Math.max(1, Math.round((seconds * rate) / beat) - 2)
    : Math.round((seconds * rate) / beat / 2);
  let best = start,
    high = -Infinity;
  for (let bar = 0; bar < Math.min(40, track.duration * 0.45); bar += 4 * beat) {
    const hit = start + bar;
    const cue = hit - reveal * beat;
    if (cue < 0 || cue + seconds * rate > track.duration * 0.78) continue;
    const leading = levelAt(track, cue, 2 * beat);
    const strong = levelAt(track, hit, 4 * beat);
    const rise = strong - levelAt(track, hit - 4 * beat, 4 * beat);
    const score =
      strong + Math.max(-0.5, rise) * (drop ? 1.3 : 0.45) + leading * (drop ? 0.05 : 0.35) - cue * 0.009;
    if (score > high) {
      best = cue;
      high = score;
    }
  }
  return best;
}

// A contextual preference model learns from explicit handoff ratings.
// A Beta(1,1) prior shrinks sparse ratings toward neutral, leaving exploration.
export function rateTransition(stats, { type, context }, liked) {
  const key = context + '|' + type;
  const counts = (stats[key] ??= { good: 0, bad: 0 });
  counts[liked ? 'good' : 'bad']++;
}
export function preference(stats, context, type) {
  const counts = stats?.[context + '|' + type];
  if (!counts) return 1;
  return Math.exp((2 * (counts.good - counts.bad)) / (2 + counts.good + counts.bad));
}

export function transition(a, b, plan, last, level, random = Math.random, live = {}) {
  const tempo = a.bpm * (live.rate || 1);
  const ratio = tempo / b.bpm,
    beat = 60 / tempo;
  const stable = Math.min(a.confidence ?? 1, b.confidence ?? 1) >= 0.13;
  const match = stable && Math.abs(ratio - 1) <= 0.1;
  const quiet = (live.level ?? 0.1) < 0.035;
  const sharp = plan.technique === 'club',
    melodic = plan.technique === 'melodic';
  const compatible = harmonic(a.key, b.key);
  const weights = {
    'Stutter drop': quiet ? 0 : sharp ? 5 : level > 78 ? 2 : 0.15,
    'Bass swap': match && !quiet ? (sharp ? 6 : 3) : 0,
    'Echo out': match ? 1 : 6,
    'Filter rise': quiet ? 7 : melodic ? 5 : 2,
    'Beat roll': !quiet && stable ? (sharp ? 8 : level > 65 ? 3 : 0.6) : 0,
    'Long blend': match && compatible ? (melodic ? 8 : 3) : 0,
  };
  const context = [plan.technique, match ? 'sync' : 'free', level > 65 ? 'peak' : 'steady'].join(':');
  for (const type of Object.keys(weights)) weights[type] *= preference(live.stats, context, type);
  if (last) weights[last] *= 0.12;
  let ticket = random() * Object.values(weights).reduce((sum, n) => sum + n, 0);
  const type =
    plan.nextEffect || Object.keys(weights).find((k) => (ticket -= weights[k]) < 0) || 'Echo out';
  const limit = Math.min(plan.fade, a.duration * 0.45, b.duration * 0.4, live.remaining ?? Infinity);
  const beats = Math.floor(limit / beat);
  const count = beats >= 4 ? 4 * Math.floor(beats / 4) : beats;
  const duration = Math.max(0, Math.min(limit, (count || 1) * beat));
  const cue = entryPoint(b, duration, type, match ? ratio : 1);
  const reason = plan.nextEffect
    ? 'Requested'
    : quiet
      ? 'Quiet exit'
      : !stable
        ? 'Flexible beat grid'
        : !match
          ? 'Tempo change'
          : type === 'Long blend'
            ? 'Compatible keys'
            : sharp
              ? 'Club energy'
              : 'Matched beats';
  return { type, duration, beat, cue, match, reason, context };
}

// Automation runs against the audio clock, independently of UI repaints.
export function mixPosition(type, p, beat, duration) {
  if (type === 'Beat roll' || type === 'Stutter drop') {
    const width = clamp(beat / duration, 0.055, 0.28);
    return clamp((p - (1 - 2 * width)) / width + 0.5);
  }
  return clamp(p);
}

export function scheduleGains(outgoing, incoming, m) {
  const { at, duration, type, beat } = m;
  const steps = 128;
  for (const [gain, side] of [
    [outgoing, 0],
    [incoming, 1],
  ]) {
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(side === 0 ? 1 : 0, at);
    for (let i = 1; i <= steps; i++) {
      const x = mixPosition(type, i / steps, beat, duration);
      gain.linearRampToValueAtTime(
        Math.cos(((side ? 1 - x : x) * Math.PI) / 2),
        at + (duration * i) / steps,
      );
    }
  }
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
  const params = [bass.gain, sweep.frequency, send.gain, feedback.gain, wet.gain, dry.gain];
  function reset() {
    const now = ctx.currentTime;
    params.forEach((param, i) => {
      param.cancelScheduledValues(now);
      param.setTargetAtTime([0, 20, 0, 0, 0, 1][i], now, 0.006);
    });
  }
  send.gain.value = feedback.gain.value = wet.gain.value = 0;
  return {
    reset,
    level() {
      meter.getFloatTimeDomainData(samples);
      return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
    },
    program({ type, at, beat, duration }, incoming) {
      reset();
      const end = at + duration;
      const mid = at + duration / 2;
      const set = (p, v, time) => p.setTargetAtTime(v, time, 0.006);
      if (type === 'Bass swap') {
        set(bass.gain, incoming ? -24 : 0, at);
        set(bass.gain, incoming ? 0 : -24, mid);
      }
      if (type === 'Filter rise') {
        sweep.frequency.setValueAtTime(incoming ? 1700 : 20, at);
        sweep.frequency.exponentialRampToValueAtTime(incoming ? 20 : 1300, end);
      }
      if (incoming) return;
      if (type === 'Echo out') {
        delay.delayTime.setValueAtTime(beat * 0.75, at);
        set(send.gain, 0.7, at);
        set(feedback.gain, 0.49, at);
        set(wet.gain, 0.8, at + duration * 0.22);
        set(send.gain, 0, mid);
        dry.gain.setValueAtTime(1, at + duration * 0.28);
        dry.gain.linearRampToValueAtTime(0.08, at + duration * 0.62);
      }
      if (type === 'Beat roll' && duration >= 4 * beat - 0.001) {
        // Capture the first half of a kick on a full beat. Feedback takes over
        // only after that half beat is in the delay, avoiding a silent loop.
        const hit = end - 2 * beat;
        const capture = hit - Math.min(4 * beat, duration - 2 * beat);
        const loop = capture + beat / 2;
        delay.delayTime.setValueAtTime(beat / 2, at);
        send.gain.setValueAtTime(1, capture);
        send.gain.setValueAtTime(0, loop);
        feedback.gain.setValueAtTime(0.99, loop);
        set(wet.gain, 1, loop);
        set(dry.gain, 0, loop);
      }
      if (type === 'Stutter drop') {
        const hit = end - Math.min(2 * beat, duration * 0.25);
        for (let t = at; t < hit - 0.01; ) {
          const step = beat / (t < hit - 4 * beat ? 2 : t < hit - 2 * beat ? 4 : 8);
          const cut = t + step * 0.52;
          if (cut > hit - 0.012) break;
          dry.gain.setValueAtTime(1, cut);
          dry.gain.linearRampToValueAtTime(0.035, cut + 0.005);
          dry.gain.setValueAtTime(0.035, t + step - 0.005);
          dry.gain.linearRampToValueAtTime(1, t + step);
          t += step;
        }
      }
    },
  };
}
