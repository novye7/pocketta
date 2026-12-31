import { readFileSync, statSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

// Chrome can reserve a zero-byte destination before finishing the download.
// Only inspect complete files and retry while the temporary file is renamed.
export function readDownload(path, format) {
  try {
    const stat = statSync(path, { throwIfNoEntry: false });
    if (!stat?.isFile() || !stat.size || stat.size > 12_000_000) return null;
    const bytes = readFileSync(path);
    const complete = format === "png" ? bytes.subarray(-8, -4).toString() === "IEND" :
      bytes.subarray(-24).toString().trimEnd().endsWith("</svg>");
    return complete ? bytes : null;
  } catch (error) {
    // A Windows writer can still hold the file exclusively after renaming it.
    if (error.code === "ENOENT" || (process.platform === "win32" && ["EBUSY", "EPERM"].includes(error.code))) return null;
    throw error;
  }
}

export async function waitForDownload(path, format) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const bytes = readDownload(path, format);
    if (bytes) return bytes;
    await wait(100);
  }
  throw new Error("No complete " + format.toUpperCase() + " download");
}
