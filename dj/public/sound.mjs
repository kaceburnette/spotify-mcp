import { effects } from './performance.mjs';
import { clamp } from './brain.mjs';

// Only local files and the bundled original demos enter this graph.
export class Sound {
  constructor() {
    this.decks = [0, 1].map(() => {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.preservesPitch = true;
      return { audio, track: null, eq: [0, 0, 0, 0] };
    });
    this.master = 0.72;
    this.x = 0;
  }
  async enable() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      this.output = ctx.createGain();
      this.output.gain.value = this.master;
      const limiter = (this.limiter = ctx.createDynamicsCompressor());
      limiter.threshold.value = -6;
      limiter.ratio.value = 10;
      limiter.knee.value = 6;
      this.output.connect(limiter).connect(ctx.destination);
      for (const d of this.decks) {
        d.trim = ctx.createGain();
        d.trim.gain.value = d.track?.trim ?? 1;
        let last = ctx.createMediaElementSource(d.audio).connect(d.trim);
        d.filters = ['lowshelf', 'peaking', 'highshelf', 'lowpass'].map((type, i) => {
          const f = ctx.createBiquadFilter();
          f.type = type;
          f.frequency.value = [250, 1200, 5600, 20000][i];
          last = last.connect(f);
          return f;
        });
        d.gain = ctx.createGain();
        d.fx = effects(ctx, last, d.gain);
        d.gain.connect(this.output);
        d.eq.forEach((v, i) => this.tone(this.decks.indexOf(d), i, v));
      }
      this.cross(this.x, true);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }
  tone(side, band, value) {
    const d = this.decks[side];
    d.eq[band] = value;
    if (!d.filters) return;
    const f = d.filters[band];
    if (band === 3) {
      f.type = value > 0 ? 'highpass' : 'lowpass';
      f.frequency.setTargetAtTime(
        value > 0 ? 25 * 2 ** (value * 0.6) : 20000 * 2 ** (value * 0.58),
        this.ctx.currentTime,
        0.02,
      );
    } else f.gain.setTargetAtTime(value, this.ctx.currentTime, 0.02);
  }
  volume(value) {
    this.master = value;
    if (this.ctx) this.output.gain.setTargetAtTime(value, this.ctx.currentTime, 0.02);
  }
  cross(x, instant = false) {
    this.x = clamp(x);
    if (!this.ctx) return;
    for (let i = 0; i < 2; i++) {
      const value = Math.cos(((i ? 1 - this.x : this.x) * Math.PI) / 2);
      const param = this.decks[i].gain.gain;
      param.cancelScheduledValues(this.ctx.currentTime);
      if (instant) param.setValueAtTime(value, this.ctx.currentTime);
      else param.setTargetAtTime(value, this.ctx.currentTime, 0.012);
    }
  }
  load(i, t) {
    const d = this.decks[i];
    d.audio.pause();
    d.fx?.reset();
    d.track = t;
    if (d.trim) d.trim.gain.setValueAtTime(t?.trim ?? 1, this.ctx.currentTime);
    if (t) d.audio.src = t.src;
    else d.audio.removeAttribute('src');
    d.audio.load();
    d.audio.playbackRate = 1;
  }
  async pause() {
    // Freeze gain curves and delays together with the two media transports.
    this.stop();
    if (this.ctx?.state === 'running') await this.ctx.suspend();
  }
  stop() {
    this.decks.forEach((d) => d.audio.pause());
  }
  sync(side) {
    const d = this.decks[side],
      lead = this.decks[1 - side];
    if (!d.track || !lead.track) return false;
    const target = lead.track.bpm * lead.audio.playbackRate;
    const ratio = target / d.track.bpm;
    if (Math.abs(ratio - 1) > 0.1) {
      d.audio.playbackRate = 1;
      return false;
    }
    const phase = (((((lead.audio.currentTime - lead.track.phase) * lead.track.bpm) / 60) % 1) + 1) % 1;
    const beat = 60 / d.track.bpm;
    const nearest = Math.max(0, Math.round((d.audio.currentTime - d.track.phase) / beat - phase));
    d.audio.currentTime = clamp(d.track.phase + (nearest + phase) * beat, 0, d.track.duration);
    d.audio.playbackRate = ratio;
    return true;
  }
}
