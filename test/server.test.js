const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');

const track = id => ({ id, type: 'track', uri: 'spotify:track:' + id, name: id, artists: [] });
const error = (status, message) => new Response(message, { status });
const tick = () => new Promise(resolve => setImmediate(resolve));

// Each server reads only temporary config and tokens. All Spotify traffic is intercepted.
async function setup(t, respond = () => ({})) {
  const dir = fs.mkdtempSync(path.join(__dirname, '../node_modules/.spotify-test-'));
  const file = path.join(dir, 'server.js');
  const originalFetch = global.fetch;
  const calls = [];
  const client = new Client({ name: 'test', version: '1' });
  t.after(async () => {
    await tick();
    await client.close();
    global.fetch = originalFetch;
    delete require.cache[file];
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.copyFileSync(path.join(__dirname, '../server.js'), file);
  fs.mkdirSync(path.join(dir,'dj'));
  fs.copyFileSync(path.join(__dirname, '../dj/bridge.js'), path.join(dir,'dj/bridge.js'));
  fs.writeFileSync(path.join(dir, '.spotify-config.json'), '{}');
  fs.writeFileSync(path.join(dir, '.spotify-tokens.json'), JSON.stringify({
    accessToken: 'original', refreshToken: 'test', expiresAt: Date.now() + 3600000,
  }));
  global.fetch = async (url, opts) => {
    const { pathname, searchParams } = new URL(url);
    const request = {
      route: opts.method + ' ' + pathname.replace(/^\/v1/, ''),
      query: Object.fromEntries(searchParams), auth: opts.headers.Authorization,
      body: typeof opts.body === 'string' ? JSON.parse(opts.body) : undefined,
    };
    calls.push(request);
    const result = await respond(request);
    return result instanceof Response ? result : Response.json(result);
  };
  const server = require(file).createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    return { failed: !!result.isError, text };
  };
  return { client, call, calls };
}

function moodApi({ route, query }) {
  switch (route) {
    case 'GET /search': return query.type === 'playlist'
      ? { playlists: { items: [{ id: 'p', items: { total: 2 } }] } }
      : { tracks: { items: [] } };
    case 'GET /playlists/p/items': return { items: [{ item: track('a') }, { track: track('b') }] };
    case 'GET /me/player/devices': return { devices: [{ id: 'device', is_active: true }] };
    case 'GET /me/player/queue': return { queue: [] };
    default: return new Response(null, { status: 204 });
  }
}

test('all tools register, and a preview does not contact Spotify', async t => {
  const { call, calls, client } = await setup(t);
  assert.equal((await client.listTools()).tools.length, 56);
  const result = await call('detect_vibe', { context: 'deep focus', auto_apply: false });
  assert.equal(JSON.parse(result.text).auto_applied, false);
  assert.equal(calls.length, 0);
});

test('opener is excluded from discovery and successful queue writes are counted', async t => {
  const { call, calls } = await setup(t, moodApi);
  const result = await call('detect_vibe', { context: 'deep focus' });
  assert.equal(JSON.parse(result.text).auto_applied, true);
  await tick();
  const opener = calls.find(c => c.route === 'PUT /me/player/play').body.uris[0];
  const queued = calls.filter(c => c.route === 'POST /me/player/queue').map(c => c.query.uri);
  assert.deepEqual([opener, ...queued].sort(), ['spotify:track:a', 'spotify:track:b']);
  const mood = JSON.parse((await call('get_mood')).text);
  assert.equal(mood.tracksQueued, 1);
  assert.equal(mood.seenTracks, 2);
  assert.ok(!calls.some(c => c.route === 'POST /me/player/next'));
});

test('failed playback leaves mood unchanged and reports both tools as errors', async t => {
  const { call, calls } = await setup(t, req => req.route === 'PUT /me/player/play'
    ? error(403, 'Playback forbidden') : moodApi(req));
  const result = await call('detect_vibe', { context: 'deep focus' });
  assert.ok(result.failed);
  assert.equal(JSON.parse(result.text).auto_applied, false);
  assert.match(result.text, /Playback forbidden/);
  assert.ok((await call('set_mood', { mood: 'focus' })).failed);
  assert.equal(JSON.parse((await call('get_mood')).text).mood, 'grind');
  assert.ok(!calls.some(c => c.route === 'POST /me/player/queue'));
});

test('empty discovery cannot silently apply a mood', async t => {
  const { call } = await setup(t);
  const result = await call('detect_vibe', { context: 'deep focus' });
  assert.ok(result.failed);
  assert.equal(JSON.parse(result.text).auto_applied, false);
  assert.match(result.text, /No unplayed tracks/);
});

test('unreadable playlists fall back to track search and respect blacklists', async t => {
  const { call, calls } = await setup(t, req => {
    if (req.route === 'GET /playlists/p/items') return error(404, 'Editorial playlist');
    if (req.query.type === 'track') return { tracks: { items: [track('bad'), track('good')] } };
    return moodApi(req);
  });
  await call('update_prefs', { add_blacklist_track: 'bad' });
  const result = await call('set_mood', { mood: 'focus' });
  assert.equal(JSON.parse(result.text).now_playing.name, 'good');
  await tick();
  assert.ok(!calls.some(c => c.route === 'POST /me/player/queue'));
});

test('clear fails on unavailable, unverifiable or unskippable queues', async t => {
  const responses = [error(503, 'Unavailable'), {}, { queue: [track('a')] }, error(403, 'Skip denied')];
  const { call } = await setup(t, () => responses.shift());
  for (const message of [/503/, /verifiable/, /Skip denied/]) {
    const result = await call('clear_queue');
    assert.ok(result.failed);
    assert.match(result.text, message);
  }
});

test('clear verifies Spotify really returned an empty queue', async t => {
  const responses = [{ queue: [track('a')] }, {}, { queue: [track('a')] }, { queue: [] }];
  const { call, calls } = await setup(t, () => responses.shift());
  const result = await call('clear_queue');
  assert.ok(!result.failed);
  assert.match(result.text, /Queue cleared/);
  assert.equal(calls.filter(c => c.route === 'POST /me/player/next').length, 1);
  assert.equal(responses.length, 0);
});

test('a stuck queue stops after one skip instead of skipping repeatedly', async t => {
  const { call, calls } = await setup(t, () => ({ queue: [track('stuck')] }));
  const result = await call('clear_queue');
  assert.ok(result.failed);
  assert.match(result.text, /did not advance/);
  assert.equal(calls.filter(c => c.route === 'POST /me/player/next').length, 1);
});

test('playlist reads accept current and legacy rows and edits use items', async t => {
  const { call, calls } = await setup(t, moodApi);
  const args = { playlist_id: 'spotify:playlist:p' };
  const result = await call('get_playlist_tracks', args);
  assert.deepEqual(JSON.parse(result.text).map(i => i.name), ['a', 'b']);
  await call('remove_from_playlist', { ...args, uris: [track('a').uri] });
  await call('clear_playlist', args);
  await call('delete_playlist', args);
  assert.deepEqual(calls.map(c => c.route), [
    'GET /playlists/p/items', 'DELETE /playlists/p/items', 'PUT /playlists/p/items', 'DELETE /me/library',
  ]);
  assert.deepEqual(calls[1].body, { items: [{ uri: track('a').uri }] });
  assert.deepEqual(calls[2].body, { uris: [] });
  assert.equal(calls[3].query.uris, args.playlist_id);
});

test('library writes accept track IDs and URIs in batches of 40', async t => {
  const { call, calls } = await setup(t);
  await call('save_track', { track_ids: Array.from({ length: 41 }, (_, i) => String(i)) });
  await call('remove_saved_track', { track_ids: [track('a').uri] });
  assert.deepEqual(calls.map(c => c.route), ['PUT /me/library', 'PUT /me/library', 'DELETE /me/library']);
  assert.equal(calls[0].query.uris.split(',').length, 40);
  assert.equal(calls[1].query.uris, 'spotify:track:40');
  assert.equal(calls[2].query.uris, 'spotify:track:a');
});

test('best match goes first once and respects the requested limit', async t => {
  const { call, calls } = await setup(t, () => ({
    best_match: { items: [track('b')] }, tracks: { items: [track('a'), track('b'), track('c')] },
  }));
  const result = await call('search', { query: 'demo', best_match: true, limit: 2 });
  assert.equal(calls[0].query.best_match, 'true');
  assert.deepEqual(JSON.parse(result.text).map(i => i.name), ['b', 'a']);
});

test('spoken search paginates within the 10-item limit', async t => {
  const { call, calls } = await setup(t, ({ query }) => ({
    [query.type + 's']: { items: Array(Number(query.limit)).fill({ name: 'Test' }), next: 'next' },
  }));
  for (const name of ['search_podcast', 'search_audiobook']) {
    const result = await call(name, { query: 'test', limit: 14 });
    assert.equal(JSON.parse(result.text).length, 14);
    assert.deepEqual(calls.slice(-2).map(c => [c.query.limit, c.query.offset]), [['10', '0'], ['4', '10']]);
  }
});

test('a 401 forces refresh even before local expiry', async t => {
  const { call, calls } = await setup(t, req => {
    if (req.route === 'POST /api/token') return { access_token: 'new', expires_in: 3600 };
    return req.auth === 'Bearer new' ? { tracks: { items: [] } } : error(401, 'expired');
  });
  assert.ok(!(await call('search', { query: 'test' })).failed);
  assert.deepEqual(calls.map(c => c.route), ['GET /search', 'POST /api/token', 'GET /search']);
});

test('quota failures surface Retry-After without retrying playback', async t => {
  const { call, calls } = await setup(t, () => new Response('{"error":{"reason":"QUOTA_EXCEEDED"}}', {
    status: 429, headers: { 'Retry-After': '120' },
  }));
  const result = await call('detect_vibe', { context: 'deep focus' });
  assert.ok(result.failed);
  assert.match(result.text, /quota exceeded.*120s/);
  assert.ok((await call('search', { query: 'test' })).failed);
  assert.equal(calls.length, 1);
});

test('clear reports partial progress at the skip limit', async t => {
  let skipped = 0;
  const { call } = await setup(t, req => {
    if (req.route === 'POST /me/player/next') skipped++;
    return { queue: [track(String(skipped))] };
  });
  const result = await call('clear_queue');
  assert.ok(result.failed);
  assert.match(result.text, /50 skip.*1 visible/);
  assert.equal(skipped, 50);
});

test('a failed refill does not mark rejected tracks as seen or queued', async t => {
  let writes = 0;
  const { call } = await setup(t, req => {
    if (req.route === 'GET /playlists/p/items') {
      return { items: ['a', 'b', 'c'].map(id => ({ item: track(id) })) };
    }
    if (req.route === 'POST /me/player/queue' && ++writes === 2) return error(403, 'Queue rejected');
    return moodApi(req);
  });
  const result = await call('set_mood', { mood: 'focus' });
  assert.ok(!result.failed);
  await tick();
  const mood = JSON.parse((await call('get_mood')).text);
  assert.equal(writes, 2);
  assert.equal(mood.seenTracks, 2);
  assert.equal(mood.tracksQueued, 1);
});

test('artist search resolves the artist name and excludes other artists', async t => {
  const { call, calls } = await setup(t, req => {
    if (req.route === 'GET /artists/a') return { name: 'Test Artist' };
    if (req.route === 'GET /search') return { tracks: { items: [
      { ...track('right'), artists: [{ id: 'a' }] }, { ...track('wrong'), artists: [{ id: 'b' }] },
    ] } };
    return {};
  });
  const result = await call('get_artist', { artist_id: 'spotify:artist:a' });
  assert.equal(calls.find(c => c.route === 'GET /search').query.q, 'artist:Test Artist');
  assert.deepEqual(JSON.parse(result.text).top_tracks.map(i => i.name), ['right']);
});

test('direct play excludes the requested track even before the player state catches up', async t => {
  const { call, calls } = await setup(t, moodApi);
  assert.ok(!(await call('play', { uri: track('a').uri })).failed);
  await tick();
  assert.deepEqual(calls.filter(c => c.route === 'POST /me/player/queue').map(c => c.query.uri), [track('b').uri]);
});

test('clear interrupts an active refill and waits for the pending write', async t => {
  let release;
  const write = new Promise(resolve => { release = resolve; });
  let writes = 0;
  const { call } = await setup(t, req => {
    if (req.route === 'GET /playlists/p/items') {
      return { items: ['a', 'b', 'c'].map(id => ({ item: track(id) })) };
    }
    if (req.route === 'POST /me/player/queue') {
      writes++;
      return write;
    }
    return moodApi(req);
  });
  await call('play', { uri: track('a').uri });
  await tick();
  assert.equal(writes, 1);
  const clearing = call('clear_queue');
  await tick();
  release({});
  assert.ok(!(await clearing).failed);
  assert.equal(writes, 1);
});
