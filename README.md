# spotify-mcp

Tell Claude your vibe. It plays the music.

49 tools. Auto vibe detection, cold-start auto-launch, smart queue management, DJ set builder, sleep timer, audiobooks & podcasts. Built for Claude Code.

---

## Quickstart

Tell Claude:

> *"Set up this repo for me: github.com/kaceburnette/spotify-mcp"*

Claude handles everything. The only manual step is creating a free Spotify developer app — Claude will tell you exactly what to do.

---

## What it does

- **Auto vibe detection** — Claude reads your session (what you're working on, energy, time of day) and sets the mood without you asking
- **Track discovery** — searches playlists and tracks for an active mood, or uses personal listening history when no mood is set
- **16 moods** — grind, focus, lock_in, hype, workout, chill, night_drive, and more
- **Full Spotify control** — play, pause, skip, volume, search, queue, liked songs, top tracks, everything
- **Persistent state** — mood and session survive restarts

---

## Requirements

- Node.js 20+ recommended for the authentication helper
- Spotify Premium
- Spotify Developer app (free, 2 min)

---

## Setup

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

## All tools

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

Run `npm ci` and `npm test`. The tests use the MCP SDK with simulated Spotify responses and temporary configuration. They do not require a Spotify account.

---

## License

MIT
