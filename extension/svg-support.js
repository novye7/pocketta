(() => {
  "use strict";
  // Keep fallback decisions independent of translated diagnostic strings.
  function unsupported(reason, code = "svg-layout") {
    return Object.assign(new Error(reason + "，请使用 PNG。"), { code, fallback: "png" });
  }

  const bidi = text => /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(text);
  globalThis.__pockettaSVGSupport = Object.freeze({ unsupported, bidi });
})();
