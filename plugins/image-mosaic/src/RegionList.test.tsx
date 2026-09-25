// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来（与 RegionCanvas.test.tsx 同样的理由）。
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegionList, type RegionListProps } from "./RegionList";
import { createRegion, type Region } from "./lib/regions";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

/**
 * React overrides `HTMLInputElement.prototype.value`'s setter on the instance
 * to track the last value it rendered; writing `input.value = x` directly calls
 * that overridden setter too, so React sees no change and never fires its
 * synthetic onChange. Going through the native prototype setter first is the
 * same trick `@testing-library/user-event` uses internally.
 */
function setInputValue(input: HTMLInputElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

const mosaicRegion = createRegion(
  { kind: "rect", rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } },
  "mosaic",
  "r1",
);
const solidRegion = createRegion(
  { kind: "rect", rect: { x: 0.4, y: 0.4, width: 0.2, height: 0.2 } },
  "solid",
  "r2",
);
const strokeRegion = createRegion(
  {
    kind: "stroke",
    points: [
      { x: 0, y: 0 },
      { x: 0.1, y: 0.1 },
    ],
    radius: 10,
  },
  "blur",
  "r3",
);

/** 真正受控地包一层本地 state，让 onUpdate/onDelete 产生的变化能反映回渲染结果。 */
function Harness(props: {
  initial: Region[];
  onSelect?: (id: string) => void;
}) {
  const [regions, setRegions] = useState<Region[]>(props.initial);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <RegionList
      regions={regions}
      selectedId={selectedId}
      onSelect={(id) => {
        setSelectedId(id);
        props.onSelect?.(id);
      }}
      onUpdate={(id, patch) =>
        setRegions((prev) =>
          prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        )
      }
      onAdjustStrength={(id, strength) =>
        setRegions((prev) =>
          prev.map((r) => (r.id === id ? { ...r, strength } : r)),
        )
      }
      onCommitStrength={() => {}}
      onDelete={(id) => setRegions((prev) => prev.filter((r) => r.id !== id))}
    />
  );
}

function mount(props: Partial<RegionListProps> = {}): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const base: RegionListProps = {
    regions: [mosaicRegion, solidRegion],
    selectedId: null,
    onSelect: () => {},
    onUpdate: () => {},
    onAdjustStrength: () => {},
    onCommitStrength: () => {},
    onDelete: () => {},
  };
  act(() => {
    root?.render(<RegionList {...base} {...props} />);
  });
  return container;
}

function mountHarness(initial: Region[]): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness initial={initial} />);
  });
  return container;
}

describe("RegionList: 空态", () => {
  it("没有区域时显示提示文案而不是空列表", () => {
    const panel = mount({ regions: [] });
    expect(panel.querySelector("ul")).toBeNull();
    expect(panel.textContent).toContain("No redacted areas yet");
  });
});

describe("RegionList: 行选择", () => {
  it("点击一行调用 onSelect 并带上该行的 id", () => {
    const onSelect = vi.fn();
    const panel = mount({ onSelect });
    const rows = panel.querySelectorAll("li");
    act(() => (rows[1] as HTMLElement).click());
    expect(onSelect).toHaveBeenCalledWith("r2");
  });

  it("选中行带有 is-selected class，未选中行没有", () => {
    const panel = mount({ selectedId: "r2" });
    const rows = Array.from(panel.querySelectorAll("li"));
    expect(rows[0].className).not.toContain("is-selected");
    expect(rows[1].className).toContain("is-selected");
  });
});

describe("RegionList: 效果与强度", () => {
  it("mosaic 效果显示强度滑杆，隐藏颜色选择器", () => {
    const panel = mount({ regions: [mosaicRegion] });
    expect(panel.querySelector('input[type="range"]')).not.toBeNull();
    expect(panel.querySelector('input[type="color"]')).toBeNull();
  });

  it("solid 效果隐藏强度滑杆，显示颜色选择器", () => {
    const panel = mount({ regions: [solidRegion] });
    expect(panel.querySelector('input[type="range"]')).toBeNull();
    expect(panel.querySelector('input[type="color"]')).not.toBeNull();
  });

  it("强度滑杆的 min/max 取自该效果的 STRENGTH_RANGE，切效果后跟着变", () => {
    const panel = mountHarness([mosaicRegion]);
    const range = panel.querySelector<HTMLInputElement>('input[type="range"]');
    expect(range?.min).toBe("2");
    expect(range?.max).toBe("120");

    const select = panel.querySelector<HTMLSelectElement>("select");
    act(() => {
      if (!select) throw new Error("未找到效果下拉框");
      select.value = "blur";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const rangeAfter = panel.querySelector<HTMLInputElement>(
      'input[type="range"]',
    );
    expect(rangeAfter?.min).toBe("1");
    expect(rangeAfter?.max).toBe("100");
  });

  it("切换效果下拉框调用 onUpdate 且带上新效果", () => {
    const onUpdate = vi.fn();
    const panel = mount({ regions: [mosaicRegion], onUpdate });
    const select = panel.querySelector<HTMLSelectElement>("select");
    act(() => {
      if (!select) throw new Error("未找到效果下拉框");
      select.value = "solid";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onUpdate).toHaveBeenCalledWith("r1", { effect: "solid" });
  });

  it("拖动强度滑杆调用 onAdjustStrength 而不是 onUpdate——拖动中的每个刻度都要能合并成一步撤销", () => {
    const onUpdate = vi.fn();
    const onAdjustStrength = vi.fn();
    const panel = mount({
      regions: [mosaicRegion],
      onUpdate,
      onAdjustStrength,
    });
    const range = panel.querySelector<HTMLInputElement>('input[type="range"]');
    act(() => {
      if (!range) throw new Error("未找到强度滑杆");
      setInputValue(range, "40");
    });
    expect(onAdjustStrength).toHaveBeenCalledWith("r1", 40);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("松开滑杆（pointerup）或松开按键（keyup）时调用 onCommitStrength", () => {
    const onCommitStrength = vi.fn();
    const panel = mount({ regions: [mosaicRegion], onCommitStrength });
    const range = panel.querySelector<HTMLInputElement>('input[type="range"]');
    if (!range) throw new Error("未找到强度滑杆");

    act(
      () => void range.dispatchEvent(new Event("pointerup", { bubbles: true })),
    );
    expect(onCommitStrength).toHaveBeenCalledTimes(1);

    act(() => void range.dispatchEvent(new Event("keyup", { bubbles: true })));
    expect(onCommitStrength).toHaveBeenCalledTimes(2);
  });

  it("切换颜色选择器调用 onUpdate 且带上新颜色", () => {
    const onUpdate = vi.fn();
    const panel = mount({ regions: [solidRegion], onUpdate });
    const color = panel.querySelector<HTMLInputElement>('input[type="color"]');
    act(() => {
      if (!color) throw new Error("未找到颜色选择器");
      setInputValue(color, "#ff0000");
    });
    expect(onUpdate).toHaveBeenCalledWith("r2", { color: "#ff0000" });
  });
});

describe("RegionList: 形状标签", () => {
  it("矩形区域显示「矩形区域 N」，涂抹区域显示「涂抹区域 N」", () => {
    const panel = mount({ regions: [mosaicRegion, strokeRegion] });
    const rows = panel.querySelectorAll(".mosaic-region-row");
    // 按行断言，而不是只看整个面板的 textContent 里有没有出现这两个字——
    // 后者哪怕两个标签被错配到对方的行上也会通过，测不出真正的映射关系。
    expect(rows[0].querySelector(".mosaic-region-shape")?.textContent).toBe(
      "Box 1",
    );
    expect(rows[1].querySelector(".mosaic-region-shape")?.textContent).toBe(
      "Brushed area 2",
    );
  });
});

describe("RegionList: 涂抹限制说明", () => {
  it("列表上方始终显示涂抹区域不能拖动、需删除后重画的说明", () => {
    const withRegions = mount({ regions: [mosaicRegion] });
    expect(withRegions.querySelector(".mosaic-hint")?.textContent).toContain(
      "Brushed areas can't be dragged on the image",
    );
    expect(withRegions.querySelector(".mosaic-hint")?.textContent).toContain(
      "brush again",
    );
  });

  it("列表为空时说明依然显示", () => {
    const empty = mount({ regions: [] });
    expect(empty.querySelector(".mosaic-hint")).not.toBeNull();
  });
});

describe("RegionList: 涂抹区域也能改效果与删除", () => {
  it("涂抹区域行的效果下拉框调用 onUpdate 且带上新效果", () => {
    const onUpdate = vi.fn();
    const panel = mount({ regions: [strokeRegion], onUpdate });
    const select = panel.querySelector<HTMLSelectElement>("select");
    act(() => {
      if (!select) throw new Error("未找到效果下拉框");
      select.value = "solid";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onUpdate).toHaveBeenCalledWith("r3", { effect: "solid" });
  });

  it("涂抹区域行的删除按钮调用 onDelete", () => {
    const onDelete = vi.fn();
    const panel = mount({ regions: [strokeRegion], onDelete });
    const deleteButton = panel.querySelector<HTMLButtonElement>(
      "[aria-label^=Delete]",
    );
    act(() => deleteButton?.click());
    expect(onDelete).toHaveBeenCalledWith("r3");
  });

  it("从列表中删除后涂抹区域行消失", () => {
    const panel = mountHarness([mosaicRegion, strokeRegion]);
    expect(panel.querySelectorAll("li")).toHaveLength(2);
    const deleteButton = panel.querySelectorAll<HTMLButtonElement>(
      "[aria-label^=Delete]",
    )[1];
    act(() => deleteButton.click());
    expect(panel.querySelectorAll("li")).toHaveLength(1);
    expect(
      panel.querySelector(".mosaic-region-shape")?.textContent,
    ).not.toContain("Brushed");
  });
});

describe("RegionList: 删除", () => {
  it("点击删除按钮调用 onDelete 且不触发 onSelect", () => {
    const onDelete = vi.fn();
    const onSelect = vi.fn();
    const panel = mount({ regions: [mosaicRegion], onDelete, onSelect });
    const deleteButton = panel.querySelector<HTMLButtonElement>(
      "[aria-label^=Delete]",
    );
    act(() => deleteButton?.click());
    expect(onDelete).toHaveBeenCalledWith("r1");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("删除后该行从列表中移除", () => {
    const panel = mountHarness([mosaicRegion, solidRegion]);
    expect(panel.querySelectorAll("li")).toHaveLength(2);
    const deleteButton = panel.querySelectorAll<HTMLButtonElement>(
      "[aria-label^=Delete]",
    )[0];
    act(() => deleteButton.click());
    expect(panel.querySelectorAll("li")).toHaveLength(1);
  });
});

describe("RegionList: 中文界面", () => {
  it("zh 下区域名称、半径与删除按钮都是中文", () => {
    const regions = [
      createRegion({
        kind: "rect",
        rect: { x: 0, y: 0, width: 0.1, height: 0.1 },
      }),
      createRegion({
        kind: "stroke",
        points: [{ x: 0.1, y: 0.1 }],
        radius: 12,
      }),
    ];
    const panel = mount({ regions });
    act(() => setLocale("zh"));

    const rows = panel.querySelectorAll(".mosaic-region-row");
    expect(rows[0].querySelector(".mosaic-region-shape")?.textContent).toBe(
      "矩形区域 1",
    );
    expect(rows[1].querySelector(".mosaic-region-radius")?.textContent).toBe(
      "半径 12px",
    );
    expect(
      panel.querySelector("[aria-label='删除第 2 个区域']"),
    ).not.toBeNull();
  });
});
