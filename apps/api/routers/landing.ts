import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import type { AppContext } from "../lib/context.js";
import { createLandingRepository } from "../lib/landing-repo.js";

export type LandingPayload = Awaited<ReturnType<typeof buildLandingPayload>>;

export async function buildLandingPayload(
  repo: ReturnType<typeof createLandingRepository>,
) {
  const [
    companyProfile,
    focusAreas,
    projects,
    socialChannels,
    subscriptionCount,
  ] = await Promise.all([
    repo.getCompanyProfile(),
    repo.getFocusAreas(),
    repo.getProjectsWithMetrics(),
    repo.getSocialChannels(),
    repo.getSubscriptionCount(),
  ]);

  const visibleFocusAreas = focusAreas.filter(
    (area) => area.status !== "paused",
  );
  const visibleProjects = projects.filter(
    (item) => item.status !== "paused" && item.status !== "archived",
  );
  const visibleSocialChannels = socialChannels.filter(
    (channel) => channel.status === "active",
  );

  return {
    companyProfile: companyProfile ?? {
      name: "Dabang.dev",
      mission: "",
      vision: "",
      stage: "exploration",
      founderBio: "",
    },
    focusAreas: visibleFocusAreas.map((area) => ({
      title: area.title,
      summary: area.summary,
      status: area.status,
    })),
    projects: visibleProjects.map((item) => ({
      name: item.name,
      summary: item.summary,
      status: item.status,
      platforms: item.platforms,
      metrics: item.metrics.map((metric) => ({
        metricKey: metric.metricKey,
        metricLabel: metric.metricLabel,
        value: Number(metric.value),
        unit: metric.unit,
        periodStart:
          metric.periodStart instanceof Date
            ? metric.periodStart.toISOString().slice(0, 10)
            : String(metric.periodStart),
        periodEnd:
          metric.periodEnd instanceof Date
            ? metric.periodEnd.toISOString().slice(0, 10)
            : String(metric.periodEnd),
      })),
    })),
    socialChannels: visibleSocialChannels.map((channel) => ({
      platform: channel.platform,
      handle: channel.handle,
      url: channel.url,
      status: channel.status,
    })),
    subscriptionCount,
  };
}

export async function createSubscriptionResult(
  repo: ReturnType<typeof createLandingRepository>,
  email: string,
) {
  const result = await repo.createSubscription(email);
  if (result === "exists") {
    return { status: 409, body: { error: "Subscription already exists" } };
  }
  return { status: 201, body: { status: "subscribed" } };
}

const subscriptionSchema = z.object({
  email: z.string().email(),
});

export const landingRouter = new Hono<AppContext>();

landingRouter.get("/public/landing", async (c) => {
  const repo = createLandingRepository(c.get("db"));
  const payload = await buildLandingPayload(repo);
  return c.json(payload);
});

landingRouter.post("/public/subscriptions", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = subscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid request body" }, 400);
  }

  const repo = createLandingRepository(c.get("db"));
  const result = await createSubscriptionResult(repo, parsed.data.email);
  return c.json(result.body, result.status as ContentfulStatusCode);
});
