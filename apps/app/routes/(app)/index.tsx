import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import { createFileRoute } from "@tanstack/react-router";
import { fetchOperations, type Operations } from "@/lib/shop-operations";

export const Route = createFileRoute("/(app)/")({ component: Dashboard });
const statusNames = {
  pending: "等待通知",
  sent: "已通知",
  failed: "发送失败",
  skipped: "已跳过",
};
const format = (value: string | null) =>
  value ? new Date(value).toLocaleString("zh-CN") : "—";
function Dashboard() {
  const [data, setData] = useState<Operations>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const current = new AbortController();
    controllerRef.current = current;
    setBusy(true);
    setError("");
    try {
      const result = await fetchOperations(current.signal);
      if (!current.signal.aborted) setData(result);
    } catch {
      if (!current.signal.aborted)
        setError("无法读取运营状态，请重试；登录过期时请重新登录。");
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);
  return (
    <div className="p-4 sm:p-6 space-y-6 min-w-0">
      <div className="flex flex-wrap gap-4 items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Shop Assistant 运营状态</h2>
          <p className="text-muted-foreground">
            当前登录账号的真实店铺、授权与通知任务。数据保留最近 30 天。
          </p>
        </div>
        <Button disabled={busy} onClick={() => void load()}>
          {busy ? "读取中…" : "刷新"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ["已同步店铺", data.shops.length],
              ["等待通知消息", data.notifications.counts.pending ?? 0],
              ["已通知消息", data.notifications.counts.sent ?? 0],
              ["发送失败消息", data.notifications.counts.failed ?? 0],
            ].map(([title, value]) => (
              <Card key={title}>
                <CardHeader>
                  <CardTitle>{title}</CardTitle>
                </CardHeader>
                <CardContent className="text-3xl">{value}</CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardHeader>
              <CardTitle>连接与配置</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p>
                飞书：
                {data.feishuConfigured ? "已配置到此账号" : "未配置到此账号"} ·
                Webhook 接收：{data.webhookEnabled ? "已启用" : "未启用"} ·
                连续消息合并窗口：{data.mergeSeconds} 秒
              </p>
              <p>
                最近接收的买家事件：
                {format(data.notifications.latest?.receivedAt ?? null)}
                。其它类型、不可见消息和签名失败请求不计入此时间。
              </p>
              {!data.connections.length && (
                <p>
                  尚无店铺授权。
                  <a className="underline" href="/zh/shop-assistant">
                    前往连接店铺
                  </a>
                </p>
              )}
              {data.connections.map((c, i) => (
                <p key={`${c.updatedAt}:${c.refreshExpiresAt}`}>
                  授权 {i + 1}：访问凭证到期 {format(c.accessExpiresAt)}
                  ；刷新凭证到期 {format(c.refreshExpiresAt)}
                  。访问凭证由服务端自动刷新。
                </p>
              ))}
              <a className="underline" href="/zh/shop-assistant/inbox">
                打开客服收件箱与摘要设置 ↗
              </a>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>店铺</CardTitle>
            </CardHeader>
            <CardContent>
              {!data.shops.length ? (
                <p>尚无已同步店铺，请在收件箱刷新。</p>
              ) : (
                <ul className="space-y-2">
                  {data.shops.map((s) => (
                    <li key={s.id} className="break-words">
                      {s.name}（{s.region}）· 摘要
                      {s.previewEnabled ? "已开启" : "未开启"} · 最近验证{" "}
                      {format(s.verifiedAt)}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>最近通知任务</CardTitle>
            </CardHeader>
            <CardContent>
              {!data.recent.length ? (
                <p>尚无接收的买家新消息事件。</p>
              ) : (
                <ul className="space-y-4">
                  {data.recent.map((r) => (
                    <li
                      key={`${r.shopId}:${r.messageId}`}
                      className="border-b pb-4 break-words"
                    >
                      <p>
                        {statusNames[r.status]} · 接收 {format(r.receivedAt)} ·
                        尝试 {r.attempts} 次
                      </p>
                      <p>
                        店铺：
                        {data.shops.find((s) => s.id === r.shopId)?.name ??
                          r.shopId}{" "}
                        · 消息：{r.messageId}
                      </p>
                      <p>
                        {r.status === "sent"
                          ? `发送时间：${format(r.sentAt)}`
                          : r.status === "pending"
                            ? `下次可重试时间：${format(r.nextAttemptAt)}`
                            : ""}
                      </p>
                      {r.lastError && (
                        <p>
                          错误：{r.lastError}
                          {r.platformCode !== null
                            ? `（${r.platformCode}）`
                            : ""}
                        </p>
                      )}
                      <a
                        className="underline"
                        href={`/zh/shop-assistant/inbox?shop=${encodeURIComponent(r.shopId)}&conversation=${encodeURIComponent(r.conversationId)}`}
                      >
                        查看会话 ↗
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
