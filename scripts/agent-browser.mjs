import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { win32 } from "node:path";

// npm's Windows .cmd and .ps1 shims need a shell. Resolve the executable
// from the same PATH entry instead. Keep spaces and non-ASCII paths intact.
export function windowsBrowser(path, exists = existsSync, arch = process.arch) {
  for (const entry of path.split(";")) {
    const dir = entry.trim().replace(/^"(.*)"$/, "$1");
    if (!win32.isAbsolute(dir)) continue;
    const direct = win32.join(dir, "agent-browser.exe");
    if (exists(direct)) return direct;
    const bin = win32.basename(dir).toLowerCase() === ".bin"
      ? win32.join(dir, "..", "agent-browser", "bin")
      : win32.join(dir, "node_modules", "agent-browser", "bin");
    for (const cpu of arch === "arm64" ? ["arm64", "x64"] : [arch]) {
      const file = win32.join(bin, "agent-browser-win32-" + cpu + ".exe");
      if (exists(file)) return file;
    }
  }
  throw new Error("Cannot find agent-browser for Windows. Install the CLI and add its npm bin directory to PATH.");
}

let executable;
export function browser(args, options = {}) {
  executable ??= process.platform === "win32" ? windowsBrowser(process.env.PATH || "") : "agent-browser";
  return execFileSync(executable, args, {
    encoding: "utf8", timeout: 120_000, maxBuffer: 4 * 1024 * 1024,
    stdio: "pipe", windowsHide: true, ...options
  });
}
