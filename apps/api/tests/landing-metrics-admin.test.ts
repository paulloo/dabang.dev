import { describe, expect, it, vi } from "vitest";
import {
  handleMetricsUpsert,
  handleProjectMetricsList,
} from "../routers/landing-admin.js";

describe("landing admin project metrics", () => {
  it("returns 400 for invalid payload", async () => {
    const repo = {
      upsertMetrics: vi.fn(),
    } as unknown as Parameters<typeof handleMetricsUpsert>[0];
    const result = await handleMetricsUpsert(repo, { projectId: "" });

    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: "Invalid request body" });
  });

  it("upserts metrics for valid payload", async () => {
    const repo = {
      upsertMetrics: vi.fn().mockResolvedValue(undefined),
    } as unknown as Parameters<typeof handleMetricsUpsert>[0];
    const result = await handleMetricsUpsert(repo, {
      projectId: "1",
      metrics: [
        {
          metricKey: "users",
          metricLabel: "Users",
          value: 100,
          unit: "count",
          periodStart: "2024-01-01",
          periodEnd: "2024-01-31",
        },
      ],
    });

    expect(result.status).toBe(200);
    expect(repo.upsertMetrics).toHaveBeenCalledTimes(1);
  });

  it("lists metrics for project", async () => {
    const repo = {
      getProjectMetrics: vi.fn().mockResolvedValue([
        {
          metricKey: "users",
          metricLabel: "Users",
          value: 100,
          unit: "count",
          periodStart: "2024-01-01",
          periodEnd: "2024-01-31",
        },
      ]),
    } as unknown as Parameters<typeof handleMetricsUpsert>[0];
    const result = await handleProjectMetricsList(repo, "1");

    expect(result.status).toBe(200);
    expect(result.body?.[0]?.metricKey).toBe("users");
  });
});
