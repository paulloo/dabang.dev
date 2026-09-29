// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createCreemClient } from "./creem";

const license = {
  id: "lic_1",
  mode: "test",
  object: "license",
  product_id: "prod_pro",
  status: "active",
  key: "ABCD-1234",
  activation: 1,
  activation_limit: 3,
  expires_at: null,
  created_at: "2026-09-29T00:00:00Z",
  instance: { id: "inst_1", mode: "test", object: "license-instance", name: "Chrome", status: "active", created_at: "2026-09-29T00:00:00Z" },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function client(fetchImpl: typeof fetch) {
  return createCreemClient({ apiBase: "https://test-api.creem.io", apiKey: "k", fetchImpl });
}

describe("creem client", () => {
  it("activates with the api key header and snake_case body", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse(license));
    const result = await client(fetchImpl).activateLicense("ABCD-1234", "Chrome");
    expect(result).toMatchObject({ ok: true, data: { key: "ABCD-1234", instance: { id: "inst_1" } } });
    const call = (fetchImpl.mock.calls[0] as unknown) as [string, RequestInit] | undefined;
    expect(call).toBeDefined();
    if (call) {
      const [url, init] = call;
      expect(url).toBe("https://test-api.creem.io/v1/licenses/activate");
      expect(new Headers(init.headers).get("x-api-key")).toBe("k");
      expect(JSON.parse(String(init.body))).toEqual({ key: "ABCD-1234", instance_name: "Chrome" });
    }
  });

  it("gets a checkout by query id", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ id: "ch_1", status: "completed", product: { id: "prod_pro" }, license_keys: [license] }),
    );
    const result = await client(fetchImpl).getCheckout("ch_1");
    expect(result.ok && result.data.license_keys?.[0]?.key).toBe("ABCD-1234");
    const call = (fetchImpl.mock.calls[0] as unknown) as [Parameters<typeof fetch>[0]] | undefined;
    expect(call?.[0]).toBe("https://test-api.creem.io/v1/checkouts?checkout_id=ch_1");
  });

  it("returns status, message and trace id on HTTP errors", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ message: ["Activation limit reached"], trace_id: "tr_1" }, 403));
    await expect(client(fetchImpl).activateLicense("x", "y")).resolves.toEqual({
      ok: false,
      status: 403,
      message: "Activation limit reached",
      traceId: "tr_1",
    });
  });

  it("treats network failures as status 0", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(client(fetchImpl).validateLicense("x", "i")).resolves.toMatchObject({ ok: false, status: 0 });
  });

  it("treats an unexpected response shape as 502", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ hello: "world" }));
    await expect(client(fetchImpl).validateLicense("x", "i")).resolves.toMatchObject({ ok: false, status: 502 });
  });

  it("returns the checkout url on create", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse({ id: "ch_1", checkout_url: "https://checkout.creem.io/ch_1" }));
    const result = await client(fetchImpl).createCheckout({ productId: "prod_pro", successUrl: "https://a.b/s", requestId: "r1" });
    expect(result).toEqual({ ok: true, data: { checkoutUrl: "https://checkout.creem.io/ch_1" } });
    const call = (fetchImpl.mock.calls[0] as unknown) as [string, RequestInit] | undefined;
    expect(call).toBeDefined();
    if (call) {
      expect(JSON.parse(String(call[1].body))).toEqual({
        product_id: "prod_pro",
        success_url: "https://a.b/s",
        request_id: "r1",
        metadata: { source: "studio" },
      });
    }
  });
});
