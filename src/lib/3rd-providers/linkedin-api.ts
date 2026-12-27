/**
 * Verified active LinkedIn Marketing API version, November 2026.
 * Sunset November 16, 2027. Recheck before upgrading:
 * https://learn.microsoft.com/en-us/linkedin/marketing/integrations/migrations?view=li-lms-2026-11
 * Keep the separately deployed nextpostai-analytics-service provider in sync.
 */
export const LINKEDIN_API_VERSION = "202611";
export const LINKEDIN_RESTLI_PROTOCOL = "2.0.0";
export const LINKEDIN_VERSION_HEADERS = {
  "LinkedIn-Version": LINKEDIN_API_VERSION,
  "X-Restli-Protocol-Version": LINKEDIN_RESTLI_PROTOCOL,
} as const;

// An approved administrator/content administrator can create organic posts.
// Sponsored-only, analyst, requested or revoked roles do not prove this.
export function approvedOrganicOrganizationIds(records: unknown): string[] {
  if (!Array.isArray(records)) return [];
  const allowed = new Set(["ADMINISTRATOR", "CONTENT_ADMINISTRATOR", "CONTENT_ADMIN"]);
  const ids = new Set<string>();
  for (const record of records) {
    if (!record || record.state !== "APPROVED" || !allowed.has(record.role)) continue;
    const urn = record.organizationTarget ?? record.organization;
    if (typeof urn !== "string") continue;
    const match = /^urn:li:organization:(\d+)$/.exec(urn);
    if (match) ids.add(match[1]);
  }
  return [...ids];
}

// The API uses different query parameters for share and UGC-post URNs.
export function linkedInShareStatsPath(pageId: string, postId: string): string | null {
  if (!/^\d+$/.test(pageId) || !/^urn:li:(?:share|ugcPost):\d+$/.test(postId)) return null;
  const organization = encodeURIComponent("urn:li:organization:" + pageId);
  const encodedPost = encodeURIComponent(postId);
  const selector = postId.startsWith("urn:li:share:") ? "shares=List(" + encodedPost + ")" : "ugcPosts[0]=" + encodedPost;
  return "/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=" + organization + "&" + selector;
}

export function linkedInPostUrn(value: unknown): string | undefined {
  return typeof value === "string" && /^urn:li:(?:share|ugcPost):\d+$/.test(value) ? value : undefined;
}
