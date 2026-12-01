(() => {
  const frame = document.getElementById("conversation");
  const panel = document.getElementById("window");
  const expand = document.getElementById("expand");
  const previous = document.getElementById("previous");
  const next = document.getElementById("next");
  const tryButton = document.getElementById("try-export");
  const chat = () => frame.contentWindow.pockettaConversation;
  const green = document.getElementById("green");
  const sidebar = document.getElementById("sidebar-control");
  const title = document.getElementById("headline");
  const compact = document.getElementById("compact-title");
  const copy = document.querySelector(".intro-copy");
  const viewport = panel.querySelector(".viewport");
  const intro = document.querySelector(".intro");
  let animations = [];
  let expanded = false;
  let savedPageY = 0;

  function turnControls(index) {
    previous.disabled = index === 0;
    next.disabled = index === 1;
  }
  function ready() {
    if (!chat()) return;
    chat().setView(expanded);
    if (location.hash === "#chatgpt") chat().showTurn(1);
    turnControls(chat().currentTurn());
    tryButton.disabled = false;
  }
  frame.addEventListener("pocketta-turn", event => turnControls(event.detail));
  frame.addEventListener("pocketta-ready", ready);
  ready();

  function goTo(index) {
    chat()?.showTurn(index);
    history.replaceState(null, "", index ? "#chatgpt" : "#attention");
  }
  previous.addEventListener("click", () => goTo(0));
  next.addEventListener("click", () => goTo(1));
  window.addEventListener("hashchange", () => chat()?.showTurn(location.hash === "#chatgpt" ? 1 : 0));
  tryButton.addEventListener("click", () => {
    if (matchMedia("(max-width: 850px)").matches) panel.scrollIntoView({ block: "start", behavior: "instant" });
    frame.focus();
    chat()?.tryExport();
  });

  sidebar.addEventListener("click", () => chat()?.toggleSide());
  frame.addEventListener("pocketta-sidebar", ({ detail: open }) => {
    sidebar.setAttribute("aria-expanded", String(open));
    sidebar.title = open ? "收起侧边栏" : "展开侧边栏";
    sidebar.setAttribute("aria-label", sidebar.title);
  });
  function cancelMotion() {
    for (const animation of animations) animation.cancel();
    animations = [];
  }
  window.addEventListener("resize", cancelMotion);

  function setExpanded(on) {
    if (expanded === on) return;
    const from = panel.getBoundingClientRect();
    const titleFrom = title.getBoundingClientRect();
    const mark = chat()?.bookmark();
    cancelMotion();
    if (on) savedPageY = window.scrollY;
    expanded = on;
    document.body.classList.toggle("expanded", on);
    if (on) compact.append(title);
    else copy.prepend(title);
    intro.hidden = on;
    for (const button of [green, expand]) {
      button.title = on ? "还原窗口" : "放大窗口";
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", String(on));
    }
    chat()?.setView(on);
    window.scrollTo({ top: on ? 0 : savedPageY, behavior: "instant" });
    const to = panel.getBoundingClientRect();
    const content = viewport.getBoundingClientRect();
    chat()?.restore(mark);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Resize the shell around a single, already-laid-out conversation. The iframe
    // stays mounted and the controls never depend on an animation finishing.
    const timing = { duration: 280, easing: "cubic-bezier(.22,.72,.18,1)" };
    const geometry = rect => ({ width: rect.width + "px", height: rect.height + "px" });
    const titleTo = title.getBoundingClientRect();
    const travel = `translate(${titleFrom.x - titleTo.x}px,${titleFrom.y - titleTo.y}px) scale(${titleFrom.height / titleTo.height})`;
    animations = [
      viewport.animate([geometry(content), geometry(content)], timing),
      panel.animate([
        { ...geometry(from), left: from.x - to.x + "px", top: from.y - to.y + "px" },
        { ...geometry(to), left: "0px", top: "0px" },
      ], timing),
      title.animate([{ transform: travel }, { transform: "none" }], timing),
    ];
  }
  for (const button of [expand, green]) button.addEventListener("click", () => setExpanded(!expanded));
  frame.addEventListener("pocketta-exit", () => setExpanded(false));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") setExpanded(false);
    if (event.altKey && event.shiftKey && event.code === "KeyE" && chat()) {
      event.preventDefault();
      frame.focus();
      frame.contentWindow.__chatgptUIExportPicker.toggle();
    }
  });
})();
