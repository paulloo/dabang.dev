import { getFeishuConfig, type MessagingEnv } from "./notifications";
export function moduleStatus(env: MessagingEnv) {
  return {
    customerService: "implemented",
    newMessageWebhook:
      env.TIKTOK_SHOP_WEBHOOK_ENABLED === "true" ? "enabled" : "disabled",
    feishu: getFeishuConfig(env) ? "configured" : "not_configured",
  } as const;
}
