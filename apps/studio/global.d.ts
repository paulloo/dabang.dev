import "vite/client";

declare module "*.css";

declare global {
  interface ImportMetaEnv {
    readonly VITE_PRO_PUBLIC_JWKS?: string;
    readonly VITE_PRO_MODE?: string;
  }
}
