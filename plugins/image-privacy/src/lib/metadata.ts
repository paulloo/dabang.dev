import exifr from "exifr";

export type RiskLevel = "gps" | "fingerprint" | "clean";

export type MetadataReport = {
  readable: boolean;
  hasGps: boolean;
  gps?: { lat: number; lng: number };
  camera?: string;
  takenAt?: string;
  software?: string;
  tagCount: number;
  riskLevel: RiskLevel;
  raw: Record<string, unknown>;
};

function asString(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (value instanceof Date) return value.toISOString();
  const text = String(value).trim();
  return text.length > 0 ? text : undefined;
}

export function toReport(raw: Record<string, unknown> | null): MetadataReport {
  if (raw === null) {
    return {
      readable: false,
      hasGps: false,
      tagCount: 0,
      riskLevel: "clean",
      raw: {},
    };
  }

  const lat = raw.latitude;
  const lng = raw.longitude;
  const hasGps = typeof lat === "number" && typeof lng === "number";

  const make = asString(raw.Make);
  const model = asString(raw.Model);
  const camera = [make, model].filter(Boolean).join(" ") || undefined;
  const takenAt = asString(raw.DateTimeOriginal ?? raw.CreateDate);
  const software = asString(raw.Software);

  const tagCount = Object.keys(raw).length;
  const riskLevel: RiskLevel = hasGps
    ? "gps"
    : tagCount > 0
      ? "fingerprint"
      : "clean";

  return {
    readable: true,
    hasGps,
    gps: hasGps ? { lat: lat as number, lng: lng as number } : undefined,
    camera,
    takenAt,
    software,
    tagCount,
    riskLevel,
    raw,
  };
}

// Header-only parse — exifr reads the metadata segments, not the pixel data,
// so this is cheap enough to run on the main thread. Never throws: an
// unreadable file still gets stripped conservatively downstream.
export async function readMetadata(file: File): Promise<MetadataReport> {
  try {
    const raw = (await exifr.parse(file, {
      gps: true,
      exif: true,
      xmp: true,
      iptc: true,
    })) as Record<string, unknown> | undefined;
    return toReport(raw ?? {});
  } catch {
    return toReport(null);
  }
}
