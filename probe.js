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

        // Start the second player muted so it can fully load and buffer.
        // Its clock is reset to 0:00 immediately before the actual crossfade.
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
      destroy: destroyShadowPlayer,
      get player() { return shadowPlayer; },
      get application() { return shadowApplication; }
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

  // Phase 2: an in-page live mix dashboard. It is deliberately manual:
  // it never changes either player's volume until the user starts a crossfade.
  const DASHBOARD_KEY = "__ytmCrossfadeDashboardInstalled";
  if (!window[DASHBOARD_KEY]) {
    window[DASHBOARD_KEY] = true;
    const shadowApi = window[PLAYER_PROBE_KEY];

    let mixFrame = 0;
    let mixStart = 0;
    let mixDuration = 5000;
    let nativeStartVolume = 100;
    let shadowStartVolume = 0;
    let mixStatus = "idle";
    let mixVolumeCaptured = false;
    let mixRunId = 0;
    let handoffRunId = 0;
    let autoLoadRunId = 0;
    let shadowTrackId = "";
    let shadowTrackTitle = "";
    let shadowTrackArtist = "";

    const dashboardHost = document.createElement("div");
    dashboardHost.id = "ytm-crossfade-dashboard-host";
    dashboardHost.style.cssText = "position:fixed;right:20px;top:18px;z-index:2147483647;";
    const dashboardRoot = document.documentElement || document.body;
    if (dashboardRoot) dashboardRoot.appendChild(dashboardHost);
    else document.addEventListener("DOMContentLoaded", () => (document.body || document.documentElement).appendChild(dashboardHost), { once: true });
    const dashboard = dashboardHost.attachShadow({ mode: "open" });

    // Build the UI with DOM methods instead of innerHTML. YouTube Music
    // enforces Trusted Types, so assigning a plain string to innerHTML throws.
    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; }
      .panel { width:340px; color:#f4f4f5; background:#18181b; border:1px solid #3f3f46; border-radius:14px; box-shadow:0 16px 48px #0008; font:13px/1.4 system-ui,sans-serif; overflow:hidden; }
      header { display:flex; align-items:center; justify-content:space-between; padding:12px 14px; background:#202024; border-bottom:1px solid #3f3f46; cursor:move; user-select:none; touch-action:none; }
      .header-actions { display:flex; align-items:center; gap:5px; }
      .minimize { border:0; padding:2px 7px; background:transparent; color:#a1a1aa; font-size:17px; }
      .panel.minimized .body { display:none; }
      .panel.minimized header { border-bottom:0; }
      header strong { font-size:14px; letter-spacing:.2px; }
      .tag { color:#a1a1aa; font-size:10px; text-transform:uppercase; letter-spacing:1px; }
      .body { padding:13px; display:grid; gap:12px; }
      .track { padding:10px; border:1px solid #3f3f46; border-radius:10px; background:#222226; }
      .track-top { display:flex; justify-content:space-between; gap:8px; margin-bottom:5px; }
      .track-name { font-weight:650; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .muted { color:#a1a1aa; font-size:11px; }
      .volume-row { display:flex; align-items:center; gap:8px; margin-top:9px; }
      .bar { height:6px; background:#3f3f46; border-radius:9px; flex:1; overflow:hidden; }
      .fill { height:100%; width:0%; background:#a3e635; transition:width .12s linear; }
      .volume { width:34px; text-align:right; font-variant-numeric:tabular-nums; color:#d4d4d8; }
      input { width:100%; min-width:0; color:#f4f4f5; background:#09090b; border:1px solid #52525b; border-radius:8px; padding:9px; outline:none; }
      input:focus { border-color:#a3e635; }
      button { cursor:pointer; border:1px solid #52525b; border-radius:8px; padding:8px 10px; color:#f4f4f5; background:#303036; font-weight:600; }
      button.primary { background:#a3e635; border-color:#a3e635; color:#18181b; }
      button:disabled { opacity:.4; cursor:not-allowed; }
      .controls { display:grid; grid-template-columns:1fr 1fr; gap:7px; }
      .controls .wide { grid-column:1 / -1; }
      .duration { display:flex; align-items:center; justify-content:space-between; color:#a1a1aa; }
      input[type=range] { padding:0; accent-color:#a3e635; }
      .status { color:#a1a1aa; font-size:11px; min-height:16px; }
      .close { border:0; padding:2px 5px; background:transparent; color:#a1a1aa; font-size:18px; }
      .hint { color:#a1a1aa; font-size:10px; }
    `;
    dashboard.appendChild(style);

    const make = (tag, attrs = {}, text = null) => {
      const node = document.createElement(tag);
      for (const [key, value] of Object.entries(attrs)) {
        if (key === "class") node.className = value;
        else if (key === "disabled") node.disabled = Boolean(value);
        else node.setAttribute(key, String(value));
      }
      if (text !== null) node.textContent = text;
      return node;
    };
    const append = (parent, ...children) => children.forEach(child => parent.appendChild(child));
    const volumeTrack = (id, initial) => {
      const row = make("div", { class: "volume-row" });
      const bar = make("div", { class: "bar" });
      append(bar, make("div", { class: "fill", id: id + "-bar" }));
      append(row, bar, make("div", { class: "volume", id: id + "-volume" }, initial));
      return row;
    };
    const trackCard = (number, label, titleId, title, stateId, artistId, artist, volumeId, volume) => {
      const card = make("div", { class: "track" });
      const top = make("div", { class: "track-top" });
      append(top, make("div", { class: "track-name", id: titleId }, title), make("span", { class: "muted", id: stateId }, "—"));
      append(card, make("div", { class: "tag" }, number + " · " + label), top,
        make("div", { class: "muted", id: artistId }, artist), volumeTrack(volumeId, volume));
      return card;
    };

    const panel = make("section", { class: "panel" });
    const header = make("header");
    const heading = make("div");
    append(heading, make("strong", {}, "YTM Crossfade"), make("div", { class: "tag" }, "Live mix monitor · phase 2"));
    const headerActions = make("div", { class: "header-actions" });
    append(headerActions,
      make("button", { class: "minimize", id: "minimize", title: "Minimize" }, "−"),
      make("button", { class: "close", id: "close", title: "Hide dashboard" }, "×"));
    append(header, heading, headerActions);
    const body = make("div", { class: "body" });
    append(body,
      trackCard("01", "Current / native", "current-title", "Waiting for YouTube Music…", "current-state", "current-artist", "Native player", "current", "—"),
      trackCard("02", "Next / shadow", "next-title", "No next track loaded", "next-state", "next-artist", "Paste a YTM video ID or URL below", "next", "0%"));
    append(body, make("input", { id: "video-id", spellcheck: "false", placeholder: "YouTube Music URL or video ID" }));
    const controls = make("div", { class: "controls" });
    append(controls,
      make("button", { class: "wide", id: "load" }, "Load next track (muted)"),
      make("button", { class: "primary", id: "crossfade", disabled: true }, "Start crossfade"),
      make("button", { id: "cancel", disabled: true }, "Cancel / reset"));
    append(body, controls);
    const durationRow = make("div", { class: "duration" });
    append(durationRow, make("label", { for: "duration" }, "Crossfade duration"), make("span", { id: "duration-label" }, "5.0 sec"));
    append(body, durationRow, make("input", { id: "duration", type: "range", min: "2", max: "12", step: "1", value: "5" }));
    append(body,
      make("div", { class: "status", id: "status" }, "Ready · native playback is untouched until you start a crossfade."),
      make("div", { class: "hint" }, "Automatic queue detection and crossfade · keep a queue loaded in YouTube Music."));
    append(panel, header, body);
    dashboard.appendChild(panel);

    const $ = (id) => dashboard.getElementById(id);
    const nativePlayer = () => document.querySelector("ytmusic-player #movie_player, #movie_player");
    const clamp = (n) => Math.max(0, Math.min(100, Number(n) || 0));
    const readVolume = (player) => {
      try { return clamp(player?.getVolume?.() ?? 0); } catch { return 0; }
    };
    const setVolume = (player, value) => {
      if (!player) return;
      const v = clamp(value);
      try { if (v === 0) player.mute?.(); else player.unMute?.(); } catch {}
      try { player.setVolume?.(v); } catch {}
      const media = player.querySelectorAll?.("video,audio") || [];
      media.forEach(el => { el.volume = v / 100; el.muted = v === 0; });
    };
    const videoIdFromInput = (value) => {
      const raw = String(value || "").trim();
      if (!raw) return "";
      try {
        const url = new URL(raw);
        if (url.hostname.endsWith("youtube.com")) return url.searchParams.get("v") || "";
        if (url.hostname === "youtu.be") return url.pathname.slice(1);
      } catch {}
      return /^[a-zA-Z0-9_-]{11}$/.test(raw) ? raw : "";
    };
    const setStatus = (message) => { $("status").textContent = message; };

    function currentNativeData() {
      const player = nativePlayer();
      let data = null, state = null;
      try { data = player?.getVideoData?.() || null; } catch {}
      try { state = player?.getPlayerState?.(); } catch {}
      return { player, data, state };
    }

    function stopMix(restore = true) {
      mixRunId += 1;
      handoffRunId += 1;
      if (mixFrame) cancelAnimationFrame(mixFrame);
      mixFrame = 0;
      if (restore && mixVolumeCaptured) {
        const native = nativePlayer();
        setVolume(native, nativeStartVolume);
        if (shadowApi.player) shadowApi.setVolume(0);
      }
      mixVolumeCaptured = false;
      handoffBusy = false;
      mixStatus = "idle";
      $("crossfade").disabled = !shadowApi.player;
      $("cancel").disabled = !shadowApi.player;
      setStatus(restore ? "Crossfade cancelled · original volumes restored." : "Crossfade finished.");
    }

    function render() {
      const { player, data, state } = currentNativeData();
      const nativeVolume = readVolume(player);
      const shadowVolume = shadowApi.player ? readVolume(shadowApi.player) : 0;
      $("current-title").textContent = data?.title || "No track detected";
      $("current-artist").textContent = data?.author || "Native YouTube Music player";
      $("current-state").textContent = state === 1 ? "PLAYING" : state === 3 ? "BUFFERING" : state === 2 ? "PAUSED" : "IDLE";
      $("current-bar").style.width = nativeVolume + "%";
      $("current-volume").textContent = Math.round(nativeVolume) + "%";
      const shadowData = shadowApi.player?.getVideoData?.() || {};
      if (shadowData.title) shadowTrackTitle = shadowData.title;
      if (shadowData.author) shadowTrackArtist = shadowData.author;
      $("next-title").textContent = shadowTrackTitle || "No next track loaded";
      $("next-artist").textContent = shadowTrackArtist || "Paste a YTM video ID or URL below";
      $("next-state").textContent = shadowApi.player ? (shadowApi.player.getPlayerState?.() === 1 ? "PLAYING" : "READY") : "—";
      $("next-bar").style.width = shadowVolume + "%";
      $("next-volume").textContent = Math.round(shadowVolume) + "%";
      $("crossfade").disabled = !shadowApi.player || mixStatus === "running" || mixStatus === "preparing" || mixStatus === "complete";
      $("cancel").disabled = !shadowApi.player;
      if (mixStatus === "running") $("status").textContent = "Crossfading…";
    }

    async function loadNext() {
      const id = videoIdFromInput($("video-id").value);
      if (!id) { setStatus("Enter a valid 11-character video ID or YouTube URL."); return; }
      try {
        if (shadowApi.application) shadowApi.destroy();
        shadowTrackId = id;
        shadowTrackTitle = "";
        shadowTrackArtist = "";
        setStatus("Creating shadow player and loading track…");
        await shadowApi.create(id);
        shadowApi.playMuted();
        const data = shadowApi.player?.getVideoData?.() || {};
        shadowTrackTitle = data.title || id;
        shadowTrackArtist = data.author || "YouTube Music";
        shadowApi.setVolume(0);
        setStatus("Next track loaded and playing silently. Start the crossfade when ready.");
        render();
      } catch (error) {
        setStatus("Could not load next track: " + (error?.message || String(error)));
      }
    }

    async function startMix() {
      const native = nativePlayer();
      const sourceTrackId = currentNativeData().data?.video_id || "";
      if (!native || !shadowApi.player) { setStatus("Both native and shadow players are required."); return; }
      if (mixStatus === "running" || mixStatus === "preparing") return;

      const verifiedNext = getQueueNext(sourceTrackId);
      if (!verifiedNext || verifiedNext.videoId !== shadowTrackId) {
        setStatus("Queue changed before the fade · discarding the stale next-track preload.");
        if (shadowApi.player) shadowApi.destroy();
        shadowTrackId = "";
        shadowTrackTitle = "";
        shadowTrackArtist = "";
        mixStatus = "idle";
        return;
      }

      const runId = ++mixRunId;
      mixStatus = "preparing";
      shadowApi.setVolume(0);
      try { shadowApi.player.seekTo?.(0, true); } catch {}
      shadowApi.playMuted();

      const readyDeadline = Date.now() + 8000;
      while (Date.now() < readyDeadline &&
             runId === mixRunId &&
             currentNativeData().data?.video_id === sourceTrackId &&
             shadowApi.player?.getPlayerState?.() !== 1) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      if (runId !== mixRunId || currentNativeData().data?.video_id !== sourceTrackId) return;
      if (!shadowApi.player || shadowApi.player.getPlayerState?.() !== 1) {
        mixStatus = "idle";
        setStatus("Incoming track did not start. Crossfade was skipped.");
        return;
      }

      nativeStartVolume = readVolume(native);
      mixVolumeCaptured = true;
      mixDuration = Number($("duration").value) * 1000;
      mixStart = performance.now();
      mixStatus = "running";
      $("crossfade").disabled = true;
      $("cancel").disabled = false;
      setStatus("Crossfading…");

      const tick = (now) => {
        if (runId !== mixRunId || mixStatus !== "running") return;
        const progress = Math.min(1, (now - mixStart) / mixDuration);
        const outgoing = Math.cos(progress * Math.PI / 2) * nativeStartVolume;
        const incoming = Math.sin(progress * Math.PI / 2) * nativeStartVolume;
        setVolume(native, outgoing);
        shadowApi.setVolume(incoming);
        render();

        if (progress < 1) {
          mixFrame = requestAnimationFrame(tick);
        } else {
          mixFrame = 0;
          mixStatus = "complete";
          setVolume(native, 0);
          handoffToNative(shadowTrackId);
        }
      };
      mixFrame = requestAnimationFrame(tick);
    }


    // Automatic queue integration. Read-only access to YTM's queue store;
    // do not guess a next track when the queue cannot be inspected.
    const readQueueItem = (item, index) => {
      const renderer = item?.playlistPanelVideoRenderer ||
        item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
      const videoId = item?.videoId || renderer?.videoId;
      if (!videoId) return null;

      return {
        videoId,
        index,
        title: renderer?.title?.runs?.map(run => run.text).join("") ||
          renderer?.title?.simpleText || "",
        artist: renderer?.longBylineText?.runs?.map(run => run.text).join("") || ""
      };
    };

    // YTM's selected queue index can be stale during initial page hydration.
    // Verify the selected item against the actual native track before reading
    // index + 1. If stale, only use a unique exact match.
    const getQueueNext = (currentVideoId) => {
      if (!currentVideoId) return null;
      const queueEl = document.querySelector("#queue, ytmusic-player-queue");
      const queueState = queueEl?.queue?.store?.store?.getState?.()?.queue;
      if (!queueState || !Array.isArray(queueState.items)) return null;

      const items = queueState.items;
      const selectedIndex = Number(queueState.selectedItemIndex);
      let currentIndex = -1;

      if (Number.isInteger(selectedIndex) && selectedIndex >= 0 &&
          readQueueItem(items[selectedIndex], selectedIndex)?.videoId === currentVideoId) {
        currentIndex = selectedIndex;
      } else {
        const matches = [];
        for (let i = 0; i < items.length; i += 1) {
          if (readQueueItem(items[i], i)?.videoId === currentVideoId) matches.push(i);
        }
        if (matches.length !== 1) return null;
        currentIndex = matches[0];
      }

      const currentItem = readQueueItem(items[currentIndex], currentIndex);
      const nextItem = readQueueItem(items[currentIndex + 1], currentIndex + 1);
      if (!currentItem || currentItem.videoId !== currentVideoId || !nextItem ||
          nextItem.videoId === currentVideoId) return null;

      return { ...nextItem, currentVideoId, queueLength: items.length };
    };

    // Require the same current/next pair on three 500ms polls before preload.
    let stableQueueKey = "";
    let stableQueueCount = 0;
    const getStableQueueNext = (currentVideoId) => {
      const next = getQueueNext(currentVideoId);
      if (!next) {
        stableQueueKey = "";
        stableQueueCount = 0;
        return null;
      }
      const key = [currentVideoId, next.videoId, next.index, next.queueLength].join(":");
      if (key === stableQueueKey) stableQueueCount += 1;
      else {
        stableQueueKey = key;
        stableQueueCount = 1;
      }
      return stableQueueCount >= 3 ? next : null;
    };

    let autoBusy = false;
    let lastNativeVideoId = "";
    let handoffBusy = false;

    async function ensureNextLoaded(next, sourceTrackId) {
      if (!next || autoBusy) return;
      const verifiedNext = getQueueNext(sourceTrackId);
      if (!verifiedNext || verifiedNext.videoId !== next.videoId ||
          verifiedNext.index !== next.index) return;
      if (shadowApi.player?.getVideoData?.()?.video_id === next.videoId) return;
      if (shadowTrackId === next.videoId && shadowApi.player) return;

      autoBusy = true;
      const loadId = ++autoLoadRunId;
      try {
        if (shadowApi.application) shadowApi.destroy();
        shadowTrackId = next.videoId;
        shadowTrackTitle = next.title || next.videoId;
        shadowTrackArtist = next.artist || "YouTube Music queue";
        setStatus("Preparing next track automatically…");
        await shadowApi.create(next.videoId);

        const verifiedAfterLoad = getQueueNext(sourceTrackId);
        if (loadId !== autoLoadRunId ||
            currentNativeData().data?.video_id !== sourceTrackId ||
            !verifiedAfterLoad || verifiedAfterLoad.videoId !== next.videoId ||
            verifiedAfterLoad.index !== next.index) {
          if (shadowApi.player) shadowApi.destroy();
          shadowTrackId = "";
          shadowTrackTitle = "";
          shadowTrackArtist = "";
          return;
        }

        shadowApi.playMuted();
        shadowApi.setVolume(0);
        setStatus("Next track preloaded silently · waiting for the current track to approach its end.");
      } catch (error) {
        if (loadId === autoLoadRunId) {
          setStatus("Automatic preload failed: " + (error?.message || String(error)));
        }
      } finally {
        autoBusy = false;
      }
    }

    async function handoffToNative(expectedId) {
      if (handoffBusy) return;
      handoffBusy = true;
      const handoffId = ++handoffRunId;

      const native = nativePlayer();
      const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
      let rampStarted = false;

      try {
        // Wait for YTM to advance to the expected item. The shadow player
        // remains the audible source for the entire native loading period.
        const trackDeadline = Date.now() + 12000;
        while (Date.now() < trackDeadline && handoffId === handoffRunId) {
          const { data, state } = currentNativeData();
          if (data?.video_id === expectedId && state === 1) break;
          await wait(100);
        }

        if (handoffId !== handoffRunId) return;
        if (currentNativeData().data?.video_id !== expectedId) {
          setStatus("YTM has not advanced to the expected next track yet. Keeping the incoming track active.");
          handoffBusy = false;
          return;
        }

        const shadow = shadowApi.player;
        if (!shadow || !native) {
          setStatus("Native handoff unavailable · keeping the incoming player active.");
          handoffBusy = false;
          return;
        }

        const readNativeMedia = () =>
          Array.from(native.querySelectorAll?.("video,audio") || []);
        const readNativeTime = () => {
          const media = readNativeMedia().find(element => element.readyState >= 2);
          const mediaTime = Number(media?.currentTime);
          return Number.isFinite(mediaTime) ? mediaTime : Number(native.getCurrentTime?.() || 0);
        };
        const mediaIsReady = () => {
          const media = readNativeMedia();
          return media.length === 0 ||
            media.some(element => element.readyState >= 2 && !element.seeking && !element.paused);
        };

        // Seek just behind the shadow clock, then compare both clocks live.
        // A fixed timestamp can become stale while the native seek is pending.
        const seekNativeToShadow = () => {
          const shadowTime = Number(shadow.getCurrentTime?.() || 0);
          try { native.seekTo?.(Math.max(0, shadowTime - 0.12), true); } catch {}
        };

        const waitForLiveClockSync = async (timeoutMs, requiredSamples) => {
          const deadline = Date.now() + timeoutMs;
          let previousNative = -1;
          let previousShadow = -1;
          let stableSamples = 0;

          while (Date.now() < deadline && handoffId === handoffRunId) {
            if (currentNativeData().data?.video_id !== expectedId) return false;

            const nativeTime = readNativeTime();
            const shadowTime = Number(shadow.getCurrentTime?.() || 0);
            const drift = Math.abs(shadowTime - nativeTime);
            const nativeAdvancing = previousNative < 0 || nativeTime > previousNative + 0.02;
            const shadowAdvancing = previousShadow < 0 || shadowTime > previousShadow + 0.02;

            if (drift <= 0.22 && mediaIsReady() && nativeAdvancing && shadowAdvancing) {
              stableSamples += 1;
            } else {
              stableSamples = 0;
            }

            if (stableSamples >= requiredSamples) return true;
            previousNative = nativeTime;
            previousShadow = shadowTime;
            await wait(70);
          }
          return false;
        };

        seekNativeToShadow();
        let synced = await waitForLiveClockSync(4500, 3);

        // A second near-live seek handles YTM loading/seek latency without
        // ever rewinding the audible shadow player.
        if (!synced && handoffId === handoffRunId) {
          seekNativeToShadow();
          synced = await waitForLiveClockSync(3000, 3);
        }

        if (handoffId !== handoffRunId) return;
        if (!synced || currentNativeData().data?.video_id !== expectedId) {
          setStatus("Native player is still syncing · keeping the incoming track active.");
          handoffBusy = false;
          return;
        }

        // Switch only after both players are audibly time-aligned.
        const startedAt = performance.now();
        const duration = 300;
        rampStarted = true;

        const ramp = (now) => {
          if (handoffId !== handoffRunId) return;
          const progress = Math.min(1, (now - startedAt) / duration);
          const outgoingGain = Math.cos(progress * Math.PI / 2);
          const incomingGain = Math.sin(progress * Math.PI / 2);

          shadowApi.setVolume(nativeStartVolume * outgoingGain);
          setVolume(native, nativeStartVolume * incomingGain);

          if (progress < 1) {
            requestAnimationFrame(ramp);
          } else {
            shadowApi.destroy();
            shadowTrackId = "";
            shadowTrackTitle = "";
            shadowTrackArtist = "";
            mixStatus = "idle";
            mixVolumeCaptured = false;
            handoffBusy = false;
            setStatus("Automatic crossfade complete · native YouTube Music playback restored.");
          }
        };

        requestAnimationFrame(ramp);
      } catch (error) {
        if (handoffId === handoffRunId) {
          setStatus("Native handoff hiccup · keeping the incoming track active: " + (error?.message || String(error)));
          handoffBusy = false;
        }
      } finally {
        // An older cancelled handoff must not clear the busy flag of a newer one.
        if (!rampStarted && handoffId === handoffRunId && handoffBusy) {
          handoffBusy = false;
        }
      }
    }

    function clearShadowForManualTrackChange(currentId) {
      const expectedHandoff = (mixStatus === "complete" || handoffBusy) &&
        currentId === shadowTrackId;
      if (expectedHandoff) return;

      mixRunId += 1;
      handoffRunId += 1;
      autoLoadRunId += 1;
      if (mixFrame) cancelAnimationFrame(mixFrame);
      mixFrame = 0;

      if (mixVolumeCaptured) setVolume(nativePlayer(), nativeStartVolume);
      if (shadowApi.player) shadowApi.destroy();

      shadowTrackId = "";
      shadowTrackTitle = "";
      shadowTrackArtist = "";
      stableQueueKey = "";
      stableQueueCount = 0;
      mixStatus = "idle";
      mixVolumeCaptured = false;
      handoffBusy = false;
      setStatus("Track changed manually · cleared the previous shadow player.");
    }

    function automaticTick() {
      render();
      const { player, data, state } = currentNativeData();
      const currentId = data?.video_id || "";

      // Detect manual track changes before busy-state returns.
      if (currentId) {
        if (lastNativeVideoId && currentId !== lastNativeVideoId) {
          clearShadowForManualTrackChange(currentId);
          stableQueueKey = "";
          stableQueueCount = 0;
        }
        lastNativeVideoId = currentId;
      }

      if (mixStatus === "running" || mixStatus === "preparing" ||
          mixStatus === "complete" || handoffBusy || autoBusy) return;
      if (!player || !data || state !== 1) return;

      const next = getStableQueueNext(currentId);
      if (!next || next.videoId === currentId) return;

      if (!shadowApi.player || shadowTrackId !== next.videoId) {
        ensureNextLoaded(next, currentId);
        return;
      }

      const currentTime = Number(player.getCurrentTime?.() || 0);
      const duration = Number(player.getDuration?.() || 0);
      const remaining = duration - currentTime;
      if (Number.isFinite(remaining) && remaining > 0 &&
          remaining <= Number($("duration").value) + 0.75) {
        startMix();
      }
    }

    $("load").addEventListener("click", loadNext);
    $("crossfade").addEventListener("click", startMix);
    $("cancel").addEventListener("click", () => {
      stopMix(true);
      if (shadowApi.player) shadowApi.destroy();
      shadowTrackTitle = "";
      shadowTrackArtist = "";
      render();
    });
    $("duration").addEventListener("input", () => {
      $("duration-label").textContent = Number($("duration").value).toFixed(1) + " sec";
    });
    let minimized = false;
    $("minimize").addEventListener("click", (event) => {
      event.stopPropagation();
      minimized = !minimized;
      panel.classList.toggle("minimized", minimized);
      $("minimize").textContent = minimized ? "+" : "−";
      $("minimize").title = minimized ? "Expand" : "Minimize";
    });
    $("close").addEventListener("click", (event) => {
      event.stopPropagation();
      dashboardHost.style.display = "none";
    });

    // Drag the panel by its header; buttons remain clickable.
    let dragState = null;
    header.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button")) return;
      const rect = dashboardHost.getBoundingClientRect();
      dragState = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
      header.setPointerCapture(event.pointerId);
    });
    header.addEventListener("pointermove", (event) => {
      if (!dragState) return;
      const left = Math.max(0, Math.min(window.innerWidth - dashboardHost.offsetWidth,
        dragState.left + event.clientX - dragState.x));
      const top = Math.max(0, Math.min(window.innerHeight - 42,
        dragState.top + event.clientY - dragState.y));
      dashboardHost.style.left = left + "px";
      dashboardHost.style.top = top + "px";
      dashboardHost.style.right = "auto";
    });
    const stopDragging = () => { dragState = null; };
    header.addEventListener("pointerup", stopDragging);
    header.addEventListener("pointercancel", stopDragging);

    // Toolbar button messages arrive through the isolated-world bridge.
    window.addEventListener("message", (event) => {
      if (event.source !== window || event.data?.type !== "YTM_CROSSFADE_TOGGLE") return;
      dashboardHost.style.display = dashboardHost.style.display === "none" ? "" : "none";
    });

    // The dashboard is now a monitor; queue discovery and fades run automatically.
    $("video-id").style.display = "none";
    $("load").style.display = "none";
    $("crossfade").style.display = "none";
    $("cancel").style.display = "none";
    $("status").textContent = "Automatic mode · waiting for a readable YouTube Music queue…";
    const renderTimer = window.setInterval(automaticTick, 500);
    render();
    console.info("[YTM Crossfade] live-mix-dashboard-ready");
  }

})();