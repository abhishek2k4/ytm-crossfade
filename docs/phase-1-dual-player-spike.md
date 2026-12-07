# Phase 1: hidden YouTube Music player spike

## Goal

Verify whether YouTube Music's own web player factory can create a second independent player in the same page, load a track, and play it while the native player continues playing.

This is an opt-in experiment. The hidden player starts muted and stays muted unless the tester explicitly changes its volume from DevTools.

## Setup

1. Load this branch as an unpacked extension in Chrome.
2. Open YouTube Music and start a track on the native player.
3. Open DevTools Console and enable Verbose/Info messages if needed.
4. Confirm the `[YTM Crossfade Player Probe] api-ready` message appears.

## Test

1. Pick a normal YouTube Music video ID for a different track.
2. Run:
   ```js
   await window.__ytmCrossfadePlayerProbe.create("VIDEO_ID")
   ```
3. Inspect:
   ```js
   window.__ytmCrossfadePlayerProbe.state()
   ```
4. Start the second player while it remains muted:
   ```js
   window.__ytmCrossfadePlayerProbe.playMuted()
   ```
5. Confirm the native player continues playing and the hidden player's `currentTime` advances independently.
6. Only if the muted test succeeds and you are ready to hear both sources, set a low volume:
   ```js
   window.__ytmCrossfadePlayerProbe.setVolume(10)
   ```
7. Verify the second track is audible while the native track remains audible.
8. Clean up:
   ```js
   window.__ytmCrossfadePlayerProbe.destroy()
   ```

## What success looks like

- The factory creates a second `#movie_player` under the hidden host.
- The second player reports the requested video ID.
- Its playback time advances independently while the native player continues.
- Both players can produce audio simultaneously when the second player's volume is explicitly raised.
- Destroying the shadow player leaves the native player working normally.

## What failure looks like

- The factory/config is unavailable.
- The player never appears or cannot load the requested track.
- The second player controls the native player instead of being independent.
- It cannot play while the native player is active.
- Its audio is silent even after volume is raised, or changing its volume affects the native player.

## Safety and limitations

- The second player is initially muted. Do not raise its volume until you are ready to test overlapping audio.
- This experiment does not implement automatic crossfade, queue detection, player handoff, or Firefox support.
- YouTube Music's internal player factory is undocumented and may change without notice.
- A successful second player does not yet prove we can safely promote it to become YouTube Music's primary player.
