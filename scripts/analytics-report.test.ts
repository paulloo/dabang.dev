import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ACCOUNT_ID_HINT,
  DEFAULT_DATASET,
  assembleReport,
  buildQueries,
  evaluateValidationGate,
  formatMarkdownReport,
  parseCliArgs,
  queryAnalyticsEngine,
  runCli,
  type FetchLike,
  type QueryResults,
} from "./analytics-report";

describe("parseCliArgs", () => {
  it("uses sensible defaults when no flags are provided", () => {
    expect(parseCliArgs([])).toEqual({
      days: 14,
      printSql: false,
      json: false,
      help: false,
    });
  });

  it("parses --days (space and equals forms), --print-sql, and --json", () => {
    expect(parseCliArgs(["--days", "7", "--print-sql"])).toEqual({
      days: 7,
      printSql: true,
      json: false,
      help: false,
    });
    expect(parseCliArgs(["--", "--days=30", "--json"])).toEqual({
      days: 30,
      printSql: false,
      json: true,
      help: false,
    });
  });

  it("rejects unsupported --days values and unknown options", () => {
    expect(() => parseCliArgs(["--days", "10"])).toThrow(/Unsupported --days/);
    expect(() => parseCliArgs(["--days", "abc"])).toThrow(/Invalid --days/);
    expect(() => parseCliArgs(["--days"])).toThrow(/Missing value for --days/);
    expect(() => parseCliArgs(["--unknown"])).toThrow(/Unknown CLI option/);
  });
});

describe("buildQueries", () => {
  it("targets dabang_studio_events and maps 010-analytics columns while excluding prepare jobs", () => {
    const queries = buildQueries();

    expect(queries.weeklyNorthStar).toContain(`FROM ${DEFAULT_DATASET}`);
    expect(queries.weeklyNorthStar).toContain("INTERVAL '14' DAY");
    expect(queries.weeklyNorthStar).toContain("blob1 = 'job_done'");
    expect(queries.weeklyNorthStar).toContain("blob3 != 'prepare'");

    expect(queries.overview).toContain("COUNT(DISTINCT index1)");
    expect(queries.overview).toContain("blob3 != 'prepare'");

    expect(queries.returningUsers).toContain("INTERVAL '14' DAY");
    expect(queries.returningUsers).toContain("INTERVAL '7' DAY");
    expect(queries.returningUsers).toContain("prior_7d > 0 AND current_7d > 0");
    expect(queries.returningUsers).not.toMatch(/\)\s+AS\s+\w+\s*$/i);
    expect(queries.activation).not.toMatch(/\)\s+AS\s+\w+\s*$/i);
    expect(queries.workflowAdoption).not.toMatch(/\)\s+AS\s+\w+\s*$/i);

    expect(queries.activation).toContain("min(double3)");
    expect(queries.activation).toContain("<= 60000");

    expect(queries.workflowAdoption).toContain("blob2 LIKE 'workflow-%'");
    expect(queries.workflowAdoption).toContain("blob3 != 'prepare'");

    expect(queries.pluginBreakdown).toContain("blob2 AS plugin_id");
    expect(queries.pluginBreakdown).toContain("double1");
    expect(queries.pluginBreakdown).toContain("blob3 != 'prepare'");

    expect(queries.topErrors).toContain("blob4 AS error_code");
    expect(queries.topErrors).toContain("blob1 = 'job_error'");

    expect(queries.browsers).toContain("blob6 AS browser");
    expect(queries.browsers).toContain("blob1 = 'session_start'");

    expect(queries.signals).toContain("blob1 = 'feedback'");
    expect(queries.signals).toContain("blob1 = '_rejected'");
  });

  it("supports custom dataset names and 7/14/30-day windows while rejecting unsafe identifiers", () => {
    const q30 = buildQueries({ dataset: "studio_events_staging", days: 30 });
    expect(q30.overview).toContain("FROM studio_events_staging");
    expect(q30.overview).toContain("INTERVAL '30' DAY");

    expect(() =>
      buildQueries({ dataset: "dabang_studio_events; DROP TABLE x" }),
    ).toThrow(/Invalid dataset name/);
    expect(() => buildQueries({ days: 21 })).toThrow(/Unsupported days/);
  });
});

describe("evaluateValidationGate", () => {
  it("returns READY FOR 019 when all three targets meet exact thresholds", () => {
    const result = evaluateValidationGate({
      uniqueActiveUsers: 30,
      week2ReturningUsers: 10,
      workflowAdoptionRate: 0.2,
    });

    expect(result.verdict).toBe("READY FOR 019");
    expect(result.ready).toBe(true);
    expect(result.checks.uniqueActiveUsers).toEqual({
      actual: 30,
      target: 30,
      passed: true,
      gap: 0,
    });
    expect(result.checks.week2ReturningUsers).toEqual({
      actual: 10,
      target: 10,
      passed: true,
      gap: 0,
    });
    expect(result.checks.workflowAdoptionRate).toEqual({
      actual: 0.2,
      target: 0.2,
      passed: true,
      gap: 0,
      gapPercentPoints: 0,
    });
  });

  it("returns KEEP VALIDATING with exact gaps for failing metrics", () => {
    const result = evaluateValidationGate({
      uniqueActiveUsers: 18,
      week2ReturningUsers: 7,
      workflowAdoptionRate: 0.125,
    });

    expect(result.verdict).toBe("KEEP VALIDATING");
    expect(result.ready).toBe(false);
    expect(result.checks.uniqueActiveUsers.passed).toBe(false);
    expect(result.checks.uniqueActiveUsers.gap).toBe(12);
    expect(result.checks.week2ReturningUsers.passed).toBe(false);
    expect(result.checks.week2ReturningUsers.gap).toBe(3);
    expect(result.checks.workflowAdoptionRate.passed).toBe(false);
    expect(result.checks.workflowAdoptionRate.gap).toBe(0.075);
    expect(result.checks.workflowAdoptionRate.gapPercentPoints).toBe(7.5);
  });

  it("keeps KEEP VALIDATING if any single gate metric fails", () => {
    const onlyAdoptionShort = evaluateValidationGate({
      uniqueActiveUsers: 50,
      week2ReturningUsers: 20,
      workflowAdoptionRate: 0.19,
    });
    expect(onlyAdoptionShort.verdict).toBe("KEEP VALIDATING");
    expect(onlyAdoptionShort.checks.workflowAdoptionRate.gapPercentPoints).toBe(
      1,
    );
  });
});

function createMockResults(
  overrides: Partial<QueryResults> = {},
): QueryResults {
  return {
    weeklyNorthStar: [
      {
        week_start: "2026-11-30 00:00:00",
        jobs_done: "120",
        active_job_users: "18",
      },
      {
        week_start: "2026-12-07 00:00:00",
        jobs_done: "215",
        active_job_users: "24",
      },
    ],
    overview: [
      {
        unique_active_users: "42",
        sessions: "88",
        jobs_done: "335",
        current_7d_jobs_done: "215",
        jobs_error: "15",
      },
    ],
    returningUsers: [
      { returning_users: "12", prior_7d_users: "25", current_7d_users: "29" },
    ],
    activation: [{ job_done_users: "36", activated_users: "27" }],
    workflowAdoption: [{ total_active_job_users: "38", workflow_users: "10" }],
    pluginBreakdown: [
      {
        plugin_id: "image-optimize",
        jobs_done: "200",
        jobs_error: "5",
        done_duration_ms_sum: "64000",
        unique_users: "25",
      },
      {
        plugin_id: "workflow-amazon-main",
        jobs_done: "135",
        jobs_error: "10",
        done_duration_ms_sum: "162000",
        unique_users: "10",
      },
    ],
    topErrors: [
      {
        plugin_id: "workflow-amazon-main",
        error_code: "decode_failed",
        error_count: "7",
      },
    ],
    browsers: [
      { browser: "chrome_128", sessions: "60", unique_users: "28" },
      { browser: "safari_17", sessions: "28", unique_users: "14" },
    ],
    signals: [{ feedback_count: "4", rejected_count: "1" }],
    ...overrides,
  };
}

describe("assembleReport & formatMarkdownReport", () => {
  it("assembles metrics cleanly from stringified AE rows and renders all 8 Markdown sections", () => {
    const report = assembleReport({
      dataset: DEFAULT_DATASET,
      days: 14,
      generatedAt: "2026-12-09T12:00:00.000Z",
      results: createMockResults(),
    });

    expect(report.overview.uniqueActiveUsers).toBe(42);
    expect(report.overview.jobsDone).toBe(335);
    expect(report.returningUsers.returningUsers).toBe(12);
    expect(report.returningUsers.retentionRate).toBeCloseTo(12 / 25);
    expect(report.activation.activationRate).toBeCloseTo(27 / 36);
    expect(report.workflowAdoption.adoptionRate).toBeCloseTo(10 / 38);
    expect(report.pluginBreakdown[0]).toMatchObject({
      pluginId: "image-optimize",
      jobsDone: 200,
      jobsError: 5,
      avgDurationMs: 320,
    });
    expect(report.gate.verdict).toBe("READY FOR 019");

    const md = formatMarkdownReport(report);
    expect(md).toContain("## 1. North Star: Weekly Successful Local Jobs");
    expect(md).toContain("## 2. Unique Active Users");
    expect(md).toContain("## 3. Week-2 Returning Users");
    expect(md).toContain("## 4. Activation Rate (< 60s)");
    expect(md).toContain("## 5. Workflow / Template Adoption");
    expect(md).toContain("## 6. Per-Plugin / Per-Template Breakdown");
    expect(md).toContain("## 7. Top Errors & Browser Breakdown");
    expect(md).toContain("## 8. 019 Gate Verdict");
    expect(md).toContain("READY FOR 019");
    expect(md).toContain("`workflow-amazon-main`");
    expect(md).toContain("`decode_failed`");
    expect(md).toContain("`chrome_128`");
  });

  it("handles empty datasets without NaN and renders KEEP VALIDATING with exact gaps", () => {
    const report = assembleReport({
      dataset: DEFAULT_DATASET,
      days: 14,
      generatedAt: "2026-12-09T12:00:00.000Z",
      results: {
        weeklyNorthStar: [],
        overview: [],
        returningUsers: [],
        activation: [],
        workflowAdoption: [],
        pluginBreakdown: [],
        topErrors: [],
        browsers: [],
        signals: [],
      },
    });

    expect(report.activation.activationRate).toBe(0);
    expect(report.workflowAdoption.adoptionRate).toBe(0);
    expect(report.returningUsers.retentionRate).toBe(0);
    expect(report.gate.verdict).toBe("KEEP VALIDATING");
    expect(report.gate.checks.uniqueActiveUsers.gap).toBe(30);
    expect(report.gate.checks.week2ReturningUsers.gap).toBe(10);
    expect(report.gate.checks.workflowAdoptionRate.gapPercentPoints).toBe(20);

    const md = formatMarkdownReport(report);
    expect(md).toContain("KEEP VALIDATING");
    expect(md).toContain("Need 30 more users");
    expect(md).toContain("Need 10 more returning users");
    expect(md).toContain("Need +20.0% pts");
    expect(md).not.toContain("NaN");
  });
});

describe("runCli & queryAnalyticsEngine", () => {
  it("prints SQL without hitting the network when --print-sql is set", async () => {
    const fetchSpy = vi.fn();
    const out: string[] = [];
    const err: string[] = [];

    const code = await runCli(["--days", "7", "--print-sql"], {
      env: {},
      fetchImpl: fetchSpy as unknown as FetchLike,
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
    });

    expect(code).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(err).toEqual([]);
    const printed = out.join("\n");
    expect(printed).toContain("INTERVAL '7' DAY");
    expect(printed).toContain("dabang_studio_events");
    expect(printed).toContain("blob3 != 'prepare'");
  });

  it("exits 1 with friendly setup instructions when Cloudflare credentials are missing", async () => {
    const out: string[] = [];
    const err: string[] = [];

    const code = await runCli([], {
      env: {},
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
    });

    expect(code).toBe(1);
    expect(out).toEqual([]);
    const msg = err.join("\n");
    expect(msg).toContain("CLOUDFLARE_ACCOUNT_ID");
    expect(msg).toContain("CLOUDFLARE_API_TOKEN");
    expect(msg).toContain(DEFAULT_ACCOUNT_ID_HINT);
    expect(msg).toContain(".env.local");
    expect(msg).toContain("Account Analytics: Read");
  });

  it("queries Cloudflare Analytics Engine SQL endpoint and outputs JSON report", async () => {
    const mockResults = createMockResults();
    const calls: Array<{ url: string; auth: string | null; body: string }> = [];

    const fetchMock: FetchLike = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const sql = String(init?.body ?? "");
      calls.push({ url, auth: headers.get("Authorization"), body: sql });

      let data: unknown[] = [];
      if (sql.includes("AS week_start"))
        data = [...mockResults.weeklyNorthStar];
      else if (sql.includes("AS unique_active_users"))
        data = [...mockResults.overview];
      else if (sql.includes("AS returning_users"))
        data = [...mockResults.returningUsers];
      else if (sql.includes("AS job_done_users"))
        data = [...mockResults.activation];
      else if (sql.includes("AS total_active_job_users"))
        data = [...mockResults.workflowAdoption];
      else if (sql.includes("AS done_duration_ms_sum"))
        data = [...mockResults.pluginBreakdown];
      else if (sql.includes("AS error_code")) data = [...mockResults.topErrors];
      else if (sql.includes("AS browser")) data = [...mockResults.browsers];
      else if (sql.includes("AS feedback_count"))
        data = [...mockResults.signals];

      return new Response(JSON.stringify({ data }), { status: 200 });
    };

    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(["--days", "30", "--json"], {
      env: {
        CLOUDFLARE_ACCOUNT_ID: DEFAULT_ACCOUNT_ID_HINT,
        CLOUDFLARE_API_TOKEN: "secret-test-token",
        STUDIO_ANALYTICS_DATASET: "custom_events",
      },
      fetchImpl: fetchMock,
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
      now: () => new Date("2026-12-09T12:00:00.000Z"),
    });

    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(calls).toHaveLength(9);
    expect(calls[0]?.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${DEFAULT_ACCOUNT_ID_HINT}/analytics_engine/sql`,
    );
    expect(calls[0]?.auth).toBe("Bearer secret-test-token");
    expect(calls[0]?.body).toContain("FROM custom_events");

    const parsed = JSON.parse(out.join("\n")) as {
      dataset: string;
      days: number;
      generatedAt: string;
      gate: { verdict: string };
    };
    expect(parsed.dataset).toBe("custom_events");
    expect(parsed.days).toBe(30);
    expect(parsed.generatedAt).toBe("2026-12-09T12:00:00.000Z");
    expect(parsed.gate.verdict).toBe("READY FOR 019");
  });

  it("throws descriptive errors when Analytics Engine returns HTTP or API errors", async () => {
    await expect(
      queryAnalyticsEngine({
        accountId: DEFAULT_ACCOUNT_ID_HINT,
        apiToken: "tok",
        sql: "SELECT 1",
        queryName: "overview",
        fetchImpl: async () =>
          new Response("Unauthorized", {
            status: 403,
            statusText: "Forbidden",
          }),
      }),
    ).rejects.toThrow(/HTTP 403 Forbidden/);

    await expect(
      queryAnalyticsEngine({
        accountId: DEFAULT_ACCOUNT_ID_HINT,
        apiToken: "tok",
        sql: "SELECT 1",
        queryName: "overview",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ errors: [{ message: "Syntax error near FROM" }] }),
            { status: 200 },
          ),
      }),
    ).rejects.toThrow(/Syntax error near FROM/);
  });
});
