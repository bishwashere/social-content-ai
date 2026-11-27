// Global policy for every user/project. Never drain a historical publishing backlog.
export const POST_PROCESSING_TIME_ZONE = "America/New_York";

const calendar = new Intl.DateTimeFormat("en-US", {
  timeZone: POST_PROCESSING_TIME_ZONE,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function localClockAsUTC(date: Date): number {
  const parts = Object.fromEntries(calendar.formatToParts(date).map(p => [p.type, p.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute), Number(parts.second));
}

/** Yesterday at midnight in New York through now, inclusive (DST-aware). */
export function getPostProcessingWindow(now = new Date()): { gte: Date; lte: Date } {
  const localNow = new Date(localClockAsUTC(now));
  const midnight = Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() - 1);
  let cutoff = midnight;
  // Resolve the UTC instant of local midnight, including a DST offset change.
  for (let i = 0; i < 3; i++) {
    cutoff += midnight - localClockAsUTC(new Date(cutoff));
  }
  return { gte: new Date(cutoff), lte: now };
}

export function isPostWithinProcessingWindow(date: Date, now = new Date()): boolean {
  const { gte, lte } = getPostProcessingWindow(now);
  return date >= gte && date <= lte;
}
