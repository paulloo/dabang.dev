import { eq } from "drizzle-orm";
import { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "../schema";
import { companyProfile, focusArea } from "../schema";

export async function seedLanding(db: PostgresJsDatabase<typeof schema>) {
  console.log("Seeding landing data...");

  const [existing] = await db.select().from(companyProfile).limit(1);

  const profile = {
    name: "Dabang.dev",
    mission: "Build practical tools and products with AI-first workflows.",
    vision: "Grow a one-person company into a trusted maker brand and community.",
    stage: "exploration",
    founderBio:
      "Independent developer exploring AI products, SaaS tools, and ecommerce.",
  };

  if (existing) {
    await db
      .update(companyProfile)
      .set({ ...profile, updatedAt: new Date() })
      .where(eq(companyProfile.id, existing.id));
  } else {
    await db.insert(companyProfile).values(profile);
  }

  const focusAreas = [
    {
      title: "AI Tools",
      summary: "Practical AI utilities, automation, and assistant workflows.",
      status: "active",
      sortOrder: 0,
    },
    {
      title: "Product Experiments",
      summary: "Rapid prototypes across web, mobile, and mini-programs.",
      status: "active",
      sortOrder: 1,
    },
    {
      title: "Ecommerce",
      summary: "Exploring storefronts, shops, and creator commerce channels.",
      status: "concept",
      sortOrder: 2,
    },
  ];

  for (const item of focusAreas) {
    await db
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

  console.log("✓ Landing data seeded");
}
