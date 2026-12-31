(() => {
  "use strict";
  const VERSION = globalThis.chrome?.runtime?.getManifest?.().version ?? "standalone";
  // Chrome can cache the startup content script while executeScript reads
  // newer files from an unpacked extension with the same manifest version.
  // Refresh this stateless API whenever the worker injects the export scripts.

  // ChatGPT renders an intelligent UI response as one tree of typed nodes
  // (`data-d-component`). Paragraphs, headings, lists and quotes are nodes of
  // that same tree, so this module decides what counts as a UI component:
  // everything that is not prose, an inline part, or a piece of a table.
  // Shared conversations can mount several DIL sections in an assistant
  // turn. Use the turn's id, independent of section labels and CSS classes.
  const ROOTS = [
    { match: "[data-dil-message-id]", id: "data-dil-message-id" },
    { match: '[data-message-role="assistant"]', id: "id" },
    { match: '[data-message-author-role="assistant"]', id: "data-message-id" }
  ];
  const ROOT = ROOTS.map(source => source.match).join(", ");
  const NODES = "[data-d-component], table, svg";
  const USER = '[data-message-role="user"], [data-message-author-role="user"]';
  const EDITOR = 'form[data-chatgpt-composer], form:has(#prompt-textarea), [contenteditable="true"], [role="textbox"]';
  const EXCLUDED = USER + ", " + EDITOR + ", pre, code, nav, [inert], [hidden], [aria-hidden=true]";
  const replies = () => [...document.querySelectorAll(ROOT)].filter(node => !node.closest(EXCLUDED));
  const composer = () => document.querySelector(EDITOR);
  const column = () => document.querySelector(ROOT) || document.querySelector("main");
  const PROSE_TYPES = new Set([
    "text", "title", "caption", "blockquote", "list", "list-item", "divider", "math", "code", "icon",
    "popover-trigger", "link", "table-section", "table-row", "table-cell", "spacer", "favicon"
  ]);
  const PROSE_TAGS = new Set([
    "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "hr", "pre", "code", "span", "a",
    "svg", "img", "tr", "td", "th", "thead", "tbody", "tfoot"
  ]);
  const NAMES = { svg: "矢量图", chart: "图表", box: "卡片", card: "卡片", table: "表格", row: "行", grid: "网格", "grid-item": "网格项" };
  const MIN_WIDTH = 48;
  const MIN_HEIGHT = 24;

  const typeOf = node => node.matches("table, svg") ? node.localName : node.getAttribute("data-d-component");

  // A citation's decorative site icon is optional. Never infer this from the
  // image URL, size alone, or the language of the surrounding content.
  function isSourceIcon(image) {
    if (image.parentElement?.dataset.dComponent !== "favicon" ||
        image.alt.trim() || image.matches("[aria-label],[aria-labelledby],[title]")) return false;
    const { width, height } = image.getBoundingClientRect();
    return width > 0 && height > 0 && width <= 16 && height <= 16;
  }

  // Fallbacks are intentionally limited to structured data and labelled
  // figures. A generic rectangle, inline glyph or uploaded photo is ambiguous.
  function semantic(node) {
    if (!node.closest(ROOT) || node.closest('button, a, [role="button"], [role="presentation"], [data-d-inline], [data-d-text-flow]')) return false;
    if (node instanceof HTMLTableElement) {
      return node.rows.length >= 2 && node.rows[0].cells.length >= 2 &&
        !!node.querySelector("th") && !!node.querySelector("td") && !node.closest("td, th");
    }
    if (!(node instanceof SVGSVGElement) || node.ownerSVGElement || node.parentElement?.closest("[data-d-component]")) return false;
    const rect = node.getBoundingClientRect();
    return rect.width >= 120 && rect.height >= 60 &&
      (node.matches('[role="img"][aria-label]') || !!node.querySelector(":scope > title") || !!node.closest("figure")) &&
      !!node.querySelector("path, rect, circle, line, polygon, polyline");
  }

  function isComponent(node) {
    if (!(node instanceof Element) || !node.matches(NODES) || node.closest(EXCLUDED)) return false;
    const type = node.getAttribute("data-d-component");
    if (node instanceof SVGSVGElement) return type === "svg" || (!type && semantic(node));
    if (!(node instanceof HTMLElement)) return false;
    // The table is the selectable component. Its own scrolling frame can
    // further constrain the export, without including surrounding controls.
    if (node.localName === "table") {
      return type === "table" || (!type && (node.parentElement?.closest("[data-d-component]")?.getAttribute("data-d-component") === "table" || semantic(node)));
    }
    if (node instanceof HTMLImageElement && type === "svg") return true;
    if (!type || PROSE_TYPES.has(type) || PROSE_TAGS.has(node.localName)) return false;
    if (node.hasAttribute("data-d-text-flow") || node.hasAttribute("data-d-inline")) return false;
    if (type === "table") return !node.querySelector("table");
    return true;
  }

  function isVisible(node) {
    const rect = node.getBoundingClientRect();
    return rect.width >= MIN_WIDTH && rect.height >= MIN_HEIGHT &&
      node.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false;
  }

  function sameBox(a, b) {
    if (a instanceof HTMLImageElement || b instanceof HTMLImageElement) return false;
    const first = a.getBoundingClientRect();
    const second = b.getBoundingClientRect();
    return Math.abs(first.left - second.left) < 2 && Math.abs(first.top - second.top) < 2 &&
      Math.abs(first.right - second.right) < 2 && Math.abs(first.bottom - second.bottom) < 2;
  }

  // The component that directly contains a node, if any.
  function parent(node, root = node.closest(ROOT)) {
    for (let current = node.parentElement; current && current !== root; current = current.parentElement) {
      if (isComponent(current)) return current;
    }
    return null;
  }

  // The components directly inside a component, or inside a response root.
  function children(scope) {
    const owner = scope.matches(ROOT) ? null : scope;
    // A legacy message root nested in a turn owns its components exclusively.
    const root = scope.closest(ROOT);
    return [...scope.querySelectorAll(NODES)].filter(node =>
      isComponent(node) && node.closest(ROOT) === root && parent(node, root) === owner);
  }

  // A wrapper that covers the same box as its content is one level, not two:
  // the outermost element stands for it, because it carries the border.
  function canonical(node) {
    for (let up = parent(node); up && sameBox(up, node); up = parent(up)) node = up;
    return node;
  }

  /** The components under a node, innermost first. Empty over prose. */
  function ladder(target) {
    if (!(target instanceof Element)) return [];
    const root = target.closest(ROOT);
    if (!root) return [];
    const levels = [];
    for (let node = target; node && node !== root; node = node.parentElement) {
      if (!isComponent(node) || !isVisible(node)) continue;
      const level = canonical(node);
      if (!levels.includes(level)) levels.push(level);
    }
    return levels;
  }

  /** The whole component under a node. */
  const top = target => ladder(target).at(-1) || null;

  // Manual selection must still work when none of the response markers exist.
  // Never escalate a click to a whole conversation or an editable region.
  function manualLadder(target) {
    if (!(target instanceof Element) || target.closest(EXCLUDED + ", form, input, select, textarea")) return [];
    const boundary = target.closest(ROOT + ", article, main, [role=main]") || document.body;
    const levels = [];
    for (let node = target; node && node !== boundary && node !== document.body; node = node.parentElement) {
      if (!(node instanceof HTMLElement || node instanceof SVGSVGElement)) continue;
      if (node.matches("html, body, header, footer, aside, [role=navigation], [role=dialog]")) break;
      if (!isVisible(node) || getComputedStyle(node).display === "inline") continue;
      if (node.querySelector(ROOT + ", " + USER + ", " + EDITOR + ", form, textarea, input[type=password]")) break;
      if (!levels.length || !sameBox(levels.at(-1), node)) levels.push(node);
    }
    return levels;
  }

  /** The next larger component around one. */
  function outer(node) {
    for (let up = parent(node); up; up = parent(up)) {
      if (isVisible(up) && !sameBox(up, node)) return canonical(up);
    }
    return null;
  }

  /** The next smaller components inside one, in document order. */
  function inner(node) {
    const result = [];
    for (const child of children(node)) {
      if (!isVisible(child)) continue;
      if (sameBox(child, node)) result.push(...inner(child));
      else result.push(child);
    }
    return result;
  }

  /** Every whole component that is currently in the document, in order. */
  function all() {
    // One query keeps document order even when the two root types overlap.
    return [...document.querySelectorAll(`:is(${ROOT}) :is(${NODES})`)]
      .filter(node => isComponent(node) && !parent(node) && isVisible(node));
  }

  // Ordinals are useful for paging through virtualized replies, never for
  // deciding which card to export after the site has rebuilt a response.
  function positionOf(node) {
    const root = node.closest(ROOT);
    if (!root) return null;
    const path = [];
    for (let current = node; current; current = parent(current)) {
      path.unshift(children(parent(current) || root).indexOf(current));
    }
    const { match, id } = ROOTS.find(source => root.matches(source.match));
    const value = root.getAttribute(id);
    if (!value) return null;
    return { selector: `${match}[${id}="${CSS.escape(value)}"]`, path, type: typeOf(node) };
  }

  // Short-lived, in the isolated world only. No message contents are logged,
  // added to the DOM or sent to storage. Include shape and media for charts
  // whose titles and labels can be identical while the plotted data differs.
  function identity(node) {
    const fields = [];
    for (const part of [node, ...node.querySelectorAll("*")]) {
      fields.push(part.localName, part.getAttribute("data-d-component"), part.childNodes.length);
      for (const child of part.childNodes) if (child.nodeType === Node.TEXT_NODE) fields.push(child.data);
      if (part instanceof SVGElement) fields.push([...part.attributes].map(attr => [attr.name, attr.value]));
      if (part instanceof HTMLImageElement) fields.push(part.getAttribute("src"), part.getAttribute("srcset"), part.alt);
    }
    return JSON.stringify(fields);
  }

  function match(root, key) {
    let found = null;
    for (const candidate of root.querySelectorAll(NODES)) {
      if (candidate.id !== key.id || typeOf(candidate) !== key.type ||
          candidate.closest(ROOT) !== root || !isComponent(candidate) || identity(candidate) !== key.content) continue;
      if (found) return null;
      found = candidate;
    }
    return found;
  }

  function remember(node) {
    const position = positionOf(node);
    const key = { ...position, type: typeOf(node), id: node.id, content: identity(node) };
    if (!position) return { ...key, root: node.closest(ROOT) };
    // Identical twins before the change are ambiguous even if only one remains.
    key.unique = match(node.closest(ROOT), key) === node;
    return key;
  }

  function keyOf(node) {
    const key = remember(node);
    return key.selector ? key : null;
  }

  function resolve(key) {
    if (!key?.unique) return null;
    const roots = document.querySelectorAll(key.selector);
    return roots.length === 1 ? match(roots[0], key) : null;
  }

  function stillSelected(node, key) {
    const root = node.closest(ROOT);
    return !!root && isComponent(node) && (key.selector ? root.matches(key.selector) : root === key.root) &&
      node.id === key.id && typeOf(node) === key.type && (!!key.id || identity(node) === key.content);
  }

  const label = node => NAMES[typeOf(node)] || "组件";

  // Never include the conversation scroller. A long card can extend beyond
  // the window, even when an inner table has a separate horizontal viewport.
  function tableFrames(node) {
    const frames = [];
    if (!(node instanceof HTMLTableElement)) return frames;
    for (let p = node.parentElement; p && p !== document.body && !p.matches(ROOT); p = p.parentElement) {
      const style = getComputedStyle(p);
      if ((p.scrollWidth > p.clientWidth && style.overflowX !== "visible") ||
          (p.scrollHeight > p.clientHeight && style.overflowY !== "visible")) frames.push(p);
      if (p.matches('[data-d-component="table"]')) break;
    }
    return frames;
  }

  const title = node => globalThis.__pockettaViewport?.measure(node).title() || "";

  globalThis.__chatgptUIExportComponents = Object.freeze({
    version: VERSION, replies, composer, column, isComponent, isSourceIcon, isVisible, ladder, manualLadder, top, outer, inner, all,
    positionOf, remember, keyOf, resolve, stillSelected, label, title, tableFrames
  });
})();
