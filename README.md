# YTM Crossfade

Experimental browser extension for prototyping crossfade playback in YouTube Music.

## Development status

- **Phase 0:** MediaSource / SourceBuffer diagnostics.
- **Phase 1:** Verified that a second YouTube Music web player can load and play independently at a controllable volume.
- **Phase 2:** In-page live monitor with automatic queue-driven preload, equal-power crossfade, and native-player handoff (experimental).

## Run

Load this directory as an unpacked extension in Chrome, open YouTube Music, and use the dashboard near the top-right corner, or toggle it from the extension toolbar icon. Follow the [Phase 2 test plan](docs/phase-2-live-mix-dashboard.md).

The dashboard monitors the native current track and automatically reads the next item from YouTube Music's queue. It preloads the next track silently, rewinds the shadow player to 0:00 when the fade begins, scales both sides to the outgoing track's starting volume, and waits for YTM's own queue transition before handing playback back to the native player. Manual track changes cancel pending fades and dispose of stale shadow players. This depends on undocumented YouTube Music internals and needs browser validation.
