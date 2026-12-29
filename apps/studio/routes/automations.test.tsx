// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProLicenseProvider } from "../lib/pro/pro-license";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  Link: (p: { children: unknown; to?: string }) => (
    <a href={p.to ?? "#"}>{p.children as string}</a>
  ),
  useNavigate: () => vi.fn(),
}));

const { AutomationsView } =
  await import("../components/automations/AutomationsView");

const roots: ReturnType<typeof createRoot>[] = [];

beforeEach(() => {
  setLocale("en");
});

afterEach(async () => {
  while (roots.length > 0) {
    const r = roots.pop()!;
    await act(async () => r.unmount());
  }
});

describe("AutomationsView (/automations)", () => {
  it("loads rules, runs Free dry-run preview, and shows matched files", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url === "/api/v1/automations") {
          return new Response(
            JSON.stringify({
              rules: [],
              history: [],
              license: { tier: "free" },
            }),
            { status: 200 },
          );
        }
        if (url === "/api/v1/recipes") {
          return new Response(
            JSON.stringify({
              saved: [],
              builtins: [
                {
                  id: "video-subtitles-translate-burn",
                  name: "Video Subtitles",
                  tags: ["builtin"],
                  stepCount: 4,
                },
              ],
              freeLimit: 3,
              license: { tier: "free" },
            }),
            { status: 200 },
          );
        }
        if (url === "/api/v1/automations/dry-run") {
          return new Response(
            JSON.stringify({
              ok: true,
              preview: {
                matchedFiles: ["inbox/clip.mp4"],
                newOrChangedFiles: ["inbox/clip.mp4"],
                skippedAlreadyProcessed: [],
                nextRuns: [],
                validation: { ok: true, diagnostics: [] },
              },
            }),
            { status: 200 },
          );
        }
        return new Response("{}", { status: 404 });
      },
    ) as unknown as typeof fetch;

    const host = document.createElement("div");
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        <ProLicenseProvider>
          <AutomationsView fetchImpl={fetchMock} forceLocalHosted />
        </ProLicenseProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });

    expect(host.textContent).toContain("Free");

    const dryBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Dry-Run Preview"),
    );
    expect(dryBtn).toBeTruthy();

    await act(async () => {
      dryBtn!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });

    expect(calls).toContain("POST /api/v1/automations/dry-run");
    expect(host.textContent).toContain("inbox/clip.mp4");
  });

  it("shows Session Token connect prompt instead of raw unauthorized error on 401", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401,
        }),
    ) as unknown as typeof fetch;

    const host = document.createElement("div");
    const root = createRoot(host);
    roots.push(root);

    await act(async () => {
      root.render(
        <ProLicenseProvider>
          <AutomationsView fetchImpl={fetchMock} forceLocalHosted />
        </ProLicenseProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });

    expect(host.textContent).toContain("Local Runtime session token required");
    expect(host.querySelector('input[type="password"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Local Runtime License: Free");
  });
});
