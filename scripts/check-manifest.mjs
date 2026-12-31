import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { scriptsFor } from "../extension/modules.mjs";
import { forRepository, manifest, rootManifest, scripts } from "./root-manifest.mjs";

const root = new URL("../extension/", import.meta.url);
const repo = JSON.parse(await readFile(rootManifest, "utf8"));
assert.deepEqual(repo, forRepository(manifest), "Root manifest is stale. Run node scripts/root-manifest.mjs");
assert.deepEqual(scriptsFor(repo), scripts.map(file => "extension/" + file));
const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
assert.equal(manifest.version, pkg.version);
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions, ["scripting", "storage"]);
assert.deepEqual(manifest.host_permissions, ["https://chatgpt.com/*"]);
assert.deepEqual(manifest.optional_host_permissions, ["https://*/*"]);
assert.equal(manifest.action.default_popup, undefined);
assert.equal(manifest.background.type, "module");
assert.deepEqual(manifest.content_scripts, [{
  matches: manifest.host_permissions, js: ["components.js", "hover.js"], run_at: "document_idle"
}]);
assert.equal(scripts.at(-1), "picker.js");
assert.deepEqual([...scripts].sort(), (await readdir(root)).filter(file => file.endsWith(".js")).sort());
const assets = [manifest.background.service_worker, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)];
await Promise.all(assets.map(file => access(new URL(file, root))));
console.log("Both manifests and packaged files checked.");
