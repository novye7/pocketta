// Evaluate in a browser document after the extension scripts (color, capture, native-svg, raster, exporter); no test dependencies.
(async () => {
  const checks = [];
  const assert = (value, message) => {
    if (!value) throw new Error(message);
    checks.push(message);
  };
  const render = globalThis.__chatgptUIExportRenderer.render;
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:0;top:0;z-index:-2147483647;background:rgb(244,244,244);";
  host.innerHTML = `<style>#ui-export-alpha-fixture::before {content:"";position:absolute;left:20px;top:130px;width:40px;height:10px;background:rgb(150,150,150);}
    .ui-export-marker {position:absolute;left:205px;top:126px;width:24px;height:24px;counter-increment:ui-export-test 7;}
    .ui-export-marker::before {content:counter(ui-export-test);display:block;font:700 20px/24px system-ui;color:rgb(200,0,0);text-align:center;}</style>
    <div id="ui-export-alpha-fixture" style="position:relative;width:240px;height:160px;margin:16px;border:1px solid black;border-radius:20px;color:black;font:16px/24px system-ui;box-sizing:border-box;">
      <div style="position:absolute;left:20px;top:20px;width:60px;height:40px;background:white;border-radius:8px;"></div>
      <button style="position:absolute;left:100px;top:20px;width:100px;height:40px;background:black;color:white;border:0;border-radius:20px;">PNG</button>
      <span style="position:absolute;left:20px;top:80px;">文字 · Text</span>
      <input type="checkbox" style="position:absolute;left:180px;top:100px;">
    </div>`;
  document.documentElement.append(host);
  const fixture = host.querySelector("#ui-export-alpha-fixture");
  fixture.querySelector("input").checked = true;
  const original = fixture.outerHTML;
  const sprite = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  sprite.innerHTML = '<symbol id="ui-export-test-symbol" viewBox="0 0 24 24"><path d="M4 4h16v16H4Z" fill="currentColor"/></symbol>';
  host.append(sprite);
  sprite.style.display = "none";
  const pixels = async result => {
    let bitmap;
    if (result.blob.type.startsWith("image/svg+xml")) {
      bitmap = new Image();
      bitmap.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await result.blob.text())}`;
      await bitmap.decode();
    } else {
      bitmap = await createImageBitmap(result.blob);
    }
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    return { at: (x, y) => [...context.getImageData(x, y, 1, 1).data], data: context.getImageData(0, 0, canvas.width, canvas.height).data };
  };
  async function exercise() {
    const clear = await render(fixture, { scale: 1, surface:"transparent" });
    const clearPixels = await pixels(clear);
    assert(clear.width === 240 && clear.height === 160, "Transparent PNG excludes external margins");
    assert(clearPixels.at(0, 0)[3] === 0 && clearPixels.at(10, 60)[3] === 0, "Corners and empty content have alpha 0");
    assert(clearPixels.at(40, 40).join() === "255,255,255,255", "White component surfaces remain opaque");
    assert(clearPixels.at(120, 40).join() === "0,0,0,255", "Black controls remain opaque");
    assert(clearPixels.at(30, 135).join() === "150,150,150,255", "Pseudo-element surfaces survive");
    assert(clearPixels.data.some((value, index) => index % 4 === 3 && value > 0 && value < 255), "Antialiasing retains partial alpha");

    const double = await render(fixture, { scale: 2, surface:"transparent" });
    assert(double.width === 480 && double.height === 320 && (await pixels(double)).at(20, 120)[3] === 0, "2x PNG retains transparency");
    const filled = await render(fixture, { scale: 1 });
    assert((await pixels(filled)).at(10, 60).join() === "244,244,244,255", "Default page fill is unchanged");
    assert(fixture.outerHTML === original && fixture.querySelector("input").checked, "Rendering preserves source DOM and live state");

    fixture.style.backgroundColor = "white";
    const opaqueSource = await render(fixture, { surface:"transparent", scale: 1 });
    assert((await pixels(opaqueSource)).at(10, 60).join() === "255,255,255,255", "Source-owned background is preserved in transparent mode");
    fixture.style.backgroundColor = "";
    try { await render(fixture, {surface:"invalid"}); throw new Error("Expected background rejection"); }
    catch (error) { assert(error.message.includes("背景选项"), "Invalid background option is rejected"); }
    const controller = new AbortController();
    controller.abort();
    try { await render(fixture, {signal:controller.signal}); throw new Error("Expected cancellation"); }
    catch (error) { assert(error.name === "AbortError", "Cancellation remains effective"); }
    Object.assign(fixture.style, { boxSizing: "content-box", paddingBottom: "20px" });
    const padded = await render(fixture, { scale: 1, surface: "transparent" });
    assert(padded.height === 182 && (await pixels(padded)).at(120, 181).join() === "0,0,0,255", "A content-box component keeps its padding and border in PNG");
    Object.assign(fixture.style, { boxSizing: "border-box", paddingBottom: "" });
    const canvas = document.createElement("canvas");
    fixture.append(canvas);
    try { await render(fixture); throw new Error("Expected unsupported content rejection"); }
    catch (error) { assert(error.message.includes("Canvas"), "Unsupported content still fails explicitly"); }
    canvas.remove();
    const marker = document.createElement("span");
    marker.className = "ui-export-marker";
    fixture.append(marker);
    const inked = (data, left, top, size) => {
      for (let y = top; y < top + size; y++) for (let x = left; x < left + size; x++) {
        const at = (y * 240 + x) * 4;
        if (data[at] > 150 && data[at + 1] < 80 && data[at + 3] > 150) return true;
      }
      return false;
    };
    assert(inked((await pixels(await render(fixture, { scale: 1, surface: "transparent" }))).data, 205, 126, 24), "Pseudo-element text is exported to PNG");
    const triple = await render(fixture, { scale: 3, surface: "transparent" });
    assert(triple.width === 720 && triple.height === 480, "3x PNG is available");
    marker.remove();
    const rotated = document.createElement("div");
    rotated.style.cssText = "position:absolute;left:100px;top:100px;width:20px;height:20px;background:rgb(0,0,200);transform:rotate(10deg);";
    fixture.append(rotated);
    const shape = await render(fixture, { format: "svg" });
    assert((await shape.blob.text()).includes('transform="matrix(') && (await pixels(shape)).at(111,111)[2] === 200,
      "A rotated leaf is painted in its own coordinates");
    rotated.textContent = "A";
    rotated.style.transform = "translate(20px, 4px)";
    const translated = await pixels(await render(fixture, { format: "svg", surface: "transparent" }));
    assert(translated.at(138, 107)[2] === 200 && translated.at(113, 107)[3] === 0,
      "Translations are already present in the measured position and are applied only once");
    rotated.style.transform = "rotate(10deg)";
    try { await render(fixture, { format: "svg" }); throw new Error("Expected SVG rejection"); }
    catch (error) { assert(error.fallback === "png" && error.message.includes("PNG"), "SVG-only limits point to PNG as the fallback"); }
    assert((await render(fixture, { scale: 1 })).format === "png", "The same component still exports as PNG");
    rotated.remove();
    fixture.style.borderRadius = "calc(50% - 2px)";
    try { await render(fixture, { format: "svg" }); throw new Error("Expected radius expression rejection"); }
    catch (error) { assert(error.fallback === "png" && error.message.includes("圆角表达式"), "Unsupported radius expressions offer PNG instead of silently losing corners"); }
    assert((await render(fixture, { scale: 1 })).format === "png", "PNG retains browser support for calculated radii");
    fixture.style.borderRadius = "20px";
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.style.cssText = "position:absolute;left:180px;top:70px;width:24px;height:24px;color:blue;";
    icon.innerHTML = '<use href="#ui-export-test-symbol"/>';
    fixture.append(icon);
    const localIcon = await render(fixture, {surface:"transparent",scale:1});
    assert((await pixels(localIcon)).at(190, 80).join() === "0,0,255,255", "Local SVG symbols outside the selected component are embedded");
    const spriteURL = URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><g id="test-shape"><path d="M4 4h16v16H4Z" fill="currentColor"/></g><symbol id="test-icon" viewBox="0 0 24 24"><use href="#test-shape"/></symbol></svg>'], {type:"image/svg+xml"}));
    let embeddedSVG;
    try {
      icon.querySelector("use").setAttribute("href", `${spriteURL}#test-icon`);
      const externalIcon = await render(fixture, {surface:"transparent",scale:1});
      assert((await pixels(externalIcon)).at(190, 80).join() === "0,0,255,255", "Nested external SVG symbols preserve currentColor and transparency");
      embeddedSVG = await render(fixture, {format:"svg",surface:"transparent"});
    } finally { URL.revokeObjectURL(spriteURL); }
    assert((await pixels(embeddedSVG)).at(190, 80).join() === "0,0,255,255", "Saved SVG embeds external symbols after their original URL is revoked");
    sprite.innerHTML += '<symbol id="ui-export-cycle"><use href="#ui-export-cycle"/></symbol>';
    icon.querySelector("use").setAttribute("href", "#ui-export-cycle");
    try { await render(fixture); throw new Error("Expected SVG cycle rejection"); }
    catch (error) { assert(error.message.includes("引用无效或层级过深"), "Cyclic SVG references fail explicitly"); }
    icon.querySelector("use").setAttribute("href", "#ui-export-test-symbol");
    const active = document.createElement("div");
    active.style.display = "none";
    active.innerHTML = '<a href="javascript:void(0)" onclick="void(0)">link</a><form action="https://example.invalid" onsubmit="void(0)"><button formaction="https://example.invalid" autofocus>submit</button></form><svg xmlns="http://www.w3.org/2000/svg"><set attributeName="opacity" to="1"/></svg><script type="application/json">{}</script><template>hidden</template><source srcset="https://example.invalid/image.png">';
    fixture.append(active);
    const beforeSVG = fixture.outerHTML;
    const svgResult = await render(fixture, {format:"svg",scale:2,surface:"transparent"});
    assert(svgResult.format === "svg" && svgResult.blob.type.startsWith("image/svg+xml"), "SVG download has the correct format and MIME type");
    assert(svgResult.width === 240 && svgResult.height === 160, "SVG dimensions do not depend on PNG pixel scale");
    const svgText = await svgResult.blob.text();
    const svgDocument = new DOMParser().parseFromString(svgText,"image/svg+xml");
    assert(!svgDocument.querySelector("parsererror") && svgDocument.documentElement.getAttribute("viewBox") === "0 0 240 160", "SVG is valid XML with a proportional viewBox");
    assert(!svgDocument.querySelector("foreignObject,image") && !!svgDocument.querySelector("text") && !!svgDocument.querySelector("path"), "SVG contains native text and paths without HTML or a raster snapshot");
    assert(svgText.startsWith('<?xml version="1.0" encoding="UTF-8"?>') && /^[\x00-\x7f]*$/.test(svgText), "SVG uses an explicit XML encoding and ASCII character references");
    assert(svgDocument.documentElement.textContent.includes("文字"), "Chinese characters survive native SVG serialization");
    assert(!svgDocument.querySelector("script,template,source,set,animate,animateMotion,animateTransform"), "Standalone SVG excludes scripts, templates, alternate image sources and animations");
    assert(![...svgDocument.querySelectorAll("*")].some(node=>[...node.attributes].some(attribute=>/^on/i.test(attribute.name)||["action","formaction","autofocus"].includes(attribute.name))), "Standalone SVG excludes event handlers, submissions and autofocus");
    assert(!svgDocument.querySelector("a,form"), "Standalone SVG contains no interactive HTML links or forms");
    const outlinedResult = await render(fixture, {format:"svg",surface:"transparent",text:"outline"});
    const outlinedDocument = new DOMParser().parseFromString(await outlinedResult.blob.text(),"image/svg+xml");
    assert(!outlinedDocument.querySelector("parsererror,text,foreignObject") && outlinedDocument.querySelectorAll("use").length >= 8 && !!outlinedDocument.querySelector("defs path[id^=ui-glyph]"), "Outlined SVG replaces text with shared glyph paths");
    const liveData = (await pixels(svgResult)).data;
    const outlinedData = (await pixels(outlinedResult)).data;
    let outlineFar = 0, outlineInk = 0;
    for (let i = 3; i < liveData.length; i += 4) {
      if (Math.abs(liveData[i] - outlinedData[i]) > 96) outlineFar++;
      if (outlinedData[i] > 128) outlineInk++;
    }
    assert(outlineInk > 1000 && outlineFar / (liveData.length / 4) < 0.004,
      `Outlined text matches live text (${outlineFar} differing pixels, ${outlineInk} ink pixels)`);
    try { await render(fixture,{format:"svg",text:"invalid"}); throw new Error("Expected text option rejection"); }
    catch (error) { assert(error.message.includes("文字选项"), "Unknown text options fail explicitly"); }
    const svgPixels = await pixels(svgResult);
    assert(svgPixels.at(10,60)[3] === 0 && svgPixels.at(40,40).join() === "255,255,255,255", "SVG preserves transparent areas and opaque component surfaces");
    assert(!svgResult.png && svgResult.svg.startsWith("<svg") && svgText.endsWith(svgResult.svg),
      "SVG files expose the same fragment for copying without allocating a PNG");
    for (const scale of [1, 2, 3]) {
      const surface = scale === 2 ? "page" : "transparent";
      const text = scale === 3 ? "outline" : "live";
      const pair = await render(fixture, { format: "svg", includePNG: true, scale, surface, text });
      const bitmap = await createImageBitmap(pair.png);
      assert(pair.png.type === "image/png" && bitmap.width === scale * 240 && bitmap.height === scale * 160 &&
        pair.width === 240 && pair.height === 160 && pair.svg.includes("<text") === (text === "live"),
        `Companion PNG uses ${scale}x without changing SVG size or text mode`);
      bitmap.close();
      const raster = await pixels({ blob: pair.png });
      assert(raster.at(10 * scale, 60 * scale).join() === (surface === "page" ? "244,244,244,255" : "0,0,0,0") &&
        raster.at(40 * scale, 40 * scale).join() === "255,255,255,255",
        `Companion PNG keeps ${surface} background and opaque surfaces at ${scale}x`);
    }
    assert(fixture.outerHTML === beforeSVG, "SVG serialization does not alter the original component");
    svgDocument.documentElement.setAttribute("width","480");
    svgDocument.documentElement.setAttribute("height","320");
    const scaledSVG = {blob:new Blob([new XMLSerializer().serializeToString(svgDocument)],{type:"image/svg+xml"}),width:480,height:320};
    const scaledPixels = await pixels(scaledSVG);
    assert(scaledPixels.at(80,80).join() === "255,255,255,255" && scaledPixels.at(20,120)[3] === 0, "Changing SVG display size scales the fixed layout without reflow");
    assert((await pixels(await render(fixture,{format:"svg"}))).at(10,60).join() === "244,244,244,255", "SVG also supports the ordinary page background");
    try { await render(fixture,{format:"invalid"}); throw new Error("Expected format rejection"); }
    catch (error) { assert(error.message.includes("导出格式"), "Unknown export formats fail explicitly"); }
    fixture.style.height = "17000px";
    try {
      assert((await render(fixture,{format:"svg"})).height === 17000, "SVG is not restricted by the PNG canvas dimension limit");
      const tooLarge = await render(fixture, {format:"svg", includePNG:true}).then(() => null, error => error);
      assert(tooLarge?.message.includes("图片过大"), "Companion PNG has the same canvas limits as standalone PNG");
      try { await render(fixture,{format:"png"}); throw new Error("Expected PNG size rejection"); }
      catch (error) { assert(error.message.includes("图片过大"), "PNG retains its canvas size protection"); }
    } finally { fixture.style.height = "160px"; }
    const card = document.createElement("div");
    card.dataset.dilMessageId = "vector-fixture";
    card.innerHTML = '<section data-d-component="card" style="width:220px;background:white"><h3>趋势</h3><span>本周</span><svg width="220" height="60"><defs><linearGradient id="trend"><stop stop-color="red"/></linearGradient></defs><path fill="url(#trend)" d="M0 20h60v5H0Z"/><foreignObject x="12" y="28" width="50" height="22"><div>D3</div></foreignObject></svg></section>';
    host.append(card);
    const parse = async (element, text) => new DOMParser().parseFromString(
      await (await render(element, { format:"svg", text })).blob.text(), "image/svg+xml");
    const editable = await parse(card.firstChild, "live");
    assert(["趋势","本周","D3"].every(label => [...editable.querySelectorAll("text")].some(t => t.textContent === label)), "Card title, badge and HTML axis label are editable");
    assert(editable.querySelector("linearGradient") && !editable.querySelector("image,foreignObject,parsererror"), "Chart preserves native paint and paths");
    const outlinedCard = await parse(card.firstChild, "outline");
    assert(!outlinedCard.querySelector("text,tspan,image,foreignObject,parsererror"), "Outline mode covers card and chart labels");
    const labels = document.createElement("section");
    labels.style.cssText = "width:240px;font:16px/24px sans-serif;-webkit-font-smoothing:antialiased;";
    labels.innerHTML = '<div>Alpha 中文 beta</div><div style="letter-spacing:2px">ABC</div>' +
      '<div style="white-space:pre">AB\nCD</div><div dir="rtl">שלום</div>' +
      '<div style="text-transform:uppercase">case</div><div style="word-spacing:3px">X Y</div>' +
      '<div style="width:40px;word-break:break-all">abcdefghij</div>';
    card.append(labels);
    const labelSvg = await parse(labels, "live");
    const texts = [...labelSvg.querySelectorAll("text")];
    const positions = value => texts.find(node => node.textContent === value)?.getAttribute("x").split(" ").length;
    assert(positions("Alpha 中文 beta") === 13 && texts[0].getAttribute("font-family").startsWith("sans-serif,") &&
      (!CSS.supports("-webkit-font-smoothing", "antialiased") || texts[0].style.webkitFontSmoothing === "antialiased"),
      "One editable mixed-script label keeps source positions, font priority and smoothing");
    assert(positions("ABC") === 3 && positions("X Y") === 3 && positions("CASE") === 4 &&
      positions("שלום") === 1 && texts.find(node => node.textContent === "שלום").getAttribute("direction") === "rtl",
      "Spaced and transformed labels retain offsets while RTL stays a single shaped run");
    assert(positions("AB") === 2 && positions("CD") === 2 && !positions("abcdefghij") &&
      texts.slice(7).map(node => node.textContent).join("") === "abcdefghij", "Explicit and automatic line breaks preserve their text");
    const traced = await parse(labels.firstChild, "outline");
    assert(!traced.querySelector("text") && traced.querySelectorAll("use").length === 11,
      "Outline mode measures every non-space grapheme even on simple lines");
    labels.innerHTML = "<div>Alpha beta</div><div>中文标签</div><div>记录 123</div>";
    const simple = [...(await parse(labels, "live")).querySelectorAll("text")];
    assert(simple.map(node => node.getAttribute("x").split(" ").length).join() === "1,1,6",
      "Single-script labels stay compact and fallback fonts cannot move numeric values");
    labels.style.whiteSpace = "nowrap";
    labels.textContent = "X".repeat(120001);
    try { await parse(labels, "live"); throw new Error("Expected character limit"); }
    catch (error) { assert(error.fallback === "png" && error.message.includes("文字过多"), "Single-line capture respects the SVG character cap"); }
    labels.remove();
    const wrapper = document.createElement("div");
    wrapper.dataset.dComponent = "box";
    wrapper.style.width = "100px";
    const image = new Image(100, 50);
    image.style.display = "block";
    image.dataset.dComponent = "svg";
    image.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 80 40"><text x="15" y="40">A</text></svg>');
    wrapper.append(image);
    card.append(wrapper);
    await image.decode();
    const components = globalThis.__chatgptUIExportComponents;
    try {
      const { isSourceIcon, ...legacy } = components;
      globalThis.__chatgptUIExportComponents = Object.freeze(legacy);
      assert((await render(wrapper)).format === "png" && (await parse(wrapper, "live")).querySelector("svg svg text")?.textContent === "A",
        "A startup API without the icon classifier still exports embedded diagrams as PNG and SVG");
    } finally {
      globalThis.__chatgptUIExportComponents = components;
    }
    assert(components.inner(wrapper).includes(image) && components.outer(image) === wrapper, "Source SVG is selectable independently of a same-size wrapper");
    const standalone = await parse(image, "live");
    assert(standalone.documentElement.getAttribute("viewBox") === "10 20 80 40" && !standalone.querySelector("rect,image") && standalone.querySelector("text"), "Standalone source preserves viewBox, transparency and live type");
    assert(!(await parse(image, "outline")).querySelector("text,image"), "Standalone SVG text also outlines");
    image.style.cssText += "width:99.25px;height:49.625px;";
    const nested = (await parse(wrapper, "live")).querySelector("svg svg");
    assert(nested.getAttribute("width") === "99.25" && nested.getAttribute("height") === "49.625",
      "Embedded vectors retain their fractional viewport");
    const bitmap = document.createElement("canvas");
    image.src = bitmap.toDataURL();
    await image.decode();
    try { await parse(wrapper, "live"); throw new Error("Expected bitmap rejection"); }
    catch (error) { assert(error.fallback === "png" && error.message.includes("位图"), "Photos explicitly reject pure SVG and offer PNG"); }
    assert((await render(wrapper)).format === "png", "PNG remains available for bitmap cards");

    const citation = document.createElement("div");
    citation.style.cssText = "display:flex;width:80px;height:16px;";
    citation.innerHTML = '<span data-d-component="favicon"><img alt="" width="12" height="12" style="display:block"></span>' +
      '<span style="width:24px;height:12px;background:blue"></span>';
    card.append(citation);
    const iconImage = citation.querySelector("img");
    const bitmapContext = bitmap.getContext("2d");
    bitmapContext.fillStyle = "red";
    bitmapContext.fillRect(0, 0, bitmap.width, bitmap.height);
    iconImage.src = bitmap.toDataURL();
    await iconImage.decode();
    const citationRender = format => render(citation, { format, surface: "transparent", scale: 1 });
    const withIcon = await citationRender("png");
    assert(withIcon.skippedIcons === 0 && (await pixels(withIcon)).at(5,5).join() === "255,0,0,255",
      "PNG keeps a readable bitmap favicon");
    const vectorOnly = await citationRender("svg");
    assert(vectorOnly.skippedIcons === 1 && !(await vectorOnly.blob.text()).includes("data:image"),
      "Pure SVG explicitly reports an omitted bitmap favicon");
    const svgIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="6" fill="red"/></svg>';
    iconImage.src = "data:image/svg+xml," + encodeURIComponent(svgIcon);
    await iconImage.decode();
    const withVector = await citationRender("svg");
    assert(!withVector.skippedIcons && (await withVector.blob.text()).includes("<circle"), "Readable vector favicons remain vector");
    // A loaded image that cannot be fetched again, without any real network access.
    const revoked = URL.createObjectURL(new Blob([svgIcon], { type: "image/svg+xml" }));
    iconImage.src = revoked;
    await iconImage.decode();
    URL.revokeObjectURL(revoked);
    for (const format of ["png", "svg"]) {
      const result = await citationRender(format);
      const data = await pixels(result);
      assert(result.skippedIcons === 1 && data.at(5,5)[3] === 0 && data.at(13,5).join() === "0,0,255,255" && iconImage.src === revoked,
        format + " leaves the missing source icon's slot intact without changing the page");
    }
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => { throw new DOMException("Cancelled", "AbortError"); };
      try { await citationRender("svg"); throw new Error("Expected cancellation"); }
      catch (error) { assert(error.name === "AbortError", "An aborted icon fetch never becomes a successful export"); }
    } finally {
      globalThis.fetch = originalFetch;
    }
    iconImage.alt = "Important";
    assert(!components.isSourceIcon(iconImage), "An accessible name makes a small image required");
    iconImage.alt = "";
    iconImage.width = 40;
    assert(!components.isSourceIcon(iconImage), "A large image in the same container is required");
    iconImage.width = 12;
    iconImage.parentElement.removeAttribute("data-d-component");
    const recovered = await pixels(await citationRender("png"));
    assert(recovered.at(6,6).join() === "255,0,0,255", "A decoded, readable main image survives a revoked URL");
    try { await citationRender("svg"); throw new Error("Expected a bitmap fallback"); }
    catch (error) { assert(error.code === "svg-bitmap" && error.fallback === "png", "Recovered pixels stay out of a pure SVG"); }
    iconImage.src = "data:image/png,invalid";
    await iconImage.decode().catch(() => {});
    for (const format of ["png", "svg"]) {
      try { await citationRender(format); throw new Error("Missing image should fail"); }
      catch (error) { assert(error.message.includes("图片"), format + " never hides an unavailable content image"); }
    }
  }
  await exercise();
  host.remove();
  return checks;
})();
