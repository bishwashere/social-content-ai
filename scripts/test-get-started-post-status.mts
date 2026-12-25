import assert from "node:assert/strict";
import { getPostMilestones, hasSavedPostContent } from "../src/lib/get-started-post-status.ts";

assert.deepEqual(getPostMilestones([], 0, 0), { hasPosts: false, hasScheduledOrPublished: false });
assert.deepEqual(getPostMilestones([{ contents: { facebook: "NativesPlug: learn by doing." } }], 0, 0),
  { hasPosts: true, hasScheduledOrPublished: false });
assert.deepEqual(getPostMilestones([{ contents: {} }, { contents: { instagram: "  " } }], 0, 0),
  { hasPosts: false, hasScheduledOrPublished: false });
assert.deepEqual(getPostMilestones([], 1, 0), { hasPosts: true, hasScheduledOrPublished: true });
assert.deepEqual(getPostMilestones([], 0, 1), { hasPosts: true, hasScheduledOrPublished: true });
assert.equal(hasSavedPostContent(null), false);
assert.equal(hasSavedPostContent(["not platform content"]), false);
console.log("Saved drafts, empty drafts, and independent schedule/publish milestones passed.");
