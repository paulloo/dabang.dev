export type ThumbnailPriority = "visible" | "nearby";

export interface ThumbnailQueue {
  /** 已完成或正在渲染的页忽略；已在队列中的页更新优先级。 */
  request(page: number, priority: ThumbnailPriority): void;
  /** 离开视口：visible → nearby；已是 nearby 且未开始的出队。 */
  demote(page: number): void;
  /** 清空队列与完成记录，中止正在进行的渲染，其结果不再回调。 */
  cancelAll(): void;
  readonly running: number | null;
}

export type ThumbnailQueueOptions<T> = {
  render: (page: number, signal: AbortSignal) => Promise<T>;
  onDone: (page: number, result: T) => void;
  onError: (page: number, error: unknown) => void;
  yieldBetween?: () => Promise<void>;
};

const defaultYield = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

export function createThumbnailQueue<T>(
  options: ThumbnailQueueOptions<T>,
): ThumbnailQueue {
  const yieldBetween = options.yieldBetween ?? defaultYield;
  const waiting = new Map<number, ThumbnailPriority>();
  const finished = new Set<number>();
  let running: number | null = null;
  let controller: AbortController | null = null;
  let pumping = false;

  function pickNext(): number | null {
    let best: number | null = null;
    let bestPriority: ThumbnailPriority = "nearby";
    for (const [page, priority] of waiting) {
      const outranks =
        best === null ||
        (priority === "visible" && bestPriority === "nearby") ||
        (priority === bestPriority && page < best);
      if (outranks) {
        best = page;
        bestPriority = priority;
      }
    }
    return best;
  }

  async function renderOne(page: number): Promise<void> {
    const current = new AbortController();
    controller = current;
    running = page;
    try {
      const result = await options.render(page, current.signal);
      if (!current.signal.aborted) {
        finished.add(page);
        options.onDone(page, result);
      }
    } catch (error) {
      if (!current.signal.aborted) options.onError(page, error);
    } finally {
      if (controller === current) {
        controller = null;
        running = null;
      }
    }
  }

  async function pump(): Promise<void> {
    if (pumping) return;
    pumping = true;
    try {
      for (let page = pickNext(); page !== null; page = pickNext()) {
        waiting.delete(page);
        await renderOne(page);
        await yieldBetween();
      }
    } finally {
      pumping = false;
    }
  }

  return {
    request(page, priority) {
      if (finished.has(page) || running === page) return;
      waiting.set(page, priority);
      void pump();
    },
    demote(page) {
      const priority = waiting.get(page);
      if (priority === "visible") waiting.set(page, "nearby");
      else if (priority === "nearby") waiting.delete(page);
    },
    cancelAll() {
      waiting.clear();
      finished.clear();
      controller?.abort();
      controller = null;
      running = null;
    },
    get running() {
      return running;
    },
  };
}
