async (ratio, fontURL) => {
  const { render } = globalThis.__chatgptUIExportRenderer;
  const checks = [];
  function check(ok, name) {
    if (!ok) throw new Error(ratio + "x: " + name);
    checks.push(name);
  }
  check(devicePixelRatio === ratio, "requested device scale is active");
  const card = document.createElement("div");
  card.style.cssText = "position:absolute;top:22.5px;left:30.25px;width:303px;height:97px;box-sizing:border-box;" +
    "padding:4px 12px;border:1px solid #999;background:white;color:#111;font:16px/28px system-ui,sans-serif";
  card.innerHTML = '<div lang="zh-CN">中文与 English 125.25 €</div><b>三月收入 456 px</b>';
  document.body.append(card);
  const xml = async blob => new DOMParser().parseFromString(await blob.text(), "image/svg+xml");
  const svg = async text => xml((await render(card, { format: "svg", text })).blob);
  const face = new FontFace("PockettaLate", "url(" + fontURL + ")");
  async function exercise() {
    await document.fonts.ready;
    const ctx = document.createElement("canvas").getContext("2d");
    // Distinguish CJK rendering from two identical missing-glyph boxes.
    const glyph = text => {
      ctx.clearRect(0, 0, 64, 64);
      ctx.font = "32px system-ui, sans-serif";
      ctx.fillText(text, 0, 40);
      return ctx.getImageData(0, 0, 64, 64).data;
    };
    const first = glyph("田"), second = glyph("晴");
    check(first.some((v, i) => v !== second[i]), "CJK glyphs are available on the test machine");
    for (const scale of [1, 2, 3]) {
      const { blob } = await render(card, { format: "png", scale });
      const bitmap = await createImageBitmap(blob);
      const dimensions = bitmap.width === 303 * scale && bitmap.height === 97 * scale;
      ctx.drawImage(bitmap, 0, 0, 303, 97);
      bitmap.close();
      check(dimensions && [4, 32].every(y => ctx.getImageData(14, y, 220, 26).data.some((v, i) => i % 4 === 0 && v < 128)),
        "PNG " + scale + "x has the requested dimensions and both lines of ink");
    }
    const live = await svg("live"), outline = await svg("outline");
    check([live, outline].every(doc => doc.documentElement.getAttribute("viewBox") === "0 0 303 97" &&
      !doc.querySelector("parsererror, image, foreignObject")), "SVG viewBox is independent of screen scale");
    check([...live.querySelectorAll("text")].map(n => n.textContent).join("") === card.textContent,
      "Editable SVG retains CJK, numbers and symbols");
    const uses = [...outline.querySelectorAll("[aria-label] use")];
    check(!outline.querySelector("text") && uses.length === Array.from(card.textContent.replace(/\s/g, "")).length &&
      uses.every(use => outline.querySelector(use.getAttribute("href"))?.getAttribute("d")) &&
      [...outline.querySelectorAll("[aria-label]")].map(n => n.getAttribute("aria-label")).join("") === card.textContent,
      "Outlined SVG retains the two labels as vector paths");
    card.textContent = "Chart 📊";
    check((await svg("live")).documentElement.textContent === card.textContent, "Emoji sequence survives editable SVG");
    try {
      const icon = await svg("outline");
      check(!icon.querySelector("text") && icon.querySelector("path"), "Monochrome glyphs have vector outlines");
    } catch (error) {
      check(error.fallback === "live", "Unsupported colour emoji offer editable text");
    }

    // Use the demo's licensed font without an external request. The same CSS
    // family resolves to a different typeface once the web font becomes ready.
    card.style.fontFamily = '"PockettaLate", monospace';
    card.textContent = "Pocketta";
    const paths = async () => [...(await svg("outline")).querySelectorAll("path")].map(n => n.getAttribute("d")).join("");
    const fallback = await paths();
    document.fonts.add(face);
    const loading = face.load();
    const during = await paths();
    await loading;
    await document.fonts.ready;
    const after = await paths();
    check(after !== fallback && during === after, "Loading a font invalidates outlines cached for the fallback");
  }
  await exercise();
  card.remove();
  document.fonts.delete(face);
  return checks;
}
