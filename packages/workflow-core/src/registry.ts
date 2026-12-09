import type { AnyCapability } from "./capability";
import { decodeCapability } from "./capabilities/decode";
import { encodeCapability } from "./capabilities/encode";
import { fitCapability } from "./capabilities/fit";
import { removeBackgroundCapability } from "./capabilities/remove-background";
import { resizeCapability } from "./capabilities/resize";
import type { Registry } from "./workflow";

const CAPABILITIES: readonly AnyCapability[] = [
  decodeCapability,
  removeBackgroundCapability,
  fitCapability,
  resizeCapability,
  encodeCapability,
];

export const capabilityRegistry: Registry = new Map(
  CAPABILITIES.map((c) => [c.id, c]),
);
