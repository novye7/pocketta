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
  try {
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
    return checks;
  } finally {
    picker.close();
    host.remove();
  }
})()
