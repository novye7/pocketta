import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";

// Only offline fixtures use this directory. Never bundle the workspace,
// browser profile, downloaded conversations or the live monitor's output.
export function browserReport(root, suites) {
  const { GITHUB_ACTIONS, RUNNER_TEMP, GITHUB_SHA, GITHUB_STEP_SUMMARY } = process.env;
  const ci = GITHUB_ACTIONS === "true" && RUNNER_TEMP;
  const base = ci ? RUNNER_TEMP : join(root, ".scratchpad");
  mkdirSync(base, { recursive: true });
  const directory = ci ? join(base, "pocketta-report") : mkdtempSync(join(base, "browser-report-"));
  mkdirSync(directory, { recursive: true });
  const environment = { os: process.platform, release: release(), arch: process.arch, node: process.version };
  const results = [];
  let current = "startup";
  return {
    directory, environment,
    begin(name) { current = name; },
    record(passed, total = passed) {
      results.push({ name: current, status: passed === total ? "passed" : "failed", passed, total });
    },
    screenshot(call) {
      // Each failed comparison already has the original and difference images.
      if (results.some(row => row.status === "failed" && row.name.startsWith("fidelity "))) return;
      try {
        call(["screenshot", join(directory, "failure.png")]);
      } catch {
        console.warn("Could not capture the offline page after the failure.");
      }
    },
    finish(success) {
      if (!success && !results.some(row => row.status === "failed")) {
        results.push({ name: current, status: "failed" });
      }
      const report = { success, commit: GITHUB_SHA, environment, suites, results };
      writeFileSync(join(directory, "report.json"), JSON.stringify(report, null, 2) + "\n");
      const summary = [
        `## Offline browser checks · ${environment.os} ${environment.arch} · ${success ? "passed" : "failed"}`,
        "",
        [environment.release, "Node " + environment.node, environment.cli, environment.browser].filter(Boolean).join(" · "),
        "",
        "| Suite | Result | Checks passed |", "| --- | --- | --- |",
        ...results.map(row => `| ${row.name} | ${row.status} | ${row.total == null ? "—" : row.passed + "/" + row.total} |`),
        ""
      ].join("\n");
      writeFileSync(join(directory, "summary.md"), summary);
      if (ci && GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, summary);
      console.log("Offline browser report:", directory);
    }
  };
}
