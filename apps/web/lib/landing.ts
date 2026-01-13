import type { LandingPageData } from "@repo/core";

const fallbackData: LandingPageData = {
  companyProfile: {
    name: "Dabang.dev",
    mission: "Build practical tools and products with AI-first workflows.",
    vision: "Grow a one-person company into a trusted maker brand and community.",
    stage: "exploration",
    founderBio:
      "Independent developer exploring AI products, SaaS tools, and ecommerce.",
  },
  focusAreas: [
    {
      title: "AI Tools",
      summary: "Practical AI utilities, automation, and assistant workflows.",
      status: "active",
    },
    {
      title: "Product Experiments",
      summary: "Rapid prototypes across web, mobile, and mini-programs.",
      status: "active",
    },
    {
      title: "Ecommerce",
      summary: "Exploring storefronts, shops, and creator commerce channels.",
      status: "concept",
    },
  ],
  projects: [],
  socialChannels: [
    {
      platform: "YouTube",
      handle: "@dabangdev",
      url: "https://www.youtube.com",
      status: "planned",
    },
    {
      platform: "TikTok",
      handle: "@dabangdev",
      url: "https://www.tiktok.com",
      status: "planned",
    },
    {
      platform: "Bilibili",
      handle: "@dabangdev",
      url: "https://www.bilibili.com",
      status: "planned",
    },
    {
      platform: "Douyin",
      handle: "@dabangdev",
      url: "https://www.douyin.com",
      status: "planned",
    },
  ],
  subscriptionCount: 0,
};

export async function getLandingData(): Promise<LandingPageData> {
  const baseUrl = import.meta.env.API_ORIGIN || process.env.API_ORIGIN || "";
  console.log("API_ORIGIN: ", baseUrl);
  if (!baseUrl) {
    return fallbackData;
  }

  try {
    const response = await fetch(`${baseUrl}/public/landing`, {
      headers: {
        Accept: "application/json",
      },
    });
    console.log("landing data: ", response)
    // if (!response.ok) {
    //   return fallbackData;
    // }

    return (await response.json()) as LandingPageData;
  } catch {
    return fallbackData;
  }
}
