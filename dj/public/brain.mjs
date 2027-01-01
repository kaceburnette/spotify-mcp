export const clamp = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n));
export const presets = {
  'Night drive': [42, 62, 71, 89, 46],
  'Slow burn': [24, 37, 61, 77, 94],
  'Peak time': [70, 84, 96, 92, 81],
  'Wind down': [62, 51, 43, 34, 23],
};
export const defaults = {
  name: 'After Hours',
  minutes: 30,
  discovery: 35,
  fade: 8,
  curve: presets['Night drive'],
  genres: [],
  vocals: 'any',
  auto: true,
  source: 'all',
};
export function energy(plan, seconds) {
  const pos = clamp(seconds / (plan.minutes * 60)) * (plan.curve.length - 1);
  const index = Math.floor(pos);
  const a = plan.curve[index],
    b = plan.curve[index + 1] ?? a;
  return Math.round(a + (pos - index) * (b - a));
}
export const keys = 'C C# D D# E F F# G G# A A# B'.split(' ');
export function harmonic(a, b) {
  if (!a || !b) return 0;
  const major = (k) => (keys.indexOf(k.replace(/m$/, '')) + (k.endsWith('m') ? 3 : 0)) % 12;
  return [0, 5, 7].includes((major(a) - major(b) + 12) % 12) ? 1 : 0;
}

// Online linear preference model. Keep explicit track ratings separate from
// preferences learned for artists, tempo ranges, genres and energy levels.
function features(t) {
  return [
    'artist:' + t.artist.toLowerCase(),
    'genre:' + (t.genre || '').toLowerCase(),
    'bpm:' + Math.round(t.bpm / 8),
    'energy:' + Math.floor(t.energy / 20),
    'vocals:' + t.vocals,
  ];
}
export function learn(memory, t, action, ratio = 0) {
  const rec = (memory.items[t.id] ??= { plays: 0, skips: 0, liked: false, score: 0 });
  let reward;
  if (action === 'like' || action === 'unlike') {
    if (rec.liked === (action === 'like')) return;
    rec.liked = action === 'like';
    reward = rec.liked ? 1 : -1;
  } else {
    rec.plays++;
    if (action === 'skip') rec.skips++;
    reward =
      action === 'repeat' ? 0.8 : action === 'skip' && ratio < 0.5 ? -0.9 : clamp(ratio) * 0.7 - 0.28;
    rec.score = clamp(rec.score + reward, -3, 3);
  }
  const f = features(t);
  const predicted = Math.tanh(f.reduce((s, k) => s + (memory.weights[k] || 0), 0));
  for (const key of f)
    memory.weights[key] = clamp((memory.weights[key] || 0) + 0.09 * (reward - predicted), -1, 1);
}
export function select(pool, plan, seconds, memory, recent, commands = {}) {
  const last = recent.at(-1);
  const active = seconds < commands.until;
  const target = clamp(energy(plan, seconds) + (active ? commands.bias : 0), 0, 100);
  const stage = Math.min(
    plan.genres.length - 1,
    Math.floor((seconds / (plan.minutes * 60)) * plan.genres.length),
  );
  const genre = plan.genres[stage]?.toLowerCase();
  const wantNew = plan.discovery / 100;
  const tried = new Set(recent.slice(-Math.min(12, Math.max(0, pool.length - 1))).map((t) => t.id));
  const fresh = pool.filter((t) => !tried.has(t.id));
  const eligible = fresh.length ? fresh : pool.filter((t) => t !== last);
  const other = eligible.filter((t) => t.artist.toLowerCase() !== last?.artist.toLowerCase());
  const choice = other.length ? other : eligible;
  let best,
    high = -Infinity;
  for (const t of choice) {
    const record = memory.items[t.id] || {};
    const known = record.liked || record.plays > 0;
    const preference = Math.tanh(features(t).reduce((s, k) => s + (memory.weights[k] || 0), 0));
    const similarTempo = last ? clamp(1 - Math.abs(t.bpm - last.bpm) / 16) : 0;
    const score =
      Math.random() * 9 -
      Math.abs(t.energy - target) * 1.15 +
      12 * similarTempo +
      8 * harmonic(last?.key, t.key) +
      12 * preference +
      (record.score || 0) * 4 +
      (record.liked ? 8 : 0) +
      43 * (known ? 1 - wantNew : wantNew) +
      (genre && (t.genre || '').toLowerCase().includes(genre) ? 60 : 0) -
      (plan.vocals === 'less' && t.vocals === 'yes' ? 55 : 0) -
      (recent.slice(-3).some((r) => r.artist === t.artist) ? 8 : 0);
    if (score > high) {
      high = score;
      best = t;
    }
  }
  return best;
}

export function interpret(text, plan, now, opening = false) {
  const q = text.toLowerCase().trim();
  const patch = {},
    responses = [];
  const duration = q.match(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h\b|minutes?|mins?|m\b)/);
  const minutes = duration
    ? clamp(Number(duration[1]) * (duration[2][0] === 'h' ? 60 : 1), 1, 360)
    : null;
  const bias = /harder|more energy|turn (it )?up|pump|faster|hype/.test(q)
    ? 24
    : /cool|softer|slow|chill|down|relax/.test(q)
      ? -24
      : 0;
  const discovery = q.match(/(\d+)\s*%?\s*(new|discovery|fresh|familiar|favorites)/);
  if (discovery || /more (new|familiar)|surprise me/.test(q)) {
    patch.discovery = discovery
      ? clamp(
          /familiar|favorites/.test(discovery[2]) ? 100 - Number(discovery[1]) : Number(discovery[1]),
          0,
          100,
        )
      : q.includes('familiar')
        ? 10
        : 90;
    responses.push(patch.discovery + '% discovery');
  }
  if (/less vocal|no vocal|instrumental|more vocal|allow vocal/.test(q)) {
    patch.vocals = /more vocal|allow vocal/.test(q) ? 'any' : 'less';
    responses.push(patch.vocals === 'less' ? 'Favoring instrumentals' : 'Vocals welcome');
  }
  const genres = q.match(
    /melodic house|tech house|deep house|afro house|chill house|house|techno|trance|ambient|disco|drum and bass|hip hop|garage|electro|dubstep|jazz|pop|rock/g,
  );
  if (genres) {
    patch.genres = genres;
    responses.push(genres.join(' → '));
  }
  if (/peak|build|ramp|wind down|then cool/.test(q)) {
    patch.curve = /then cool|peak.*(down|chill|ambient)/.test(q)
      ? [55, 78, 96, 65, 26]
      : /wind down/.test(q)
        ? presets['Wind down']
        : /peak/.test(q)
          ? presets['Peak time']
          : presets['Slow burn'];
    responses.push('Energy curve updated');
  }
  if (minutes && (opening || !bias || /set|session|mix for|start with/.test(q))) {
    patch.minutes = minutes;
    responses.push(minutes + ' minute set');
  }
  let boost;
  if (bias && !patch.minutes) {
    const length = minutes || 5;
    boost = { bias, until: now + length * 60 };
    responses.push((bias > 0 ? 'Higher' : 'Lower') + ' energy for ' + length + ' min');
    if (/then cool|then slow|then chill/.test(q)) {
      boost.after = -24;
      responses.push('Cooling down afterward');
    }
  }
  if (!responses.length)
    throw Error('Try “go harder”, “less vocals”, “30% discovery” or “deep house then techno”.');
  return { patch, boost, message: responses.join(' · ') };
}
