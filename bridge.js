// Runs in the extension's isolated world and relays toolbar clicks into the page world.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "YTM_CROSSFADE_TOGGLE") return;
  window.postMessage({ type: "YTM_CROSSFADE_TOGGLE" }, location.origin);
});
