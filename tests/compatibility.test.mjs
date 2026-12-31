import assert from "node:assert/strict";
import test from "node:test";
import { combine, summarize, table } from "../scripts/compatibility/results.mjs";
import { pages, inspectPage } from "../scripts/compatibility/pages.mjs";

const sample = state => [{ name: "locks", state, status: 200 }];
const status = (state, again = state) => summarize(combine(sample(state), sample(again)));

test("live checks require repeated evidence and distinguish outages from broken exports", () => {
  for (const state of ["recognition", "selection", "png", "svg"]) assert.equal(status(state), "failure");
  for (const state of ["missing", "unavailable", "browser", "target", "obscured"]) assert.equal(status(state), "unavailable");
  assert.equal(status("ok"), "ok");
  assert.equal(status("recognition", "ok"), "ok");
  assert.equal(status("recognition", "unavailable"), "unstable");
  assert.throws(() => combine(sample("svg")));
  assert.throws(() => summarize([]));
  assert.match(table(combine(sample("png"), sample("png"))), /PNG 导出异常/);
});

test("known page content is independent of any Pocketta selector", () => {
  const page = pages[0];
  globalThis.location = new URL(page.url);
  const entry = { responseStatus: 200 };
  globalThis.performance.getEntriesByType = () => [entry];
  globalThis.document = { body: { innerText: "" }, querySelector: () => null };
  const state = () => inspectPage(page).state;
  assert.equal(state(), "waiting");
  document.body.innerText = " ".repeat(401) + page.anchor;
  assert.equal(state(), "ready");
  location.pathname = "/login";
  assert.equal(state(), "unavailable");
  location.pathname = new URL(page.url).pathname;
  entry.responseStatus = 429;
  assert.equal(state(), "unavailable");
  entry.responseStatus = 404;
  assert.equal(state(), "missing");
  assert.equal(new Set(pages.map(item => item.url)).size, 5);
  for (const item of pages) assert.match(item.url, /^https:\/\/chatgpt\.com\/share\/[0-9a-f-]{36}$/);
});
