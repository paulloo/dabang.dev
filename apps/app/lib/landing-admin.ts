import { appEnv } from "./env";
import { notifyLandingUpdate } from "./ws-landing";

export type CompanyProfileInput = {
  name: string;
  mission: string;
  vision: string;
  stage: string;
  founderBio: string;
};

export type FocusAreaInput = {
  title: string;
  summary: string;
  status: "active" | "paused" | "concept";
  sortOrder?: number;
};

export type SocialChannelInput = {
  platform: string;
  handle: string;
  url: string;
  status: "active" | "planned";
  sortOrder?: number;
};

export type ProjectInput = {
  name: string;
  summary: string;
  status: "active" | "paused" | "concept" | "archived";
  platforms: string[];
};

export type ProjectMetricInput = {
  metricKey: string;
  metricLabel: string;
  value: number;
  unit: string;
  periodStart: string;
  periodEnd: string;
};

type RequestOptions = {
  method?: string;
  body?: unknown;
};

async function request<T>(path: string, options: RequestOptions = {}) {
  const response = await fetch(`${appEnv.apiBaseUrl}${path}`, {
    method: options.method ?? "GET",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    const message =
      errorBody?.error || `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  if (response.status === 204) {
    return null as T;
  }

  return (await response.json()) as T;
}

export async function getLandingAdminAccess() {
  return request<{ allowed: boolean }>("/admin/landing-access");
}

export async function getCompanyProfile() {
  return request<CompanyProfileInput | null>("/admin/company-profile");
}

export async function updateCompanyProfile(input: CompanyProfileInput) {
  const result = await request("/admin/company-profile", {
    method: "PUT",
    body: input,
  });
  notifyLandingUpdate("company-profile");
  return result;
}

export async function listFocusAreas() {
  return request<FocusAreaInput[]>("/admin/focus-areas");
}

export async function updateFocusAreas(focusAreas: FocusAreaInput[]) {
  const result = await request("/admin/focus-areas", {
    method: "PUT",
    body: { focusAreas },
  });
  notifyLandingUpdate("focus-areas");
  return result;
}

export async function listSocialChannels() {
  return request<SocialChannelInput[]>("/admin/social-channels");
}

export async function updateSocialChannels(
  socialChannels: SocialChannelInput[],
) {
  const result = await request("/admin/social-channels", {
    method: "PUT",
    body: { socialChannels },
  });
  notifyLandingUpdate("social-channels");
  return result;
}

export async function listProjects() {
  return request<
    (ProjectInput & { id: string; metrics: ProjectMetricInput[] })[]
  >("/admin/projects");
}

export async function createProject(input: ProjectInput) {
  const result = await request("/admin/projects", {
    method: "POST",
    body: input,
  });
  notifyLandingUpdate("projects");
  return result;
}

export async function updateProject(projectId: string, input: ProjectInput) {
  const result = await request(`/admin/projects/${projectId}`, {
    method: "PUT",
    body: input,
  });
  notifyLandingUpdate("projects");
  return result;
}

export async function archiveProject(projectId: string) {
  const result = await request(`/admin/projects/${projectId}`, {
    method: "DELETE",
  });
  notifyLandingUpdate("projects");
  return result;
}

export async function listProjectMetrics(projectId: string) {
  return request<ProjectMetricInput[]>(`/admin/projects/${projectId}/metrics`);
}

export async function createProjectMetrics(input: {
  projectId: string;
  metrics: ProjectMetricInput[];
}) {
  const result = await request("/admin/metrics", {
    method: "POST",
    body: input,
  });
  notifyLandingUpdate("metrics");
  return result;
}

export async function listSubscriptions() {
  return request<
    { id: string; email: string; status: string; source: string; createdAt: string }[]
  >("/admin/subscriptions");
}
