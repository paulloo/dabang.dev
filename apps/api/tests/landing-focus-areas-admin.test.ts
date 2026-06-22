import { describe, expect, it, vi } from "vitest";
import {
  handleFocusAreasList,
  handleFocusAreasUpsert,
} from "../routers/landing-admin.js";

describe("landing admin focus areas", () => {
  it("returns 400 for invalid payload", async () => {
    const repo = {
      upsertFocusAreas: vi.fn(),
    } as unknown as Parameters<typeof handleFocusAreasUpsert>[0];
    const result = await handleFocusAreasUpsert(repo, { focusAreas: [{}] });

    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: "Invalid request body" });
  });

  it("upserts focus areas for valid payload", async () => {
    const repo = {
      upsertFocusAreas: vi.fn().mockResolvedValue(undefined),
    } as unknown as Parameters<typeof handleFocusAreasUpsert>[0];
    const result = await handleFocusAreasUpsert(repo, {
      focusAreas: [
        {
          title: "AI",
          summary: "Automation",
          status: "active",
          sortOrder: 0,
        },
      ],
    });

    expect(result.status).toBe(200);
    expect(repo.upsertFocusAreas).toHaveBeenCalledTimes(1);
  });

  it("lists focus areas in order", async () => {
    const repo = {
      getFocusAreas: vi
        .fn()
        .mockResolvedValue([
          {
            title: "AI",
            summary: "Automation",
            status: "active",
            sortOrder: 0,
          },
        ]),
    } as unknown as Parameters<typeof handleFocusAreasUpsert>[0];
    const result = await handleFocusAreasList(repo);

    expect(result.status).toBe(200);
    expect(result.body?.[0]?.title).toBe("AI");
  });
});
