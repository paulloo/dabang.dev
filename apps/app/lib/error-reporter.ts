import {
  createClientErrorReporter,
  type ClientErrorSource,
} from "@repo/core";

const appErrorReporter = createClientErrorReporter({
  app: "app",
  endpoint: "/api/client-logs",
});

export function installAppErrorReporting(): () => void {
  return appErrorReporter.installGlobalHandlers();
}

export function reportAppError(
  error: unknown,
  source: ClientErrorSource = "manual",
): boolean {
  return appErrorReporter.report(error, source);
}

/**
 * Optionally injects Cloudflare Web Analytics beacon when VITE_CF_WEB_ANALYTICS_TOKEN
 * is configured. Leave unset when using Cloudflare Dashboard automatic setup.
 */
export function installAppWebAnalytics(token: string | undefined): void {
  const trimmed = token?.trim();
  if (!trimmed || typeof document === "undefined") return;
  if (document.querySelector("script[data-cf-beacon]")) return;

  const script = document.createElement("script");
  script.defer = true;
  script.src = "https://static.cloudflareinsights.com/beacon.min.js";
  script.setAttribute("data-cf-beacon", JSON.stringify({ token: trimmed }));
  document.head.appendChild(script);
}
