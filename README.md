# YTM Crossfade

Experimental browser extension for prototyping crossfade playback in YouTube Music.

## Development status

- **Phase 0:** MediaSource / SourceBuffer diagnostics.
- **Phase 1:** Verified that a second YouTube Music web player can load and play independently at a controllable volume.
- **Phase 2:** In-page live mix dashboard and manually triggered equal-power crossfade.

## Run

Load this directory as an unpacked extension in Chrome, open YouTube Music, and use the dashboard in the bottom-right corner. Follow the [Phase 2 test plan](docs/phase-2-live-mix-dashboard.md).

The dashboard shows the native current track and a manually loaded incoming track, including their live volume levels. It does not yet detect the YTM queue or hand the shadow player back to YTM's native playback coordinator.
