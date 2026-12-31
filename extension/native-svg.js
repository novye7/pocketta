(() => {
  "use strict";
  const VERSION = globalThis.chrome?.runtime?.getManifest?.().version ?? "standalone";
  if (globalThis.__chatgptUIExportSVG?.version === VERSION) return;
  const NS = "http://www.w3.org/2000/svg";
  const XLINK = "http://www.w3.org/1999/xlink";
  const { unsupported: svgError, bidi } = globalThis.__pockettaSVGSupport;
  const CJK_FALLBACKS = ['"PingFang SC"', '"Hiragino Sans GB"', '"Microsoft YaHei"', '"Noto Sans CJK SC"'];
  const TRANSPARENT = { r: 0, g: 0, b: 0, a: 0 };

  const number = value => Math.round(value * 1000) / 1000;
  const px = value => Number.parseFloat(value) || 0;

  // Keeps the page's own font resolution in browsers and adds concrete CJK
  // names for design tools that cannot resolve system keywords.
  function fontStack(family) {
    const parts = String(family || "sans-serif").split(",").map(part => part.trim()).filter(Boolean);
    // A CJK font often contains its own Latin glyphs. Putting it before
    // sans-serif or monospace changes the source font for the entire label.
    return [...new Set([...parts, ...CJK_FALLBACKS])].join(", ");
  }

  function gradientStops(value) {
    const stops = [];
    let depth = 0;
    let current = "";
    for (const character of value) {
      if (character === "(") depth++;
      else if (character === ")") depth--;
      if (character === "," && depth === 0) { stops.push(current); current = ""; continue; }
      current += character;
    }
    stops.push(current);
    return stops.map(stop => stop.trim());
  }

  function parseGradient(value) {
    const match = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/is.exec(value.trim());
    if (!match) return null;
    const [, repeating, kind, body] = match;
    const parts = gradientStops(body);
    // The first argument is a direction/shape only when it looks like one;
    // otherwise it is already the first colour stop.
    const isHead = /^\s*(to\s|-?[\d.]+(deg|grad|rad|turn)\b|circle\b|ellipse\b|closest-|farthest-|at\s|from\s|in\s)/i.test(parts[0]);
    const head = isHead ? parts.shift() : "";
    const stops = [];
    for (const part of parts) {
      const stop = /^(.*?)(?:\s+([\d.]+%|[\d.]+px))?$/.exec(part.trim());
      if (!stop) return null;
      stops.push({ color: stop[1].trim(), offset: stop[2] });
    }
    if (!stops.length) return null;
    const resolved = [];
    let previous = 0;
    for (let index = 0; index < stops.length; index++) {
      const explicit = stops[index].offset;
      let offset = explicit === undefined ? null : (explicit.endsWith("%") ? Number.parseFloat(explicit) / 100 : null);
      if (offset === null) {
        const remaining = stops.length - 1 - index;
        const next = stops[index + 1]?.offset;
        const target = next === undefined ? 1 : (next.endsWith("%") ? Number.parseFloat(next) / 100 : 1);
        offset = remaining === 0 ? 1 : previous + (target - previous) / (remaining + 1);
      }
      offset = Math.min(1, Math.max(offset, previous));
      resolved.push({ color: stops[index].color, offset });
      previous = offset;
    }
    if (kind === "linear") {
      const angle = /(-?[\d.]+)deg/.exec(head);
      let degrees = 180;
      if (angle) degrees = Number.parseFloat(angle[1]);
      else {
        const side = /to\s+(top|bottom|left|right)(?:\s+(top|bottom|left|right))?/.exec(head);
        if (side) {
          const [, first, second] = side;
          const corner = { "right": 90, "left": 270, "top": 0, "bottom": 180 };
          if (second) {
            const horizontal = ["left", "right"].includes(first) ? first : second;
            const vertical = ["top", "bottom"].includes(first) ? first : second;
            degrees = { "top right": 45, "top left": 315, "bottom right": 135, "bottom left": 225 }[`${vertical} ${horizontal}`] ?? 180;
          } else degrees = corner[first] ?? 180;
        }
      }
      return { kind, repeating: Boolean(repeating), degrees, stops: resolved };
    }
    const at = /at\s+(-?[\d.]+%|-?[\d.]+px)?\s*(-?[\d.]+%|-?[\d.]+px)?/.exec(head);
    const position = value => value === undefined ? 0.5 : value.endsWith("%") ? Number.parseFloat(value) / 100 : null;
    return {
      kind, repeating: Boolean(repeating), stops: resolved,
      cx: position(at?.[1]), cy: position(at?.[2]),
      shape: /\bcircle\b/.test(head) ? "circle" : "ellipse"
    };
  }

  function boxShadowParts(value) {
    if (!value || value === "none") return [];
    return gradientStops(value).map(shadow => {
      const inset = /\binset\b/.test(shadow);
      const color = shadow.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\([^()]*(?:\([^()]*\)[^()]*)*\)|#[0-9a-f]{3,8}\b/i);
      const lengths = shadow.replace(color?.[0] || "", "").replace(/\binset\b/, "").trim().split(/\s+/).filter(Boolean).map(Number.parseFloat);
      const [dx = 0, dy = 0, blur = 0, spread = 0] = lengths;
      return { inset, color: color?.[0] || "rgba(0, 0, 0, 0.5)", dx, dy, blur, spread };
    });
  }

  function render({ scene, ambient = "transparent", surface = "page", outline = false, signal }) {
    const Color = globalThis.__chatgptUIExportColor;
    const check = () => {
      if (signal?.aborted) throw new DOMException("导出已取消", "AbortError");
    };
    check();
    const { width, height } = scene;
    const root = document.createElementNS(NS, "svg");
    root.setAttribute("xmlns", NS);
    root.setAttribute("xmlns:xlink", XLINK);
    root.setAttribute("width", String(number(width)));
    root.setAttribute("height", String(number(height)));
    root.setAttribute("viewBox", `0 0 ${number(width)} ${number(height)}`);
    const language = (scene.root.node?.closest("[lang]")?.getAttribute("lang")) || document.documentElement.lang;
    if (language) root.setAttribute("lang", language);
    const defs = document.createElementNS(NS, "defs");
    root.append(defs);
    let counter = 0;
    const create = (name, attrs, parent = root) => {
      const node = document.createElementNS(NS, name);
      for (const [key, value] of Object.entries(attrs)) if (value !== undefined && value !== null) node.setAttribute(key, String(value));
      parent.append(node);
      return node;
    };
    const nextId = prefix => `${prefix}-${++counter}`;

    // ---- paint helpers ----
    const resolve = value => {
      const parsed = Color.resolveColor(value);
      return parsed || TRANSPARENT;
    };
    const paint = (value, name = "fill") => {
      const parsed = resolve(value);
      // Alpha lives only in the opacity attribute; putting it in the colour too
      // would apply it twice.
      const opacity = name === "stop-color" ? "stop-opacity" : `${name}-opacity`;
      return { [name]: Color.formatOpaque(parsed), ...(parsed.a < 1 ? { [opacity]: number(parsed.a) } : {}) };
    };
    // Fills a colourless slot with a value the palette can still reach.
    const paintGradient = (value, box, parent) => {
      const gradient = parseGradient(value);
      if (!gradient) return null;
      const id = nextId("ui-gradient");
      const node = gradient.kind === "linear"
        ? create("linearGradient", { id, gradientUnits: "userSpaceOnUse", ...Color.gradientLine(box, gradient.degrees) }, defs)
        : create("radialGradient", {
          id, gradientUnits: "objectBoundingBox",
          cx: number(gradient.cx), cy: number(gradient.cy), r: number(gradient.shape === "circle" ? 0.5 : 0.7071)
        }, defs);
      if (gradient.repeating) node.setAttribute("spreadMethod", "repeat");
      for (const stop of gradient.stops) create("stop", { offset: number(stop.offset), ...paint(stop.color, "stop-color") }, node);
      return `url(#${id})`;
    };
    const radius = (value, size) => {
      if (!/^-?(?:\d*\.)?\d+(?:e[+-]?\d+)?(?:px|%)?$/i.test(value)) {
        throw svgError("SVG 暂不支持这个圆角表达式");
      }
      return value.endsWith("%") ? px(value) * size / 100 : px(value);
    };
    const rounded = (box, style, inset = 0) => {
      const x = box.x + inset;
      const y = box.y + inset;
      const w = Math.max(0, box.width - inset * 2);
      const h = Math.max(0, box.height - inset * 2);
      const keys = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
      const radii = keys.map(key => {
        const parts = String(style[key] || "0").split(" ");
        return [
          Math.max(0, radius(parts[0], box.width)),
          Math.max(0, radius(parts[1] || parts[0], box.height))
        ];
      });
      // CSS Backgrounds §4.5: overlapping corner radii share ONE reduction
      // factor, across both axes and all four corners. Independent half-width /
      // half-height clamps turn a large circular radius into an ellipse.
      const fit = (length, sum) => sum ? length / sum : 1;
      const factor = Math.min(1,
        fit(box.width, radii[0][0] + radii[1][0]),
        fit(box.width, radii[3][0] + radii[2][0]),
        fit(box.height, radii[0][1] + radii[3][1]),
        fit(box.height, radii[1][1] + radii[2][1]));
      // Border centre lines and inset rings derive from the resolved outer
      // corners, so resolve overlap before subtracting the inset.
      const corners = radii.map(pair => pair.map(value => Math.max(0, value * factor - inset)));
      const [[a, b], [c, d], [e, f], [g, i]] = corners;
      // Elliptical arcs, as CSS corners are; a zero radius degrades to a line.
      const arc = (rx, ry, tx, ty) => rx && ry ? `A${number(rx)} ${number(ry)} 0 0 1 ${number(tx)} ${number(ty)}` : `L${number(tx)} ${number(ty)}`;
      return `M${number(x + a)} ${number(y)}H${number(x + w - c)}${arc(c, d, x + w, y + d)}V${number(y + h - f)}${arc(e, f, x + w - e, y + h)}H${number(x + g)}${arc(g, i, x, y + h - i)}V${number(y + b)}${arc(a, b, x + a, y)}Z`;
    };

    // A CSS border is the area between two rounded boxes. Stroking an
    // elliptical centre line does not produce those inner and outer ellipses.
    const ring = (box, style, width) => rounded(box, style) +
      (box.width > width * 2 && box.height > width * 2 ? rounded(box, style, width) : "");

    function shadowPaths(box, style, parent, inset) {
      for (const shadow of boxShadowParts(style["box-shadow"]).reverse()) {
        if (shadow.inset !== inset) continue;
        if (shadow.inset) {
          // The common inset ring (`0 0 0 Npx inset`) is drawn exactly; anything
          // with an offset or blur needs a blur pass, which this renderer leaves
          // to the PNG path.
          if (shadow.dx || shadow.dy || shadow.blur) throw svgError("SVG 暂不支持这个内阴影效果");
          if (shadow.spread <= 0) continue;
          create("path", {
            d: ring(box, style, shadow.spread), "fill-rule": "evenodd", ...paint(shadow.color)
          }, parent);
          continue;
        }
        const pad = Math.abs(shadow.dx) + Math.abs(shadow.dy) + shadow.blur * 3 + shadow.spread * 2 + 2;
        const filterId = nextId("ui-shadow");
        const filter = create("filter", {
          id: filterId, filterUnits: "userSpaceOnUse",
          x: number(box.x - pad), y: number(box.y - pad),
          width: number(box.width + pad * 2), height: number(box.height + pad * 2)
        }, defs);
        create("feGaussianBlur", { stdDeviation: shadow.blur ? number(shadow.blur / 2) : 0 }, filter);
        create("path", {
          d: rounded({ x: box.x + shadow.dx, y: box.y + shadow.dy, width: box.width, height: box.height }, style, -shadow.spread),
          ...paint(shadow.color), filter: `url(#${filterId})`
        }, parent);
      }
    }

    function boxPaint(box, style, parent) {
      shadowPaths(box, style, parent, false);
      // CSS paints the colour first, then the image layers from last to first.
      const background = resolve(style["background-color"]);
      if (background.a > 0) create("path", { d: rounded(box, style), ...paint(style["background-color"]) }, parent);
      if (style["background-image"] && style["background-image"] !== "none") {
        for (const layer of gradientStops(style["background-image"]).reverse()) {
          if (layer === "none") continue;
          const fill = paintGradient(layer, box, parent);
          if (!fill) throw svgError("SVG 暂不支持这个背景图案");
          create("path", { d: rounded(box, style), fill }, parent);
        }
      }
      const edges = ["top", "right", "bottom", "left"];
      const widths = edges.map(edge => px(style[`border-${edge}-width`]));
      const colors = edges.map(edge => style[`border-${edge}-color`]);
      const styles = edges.map(edge => style[`border-${edge}-style`]);
      const dash = (width, value, length) => {
        if (value === "dotted") return `${number(width)} ${number(width)}`;
        if (value !== "dashed") return undefined;
        const mark = width * (width < 3 ? 3 : 2);
        const gap = mark - width;
        if (!length) return `${number(mark)} ${number(gap)}`;
        // Straight borders distribute the gaps so both ends have ink.
        const count = Math.round((length + gap) / (mark + gap));
        if (count < 2) return undefined;
        return `${number(mark)} ${number(Math.max(0, length - mark * count) / (count - 1))}`;
      };
      if (widths.every(width => width === widths[0]) && colors.every(color => color === colors[0]) && styles.every(style => style === styles[0])) {
        if (widths[0] && !["none", "hidden"].includes(styles[0])) {
          create("path", styles[0] === "solid" ? {
            d: ring(box, style, widths[0]), "fill-rule": "evenodd", ...paint(colors[0])
          } : {
            d: rounded(box, style, widths[0] / 2), fill: "none", ...paint(colors[0], "stroke"),
            "stroke-width": widths[0], "stroke-dasharray": dash(widths[0], styles[0])
          }, parent);
        }
      } else {
        const { x, y, width: w, height: h } = box;
        const lines = [
          `M${number(x)} ${number(y + widths[0] / 2)}H${number(x + w)}`,
          `M${number(x + w - widths[1] / 2)} ${number(y)}V${number(y + h)}`,
          `M${number(x)} ${number(y + h - widths[2] / 2)}H${number(x + w)}`,
          `M${number(x + widths[3] / 2)} ${number(y)}V${number(y + h)}`
        ];
        edges.forEach((edge, index) => {
          if (!widths[index] || ["none", "hidden"].includes(styles[index])) return;
          create("path", {
            d: lines[index], fill: "none", ...paint(colors[index], "stroke"),
            "stroke-width": widths[index], "stroke-dasharray": dash(widths[index], styles[index], index % 2 ? h : w)
          }, parent);
        });
      }
      const outlineWidth = px(style["outline-width"]);
      if (outlineWidth && !["none", "hidden"].includes(style["outline-style"])) {
        const offset = px(style["outline-offset"]);
        create("path", {
          d: rounded({ x: box.x - offset, y: box.y - offset, width: box.width + offset * 2, height: box.height + offset * 2 }, style, outlineWidth / 2),
          fill: "none", ...paint(style["outline-color"], "stroke"), "stroke-width": outlineWidth,
          "stroke-dasharray": dash(outlineWidth, style["outline-style"])
        }, parent);
      }
      shadowPaths(box, style, parent, true);
    }

    // ---- text ----
    // Canvas font bounds and inline layout can round differently, especially
    // at high device scales. A zero-height inline block sits on the browser's
    // baseline. Measure it once per font and line height, outside the card.
    const metricsCache = new Map();
    function fontMetrics(style) {
      const key = `${style["font-style"]} ${style["font-weight"]} ${style["font-size"]}/${style["line-height"]} ${style["font-family"]}`;
      if (!metricsCache.has(key)) {
        const host = document.createElement("div");
        host.style.cssText = "all:initial;position:fixed;inset:0 auto auto 0;width:0;height:0;contain:strict;visibility:hidden;pointer-events:none";
        const line = document.createElement("div");
        line.style.font = key;
        line.style.whiteSpace = "nowrap";
        const marker = document.createElement("span");
        marker.style.display = "inline-block";
        line.append("Hg", marker);
        host.attachShadow({ mode: "closed" }).append(line);
        document.documentElement.append(host);
        try {
          const range = document.createRange();
          range.selectNodeContents(line.firstChild);
          const baseline = marker.getBoundingClientRect().top;
          const box = range.getBoundingClientRect();
          if (!box.height) throw svgError("无法确定文字的位置", "svg-text");
          metricsCache.set(key, { descent: box.bottom - baseline, offset: baseline - line.getBoundingClientRect().top });
        } finally {
          host.remove();
        }
      }
      return metricsCache.get(key);
    }

    function textLines(runs) {
      const lines = [];
      for (const run of runs) {
        const line = lines[lines.length - 1];
        if (line && Math.abs(line.baseline - run.baseline) < 0.75) {
          line.runs.push(run);
          continue;
        }
        lines.push({ baseline: run.baseline, runs: [run] });
      }
      return lines;
    }

    // Outlined text: one shared path per distinct glyph, placed with <use>.
    const Outline = globalThis.__chatgptUIExportOutline;
    if (outline) Outline.clearCache?.();
    const glyphIds = new Map();
    function outlinedLine(line, characters, baseline, style, parent) {
      const group = create("g", { ...paint(style.color), "aria-label": characters.join("").trim() }, parent);
      line.runs.forEach((run, index) => {
        if (!characters[index].trim()) return;
        const glyph = Outline.glyph(style, characters[index]);
        if (glyph.empty) return;
        if (!glyphIds.has(glyph)) {
          glyphIds.set(glyph, nextId("ui-glyph"));
          create("path", { id: glyphIds.get(glyph), d: glyph.d }, defs);
        }
        const href = `#${glyphIds.get(glyph)}`;
        create("use", { href, "xlink:href": href, x: number(run.x), y: number(baseline) }, group);
      });
    }

    // Decoration propagates through inline descendants, even when their own
    // computed text-decoration-line is "none". Keep it when outlining too.
    function decorate(line, baseline, style, parent) {
      const kind = style["text-decoration-line"];
      const size = px(style["font-size"]);
      const length = (value, fallback) => value.endsWith("px") ? px(value) : value.endsWith("%") ? px(value) * size / 100 : fallback;
      const thickness = length(style["text-decoration-thickness"], Math.max(1, Math.round(size / 16)));
      const pattern = style["text-decoration-style"];
      let left = Infinity, right = -Infinity;
      for (const run of line.runs) {
        left = Math.min(left, run.x);
        right = Math.max(right, run.x + run.width);
      }
      const rule = offset => create("path", {
        d: `M${number(left)} ${number(Math.round(baseline + offset) + thickness / 2)}H${number(right)}`,
        ...paint(style["text-decoration-color"], "stroke"), "stroke-width": number(thickness),
        "stroke-dasharray": pattern === "dotted" ? thickness : pattern === "dashed" ? thickness * 3 : undefined
      }, parent);
      if (kind.includes("underline")) rule(length(style["text-underline-offset"], thickness));
      if (kind.includes("line-through")) rule(-size * 0.32);
    }

    function textNode(record, parent, decoration) {
      const style = record.style;
      if (!record.runs.length) return;
      const metrics = fontMetrics(style);
      const transform = style["text-transform"];
      const attribute = family => ({ "font-family": family, "font-size": px(style["font-size"]), "font-weight": style["font-weight"], "font-style": style["font-style"] });
      for (const line of textLines(record.runs)) {
        const baseline = line.runs[0].baseline - metrics.descent;
        if (decoration) decorate(line, baseline, decoration, parent);
        let text = line.runs.map(run => run.text).join("");
        if (transform === "uppercase") text = text.toUpperCase();
        else if (transform === "lowercase") text = text.toLowerCase();
        else if (transform === "capitalize") text = text.replace(/(^|\s)(\S)/g, (all, space, letter) => space + letter.toUpperCase());
        // Per-character SVG x coordinates break Arabic joining and can
        // reorder embedded numbers. Shape each bidi line as a single run in
        // both SVG text and canvas outlines, anchored at the physical edge.
        const rtl = style.direction === "rtl";
        const shaped = rtl || bidi(text);
        let anchor = line.runs[0].x;
        if (shaped) {
          const left = line.runs.reduce((x, r) => Math.min(x, r.x), Infinity);
          const right = line.runs.reduce((x, r) => Math.max(x, r.x + r.width), -Infinity);
          anchor = rtl ? right : left;
          if (outline) {
            if (style["letter-spacing"] !== "normal" || !["normal", "0px"].includes(style["word-spacing"])) {
              Outline.unavailable("部分文字间距无法保留");
            }
            outlinedLine({ runs: [{ x: left }] }, [text], baseline, style, parent);
            continue;
          }
        }
        if (outline) {
          // Case changes can alter the character count; fall back to the source.
          const characters = Array.from(text);
          outlinedLine(line, characters.length === line.runs.length ? characters : line.runs.map(run => run.text), baseline, style, parent);
          continue;
        }
        const positioned = !shaped && line.runs.length > 1 && Array.from(text).length === line.runs.length;
        const node = create("text", {
          ...paint(style.color), "xml:space": "preserve",
          ...attribute(fontStack(style["font-family"])),
          x: positioned ? line.runs.map(run => number(run.x)).join(" ") : number(anchor),
          y: Math.round(baseline),
          style: style["-webkit-font-smoothing"] === "antialiased" ? "-webkit-font-smoothing:antialiased" : undefined,
          "letter-spacing": style["letter-spacing"] !== "normal" ? style["letter-spacing"] : undefined,
          "font-feature-settings": style["font-feature-settings"] !== "normal" ? style["font-feature-settings"] : undefined,
          direction: shaped ? style.direction : undefined,
          "unicode-bidi": shaped ? "isolate" : undefined
        }, parent);
        node.textContent = text;
      }
    }

    function vector(record) {
      const importer = globalThis.__pockettaVectorSource;
      const image = record.media === "image";
      const source = image ? importer.fromImage(record.copy.getAttribute("src")) : record.node;
      const svg = importer.read(image ? null : source, image ? source : record.copy, nextId);
      const { x, y, width, height } = record.rect;
      svg.setAttribute("width", width);
      svg.setAttribute("height", height);
      if (outline) importer.outline(svg);
      svg.setAttribute("x", x);
      svg.setAttribute("y", y);
      return svg;
    }

    function control(record, parent) {
      const box = record.rect;
      const style = record.style;
      const size = Math.min(box.width, box.height);
      const accent = Color.resolveColor(style["accent-color"]) ? style["accent-color"] : style.color;
      const attrs = { ...paint(record.checked ? accent : "rgb(255, 255, 255)"), stroke: "#999999", "stroke-width": 1 };
      if (record.control === "radio") {
        create("circle", { cx: number(box.x + box.width / 2), cy: number(box.y + box.height / 2), r: number(Math.max(0, size / 2 - 1)), ...attrs }, parent);
        return;
      }
      create("rect", { x: number(box.x + 0.5), y: number(box.y + 0.5), width: number(Math.max(0, box.width - 1)), height: number(Math.max(0, box.height - 1)), rx: 3, ...attrs }, parent);
      if (record.checked) {
        create("path", { d: `M${number(box.x + box.width * 0.2)} ${number(box.y + box.height * 0.5)}l${number(box.width * 0.2)} ${number(box.height * 0.2)}l${number(box.width * 0.4)} ${number(-box.height * 0.4)}`, fill: "none", stroke: "#ffffff", "stroke-width": 1.5 }, parent);
      }
    }

    // Apply the shape to the paint itself, not just its descendants. Unknown
    // masks (or clipped text we cannot safely subset) need browser layout.
    function shapeClip(record, group) {
      const value = record.style["clip-path"];
      const reject = () => { throw svgError("SVG 无法保留这个裁剪形状"); };
      if (record.style["mask-image"] !== "none") reject();
      if (value === "none") return;
      const polygon = /^polygon\((?:(evenodd|nonzero),\s*)?(.+)\)$/.exec(value);
      if (!polygon || record.children.length || record.media || record.kind === "icon") reject();
      const { x, y, width, height } = record.rect;
      const coordinate = (part, start, size) => {
        if (!/^-?(?:\d*\.)?\d+(?:px|%)?$/.test(part)) reject();
        return number(start + px(part) * (part.endsWith("%") ? size / 100 : 1));
      };
      const points = polygon[2].split(",").map(pair => {
        const parts = pair.trim().split(/\s+/);
        if (parts.length !== 2) reject();
        return coordinate(parts[0], x, width) + "," + coordinate(parts[1], y, height);
      });
      const clip = create("clipPath", { id: nextId("ui-shape") }, defs);
      create("polygon", { points: points.join(" "), "clip-rule": polygon[1] }, clip);
      group.setAttribute("clip-path", `url(#${clip.id})`);
    }

    // Promote explicitly layered descendants through ordinary wrappers only.
    // Their measured positions are already relative to the export. Preserve
    // groups that apply clipping, compositing, transforms or text decorations.
    function paintOrder(record) {
      const layout = /flex|grid/.test(record.style.display);
      const items = [];
      for (const child of record.children) {
        const style = child.style;
        const positioned = child.kind !== "text" && style.position !== "static";
        const indexed = child.kind !== "text" && (positioned || layout) && style["z-index"] !== "auto";
        const grouped = style.transform !== "none" || Number(style.opacity) < 1;
        const level = indexed ? px(style["z-index"]) : 0;
        const order = layout ? px(style.order) : 0;
        const layer = level || (positioned || grouped || indexed ? 0.5 : 0);
        if (!child.children?.length) {
          items.push({ child, layer, order });
          continue;
        }
        const nested = paintOrder(child);
        const isolate = indexed || grouped || child.clip || style.isolation === "isolate" ||
          style.contain !== "none" || style["clip-path"] !== "none" || style["text-decoration-line"] !== "none" ||
          ["fixed", "sticky"].includes(style.position);
        const local = isolate ? nested : nested.filter(item => Math.abs(item.layer) < 1);
        items.push({ child: { ...child, children: local.map(item => item.child) }, layer, order });
        if (!isolate) for (const item of nested) if (Math.abs(item.layer) >= 1) items.push(item);
      }
      return items.sort((a, b) => a.layer - b.layer || a.order - b.order);
    }

    function drawMarker({ marker, rect, style }, group) {
      const { size, color, inside, font, text, width } = marker;
      const { x, y } = rect;
      const type = style["list-style-type"];
      const rtl = style.direction === "rtl";
      const cy = y + (px(style["line-height"]) || size * 1.2) / 2;
      if (text) {
        // Marker glyphs have no Range. Reconstruct the first line's range
        // bottom so the number and its label use exactly the same baseline.
        const metrics = fontMetrics(font);
        const baseline = y + px(style["border-top-width"]) + px(style["padding-top"]) + metrics.offset + metrics.descent;
        const left = inside ? x + px(style["padding-left"]) : x - width;
        const runs = [{ text, baseline, height: 0, width, x: left }];
        return textNode({ style: font, text, runs }, group);
      }
      const start = rtl ? x + rect.width : x;
      const cx = start + (rtl ? -1 : 1) * size * (inside ? 0.4 : -0.9);
      const side = Math.max(1, Math.floor(size / 3));
      if (type.startsWith("disclosure-")) {
        const half = size * 0.32;
        const arrow = type === "disclosure-open"
          ? [[-1, -0.7], [1, -0.7], [0, 1]]
          : [[-0.8, -1], [-0.8, 1], [1, 0]];
        const points = arrow.map(([dx, dy]) => [number(cx + dx * half * (rtl ? -1 : 1)), number(cy + dy * half)].join(","));
        create("polygon", { points: points.join(" "), ...paint(color) }, group);
      } else if (type === "square") {
        create("rect", { x: cx - side / 2, y: cy - side / 2, width: side, height: side, ...paint(color) }, group);
      } else {
        const fill = type === "circle" ? { fill: "none", ...paint(color, "stroke") } : paint(color);
        create("circle", { cx, cy, r: side / 2, ...fill }, group);
      }
    }

    // ---- walk ----
    function draw(record, parent, decoration) {
      switch (record.kind) {
        case "text": return textNode(record, parent, decoration);
        case "pseudo": {
          const group = create("g", {}, parent);
          shapeClip(record, group);
          return boxPaint(record.rect, record.style, group);
        }
        default: break;
      }
      const style = record.style;
      if (style.filter !== "none" || style["backdrop-filter"] !== "none" || style["mix-blend-mode"] !== "normal") throw svgError("SVG 暂不支持滤镜或混合效果");
      const group = create("g", {
        opacity: Number(style.opacity) !== 1 ? style.opacity : undefined,
        transform: record.matrix ? `matrix(${record.matrix.join(" ")})` : undefined
      }, parent);
      shapeClip(record, group);
      if (record.media === "image" || record.kind === "icon") {
        group.append(vector(record));
      } else if (record.media === "control") {
        control(record, group);
      } else {
        boxPaint(record.rect, style, group);
        if (record.marker) drawMarker(record, group);
        let target = group;
        if (record.clip) {
          const clip = create("clipPath", { id: nextId("ui-clip"), clipPathUnits: "userSpaceOnUse" }, defs);
          create("path", { d: rounded(record.rect, style) }, clip);
          target = create("g", { "clip-path": `url(#${clip.id})` }, group);
        }
        const inherited = style["text-decoration-line"] !== "none" ? style : decoration;
        for (const child of record.children) draw(child, target, inherited);
      }
    }

    if (ambient && ambient !== "transparent" && surface !== "transparent") {
      create("rect", { x: 0, y: 0, width: number(width), height: number(height), ...paint(ambient) });
    }
    const content = create("g", { transform: "translate(0 0)" }, root);
    const { root: sceneRoot } = scene;
    const outer = create("g", {}, content);
    draw({ ...sceneRoot, children: paintOrder(sceneRoot).map(item => item.child) }, outer);
    check();
    const output = sceneRoot.media === "image" ? outer.querySelector("svg") : root;
    const xml = new XMLSerializer().serializeToString(output).replace(/[^\x00-\x7f]/gu, character => `&#x${character.codePointAt(0).toString(16)};`);
    return { svg: `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`, width, height };
  }

  globalThis.__chatgptUIExportSVG = Object.freeze({ version: VERSION, render, parseGradient, boxShadowParts, fontStack });
})();
