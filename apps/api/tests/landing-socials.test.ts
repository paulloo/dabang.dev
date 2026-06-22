import { describe, expect, it } from "vitest";
import { buildLandingPayload } from "../routers/landing.js";

describe("landing social channels payload", () => {
  it("exposes configured social channels", async () => {
    const socialChannels = [
      {
        platform: "YouTube",
        handle: "@dabangdev",
        url: "https://youtube.com/@dabangdev",
        status: "active",
      },
    ];

    const payload = await buildLandingPayload({
      getCompanyProfile: async () => ({
        name: "Dabang.dev",
        mission: "Build",
        vision: "Grow",
        stage: "active",
        founderBio: "Founder",
      }),
      getFocusAreas: async () => [],
      getProjectsWithMetrics: async () => [],
      getSocialChannels: async () => socialChannels,
      getSubscriptionCount: async () => 0,
    } as unknown as Parameters<typeof buildLandingPayload>[0]);

    expect(payload.socialChannels).toEqual(socialChannels);
  });
});
