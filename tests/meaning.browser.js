// A missing step number can change a fraction of one percent of the pixels.
// Check what the file actually says in both SVG modes as well as what it paints.
(async () => {
  const { render } = globalThis.__chatgptUIExportRenderer;
  const checks = [];
  const check = (value, name) => {
    if (!value) throw new Error(name);
    checks.push(name);
  };
  const card = document.createElement("section");
  card.style.cssText = "position:relative;background:white;width:300px;font:16px/32px sans-serif;color:black";
  document.body.append(card);
  const parse = async text => {
    const { blob } = await render(card, { format: "svg", text });
    const xml = new DOMParser().parseFromString(await blob.text(), "image/svg+xml");
    const labels = [...xml.querySelectorAll("text,[aria-label]")].map(n => n.getAttribute("aria-label") ?? n.textContent);
    if (xml.querySelector("parsererror,foreignObject,image") || (text === "outline" && xml.querySelector("text"))) throw new Error("Invalid SVG");
    const sample = async (x, y) => {
      const image = new Image();
      image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(await blob.text());
      await image.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(image, -x, -y);
      return [...ctx.getImageData(0, 0, 1, 1).data].join();
    };
    return { xml, labels, sample };
  };
  async function exercise() {
    for (const mode of ["live", "outline"]) {
      card.innerHTML = '<div style="position:absolute;z-index:3;top:10px;left:20px;width:240px;background:white">84</div>' +
        '<div style="position:relative;height:60px;background:blue"></div>';
      const stacked = await parse(mode);
      check(stacked.labels.join("") === "84" && await stacked.sample(200, 20) === "255,255,255,255" &&
        await stacked.sample(280, 20) === "0,0,255,255", mode + " foreground is visible above a later positioned background");
      const wrap = document.createElement("div");
      card.firstChild.before(wrap);
      wrap.append(wrap.nextSibling);
      check(await (await parse(mode)).sample(200, 20) === "255,255,255,255", mode + " plain wrappers do not trap overlays");
      wrap.style.isolation = "isolate";
      check(await (await parse(mode)).sample(200, 20) === "0,0,255,255", mode + " explicit stacking isolation is preserved");

      card.innerHTML = '<div style="margin-left:30px;width:100px;height:80px;background:red;clip-path:polygon(0% 100%,50px 0,100% 100%)"></div>';
      const triangle = await parse(mode);
      check(triangle.xml.querySelector("clipPath polygon") && await triangle.sample(38, 8) === "255,255,255,255" &&
        await triangle.sample(80, 40) === "255,0,0,255", mode + " triangle is clipped in its own coordinates");

      card.innerHTML = '<ol start="3"><li>First</li><li>Next</li><li>End</li></ol>';
      check((await parse(mode)).labels.join("") === "3.First4.Next5.End", mode + " ordered steps retain their start and order");
      card.innerHTML = '<ol style="margin:0"><li style="padding-top:3px">First<i></i></li>' +
        '<li style="line-height:25px">Next<i></i></li></ol>';
      // The empty inline blocks mark the actual first-line baselines. A one-pixel
      // drift in a small list number can pass a whole-image difference check.
      const references = [...card.querySelectorAll("i")];
      for (const marker of references) marker.style.display = "inline-block";
      const top = card.getBoundingClientRect().top;
      const baselines = references.map(marker => marker.getBoundingClientRect().top - top);
      const ordered = await parse(mode);
      const lines = [...ordered.xml.querySelectorAll(mode === "live" ? "text" : "g[aria-label] > use:first-child")];
      check(lines.length === 4 && lines.every((line, i) =>
        Math.abs(Number(line.getAttribute("y")) - baselines[Math.floor(i / 2)]) <= 0.5),
        mode + " marker and label align with each line across different line heights");
      card.innerHTML = '<ol reversed><li>A</li><li hidden>Hidden</li><li value="8">B</li><li>C</li></ol>';
      check((await parse(mode)).labels.join("") === "3.A8.B7.C", mode + " reversed list respects hidden rows and value resets");
      card.innerHTML = '<div style="width:130px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Title 2026, long subject, SECRET</div>';
      const abbreviated = await parse(mode);
      check(abbreviated.labels.join("").endsWith("…") && !abbreviated.labels.join("").includes("SECRET"),
        mode + " abbreviation never embeds the hidden suffix");
      card.innerHTML = '<div dir="rtl" lang="ar" style="font:20px/44px sans-serif">متابعة الطلب 2026</div>';
      const rtl = await parse(mode);
      const line = rtl.xml.querySelector("text");
      check(rtl.labels.join("") === "متابعة الطلب 2026" && (mode === "live"
        ? line.getAttribute("direction") === "rtl" && line.getAttribute("x") === "300"
        : rtl.xml.querySelectorAll("use").length === 1), mode + " Arabic and digits stay in one shaped run");
    }
    const failed = async options => {
      try { await render(card, options); } catch (error) { return error; }
      throw new Error("Unexpectedly accepted an unsupported effect");
    };
    card.innerHTML = '<div style="height:64px;background:blue;clip-path:circle(25%)"></div>';
    check((await failed({format:"svg"})).fallback === "png", "Unimplemented clip offers a validated PNG");
    card.style.height = "9000px";
    const large = await failed({format:"svg", scale:2});
    check(!large.fallback && large.message.includes("图片过大"), "No PNG suggestion when that scale exceeds the bitmap limit");
    card.style.height = "48px";
    card.style.overflow = "auto";
    card.innerHTML = '<div style="height:50px"></div><div style="height:48px;translate:1px;clip-path:circle(20%)">Test</div>';
    card.scrollTop = 50;
    for (const format of ["svg", "png"]) {
      const failure = await failed({format});
      check(failure.code === "viewport" && !failure.fallback, format + " refuses a combined unsafe scroll and shape");
    }
  }
  await exercise();
  card.remove();
  return checks;
})()
