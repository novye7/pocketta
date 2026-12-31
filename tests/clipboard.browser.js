// Exercise real ClipboardItem promises without touching the OS clipboard.
(async () => {
  const { write } = globalThis.__pockettaClipboard;
  const { render } = globalThis.__chatgptUIExportRenderer;
  const capture = globalThis.__chatgptUIExportCapture;
  const original = { write: navigator.clipboard.write, Item: ClipboardItem, fetch };
  const checks = [];
  function check(ok, name) {
    if (!ok) throw new Error(name);
    checks.push(name);
  }
  const card = document.createElement("section");
  card.style.cssText = "width:220px;height:70px;background:#176532;color:white;font:16px/40px sans-serif";
  card.textContent = "项目进度 72%";
  const asset = URL.createObjectURL(new Blob([
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>'
  ], { type: "image/svg+xml" }));
  const icon = new Image(20, 20);
  icon.src = asset;
  card.append(icon);
  document.body.append(card);
  let captures = 0, requests = 0, calls = 0, items;
  try {
    await icon.decode();
    globalThis.__chatgptUIExportCapture = {
      ...capture, build(...args) { captures++; return capture.build(...args); }
    };
    globalThis.fetch = (...args) => {
      if (args[0] === asset) requests++;
      return original.fetch.call(globalThis, ...args);
    };
    navigator.clipboard.write = async value => {
      calls++;
      items = value;
      await Promise.all(value[0].types.map(type => value[0].getType(type)));
    };
    const rendering = render(card, { format: "svg", includePNG: true });
    const writing = write(rendering, "svg");
    check(calls === 1 && items.length === 1, "One clipboard item is reserved before rendering completes");
    await writing;
    check(captures === 1 && requests === 1 && calls === 1, "Paired images capture the component and fetch its asset exactly once");
    const [item] = items;
    check(item.types.length === 2 && item.types.includes("image/svg+xml") && item.types.includes("image/png"),
      "The image item contains only standard SVG and PNG representations");
    const svg = await item.getType("image/svg+xml");
    const png = await item.getType("image/png");
    const doc = new DOMParser().parseFromString(await svg.text(), "image/svg+xml");
    check(svg.type === "image/svg+xml" && doc.documentElement.textContent.includes("项目进度 72%") && !doc.querySelector("parsererror"),
      "The vector can be consumed as an image with editable text");
    const bitmap = await createImageBitmap(png);
    check(png.type === "image/png" && bitmap.width === 440 && bitmap.height === 140,
      "The same clipboard item includes a decodable 2x bitmap");
    bitmap.close();

    globalThis.ClipboardItem = class extends original.Item {
      static supports(type) { return type !== "image/svg+xml"; }
    };
    await write(rendering, "svg");
    check(items[0].types.join() === "image/png" && (await items[0].getType("image/png")).size === png.size,
      "A browser with no SVG clipboard support receives the PNG alone");
    await write(rendering, "code");
    check(items[0].types.join() === "text/plain" && await (await items[0].getType("text/plain")).text() === await svg.text(),
      "Code copy remains independent of SVG image support");

    globalThis.ClipboardItem = original.Item;
    navigator.clipboard.write = async () => { throw new DOMException("Blocked", "NotAllowedError"); };
    const denied = await write(rendering, "svg").catch(error => error);
    check(denied?.message.includes("剪贴板"), "A refused write is not reported as a successful copy");
    const failure = Object.assign(new Error("render failed"), { fallback: "png" });
    const rejected = await write(Promise.reject(failure), "svg").catch(error => error);
    check(rejected === failure, "A clipboard rejection cannot mask the renderer's retry action");
    return checks;
  } finally {
    navigator.clipboard.write = original.write;
    globalThis.ClipboardItem = original.Item;
    globalThis.fetch = original.fetch;
    globalThis.__chatgptUIExportCapture = capture;
    URL.revokeObjectURL(asset);
    card.remove();
  }
})()
