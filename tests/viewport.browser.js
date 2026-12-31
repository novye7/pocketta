// Pixel checks alone miss data hidden behind clipping paths in SVG files.
(async () => {
  const { render } = globalThis.__chatgptUIExportRenderer;
  const picker = globalThis.__chatgptUIExportPicker;
  const C = globalThis.__chatgptUIExportComponents;
  const checks = [];
  function check(ok, name) {
    if (!ok) throw new Error(name);
    checks.push(name);
  }
  const wait = () => new Promise(resolve => requestAnimationFrame(resolve));
  const until = async test => {
    const end = performance.now() + 5000;
    while (!test()) {
      if (performance.now() > end) throw new Error("Timed out: " + test);
      await wait();
    }
  };
  const pixel = async (blob, x, y) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    try {
      img.src = url;
      await img.decode();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, -x, -y);
      return [...ctx.getImageData(0, 0, 1, 1).data].join();
    } finally { URL.revokeObjectURL(url); }
  };
  const labels = async blob => {
    const xml = new DOMParser().parseFromString(await blob.text(), "image/svg+xml");
    if (xml.querySelector("parsererror")) throw new Error("Invalid SVG");
    return xml.documentElement.textContent + [...xml.querySelectorAll("[aria-label]")].map(n => n.getAttribute("aria-label")).join("");
  };
  const host = document.createElement("main");
  host.dataset.dilMessageId = "viewport";
  host.style.cssText = "width:300px;margin:100px;font:16px/32px sans-serif;background:white";
  const card = document.createElement("section");
  card.dataset.dComponent = "card";
  card.style.cssText = "width:240px;overflow:auto;scrollbar-width:none";
  host.append(card);
  document.body.append(host);
  const write = navigator.clipboard.write, click = HTMLAnchorElement.prototype.click;
  const modes = [{format:"png",scale:1}, {format:"svg",text:"live"}, {format:"svg",text:"outline"}];
  const green = "0,128,0,255";
  const inspect = async (node, name, expected, title, height) => {
    for (const mode of modes) {
      const result = await render(node, mode);
      const label = name + " " + (mode.text || mode.format);
      check(result.height === height && result.width === 240 && await pixel(result.blob, 210, 14) === green,
        label + " preserves visible pixels and dimensions");
      check(result.title === title, label + " uses a visible filename");
      if (mode.text) {
        const data = await labels(result.blob);
        check(data === expected && !(await result.blob.text()).includes("#ff0000"),
          label + " omits both hidden graphics and hidden data, including outline labels: " + data);
      }
    }
  };
  async function exercise() {
    picker.close();
    await until(() => !document.getElementById("pocketta"));
    card.innerHTML = '<div style="display:flex;width:480px"><div style="width:240px;background:red">Old 42%</div>' +
      '<div style="width:240px;background:green">New 83%</div></div>';
    card.scrollLeft = 240;
    await inspect(card, "horizontal page", "New 83%", "New 83%", 32);
    check(card.scrollLeft === 240 && card.firstChild.style.translate === "", "Does not change live scrolling or styles");

    let download, copied;
    HTMLAnchorElement.prototype.click = function () { download = { name: this.download, href: this.href }; };
    navigator.clipboard.write = async ([item]) => {
      copied = { svg: await item.getType("image/svg+xml"), png: await item.getType("image/png") };
    };
    picker.open(card);
    const ui = id => document.getElementById("pocketta").shadowRoot.getElementById(id);
    ui("format").querySelector("[data-value=svg]").click();
    ui("download").click();
    await until(() => download && !ui("download").disabled);
    ui("copy").click();
    await until(() => copied && !ui("copy").disabled);
    const file = await (await fetch(download.href)).text();
    check(download.name === "New 83%.svg" && await labels(copied.svg) === "New 83%" &&
      await copied.svg.text() === file.slice(file.indexOf("<svg")) && await pixel(copied.png, 420, 28) === green,
      "Both clipboard images and the downloaded file agree on page two");
    picker.close();

    const table = '<table style="width:240px;border-collapse:collapse;font:16px/32px sans-serif"><tbody>' +
      [1,2,3,4,5,6].map(n => '<tr style="background:' + (n < 4 ? "red" : "green") +
        '"><td style="padding:0">Row ' + n + '</td></tr>').join("") + '</tbody></table>';
    card.innerHTML = '<div data-d-component="table"><div style="height:96px;overflow:auto;scrollbar-width:none">' + table + '</div></div>';
    const grid = card.querySelector("table");
    grid.parentElement.scrollTop = 96;
    await inspect(card, "nested table", "Row 4Row 5Row 6", "Row 4", 96);
    const target = C.ladder(grid.rows[4].cells[0])[0];
    check(target === grid, "Direct selection uses the actual table");
    await inspect(target, "direct table", "Row 4Row 5Row 6", "Row 4", 96);
    check(grid.parentElement.scrollTop === 96, "Viewport remains in place");

    // A desktop scrollbar may take space on either side. Use the measured
    // content area as the reference, including on systems with overlay bars.
    const frame = grid.parentElement;
    const rails = document.createElement("style");
    rails.textContent = "#table-scroll-test::-webkit-scrollbar{width:16px;height:14px}";
    host.append(rails);
    frame.id = "table-scroll-test";
    frame.style.cssText = "height:96px;overflow-y:scroll;overflow-x:hidden;scrollbar-gutter:stable";
    grid.style.width = "100%";
    grid.dir = "ltr";
    for (const direction of ["ltr", "rtl"]) {
      frame.dir = direction;
      frame.scrollTop = 96;
      for (const mode of modes) {
        const result = await render(grid, mode);
        check(result.width === frame.clientWidth && result.height === 96 && result.title === "Row 4" &&
          await pixel(result.blob, result.width - 4, 10) === green &&
          (!mode.text || await labels(result.blob) === "Row 4Row 5Row 6"),
          direction + " scrollbar preserves table content and excludes the gutter in " + (mode.text || mode.format));
      }
    }
    rails.remove();

    card.style.background = "green";
    card.innerHTML = '<div hidden>Private<img><canvas></canvas></div><div style="opacity:0;height:0">Filtered</div>' +
      '<details><summary>Summary</summary>Secret<div>Folded<img></div></details>';
    await inspect(card, "collapsed and filtered", "Summary", "Summary", 32);
    card.querySelector("details").open = true;
    card.querySelector("details img").remove();
    check((await labels((await render(card, modes[1])).blob)).includes("Folded"), "Expanding a section restores its contents");

    card.style.height = "1400px";
    card.innerHTML = 'First<div style="margin-top:1280px">Last</div>';
    window.scrollTo(0, 280);
    check(card.getBoundingClientRect().top < 0 && card.getBoundingClientRect().bottom > innerHeight, "Card crosses both window edges");
    await inspect(card, "page scrolling", "FirstLast", "First", 1400);

    card.style.height = "32px";
    card.innerHTML = '<div style="line-height:32px;white-space:pre">Hidden\nMiddle\nAfter</div>';
    card.scrollTop = 32;
    await inspect(card, "partially visible text node", "Middle", "", 32);
    const rendering = render(card, modes[0]).catch(error => error);
    card.scrollTop = 0;
    check((await rendering).code === "changed", "A scroll during capture aborts rather than mixing two positions");
    card.style.height = "auto";
    card.innerHTML = '<svg width="220" height="80"><title>Metadata</title><desc>More</desc>' +
      '<defs><symbol id="private"><text>Unused</text></symbol><symbol id="shape"><circle r="7"/></symbol></defs>' +
      '<use href="#shape" x="30" y="30"/><text x="10" y="56">Shown</text><text display="none">Hidden</text>' +
      '<text x="400" y="56">Outside</text><g style="visibility:hidden"><text>Filtered</text></g></svg>';
    const drawing = (await render(card, modes[1])).blob;
    check(await labels(drawing) === "Shown" && (await drawing.text()).includes("<circle"),
      "Inline SVG drops hidden labels, unused symbols and metadata while retaining referenced shapes");
  }
  try {
    await exercise();
    picker.close();
    window.scrollTo(0, 0);
    host.remove();
    return checks;
  } finally {
    navigator.clipboard.write = write;
    HTMLAnchorElement.prototype.click = click;
  }
})()
