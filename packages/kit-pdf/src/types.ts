export type Quarter = 0 | 90 | 180 | 270;

export type SplitGrouping = "single" | "per-range";

export type SplitOutput = { label: string; bytes: Uint8Array };

export type OrganizeOp =
  | { kind: "source"; sourcePage: number; rotationDelta: Quarter }
  | { kind: "blank"; sizeFrom: number; rotationDelta: Quarter };
