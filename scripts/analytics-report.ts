/**
 * North Star & 019 Validation Weekly Report CLI for Dabang Studio (010-analytics).
 *
 * Queries Cloudflare Workers Analytics Engine SQL API and computes:
 * 1. North Star: Weekly Successful Local Jobs (`job_done`, excluding `prepare`)
 * 2. Unique Active Users (`COUNT(DISTINCT index1)`) — Gate target >= 30
 * 3. Week-2 Returning Users (prior 7d AND current 7d) — Gate target >= 10
 * 4. Activation Rate (< 60s) (`MIN(double3) <= 60000`)
 * 5. Workflow / Template Adoption (`workflow-%` / active job users) — Gate target >= 20%
 * 6. Per-Plugin / Per-Template Breakdown
 * 7. Top Errors & Browser Breakdown
 * 8. 019 Gate Verdict (`READY FOR 019` vs `KEEP VALIDATING`)
 */

export const DEFAULT_DATASET = "dabang_studio_events";
export const DEFAULT_ACCOUNT_ID_HINT = "057b47807df0858734a22c57632dfa19";
export const SUPPORTED_DAYS = [7, 14, 30] as const;
export type SupportedDays = (typeof SUPPORTED_DAYS)[number];

export const GATE_TARGETS = {
  uniqueActiveUsers: 30,
  week2ReturningUsers: 10,
  workflowAdoptionRate: 0.2,
} as const;

export const ACTIVATION_THRESHOLD_MS = 60_000;

const DATASET_NAME_REGEX = /^[A-Za-z0-9_]{1,64}$/;
const ACCOUNT_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

export type AeRow = Record<string, string | number | null | undefined>;

export interface CliOptions {
  days: SupportedDays;
  printSql: boolean;
  json: boolean;
  help: boolean;
}

export interface BuildQueriesOptions {
  dataset?: string;
  days?: number;
}

export interface AnalyticsQueries {
  weeklyNorthStar: string;
  overview: string;
  returningUsers: string;
  activation: string;
  workflowAdoption: string;
  pluginBreakdown: string;
  topErrors: string;
  browsers: string;
  signals: string;
}

export type QueryName = keyof AnalyticsQueries;

export interface ValidationGateInput {
  uniqueActiveUsers: number;
  week2ReturningUsers: number;
  workflowAdoptionRate: number;
}

export interface GateCheckResult {
  actual: number;
  target: number;
  passed: boolean;
  gap: number;
}

export interface RateGateCheckResult extends GateCheckResult {
  gapPercentPoints: number;
}

export interface ValidationGateResult {
  verdict: "READY FOR 019" | "KEEP VALIDATING";
  ready: boolean;
  checks: {
    uniqueActiveUsers: GateCheckResult;
    week2ReturningUsers: GateCheckResult;
    workflowAdoptionRate: RateGateCheckResult;
  };
}

export interface WeeklyNorthStarRow {
  weekStart: string;
  jobsDone: number;
  activeJobUsers: number;
}

export interface PluginBreakdownRow {
  pluginId: string;
  jobsDone: number;
  jobsError: number;
  successRate: number;
  avgDurationMs: number;
  uniqueUsers: number;
}

export interface TopErrorRow {
  pluginId: string;
  errorCode: string;
  errorCount: number;
}

export interface BrowserBreakdownRow {
  browser: string;
  sessions: number;
  uniqueUsers: number;
  share: number;
}

export interface AnalyticsReport {
  generatedAt: string;
  dataset: string;
  days: SupportedDays;
  overview: {
    uniqueActiveUsers: number;
    sessions: number;
    jobsDone: number;
    current7dJobsDone: number;
    jobsError: number;
    feedbackCount: number;
    rejectedCount: number;
  };
  weeklyNorthStar: WeeklyNorthStarRow[];
  returningUsers: {
    returningUsers: number;
    prior7dUsers: number;
    current7dUsers: number;
    retentionRate: number;
  };
  activation: {
    jobDoneUsers: number;
    activatedUsers: number;
    activationRate: number;
  };
  workflowAdoption: {
    workflowUsers: number;
    totalActiveJobUsers: number;
    adoptionRate: number;
  };
  pluginBreakdown: PluginBreakdownRow[];
  topErrors: TopErrorRow[];
  browsers: BrowserBreakdownRow[];
  gate: ValidationGateResult;
}

export type QueryResults = Record<QueryName, readonly AeRow[]>;

function isSupportedDays(value: number): value is SupportedDays {
  return (SUPPORTED_DAYS as readonly number[]).includes(value);
}

function parseDaysValue(raw: string): SupportedDays {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(
      `Invalid --days value "${raw}". Supported values: ${SUPPORTED_DAYS.join(", ")}.`,
    );
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!isSupportedDays(parsed)) {
    throw new Error(
      `Unsupported --days value ${parsed}. Supported values: ${SUPPORTED_DAYS.join(", ")}.`,
    );
  }
  return parsed;
}

/**
 * Parses CLI flags for `scripts/analytics-report.ts`.
 */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    days: 14,
    printSql: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--") continue;
    if (arg === "--print-sql") {
      options.printSql = true;
      continue;
    }
    if (arg === "--json") {
      options.json = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--days") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error(
          `Missing value for --days. Supported values: ${SUPPORTED_DAYS.join(", ")}.`,
        );
      }
      options.days = parseDaysValue(next);
      i += 1;
      continue;
    }
    if (arg.startsWith("--days=")) {
      options.days = parseDaysValue(arg.slice("--days=".length));
      continue;
    }
    throw new Error(`Unknown CLI option "${arg}". Use --help for usage.`);
  }

  return options;
}

export function resolveDatasetName(raw?: string): string {
  const candidate = (raw ?? "").trim() || DEFAULT_DATASET;
  if (!DATASET_NAME_REGEX.test(candidate)) {
    throw new Error(
      `Invalid dataset name "${candidate}". Expected ^[A-Za-z0-9_]{1,64}$.`,
    );
  }
  return candidate;
}

/**
 * Builds the Analytics Engine SQL queries matching the 010-analytics column schema.
 * Excludes `blob3 = 'prepare'` when counting user-processed file jobs.
 */
export function buildQueries(
  options: BuildQueriesOptions = {},
): AnalyticsQueries {
  const dataset = resolveDatasetName(options.dataset);
  const days = options.days ?? 14;
  if (!isSupportedDays(days)) {
    throw new Error(
      `Unsupported days "${days}". Supported values: ${SUPPORTED_DAYS.join(", ")}.`,
    );
  }

  const windowFilter = `timestamp >= NOW() - INTERVAL '${days}' DAY`;
  const activeEvents = `blob1 IN ('session_start', 'job_start', 'job_done', 'job_error')`;

  return {
    weeklyNorthStar: `SELECT
  toStartOfWeek(timestamp) AS week_start,
  sum(_sample_interval) AS jobs_done,
  COUNT(DISTINCT index1) AS active_job_users
FROM ${dataset}
WHERE ${windowFilter}
  AND blob1 = 'job_done'
  AND blob3 != 'prepare'
GROUP BY week_start
ORDER BY week_start ASC`,

    overview: `SELECT
  COUNT(DISTINCT index1) AS unique_active_users,
  sumIf(_sample_interval, blob1 = 'session_start') AS sessions,
  sumIf(_sample_interval, blob1 = 'job_done' AND blob3 != 'prepare') AS jobs_done,
  sumIf(_sample_interval, blob1 = 'job_done' AND blob3 != 'prepare' AND timestamp >= NOW() - INTERVAL '7' DAY) AS current_7d_jobs_done,
  sumIf(_sample_interval, blob1 = 'job_error' AND blob3 != 'prepare') AS jobs_error
FROM ${dataset}
WHERE ${windowFilter}
  AND ${activeEvents}
  AND index1 != ''`,

    returningUsers: `SELECT
  countIf(users.prior_7d > 0 AND users.current_7d > 0) AS returning_users,
  countIf(users.prior_7d > 0) AS prior_7d_users,
  countIf(users.current_7d > 0) AS current_7d_users
FROM (
  SELECT
    index1 AS anon_id,
    countIf(timestamp >= NOW() - INTERVAL '14' DAY AND timestamp < NOW() - INTERVAL '7' DAY) AS prior_7d,
    countIf(timestamp >= NOW() - INTERVAL '7' DAY) AS current_7d
  FROM ${dataset}
  WHERE timestamp >= NOW() - INTERVAL '14' DAY
    AND ${activeEvents}
    AND index1 != ''
  GROUP BY anon_id
) AS users`,

    activation: `SELECT
  COUNT() AS job_done_users,
  countIf(user_first_job.min_ms <= ${ACTIVATION_THRESHOLD_MS}) AS activated_users
FROM (
  SELECT
    index1 AS anon_id,
    min(double3) AS min_ms
  FROM ${dataset}
  WHERE ${windowFilter}
    AND blob1 = 'job_done'
    AND blob3 != 'prepare'
    AND index1 != ''
  GROUP BY anon_id
) AS user_first_job`,

    workflowAdoption: `SELECT
  COUNT() AS total_active_job_users,
  countIf(job_users.workflow_jobs > 0) AS workflow_users
FROM (
  SELECT
    index1 AS anon_id,
    countIf(blob2 LIKE 'workflow-%') AS workflow_jobs
  FROM ${dataset}
  WHERE ${windowFilter}
    AND blob1 IN ('job_start', 'job_done', 'job_error')
    AND blob3 != 'prepare'
    AND index1 != ''
  GROUP BY anon_id
) AS job_users`,

    pluginBreakdown: `SELECT
  blob2 AS plugin_id,
  sumIf(_sample_interval, blob1 = 'job_done') AS jobs_done,
  sumIf(_sample_interval, blob1 = 'job_error') AS jobs_error,
  sumIf(_sample_interval * double1, blob1 = 'job_done') AS done_duration_ms_sum,
  COUNT(DISTINCT index1) AS unique_users
FROM ${dataset}
WHERE ${windowFilter}
  AND blob1 IN ('job_done', 'job_error')
  AND blob3 != 'prepare'
  AND blob2 != ''
GROUP BY plugin_id
ORDER BY jobs_done DESC, jobs_error DESC`,

    topErrors: `SELECT
  blob2 AS plugin_id,
  blob4 AS error_code,
  sum(_sample_interval) AS error_count
FROM ${dataset}
WHERE ${windowFilter}
  AND blob1 = 'job_error'
  AND blob3 != 'prepare'
GROUP BY plugin_id, error_code
ORDER BY error_count DESC
LIMIT 15`,

    browsers: `SELECT
  blob6 AS browser,
  sum(_sample_interval) AS sessions,
  COUNT(DISTINCT index1) AS unique_users
FROM ${dataset}
WHERE ${windowFilter}
  AND blob1 = 'session_start'
  AND blob6 != ''
GROUP BY browser
ORDER BY sessions DESC
LIMIT 15`,

    signals: `SELECT
  sumIf(_sample_interval, blob1 = 'feedback') AS feedback_count,
  sumIf(_sample_interval, blob1 = '_rejected') AS rejected_count
FROM ${dataset}
WHERE ${windowFilter}
  AND blob1 IN ('feedback', '_rejected')`,
  };
}

function toSafeNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toSafeInt(value: string | number | null | undefined): number {
  return Math.max(0, Math.round(toSafeNumber(value)));
}

function toText(
  value: string | number | null | undefined,
  fallback = "",
): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function ratio(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) return 0;
  return numerator / denominator;
}

/**
 * Evaluates the three 019 validation gate criteria and reports exact gaps.
 */
export function evaluateValidationGate(
  input: ValidationGateInput,
): ValidationGateResult {
  const uniqueActiveUsers = Math.max(
    0,
    Math.round(
      Number.isFinite(input.uniqueActiveUsers) ? input.uniqueActiveUsers : 0,
    ),
  );
  const week2ReturningUsers = Math.max(
    0,
    Math.round(
      Number.isFinite(input.week2ReturningUsers)
        ? input.week2ReturningUsers
        : 0,
    ),
  );
  const workflowAdoptionRate = Math.min(
    1,
    Math.max(
      0,
      Number.isFinite(input.workflowAdoptionRate)
        ? input.workflowAdoptionRate
        : 0,
    ),
  );

  const uniquePassed = uniqueActiveUsers >= GATE_TARGETS.uniqueActiveUsers;
  const returningPassed =
    week2ReturningUsers >= GATE_TARGETS.week2ReturningUsers;
  const adoptionPassed =
    workflowAdoptionRate >= GATE_TARGETS.workflowAdoptionRate;

  const ready = uniquePassed && returningPassed && adoptionPassed;

  return {
    verdict: ready ? "READY FOR 019" : "KEEP VALIDATING",
    ready,
    checks: {
      uniqueActiveUsers: {
        actual: uniqueActiveUsers,
        target: GATE_TARGETS.uniqueActiveUsers,
        passed: uniquePassed,
        gap: uniquePassed
          ? 0
          : GATE_TARGETS.uniqueActiveUsers - uniqueActiveUsers,
      },
      week2ReturningUsers: {
        actual: week2ReturningUsers,
        target: GATE_TARGETS.week2ReturningUsers,
        passed: returningPassed,
        gap: returningPassed
          ? 0
          : GATE_TARGETS.week2ReturningUsers - week2ReturningUsers,
      },
      workflowAdoptionRate: {
        actual: workflowAdoptionRate,
        target: GATE_TARGETS.workflowAdoptionRate,
        passed: adoptionPassed,
        gap: adoptionPassed
          ? 0
          : Number(
              (
                GATE_TARGETS.workflowAdoptionRate - workflowAdoptionRate
              ).toFixed(4),
            ),
        gapPercentPoints: adoptionPassed
          ? 0
          : Number(
              (
                (GATE_TARGETS.workflowAdoptionRate - workflowAdoptionRate) *
                100
              ).toFixed(1),
            ),
      },
    },
  };
}

/**
 * Transforms raw Analytics Engine SQL rows into the structured report model.
 */
export function assembleReport(params: {
  dataset: string;
  days: SupportedDays;
  generatedAt: string;
  results: QueryResults;
}): AnalyticsReport {
  const { dataset, days, generatedAt, results } = params;

  const overviewRow = results.overview[0];
  const signalsRow = results.signals[0];
  const returningRow = results.returningUsers[0];
  const activationRow = results.activation[0];
  const adoptionRow = results.workflowAdoption[0];

  const uniqueActiveUsers = toSafeInt(overviewRow?.unique_active_users);
  const sessions = toSafeInt(overviewRow?.sessions);
  const jobsDone = toSafeInt(overviewRow?.jobs_done);
  const current7dJobsDone = toSafeInt(overviewRow?.current_7d_jobs_done);
  const jobsError = toSafeInt(overviewRow?.jobs_error);
  const feedbackCount = toSafeInt(signalsRow?.feedback_count);
  const rejectedCount = toSafeInt(signalsRow?.rejected_count);

  const weeklyNorthStar: WeeklyNorthStarRow[] = results.weeklyNorthStar
    .filter((row) => toText(row.week_start) !== "")
    .map((row) => ({
      weekStart: toText(row.week_start).slice(0, 10),
      jobsDone: toSafeInt(row.jobs_done),
      activeJobUsers: toSafeInt(row.active_job_users),
    }));

  const returningUsersCount = toSafeInt(returningRow?.returning_users);
  const prior7dUsers = toSafeInt(returningRow?.prior_7d_users);
  const current7dUsers = toSafeInt(returningRow?.current_7d_users);

  const jobDoneUsers = toSafeInt(activationRow?.job_done_users);
  const activatedUsers = toSafeInt(activationRow?.activated_users);

  const totalActiveJobUsers = toSafeInt(adoptionRow?.total_active_job_users);
  const workflowUsers = toSafeInt(adoptionRow?.workflow_users);
  const workflowAdoptionRate = ratio(workflowUsers, totalActiveJobUsers);

  const pluginBreakdown: PluginBreakdownRow[] = results.pluginBreakdown
    .filter((row) => toText(row.plugin_id) !== "")
    .map((row) => {
      const done = toSafeInt(row.jobs_done);
      const err = toSafeInt(row.jobs_error);
      const durationSum =
        row.done_duration_ms_sum !== undefined
          ? toSafeNumber(row.done_duration_ms_sum)
          : toSafeNumber(row.avg_duration_ms) * done;
      return {
        pluginId: toText(row.plugin_id),
        jobsDone: done,
        jobsError: err,
        successRate: ratio(done, done + err),
        avgDurationMs: done > 0 ? Math.round(durationSum / done) : 0,
        uniqueUsers: toSafeInt(row.unique_users),
      };
    });

  const topErrors: TopErrorRow[] = results.topErrors
    .filter((row) => toSafeInt(row.error_count) > 0)
    .map((row) => ({
      pluginId: toText(row.plugin_id, "unknown"),
      errorCode: toText(row.error_code, "unknown"),
      errorCount: toSafeInt(row.error_count),
    }));

  const rawBrowsers = results.browsers
    .filter((row) => toText(row.browser) !== "")
    .map((row) => ({
      browser: toText(row.browser),
      sessions: toSafeInt(row.sessions),
      uniqueUsers: toSafeInt(row.unique_users),
    }));
  const totalBrowserSessions = rawBrowsers.reduce(
    (sum, item) => sum + item.sessions,
    0,
  );
  const browsers: BrowserBreakdownRow[] = rawBrowsers.map((item) => ({
    ...item,
    share: ratio(item.sessions, totalBrowserSessions),
  }));

  const gate = evaluateValidationGate({
    uniqueActiveUsers,
    week2ReturningUsers: returningUsersCount,
    workflowAdoptionRate,
  });

  return {
    generatedAt,
    dataset,
    days,
    overview: {
      uniqueActiveUsers,
      sessions,
      jobsDone,
      current7dJobsDone,
      jobsError,
      feedbackCount,
      rejectedCount,
    },
    weeklyNorthStar,
    returningUsers: {
      returningUsers: returningUsersCount,
      prior7dUsers,
      current7dUsers,
      retentionRate: ratio(returningUsersCount, prior7dUsers),
    },
    activation: {
      jobDoneUsers,
      activatedUsers,
      activationRate: ratio(activatedUsers, jobDoneUsers),
    },
    workflowAdoption: {
      workflowUsers,
      totalActiveJobUsers,
      adoptionRate: workflowAdoptionRate,
    },
    pluginBreakdown,
    topErrors,
    browsers,
    gate,
  };
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Formats an AnalyticsReport into a clean Markdown report for terminal or docs.
 */
export function formatMarkdownReport(report: AnalyticsReport): string {
  const { gate, overview, returningUsers, activation, workflowAdoption } =
    report;
  const lines: string[] = [];

  lines.push("# Dabang Studio — North Star & 019 Validation Report");
  lines.push("");
  lines.push(
    `- **Window:** Last ${report.days} days | **Dataset:** \`${report.dataset}\` | **Generated:** ${report.generatedAt}`,
  );
  lines.push(`- **019 Gate Verdict:** **${gate.verdict}**`);
  lines.push("");

  lines.push("## 1. North Star: Weekly Successful Local Jobs");
  lines.push("");
  lines.push(
    `- **Successful Jobs (${report.days}d, excluding \`prepare\`):** ${formatNumber(overview.jobsDone)}`,
  );
  lines.push(
    `- **Successful Jobs (Current 7d):** ${formatNumber(overview.current7dJobsDone)}`,
  );
  lines.push("");
  if (report.weeklyNorthStar.length === 0) {
    lines.push("_No completed local jobs recorded in this window._");
  } else {
    lines.push("| Week Start (UTC) | Successful Jobs | Active Job Users |");
    lines.push("|---|---:|---:|");
    for (const row of report.weeklyNorthStar) {
      lines.push(
        `| ${row.weekStart} | ${formatNumber(row.jobsDone)} | ${formatNumber(row.activeJobUsers)} |`,
      );
    }
  }
  lines.push("");

  lines.push("## 2. Unique Active Users");
  lines.push("");
  lines.push(
    `- **Unique Active Users (\`COUNT(DISTINCT index1)\`):** ${formatNumber(overview.uniqueActiveUsers)} (Gate target: >= ${GATE_TARGETS.uniqueActiveUsers}, gap: ${gate.checks.uniqueActiveUsers.gap})`,
  );
  lines.push(`- **Sessions:** ${formatNumber(overview.sessions)}`);
  lines.push("");

  lines.push("## 3. Week-2 Returning Users");
  lines.push("");
  lines.push(
    `- **Returning Users (prior 7d AND current 7d):** ${formatNumber(returningUsers.returningUsers)} (Gate target: >= ${GATE_TARGETS.week2ReturningUsers}, gap: ${gate.checks.week2ReturningUsers.gap})`,
  );
  lines.push(
    `- **Cohort Sizes:** Prior 7d = ${formatNumber(returningUsers.prior7dUsers)}, Current 7d = ${formatNumber(returningUsers.current7dUsers)}, Retention = ${formatPercent(returningUsers.retentionRate)}`,
  );
  lines.push("");

  lines.push("## 4. Activation Rate (< 60s)");
  lines.push("");
  lines.push(
    `- **Activation Rate (\`MIN(double3) <= 60000\`):** ${formatPercent(activation.activationRate)} (${formatNumber(activation.activatedUsers)} / ${formatNumber(activation.jobDoneUsers)} \`job_done\` users)`,
  );
  lines.push("");

  lines.push("## 5. Workflow / Template Adoption");
  lines.push("");
  lines.push(
    `- **Workflow Adoption (\`workflow-%\` / active job users):** ${formatPercent(workflowAdoption.adoptionRate)} (${formatNumber(workflowAdoption.workflowUsers)} / ${formatNumber(workflowAdoption.totalActiveJobUsers)} job users; Gate target: >= 20.0%, gap: ${gate.checks.workflowAdoptionRate.gapPercentPoints.toFixed(1)}% pts)`,
  );
  lines.push("");

  lines.push("## 6. Per-Plugin / Per-Template Breakdown");
  lines.push("");
  if (report.pluginBreakdown.length === 0) {
    lines.push("_No plugin or workflow jobs recorded in this window._");
  } else {
    lines.push(
      "| Plugin / Template | Jobs Done | Errors | Success Rate | Avg Duration | Unique Users |",
    );
    lines.push("|---|---:|---:|---:|---:|---:|");
    for (const row of report.pluginBreakdown) {
      lines.push(
        `| \`${row.pluginId}\` | ${formatNumber(row.jobsDone)} | ${formatNumber(row.jobsError)} | ${formatPercent(row.successRate)} | ${formatDurationMs(row.avgDurationMs)} | ${formatNumber(row.uniqueUsers)} |`,
      );
    }
  }
  lines.push("");

  lines.push("## 7. Top Errors & Browser Breakdown");
  lines.push("");
  lines.push("### Top Errors");
  lines.push("");
  if (report.topErrors.length === 0) {
    lines.push("_No job errors recorded in this window._");
  } else {
    lines.push("| Plugin / Template | Error Code | Count |");
    lines.push("|---|---|---:|");
    for (const row of report.topErrors) {
      lines.push(
        `| \`${row.pluginId}\` | \`${row.errorCode}\` | ${formatNumber(row.errorCount)} |`,
      );
    }
  }
  lines.push("");
  lines.push("### Browser Breakdown");
  lines.push("");
  if (report.browsers.length === 0) {
    lines.push("_No session browser telemetry recorded in this window._");
  } else {
    lines.push("| Browser | Sessions | Unique Users | Share |");
    lines.push("|---|---:|---:|---:|");
    for (const row of report.browsers) {
      lines.push(
        `| \`${row.browser}\` | ${formatNumber(row.sessions)} | ${formatNumber(row.uniqueUsers)} | ${formatPercent(row.share)} |`,
      );
    }
  }
  lines.push("");
  lines.push(
    `- **Telemetry Signals:** Feedback submissions = ${formatNumber(overview.feedbackCount)}, Rejected payloads = ${formatNumber(overview.rejectedCount)}`,
  );
  lines.push("");

  lines.push("## 8. 019 Gate Verdict");
  lines.push("");
  lines.push(`**Verdict: ${gate.verdict}**`);
  lines.push("");
  lines.push("| Gate Metric | Actual | Target | Status | Exact Gap |");
  lines.push("|---|---:|---:|:---:|---|");
  lines.push(
    `| Unique Active Users | ${formatNumber(gate.checks.uniqueActiveUsers.actual)} | >= ${GATE_TARGETS.uniqueActiveUsers} | ${gate.checks.uniqueActiveUsers.passed ? "PASS" : "FAIL"} | ${gate.checks.uniqueActiveUsers.gap === 0 ? "0" : `Need ${gate.checks.uniqueActiveUsers.gap} more users`} |`,
  );
  lines.push(
    `| Week-2 Returning Users | ${formatNumber(gate.checks.week2ReturningUsers.actual)} | >= ${GATE_TARGETS.week2ReturningUsers} | ${gate.checks.week2ReturningUsers.passed ? "PASS" : "FAIL"} | ${gate.checks.week2ReturningUsers.gap === 0 ? "0" : `Need ${gate.checks.week2ReturningUsers.gap} more returning users`} |`,
  );
  lines.push(
    `| Workflow / Template Adoption | ${formatPercent(gate.checks.workflowAdoptionRate.actual)} | >= 20.0% | ${gate.checks.workflowAdoptionRate.passed ? "PASS" : "FAIL"} | ${gate.checks.workflowAdoptionRate.gap === 0 ? "0.0% pts" : `Need +${gate.checks.workflowAdoptionRate.gapPercentPoints.toFixed(1)}% pts`} |`,
  );

  return lines.join("\n");
}

export function formatSetupInstructions(
  missingVars: readonly string[],
): string {
  return [
    `Missing required Cloudflare credentials: ${missingVars.join(", ")}.`,
    "",
    "To run the live North Star analytics report:",
    "  1. Create a Cloudflare API token with the `Account Analytics: Read` permission scope.",
    `  2. Add these variables to \`.env.local\` (or export them in your shell):`,
    "",
    `     CLOUDFLARE_ACCOUNT_ID=${DEFAULT_ACCOUNT_ID_HINT}`,
    "     CLOUDFLARE_API_TOKEN=<your-api-token>",
    "",
    "Optional: set STUDIO_ANALYTICS_DATASET (defaults to dabang_studio_events).",
    "Offline preview: run `bun run analytics:report --print-sql` to print SQL queries without network calls.",
  ].join("\n");
}

export function formatHelpText(): string {
  return [
    "Usage: bun scripts/analytics-report.ts [options]",
    "",
    "Options:",
    "  --days <7|14|30>   Lookback window in days (default: 14)",
    "  --print-sql        Print Analytics Engine SQL queries without querying Cloudflare",
    "  --json             Output machine-readable JSON",
    "  -h, --help         Show this help text",
  ].join("\n");
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface AeQueryParams {
  accountId: string;
  apiToken: string;
  sql: string;
  queryName?: string;
  fetchImpl?: FetchLike;
}

/**
 * Executes a single Analytics Engine SQL query against Cloudflare's v4 endpoint.
 */
export async function queryAnalyticsEngine(
  params: AeQueryParams,
): Promise<AeRow[]> {
  const {
    accountId,
    apiToken,
    sql,
    queryName = "query",
    fetchImpl = fetch,
  } = params;

  if (!ACCOUNT_ID_REGEX.test(accountId)) {
    throw new Error("Invalid CLOUDFLARE_ACCOUNT_ID format.");
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/analytics_engine/sql`;
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "text/plain; charset=utf-8",
    },
    body: sql,
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw new Error(
      `Analytics Engine query "${queryName}" failed: HTTP ${response.status} ${response.statusText}${bodyText ? ` — ${bodyText.slice(0, 300)}` : ""}`,
    );
  }

  let parsed: {
    data?: AeRow[];
    errors?: Array<{ message?: string }>;
  };
  try {
    parsed = JSON.parse(bodyText) as {
      data?: AeRow[];
      errors?: Array<{ message?: string }>;
    };
  } catch {
    throw new Error(
      `Analytics Engine query "${queryName}" returned non-JSON response.`,
    );
  }

  if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const details = parsed.errors
      .map((err) => err.message ?? JSON.stringify(err))
      .join("; ");
    throw new Error(
      `Analytics Engine query "${queryName}" returned API errors: ${details}`,
    );
  }

  return Array.isArray(parsed.data) ? parsed.data : [];
}

function formatSqlBundle(
  dataset: string,
  days: SupportedDays,
  queries: AnalyticsQueries,
): string {
  const sections: string[] = [
    `-- Dabang Studio Analytics Engine SQL Queries (dataset=${dataset}, days=${days})`,
  ];
  for (const [name, sql] of Object.entries(queries)) {
    sections.push("");
    sections.push(`-- === ${name} ===`);
    sections.push(`${sql};`);
  }
  return sections.join("\n");
}

export interface RunCliDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  now?: () => Date;
}

/**
 * Main CLI runner with injectable I/O and environment for deterministic testing.
 */
export async function runCli(
  argv: readonly string[],
  deps: RunCliDeps = {},
): Promise<number> {
  const env = deps.env ?? process.env;
  const stdout = deps.stdout ?? ((text: string) => console.log(text));
  const stderr = deps.stderr ?? ((text: string) => console.error(text));
  const now = deps.now ?? (() => new Date());

  let options: CliOptions;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }

  if (options.help) {
    stdout(formatHelpText());
    return 0;
  }

  let dataset: string;
  let queries: AnalyticsQueries;
  try {
    dataset = resolveDatasetName(env.STUDIO_ANALYTICS_DATASET);
    queries = buildQueries({ dataset, days: options.days });
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }

  if (options.printSql) {
    if (options.json) {
      stdout(JSON.stringify({ dataset, days: options.days, queries }, null, 2));
    } else {
      stdout(formatSqlBundle(dataset, options.days, queries));
    }
    return 0;
  }

  const accountId = (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
  const apiToken = (env.CLOUDFLARE_API_TOKEN ?? "").trim();
  const missing: string[] = [];
  if (!accountId) missing.push("CLOUDFLARE_ACCOUNT_ID");
  if (!apiToken) missing.push("CLOUDFLARE_API_TOKEN");

  if (missing.length > 0) {
    stderr(formatSetupInstructions(missing));
    return 1;
  }

  try {
    const entries = Object.entries(queries) as Array<[QueryName, string]>;
    const collected = {} as Record<QueryName, AeRow[]>;

    for (const [name, sql] of entries) {
      collected[name] = await queryAnalyticsEngine({
        accountId,
        apiToken,
        sql,
        queryName: name,
        fetchImpl: deps.fetchImpl,
      });
    }

    const report = assembleReport({
      dataset,
      days: options.days,
      generatedAt: now().toISOString(),
      results: collected,
    });

    if (options.json) {
      stdout(JSON.stringify(report, null, 2));
    } else {
      stdout(formatMarkdownReport(report));
    }
    return 0;
  } catch (error) {
    stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) {
  const exitCode = await runCli(process.argv.slice(2));
  process.exit(exitCode);
}
