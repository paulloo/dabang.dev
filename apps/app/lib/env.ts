export const appEnv = {
  apiBaseUrl: import.meta.env.VITE_API_URL || "",
  landingWsEnabled: import.meta.env.VITE_LANDING_WS_ENABLED === "true",
  landingWsUrl: import.meta.env.VITE_LANDING_WS_URL || "",
};
