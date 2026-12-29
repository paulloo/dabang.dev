import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { requireSuperAdmin } from "../lib/admin-auth.js";
import type { AppContext } from "../lib/context.js";
import { createLandingRepository } from "../lib/landing-repo.js";

const projectStatusSchema = z.enum(["active", "paused", "concept", "archived"]);

const projectSchema = z.object({
  name: z.string().min(1),
  summary: z.string().default(""),
  status: projectStatusSchema,
  platforms: z.array(z.string()).default([]),
});

const validDateString = z
  .string()
  .min(1)
  .refine((value) => Number.isFinite(Date.parse(value)), {
    message: "Invalid date string",
  });

const metricsSchema = z.object({
  metricKey: z.string().min(1),
  metricLabel: z.string().min(1),
  value: z.number(),
  unit: z.string().min(1),
  periodStart: validDateString,
  periodEnd: validDateString,
});

const metricsBatchSchema = z.object({
  projectId: z.string().min(1),
  metrics: z.array(metricsSchema),
});

const focusAreaSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  status: z.enum(["active", "paused", "concept"]),
  sortOrder: z.number().int().optional(),
});

const focusAreasSchema = z.object({
  focusAreas: z.array(focusAreaSchema),
});

const httpUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "https:" || protocol === "http:";
    } catch {
      return false;
    }
  }, "URL must use http or https");

const socialChannelSchema = z.object({
  platform: z.string().min(1),
  handle: z.string().min(1),
  url: httpUrlSchema,
  status: z.enum(["active", "planned"]),
  sortOrder: z.number().int().optional(),
});

const socialChannelsSchema = z.object({
  socialChannels: z.array(socialChannelSchema),
});

const companyProfileSchema = z.object({
  name: z.string().min(1),
  mission: z.string().min(1),
  vision: z.string().min(1),
  stage: z.string().min(1),
  founderBio: z.string().min(1),
});

const invalidRequestBody = {
  status: 400,
  body: { error: "Invalid request body" },
};

export async function handleCompanyProfileGet(
  repo: ReturnType<typeof createLandingRepository>,
) {
  const profile = await repo.getCompanyProfile();
  return { status: 200, body: profile };
}

export async function handleCompanyProfileUpsert(
  repo: ReturnType<typeof createLandingRepository>,
  body: unknown,
) {
  const parsed = companyProfileSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequestBody;
  }

  await repo.setCompanyProfile(parsed.data);
  return { status: 200, body: { status: "ok" } };
}

export async function handleFocusAreasList(
  repo: ReturnType<typeof createLandingRepository>,
) {
  const focusAreas = await repo.getFocusAreas();
  return { status: 200, body: focusAreas };
}

export async function handleFocusAreasUpsert(
  repo: ReturnType<typeof createLandingRepository>,
  body: unknown,
) {
  const parsed = focusAreasSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequestBody;
  }

  await repo.upsertFocusAreas(
    parsed.data.focusAreas.map((item, index) => ({
      title: item.title,
      summary: item.summary,
      status: item.status,
      sortOrder: item.sortOrder ?? index,
    })),
  );

  return { status: 200, body: { status: "ok" } };
}

export async function handleSocialChannelsList(
  repo: ReturnType<typeof createLandingRepository>,
) {
  const channels = await repo.getSocialChannels();
  return { status: 200, body: channels };
}

export async function handleSocialChannelsUpsert(
  repo: ReturnType<typeof createLandingRepository>,
  body: unknown,
) {
  const parsed = socialChannelsSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequestBody;
  }

  await repo.upsertSocialChannels(
    parsed.data.socialChannels.map((item, index) => ({
      platform: item.platform,
      handle: item.handle,
      url: item.url,
      status: item.status,
      sortOrder: item.sortOrder ?? index,
    })),
  );

  return { status: 200, body: { status: "ok" } };
}

export async function handleProjectsList(
  repo: ReturnType<typeof createLandingRepository>,
) {
  const projects = await repo.getProjectsWithMetrics();
  return { status: 200, body: projects };
}

export async function handleProjectCreate(
  repo: ReturnType<typeof createLandingRepository>,
  body: unknown,
) {
  const parsed = projectSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequestBody;
  }

  await repo.upsertProject(parsed.data);
  return { status: 200, body: { status: "ok" } };
}

export async function handleProjectUpdate(
  repo: ReturnType<typeof createLandingRepository>,
  projectId: string,
  body: unknown,
) {
  const parsed = projectSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequestBody;
  }

  const updated = await repo.updateProjectById({
    id: projectId,
    name: parsed.data.name,
    summary: parsed.data.summary,
    status: parsed.data.status,
    platforms: parsed.data.platforms,
  });

  if (!updated) {
    return { status: 404, body: { error: "Project not found" } };
  }

  return { status: 200, body: { status: "ok" } };
}

export async function handleProjectArchive(
  repo: ReturnType<typeof createLandingRepository>,
  projectId: string,
) {
  const existing = await repo.getProjectById(projectId);
  if (!existing) {
    return { status: 404, body: { error: "Project not found" } };
  }

  await repo.updateProjectById({
    id: projectId,
    name: existing.name,
    summary: existing.summary,
    status: "paused",
    platforms: existing.platforms,
  });

  return { status: 204, body: null };
}

export async function handleProjectMetricsList(
  repo: ReturnType<typeof createLandingRepository>,
  projectId: string,
) {
  const metrics = await repo.getProjectMetrics(projectId);
  return { status: 200, body: metrics };
}

export async function handleMetricsUpsert(
  repo: ReturnType<typeof createLandingRepository>,
  body: unknown,
) {
  const parsed = metricsBatchSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequestBody;
  }

  await repo.upsertMetrics({
    projectId: parsed.data.projectId,
    metrics: parsed.data.metrics.map((metric) => ({
      metricKey: metric.metricKey,
      metricLabel: metric.metricLabel,
      value: metric.value,
      unit: metric.unit,
      periodStart: new Date(metric.periodStart),
      periodEnd: new Date(metric.periodEnd),
    })),
  });

  return { status: 200, body: { status: "ok" } };
}

export async function handleSubscriptionsList(
  repo: ReturnType<typeof createLandingRepository>,
) {
  const subscriptions = await repo.listSubscriptions();
  return { status: 200, body: subscriptions };
}

export const landingAdminRouter = new Hono<AppContext>();

landingAdminRouter.use("/admin/*", requireSuperAdmin);

landingAdminRouter.get("/admin/landing-access", async (c) => {
  return c.json({ allowed: true });
});

landingAdminRouter.get("/admin/super-admin/status", async (c) => {
  const user = c.get("user");
  const session = c.get("session");
  return c.json({
    allowed: true,
    email: user?.email ?? null,
    userId: user?.id ?? null,
    activeOrganizationId:
      (session as { activeOrganizationId?: string | null } | null | undefined)
        ?.activeOrganizationId ?? null,
  });
});

landingAdminRouter.get("/admin/company-profile", async (c) => {
  const repo = createLandingRepository(c.get("db"));
  const result = await handleCompanyProfileGet(repo);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.put("/admin/company-profile", async (c) => {
  const body = await c.req.json().catch(() => null);
  const repo = createLandingRepository(c.get("db"));
  const result = await handleCompanyProfileUpsert(repo, body);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.get("/admin/focus-areas", async (c) => {
  const repo = createLandingRepository(c.get("db"));
  const result = await handleFocusAreasList(repo);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.put("/admin/focus-areas", async (c) => {
  const body = await c.req.json().catch(() => null);
  const repo = createLandingRepository(c.get("db"));
  const result = await handleFocusAreasUpsert(repo, body);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.get("/admin/social-channels", async (c) => {
  const repo = createLandingRepository(c.get("db"));
  const result = await handleSocialChannelsList(repo);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.put("/admin/social-channels", async (c) => {
  const body = await c.req.json().catch(() => null);
  const repo = createLandingRepository(c.get("db"));
  const result = await handleSocialChannelsUpsert(repo, body);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.get("/admin/projects", async (c) => {
  const repo = createLandingRepository(c.get("db"));
  const result = await handleProjectsList(repo);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.post("/admin/projects", async (c) => {
  const body = await c.req.json().catch(() => null);
  const repo = createLandingRepository(c.get("db"));
  const result = await handleProjectCreate(repo, body);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.put("/admin/projects/:projectId", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { projectId } = c.req.param();
  const repo = createLandingRepository(c.get("db"));
  const result = await handleProjectUpdate(repo, projectId, body);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.delete("/admin/projects/:projectId", async (c) => {
  const { projectId } = c.req.param();
  const repo = createLandingRepository(c.get("db"));
  const result = await handleProjectArchive(repo, projectId);
  if (result.status === 204) {
    return c.body(null, 204);
  }
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.get("/admin/projects/:projectId/metrics", async (c) => {
  const { projectId } = c.req.param();
  const repo = createLandingRepository(c.get("db"));
  const result = await handleProjectMetricsList(repo, projectId);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.post("/admin/metrics", async (c) => {
  const body = await c.req.json().catch(() => null);
  const repo = createLandingRepository(c.get("db"));
  const result = await handleMetricsUpsert(repo, body);
  return c.json(result.body, result.status as ContentfulStatusCode);
});

landingAdminRouter.get("/admin/subscriptions", async (c) => {
  const repo = createLandingRepository(c.get("db"));
  const result = await handleSubscriptionsList(repo);
  return c.json(result.body, result.status as ContentfulStatusCode);
});
