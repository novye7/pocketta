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
      call(["wait", "--fn", `(document.querySelector("[data-d-component]").dispatchEvent(new PointerEvent("pointermove", {bubbles:true})), Boolean(${chip}))`]);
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
      call(["eval", `${chip}.click()`]);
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
      console.log(`extension (${directory}): loaded, selected, downloaded PNG and SVG`);
    } finally {
      call(["close"]);
    }
  }
}
