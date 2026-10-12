import { describe, expect, it, vi } from "vitest";
import worker from "../worker";
import { oauthDiagnostic } from "./shop-assistant";

describe("safe OAuth support details", () => {
  it("shows controlled phase and numeric codes in both languages", () => {
    const params = new URLSearchParams(
      "oauth_phase=business&oauth_http=200&oauth_code=98001004",
    );
    expect(oauthDiagnostic(params, "en")).toBe(
      "Support details: business · HTTP 200 · Code 98001004",
    );
    expect(oauthDiagnostic(params, "zh")).toBe(
      "诊断信息: business · HTTP 200 · 平台码 98001004",
    );
  });
  it("ignores unknown phases and untrusted messages, URLs and nonnumeric codes", () => {
    expect(
      oauthDiagnostic(new URLSearchParams("oauth_phase=private-token"), "en"),
    ).toBe("");
    const params = new URLSearchParams(
      "oauth_phase=http&oauth_http=999&oauth_code=private-token&message=private&url=https://private",
    );
    expect(oauthDiagnostic(params, "en")).toBe("Support details: http");
    params.set("oauth_code", "1000000000");
    expect(oauthDiagnostic(params, "en")).toBe("Support details: http");
  });
});

describe("marketing edge routing", () => {
  it("forwards the OAuth callback and API without modifying cookies or parameters", async () => {
    const apiFetch = vi.fn(async (request: Request) => {
      expect(request.headers.get("Cookie")).toBe("session=private");
      return new Response(null, {
        status: 303,
        headers: {
          Location: "/shop-assistant",
          "Set-Cookie": "cleared=; Max-Age=0",
        },
      });
    });
    const assetsFetch = vi.fn(async () => new Response("marketing"));
    const appFetch = vi.fn(async () => new Response("app"));
    const env = {
      API_SERVICE: { fetch: apiFetch },
      ASSETS: { fetch: assetsFetch },
      APP_SERVICE: { fetch: appFetch },
      DEMO_ACCESS_SECRET: "",
    };
    for (const path of [
      "/tiktok/callback?code=private&state=private",
      "/api/shop-assistant/status",
    ]) {
      const request = new Request(`https://dabang.dev${path}`, {
        headers: { Cookie: "session=private" },
      });
      const response = await worker.request(request, undefined, env);
      expect(apiFetch.mock.calls.at(-1)?.[0]).toBe(request);
      expect(response.status).toBe(303);
      expect(response.headers.get("Set-Cookie")).toContain("Max-Age=0");
    }
    for (const path of [
      "/shop-assistant",
      "/zh/shop-assistant",
      "/features",
      "/",
    ]) {
      expect(
        await (
          await worker.request(`https://dabang.dev${path}`, undefined, env)
        ).text(),
      ).toBe("marketing");
    }
    expect(
      await (
        await worker.request("https://dabang.dev/admin/login", undefined, env)
      ).text(),
    ).toBe("app");
    expect(
      await (
        await worker.request(
          "https://dabang.dev/",
          { headers: { Cookie: "__Host-auth=1" } },
          env,
        )
      ).text(),
    ).toBe("app");
  });
});
