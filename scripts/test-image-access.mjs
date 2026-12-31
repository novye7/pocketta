import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waitForDownload } from "./download.mjs";

// Run real isolated scripts and the extension worker in a disposable profile.
// Substitute only the browser's native consent dialog and the remote response.
// Never grant a live site or use the system clipboard in CI.
export async function testImageAccess(root, run, session, captureFailure) {
  const url = "https://chatgpt.com/ui-export-test";
  const image = "https://images.example.test/photo.png?fixture=private";
  const scratch = join(root, ".scratchpad");
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(join(scratch, "image-test-"));
  const unpacked = join(dir, "extension");
  cpSync(join(root, "extension"), unpacked, { recursive: true });
  const background = join(unpacked, "background.mjs");
  const source = readFileSync(background, "utf8");
  assert.ok(source.includes("imageWorker(chrome)"));
  const stub = `
    let granted = false;
    const fixture = {
      runtime: chrome.runtime, storage: chrome.storage, scripting: chrome.scripting, tabs: chrome.tabs,
      permissions: {
        onAdded: chrome.permissions.onAdded, onRemoved: chrome.permissions.onRemoved,
        contains: async () => granted,
        request: async ({origins}) => {
          if (granted || origins.join() !== "https://images.example.test/*") throw new Error("scope");
          return granted = true;
        },
        remove: async () => { granted = false; return true; }
      }
    };
    const local = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (!granted || url !== ${JSON.stringify(image)} || options.credentials !== "omit" || options.redirect !== "error") throw new Error("scope");
      return local(chrome.runtime.getURL("icons/128.png"));
    };
  `;
  writeFileSync(background, stub + source.replace("imageWorker(chrome)", "imageWorker(fixture)"));
  appendFileSync(join(unpacked, "components.js"), `
    navigator.clipboard.write = async ([item]) => {
      const blob = await item.getType("image/png");
      document.body.dataset.copied = String(blob.size);
    };
  `);
  const env = { ...process.env, AGENT_BROWSER_EXTENSIONS: unpacked, AGENT_BROWSER_DOWNLOAD_PATH: dir };
  const call = (args, input) => run(args, input, env, session + "-images");
  // The encoded PNG alone can exceed the Windows command-line limit.
  const get = code => call(["eval", "--stdin"], code).trim();
  const wait = code => call(["wait", "--fn", code]);
  const ui = 'document.getElementById("pocketta")?.shadowRoot';
  const action = ui + '?.getElementById("notice-action")';
  const text = ui + '?.getElementById("notice-text").textContent';
  const prompt = key => {
    call(["press", key]);
    wait(`${action}?.textContent === "允许并重试" && ${ui}.getElementById("notice").hasAttribute("data-open")`);
    const message = get(text);
    assert.match(message, /images\.example\.test/);
    assert.doesNotMatch(message, /private|photo\.png|https:|跨域|CORS|secret/);
    // Wait for the existing notification's opening animation.
    call(["wait", "300"]);
  };
  const approve = () => call(["find", "role", "button", "click", "--name", "允许并重试"]);
  try {
    call(["open", "about:blank"]);
    call(["network", "route", url, "--body", "{}"]);
    call(["network", "route", "https://*.example.test/*", "--abort"]);
    call(["open", url]);
    const html = '<main data-message-role="assistant" id="reply" style="padding:180px 110px">' +
      '<div data-d-component="box" style="background:white url(' + image + ') center/128px no-repeat;width:420px;height:200px">Photo' +
      '<div hidden style="background:url(https://secret.example.test/hidden.png)"></div></div></main>';
    get("document.body.innerHTML=" + JSON.stringify(html));
    const hover = 'document.querySelector("[data-d-component]").dispatchEvent(new PointerEvent("pointermove",{bubbles:true}))';
    const chip = 'document.querySelector("#pocketta-hover")?.shadowRoot.querySelector("button[data-on]")';
    wait(`(() => {const b=${chip}; if (!b) { ${hover}; return false; } b.click();return true;})()`);
    wait(ui + '?.querySelector("#frame[data-on]") != null');
    call(["press", "p"]);
    prompt("Enter");
    get(action + ".click()");
    assert.equal(get(ui + '.getElementById("download").disabled'), "false", "scripted clicks cannot grant access");
    get('document.querySelector("[data-d-component]").style.color="blue"');
    approve();
    wait(text + '.includes("变化")');
    prompt("Enter");
    approve();
    const png = await waitForDownload(join(dir, "Photo.png"), "png");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [840, 400]);
    const present = get(`(async () => {
      const image=new Image();
      image.src="data:image/png;base64,${png.toString("base64")}";
      await image.decode();
      const ctx=document.createElement("canvas").getContext("2d");
      ctx.drawImage(image,-290,-70);
      return ctx.getImageData(0,0,260,150).data.some((v,i)=>i%4===0 && v<150);
    })()`);
    assert.equal(present, "true", "the saved card must contain the recovered image");
    prompt(process.platform === "darwin" ? "Meta+c" : "Control+c");
    approve();
    wait("Number(document.body.dataset.copied)>0");
    assert.equal(Number(get("Number(document.body.dataset.copied)")), png.length);
    // The SVG renderer can only offer PNG after trying it successfully.
    // Choosing that action must not require a second grant for the same image.
    get("delete document.body.dataset.copied");
    call(["press", "s"]);
    prompt("c");
    approve();
    wait(action + '?.textContent === "改用 PNG"');
    assert.equal(get("Boolean(document.body.dataset.copied)"), "false");
    call(["find", "role", "button", "click", "--name", "改用 PNG"]);
    wait("Number(document.body.dataset.copied)>0");
    assert.equal(Number(get("Number(document.body.dataset.copied)")), png.length);
    console.log("external images: checked scoped consent, stale and synthetic clicks, PNG download, clipboard payload and explicit SVG fallback");
  } catch (error) {
    captureFailure(call);
    throw error;
  } finally {
    call(["close"]);
  }
}
