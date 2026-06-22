#!/usr/bin/env bun

import { $ } from "bun";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const args = Bun.argv.slice(2);
const requestedTitle =
  args.find((arg) => !arg.startsWith("--")) ?? process.env.CLOUDX_COMMIT_TITLE;
const dryRun = args.includes("--dry-run");
const title = (requestedTitle ?? "chore: sync changes").trim();

const repoRoot = (await $`git rev-parse --show-toplevel`.text()).trim();
process.chdir(repoRoot);

const status = (await $`git status --porcelain`.text()).trim();
if (!status) {
  console.log("No changes to commit.");
  process.exit(0);
}

await $`git add -A`;

const statusLines = status
  .split("\n")
  .map((line) => `- ${line}`)
  .join("\n");
const diffstat = (await $`git diff --cached --stat`.text()).trim();

const messageSections = [
  title,
  "Changes:",
  statusLines || "No pending changes captured.",
];
if (diffstat) {
  messageSections.push("Diffstat:", diffstat);
}
const message = messageSections.join("\n\n");

const tempDir = mkdtempSync(join(tmpdir(), "cloudx-commit-"));
const messagePath = join(tempDir, "MESSAGE.txt");

writeFileSync(messagePath, message);

if (dryRun) {
  console.log(message);
  console.log("Dry run: git commit skipped.");
  rmSync(tempDir, { recursive: true, force: true });
  process.exit(0);
}

try {
  await $`git commit -F ${messagePath}`;
  console.log(`Committed with message:\n\n${message}`);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
