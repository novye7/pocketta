// Approved public samples. Never log page content, titles or browser errors.
export const pages = [
  ["locks", "6b3613e9-766c-83ea-b60c-c8ddc3fc8384", "行级锁"],
  ["transactions", "6b3601ce-2564-83ea-b9f0-914247ea7559", "事务"],
  ["sql", "6b3601d8-0940-83ea-b754-289ecef21c45", "SQL"],
  ["java", "6b3601de-f99c-83ea-b133-0d7f140de726", "Java"],
  ["attention", "6b0e8575-5464-83ea-b11a-d5954502db90", "Attention"]
].map(([name, id, anchor]) => ({ name, url: "https://chatgpt.com/share/" + id, anchor }));

// Readiness must not depend on the selectors that the extension is testing.
export function inspectPage({ url, anchor }) {
  const status = performance.getEntriesByType("navigation")[0]?.responseStatus || 0;
  const text = document.body?.innerText || "";
  const visible = text.length > 400 && text.includes(anchor);
  const state = status === 404 || status === 410 ? "missing" :
    status >= 400 || location.origin + location.pathname !== url ||
    document.querySelector("#challenge-running, #challenge-stage") ? "unavailable" :
    visible ? "ready" : "waiting";
  return { status, state };
}

// Independent landmarks. Do not import the adapter here: a broken selector
// must not turn into a passing "nothing to test".
export function locate(name, scroll = false) {
  let node;
  if (name === "locks" || name === "attention") {
    const labels = name === "locks" ? ["行级锁", "表级排他锁"] : ["传统 RNN"];
    const tree = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let text = tree.nextNode(); text; text = tree.nextNode()) {
      if (!text.data.includes(labels[0]) || !text.parentElement.getClientRects().length) continue;
      if (name === "locks" && text.data.trim() !== labels[0]) continue;
      for (let el = text.parentElement; el && el !== document.body; el = el.parentElement) {
        const rect = el.getBoundingClientRect();
        if (rect.height >= 90 && rect.height < 1100 && rect.width > 240 &&
            labels.every(label => el.innerText?.includes(label)) && el.querySelector("img,svg")) {
          node = el;
          break;
        }
      }
      if (node) break;
    }
  } else {
    node = [...document.querySelectorAll("table")].find(table => {
      const rect = table.getBoundingClientRect();
      return table.rows.length >= 2 && rect.width > 180 && rect.height >= 48 && rect.height < 850 &&
        !table.querySelector("img, video, canvas, iframe");
    });
  }
  if (!node) return null;
  if (scroll) node.scrollIntoView({ block: "center", behavior: "instant" });
  const { left, top, width, height } = node.getBoundingClientRect();
  const x = Math.round(left + Math.min(width / 2, 80));
  const y = Math.round(Math.max(100, top + 28));
  return { x, y, width, height, hovered: node.matches(":hover"),
    blocked: y > innerHeight || !node.contains(document.elementFromPoint(x, y)) };
}
