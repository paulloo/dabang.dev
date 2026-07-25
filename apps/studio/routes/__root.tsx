import { createRootRoute, Link, Outlet } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <div className="studio-app">
      <a className="studio-skip-link" href="#studio-content">
        跳到主要内容
      </a>
      <header className="studio-topbar">
        <div className="studio-topbar-inner">
          <Link
            className="studio-wordmark"
            to="/"
            aria-label="Dabang Local Studio 首页"
          >
            <span>dabang</span>
            <b>.local</b>
          </Link>

          <nav className="studio-tool-nav" aria-label="本地工具">
            <Link to="/image-optimize" activeProps={{ "aria-current": "page" }}>
              <ToolIcon type="image" />
              <span>Image</span>
            </Link>
            <Link to="/video-compress" activeProps={{ "aria-current": "page" }}>
              <ToolIcon type="video" />
              <span>Video</span>
            </Link>
            <Link to="/ai-chat" activeProps={{ "aria-current": "page" }}>
              <ToolIcon type="ai" />
              <span>Local AI</span>
            </Link>
          </nav>

          <div className="studio-trust">
            <span className="studio-trust-dot" aria-hidden="true" />
            Local processing
          </div>
        </div>
      </header>

      <div id="studio-content">
        <Outlet />
      </div>
    </div>
  );
}

function ToolIcon({ type }: { type: "image" | "video" | "ai" }) {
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
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.5c.5 3.2 2.3 5 5.5 5.5-3.2.5-5 2.3-5.5 5.5-.5-3.2-2.3-5-5.5-5.5 3.2-.5 5-2.3 5.5-5.5Z" />
      <path d="M18.2 14.5c.2 1.5 1 2.3 2.3 2.5-1.3.2-2.1 1-2.3 2.5-.3-1.5-1-2.3-2.4-2.5 1.4-.2 2.1-1 2.4-2.5Z" />
    </svg>
  );
}
