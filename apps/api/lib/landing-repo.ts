import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  companyProfile,
  focusArea,
  project,
  projectMetric,
  socialChannel,
  subscription,
  type DatabaseSchema,
} from "@repo/db";

export type LandingRepository = ReturnType<typeof createLandingRepository>;

export function createLandingRepository(
  db: PostgresJsDatabase<DatabaseSchema>,
) {
  return {
    async getCompanyProfile() {
      const [profile] = await db
        .select()
        .from(companyProfile)
        .orderBy(desc(companyProfile.updatedAt))
        .limit(1);
      return profile ?? null;
    },

    async getFocusAreas() {
      return db.select().from(focusArea).orderBy(asc(focusArea.sortOrder));
    },

    async getProjectsWithMetrics() {
      const projects = await db
        .select()
        .from(project)
        .orderBy(desc(project.updatedAt));

      if (projects.length === 0) {
        return [];
      }

      const metrics = await db
        .select()
        .from(projectMetric)
        .where(
          inArray(
            projectMetric.projectId,
            projects.map((item) => item.id),
          ),
        )
        .orderBy(desc(projectMetric.periodEnd));

      const metricsByProject = new Map<string, typeof metrics>();
      for (const metric of metrics) {
        const list = metricsByProject.get(metric.projectId) ?? [];
        list.push(metric);
        metricsByProject.set(metric.projectId, list);
      }

      return projects.map((item) => ({
        ...item,
        metrics:
          metricsByProject.get(item.id)?.map((metric) => ({
            ...metric,
            value: Number(metric.value),
          })) ?? [],
      }));
    },

    async getProjects() {
      return db.select().from(project).orderBy(desc(project.updatedAt));
    },

    async getProjectById(id: string) {
      const [row] = await db
        .select()
        .from(project)
        .where(eq(project.id, id))
        .limit(1);
      return row ?? null;
    },

    async getProjectMetrics(projectId: string) {
      const metrics = await db
        .select()
        .from(projectMetric)
        .where(eq(projectMetric.projectId, projectId))
        .orderBy(desc(projectMetric.periodEnd));

      return metrics.map((metric) => ({
        ...metric,
        value: Number(metric.value),
      }));
    },

    async getSocialChannels() {
      return db
        .select()
        .from(socialChannel)
        .orderBy(asc(socialChannel.sortOrder));
    },

    async createSubscription(email: string) {
      const [row] = await db
        .insert(subscription)
        .values({
          email,
          status: "active",
          source: "landing-page",
        })
        .onConflictDoNothing()
        .returning({ id: subscription.id });
      return row ? "created" : "exists";
    },

    async listSubscriptions() {
      return db
        .select()
        .from(subscription)
        .orderBy(desc(subscription.createdAt));
    },

    async getSubscriptionCount() {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(subscription);
      return row?.count ?? 0;
    },

    async upsertProject(input: {
      name: string;
      summary: string;
      status: string;
      platforms: string[];
    }) {
      const [row] = await db
        .insert(project)
        .values({
          name: input.name,
          summary: input.summary,
          status: input.status,
          platforms: input.platforms,
        })
        .onConflictDoUpdate({
          target: project.name,
          set: {
            summary: input.summary,
            status: input.status,
            platforms: input.platforms,
            updatedAt: new Date(),
          },
        })
        .returning({ id: project.id });

      return row;
    },

    async updateProjectById(input: {
      id: string;
      name: string;
      summary: string;
      status: string;
      platforms: string[];
    }) {
      const [row] = await db
        .update(project)
        .set({
          name: input.name,
          summary: input.summary,
          status: input.status,
          platforms: input.platforms,
          updatedAt: new Date(),
        })
        .where(eq(project.id, input.id))
        .returning({ id: project.id });

      return row;
    },

    async upsertMetrics(input: {
      projectId: string;
      metrics: {
        metricKey: string;
        metricLabel: string;
        value: number;
        unit: string;
        periodStart: Date;
        periodEnd: Date;
      }[];
    }) {
      if (input.metrics.length === 0) {
        return;
      }

      await db.insert(projectMetric).values(
        input.metrics.map((metric) => ({
          projectId: input.projectId,
          metricKey: metric.metricKey,
          metricLabel: metric.metricLabel,
          value: String(metric.value),
          unit: metric.unit,
          periodStart: metric.periodStart,
          periodEnd: metric.periodEnd,
          source: "api",
        })),
      );
    },

    async upsertFocusAreas(
      items: {
        title: string;
        summary: string;
        status: string;
        sortOrder: number;
      }[],
    ) {
      await db.transaction(async (tx) => {
        for (const item of items) {
          await tx
            .insert(focusArea)
            .values(item)
            .onConflictDoUpdate({
              target: focusArea.title,
              set: {
                summary: item.summary,
                status: item.status,
                sortOrder: item.sortOrder,
                updatedAt: new Date(),
              },
            });
        }
      });
    },

    async upsertSocialChannels(
      items: {
        platform: string;
        handle: string;
        url: string;
        status: string;
        sortOrder: number;
      }[],
    ) {
      await db.transaction(async (tx) => {
        for (const item of items) {
          await tx
            .insert(socialChannel)
            .values(item)
            .onConflictDoUpdate({
              target: socialChannel.platform,
              set: {
                handle: item.handle,
                url: item.url,
                status: item.status,
                sortOrder: item.sortOrder,
                updatedAt: new Date(),
              },
            });
        }
      });
    },

    async setCompanyProfile(input: {
      name: string;
      mission: string;
      vision: string;
      stage: string;
      founderBio: string;
    }) {
      const [existing] = await db.select().from(companyProfile).limit(1);

      if (existing) {
        await db
          .update(companyProfile)
          .set({ ...input, updatedAt: new Date() })
          .where(eq(companyProfile.id, existing.id));
        return existing.id;
      }

      const [row] = await db
        .insert(companyProfile)
        .values(input)
        .returning({ id: companyProfile.id });
      return row?.id ?? null;
    },
  };
}
