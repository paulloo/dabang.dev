export type AlarmStorage = {
  getAlarm(): Promise<number | null>;
  setAlarm(time: number): Promise<void>;
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: number): Promise<void>;
};

export async function ensureAlarm(storage: AlarmStorage, now = Date.now()) {
  const current = await storage.getAlarm();
  if (current === null) await storage.setAlarm(now + 1000);
}

export async function runMessageAlarm(
  storage: AlarmStorage,
  work: { cleanup(): Promise<void>; dispatch(): Promise<unknown> },
  now = Date.now(),
) {
  // Arm before external I/O: database/HTTP failures or an evicted instance
  // must not leave the persisted outbox without a future wake-up.
  await storage.setAlarm(now + 60000);
  const lastCleanup = await storage.get<number>("lastCleanup");
  if (lastCleanup === undefined || now - lastCleanup >= 3600000) {
    await work.cleanup();
    await storage.put("lastCleanup", now);
  }
  await work.dispatch();
  await storage.put("lastRunAt", now);
}
