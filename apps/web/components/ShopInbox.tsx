import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  inboxApi as api,
  RequestError,
  shopsResponseSchema,
  conversationPageSchema,
  messagePageSchema,
  subscriptionSchema,
  notificationPreferenceSchema,
  type Conversation,
  type Message,
  type ShopsResponse,
} from "@/lib/shop-inbox";
const copy = {
  zh: {
    title: "客服消息",
    intro:
      "读取 TikTok Shop 的真实会话和消息，不会自动标记已读。当前仅支持查看，不发送客服回复。",
    loading: "正在加载…",
    refresh: "刷新",
    more: "加载更多",
    select: "选择店铺",
    conversations: "会话",
    messages: "消息",
    empty: "暂无会话。",
    emptyMessages: "这页没有可显示的消息。",
    choose: "选择一个会话查看消息。",
    login: "登录 dabang.dev",
    back: "返回产品页",
    subscribe: "启用新消息监听",
    subscribed: "平台已确认新消息订阅",
    subscribePending: "尚未确认新消息订阅",
    feishuReady: "飞书通知已配置，买家新消息将异步通知。",
    feishuMissing: "飞书通知尚未配置到此账号，提醒会等待配置。",
    scope: "当前授权缺少 Customer Service 权限，请重新授权。",
    listenDisabled: "Webhook 尚未启用。",
    noShops: "平台未返回已授权店铺，请核对卖家授权。",
    retry: "重试",
    pending: "等待通知",
    failed: "发送失败",
    sent: "已通知",
    listenError: "订阅状态暂不可用",
    error: "暂时无法完成请求。请重试并检查平台权限。",
    errors: {
      login_required: "请登录本站后返回此页面。",
      authorization_scope_missing:
        "还缺少 seller.authorization.info（卖家授权信息）。请在 Partner Center 开启后返回产品页重新授权。",
      reauthorize_required: "授权已失效，请返回产品页重新连接。",
      customer_service_scope_missing:
        "Token 缺少 seller.customer_service，请重新授权。",
      shop_not_found: "店铺不存在或不属于此账号，请刷新店铺。",
      refresh_busy: "Token 正在刷新，请稍后重试。",
      upstream_timeout: "平台响应超时，请重试。",
      upstream_rejected: "平台拒绝请求，请检查 API 权限和市场。",
      upstream_http: "平台拒绝请求，请检查 API 权限、Token 与 IP 白名单。",
      subscription_unconfirmed: "平台尚未确认订阅，请重试。",
    },
  },
  en: {
    title: "Customer messages",
    intro:
      "Read real TikTok Shop conversations and messages without marking them as read. Viewing only; customer replies are not sent.",
    loading: "Loading…",
    refresh: "Refresh",
    more: "Load more",
    select: "Choose a shop",
    conversations: "Conversations",
    messages: "Messages",
    empty: "No conversations yet.",
    emptyMessages: "No visible messages on this page.",
    choose: "Choose a conversation to view messages.",
    login: "Sign in to dabang.dev",
    back: "Back to product",
    subscribe: "Enable new message listener",
    subscribed: "New message subscription confirmed by TikTok",
    subscribePending: "New message subscription not confirmed",
    feishuReady:
      "Feishu notifications configured. New buyer messages are delivered in the background.",
    feishuMissing:
      "Feishu is not configured for this account. Notifications wait for configuration.",
    scope:
      "Customer Service permission is missing. Reauthorize your seller account.",
    listenDisabled: "Webhook receiver is not enabled.",
    noShops: "TikTok returned no authorized shops. Check seller authorization.",
    retry: "Retry",
    pending: "Pending",
    failed: "Failed",
    sent: "Sent",
    listenError: "Subscription status unavailable",
    error: "Request unavailable. Retry and check platform permissions.",
    errors: {
      login_required: "Sign in to this website and return here.",
      authorization_scope_missing:
        "Enable seller.authorization.info in Partner Center, then return to the product page and reauthorize.",
      reauthorize_required:
        "Authorization expired. Return to the product page and reconnect.",
      customer_service_scope_missing:
        "Token lacks seller.customer_service. Reauthorize.",
      shop_not_found:
        "Shop unavailable or belongs to another account. Refresh shops.",
      refresh_busy: "Token refresh in progress. Try again shortly.",
      upstream_timeout: "Platform timed out. Retry.",
      upstream_rejected:
        "Platform rejected the request. Check API permissions and market.",
      upstream_http:
        "Platform rejected the request. Check API permissions, token and IP allowlist.",
      subscription_unconfirmed:
        "Platform did not confirm the subscription. Retry.",
    },
  },
};
export default function ShopInbox({ locale }: { locale: "zh" | "en" }) {
  const t = copy[locale];
  const product = locale === "zh" ? "/zh/shop-assistant" : "/shop-assistant";
  const [data, setData] = useState<ShopsResponse>();
  const [shop, setShop] = useState("");
  const [conversation, setConversation] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [nextConversation, setNextConversation] = useState<string | null>(null);
  const [nextMessage, setNextMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const loginUrl =
    "/admin/login?returnTo=" +
    encodeURIComponent(
      typeof window === "undefined"
        ? product + "/inbox"
        : window.location.pathname + window.location.search,
    );
  function explain(e: unknown) {
    if (e instanceof RequestError) {
      setNeedsLogin(e.reason === "login_required");
      return (
        (Object.hasOwn(t.errors, e.reason)
          ? t.errors[e.reason as keyof typeof t.errors]
          : t.error) + (e.code !== undefined ? ` (${e.code})` : "")
      );
    }
    return t.error;
  }
  async function togglePreview() {
    const enabled =
      data?.notificationPreferences.find((p) => p.shopId === shop)
        ?.previewEnabled ?? false;
    await run(async (signal) => {
      const result = await api(
        `/api/shop-assistant/shops/${encodeURIComponent(shop)}/notification-preferences`,
        signal,
        notificationPreferenceSchema,
        "POST",
        { previewEnabled: !enabled },
      );
      if (!signal.aborted)
        setData(
          (old) =>
            old && {
              ...old,
              notificationPreferences: old.notificationPreferences.map((p) =>
                p.shopId === result.shopId ? result : p,
              ),
            },
        );
    });
  }
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    controllerRef.current?.abort();
    const c = new AbortController();
    controllerRef.current = c;
    setBusy(true);
    setError("");
    try {
      await work(c.signal);
    } catch (e) {
      if (!c.signal.aborted && mountedRef.current) setError(explain(e));
    } finally {
      if (!c.signal.aborted && mountedRef.current) setBusy(false);
    }
  }
  async function loadMessages(
    selectedShop: string,
    id: string,
    cursor?: string,
    signal?: AbortSignal,
  ) {
    const load = async (s: AbortSignal) => {
      const page = await api<{
        messages: Message[];
        nextCursor: string | null;
      }>(
        `/api/shop-assistant/shops/${encodeURIComponent(selectedShop)}/conversations/${encodeURIComponent(id)}/messages${cursor ? "?cursor=" + encodeURIComponent(cursor) : ""}`,
        s,
        messagePageSchema,
      );
      if (s.aborted) return;
      setMessages((old) =>
        cursor
          ? [
              ...old,
              ...page.messages.filter((m) => !old.some((x) => x.id === m.id)),
            ]
          : page.messages,
      );
      setNextMessage(page.nextCursor);
    };
    if (signal) await load(signal);
    else await run(load);
  }
  async function loadConversations(
    selectedShop: string,
    cursor?: string,
    signal?: AbortSignal,
  ) {
    const load = async (s: AbortSignal) => {
      const page = await api(
        `/api/shop-assistant/shops/${encodeURIComponent(selectedShop)}/conversations${cursor ? "?cursor=" + encodeURIComponent(cursor) : ""}`,
        s,
        conversationPageSchema,
      );
      if (s.aborted) return;
      setConversations((old) =>
        cursor
          ? [
              ...old,
              ...page.conversations.filter(
                (c) => !old.some((x) => x.id === c.id),
              ),
            ]
          : page.conversations,
      );
      setNextConversation(page.nextCursor);
    };
    if (signal) await load(signal);
    else await run(load);
  }
  async function checkSubscription(selectedShop: string, signal: AbortSignal) {
    try {
      const result = await api(
        `/api/shop-assistant/shops/${encodeURIComponent(selectedShop)}/webhook`,
        signal,
        subscriptionSchema,
      );
      if (!signal.aborted) setSubscribed(result.subscribed);
    } catch {
      if (!signal.aborted) setSubscribed(null);
    }
  }
  function rememberSelection(selectedShop: string, selectedConversation = "") {
    const url = new URL(window.location.href);
    if (selectedShop) url.searchParams.set("shop", selectedShop);
    else url.searchParams.delete("shop");
    if (selectedConversation)
      url.searchParams.set("conversation", selectedConversation);
    else url.searchParams.delete("conversation");
    window.history.replaceState(null, "", url.pathname + url.search);
  }
  function chooseShop(value: string) {
    rememberSelection(value);
    setShop(value);
    setConversation("");
    setMessages([]);
    setConversations([]);
    setNextMessage(null);
    setNextConversation(null);
    setSubscribed(null);
    void run(async (signal) => {
      await loadConversations(value, undefined, signal);
      await checkSubscription(value, signal);
    });
  }
  async function initialize(refresh = false) {
    setData(undefined);
    setShop("");
    setConversation("");
    setMessages([]);
    setConversations([]);
    setNextMessage(null);
    setNextConversation(null);
    setSubscribed(null);
    await run(async (signal) => {
      const load = () =>
        api("/api/shop-assistant/shops", signal, shopsResponseSchema);
      let result = await load();
      if (
        (refresh || result.shops.length === 0) &&
        !signal.aborted
      ) {
        await api(
          "/api/shop-assistant/shops/sync",
          signal,
          z.object({ shops: z.array(z.unknown()) }).passthrough(),
          "POST",
        );
        result = await load();
      }
      if (signal.aborted) return;
      setData(result);
      setNeedsLogin(false);
      const query = new URLSearchParams(location.search);
      const selected =
        result.shops.find((s) => s.id === query.get("shop"))?.id ??
        result.shops[0]?.id ??
        "";
      setShop(selected);
      setConversation("");
      setMessages([]);
      setConversations([]);
      setSubscribed(null);
      if (selected && result.customerServiceGranted) {
        await loadConversations(selected, undefined, signal);
        await checkSubscription(selected, signal);
        const id = query.get("conversation");
        if (id && /^[A-Za-z0-9_-]{1,128}$/.test(id)) {
          setConversation(id);
          await loadMessages(selected, id, undefined, signal);
        }
      }
    });
  }
  const initializeRef = useRef(initialize);
  useEffect(() => {
    mountedRef.current = true;
    void initializeRef.current();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);
  return (
    <div className="shop-inbox">
      <div className="inbox-heading">
        <div>
          <h1>{t.title}</h1>
          <p>{t.intro}</p>
        </div>
        <a href={product}>{t.back} ↗</a>
      </div>
      <div className="inbox-toolbar">
        <label>
          {t.select}
          <select
            value={shop}
            disabled={busy || !data?.customerServiceGranted}
            onChange={(e) => chooseShop(e.target.value)}
          >
            <option value="">—</option>
            {data?.shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.region})
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy} onClick={() => void initialize(true)}>
          {t.refresh}
        </button>
      </div>
      {error && (
        <div className="inbox-error" role="alert">
          <p>{error}</p>
          <button disabled={busy} onClick={() => void initialize(true)}>
            {t.retry}
          </button>
          {needsLogin ? (
            <a href={loginUrl}>{t.login}</a>
          ) : (
            <a href={product}>{t.back}</a>
          )}
        </div>
      )}
      {busy && <p role="status">{t.loading}</p>}
      {data && !data.customerServiceGranted && (
        <p className="inbox-error">
          {t.scope} <a href={product}>{t.back}</a>
        </p>
      )}
      {data?.shops.length === 0 && <p>{t.noShops}</p>}
      {data && (
        <aside className="inbox-integrations">
          <p>{data.feishuConfigured ? t.feishuReady : t.feishuMissing}</p>
          <p>
            {locale === "zh"
              ? `同一会话的新消息按 ${data.mergeSeconds} 秒窗口合并，计数以消息条数为单位。`
              : `New messages in a conversation merge within ${data.mergeSeconds}s. Counts represent messages.`}
          </p>
          {shop && data.feishuConfigured && (
            <div>
              <label
                style={{ display: "flex", gap: ".6rem", alignItems: "center" }}
              >
                <input
                  type="checkbox"
                  checked={
                    data.notificationPreferences.find((p) => p.shopId === shop)
                      ?.previewEnabled ?? false
                  }
                  disabled={busy}
                  onChange={() => void togglePreview()}
                />
                {locale === "zh"
                  ? "将此店铺的消息摘要发送到已配置的飞书群"
                  : "Send this shop’s message previews to the configured Feishu group"}
              </label>
              <p>
                {locale === "zh"
                  ? "开启后，群成员可看到最多 200 字符的文本摘要；常见电话号码、邮箱与链接会被遮盖。图片和视频显示消息类型，完整会话仍需本站登录查看。"
                  : "Group members can see previews up to 200 characters. Common phone numbers, emails and links are masked. Media shows its type. Full conversations require website sign-in."}
              </p>
            </div>
          )}
          <p>
            <a href="/admin">
              {locale === "zh"
                ? "查看通知任务与运营状态 ↗"
                : "Notification delivery status ↗"}
            </a>
          </p>
          <p>
            {t.pending}: {data.notifications.counts.pending ?? 0} · {t.sent}:{" "}
            {data.notifications.counts.sent ?? 0} · {t.failed}:{" "}
            {data.notifications.counts.failed ?? 0}
          </p>
          <p>
            {!data.webhookEnabled
              ? t.listenDisabled
              : subscribed === true
                ? t.subscribed
                : subscribed === false
                  ? t.subscribePending
                  : t.listenError}
          </p>
          {shop && data.webhookEnabled && data.customerServiceGranted && (
            <button
              disabled={busy}
              onClick={() =>
                void run(async (signal) => {
                  const result = await api(
                    `/api/shop-assistant/shops/${encodeURIComponent(shop)}/webhook`,
                    signal,
                    subscriptionSchema,
                    "POST",
                  );
                  if (!signal.aborted) setSubscribed(result.subscribed);
                })
              }
            >
              {t.subscribe}
            </button>
          )}
        </aside>
      )}
      <div className="inbox-columns">
        <section aria-label={t.conversations}>
          <h2>{t.conversations}</h2>
          {data &&
            data.customerServiceGranted &&
            !error &&
            !busy &&
            conversations.length === 0 && <p>{t.empty}</p>}
          <ul>
            {conversations.map((c) => (
              <li key={c.id}>
                <button
                  disabled={busy}
                  aria-pressed={conversation === c.id}
                  onClick={() => {
                    rememberSelection(shop, c.id);
                    setConversation(c.id);
                    setMessages([]);
                    setNextMessage(null);
                    void loadMessages(shop, c.id);
                  }}
                >
                  <strong>{c.id}</strong>
                  <span>{c.preview || "—"}</span>
                  <small>{c.unreadCount}</small>
                </button>
              </li>
            ))}
          </ul>
          {nextConversation && (
            <button
              disabled={busy}
              onClick={() => void loadConversations(shop, nextConversation)}
            >
              {t.more}
            </button>
          )}
        </section>
        <section aria-label={t.messages}>
          <h2>{t.messages}</h2>
          {!conversation && <p>{t.choose}</p>}
          {conversation && !busy && !error && messages.length === 0 && (
            <p>{t.emptyMessages}</p>
          )}
          <ul className="inbox-messages">
            {messages.map((m) => (
              <li key={m.id}>
                <small>
                  {(
                    {
                      BUYER: locale === "zh" ? "买家" : "Buyer",
                      SHOP: locale === "zh" ? "卖家" : "Seller",
                      ROBOT: locale === "zh" ? "机器人" : "Robot",
                      SYSTEM: locale === "zh" ? "系统" : "System",
                    } as Record<string, string>
                  )[m.role] ?? m.role}{" "}
                  ·{" "}
                  {new Date(m.createdAt * 1000).toLocaleString(
                    locale === "zh" ? "zh-CN" : "en-US",
                  )}
                </small>
                <p>{m.text}</p>
              </li>
            ))}
          </ul>
          {conversation && (
            <button
              disabled={busy}
              onClick={() => void loadMessages(shop, conversation)}
            >
              {t.refresh}
            </button>
          )}
          {nextMessage && (
            <button
              disabled={busy}
              onClick={() => void loadMessages(shop, conversation, nextMessage)}
            >
              {t.more}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
