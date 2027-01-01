#!/usr/bin/env node
const express = require('express');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function createDJHost({ local = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; media-src 'self' blob:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'",
    );
    next();
  });
  const modules = path.resolve(__dirname, '../node_modules');
  app.get('/icons.svg', (_, res) => res.sendFile(path.join(modules, 'lucide-static/sprite.svg')));
  for (const family of ['inter', 'space-grotesk']) {
    app.get('/' + family + '.woff2', (_, res) =>
      res.sendFile(
        path.join(modules, '@fontsource-variable', family, 'files', family + '-latin-wght-normal.woff2'),
      ),
    );
  }
  if (!local) {
    const index = require('node:fs').readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
    app.get(['/', '/index.html'], (_, res) =>
      res.send(index.replace('<head>', '<head><meta name="preview">')),
    );
  }
  app.use(express.static(path.join(__dirname, 'public')));
  // The hosted preview has no remote-control channel. Audio stays in the tab.
  if (!local) return app;
  let controller;
  const pending = new Map();
  app.use(
    '/bridge',
    (req, res, next) => {
      if (
        !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') ||
        (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
        (req.headers['sec-fetch-site'] &&
          !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
      ) {
        return res.sendStatus(403);
      }
      next();
    },
    express.json({ limit: '16kb' }),
  );
  app.post('/bridge/spotify', async (req, res) => {
    if (req.get('X-Relay') !== 'studio') return res.sendStatus(403);
    try {
      const { catalog } = require('./catalog');
      res.json(await catalog(req.body, require('../server').spotifyFetch));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
  app.get('/bridge/events', (req, res) => {
    if (controller) return res.sendStatus(204);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(': connected\n\n');
    controller = res;
    const timer = setInterval(() => res.write(': ping\n\n'), 15000);
    res.on('close', () => {
      clearInterval(timer);
      controller = null;
      for (const finish of pending.values()) finish(503, { error: 'DJ tab disconnected' });
    });
  });
  app.post('/bridge/control', (req, res) => {
    if (req.get('X-Relay') !== 'mcp' || req.headers.origin) return res.sendStatus(403);
    if (!controller) return res.status(503).json({ error: 'Open the local DJ app in a browser first.' });
    const id = randomUUID();
    const timer = setTimeout(
      () => pending.get(id)?.(504, { error: 'No reply from DJ tab. Check dj_status.' }),
      5500,
    );
    pending.set(id, (code, result) => {
      pending.delete(id);
      clearTimeout(timer);
      res.status(code).json(result);
    });
    controller.write('data: ' + JSON.stringify({ ...req.body, id }) + '\n\n');
  });
  app.post('/bridge/result', (req, res) => {
    const { id, result, error } = req.body;
    pending.get(id)?.(error ? 400 : 200, error ? { error } : result);
    res.sendStatus(204);
  });
  return app;
}
if (require.main === module) {
  const local = !process.argv.includes('--preview');
  const port = local ? Number(process.env.DJ_PORT || 4174) : 3000;
  createDJHost({ local }).listen(port, local ? '127.0.0.1' : '0.0.0.0', () => {
    console.log('Relay DJ running at http://127.0.0.1:' + port);
  });
}
module.exports = { createDJHost };
