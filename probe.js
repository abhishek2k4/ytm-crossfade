(() => {
  "use strict";

  const INSTALL_KEY = "__ytmCrossfadeProbeInstalled";

  if (window[INSTALL_KEY]) return;
  window[INSTALL_KEY] = true;

  const PREFIX = "[YTM Crossfade Probe]";
  const observedMedia = new WeakSet();
  const sourceBufferInfo = new WeakMap();
  const mediaSourceInfo = new WeakMap();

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
})();
