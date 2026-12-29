import { schema as Db, type DatabaseSchema } from "@repo/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

const ADMIN_ROLES = ["owner", "admin"] as const;

function parseMetadata(value: string | null) {
  if (!value) return null;
  try {
    return JSON.parse(value) as { description?: string };
  } catch {
    return null;
  }
}

function buildSlugBase(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

async function ensureUniqueSlug(
  db: PostgresJsDatabase<DatabaseSchema>,
  base: string,
) {
  let slug = base || "org";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const [existing] = await db
      .select({ id: Db.organization.id })
      .from(Db.organization)
      .where(eq(Db.organization.slug, slug))
      .limit(1);
    if (!existing) return slug;
    slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
  }
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}

export type OrganizationRepository = ReturnType<
  typeof createOrganizationRepository
>;

export function createOrganizationRepository(
  db: PostgresJsDatabase<DatabaseSchema>,
) {
  return {
    async listByUser(userId: string) {
      const rows = await db
        .select({
          id: Db.organization.id,
          name: Db.organization.name,
          slug: Db.organization.slug,
          metadata: Db.organization.metadata,
          createdAt: Db.organization.createdAt,
          role: Db.member.role,
        })
        .from(Db.member)
        .innerJoin(
          Db.organization,
          eq(Db.member.organizationId, Db.organization.id),
        )
        .where(eq(Db.member.userId, userId))
        .orderBy(desc(Db.organization.createdAt));

      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: parseMetadata(row.metadata)?.description ?? null,
        role: row.role,
        createdAt: row.createdAt,
      }));
    },

    async createOrganization(input: {
      name: string;
      description?: string;
      ownerId: string;
    }) {
      const slugBase = buildSlugBase(input.name);
      const slug = await ensureUniqueSlug(db, slugBase);
      const metadata = input.description
        ? JSON.stringify({ description: input.description })
        : null;

      const [org] = await db
        .insert(Db.organization)
        .values({
          name: input.name,
          slug,
          metadata,
        })
        .returning({ id: Db.organization.id });

      await db.insert(Db.member).values({
        userId: input.ownerId,
        organizationId: org.id,
        role: "owner",
      });

      return {
        id: org.id,
        name: input.name,
        slug,
        description: input.description ?? null,
      };
    },

    async updateOrganization(input: {
      id: string;
      name?: string;
      description?: string;
    }) {
      const metadata =
        input.description !== undefined
          ? JSON.stringify({ description: input.description })
          : undefined;

      const [row] = await db
        .update(Db.organization)
        .set({
          name: input.name,
          metadata,
          updatedAt: new Date(),
        })
        .where(eq(Db.organization.id, input.id))
        .returning({
          id: Db.organization.id,
          name: Db.organization.name,
          slug: Db.organization.slug,
          metadata: Db.organization.metadata,
        });

      if (!row) return null;

      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: parseMetadata(row.metadata)?.description ?? null,
      };
    },

    async deleteOrganization(id: string) {
      await db.delete(Db.organization).where(eq(Db.organization.id, id));
      return { id };
    },

    async listMembers(organizationId: string) {
      const rows = await db
        .select({
          id: Db.member.id,
          userId: Db.member.userId,
          role: Db.member.role,
          email: Db.user.email,
          name: Db.user.name,
        })
        .from(Db.member)
        .innerJoin(Db.user, eq(Db.member.userId, Db.user.id))
        .where(eq(Db.member.organizationId, organizationId))
        .orderBy(desc(Db.member.createdAt));

      return rows;
    },

    async getMemberRole(input: { userId: string; organizationId: string }) {
      const [row] = await db
        .select({ role: Db.member.role })
        .from(Db.member)
        .where(
          and(
            eq(Db.member.userId, input.userId),
            eq(Db.member.organizationId, input.organizationId),
          ),
        )
        .limit(1);
      return row?.role ?? null;
    },

    async requireAdmin(input: { userId: string; organizationId: string }) {
      const [row] = await db
        .select({ role: Db.member.role })
        .from(Db.member)
        .where(
          and(
            eq(Db.member.userId, input.userId),
            eq(Db.member.organizationId, input.organizationId),
            inArray(Db.member.role, ADMIN_ROLES),
          ),
        )
        .limit(1);
      return row?.role ?? null;
    },

    async setMemberRole(input: {
      organizationId: string;
      memberId: string;
      role: "owner" | "admin" | "member";
    }) {
      const [row] = await db
        .update(Db.member)
        .set({ role: input.role, updatedAt: new Date() })
        .where(
          and(
            eq(Db.member.id, input.memberId),
            eq(Db.member.organizationId, input.organizationId),
          ),
        )
        .returning({ id: Db.member.id, role: Db.member.role });
      return row ?? null;
    },

    async createInvitation(input: {
      organizationId: string;
      email: string;
      role: "admin" | "member";
      inviterId: string;
    }) {
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);
      const [row] = await db
        .insert(Db.invitation)
        .values({
          email: input.email,
          inviterId: input.inviterId,
          organizationId: input.organizationId,
          role: input.role,
          status: "pending",
          expiresAt,
        })
        .returning({ id: Db.invitation.id });

      return row;
    },

    async setActiveOrganization(input: {
      sessionId?: string;
      sessionToken?: string;
      organizationId: string;
    }) {
      if (!input.sessionId && !input.sessionToken) {
        return null;
      }

      const query = input.sessionId
        ? eq(Db.session.id, input.sessionId)
        : eq(Db.session.token, input.sessionToken ?? "");

      const [row] = await db
        .update(Db.session)
        .set({
          activeOrganizationId: input.organizationId,
          updatedAt: new Date(),
        })
        .where(query)
        .returning({
          id: Db.session.id,
          activeOrganizationId: Db.session.activeOrganizationId,
        });

      return row ?? null;
    },
  };
}
