// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackButton, FeedbackModal } from "./FeedbackDrawer";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function setControlValue(
  el: HTMLTextAreaElement | HTMLInputElement,
  value: string,
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function mount(element: ReactElement): Promise<HTMLDivElement> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(element);
  });
  return container;
}

beforeEach(() => {
  setLocale("en");
  window.history.replaceState({}, "", "/workflows");
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root?.unmount();
    });
  }
  container?.remove();
  container = null;
  root = null;
  vi.restoreAllMocks();
});

describe("FeedbackDrawer", () => {
  it("opens from FeedbackButton and closes via close button, Escape, and backdrop click", async () => {
    const view = await mount(<FeedbackButton />);

    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    const trigger = view.querySelector("button")!;
    expect(trigger.textContent).toContain("Feedback");

    await act(async () => {
      trigger.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    // Close via close button
    const closeBtn = document.body.querySelector(
      'button[aria-label="Close feedback dialog"]',
    ) as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    // Reopen and close via Escape
    await act(async () => {
      trigger.click();
    });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    // Reopen and close via backdrop click
    await act(async () => {
      trigger.click();
    });
    const backdrop = document.body.querySelector(
      ".studio-feedback-backdrop",
    ) as HTMLDivElement;
    expect(backdrop).not.toBeNull();
    await act(async () => {
      backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("supports defaultCategory='template_request', custom label, and category switching", async () => {
    const view = await mount(
      <FeedbackButton
        defaultCategory="template_request"
        label="Request a template"
      />,
    );

    const trigger = view.querySelector("button")!;
    expect(trigger.textContent).toContain("Request a template");

    await act(async () => {
      trigger.click();
    });

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const pills = Array.from(
      dialog.querySelectorAll(".studio-feedback-pill"),
    ) as HTMLButtonElement[];
    expect(pills.map((p) => p.textContent)).toEqual([
      "Request a template",
      "Report a bug",
      "Suggestion",
    ]);
    expect(pills[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(pills[1]?.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      pills[1]!.click();
    });
    expect(pills[0]?.getAttribute("aria-pressed")).toBe("false");
    expect(pills[1]?.getAttribute("aria-pressed")).toBe("true");
  });

  it("validates minimum 5 trimmed characters and updates live char counter", async () => {
    await mount(
      <FeedbackModal open={true} onClose={vi.fn()} defaultCategory="bug" />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const textarea = dialog.querySelector("textarea")!;
    const submitBtn = dialog.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement;
    const counter = dialog.querySelector(".studio-feedback-counter")!;

    expect(counter.textContent).toBe("0 / 500");
    expect(submitBtn.disabled).toBe(true);

    await act(async () => {
      setControlValue(textarea, "  hi  ");
    });
    expect(counter.textContent).toBe("6 / 500");
    expect(submitBtn.disabled).toBe(true);
    expect(dialog.textContent).toContain("At least 5 characters");

    await act(async () => {
      setControlValue(textarea, "Export freezes on large PNG");
    });
    expect(submitBtn.disabled).toBe(false);
  });

  it("posts payload to /api/feedback and displays thank-you confirmation", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await mount(
      <FeedbackModal
        open={true}
        onClose={vi.fn()}
        defaultCategory="template_request"
      />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const textarea = dialog.querySelector("textarea")!;
    const contactInput = dialog.querySelector("input")!;
    const form = dialog.querySelector("form")!;

    await act(async () => {
      setControlValue(textarea, "Please add a Douyin 9:16 cover preset");
      setControlValue(contactInput, "@creator");
    });

    await act(async () => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/feedback");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      category: "template_request",
      message: "Please add a Douyin 9:16 cover preset",
      page: "/workflows",
      locale: "en",
      contact: "@creator",
    });

    expect(dialog.textContent).toContain("Thanks for your feedback!");
  });

  it("renders error fallback with hello@dabang.dev link when request fails", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "server_error" }), {
          status: 500,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await mount(
      <FeedbackModal open={true} onClose={vi.fn()} defaultCategory="idea" />,
    );

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const textarea = dialog.querySelector("textarea")!;
    const form = dialog.querySelector("form")!;

    await act(async () => {
      setControlValue(textarea, "Support AVIF batch export");
    });

    await act(async () => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    const alert = dialog.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    const mailLink = alert?.querySelector('a[href="mailto:hello@dabang.dev"]');
    expect(mailLink).not.toBeNull();
    expect(mailLink?.textContent).toBe("hello@dabang.dev");
  });

  it("localizes copy in Chinese (zh)", async () => {
    setLocale("zh");
    const view = await mount(<FeedbackButton />);

    const trigger = view.querySelector("button")!;
    expect(trigger.textContent).toContain("反馈");

    await act(async () => {
      trigger.click();
    });

    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("提交反馈");
    expect(dialog.textContent).toContain("许愿新模板");
    expect(dialog.textContent).toContain("反馈问题");
    expect(dialog.textContent).toContain("功能建议");
    expect(dialog.textContent).toContain(
      "不会上传任何文件或浏览记录，仅发送你填写的文字。",
    );
  });
});
