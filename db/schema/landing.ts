import { relations, sql } from "drizzle-orm";
import {
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const companyProfile = pgTable("company_profile", {
  id: text()
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  name: text().notNull(),
  mission: text().notNull(),
  vision: text().notNull(),
  stage: text().notNull(),
  founderBio: text().notNull(),
  createdAt: timestamp({ withTimezone: true, mode: "date" })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp({ withTimezone: true, mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const focusArea = pgTable(
  "focus_area",
  {
    id: text()
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    title: text().notNull(),
    summary: text().notNull(),
    status: text().notNull(),
    sortOrder: integer().default(0).notNull(),
    createdAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("focus_area_sort_order_idx").on(table.sortOrder),
    unique("focus_area_title_unique").on(table.title),
  ],
);

export const project = pgTable(
  "project",
  {
    id: text()
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: text().notNull(),
    summary: text().notNull(),
    status: text().notNull(),
    platforms: text()
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    createdAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [unique("project_name_unique").on(table.name)],
);

export const projectMetric = pgTable(
  "project_metric",
  {
    id: text()
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: text()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    metricKey: text().notNull(),
    metricLabel: text().notNull(),
    value: numeric({ precision: 18, scale: 4 }).notNull(),
    unit: text().notNull(),
    periodStart: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    periodEnd: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    source: text().notNull(),
    createdAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("project_metric_project_id_idx").on(table.projectId),
    index("project_metric_key_idx").on(table.metricKey),
  ],
);

export const socialChannel = pgTable(
  "social_channel",
  {
    id: text()
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    platform: text().notNull(),
    handle: text().notNull(),
    url: text().notNull(),
    status: text().notNull(),
    sortOrder: integer().default(0).notNull(),
    createdAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("social_channel_sort_order_idx").on(table.sortOrder),
    unique("social_channel_platform_unique").on(table.platform),
  ],
);

export const subscription = pgTable(
  "subscription",
  {
    id: text()
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    email: text().notNull(),
    status: text().notNull(),
    source: text().notNull(),
    createdAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [unique("subscription_email_unique").on(table.email)],
);

export type CompanyProfile = typeof companyProfile.$inferSelect;
export type NewCompanyProfile = typeof companyProfile.$inferInsert;
export type FocusArea = typeof focusArea.$inferSelect;
export type NewFocusArea = typeof focusArea.$inferInsert;
export type Project = typeof project.$inferSelect;
export type NewProject = typeof project.$inferInsert;
export type ProjectMetric = typeof projectMetric.$inferSelect;
export type NewProjectMetric = typeof projectMetric.$inferInsert;
export type SocialChannel = typeof socialChannel.$inferSelect;
export type NewSocialChannel = typeof socialChannel.$inferInsert;
export type Subscription = typeof subscription.$inferSelect;
export type NewSubscription = typeof subscription.$inferInsert;

export const projectRelations = relations(project, ({ many }) => ({
  metrics: many(projectMetric),
}));

export const projectMetricRelations = relations(projectMetric, ({ one }) => ({
  project: one(project, {
    fields: [projectMetric.projectId],
    references: [project.id],
  }),
}));
