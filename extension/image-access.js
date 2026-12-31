(() => {
  "use strict";
  const runtime = globalThis.chrome?.runtime;
  const version = runtime?.getManifest?.().version ?? "standalone";
  if (globalThis.__pockettaImageAccess?.version === version) return;
  const { failure, messages } = globalThis.__pockettaImages;
  const pending = new Map();

  // Only our isolated-world script can resolve this id. A changed selection,
  // closed picker or navigation invalidates the worker's second lookup.
  function selected(id) {
    const job = pending.get(id);
    if (!job) return null;
    try { job.guard.check(); return job.urls; } catch { return null; }
  }

  function forget(job, cancel = false) {
    if (!pending.delete(job.id)) return;
    job.guard.close();
    clearTimeout(job.timer);
    if (cancel) {
      try { runtime.sendMessage({ type: "pocketta:images:cancel", id: job.id }).catch(() => {}); }
      catch { /* The extension may have been reloaded. */ }
    }
  }

  async function send(job, action, signal) {
    const abort = () => forget(job, true);
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      const reply = await runtime.sendMessage({ type: "pocketta:images:" + action, id: job.id });
      signal.throwIfAborted();
      if (!reply || reply.error) throw failure(Object.hasOwn(messages, reply?.error) ? reply.error : "image-network");
      job.guard.check();
      return reply;
    } catch (error) {
      signal.throwIfAborted();
      if (error.code === "changed" || Object.hasOwn(messages, error.code)) throw error;
      throw failure("image-expired");
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }

  async function retrieve(source, job, signal) {
    try {
      if (source !== job.source || !pending.has(job.id)) throw failure("image-expired");
      job.guard.check();
      clearTimeout(job.timer);
      const { data } = await send(job, "read", signal);
      if (data?.length !== job.urls.length) throw failure("image-network");
      return new Map(job.urls.map((url, i) => [url, data[i]]));
    } finally {
      forget(job);
    }
  }

  async function prepare(source, urls, signal) {
    const guard = globalThis.__chatgptUIExportCapture.watchSelection(source);
    const job = { id: crypto.randomUUID(), urls, source, guard };
    pending.set(job.id, job);
    job.timer = setTimeout(() => forget(job, true), 60_000);
    let missing;
    try {
      ({ missing } = await send(job, "prepare", signal));
    } catch (error) {
      forget(job, true);
      throw error;
    }
    if (!missing.length) return retrieve(source, job, signal);
    throw Object.assign(failure("image-network"), {
      sites: missing.map(origin => new URL(origin).hostname),
      retry: {
        take: (node, signal) => retrieve(node, job, signal),
        dispose: () => forget(job, true)
      }
    });
  }

  // Keep both the standard renderer and the standalone demo permission-free.
  // Only an explicit picker action may initiate a privileged retry.
  async function render(source, options, trusted, retry) {
    const renderer = globalThis.__chatgptUIExportRenderer;
    if (retry && !trusted) throw failure("image-refused");
    let images = retry ? await retry.take(source, options.signal) : null;
    try {
      if (!images) {
        try {
          return await renderer.render(source, options);
        } catch (error) {
          if (!trusted || !runtime?.id || !error.blocked?.length) throw error;
          images = await prepare(source, error.blocked, options.signal);
        }
      }
      return await renderer.render(source, { ...options, images });
    } catch (error) {
      // A single explicit format retry can reuse already downloaded bytes.
      // The worker has released temporary grants before returning them.
      if (images && error.fallback) {
        const guard = globalThis.__chatgptUIExportCapture.watchSelection(source);
        const expires = Date.now() + 60_000;
        error.retry = {
          take(node) {
            try {
              if (node !== source || Date.now() >= expires) throw failure("image-expired");
              guard.check();
              return images;
            } finally {
              guard.close();
            }
          },
          dispose: () => guard.close()
        };
      }
      throw error;
    }
  }

  globalThis.__pockettaImageAccess = Object.freeze({ version, selected, render });
})();
