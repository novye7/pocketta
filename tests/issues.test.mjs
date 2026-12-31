import assert from "node:assert/strict";
import test from "node:test";
import { reports, syncIssues } from "../scripts/compatibility/issues.mjs";
import { pages } from "../scripts/compatibility/pages.mjs";

const result = (state, first = state) => JSON.stringify({
  version: "0.1.0", rows: pages.map(({ name }) => ({ name, status: 200, state, first }))
});
const normal = { live: "success", offline: "success", development: result("ok"), release: result("ok") };
const alerts = changes => reports({ ...normal, ...changes }).filter(alert => alert.status !== "ok");

test("do not attribute outages or a broken fixture suite to a site redesign", () => {
  assert.deepEqual(alerts({}), []);
  assert.deepEqual(alerts({ development: result("unavailable"), release: result("missing") }).map(r => r.key), ["monitor"]);
  assert.deepEqual(alerts({ offline: "failure", retry: "failure", development: result("recognition") }).map(r => r.key), ["offline"]);
  assert.deepEqual(alerts({ offline: "failure", retry: "success", release: result("png") }).map(r => r.key), ["release"]);
  assert.throws(() => reports({ ...normal, development: normal.development.replace("locks", "arbitrary") }));
  assert.throws(() => reports({ ...normal, release: normal.release.replace("0.1.0", "not a version") }));
});

test("create once, leave human issues alone, update changed symptoms and close only on recovery", async () => {
  const issues = [{ number: 12, body: "<!-- pocketta:compatibility:release -->", user: { login: "human" } }];
  const calls = [];
  const api = async (method, path, data) => {
    if (method === "GET") return issues;
    calls.push(method + path);
    if (method === "POST") issues.push({ number: 13, user: { login: "github-actions[bot]" }, ...data });
    else Object.assign(issues.find(item => "/" + item.number === path), data);
  };
  const run = (state, first) => syncIssues(api, reports({ ...normal, release: result(state, first) }), "https://example.org/test");
  await run("recognition");
  await run("recognition");
  await run("selection", "recognition");
  assert.deepEqual(calls, ["POST"]);
  await run("svg");
  assert.equal(issues[1].state, undefined);
  assert.match(issues[1].body, /SVG/);
  await run("ok");
  assert.deepEqual(calls, ["POST", "PATCH/13", "PATCH/13"]);
  assert.equal(issues[1].state, "closed");
  assert.equal(issues[0].state, undefined);
});
