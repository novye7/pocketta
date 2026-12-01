import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const output = new URL("dist/demo/", root);
const read = path => readFile(new URL(path, root), "utf8");
const copy = (from, to) => cp(new URL(from, root), new URL(to, output), { recursive: true });

await rm(output, { recursive: true, force: true });
await mkdir(new URL("assets/", output), { recursive: true });
await copy("demo/media/", "media/");
await Promise.all([
  copy("docs/media/pocketta-otter.webp", "assets/otter.webp"),
  copy("docs/media/cover.webp", "assets/cover.webp"),
  copy("assets/icon.svg", "media/favicon.svg"),
  copy("extension/icons/32.png", "media/favicon-32.png"),
]);

async function asset(name, extension, content) {
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 12);
  const path = `assets/${name}-${hash}.${extension}`;
  await writeFile(new URL(path, output), content);
  return "./" + path;
}

const modules = ["components", "color", "capture", "outline", "vector-source", "native-svg", "raster", "exporter", "picker", "hover"];
const engine = (await Promise.all(modules.map(name => read(`extension/${name}.js`)))).join("\n");
const glass = await read("demo/glass.js");
for (const [template, entry] of [["index", "site"], ["conversation", "conversation"]]) {
  const source = await read(`demo/${entry}.js`);
  const [script, css] = await Promise.all([
    asset(entry, "js", (template === "conversation" ? engine : glass) + "\n" + source),
    asset(entry, "css", await read(`demo/${entry}.css`)),
  ]);
  let page = (await read(`demo/${template}.html`))
    .replace(`./${entry}.js`, script)
    .replace(`./${entry}.css`, css);
  if (template === "conversation") {
    const actions = await read("demo/reply-actions.html");
    page = page.replaceAll("<!-- reply actions -->", () => actions);
    for (const id of ["attention", "chatgpt"]) {
      const transcript = await read(`demo/conversations/${id}.html`);
      page = page.replace(`<!-- ${id} -->`, () => "\n" + transcript + "\n");
    }
  }
  await writeFile(new URL(`${template}.html`, output), page);
}
