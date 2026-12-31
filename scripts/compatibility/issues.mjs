import { pages } from "./pages.mjs";
import { labels, summarize, table } from "./results.mjs";

// Browser jobs have read-only permissions. Only accept the fixed summary
// schema, never conversation content, exceptions, HTML or arbitrary Markdown.
function parse(raw) {
  const { rows, version } = JSON.parse(raw);
  if (!/^\d+(\.\d+){1,3}$/.test(version) || rows.length !== pages.length) throw new Error("Invalid report");
  for (const [i, row] of rows.entries()) {
    if (row.name !== pages[i].name || !Object.hasOwn(labels, row.state) ||
        (row.first !== undefined && !Object.hasOwn(labels, row.first)) ||
        (row.status !== undefined && (!Number.isInteger(row.status) || row.status < 0 || row.status > 599))) {
      throw new Error("Invalid sample");
    }
  }
  return { version, rows };
}

export function reports({ offline, retry, live, development, release }) {
  const result = [];
  const fixed = offline === "success" || retry === "success";
  result.push({
    key: "offline", status: fixed ? "ok" : "failure",
    title: "固定样例或测试环境异常",
    body: "固定样例在两次独立运行中均未通过。请先检查安装、扩展加载、选择、渲染与下载。"
  });
  const unknown = [];
  let unstable = false;
  for (const [key, name, raw] of [["development", "开发版", development], ["release", "商店版基线", release]]) {
    if (!raw) { unknown.push(name); continue; }
    const { rows, version } = parse(raw);
    const status = summarize(rows);
    if (status === "unstable") unstable = true;
    const selection = rows.some(row => row.first === row.state && ["recognition", "selection"].includes(row.state));
    const title = name + " " + version + (selection ? " 无法选中预期组件" : " 导出异常");
    const detail = name + " " + version + "\n\n" + table(rows);
    if (status === "failure" && fixed) {
      result.push({ key, status, title, body: "固定样例通过。以下结果来自真实分享页，失败项已在新浏览器中复测。\n\n" + detail });
    } else if (status === "ok") result.push({ key, status, title });
    // No positive evidence of recovery if we couldn't inspect the page.
    if (rows.some(row => row.first === row.state && row.state !== "ok" &&
        !["recognition", "selection", "png", "svg"].includes(row.state))) unknown.push(detail);
  }
  if (live !== "success") unknown.push("线上检查没有正常完成，请查看运行记录。");
  if (unknown.length || !unstable) {
    result.push({
      key: "monitor", status: unknown.length ? "unavailable" : "ok",
      title: "部分分享页无法验证", body: "请检查链接、页面加载与浏览器环境。当前无法据此判断插件是否失效。\n\n" + unknown.join("\n\n")
    });
  }
  return result;
}

export async function syncIssues(api, reports, url) {
  const issues = [];
  for (let page = 1; ; page++) {
    const batch = await api("GET", "?state=open&per_page=100&page=" + page);
    issues.push(...batch.filter(issue => !issue.pull_request && issue.user?.login === "github-actions[bot]"));
    if (batch.length < 100) break;
  }
  for (const { key, status, title, body } of reports) {
    const marker = "<!-- pocketta:compatibility:" + key + " -->";
    const issue = issues.find(item => item.body?.startsWith(marker));
    const link = "[检查记录](" + url + ")";
    if (status === "ok") {
      if (issue) await api("PATCH", "/" + issue.number, {
        state: "closed", state_reason: "completed", body: issue.body + "\n\n已通过复测。" + link
      });
      continue;
    }
    const data = { title: "[Pocketta] " + title, body: [marker, body, link].join("\n\n") };
    if (!issue) await api("POST", "", data);
    else if (issue.title !== data.title || !issue.body.startsWith(marker + "\n\n" + body + "\n\n")) {
      await api("PATCH", "/" + issue.number, data);
    }
  }
}
