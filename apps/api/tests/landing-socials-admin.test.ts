import { describe, expect, it, vi } from "vitest";
import {
  handleSocialChannelsList,
  handleSocialChannelsUpsert,
} from "../routers/landing-admin.js";

describe("landing admin social channels", () => {
  it("returns 400 for invalid payload", async () => {
    const repo = {
      upsertSocialChannels: vi.fn(),
    } as unknown as Parameters<typeof handleSocialChannelsUpsert>[0];
    const result = await handleSocialChannelsUpsert(repo, {
      socialChannels: [{ platform: "x" }],
    });

    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: "Invalid request body" });
  });

  it("upserts social channels for valid payload", async () => {
    const repo = {
      upsertSocialChannels: vi.fn().mockResolvedValue(undefined),
    } as unknown as Parameters<typeof handleSocialChannelsUpsert>[0];
    const result = await handleSocialChannelsUpsert(repo, {
      socialChannels: [
        {
          platform: "x",
          handle: "@dabang",
          url: "https://example.com",
          status: "active",
          sortOrder: 0,
        },
      ],
    });

    expect(result.status).toBe(200);
    expect(repo.upsertSocialChannels).toHaveBeenCalledTimes(1);
  });

  it("lists social channels", async () => {
    const repo = {
      getSocialChannels: vi.fn().mockResolvedValue([
        {
          platform: "x",
          handle: "@dabang",
          url: "https://example.com",
          status: "active",
          sortOrder: 0,
        },
      ]),
    } as unknown as Parameters<typeof handleSocialChannelsUpsert>[0];
    const result = await handleSocialChannelsList(repo);

    expect(result.status).toBe(200);
    expect(result.body?.[0]?.platform).toBe("x");
  });
});
