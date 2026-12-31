import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { energy, harmonic, learn, select, defaults, interpret } from '../dj/public/brain.mjs';
import { analyze } from '../dj/public/analyze.mjs';
import { requestedEffect, transition } from '../dj/public/performance.mjs';
import { styleFor } from '../dj/public/styles.mjs';
import { catalog } from '../dj/catalog.js';
import { createDJHost } from '../dj/host.js';
import demo from '../dj/public/demo.mjs';

test('listener prompts distinguish set duration from live energy boosts', () => {
  const text = 'My house music, James Hype style, 18 minutes, 70% familiar';
  const plan = interpret(text, defaults, 0, true);
  assert.equal(plan.patch.minutes, 18);
  assert.equal(plan.patch.discovery, 30);
  assert.equal(styleFor(text).tag, 'Tech house');
  assert.equal(styleFor('ILLENIUM').tag, 'Melodic bass');
  const update = interpret('go harder for 20 minutes then cool down', defaults, 15);
  assert.deepEqual(update.boost, { bias: 24, until: 1215, after: -24 });
  assert.equal(update.patch.minutes, undefined);
});
test('the arc reaches its peak and cools down at the requested times', () => {
  const plan = { minutes: 20, curve: [10, 40, 70, 90, 20] };
  assert.equal(energy(plan, 900), 90);
  assert.equal(energy(plan, 1050), 55);
  assert.equal(energy(plan, 1280), 20);
  assert.ok(harmonic('Am', 'C'));
  assert.ok(harmonic('Dm', 'Am'));
  assert.equal(harmonic('C', 'F#'), 0);
});
test('adaptive selection honors feedback, artist spacing and discovery', () => {
  const a = demo[0],
    b = { ...a, id: 'b', artist: 'New' },
    c = { ...a, id: 'c' };
  const m = { weights: {}, items: {} };
  learn(m, a, 'like');
  learn(m, a, 'repeat');
  assert.equal(select([a, b], { ...defaults, discovery: 0 }, 0, m, []), a);
  assert.equal(select([a, b], { ...defaults, discovery: 100 }, 0, m, []), b);
  assert.equal(select([a, b, c], defaults, 0, m, [a]), b);
  learn(m, b, 'skip', 0.01);
  assert.ok(m.items.b.score < 0);
  assert.ok(m.weights['artist:new'] < 0);
});
test('percussive onset detection recognizes a 120 BPM click grid', () => {
  const sr = 8000,
    data = new Float32Array(sr * 12);
  for (let i = 0; i < data.length; i += sr / 2) data.fill(0.8, i, i + 60);
  const result = analyze(data, sr);
  assert.ok(Math.abs(result.bpm - 120) < 1);
  assert.equal(result.wave.length, 480);
  assert.equal(result.duration, 12);
});
test('live effects honor overrides, tempo limits and audio duration', () => {
  assert.equal(requestedEffect('more chops'), 'Stutter drop');
  assert.equal(requestedEffect('try an echo out'), 'Echo out');
  const t = transition(demo[0], demo[7], { ...defaults, nextEffect: 'Echo out' }, '', 63);
  assert.equal(t.match, false);
  assert.equal(t.type, 'Echo out');
  assert.ok(t.duration <= defaults.fade && t.cue + t.duration < demo[7].duration);
  const choices = new Set(
    [0, 0.1, 0.3, 0.6, 0.85, 0.99].map(
      (v) => transition(demo[0], demo[1], defaults, '', 80, () => v).type,
    ),
  );
  assert.ok(choices.size >= 3);
});
test('Spotify playlist metadata supports current and legacy pages without audio URLs', async () => {
  const track = {
    name: 'Sample',
    type: 'track',
    uri: 'spotify:track:abc',
    duration_ms: 180000,
    artists: [{ name: 'Example' }],
    preview_url: 'unused',
  };
  const response = await catalog({ action: 'playlist', query: 'House' }, async (path, options) => {
    if (path === '/me/playlists') return { items: [{ id: 'source', name: 'House' }] };
    if (path === '/playlists/source') return { name: 'House' };
    assert.equal(path, '/playlists/source/items');
    return options.query.offset
      ? { items: [{ track: { ...track, uri: 'spotify:track:def' } }] }
      : { items: [{ item: track }, null], next: true };
  });
  assert.equal(response.tracks.length, 2);
  assert.equal(response.tracks[0].duration, 180);
  assert.equal(response.tracks[0].preview_url, undefined);
});
test('Spotify remote control accepts only bounded player actions', async () => {
  await assert.rejects(catalog({ action: 'play', uris: ['http://invalid'] }, () => assert.fail()));
  await catalog({ action: 'play', uris: ['spotify:track:abc'] }, (path, opts) => {
    assert.equal(path, '/me/player/play');
    assert.deepEqual(opts, { method: 'PUT', body: { uris: ['spotify:track:abc'] } });
  });
});
for (const local of [true, false])
  test('DJ host protects the local bridge, local=' + local, async (t) => {
    const server = createDJHost({ local }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const url = 'http://127.0.0.1:' + server.address().port;
    const page = await (await fetch(url)).text();
    assert.equal(page.includes('name="preview"'), !local);
    assert.equal((await fetch(url + '/.spotify-tokens.json')).status, 404);
    assert.equal(
      (
        await fetch(url + '/bridge/control', {
          method: 'POST',
          headers: { origin: 'https://foreign.invalid' },
        })
      ).status,
      local ? 403 : 404,
    );
    assert.equal(
      (await fetch(url + '/bridge/control', { method: 'POST', headers: { 'X-Relay': 'mcp' } })).status,
      local ? 503 : 404,
    );
  });
