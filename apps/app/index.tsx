import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { auth } from "./lib/auth";
import { BASE_PATH } from "./lib/config";
import {
  installAppErrorReporting,
  installAppWebAnalytics,
} from "./lib/error-reporter";
import { queryClient } from "./lib/query";
import { routeTree } from "./lib/routeTree.gen";
import "./styles/globals.css";

const router = createRouter({
  routeTree,
  basepath: BASE_PATH,
  context: {
    auth,
    queryClient,
  },
});

const container = document.getElementById("root");
const root = createRoot(container!);

const disposeErrorReporting = installAppErrorReporting();
installAppWebAnalytics(import.meta.env.VITE_CF_WEB_ANALYTICS_TOKEN);

root.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      {import.meta.env.DEV && (
        <ReactQueryDevtools
          initialIsOpen={false}
          buttonPosition="bottom-right"
        />
      )}
    </QueryClientProvider>
  </StrictMode>,
);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeErrorReporting();
    root.unmount();
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
