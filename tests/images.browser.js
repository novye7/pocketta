// Use actual decoded images and synthetic responses. No external hosts.
(async () => {
  const images = globalThis.__pockettaImages;
  const { render } = globalThis.__chatgptUIExportRenderer;
  const checks = [];
  const check = (ok, label) => {
    if (!ok) throw new Error(label);
    checks.push(label);
  };
  const rejected = async (work, code) => {
    try { await work(); } catch (error) {
      check(error.code === code || error.name === code, code + " is reported without guessing at site access: " + error.message);
      return;
    }
    throw new Error("Expected " + code);
  };
  const card = document.createElement("div");
  card.style.cssText = "background:white;width:100px;height:80px";
  document.body.append(card);
  const originalFetch = globalThis.fetch;
  const svg = color => '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect fill="' + color + '" width="24" height="24"/></svg>';
  const imageURL = color => "data:image/svg+xml," + encodeURIComponent(svg(color));
  const url = URL.createObjectURL(new Blob([svg("red")], { type: "image/svg+xml" }));
  try {
    const picture = document.createElement("picture");
    const source = document.createElement("source");
    source.srcset = imageURL("blue");
    const photo = new Image(24, 24);
    photo.src = imageURL("red");
    picture.append(source, photo);
    card.append(picture);
    await photo.decode();
    const chosen = photo.currentSrc;
    const snapshot = await globalThis.__chatgptUIExportCapture.build(card, { scene: false });
    check(chosen === imageURL("blue") && snapshot.clone.querySelector("img").src === chosen &&
      !snapshot.clone.querySelector("source").hasAttribute("srcset") && source.srcset === chosen,
      "The snapshot freezes the selected picture candidate and leaves the page intact");
    const pending = new Image();
    Object.defineProperty(pending, "complete", { value: false });
    Object.defineProperty(pending, "naturalWidth", { value: 20 });
    const controller = new AbortController();
    const task = images.ready(pending, controller.signal);
    controller.abort();
    await rejected(() => task, "AbortError");
    let settled = false;
    const waiting = images.ready(pending).then(() => { settled = true; });
    await Promise.resolve();
    check(!settled, "A pending image is not treated as loaded");
    pending.dispatchEvent(new Event("load"));
    await waiting;
    check(settled, "A pending image can finish without a second export");
    const delayed = images.ready(pending);
    pending.dispatchEvent(new Event("error"));
    await rejected(() => delayed, "image-broken");

    const response = (data, headers = {}, status = 200) => new Response(data, {
      status, headers: { "Content-Type": "image/png", ...headers }
    });
    for (const [fake, code] of [
      [() => response("x", {}, 403), "image-denied"],
      [() => response("x", {}, 410), "image-missing"],
      [() => response("x", {}, 503), "image-broken"],
      [() => response("x", { "Content-Type": "text/html" }), "image-format"],
      [() => response(""), "image-format"],
      [() => response("x", { "Content-Length": "10000001" }), "image-size"],
      [() => response(new Uint8Array(10000001)), "image-size"],
      [() => { throw new TypeError("unavailable"); }, "image-network"]
    ]) {
      globalThis.fetch = async () => fake();
      await rejected(() => images.read(url), code);
    }
    card.replaceChildren();
    card.style.backgroundImage = "url(" + url + ")";
    globalThis.fetch = async () => response("not an image");
    await rejected(() => render(card), "image-format");
    let reads = 0;
    globalThis.fetch = async (...args) => { reads++; return originalFetch(...args); };
    const duplicate = new Image(24, 24);
    duplicate.src = url;
    card.append(duplicate);
    await duplicate.decode();
    await render(card);
    check(reads === 1, "Image and CSS uses of the same URL share a single read");
    card.style.backgroundImage = "none";
    card.style.cursor = "url(" + url + "), auto";
    duplicate.hidden = true;
    await render(card);
    check(reads === 1, "Hidden images and pointer cursors never cause an export request");
    return checks;
  } finally {
    globalThis.fetch = originalFetch;
    URL.revokeObjectURL(url);
    card.remove();
  }
})()
