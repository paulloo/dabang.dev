import { describe, expect, it } from "vitest";
import { createSubscriptionResult } from "../routers/landing.js";

describe("landing subscriptions", () => {
  it("returns 201 when subscription is created", async () => {
    const result = await createSubscriptionResult(
      {
        createSubscription: async () => "created",
      } as never,
      "test@example.com",
    );

    expect(result.status).toBe(201);
    expect(result.body).toEqual({ status: "subscribed" });
  });

  it("returns 409 when subscription already exists", async () => {
    const result = await createSubscriptionResult(
      {
        createSubscription: async () => "exists",
      } as never,
      "test@example.com",
    );

    expect(result.status).toBe(409);
    expect(result.body).toEqual({ error: "Subscription already exists" });
  });
});
