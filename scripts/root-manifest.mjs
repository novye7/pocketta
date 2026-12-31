import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { scriptsFor } from "../extension/modules.mjs";

// Keep extension/ self-contained for distribution. Check in the second entry
// point so a fresh checkout (including Download ZIP) also loads as-is.
export const rootManifest = new URL("../manifest.json", import.meta.url);
export const manifest = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url), "utf8"));
export const scripts = scriptsFor(manifest);

export function forRepository(manifest) {
  const result = structuredClone(manifest);
  const file = path => "extension/" + path;
  result.background.service_worker = file(result.background.service_worker);
  for (const entry of result.content_scripts) entry.js = entry.js.map(file);
  for (const icons of [result.icons, result.action.default_icon]) {
    for (const size of Object.keys(icons)) icons[size] = file(icons[size]);
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeFile(rootManifest, JSON.stringify(forRepository(manifest), null, 2) + "\n");
}
