import type { createTikTokClient } from "./client";

export type CardDetails = {
  count: number;
  at: Date;
  previews: string[];
  previewEnabled?: boolean;
};
export function plain(value: string, limit = 200) {
  return Array.from(value)
    .map((char) => {
      const code = char.codePointAt(0)!;
      return code <= 31 ||
        (code >= 127 && code <= 159) ||
        (code >= 0x202a && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069)
        ? " "
        : char;
    })
    .slice(0, limit)
    .join("");
}
export function redactPreview(value: string) {
  // Redact common contact details before truncating, never parse buyer input as markup.
  return plain(
    value
      .replace(/https?:\/\/\S+/gi, "[链接]")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[邮箱]")
      .replace(/\+?\d[\d\s().-]{6,}\d/g, "[号码]"),
  );
}
export function notificationCard(
  shopName: string,
  url: string,
  details: CardDetails,
) {
  const text = [
    `店铺：${plain(shopName, 120)}`,
    `收到 ${details.count} 条买家新消息`,
    `消息时间：${details.at.toISOString().replace("T", " ").replace(".000Z", " UTC")}`,
    ...details.previews.slice(0, 3).map((p, i) => `${i + 1}. ${p}`),
    details.previewEnabled && !details.previews.length
      ? "消息摘要暂不可用，请查看会话。"
      : "请登录本站查看完整会话。",
  ].join("\n");
  return {
    config: { wide_screen_mode: true },
    header: {
      template: "green",
      title: { tag: "plain_text", content: "TikTok Shop 新消息" },
    },
    elements: [
      { tag: "div", text: { tag: "plain_text", content: text } },
      {
        tag: "action",
        actions: [
          {
            tag: "button",
            text: { tag: "plain_text", content: "查看会话" },
            type: "primary",
            url,
          },
        ],
      },
    ],
  };
}
export async function readPreviews(
  client: ReturnType<typeof createTikTokClient>,
  cipher: string,
  conversation: string,
  messageIds: string[],
) {
  const targets = new Set(messageIds);
  const found = new Map<string, string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  try {
    for (let page = 0; page < 5 && found.size < targets.size; page++) {
      const result = await client.messages(cipher, conversation, cursor);
      for (const m of result.messages)
        if (targets.has(m.id) && m.role === "BUYER")
          found.set(
            m.id,
            m.type === "TEXT"
              ? redactPreview(m.text)
              : `[${plain(m.type, 40)}]`,
          );
      if (!result.nextCursor || cursors.has(result.nextCursor)) break;
      cursors.add(result.nextCursor);
      cursor = result.nextCursor;
    }
  } catch {
    /* A preview failure must not prevent the notification itself. */
  }
  return messageIds
    .flatMap((id) => (found.has(id) ? [found.get(id)!] : []))
    .slice(0, 3);
}
