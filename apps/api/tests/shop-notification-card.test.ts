import { describe, expect, it } from "vitest";
import { plain, redactPreview } from "../lib/shop-assistant/notification-card";
import { notificationMergeSeconds } from "../lib/shop-assistant/notifications";

describe("notification preview boundaries", () => {
  it("limits Unicode previews and replaces control and direction override characters", () => {
    const result = plain("\u0000\u202e" + "😀".repeat(250));
    expect(Array.from(result)).toHaveLength(200);
    expect(result.startsWith("  ")).toBe(true);
    expect(result).not.toContain("\u202e");
  });
  it("masks common contact details without creating mention markup", () => {
    const result = redactPreview(
      "buyer@example.com +60 123456789 https://example.com/private <at id=all>hi</at>",
    );
    expect(result).toBe("[邮箱] [号码] [链接] <at id=all>hi</at>");
  });
  it("defaults invalid or absent merge configuration to the bounded 60-second window", () => {
    expect(notificationMergeSeconds({})).toBe(60);
    expect(
      notificationMergeSeconds({ FEISHU_NOTIFICATION_MERGE_SECONDS: "30" }),
    ).toBe(30);
    expect(
      notificationMergeSeconds({ FEISHU_NOTIFICATION_MERGE_SECONDS: "0" }),
    ).toBe(0);
    expect(
      notificationMergeSeconds({
        FEISHU_NOTIFICATION_MERGE_SECONDS: "bogus",
      } as never),
    ).toBe(60);
  });
});
