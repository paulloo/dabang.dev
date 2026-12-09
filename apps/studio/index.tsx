import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { routeTree } from "./lib/routeTree.gen";
import "./styles/globals.css";

// Start fetching a tool's lazy route chunk on hover/focus, so the click lands
// on an already-downloaded module instead of a blank wait.
const router = createRouter({ routeTree, defaultPreload: "intent" });

const container = document.getElementById("root");
const root = createRoot(container!);

root.render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Unsupported context (e.g. private browsing or insecure origin); app still runs.
    });
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
