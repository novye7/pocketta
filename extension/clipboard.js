(() => {
  "use strict";

  // Reserve a single write during the original click or keypress. Resolving
  // a render (and possibly waiting for assets) can outlast user activation.
  async function write(rendering, mode) {
    const data = {};
    if (mode === "code") {
      data["text/plain"] = rendering.then(({ svg }) => new Blob([svg], { type: "text/plain" }));
    } else if (mode === "svg") {
      // Some recipients prefer text even when images are available. Never
      // offer markup as a third representation of a graphical clipboard item.
      if (globalThis.ClipboardItem?.supports?.("image/svg+xml")) {
        data["image/svg+xml"] = rendering.then(({ svg }) => new Blob([svg], { type: "image/svg+xml" }));
      }
      data["image/png"] = rendering.then(({ png }) => png);
    } else {
      data["image/png"] = rendering.then(({ blob }) => blob);
    }

    // Observe every promise even if the browser rejects the constructor or
    // write synchronously. Preserve a renderer error and its retry action.
    const ready = Promise.all(Object.values(data));
    try {
      const item = new ClipboardItem(data);
      await Promise.all([ready, navigator.clipboard.write([item])]);
    } catch {
      await ready;
      throw new Error("无法写入剪贴板。请点击一下页面后重试，或改用下载。");
    }
  }

  globalThis.__pockettaClipboard = Object.freeze({ write });
})();
