const { z } = require('zod');

function registerDJ(server, port = Number(process.env.DJ_PORT || 4174)) {
  function tool(name, description, schema) {
    server.tool(name, description, schema, async (args) => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/bridge/control`, {
          method: 'POST',
          signal: AbortSignal.timeout(7000),
          headers: { 'Content-Type': 'application/json', 'X-Relay': 'mcp' },
          body: JSON.stringify({ name, args }),
        });
        const result = await response.json();
        return { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch {
        throw new Error(
          `DJ unavailable. Run npm run dj, open http://127.0.0.1:${port}, and enable audio by pressing Play. Check dj_status before retrying.`,
        );
      }
    });
  }
  tool(
    'dj_start',
    'Start a fresh mix using the selected source. Mention an imported playlist by name and describe a sound or direction. Audio must be enabled in the local browser first.',
    { text: z.string().min(1).max(280) },
  );
  tool('dj_status', 'Read Relay local DJ decks, time, energy, upcoming tracks and plan.', {});
  tool('dj_library', 'Find tracks in the connected DJ tab. Use for local mixes, not Spotify.', {
    query: z.string().max(120).default(''),
    offset: z.number().int().min(0).default(0),
  });
  tool(
    'dj_plan',
    'Update a local set. Provide ordered genres and 5 energy points from opening through close. Discovery is a preference, not a quota. Use dj_control to start.',
    {
      name: z.string().min(1).max(64).optional(),
      minutes: z.number().min(1).max(360).optional(),
      genres: z.array(z.string().max(50)).max(12).optional(),
      curve: z.array(z.number().min(0).max(100)).length(5).optional(),
      discovery: z.number().min(0).max(100).optional(),
      vocals: z.enum(['any', 'less']).optional(),
      auto: z.boolean().optional(),
      quick: z.boolean().optional(),
      fade: z.number().min(1).max(20).optional(),
      source: z.enum(['all', 'imports', 'demo']).optional(),
      technique: z.enum(['balanced', 'club', 'melodic']).optional(),
    },
  );
  tool(
    'dj_control',
    'Control Relay. Start requires the browser to have enabled audio. Cue a track by library ID with queue. Mix blends, skip records negative feedback.',
    {
      action: z.enum([
        'start',
        'pause',
        'mix',
        'like_transition',
        'dislike_transition',
        'skip',
        'repeat',
        'like',
        'unlike',
        'queue',
        'save',
        'reset',
      ]),
      id: z.string().max(120).optional(),
    },
  );
  tool(
    'dj_steer',
    'Steer upcoming tracks using a short command such as go harder for 20 minutes, less vocals, or 70% familiar. Prefer dj_plan for detailed requests.',
    {
      text: z.string().min(1).max(400),
    },
  );
  tool('dj_sessions', 'List saved sets or restore one by ID. Restoring replaces the current set.', {
    restore: z.string().max(120).optional(),
  });
}
module.exports = { registerDJ };
