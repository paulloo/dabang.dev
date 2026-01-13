export type LandingCompanyProfile = {
  name: string;
  mission: string;
  vision: string;
  stage: string;
  founderBio: string;
};

export type LandingFocusArea = {
  title: string;
  summary: string;
  status: "active" | "paused" | "concept";
};

export type LandingProjectMetric = {
  metricKey: string;
  metricLabel: string;
  value: number;
  unit: string;
  periodStart: string;
  periodEnd: string;
};

export type LandingProject = {
  name: string;
  summary: string;
  status: "active" | "paused" | "concept";
  platforms: string[];
  metrics: LandingProjectMetric[];
};

export type LandingSocialChannel = {
  platform: string;
  handle: string;
  url: string;
  status: "active" | "planned";
};

export type LandingPageData = {
  companyProfile: LandingCompanyProfile;
  focusAreas: LandingFocusArea[];
  projects: LandingProject[];
  socialChannels: LandingSocialChannel[];
  subscriptionCount: number;
};

export type LandingSubscriptionInput = {
  email: string;
};

export type LandingProjectUpsert = {
  name: string;
  summary?: string;
  status: "active" | "paused" | "concept";
  platforms?: string[];
};

export type LandingMetricUpsert = {
  metricKey: string;
  metricLabel: string;
  value: number;
  unit: string;
  periodStart: string;
  periodEnd: string;
};

export type LandingMetricsBatch = {
  projectId: string;
  metrics: LandingMetricUpsert[];
};

export type LandingFocusAreaUpsert = LandingFocusArea & {
  sortOrder?: number;
};

export type LandingSocialChannelUpsert = LandingSocialChannel & {
  sortOrder?: number;
};
