(() => {
  "use strict";
  const VERSION = globalThis.chrome?.runtime?.getManifest?.().version ?? "standalone";
  if (globalThis.__chatgptUIExportRenderer?.version === VERSION) return;

  /**
   * Exports a ChatGPT intelligent UI component.
   *
   * options:
   *   format   "png" | "svg"
   *   scale    1 | 2 | 3                 (PNG pixels per CSS pixel)
   *   includePNG  also rasterize the finished SVG for clipboard consumers
   *   surface  "page" | "transparent"    fill behind the component
   *   text     "live" | "outline"        SVG only: keep text, or convert it to paths
   *   signal   AbortSignal
   *
   * The result includes a count of omitted decorative source icons.
   * An error carries `fallback: "png"` when the component is beyond the SVG
   * renderer but a PNG would still work, or `fallback: "live"` for outline-only limits.
   */
  async function render(source, { format = "png", scale = 2, surface = "page", text = "live", includePNG = false, signal, images } = {}) {
    if (signal?.aborted) throw new DOMException("导出已取消", "AbortError");
    if (!(source instanceof HTMLElement || source instanceof SVGSVGElement) || !source.isConnected) throw new Error("选中的组件已不存在，请重新选择。");
    if (!["png", "svg"].includes(format)) throw new Error("不支持的导出格式。");
    if ((format === "png" || includePNG) && ![1, 2, 3].includes(scale)) throw new Error("请选择 1×、2× 或 3× 清晰度。");
    if (!["page", "transparent"].includes(surface)) throw new Error("不支持的背景选项。");
    if (!["live", "outline"].includes(text)) throw new Error("不支持的文字选项。");
    try {
      // Only the SVG renderer needs the measured scene.
      const capture = await globalThis.__chatgptUIExportCapture.build(source, {
        signal, scene: format === "svg", compactText: text === "live", images
      });
      if (format === "svg") {
        const result = globalThis.__chatgptUIExportSVG.render({
          scene: capture.scene, ambient: capture.ambient, surface, outline: text === "outline", signal
        });
        if (includePNG) {
          // No second capture, asset request or permission check. Resolve both
          // representations together so cancellation cannot publish half an item.
          const png = await globalThis.__chatgptUIExportRaster.render({ ...result, scale, signal });
          result.png = png.blob;
        }
        // Files keep their encoding declaration. Paste targets that parse
        // markup often only recognize a fragment starting with <svg>.
        const declaration = '<?xml version="1.0" encoding="UTF-8"?>\n';
        return {
          ...result, blob: new Blob([declaration, result.svg], { type: "image/svg+xml;charset=utf-8" }),
          format, title: capture.title, skippedIcons: capture.skippedIcons
        };
      }
      const result = await globalThis.__chatgptUIExportRaster.render({
        clone: capture.clone, rules: capture.rules,
        ambient: capture.ambient, surface, scale, width: capture.width, height: capture.height, signal
      });
      return { ...result, title: capture.title, skippedIcons: capture.skippedIcons };
    } catch (error) {
      if (format === "svg" && error?.fallback === "png") {
        // An SVG limitation does not establish PNG support. Exercise the
        // browser path at the requested scale before offering a retry.
        // Never return a different format or write this probe to the clipboard.
        await render(source, { format: "png", scale, surface, signal, images });
      }
      throw error;
    }
  }

  globalThis.__chatgptUIExportRenderer = Object.freeze({ version: VERSION, render });
})();
