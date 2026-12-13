import { defineMessages, useMessages } from "@repo/i18n";
import { useState } from "react";

const bannerMessages = defineMessages({
  en: {
    badge: "Requires Dabang Local Runtime",
    title: "Run native FFmpeg, whisper.cpp & local LLMs on your own machine",
    lead: "Browser sandboxes can't hold multi-gigabyte videos or invoke native GPU engines. Start Dabang Local Runtime locally via CLI or Docker to unlock this pipeline with zero cloud upload.",
    cliLabel: "Option 1 · CLI (npx / bunx · macOS / Linux / Windows)",
    dockerLabel: "Option 2 · Docker Self-Hosted (NAS / Team LAN)",
    copy: "Copy",
    copied: "Copied",
    auditLink: "Audit Open-Core source on GitHub",
    backToTemplates: "Back to templates",
  },
  zh: {
    badge: "需要 Dabang Local Runtime",
    title: "在本机运行原生 FFmpeg、whisper.cpp 与本地大模型",
    lead: "浏览器沙箱受限于内存和原生硬件权限，无法直接跑大视频与本机 GPU 引擎。通过一行 CLI 或 Docker 在本机启动 Dabang Local Runtime，即可零上传解锁该工作流。",
    cliLabel: "方式 1 · CLI（npx / bunx · macOS / Linux / Windows）",
    dockerLabel: "方式 2 · Docker 一键自托管（NAS / 内网）",
    copy: "复制",
    copied: "已复制",
    auditLink: "在 GitHub 审计 Open-Core 源码",
    backToTemplates: "返回模板列表",
  },
});

const CLI_CMD = "npx dabang serve --dir ./media";
const DOCKER_CMD = "docker compose -f infra/docker/docker-compose.local.yml up";

export function NativeOnlyBanner({ title }: { title?: string }) {
  const m = useMessages(bannerMessages);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard may be blocked in non-HTTPS or test environments.
    }
  };

  return (
    <section
      className="wf-panel"
      aria-label={m.badge}
      style={{ display: "grid", gap: "1rem", padding: "1.5rem" }}
    >
      <div>
        <span className="studio-tag-soon">{m.badge}</span>
        <h2 style={{ marginTop: "0.5rem" }}>{title ?? m.title}</h2>
        <p style={{ opacity: 0.85, marginTop: "0.25rem" }}>{m.lead}</p>
      </div>

      <div style={{ display: "grid", gap: "0.75rem" }}>
        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>
            {m.cliLabel}
          </div>
          <div
            style={{
              display: "flex",
              gap: "0.5rem",
              alignItems: "center",
              marginTop: "0.25rem",
            }}
          >
            <code
              style={{
                flex: 1,
                padding: "0.5rem 0.75rem",
                background: "rgba(0,0,0,0.06)",
                borderRadius: "6px",
              }}
            >
              {CLI_CMD}
            </code>
            <button
              type="button"
              className="wf-btn-secondary"
              onClick={() => void handleCopy("cli", CLI_CMD)}
            >
              {copiedKey === "cli" ? m.copied : m.copy}
            </button>
          </div>
        </div>

        <div>
          <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>
            {m.dockerLabel}
          </div>
          <div
            style={{
              display: "flex",
              gap: "0.5rem",
              alignItems: "center",
              marginTop: "0.25rem",
            }}
          >
            <code
              style={{
                flex: 1,
                padding: "0.5rem 0.75rem",
                background: "rgba(0,0,0,0.06)",
                borderRadius: "6px",
              }}
            >
              {DOCKER_CMD}
            </code>
            <button
              type="button"
              className="wf-btn-secondary"
              onClick={() => void handleCopy("docker", DOCKER_CMD)}
            >
              {copiedKey === "docker" ? m.copied : m.copy}
            </button>
          </div>
        </div>
      </div>

      <div>
        <a
          href="https://github.com/paulloo/dabang.dev"
          target="_blank"
          rel="noopener noreferrer"
          className="wf-back-link"
        >
          {m.auditLink} →
        </a>
      </div>
    </section>
  );
}
