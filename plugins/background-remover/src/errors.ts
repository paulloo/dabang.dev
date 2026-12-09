import { BG_ERRORS } from "@repo/segment-core";

export { BG_ERRORS };
export type BgErrorKey = keyof typeof BG_ERRORS;

const KEY_BY_CODE: ReadonlyMap<string, BgErrorKey> = new Map(
  Object.entries(BG_ERRORS).map(([key, code]) => [code, key as BgErrorKey]),
);

export function bgErrorKeyOf(message: string): BgErrorKey | null {
  return KEY_BY_CODE.get(message) ?? null;
}
