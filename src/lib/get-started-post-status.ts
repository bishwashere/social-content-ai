/** A saved draft is a first post even when it has never been scheduled or published. */
export function hasSavedPostContent(contents: unknown): boolean {
  return !!contents && typeof contents === "object" && !Array.isArray(contents)
    && Object.values(contents).some(value => typeof value === "string" && value.trim().length > 0);
}

export function getPostMilestones(
  savedDrafts: readonly { contents: unknown }[],
  scheduledCount: number,
  publishedCount: number,
) {
  const hasScheduledOrPublished = scheduledCount > 0 || publishedCount > 0;
  return {
    hasPosts: hasScheduledOrPublished || savedDrafts.some(draft => hasSavedPostContent(draft.contents)),
    hasScheduledOrPublished,
  };
}
