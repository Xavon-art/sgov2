import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import { Sparkles, X, Send } from "lucide-react";

type Message = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "How do I request a budget for an event?",
  "How does USG approve an LSG event?",
  "Where do I find my council's allocation?",
  "What does the unitary dashboard show?",
];

export function AiAssistant() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef(0);

  const close = useCallback(() => {
    sessionRef.current += 1;
    setOpen(false);
    setQuestion("");
    setError(null);
    setMessages([]);
    setBusy(false);
  }, []);

  useEffect(() => {
    close();
  }, [pathname, close]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  async function ask(text: string) {
    const clean = text.trim();
    if (clean.length < 3 || busy) return;
    const session = sessionRef.current;
    setError(null);
    setBusy(true);
    setMessages((current) => [...current, { role: "user", content: clean }]);
    setQuestion("");
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: clean, page: pathname, history: messages.slice(-6) }),
      });
      const data = await res.json().catch(() => ({}));
      if (session !== sessionRef.current) return;
      if (!res.ok || !data.ok) throw new Error(data.message ?? "AI is temporarily unavailable.");
      setMessages((current) => [...current, { role: "assistant", content: String(data.answer ?? "") }]);
    } catch (cause) {
      if (session !== sessionRef.current) return;
      setError(cause instanceof Error ? cause.message : "AI is temporarily unavailable.");
    } finally {
      if (session === sessionRef.current) setBusy(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3 no-print">
      {open ? (
        <section
          aria-label="Ask SmartGov"
          className="flex h-[26rem] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[16px] bg-white hairline-border shadow-lg"
        >
          <div className="flex items-center justify-between bg-[var(--color-ink)] px-4 py-3 text-white">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <Sparkles className="h-4 w-4 text-[var(--color-brass-soft)]" />
              Ask SmartGov
            </div>
            <button
              type="button"
              aria-label="Close assistant"
              onClick={close}
              className="grid h-11 w-11 place-items-center rounded-full text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {messages.length === 0 ? (
              <div className="space-y-2">
                <p className="text-[12px] text-[var(--color-ink-soft)]">Ask about SmartGov:</p>
                {SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => void ask(item)}
                    className="block w-full rounded-[8px] bg-[var(--color-canvas-sunk)] px-3 py-2 text-left text-[12px] text-[var(--color-ink)] hover:bg-[var(--color-brass-soft)]/40 cursor-pointer"
                  >
                    {item}
                  </button>
                ))}
              </div>
            ) : (
              messages.map((message, index) => (
                <div
                  key={index}
                  className={`rounded-[10px] px-3 py-2 text-[12px] leading-relaxed ${
                    message.role === "user"
                      ? "ml-8 bg-[var(--color-ink)] text-white"
                      : "mr-8 bg-[var(--color-canvas-sunk)] text-[var(--color-ink)]"
                  }`}
                >
                  {message.content}
                </div>
              ))
            )}
            {busy ? (
              <div className="h-3 w-24 animate-pulse rounded bg-[var(--color-canvas-sunk)]" />
            ) : null}
            {error ? <p role="alert" className="text-[12px] text-[#A64545]">{error}</p> : null}
          </div>
          <form onSubmit={onSubmit} className="flex items-center gap-2 border-t hairline-border p-3">
            <input
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask about SmartGov…"
              aria-label="Your question"
              className="h-11 min-w-0 flex-1 rounded-[8px] hairline-border px-3 text-[12px] text-[var(--color-ink)]"
            />
            <button
              type="submit"
              disabled={busy || question.trim().length < 3}
              aria-label="Send question"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-[8px] bg-[var(--color-ink)] text-white hover:bg-[var(--color-ink-deep)] cursor-pointer disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      ) : null}
      <button
        type="button"
        aria-label="Ask SmartGov"
        onClick={() => (open ? close() : setOpen(true))}
        className="grid h-11 w-11 place-items-center rounded-full bg-[var(--color-brass)] text-white shadow-lg hover:bg-[var(--color-brass-deep)] cursor-pointer"
      >
        <Sparkles className="h-5 w-5" />
      </button>
    </div>
  );
}
