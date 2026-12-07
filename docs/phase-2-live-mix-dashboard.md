# Phase 2: live mix dashboard and manual crossfade

## Goal

Add an in-page monitor that shows the native current track and a manually selected incoming track, their live player states, and their volume levels. It also provides a manual equal-power crossfade control.

## Setup

1. Load this branch as an unpacked extension in Chrome.
2. Open YouTube Music and start a track normally.
3. The **YTM Crossfade** dashboard appears in the bottom-right corner.

## Test

1. Paste a YouTube Music watch URL or its 11-character video ID into the input.
2. Click **Load next track (muted)**. The dashboard should populate the incoming title/artist and show its volume at 0%.
3. Wait for the incoming player to report PLAYING.
4. Choose a fade duration (2–12 seconds).
5. Click **Start crossfade**. Watch the two volume bars move in opposite directions.
6. At completion, the native player is paused and the shadow player remains playing.
7. Click **Cancel / reset** to restore the native player's starting volume and destroy the shadow player.

## Current scope and limitations

- The dashboard is an in-page UI, not a browser toolbar popup.
- Incoming track selection is manual; queue/next-track detection is not implemented.
- The crossfade is manual and uses equal-power volume curves.
- At completion the shadow player keeps playing and the native player is paused. Promoting the shadow player into YouTube Music's native playback/session coordinator is **not implemented**.
- No automatic transitions, queue integration, settings persistence, or Firefox validation yet.
- YouTube Music's internal player factory is undocumented and may change without notice.

## Expected dashboard

- Current/native track title, artist, playback state and live volume.
- Next/shadow track title, artist, playback state and live volume.
- Manual incoming track input.
- Crossfade duration control and start/cancel actions.
