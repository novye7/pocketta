import { appendFileSync } from "node:fs";
import { reports, syncIssues } from "./issues.mjs";

const env = process.env;
const findings = reports({
  offline: env.OFFLINE, retry: env.RETRY, live: env.LIVE,
  development: env.DEVELOPMENT, release: env.RELEASE
});
const url = env.GITHUB_SERVER_URL + "/" + env.GITHUB_REPOSITORY + "/actions/runs/" + env.GITHUB_RUN_ID;
const open = findings.filter(item => item.status !== "ok");
for (const item of open) console.log("::warning::" + item.title);
const result = open.map(item => "- " + item.title).join("\n") || "没有复现可确认的异常。";
appendFileSync(env.GITHUB_STEP_SUMMARY, result + "\n");
if (env.GH_TOKEN) {
  const api = async (method, path, data) => {
    const response = await fetch(env.GITHUB_API_URL + "/repos/" + env.GITHUB_REPOSITORY + "/issues" + path, {
      method, headers: { authorization: "Bearer " + env.GH_TOKEN, "content-type": "application/json" },
      body: JSON.stringify(data), signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error("Issue reporter HTTP " + response.status);
    return response.json();
  };
  await syncIssues(api, findings, url);
} else console.log("Dry run. No issues changed.");
if (open.some(item => item.key === "development" || item.key === "offline")) process.exitCode = 1;
