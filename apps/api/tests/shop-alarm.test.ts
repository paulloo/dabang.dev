import { describe, expect, it, vi } from "vitest";
import {
  ensureAlarm,
  runMessageAlarm,
  type AlarmStorage,
} from "../lib/shop-assistant/alarm";

function storage() {
  let alarm: number | null = null;
  const values = new Map<string, number>();
  const result: AlarmStorage = {
    getAlarm: async () => alarm,
    setAlarm: async (time) => {
      alarm = time;
    },
    get: async <T>(key: string) => values.get(key) as T | undefined,
    put: async (key, value) => {
      values.set(key, value);
    },
  };
  return result;
}

describe("durable notification wake-up", () => {
  it("preserves an already scheduled wake-up on repeated requests", async () => {
    const s = storage();
    await ensureAlarm(s, 1000);
    await ensureAlarm(s, 2000);
    expect(await s.getAlarm()).toBe(2000);
  });

  it("arms the next wake-up before a failed delivery", async () => {
    const s = storage();
    const cleanup = vi.fn(async () => {});
    const dispatch = vi.fn(async () => {
      expect(await s.getAlarm()).toBe(61000);
      throw Error("downstream unavailable");
    });
    await expect(
      runMessageAlarm(s, { cleanup, dispatch }, 1000),
    ).rejects.toThrow();
    expect(await s.getAlarm()).toBe(61000);
    expect(await s.get("lastCleanup")).toBe(1000);
  });

  it("retries failed cleanup without acknowledging it or losing the alarm", async () => {
    const s = storage();
    const dispatch = vi.fn(async () => {});
    await expect(
      runMessageAlarm(
        s,
        {
          cleanup: async () => {
            throw Error("database unavailable");
          },
          dispatch,
        },
        1000,
      ),
    ).rejects.toThrow();
    expect(await s.getAlarm()).toBe(61000);
    expect(await s.get("lastCleanup")).toBeUndefined();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("runs retention at most hourly while processing each wake-up", async () => {
    const s = storage();
    const work = {
      cleanup: vi.fn(async () => {}),
      dispatch: vi.fn(async () => {}),
    };
    await runMessageAlarm(s, work, 1000);
    await runMessageAlarm(s, work, 61000);
    await runMessageAlarm(s, work, 3601000);
    expect(work.cleanup).toHaveBeenCalledTimes(2);
    expect(work.dispatch).toHaveBeenCalledTimes(3);
  });
});
