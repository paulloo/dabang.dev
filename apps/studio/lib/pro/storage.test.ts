// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { PRO_STORAGE_KEY, clearStoredPro, readStoredPro, subscribeStoredPro, writeStoredPro, type StoredPro } from "./storage";

const value: StoredPro = { token: "t", maskedKey: "ABCD…WXYZ", instanceName: "Chrome", activatedAt: 1, lastValidatedAt: 1 };

afterEach(() => localStorage.clear());

describe("pro storage", () => {
  it("round-trips and returns a stable snapshot for unchanged data", () => {
    writeStoredPro(value);
    const first = readStoredPro();
    expect(first).toEqual(value);
    expect(readStoredPro()).toBe(first);
  });

  it("clears corrupt data", () => {
    localStorage.setItem(PRO_STORAGE_KEY, "{not json");
    expect(readStoredPro()).toBeNull();
    expect(localStorage.getItem(PRO_STORAGE_KEY)).toBeNull();
  });

  it("returns null when storage throws", () => {
    const throwing = { getItem: () => { throw new Error("denied"); }, setItem: () => {}, removeItem: () => {} };
    expect(readStoredPro(throwing)).toBeNull();
    expect(writeStoredPro(value, { ...throwing, setItem: () => { throw new Error("quota"); } })).toBe(false);
  });

  it("notifies subscribers on write, clear and cross-tab storage events", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStoredPro(listener);
    writeStoredPro(value);
    clearStoredPro();
    window.dispatchEvent(new StorageEvent("storage", { key: PRO_STORAGE_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: "unrelated" }));
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
  });
});
