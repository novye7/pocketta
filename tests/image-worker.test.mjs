import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { imageWorker } from "../extension/image-worker.mjs";

const { site } = globalThis.__pockettaImages;
const host = "https://images.example.test/*";
const other = "https://media.example.test/*";
const files = ["https://images.example.test/a.png", "https://images.example.test/b.png?v=1"];
const sender = { id: "pocketta", origin: "https://chatgpt.com", documentId: "doc1", frameId: 0, tab: { id: 42 } };
const journal = "pocketta.temporaryImageSites";
const event = () => {
  let fn;
  return { addListener(cb) { fn = cb; }, fire(...args) { fn(...args); } };
};

function fixture(t, existing = [], saved = []) {
  const grants = new Set(existing);
  const storage = saved.length ? { [journal]: saved } : {};
  const state = { grants, storage, urls: [...files], requests: [], removed: [], reads: [], approved: true };
  const permissions = {
    onAdded: event(), onRemoved: event(),
    async contains({ origins }) { return origins.every(origin => grants.has(origin)); },
    async request({ origins }) {
      state.requests.push(origins);
      if (!await state.approved) return false;
      for (const origin of origins) grants.add(origin);
      permissions.onAdded.fire({ origins });
      return true;
    },
    async remove({ origins }) {
      if (state.cleanupError) throw new Error("unavailable");
      for (const origin of origins) if (grants.delete(origin)) state.removed.push(origin);
      permissions.onRemoved.fire({ origins });
    }
  };
  const api = {
    permissions,
    tabs: { onRemoved: event() },
    runtime: { id: sender.id, onStartup: event() },
    storage: { local: {
      async get() { return storage; },
      async set(value) { Object.assign(storage, value); },
      async remove(key) { delete storage[key]; }
    } },
    scripting: { async executeScript({ target }) {
      state.target = target;
      return [{ result: [...state.urls] }];
    } }
  };
  const handle = imageWorker(api);
  const id = randomUUID();
  const message = (op, key = id) => ({ type: "pocketta:images:" + op, id: key });
  const send = (op, who = sender, key) => new Promise((resolve, reject) => {
    if (!handle(message(op, key), who, resolve)) reject(new Error("rejected sender"));
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    state.reads.push({ url, options });
    if (state.respond) return state.respond(options);
    return new Response("fixture", { headers: { "Content-Type": "image/png" } });
  });
  return Object.assign(state, { handle, api, send, message });
}

test("only exact public HTTPS names qualify for optional access", () => {
  assert.equal(site("https://IMAGES.example.test/a.jpg?token=demo#crop"), host);
  for (const url of ["http://x.example.test", "file:///image.png", "data:image/png,x", "blob:https://a.b",
    "https://chatgpt.com/x", "https://localhost/", "https://printer.local/", "https://192.168.1.2/",
    "https://2130706433/", "https://[::1]/", "https://a.b:8080/", "https://user:pw@a.b/",
    "https://*.example.test/", "https://a.b./", 17, null]) assert.equal(site(url), null, String(url));
});

test("the worker accepts only its top ChatGPT document and a prepared selection", async t => {
  const f = fixture(t);
  for (const bad of [{ id: "other" }, { origin: "https://chatgpt.com.evil.test" }, { frameId: 1 },
    { documentId: "" }, { tab: {} }]) await assert.rejects(f.send("prepare", { ...sender, ...bad }));
  assert.equal((await f.send("read")).error, "image-expired");
  f.urls = ["https://127.0.0.1/"];
  assert.equal((await f.send("prepare")).error, "image-expired");
  f.urls = Array.from({length: 25}, (_, i) => files[0] + i);
  assert.equal((await f.send("prepare")).error, "image-batch");
  assert.deepEqual(f.requests, []);
  assert.deepEqual(f.reads, []);
});

test("one gesture requests only new hosts, no credentials or redirects, no persistent image data", async t => {
  const f = fixture(t, [other]);
  f.urls.push("https://media.example.test/c.jpg");
  assert.deepEqual(await f.send("prepare"), { missing: [host] });
  assert.deepEqual(f.target, { tabId: 42, documentIds: ["doc1"] });
  assert.equal((await f.send("read", { ...sender, documentId: "other" })).error, "image-expired");
  const pending = f.send("read");
  assert.deepEqual(f.requests, [[host]], "request must be synchronous with the click");
  assert.deepEqual(f.storage, { [journal]: [host] });
  const reply = await pending;
  assert.equal(reply.data.length, 3);
  assert.equal(reply.data[0], "data:image/png;base64,Zml4dHVyZQ==");
  assert.deepEqual(f.reads.map(r => r.url), f.urls);
  for (const { options } of f.reads) {
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
  }
  assert.deepEqual(f.removed, [host]);
  assert.deepEqual([...f.grants], [other]);
  assert.deepEqual(f.storage, {});
  assert.equal((await f.send("read")).error, "image-expired", "no replay");
});

test("pre-existing site access is neither requested again nor revoked", async t => {
  const f = fixture(t, [host]);
  assert.deepEqual(await f.send("prepare"), { missing: [] });
  assert.equal((await f.send("read")).data.length, 2);
  assert.deepEqual(f.requests, []);
  assert.deepEqual(f.removed, []);
  assert.deepEqual([...f.grants], [host]);
});

test("refusal aborts before any privileged request", async t => {
  const f = fixture(t);
  f.approved = false;
  await f.send("prepare");
  assert.equal((await f.send("read")).error, "image-refused");
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.storage, {});
});

test("a failed journal write stops the read and releases all newly requested hosts", async t => {
  const f = fixture(t);
  f.urls.push("https://media.example.test/c.jpg");
  f.api.storage.local.set = async () => { throw new Error("unavailable"); };
  assert.deepEqual(await f.send("prepare"), { missing: [host, other] });
  assert.equal((await f.send("read")).error, "image-network");
  assert.deepEqual(f.requests, [[host, other]]);
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.removed, [host, other]);
  assert.equal(f.grants.size, 0);
});

test("a permission change after preparation invalidates consent without touching later grants", async t => {
  const f = fixture(t);
  await f.send("prepare");
  f.grants.add(host);
  f.api.permissions.onAdded.fire({ origins: [host] });
  assert.equal((await f.send("read")).error, "image-expired");
  assert.deepEqual([...f.grants], [host]);
});

test("changed image URLs cannot reuse consent, even on the same host", async t => {
  const f = fixture(t);
  await f.send("prepare");
  f.urls[0] += "?changed";
  assert.equal((await f.send("read")).error, "image-expired");
  assert.deepEqual(f.removed, [host]);
  assert.deepEqual(f.reads, []);
});

test("failed reads release access and never return a partial batch", async t => {
  const f = fixture(t);
  for (const [status, code] of [[403, "image-denied"], [404, "image-missing"], [200, "image-format"]]) {
    f.respond = () => new Response("not an image", { status });
    await f.send("prepare");
    assert.deepEqual(await f.send("read"), { error: code });
    assert.equal(f.grants.size, 0);
    assert.deepEqual(f.storage, {});
  }
});

test("cancellation during a prompt and a concurrent tab cannot leak a temporary grant", async t => {
  const f = fixture(t);
  const deferred = Promise.withResolvers();
  f.approved = deferred.promise;
  await f.send("prepare");
  const pending = f.send("read");
  assert.equal((await f.send("prepare", { ...sender, documentId: "doc2" })).error, "image-busy");
  f.handle(f.message("cancel"), sender);
  deferred.resolve(true);
  assert.ok((await pending).error);
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.removed, [host]);
});

test("closing the tab aborts network activity and releases access", async t => {
  const f = fixture(t);
  const started = Promise.withResolvers();
  f.respond = ({ signal }) => new Promise((_, reject) => {
    started.resolve();
    signal.addEventListener("abort", () => reject(signal.reason));
  });
  await f.send("prepare");
  const pending = f.send("read");
  await started.promise;
  f.api.tabs.onRemoved.fire(sender.tab.id);
  assert.ok((await pending).error);
  assert.deepEqual(f.removed, [host]);
  assert.deepEqual(f.storage, {});
});

test("recovery cleans an interrupted grant and ignores unsafe journal entries", async t => {
  const f = fixture(t, [host, other], [host, "https://chatgpt.com/*", "https://*/*"]);
  assert.deepEqual(await f.send("prepare"), { missing: [host] });
  assert.deepEqual([...f.grants], [other]);
  assert.deepEqual(f.removed, [host]);
  assert.deepEqual(f.storage, {});
});

test("a failed release is reported, retained for cleanup and retried before the next job", async t => {
  const f = fixture(t);
  await f.send("prepare");
  f.cleanupError = true;
  assert.deepEqual(await f.send("read"), { error: "image-cleanup" });
  assert.deepEqual(f.storage, { [journal]: [host] });
  f.cleanupError = false;
  assert.deepEqual(await f.send("prepare"), { missing: [host] });
  assert.deepEqual(f.storage, {});
  assert.equal(f.grants.size, 0);
});
