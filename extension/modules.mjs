// Shared by the MV3 worker, the demo bundle and the browser fixtures.
// Chrome resolves injected files from the loaded directory. The lazy modules
// always sit next to the worker, including when the repository itself is loaded.
const picker = [
  "color.js", "viewport.js", "svg-support.js", "images.js", "capture.js", "outline.js", "vector-source.js",
  "native-svg.js", "raster.js", "exporter.js", "image-access.js", "clipboard.js", "picker.js"
];

export function scriptsFor(manifest) {
  const worker = manifest.background.service_worker;
  const directory = worker.slice(0, worker.lastIndexOf("/") + 1);
  return [...manifest.content_scripts[0].js, ...picker.map(file => directory + file)];
}
