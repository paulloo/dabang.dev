// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
import { act, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EMPTY_THUMBNAILS } from "../hooks/use-page-thumbnails";
import { createEditState, editReducer } from "../lib/page-edits";
import { OrganizeMode } from "./OrganizeMode";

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

function Harness() {
  const [state, dispatch] = useReducer(editReducer, 3, createEditState);
  return (
    <>
      <input aria-label="outside" />
      <OrganizeMode
        state={state}
        dispatch={dispatch}
        thumbnails={EMPTY_THUMBNAILS}
      />
    </>
  );
}

function mount(): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<Harness />));
  return container;
}

function button(host: HTMLElement, label: string): HTMLButtonElement {
  const found =
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
    Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === label,
    );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

const cards = (host: HTMLElement) => host.querySelectorAll(".organize-card");

function press(
  key: string,
  init: KeyboardEventInit,
  target: EventTarget = window,
): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, ...init }),
    );
  });
}

describe("OrganizeMode", () => {
  it("rotates a page and announces it", () => {
    const host = mount();
    act(() => button(host, "Rotate page 2 right 90°").click());
    expect(
      cards(host)[1]
        .querySelector(".page-thumb")
        ?.getAttribute("data-rotation"),
    ).toBe("90");
    expect(host.querySelector("[aria-live]")?.textContent).toBe(
      "Page 2 rotated right, now at 90°",
    );
  });

  it("deletes, then undoes with the toolbar", () => {
    const host = mount();
    act(() => button(host, "Delete page 1").click());
    expect(cards(host)).toHaveLength(2);
    expect(host.textContent).toContain(
      "2 pages (originally 3) · 0 rotated · 1 deleted",
    );
    act(() => button(host, "Undo").click());
    expect(cards(host)).toHaveLength(3);
  });

  it("inserts a blank page after a card", () => {
    const host = mount();
    act(() => button(host, "Insert a blank page after page 1").click());
    expect(cards(host)).toHaveLength(4);
    expect(cards(host)[1].textContent).toContain("Blank page");
  });

  it("moves a page forward and disables impossible moves", () => {
    const host = mount();
    expect(button(host, "Move page 1 earlier").disabled).toBe(true);
    act(() => button(host, "Move page 3 earlier").click());
    expect(
      Array.from(cards(host)).map((card) => card.getAttribute("data-source")),
    ).toEqual(["1", "3", "2"]);
  });

  it("supports Ctrl+Z and Ctrl+Shift+Z outside text fields only", () => {
    const host = mount();
    act(() => button(host, "Delete page 1").click());
    const outside = host.querySelector<HTMLInputElement>(
      'input[aria-label="outside"]',
    );
    if (!outside) throw new Error("缺少输入框");
    press("z", { ctrlKey: true }, outside);
    expect(cards(host)).toHaveLength(2);
    press("z", { ctrlKey: true });
    expect(cards(host)).toHaveLength(3);
    press("Z", { ctrlKey: true, shiftKey: true });
    expect(cards(host)).toHaveLength(2);
  });

  it("disables undo and redo when there is no history", () => {
    const host = mount();
    expect(button(host, "Undo").disabled).toBe(true);
    expect(button(host, "Redo").disabled).toBe(true);
  });

  it("renders Chinese labels and announcements in zh", () => {
    const host = mount();
    act(() => setLocale("zh"));
    act(() => button(host, "将第 2 页右转 90 度").click());
    expect(host.querySelector("[aria-live]")?.textContent).toBe(
      "第 2 页已右转，现为 90 度",
    );
    expect(host.textContent).toContain(
      "共 3 页（原 3 页）· 已旋转 1 页 · 已删除 0 页",
    );
    expect(button(host, "撤销").disabled).toBe(false);
  });
});
