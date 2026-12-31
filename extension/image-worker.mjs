import "./images.js";

const { failure, read, site } = globalThis.__pockettaImages;
const JOURNAL = "pocketta.temporaryImageSites";
const MAX_RESOURCES = 24;
const MAX_TOTAL = 24_000_000; // Leave room for base64 and Chrome's message envelope.

async function encode(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.toBase64) return bytes.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

async function download(urls, signal) {
  let total = 0;
  const result = [];
  for (const url of urls) {
    signal.throwIfAborted();
    const blob = await read(url, { external: true, signal });
    total += blob.size;
    if (total > MAX_TOTAL) throw failure("image-batch");
    if (!/^image\/(?:png|apng|gif|jpeg|webp|avif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(blob.type)) throw failure("image-format");
    result.push("data:" + blob.type + ";base64," + await encode(blob));
  }
  return result;
}

// Never accept an address or a permission pattern from a runtime message.
// Resolve an opaque id in our isolated world, in the original top document.
async function selected(api, sender, id) {
  const [frame] = await api.scripting.executeScript({
    target: { tabId: sender.tab.id, documentIds: [sender.documentId] },
    func: key => globalThis.__pockettaImageAccess?.selected(key) ?? null,
    args: [id]
  });
  const urls = frame?.result;
  if (Array.isArray(urls) && urls.length > MAX_RESOURCES) throw failure("image-batch");
  if (!Array.isArray(urls) || !urls.length ||
      !urls.every(url => site(url)) || new Set(urls).size !== urls.length) throw failure("image-expired");
  return urls;
}

export function imageWorker(api) {
  const { permissions, storage } = api;
  const pending = new Map();
  let active = null;
  let revision = 0;
  // A changed grant invalidates the previous permission inventory, even if
  // another tab or the extensions settings page initiated the change.
  const invalidate = () => { ++revision; pending.clear(); };
  permissions.onAdded.addListener(invalidate);
  permissions.onRemoved.addListener(invalidate);

  async function release(origins) {
    if (!origins.length) return;
    try {
      await permissions.remove({ origins });
      for (const origin of origins) {
        if (await permissions.contains({ origins: [origin] })) throw failure("image-cleanup");
      }
      await storage.local.remove(JOURNAL);
    } catch {
      throw failure("image-cleanup");
    }
  }

  async function recover() {
    const saved = (await storage.local.get(JOURNAL))[JOURNAL];
    if (Array.isArray(saved)) await release(saved.filter(origin => origin === site(origin)));
  }
  // Recover after an interrupted worker or browser shutdown. Only host
  // patterns go into storage. A failed cleanup blocks new reads.
  let cleanup;
  function ensureClean() {
    cleanup ??= recover().then(() => true, () => { cleanup = null; return false; });
    return cleanup;
  }
  api.runtime.onStartup.addListener(ensureClean);
  ensureClean();

  async function prepare(sender, id) {
    if (active) throw failure("image-busy");
    if (!await ensureClean()) throw failure("image-cleanup");
    const generation = revision;
    const urls = await selected(api, sender, id);
    const origins = [...new Set(urls.map(site))];
    const missing = [];
    for (const origin of origins) {
      if (!await permissions.contains({ origins: [origin] })) missing.push(origin);
    }
    if (active || revision !== generation) throw failure("image-expired");
    const key = sender.documentId;
    pending.set(key, { id, tabId: sender.tab.id, urls, missing, until: Date.now() + 60_000 });
    setTimeout(() => { if (pending.get(key)?.id === id) pending.delete(key); }, 60_000).unref?.();
    return { missing };
  }

  async function retrieve(sender, id) {
    const job = pending.get(sender.documentId);
    if (active) throw failure("image-busy");
    if (!job || job.id !== id || job.tabId !== sender.tab.id || Date.now() >= job.until) throw failure("image-expired");
    invalidate();
    const controller = new AbortController();
    active = { id, tabId: job.tabId, documentId: sender.documentId, controller };
    const origins = job.missing;
    let timeout;
    try {
      if (origins.length) {
        // Chrome requires request() synchronously in the gesture forwarded by
        // sendMessage. Even awaiting permissions.contains() here loses it.
        // Settle both operations before cleanup, including an immediate denial.
        const [grant, journal] = await Promise.allSettled([
          permissions.request({ origins }),
          storage.local.set({ [JOURNAL]: origins })
        ]);
        if (!grant.value) throw failure("image-refused");
        if (journal.status === "rejected") throw failure("image-network");
      }
      controller.signal.throwIfAborted();
      const urls = await selected(api, sender, id);
      if (urls.length !== job.urls.length || urls.some((url, i) => url !== job.urls[i])) throw failure("image-expired");
      timeout = setTimeout(() => controller.abort(failure("image-timeout")), 25_000);
      const data = await download(urls, controller.signal);
      controller.signal.throwIfAborted();
      return { data };
    } finally {
      clearTimeout(timeout);
      try { await release(origins); }
      catch (error) { cleanup = null; throw error; }
      finally { active = null; }
    }
  }

  api.tabs.onRemoved.addListener(tabId => {
    if (tabId === active?.tabId) active.controller.abort();
    for (const [key, job] of pending) if (job.tabId === tabId) pending.delete(key);
  });

  return function handle(message, sender, respond) {
    if (sender.id !== api.runtime.id || sender.origin !== "https://chatgpt.com" || sender.frameId !== 0 ||
        !sender.documentId || !Number.isInteger(sender.tab?.id) || !/^[-0-9a-f]{36}$/.test(message?.id)) return;
    const { type, id } = message;
    if (type === "pocketta:images:cancel") {
      if (pending.get(sender.documentId)?.id === id) pending.delete(sender.documentId);
      if (active?.documentId === sender.documentId && active.id === id) active.controller.abort();
      return;
    }
    const action = type === "pocketta:images:prepare" ? prepare : type === "pocketta:images:read" ? retrieve : null;
    if (!action) return;
    action(sender, id).then(respond, error => respond({ error: error.code || "image-network" }));
    return true;
  };
}
