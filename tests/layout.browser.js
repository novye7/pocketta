// Run at 280 × 900 after the extension scripts, on an empty fixture page.
(async () => {
  const checks = [];
  const picker = globalThis.__chatgptUIExportPicker;
  const host = document.createElement("div");
  host.setAttribute("data-dil-message-id", "layout-fixture");
  host.innerHTML = '<div data-d-component="box" style="position:fixed;left:8px;top:260px;width:264px;padding:16px;box-sizing:border-box;border:1px solid #ccc;border-radius:12px;background:white;color:black;">窄窗口里的组件</div>';
  document.body.append(host);
  const wait = async predicate => {
    const end = performance.now() + 3000;
    while (!predicate()) {
      if (performance.now() > end) throw new Error("Layout did not settle");
      await new Promise(requestAnimationFrame);
    }
  };
  const ui = () => [...document.querySelectorAll("#pocketta")].at(-1).shadowRoot;
  const assert = (value, message) => { if (!value) throw new Error(`Failed: ${message}`); checks.push(message); };
  async function exercise() {
    picker.open(host.firstElementChild);
    await wait(() => ui().getElementById("bar").hasAttribute("data-ready"));
    for (const format of ["png", "svg"]) {
      ui().querySelector(`#format [data-value="${format}"]`).click();
      for (const open of [false, true]) {
        const drawer = ui().getElementById("drawer");
        if (drawer.hasAttribute("data-open") !== open) ui().getElementById("more").click();
        await new Promise(requestAnimationFrame);
        await Promise.all(ui().getAnimations().map(animation => animation.finished));
        // The drawer has a zero-duration visibility change with a delay.
        // Some Chromium builds finish the height animation one frame earlier.
        await wait(() => {
          const visible = getComputedStyle(drawer.firstElementChild).visibility === "visible";
          const panelHeight = drawer.querySelector(".panel").offsetHeight;
          return visible === open && (open ? panelHeight > 0 && drawer.offsetHeight >= panelHeight : !panelHeight && !drawer.offsetHeight);
        });
        assert(drawer.inert !== open, "Only open settings receive keyboard focus");
        await new Promise(requestAnimationFrame);
        const bar = ui().getElementById("bar").getBoundingClientRect();
        assert(bar.left >= 0 && bar.right <= innerWidth && bar.top >= 0 && bar.bottom <= innerHeight, `${format} toolbar fits a 280px window with options ${open ? "open" : "closed"}`);
        const visible = [...ui().querySelectorAll("button")].filter(button => button.checkVisibility({visibilityProperty:true}));
        const outside = visible.filter(button => {
          const rect = button.getBoundingClientRect();
          return rect.left < bar.left || rect.right > bar.right || rect.top < bar.top || rect.bottom > bar.bottom;
        });
        const names = outside.map(button => button.id || button.dataset.value).join(", ");
        assert(!outside.length, `${format} controls stay inside the toolbar with options ${open ? "open" : "closed"} (${names})`);
      }
    }
    // The SVG options are open, so every tooltip can be reached.
    const tip = ui().getElementById("tip");
    const text = ui().getElementById("tip-text");
    // It keeps 8px from the window edges, give or take a rounded width.
    const inside = box => box.left >= 6.5 && box.right <= innerWidth - 6.5;
    const hover = async button => {
      button.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, composed: true }));
      await wait(() => tip.hasAttribute("data-on") && text.textContent === button.dataset.tip);
      const box = tip.getBoundingClientRect();
      const lines = text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight);
      button.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, composed: true }));
      return { box, lines };
    };
    for (const button of ui().querySelectorAll("#bar button[data-tip]")) {
      if (!button.checkVisibility({visibilityProperty:true})) continue;
      const { box } = await hover(button);
      assert(inside(box), `"${button.dataset.tip}" tooltip stays inside a 280px window`);
    }
    // One longer than the window gives way, instead of running past its edge.
    const download = ui().getElementById("download");
    const { tip: wording } = download.dataset;
    download.dataset.tip = "说明".repeat(60);
    const { box, lines } = await hover(download);
    assert(inside(box) && lines > 2, "A tooltip longer than the window wraps inside it");
    download.dataset.tip = wording;
    const source = host.firstElementChild;
    source.style.width = "232px";
    await wait(() => ui().getElementById("size").textContent.startsWith("232 × "));
    assert(ui().querySelector(".dimensions").textContent.endsWith("px"), "Open SVG dimensions follow a resized selection and include pixel units");
    const rowTop = id => ui().getElementById(id).getBoundingClientRect().top;
    assert(rowTop("prev") < rowTop("copy") && Math.abs(rowTop("copy") - rowTop("close")) < 1, "Narrow layout keeps copy, download and close on the second row");
    ui().getElementById("more").click();
    const hints = ui().getElementById("hints");
    if (!hints.hasAttribute("data-open")) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }));
    }
    await wait(() => hints.hasAttribute("data-open") && hints.getBoundingClientRect().height > 0);
    const bar = ui().getElementById("bar");
    const row = bar.querySelector(".row");
    // Less than 120px above the main row, but enough for the actual shortcuts.
    source.style.top = (row.offsetHeight + 14 + 10 + 112) + "px";
    source.style.height = "570px";
    await wait(() => bar.dataset.grow === "up" && bar.getBoundingClientRect().bottom < source.getBoundingClientRect().top);
    assert(hints.getBoundingClientRect().bottom <= row.getBoundingClientRect().top + 1 && bar.getBoundingClientRect().top >= 0, "Shortcuts open above the row and clear the selected chart");
    source.style.top = "10px";
    source.style.height = "140px";
    await wait(() => bar.dataset.grow === "down" && bar.getBoundingClientRect().top > source.getBoundingClientRect().bottom);
    assert(hints.getBoundingClientRect().top >= row.getBoundingClientRect().bottom - 1 && bar.getBoundingClientRect().bottom <= innerHeight, "Near the top of the viewport, shortcuts open below the selection");
  }
  await exercise();
  picker.close();
  host.remove();
  return checks;
})();
