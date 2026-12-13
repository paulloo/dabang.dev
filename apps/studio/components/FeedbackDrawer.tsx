import { defineMessages, useLocale, useMessages } from "@repo/i18n";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  getLocalSessionToken,
  isLocalRuntimeHosted,
} from "../lib/runtime-client";

const GITHUB_ISSUES_NEW_URL =
  "https://github.com/paulloo/dabang.dev/issues/new";

export type FeedbackCategory = "template_request" | "bug" | "idea";

const MIN_MESSAGE_LENGTH = 5;
const MAX_MESSAGE_LENGTH = 500;
const MAX_CONTACT_LENGTH = 120;

const feedbackMessages = defineMessages({
  en: {
    trigger: "Feedback",
    title: "Send feedback",
    subtitle: "Zero account required. Takes 10 seconds.",
    closeLabel: "Close feedback dialog",
    categoryLabel: "Feedback type",
    categories: {
      template_request: "Request a template",
      bug: "Report a bug",
      idea: "Suggestion",
    },
    placeholders: {
      template_request:
        "Which platform or workflow template would save you time? (e.g., Douyin cover, Amazon A+…)",
      bug: "What happened, and which tool or file type were you using?",
      idea: "What would make Dabang Local better for your workflow?",
    },
    messageLabel: "Details",
    minHint: "At least 5 characters",
    charCount: (count: number) => `${count} / ${MAX_MESSAGE_LENGTH}`,
    contactLabel: "Email or @handle (optional)",
    contactPlaceholder: "Email or @handle (optional)",
    privacyNote:
      "No files or browsing history are sent — only what you type here.",
    submit: "Send feedback",
    submitting: "Sending…",
    cancel: "Cancel",
    successTitle: "Thanks for your feedback!",
    successBody: "Your note has been received. We read every submission.",
    localSuccessBody:
      "Saved locally to ~/.dabang/feedback.jsonl (zero silent upload). Want to share it with the maintainers?",
    openGitHubIssue: "Open GitHub Issue",
    sendAnother: "Send another",
    done: "Close",
    errorGeneric: "Couldn't send right now. Please try again or email ",
    errorRateLimited:
      "Too many submissions right now. Please wait a moment or email ",
  },
  zh: {
    trigger: "反馈",
    title: "提交反馈",
    subtitle: "无需登录账号，10 秒即可提交。",
    closeLabel: "关闭反馈弹窗",
    categoryLabel: "反馈类型",
    categories: {
      template_request: "许愿新模板",
      bug: "反馈问题",
      idea: "功能建议",
    },
    placeholders: {
      template_request:
        "希望增加哪个平台或场景的工作流模板？（例如：抖音封面、拼多多主图…）",
      bug: "遇到了什么问题？当时在使用哪个工具或文件格式？",
      idea: "希望 Dabang Local 增加或改进什么功能？",
    },
    messageLabel: "详细说明",
    minHint: "至少输入 5 个字符",
    charCount: (count: number) => `${count} / ${MAX_MESSAGE_LENGTH}`,
    contactLabel: "邮箱或联系方式（选填）",
    contactPlaceholder: "邮箱或联系方式（选填）",
    privacyNote: "不会上传任何文件或浏览记录，仅发送你填写的文字。",
    submit: "提交反馈",
    submitting: "发送中…",
    cancel: "取消",
    successTitle: "感谢你的反馈！",
    successBody: "我们已收到你的建议，每一条反馈都会认真查看。",
    localSuccessBody:
      "已保存在本机 ~/.dabang/feedback.jsonl（遵循本地优先，默认零静默上传）。如需发送给作者，可一键打开预填好的 GitHub Issue：",
    openGitHubIssue: "打开 GitHub Issue",
    sendAnother: "再发一条",
    done: "关闭",
    errorGeneric: "暂时无法发送，请稍后重试或发邮件至 ",
    errorRateLimited: "提交过于频繁，请稍后再试或发邮件至 ",
  },
});

const CATEGORY_ORDER: readonly FeedbackCategory[] = [
  "template_request",
  "bug",
  "idea",
];

export interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  defaultCategory?: FeedbackCategory;
}

export function FeedbackModal({
  open,
  onClose,
  defaultCategory = "template_request",
}: FeedbackModalProps) {
  if (!open) {
    return null;
  }

  return (
    <FeedbackModalContent
      key={defaultCategory}
      onClose={onClose}
      defaultCategory={defaultCategory}
    />
  );
}

function FeedbackModalContent({
  onClose,
  defaultCategory = "template_request",
}: Omit<FeedbackModalProps, "open">) {
  const m = useMessages(feedbackMessages);
  const locale = useLocale();
  const titleId = useId();
  const messageId = useId();
  const contactId = useId();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [category, setCategory] = useState<FeedbackCategory>(defaultCategory);
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [status, setStatus] = useState<
    "idle" | "submitting" | "success" | "error"
  >("idle");
  const [errorKind, setErrorKind] = useState<"rate_limited" | "generic" | null>(
    null,
  );
  const [savedLocally, setSavedLocally] = useState(false);
  const [submittedIssueUrl, setSubmittedIssueUrl] = useState<string | null>(
    null,
  );

  useEffect(() => {
    textareaRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const trimmedMessage = message.trim();
  const isValid =
    trimmedMessage.length >= MIN_MESSAGE_LENGTH &&
    trimmedMessage.length <= MAX_MESSAGE_LENGTH;
  const showMinHint =
    trimmedMessage.length > 0 && trimmedMessage.length < MIN_MESSAGE_LENGTH;

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (!isValid || status === "submitting") return;

    setStatus("submitting");
    setErrorKind(null);

    const rawPath =
      typeof window !== "undefined" && window.location?.pathname
        ? window.location.pathname
        : "/";
    const page = (rawPath.startsWith("/") ? rawPath : `/${rawPath}`).slice(
      0,
      120,
    );
    const trimmedContact = contact.trim();

    try {
      const localHosted = isLocalRuntimeHosted();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (localHosted) {
        const token = getLocalSessionToken();
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers,
        body: JSON.stringify({
          category,
          message: trimmedMessage,
          page,
          locale,
          ...(trimmedContact ? { contact: trimmedContact } : {}),
        }),
      });
      if (res.ok) {
        let isLocalMode = localHosted;
        try {
          const data = (await res.json()) as { mode?: string } | null;
          if (data?.mode === "local") isLocalMode = true;
        } catch {
          // 204 or non-JSON response on hosted worker.
        }
        setSavedLocally(isLocalMode);
        if (isLocalMode) {
          const titlePrefix =
            category === "bug"
              ? "[Bug]"
              : category === "template_request"
                ? "[Template]"
                : "[Idea]";
          const issueTitle = `${titlePrefix} ${trimmedMessage.slice(0, 72)}`;
          const issueBody = [
            `Category: ${category}`,
            `Page: ${page}`,
            "",
            trimmedMessage,
            ...(trimmedContact ? ["", `Contact: ${trimmedContact}`] : []),
          ].join("\n");
          setSubmittedIssueUrl(
            `${GITHUB_ISSUES_NEW_URL}?title=${encodeURIComponent(issueTitle)}&body=${encodeURIComponent(issueBody)}`,
          );
        } else {
          setSubmittedIssueUrl(null);
        }
        setStatus("success");
        return;
      }
      setErrorKind(res.status === 429 ? "rate_limited" : "generic");
      setStatus("error");
    } catch {
      setErrorKind("generic");
      setStatus("error");
    }
  };

  const handleReset = (): void => {
    setMessage("");
    setContact("");
    setStatus("idle");
    setErrorKind(null);
    setSavedLocally(false);
    setSubmittedIssueUrl(null);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const dialog = (
    <div
      className="studio-feedback-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="studio-feedback-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="studio-feedback-head">
          <div>
            <h2 id={titleId}>{m.title}</h2>
            <p className="studio-feedback-subtitle">{m.subtitle}</p>
          </div>
          <button
            type="button"
            className="studio-feedback-close"
            aria-label={m.closeLabel}
            onClick={onClose}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {status === "success" ? (
          <div className="studio-feedback-success" role="status">
            <div className="studio-feedback-success-badge" aria-hidden="true">
              ✓
            </div>
            <h3>{m.successTitle}</h3>
            <p>{savedLocally ? m.localSuccessBody : m.successBody}</p>
            <div className="studio-feedback-actions">
              {submittedIssueUrl ? (
                <a
                  className="studio-feedback-btn-primary"
                  href={submittedIssueUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {m.openGitHubIssue} ↗
                </a>
              ) : null}
              <button
                type="button"
                className="studio-feedback-btn-muted"
                onClick={handleReset}
              >
                {m.sendAnother}
              </button>
              <button
                type="button"
                className={
                  submittedIssueUrl
                    ? "studio-feedback-btn-muted"
                    : "studio-feedback-btn-primary"
                }
                onClick={onClose}
              >
                {m.done}
              </button>
            </div>
          </div>
        ) : (
          <form className="studio-feedback-form" onSubmit={handleSubmit}>
            <div
              className="studio-feedback-categories"
              role="group"
              aria-label={m.categoryLabel}
            >
              {CATEGORY_ORDER.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="studio-feedback-pill"
                  aria-pressed={category === option}
                  onClick={() => setCategory(option)}
                >
                  {m.categories[option]}
                </button>
              ))}
            </div>

            <div className="studio-feedback-field">
              <div className="studio-feedback-field-row">
                <label htmlFor={messageId}>{m.messageLabel}</label>
                <span className="studio-feedback-counter">
                  {m.charCount(message.length)}
                </span>
              </div>
              <textarea
                ref={textareaRef}
                id={messageId}
                rows={4}
                minLength={MIN_MESSAGE_LENGTH}
                maxLength={MAX_MESSAGE_LENGTH}
                placeholder={m.placeholders[category]}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                required
              />
              {showMinHint ? (
                <p className="studio-feedback-hint">{m.minHint}</p>
              ) : null}
            </div>

            <div className="studio-feedback-field">
              <label htmlFor={contactId}>{m.contactLabel}</label>
              <input
                id={contactId}
                type="text"
                maxLength={MAX_CONTACT_LENGTH}
                placeholder={m.contactPlaceholder}
                value={contact}
                onChange={(event) => setContact(event.target.value)}
              />
            </div>

            <p className="studio-feedback-privacy">{m.privacyNote}</p>

            {status === "error" ? (
              <p className="studio-feedback-error" role="alert">
                {errorKind === "rate_limited"
                  ? m.errorRateLimited
                  : m.errorGeneric}
                <a href="mailto:hello@dabang.dev">hello@dabang.dev</a>.
              </p>
            ) : null}

            <div className="studio-feedback-actions">
              <button
                type="button"
                className="studio-feedback-btn-muted"
                onClick={onClose}
              >
                {m.cancel}
              </button>
              <button
                type="submit"
                className="studio-feedback-btn-primary"
                disabled={!isValid || status === "submitting"}
              >
                {status === "submitting" ? m.submitting : m.submit}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(dialog, document.body);
  }
  return dialog;
}

export interface FeedbackButtonProps {
  defaultCategory?: FeedbackCategory;
  label?: string;
  className?: string;
}

export function FeedbackButton({
  defaultCategory = "template_request",
  label,
  className,
}: FeedbackButtonProps) {
  const m = useMessages(feedbackMessages);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={className ?? "studio-feedback-trigger"}
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 16H10l-4.2 3.5c-.45.38-1.3.06-1.3-.54V6.5Z" />
        </svg>
        <span>{label ?? m.trigger}</span>
      </button>
      <FeedbackModal
        open={open}
        onClose={() => setOpen(false)}
        defaultCategory={defaultCategory}
      />
    </>
  );
}
