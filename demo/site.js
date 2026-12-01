(() => {
  const frame = document.getElementById("conversation");
  const panel = document.getElementById("window");
  const expand = document.getElementById("expand");
  const previous = document.getElementById("previous");
  const next = document.getElementById("next");
  const tryButton = document.getElementById("try-export");
  const chat = () => frame.contentWindow.pockettaConversation;
  let full = false;
  let opener;
  let savedPageY = 0;

  function turnControls(index) {
    previous.disabled = index === 0;
    next.disabled = index === 1;
  }
  function ready() {
    if (!chat()) return;
    chat().setView(full);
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

  function layout(on) {
    const mark = chat()?.bookmark();
    const before = panel.getBoundingClientRect();
    full = on;
    panel.classList.toggle("is-full", on);
    document.body.classList.toggle("expanded", on);
    document.querySelector(".masthead").inert = on;
    document.querySelector(".intro").inert = on;
    const label = on ? "退出全屏" : "展开全屏";
    expand.title = label;
    expand.setAttribute("aria-label", label);
    expand.setAttribute("aria-pressed", String(on));
    expand.querySelector("span").textContent = on ? label : "全屏";
    chat()?.setView(on);
    frame.getBoundingClientRect();
    chat()?.restore(mark);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const after = panel.getBoundingClientRect();
      const offset = `translate(${before.left - after.left}px,${before.top - after.top}px)`;
      const scale = `scale(${before.width / after.width},${before.height / after.height})`;
      // Keep the window controls under the pointer while the conversation expands.
      const viewport = panel.querySelector(".viewport");
      viewport.animate(on ? [
        { transformOrigin: "top left", transform: offset + " " + scale },
        { transformOrigin: "top left", transform: "none" },
      ] : [{ opacity: .92 }, { opacity: 1 }], {
        duration: 190, easing: "cubic-bezier(.2,.7,.3,1)",
      });
    }
    if (on) expand.focus({ preventScroll: true });
    else {
      window.scrollTo({ top: savedPageY, behavior: "instant" });
      opener?.focus({ preventScroll: true });
    }
  }
  function enter(button) {
    if (full) return;
    opener = button;
    savedPageY = window.scrollY;
    layout(true);
    // The viewport layout also works without native element fullscreen (e.g. iPhone).
    panel.requestFullscreen?.().catch(() => {});
  }
  function leave() {
    if (!full) return;
    if (document.fullscreenElement === panel) document.exitFullscreen().catch(() => layout(false));
    else layout(false);
  }
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && full) layout(false);
  });
  expand.addEventListener("click", () => full ? leave() : enter(expand));
  const green = document.getElementById("green");
  green.addEventListener("click", () => enter(green));
  frame.addEventListener("pocketta-exit", leave);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") leave();
    if (event.altKey && event.shiftKey && event.code === "KeyE" && chat()) {
      event.preventDefault();
      frame.focus();
      frame.contentWindow.__chatgptUIExportPicker.toggle();
    }
  });
})();
