import { describe, expect, it, vi } from "vitest";
import { handleSubscriptionsList } from "../routers/landing-admin.js";

describe("landing admin subscriptions", () => {
  it("lists subscriptions", async () => {
    const repo = {
      listSubscriptions: vi.fn().mockResolvedValue([
        {
          id: "1",
          email: "test@example.com",
          status: "active",
          source: "landing-page",
          createdAt: new Date(),
        },
      ]),
    } as never;

    const result = await handleSubscriptionsList(repo);

    expect(result.status).toBe(200);
    expect(result.body?.[0]?.email).toBe("test@example.com");
  });
});
