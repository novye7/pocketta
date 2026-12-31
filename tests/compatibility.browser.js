// A deliberately small transcript. The fixtures assert user-visible targets,
// never a hash of the site or the number of tags in a whole conversation.
(async () => {
  const C = globalThis.__chatgptUIExportComponents;
  const picker = globalThis.__chatgptUIExportPicker;
  const checks = [];
  const check = (pass, name) => {
    if (!pass) throw new Error(name);
    checks.push(name);
  };
  const host = document.createElement("main");
  host.style.cssText = "position:absolute;top:160px;left:40px;width:540px;background:white;color:black;";
  const card = '<section id="locks" data-d-component="grid" style="padding:12px;display:flex;gap:12px"><div data-d-component="card" style="width:180px;padding:8px">行级锁<br>记录 3</div><div data-d-component="card" style="width:180px;padding:8px">表级排他锁<br>全部记录</div></section>';
  const byId = id => host.querySelector("#" + id);
  const targets = () => C.all().filter(node => host.contains(node)).map(node => node.id).join();
  picker.close();
  document.body.append(host);
  async function exercise() {
    host.innerHTML = '<article data-dil-message-id="legacy">' + card + '</article>';
    const reply = host.firstElementChild;
    check(targets() === "locks", "Original DIL reply");
    // The old release returned zero as soon as the DIL attribute disappeared.
    reply.id = "turn-1";
    reply.dataset.messageRole = "assistant";
    reply.removeAttribute("data-dil-message-id");
    check(targets() === "locks" && C.top(byId("locks").firstElementChild) === byId("locks"), "Share without a DIL root");
    reply.removeAttribute("data-message-role");
    reply.dataset.messageAuthorRole = "assistant";
    reply.dataset.messageId = "answer-1";
    reply.innerHTML = '<div class="redesign"><section>' + card + '</section></div>';
    check(targets() === "locks" && C.inner(byId("locks")).length === 2, "Additional wrappers and new classes");
    reply.innerHTML = "<p>普通回答，没有插图。</p>";
    check(!targets(), "Text alone has no targets");
    await new Promise(requestAnimationFrame);
    reply.insertAdjacentHTML("beforeend", card);
    check(targets() === "locks", "A card inserted after first paint");
    const table = '<table style="width:200px"><tr><th>行星</th><th>公转</th></tr><tr><td>海王星</td><td>165 年</td></tr></table>';
    const chart = '<svg width="220" height="100" viewBox="0 0 220 100"><title>距离</title><rect width="140" height="70" fill="green"/></svg>';
    reply.removeAttribute("data-message-id");
    reply.innerHTML = '<section data-new-type="table">' + table + '</section><figure>' + chart + '</figure>';
    reply.querySelector("table").id = "planets";
    reply.querySelector("svg").id = "distance";
    check(targets() === "planets,distance" && C.top(reply.querySelector("td")) === byId("planets"),
      "An id-less assistant reply keeps its semantic table and labelled chart");
    check(!C.keyOf(byId("planets")), "Missing id never guesses a remount key");
    for (const format of ["png", "svg"]) {
      const { blob } = await globalThis.__chatgptUIExportRenderer.render(byId("distance"), { format });
      check(format === "svg" ? (await blob.text()).includes('width="140"') : (await createImageBitmap(blob)).width === 440,
        "Standalone chart exports as " + format);
    }
    reply.insertAdjacentHTML("beforeend", '<pre>' + table + '</pre><div contenteditable="true">' + table +
      '</div><button>' + chart + '</button><figure><svg width="24" height="24"><path d="M0 0"/></svg></figure>' +
      '<table style="width:200px;height:120px"><tr><td>Layout</td></tr></table>');
    host.insertAdjacentHTML("beforeend", '<article data-message-role="user"><div data-dil-message-id="old">' +
      card + table + chart + '</div></article><div>' + table + chart + '</div>');
    check(targets() === "planets,distance" && !C.top(byId("locks")), "Exclude user uploads, code, inputs, icons, controls and layout tables");
    reply.removeAttribute("data-message-author-role");
    check(!targets() && !C.top(byId("planets")), "Unattributed content is never auto-selected");
    check(!C.manualLadder(byId("locks")).length && !C.manualLadder(reply.querySelector("[contenteditable] td")).length,
      "Manual mode respects user and editor boundaries");
    reply.innerHTML = '<section style="padding:20px"><div style="height:60px">选择范围</div></section>';
    const part = reply.querySelector("div");
    const ui = id => [...document.querySelectorAll("#pocketta")].at(-1).shadowRoot.getElementById(id);
    const tick = () => new Promise(requestAnimationFrame);
    const key = key => document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    picker.open();
    await tick();
    check(ui("idle-manual").offsetWidth && !ui("download").offsetWidth, "Manual mode is reachable with no known reply structure");
    ui("idle-manual").click();
    part.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    await tick();
    check(ui("ring").hasAttribute("data-on") && !ui("frame").hasAttribute("data-on"), "Moving previews without confirming");
    part.click();
    await tick();
    check(ui("frame").hasAttribute("data-on") && ui("download").offsetWidth, "Only an explicit click enables export");
    key("ArrowLeft");
    check(ui("size").textContent.startsWith("1080 ×") || ui("size").textContent.startsWith("540 ×"), "Manual expansion stays within the article");
    key("ArrowRight");
    check(ui("size").textContent.startsWith("1000 ×") || ui("size").textContent.startsWith("500 ×"), "Shrink follows the original target");
    reply.innerHTML = reply.innerHTML;
    await tick();
    check(!ui("download").offsetWidth, "A detached manual selection requires confirmation again");
    key("m");
    check(!ui("bar").hasAttribute("data-manual"), "Switch back to automatic detection");
    const diagnostics = async id => {
      ui(id).click();
      const start = performance.now();
      while (ui(id).disabled && performance.now() - start < 5000) await tick();
      return ui("notice-text").textContent;
    };
    const absent = await diagnostics("idle-check");
    check(absent.includes("未找到回答") && absent.includes("PNG 正常") && absent.includes("SVG 正常"),
      "Local smoke test can distinguish absent replies from rendering failures");
    reply.dataset.messageRole = "assistant";
    reply.innerHTML = card;
    picker.open(reply.firstElementChild);
    ui("more").click();
    const report = await diagnostics("check");
    check(report.includes("已识别 1 个组件") && !/行级锁|turn-1|chatgpt.com/.test(report), "Report only shows counts and sample results");
    const previous = navigator.clipboard.writeText;
    let copied;
    try {
      navigator.clipboard.writeText = async text => { copied = text; };
      ui("notice-action").click();
      check(copied === report, "Clipboard contains only the visible diagnostic report");
    } finally {
      navigator.clipboard.writeText = previous;
    }
  }
  await exercise();
  picker.close();
  host.remove();
  return checks;
})()
