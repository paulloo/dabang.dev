import type {
  LandingFocusAreaUpsert,
  LandingMetricsBatch,
  LandingPageData,
  LandingProjectUpsert,
  LandingSocialChannelUpsert,
  LandingSubscriptionInput,
} from "./landing";

export type LandingClientOptions = {
  baseUrl: string;
  adminToken?: string;
};

export function createLandingClient(options: LandingClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/$/, "");

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${baseUrl}${path}`, init);
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Landing API error ${res.status}: ${text}`);
    }
    return (await res.json()) as T;
  }

  function adminHeaders() {
    if (!options.adminToken) {
      throw new Error("Admin token required for this request.");
    }
    return {
      Authorization: `Bearer ${options.adminToken}`,
      "Content-Type": "application/json",
    };
  }

  return {
    getLandingData: () => request<LandingPageData>("/public/landing"),
    createSubscription: (input: LandingSubscriptionInput) =>
      request<void>("/public/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    upsertProject: (input: LandingProjectUpsert) =>
      request<void>("/admin/projects", {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify(input),
      }),
    upsertMetrics: (input: LandingMetricsBatch) =>
      request<void>("/admin/metrics", {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify(input),
      }),
    upsertFocusAreas: (input: LandingFocusAreaUpsert[]) =>
      request<void>("/admin/focus-areas", {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({ focusAreas: input }),
      }),
    upsertSocialChannels: (input: LandingSocialChannelUpsert[]) =>
      request<void>("/admin/social-channels", {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({ socialChannels: input }),
      }),
  };
}
