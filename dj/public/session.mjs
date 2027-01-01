import demo from './demo.mjs';
import { Sound } from './sound.mjs';
import {
  transition,
  requestedEffect,
  exitPoint,
  scheduleGains,
  mixPosition,
  rateTransition,
} from './performance.mjs';
import { read, write, storage, inspect } from './library.mjs';
import { select, learn, interpret, energy, clamp, defaults } from './brain.mjs';
import { styles, styleFor } from './styles.mjs';

const compact = (t) =>
  t && {
    id: t.id,
    title: t.title,
    artist: t.artist,
    genre: t.genre,
    bpm: t.bpm,
    key: t.key,
    energy: t.energy,
    duration: t.duration,
  };
const terms = (t) => (t.title + ' ' + t.artist + ' ' + t.genre).toLowerCase();
const shuffle = (a) =>
  a
    .map((t) => [Math.random(), t])
    .sort((a, b) => a[0] - b[0])
    .map((pair) => pair[1]);
const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
const duplicates = (a, b) => a.artist === b.artist && a.title === b.title;
export const sources = {
  demo: 'Demo tracks',
  imports: 'My music',
  all: 'All local tracks',
  spotify: 'Spotify Connect',
};
export class Session {
  constructor() {
    this.sound = new Sound();
    this.memory = read('taste', { items: {}, weights: {} });
    this.transitionStats = read('transitions', {});
    this.lastMix = null;
    this.archive = read('sessions', []);
    this.groups = read('groups', {});
    this.tracks = demo.map((t) => ({ ...t, ...read('edits', {})[t.id] }));
    this.source = read('source', 'demo');
    this.plan = { ...defaults, source: 'demo', technique: 'balanced', minutes: 6 };
    this.active = 0;
    this.enteredAt = 0;
    this.queue = [];
    this.history = [];
    this.pins = [];
    this.recent = read('recent', []);
    this.elapsed = 0;
    this.playing = false;
    this.boost = {};
    this.mix = null;
    this.sound.load(0, this.tracks[0]);
    this.newQueue();
    this.onchange = () => {};
    this.message = () => {};
    this.sound.decks.forEach((d, i) => {
      d.audio.onended = () => {
        if (!this.remote && this.playing && i === this.active) {
          if (this.mix) this.finishMix();
          else if (this.plan.auto && this.queue.length)
            this.next(false, true).catch((e) => this.failed(e));
          else this.pause();
        }
      };
    });
  }
  async init() {
    try {
      const saved = await storage('getAll');
      this.tracks.push(...saved.map((t) => ({ ...t, src: URL.createObjectURL(t.file) })));
    } catch {
      this.message('Local music storage is unavailable in this browser.');
    }
    if (!this.options[this.source]) this.source = 'demo';
    if (this.source !== 'demo' && this.pool(this.source).length && !this.playing) {
      this.plan.source = this.source;
      this.plan.minutes = 60;
      this.sound.load(0, this.pool(this.source)[0]);
      this.newQueue();
    }
    this.lastTick = performance.now();
    setInterval(() => this.tick(), 50);
    if (local && !document.querySelector('meta[name=preview]')) this.bridge();
    this.onchange();
  }
  get options() {
    return {
      ...sources,
      ...Object.fromEntries(Object.entries(this.groups).map(([id, g]) => [id, g.name])),
    };
  }
  get deck() {
    return this.sound.decks[this.active];
  }
  get other() {
    return this.sound.decks[1 - this.active];
  }
  get current() {
    return this.remote ? this.online : this.deck.track;
  }
  get position() {
    return this.remote ? this.progress : this.deck.audio.currentTime;
  }
  get handoff() {
    if (this.remote || !this.other.track || !this.plan.auto) return null;
    const t = this.current;
    const key = [t.id, t.bpm, this.plan.fade, this.other.track.id, this.plan.quick, this.enteredAt].join(
      '/',
    );
    if (this.exitKey !== key) {
      this.exitKey = key;
      this.exitAt = exitPoint(t, Math.min(this.plan.fade, this.other.track.duration * 0.4));
    }
    if (this.plan.quick) {
      const bar = 240 / t.bpm;
      const origin = Math.ceil((this.enteredAt - t.phase) / bar) * bar + t.phase;
      return Math.min(this.exitAt, origin + 8 * bar);
    }
    return this.exitAt;
  }
  get target() {
    const bias = this.elapsed < this.boost.until ? this.boost.bias : this.boost.after || 0;
    return clamp(energy(this.plan, this.elapsed) + bias, 0, 100);
  }
  pool(source = this.plan.source) {
    return this.tracks.filter(
      (t) =>
        source === 'all' ||
        (source === 'demo'
          ? !t.file
          : source === 'imports'
            ? t.file
            : this.groups[source]?.ids.includes(t.id)),
    );
  }
  async add(files, name, progress) {
    await this.sound.enable();
    const ids = [],
      failed = [];
    for (const [index, file] of [...files].entries()) {
      progress(index + 1, files.length, file.name);
      const exists = this.tracks.find((t) => t.file?.name === file.name && t.file.size === file.size);
      if (exists && !exists.dynamics) {
        try {
          const { trim, dynamics, confidence, phase } = await inspect(file, this.sound.ctx);
          const { src, ...record } = exists;
          await storage('put', { ...record, trim, dynamics, confidence, phase });
          Object.assign(exists, { trim, dynamics, confidence, phase });
        } catch {
          failed.push(file.name);
          continue;
        }
      }
      if (exists) {
        ids.push(exists.id);
        continue;
      }
      try {
        const t = await inspect(file, this.sound.ctx);
        await storage('put', t);
        this.tracks.push({ ...t, src: URL.createObjectURL(file) });
        ids.push(t.id);
      } catch {
        failed.push(file.name);
      }
    }
    if (ids.length) {
      const id = 'group-' + crypto.randomUUID();
      this.groups[id] = { name: name.trim() || 'Import ' + (Object.keys(this.groups).length + 1), ids };
      write('groups', this.groups);
      this.source = id;
      write('source', id);
    }
    if (ids.length && !this.playing && !this.remote) {
      this.cancelMix();
      this.plan.source = this.source;
      this.plan.minutes = 60;
      this.pins = [];
      this.history = [];
      this.enteredAt = 0;
      this.elapsed = 0;
      this.sound.load(this.active, this.pool()[0]);
      this.newQueue();
    }
    this.onchange();
    return (
      ids.length + ' tracks ready' + (failed.length ? ' · Could not import ' + failed.join(', ') : '')
    );
  }
  async bringPlaylist(query, mode) {
    const data = await this.request('playlist', { query });
    const id = 'group-' + crypto.randomUUID();
    const normalize = (s) =>
      s
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^\p{L}\p{N}]/gu, '');
    const group = { name: data.name, ids: [] };
    if (mode === 'local') {
      for (const t of this.pool('imports')) {
        if (
          data.tracks.some(
            (v) =>
              normalize(v.title) === normalize(t.title) &&
              (t.artist === 'Local artist' || normalize(v.artist).includes(normalize(t.artist))),
          )
        )
          group.ids.push(t.id);
      }
      if (!group.ids.length)
        throw Error('No local matches. Import your audio as Artist - Title files first.');
    } else group.spotify = data.id;
    this.groups[id] = group;
    write('groups', this.groups);
    this.source = id;
    write('source', id);
    return group.spotify ? 'Spotify playlist selected' : group.ids.length + ' local tracks matched';
  }
  async edit(id, values) {
    const t = this.tracks.find((t) => t.id === id);
    if (t.file) {
      const { src, ...record } = t;
      await storage('put', { ...record, ...values });
    } else write('edits', { ...read('edits', {}), [id]: values });
    Object.assign(t, values);
    this.replan();
  }
  async remove(id) {
    const t = this.tracks.find((t) => t.id === id);
    if (!t?.file) return;
    if (this.sound.decks.some((d) => d.track === t))
      throw Error('Load another set before removing a track on deck.');
    await storage('delete', id);
    URL.revokeObjectURL(t.src);
    this.tracks = this.tracks.filter((v) => v !== t);
    this.pins = this.pins.filter((v) => v !== t);
    for (const [key, g] of Object.entries(this.groups)) {
      g.ids = g.ids.filter((v) => v !== id);
      if (!g.spotify && !g.ids.length) delete this.groups[key];
    }
    if (!this.options[this.source]) this.source = 'demo';
    write('groups', this.groups);
    write('source', this.source);
    this.replan();
  }
  newQueue() {
    if (this.remote || this.mix) return;
    const pool = this.pool();
    let elapsed =
      this.elapsed +
      Math.max(
        0,
        (this.plan.quick
          ? this.enteredAt + 1920 / this.current.bpm
          : this.current.duration - this.plan.fade) - this.position,
      );
    const list = [],
      recent = [...this.history, this.current].filter(Boolean);
    const boost =
      this.boost.after && this.elapsed >= this.boost.until
        ? { until: Infinity, bias: this.boost.after }
        : this.boost;
    for (let i = 0; i < Math.min(6, Math.max(pool.length - 1, 0) + this.pins.length); i++) {
      const options = pool.filter(
        (t) => t !== this.current && !list.includes(t) && !this.pins.includes(t),
      );
      // Use the least recently played alternatives when a small crate cycles.
      const age = (t) => recent.findLastIndex((v) => v.id === t.id);
      const fresh = options.filter((t) => age(t) < 0);
      const available = fresh.length
        ? fresh
        : options
            .sort((a, b) => age(a) - age(b))
            .slice(0, Math.max(1, Math.ceil(options.length * 0.45)));
      const candidate =
        this.pins[i] || select(shuffle(available), this.plan, elapsed, this.memory, recent, boost);
      if (!candidate) break;
      recent.push(candidate);
      list.push(candidate);
      elapsed += this.plan.quick
        ? 1920 / candidate.bpm + this.plan.fade
        : Math.max(1, candidate.duration - this.plan.fade);
    }
    this.queue = list;
    if (this.other.track !== list[0]) this.sound.load(1 - this.active, list[0]);
  }
  replan() {
    if (!this.remote && !this.mix && this.other.audio.paused) this.newQueue();
    this.onchange();
  }
  remember(t, action, ratio = 0) {
    if (!t) return;
    learn(this.memory, t, action, ratio);
    write('taste', this.memory);
  }
  feedback(action) {
    this.remember(this.current, action, this.position / this.current.duration);
    this.replan();
  }
  mark(t) {
    this.recent = [...this.recent.filter((id) => id !== t.id), t.id].slice(-200);
    write('recent', this.recent);
  }
  async request(action, data = {}) {
    if (!local || document.querySelector('meta[name=preview]'))
      throw Error(
        'Spotify Connect needs the local app. Run npm run dj on the computer with your Spotify credentials.',
      );
    const response = await fetch('/bridge/spotify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Relay': 'studio' },
      body: JSON.stringify({ action, ...data }),
    });
    const result = await response.json();
    if (result.error) throw Error(result.error);
    return result;
  }
  async discover(text, style, plan) {
    let queries = style
      ? [
          ...shuffle(style.seeds)
            .slice(0, 3)
            .map((a) => 'artist:' + a),
          'genre:' + style.tag.toLowerCase(),
        ]
      : [text];
    if (style && text.trim() && style.seeds.some((a) => text.toLowerCase().includes(a.toLowerCase()))) {
      const seed = style.seeds.find((a) => text.toLowerCase().includes(a.toLowerCase()));
      queries = [...new Set(['artist:' + seed, ...queries])];
    }
    const playlist = this.groups[plan.source]?.spotify;
    const pool = playlist
      ? (await this.request('playlist', { query: playlist })).tracks
      : await this.request('discover', { queries });
    if (!pool.length) throw Error('No Spotify tracks matched. Try a different artist or style.');
    const next = [];
    while (pool.length && next.length < 60) {
      const top = shuffle(pool)
        .map((t) => {
          const memory = this.memory.items[t.id] || {};
          const familiar = memory.liked || memory.plays;
          return {
            t,
            score:
              (familiar ? 100 - plan.discovery : plan.discovery) +
              Math.random() * 35 +
              (memory.liked ? 12 : 0) -
              (this.recent.slice(-30).includes(t.id) ? 80 : 0) -
              (next.at(-1)?.artist === t.artist ? 120 : 0) +
              (memory.score || 0) * 8,
          };
        })
        .sort((a, b) => b.score - a.score)[0].t;
      pool.splice(pool.indexOf(top), 1);
      if (!next.some((t) => duplicates(t, top))) next.push(top);
    }
    return next;
  }
  async start(text, override = {}) {
    const style = styleFor(text);
    const source = override.source || this.source;
    let patch = {};
    try {
      patch = interpret(text, this.plan, 0, true).patch;
    } catch {}
    const genres = style?.genres || patch.genres || [];
    const plan = {
      ...this.plan,
      nextEffect: requestedEffect(text),
      source,
      genres,
      minutes: source === this.plan.source ? this.plan.minutes : source === 'demo' ? 6 : 60,
      name: style?.name || text.slice(0, 64) || 'Fresh set',
      curve: style?.curve || defaults.curve,
      technique:
        style === styles[0] || style === styles[6]
          ? 'club'
          : style === styles[1] || style === styles[7]
            ? 'melodic'
            : 'balanced',
      ...patch,
      quick: /quick (mix|cuts)|rapid (mix|cuts)|fast cuts/i.test(text),
      ...override,
    };
    if (style && (!patch.genres || patch.genres.length === 1))
      plan.genres = override.genres || style.genres;
    if (source === 'spotify' || this.groups[source]?.spotify) {
      const tracks = await this.discover(text, style, plan);
      await this.request('play', { uris: tracks.map((t) => t.id) });
      this.sound.stop();
      this.remote = true;
      this.online = tracks[0];
      this.queue = tracks.slice(1);
      this.progress = 0;
      this.pollAt = performance.now() + 4000;
    } else {
      const pool = this.pool(source);
      if (!pool.length) throw Error('Import music or choose Demo tracks to begin.');
      await this.sound.enable();
      const matched = pool.filter((t) => terms(t).includes(text.toLowerCase()) && text.length > 1);
      const ranked = shuffle(matched.length ? matched : pool)
        .map((t) => {
          const mem = this.memory.items[t.id];
          const genre = plan.genres.findIndex((g) => t.genre.toLowerCase().includes(g.toLowerCase()));
          return {
            t,
            score:
              (genre === 0 ? 65 : genre > 0 ? 48 : 0) -
              Math.abs(t.energy - plan.curve[0]) * 0.58 +
              Math.random() * 22 -
              (this.recent.slice(-Math.min(4, pool.length - 1)).includes(t.id) ? 32 : 0) +
              (mem?.plays || mem?.liked ? 100 - plan.discovery : plan.discovery) * 0.36 +
              (mem?.liked ? 7 : 0),
          };
        })
        .sort((a, b) => b.score - a.score);
      const first = pool.find((t) => t.id === override.first) || ranked[0].t;
      if (this.remote && this.playing) await this.request('pause');
      this.remote = false;
      this.sound.stop();
      this.active = 0;
      this.enteredAt = 0;
      this.sound.cross(0, true);
      this.sound.load(0, first);
      this.sound.load(1, null);
      if (
        !style &&
        !matched.length &&
        text &&
        text !== 'Fresh set' &&
        !Object.keys(patch).length &&
        !plan.nextEffect
      )
        this.message('Using a fresh local mix. No exact style or track match.');
    }
    this.source = source;
    write('source', source);
    this.plan = plan;
    this.mix = null;
    this.lastEffect = '';
    this.lastMix = null;
    this.measuredLevel = null;
    this.boost = {};
    this.elapsed = 0;
    this.history = [];
    this.pins = (override.order || []).map((id) => this.tracks.find((t) => t.id === id)).filter(Boolean);
    delete this.plan.order;
    delete this.plan.first;
    this.newQueue();
    this.playing = false;
    if (!this.remote) {
      try {
        await this.deck.audio.play();
      } catch (err) {
        this.onchange();
        throw err;
      }
    }
    this.playing = true;
    this.mark(this.current);
    this.lastTick = performance.now();
    this.onchange();
  }
  async play() {
    if (this.playing) return;
    if (this.elapsed >= this.plan.minutes * 60) this.elapsed = 0;
    if (this.remote) await this.request('resume');
    else {
      await this.sound.enable();
      await this.deck.audio.play();
      if (this.mix) await this.other.audio.play();
    }
    this.playing = true;
    this.lastTick = performance.now();
    this.mark(this.current);
    this.onchange();
  }
  async pause() {
    if (this.remote) await this.request('pause');
    else {
      this.playing = false;
      await this.sound.pause();
    }
    this.playing = false;
    this.onchange();
  }
  async repeat() {
    this.feedback('repeat');
    if (this.remote) {
      await this.request('seek', { ms: 0 });
      this.progress = 0;
    } else {
      this.cancelMix();
      this.enteredAt = 0;
      this.deck.audio.currentTime = 0;
    }
    await this.play();
  }
  cancelMix() {
    this.mix = null;
    this.other.audio.pause();
    for (const d of this.sound.decks) d.fx?.reset();
    this.sound.cross(this.active);
  }
  async next(skip = false, instant = false) {
    if (this.remote) {
      await this.request('skip');
      if (skip) this.feedback('skip');
      this.pollAt = performance.now() + 600;
      return;
    }
    if (this.mix) {
      if (this.mix.loading) return;
      this.finishMix();
      return;
    }
    if (!this.other.track) throw Error('Add another track to mix.');
    if (this.startingMix) return;
    this.startingMix = true;
    try {
      await this.beginMix(skip, instant);
    } finally {
      this.startingMix = false;
    }
  }
  async beginMix(skip, instant) {
    await this.sound.enable();
    if (!this.playing && !instant) await this.play();
    const a = this.deck,
      b = this.other;
    const ctx = this.sound.ctx;
    const rate = a.audio.playbackRate;
    const beat = 60 / (a.track.bpm * rate);
    const remaining = (a.track.duration - a.audio.currentTime) / rate;
    const effect = transition(a.track, b.track, this.plan, this.lastEffect, this.target, Math.random, {
      level: this.measuredLevel ?? a.fx.level(),
      stats: this.transitionStats,
      rate,
      remaining: Math.max(0, remaining - beat - 0.12),
    });
    if (skip) effect.duration = Math.min(effect.duration, 1.3);
    if (skip || instant || effect.duration < beat * 3) {
      effect.type = 'Long blend';
      effect.reason = skip ? 'Skipped' : 'Short exit';
    }
    b.audio.playbackRate = effect.match ? (a.track.bpm * rate) / b.track.bpm : 1;
    b.audio.currentTime = effect.cue;
    this.sound.cross(this.active, true);
    const m = (this.mix = { ...effect, skip, progress: 0, loading: true });
    try {
      await b.audio.play();
    } catch (e) {
      if (this.mix !== m) return;
      this.cancelMix();
      throw e;
    }
    if (this.mix !== m) return;
    m.loading = false;
    delete this.plan.nextEffect;
    if (instant || effect.duration < 0.3 || a.audio.ended) {
      this.finishMix();
      return;
    }
    // Start the incoming deck muted, then align its phrase to the next beat
    // using the lead position *after* the browser finished starting playback.
    const now = ctx.currentTime;
    const grid = (a.audio.currentTime - a.track.phase) / rate;
    const wait = skip ? 0.04 : Math.ceil((grid + 0.12) / beat) * beat - grid;
    m.at = now + wait;
    const preRoll = wait * b.audio.playbackRate;
    const incomingBeat = 60 / b.track.bpm;
    const offset = effect.cue - preRoll;
    b.audio.currentTime = Math.max(
      0,
      offset + Math.max(0, Math.ceil(-offset / incomingBeat)) * incomingBeat,
    );
    a.fx.program(m, false);
    b.fx.program(m, true);
    scheduleGains(a.gain.gain, b.gain.gain, m);
    this.onchange();
  }
  finishMix() {
    if (!this.mix) return;
    this.remember(
      this.current,
      this.mix.skip ? 'skip' : 'listen',
      this.position / this.current.duration,
    );
    this.lastEffect = this.mix.type;
    this.lastMix = {
      type: this.mix.type,
      context: this.mix.context,
      from: this.current.title,
      reason: this.mix.reason,
      rated: false,
    };
    this.history.push(this.current);
    this.history = this.history.slice(-200);
    this.active = 1 - this.active;
    this.enteredAt = this.position;
    this.measuredLevel = null;
    this.sound.cross(this.active);
    this.mix = null;
    this.deck.fx.reset();
    this.other.fx.reset();
    this.other.audio.pause();
    if (this.pins[0] === this.current) this.pins.shift();
    this.mark(this.current);
    this.newQueue();
    this.onchange();
  }
  rateMix(liked) {
    if (!this.lastMix || this.lastMix.rated) return;
    rateTransition(this.transitionStats, this.lastMix, liked);
    write('transitions', this.transitionStats);
    this.lastMix.rated = true;
    this.onchange();
  }
  async poll() {
    this.pollAt = performance.now() + 6000;
    const status = await this.request('state');
    if (!this.remote) return;
    if (
      !status.track ||
      (status.track.id !== this.current.id && !this.queue.some((t) => t.id === status.track.id))
    ) {
      this.playing = false;
      this.message('Spotify left this set. Remote control stopped.');
      this.onchange();
      return;
    }
    if (status.track && status.track.id !== this.current.id) {
      this.remember(this.current, 'listen', this.progress / this.current.duration);
      this.history.push(this.current);
      this.online = status.track;
      this.mark(this.current);
      const i = this.queue.findIndex((t) => t.id === this.online.id);
      this.queue = i < 0 ? [] : this.queue.slice(i + 1);
    }
    this.playing = status.playing;
    this.progress = status.position;
    this.onchange();
  }
  failed(e) {
    this.playing = false;
    this.sound.stop();
    this.message(e.message);
    this.onchange();
  }
  tick() {
    const now = performance.now(),
      dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (!this.playing) return;
    if (!this.remote && !this.mix && this.deck.audio.readyState < 2) return;
    this.elapsed += dt;
    if (this.elapsed >= this.plan.minutes * 60) {
      this.playing = false;
      this.pause().catch((e) => this.failed(e));
      this.save();
      this.message('Set complete · saved to Sessions');
      return;
    }
    if (this.remote) {
      this.progress += dt;
      if (now > this.pollAt) this.poll().catch((e) => this.failed(e));
      return;
    }
    const sample = this.deck.fx.level();
    this.measuredLevel = this.measuredLevel == null ? sample : 0.88 * this.measuredLevel + 0.12 * sample;
    if (this.mix) {
      const m = this.mix;
      if (m.loading) return;
      const p = (m.progress = clamp((this.sound.ctx.currentTime - m.at) / m.duration));
      const fade = mixPosition(m.type, p, m.beat, m.duration);
      // Audio automation runs independently. Only mirror the position for the UI.
      this.sound.x = this.active ? 1 - fade : fade;
      if (p >= 1) this.finishMix();
    } else if (this.plan.auto && this.queue.length && !this.pending) {
      const a = this.deck.audio;
      if (a.currentTime >= this.handoff - 0.25 * a.playbackRate) {
        this.pending = true;
        this.next()
          .catch((e) => this.failed(e))
          .finally(() => (this.pending = false));
      }
    }
  }
  steer(text) {
    if (this.remote)
      throw Error('Start a new Spotify set to change styles. Live audio effects require local files.');
    if (/quick (mix|cuts)|rapid (mix|cuts)|fast cuts|full tracks/i.test(text)) {
      this.plan.quick = !/full tracks/i.test(text);
      if (this.plan.quick) this.enteredAt = this.position;
      this.replan();
      return this.plan.quick ? 'Quick cuts · eight bars per track' : 'Full tracks';
    }
    const effect = requestedEffect(text);
    if (effect) {
      if (this.mix) throw Error('Let the current transition finish, then request the next one.');
      this.plan.nextEffect = effect;
      this.replan();
      return 'Next transition · ' + effect;
    }
    const style = styleFor(text);
    let update;
    try {
      update = interpret(text, this.plan, this.elapsed);
    } catch (err) {
      if (!style) throw err;
    }
    if (style) {
      this.plan.genres = style.genres;
      this.plan.technique = style === styles[0] ? 'club' : style === styles[1] ? 'melodic' : 'balanced';
      this.plan.curve = style.curve;
    }
    Object.assign(this.plan, update?.patch);
    if (update?.boost) this.boost = update.boost;
    this.replan();
    return update?.message || 'Now steering toward ' + style.tag;
  }
  enqueue(id) {
    if (this.remote || this.mix) throw Error('Wait for the local mix to finish transitioning.');
    const t = this.tracks.find((t) => t.id === id);
    if (!t || t === this.current) throw Error('Choose another track.');
    this.pins = [t, ...this.pins.filter((x) => x !== t)];
    this.replan();
  }
  save() {
    const order = [...this.history, this.current, ...this.queue].map((t) => t.id);
    this.archive.unshift({
      id: crypto.randomUUID(),
      date: Date.now(),
      plan: structuredClone(this.plan),
      order,
      rating: order.filter((id) => this.memory.items[id]?.liked).length,
    });
    this.archive = this.archive.slice(0, 50);
    write('sessions', this.archive);
    this.onchange();
  }
  async restore(id, fresh = false) {
    const session = this.archive.find((s) => s.id === id);
    if (!session) throw Error('Set not found.');
    const [first, ...order] = session.order;
    if (
      session.plan.source !== 'spotify' &&
      !this.groups[session.plan.source]?.spotify &&
      !this.pool(session.plan.source).length
    )
      throw Error('Import the tracks for this set first.');
    await this.start(session.plan.name, { ...session.plan, ...(fresh ? {} : { first, order }) });
  }
  status() {
    return {
      plan: this.plan,
      playing: this.playing,
      elapsed: this.elapsed,
      energy: this.target,
      transition: this.mix?.type,
      transitionReason: this.mix?.reason,
      lastTransition: this.lastMix,
      mixAt: this.handoff,
      current: compact(this.current),
      position: this.position,
      next: this.queue.map(compact),
      decks: this.remote ? [] : this.sound.decks.map((d) => compact(d.track)),
    };
  }
  async command(name, args) {
    if (name === 'dj_library')
      return {
        sources: this.options,
        tracks: this.tracks
          .filter((t) => terms(t).includes(args.query.toLowerCase()))
          .slice(args.offset, args.offset + 50)
          .map(compact),
      };
    if (name === 'dj_plan') {
      if (this.remote) throw Error('Select a local source for live control.');
      if (args.source && !this.pool(args.source).length) throw Error('Source is empty.');
      Object.assign(this.plan, args);
      if (args.source) {
        this.source = args.source;
        this.pins = [];
      }
      if (!this.playing && this.elapsed === 0) {
        const first = select(shuffle(this.pool()), this.plan, 0, this.memory, []);
        if (first) this.sound.load(this.active, first);
      }
      this.replan();
    }
    if (name === 'dj_sessions') {
      if (!args.restore) return this.archive.map(({ order, ...s }) => s);
      await this.restore(args.restore);
    }
    if (name === 'dj_start') {
      const playlist = Object.entries(this.groups).find(([, g]) =>
        args.text.toLowerCase().includes(g.name.toLowerCase()),
      );
      await this.start(args.text, { source: playlist?.[0] || this.source });
    }
    if (name === 'dj_steer') this.steer(args.text);
    if (name === 'dj_control') {
      const actions = {
        start: () => this.play(),
        pause: () => this.pause(),
        skip: () => this.next(true),
        mix: () => this.next(),
        like_transition: () => this.rateMix(true),
        dislike_transition: () => this.rateMix(false),
        queue: () => this.enqueue(args.id),
        repeat: () => this.repeat(),
        like: () => this.feedback('like'),
        unlike: () => this.feedback('unlike'),
        save: () => this.save(),
        reset: () => this.start(this.plan.name, this.plan),
      };
      await actions[args.action]();
    }
    return this.status();
  }
  bridge() {
    const stream = new EventSource('/bridge/events');
    stream.onmessage = async (e) => {
      const { id, name, args } = JSON.parse(e.data);
      const reply = { id };
      try {
        reply.result = await this.command(name, args);
      } catch (err) {
        reply.error = err.message;
      }
      await fetch('/bridge/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reply),
      });
    };
  }
}
