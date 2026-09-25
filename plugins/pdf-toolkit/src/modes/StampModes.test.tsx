// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
import { DEFAULT_SETTINGS } from "@repo/watermark-core/render";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_THUMBNAILS } from "../hooks/use-page-thumbnails";
import {
  DEFAULT_PAGE_NUMBER_OPTIONS,
  validatePageNumberOptions,
  type PageNumberOptions,
} from "../lib/page-number-options";
import { PageNumberMode } from "./PageNumberMode";
import { WatermarkMode } from "./WatermarkMode";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => setLocale("en"));

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function render(node: React.ReactNode): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(node));
  return container;
}

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

let latest: PageNumberOptions = DEFAULT_PAGE_NUMBER_OPTIONS;

function NumbersHarness() {
  const [options, setOptions] = useState(DEFAULT_PAGE_NUMBER_OPTIONS);
  latest = options;
  return (
    <PageNumberMode
      options={options}
      onChange={setOptions}
      error={validatePageNumberOptions(options)}
      previewPage={1}
      previewTotal={3}
      thumbnail={undefined}
      observe={EMPTY_THUMBNAILS.observe}
    />
  );
}

describe("PageNumberMode", () => {
  it("shows the template error while the template is invalid", () => {
    const host = render(<NumbersHarness />);
    const template = host.querySelector<HTMLInputElement>(
      "#pdf-number-template",
    );
    if (!template) throw new Error("缺少模板输入框");
    setInput(template, "第 页");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "The template must include {n}.",
    );
    setInput(template, "第 {n} 页");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(latest.template).toBe("第 {n} 页");
  });

  it("selects a position", () => {
    const host = render(<NumbersHarness />);
    const button = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Top right"]',
    );
    act(() => button?.click());
    expect(latest.position).toBe("tr");
    expect(button?.getAttribute("aria-pressed")).toBe("true");
  });

  it("renders Chinese labels and errors in zh", () => {
    const host = render(<NumbersHarness />);
    act(() => setLocale("zh"));
    expect(host.querySelector('button[aria-label="右上"]')).not.toBeNull();
    expect(host.querySelector("legend")?.textContent).toBe("位置");
    const template = host.querySelector<HTMLInputElement>(
      "#pdf-number-template",
    );
    if (!template) throw new Error("缺少模板输入框");
    setInput(template, "第 页");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "模板必须包含 {n}",
    );
  });

  it("updates numeric fields", () => {
    const host = render(<NumbersHarness />);
    setInput(host.querySelector<HTMLInputElement>("#pdf-number-start")!, "0");
    setInput(host.querySelector<HTMLInputElement>("#pdf-number-size")!, "14");
    setInput(host.querySelector<HTMLInputElement>("#pdf-number-margin")!, "36");
    expect(latest).toMatchObject({ startAt: 0, fontSize: 14, margin: 36 });
  });
});

describe("WatermarkMode", () => {
  it("offers anchor and tile placement but not free placement", () => {
    const host = render(
      <WatermarkMode
        settings={DEFAULT_SETTINGS}
        onSettingsChange={vi.fn()}
        logoFile={null}
        logoVersion={0}
        logoError={null}
        onLogoChange={vi.fn()}
        onSavePreset={vi.fn()}
        presetSaved={false}
        previewPage={1}
        thumbnail={undefined}
        observe={EMPTY_THUMBNAILS.observe}
      />,
    );
    const modes = Array.from(
      host.querySelectorAll('[aria-label="Placement mode"] button'),
    ).map((button) => button.textContent);
    expect(modes).toEqual(["Anchor", "Tile"]);
    expect(host.textContent).toContain("Page 1 preview");
    expect(
      host.querySelector('[aria-label="Watermark options"]'),
    ).not.toBeNull();
  });
});
