import { describe, expect, it, vi } from "vitest";
import {
  handleProjectArchive,
  handleProjectCreate,
  handleProjectUpdate,
  handleProjectsList,
} from "../routers/landing-admin.js";

describe("landing admin projects", () => {
  it("returns 400 for invalid create payload", async () => {
    const repo = {
      upsertProject: vi.fn(),
    } as unknown as Parameters<typeof handleProjectCreate>[0];
    const result = await handleProjectCreate(repo, { name: "" });

    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: "Invalid request body" });
  });

  it("creates project with valid payload", async () => {
    const repo = {
      upsertProject: vi.fn().mockResolvedValue({ id: "1" }),
    } as unknown as Parameters<typeof handleProjectCreate>[0];
    const result = await handleProjectCreate(repo, {
      name: "Project",
      summary: "Summary",
      status: "active",
      platforms: ["web"],
    });

    expect(result.status).toBe(200);
    expect(repo.upsertProject).toHaveBeenCalledTimes(1);
  });

  it("updates project by id", async () => {
    const repo = {
      updateProjectById: vi.fn().mockResolvedValue({ id: "1" }),
    } as unknown as Parameters<typeof handleProjectCreate>[0];
    const result = await handleProjectUpdate(repo, "1", {
      name: "Project",
      summary: "Summary",
      status: "paused",
      platforms: [],
    });

    expect(result.status).toBe(200);
    expect(repo.updateProjectById).toHaveBeenCalledTimes(1);
  });

  it("returns 404 when project is missing", async () => {
    const repo = {
      updateProjectById: vi.fn().mockResolvedValue(null),
    } as unknown as Parameters<typeof handleProjectCreate>[0];
    const result = await handleProjectUpdate(repo, "missing", {
      name: "Project",
      summary: "Summary",
      status: "active",
      platforms: [],
    });

    expect(result.status).toBe(404);
  });

  it("archives project by setting status", async () => {
    const repo = {
      getProjectById: vi.fn().mockResolvedValue({
        id: "1",
        name: "Project",
        summary: "Summary",
        status: "active",
        platforms: [],
      }),
      updateProjectById: vi.fn().mockResolvedValue({ id: "1" }),
    } as unknown as Parameters<typeof handleProjectCreate>[0];

    const result = await handleProjectArchive(repo, "1");

    expect(result.status).toBe(204);
    expect(repo.updateProjectById).toHaveBeenCalledTimes(1);
  });

  it("lists projects with metrics", async () => {
    const repo = {
      getProjectsWithMetrics: vi.fn().mockResolvedValue([
        {
          id: "1",
          name: "Project",
          summary: "Summary",
          status: "active",
          platforms: [],
          metrics: [],
        },
      ]),
    } as unknown as Parameters<typeof handleProjectCreate>[0];

    const result = await handleProjectsList(repo);

    expect(result.status).toBe(200);
    expect(result.body?.[0]?.name).toBe("Project");
  });
});
