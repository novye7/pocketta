(() => {
  "use strict";

  // This file also runs in the extension worker. Keep network reads bounded
  // even for streamed or compressed responses without a useful Content-Length.
  const MAX_BYTES = 10_000_000;
  const messages = {
    "image-loading": "图片还没加载好，请稍后再试。",
    "image-broken": "图片没有加载成功，请刷新页面后重试。",
    "image-timeout": "读取图片用时过长，请稍后重试。",
    "image-size": "原图片超过 10 MB，无法直接保存。",
    "image-batch": "选区里的图片太多或太大，请分开保存。",
    "image-format": "无法识别这张图片。",
    "image-missing": "图片链接已失效，请刷新页面后重试。",
    "image-denied": "图片网站拒绝了这次读取。",
    "image-network": "图片无法直接导出。",
    "image-refused": "未获准读取图片，已停止导出。",
    "image-expired": "选区或网站访问状态已变化，请重新导出。",
    "image-busy": "正在读取另一份选区的图片，请稍后重试。",
    "image-cleanup": "未能撤回本次访问，请在浏览器的扩展设置中检查网站权限。"
  };
  const failure = code => Object.assign(new Error(messages[code]), { code });

  // Only public HTTPS hostnames, never a supplied permission pattern. A host
  // permission cannot be limited to a path or a port. Reject literal IPs,
  // local names, credentials, nonstandard ports and the page's own origin.
  function site(address) {
    if (typeof address !== "string" || address.length > 8192) return null;
    let url;
    try { url = new URL(address); } catch { return null; }
    const host = url.hostname;
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        host === "chatgpt.com" || host.length > 253 || !host.includes(".") ||
        !host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
        /\.(?:\d+|localhost|local|internal|lan|home|arpa|onion)$/.test(host)) return null;
    return url.origin + "/*";
  }

  async function read(url, { signal, external = false } = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.throwIfAborted();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 10_000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        credentials: external ? "omit" : "same-origin",
        ...(external && { referrerPolicy: "no-referrer", redirect: "error" })
      });
      if (response.status === 401 || response.status === 403) throw failure("image-denied");
      if (response.status === 404 || response.status === 410) throw failure("image-missing");
      if (!response.ok || !response.body) throw failure("image-broken");
      const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (!/^image\/[a-z0-9.+-]+$/.test(type)) throw failure("image-format");
      if (Number(response.headers.get("content-length")) > MAX_BYTES) throw failure("image-size");
      const chunks = [];
      let bytes = 0;
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_BYTES) throw failure("image-size");
        chunks.push(value);
      }
      if (!bytes) throw failure("image-format");
      return new Blob(chunks, { type });
    } catch (error) {
      signal?.throwIfAborted();
      if (controller.signal.aborted) throw failure("image-timeout");
      controller.abort();
      if (error.name === "AbortError" || Object.hasOwn(messages, error.code)) throw error;
      throw failure("image-network");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }

  function ready(image, signal) {
    signal?.throwIfAborted();
    if (image.complete) {
      if (!image.naturalWidth) throw failure("image-broken");
      return;
    }
    return new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timer);
        image.removeEventListener("load", loaded);
        image.removeEventListener("error", broken);
        signal?.removeEventListener("abort", cancel);
        if (error) reject(error);
        else resolve();
      };
      const loaded = () => image.naturalWidth ? finish() : broken();
      const broken = () => finish(failure("image-broken"));
      const cancel = () => finish(signal.reason);
      const timer = setTimeout(() => finish(failure("image-loading")), 2000);
      image.addEventListener("load", loaded);
      image.addEventListener("error", broken);
      signal?.addEventListener("abort", cancel, { once: true });
    });
  }

  // A decoded image may outlive its URL. Only the browser can decide whether
  // its pixels are readable. Never change the original's src or crossOrigin.
  async function pixels(image) {
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h || w * h > 32_000_000 || Math.max(w, h) > 16_384) return null;
    const canvas = document.createElement("canvas");
    try {
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(image, 0, 0, w, h);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      return blob && blob.size <= MAX_BYTES ? blob : null;
    } catch {
      return null;
    } finally {
      canvas.width = 0;
    }
  }

  globalThis.__pockettaImages = Object.freeze({ messages: Object.freeze(messages), failure, read, ready, pixels, site });
})();
