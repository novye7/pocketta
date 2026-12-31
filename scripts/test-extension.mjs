import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// Exercise Chrome's actual content scripts, worker and downloads. The renderer
// fixtures run in the page world and cannot detect packaging errors.
export async function testExtension(root, run, session) {
  const url = "https://chatgpt.com/ui-export-test";
  mkdirSync(join(root, ".scratchpad"), { recursive: true });
  const artifacts = mkdtempSync(join(root, ".scratchpad", "extension-test-"));
  for (const directory of [".", "extension", "in-place-update"]) {
    const downloads = join(artifacts, directory);
    mkdirSync(downloads, { recursive: true });
    const update = directory === "in-place-update";
    const unpacked = update ? join(downloads, "unpacked") : join(root, directory);
    if (update) {
      // Simulate the previous startup API without checking out an old revision.
      // Chrome loads this copy before the files are updated on disk.
      cpSync(join(root, "extension"), unpacked, { recursive: true });
      appendFileSync(join(unpacked, "components.js"), `
        (() => {
          const { isSourceIcon, ...legacy } = globalThis.__chatgptUIExportComponents;
          globalThis.__chatgptUIExportComponents = Object.freeze(legacy);
        })();
      `);
    }
    const env = { ...process.env, AGENT_BROWSER_EXTENSIONS: unpacked, AGENT_BROWSER_DOWNLOAD_PATH: downloads };
    const call = args => run(args, undefined, env, session + (directory === "." ? "-root" : "-" + directory));
    try {
      call(["open", "about:blank"]);
      call(["network", "route", url, "--body", "{}"]);
      call(["open", url]);
      // Keep the document (and the isolated content script's event listeners).
      call(["eval", `document.body.innerHTML = '<div data-message-role="assistant" id="reply"><div data-d-component="box" style="margin:150px;width:300px;height:120px;background:salmon">Pocketta</div></div>'`]);
      const chip = 'document.querySelector("#pocketta-hover")?.shadowRoot.querySelector("button[data-on]")';
      const hover = 'document.querySelector("[data-d-component]").dispatchEvent(new PointerEvent("pointermove", {bubbles:true}))';
      call(["wait", "--fn", `(${hover}, Boolean(${chip}))`]);
      if (update) {
        copyFileSync(join(root, "extension", "components.js"), join(unpacked, "components.js"));
        call(["eval", `(async () => {
          const chart = new Image(120, 60);
          chart.dataset.dComponent = "svg";
          chart.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><circle cx="30" cy="30" r="22"/></svg>');
          await chart.decode();
          const source = document.createElement("span");
          source.dataset.dComponent = "favicon";
          source.append(new Image(12, 12));
          document.querySelector("[data-d-component]").append(chart, source);
        })()`]);
      }
      // A pointerleave from the window manager can dismiss the chip between
      // two CLI commands. Reacquire it and click in the same event loop turn.
      call(["wait", "--fn", `(() => {
        const button = ${chip};
        if (!button) { ${hover}; return false; }
        button.click();
        return true;
      })()`]);
      call(["wait", "--fn", 'document.querySelector("#pocketta")?.shadowRoot.querySelector("#frame[data-on]") != null']);
      for (const format of ["png", "svg"]) {
        call(["press", format[0]]);
        call(["press", "Enter"]);
        const path = join(downloads, "Pocketta." + format);
        for (let i = 0; i < 100 && !existsSync(path); i++) await wait(100);
        if (update) {
          const notice = call(["eval", 'document.querySelector("#pocketta").shadowRoot.getElementById("notice-text").textContent']);
          assert.match(notice, /1 个来源图标/, "Expected updated source icon handling, got " + notice);
        }
        const bytes = readFileSync(path);
        if (format === "png") {
          assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
          assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [600, 240]);
        } else {
          assert.match(bytes.toString(), /<text[^>]*>Pocketta<\/text>/);
          if (update) assert.match(bytes.toString(), /<circle\b/);
        }
      }
      if (directory === ".") {
        const ui = 'document.getElementById("pocketta").shadowRoot';
        call(["press", "m"]);
        call(["eval", `document.body.innerHTML = '<main style="margin:150px"><section style="padding:24px;background:#def"><div style="width:220px;height:90px">Selected</div><p>Outside</p></section></main>'`]);
        call(["wait", "--fn", `${ui}.querySelector("#bar[data-manual][data-idle]") !== null`]);
        call(["eval", `${ui}.getElementById("idle-check").click()`]);
        call(["wait", "--fn", `${ui}.querySelector("#notice[data-kind=check]") !== null`]);
        const message = call(["eval", `${ui}.getElementById("notice-text").textContent`]);
        assert.match(message, /未找到回答.*PNG 正常.*SVG 正常/s);
        assert.doesNotMatch(message, /Selected|Outside/);
        call(["click", "main section div"]);
        call(["wait", "--fn", `${ui}.querySelector("#frame[data-on]") !== null`]);
        call(["press", "s"]);
        call(["press", "Enter"]);
        const path = join(downloads, "Selected.svg");
        for (let i = 0; i < 100 && !existsSync(path); i++) await wait(100);
        const svg = readFileSync(path, "utf8");
        assert.match(svg, />Selected<\/text>/);
        assert.doesNotMatch(svg, /Outside/);
        console.log("extension: local self-check and manual SVG export without ChatGPT markers");
      }
      console.log(`extension (${directory}): loaded, selected, downloaded PNG and SVG`);
    } finally {
      call(["close"]);
    }
  }
}
