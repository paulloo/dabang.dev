// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来，这里再钉一次（与 WatermarkPreview.test.tsx 同样的理由）。
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WatermarkControls } from "./WatermarkControls";
import {
  DEFAULT_SETTINGS,
  type WatermarkSettings,
} from "../lib/watermark-settings";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

/**
 * 真正受控地包一层本地 state：一连串点击（先切类型、再切定位模式、再点某个
 * 锚点）要像真实使用一样逐步生效，而不是每次都拿到同一份初始 props。定义在
 * 模块顶层而不是 `mount()` 内部——嵌套在函数里的组件每次调用都会是新的组件
 * 身份，React 会把它当成一棵全新的树。
 */
function Harness({ allowFreePlacement }: { allowFreePlacement?: boolean }) {
  const [settings, setSettings] = useState<WatermarkSettings>(DEFAULT_SETTINGS);
  const [presetSaved, setPresetSaved] = useState(false);
  return (
    <WatermarkControls
      settings={settings}
      onSettingsChange={setSettings}
      logoFileName={null}
      onLogoFileChange={() => {}}
      onSavePreset={() => setPresetSaved(true)}
      presetSaved={presetSaved}
      allowFreePlacement={allowFreePlacement}
    />
  );
}

function mount(options: { allowFreePlacement?: boolean } = {}): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness allowFreePlacement={options.allowFreePlacement} />);
  });
  if (!container.firstElementChild) throw new Error("面板未渲染");
  return container;
}

function clickButton(
  root: HTMLElement,
  matcher: (el: HTMLButtonElement) => boolean,
): void {
  const buttons = Array.from(root.querySelectorAll("button"));
  const target = buttons.find((btn): btn is HTMLButtonElement => matcher(btn));
  if (!target) throw new Error("未找到匹配的按钮");
  act(() => target.click());
}

describe("WatermarkControls — 内容分组切换", () => {
  it("默认是文字水印，能看到文本输入框而看不到 Logo 文件选择", () => {
    const panel = mount();
    expect(panel.querySelector('input[type="text"]')).not.toBeNull();
    expect(panel.querySelector('input[type="file"]')).toBeNull();
  });

  it("点击 Logo 切换类型后，文本输入框消失、文件选择出现", () => {
    const panel = mount();
    clickButton(panel, (btn) => btn.textContent === "Logo");

    expect(panel.querySelector('input[type="text"]')).toBeNull();
    expect(panel.querySelector('input[type="file"]')).not.toBeNull();
  });

  it("切到 Logo 再切回文字，文本输入框重新出现", () => {
    const panel = mount();
    clickButton(panel, (btn) => btn.textContent === "Logo");
    // 中间态必须真的切换过去了——否则「切回文字」这一步就算 switchKind 整个
    // 是空操作也会碰巧通过（因为从未离开过文字状态）。
    expect(panel.querySelector('input[type="file"]')).not.toBeNull();

    clickButton(panel, (btn) => btn.textContent === "Text");

    expect(panel.querySelector('input[type="text"]')).not.toBeNull();
    expect(panel.querySelector('input[type="file"]')).toBeNull();
  });
});

describe("WatermarkControls — 定位分组切换", () => {
  it("默认是锚点模式，能看到 3x3 锚点网格", () => {
    const panel = mount();
    expect(panel.querySelectorAll(".anchor-grid button")).toHaveLength(9);
  });

  it("切到自由模式后，锚点网格消失，出现拖拽提示", () => {
    const panel = mount();
    clickButton(panel, (btn) => btn.textContent === "Free");

    expect(panel.querySelectorAll(".anchor-grid button")).toHaveLength(0);
    expect(panel.textContent).toContain("Drag on the preview");
  });

  it("allowFreePlacement 为 false 时不提供自由模式", () => {
    const panel = mount({ allowFreePlacement: false });
    const labels = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(
        '[aria-label="Placement mode"] button',
      ),
    ).map((btn) => btn.textContent);
    expect(labels).toEqual(["Anchor", "Tile"]);
  });

  it("切到平铺模式后，出现角度与间距滑杆", () => {
    const panel = mount();
    clickButton(panel, (btn) => btn.textContent === "Tile");

    expect(panel.querySelector("#wm-tile-angle")).not.toBeNull();
    expect(panel.querySelector("#wm-tile-gap-x")).not.toBeNull();
    expect(panel.querySelector("#wm-tile-gap-y")).not.toBeNull();
  });

  it("锚点模式下点击某个锚点按钮，该按钮变为选中态", () => {
    const panel = mount();
    const buttons = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".anchor-grid button"),
    );
    const topLeft = buttons.find(
      (btn) => btn.getAttribute("aria-label") === "Top left",
    );
    if (!topLeft) throw new Error("未找到左上角锚点按钮");

    expect(topLeft.getAttribute("aria-pressed")).toBe("false");
    act(() => topLeft.click());
    expect(topLeft.getAttribute("aria-pressed")).toBe("true");

    // 默认锚点是右下,点完左上后右下应该不再是选中态。
    const bottomRight = buttons.find(
      (btn) => btn.getAttribute("aria-label") === "Bottom right",
    );
    expect(bottomRight?.getAttribute("aria-pressed")).toBe("false");
  });

  it("切到平铺模式后,通用分组的旋转角滑杆被禁用", () => {
    const panel = mount();
    clickButton(panel, (btn) => btn.textContent === "Tile");

    const rotation = panel.querySelector<HTMLInputElement>("#wm-rotation");
    expect(rotation?.disabled).toBe(true);
  });
});

describe("WatermarkControls — 预设保存", () => {
  it("点击「保存为默认」调用 onSavePreset 并显示反馈文案", () => {
    const onSavePreset = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <WatermarkControls
          settings={DEFAULT_SETTINGS}
          onSettingsChange={() => {}}
          logoFileName={null}
          onLogoFileChange={() => {}}
          onSavePreset={onSavePreset}
          presetSaved={false}
        />,
      );
    });

    clickButton(container, (btn) => btn.textContent === "Save as default");
    expect(onSavePreset).toHaveBeenCalledTimes(1);
  });

  it("未传 onSavePreset 时不渲染旧的保存按钮", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <WatermarkControls
          settings={DEFAULT_SETTINGS}
          onSettingsChange={() => {}}
          logoFileName={null}
          onLogoFileChange={() => {}}
        />,
      );
    });

    expect(container.textContent).not.toContain("Save as default");
  });
});

describe("WatermarkControls — 中文界面", () => {
  it("切换到 zh 后显示中文文案，切到文字时默认文本也是中文", () => {
    const panel = mount();
    act(() => setLocale("zh"));

    expect(panel.textContent).toContain("水印内容");
    expect(panel.textContent).toContain("保存为默认");
    clickButton(panel, (btn) => btn.textContent === "Logo");
    clickButton(panel, (btn) => btn.textContent === "文字");
    expect(
      panel.querySelector<HTMLInputElement>('input[type="text"]')?.value,
    ).toBe("仅供验证使用");
  });
});
