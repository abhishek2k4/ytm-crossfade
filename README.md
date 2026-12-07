# YTM Crossfade

Experimental browser extension for investigating and prototyping crossfade playback in YouTube Music.

## Development status

The project starts with a diagnostic phase. We will first inspect YouTube Music's MediaSource and SourceBuffer behaviour before attempting independent incoming-track playback.

See the `phase-0/ytm-playback-probe` branch for the initial diagnostic extension.

## Run the diagnostic probe

Load this directory as an unpacked extension in Chrome. Follow the [Phase 0 test plan](docs/phase-0-test-plan.md) and inspect console messages prefixed with `[YTM Crossfade Probe]`.

The probe is observational. It does not implement crossfade or extract audio.
