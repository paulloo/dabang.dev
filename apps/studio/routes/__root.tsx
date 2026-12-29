import { createClientErrorReporter } from "@repo/core";
import { useMessages } from "@repo/i18n";
import { initAnalytics, isAnalyticsEnabled } from "@repo/plugin-sdk";
import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import { useEffect } from "react";
import {
  AnalyticsNotice,
  AnalyticsToggle,
} from "../components/AnalyticsNotice";
import { FeedbackButton } from "../components/FeedbackDrawer";
import { EntitlementBridge } from "../components/pro/EntitlementBridge";
import { ProNavLink } from "../components/pro/ProNavLink";
import { LocaleSwitcher } from "../components/LocaleSwitcher";
import { shellMessages } from "../lib/messages";
import { ProLicenseProvider } from "../lib/pro/pro-license";
import {
  bootstrapLocalSessionToken,
  isLocalRuntimeHosted,
} from "../lib/runtime-client";
import { RouteErrorView, RouteNotFoundView } from "../components/RouteError";

export const Route = createRootRoute({
  component: RootLayout,
  errorComponent: RouteErrorView,
  notFoundComponent: RouteNotFoundView,
});

function RootLayout() {
  const m = useMessages(shellMessages);
  const localHosted = isLocalRuntimeHosted();

  useEffect(() => {
    if (localHosted) {
      // Local Runtime is zero-telemetry: no analytics timers or error beacons.
      bootstrapLocalSessionToken();
      return;
    }
    const appVersion =
      typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
    const disposeAnalytics = initAnalytics({ appVersion, endpoint: "/e" });
    const errorReporter = createClientErrorReporter({
      app: "studio",
      endpoint: "/api/client-logs",
      appVersion,
      isEnabled: isAnalyticsEnabled,
    });
    const disposeErrors = errorReporter.installGlobalHandlers();
    return () => {
      disposeErrors();
      disposeAnalytics();
    };
  }, [localHosted]);

  return (
    <ProLicenseProvider>
      <EntitlementBridge>
        <div className="studio-app">
          <a className="studio-skip-link" href="#studio-content">
            {m.skipLink}
          </a>
          <header className="studio-topbar">
            <div className="studio-topbar-inner">
              <Link className="studio-wordmark" to="/" aria-label={m.homeLabel}>
                <span>dabang</span>
                <b>.local</b>
              </Link>

              <nav className="studio-tool-nav" aria-label={m.toolNav}>
                <Link
                  to="/image-optimize"
                  activeProps={{ "aria-current": "page" }}
                >
                  <ToolIcon type="image" />
                  <span>{m.image}</span>
                </Link>
                <Link
                  to="/video-compress"
                  activeProps={{ "aria-current": "page" }}
                >
                  <ToolIcon type="video" />
                  <span>{m.video}</span>
                </Link>
                <Link to="/workflows" activeProps={{ "aria-current": "page" }}>
                  <ToolIcon type="workflows" />
                  <span>{m.workflows}</span>
                </Link>
                {localHosted && (
                  <>
                    <Link
                      to="/recipes"
                      activeProps={{ "aria-current": "page" }}
                    >
                      <ToolIcon type="recipes" />
                      <span>{m.recipes}</span>
                    </Link>
                    <Link
                      to="/automations"
                      activeProps={{ "aria-current": "page" }}
                    >
                      <ToolIcon type="automations" />
                      <span>{m.automations}</span>
                    </Link>
                  </>
                )}
                <Link to="/engines" activeProps={{ "aria-current": "page" }}>
                  <ToolIcon type="engines" />
                  <span>{m.engines}</span>
                </Link>
              </nav>

              <div className="studio-topbar-end">
                <div className="studio-trust">
                  <span className="studio-trust-dot" aria-hidden="true" />
                  {localHosted ? m.trustLocalRuntime : m.trust}
                </div>
                <ProNavLink />
                <AnalyticsToggle />
                <FeedbackButton />
                <LocaleSwitcher />
              </div>
            </div>
          </header>

          <div id="studio-content">
            <Outlet />
          </div>
          <AnalyticsNotice />
        </div>
      </EntitlementBridge>
    </ProLicenseProvider>
  );
}

function ToolIcon({
  type,
}: {
  type:
    | "image"
    | "video"
    | "workflows"
    | "recipes"
    | "automations"
    | "engines"
    | "ai";
}) {
  if (type === "image") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
        <circle cx="9" cy="9" r="1.4" />
        <path d="m5.5 17 4.2-4.1 3.1 2.8 2.4-2.1 3.3 3.4" />
      </svg>
    );
  }
  if (type === "video") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
        <path d="m10 9 5 3-5 3V9Z" />
      </svg>
    );
  }
  if (type === "workflows") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="4.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="14" y="4.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="8.75" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <path d="M10 7.75h4M12 11v2.5" />
      </svg>
    );
  }
  if (type === "recipes") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 4.5h9l3.5 3.5v11.5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19.5V6A1.5 1.5 0 0 1 6 4.5Z" />
        <path d="M8.5 11.5h7M8.5 15h5" />
      </svg>
    );
  }
  if (type === "automations") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" />
        <path d="M12 8v4l2.75 1.75" />
      </svg>
    );
  }
  if (type === "engines") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="16" height="6" rx="1.5" />
        <rect x="4" y="14" width="16" height="6" rx="1.5" />
        <circle cx="8" cy="7" r="1" />
        <circle cx="8" cy="17" r="1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.5c.5 3.2 2.3 5 5.5 5.5-3.2.5-5 2.3-5.5 5.5-.5-3.2-2.3-5-5.5-5.5 3.2-.5 5-2.3 5.5-5.5Z" />
      <path d="M18.2 14.5c.2 1.5 1 2.3 2.3 2.5-1.3.2-2.1 1-2.3 2.5-.3-1.5-1-2.3-2.4-2.5 1.4-.2 2.1-1 2.4-2.5Z" />
    </svg>
  );
}
