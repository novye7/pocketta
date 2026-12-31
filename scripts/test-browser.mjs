import { browser } from "./agent-browser.mjs";
import { browserReport } from "./browser-report.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testExtension } from "./test-extension.mjs";
import { testImageAccess } from "./test-image-access.mjs";
import { scripts } from "./root-manifest.mjs";

// Requires the agent-browser CLI and its Chromium installation; no npm packages.
const root = fileURLToPath(new URL("../", import.meta.url));
const names = process.argv.slice(2);
const groups = ["renderer", "images", "clipboard", "picker", "state", "viewport", "meaning", "compatibility", "layout", "display", "fidelity", "extension", "image-access"];
const ratios = [1, 1.25, 1.5, 2];
const tests = names.length ? names : groups;
if (tests.some(name => !groups.includes(name))) throw new Error("Use " + groups.join(", "));
const report = browserReport(root, tests);
let session;
const call = (args, input, env = process.env, name = session) =>
  browser(["--session", name, ...args], { cwd: root, input, env });
function fixtures(tests, call) {
  const evaluate = code => call(["eval", "--stdin"], code);
  // DOM screenshots can use LCD subpixel colours, while SVG on canvas
  // uses grayscale antialiasing. Match them only for the pixel comparison.
  // A bare "open" relaunches the default browser and discards launch args.
  call(tests[0] === "fidelity" ? ["--args", "--disable-lcd-text", "open", "about:blank"] : ["open"]);
  report.environment.browser = evaluate("navigator.userAgent").match(/(?:HeadlessChrome|Chrome)\/[\d.]+/)?.[0];
  // Intercept before navigation, so fixtures never fetch a real conversation.
  call(["network", "route", "https://chatgpt.com/ui-export-test", "--body", "{}"]);
  if (tests.includes("images")) call(["network", "route", "https://*.example.test/*", "--abort"]);
  for (const name of tests) {
    report.begin(name);
    // Each suite gets a fresh document. Fixtures remove their DOM on success
    // and leave it intact on failure until the runner takes a screenshot.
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
        report.begin(`display ${ratio}x`);
        call(["set", "viewport", "1280", "900", String(ratio)]);
        const checks = JSON.parse(evaluate(`(${test})(${ratio}, "data:font/woff2;base64,${font}")`));
        report.record(checks.length);
        console.log(`display ${ratio}x: ${checks.length} checks passed`);
      }
      continue;
    }
    if (name === "fidelity") {
      // The initial picker fades out after close(). Its last frames would
      // otherwise overlap the bottom row of the reference screenshot.
      evaluate("globalThis.__chatgptUIExportPicker.close()");
      call(["wait", "--fn", '!document.getElementById("pocketta")']);
      evaluate(readFileSync(new URL("../tests/fidelity.browser.js", import.meta.url), "utf8"));
      const artifacts = join(report.directory, "visual");
      mkdirSync(artifacts, { recursive: true });
      console.log(`fidelity artifacts: ${artifacts}`);
      const failures = [];
      const height = evaluate("globalThis.__uiExportFidelity.height").trim();
      for (const scale of ratios) {
        report.begin(`fidelity ${scale}x`);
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
        const passed = result.report.filter(item => item.passed).length;
        report.record(passed, result.report.length);
        console.log(`fidelity ${scale}x: ${passed}/${result.report.length} checks passed`);
        evaluate("globalThis.__uiExportFidelity.cleanup()");
      }
      if (failures.length) throw new Error(failures.map(item => `${item.name} (${item.scale}x): ${(item.ratio * 100).toFixed(2)}% different pixels`).join("\n"));
      continue;
    }
    call(["set", "viewport", name === "layout" ? "280" : "1280", "900"]);
    const checks = JSON.parse(evaluate(readFileSync(new URL(`../tests/${name}.browser.js`, import.meta.url), "utf8")));
    report.record(checks.length);
    console.log(`${name}: ${checks.length} checks passed`);
  }
}
try {
  report.environment.cli = browser(["--version"]).trim();
  session = browser(["session", "id", "--scope", "worktree", "--prefix", "uikit-regression"], { cwd: root }).trim();
  const ordinary = tests.filter(name => !["extension", "image-access", "fidelity"].includes(name));
  const visual = tests.filter(name => name === "fidelity");
  for (const group of [ordinary, visual]) {
    if (!group.length) continue;
    const run = group === visual ? (args, input) => call(args, input, process.env, session + "-visual") : call;
    try {
      fixtures(group, run);
    } catch (error) {
      report.screenshot(run);
      throw error;
    } finally {
      run(["close"]);
    }
  }
  for (const [name, test] of [["extension", testExtension], ["image-access", testImageAccess]]) {
    if (!tests.includes(name)) continue;
    report.begin(name);
    await test(root, call, session, report.screenshot);
    report.record();
  }
} catch (error) {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
} finally {
  report.finish(!process.exitCode);
}
