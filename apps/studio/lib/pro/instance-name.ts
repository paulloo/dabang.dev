// Human-readable device label shown in Creem and on /pro. Deliberately coarse:
// browser + OS + date, no fingerprinting detail.
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Edg\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];
// Order matters: Android UAs contain "Linux", iOS UAs contain "Mac OS X".
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
  [/Windows/, "Windows"],
  [/Android/, "Android"],
  [/iPhone|iPad/, "iOS"],
  [/Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
];

const match = (table: typeof BROWSERS, ua: string, fallback: string) =>
  table.find(([pattern]) => pattern.test(ua))?.[1] ?? fallback;

export function buildInstanceName(userAgent: string, now: Date): string {
  return `${match(BROWSERS, userAgent, "Browser")} · ${match(SYSTEMS, userAgent, "Unknown OS")} · ${now.toISOString().slice(0, 10)}`;
}
