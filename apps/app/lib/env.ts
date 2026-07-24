export const appEnv = {
  // Admin API calls prefix this. Defaults to "/api" (same-origin) so they hit
  // the `/api/admin/*` endpoints via the edge worker / Vite `/api` proxy — the
  // bare `/admin/*` namespace belongs to the app SPA's own routes.
  apiBaseUrl: import.meta.env.VITE_API_URL || "/api",
  landingWsEnabled: import.meta.env.VITE_LANDING_WS_ENABLED === "true",
  landingWsUrl: import.meta.env.VITE_LANDING_WS_URL || "",
};
