import "vite/client";

declare module "*.css";

declare global {
  const __APP_VERSION__: string;
  interface ImportMetaEnv {
    readonly VITE_PRO_PUBLIC_JWKS?: string;
    readonly VITE_PRO_MODE?: string;
  }
}
