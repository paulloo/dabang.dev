import { describe, expect, it, vi } from "vitest";
import { createThumbnailQueue } from "./thumbnail-queue";

type Deferred = {
  resolve: (value: string) => void;
  reject: (error: unknown) => void;
  signal: AbortSignal;
};

function harness() {
  const calls: number[] = [];
  const pending = new Map<number, Deferred>();
  const onDone = vi.fn();
  const onError = vi.fn();
  const queue = createThumbnailQueue<string>({
    render: (page, signal) =>
      new Promise<string>((resolve, reject) => {
        calls.push(page);
        pending.set(page, { resolve, reject, signal });
      }),
    onDone,
    onError,
    yieldBetween: () => Promise.resolve(),
  });
  const settle = async () => {
    // render → renderOne → pump → yieldBetween 之间隔着多层 await，多冲几轮微任务。
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  return { queue, calls, pending, onDone, onError, settle };
}

describe("createThumbnailQueue", () => {
  it("renders one page at a time", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(2, "visible");
    await h.settle();
    expect(h.calls).toEqual([1]);
    expect(h.queue.running).toBe(1);
    h.pending.get(1)?.resolve("one");
    await h.settle();
    expect(h.onDone).toHaveBeenCalledWith(1, "one");
    expect(h.calls).toEqual([1, 2]);
  });

  it("prefers visible pages, then lower page numbers", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    await h.settle();
    h.queue.request(9, "nearby");
    h.queue.request(7, "visible");
    h.queue.request(5, "visible");
    h.pending.get(1)?.resolve("x");
    await h.settle();
    h.pending.get(5)?.resolve("x");
    await h.settle();
    h.pending.get(7)?.resolve("x");
    await h.settle();
    expect(h.calls).toEqual([1, 5, 7, 9]);
  });

  it("does not render a page twice", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(1, "visible");
    await h.settle();
    h.pending.get(1)?.resolve("x");
    await h.settle();
    h.queue.request(1, "visible");
    await h.settle();
    expect(h.calls).toEqual([1]);
  });

  it("drops a waiting nearby page on demote and lowers a visible one", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    await h.settle();
    h.queue.request(2, "nearby");
    h.queue.request(3, "visible");
    h.queue.request(4, "visible");
    h.queue.demote(2);
    h.queue.demote(3);
    h.pending.get(1)?.resolve("x");
    await h.settle();
    h.pending.get(4)?.resolve("x");
    await h.settle();
    expect(h.calls).toEqual([1, 4, 3]);
  });

  it("aborts the running render and suppresses its callbacks on cancelAll", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(2, "visible");
    await h.settle();
    h.queue.cancelAll();
    expect(h.pending.get(1)?.signal.aborted).toBe(true);
    h.pending.get(1)?.resolve("late");
    await h.settle();
    expect(h.onDone).not.toHaveBeenCalled();
    expect(h.calls).toEqual([1]);
  });

  it("accepts new work after cancelAll, including previously finished pages", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    await h.settle();
    h.pending.get(1)?.resolve("old");
    await h.settle();
    h.queue.cancelAll();
    h.queue.request(1, "visible");
    await h.settle();
    expect(h.calls).toEqual([1, 1]);
  });

  it("reports errors and continues with the next page", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(2, "visible");
    await h.settle();
    const failure = new Error("boom");
    h.pending.get(1)?.reject(failure);
    await h.settle();
    expect(h.onError).toHaveBeenCalledWith(1, failure);
    expect(h.calls).toEqual([1, 2]);
  });
});
