import assert from "node:assert/strict";
import { test } from "node:test";
import { windowsBrowser } from "../scripts/agent-browser.mjs";

test("Windows resolves local and global npm installs without a shell", () => {
  const dir = "C:\\开发 tools\\npm";
  const binary = "agent-browser-win32-x64.exe";
  const file = dir + "\\node_modules\\agent-browser\\bin\\" + binary;
  const exists = name => name === file || name === dir + "\\agent-browser.cmd";
  assert.equal(windowsBrowser(';"' + dir + '"', exists, "x64"), file);
  assert.equal(windowsBrowser(dir + "\\node_modules\\.bin", exists, "x64"), file);
  assert.equal(windowsBrowser(dir, exists, "arm64"), file);
});

test("Windows honors native executables and PATH order, ignoring relative entries", () => {
  const first = "D:\\Tools\\agent-browser.exe";
  const path = ".;bin;D:\\Tools;C:\\npm";
  assert.equal(windowsBrowser(path, () => true), first);
  assert.throws(() => windowsBrowser(path, () => false), /Cannot find agent-browser/);
});
