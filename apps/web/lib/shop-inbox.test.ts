import { describe, expect, it, vi, afterEach } from "vitest";
import {
  inboxApi,
  shopsResponseSchema,
  messagePageSchema,
  RequestError,
} from "./shop-inbox";
afterEach(() => vi.restoreAllMocks());
describe("inbox API data boundaries", () => {
  it("rejects malformed success instead of treating it as an empty inbox", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ shops: [], customerServiceGranted: "true" }),
    );
    await expect(
      inboxApi(
        "/api/shop-assistant/shops",
        new AbortController().signal,
        shopsResponseSchema,
      ),
    ).rejects.toMatchObject({ reason: "invalid_response" });
  });
  it("keeps numeric support codes but never reflects upstream error messages", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json(
        {
          error: "upstream_http",
          platformCode: 105005,
          message: "private token and buyer data",
        },
        { status: 503 },
      ),
    );
    try {
      await inboxApi(
        "/api/shop-assistant/shops",
        new AbortController().signal,
        shopsResponseSchema,
      );
      throw Error("Expected failure");
    } catch (e) {
      expect(e).toBeInstanceOf(RequestError);
      expect(e).toMatchObject({ reason: "upstream_http", code: 105005 });
      expect(JSON.stringify(e)).not.toContain("private");
    }
  });
  it("strips unexpected sensitive fields from success DTOs", () => {
    const data = messagePageSchema.parse({
      messages: [
        {
          id: "msg1",
          type: "TEXT",
          text: "Hello",
          role: "BUYER",
          createdAt: 1700000000,
          access_token: "private-token",
          sender: { name: "private-buyer" },
        },
      ],
      nextCursor: null,
      shop_cipher: "private-cipher",
    });
    expect(JSON.stringify(data)).not.toContain("private");
  });
  it("bounds opaque pagination tokens", () => {
    expect(
      messagePageSchema.safeParse({
        messages: [],
        nextCursor: "x".repeat(2049),
      }).success,
    ).toBe(false);
  });
});
