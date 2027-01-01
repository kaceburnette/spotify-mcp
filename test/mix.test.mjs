import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../dj/public/analyze.mjs';
import {
  transition,
  scheduleGains,
  entryPoint,
  rateTransition,
  preference,
} from '../dj/public/performance.mjs';
import demo from '../dj/public/demo.mjs';

test('tempo and phase follow late-starting kicks at a non-integer frame rate', () => {
  const sr = 22050;
  const data = new Float32Array(36 * sr);
  const beat = 60 / 126;
  for (let time = 2 * beat + 0.183; time < 35; time += beat) {
    const index = Math.round(time * sr);
    for (let j = 0; j < sr * 0.09; j++)
      data[index + j] = 0.88 * Math.sin((j * 2 * Math.PI * 80) / sr) * Math.exp(-j / (0.03 * sr));
  }
  const result = analyze(data, sr);
  assert.ok(Math.abs(result.bpm - 126) < 0.08);
  assert.ok(Math.abs(result.phase - 0.183) < 0.02);
  assert.ok(result.confidence > 0.6);
});
test('level matching attenuates louder audio and bounds compensation for silence', () => {
  const sr = 8000;
  const source = Float32Array.from(
    { length: sr * 5 },
    (_, i) => 0.72 * Math.sin((2 * Math.PI * i * 80) / sr),
  );
  const a = analyze(source, sr);
  const b = analyze(
    source.map((x) => x * 0.35),
    sr,
  );
  assert.ok(a.trim < b.trim);
  assert.ok(a.trim >= 0.48 && b.trim <= 1.8);
  const silent = analyze(new Float32Array(source.length), sr);
  assert.ok(Number.isFinite(silent.trim));
  assert.equal(silent.confidence, 0);
});
test('handoffs follow actual playback tempo and avoid forcing an uncertain grid', () => {
  const plan = { fade: 8, technique: 'club' };
  const a = { ...demo[0], bpm: 120, confidence: 1 },
    b = { ...a, bpm: 129 };
  const fx = transition(a, b, plan, '', 80, () => 0, { rate: 1.075 });
  assert.equal(fx.match, true);
  assert.equal(fx.beat, 60 / 129);
  assert.ok(Math.abs(fx.duration / fx.beat - 16) < 0.001);
  assert.equal(transition(a, { ...b, confidence: 0.05 }, plan, '', 80).match, false);
  for (let i = 0; i < 100; i++) {
    const quiet = transition(a, b, plan, '', 90, () => i / 100, { level: 0.001 });
    assert.ok(!['Beat roll', 'Stutter drop', 'Bass swap'].includes(quiet.type));
  }
});
test('cue search avoids extended silent intros', () => {
  const track = {
    ...demo[0],
    phase: 0,
    bpm: 120,
    dynamics: [...Array(44).fill(0), ...Array(120).fill(100)],
  };
  const point = entryPoint(track, 8, 'Beat roll');
  assert.ok(point + 7 >= 11);
  assert.ok(point + 8 < track.duration);
});
test('transition learning is scoped by style, beat match and target energy', () => {
  const stats = {};
  const vote = { context: 'club:sync:peak', type: 'Stutter drop' };
  rateTransition(stats, vote, true);
  assert.ok(preference(stats, vote.context, vote.type) > 1);
  assert.equal(preference(stats, 'melodic:sync:peak', vote.type), 1);
  assert.equal(preference(stats, vote.context, 'Beat roll'), 1);
  rateTransition(stats, vote, false);
  rateTransition(stats, vote, false);
  assert.ok(preference(stats, vote.context, vote.type) < 1);
});
test('crossfades are continuous and equal power on the audio timeline', () => {
  for (const type of [
    'Bass swap',
    'Filter rise',
    'Stutter drop',
    'Beat roll',
    'Echo out',
    'Long blend',
  ]) {
    const param = () => ({
      events: [],
      cancelScheduledValues() {},
      setValueAtTime(v, t) {
        this.events.push([v, t]);
      },
      linearRampToValueAtTime(v, t) {
        this.events.push([v, t]);
      },
    });
    const out = param(),
      incoming = param();
    scheduleGains(out, incoming, { at: 2, duration: 8, beat: 0.5, type });
    assert.deepEqual(out.events[0], [1, 2]);
    assert.deepEqual(incoming.events.at(-1), [1, 10]);
    out.events.forEach(([v, t], i) => {
      const [w, u] = incoming.events[i];
      assert.equal(t, u);
      assert.ok(Math.abs(v * v + w * w - 1) < 0.00001);
    });
  }
});
