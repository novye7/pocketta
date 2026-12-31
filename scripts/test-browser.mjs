import { browser } from "./agent-browser.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testExtension } from "./test-extension.mjs";
import { testImageAccess } from "./test-image-access.mjs";
import { scripts } from "./root-manifest.mjs";

// Requires the agent-browser CLI and its Chromium installation; no npm packages.
const root = fileURLToPath(new URL("../", import.meta.url));
const names = process.argv.slice(2);
const groups = ["renderer", "images", "picker", "state", "viewport", "meaning", "compatibility", "layout", "display", "fidelity", "extension", "image-access"];
const ratios = [1, 1.25, 1.5, 2];
const tests = names.length ? names : groups;
if (tests.some(name => !groups.includes(name))) throw new Error("Use " + groups.join(", "));
const session = browser(["session", "id", "--scope", "worktree", "--prefix", "uikit-regression"], { cwd: root }).trim();
const call = (args, input, env = process.env, name = session) =>
  browser(["--session", name, ...args], { cwd: root, input, env });
const evaluate = code => call(["eval", "--stdin"], code);
function fixtures(tests) {
  call(["open"]);
  // Intercept before navigation, so fixtures never fetch a real conversation.
  call(["network", "route", "https://chatgpt.com/ui-export-test", "--body", "{}"]);
  if (tests.includes("images")) call(["network", "route", "https://*.example.test/*", "--abort"]);
  for (const name of tests) {
    // Each suite needs a fresh document, isolated event handlers and settings.
    call(["open", "https://chatgpt.com/ui-export-test"]);
    call(["set", "viewport", "1280", "900", "1"]);
    evaluate(`document.open(); document.write('<!doctype html><html><head><meta charset="utf-8"><title>UI exporter regression</title></head><body></body></html>'); document.close();`);
    for (const file of scripts) {
      evaluate(readFileSync(new URL(`../extension/${file}`, import.meta.url), "utf8"));
    }
    if (name === "display") {
      const font = readFileSync(join(root, "demo/media/inter-pocketta-750.woff2")).toString("base64");
      const test = readFileSync(join(root, "tests/display.browser.js"), "utf8");
      for (const ratio of ratios) {
        call(["set", "viewport", "1280", "900", String(ratio)]);
        const checks = JSON.parse(evaluate(`(${test})(${ratio}, "data:font/woff2;base64,${font}")`));
        console.log(`display ${ratio}x: ${checks.length} checks passed`);
      }
      continue;
    }
    if (name === "fidelity") {
      evaluate(readFileSync(new URL("../tests/fidelity.browser.js", import.meta.url), "utf8"));
      const artifacts = join(root, ".scratchpad", `${new Date().toISOString().slice(0, 10)}-svg-fidelity`);
      mkdirSync(artifacts, { recursive: true });
      console.log(`fidelity artifacts: ${artifacts}`);
      const failures = [];
      const height = evaluate("globalThis.__uiExportFidelity.height").trim();
      for (const scale of ratios) {
        call(["set", "viewport", "1280", height, String(scale)]);
        evaluate("globalThis.__uiExportFidelity.setup()");
        const screenshot = join(artifacts, `dom-${scale}x.png`);
        call(["screenshot", screenshot]);
        const reference = `data:image/png;base64,${readFileSync(screenshot).toString("base64")}`;
        const result = JSON.parse(evaluate(`globalThis.__uiExportFidelity.compare(${JSON.stringify(reference)})`));
        if (!result.report.length || result.report.some(item => item.scale !== scale)) throw new Error(`Incorrect screenshot scale at ${scale}x`);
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
