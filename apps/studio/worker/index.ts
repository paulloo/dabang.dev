// Only /api/* reaches this script (assets.run_worker_first); everything else
// is served straight from static assets with SPA fallback.
import { Hono } from "hono";
import type { WorkerEnv } from "./config";
import { createProRoutes } from "./pro-routes";
import { fail } from "./respond";

const app = new Hono<{ Bindings: WorkerEnv }>();

app.route("/api/pro", createProRoutes());
app.all("/api/*", (c) => fail(c, "not_found"));
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
