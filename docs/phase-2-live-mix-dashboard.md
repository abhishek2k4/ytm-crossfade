# Phase 2: automatic queue-driven crossfade

## Goal

Automatically detect the next track in YouTube Music's current queue, preload it in a second muted YouTube Music player, crossfade near the end of the current track, then advance the native queue and hand playback back to YTM's native player.

## Setup

1. Reload the unpacked extension in Chrome.
2. Hard-refresh YouTube Music.
3. Start playback and ensure a queue is available in YouTube Music.
4. Keep the dashboard open. No track ID or manual crossfade action is required.

## Automatic behavior

- Reads the selected queue index and the following queue item from YTM's page queue store.
- Creates a second YTM player for that queue item and starts it muted.
- Monitors the native player's remaining duration.
- Starts the equal-power fade when remaining time is within the configured fade duration.
- Advances the native YTM queue after the outgoing track has faded.
- Waits for the native player to load the same incoming video, aligns playback time, and fades the shadow player out.

## Important limitations

- This relies on undocumented YTM DOM/store/player internals and may break when YouTube changes them.
- Queue detection intentionally does nothing if it cannot confidently read the next queue item. It does not guess from recommendations.
- This version targets the explicit queue item after the selected item; automix/recommendation continuation is not included.
- Native handoff is best-effort. If YTM does not advance to the expected video, the dashboard reports a timeout and leaves the shadow player active rather than silently destroying the audible player.
- Autoplay restrictions, ads, unavailable tracks, repeat/shuffle behavior, and queue mutations during a fade may interrupt automation.
- The shadow player remains actively buffered at zero volume and is rewound to 0:00 immediately before each fade. During native handoff, the extension waits for the native media clock to reach the shadow player's live position and confirm stable playback before starting a short equal-power volume overlap. The extension does not call `nextVideo()`; it waits for YouTube Music to advance its own queue, avoiding a double-advance. If native handoff does not reach the expected track, the shadow player remains the audible source and automation pauses rather than destroying it.
- The browser implementation has not been validated across Chrome versions or Firefox yet.

## Dashboard

The dashboard displays current/native and next/shadow track titles, playback states, and live volume levels. It opens near the top-right, can be dragged by its header, minimised, or hidden. Click the extension toolbar icon to toggle it. During handoff, the native player seeks forward to the shadow player's current playback position; the shadow player is not rewound to the start.
