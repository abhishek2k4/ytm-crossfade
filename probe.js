(() => {
  "use strict";

  const INSTALL_KEY = "__ytmCrossfadeProbeInstalled";

  if (window[INSTALL_KEY]) return;
  window[INSTALL_KEY] = true;

  const PREFIX = "[YTM Crossfade Probe]";
  const observedMedia = new WeakSet();
  const sourceBufferInfo = new WeakMap();

  function log(event, details = {}) {
    console.debug(PREFIX, event, {
      at: new Date().toISOString(),
      ...details
    });
  }

  function readRanges(ranges) {
    const result = [];

    try {
      for (let i = 0; i < ranges.length; i += 1) {
        result.push({
          start: Number(ranges.start(i).toFixed(3)),
          end: Number(ranges.end(i).toFixed(3))
        });
      }
    } catch (error) {
      return [{ error: String(error) }];
    }

    return result;
  }

  function mediaSnapshot(element) {
    return {
      tagName: element.tagName,
      currentSrc: element.currentSrc || null,
      currentTime: Number.isFinite(element.currentTime)
        ? Number(element.currentTime.toFixed(3))
        : null,
      duration: Number.isFinite(element.duration)
        ? Number(element.duration.toFixed(3))
        : String(element.duration),
      paused: element.paused,
      ended: element.ended,
      readyState: element.readyState,
      networkState: element.networkState,
      playbackRate: element.playbackRate,
      buffered: readRanges(element.buffered),
      seekable: readRanges(element.seekable)
    };
  }

  function observeMediaElement(element) {
    if (observedMedia.has(element)) return;
    observedMedia.add(element);

    const events = [
      "loadedmetadata",
      "durationchange",
      "loadeddata",
      "canplay",
      "progress",
      "playing",
      "pause",
      "seeking",
      "seeked",
      "waiting",
      "stalled",
      "ended",
      "emptied"
    ];

    for (const eventName of events) {
      element.addEventListener(eventName, () => {
        log("media-event", {
          event: eventName,
          media: mediaSnapshot(element)
        });
      });
    }

    log("media-element-found", { media: mediaSnapshot(element) });
  }

  function patchMethod(prototype, methodName, wrapperFactory) {
    if (!prototype) return false;

    const original = prototype[methodName];
    if (typeof original !== "function") return false;

    const marker = `__ytmProbe_${methodName}`;
    if (prototype[marker]) return true;

    const wrapped = wrapperFactory(original);
    Object.defineProperty(prototype, methodName, {
      configurable: true,
      writable: true,
      value: wrapped
    });

    Object.defineProperty(prototype, marker, {
      configurable: false,
      value: true
    });

    return true;
  }

  function patchSourceBufferPrototype(prototype) {
    patchMethod(prototype, "appendBuffer", (original) => function appendBuffer(data) {
      const info = sourceBufferInfo.get(this) || {};
      log("sourcebuffer-append", {
        ...info,
        byteLength: data?.byteLength ?? null,
        timestampOffset: this.timestampOffset,
        appendWindowStart: this.appendWindowStart,
        appendWindowEnd: this.appendWindowEnd,
        updating: this.updating
      });

      return original.apply(this, arguments);
    });

    patchMethod(prototype, "remove", (original) => function remove(start, end) {
      log("sourcebuffer-remove", {
        ...(sourceBufferInfo.get(this) || {}),
        start,
        end
      });

      return original.apply(this, arguments);
    });

    patchMethod(prototype, "abort", (original) => function abort() {
      log("sourcebuffer-abort", sourceBufferInfo.get(this) || {});
      return original.apply(this, arguments);
    });

    patchMethod(prototype, "changeType", (original) => function changeType(type) {
      log("sourcebuffer-change-type", {
        ...(sourceBufferInfo.get(this) || {}),
        type
      });

      return original.apply(this, arguments);
    });
  }

  function patchMediaSourceConstructor(Constructor, label) {
    if (typeof Constructor !== "function" || !Constructor.prototype) return;

    const prototype = Constructor.prototype;

    patchMethod(prototype, "addSourceBuffer", (original) => function addSourceBuffer(mimeType) {
      const sourceBuffer = original.apply(this, arguments);
      const info = {
        sourceType: label,
        mimeType
      };

      sourceBufferInfo.set(sourceBuffer, info);

      log("mediasource-add-sourcebuffer", info);

      sourceBuffer.addEventListener("updateend", () => {
        log("sourcebuffer-updateend", {
          ...info,
          updating: sourceBuffer.updating,
          timestampOffset: sourceBuffer.timestampOffset,
          buffered: readRanges(sourceBuffer.buffered)
        });
      });

      sourceBuffer.addEventListener("error", () => {
        log("sourcebuffer-error", info);
      });

      sourceBuffer.addEventListener("abort", () => {
        log("sourcebuffer-abort-event", info);
      });

      return sourceBuffer;
    });

    patchMethod(prototype, "endOfStream", (original) => function endOfStream(error) {
      log("mediasource-end-of-stream", {
        sourceType: label,
        error: error || null,
        readyState: this.readyState
      });

      return original.apply(this, arguments);
    });

    log("mediasource-hook-ready", { sourceType: label });
  }

  patchSourceBufferPrototype(window.SourceBuffer?.prototype);
  patchMediaSourceConstructor(window.MediaSource, "MediaSource");
  patchMediaSourceConstructor(window.ManagedMediaSource, "ManagedMediaSource");

  function scanMediaElements() {
    document.querySelectorAll("video, audio").forEach(observeMediaElement);
  }

  scanMediaElements();

  const observer = new MutationObserver(scanMediaElements);
  observer.observe(document, { childList: true, subtree: true });

  // Snapshot only; this does not seek, pause, alter gain, or modify media buffers.
  window.setInterval(() => {
    document.querySelectorAll("video, audio").forEach((element) => {
      log("media-snapshot", { media: mediaSnapshot(element) });
    });
  }, 5000);

  log("probe-installed", {
    mediaSourceAvailable: typeof window.MediaSource === "function",
    managedMediaSourceAvailable: typeof window.ManagedMediaSource === "function",
    sourceBufferAvailable: typeof window.SourceBuffer === "function"
  });

  // Experimental Phase 1: create a second YouTube Music web player.
  // This is opt-in and does nothing until invoked from the page console.
  const PLAYER_PROBE_KEY = "__ytmCrossfadePlayerProbe";

  if (!window[PLAYER_PROBE_KEY]) {
    let shadowHost = null;
    let shadowApplication = null;
    let shadowPlayer = null;

    function playerLog(event, details = {}) {
      console.info("[YTM Crossfade Player Probe]", event, {
        at: new Date().toISOString(),
        ...details
      });
    }

    function getPlayerConfig() {
      const configs = window.ytcfg?.get?.("WEB_PLAYER_CONTEXT_CONFIGS");
      return configs?.WEB_PLAYER_CONTEXT_CONFIG_ID_MUSIC_WATCH ?? null;
    }

    function readShadowState() {
      if (!shadowHost || !shadowPlayer) {
        return { created: false };
      }

      const media = Array.from(shadowHost.querySelectorAll("video, audio"));
      let videoData = null;
      let playerState = null;
      let currentTime = null;
      let duration = null;

      try { videoData = shadowPlayer.getVideoData?.() ?? null; } catch {}
      try { playerState = shadowPlayer.getPlayerState?.() ?? null; } catch {}
      try { currentTime = shadowPlayer.getCurrentTime?.() ?? null; } catch {}
      try { duration = shadowPlayer.getDuration?.() ?? null; } catch {}

      return {
        created: true,
        videoData,
        playerState,
        currentTime,
        duration,
        playerMethods: [
          "loadVideoById", "cueVideoById", "playVideo", "pauseVideo",
          "getPlayerState", "getCurrentTime", "getDuration",
          "mute", "unMute", "isMuted", "setVolume", "getVolume"
        ].filter(name => typeof shadowPlayer[name] === "function"),
        media: media.map(element => ({
          tagName: element.tagName,
          paused: element.paused,
          muted: element.muted,
          volume: element.volume,
          currentTime: element.currentTime,
          duration: Number.isFinite(element.duration) ? element.duration : null,
          readyState: element.readyState,
          networkState: element.networkState,
          currentSrc: element.currentSrc || null
        }))
      };
    }

    async function createShadowPlayer(videoId) {
      if (shadowApplication) {
        throw new Error("A shadow player already exists. Call destroy() before creating another.");
      }
      if (typeof videoId !== "string" || !videoId.trim()) {
        throw new Error("Pass a valid YouTube video ID.");
      }

      const create = window.yt?.player?.Application?.create;
      const playerConfig = getPlayerConfig();
      if (typeof create !== "function" || !playerConfig) {
        throw new Error("YouTube Music player factory or Music player config is unavailable.");
      }
      if (!document.body) {
        throw new Error("document.body is not ready. Try again after YouTube Music finishes loading.");
      }

      shadowHost = document.createElement("div");
      shadowHost.id = "ytm-crossfade-shadow-probe";
      shadowHost.setAttribute("aria-hidden", "true");
      shadowHost.style.cssText = [
        "position:fixed",
        "left:-10000px",
        "top:0",
        "width:320px",
        "height:180px",
        "opacity:0",
        "pointer-events:none",
        "z-index:-1"
      ].join(";");

      document.body.appendChild(shadowHost);

      try {
        shadowApplication = create(
          shadowHost,
          { args: { autoplay: "0", mute: "1", controls: "0" } },
          playerConfig
        );

        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) {
          shadowPlayer = shadowHost.querySelector("#movie_player");
          if (shadowPlayer) break;
          await new Promise(resolve => setTimeout(resolve, 100));
        }

        if (!shadowPlayer) {
          throw new Error("Player factory returned, but #movie_player did not appear within 10 seconds.");
        }

        try { shadowPlayer.mute?.(); } catch {}
        try { shadowPlayer.setVolume?.(0); } catch {}

        const media = shadowHost.querySelectorAll("video, audio");
        media.forEach(element => {
          element.muted = true;
          element.volume = 0;
        });

        shadowPlayer.loadVideoById(videoId.trim());

        playerLog("shadow-player-created-and-load-requested", {
          videoId: videoId.trim(),
          state: readShadowState()
        });

        return readShadowState();
      } catch (error) {
        playerLog("shadow-player-create-failed", { error: String(error) });
        destroyShadowPlayer();
        throw error;
      }
    }

    function playShadowMuted() {
      if (!shadowPlayer) throw new Error("Create a shadow player first.");
      try { shadowPlayer.mute?.(); } catch {}
      try { shadowPlayer.setVolume?.(0); } catch {}
      shadowHost.querySelectorAll("video, audio").forEach(element => {
        element.muted = true;
        element.volume = 0;
      });
      shadowPlayer.playVideo?.();
      playerLog("shadow-play-requested-muted", { state: readShadowState() });
      return readShadowState();
    }

    function setShadowVolume(volume) {
      if (!shadowPlayer) throw new Error("Create a shadow player first.");
      const nextVolume = Math.max(0, Math.min(100, Number(volume)));
      if (!Number.isFinite(nextVolume)) throw new Error("Volume must be a number from 0 to 100.");

      if (nextVolume === 0) {
        try { shadowPlayer.mute?.(); } catch {}
      } else {
        try { shadowPlayer.unMute?.(); } catch {}
      }
      try { shadowPlayer.setVolume?.(nextVolume); } catch {}
      shadowHost.querySelectorAll("video, audio").forEach(element => {
        element.volume = nextVolume / 100;
        element.muted = nextVolume === 0;
      });

      playerLog("shadow-volume-set", { volume: nextVolume, state: readShadowState() });
      return readShadowState();
    }

    function pauseShadowPlayer() {
      if (!shadowPlayer) return false;
      try { shadowPlayer.pauseVideo?.(); } catch {}
      shadowHost?.querySelectorAll("video, audio").forEach(element => element.pause());
      playerLog("shadow-paused", { state: readShadowState() });
      return true;
    }

    function destroyShadowPlayer() {
      pauseShadowPlayer();
      try { shadowApplication?.dispose?.(); } catch (error) {
        playerLog("shadow-dispose-failed", { error: String(error) });
      }
      shadowHost?.remove();
      shadowHost = null;
      shadowApplication = null;
      shadowPlayer = null;
      playerLog("shadow-player-destroyed");
      return true;
    }

    window[PLAYER_PROBE_KEY] = Object.freeze({
      create: createShadowPlayer,
      state: readShadowState,
      playMuted: playShadowMuted,
      setVolume: setShadowVolume,
      pause: pauseShadowPlayer,
      destroy: destroyShadowPlayer
    });

    playerLog("api-ready", {
      usage: [
        'await window.__ytmCrossfadePlayerProbe.create("VIDEO_ID")',
        "window.__ytmCrossfadePlayerProbe.state()",
        "window.__ytmCrossfadePlayerProbe.playMuted()",
        "window.__ytmCrossfadePlayerProbe.setVolume(20)",
        "window.__ytmCrossfadePlayerProbe.pause()",
        "window.__ytmCrossfadePlayerProbe.destroy()"
      ]
    });
  }

})();