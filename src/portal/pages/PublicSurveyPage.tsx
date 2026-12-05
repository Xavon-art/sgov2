import React, { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { DateSelects } from "../components/ui/DateSelects";

type Question = {
  id: string;
  title: string;
  description?: string;
  type: string;
  section?: string;
  required?: boolean;
  options?: unknown;
  scaleMin?: number | null;
  scaleMax?: number | null;
  scaleLabelLow?: string | null;
  scaleLabelHigh?: string | null;
};

const field = "w-full px-3 py-2.5 rounded-[10px] bg-white hairline-border text-[13px] text-[#0D2135]";

function optionList(options: unknown): string[] {
  if (Array.isArray(options)) return options.map((o) => (typeof o === "string" ? o : String((o as any)?.label ?? o)));
  return [];
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

export const PublicSurveyPage: React.FC = () => {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const inviteToken = params.get("invite") ?? "";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [survey, setSurvey] = useState<Record<string, any> | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [needsOtp, setNeedsOtp] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [inviteSent, setInviteSent] = useState(false);

  const load = useCallback(async (mail: string, token: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (mail) qs.set("email", mail);
      if (token) qs.set("proof", token);
      const res = await fetch(`/api/public/surveys/${encodeURIComponent(id)}?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (data.viewerEmail && !mail) setEmail(String(data.viewerEmail));
      if (data.alreadySubmitted) {
        setBlocked("You've already finished answering this survey.");
      } else {
        setBlocked("");
      }
      if (data.ok && data.needsOtp) {
        setNeedsOtp(true);
        setSurvey(data.survey ?? null);
        setQuestions([]);
      } else if (data.ok) {
        setNeedsOtp(false);
        setSurvey(data.survey ?? null);
        setQuestions(Array.isArray(data.questions) ? data.questions : []);
        setError("");
      } else {
        setError(
          data.reason === "invalid_email" || data.reason === "forbidden"
            ? "This survey is limited to certain emails."
            : data.reason === "otp_required"
              ? "Verify your email to continue."
              : data.reason === "past_deadline"
                ? "This survey is closed."
                : "This survey is not available.",
        );
        setNeedsOtp(data.reason === "otp_required");
      }
    } catch {
      setError("Could not load the survey.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load("", inviteToken); }, [load, inviteToken]);

  const sendInvite = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/public/surveys/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invite", email: email.trim() }),
      }).then((r) => r.json());
      if (!res.ok) {
        throw new Error(
          res.reason === "already_submitted"
            ? "This email already answered this survey."
            : res.reason === "invalid_email"
              ? "Enter a valid email."
              : "Could not send the survey link.",
        );
      }
      setInviteSent(true);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the survey link.");
    } finally {
      setBusy(false);
    }
  };

  const sendCode = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/public/surveys/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "otp", email }),
      }).then((r) => r.json());
      if (!res.ok) throw new Error(res.reason === "forbidden" ? "That email is not allowed for this survey." : "Could not send the code.");
      setOtpSent(true);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the code.");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/public/surveys/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", email, code }),
      }).then((r) => r.json());
      if (!res.ok) throw new Error("That code is not correct.");
      setProof(res.proofToken);
      await load(email, res.proofToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That code is not correct.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const missing = questions.find((q) => q.required && isEmpty(answers[q.id]));
    if (missing) {
      setError(`"${missing.title}" is required.`);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/public/surveys/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit", email, proof: proof || inviteToken, answers }),
      }).then((r) => r.json());
      if (!res.ok) {
        if (res.reason === "already_submitted") {
          setBlocked("You already submitted a response for this survey.");
          return;
        }
        throw new Error(
          res.reason === "email_required"
            ? "Enter your email to continue."
            : res.reason === "past_deadline"
              ? "This survey is closed."
              : "Could not send your answers.",
        );
      }
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your answers.");
    } finally {
      setBusy(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <div data-tour="survey-shell" className="min-h-screen bg-[#F7F5EE] flex items-start justify-center p-4 sm:p-8">
      <div className="w-full max-w-[640px]">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A8822F] mb-2">SmartGov Survey</p>
        {children}
      </div>
    </div>
  );

  if (loading) return shell(<div className="bg-white rounded-[16px] hairline-border p-10 text-center text-[13px] text-[#7D8EA1]">Loading…</div>);

  if (done) {
    return shell(
      <div className="bg-white rounded-[16px] hairline-border p-8 text-center space-y-2">
        <p className="text-[18px] font-semibold text-[#0D2135]">Thanks for answering!</p>
        <p className="text-[13px] text-[#4A6580]">Your response was recorded.</p>
      </div>,
    );
  }

  if (blocked) {
    return shell(
      <div className="bg-white rounded-[16px] hairline-border p-8 text-center space-y-2">
        <p className="text-[18px] font-semibold text-[#0D2135]">Already submitted</p>
        <p className="text-[13px] text-[#4A6580]">{blocked}</p>
      </div>,
    );
  }

  if (survey && survey.accessMode === "public" && !email.trim() && !inviteToken) {
    if (inviteSent) {
      return shell(
        <div className="bg-white rounded-[16px] hairline-border p-8 text-center space-y-2">
          <p className="text-[18px] font-semibold text-[#0D2135]">Check your email</p>
          <p className="text-[13px] text-[#4A6580]">We sent the survey link to {email}. Open it to answer.</p>
        </div>,
      );
    }
    return shell(
      <div className="bg-white rounded-[16px] hairline-border p-6 space-y-3">
        <h1 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">{survey.title ?? "Survey"}</h1>
        <p className="text-[12px] text-[#4A6580]">Enter your email and we will send you the survey link. The link works once.</p>
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" className={field} />
        {error && <p className="text-[12px] font-semibold text-[#A64545]">{error}</p>}
        <button
          type="button"
          disabled={busy || !email.trim()}
          onClick={sendInvite}
          className="w-full py-2.5 rounded-[10px] bg-[#16324F] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
        >
          {busy ? "Sending…" : "Email me the survey link"}
        </button>
      </div>,
    );
  }

  if (needsOtp) {
    return shell(
      <div className="bg-white rounded-[16px] hairline-border p-6 space-y-3">
        <h1 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">{survey?.title ?? "Survey"}</h1>
        <p className="text-[12px] text-[#4A6580]">Enter your email to receive an access code.</p>
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" className={field} />
        {otpSent && (
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" className={field} />
        )}
        {error && <p className="text-[12px] font-semibold text-[#A64545]">{error}</p>}
        <button
          type="button"
          disabled={busy || !email.trim()}
          onClick={otpSent ? verifyCode : sendCode}
          className="w-full py-2.5 rounded-[10px] bg-[#16324F] text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
        >
          {busy ? "Please wait…" : otpSent ? "Verify code" : "Send code"}
        </button>
      </div>,
    );
  }

  const identityFields = questions.filter((q) => q.section === "identity");
  const answerQuestions = questions.filter((q) => q.section !== "identity");
  const steps: Array<{ kind: "identity" } | { kind: "question"; question: Question }> = [
    ...(identityFields.length > 0 ? [{ kind: "identity" as const }] : []),
    ...answerQuestions.map((q) => ({ kind: "question" as const, question: q })),
  ];
  const total = steps.length;
  const currentStep = steps[step];
  const current = currentStep?.kind === "question" ? currentStep.question : null;
  const setAnswer = (qid: string, value: unknown) => setAnswers((a) => ({ ...a, [qid]: value }));

  const inputFor = (q: Question) => (
    <div className="space-y-2">
      {q.type === "short_text" && (
        <input value={String(answers[q.id] ?? "")} onChange={(e) => setAnswer(q.id, e.target.value)} className={field} />
      )}
      {q.type === "number" && (
        <input type="number" value={String(answers[q.id] ?? "")} onChange={(e) => setAnswer(q.id, e.target.value)} className={field} />
      )}
      {q.type === "email" && (
        <input type="email" value={String(answers[q.id] ?? "")} onChange={(e) => setAnswer(q.id, e.target.value)} placeholder="you@email.com" className={field} />
      )}
      {q.type === "long_text" && (
        <textarea rows={5} value={String(answers[q.id] ?? "")} onChange={(e) => setAnswer(q.id, e.target.value)} className={field} />
      )}
      {q.type === "date" && (
        <DateSelects
          label={q.title}
          value={String(answers[q.id] ?? "")}
          onChange={(value) => setAnswer(q.id, value)}
          min="1900-01-01"
        />
      )}
      {q.type === "time" && (
        <input type="time" value={String(answers[q.id] ?? "")} onChange={(e) => setAnswer(q.id, e.target.value)} className={field} />
      )}
      {(q.type === "multiple_choice" || q.type === "dropdown") && (
        <div className="space-y-1.5">
          {optionList(q.options).map((opt) => (
            <label key={opt} className="flex items-center gap-2 px-3 py-2 rounded-[10px] bg-[#FAFAF7] hairline-border text-[13px] cursor-pointer">
              <input
                type="radio"
                name={q.id}
                checked={answers[q.id] === opt}
                onChange={() => setAnswer(q.id, opt)}
              />
              {opt}
            </label>
          ))}
        </div>
      )}
      {q.type === "checkbox" && (
        <div className="space-y-1.5">
          {optionList(q.options).map((opt) => {
            const list = Array.isArray(answers[q.id]) ? (answers[q.id] as string[]) : [];
            return (
              <label key={opt} className="flex items-center gap-2 px-3 py-2 rounded-[10px] bg-[#FAFAF7] hairline-border text-[13px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={list.includes(opt)}
                  onChange={(e) => setAnswer(q.id, e.target.checked ? [...list, opt] : list.filter((v) => v !== opt))}
                />
                {opt}
              </label>
            );
          })}
        </div>
      )}
      {q.type === "linear_scale" && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {Array.from(
              { length: Math.max(2, (q.scaleMax ?? 5) - (q.scaleMin ?? 1) + 1) },
              (_, i) => (q.scaleMin ?? 1) + i,
            ).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setAnswer(q.id, n)}
                className={`w-9 h-9 rounded-full text-[12px] font-semibold cursor-pointer ${answers[q.id] === n ? "bg-[#16324F] text-white" : "bg-[#FAFAF7] hairline-border text-[#4A6580]"}`}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="flex justify-between text-[11px] text-[#7D8EA1]">
            <span>{q.scaleLabelLow ?? ""}</span>
            <span>{q.scaleLabelHigh ?? ""}</span>
          </div>
        </div>
      )}
    </div>
  );

  if (error && !survey) {
    return shell(
      <div className="bg-white rounded-[16px] hairline-border p-8 text-center space-y-2">
        <p className="text-[15px] font-semibold text-[#0D2135]">Survey unavailable</p>
        <p className="text-[12px] text-[#4A6580]">{error}</p>
      </div>,
    );
  }

  if (!survey || !currentStep) {
    return shell(
      <div className="bg-white rounded-[16px] hairline-border p-8 text-center space-y-2">
        <p className="text-[15px] font-semibold text-[#0D2135]">{survey?.title ?? "Survey"}</p>
        <p className="text-[12px] text-[#4A6580]">This survey has no questions yet.</p>
      </div>,
    );
  }

  const answerIndex = step - (identityFields.length > 0 ? 1 : 0);

  return shell(
    <div className="bg-white rounded-[16px] hairline-border p-6 space-y-4">
      <div>
        <h1 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">{survey.title}</h1>
        {survey.description && <p className="text-[12px] text-[#4A6580] mt-1 whitespace-pre-wrap">{survey.description}</p>}
      </div>
      <div className="h-1.5 rounded-full bg-[#F4F2EA] overflow-hidden">
        <span className="block h-full bg-[#A8822F]" style={{ width: `${Math.round(((step + 1) / total) * 100)}%` }} />
      </div>
      <p className="text-[11px] font-semibold text-[#7D8EA1]">
        {currentStep.kind === "identity" ? "Your details" : `Question ${answerIndex + 1} of ${answerQuestions.length}`}
      </p>

      {currentStep.kind === "identity" ? (
        <div className="space-y-4">
          {identityFields.map((f) => (
            <div key={f.id} className="space-y-1">
              <p className="text-[13px] font-semibold text-[#0D2135]">
                {f.title}
                {f.required && <span className="text-[#A64545]"> *</span>}
              </p>
              {inputFor(f)}
            </div>
          ))}
        </div>
      ) : current ? (
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-[14px] font-semibold text-[#0D2135]">
              {current.title}
              {current.required && <span className="text-[#A64545]"> *</span>}
            </p>
            {current.description && <p className="text-[12px] text-[#7D8EA1]">{current.description}</p>}
          </div>
          {inputFor(current)}
        </div>
      ) : null}

      {error && <p className="text-[12px] font-semibold text-[#A64545]">{error}</p>}

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep(step - 1)}
          className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] disabled:opacity-40 cursor-pointer"
        >
          Back
        </button>
        {step < total - 1 ? (
          <button
            type="button"
            onClick={() => {
              const requiredNow = currentStep.kind === "identity"
                ? identityFields.filter((f) => f.required)
                : current && current.required
                  ? [current]
                  : [];
              const missing = requiredNow.find((q) => isEmpty(answers[q.id]));
              if (missing) {
                setError(`"${missing.title}" is required.`);
                return;
              }
              setError("");
              setStep(step + 1);
            }}
            className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold cursor-pointer"
          >
            Next
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={submit}
            className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
          >
            {busy ? "Sending…" : "Submit"}
          </button>
        )}
      </div>
    </div>,
  );
};




