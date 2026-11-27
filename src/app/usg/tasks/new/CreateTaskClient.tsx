"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { TextField, TextArea } from "@/components/ui/Field";
import { TimezonePicker } from "@/components/ui/TimezonePicker";

type Req = { label: string; instructions: string; acceptedTypes: string; required: boolean };

export function CreateTaskClient() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [dueTimezone, setDueTimezone] = useState("Asia/Manila");
  const [priority, setPriority] = useState("normal");
  const [autoClose, setAutoClose] = useState(false);
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [requirements, setRequirements] = useState<Req[]>([{ label: "", instructions: "", acceptedTypes: "", required: true }]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/units")
      .then((r) => r.json())
      .then((d) => {
        const list = Array.isArray(d.units) ? d.units : Array.isArray(d) ? d : [];
        setUnits(list.map((u: unknown) => {
        const row = u as { id?: string; unitId?: string; name?: string; unitName?: string };
        return { id: row.id ?? row.unitId ?? "", name: row.name ?? row.unitName ?? "Unit" };
      }));
      })
      .catch(() => setUnits([]));
  }, []);

  function addReq() {
    setRequirements((r) => [...r, { label: "", instructions: "", acceptedTypes: "", required: true }]);
  }
  function removeReq(i: number) {
    setRequirements((r) => r.filter((_, idx) => idx !== i));
  }

  async function saveDraft(publish: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const body = {
        title,
        details,
        dueDate: dueDate || null,
        dueTime: dueTime || null,
        dueTimezone: dueTimezone || null,
        priority,
        autoClose,
        unitIds,
        requirements: requirements
          .filter((r) => r.label.trim())
          .map((r) => ({
            label: r.label.trim(),
            instructions: r.instructions.trim(),
            acceptedTypes: r.acceptedTypes
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            required: r.required,
          })),
      };
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "save");
      if (publish) {
        const pub = await fetch(`/api/tasks/${data.taskId}/publish`, { method: "POST" });
        const pdata = await pub.json();
        if (!pub.ok || !pdata.ok) throw new Error(pdata.message || "publish");
      }
      router.push("/usg/review");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not save task.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 px-5 py-8 sm:px-8">
      <h1 className="text-xl font-semibold text-ink-deep">Create task</h1>
      <p className="text-sm text-muted">Step {step} of 5</p>

      {message ? <p className="text-sm text-[#a5442c]">{message}</p> : null}

      {step === 1 ? (
        <div className="flex flex-col gap-4">
          <TextField id="title" label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <TextArea id="details" label="Details" value={details} onChange={(e) => setDetails(e.target.value)} />
        </div>
      ) : null}

      {step === 2 ? (
        <div className="flex flex-col gap-4">
          <TextField id="dueDate" label="Due date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <TextField id="dueTime" label="Due time" type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />
          <TimezonePicker value={dueTimezone} onChange={setDueTimezone} />
        </div>
      ) : null}

      {step === 3 ? (
        <div className="flex flex-col gap-4">
          <label className="text-sm font-medium">Priority</label>
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className="h-11 rounded-xl border border-line bg-paper/70 px-3">
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={autoClose} onChange={(e) => setAutoClose(e.target.checked)} />
            Auto-close after deadline
          </label>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Assign to units</p>
          {units.map((u) => (
            <label key={u.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={unitIds.includes(u.id)}
                onChange={(e) => {
                  setUnitIds((prev) =>
                    e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id),
                  );
                }}
              />
              {u.name}
            </label>
          ))}
          {units.length === 0 ? <p className="text-sm text-muted">No units available.</p> : null}
        </div>
      ) : null}

      {step === 5 ? (
        <div className="flex flex-col gap-4">
          {requirements.map((r, i) => (
            <div key={i} className="rounded-2xl border border-line bg-paper/70 p-4 flex flex-col gap-3">
              <TextField id={`label-${i}`} label="Requirement label" value={r.label} onChange={(e) => {
                const v = e.target.value;
                setRequirements((prev) => prev.map((x, idx) => (idx === i ? { ...x, label: v } : x)));
              }} />
              <TextArea id={`instr-${i}`} label="Instructions" value={r.instructions} onChange={(e) => {
                const v = e.target.value;
                setRequirements((prev) => prev.map((x, idx) => (idx === i ? { ...x, instructions: v } : x)));
              }} />
              <TextField id={`types-${i}`} label="Accepted types (comma separated)" value={r.acceptedTypes} onChange={(e) => {
                const v = e.target.value;
                setRequirements((prev) => prev.map((x, idx) => (idx === i ? { ...x, acceptedTypes: v } : x)));
              }} />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={r.required}
                  onChange={(e) => {
                    const v = e.target.checked;
                    setRequirements((prev) => prev.map((x, idx) => (idx === i ? { ...x, required: v } : x)));
                  }}
                />
                Required
              </label>
              <Button variant="ghost" size="sm" onClick={() => removeReq(i)}>
                Remove
              </Button>
            </div>
          ))}
          <Button variant="outline" size="md" onClick={addReq}>
            Add requirement
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {step > 1 ? (
          <Button variant="outline" size="md" onClick={() => setStep((s) => s - 1)} disabled={busy}>
            Back
          </Button>
        ) : null}
        {step < 5 ? (
          <Button variant="primary" size="md" onClick={() => setStep((s) => s + 1)} disabled={busy}>
            Next
          </Button>
        ) : null}
        <Button variant="ghost" size="md" disabled={busy} onClick={() => void saveDraft(false)}>
          Save &amp; Exit
        </Button>
        {step === 5 ? (
          <Button variant="primary" size="md" disabled={busy} onClick={() => void saveDraft(true)}>
            Publish
          </Button>
        ) : null}
      </div>
    </main>
  );
}
