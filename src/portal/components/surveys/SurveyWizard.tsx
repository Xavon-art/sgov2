import React, { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Plus, Trash2 } from "lucide-react";
import { DateSelects } from "../ui/DateSelects";

export type DraftQuestion = {
  key: string;
  section: "question" | "identity";
  qtype: string;
  title: string;
  description: string;
  required: boolean;
  options: string[];
  scaleMin: number;
  scaleMax: number;
  scaleLabelLow: string;
  scaleLabelHigh: string;
};

export const QUESTION_TYPES: Array<{ value: string; label: string; icon: string }> = [
  { value: "short_text", label: "Short answer", icon: "Aa" },
  { value: "long_text", label: "Paragraph", icon: "¶" },
  { value: "multiple_choice", label: "Multiple choice", icon: "◉" },
  { value: "checkbox", label: "Checkboxes", icon: "☑" },
  { value: "dropdown", label: "Dropdown", icon: "▾" },
  { value: "linear_scale", label: "Linear scale", icon: "1–5" },
  { value: "date", label: "Date", icon: "📅" },
  { value: "time", label: "Time", icon: "⏱" },
];

export const blankQuestion = (): DraftQuestion => ({
  key: Math.random().toString(36).slice(2),
  section: "question",
  qtype: "short_text",
  title: "",
  description: "",
  required: false,
  options: ["Option 1", "Option 2"],
  scaleMin: 1,
  scaleMax: 5,
  scaleLabelLow: "",
  scaleLabelHigh: "",
});

const blankField = (title = "", qtype = "short_text"): DraftQuestion => ({
  key: Math.random().toString(36).slice(2),
  section: "identity",
  qtype,
  title,
  description: "",
  required: true,
  options: [],
  scaleMin: 1,
  scaleMax: 5,
  scaleLabelLow: "",
  scaleLabelHigh: "",
});

const RESPONDENT_PRESETS: Array<{ title: string; qtype: string }> = [
  { title: "Full name", qtype: "short_text" },
  { title: "Age", qtype: "number" },
  { title: "Email address", qtype: "email" },
  { title: "Student ID", qtype: "short_text" },
  { title: "Year level", qtype: "short_text" },
  { title: "Section", qtype: "short_text" },
  { title: "Contact number", qtype: "short_text" },
];

const FIELD_TYPES: Array<{ value: string; label: string }> = [
  { value: "short_text", label: "Short answer" },
  { value: "number", label: "Number" },
  { value: "email", label: "Email" },
  { value: "date", label: "Date" },
  { value: "long_text", label: "Paragraph" },
];

const needsOptions = (type: string) => ["multiple_choice", "checkbox", "dropdown"].includes(type);

const ACCESS_LABEL: Record<string, string> = {
  public: "Anyone with the link",
  email_list: "Specific emails only",
};

function when(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

const field = "w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[12px] text-[#0D2135]";
const label = "block text-[11px] font-semibold uppercase tracking-wider text-[#7D8EA1] mb-1";

export const SurveyWizard: React.FC<{
  onClose: () => void;
  onCreated: (surveyId: string) => void;
}> = ({ onClose, onCreated }) => {
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [accessMode, setAccessMode] = useState("public");
  const [emails, setEmails] = useState("");
  const [deadline, setDeadline] = useState("");
  const [limit, setLimit] = useState("");
  const [publish, setPublish] = useState(true);
  const [questions, setQuestions] = useState<DraftQuestion[]>([blankQuestion()]);

  const update = (key: string, patch: Partial<DraftQuestion>) =>
    setQuestions((list) => list.map((q) => (q.key === key ? { ...q, ...patch } : q)));

  const fields = questions.filter((q) => q.section === "identity");
  const answerQuestions = questions.filter((q) => q.section !== "identity");

  const finish = async () => {
    setError("");
    if (!title.trim()) {
      setError("Give the survey a title.");
      return;
    }
    if (questions.length === 0) {
      setError("Add at least one question.");
      return;
    }
    if (questions.some((q) => !q.title.trim())) {
      setError("Give every question a title.");
      return;
    }
    setBusy(true);
    try {
      const created = await fetch("/api/surveys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          accessMode,
          allowedEmails: emails.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean),
          responseLimit: limit ? Number(limit) : null,
          deadline: deadline ? new Date(deadline).toISOString() : null,
        }),
      }).then((r) => r.json());
      if (!created.ok) throw new Error(created.message || "Could not create the survey.");

      const ordered = [
        ...questions.filter((q) => q.section === "identity"),
        ...questions.filter((q) => q.section !== "identity"),
      ];
      for (let index = 0; index < ordered.length; index += 1) {
        const q = ordered[index];
        const res = await fetch(`/api/surveys/${created.surveyId}/questions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            section: q.section,
            qtype: q.qtype,
            title: q.title,
            description: q.description,
            required: q.required,
            options: needsOptions(q.qtype) ? q.options.filter((o) => o.trim()) : [],
            scaleMin: q.qtype === "linear_scale" ? q.scaleMin : null,
            scaleMax: q.qtype === "linear_scale" ? q.scaleMax : null,
            scaleLabelLow: q.scaleLabelLow,
            scaleLabelHigh: q.scaleLabelHigh,
            orderIndex: index,
          }),
        }).then((r) => r.json());
        if (!res.ok) throw new Error(res.message || "Could not save a question.");
      }

      if (publish) {
        await fetch(`/api/surveys/${created.surveyId}/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "publish" }),
        });
      }
      onCreated(created.surveyId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the survey.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0D2135]/40 flex items-start justify-center overflow-y-auto p-4 sm:p-8">
      <div className="w-full max-w-[720px] bg-white rounded-[16px] hairline-border shadow-xl">
        <div className="px-6 pt-5 pb-4 border-b border-[rgba(22,50,79,0.08)]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">New survey</h2>
            <button type="button" onClick={onClose} className="text-[12px] font-semibold text-[#7D8EA1] cursor-pointer">Close</button>
          </div>
          <div className="flex items-center gap-2 mt-3">
            {["Details", "Questions", "Review"].map((name, i) => {
              const n = i + 1;
              const done = step > n;
              const active = step === n;
              return (
                <React.Fragment key={name}>
                  <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${active ? "text-[#0D2135]" : done ? "text-[#4F7A5A]" : "text-[#9AA8B6]"}`}>
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${done ? "bg-[#16324F] text-white" : active ? "bg-[#E7D3A1] text-[#0D2135]" : "bg-[#F4F2EA] text-[#9AA8B6]"}`}>
                      {done ? <Check className="w-3 h-3" /> : n}
                    </span>
                    {name}
                  </span>
                  {i < 2 && <span className="flex-1 h-[2px] bg-[rgba(22,50,79,0.12)]" />}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        <div className="p-6 space-y-4">

          {step === 1 && (
            <>
              <div>
                <label className={label}>Survey title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Student services feedback 2026" className={field} />
              </div>
              <div>
                <label className={label}>Description</label>
                <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tell respondents what this survey is for." className={field} />
              </div>
              <div>
                <label className={label}>Who can open it</label>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[
                    { value: "public", title: "Anyone with the link", hint: "No sign-in needed" },
                    { value: "email_list", title: "Specific emails only", hint: "Listed emails get a one-time code" },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAccessMode(opt.value)}
                      className={`text-left px-3 py-2.5 rounded-[10px] border cursor-pointer ${accessMode === opt.value ? "border-[#A8822F] bg-[#FBF3DE]" : "border-[rgba(22,50,79,0.15)] bg-white"}`}
                    >
                      <span className="block text-[12px] font-semibold text-[#0D2135]">{opt.title}</span>
                      <span className="block text-[11px] text-[#7D8EA1]">{opt.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
              {accessMode === "email_list" && (
                <div>
                  <label className={label}>Allowed emails</label>
                  <textarea rows={3} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="student1@neu.edu.ph, student2@neu.edu.ph" className={field} />
                  <p className="text-[11px] text-[#7D8EA1] mt-1">Separate with commas, spaces, or new lines.</p>
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>Deadline (optional)</label>
                  <DateSelects
                    label="Survey deadline"
                    value={deadline}
                    onChange={setDeadline}
                    withTime
                    defaultTime="23:59"
                  />
                  <p className="mt-1 text-[11px] text-[#7D8EA1]">Closes at 11:59 PM on the chosen day unless you change the time.</p>
                </div>
                <div>
                  <label className={label}>Response limit (optional)</label>
                  <input type="number" min={1} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="No limit" className={field} />
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div>
                  <p className="text-[12px] font-semibold text-[#0D2135]">Respondent details</p>
                  <p className="text-[11px] text-[#7D8EA1]">
                    Ask for name, age, or any info you need. These show up as columns in results.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RESPONDENT_PRESETS.filter((preset) => !fields.some((f) => f.title === preset.title)).map((preset) => (
                    <button
                      key={preset.title}
                      type="button"
                      onClick={() => setQuestions((list) => [...list, blankField(preset.title, preset.qtype)])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#FBF3DE] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> {preset.title}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setQuestions((list) => [...list, blankField()])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#16324F] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Custom field
                  </button>
                </div>

                {fields.map((f) => (
                  <div key={f.key} className="rounded-[12px] hairline-border bg-[#FAFAF7] p-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-[#7D8EA1]">Field</span>
                      <select
                        value={f.qtype}
                        onChange={(e) => update(f.key, { qtype: e.target.value })}
                        className="px-2 py-1 rounded-[6px] bg-white hairline-border text-[11px]"
                      >
                        {FIELD_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>
                      <label className="sm:ml-auto inline-flex items-center gap-1 text-[11px] text-[#4A6580] cursor-pointer">
                        <input type="checkbox" checked={f.required} onChange={(e) => update(f.key, { required: e.target.checked })} />
                        Required
                      </label>
                      <button
                        type="button"
                        onClick={() => setQuestions((list) => list.filter((x) => x.key !== f.key))}
                        className="text-[#A64545] cursor-pointer"
                        title="Remove field"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      value={f.title}
                      onChange={(e) => update(f.key, { title: e.target.value })}
                      placeholder="Field label (e.g. Full name)"
                      className="w-full px-2.5 py-1.5 rounded-[6px] bg-white hairline-border text-[12px]"
                    />
                  </div>
                ))}
              </div>

              <div className="h-px bg-[rgba(22,50,79,0.08)]" />

              <div className="space-y-3">
                <div>
                  <p className="text-[12px] font-semibold text-[#0D2135]">Questions</p>
                  <p className="text-[11px] text-[#7D8EA1]">Respondents answer one question per step.</p>
                </div>
                {answerQuestions.map((q, index) => (
                  <div key={q.key} className="rounded-[12px] hairline-border bg-[#FAFAF7] p-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-[#7D8EA1]">Q{index + 1}</span>
                      <select
                        value={q.qtype}
                        onChange={(e) => update(q.key, { qtype: e.target.value })}
                        className="px-2 py-1 rounded-[6px] bg-white hairline-border text-[11px]"
                      >
                        {QUESTION_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>
                      <label className="sm:ml-auto inline-flex items-center gap-1 text-[11px] text-[#4A6580] cursor-pointer">
                        <input type="checkbox" checked={q.required} onChange={(e) => update(q.key, { required: e.target.checked })} />
                        Required
                      </label>
                      <button
                        type="button"
                        onClick={() => setQuestions((list) => list.filter((x) => x.key !== q.key))}
                        disabled={answerQuestions.length === 1}
                        className="text-[#A64545] disabled:opacity-40 cursor-pointer"
                        title="Remove question"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      value={q.title}
                      onChange={(e) => update(q.key, { title: e.target.value })}
                      placeholder="Question"
                      className="w-full px-2.5 py-1.5 rounded-[6px] bg-white hairline-border text-[12px]"
                    />
                    {needsOptions(q.qtype) && (
                      <div className="space-y-1.5">
                        {q.options.map((opt, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <span className="text-[11px] text-[#9AA8B6]">{q.qtype === "checkbox" ? "☐" : "○"}</span>
                            <input
                              value={opt}
                              onChange={(e) => update(q.key, { options: q.options.map((o, j) => (j === i ? e.target.value : o)) })}
                              className="flex-1 px-2 py-1 rounded-[6px] bg-white hairline-border text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => update(q.key, { options: q.options.filter((_, j) => j !== i) })}
                              disabled={q.options.length <= 1}
                              className="text-[#A64545] disabled:opacity-40 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => update(q.key, { options: [...q.options, `Option ${q.options.length + 1}`] })}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A8822F] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Add option
                        </button>
                      </div>
                    )}
                    {q.qtype === "linear_scale" && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#4A6580]">
                        <label className="inline-flex items-center gap-1">
                          From
                          <input type="number" value={q.scaleMin} onChange={(e) => update(q.key, { scaleMin: Number(e.target.value) })} className="w-14 px-1.5 py-1 rounded-[6px] bg-white hairline-border" />
                        </label>
                        <label className="inline-flex items-center gap-1">
                          To
                          <input type="number" value={q.scaleMax} onChange={(e) => update(q.key, { scaleMax: Number(e.target.value) })} className="w-14 px-1.5 py-1 rounded-[6px] bg-white hairline-border" />
                        </label>
                        <input value={q.scaleLabelLow} onChange={(e) => update(q.key, { scaleLabelLow: e.target.value })} placeholder="Low label" className="flex-1 min-w-[90px] px-2 py-1 rounded-[6px] bg-white hairline-border" />
                        <input value={q.scaleLabelHigh} onChange={(e) => update(q.key, { scaleLabelHigh: e.target.value })} placeholder="High label" className="flex-1 min-w-[90px] px-2 py-1 rounded-[6px] bg-white hairline-border" />
                      </div>
                    )}
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => setQuestions((list) => [...list, blankQuestion()])}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[10px] border border-dashed border-[rgba(22,50,79,0.28)] bg-white text-[12px] font-semibold text-[#16324F] hover:bg-[#FAFAF7] cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add question
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="rounded-[12px] hairline-border bg-[#FAFAF7] p-4 space-y-1">
                <p className="text-[13px] font-semibold text-[#0D2135]">{title || "Untitled survey"}</p>
                <p className="text-[11px] text-[#7D8EA1]">
                  {ACCESS_LABEL[accessMode]} · {answerQuestions.length} question{answerQuestions.length === 1 ? "" : "s"}
                  {fields.length > 0 ? ` · ${fields.length} detail field${fields.length === 1 ? "" : "s"}` : ""}
                </p>
                {deadline && <p className="text-[11px] text-[#7D8EA1]">Deadline {when(deadline)}</p>}
                {accessMode === "email_list" && (
                  <p className="text-[11px] text-[#7D8EA1]">
                    {emails.split(/[\s,;]+/).filter(Boolean).length} allowed email(s)
                  </p>
                )}
              </div>
              {fields.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7D8EA1]">Respondent details</p>
                  <ul className="space-y-1 mt-1">
                    {fields.map((f) => (
                      <li key={f.key} className="text-[12px] text-[#4A6580]">
                        {f.title || "(untitled field)"}
                        {f.required && <span className="ml-1 text-[10px] font-semibold text-[#A8822F]">required</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <ol className="space-y-1.5">
                {answerQuestions.map((q, i) => (
                  <li key={q.key} className="text-[12px] text-[#4A6580]">
                    <span className="text-[#9AA8B6]">{i + 1}.</span> {q.title || "(untitled question)"}
                    {q.required && <span className="ml-1 text-[10px] font-semibold text-[#A8822F]">required</span>}
                  </li>
                ))}
              </ol>
              <label className="inline-flex items-center gap-2 text-[12px] text-[#4A6580] cursor-pointer">
                <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
                Publish right away so the link works
              </label>
            </div>
          )}

          {error && <p className="text-[12px] font-semibold text-[#A64545]">{error}</p>}
        </div>

        <div className="px-6 py-4 border-t border-[rgba(22,50,79,0.08)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => (step === 1 ? onClose() : setStep(step - 1))}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {step === 1 ? "Cancel" : "Back"}
          </button>
          {step < 3 ? (
            <button
              type="button"
              disabled={step === 1 && !title.trim()}
              onClick={() => {
                if (step === 2) {
                  if (questions.length === 0) {
                    setError("Add at least one question.");
                    return;
                  }
                  if (questions.some((q) => !q.title.trim())) {
                    setError("Give every question a title.");
                    return;
                  }
                  if (questions.some((q) => needsOptions(q.qtype) && q.options.filter((o) => o.trim()).length === 0)) {
                    setError("Add at least one option to every choice question.");
                    return;
                  }
                }
                setError("");
                setStep(step + 1);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
            >
              Continue <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={finish}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy ? "Saving…" : publish ? "Publish survey" : "Save as draft"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};



