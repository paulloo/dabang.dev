import { z } from "zod";

export const presetRecordSchema = z.object({
  id: z.string().min(1),
  namespace: z.string().min(1),
  name: z.string().min(1).max(80),
  optionsVersion: z.number().int().positive(),
  options: z.unknown(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type PresetRecord = z.infer<typeof presetRecordSchema>;

export type PresetStore = {
  /** false when the browser refused IndexedDB and presets only live in memory. */
  persistent: boolean;
  list(namespace: string): Promise<PresetRecord[]>;
  put(record: PresetRecord): Promise<void>;
  remove(id: string): Promise<void>;
};

export type MigrateFn = (options: unknown, fromVersion: number) => unknown;

export const byCreatedAt = (a: PresetRecord, b: PresetRecord) => a.createdAt - b.createdAt;
