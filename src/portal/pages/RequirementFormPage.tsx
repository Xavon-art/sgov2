import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";

export const RequirementFormPage = () => {
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg } = useScope();

  const [step, setStep] = useState(1);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [mode, setMode] = useState<"all" | "selected">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [items, setItems] = useState<Array<{ label: string; required: boolean }>>([{ label: "", required: true }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const councils = useMemo(() => portal.councils.filter((c) => c.type !== "usg"), [portal.councils]);
  const targets2 = useMemo(
    () => (mode === "all" ? councils.map((c) => c.id) : selected),
    [mode, councils, selected],
  );
  const publish = async () => {
    if (!title.trim()) {
      setError("Enter an activity title.");
      setStep(1);
      return;
    }
    if (targets2.length === 0) {
      setError("Choose at least one campus or department.");
      setStep(2);
      return;
    }
    if (items.filter((i) => i.label.trim().length >= 2).length === 0) {
      setError("Add at least one thing the councils must submit.");
      setStep(3);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          details,
          dueDate: dueDate || null,
          unitIds: targets2,
          requirements: items
            .filter((i) => i.label.trim().length >= 2)
            .map((i) => ({ label: i.label.trim(), acceptedTypes: [], required: i.required })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not post the requirement.");
      if (data.taskId) {
        await fetch(`/api/tasks/${encodeURIComponent(data.taskId)}/publish`, { method: "POST" });
      }
      pushToast("Requirement posted", "The selected councils can now submit.", "success");
      navigate("/app/requirements");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not post the requirement.");
    } finally {
      setSaving(false);
    }
  };

  if (!isUsg) {
    return (
      <div className="max-w-[520px] mx-auto py-20 text-center">
        <p className="text-[13px] text-[#4A6580]">Only USG can post requirements.</p>
      </div>
    );
  }

  return (
    <div className="max-w-[720px] mx-auto flex flex-col gap-5 pb-10">
      <div>
        <h1 className="font-serif-title text-[26px] font-semibold text-[#0D2135]">New requirement</h1>
        <p className="text-[13px] text-[#4A6580] mt-1">Step {step} of 3</p>
      </div>
      {error && <p className="text-[13px] text-[#A64545]">{error}</p>}
      {step === 1 && (
        <section className="bg-white rounded-[16px] hairline-border p-6 space-y-4">
          <div>
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Activity / requirement title *</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Submission of Activity Proposal for Intramurals"
              className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Deadline</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Announcement / description</label>
            <textarea rows={4} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="What must the councils submit, and any instructions."
              className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]" />
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={() => (title.trim() ? (setError(null), setStep(2)) : setError("Enter an activity title."))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold">
              Next <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}
      {step === 2 && (
        <section className="bg-white rounded-[16px] hairline-border p-6 space-y-4">
          <p className="text-[13px] font-semibold text-[#0D2135]">Who must submit this?</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode("all")} className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold ${mode === "all" ? "bg-[#16324F] text-white" : "bg-[#F4F2EA] text-[#16324F]"}`}>All LSG councils</button>
            <button type="button" onClick={() => setMode("selected")} className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold ${mode === "selected" ? "bg-[#16324F] text-white" : "bg-[#F4F2EA] text-[#16324F]"}`}>Choose specific</button>
          </div>
          {mode === "selected" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {councils.map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[12px]">
                  <input type="checkbox" checked={selected.includes(c.id)} onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)))} />
                  <span>{c.campus || c.name}</span>
                </label>
              ))}
            </div>
          )}
          <div className="flex justify-between">
            <button type="button" onClick={() => setStep(1)} className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-semibold text-[#16324F]">Back</button>
            <button type="button" onClick={() => (targets2.length ? (setError(null), setStep(3)) : setError("Choose at least one council."))} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold">Next <ArrowRight className="w-4 h-4" /></button>
          </div>
        </section>
      )}
      {step === 3 && (
        <section className="bg-white rounded-[16px] hairline-border p-6 space-y-4">
          <p className="text-[13px] font-semibold text-[#0D2135]">What must the councils submit?</p>
          <div className="space-y-2">
            {items.map((item, index) => (
              <div key={index} className="flex items-center gap-2">
                <input value={item.label} placeholder={`Requirement ${index + 1} (e.g., Signed resolution)`}
                  onChange={(e) => setItems((prev) => prev.map((it, i) => (i === index ? { ...it, label: e.target.value } : it)))}
                  className="flex-1 px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[12px]" />
                <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== index))}
                  className="px-2 py-1 rounded-[6px] bg-[#FBEAEA] text-[#A64545] text-[11px] font-semibold">Remove</button>
              </div>
            ))}
            <button type="button" onClick={() => setItems((prev) => [...prev, { label: "", required: true }])}
              className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[12px] font-semibold text-[#16324F]">Add item</button>
          </div>
          <p className="text-[13px] font-semibold text-[#0D2135]">Review and post</p>
          <div className="text-[12px] text-[#4A6580] space-y-1">
            <p><span className="font-semibold text-[#0D2135]">Title:</span> {title || "—"}</p>
            <p><span className="font-semibold text-[#0D2135]">Deadline:</span> {dueDate || "No deadline"}</p>
            <p><span className="font-semibold text-[#0D2135]">Councils:</span> {mode === "all" ? `All (${councils.length})` : `${targets2.length} selected`}</p>
          </div>
          <div className="flex justify-between">
            <button type="button" onClick={() => setStep(2)} className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-semibold text-[#16324F]">Back</button>
            <button type="button" onClick={publish} disabled={saving} className="px-5 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-60">
              {saving ? "Posting…" : "Post requirement"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
};

