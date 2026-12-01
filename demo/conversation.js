(() => {
  const root = document.documentElement;
  const scroll = document.getElementById("messages");
  const turns = [...document.querySelectorAll("article")];
  const targets = turns.map(turn => turn.querySelector("[data-demo-target]"));
  const narrow = matchMedia("(max-width: 680px)");
  const picker = globalThis.__chatgptUIExportPicker;
  const components = globalThis.__chatgptUIExportComponents;
  let expanded = !window.frameElement;
  let manualSide = null;
  let turnIndex = -1;
  function notify(name, detail) {
    window.frameElement?.dispatchEvent(new CustomEvent(name, { detail }));
  }
  function updateSide() {
    const open = manualSide ?? (expanded && !narrow.matches);
    root.dataset.side = open ? "wide" : "rail";
    notify("pocketta-sidebar", open);
    for (const button of document.querySelectorAll(".sidebar-toggle")) button.setAttribute("aria-expanded", String(open));
    document.querySelector(".scrim").hidden = !(narrow.matches && open);
  }
  function setView(full) {
    if (expanded !== full) manualSide = null;
    expanded = full;
    root.dataset.view = full ? "reading" : "preview";
    updateSide();
  }
  function toggleSide() {
    manualSide = root.dataset.side !== "wide";
    updateSide();
  }
  for (const button of document.querySelectorAll(".sidebar-toggle, .scrim")) button.addEventListener("click", toggleSide);
  narrow.addEventListener("change", () => { manualSide = null; updateSide(); });

  function currentTurn() {
    return turns[1].getBoundingClientRect().top < scroll.clientHeight * .42 ? 1 : 0;
  }
  function updateTurn() {
    const index = currentTurn();
    if (index === turnIndex) return;
    turnIndex = index;
    notify("pocketta-turn", index);
  }
  function showTurn(index) {
    const target = targets[index];
    if (!target) return;
    picker.close();
    scroll.scrollTop += target.getBoundingClientRect().top - 80;
    updateTurn();
  }
  scroll.addEventListener("scroll", updateTurn, { passive: true });

  // Retain the same point in the visible text or diagram through a reflow.
  function anchorHeight() {
    return Math.max(64, Math.round(scroll.clientHeight * .3));
  }
  function bookmark() {
    const bounds = scroll.getBoundingClientRect();
    const hit = document.elementFromPoint(bounds.left + bounds.width / 2, anchorHeight());
    const node = hit?.closest(".reply img,.reply p,.reply h2,.reply h3,.reply td,.reply th,.reply [data-d-component],.question,.share-note");
    if (!node) return { top: scroll.scrollTop };
    const rect = node.getBoundingClientRect();
    return { node, fraction: (anchorHeight() - rect.top) / Math.max(1, rect.height) };
  }
  function restore(mark) {
    if (!mark) return;
    if (!mark.node) { scroll.scrollTop = mark.top; return; }
    const rect = mark.node.getBoundingClientRect();
    scroll.scrollTop += rect.top + rect.height * mark.fraction - anchorHeight();
  }
  function tryExport() {
    const target = targets[currentTurn()];
    const offset = 82 + Math.max(0, (scroll.clientHeight - 155 - target.offsetHeight) / 2);
    scroll.scrollTop += target.getBoundingClientRect().top - offset;
    picker.open(target);
  }

  let touched = null;
  document.addEventListener("pointerdown", event => {
    touched = event.pointerType === "touch" && !picker.active ? components.top(event.target) : null;
  }, { passive: true });
  document.addEventListener("click", event => {
    const target = touched;
    touched = null;
    if (target && !picker.active && target.contains(event.target) && !event.target.closest("a,button")) picker.open(target);
  });
  document.addEventListener("keydown", event => {
    if (event.altKey && event.shiftKey && event.code === "KeyE") {
      event.preventDefault();
      picker.toggle();
    }
    if (event.key === "Escape" && !picker.active) {
      if (narrow.matches && root.dataset.side === "wide") {
        manualSide = false;
        updateSide();
      } else if (expanded) notify("pocketta-exit");
    }
  });
  for (const button of document.querySelectorAll(".copy-reply")) {
    button.addEventListener("click", async () => {
      const status = button.parentElement.querySelector("output");
      try {
        await navigator.clipboard.writeText(button.closest("article").querySelector(".reply").innerText);
        status.textContent = "已复制";
      } catch {
        status.textContent = "浏览器未允许复制";
      }
      setTimeout(() => { status.textContent = ""; }, 2200);
    });
  }
  window.pockettaConversation = { bookmark, restore, setView, toggleSide, showTurn, tryExport, currentTurn };
  updateSide();
  showTurn(location.hash === "#chatgpt" ? 1 : 0);
  notify("pocketta-ready");
})();
