import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pages, inspectPage, locate } from "./pages.mjs";
import { readDownload } from "../download.mjs";

const chip = 'document.querySelector("#pocketta-hover")?.shadowRoot.querySelector("button[data-on]")';
const picker = 'document.querySelector("#pocketta")?.shadowRoot';

async function until(test, ms, interval = 250) {
  const end = Date.now() + ms;
  do {
    const value = test();
    if (value) return value;
    await wait(interval);
  } while (Date.now() < end);
}

// Executed on about:blank. Check decoded pixels and actual vector content.
async function validFile(format, data, width, height) {
  const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))]);
  if (format === "svg") {
    const doc = new DOMParser().parseFromString(await blob.text(), "image/svg+xml");
    const root = doc.documentElement;
    return root.localName === "svg" && !doc.querySelector("parsererror, script, foreignObject") &&
      Math.abs(parseFloat(root.getAttribute("width")) - width) < 2 &&
      Math.abs(parseFloat(root.getAttribute("height")) - height) < 2 &&
      (!!doc.querySelector("text")?.textContent.trim() || doc.querySelectorAll("path, circle, polygon").length > 2);
  }
  const image = await createImageBitmap(blob);
  if (Math.abs(image.width - width * 2) > 3 || Math.abs(image.height - height * 2) > 3) return false;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return pixels.some((v, i) => Math.abs(v - pixels[i % 4]) > 12);
}

function selected({ x, y, width, height }) {
  const frame = document.querySelector("#pocketta")?.shadowRoot.querySelector("#frame[data-on]");
  if (!frame) return null;
  const r = frame.getBoundingClientRect();
  if (x < r.left || x > r.right || y < r.top || y > r.bottom ||
      r.width < width - 4 || r.height < height - 4 ||
      r.width > width * 1.5 + 12 || r.height > height * 1.5 + 12) return null;
  return [r.width - 6, r.height - 6];
}

export async function probe(extension, samples = pages) {
  const downloads = mkdtempSync(join(tmpdir(), "pocketta-check-"));
  const session = "pocketta-" + downloads.slice(-6);
  let command;
  const run = (args, input) => {
    command = args[0];
    return execFileSync("agent-browser", ["--session", session, ...args], {
      input, encoding: "utf8", timeout: 50000, stdio: "pipe", maxBuffer: 4_000_000,
      env: { ...process.env, AGENT_BROWSER_EXTENSIONS: resolve(extension), AGENT_BROWSER_DOWNLOAD_PATH: downloads }
    });
  };
  const evaluate = code => JSON.parse(run(["--json", "eval", "--stdin"], code)).data.result;
  const invoke = (fn, ...args) => evaluate("(" + fn + ")(..." + JSON.stringify(args) + ")");
  const move = (x, y) => run(["mouse", "move", String(x), String(y)]);

  // Verify injection separately from live page assumptions.
  async function preflight() {
    const url = "https://chatgpt.com/ui-export-test";
    run(["open", "about:blank"]);
    run(["set", "viewport", "1280", "900"]);
    run(["network", "route", url, "--body", "{}"]);
    run(["open", url]);
    evaluate(`document.body.innerHTML = '<div data-dil-message-id="fixture"><div data-d-component="card" style="position:fixed;left:100px;top:100px;width:300px;height:150px">Pocketta</div></div>';true`);
    const ok = await until(() => {
      move(150, 140);
      return evaluate("!!" + chip);
    }, 5000);
    run(["network", "unroute", url]);
    return ok;
  }

  async function hover(name) {
    let stableMisses = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      // Leaving the initially pinned end via keyboard prevents the site
      // returning to it immediately after scrollIntoView.
      move(5, 5);
      run(["press", "Home"]);
      await wait(600);
      invoke(locate, name, true);
      await wait(650);
      const point = invoke(locate, name);
      if (!point || point.blocked) continue;
      move(point.x, point.y);
      await wait(350);
      move(point.x + 2, point.y);
      await until(() => evaluate("!!" + chip), 1400);
      // Only count a miss if the pointer actually stayed over the landmark.
      // A late layout shift, overlay or redirected scroll is inconclusive.
      const after = invoke(locate, name);
      if (!after?.hovered || after.blocked || ["x", "y", "width", "height"].some(key =>
        Math.abs(after[key] - point[key]) > 2)) continue;
      if (evaluate(`(() => {const button = ${chip}; if (!button) return false; button.click(); return true;})()`)) {
        return { state: "selection", point };
      }
      if (++stableMisses >= 2) return { state: "recognition" };
    }
    return { state: "obscured" };
  }

  async function check(page) {
    const result = { name: page.name, state: "unavailable", status: 0 };
    try {
      run(["open", page.url]);
      const ready = await until(() => {
        const info = invoke(inspectPage, page);
        result.status = info.status;
        if (info.state === "missing" || info.state === "unavailable") {
          result.state = info.state;
          return info;
        }
        if (info.state === "ready") {
          result.state = "target";
          if (invoke(locate, page.name)) return info;
        }
      }, 75000, 1800);
      if (ready?.state !== "ready") return result;
      const { point, state } = await hover(page.name);
      result.state = state;
      if (!point) return result;
      if (!await until(() => invoke(selected, point), 6000)) return result;
      await wait(450);
      const size = invoke(selected, point);
      if (!size) return result;
      const files = {};
      for (const format of ["png", "svg"]) {
        result.state = format;
        run(["press", format[0]]);
        run(["press", "Enter"]);
        const file = await until(() => {
          const name = readdirSync(downloads).find(name => name.endsWith("." + format));
          if (name) return readDownload(join(downloads, name), format);
          if (evaluate(`!!${picker}?.querySelector('#notice[data-open][data-kind="error"]')`)) return "error";
        }, 22000);
        if (!file || file === "error") return result;
        files[format] = file.toString("base64");
      }
      run(["open", "about:blank"]);
      for (const [format, data] of Object.entries(files)) {
        result.state = format;
        if (!invoke(validFile, format, data, ...size)) return result;
      }
      result.state = "ok";
    } catch (error) {
      // Never log raw browser errors: they can contain titles, filenames or URLs.
      result.stage = result.state;
      result.state = error.code === "ETIMEDOUT" ? "unavailable" : "browser";
    } finally {
      for (const file of readdirSync(downloads)) rmSync(join(downloads, file), { force: true, recursive: true });
    }
    return result;
  }

  const results = [];
  try {
    if (!await preflight()) throw new Error("Extension unavailable");
    for (const page of samples) {
      const result = await check(page);
      console.log(result.name, result.status, result.state, result.stage || "");
      results.push(result);
    }
  } catch (error) {
    console.log("Extension preflight failed", command, error.name, error.code || error.status);
    for (const page of samples.slice(results.length)) results.push({ name: page.name, state: "browser" });
  } finally {
    try { run(["close"]); } catch { /* Browser might not have started. */ }
    rmSync(downloads, { recursive: true, force: true });
  }
  return results;
}
