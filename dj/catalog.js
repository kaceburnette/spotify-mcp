// Metadata and remote control only. Spotify Connect handles all audio.
const { z } = require('zod');
const uri = z.string().regex(/^spotify:track:[A-Za-z0-9]+$/);
const inputs = z.discriminatedUnion('action', [
  z.object({ action: z.literal('playlist'), query: z.string().trim().min(1).max(250) }),
  z.object({
    action: z.literal('discover'),
    queries: z.array(z.string().min(1).max(120)).min(1).max(6),
  }),
  z.object({ action: z.literal('play'), uris: z.array(uri).min(1).max(65) }),
  z.object({ action: z.literal('seek'), ms: z.number().int().min(0) }),
  z.object({ action: z.literal('volume'), value: z.number().int().min(0).max(100) }),
  ...['state', 'pause', 'resume', 'skip', 'previous'].map((action) =>
    z.object({ action: z.literal(action) }),
  ),
]);
function slim(t) {
  return {
    id: t.uri,
    title: t.name,
    artist: t.artists?.map((a) => a.name).join(', '),
    duration: t.duration_ms / 1000,
    url: t.external_urls?.spotify,
  };
}
async function catalog(input, api) {
  const q = inputs.parse(input);
  if (q.action === 'playlist') {
    const match = q.query.match(
      /^(?:https:\/\/open\.spotify\.com\/playlist\/|spotify:playlist:)?([A-Za-z0-9]{22})(?:\?.*)?$/,
    );
    let id = match?.[1];
    if (!id) {
      for (let offset = 0; offset < 500; offset += 50) {
        const page = await api('/me/playlists', { query: { limit: 50, offset } });
        const found = page.items.find((p) => p?.name?.toLowerCase() === q.query.toLowerCase());
        if (found) {
          id = found.id;
          break;
        }
        if (!page.next) break;
      }
    }
    if (!id) throw Error('Playlist not found. Paste a Spotify playlist link or use its exact name.');
    const info = await api('/playlists/' + id, { query: { fields: 'name' } });
    const tracks = [];
    for (let offset = 0; offset < 500; offset += 50) {
      const page = await api('/playlists/' + id + '/items', { query: { limit: 50, offset } });
      for (const row of page.items) {
        const t = row?.item ?? row?.track;
        if (t?.type === 'track' && t.uri?.startsWith('spotify:track:') && t.is_playable !== false)
          tracks.push(slim(t));
      }
      if (!page.next) break;
    }
    if (!tracks.length) throw Error('No accessible tracks in that playlist.');
    return { id, name: info.name, tracks };
  }
  if (q.action === 'discover') {
    const tracks = new Map();
    for (const term of q.queries) {
      const data = await api('/search', { query: { q: term, type: 'track', limit: 10 } });
      for (const t of data?.tracks?.items ?? []) {
        if (t?.uri && t.is_playable !== false && !tracks.has(t.uri))
          tracks.set(t.uri, { ...slim(t), term });
      }
    }
    return [...tracks.values()];
  }
  if (q.action === 'state') {
    const p = await api('/me/player');
    return {
      track: p?.item?.type === 'track' ? slim(p.item) : null,
      playing: !!p?.is_playing,
      position: (p?.progress_ms ?? 0) / 1000,
      volume: p?.device?.volume_percent,
    };
  }
  const routes = { skip: 'next', resume: 'play', previous: 'previous' };
  const opts = { method: ['skip', 'previous'].includes(q.action) ? 'POST' : 'PUT' };
  if (q.action === 'play') opts.body = { uris: q.uris };
  if (q.action === 'volume') opts.query = { volume_percent: q.value };
  if (q.action === 'seek') opts.query = { position_ms: q.ms };
  await api('/me/player/' + (routes[q.action] || q.action), opts);
  return { ok: true };
}
module.exports = { catalog };
