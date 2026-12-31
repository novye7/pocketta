import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testExtension } from "./test-extension.mjs";
import { testImageAccess } from "./test-image-access.mjs";
import { scripts } from "./root-manifest.mjs";

// Requires the agent-browser CLI and its Chromium installation; no npm packages.
const root = fileURLToPath(new URL("../", import.meta.url));
const names = process.argv.slice(2);
const groups = ["renderer", "images", "picker", "state", "viewport", "meaning", "compatibility", "layout", "fidelity", "extension", "image-access"];
const tests = names.length ? names : groups;
if (tests.some(name => !groups.includes(name))) throw new Error("Use " + groups.join(", "));
const session = execFileSync("agent-browser", ["session", "id", "--scope", "worktree", "--prefix", "uikit-regression"], { cwd: root, encoding: "utf8" }).trim();
const call = (args, input, env = process.env, name = session) => execFileSync("agent-browser", ["--session", name, ...args], {
  cwd: root, input, env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024, timeout: 120_000,
  stdio: ["pipe", "pipe", "pipe"]
});
const evaluate = code => call(["eval", "--stdin"], code);
function fixtures(tests) {
  call(["open"]);
  // Intercept before navigation, so fixtures never fetch a real conversation.
  call(["network", "route", "https://chatgpt.com/ui-export-test", "--body", "{}"]);
  if (tests.includes("images")) call(["network", "route", "https://*.example.test/*", "--abort"]);
  for (const name of tests) {
    // Each suite needs a fresh document, isolated event handlers and settings.
    call(["open", "https://chatgpt.com/ui-export-test"]);
    call(["set", "viewport", "1280", "900"]);
    evaluate(`document.open(); document.write('<!doctype html><html><head><meta charset="utf-8"><title>UI exporter regression</title></head><body></body></html>'); document.close();`);
    for (const file of scripts) {
      evaluate(readFileSync(new URL(`../extension/${file}`, import.meta.url), "utf8"));
    }
    if (name === "fidelity") {
      evaluate(readFileSync(new URL("../tests/fidelity.browser.js", import.meta.url), "utf8"));
      const artifacts = join(root, ".scratchpad", `${new Date().toISOString().slice(0, 10)}-svg-fidelity`);
      mkdirSync(artifacts, { recursive: true });
      console.log(`fidelity artifacts: ${artifacts}`);
      const failures = [];
      const height = evaluate("globalThis.__uiExportFidelity.height").trim();
      for (const scale of [1, 2]) {
        call(["set", "viewport", "1280", height, String(scale)]);
        evaluate("globalThis.__uiExportFidelity.setup()");
        const screenshot = join(artifacts, `dom-${scale}x.png`);
        call(["screenshot", screenshot]);
        const reference = `data:image/png;base64,${readFileSync(screenshot).toString("base64")}`;
        const result = JSON.parse(evaluate(`globalThis.__uiExportFidelity.compare(${JSON.stringify(reference)})`));
        writeFileSync(join(artifacts, `comparison-${scale}x.png`), Buffer.from(result.proof, "base64"));
        writeFileSync(join(artifacts, `report-${scale}x.json`), JSON.stringify(result.report, null, 2) + "\n");
        failures.push(...result.report.filter(item => !item.passed));
        console.log(`fidelity ${scale}x: ${result.report.filter(item => item.passed).length}/${result.report.length} checks passed`);
        evaluate("globalThis.__uiExportFidelity.cleanup()");
      }
      if (failures.length) throw new Error(failures.map(item => `${item.name} (${item.scale}x): ${(item.ratio * 100).toFixed(2)}% different pixels`).join("\n"));
      continue;
    }
    call(["set", "viewport", name === "layout" ? "280" : "1280", "900"]);
    const checks = JSON.parse(evaluate(readFileSync(new URL(`../tests/${name}.browser.js`, import.meta.url), "utf8")));
    console.log(`${name}: ${checks.length} checks passed`);
  }
}
try {
  const ordinary = tests.filter(name => !["extension", "image-access"].includes(name));
  if (ordinary.length) {
    try { fixtures(ordinary); } finally { call(["close"]); }
  }
  if (tests.includes("extension")) await testExtension(root, call, session);
  if (tests.includes("image-access")) await testImageAccess(root, call, session);
} catch (error) {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
}
