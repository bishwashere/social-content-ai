import assert from "node:assert/strict";
import {
  FIRST_POST_PROMPT_PREFIX,
  buildChatTitlePrompt,
  generateProjectChatTitle,
  savedChatTitle,
} from "../src/lib/chat-title.ts";

const oldTitle = '"Boost Your Home\'s Energy Savings!"';
const firstPrompt = FIRST_POST_PROMPT_PREFIX + " Give the reader one practical reason to care.";
const posts = JSON.stringify({
  facebook: "Learn technology by building real projects with NativesPlug.",
  instagram: "Learn by doing: NativesPlug.",
  linkedin: "NativesPlug helps students build their practical skills.",
});
let modelCalls = 0;
const generator = async () => { modelCalls++; return oldTitle; };

assert.equal(await generateProjectChatTitle({content: posts, projectName: "NativesPlug", prompt: firstPrompt}, generator), "NativesPlug: First Posts");
assert.equal(await generateProjectChatTitle({content: "Other project", projectName: "Another Project", prompt: firstPrompt}, generator), "Another Project: First Posts");
assert.equal(modelCalls, 0, "First-post titles must not call the model");
assert.equal(savedChatTitle(oldTitle, firstPrompt, "NativesPlug"), "NativesPlug: First Posts");
assert.equal(savedChatTitle(oldTitle, firstPrompt, "Another Project"), "Another Project: First Posts");
assert.equal(savedChatTitle("Existing saved title", "Write a normal post", "NativesPlug"), "Existing saved title");
assert.equal(savedChatTitle("Existing saved title", null, "NativesPlug"), "Existing saved title");

const actualPrompt = buildChatTitlePrompt(posts, "NativesPlug", "Create an engaging post.");
assert.ok(actualPrompt.includes(posts));
assert.ok(actualPrompt.includes('"NativesPlug"'));
assert.ok(actualPrompt.includes("Create an engaging post."));
assert.ok(actualPrompt.indexOf("Generated posts:") < actualPrompt.indexOf("Original request:"));
assert.equal(await generateProjectChatTitle({content: posts, projectName: "NativesPlug", prompt: "Create an engaging post."}, async modelPrompt => {
  assert.equal(modelPrompt, actualPrompt);
  return '"Build Real Tech Skills"';
}), "Build Real Tech Skills");
assert.equal(await generateProjectChatTitle({content: posts, projectName: "NativesPlug"}, async () => ""), "NativesPlug: Saved Posts");
console.log("Chat title grounding, onboarding without model call, legacy read and project isolation tests passed.");
