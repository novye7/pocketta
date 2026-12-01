(() => {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const picker = globalThis.__chatgptUIExportPicker;
  const components = globalThis.__chatgptUIExportComponents;

  function selectTurn(id, focus = false) {
    const selected = tabs.find(tab => tab.getAttribute("aria-controls") === id) || tabs[0];
    picker.close();
    for (const tab of tabs) {
      const active = tab === selected;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
    }
    if (focus) selected.focus();
  }

  for (const [index, tab] of tabs.entries()) {
    const activate = (next, focus) => {
      const id = next.getAttribute("aria-controls");
      history.replaceState(null, "", "#" + id);
      selectTurn(id, focus);
    };
    tab.addEventListener("click", () => activate(tab, false));
    tab.addEventListener("keydown", event => {
      let next;
      if (event.key === "Home") next = tabs[0];
      if (event.key === "End") next = tabs.at(-1);
      if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
      if (event.key === "ArrowLeft") next = tabs[(index + tabs.length - 1) % tabs.length];
      if (!next) return;
      event.preventDefault();
      activate(next, true);
    });
  }
  selectTurn(location.hash.slice(1));
  window.addEventListener("hashchange", () => selectTurn(location.hash.slice(1)));

  document.getElementById("try-export").addEventListener("click", () => {
    const reply = document.querySelector('[role="tabpanel"]:not([hidden]) .reply');
    const target = reply.querySelector("[data-demo-target]");
    if (!target) return;
    const smallViewport = target.offsetHeight > innerHeight * .75;
    target.scrollIntoView({ block:smallViewport ? "start" : "center", behavior:"instant" });
    picker.open(target);
  });

  // On touch screens the component itself takes the place of the hover chip.
  let touchStart = null;
  document.addEventListener("pointerdown", event => {
    touchStart = event.pointerType === "touch" && !picker.active ? components.top(event.target) : null;
  }, { passive:true });
  document.addEventListener("click", event => {
    const target = touchStart;
    touchStart = null;
    if (target && !picker.active && target.contains(event.target) && !event.target.closest("a,button")) picker.open(target);
  });

  document.addEventListener("keydown", event => {
    if (event.altKey && event.shiftKey && event.code === "KeyE") {
      event.preventDefault();
      picker.toggle();
    }
  });
})();
