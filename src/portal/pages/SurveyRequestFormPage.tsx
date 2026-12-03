import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileText, Paperclip, Trash2 } from "lucide-react";
import { uploadDocument } from "../upload";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

const MAX_BYTES = 25 * 1024 * 1024;
const field = "w-full px-3 py-2.5 rounded-[10px] bg-white hairline-border text-[13px] text-[#0D2135]";
const label = "block text-[11px] font-semibold uppercase tracking-wider text-[#7D8EA1] mb-1";

type FileRow = { storagePath: string; originalName: string; sizeBytes: number };

export const SurveyRequestFormPage: React.FC = () => {
  const { id = "" } = useParams();
  const edit = Boolean(id);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [scope, setScope] = useState("");
  const [picked, setPicked] = useState<File[]>([]);
  const [existing, setExisting] = useState<FileRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [pendingRemove, setPendingRemove] = useState<FileRow | null>(null);

  const load = useCallback(async () => {
    if (!edit) return;
    const res = await fetch(`/api/survey-requests/${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false }));
    if (!res.ok) { setError(res.message || "Could not load the request."); return; }
    setTitle(res.request?.title ?? "");
    setReason(res.request?.reason ?? "");
    setScope(res.request?.scope ?? "");
    setExisting(Array.isArray(res.files) ? res.files.map((f: any) => ({ storagePath: f.storagePath, originalName: f.originalName, sizeBytes: Number(f.sizeBytes) })) : []);
  }, [edit, id]);

  useEffect(() => { void load(); }, [load]);

  const pick = (list: FileList | null) => {
    if (!list) return;
    const next = Array.from(list);
    const tooBig = next.find((f) => f.size > MAX_BYTES);
    if (tooBig) { setError(`${tooBig.name} is over 25 MB.`); return; }
    setError("");
    setPicked((prev) => [...prev, ...next]);
  };

  const save = async () => {
    setError("");
    if (!title.trim() || !reason.trim() || !scope.trim()) { setError("Fill in the title, reason, and scope."); return; }
    setBusy(true);
    try {
      let requestId = id;
      if (edit) {
        const res = await fetch(`/api/survey-requests/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, reason, scope }) }).then((r) => r.json());
        if (!res.ok) throw new Error(res.message || "Could not save the request.");
      } else {
        const res = await fetch("/api/survey-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, reason, scope }) }).then((r) => r.json());
        if (!res.ok || !res.requestId) throw new Error(res.message || "Could not create the request.");
        requestId = res.requestId;
      }
      for (let i = 0; i < picked.length; i += 1) {
        const file = picked[i];
        setProgress(`Uploading ${file.name} (${i + 1}/${picked.length})…`);
        const doc = await uploadDocument(file, requestId, `survey-request-${i}`, (p) => setProgress(`Uploading ${file.name} — ${p}%`));
        const res = await fetch(`/api/survey-requests/${encodeURIComponent(requestId)}/files`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storagePath: doc.storagePath, originalName: doc.name, mimeType: doc.mime, sizeBytes: doc.size }) }).then((r) => r.json());
        if (!res.ok) throw new Error(res.message || `Could not attach ${file.name}.`);
      }
      navigate(`/app/surveys/requests/${requestId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the request.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const removeExisting = async (file: FileRow) => {
    setError("");
    const res = await fetch(`/api/survey-requests/${encodeURIComponent(id)}/files`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath: file.storagePath }),
    }).then((r) => r.json()).catch(() => ({ ok: false }));
    if (!res.ok) {
      setError(res.message || "Could not remove the file.");
      return;
    }
    setExisting((list) => list.filter((item) => item.storagePath !== file.storagePath));
  };

  return (
    <div className="max-w-[820px] mx-auto flex flex-col gap-5 pb-12">
      <Link to="/app/surveys" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580]">
        <ArrowLeft className="w-4 h-4" /> Back to Surveys
      </Link>
      <section className="bg-white rounded-[16px] hairline-border p-6 space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A8822F]">USG approval required</p>
          <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">{edit ? "Edit survey request" : "Request a survey"}</h1>
          <p className="text-[12px] text-[#4A6580] mt-1">Tell USG what the survey is for, who it covers, and attach supporting documents.</p>
        </div>

        <div className="space-y-3">
          <div>
            <label className={label}>Survey title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Student services feedback 2026" className={field} />
          </div>
          <div>
            <label className={label}>Reason for the survey</label>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why does the council need this survey?" className={field} />
          </div>
          <div>
            <label className={label}>Scope</label>
            <textarea rows={3} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="Who will answer, which programs or areas are covered, and the target dates." className={field} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[12px] font-semibold text-[#0D2135]">Supporting documents</p>
              <p className="text-[11px] text-[#7D8EA1]">Any format. Up to 25 MB per file.</p>
            </div>
            <button type="button" onClick={() => inputRef.current?.click()} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-[#FBF3DE] text-[11px] font-semibold text-[#A8822F] cursor-pointer">
              <Paperclip className="w-3 h-3" /> Add files
            </button>
            <input ref={inputRef} type="file" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
          </div>
          {[...existing.map((f) => ({ key: f.storagePath, name: f.originalName, size: f.sizeBytes, path: f.storagePath })), ...picked.map((f, i) => ({ key: `new-${i}-${f.name}`, name: f.name, size: f.size, path: "" }))].map((f) => (
            <div key={f.key} className="flex items-center gap-2 px-3 py-2 rounded-[10px] bg-[#FAFAF7] hairline-border text-[12px] text-[#0D2135]">
              <FileText className="w-4 h-4 text-[#7D8EA1]" />
              <span className="flex-1 truncate">{f.name}</span>
              <span className="text-[11px] text-[#7D8EA1]">{(f.size / (1024 * 1024)).toFixed(1)} MB</span>
              <button type="button" onClick={() => {
                if (f.path) {
                  const file = existing.find((item) => item.storagePath === f.path);
                  if (file) setPendingRemove(file);
                } else {
                  setPicked((l) => l.filter((_, i) => `new-${i}-${l[i].name}` !== f.key));
                }
              }} className="text-[#A64545] cursor-pointer">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        {error && <p className="text-[12px] font-semibold text-[#A64545]">{error}</p>}
        {progress && <p className="text-[12px] font-semibold text-[#A8822F]">{progress}</p>}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={() => navigate("/app/surveys")} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">
            {busy ? "Saving…" : edit ? "Save changes" : "Submit request"}
          </button>
        </div>

      </section>

      <ConfirmDialog
        open={Boolean(pendingRemove)}
        title="Remove this attachment?"
        message={pendingRemove ? `“${pendingRemove.originalName}” will be removed from this survey request.` : ""}
        confirmLabel="Remove file"
        destructive
        onCancel={() => setPendingRemove(null)}
        onConfirm={async () => {
          if (!pendingRemove) return;
          const target = pendingRemove;
          setPendingRemove(null);
          await removeExisting(target);
        }}
      />
    </div>
  );
};

