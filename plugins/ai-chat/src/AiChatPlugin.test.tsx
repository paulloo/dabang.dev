// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import {
  AiChatPlugin,
  type AiChatPluginProps,
  type ExternalLlmProvider,
} from "./AiChatPlugin";
import { LOCAL_MODELS } from "./config";
import { resetWebLlmStoreForTests } from "./lib/webllm-store";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const webLlmMocks = vi.hoisted(() => ({
  hasModelInCache: vi.fn<(id: string) => Promise<boolean>>(async () => false),
  createWebWorkerMLCEngine: vi.fn(),
}));

vi.mock("@mlc-ai/web-llm", () => ({
  hasModelInCache: webLlmMocks.hasModelInCache,
  CreateWebWorkerMLCEngine: webLlmMocks.createWebWorkerMLCEngine,
}));

let container: HTMLDivElement | null = null;
let root: Root | null = null;
const originalWorker = globalThis.Worker;

beforeEach(() => {
  resetWebLlmStoreForTests();
  setLocale("en");
  localStorage.clear();
  webLlmMocks.hasModelInCache.mockReset().mockResolvedValue(false);
  webLlmMocks.createWebWorkerMLCEngine.mockReset();

  // happy-dom has no WebGPU by default; Instant Local Router remains available.
  Object.defineProperty(navigator, "gpu", {
    configurable: true,
    value: undefined,
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  globalThis.Worker = originalWorker;
  if (root) {
    await act(async () => {
      root?.unmount();
    });
  }
  container?.remove();
  container = null;
  root = null;
});

async function mount(props: AiChatPluginProps = {}): Promise<HTMLDivElement> {
  if (!container) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }
  await act(async () => {
    root?.render(<AiChatPlugin {...props} />);
  });
  return container;
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  setter.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButton(
  view: HTMLElement,
  text: string | RegExp,
): HTMLButtonElement {
  const button = Array.from(view.querySelectorAll("button")).find((btn) =>
    typeof text === "string"
      ? btn.textContent?.includes(text)
      : text.test(btn.textContent ?? ""),
  );
  if (!button) {
    throw new Error(`Button not found: ${String(text)}`);
  }
  return button;
}

async function submitPrompt(view: HTMLElement, prompt: string): Promise<void> {
  const textarea = view.querySelector<HTMLTextAreaElement>("textarea")!;
  await act(async () => {
    setTextareaValue(textarea, prompt);
  });
  const form = view.querySelector<HTMLFormElement>("form.ai-composer-box")!;
  await act(async () => {
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
}

describe("AiChatPlugin", () => {
  it("renders all 5 selectable local models in the left rail and switches active model", async () => {
    const view = await mount();

    const modelButtons = Array.from(
      view.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    expect(modelButtons).toHaveLength(LOCAL_MODELS.length);
    for (const model of LOCAL_MODELS) {
      expect(view.textContent).toContain(model.label);
    }

    expect(modelButtons[0]?.getAttribute("aria-checked")).toBe("true");
    expect(modelButtons[0]?.dataset.modelId).toBe("Qwen3-1.7B-q4f16_1-MLC");

    const fastModelBtn = modelButtons.find(
      (btn) => btn.dataset.modelId === "Qwen3-0.6B-q4f16_1-MLC",
    )!;
    await act(async () => {
      fastModelBtn.click();
    });

    expect(fastModelBtn.getAttribute("aria-checked")).toBe("true");
    expect(modelButtons[0]?.getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem("dabang:ai-chat:model-id")).toBe(
      "Qwen3-0.6B-q4f16_1-MLC",
    );
    expect(view.querySelector(".ai-mode-badge")?.textContent).toContain(
      "Qwen3 0.6B",
    );
  });

  it("renders bilingual English and Chinese UI chrome cleanly", async () => {
    const view = await mount();
    expect(view.textContent).toContain("Local AI Workbench");
    expect(view.textContent).toContain("No WebGPU detected");
    expect(view.textContent).toContain(
      "5 Image Workflows · 9 Local Tools · Zero Upload",
    );
    expect(view.querySelector("textarea")?.getAttribute("aria-label")).toBe(
      "Chat input",
    );

    await act(async () => {
      setLocale("zh");
    });

    expect(view.textContent).toContain("本地 AI 工作台");
    expect(view.textContent).toContain("未检测到 WebGPU");
    expect(view.textContent).toContain("用简单的话解释 WebGPU 是什么");
    expect(view.querySelector("textarea")?.getAttribute("aria-label")).toBe(
      "对话输入",
    );
  });

  it("triggers Instant Local Router immediately without WebGPU for Amazon workflow", async () => {
    const renderWorkflowAction = vi.fn(
      ({
        templateId,
        initialFiles,
        initialRemoveBackground,
        onOpenFullPage,
      }) => (
        <div
          data-testid="mock-workflow-card"
          data-template-id={templateId}
          data-file-count={String(initialFiles.length)}
          data-remove-bg={String(Boolean(initialRemoveBackground))}
        >
          <button type="button" onClick={() => onOpenFullPage(templateId)}>
            Open Full Workflow
          </button>
        </div>
      ),
    );
    const onNavigate = vi.fn();

    const view = await mount({ onNavigate, renderWorkflowAction });

    await submitPrompt(view, "Prepare these for Amazon main listing");

    expect(renderWorkflowAction).toHaveBeenCalledTimes(1);
    expect(renderWorkflowAction).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: "amazon-main",
        initialFiles: [],
        initialRemoveBackground: false,
      }),
    );

    const card = view.querySelector('[data-testid="mock-workflow-card"]')!;
    expect(card.getAttribute("data-template-id")).toBe("amazon-main");

    await act(async () => {
      findButton(view, "Open Full Workflow").click();
    });
    expect(onNavigate).toHaveBeenCalledWith("/workflows/amazon-main");
  });

  it("renders the /image-privacy tool action card and invokes onNavigate when clicking Open Tool", async () => {
    const onNavigate = vi.fn();
    const view = await mount({ onNavigate });

    await submitPrompt(view, "Strip EXIF GPS from photo");

    expect(view.textContent).toContain("Image Privacy");
    expect(view.textContent).toContain("Local only · 0 bytes uploaded");

    const openToolBtn = findButton(view, "Open Tool");
    await act(async () => {
      openToolBtn.click();
    });

    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("/image-privacy");
  });

  it("collapses and expands the left workbench rail cleanly", async () => {
    const view = await mount();
    const rail = view.querySelector<HTMLElement>("aside.ai-rail")!;
    const toggleBtn = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle workspace rail"]',
    )!;

    expect(rail.hidden).toBe(false);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      toggleBtn.click();
    });

    expect(rail.hidden).toBe(true);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(
      view
        .querySelector(".ai-workbench")
        ?.classList.contains("is-rail-collapsed"),
    ).toBe(true);

    await act(async () => {
      toggleBtn.click();
    });

    expect(rail.hidden).toBe(false);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
  });

  it("attaches image thumbnails, passes them to workflow cards, and revokes object URLs on clear/unmount", async () => {
    let urlCounter = 0;
    const createSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation(() => `blob:test-thumb-${++urlCounter}`);
    const revokeSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});

    const renderWorkflowAction = vi.fn(({ templateId, initialFiles }) => (
      <div
        data-testid="attached-workflow"
        data-template-id={templateId}
        data-count={String(initialFiles.length)}
      />
    ));

    const view = await mount({ renderWorkflowAction });

    const fileInput = view.querySelector<HTMLInputElement>(
      'input[type="file"][accept="image/*"]',
    )!;
    const f1 = new File([new Uint8Array(2048)], "shoe-front.jpg", {
      type: "image/jpeg",
    });
    const f2 = new File([new Uint8Array(4096)], "shoe-side.jpg", {
      type: "image/jpeg",
    });
    Object.defineProperty(fileInput, "files", {
      value: [f1, f2],
      configurable: true,
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(view.textContent).toContain("shoe-front.jpg");
    expect(view.textContent).toContain("shoe-side.jpg");
    expect(view.textContent).toContain("2.0 KB");

    // Remove the second file before sending — its object URL is revoked immediately.
    const removeSecond = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove file shoe-side.jpg"]',
    )!;
    await act(async () => {
      removeSecond.click();
    });
    expect(revokeSpy).toHaveBeenCalledWith("blob:test-thumb-2");
    expect(view.textContent).not.toContain("shoe-side.jpg");

    await submitPrompt(
      view,
      "Prepare Amazon main images with background removal",
    );

    expect(renderWorkflowAction).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: "amazon-main",
        initialFiles: [f1],
        initialRemoveBackground: true,
      }),
    );

    // Clearing the conversation revokes the remaining message thumbnail URL.
    await act(async () => {
      findButton(view, "Clear chat").click();
    });
    expect(revokeSpy).toHaveBeenCalledWith("blob:test-thumb-1");
  });

  it("supports WebGPU multi-model loading, switching workers, collapsible reasoning, and action blocks", async () => {
    const terminatedWorkers: number[] = [];
    let workerSeq = 0;
    class MockWorker {
      id = ++workerSeq;
      terminate = vi.fn(() => {
        terminatedWorkers.push(this.id);
      });
    }
    globalThis.Worker = MockWorker as unknown as typeof Worker;

    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: {
        requestAdapter: vi.fn(async () => ({
          info: { description: "Mock WebGPU Adapter", vendor: "MockVendor" },
        })),
      },
    });

    webLlmMocks.hasModelInCache.mockImplementation(
      async (id: string) => id === "Qwen3-0.6B-q4f16_1-MLC",
    );

    const makeEngine = (chunks: string[]) => ({
      chat: {
        completions: {
          create: vi.fn(async () => ({
            async *[Symbol.asyncIterator]() {
              for (const text of chunks) {
                yield { choices: [{ delta: { content: text } }] };
              }
            },
          })),
        },
      },
      runtimeStatsText: vi.fn(async () => "42.0 tok/s"),
      interruptGenerate: vi.fn(),
      resetChat: vi.fn(async () => {}),
      unload: vi.fn(async () => {}),
    });

    webLlmMocks.createWebWorkerMLCEngine
      .mockResolvedValueOnce(
        makeEngine([
          "<think>Analyzing user product photo request</think>",
          "I matched Amazon Main Image.\n\n```dabang-action\n",
          '{"type":"workflow","templateId":"amazon-main","removeBackground":true}\n```',
        ]),
      )
      .mockResolvedValueOnce(makeEngine(["Switched to Qwen3 0.6B."]));

    const renderWorkflowAction = vi.fn(({ templateId }) => (
      <div data-testid="llm-workflow" data-id={templateId} />
    ));

    const view = await mount({ renderWorkflowAction });

    // Wait for async WebGPU cache checks across all 5 models.
    await vi.waitFor(() => {
      expect(webLlmMocks.hasModelInCache).toHaveBeenCalledTimes(
        LOCAL_MODELS.length,
      );
      expect(view.textContent).toContain("Cached");
    });
    expect(view.textContent).toContain("Mock WebGPU Adapter");
    expect(view.textContent).toContain("Download");

    // Load default model (Qwen3 1.7B).
    await act(async () => {
      findButton(view, "Load Model").click();
    });
    expect(webLlmMocks.createWebWorkerMLCEngine).toHaveBeenCalledWith(
      expect.any(MockWorker),
      "Qwen3-1.7B-q4f16_1-MLC",
      expect.any(Object),
    );
    expect(view.textContent).toContain("Model Ready");

    // Send prompt -> streams reasoning + dabang-action block.
    await submitPrompt(view, "Help me prepare this photo");

    expect(view.textContent).toContain("I matched Amazon Main Image.");
    expect(view.textContent).not.toContain("dabang-action");
    expect(view.textContent).not.toContain(
      "Analyzing user product photo request",
    );
    expect(
      view
        .querySelector('[data-testid="llm-workflow"]')
        ?.getAttribute("data-id"),
    ).toBe("amazon-main");

    // Expand reasoning disclosure.
    const reasoningBtn = findButton(view, "Show reasoning");
    await act(async () => {
      reasoningBtn.click();
    });
    expect(view.textContent).toContain("Analyzing user product photo request");
    expect(view.textContent).toContain("Hide reasoning");

    // Select another model and click Switch Model -> terminates previous worker.
    const fastBtn = view.querySelector<HTMLButtonElement>(
      'button[data-model-id="Qwen3-0.6B-q4f16_1-MLC"]',
    )!;
    await act(async () => {
      fastBtn.click();
    });

    await act(async () => {
      findButton(view, "Switch Model").click();
    });

    expect(terminatedWorkers).toContain(1);
    expect(webLlmMocks.createWebWorkerMLCEngine).toHaveBeenLastCalledWith(
      expect.any(MockWorker),
      "Qwen3-0.6B-q4f16_1-MLC",
      expect.any(Object),
    );
  });

  it("keeps WebLLM worker & loaded state alive across route unmount and remount", async () => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: {
        requestAdapter: async () => ({
          info: { description: "RTX 4060 Ti", vendor: "NVIDIA" },
        }),
      },
    });
    const terminated: number[] = [];
    let workerId = 0;
    class PersistentMockWorker {
      id = ++workerId;
      terminate() {
        terminated.push(this.id);
      }
    }
    globalThis.Worker = PersistentMockWorker as unknown as typeof Worker;
    webLlmMocks.createWebWorkerMLCEngine.mockResolvedValue({
      unload: async () => {},
      resetChat: async () => {},
      runtimeStatsText: async () => "40 tok/s",
      chat: { completions: { create: vi.fn() } },
    });

    const view = await mount();
    await act(async () => {
      findButton(view, /Download & Load|Load Model/).click();
    });
    expect(view.textContent).toContain("Model Ready");

    // Simulate navigating away from /ai-chat and coming back.
    await act(async () => {
      root?.unmount();
    });
    expect(terminated).toEqual([]);

    root = createRoot(container!);
    await act(async () => {
      root?.render(<AiChatPlugin />);
    });
    expect(container?.textContent).toContain("Model Ready");
  });

  it("streams replies directly from external Local Ollama without requiring WebGPU download", async () => {
    const streamChat = vi.fn(
      async ({
        onDelta,
      }: {
        onDelta: (c: { delta: string; reasoning: string }) => void;
      }) => {
        onDelta({ delta: "Hello from ", reasoning: "" });
        onDelta({ delta: "local RTX 4060 Ti!", reasoning: "" });
      },
    );
    const provider: ExternalLlmProvider = {
      id: "ollama-compat",
      label: { en: "Local Ollama", zh: "本机 Ollama" },
      endpoint: "http://127.0.0.1:11434",
      models: ["qwen2.5:7b", "llama3.2:3b"],
      streamChat,
    };

    const view = await mount({ externalLlm: provider });
    expect(view.textContent).toContain("Local Ollama");
    expect(view.textContent).toContain("qwen2.5:7b");

    await submitPrompt(view, "Say hi from Ollama");
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(streamChat.mock.calls[0]?.[0]).toMatchObject({
      model: "qwen2.5:7b",
    });
    expect(view.textContent).toContain("Hello from local RTX 4060 Ti!");
  });
});
