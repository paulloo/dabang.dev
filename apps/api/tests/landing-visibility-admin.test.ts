import { describe, expect, it } from "vitest";
import { buildLandingPayload } from "../routers/landing.js";

describe("landing visibility filters", () => {
  it("filters out paused/archived items from landing payload", async () => {
    const payload = await buildLandingPayload({
      getCompanyProfile: async () => null,
      getFocusAreas: async () => [
        { title: "Active", summary: "A", status: "active", sortOrder: 0 },
        { title: "Paused", summary: "P", status: "paused", sortOrder: 1 },
      ],
      getProjectsWithMetrics: async () => [
        {
          id: "1",
          name: "Active Project",
          summary: "A",
          status: "active",
          platforms: [],
          metrics: [],
        },
        {
          id: "2",
          name: "Archived Project",
          summary: "B",
          status: "archived",
          platforms: [],
          metrics: [],
        },
      ],
      getSocialChannels: async () => [
        {
          platform: "x",
          handle: "@x",
          url: "https://example.com",
          status: "active",
          sortOrder: 0,
        },
        {
          platform: "y",
          handle: "@y",
          url: "https://example.com",
          status: "planned",
          sortOrder: 1,
        },
      ],
      getSubscriptionCount: async () => 0,
    } as unknown as Parameters<typeof buildLandingPayload>[0]);

    expect(payload.focusAreas).toHaveLength(1);
    expect(payload.projects).toHaveLength(1);
    expect(payload.socialChannels).toHaveLength(1);
  });
});
