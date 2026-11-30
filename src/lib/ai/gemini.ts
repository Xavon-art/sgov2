const DEFAULT_MODEL = "gemini-3.5-flash-lite";

export class AiUnavailableError extends Error {
  constructor(message = "AI is temporarily unavailable.") {
    super(message);
    this.name = "AiUnavailableError";
  }
}

type Turn = { role: "user" | "assistant"; content: string };

export async function generateAnswer(input: {
  system: string;
  question: string;
  history: Turn[];
}): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiUnavailableError();

  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const contents = [
    ...input.history.slice(-6).map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    { role: "user", parts: [{ text: input.question }] },
  ];

  let response: Response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: input.system }] },
          contents,
          generationConfig: { temperature: 0.3, maxOutputTokens: 512 },
        }),
      },
    );
  } catch (error) {
    console.error("[ai:gemini] provider request failed", error instanceof Error ? error.message : String(error));
    throw new AiUnavailableError();
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 1200);
    console.error(`[ai:gemini] provider returned ${response.status}`, detail);
    throw new AiUnavailableError();
  }

  try {
    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("")
      .trim();
    if (!text) {
      console.error("[ai:gemini] provider returned no answer text");
      throw new AiUnavailableError();
    }
    return text;
  } catch (error) {
    if (error instanceof AiUnavailableError) throw error;
    console.error("[ai:gemini] provider response could not be read", error instanceof Error ? error.message : String(error));
    throw new AiUnavailableError();
  }
}
