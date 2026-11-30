export type CampaignContentFormat = 'regular' | 'short' | 'text_card';

// Stable per campaign: retries keep the same mix. Sparse plans use post order, not calendar gaps.
export function planCampaignContentMix(days: number[], seed: string): Map<number, CampaignContentFormat> {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const remaining: Record<CampaignContentFormat, number> = {
    regular: sorted.length - Math.round(sorted.length * .3) - Math.round(sorted.length * .2),
    short: Math.round(sorted.length * .3), text_card: Math.round(sorted.length * .2),
  };
  const result = new Map<number, CampaignContentFormat>();
  let previous: CampaignContentFormat | undefined;
  let streak = 0;
  for (const day of sorted) {
    const candidates = (Object.keys(remaining) as CampaignContentFormat[]).filter(format => {
      if (!remaining[format] || (format === previous && streak >= (format === 'text_card' ? 1 : 2))) return false;
      // Leave enough separators for every remaining format.
      const counts = { ...remaining, [format]: remaining[format] - 1 };
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      return (Object.keys(counts) as CampaignContentFormat[]).every(next => {
        const limit = next === 'text_card' ? 1 : 2;
        const used = next === format ? (format === previous ? streak + 1 : 1) : 0;
        return counts[next] <= limit * (total - counts[next] + 1) - used;
      });
    });
    if (!candidates.length) throw new Error('Unable to distribute campaign content mix');
    let ticket = random() * candidates.reduce((sum, format) => sum + remaining[format], 0);
    const chosen = candidates.find(format => (ticket -= remaining[format]) < 0) || candidates[0];
    streak = chosen === previous ? streak + 1 : 1;
    previous = chosen;
    remaining[chosen]--;
    result.set(day, chosen);
  }
  return result;
}

export function campaignFormatPrompt(format: CampaignContentFormat): string {
  if (format === 'regular') return 'Content mix: a normal text post. Give the topic enough detail without padding; respect platform limits.';
  if (format === 'short') return 'Content mix: prefer a concise post, roughly 1–3 sentences. Topic requirements and accuracy take priority over brevity.';
  return 'Content mix: this is an optional text-card opportunity. Prefer one clear thought in 1–2 short sentences when the topic allows. If the requested topic needs a longer explanation, write normal text instead. Never omit necessary detail to fit a card. Do not describe a card or image in the post.';
}

// Use existing card styles only for copy that will remain readable. No truncation.
export function isTextCardEligible(content: string): boolean {
  const text = content.trim();
  return text.length > 0 && text.length <= 240 && text.split(/\s+/).length <= 40
    && text.split(/\n/).filter(line => line.trim()).length <= 4
    && !/https?:\/\/|\[[^\]]+\]/i.test(text);
}
