import { trpcClient } from "./trpc";

export type OrganizationSummary = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  role: "owner" | "admin" | "member";
  createdAt: string | Date;
};

export type OrganizationMember = {
  id: string;
  userId: string;
  role: "owner" | "admin" | "member";
  email: string;
  name: string;
};

export async function listOrganizations(): Promise<{
  activeOrganizationId: string | null;
  organizations: OrganizationSummary[];
}> {
  const result = await trpcClient.organization.list.query();
  if ("error" in result) {
    throw new Error(result.error);
  }
  return {
    activeOrganizationId: result.activeOrganizationId,
    organizations: result.organizations as OrganizationSummary[],
  };
}

export async function createOrganization(input: {
  name: string;
  description?: string;
}) {
  return trpcClient.organization.create.mutate(input);
}

export async function updateOrganization(input: {
  id: string;
  name?: string;
  description?: string;
}) {
  return trpcClient.organization.update.mutate(input);
}

export async function deleteOrganization(input: { id: string }) {
  return trpcClient.organization.delete.mutate(input);
}

export async function listOrganizationMembers(input: {
  organizationId: string;
}): Promise<{ members: OrganizationMember[] }> {
  const result = await trpcClient.organization.members.query(input);
  if (result && typeof result === "object" && "error" in result) {
    throw new Error(String((result as { error: string }).error));
  }
  const members = (result as { members?: unknown }).members;
  return { members: (members ?? []) as OrganizationMember[] };
}

export async function inviteOrganizationMember(input: {
  organizationId: string;
  email: string;
  role: "admin" | "member";
}) {
  return trpcClient.organization.invite.mutate(input);
}

export async function setOrganizationMemberRole(input: {
  organizationId: string;
  memberId: string;
  role: "owner" | "admin" | "member";
}) {
  return trpcClient.organization.setRole.mutate(input);
}

export async function setActiveOrganization(input: { organizationId: string }) {
  return trpcClient.organization.setActive.mutate(input);
}
