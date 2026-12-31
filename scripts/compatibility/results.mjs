export const labels = {
  ok: "通过", missing: "链接失效", unavailable: "暂时无法访问", target: "样例内容或结构有变",
  obscured: "目标被遮挡或页面仍在滚动", browser: "浏览器或扩展启动异常",
  recognition: "未出现导出入口", selection: "未选中预期范围", png: "PNG 导出异常", svg: "SVG 导出异常"
};

export function combine(initial, retry = []) {
  return initial.map(({ name, status, state }) => {
    const next = retry.find(row => row.name === name);
    if (state === "ok") return { name, status, state };
    if (!next) throw new Error("Missing independent retry for " + name);
    return { name, status: next.status, state: next.state, first: state };
  });
}

export function summarize(rows) {
  if (!rows.length) throw new Error("No samples");
  const confirmed = rows.filter(row => row.state !== "ok" && row.first === row.state);
  const failures = confirmed.filter(row => ["recognition", "selection", "png", "svg"].includes(row.state));
  if (failures.length) return "failure";
  if (confirmed.length) return "unavailable";
  if (rows.some(row => row.state !== "ok")) return "unstable";
  return "ok";
}

export function table(rows) {
  return [
    "| 样例 | HTTP | 初次检查 | 独立复测 |",
    "| --- | --- | --- | --- |",
    ...rows.map(row => `| ${row.name} | ${row.status || "—"} | ${labels[row.first || row.state]} | ${row.first ? labels[row.state] : "—"} |`)
  ].join("\n");
}
