import { Session } from './session.mjs';
import { styles } from './styles.mjs';
import { keys, clamp, presets } from './brain.mjs';
import { read, write } from './library.mjs';

const dj = new Session();
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  );
const icon = (name, n = 18) =>
  `<svg class="ico" aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24"><use href="/icons.svg#${name}"/></svg>`;
const btn = (action, symbol, label, cls = '', id = '', n = 18) =>
  `<button data-a="${action}" data-id="${esc(id)}" aria-label="${label}" title="${label}" class="icon ${cls}">${icon(symbol, n)}</button>`;
const time = (s) =>
  Math.floor(Math.max(0, s) / 60) + ':' + String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0');
const art = (t) => `/art/${t?.art ?? 0}.jpg`;
const trackName = (t) =>
  `<div class="trackname"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div>`;
const select = (list, val) =>
  Object.entries(list)
    .map(([k, v]) => `<option value="${esc(k)}" ${k === val ? 'selected' : ''}>${esc(v)}</option>`)
    .join('');
const range = (id, label, val, min = 0, max = 100, step = 1) =>
  `<input type="range" aria-label="${label}" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" style="--pct:${(100 * (val - min)) / (max - min)}%">`;
const tabs = {
  home: ['compass', 'Discover'],
  live: ['audio-lines', 'Live set'],
  music: ['library', 'Library'],
  history: ['history', 'Sessions'],
};
let page = 'home',
  slide = 0,
  toastTimer,
  busy = false,
  filter = '',
  libraryMode = 'all';
const channel = ['Deck A', 'Deck B'];
const dialog = $('modal');
function notify(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}
function modal(title, html) {
  dialog.innerHTML = `<div class="row between"><h2>${title}</h2>${btn('close', 'x', 'Close')}</div>${html}`;
  if (!dialog.open) dialog.showModal();
}
function close() {
  dialog.close();
}
function navigate(next) {
  page = next;
  render();
  window.scrollTo(0, 0);
}
const hero = () => `<section class="hero">
  <div class="eyebrow">${icon('audio-lines', 19)} AI DJ</div>
  <h1>What’s the vibe?</h1>
  <p>Describe your night. Get a fresh mix, built live.</p>
  <form id="prompt" class="prompt">
    ${icon('sparkles', 21)}<input name="vibe" aria-label="Describe your mix" placeholder="${innerWidth < 560 ? 'My house mix, James Hype style' : 'A James Hype-style night with my house tracks…'}" maxlength="280" autocomplete="off" required>
    <button class="send" aria-label="Start mix">${icon('arrow-up', 22)}</button>
  </form>
  <div class="row chips">
   <button data-a="quick">${icon('audio-lines', 14)}Quick cuts</button>
   ${['James Hype', 'ILLENIUM', 'Ibiza sunset', 'Surprise me'].map((s, i) => `<button data-a="seed" data-id="${s}">${i === 3 ? icon('shuffle', 14) : ''}${s}</button>`).join('')}
  </div>
</section>
<div class="sectionhead"><h2>Instant mixes</h2><div class="row">${btn('back', 'chevron-left', 'Previous styles', 'round')}${btn('forward', 'chevron-right', 'More styles', 'round')}</div></div>
<div class="cards">${Array.from({ length: 5 }, (_, i) => {
  const j = (slide + i) % styles.length,
    s = styles[j];
  return `<button class="card" data-a="style" data-id="${j}"><div class="cover" style="background-image:url('/art/${j}.jpg')"><span>${icon('play', 17)}</span></div><strong>${s.name}</strong><small>${s.tag}</small></button>`;
}).join('')}</div>`;
function rows(items, editing = false) {
  return items
    .map(
      (t, i) => `<div class="trackrow">
   <span class="num">${i + 1}</span><img src="${art(t)}" alt="">${trackName(t)}
   ${t.bpm ? `<small class="meta">${t.bpm} BPM</small><small class="key">${esc(t.key)}</small>` : ''}
   <small>${time(t.duration)}</small>
   ${editing ? btn('edit', 'sliders-horizontal', 'Edit track', '', t.id) + btn('track', 'play', 'Play track', '', t.id) : ''}
   ${!dj.remote ? btn('queue', 'list-plus', 'Play next', '', t.id) : ''}
  </div>`,
    )
    .join('');
}
function plot() {
  const points = dj.plan.curve.map((v, i) => [i * 100, 94 - 0.84 * v]);
  const path = points
    .map(([x, y], i) => (i ? `C ${x - 50} ${points[i - 1][1]} ${x - 50} ${y} ${x} ${y}` : `M0 ${y}`))
    .join(' ');
  return `<svg class="plot" viewBox="0 0 400 100" preserveAspectRatio="none">
 <defs><linearGradient id="heat" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#ff5a36" stop-opacity=".4"/><stop offset="100%" stop-color="#ff5a36" stop-opacity="0"/></linearGradient></defs>
 <path d="${path} L400 100 L0 100 Z" fill="url(#heat)"/><path d="${path}" fill="none" stroke="coral" stroke-width="2"/>
 ${points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#ff6648"/>`).join('')}
 <path id="cursor" d="M0 0 V100" stroke="white" opacity=".65" stroke-dasharray="4 3"/></svg>`;
}
function live() {
  const t = dj.current,
    p = dj.plan;
  return `<div class="sectionhead"><h2>${esc(p.name)}</h2><div class="row">
 ${!dj.remote ? btn('mixer', 'sliders-vertical', 'Open mixer', 'outline') + btn('plan', 'settings-2', 'Set options', 'outline') : ''}
 <button class="outline" data-a="save">${icon('bookmark')}Save set</button></div></div>
 <div class="grid">
 <section class="panel now"><div class="row between"><div class="eyebrow">${icon('radio')} ${dj.playing ? 'On air' : 'Paused'}</div><small id="elapsed"></small></div>
 <div class="nowtrack"><img src="${art(t)}" alt=""><div><h2>${esc(t.title)}</h2><p>${esc(t.artist)}</p>
 <small>${dj.remote ? `<a target="_blank" rel="noopener" href="https://open.spotify.com/track/${esc(t.id.split(':').pop())}">Open in Spotify ↗</a>` : `${t.bpm} BPM · ${esc(t.key)} · ${esc(t.genre)}`}</small></div></div>
 ${
   dj.remote
     ? '<p>Spotify Connect handles playback and transitions on your device.</p>'
     : `<canvas id="wave" height="86" width="1100" title="Click to seek"></canvas>
 <div class="row between"><small id="transition">${dj.mix ? 'Mixing · ' + dj.mix.type : dj.plan.nextEffect ? 'Next · ' + dj.plan.nextEffect : dj.lastEffect ? 'Last transition · ' + dj.lastEffect : 'Ready to mix'}</small>
 <button data-a="mix" class="hot">${icon('blend')} ${dj.mix ? 'Finish mix' : 'Mix now'}</button></div>
 <div class="handoff">
 ${
   dj.mix
     ? `<div class="row between"><small>${esc(dj.mix.reason)} → ${esc(dj.other.track?.title)}</small><small id="mixProgress"></small></div><progress max="1" value="0" id="mixBar"></progress>`
     : dj.lastMix
       ? `<div class="row between"><small>Last mix · ${esc(dj.lastMix.type)}</small>
 ${dj.lastMix.rated ? '<small>Feedback saved</small>' : `<div class="row">${btn('rate', 'thumbs-up', 'More transitions like this', 'round', 'up')}${btn('rate', 'thumbs-down', 'Fewer transitions like this', 'round', 'down')}</div>`}</div>`
       : dj.other.track
         ? '<small>Autopilot chooses each transition as you listen.</small>'
         : '<small>Add at least two tracks to hear a transition.</small>'
 }
 </div>`
 }
 </section>
 <section class="panel"><div class="row between"><h3>${icon('sparkles')} AI DJ</h3>${dj.remote ? 'Spotify Connect' : `<button data-a="auto" class="row auto">Autopilot <span class="toggle ${p.auto ? 'on' : ''}"></span></button>`}</div>
 ${
   dj.remote
     ? '<p>Start a new set from Discover to change the music. Use local audio to enable live effects.</p><button class="outline" data-a="home">Discover</button>'
     : `
 <div class="row between stats"><small>Energy curve</small><small id="target"></small></div>
 ${plot()}<div class="row between"><small>Familiar</small><small id="discoverVal">${p.discovery}% discovery</small></div>
 ${range('discovery', 'Discovery', p.discovery)}
 <form id="steer" class="prompt mini"><input name="direction" placeholder="Try “echo out” or “more chops”…" aria-label="Steer the mix" required><button class="send" aria-label="Apply direction">${icon('arrow-up')}</button></form>
 <div class="row chips"><button data-a="pace" aria-pressed="${!!p.quick}">${icon('audio-lines', 14)}Quick cuts</button>${['Go harder', 'Cool down', 'Less vocals'].map((x) => `<button data-a="steer" data-id="${x}">${x}</button>`).join('')}</div>`
 }
 </section></div>
 <div class="sectionhead"><h2>Up next</h2><small>${esc(dj.options[p.source])}</small></div>
 ${rows(dj.queue.slice(0, 6)) || '<p>Import more tracks or choose a different source.</p>'}`;
}
function libraryRows() {
  const matches = dj
    .pool(libraryMode)
    .filter((t) =>
      (t.artist + ' ' + t.title + ' ' + t.genre).toLowerCase().includes(filter.toLowerCase()),
    );
  return rows(matches, true) || '<p>No matching tracks. Import audio from your device.</p>';
}
function music() {
  return `<div class="sectionhead"><h2>Your library</h2><button class="hot" data-a="import">${icon('plus')}Import tracks</button></div>
 <div class="row search"><input id="filter" type="search" placeholder="Search music" aria-label="Search music" value="${esc(filter)}">
 <select id="libraryMode" aria-label="Library filter">${select(Object.fromEntries(Object.entries(dj.options).filter(([k]) => k !== 'spotify' && !dj.groups[k]?.spotify)), libraryMode)}</select></div>
 <p>Import a playlist as a group of audio files. Adjust estimated BPM, key and vocal tags with the sliders icon.</p>
 <div id="matches">${libraryRows()}</div>`;
}
function history() {
  return (
    `<div class="sectionhead"><h2>Saved sessions</h2></div>` +
    (dj.archive
      .map(
        (s) => `<div class="panel saved row between">
 <div><h3>${esc(s.plan.name)}</h3><small>${new Date(s.date).toLocaleDateString()} · ${s.order.length} tracks · ${s.rating} liked</small></div>
 <div class="row">${btn('delete', 'trash-2', 'Remove saved session', '', s.id)}
 ${s.plan.source === 'spotify' || dj.groups[s.plan.source]?.spotify ? '' : btn('restore', 'play', 'Replay saved order', 'outline', s.id)}
 <button class="outline" data-a="remix" data-id="${s.id}">${icon('shuffle')}Fresh mix</button></div></div>`,
      )
      .join('') ||
      '<section class="panel"><h3>Keep a night you loved</h3><p>Save a live set to revisit the track order or start a new mix with the same direction.</p><button class="hot" data-a="home">Find a vibe</button></section>')
  );
}
function mixer() {
  return `<div class="sectionhead"><h2>Mixer</h2><button data-a="live" class="outline">Back to live set</button></div>
 <div class="grid">${dj.sound.decks
   .map(
     (d, i) => `<div class="panel">
 <div class="row between"><div class="eyebrow">${channel[i]}</div><small id="clock${i}"></small></div>
 ${
   d.track
     ? `<h2>${esc(d.track.title)}</h2><small>${d.track.bpm} BPM · ${esc(d.track.key)}</small>
 <div class="row toolsdeck">${btn('deck', 'play', 'Play or pause deck', 'outline', i)}<button data-a="cue" data-id="${i}" class="outline">Cue</button><button data-a="sync" data-id="${i}" class="outline">Sync</button></div>
 ${['Bass', 'Mid', 'High', 'Filter', 'Tempo'].map((label, j) => `<label class="eq">${label}${range('eq-' + i + '-' + j, label + ' ' + channel[i], j === 4 ? Math.round((d.audio.playbackRate - 1) * 100) : d.eq[j], -12, 12)}<output>${j === 4 ? Math.round((d.audio.playbackRate - 1) * 100) : d.eq[j]}</output></label>`).join('')}`
     : '<p>Queue a track in Library.</p>'
 }</div>`,
   )
   .join('')}</div>
 <div class="panel fader"><div class="row between"><b>A</b>Crossfader<b>B</b></div>${range('cross', 'Crossfader', dj.sound.x * 100)}
 <div class="row between"><button class="outline" data-a="resetfx">Reset EQ</button><button class="hot" data-a="mix">Hand off to ${channel[1 - dj.active]}</button></div></div>`;
}
function player() {
  const t = dj.current,
    liked = dj.memory.items[t.id]?.liked;
  return `<div class="wrap playbar">
 <div class="row info"><button class="row" data-a="live"><img src="${art(t)}" alt="">${trackName(t)}</button>
 ${btn('like', 'heart', liked ? 'Unlike' : 'Like', liked ? 'liked' : '')}</div>
 <div class="transport"><div class="row">
 ${btn('repeat', 'skip-back', 'Replay track', 'solid')}
 ${btn('toggle', dj.playing ? 'pause' : 'play', dj.playing ? 'Pause' : 'Play', 'go solid', '', 20)}
 ${btn('skip', 'skip-forward', 'Skip track', 'solid')}
 </div><div class="scrub"><small id="pos"></small>${range('seek', 'Seek', 0, 0, 100, 0.01)}<small>${time(t.duration)}</small></div></div>
 <div class="row right">${btn('live', 'list-music', 'View queue')}${btn('mute', dj.sound.master ? 'volume-2' : 'volume-x', 'Mute or unmute')}${range('master', 'Volume', dj.sound.master * 100)}</div></div>`;
}
function render() {
  const keep = document.activeElement?.id;
  const draft = document.activeElement?.name === 'direction' ? document.activeElement.value : null;
  $('nav').innerHTML = Object.entries(tabs)
    .map(
      ([id, [sym, label]]) =>
        `<button class="${id === page ? 'selected' : ''}" data-a="${id}">${icon(sym, 17)}${label}</button>`,
    )
    .join('');
  $('source').innerHTML =
    icon('disc-3') + '<span>' + esc(dj.options[dj.source]) + '</span>' + icon('chevron-down', 15);
  $('view').innerHTML = { home: hero, music, history, live, mixer }[page]();
  $('player').innerHTML = player();
  if (keep && $(keep)) $(keep).focus();
  if (draft !== null && $('steer')) {
    $('steer').direction.value = draft;
    $('steer').direction.focus();
  }
  update();
}
function seekLocal(when) {
  if (dj.mix) dj.cancelMix();
  dj.enteredAt = when;
  dj.deck.audio.currentTime = when;
  render();
}
function updateRange(input, value) {
  if (!input || input.matches(':active')) return;
  input.value = value;
  input.style.setProperty('--pct', value + '%');
}
function update() {
  $('pos').textContent = time(dj.position);
  updateRange($('seek'), clamp(dj.position / dj.current.duration) * 100);
  if (page === 'live') {
    $('elapsed').textContent = time(dj.elapsed) + ' / ' + time(dj.plan.minutes * 60);
    if ($('target')) {
      if (dj.mix && $('mixProgress')) {
        $('mixBar').value = dj.mix.progress;
        $('mixProgress').textContent = Math.round(100 * dj.mix.progress) + '%';
      }
      if (dj.handoff && !dj.mix) {
        $('transition').textContent =
          (dj.plan.nextEffect || 'Auto mix') +
          ' in ' +
          time((dj.handoff - dj.position) / dj.deck.audio.playbackRate);
      }
      $('target').textContent = dj.target + '%';
      $('cursor').setAttribute(
        'transform',
        'translate(' + 400 * clamp(dj.elapsed / (dj.plan.minutes * 60)) + ',0)',
      );
      const c = $('wave'),
        ctx = c.getContext('2d');
      ctx.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < 220; i++) {
        const y = dj.current.wave[Math.floor((i / 220) * dj.current.wave.length)] * 0.79;
        ctx.fillStyle = i / 220 < dj.position / dj.current.duration ? '#ff633e' : '#716c77';
        ctx.fillRect(i * 5, 43 - y / 2, 3, Math.max(2, y));
      }
    }
  }
  if (page === 'mixer') {
    updateRange($('cross'), dj.sound.x * 100);
    dj.sound.decks.forEach(
      (d, i) =>
        ($('clock' + i).textContent =
          (d.audio.paused ? 'Paused' : 'Playing') + ' · ' + time(d.audio.currentTime)),
    );
  }
}
async function start(text, opts) {
  if (busy) return;
  busy = true;
  try {
    if (dj.source === 'spotify' || dj.groups[dj.source]?.spotify)
      notify('Finding a fresh selection on Spotify…');
    await dj.start(text, opts);
    if (dj.remote) notify('Spotify Connect · playback started');
    navigate('live');
  } finally {
    busy = false;
  }
}
function importForm() {
  modal(
    'Import a playlist',
    `<form id="upload" class="stack">
  <p>Select audio files from your device. They stay in this browser. Each batch becomes a music source you can DJ by name.</p>
  <label>Playlist name<input name="group" required maxlength="50" placeholder="My house music"></label>
  <label class="files">${icon('folder-open', 24)}Choose tracks<input type="file" name="audio" accept="audio/*,.flac,.m4a,.wav,.mp3,.ogg" multiple required></label>
  <small id="progress">Use files you have the right to mix.</small>
  <button class="hot">Import and analyze</button></form>
  <button class="outline spotify-import" data-a="playlist">${icon('list-music')}Use a Spotify playlist</button>`,
  );
}
function choose() {
  modal(
    'Music source',
    `<div class="stack sources">${Object.entries(dj.options)
      .map(
        ([id, name]) => `
  <button data-a="choose" data-id="${esc(id)}" class="outline ${dj.source === id ? 'chosen' : ''}">${icon(id === 'spotify' ? 'radio' : 'disc-3')}<span>${esc(name)}</span>
   <small>${id === 'spotify' ? 'Local app only' : dj.groups[id]?.spotify ? 'Spotify' : dj.pool(id).length + ' tracks'}</small></button>`,
      )
      .join('')}
  <p>Use local tracks for beat matching and live effects. Spotify Connect finds catalog tracks and controls your Spotify device. Spotify handles its own transitions.</p>
  <button class="hot" data-a="import">${icon('upload')} Import a playlist</button></div>`,
  );
}
function settings() {
  const p = dj.plan;
  modal(
    'Set options',
    `<form class="stack" id="settings">
 <label>Set name<input name="setname" value="${esc(p.name)}" maxlength="64" required></label>
 <div class="row"><label>Duration (min)<input type="number" min="1" max="360" name="minutes" value="${p.minutes}" required></label>
 <label>Transition (sec)<input type="number" min="1" max="20" name="fade" value="${p.fade}" required></label></div>
 <label>Mixing style<select name="technique">${select({ balanced: 'Balanced', club: 'Club · rolls and bass swaps', melodic: 'Melodic · longer blends' }, p.technique)}</select></label>
 <label>Energy direction<select name="curve">${select({ '': 'Keep current', ...Object.fromEntries(Object.keys(presets).map((k) => [k, k])) }, '')}</select></label>
 <label>Genres in order<input name="genres" value="${esc(p.genres.join(', '))}" placeholder="Deep house, techno"></label>
 <label>Vocals<select name="vocals">${select({ any: 'Any', less: 'Favor instrumentals' }, p.vocals)}</select></label>
 <button class="hot">Apply to set</button></form>`,
  );
}
function edit(id) {
  const t = dj.tracks.find((t) => t.id === id);
  const options = keys.flatMap((k) => [k, k + 'm']);
  modal(
    'Track details',
    `<form class="stack" id="edit" data-id="${esc(id)}">
 ${['title', 'artist', 'genre'].map((k) => `<label>${k}<input name="${k}" value="${esc(t[k])}" required maxlength="120"></label>`).join('')}
 <div class="row"><label>BPM<input type="number" name="bpm" step=".01" value="${t.bpm}" min="40" max="240" required></label>
 <label>Key<select name="key">${select(Object.fromEntries(options.map((k) => [k, k])), t.key)}</select></label>
 <label>Energy<input type="number" name="energy" value="${t.energy}" min="0" max="100" required></label></div>
 <label>Vocals<select name="vocals">${select({ unknown: 'Unknown', yes: 'Yes', no: 'Instrumental' }, t.vocals)}</select></label>
 <div class="row between">${t.file ? btn('remove', 'trash-2', 'Remove local file', 'outline', id) : ''}<button class="hot">Save details</button></div></form>`,
  );
}
function report(err) {
  notify(err.message || String(err));
}
async function act(action, id) {
  if (action in tabs) {
    navigate(action);
    return;
  }
  const actions = {
    import: importForm,
    close,
    source: choose,
    playlist: () =>
      modal(
        'Use a Spotify playlist',
        `<form class="stack" id="playlist">
     <p>Requires the local Relay app with a connected Spotify account. Only track details are read. The first 500 tracks are checked.</p>
     <label>Playlist link or exact name<input name="query" required maxlength="250" placeholder="My house music"></label>
     <label>Playback<select name="mode"><option value="local">Live DJ · match my imported files</option><option value="spotify">Spotify Connect · track selection only</option></select></label>
     <button class="hot">Use playlist</button></form>`,
      ),
    plan: settings,
    edit: () => edit(id),
    mixer: () => navigate('mixer'),
    choose: () => {
      if (
        id === 'spotify' &&
        (!['localhost', '127.0.0.1'].includes(location.hostname) ||
          document.querySelector('meta[name=preview]'))
      ) {
        modal(
          'Spotify Connect',
          '<p>For catalog discovery, run <code>npm run dj</code> on the computer with your Spotify MCP credentials. Open the local address and select Spotify Connect there. This preview keeps your credentials off the cloud.</p><button class="outline" data-a="source">Other sources</button>',
        );
        return;
      }
      if (id === 'imports' && !dj.pool(id).length) {
        importForm();
        return;
      }
      dj.source = id;
      write('source', id);
      close();
      navigate('home');
    },
    quick: () => start('Club heat quick cuts', { quick: true }),
    rate: () => dj.rateMix(id === 'up'),
    pace: () => notify(dj.steer(dj.plan.quick ? 'full tracks' : 'quick cuts')),
    seed: () =>
      start(id === 'Surprise me' ? styles[Math.floor(Math.random() * styles.length)].name : id),
    style: () => start(styles[id].name),
    back: () => {
      slide = (slide + styles.length - 1) % styles.length;
      render();
    },
    forward: () => {
      slide = (slide + 1) % styles.length;
      render();
    },
    toggle: () => (dj.playing ? dj.pause() : dj.play()),
    repeat: () => dj.repeat(),
    skip: () => dj.next(true),
    mix: () => dj.next(),
    like: () => dj.feedback(dj.memory.items[dj.current.id]?.liked ? 'unlike' : 'like'),
    mute: async () => {
      const vol = dj.sound.master ? 0 : 0.72;
      dj.sound.volume(vol);
      if (dj.remote) await dj.request('volume', { value: vol * 100 });
      render();
    },
    steer: () => notify(dj.steer(id)),
    auto: () => {
      dj.plan.auto = !dj.plan.auto;
      render();
    },
    save: () => {
      dj.save();
      notify('Set saved in Sessions');
    },
    track: () => start('Fresh set', { first: id, source: libraryMode }),
    queue: () => {
      dj.enqueue(id);
      notify('Queued next');
    },
    remove: async () => {
      if (confirm('Remove this track from Relay on this device?')) {
        await dj.remove(id);
        close();
      }
    },
    restore: async () => {
      await dj.restore(id);
      navigate('live');
    },
    remix: async () => {
      await dj.restore(id, true);
      navigate('live');
    },
    delete: () => {
      if (confirm('Remove this saved set?')) {
        dj.archive = dj.archive.filter((t) => t.id !== id);
        write('sessions', dj.archive);
        render();
      }
    },
    deck: async () => {
      const i = Number(id);
      if (i === dj.active) return dj.playing ? dj.pause() : dj.play();
      await dj.sound.enable();
      const a = dj.sound.decks[i].audio;
      if (a.paused) await a.play();
      else a.pause();
    },
    cue: () => {
      const a = dj.sound.decks[id];
      a.audio.currentTime = a.track.phase;
    },
    sync: () => {
      notify(dj.sound.sync(Number(id)) ? 'Beats aligned' : 'Tempo difference exceeds 10%');
      render();
    },
    resetfx: () => {
      dj.sound.decks.forEach((d, i) => {
        d.audio.playbackRate = 1;
        d.eq.forEach((v, j) => dj.sound.tone(i, j, 0));
      });
      render();
    },
  };
  await actions[action]?.();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]');
  if (b) {
    e.preventDefault();
    act(b.dataset.a, b.dataset.id).catch(report);
  }
  if (e.target.id === 'wave') seekLocal((e.offsetX / e.target.clientWidth) * dj.current.duration);
});
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !dialog.open && !/INPUT|SELECT|BUTTON/.test(e.target.tagName)) {
    e.preventDefault();
    act('toggle').catch(report);
  }
});
document.addEventListener('input', (e) => {
  const t = e.target,
    v = Number(t.value);
  if (t.type === 'range') t.style.setProperty('--pct', (100 * (v - t.min)) / (t.max - t.min) + '%');
  if (t.id === 'master') dj.sound.volume(v / 100);
  if (t.id === 'filter') {
    filter = t.value;
    $('matches').innerHTML = libraryRows();
  }
  if (t.id === 'discovery') $('discoverVal').textContent = v + '% discovery';
  if (t.id === 'cross') {
    if (dj.mix) dj.cancelMix();
    dj.sound.cross(v / 100);
  }
  if (t.id.startsWith('eq-')) {
    const [, i, j] = t.id.split('-').map(Number);
    if (j === 4) dj.sound.decks[i].audio.playbackRate = 1 + v / 100;
    else dj.sound.tone(i, j, v);
    t.nextElementSibling.textContent = v;
  }
});
document.addEventListener('change', (e) => {
  const t = e.target,
    v = Number(t.value);
  if (t.id === 'libraryMode') {
    libraryMode = t.value;
    $('matches').innerHTML = libraryRows();
  }
  if (t.id === 'discovery') {
    dj.plan.discovery = v;
    dj.replan();
  }
  if (t.id === 'master' && dj.remote) dj.request('volume', { value: v }).catch(report);
  if (t.id === 'seek') {
    const when = (v / 100) * dj.current.duration;
    if (dj.remote)
      dj.request('seek', { ms: Math.round(when * 1000) })
        .then(() => (dj.progress = when))
        .catch(report);
    else seekLocal(when);
  }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target,
    f = Object.fromEntries(new FormData(form));
  try {
    if (form.id === 'prompt') {
      const group = Object.entries(dj.groups)
        .sort((a, b) => b[1].name.length - a[1].name.length)
        .find(([, g]) => f.vibe.toLowerCase().includes(g.name.toLowerCase()));
      await start(f.vibe.trim(), group ? { source: group[0] } : {});
    }
    if (form.id === 'steer') {
      notify(dj.steer(f.direction));
      $('steer').reset();
    }
    if (form.id === 'playlist') {
      form.querySelector('.hot').disabled = true;
      const status = await dj.bringPlaylist(f.query, f.mode);
      close();
      navigate('home');
      notify(status);
    }
    if (form.id === 'upload') {
      form.querySelector('.hot').disabled = true;
      const status = await dj.add(form.audio.files, f.group, (n, total, name) => {
        if ($('progress')) $('progress').textContent = 'Analyzing ' + n + ' of ' + total + ' · ' + name;
      });
      close();
      navigate('home');
      notify(status);
    }
    if (form.id === 'edit') {
      f.bpm = Number(f.bpm);
      f.energy = Number(f.energy);
      await dj.edit(form.dataset.id, f);
      close();
    }
    if (form.id === 'settings') {
      Object.assign(dj.plan, {
        name: f.setname,
        minutes: Number(f.minutes),
        fade: Number(f.fade),
        technique: f.technique,
        curve: presets[f.curve] || dj.plan.curve,
        genres: f.genres
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        vocals: f.vocals,
      });
      close();
      dj.replan();
    }
  } catch (err) {
    if (dialog.open) {
      let msg = $('dialogError');
      if (!msg) {
        msg = document.createElement('p');
        msg.id = 'dialogError';
        dialog.append(msg);
      }
      msg.textContent = err.message;
      form.querySelector('.hot').disabled = false;
    } else report(err);
  }
});
document.querySelectorAll('[data-icon]').forEach((i) => (i.outerHTML = icon(i.dataset.icon)));
dj.message = notify;
dj.onchange = () => {
  if (
    page === 'live' ||
    page === 'mixer' ||
    page === 'music' ||
    page === 'history' ||
    !$('prompt') ||
    !$('prompt').vibe.value
  )
    render();
  else $('player').innerHTML = player();
};
render();
dj.init().catch(report);
setInterval(update, 100);
