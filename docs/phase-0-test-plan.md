# Phase 0: YTM playback pipeline inspection

## Goal

Determine whether YouTube Music preloads the next track into its existing MediaSource timeline, and whether the resulting media segments can plausibly be isolated for an independent incoming-track source.

This phase is observational only. The probe must not seek, pause, change volume, modify media buffers, or request media URLs.

## Load in Chrome

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Select **Load unpacked** and choose the repository directory.
4. Open or reload [YouTube Music](https://music.youtube.com/).
5. Open DevTools Console and filter for `[YTM Crossfade Probe]`.

## Run the experiment

1. Start a normal playlist with at least three tracks.
2. Let track A play naturally. Do not seek or skip.
3. Keep the console open until track B begins.
4. Continue playback for at least 15 seconds into track B.
5. Save the console output, including events from before A ends through B's first 15 seconds.
6. Repeat once with a different playlist if practical.

Record the approximate wall-clock moment when track B begins. The probe does not currently read YTM's private queue or track metadata.

## What to inspect

- `mediasource-add-sourcebuffer`: MIME types used by YTM.
- `sourcebuffer-append`: append timing, byte sizes and timestamp offsets.
- `sourcebuffer-updateend`: SourceBuffer buffered ranges.
- `media-event` and `media-snapshot`: media element currentTime, duration and buffered ranges.
- Whether currentTime resets when B begins.
- Whether duration or buffered ranges grow before A ends.

## Important limitations

- Append sizes and timestamps do not identify the song represented by the bytes.
- A single continuous SourceBuffer timeline does not prove that individual track segments can be safely detached and replayed.
- The probe wraps selected native methods to observe calls. It preserves their arguments, receiver, return value and thrown errors, but monkey-patching can still expose compatibility issues.
- No audio extraction, independent playback, network interception, or crossfade is implemented in this phase.

## Exit criteria

Proceed to an isolated MediaSource prototype only after the logs establish a repeatable relationship between track transitions and SourceBuffer appends. If the evidence is ambiguous, improve instrumentation before attempting playback.
