const DEFAULT_MODEL = "openrouter/free";
const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const MAX_ATTEMPTS = 3;

export class AiUnavailableError extends Error {
  constructor(message = "AI is temporarily unavailable.") {
    super(message);
    this.name = "AiUnavailableError";
  }
}

type Turn = { role: "user" | "assistant"; content: string };

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type CompletionResponse = {
  choices?: Array<{
    finish_reason?: string;
    message?: { content?: string | Array<{ type?: string; text?: string }> };
  }>;
  usage?: { completion_tokens?: number; reasoning_tokens?: number };
};

function answerText(data: CompletionResponse): string {
  const content = data.choices?.[0]?.message?.content;
  return typeof content === "string"
    ? content.trim()
    : Array.isArray(content)
      ? content.map((part) => part.text ?? "").join("").trim()
      : "";
}

export async function generateAnswer(input: {
  system: string;
  question: string;
  history: Turn[];
}): Promise<string> {
  const key = (process.env.OPENROUTER_API_KEY || "").trim();
  if (!key) throw new AiUnavailableError("AI is not configured yet. Add an OpenRouter API key.");

  const model = (process.env.OPENROUTER_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const messages: ChatMessage[] = [
    { role: "system", content: input.system },
    ...input.history.slice(-6).map((turn) => ({ role: turn.role, content: turn.content })),
    { role: "user", content: input.question },
  ];

  const body: Record<string, unknown> = {
    model,
    messages,
    temperature: 0.3,
    // The free router can land on a reasoning model that spends the whole
    // completion budget on hidden reasoning and then returns `finish_reason:
    // "length"` with no visible answer. Keep a generous budget, hold reasoning
    // effort down, and hide reasoning from the answer.
    max_tokens: 2048,
    reasoning: { effort: "low", exclude: true },
  };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
          "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL || "https://sgov2.pages.dev",
          "X-Title": "SmartGov",
        },
        body: JSON.stringify(body),
      });
    } catch (error) {
      console.error(
        `[ai:openrouter] provider request failed (attempt ${attempt}/${MAX_ATTEMPTS})`,
        error instanceof Error ? error.message : String(error),
      );
      continue;
    }

    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 1200);
      console.error(
        `[ai:openrouter] provider returned ${response.status} (attempt ${attempt}/${MAX_ATTEMPTS})`,
        detail,
      );
      // A transient provider/rate-limit failure may succeed on another model.
      if (response.status === 429 || response.status >= 500) continue;
      throw new AiUnavailableError();
    }

    let data: CompletionResponse;
    try {
      data = (await response.json()) as CompletionResponse;
    } catch (error) {
      console.error(
        `[ai:openrouter] provider response could not be read (attempt ${attempt}/${MAX_ATTEMPTS})`,
        error instanceof Error ? error.message : String(error),
      );
      continue;
    }

    const text = answerText(data);
    if (text) return text;

    const choice = data.choices?.[0];
    console.error(
      `[ai:openrouter] provider returned no answer text (attempt ${attempt}/${MAX_ATTEMPTS})`,
      JSON.stringify({
        finishReason: choice?.finish_reason ?? "unknown",
        completionTokens: data.usage?.completion_tokens ?? null,
        reasoningTokens: data.usage?.reasoning_tokens ?? null,
      }),
    );
  }

  throw new AiUnavailableError();
}
