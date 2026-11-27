"""Text generation using the same OPENAI_API_KEY as the web app's image API."""
import os
import requests

BLOG_OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "content": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "content", "tags"],
    "additionalProperties": False,
}


def generate_openai_text(prompt, schema=None):
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise ValueError("OPENAI_API_KEY is not configured")
    payload = {
        "model": os.getenv("OPENAI_MODEL") or "gpt-4o-mini",
        "input": prompt,
        "max_output_tokens": 6000,
        "store": False,
    }
    if schema:
        payload["text"] = {"format": {
            "type": "json_schema", "name": "generated_content", "strict": True, "schema": schema,
        }}
    response = requests.post(
        "https://api.openai.com/v1/responses",
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        json=payload,
        timeout=(10, 45),
    )
    data = response.json()
    if not response.ok:
        raise RuntimeError(f"OpenAI request failed ({response.status_code}): {data.get('error', {}).get('message', 'Unknown API error')}")
    if data.get("status") != "completed":
        raise RuntimeError(f"OpenAI response was not completed: {data.get('status')}")
    parts = [part for item in data.get("output", []) if item.get("type") == "message" for part in item.get("content", [])]
    if any(part.get("type") == "refusal" for part in parts):
        raise RuntimeError("OpenAI declined to generate this content")
    text = "".join(part.get("text", "") for part in parts if part.get("type") == "output_text").strip()
    if not text:
        raise RuntimeError("OpenAI returned no text")
    return text
