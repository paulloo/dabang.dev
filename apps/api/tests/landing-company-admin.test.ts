import { describe, expect, it, vi } from "vitest";
import {
  handleCompanyProfileGet,
  handleCompanyProfileUpsert,
} from "../routers/landing-admin.js";

describe("landing admin company profile", () => {
  it("returns 400 for invalid payload", async () => {
    const repo = {
      setCompanyProfile: vi.fn(),
    } as unknown as Parameters<typeof handleCompanyProfileUpsert>[0];
    const result = await handleCompanyProfileUpsert(repo, { name: "" });

    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: "Invalid request body" });
  });

  it("upserts company profile for valid payload", async () => {
    const repo = {
      setCompanyProfile: vi.fn().mockResolvedValue("id"),
    } as unknown as Parameters<typeof handleCompanyProfileUpsert>[0];
    const result = await handleCompanyProfileUpsert(repo, {
      name: "Dabang.dev",
      mission: "Build",
      vision: "Grow",
      stage: "active",
      founderBio: "Founder",
    });

    expect(result.status).toBe(200);
    expect(repo.setCompanyProfile).toHaveBeenCalledTimes(1);
  });

  it("returns company profile payload when available", async () => {
    const repo = {
      getCompanyProfile: vi.fn().mockResolvedValue({
        name: "Dabang.dev",
        mission: "Build",
        vision: "Grow",
        stage: "active",
        founderBio: "Founder",
      }),
    } as unknown as Parameters<typeof handleCompanyProfileUpsert>[0];

    const result = await handleCompanyProfileGet(repo);

    expect(result.status).toBe(200);
    expect(result.body?.name).toBe("Dabang.dev");
  });
});
