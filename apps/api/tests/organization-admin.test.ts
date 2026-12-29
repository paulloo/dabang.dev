import { describe, expect, it, vi } from "vitest";
import {
  handleOrganizationCreate,
  handleOrganizationInvite,
  handleOrganizationList,
  handleOrganizationSetActive,
  handleOrganizationSetRole,
} from "../routers/organization.js";

describe("organization admin handlers", () => {
  it("lists organizations for user", async () => {
    const repo = {
      listByUser: vi.fn().mockResolvedValue([{ id: "org1" }]),
    } as unknown as Parameters<typeof handleOrganizationCreate>[0]["repo"];

    const result = await handleOrganizationList({
      repo,
      userId: "user1",
      activeOrganizationId: "org1",
    });

    expect(result.status).toBe(200);
    expect(
      (result.body as { organizations: unknown[] }).organizations,
    ).toHaveLength(1);
  });

  it("creates organization", async () => {
    const repo = {
      createOrganization: vi.fn().mockResolvedValue({ id: "org1" }),
    } as unknown as Parameters<typeof handleOrganizationCreate>[0]["repo"];

    const result = await handleOrganizationCreate({
      repo,
      userId: "user1",
      name: "Org",
    });

    expect(result.status).toBe(200);
    expect(repo.createOrganization).toHaveBeenCalledTimes(1);
  });

  it("blocks invite without admin role", async () => {
    const repo = {
      requireAdmin: vi.fn().mockResolvedValue(null),
      listMembers: vi.fn().mockResolvedValue([]),
    } as unknown as Parameters<typeof handleOrganizationCreate>[0]["repo"];

    const result = await handleOrganizationInvite({
      repo,
      userId: "user1",
      organizationId: "org1",
      email: "test@example.com",
      role: "member",
    });

    expect(result.status).toBe(403);
  });

  it("sets member role with admin access", async () => {
    const repo = {
      getMemberRole: vi.fn().mockResolvedValue("owner"),
      setMemberRole: vi
        .fn()
        .mockResolvedValue({ id: "member1", role: "admin" }),
    } as unknown as Parameters<typeof handleOrganizationCreate>[0]["repo"];

    const result = await handleOrganizationSetRole({
      repo,
      userId: "user1",
      organizationId: "org1",
      memberId: "member1",
      role: "admin",
    });

    expect(result.status).toBe(200);
    expect(repo.setMemberRole).toHaveBeenCalledWith({
      organizationId: "org1",
      memberId: "member1",
      role: "admin",
    });
  });

  it("sets active organization for session", async () => {
    const repo = {
      getMemberRole: vi.fn().mockResolvedValue("member"),
      setActiveOrganization: vi.fn().mockResolvedValue({
        id: "session1",
        activeOrganizationId: "org1",
      }),
    } as unknown as Parameters<typeof handleOrganizationCreate>[0]["repo"];

    const result = await handleOrganizationSetActive({
      repo,
      userId: "user1",
      sessionId: "session1",
      organizationId: "org1",
    });

    expect(result.status).toBe(200);
  });
});
