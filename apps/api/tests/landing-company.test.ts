import { describe, expect, it } from "vitest";
import { buildLandingPayload } from "../routers/landing.js";

describe("landing company profile payload", () => {
  it("returns default profile when none exists", async () => {
    const payload = await buildLandingPayload({
      getCompanyProfile: async () => null,
      getFocusAreas: async () => [],
      getProjectsWithMetrics: async () => [],
      getSocialChannels: async () => [],
      getSubscriptionCount: async () => 0,
    } as unknown as Parameters<typeof buildLandingPayload>[0]);

    expect(payload.companyProfile.name).toBe("Dabang.dev");
    expect(payload.companyProfile.stage).toBe("exploration");
  });

  it("returns repository profile when available", async () => {
    const payload = await buildLandingPayload({
      getCompanyProfile: async () => ({
        name: "Dabang.dev",
        mission: "Build useful tools",
        vision: "One-person company",
        stage: "active",
        founderBio: "Founder story",
      }),
      getFocusAreas: async () => [],
      getProjectsWithMetrics: async () => [],
      getSocialChannels: async () => [],
      getSubscriptionCount: async () => 0,
    } as unknown as Parameters<typeof buildLandingPayload>[0]);

    expect(payload.companyProfile.mission).toBe("Build useful tools");
    expect(payload.companyProfile.stage).toBe("active");
  });
});
