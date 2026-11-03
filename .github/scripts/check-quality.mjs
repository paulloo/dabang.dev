import { execFileSync, spawnSync } from "node:child_process";

const mode = process.argv[2];
if (!["format", "lint"].includes(mode)) {
  throw new Error("Expected format or lint");
}
const base = process.env.PR_BASE_SHA;
if (!/^[a-f0-9]{40}$/.test(base ?? "")) {
  throw new Error("PR_BASE_SHA must be a full commit SHA");
}
const paths = execFileSync(
  "git",
  ["diff", "--name-only", "--diff-filter=ACMR", "-z", base, "HEAD"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean)
  .filter((path) => mode === "format" || /\.[cm]?[jt]sx?$/.test(path));

// Keep full-repository `bun lint` and `bun prettier --check .` available for
// baseline cleanup; PRs enforce quality on the files they introduce or change.
for (let offset = 0; offset < paths.length; offset += 50) {
  const args =
    mode === "format"
      ? ["prettier", "--check", "--ignore-unknown"]
      : ["eslint", "--report-unused-disable-directives", "--no-warn-ignored"];
  const result = spawnSync(
    "bun",
    [...args, "--", ...paths.slice(offset, offset + 50)],
    {
      stdio: "inherit",
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (paths.length === 0) console.log(`No changed files to ${mode}.`);
