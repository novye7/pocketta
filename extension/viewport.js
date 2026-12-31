(() => {
  "use strict";

  // All boxes stay in browser coordinates until the renderer places them in
  // the export. In particular, never intersect with the browser window.
  const intersects = (a, b) => Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
    Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
  const contains = (a, b, tolerance = 0.5) => b.left >= a.left - tolerance && b.right <= a.right + tolerance &&
    b.top >= a.top - tolerance && b.bottom <= a.bottom + tolerance;

  function clip(bounds, node, style) {
    const x = style.overflowX !== "visible";
    const y = style.overflowY !== "visible";
    if ((!x && !y) || style.display === "inline" || style.display === "contents") return bounds;
    const box = node.getBoundingClientRect();
    const left = box.left + node.clientLeft, top = box.top + node.clientTop;
    return {
      left: x ? Math.max(bounds.left, left) : bounds.left,
      right: x ? Math.min(bounds.right, left + node.clientWidth) : bounds.right,
      top: y ? Math.max(bounds.top, top) : bounds.top,
      bottom: y ? Math.min(bounds.bottom, top + node.clientHeight) : bounds.bottom
    };
  }

  function folded(node) {
    const parent = node.parentNode;
    return parent instanceof HTMLDetailsElement && !parent.open && node !== parent.querySelector(":scope > summary");
  }

  // XML serialization does not preserve scrollTop/scrollLeft. Translate
  // children of the frozen scroller without changing its flex/grid/table layout.
  // Unsupported scrolling arrangements must not silently reopen the first page.
  function offsetChildren(copy, dx, dy) {
    for (const child of [...copy.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE && child.data.trim()) {
        const wrapper = document.createElement("span");
        wrapper.style.cssText = `position:relative;left:${dx}px;top:${dy}px`;
        child.replaceWith(wrapper);
        wrapper.append(child);
      } else if (child instanceof Element) {
        // The transform and the individual translate property compose.
        child.style.setProperty("translate", `${dx}px ${dy}px`, "important");
      }
    }
  }

  const framesOf = source => globalThis.__chatgptUIExportComponents?.tableFrames?.(source) || [];
  function boundsOf(source, frames = framesOf(source)) {
    const bounds = frames.reduce((area, node) => clip(area, node, getComputedStyle(node)), source.getBoundingClientRect());
    return new DOMRect(bounds.left, bounds.top, Math.max(0, bounds.right - bounds.left), Math.max(0, bounds.bottom - bounds.top));
  }

  function measure(source, nodes = [source, ...source.querySelectorAll("*")]) {
    const frames = framesOf(source);
    const bounds = boundsOf(source, frames);
    const limits = new Map();
    const hidden = new Set();
    const offsets = new Map();
    const partial = new Set();
    let unsafeScroll = false;
    for (const node of nodes) {
      const parent = node.parentElement;
      if (node !== source && (hidden.has(parent) || folded(node))) {
        hidden.add(node);
        continue;
      }
      // The SVG importer owns nested geometry, including definitions without a
      // layout box. Do not remove referenced paint servers or symbols here.
      if (node !== source && (parent instanceof SVGElement || !limits.has(parent))) continue;
      const style = getComputedStyle(node);
      const area = limits.get(parent) || bounds;
      const box = node.getBoundingClientRect();
      if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0 ||
          style.clipPath === "inset(50%)" || style.clip === "rect(0px, 0px, 0px, 0px)" ||
          style.contentVisibility === "hidden" || (box.width && box.height && !intersects(area, box))) {
        hidden.add(node);
        continue;
      }
      if (!contains(area, box)) partial.add(node);
      limits.set(node, node instanceof SVGElement ? area : clip(area, node, style));
      if (node.scrollLeft || node.scrollTop) offsets.set(node, [-node.scrollLeft, -node.scrollTop]);
      if (offsets.has(parent) && (style.translate !== "none" || ["inline", "contents"].includes(style.display))) unsafeScroll = true;
      if (style.position === "sticky" && (offsets.size || frames.length)) unsafeScroll = true;
    }

    function title() {
      const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const parent = text.parentElement, area = limits.get(parent);
        if (!area || folded(text) || !text.data.trim()) continue;
        range.selectNodeContents(text);
        const boxes = [...range.getClientRects()];
        if (!boxes.some(box => box.width && box.height && intersects(area, box))) continue;
        // Never name a file after a partially hidden label, including the
        // complete source text behind a CSS ellipsis.
        if (boxes.some(box => !contains(area, box))) return "";
        return text.data.replace(/\s+/g, " ").trim();
      }
      return source instanceof HTMLImageElement && !partial.has(source) ? source.alt : "";
    }

    function scroll(copies) {
      if (unsafeScroll) throw Object.assign(new Error("无法保留当前滚动位置。"), { code: "viewport" });
      nodes.forEach((node, index) => {
        const offset = offsets.get(node);
        if (offset) offsetChildren(copies[index], ...offset);
      });
    }
    return { bounds, frames, hidden, partial, limits, title, scroll, unsafeScroll };
  }

  globalThis.__pockettaViewport = Object.freeze({ measure, boundsOf, intersects, contains, folded });
})();
