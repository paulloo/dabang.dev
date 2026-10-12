/** Display only controlled metadata; never reflect upstream messages or URLs. */
export function oauthDiagnostic(
  params: URLSearchParams,
  locale: "zh" | "en",
): string {
  const phase = params.get("oauth_phase");
  const phases = [
    "unknown",
    "network_or_redirect",
    "http",
    "empty_body",
    "response_read",
    "response_size",
    "response_json",
    "business",
    "token_shape",
    "token_expired",
    "timeout",
  ];
  if (!phase || !phases.includes(phase)) return "";
  const parts = [phase];
  const http = params.get("oauth_http") ?? "";
  const code = params.get("oauth_code") ?? "";
  if (/^[1-5]\d{2}$/.test(http)) parts.push(`HTTP ${http}`);
  if (/^(0|[1-9]\d{0,8})$/.test(code))
    parts.push(`${locale === "zh" ? "平台码" : "Code"} ${code}`);
  return `${locale === "zh" ? "诊断信息" : "Support details"}: ${parts.join(" · ")}`;
}

export const shopCopy = {
  en: {
    description:
      "A TikTok Shop customer service assistant with secure seller authorization, a read-only inbox, verified new-message webhooks and Feishu application-bot notifications. Permissions and deployment configuration are required.",
    eyebrow: "Dabang / Commerce tools",
    title:
      "Your next customer service workflow starts with a secure connection.",
    lede: "Connect your TikTok Shop seller account, view customer messages and receive private message reminders through your Feishu application bot.",
    phase: "Read-only inbox · Optional Feishu previews",
    connect: "Connect TikTok Shop",
    roadmap: "View the roadmap",
    flow: "Product direction",
    steps: [
      "Authorize your seller account",
      "Receive new messages",
      "Notify your team in Feishu",
    ],
    now: "Implemented",
    later: "Planned",
    setup: "Requires setup",
    flowNote:
      "Message access requires approved and granted scopes. Feishu delivery requires your application bot credentials and a configured destination. Automated replies are not available.",
    scopeTitle: "Clear scope. Visible progress.",
    scopeIntro:
      "Authorization, message reading and notification delivery have separate permission and configuration checks.",
    features: [
      {
        title: "Seller authorization",
        body: "Official TikTok Shop redirect, one-time state validation, server-side token exchange and encrypted token storage.",
        ready: true,
      },
      {
        title: "Customer Service API",
        body: "Read real conversations and visible messages with pagination. Requires seller.authorization.info and seller.customer_service. No automatic marking as read or sending replies.",
        ready: true,
      },
      {
        title: "New message webhook",
        body: "Verify signatures against raw bytes, deduplicate buyer messages and persist notification jobs before acknowledging delivery. Enable the platform subscription for each shop.",
        ready: true,
      },
      {
        title: "Feishu notifications",
        body: "Send application-bot cards with a shop reminder and inbox link. Consecutive messages are merged. Message previews are off by default and can be enabled per shop; credentials and destination must be configured.",
        ready: true,
      },
      {
        title: "Customer replies and automation",
        body: "Sending replies and marking messages read are planned. No buyer-facing messages are sent in this version.",
        ready: false,
      },
    ],
    authTitle: "Connect your seller account",
    inbox: "Open customer messages",
    authIntro:
      "Sign in to dabang.dev first, then continue to TikTok Shop to review and grant access. Only a real token exchange saved on the server creates a connection record.",
    checking: "Checking connection…",
    unconfigured:
      "Authorization is not available yet. App credentials and deployment configuration are pending.",
    loginRequired:
      "Sign in to dabang.dev, return to this page, and connect your TikTok Shop account.",
    ready:
      "Ready to open TikTok Shop authorization. Review the requested permissions there.",
    connected:
      "Seller authorization saved. Open the customer inbox to verify shop permissions, read messages and configure the new-message subscription.",
    expired:
      "The saved access token has expired. Opening the inbox attempts a secure refresh; reconnect if seller authorization has expired or been revoked.",
    unavailable: "Connection status is unavailable. Please try again later.",
    login: "Sign in to dabang.dev",
    retry: "Refresh status",
    privacy:
      "App secrets and tokens stay on the server. Message bodies are not stored here. Feishu previews are off by default; enabling them shares short previews with your configured group. You can remove app access in TikTok Shop.",
    noscript:
      "JavaScript is needed to check your saved connection status. You can sign in and use the authorization form below; configuration errors return here.",
    faqTitle: "Before you connect",
    faqs: [
      {
        q: "Can I read messages and send replies?",
        a: "You can read real conversations and messages after permissions are granted. Webhook reminders can be delivered through a configured Feishu application bot. Sending replies and marking messages read are not implemented.",
      },
      {
        q: "What access will TikTok Shop request?",
        a: "Reading messages requires both seller.authorization.info (to identify authorized shops) and seller.customer_service. Enable and approve these in Partner Center, then reauthorize. Existing authorization does not automatically gain new scopes.",
      },
      {
        q: "Is this an official TikTok product?",
        a: "Dabang Shop Assistant is an independent product by dabang.dev. It uses TikTok Shop APIs and is not represented as endorsed or certified by TikTok.",
      },
    ],
    contact: "Discuss your customer service workflow",
    errors: {
      not_configured: "Authorization is not configured yet.",
      invalid_origin: "Please start authorization from this website.",
      login_required:
        "Your sign-in session is missing or expired. Sign in and start again.",
      invalid_state:
        "This authorization request expired or could not be verified. Start a new connection from the same browser.",
      denied:
        "Authorization was cancelled or rejected by TikTok Shop. No new connection was saved.",
      missing_code:
        "TikTok Shop did not return a valid authorization code. Start again.",
      invalid_callback:
        "The callback did not match this application. Start again.",
      token_failed:
        "Token exchange failed. Start a new authorization; the old code cannot be retried.",
      token_timeout:
        "TikTok Shop did not respond in time. Start a new authorization.",
      invalid_token:
        "TikTok Shop did not return a valid seller token. No connection was saved.",
      storage_failed:
        "Authorization could not be saved. Start again after the service is restored.",
      service_unavailable:
        "The authorization service is unavailable. Try again later.",
    },
  },
  zh: {
    description:
      "面向 TikTok Shop 卖家的客服助手，支持安全授权、只读客服消息、验签 Webhook 和飞书自建应用通知，需完成平台权限与服务端配置。",
    eyebrow: "Dabang / 电商工具",
    title: "从安全连接店铺开始，构建你的客服工作流。",
    lede: "连接 TikTok Shop 店铺，读取真实客服会话，并通过飞书自建应用机器人接收新消息提醒。",
    phase: "只读客服消息 · 可选飞书摘要",
    connect: "连接 TikTok Shop",
    roadmap: "查看功能规划",
    flow: "产品方向",
    steps: ["授权卖家账号", "接收客户新消息", "通过飞书通知团队"],
    now: "已实现",
    later: "规划中",
    setup: "需配置",
    flowNote:
      "消息读取需要平台已批准且卖家已授予的权限；飞书通知需配置应用凭据与目标群。暂不提供自动回复。",
    scopeTitle: "功能边界清晰，进展如实呈现。",
    scopeIntro: "授权、消息读取与通知发送分别检查权限及配置，状态如实呈现。",
    features: [
      {
        title: "卖家授权接入",
        body: "跳转至 TikTok Shop 官方授权页，校验一次性 state，在服务端换取 Token 并加密保存。",
        ready: true,
      },
      {
        title: "Customer Service API",
        body: "分页读取真实会话与可见消息。需要 seller.authorization.info 和 seller.customer_service；不自动标记已读，不发送回复。",
        ready: true,
      },
      {
        title: "新消息 Webhook",
        body: "按原始请求体验签，去重买家新消息并持久化通知任务。每个店铺需要在平台启用订阅。",
        ready: true,
      },
      {
        title: "飞书通知",
        body: "通过飞书自建应用机器人发送消息卡片与会话链接，合并连续新消息。摘要默认关闭，可按店铺开启；需配置应用凭据、本站账号和目标群。",
        ready: true,
      },
      {
        title: "客服回复与自动化",
        body: "发送回复和标记已读仍在规划，本版本不会向买家发送消息。",
        ready: false,
      },
    ],
    authTitle: "连接你的卖家账号",
    inbox: "打开客服消息",
    authIntro:
      "先登录 dabang.dev，再前往 TikTok Shop 查看并授予权限。只有真实换取 Token 且成功保存后，才会产生连接记录。",
    checking: "正在检查连接状态…",
    unconfigured: "授权暂未开放，应用凭据与部署配置仍待完成。",
    loginRequired: "请先登录 dabang.dev，再返回此页面连接 TikTok Shop。",
    ready: "可以前往 TikTok Shop 授权，请在官方页面核对申请的权限。",
    connected:
      "卖家授权已保存。打开客服消息以验证店铺权限、查看消息并配置新消息订阅。",
    expired:
      "已保存的访问 Token 已过期，打开客服消息会尝试安全刷新；若授权失效或被撤销，请重新连接。",
    unavailable: "暂时无法检查连接状态，请稍后重试。",
    login: "登录 dabang.dev",
    retry: "刷新状态",
    privacy:
      "密钥与 Token 仅存储在服务端，不在本站持久保存消息正文。飞书摘要默认关闭；主动开启后，已配置群的成员可以看到短摘要。你可以在 TikTok Shop 移除应用访问权限。",
    noscript:
      "检查已保存的连接状态需要 JavaScript。你也可以先登录并使用下方授权表单，配置异常会返回此页面。",
    faqTitle: "连接前须知",
    faqs: [
      {
        q: "可以查看消息或发送客服回复吗？",
        a: "授予必要权限后可以查看真实会话与消息。配置飞书自建应用后可以接收新消息提醒。暂未实现发送回复或标记已读。",
      },
      {
        q: "TikTok Shop 会申请哪些权限？",
        a: "读取消息需要 seller.authorization.info（获取已授权店铺）和 seller.customer_service。在 Partner Center 开启并获准后，需要卖家重新授权；已有 Token 不会自动获得新增权限。",
      },
      {
        q: "这是 TikTok 官方产品吗？",
        a: "Dabang Shop Assistant 是 dabang.dev 的独立产品，使用 TikTok Shop API，不宣称获得 TikTok 官方背书或认证。",
      },
    ],
    contact: "聊聊你的客服工作流",
    errors: {
      not_configured: "授权配置尚未完成。",
      invalid_origin: "请从本站发起授权。",
      login_required: "登录状态缺失或已过期，请登录后重新发起授权。",
      invalid_state: "授权请求已过期或无法校验，请在同一浏览器重新连接。",
      denied: "TikTok Shop 授权已取消或被拒绝，没有保存新的连接。",
      missing_code: "TikTok Shop 未返回有效授权码，请重新连接。",
      invalid_callback: "回调参数与本应用不匹配，请重新连接。",
      token_failed: "Token 换取失败，请重新发起授权，旧授权码不可重试。",
      token_timeout: "TikTok Shop 响应超时，请重新发起授权。",
      invalid_token: "TikTok Shop 未返回有效卖家 Token，没有保存连接。",
      storage_failed: "授权未能保存，请在服务恢复后重新连接。",
      service_unavailable: "授权服务暂不可用，请稍后重试。",
    },
  },
};
