import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { probe } from "./browser.mjs";
import { pages } from "./pages.mjs";
import { combine, summarize, table } from "./results.mjs";

const [channel = "development", directory = "extension"] = process.argv.slice(2);
if (!["development", "release"].includes(channel)) throw new Error("Unknown channel");
const { version } = JSON.parse(readFileSync(directory + "/manifest.json", "utf8"));
console.log("Testing", channel, version);
const initial = await probe(directory);
const pending = pages.filter((page, i) => initial[i].state !== "ok");
let retry = [];
if (pending.length) {
  console.log("Rechecking", pending.length, "samples in a fresh browser in one minute.");
  await wait(60000);
  retry = await probe(directory, pending);
}
const rows = combine(initial, retry);
const summary = summarize(rows);
const report = "## " + channel + " " + version + " · " + summary + "\n\n" + table(rows) + "\n";
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, "result=" + JSON.stringify({ version, rows }) + "\n");
} else if (summary !== "ok") process.exitCode = 1;
