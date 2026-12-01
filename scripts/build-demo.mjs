import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const output = new URL("dist/demo/", root);
const read = path => readFile(new URL(path, root), "utf8");
const copy = (from, to) => cp(new URL(from, root), new URL(to, output), { recursive: true });

await rm(output, { recursive: true, force: true });
await mkdir(new URL("assets/", output), { recursive: true });
await Promise.all([
  copy("assets/icon.svg", "assets/icon.svg"),
  copy("docs/media/pocketta-otter.webp", "assets/otter.webp"),
  copy("docs/media/cover.webp", "assets/cover.webp"),
  copy("demo/media/", "media/"),
]);

async function asset(name, extension, content) {
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 12);
  const path = `assets/${name}-${hash}.${extension}`;
  await writeFile(new URL(path, output), content);
  return "./" + path;
}

const modules = ["components", "color", "capture", "outline", "vector-source", "native-svg", "raster", "exporter", "picker", "hover"];
const engine = (await Promise.all(modules.map(name => read(`extension/${name}.js`)))).join("\n");
const [runtime, site, css] = await Promise.all([
  asset("pocketta", "js", engine),
  asset("site", "js", await read("demo/site.js")),
  asset("site", "css", await read("demo/site.css")),
]);
let page = (await read("demo/index.html"))
  .replace("<!-- POCKETTA_RUNTIME -->", `<script defer data-pocketta-demo src="${runtime}"></script>`)
  .replace("./site.js", site)
  .replace("./site.css", css);
for (const id of ["attention", "chatgpt"]) {
  const transcript = await read(`demo/conversations/${id}.html`);
  page = page.replace(`<!-- ${id} -->`, () => "\n" + transcript + "\n");
}
await writeFile(new URL("index.html", output), page);
