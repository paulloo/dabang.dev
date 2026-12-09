import * as React from "react";
import "vite/client";

interface Window {
  dataLayer: unknown[];
}

interface ImportMetaEnv {
  readonly VITE_APP_NAME: string;
  readonly VITE_APP_ORIGIN: string;
  readonly VITE_API_URL?: string;
  readonly VITE_GOOGLE_CLOUD_PROJECT: string;
  readonly VITE_GA_MEASUREMENT_ID: string;
  readonly VITE_LANDING_WS_ENABLED?: string;
  readonly VITE_LANDING_WS_URL?: string;
  readonly VITE_CF_WEB_ANALYTICS_TOKEN?: string;
}

declare module "relay-runtime" {
  interface PayloadError {
    errors?: Record<string, string[] | undefined>;
  }
}

declare module "*.css";

declare module "*.svg" {
  const content: React.FC<React.SVGProps<SVGElement>>;
  export default content;
}
