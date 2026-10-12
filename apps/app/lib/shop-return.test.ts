import { describe, expect, it } from "vitest";
import { shopReturnPath } from "./shop-return";
describe("shop login return destination", () => {
  it("preserves the exact shop and conversation outside the admin basepath", () => {
    expect(
      shopReturnPath("/zh/shop-assistant/inbox?shop=shop1&conversation=conv1"),
    ).toBe("/zh/shop-assistant/inbox?shop=shop1&conversation=conv1");
  });
  it.each([
    "//evil.example/shop-assistant",
    "/\\evil.example/shop-assistant",
    "https://evil.example/",
    "/admin",
    "/shop-assistant/unknown",
  ])("rejects unapproved destinations: %s", (value) => {
    expect(shopReturnPath(value)).toBeNull();
  });
});
