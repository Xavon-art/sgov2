const DEFAULT_MODEL = "openrouter/free";
const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export class AiUnavailableError extends Error {
  constructor(message = "AI is temporarily unavailable.") {
    super(message);
    this.name = "AiUnavailableError";
  }
}

type Turn = { role: "user" | "assistant"; content: string };

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function generateAnswer(input: {
  system: string;
  question: string;
  history: Turn[];
}): Promise<string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new AiUnavailableError();

  const model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
  const messages: ChatMessage[] = [
    { role: "system", content: input.system },
    ...input.history.slice(-6).map((turn) => ({ role: turn.role, content: turn.content })),
    { role: "user", content: input.question },
  ];

  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL || "https://sgov2.vercel.app",
        "X-Title": "SmartGov",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: 2048,
        reasoning: { effort: "low", exclude: false },
      }),
    });
  } catch (error) {
    console.error(
      "[ai:openrouter] provider request failed",
      error instanceof Error ? error.message : String(error),
    );
    throw new AiUnavailableError();
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 1200);
    console.error(`[ai:openrouter] provider returned ${response.status}`, detail);
    throw new AiUnavailableError();
  }

  let data: {
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string | Array<{ type?: string; text?: string }> };
    }>;
    usage?: { completion_tokens?: number; reasoning_tokens?: number };
  };
  try {
    data = await response.json();
  } catch (error) {
    console.error(
      "[ai:openrouter] provider response could not be read",
      error instanceof Error ? error.message : String(error),
    );
    throw new AiUnavailableError();
  }

  const choice = data.choices?.[0];
  const content = choice?.message?.content;
  const text =
    typeof content === "string"
      ? content.trim()
      : Array.isArray(content)
        ? content.map((part) => part.text ?? "").join("").trim()
        : "";
  if (!text) {
    console.error(
      "[ai:openrouter] provider returned no answer text",
      JSON.stringify({
        finishReason: choice?.finish_reason ?? "unknown",
        completionTokens: data.usage?.completion_tokens ?? null,
        reasoningTokens: data.usage?.reasoning_tokens ?? null,
      }),
    );
    throw new AiUnavailableError();
  }
  return text;
}
