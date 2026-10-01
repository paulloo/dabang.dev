import { describe, expect, it, vi } from "vitest";
import { activateKey, deactivateToken, requestCheckout } from "./api";

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("pro api", () => {
  it("posts JSON to /api/pro/<route> and returns data", async () => {
    const fetchImpl = reply({ ok: true, data: { checkoutUrl: "https://checkout.creem.io/ch" } });
    await expect(requestCheckout("zh", fetchImpl)).resolves.toEqual({ ok: true, data: { checkoutUrl: "https://checkout.creem.io/ch" } });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/pro/checkout");
    expect(JSON.parse(String(init.body))).toEqual({ locale: "zh" });
  });

  it("passes through server error codes", async () => {
    await expect(activateKey("k", "n", reply({ ok: false, error: { code: "activation_limit_reached", message: "" } }, 409))).resolves.toEqual({
      ok: false,
      code: "activation_limit_reached",
    });
  });

  it.each([
    ["network failure", vi.fn(async () => { throw new TypeError("offline"); })],
    ["html error page", vi.fn(async () => new Response("<html>", { status: 502 }))],
    ["unknown code", reply({ ok: false, error: { code: "weird" } }, 400)],
    ["wrong data shape", reply({ ok: true, data: { nope: 1 } })],
  ])("maps %s to upstream_unavailable", async (_label, fetchImpl) => {
    await expect(deactivateToken("t", fetchImpl as typeof fetch)).resolves.toEqual({ ok: false, code: "upstream_unavailable" });
  });
});
