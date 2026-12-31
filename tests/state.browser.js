// Simulate remounts and pause a real asset request at a deterministic boundary.
// Inspect ClipboardItem promises without writing to the system clipboard.
(async () => {
  const components = globalThis.__chatgptUIExportComponents;
  const picker = globalThis.__chatgptUIExportPicker;
  const renderer = globalThis.__chatgptUIExportRenderer;
  const checks = [];
  const check = (ok, message) => {
    if (!ok) throw new Error(message);
    checks.push(message);
  };
  const wait = () => new Promise(resolve => requestAnimationFrame(resolve));
  const until = async (test, message) => {
    const limit = performance.now() + 5000;
    while (!test()) {
      if (performance.now() > limit) throw new Error(message);
      await wait();
    }
  };
  picker.close();
  await until(() => !document.querySelector("#pocketta"), "close initial picker");
  const reply = document.createElement("main");
  reply.dataset.dilMessageId = "response";
  reply.style.cssText = "width:460px;margin:160px 20px";
  document.body.append(reply);
  const ui = id => document.getElementById("pocketta").shadowRoot.getElementById(id);
  const card = n => '<section data-d-component="card" style="min-height:84px;padding:10px;background:white"><b>Report</b><p>' + n + '</p></section>';
  const set = (...items) => { reply.innerHTML = items.map(card).join(""); };
  const files = [], copies = [];
  const click = HTMLAnchorElement.prototype.click;
  const write = navigator.clipboard.write;
  const fetch = globalThis.fetch;
  const image = new Blob(['<svg width="24" height="24" xmlns="http://www.w3.org/2000/svg"><rect width="24" height="24"/></svg>'], { type: "image/svg+xml" });
  const url = URL.createObjectURL(image);
  const paused = async (start, change) => {
    let ready = false, release;
    const gate = new Promise(resolve => { release = resolve; });
    globalThis.fetch = async (path, options) => {
      if (path !== url) return fetch(path, options);
      ready = true;
      await gate;
      return new Response(image);
    };
    try {
      start();
      await until(() => ready, "request did not start");
      change();
    } finally {
      release();
      globalThis.fetch = fetch;
    }
  };
  async function exercise() {
    HTMLAnchorElement.prototype.click = function () { files.push({ name: this.download, url: this.href }); };
    navigator.clipboard.write = async ([item]) => copies.push(await item.getType(item.types[0]));
    set("A", "B");
    const original = reply.lastChild;
    const key = components.keyOf(original);
    picker.open(original);
    ui("format").querySelector("[data-value=svg]").click();
    const save = async () => {
      const count = files.length;
      ui("download").click();
      await until(() => !ui("download").disabled, "download finishes");
      if (files.length === count) throw new Error("Expected file: " + ui("notice-text").textContent);
      const xml = await (await fetch(files.at(-1).url)).text();
      return new DOMParser().parseFromString(xml, "image/svg+xml").documentElement.textContent;
    };
    reply.insertAdjacentHTML("afterbegin", card("X"));
    check(await save() === "ReportB", "Inserting a sibling leaves the live selection intact");
    set("X", "A", "B");
    check(components.resolve(key) === reply.lastChild && await save() === "ReportB",
      "Same-title cards remount by content, not position");
    set("B", "A");
    ui("copy").click();
    await until(() => copies.length === 1, "expected copied SVG");
    check((await copies[0].text()).includes(">B</text>"), "Reordering also preserves the clipboard target");
    set("B", "B");
    const twins = components.keyOf(reply.firstChild);
    ui("download").click();
    await until(() => ui("lead").textContent.includes("重新选择"), "ambiguous target");
    check(!components.resolve(key) && files.length === 2, "Ambiguous remounts require a new selection");
    set("B");
    check(!components.resolve(twins), "Removing an indistinguishable twin cannot prove identity");
    picker.open(reply.firstChild);
    reply.firstChild.querySelector("p").textContent = "C";
    ui("copy").click();
    await wait();
    check(copies.length === 1 && ui("bar").hasAttribute("data-idle"), "Reusing the selected node for another card cannot copy it");
    set("B", "A");
    const node = reply.firstChild;
    node.id = "item";
    picker.open(node);
    node.id = "other";
    ui("download").click();
    await wait();
    check(files.length === 2 && ui("bar").hasAttribute("data-idle"), "A replaced persistent id invalidates the selection");

    const img = new Image(24, 24);
    img.src = url;
    node.append(img);
    await img.decode();
    picker.open(node);
    for (const action of ["download", "copy"]) {
      await paused(() => ui(action).click(), () => ui("next").click());
      await until(() => !ui(action).disabled, "abort previous export");
      check(files.length === 2 && copies.length === 1 && !ui(action).textContent.includes("已") &&
        !ui("notice").hasAttribute("data-open"), action + " cannot complete on a different selection");
      picker.open(node);
    }
    for (const format of ["png", "svg"]) {
      ui("format").querySelector('[data-value="' + format + '"]').click();
      for (const action of ["download", "copy"]) {
        await paused(() => ui(action).click(), () => {
          node.style.backgroundColor = "green";
          node.querySelector("b").textContent += "!";
        });
        await until(() => !ui(action).disabled, "wait for rejected export");
        check(files.length === 2 && copies.length === 1 && ui("notice-text").textContent.includes("变化"),
          format + " " + action + " rejects mixed versions");
      }
    }
    const box = document.createElement("input");
    box.type = "checkbox";
    node.append(box);
    let pending;
    await paused(() => { pending = renderer.render(node).catch(error => error); }, () => { box.checked = true; });
    check((await pending).code === "changed", "A programmatic control change invalidates capture without a DOM mutation");
    check((await save()).includes("Report!!!!"), "After cancellation the current state can be saved cleanly");
  }
  try {
    await exercise();
    picker.close();
    reply.remove();
    return checks;
  } finally {
    HTMLAnchorElement.prototype.click = click;
    navigator.clipboard.write = write;
    globalThis.fetch = fetch;
    URL.revokeObjectURL(url);
  }
})()
