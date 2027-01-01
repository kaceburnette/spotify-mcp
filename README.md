# Relay DJ · Spotify MCP v4

Start a live mix from a description and a music source. Relay runs in your browser. The mixer works with your own audio files and ten short original instrumentals included for testing. Spotify is optional.

## Run Relay

Use Node.js 20 or newer and a modern browser.

```sh
npm ci
npm run dj
```

Open [Relay](http://127.0.0.1:4174) in one tab. Select **James Hype** for a punchy tech house direction or **ILLENIUM** for melodic bass. Artist names describe broad musical directions. The bundled music consists of original demo cuts with fictional artist labels. The mix order, handoff points and effects are chosen during playback.

For a fast audition press **Quick cuts**. Autopilot waits roughly eight bars after each transition, then starts the next one. Select **Quick cuts** again on Live set to go back to full tracks. You can also say “quick cuts” or “full tracks” in the steering field. Keep the tab active.

1. Select **Import**, name a group “My house music” and select several browser-playable audio files you have permission to use. Include artist names in filenames such as `Artist - Title.mp3`. Each import becomes a selectable source.
2. Try “My house music, James Hype style, 45 minutes, 70% familiar”. The app starts playing without opening a playlist editor or requiring a DJ controller.
3. In **Live set**, try “go harder for 20 minutes then cool down”, “more chops”, “echo out”, “beat roll”, “bass swap”, “smooth blend” or “less vocals”. Transition requests apply to the next handoff. **Mix now** starts one immediately. The Space key pauses or resumes.
4. Use **Set options** to adjust duration, transition length, genres, energy curve and mixing style. The optional mixer exposes controls for each deck, three EQ bands, filter, tempo, cue, sync and a crossfader.
5. Like, replay or skip songs. Relay learns preferences for artists, genres, energy and tempo. Discovery controls how strongly it favors unfamiliar tracks. A small library will repeat once the eligible tracks have played.
6. Save the set to **Sessions**. Replay restores the recorded local track order, including upcoming selections at save time. **Fresh mix** uses the same plan with new choices. Sessions contain references and settings, not recordings.

## How the DJ works

The browser estimates tempo and beat phase from transients, key from chroma profiles, and energy from level and tempo. A worker analyzes imported audio. Correct estimates and add genre and vocal tags in **Library**. The vocal preference relies on tags. Beat matching is approximate and works best with steady electronic music. A tempo gap over 10% disables automatic time matching.

The mixer measures low-frequency drum attacks, checks beat confidence, and adjusts input gain based on the track’s loud passages. It avoids automatic tempo locking when it cannot establish a stable pulse. Reimport files added before this update to compute the extra level and timing information. Use the thumbs under the waveform after a transition to teach the mixer which handoffs work for you. These ratings are separate from track likes. Relay weights similar effects more or less often for the same style, tempo compatibility and energy range. Explicit effect requests take priority.

The selector combines an online preference model with artist spacing, novelty, tempo, harmonic compatibility and a time-varying energy target. The Web Audio mixer schedules fades and effects on the audio clock, reads the waveform and the current output level, looks for a phrase boundary and chooses among six transitions. Filters, a feedback delay, audio-clock gain cuts and equal-power fades operate on the two decks during playback.

The built-in prompt interpreter recognizes a limited vocabulary of styles and directions. For open-ended requests an MCP client can translate a conversation into a structured plan. No external AI account or microphone is required. Keep the tab open and the device awake. Background suspension or audio device changes can interrupt timing. Audio, analysis, preferences and history are local to this browser and origin. Clearing site storage removes them. Imported audio never goes through the MCP server. When using MCP, titles, artists, track attributes and session details can be returned to your client.

## Connect MCP

Start Relay as above, then register the existing stdio server in your MCP client. Claude Code example:

```sh
claude mcp add spotify -- node /absolute/path/to/spotify-mcp/server.js
```

Press Play once in the DJ tab to enable browser audio. Set `DJ_PORT` in both processes if you change the default port of 4174. The local bridge connects to the first tab. Reload your preferred tab if another held the connection. The hosted preview runs the browser mixer only. The legacy HTTP MCP endpoint omits local DJ control.

| Tool | Purpose |
|---|---|
| `dj_library` | List sources and search the local library in pages of 50 |
| `dj_start` | Start a new mix by description or named import |
| `dj_plan` | Set five energy values, genres, minutes, discovery, mixing style, vocal preference, fade duration, quick cuts (`quick`) and autopilot |
| `dj_control` | Start, pause, mix, skip, repeat, like, unlike, rate the last handoff (`like_transition` or `dislike_transition`), queue a local ID, save or restart |
| `dj_steer` | Change the live direction or request an effect |
| `dj_status` | Inspect elapsed time, target energy, live transition, decks and queue |
| `dj_sessions` | List or restore saved sets |

## Optional Spotify Connect

Follow the Spotify setup below and open Spotify on a Premium device. Select **Spotify Connect** as the source to pick tracks from catalog searches. Use **Import → Use a Spotify playlist** with a playlist link or exact name to either match the playlist to previously imported files for mixing or have Spotify play a new selection. Matching uses normalized titles and artist names. Only the first 500 playlists and first 500 items are searched. Access restrictions apply.

Spotify handles its own audio and transitions. Connect mode sends up to 60 selected track URIs to your device and does not download or mix Spotify streams. Existing device settings, manual queue entries, or other controllers can change playback order. A saved Spotify session starts a fresh selection. If mixing on this device, choose the local source instead.

## Spotify MCP tools

The original 49 Spotify tools remain available alongside seven local DJ tools.

### Spotify features

- **Auto vibe detection** — Claude reads your session (what you're working on, energy, time of day) and sets the mood without you asking
- **Track discovery** — searches playlists and tracks for an active mood, or uses personal listening history when no mood is set
- **16 moods** — grind, focus, lock_in, hype, workout, chill, night_drive, and more
- **Full Spotify control** — play, pause, skip, volume, search, queue, liked songs, top tracks, everything
- **Persistent state** — mood and session survive restarts

---

### Spotify requirements

- Node.js 20+ recommended for the authentication helper
- Spotify Premium
- Spotify Developer app (free, 2 min)

---

## Spotify setup

### 1. Clone and install

```bash
git clone https://github.com/kaceburnette/spotify-mcp.git
cd spotify-mcp
npm install
```

### 2. Create a Spotify app

1. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard)
2. Click **Create app**
3. Add redirect URI: `http://127.0.0.1:8888/callback`
4. Copy your **Client ID** and **Client Secret**

### 3. Add credentials

Create `.spotify-config.json` in the project root:

```json
{
  "clientId": "YOUR_CLIENT_ID",
  "clientSecret": "YOUR_CLIENT_SECRET"
}
```

### 4. Authenticate

```bash
node auth-setup.js
```

Browser opens → click Agree → done. One-time setup.

### 5. Add to Claude Code

```bash
claude mcp add spotify -- node /absolute/path/to/spotify-mcp/server.js
```

---

## Auto vibe setup

Add this to your `~/.claude/CLAUDE.md`:

```markdown
# Spotify
- At session start, call `detect_vibe` with context: what you're working on, energy level, time of day.
- When the vibe shifts significantly, call `detect_vibe` again.
- Never ask permission — just set the mood and play.
- When the user names an artist, venue, or scene, search by name and play. No narration.
```

---

## Playback and queue behavior

- `detect_vibe` accepts `auto_apply: false` to preview a recommendation. When applying a mood, both mood tools wait for Spotify to accept playback before saving it. A failed request returns an MCP error.
- Starting a track or mood leaves manually queued items alone. The server excludes the opener and visible queued tracks from automatic refills. Only successful additions count toward `tracksQueued`.
- Spotify's [player API](https://developer.spotify.com/personal/documentation/web-api/reference/get-queue) has no clear operation. **Calling `clear_queue` changes playback.** It skips up to 50 items, which can include album and playlist tracks. It reports success only after Spotify returns an empty queue. It pauses refills in this server process until the next successful `play`, `next_track` or mood start.
- [Spotify-owned editorial playlists](https://developer.spotify.com/personal/documentation/web-api/reference/get-playlists-items) may appear in search but return 404 for their contents. Mood discovery tries other playlists and falls back to track search.
- Pass `best_match: true` to `search` to put [Spotify's best match](https://developer.spotify.com/personal/documentation/web-api/reference/search) first. The default keeps the usual result order.

## Moods

| Mood | Energy | Sounds like |
|---|---|---|
| `grind` | high | dark electronic, coding beats |
| `focus` | medium | lo-fi, ambient, deep work |
| `lock_in` | high | techno, drum & bass |
| `hype` | high | rap, trap, high energy |
| `workout` | max | phonk, hard trap |
| `confident` | high | power rap |
| `creative` | medium | film scores, flow state ambient |
| `chill` | low | jazz, chillhop |
| `relax` | low | soft piano, ambient |
| `wind_down` | min | ambient, soft piano |
| `night_drive` | medium | darksynth, cyberpunk |
| `in_my_feels` | low | emotional R&B, indie |
| `sad` | low | sad indie |
| `angry` | max | metal, hard rap |
| `background` | min | classical, cafe ambient |
| `pump_up` | high | motivational hip hop |

---

## Spotify tool reference

### Mood & Vibe
| Tool | What it does |
|---|---|
| `detect_vibe` | Read session context → pick mood → queue tracks → play |
| `set_mood` | Manually set mood by name |
| `get_mood` | Current mood, queue depth, session stats |
| `identify_track_vibe` | Get track metadata (artist, genres, era) so Claude can mood-match it |
| `clear_session` | Reset seen tracks, start fresh |

### DJ Sets & Playlists
| Tool | What it does |
|---|---|
| `build_set` | Curate a single playlist from a track list (Claude picks tracks, this saves them) |
| `build_arc` | Multi-mood playlist with energy progression (chill → focus → grind) |
| `create_playlist` | Make a new playlist |
| `add_to_playlist` | Add tracks to a playlist |
| `remove_from_playlist` | Remove specific tracks |
| `clear_playlist` | Remove all tracks (keeps playlist) |
| `delete_playlist` | Remove a playlist from your library |
| `get_playlists` | Your playlists |
| `get_playlist_tracks` | Tracks in a playlist |

### Playback
| Tool | What it does |
|---|---|
| `play` | Play/resume. Pass a URI or leave empty to resume |
| `pause` | Pause |
| `next_track` | Skip. Tracks skipped under 30s twice get auto-blacklisted |
| `previous_track` | Go back |
| `set_volume` | 0–100 |
| `fade_volume` | Smooth volume transition over N seconds |
| `toggle_shuffle` | On/off |
| `set_repeat` | off / track / context |
| `seek` | Jump to position in seconds |
| `get_current_track` | What's playing |
| `get_queue` | What's coming up |
| `add_to_queue` | Queue a specific track |
| `queue_many` | Queue up to 100 tracks in one call |
| `clear_queue` | Skip upcoming items and verify the queue is empty |

### Sleep Timer
| Tool | What it does |
|---|---|
| `set_sleep_timer` | Auto-pause after N minutes (off by default) |
| `cancel_sleep_timer` | Cancel pending timer |
| `get_sleep_timer` | Check time remaining |

### Devices
| Tool | What it does |
|---|---|
| `get_devices` | Available playback devices |
| `transfer_playback` | Switch device |
| `wake_spotify` | Launch the Spotify app locally if it isn't running (auto-fires on cold start) |

### Search & Library
| Tool | What it does |
|---|---|
| `search` | Search tracks, artists, albums, playlists. Optional `year_min`/`year_max` filter |
| `get_saved_tracks` | Liked songs |
| `save_track` | Like a track |
| `remove_saved_track` | Unlike a track |
| `get_top_tracks` | Your top tracks |
| `get_top_artists` | Your top artists |
| `get_recently_played` | Recent history |
| `get_artist` | Artist info, matching tracks and albums |
| `get_album` | Album details + tracklist |

### Audiobooks & Podcasts
| Tool | What it does |
|---|---|
| `search_audiobook` | Find audiobooks by title or author |
| `get_audiobook` | Details + chapter list |
| `search_podcast` | Find podcasts by name |
| `get_podcast_episodes` | Recent episodes for a show |

### Prefs
| Tool | What it does |
|---|---|
| `get_prefs` | View preferences |
| `update_prefs` | Change startup song, mood, blacklists, custom moods |

---

## Troubleshooting

**"No active device found"** — Open Spotify, play anything for a second, pause it. That wakes the device.

**"No tokens found"** — Run `node auth-setup.js` again.

**403 on playlist tools** — Check playlist access and edit permissions. If the app lacks the required scopes, re-run `node auth-setup.js`.

**429 from Spotify** — Wait for the reported retry interval before trying again. [Personal tier quotas](https://developer.spotify.com/personal/documentation/web-api/concepts/rate-limits-personal) are shared across a developer’s apps.

## Tests

Run `npm ci` and `npm test`. The tests exercise the mixer planner, signal analysis, feedback model, local bridge, and MCP SDK with simulated Spotify responses and temporary configuration. They do not require a Spotify account.

---

## License

MIT
