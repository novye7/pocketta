// Each pill samples the toolbar's light field. Displace only its rounded rim,
// leaving the controls and their hit areas untouched.
document.addEventListener("DOMContentLoaded", () => {
  const bar = document.querySelector(".safari-bar");
  const lenses = [...bar.querySelectorAll(".lens")];
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  bar.append(svg);
  function primitive(tag, attributes, parent) {
    const node = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    parent.append(node);
    return node;
  }
  const filters = lenses.map((lens, i) => {
    const id = "safari-glass-" + i;
    const filter = primitive("filter", { id, x: "0%", y: "0%", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" }, svg);
    const map = primitive("feImage", { width: "100%", height: "100%", preserveAspectRatio: "none", result: "lens-map" }, filter);
    primitive("feDisplacementMap", { in: "SourceGraphic", in2: "lens-map", scale: 11, xChannelSelector: "R", yChannelSelector: "G" }, filter);
    lens.style.setProperty("--lens-filter", "url(#" + id + ")");
    return map;
  });

  function rimMap(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const pixels = context.createImageData(width, height);
    const radius = Math.min(width, height) / 2;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const nx = x + .5 - Math.max(radius, Math.min(width - radius, x + .5));
        const ny = y + .5 - height / 2;
        const distance = Math.hypot(nx, ny);
        const depth = Math.max(0, Math.min(1, (radius - distance) / 6));
        const bend = Math.sin(Math.PI * depth) * 118 / Math.max(1, distance);
        const i = 4 * (y * width + x);
        pixels.data[i] = 128 - nx * bend;
        pixels.data[i + 1] = 128 - ny * bend;
        pixels.data[i + 2] = 128;
        pixels.data[i + 3] = 255;
      }
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL();
  }
  const sizes = [];
  function sample() {
    const scene = bar.getBoundingClientRect();
    bar.style.setProperty("--sample-size", scene.width + "px " + scene.height + "px");
    lenses.forEach((lens, i) => {
      const rect = lens.getBoundingClientRect();
      lens.style.setProperty("--sample-offset", (scene.left - rect.left) + "px " + (scene.top - rect.top) + "px");
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const size = width + "x" + height;
      if (sizes[i] === size) return;
      filters[i].setAttribute("href", rimMap(width, height));
      sizes[i] = size;
    });
  }
  let timer;
  const observer = new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(sample, 70);
  });
  for (const element of [bar, ...lenses]) observer.observe(element);
  sample();
}, { once: true });
