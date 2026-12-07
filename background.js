// Clicking the extension toolbar icon toggles the dashboard in the active YouTube Music tab.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !tab.url?.startsWith("https://music.youtube.com/")) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "YTM_CROSSFADE_TOGGLE" });
  } catch (error) {
    console.warn("[YTM Crossfade] Could not reach the YouTube Music tab. Refresh it after reloading the extension.", error);
  }
});
