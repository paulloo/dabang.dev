import { describe, expect, it } from "vitest";
import { buildLandingPayload } from "../routers/landing.js";

describe("landing projects payload", () => {
  it("includes metrics for each project", async () => {
    const payload = await buildLandingPayload({
      getCompanyProfile: async () => ({
        name: "Dabang.dev",
        mission: "Build",
        vision: "Grow",
        stage: "active",
        founderBio: "Founder",
      }),
      getFocusAreas: async () => [],
      getProjectsWithMetrics: async () => [
        {
          id: "p1",
          name: "Tool A",
          summary: "Summary",
          status: "active",
          platforms: ["web"],
          metrics: [
            {
              id: "m1",
              projectId: "p1",
              metricKey: "revenue",
              metricLabel: "Revenue",
              value: 1200,
              unit: "USD",
              periodStart: new Date("2026-01-01"),
              periodEnd: new Date("2026-01-31"),
              source: "api",
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      getSocialChannels: async () => [],
      getSubscriptionCount: async () => 0,
    } as unknown as Parameters<typeof buildLandingPayload>[0]);

    expect(payload.projects).toHaveLength(1);
    expect(payload.projects[0]?.metrics).toHaveLength(1);
    expect(payload.projects[0]?.metrics[0]?.metricLabel).toBe("Revenue");
  });
});
