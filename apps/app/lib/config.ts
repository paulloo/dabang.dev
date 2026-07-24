// The app SPA is mounted under this path (TanStack Router `basepath`), and the
// edge worker forwards `/admin*` here (see apps/web/worker.ts). Router-aware
// navigation (`<Link>`, `redirect({ to })`) prepends the basepath automatically,
// but full-page `window.location.href` navigations and OAuth callback URLs are
// browser-absolute and must include it explicitly — otherwise they resolve to
// the marketing site and 404 (e.g. `/login` instead of `/admin/login`).
export const BASE_PATH = "/admin";

export const LOGIN_PATH = `${BASE_PATH}/login`;
