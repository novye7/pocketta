import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// Exercise Chrome's actual content scripts, worker and downloads. The renderer
// fixtures run in the page world and cannot detect packaging errors.
export async function testExtension(root, run, session) {
  const url = "https://chatgpt.com/ui-export-test";
  mkdirSync(join(root, ".scratchpad"), { recursive: true });
  const artifacts = mkdtempSync(join(root, ".scratchpad", "extension-test-"));
  for (const directory of [".", "extension"]) {
    const downloads = join(artifacts, directory);
    mkdirSync(downloads, { recursive: true });
    const env = { ...process.env, AGENT_BROWSER_EXTENSIONS: join(root, directory), AGENT_BROWSER_DOWNLOAD_PATH: downloads };
    const call = args => run(args, undefined, env, session + (directory === "." ? "-root" : "-package"));
    try {
      call(["open", "about:blank"]);
      call(["network", "route", url, "--body", "{}"]);
      call(["open", url]);
      // Keep the document (and the isolated content script's event listeners).
      call(["eval", `document.body.innerHTML = '<div data-message-role="assistant" id="reply"><div data-d-component="box" style="margin:150px;width:300px;height:120px;background:salmon">Pocketta</div></div>'`]);
      const chip = 'document.querySelector("#pocketta-hover")?.shadowRoot.querySelector("button[data-on]")';
      call(["wait", "--fn", `(document.querySelector("[data-d-component]").dispatchEvent(new PointerEvent("pointermove", {bubbles:true})), Boolean(${chip}))`]);
      call(["eval", `${chip}.click()`]);
      call(["wait", "--fn", 'document.querySelector("#pocketta")?.shadowRoot.querySelector("#frame[data-on]") != null']);
      for (const format of ["png", "svg"]) {
        call(["press", format[0]]);
        call(["press", "Enter"]);
        const path = join(downloads, "Pocketta." + format);
        for (let i = 0; i < 100 && !existsSync(path); i++) await wait(100);
        const bytes = readFileSync(path);
        if (format === "png") {
          assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
          assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [600, 240]);
        } else {
          assert.match(bytes.toString(), /<text[^>]*>Pocketta<\/text>/);
        }
      }
      console.log(`extension (${directory}): loaded, selected, downloaded PNG and SVG`);
    } finally {
      call(["close"]);
    }
  }
}
