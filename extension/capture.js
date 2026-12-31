(() => {
  "use strict";
  const VERSION = globalThis.chrome?.runtime?.getManifest?.().version ?? "standalone";
  if (globalThis.__chatgptUIExportCapture?.version === VERSION) return;

  const { unsupported: svgError } = globalThis.__pockettaSVGSupport;
  const Images = globalThis.__pockettaImages;
  const MAX_NODES = 8_000;
  const MAX_CHARACTERS = 120_000;
  const MAX_EMBEDDED_NODES = 16_000;
  const STYLE_PROPERTIES = [
    "display", "visibility", "opacity", "position", "overflow-x", "overflow-y", "box-sizing",
    "background-color", "background-image", "box-shadow", "color", "outline-color", "outline-width", "outline-style", "outline-offset",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
    "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
    "-webkit-font-smoothing", "font-family", "font-size", "font-weight", "font-style", "font-stretch", "font-feature-settings", "font-variation-settings",
    "line-height", "letter-spacing", "word-spacing", "text-align", "text-indent", "text-transform", "text-decoration-color", "text-decoration-line",
    "text-decoration-style", "text-decoration-thickness", "text-underline-offset",
    "white-space", "word-break", "overflow-wrap", "direction", "writing-mode", "tab-size",
    "transform", "filter", "backdrop-filter", "mix-blend-mode", "object-fit", "object-position", "z-index", "color-scheme",
    "accent-color", "caret-color", "list-style-type", "list-style-position", "order",
    "clip-path", "mask-image", "text-overflow", "padding-left", "padding-right", "padding-top", "isolation", "contain"
  ];
  const SKIP_TAGS = new Set(["script", "style", "link", "meta", "base", "template", "source", "option", "title", "desc", "noscript"]);
  const UNSUPPORTED_TAGS = new Set(["canvas", "iframe", "audio", "video", "object", "embed"]);

  function assertActive(signal) {
    if (signal?.aborted) throw new DOMException("导出已取消", "AbortError");
  }

  // Long loops pause for the page now and then. The pause is taken when time
  // is up rather than every so many nodes, because nested timers are clamped to
  // 4 ms each and used to add up to a third of a large export.
  function pacer(signal) {
    let last = performance.now();
    return {
      due: () => performance.now() - last > 16,
      async rest() {
        await (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise(resolve => setTimeout(resolve, 0)));
        last = performance.now();
        assertActive(signal);
      }
    };
  }

  function bounded(promise, signal, ms, message) {
    return new Promise((resolve, reject) => {
      const abort = () => finish(reject, new DOMException("导出已取消", "AbortError"));
      const timer = setTimeout(() => finish(reject, new Error(message)), ms);
      const finish = (settle, value) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        settle(value);
      };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
      Promise.resolve(promise).then(value => finish(resolve, value), error => finish(reject, error));
    });
  }

  function blobAsDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("无法读取图片资源。"));
      reader.readAsDataURL(blob);
    });
  }

  const styleRecord = style => {
    const record = {};
    for (const property of STYLE_PROPERTIES) record[property] = style.getPropertyValue(property);
    return record;
  };

  // Layout can trigger a web font download. Only wait for families used in
  // this selection, so a font elsewhere in a long conversation can't block it.
  function pendingFonts(nodes) {
    const family = name => name.trim().replace(/^["']|["']$/g, "").toLowerCase();
    const used = new Set();
    for (const node of nodes) {
      for (const name of getComputedStyle(node).fontFamily.split(",")) used.add(family(name));
    }
    return [...document.fonts].filter(face => face.status === "loading" && used.has(family(face.family)));
  }

  // Resource fetching and cooperative yields split capture across frames.
  // Never combine an old clone with newer content or layout. MutationObserver
  // alone misses scrolling, form properties and responsive image changes.
  function watch(source, originals, rect) {
    const live = node => {
      if (node instanceof HTMLInputElement) return [node.value, node.checked, node.indeterminate];
      if (node instanceof HTMLTextAreaElement) return node.value;
      if (node instanceof HTMLOptionElement) return node.selected;
      if (node instanceof HTMLImageElement) return node.currentSrc || node.src;
      return null;
    };
    const state = () => JSON.stringify(originals.map(node => [node.scrollLeft, node.scrollTop, live(node)]));
    const initial = state();
    let changed = false;
    const observer = new MutationObserver(() => { changed = true; });
    observer.observe(source, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let parent = source.parentElement; parent; parent = parent.parentElement) {
      observer.observe(parent, { attributeFilter: ["class", "style", "dir", "hidden", "data-theme"] });
    }
    return {
      check() {
        const now = source.getBoundingClientRect();
        if (!source.isConnected || changed || observer.takeRecords().length ||
            ["x", "y", "width", "height"].some(k => rect[k] !== now[k]) || state() !== initial) {
          throw Object.assign(new Error("内容已变化，请确认后重试。"), { code: "changed" });
        }
      },
      close: () => observer.disconnect()
    };
  }

  /**
   * Clones the component and embeds its assets. The live DOM is measured and the
   * page is never mutated. Without `scene` the clone is fully styled for the PNG
   * renderer. With `scene: true` the SVG renderer reads the live scene and embedded assets.
   */
  async function build(source, { signal, scene: wantScene = true, compactText = false, images } = {}) {
    assertActive(signal);
    const Color = globalThis.__chatgptUIExportColor;
    if (!Color) throw new Error("请重新加载扩展后重试。");
    const rect = source.getBoundingClientRect();
    const originalRootStyle = getComputedStyle(source);
    const rootChrome = {
      opacity: originalRootStyle.opacity, zIndex: originalRootStyle.zIndex,
      position: originalRootStyle.position, transform: originalRootStyle.transform
    };
    const clone = source.cloneNode(true);
    const originals = [source, ...source.querySelectorAll("*")];
    const copies = [clone, ...clone.querySelectorAll("*")];
    if (originals.length > MAX_NODES || copies.length !== originals.length) throw new Error("选取内容过多，请缩小选取范围。");
    if (document.fonts?.status === "loading") {
      const fonts = pendingFonts(originals);
      if (fonts.length) {
        const guard = watchSelection(source);
        try {
          // A failed face settles on the browser's fallback. Recheck the
          // selection before measuring text or clipping the viewport.
          await bounded(Promise.allSettled(fonts.map(font => font.loaded)), signal, 2000, "字体加载超时。");
          guard.check();
        } finally {
          guard.close();
        }
      }
    }
    const view = globalThis.__pockettaViewport.measure(source, originals);
    const { bounds, hidden } = view;
    const width = Math.ceil(bounds.width);
    const height = Math.ceil(bounds.height);
    if (width <= 0 || height <= 0 || hidden.has(source)) throw new Error("组件当前没有可导出的尺寸。");
    const title = view.title();
    if (originals.some(node => !hidden.has(node) && node.shadowRoot)) throw new Error("暂不支持包含 Shadow DOM 的组件。");
    if (originals.some(node => !hidden.has(node) && UNSUPPORTED_TAGS.has(node.localName))) throw new Error("暂不支持 Canvas、媒体或 iframe，请缩小选取范围后重试。");

    const pace = pacer(signal);
    const styleAt = (index, pseudo = null) => getComputedStyle(originals[index], pseudo);
    const guard = watch(source, [...view.frames, ...originals], rect);
    try {
      const blocked = new Set();
      const { inlineAsset, skipped } = await embedAssets({ originals, copies, signal, pace, vector: wantScene, hidden, blocked, images });
      assertActive(signal);
      guard.check();
      // An inaccessible photo can turn an SVG request into a PNG probe.
      // Discover CSS images it needs now, before asking for site access.
      const needsStyles = !wantScene || blocked.size > 0;
      const rules = needsStyles ? await exportStyles({ originals, copies, styleAt, inlineAsset, rootChrome, width: rect.width, height: rect.height, pace, hidden }) : "";
      // Collect every failed resource in this pass so one gesture can cover
      // multiple hosts. A partial clone must never reach either renderer.
      if (blocked.size) {
        guard.check();
        throw Object.assign(Images.failure("image-network"), { blocked: [...blocked] });
      }
      // Only the SVG renderer reads the scene, so its limits must not stop a PNG.
      const scene = wantScene ? await buildScene({ source, clone, pace, origin: bounds, width, height, compactText, skipped, view }) : null;
      if (!wantScene) {
        view.scroll(copies);
        if (view.frames.length) Object.assign(clone.style, {
          position: "relative", left: `${rect.left - bounds.left}px`, top: `${rect.top - bounds.top}px`
        });
      }
      assertActive(signal);
      guard.check();
      return { scene, clone, rules, width, height, title, ambient: Color.ambientBackground(source), skippedIcons: skipped.size };
    } finally {
      guard.close();
    }
  }

  // ---- assets -------------------------------------------------------------

  async function embedAssets({ originals, copies, signal, pace, vector, hidden, blocked, images }) {
    const skipped = new Set();
    const assetCache = new Map();
    const spriteCache = new Map();
    const allowedProtocols = new Set(["https:", "http:", "blob:"]);
    let embedded = originals.length;

    async function inlineUse(original, copy, contextDocument = document, baseURL = document.baseURI, chain = []) {
      const href = original.getAttribute("href") || original.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      if (!href) return;
      const url = new URL(href, baseURL);
      if (!url.hash || chain.length >= 8 || chain.includes(url.href)) throw new Error("SVG 图标引用无效或层级过深。");
      const key = url.href;
      const id = decodeURIComponent(url.hash.slice(1));
      url.hash = "";
      const base = new URL(baseURL);
      base.hash = "";
      let spriteDocument = contextDocument;
      if (!href.startsWith("#") && url.href !== base.href) {
        if (!allowedProtocols.has(url.protocol)) throw new Error("不支持的 SVG 图标地址。");
        if (!spriteCache.has(url.href)) {
          spriteCache.set(url.href, (async () => {
            const response = await bounded(fetch(url.href, { credentials: "same-origin", signal }), signal, 10_000, "加载 SVG 图标超时。");
            if (!response.ok) throw new Error("无法读取 SVG 图标。");
            const text = await bounded(response.text(), signal, 10_000, "读取 SVG 图标超时。");
            if (text.length > 2_000_000) throw new Error("SVG 图集过大。");
            const parsed = new DOMParser().parseFromString(text, "image/svg+xml");
            if (parsed.querySelector("parsererror") || parsed.documentElement.localName !== "svg") throw new Error("SVG 图集格式无效。");
            return parsed;
          })());
        }
        try {
          spriteDocument = await spriteCache.get(url.href);
        } catch (error) {
          if (error.name === "AbortError") throw error;
          throw new Error("无法嵌入 SVG 图标，请检查资源访问权限后重试。");
        }
      }
      assertActive(signal);
      const target = spriteDocument.getElementById(id);
      const ownerSVG = copy.ownerSVGElement;
      if (!target || !ownerSVG || target.namespaceURI !== "http://www.w3.org/2000/svg") throw new Error("未找到 SVG 图标定义。");
      if (target.matches("script,style,foreignObject,image") || target.querySelector("script,style,foreignObject,image")) throw new Error("这个 SVG 图标包含暂不支持的内容。");
      const definition = document.importNode(target, true);
      embedded += definition.querySelectorAll("*").length + 1;
      if (embedded > MAX_EMBEDDED_NODES) throw new Error("SVG 图标内容过多，请缩小选取范围。");
      for (const node of [definition, ...definition.querySelectorAll("*")]) {
        for (const attribute of [...node.attributes]) if (/^on/i.test(attribute.name)) node.removeAttribute(attribute.name);
      }
      const definitionId = `ui-export-svg-${embedded}`;
      definition.setAttribute("id", definitionId);
      const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
      defs.append(definition);
      ownerSVG.append(defs);
      copy.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
      copy.setAttribute("href", `#${definitionId}`);
      const nestedSources = [...(target.localName === "use" ? [target] : []), ...target.querySelectorAll("use")];
      const nestedCopies = [...(definition.localName === "use" ? [definition] : []), ...definition.querySelectorAll("use")];
      for (let i = 0; i < nestedSources.length; i++) {
        await inlineUse(nestedSources[i], nestedCopies[i], spriteDocument, url.href, [...chain, key]);
      }
    }

    async function inlineAsset(url, image = null, required = true) {
      if (/^data:image\//i.test(url)) return url;
      const absolute = new URL(url, document.baseURI);
      if (!allowedProtocols.has(absolute.protocol)) throw Images.failure("image-format");
      if (!assetCache.has(absolute.href)) {
        const prepared = images?.get(absolute.href);
        const read = prepared ? Promise.resolve(prepared) : Images.read(absolute.href, { signal }).then(blob =>
          bounded(blobAsDataURL(blob), signal, 10_000, "读取图片超时。"));
        assetCache.set(absolute.href, read.then(async data => {
          // A web server can return an error document with an image MIME type.
          // A failed subimage otherwise renders as an empty region in the PNG.
          const probe = new Image();
          probe.src = data;
          await bounded(probe.decode().catch(() => { throw Images.failure("image-format"); }), signal, 10_000, "读取图片超时。");
          return data;
        }));
      }
      try {
        return await assetCache.get(absolute.href);
      } catch (error) {
        if (!required || error.name === "AbortError" || error.code === "image-size") throw error;
        const snapshot = image && await Images.pixels(image);
        assertActive(signal);
        if (snapshot) {
          const data = blobAsDataURL(snapshot);
          assetCache.set(absolute.href, data);
          return data;
        }
        if (error.code !== "image-network" || !Images.site(absolute.href)) throw error;
        blocked.add(absolute.href);
        return "data:,";
      }
    }

    for (let index = 0; index < originals.length; index++) {
      const original = originals[index];
      const copy = copies[index];
      for (const attribute of [...copy.attributes]) if (/^on/i.test(attribute.name)) copy.removeAttribute(attribute.name);
      if (hidden.has(original)) {
        for (const name of ["src", "srcset", "srcdoc", "poster", "data", "href", "xlink:href"]) copy.removeAttribute(name);
        continue;
      }
      if (original instanceof HTMLSourceElement && original.parentElement instanceof HTMLPictureElement) {
        // A <picture> candidate must not override the embedded currentSrc.
        copy.removeAttribute("srcset");
        copy.removeAttribute("sizes");
      }
      if (original instanceof HTMLImageElement) {
        // Without the optional classifier, keep treating images as required.
        const optional = index > 0 && globalThis.__chatgptUIExportComponents?.isSourceIcon?.(original);
        let data;
        try {
          if (optional && !original.complete) throw Images.failure("image-loading");
          await Images.ready(original, signal);
          data = await inlineAsset(original.currentSrc || original.src, original, !optional);
        } catch (error) {
          if (!optional || error.name === "AbortError") throw error;
        }
        copy.removeAttribute("srcset");
        copy.removeAttribute("sizes");
        copy.removeAttribute("loading");
        if (optional && (!data || (vector && !globalThis.__pockettaVectorSource.isSVGImage(data)))) {
          // Keep the clone's layout and child indices intact. A readable bitmap
          // still belongs in PNG, but must not turn a vector export into one.
          skipped.add(copy);
          copy.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E";
        } else {
          copy.src = data;
        }
      }
      if (original instanceof HTMLInputElement) {
        copy.setAttribute("value", original.value);
        copy.toggleAttribute("checked", original.checked);
      }
      if (original instanceof HTMLTextAreaElement) copy.textContent = original.value;
      if (original instanceof HTMLOptionElement) copy.toggleAttribute("selected", original.selected);
      if (original instanceof SVGElement && original.localName === "use") await inlineUse(original, copy);
      if (original instanceof SVGElement && original.localName === "image") {
        const href = original.getAttribute("href") || original.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        if (href) {
          copy.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
          copy.setAttribute("href", await inlineAsset(href));
        }
      }
      assertActive(signal);
      if (pace.due()) await pace.rest();
    }
    // The export can be opened as a document, where image-mode script limits no
    // longer apply, so active behaviour is stripped from the snapshot itself.
    for (const node of copies) {
      for (const attribute of [...node.attributes]) {
        if (/^on/i.test(attribute.name) || ["autofocus", "action", "formaction"].includes(attribute.name)) node.removeAttribute(attribute.name);
      }
      if (node.localName === "a") {
        node.removeAttribute("href");
        node.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
      }
      if (node.localName === "form") node.setAttribute("inert", "");
    }
    return { inlineAsset, skipped };
  }

  // ---- scene --------------------------------------------------------------

  // Keep the grapheme path for mixed direction, combining/formatting marks
  // and supplementary characters. A wrap is checked by the Range below.
  const COMPLEX_TEXT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]|\p{Mark}|\p{Cf}|[^\u0000-\uffff]/u;
  // Substitution of even one CJK font can shift every Latin character or
  // number that follows it. Preserve their DOM offsets in one editable label.
  const EAST_ASIAN = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]/u;
  function simpleLine(text, style) {
    return style.direction === "ltr" && style["writing-mode"] === "horizontal-tb" &&
      style["text-transform"] === "none" && style["letter-spacing"] === "normal" &&
      ["normal", "0px"].includes(style["word-spacing"]) && style["text-align"] !== "justify" &&
      !/^\s|\s$|[^\S ]| {2}/u.test(text) && !COMPLEX_TEXT.test(text) &&
      !(EAST_ASIAN.test(text) && /[\p{Script=Latin}0-9]/u.test(text));
  }

  function applyTransform(record, style) {
    // Bounding boxes and text ranges already include every translation.
    // Rotated/scaled descendants would need measurements in local space.
    const unsupported = () => { throw svgError("SVG 暂不支持这个 CSS 变换"); };
    if ((style.rotate && style.rotate !== "none") || (style.scale && style.scale !== "none")) unsupported();
    if (style.transform === "none") return;
    const matrix = new DOMMatrixReadOnly(style.transform);
    if (!matrix.is2D) unsupported();
    const { a, b, c, d } = matrix;
    if (a === 1 && b === 0 && c === 0 && d === 1) return;
    const node = record.node;
    if (node.childElementCount || node.textContent.trim() || node.matches("img,input,select,textarea")) unsupported();

    // A painted leaf (including its ::before / ::after) has a single local
    // border box. Its transformed centre equals the centre of its bounding
    // rectangle, regardless of the transform origin and translation.
    const size = (dimension, edges) => {
      const length = Number.parseFloat(style[dimension]);
      if (style.boxSizing === "border-box") return length;
      return edges.reduce((total, edge) => total + Number.parseFloat(style["padding-" + edge]) +
        Number.parseFloat(style["border-" + edge + "-width"]), length);
    };
    const width = size("width", ["left", "right"]);
    const height = size("height", ["top", "bottom"]);
    const box = record.rect;
    if (!(width > 0 && height > 0) ||
        Math.abs(Math.abs(a * width) + Math.abs(c * height) - box.width) > 0.1 ||
        Math.abs(Math.abs(b * width) + Math.abs(d * height) - box.height) > 0.1) unsupported();
    const x = box.x + (box.width - a * width - c * height) / 2;
    const y = box.y + (box.height - b * width - d * height) / 2;
    record.matrix = [a, b, c, d, x, y];
    record.rect = { x: 0, y: 0, width, height };
  }

  async function buildScene({ source, clone, pace, width, height, origin, compactText, skipped, view }) {
    const { intersects, contains, folded } = globalThis.__pockettaViewport;
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    let characters = 0;
    const relRect = (node, style) => {
      const box = node.getBoundingClientRect();
      const x = box.left - origin.left, y = box.top - origin.top;
      // Align both edges together so adjacent surfaces share a boundary.
      // Keep subpixel rules, table grids and imported SVG viewports precise.
      if (node instanceof HTMLElement && !(node instanceof HTMLImageElement) &&
          !style.display.includes("table") && style.transform === "none" && box.width >= 1 && box.height >= 1) {
        const left = Math.round(x), top = Math.round(y);
        return {
          x: left, y: top,
          width: Math.round(x + box.width) - left, height: Math.round(y + box.height) - top
        };
      }
      return { x, y, width: box.width, height: box.height };
    };

    function count(length) {
      characters += length;
      if (characters > MAX_CHARACTERS) throw svgError("SVG 文字过多", "svg-size");
    }

    const textRun = (text, box) => ({
      text, x: box.left - origin.left, baseline: box.bottom - origin.top, width: box.width, height: box.height
    });
    const textContext = document.createElement("canvas").getContext("2d");
    function advance(style, text) {
      textContext.font = [style["font-style"], style["font-weight"], style["font-size"], style["font-family"]].join(" ");
      return textContext.measureText(text).width;
    }

    function ellipsisEdge(node, style) {
      if (style["text-overflow"] !== "ellipsis" || style["overflow-x"] === "visible" || node.scrollWidth <= node.clientWidth) return null;
      // For a single unwrapped line we can reserve the width of the actual
      // ellipsis and emit only the graphemes painted before it.
      if (node.childNodes.length !== 1 || node.firstChild.nodeType !== Node.TEXT_NODE ||
          style.direction !== "ltr" || style["writing-mode"] !== "horizontal-tb" ||
          !["nowrap", "pre"].includes(style["white-space"]) || node.scrollLeft ||
          COMPLEX_TEXT.test(node.textContent)) throw svgError("SVG 无法还原这个文字省略位置", "svg-text");
      return node.getBoundingClientRect().left + node.clientLeft + node.clientWidth - parseFloat(style["padding-right"]);
    }

    function textRuns(measured, style, edge) {
      const area = view.limits.get(measured.parentElement);
      if (!area || folded(measured)) return [];
      const range = document.createRange();
      const text = measured.data;
      count(text.length);
      const dots = edge === null ? 0 : advance(style, "…");
      if (edge === null && compactText && simpleLine(text, style)) {
        range.selectNodeContents(measured);
        const rects = range.getClientRects();
        if (rects.length === 1 && rects[0].width && rects[0].height && contains(area, rects[0])) {
          return [textRun(text, rects[0])];
        }
      }
      const runs = [];
      for (const part of segmenter.segment(text)) {
        range.setStart(measured, part.index);
        range.setEnd(measured, part.index + part.segment.length);
        const box = range.getBoundingClientRect();
        if (dots && box.right > edge - dots + 0.01) {
          if (!runs.length || box.left + dots > area.right + 1) throw svgError("文字显示范围不足", "svg-text");
          runs.push({ ...textRun("…", box), width: dots });
          break;
        }
        // Collapsed white space and line breaks have no box; visible spaces do,
        // and are kept so the exported text stays readable and searchable.
        if (!box.width || !box.height || !intersects(area, box)) continue;
        if (part.segment.trim() && !contains(area, box, 1)) throw svgError("部分文字在显示范围之外", "svg-text");
        runs.push(textRun(part.segment.trim() ? part.segment : " ", box));
      }
      return runs;
    }

    const ordinals = new Map();
    function ordinal(item) {
      const list = item.parentElement;
      if (!(list instanceof HTMLOListElement)) throw svgError("SVG 无法确定列表编号", "svg-text");
      if (!ordinals.has(item)) {
        const items = [...list.children].filter(n => n instanceof HTMLLIElement && getComputedStyle(n).display === "list-item");
        let next = list.reversed && !list.hasAttribute("start") ? items.length : list.start;
        for (const li of items) {
          if (li.hasAttribute("value")) next = li.value;
          ordinals.set(li, next);
          next += list.reversed ? -1 : 1;
        }
      }
      return ordinals.get(item);
    }

    function listMarker(node, style) {
      const type = style.listStyleType;
      if (style.display !== "list-item") return null;
      const marker = getComputedStyle(node, "::marker");
      const unknown = () => { throw svgError("SVG 无法保留列表编号", "svg-text"); };
      if (marker.content === "none") return null;
      if (marker.content !== "normal" || style.listStyleImage !== "none") unknown();
      if (type === "none") return null;
      const result = { size: parseFloat(marker.fontSize), color: marker.color, inside: style.listStylePosition === "inside" };
      if (["disc", "circle", "square", "disclosure-open", "disclosure-closed"].includes(type)) return result;
      if (!["decimal", "decimal-leading-zero"].includes(type) || style.direction === "rtl" ||
          style.counterSet !== "none" || style.counterIncrement !== "none") unknown();
      const value = ordinal(node);
      if (!Number.isInteger(value)) unknown();
      const digits = String(Math.abs(value)).padStart(type === "decimal-leading-zero" ? 2 : 1, "0");
      const text = (value < 0 ? "-" : "") + digits + ".";
      const font = styleRecord(marker);
      return { ...result, text, font, width: advance(font, text + " ") };
    }

    function scenePseudo(which, record) {
      const { node: measured, copy, rect } = record;
      const style = getComputedStyle(measured, which);
      if (["none", "normal"].includes(style.content)) return;
      if (!['""', "''"].includes(style.content)) throw svgError("SVG 暂不支持伪元素文字", "svg-text");
      if (!["absolute", "fixed"].includes(style.position)) return;
      const number = value => Number.parseFloat(value) || 0;
      const left = style.left === "auto" ? 0 : number(style.left);
      const top = style.top === "auto" ? 0 : number(style.top);
      const boxWidth = style.width === "auto" ? measured.clientWidth - left - number(style.right) : number(style.width);
      const boxHeight = style.height === "auto" ? measured.clientHeight - top - number(style.bottom) : number(style.height);
      record.children.push({
        kind: "pseudo", which, node: measured, copy,
        rect: {
          x: rect.x + measured.clientLeft + left,
          y: rect.y + measured.clientTop + top,
          width: boxWidth, height: boxHeight
        },
        style: styleRecord(style), children: []
      });
    }

    async function walk(measured, copy, container) {
      if (pace.due()) await pace.rest();
      const edge = ellipsisEdge(measured, container.style);
      const measuredChildren = [...measured.childNodes];
      const copyChildren = [...copy.childNodes];
      for (let index = 0; index < measuredChildren.length; index++) {
        const child = measuredChildren[index];
        const childCopy = copyChildren[index] || child;
        if (child.nodeType === Node.TEXT_NODE) {
          // Text takes the style of the element that holds it, which was read on the way down.
          if (!child.data.trim()) continue;
          const runs = textRuns(child, container.style, edge);
          if (runs.some(run => run.text.trim())) {
            container.children.push({ kind: "text", text: child.data, style: container.style, runs });
          }
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE || skipped.has(childCopy) || view.hidden.has(child)) continue;
        const style = getComputedStyle(child);
        if (SKIP_TAGS.has(child.localName)) continue;
        if ((child instanceof SVGSVGElement || child instanceof HTMLImageElement) && view.partial.has(child)) {
          throw svgError("部分图表在显示范围之外");
        }
        const record = {
          kind: "element", tag: child.localName, node: child, copy: childCopy,
          rect: relRect(child, style), style: styleRecord(style), children: []
        };
        container.children.push(record);
        if (child instanceof SVGSVGElement) {
          record.kind = "icon";
          continue;
        }
        applyTransform(record, style);
        record.marker = listMarker(child, style);
        if (!record.rect.width || !record.rect.height) {
          await walk(child, childCopy, record);
          continue;
        }
        if (child instanceof HTMLImageElement) {
          record.media = "image";
        } else if (child instanceof HTMLInputElement) {
          if (!["checkbox", "radio"].includes(child.type)) throw svgError("SVG 暂不支持这个输入控件");
          record.media = "control";
          record.checked = child.checked;
          record.control = child.type;
        } else if (child instanceof HTMLSelectElement || child instanceof HTMLTextAreaElement) {
          throw svgError("SVG 暂不支持这个表单控件");
        } else {
          record.clip = [record.style["overflow-x"], record.style["overflow-y"]]
            .some(value => ["hidden", "clip", "scroll", "auto"].includes(value));
          scenePseudo("::before", record);
          await walk(child, childCopy, record);
          scenePseudo("::after", record);
        }
      }
    }

    // The live component is measured; the detached clone only supplies embedded assets.
    const computed = getComputedStyle(source);
    const rootStyle = styleRecord(computed);
    const root = {
      kind: "element", tag: source.localName, node: source, copy: clone, clip: false,
      rect: relRect(source, computed), style: rootStyle, children: []
    };
    // A standalone chart uses the same sanitized vector import as an inline SVG.
    if (source instanceof SVGSVGElement) return { root: { ...root, kind: "icon" }, width, height };
    applyTransform(root, computed);
    root.marker = listMarker(source, computed);
    if (source instanceof HTMLImageElement) root.media = "image";
    root.clip = [rootStyle["overflow-x"], rootStyle["overflow-y"]].some(value => ["hidden", "clip", "scroll", "auto"].includes(value));
    scenePseudo("::before", root);
    await walk(source, clone, root);
    scenePseudo("::after", root);
    return { root, width, height };
  }

  // ---- styles -------------------------------------------------------------

  // Logical properties repeat their physical counterparts.
  const LOGICAL = /(^|-)(block|inline)(-|$)|-(start|end)-(start|end)-radius$/;
  // Resolved values that follow each box's own size or position. They stay on
  // the element; everything else is shared between elements that match.
  const OWN = new Set([
    "width", "height", "top", "right", "bottom", "left", "margin-top", "margin-right", "margin-bottom", "margin-left",
    "transform-origin", "perspective-origin"
  ]);
  const FROZEN = "animation:none!important;transition:none!important;";
  const URLS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/g;
  let propertyNames = null;
  // Enumerating a computed style is several times slower than reading it by
  // name, and every element lists the same properties, so the list is made once.
  function properties() {
    propertyNames ||= [...getComputedStyle(document.documentElement)]
      .filter(name => name !== "cursor" && !name.startsWith("--") && !name.startsWith("animation") && !name.startsWith("transition") && !LOGICAL.test(name));
    return propertyNames;
  }

  // Freezes the clone's resolved styles and returns the style sheet that goes
  // with it into the PNG.
  async function exportStyles({ originals, copies, styleAt, inlineAsset, rootChrome, width, height, pace, hidden }) {
    const names = properties();
    // Local SVG fragment references are preserved; other assets are embedded.
    const embed = async (value, property) => {
      for (const match of [...value.matchAll(URLS)]) {
        const url = (match[1] ?? match[2] ?? match[3]).trim();
        const paint = ["background-image", "border-image-source", "list-style-image", "mask-image", "content"].includes(property);
        if (!url.startsWith("#")) value = value.replace(match[0], `url("${await inlineAsset(url, null, paint)}")`);
      }
      return value;
    };
    const declarationsOf = async (style, invisible = false) => {
      let shared = "";
      let own = "";
      for (const property of names) {
        let value = style.getPropertyValue(property);
        if (value.includes("url(")) {
          if (invisible) continue;
          value = await embed(value, property);
        }
        if (OWN.has(property)) own += `${property}:${value};`;
        else shared += `${property}:${value};`;
      }
      if (invisible) own += "visibility:hidden!important;";
      return { shared, own };
    };
    // Every resolved style is read before any is written: freezing a parent
    // first would change what its descendants resolve to.
    const styles = new Array(copies.length);
    const pseudoRules = [];
    for (let index = 0; index < copies.length; index++) {
      if (pace.due()) await pace.rest();
      const invisible = hidden.has(originals[index]);
      styles[index] = await declarationsOf(styleAt(index), invisible);
      if (invisible) continue;
      for (const pseudo of ["::before", "::after"]) {
        const pseudoStyle = styleAt(index, pseudo);
        if (["none", "normal"].includes(pseudoStyle.content)) continue;
        const { shared, own } = await declarationsOf(pseudoStyle);
        pseudoRules.push(`[data-ui-export-node="${index}"]${pseudo}{${shared}${own}${FROZEN}}`);
      }
    }
    const root = copies[0];
    root.remove();
    // Table cells, list rows and the like resolve to the same style many times
    // over. Writing each distinct style once leaves the browser a fraction of
    // the markup to parse that it had with every style inline.
    const sheet = new Map();
    for (let index = 0; index < copies.length; index++) {
      const { shared, own } = styles[index];
      let id = sheet.get(shared);
      if (id === undefined) sheet.set(shared, id = sheet.size);
      copies[index].setAttribute("style", own);
      copies[index].setAttribute("data-ui-export-style", String(id));
      copies[index].setAttribute("data-ui-export-node", String(index));
    }
    // Match the source's border box, without its parent layout or outer margins.
    // Both sizes are given, since the frozen ones may be those of the content box.
    Object.assign(root.style, {
      margin: "0", position: rootChrome.position === "static" ? "relative" : rootChrome.position, inset: "auto",
      transform: rootChrome.transform, opacity: rootChrome.opacity, zIndex: rootChrome.zIndex,
      pointerEvents: "auto", boxSizing: "border-box", width: `${width}px`, height: `${height}px`
    });
    return [...sheet].map(([text, id]) => `[data-ui-export-style="${id}"]{${text}${FROZEN}caret-color:transparent!important;}`).concat(pseudoRules).join("\n");
  }

  function watchSelection(source) {
    const frames = globalThis.__chatgptUIExportComponents?.tableFrames?.(source) || [];
    return watch(source, [...frames, source, ...source.querySelectorAll("*")], source.getBoundingClientRect());
  }
  globalThis.__chatgptUIExportCapture = Object.freeze({ version: VERSION, build, watchSelection, STYLE_PROPERTIES });
})();
