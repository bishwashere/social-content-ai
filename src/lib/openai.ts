// Reuse the server-only key already used by image generation and text rewriting.
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";

export type OpenAIFunctionTool = {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict: boolean;
};

export type OpenAIOutputItem = {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: Array<{ type: string; text?: string; refusal?: string }>;
  [key: string]: unknown;
};

export type OpenAIResponse = {
  status: string;
  output: OpenAIOutputItem[];
  error?: { message?: string };
};

type ResponseOptions = {
  input: string | Array<Record<string, unknown>>;
  tools?: OpenAIFunctionTool[];
  text?: { format: Record<string, unknown> };
  maxOutputTokens?: number;
  timeoutMs?: number;
};

export async function createOpenAIResponse(options: ResponseOptions): Promise<OpenAIResponse> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured");

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(options.timeoutMs ?? 45000),
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
      input: options.input,
      tools: options.tools,
      text: options.text,
      max_output_tokens: options.maxOutputTokens ?? 6000,
      store: false,
      // Preserve reasoning items when passing tool turns back without server storage.
      include: ["reasoning.encrypted_content"],
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(`OpenAI request failed (${response.status}): ${data.error?.message || "Unknown API error"}`);
  }
  if (data.status !== "completed" || !Array.isArray(data.output)) {
    throw new Error(`OpenAI response was not completed: ${data.error?.message || data.incomplete_details?.reason || data.status}`);
  }
  return data as OpenAIResponse;
}

export function getOpenAIText(response: OpenAIResponse): string {
  const parts = response.output.flatMap(item => item.type === "message" ? item.content ?? [] : []);
  if (parts.some(part => part.type === "refusal")) throw new Error("OpenAI declined to generate this content");
  const text = parts.filter(part => part.type === "output_text").map(part => part.text ?? "").join("").trim();
  if (!text) throw new Error("OpenAI returned no text");
  return text;
}

export async function generateOpenAIText(input: string, schema?: Record<string, unknown>): Promise<string> {
  return getOpenAIText(await createOpenAIResponse({
    input,
    text: schema ? { format: { type: "json_schema", name: "generated_content", strict: true, schema } } : undefined,
  }));
}

export const BLOG_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    content: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
  },
  required: ["title", "content", "tags"],
  additionalProperties: false,
};
