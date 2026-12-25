// Aufruf der Claude-API (Messages API).

const DEFAULT_MODEL = "claude-sonnet-5-6";

export async function callClaude(env, { system, messages, tools }) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: env.MODEL || DEFAULT_MODEL,
      max_tokens: 8000,
      system,
      tools,
      messages,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Claude-API Fehler ${res.status}: ${detail.slice(0, 300)}`);
  }
  return res.json();
}
