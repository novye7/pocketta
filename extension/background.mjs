import { scriptsFor } from "./modules.mjs";
import { imageWorker } from "./image-worker.mjs";

const manifest = chrome.runtime.getManifest();
const HOVER = manifest.content_scripts[0].js;
const FILES = scriptsFor(manifest);
const SITE = manifest.host_permissions[0];
const TITLE = manifest.name;

async function start(tab) {
  if (!tab?.id) return;
  try {
    if (!tab.url || new URL(tab.url).origin !== "https://chatgpt.com") {
      return showError(tab.id, "请先打开 ChatGPT 对话页面。");
    }
    // The hover files go along, for a tab that was open before the extension was loaded.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
    await chrome.action.setTitle({ tabId: tab.id, title: TITLE });
  } catch {
    await showError(tab.id, "无法启动导出工具，请刷新页面后重试。");
  }
}

async function showError(tabId, title) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#d93025" });
  await chrome.action.setBadgeText({ tabId, text: "!" });
  await chrome.action.setTitle({ tabId, title });
}

// The toolbar icon and the shortcut open the picker in the current tab, or close it again.
chrome.action.onClicked.addListener(start);
chrome.runtime.onMessage.addListener(imageWorker(chrome));

// The hover button (hover.js) opens it with a component already chosen.
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "chatgpt-ui-export:start" || sender.id !== chrome.runtime.id || !sender.tab) return;
  start(sender.tab).then(() => respond(true));
  return true;
});

// Content scripts only reach pages loaded later, so conversations that are
// already open get the hover button here, without a refresh.
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({ url: SITE })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: HOVER }).catch(() => {});
  }
});
