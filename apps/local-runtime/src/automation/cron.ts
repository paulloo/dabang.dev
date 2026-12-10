import { failure } from "@repo/workflow-core";

export type ParsedCron = {
  raw: string;
  minutes: ReadonlySet<number>;
  hours: ReadonlySet<number>;
  daysOfMonth: ReadonlySet<number>;
  months: ReadonlySet<number>;
  daysOfWeek: ReadonlySet<number>;
  dayOfMonthWildcard: boolean;
  dayOfWeekWildcard: boolean;
};

function parseField(
  token: string,
  min: number,
  max: number,
  normalize?: (value: number) => number,
): Set<number> {
  const out = new Set<number>();
  const segments = token.split(",");
  if (segments.length === 0) throw failure("invalid_cron");

  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed) throw failure("invalid_cron");

    const slashParts = trimmed.split("/");
    if (slashParts.length > 2) throw failure("invalid_cron");
    const rangePart = slashParts[0]!;
    const stepStr = slashParts[1];
    const step = stepStr === undefined ? 1 : Number(stepStr);
    if (!Number.isInteger(step) || step <= 0) {
      throw failure("invalid_cron");
    }

    let start: number;
    let end: number;
    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (rangePart.includes("-")) {
      const bounds = rangePart.split("-");
      if (bounds.length !== 2) throw failure("invalid_cron");
      start = Number(bounds[0]);
      end = Number(bounds[1]);
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < min ||
        end > max ||
        start > end
      ) {
        throw failure("invalid_cron");
      }
    } else {
      const single = Number(rangePart);
      if (!Number.isInteger(single) || single < min || single > max) {
        throw failure("invalid_cron");
      }
      start = single;
      end = stepStr === undefined ? single : max;
    }

    for (let v = start; v <= end; v += step) {
      out.add(normalize ? normalize(v) : v);
    }
  }

  if (out.size === 0) throw failure("invalid_cron");
  return out;
}

/** Parses a standard 5-field cron expression (`minute hour dayOfMonth month dayOfWeek`). */
export function parseCronExpression(expr: string): ParsedCron {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) {
    throw failure("invalid_cron");
  }
  const [minF, hourF, domF, monF, dowF] = fields as [
    string,
    string,
    string,
    string,
    string,
  ];
  return {
    raw: expr.trim(),
    minutes: parseField(minF, 0, 59),
    hours: parseField(hourF, 0, 23),
    daysOfMonth: parseField(domF, 1, 31),
    months: parseField(monF, 1, 12),
    daysOfWeek: parseField(dowF, 0, 7, (v) => (v === 7 ? 0 : v)),
    dayOfMonthWildcard: domF === "*",
    dayOfWeekWildcard: dowF === "*",
  };
}

/** Matches a Date (local time) against a parsed 5-field cron expression. */
export function matchesCronDate(parsed: ParsedCron, date: Date): boolean {
  if (!parsed.minutes.has(date.getMinutes())) return false;
  if (!parsed.hours.has(date.getHours())) return false;
  if (!parsed.months.has(date.getMonth() + 1)) return false;

  const domMatch = parsed.daysOfMonth.has(date.getDate());
  const dowMatch = parsed.daysOfWeek.has(date.getDay());

  // Standard Vixie cron semantics: when both DOM and DOW are restricted, either matches.
  if (!parsed.dayOfMonthWildcard && !parsed.dayOfWeekWildcard) {
    return domMatch || dowMatch;
  }
  return domMatch && dowMatch;
}

/** Computes the next `count` firing timestamps (ISO strings) after `from`. */
export function getNextCronRuns(
  expr: string,
  count = 3,
  from: Date = new Date(),
): string[] {
  const parsed = parseCronExpression(expr);
  const results: string[] = [];
  const cursor = new Date(from.getTime());
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  // Search up to 366 days ahead (527,040 minutes).
  const maxIterations = 366 * 24 * 60;
  for (let i = 0; i < maxIterations && results.length < count; i++) {
    if (!parsed.months.has(cursor.getMonth() + 1)) {
      cursor.setMonth(cursor.getMonth() + 1, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }
    const domOk = parsed.daysOfMonth.has(cursor.getDate());
    const dowOk = parsed.daysOfWeek.has(cursor.getDay());
    const dayOk =
      !parsed.dayOfMonthWildcard && !parsed.dayOfWeekWildcard
        ? domOk || dowOk
        : domOk && dowOk;
    if (!dayOk) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }
    if (!parsed.hours.has(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (parsed.minutes.has(cursor.getMinutes())) {
      results.push(cursor.toISOString());
    }
    cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
  }
  return results;
}
