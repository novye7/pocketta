import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, cpSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { waitForDownload } from "./download.mjs";

// Exercise Chrome's actual content scripts, worker and downloads. The renderer
// fixtures run in the page world and cannot detect packaging errors.
export async function testExtension(root, run, session, captureFailure) {
  const url = "https://chatgpt.com/ui-export-test";
  mkdirSync(join(root, ".scratchpad"), { recursive: true });
  const artifacts = mkdtempSync(join(root, ".scratchpad", "extension-test-"));
  for (const directory of [".", "extension", "in-place-update"]) {
    const downloads = join(artifacts, directory);
    mkdirSync(downloads, { recursive: true });
    const update = directory === "in-place-update";
    const unpacked = update ? join(downloads, "Pocketta 测试") : join(root, directory);
    if (update) {
      // Simulate the previous startup API without checking out an old revision.
      // Chrome loads this copy before the files are updated on disk.
      cpSync(join(root, "extension"), unpacked, { recursive: true });
      // Query Chrome's registered action in a disposable extension copy.
      // This checks registration, not OS-level shortcut delivery.
      appendFileSync(join(unpacked, "background.mjs"), `
        chrome.runtime.onMessage.addListener((message, sender, respond) => {
          if (message !== "test-shortcut") return;
          chrome.commands.getAll().then(commands => respond(commands.find(c => c.name === "_execute_action")?.shortcut));
          return true;
        });
      `);
      appendFileSync(join(unpacked, "components.js"), `
        (() => {
          chrome.runtime.sendMessage("test-shortcut").then(key => document.documentElement.dataset.testShortcut = key || "");
          const { isSourceIcon, ...legacy } = globalThis.__chatgptUIExportComponents;
          globalThis.__chatgptUIExportComponents = Object.freeze(legacy);
        })();
      `);
    }
    const env = { ...process.env, AGENT_BROWSER_EXTENSIONS: unpacked, AGENT_BROWSER_DOWNLOAD_PATH: downloads };
    const call = (args, input) => run(args, input, env, session + (directory === "." ? "-root" : "-" + directory));
    try {
      call(["open", "about:blank"]);
      call(["network", "route", url, "--body", "{}"]);
      call(["open", url]);
      // Keep the document (and the isolated content script's event listeners).
      call(["eval", `document.body.innerHTML = '<div data-message-role="assistant" id="reply"><div data-d-component="box" style="margin:150px;width:300px;height:120px;background:salmon">Pocketta</div></div>'`]);
      const title = directory === "extension" ? "表格 Q1" : "Pocketta";
      if (directory === "extension") {
        call(["eval", `document.querySelector("[data-d-component]").insertAdjacentHTML("afterbegin", "<div>${title}</div>")`]);
      }
      const chip = 'document.querySelector("#pocketta-hover")?.shadowRoot.querySelector("button[data-on]")';
      const hover = 'document.querySelector("[data-d-component]").dispatchEvent(new PointerEvent("pointermove", {bubbles:true}))';
      call(["wait", "--fn", `(${hover}, Boolean(${chip}))`]);
      if (update) {
        call(["wait", "--fn", '"testShortcut" in document.documentElement.dataset']);
        const key = JSON.parse(call(["eval", "document.documentElement.dataset.testShortcut"]));
        assert.match(key, /E$/i, "The extension action should have a registered shortcut");
        console.log("extension: registered shortcut", key);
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
      const outlined = directory === "extension";
      for (const format of ["png", "svg"]) {
        call(["press", format[0]]);
        if (format === "svg" && outlined) {
          call(["eval", `document.querySelector("#pocketta").shadowRoot.querySelector('#text [data-value="outline"]').click()`]);
        }
        call(["press", "Enter"]);
        const path = join(downloads, title + "." + format);
        const bytes = await waitForDownload(path, format);
        if (update) {
          const notice = call(["eval", 'document.querySelector("#pocketta").shadowRoot.getElementById("notice-text").textContent']);
          assert.match(notice, /1 个来源图标/, "Expected updated source icon handling, got " + notice);
        }
        if (format === "png") {
          assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
          assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [600, 240]);
        } else if (outlined) {
          // Read the labels through the XML parser, including character references.
          const labels = call(["eval", "--stdin"], `(() => {
            const doc = new DOMParser().parseFromString(${JSON.stringify(bytes.toString())}, "image/svg+xml");
            if (doc.querySelector("parsererror, text") || !doc.querySelector("defs path")) return [];
            return [...doc.querySelectorAll("g[aria-label]:has(use)")].map(g => g.getAttribute("aria-label"));
          })()`);
          assert.deepEqual(JSON.parse(labels), [title, "Pocketta"]);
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
        const svg = (await waitForDownload(path, "svg")).toString();
        assert.match(svg, />Selected<\/text>/);
        assert.doesNotMatch(svg, /Outside/);
        console.log("extension: local self-check and manual SVG export without ChatGPT markers");
      }
      console.log(`extension (${directory}): loaded, selected, downloaded PNG and ${outlined ? "outlined" : "editable"} SVG`);
    } catch (error) {
      captureFailure(call);
      throw error;
    } finally {
      call(["close"]);
    }
  }
}
