import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createOrganizationRepository } from "../lib/organization-repo.js";
import { protectedProcedure, router } from "../lib/trpc.js";

type OrganizationHandlerResult<T> = {
  status: number;
  body: T | { error: string };
};

export async function handleOrganizationList(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  activeOrganizationId?: string | null;
}): Promise<
  OrganizationHandlerResult<{
    organizations: unknown[];
    activeOrganizationId: string | null;
  }>
> {
  const organizations = await params.repo.listByUser(params.userId);
  return {
    status: 200,
    body: {
      organizations,
      activeOrganizationId: params.activeOrganizationId ?? null,
    },
  };
}

async function requireAdminRole(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  organizationId: string;
}) {
  const role = await params.repo.requireAdmin({
    userId: params.userId,
    organizationId: params.organizationId,
  });
  return role;
}

async function requireOwnerRole(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  organizationId: string;
}) {
  const role = await params.repo.getMemberRole({
    userId: params.userId,
    organizationId: params.organizationId,
  });
  return role === "owner";
}

export async function handleOrganizationCreate(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  name: string;
  description?: string;
}): Promise<OrganizationHandlerResult<unknown>> {
  const organization = await params.repo.createOrganization({
    name: params.name,
    description: params.description,
    ownerId: params.userId,
  });
  return { status: 200, body: organization };
}

export async function handleOrganizationUpdate(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  id: string;
  name?: string;
  description?: string;
}): Promise<OrganizationHandlerResult<unknown>> {
  const role = await requireAdminRole({
    repo: params.repo,
    userId: params.userId,
    organizationId: params.id,
  });
  if (!role) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const updated = await params.repo.updateOrganization({
    id: params.id,
    name: params.name,
    description: params.description,
  });

  if (!updated) {
    return { status: 404, body: { error: "Organization not found" } };
  }

  return { status: 200, body: updated };
}

export async function handleOrganizationDelete(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  id: string;
}): Promise<OrganizationHandlerResult<unknown>> {
  const isOwner = await requireOwnerRole({
    repo: params.repo,
    userId: params.userId,
    organizationId: params.id,
  });
  if (!isOwner) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const deleted = await params.repo.deleteOrganization(params.id);
  return { status: 200, body: deleted };
}

export async function handleOrganizationMembers(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  organizationId: string;
}): Promise<OrganizationHandlerResult<unknown>> {
  const role = await requireAdminRole({
    repo: params.repo,
    userId: params.userId,
    organizationId: params.organizationId,
  });
  if (!role) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const members = await params.repo.listMembers(params.organizationId);
  return { status: 200, body: { members } };
}

export async function handleOrganizationInvite(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  organizationId: string;
  email: string;
  role: "admin" | "member";
}): Promise<OrganizationHandlerResult<unknown>> {
  const role = await requireAdminRole({
    repo: params.repo,
    userId: params.userId,
    organizationId: params.organizationId,
  });
  if (!role) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const existing = await params.repo.listMembers(params.organizationId);
  if (existing.some((member) => member.email === params.email)) {
    return { status: 409, body: { error: "Member already exists" } };
  }

  const invite = await params.repo.createInvitation({
    organizationId: params.organizationId,
    email: params.email,
    role: params.role,
    inviterId: params.userId,
  });
  return { status: 200, body: invite };
}

export async function handleOrganizationSetRole(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  organizationId: string;
  memberId: string;
  role: "owner" | "admin" | "member";
}): Promise<OrganizationHandlerResult<unknown>> {
  const isOwner = await requireOwnerRole({
    repo: params.repo,
    userId: params.userId,
    organizationId: params.organizationId,
  });
  if (!isOwner) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const updated = await params.repo.setMemberRole({
    organizationId: params.organizationId,
    memberId: params.memberId,
    role: params.role,
  });
  if (!updated) {
    return { status: 404, body: { error: "Member not found" } };
  }

  return { status: 200, body: updated };
}

export async function handleOrganizationSetActive(params: {
  repo: ReturnType<typeof createOrganizationRepository>;
  userId: string;
  sessionId?: string;
  sessionToken?: string;
  organizationId: string;
}): Promise<OrganizationHandlerResult<unknown>> {
  const role = await params.repo.getMemberRole({
    userId: params.userId,
    organizationId: params.organizationId,
  });
  if (!role) {
    return { status: 403, body: { error: "Forbidden" } };
  }

  const updated = await params.repo.setActiveOrganization({
    sessionId: params.sessionId,
    sessionToken: params.sessionToken,
    organizationId: params.organizationId,
  });

  if (!updated) {
    return { status: 400, body: { error: "Unable to update session" } };
  }

  return { status: 200, body: updated };
}

export const organizationRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const repo = createOrganizationRepository(ctx.db);
    const result = await handleOrganizationList({
      repo,
      userId: ctx.user.id,
      activeOrganizationId:
        (ctx.session as { activeOrganizationId?: string | null } | null)
          ?.activeOrganizationId ?? null,
    });
    return result.body;
  }),

  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        description: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const repo = createOrganizationRepository(ctx.db);
      const result = await handleOrganizationCreate({
        repo,
        userId: ctx.user.id,
        name: input.name,
        description: input.description,
      });
      return result.body;
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        name: z.string().min(1).optional(),
        description: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const repo = createOrganizationRepository(ctx.db);
      const result = await handleOrganizationUpdate({
        repo,
        userId: ctx.user.id,
        id: input.id,
        name: input.name,
        description: input.description,
      });
      if (result.status >= 400) {
        throw new TRPCError({
          code: result.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
          message: (result.body as { error: string }).error,
        });
      }
      return result.body;
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const repo = createOrganizationRepository(ctx.db);
      const result = await handleOrganizationDelete({
        repo,
        userId: ctx.user.id,
        id: input.id,
      });
      if (result.status >= 400) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: (result.body as { error: string }).error,
        });
      }
      return result.body;
    }),

  members: protectedProcedure
    .input(z.object({ organizationId: z.string() }))
    .query(async ({ input, ctx }) => {
      const repo = createOrganizationRepository(ctx.db);
      const result = await handleOrganizationMembers({
        repo,
        userId: ctx.user.id,
        organizationId: input.organizationId,
      });
      if (result.status >= 400) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: (result.body as { error: string }).error,
        });
      }
      return result.body;
    }),

  invite: protectedProcedure
    .input(
      z.object({
        organizationId: z.string(),
        email: z.email({ error: "Invalid email address" }),
        role: z.enum(["admin", "member"]).default("member"),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const repo = createOrganizationRepository(ctx.db);
      const result = await handleOrganizationInvite({
        repo,
        userId: ctx.user.id,
        organizationId: input.organizationId,
        email: input.email,
        role: input.role,
      });
      if (result.status >= 400) {
        throw new TRPCError({
          code: result.status === 409 ? "CONFLICT" : "FORBIDDEN",
          message: (result.body as { error: string }).error,
        });
      }
      return result.body;
    }),

  setRole: protectedProcedure
    .input(
      z.object({
        organizationId: z.string(),
        memberId: z.string(),
        role: z.enum(["owner", "admin", "member"]),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const repo = createOrganizationRepository(ctx.db);
      const result = await handleOrganizationSetRole({
        repo,
        userId: ctx.user.id,
        organizationId: input.organizationId,
        memberId: input.memberId,
        role: input.role,
      });
      if (result.status >= 400) {
        throw new TRPCError({
          code: result.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
          message: (result.body as { error: string }).error,
        });
      }
      return result.body;
    }),

  setActive: protectedProcedure
    .input(z.object({ organizationId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const session = ctx.session as { id?: string; token?: string } | null;
      const repo = createOrganizationRepository(ctx.db);
      const result = await handleOrganizationSetActive({
        repo,
        userId: ctx.user.id,
        organizationId: input.organizationId,
        sessionId: session?.id,
        sessionToken: session?.token,
      });
      if (result.status >= 400) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: (result.body as { error: string }).error,
        });
      }
      return result.body;
    }),
});
