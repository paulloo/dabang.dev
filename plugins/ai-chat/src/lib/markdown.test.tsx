// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownContent } from "./markdown";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.restoreAllMocks();
});

function renderMarkdown(
  content: string,
  copyLabel = "Copy",
  copiedLabel = "Copied",
): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <MarkdownContent
        content={content}
        copyLabel={copyLabel}
        copiedLabel={copiedLabel}
      />,
    );
  });
  return container;
}

describe("MarkdownContent", () => {
  it("renders headings, paragraphs, and safe inline formatting", () => {
    const view = renderMarkdown(
      [
        "# Main Title",
        "## Section **Two**",
        "### Sub `three`",
        "",
        "Text with **bold**, *italic*, **bold *nested***, `inline **raw**`, amazon_main, and 2 * 3 * 4.",
      ].join("\n"),
    );

    expect(view.querySelector("h1")?.textContent).toBe("Main Title");
    expect(view.querySelector("h2")?.querySelector("strong")?.textContent).toBe(
      "Two",
    );
    expect(view.querySelector("h3")?.querySelector("code")?.textContent).toBe(
      "three",
    );

    const p = view.querySelector("p");
    expect(p?.querySelectorAll("strong").length).toBe(2);
    expect(p?.querySelectorAll("em").length).toBe(2);
    expect(p?.querySelector("code")?.textContent).toBe("inline **raw**");
    expect(p?.textContent).toContain("amazon_main");
    expect(p?.textContent).toContain("2 * 3 * 4");
  });

  it("renders ordered and unordered lists", () => {
    const view = renderMarkdown(
      [
        "- First **item**",
        "* Second item",
        "",
        "1. Step one",
        "2. Step `two`",
      ].join("\n"),
    );

    const ulItems = view.querySelectorAll("ul li");
    expect(ulItems).toHaveLength(2);
    expect(ulItems[0].querySelector("strong")?.textContent).toBe("item");

    const olItems = view.querySelectorAll("ol li");
    expect(olItems).toHaveLength(2);
    expect(olItems[1].querySelector("code")?.textContent).toBe("two");
  });

  it("renders fenced code blocks with language header and copy button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const view = renderMarkdown(
      ["```ts", "const x = 1;", "console.log(x);", "```"].join("\n"),
      "复制",
      "已复制",
    );

    expect(view.querySelector(".md-code-lang")?.textContent).toBe("ts");
    expect(view.querySelector("pre code")?.textContent).toBe(
      "const x = 1;\nconsole.log(x);",
    );

    const copyBtn = view.querySelector("button.md-copy-button");
    expect(copyBtn?.textContent).toBe("复制");

    await act(async () => {
      copyBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(writeText).toHaveBeenCalledWith("const x = 1;\nconsole.log(x);");
    expect(copyBtn?.textContent).toBe("已复制");
  });

  it("renders unclosed streaming code fences without breaking", () => {
    const view = renderMarkdown('```json\n{"type":"tool"');
    expect(view.querySelector(".md-code-lang")?.textContent).toBe("json");
    expect(view.querySelector("pre code")?.textContent).toBe('{"type":"tool"');
  });

  it("escapes HTML/script payloads instead of injecting raw DOM nodes", () => {
    const view = renderMarkdown(
      '<script>alert("xss")</script>\n\n<img src="x" onerror="alert(1)" />',
    );
    expect(view.querySelector("script")).toBeNull();
    expect(view.querySelector("img")).toBeNull();
    expect(view.textContent).toContain('<script>alert("xss")</script>');
    expect(view.textContent).toContain('<img src="x" onerror="alert(1)" />');
  });

  it("returns null for empty or whitespace-only content", () => {
    const view = renderMarkdown("   \n  ");
    expect(view.innerHTML).toBe("");
  });
});
