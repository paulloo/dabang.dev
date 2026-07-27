// @vitest-environment happy-dom
//
// Explicit per-file override: the repo-root vitest.workspace.ts doesn't reliably
// propagate each project's own environment setting, so pin it here too.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVideoQueue, type VideoQueue } from "./use-video-queue";
import type { ConversionOutput, SourceInfo } from "./types";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let created: string[] = [];
let revoked: string[] = [];
let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  created = [];
  revoked = [];
  let counter = 0;
  // happy-dom has no real object URL store; stub it so the test can assert that
  // every URL we hand out is eventually released.
  URL.createObjectURL = vi.fn(() => {
    counter += 1;
    const url = `blob:test-${counter}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  });
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function fakeFile(name: string, size = 1000): File {
  return new File([new Uint8Array(size)], name, { type: "video/mp4" });
}

function mountQueue(
  options: Parameters<typeof useVideoQueue>[0],
): { current: VideoQueue } {
  const captured = { current: null as VideoQueue | null };

  function Harness() {
    captured.current = useVideoQueue(options);
    return null;
  }

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness />);
  });

  if (!captured.current) throw new Error("Harness failed to capture the queue");
  return captured as { current: VideoQueue };
}

function unmount() {
  act(() => root?.unmount());
  root = null;
}

const okOutput: ConversionOutput = {
  bytes: new Uint8Array(400),
  filename: "a.webm",
  mimeType: "video/webm",
};

const decodableSource: SourceInfo = {
  width: 1920,
  height: 1080,
  codec: "avc",
  canDecode: true,
};

describe("useVideoQueue: enqueue", () => {
  it("accepts supported files and reports rejected ones", () => {
    const queue = mountQueue({ convert: async () => okOutput });

    act(() => {
      queue.current.addFiles([
        fakeFile("good.mp4"),
        new File([new Uint8Array(10)], "bad.txt", { type: "text/plain" }),
      ]);
    });

    expect(queue.current.items).toHaveLength(1);
    expect(queue.current.items[0].status).toBe("pending");
    expect(queue.current.error).toContain("已跳过 1 个文件");
    expect(queue.current.error).toContain("格式不支持");
  });
});

describe("useVideoQueue: probing", () => {
  it("marks an undecodable file as error without blocking the others", async () => {
    const probe = async (file: File): Promise<SourceInfo> =>
      file.name === "hevc.mp4"
        ? { width: 1920, height: 1080, codec: "hevc", canDecode: false }
        : decodableSource;

    const queue = mountQueue({ convert: async () => okOutput, probe });

    await act(async () => {
      queue.current.addFiles([fakeFile("hevc.mp4"), fakeFile("ok.mp4")]);
    });

    const [bad, good] = queue.current.items;
    expect(bad.status).toBe("error");
    expect(bad.error).toContain("HEVC/H.265");
    expect(good.status).toBe("pending");
    expect(good.source).toEqual(decodableSource);
  });
});

describe("useVideoQueue: processing", () => {
  it("processes serially — the second convert starts only after the first resolves", async () => {
    const order: string[] = [];
    const releases: Array<() => void> = [];
    const convert = (file: File) => {
      order.push(`start:${file.name}`);
      return new Promise<ConversionOutput>((resolve) => {
        releases.push(() => {
          order.push(`end:${file.name}`);
          resolve(okOutput);
        });
      });
    };

    const queue = mountQueue({ convert });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4"), fakeFile("b.mp4")]);
    });

    let pending: Promise<void>;
    act(() => {
      pending = queue.current.process();
    });

    expect(order).toEqual(["start:a.mp4"]);

    await act(async () => {
      releases[0]();
    });
    await act(async () => {
      releases[1]();
      await pending;
    });

    expect(order).toEqual([
      "start:a.mp4",
      "end:a.mp4",
      "start:b.mp4",
      "end:b.mp4",
    ]);
    expect(queue.current.items.every((item) => item.status === "done")).toBe(
      true,
    );
  });

  it("keeps going after one file fails", async () => {
    const convert = async (file: File): Promise<ConversionOutput> => {
      if (file.name === "bad.mp4") throw new Error("编码失败");
      return okOutput;
    };

    const queue = mountQueue({ convert });
    act(() => {
      queue.current.addFiles([fakeFile("bad.mp4"), fakeFile("good.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    expect(queue.current.items[0].status).toBe("error");
    expect(queue.current.items[0].error).toBe("编码失败");
    expect(queue.current.items[1].status).toBe("done");
    expect(queue.current.summary.doneCount).toBe(1);
    expect(queue.current.summary.errorCount).toBe(1);
  });

  it("errors when the queue is empty", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    await act(async () => {
      await queue.current.process();
    });
    expect(queue.current.error).toBe("请先选择视频。");
  });

  it("ignores retry() while a process() batch is still in flight", async () => {
    const convertCalls: string[] = [];
    const releases: Array<() => void> = [];
    const convert = (file: File) => {
      convertCalls.push(file.name);
      return new Promise<ConversionOutput>((resolve) => {
        releases.push(() => resolve(okOutput));
      });
    };

    const queue = mountQueue({ convert });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4"), fakeFile("b.mp4")]);
    });

    let pending: Promise<void>;
    act(() => {
      pending = queue.current.process();
    });

    expect(convertCalls).toEqual(["a.mp4"]);
    expect(queue.current.isProcessing).toBe(true);

    await act(async () => {
      await queue.current.retry(queue.current.items[0].id);
    });

    // retry() must be a no-op while process() is still running — no extra
    // convert() call for the item it targeted.
    expect(convertCalls).toEqual(["a.mp4"]);

    await act(async () => {
      releases[0]();
    });
    await act(async () => {
      releases[1]();
      await pending;
    });

    expect(convertCalls).toEqual(["a.mp4", "b.mp4"]);
    expect(queue.current.isProcessing).toBe(false);
  });

  it("skips files that are still probing", async () => {
    const convertCalls: string[] = [];
    const convert = async (file: File): Promise<ConversionOutput> => {
      convertCalls.push(file.name);
      return okOutput;
    };
    let releaseProbe: (() => void) | null = null;
    const probe = (file: File): Promise<SourceInfo> =>
      file.name === "slow.mp4"
        ? new Promise((resolve) => {
            releaseProbe = () => resolve(decodableSource);
          })
        : Promise.resolve(decodableSource);

    const queue = mountQueue({ convert, probe });
    await act(async () => {
      queue.current.addFiles([fakeFile("slow.mp4"), fakeFile("fast.mp4")]);
    });

    expect(queue.current.items[0].status).toBe("probing");
    expect(queue.current.items[1].status).toBe("pending");

    await act(async () => {
      await queue.current.process();
    });

    expect(convertCalls).toEqual(["fast.mp4"]);
    expect(queue.current.items[0].status).toBe("probing");
    expect(queue.current.items[1].status).toBe("done");

    // Release the still-pending probe so it doesn't leak past the test.
    await act(async () => {
      releaseProbe?.();
    });
  });

  it("tells the user instead of doing nothing when every file is still probing", async () => {
    const convertCalls: string[] = [];
    const convert = async (file: File): Promise<ConversionOutput> => {
      convertCalls.push(file.name);
      return okOutput;
    };
    let releaseProbe: (() => void) | null = null;
    const probe = (): Promise<SourceInfo> =>
      new Promise((resolve) => {
        releaseProbe = () => resolve(decodableSource);
      });

    const queue = mountQueue({ convert, probe });
    await act(async () => {
      queue.current.addFiles([fakeFile("slow.mp4")]);
    });

    expect(queue.current.items[0].status).toBe("probing");

    // The whole batch is still probing: pressing 开始压缩 has nothing ready
    // to run. Before the fix this was a silent no-op — no error, no spinner,
    // no state change, i.e. a dead-looking button. The file must not be
    // silently dropped: the queue still holds it, and the user gets told why
    // nothing happened instead of guessing.
    await act(async () => {
      await queue.current.process();
    });

    expect(convertCalls).toEqual([]);
    expect(queue.current.isProcessing).toBe(false);
    expect(queue.current.error).not.toBeNull();
    expect(queue.current.items).toHaveLength(1);
    expect(queue.current.items[0].status).toBe("probing");

    // Release the still-pending probe so it doesn't leak past the test.
    await act(async () => {
      releaseProbe?.();
    });
  });

  it("surfaces which files were skipped for still probing in a mixed batch", async () => {
    const convertCalls: string[] = [];
    const convert = async (file: File): Promise<ConversionOutput> => {
      convertCalls.push(file.name);
      return okOutput;
    };
    let releaseProbe: (() => void) | null = null;
    const probe = (file: File): Promise<SourceInfo> =>
      file.name === "slow.mp4"
        ? new Promise((resolve) => {
            releaseProbe = () => resolve(decodableSource);
          })
        : Promise.resolve(decodableSource);

    const queue = mountQueue({ convert, probe });
    await act(async () => {
      queue.current.addFiles([fakeFile("slow.mp4"), fakeFile("fast.mp4")]);
    });

    await act(async () => {
      await queue.current.process();
    });

    // The ready file still processes normally — this branch must not
    // regress the case already covered above — but the still-probing file
    // is not silently excluded: it stays in the queue and the user is told
    // one file was skipped, instead of the batch quietly shrinking.
    expect(convertCalls).toEqual(["fast.mp4"]);
    expect(queue.current.items[0].status).toBe("probing");
    expect(queue.current.items[1].status).toBe("done");
    expect(queue.current.error).toContain("1");

    await act(async () => {
      releaseProbe?.();
    });
  });
});

describe("useVideoQueue: object URL lifecycle", () => {
  it("releases the previous URL when an item is retried", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    const firstUrl = queue.current.items[0].result?.url;
    expect(firstUrl).toBe(created[0]);

    await act(async () => {
      await queue.current.retry(queue.current.items[0].id);
    });

    expect(revoked).toContain(firstUrl);
    expect(queue.current.items[0].result?.url).toBe(created[1]);
  });

  it("releases the URL when an item is removed", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    const url = queue.current.items[0].result?.url;
    act(() => {
      queue.current.removeItem(queue.current.items[0].id);
    });

    expect(queue.current.items).toHaveLength(0);
    expect(revoked).toContain(url);
  });

  it("releases every URL on clearAll", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4"), fakeFile("b.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    act(() => {
      queue.current.clearAll();
    });

    expect(queue.current.items).toHaveLength(0);
    expect(revoked).toEqual(expect.arrayContaining(created));
  });

  it("releases every URL on unmount", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    unmount();

    expect(revoked).toEqual(expect.arrayContaining(created));
  });
});
