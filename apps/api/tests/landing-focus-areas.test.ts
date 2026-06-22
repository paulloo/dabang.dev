import { describe, expect, it } from "vitest";
import { buildLandingPayload } from "../routers/landing.js";

describe("landing focus areas payload", () => {
  it("preserves focus area order", async () => {
    const focusAreas = [
      { title: "AI Tools", summary: "Utility apps", status: "active" },
      { title: "Ecommerce", summary: "Storefronts", status: "concept" },
    ];

    const payload = await buildLandingPayload({
      getCompanyProfile: async () => ({
        name: "Dabang.dev",
        mission: "Build",
        vision: "Grow",
        stage: "exploration",
        founderBio: "Founder",
      }),
      getFocusAreas: async () => focusAreas,
      getProjectsWithMetrics: async () => [],
      getSocialChannels: async () => [],
      getSubscriptionCount: async () => 0,
    } as unknown as Parameters<typeof buildLandingPayload>[0]);

    expect(payload.focusAreas).toEqual(focusAreas);
  });
});
