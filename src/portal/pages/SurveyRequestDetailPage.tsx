import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileText, Pencil } from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { DocumentPreviewModal } from "../components/ui/DocumentPreviewModal";
import { SurveyRequestTracker } from "../components/surveys/SurveyRequestTracker";
import { SurveyWizard } from "../components/surveys/SurveyWizard";

type Req = Record<string, any>;
type FileRow = { storagePath: string; originalName: string; sizeBytes: number; mimeType?: string };

const STATUS: Record<string, string> = { submitted: "Submitted", under_review: "Under review", under_decision: "Under decision", approved: "Approved", denied: "Denied" };

export const SurveyRequestDetailPage: React.FC = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isUsg } = useScope();
  const [request, setRequest] = useState<Req | null>(null);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [canReview, setCanReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [denyOpen, setDenyOpen] = useState(false);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<{ id: string; name: string } | null>(null);
  const [wizard, setWizard] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/survey-requests/${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false }));
    if (!res.ok) { setError(res.message || "Could not load the request."); return; }
    setRequest(res.request ?? null);
    setFiles(Array.isArray(res.files) ? res.files : []);
    setCanReview(Boolean(res.canReview));
    setError("");
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSignals(user?.id ?? null, ["survey"], () => { void load(); });

  const flash = (text: string) => { setToast(text); window.setTimeout(() => setToast(""), 2500); };

  const stage = async (action: "review" | "decision") => {
    setBusy(true);
    const res = await fetch(`/api/survey-requests/${encodeURIComponent(id)}/stage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).then((r) => r.json()).catch(() => ({ ok: false }));
    setBusy(false);
    if (!res.ok) { flash(res.message || "Could not update the stage."); return; }
    await load();
    flash(action === "review" ? "Review started" : "Decision making started");
  };

  const decide = async (approve: boolean) => {
    setBusy(true);
    const res = await fetch(`/api/survey-requests/${encodeURIComponent(id)}/decision`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve, note }) }).then((r) => r.json()).catch(() => ({ ok: false }));
    setBusy(false);
    if (!res.ok) { flash(res.message || "Could not save the decision."); return; }
    setDenyOpen(false);
    setNote("");
    await load();
    flash(approve ? "Request approved" : "Request denied");
  };

  const linkSurvey = async (surveyId: string) => {
    await fetch(`/api/survey-requests/${encodeURIComponent(id)}/link`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ surveyId }) });
    navigate(`/app/surveys/${surveyId}`);
  };

  if (!request) {
    return <div className="p-10 text-center text-[12px] text-[#7D8EA1]">{error || "Loading request…"}</div>;
  }

  const status = String(request.status ?? "submitted");
  const isMine = request.createdBy === user?.id;
  const canEdit = isMine && (status === "submitted" || status === "denied");

  return (
    <div className="max-w-[900px] mx-auto flex flex-col gap-5 pb-12">
      <Link to="/app/surveys" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580]">
        <ArrowLeft className="w-4 h-4" /> Back to Surveys
      </Link>
      <section className="bg-white rounded-[16px] hairline-border p-6 space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] font-semibold text-[#16324F]">{request.unitName || "Council"}</span>
          <span className={`px-2.5 py-1 rounded-[8px] font-semibold ${status === "denied" ? "bg-[#F7E4E4] text-[#A64545]" : status === "approved" ? "bg-[#EAF2EC] text-[#4F7A5A]" : "bg-[#FBF3DE] text-[#A8822F]"}`}>{STATUS[status] ?? status}</span>
        </div>
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">{request.title}</h1>
        <p className="text-[12px] text-[#4A6580]">Requested by {request.createdByName || request.createdByEmail || "the council"} · {request.createdAt ? new Date(request.createdAt).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : ""}</p>
        {canEdit && (
          <button type="button" onClick={() => navigate(`/app/surveys/requests/${id}/edit`)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#FBF3DE] text-[11px] font-semibold text-[#A8822F] cursor-pointer">
            <Pencil className="w-3 h-3" /> Edit request
          </button>
        )}
      </section>

      <section className="bg-white rounded-[16px] hairline-border p-5">
        <h2 className="text-[13px] font-semibold text-[#0D2135] mb-3">Progress</h2>
        <SurveyRequestTracker data={request} perspective={isUsg ? "usg" : "lsg"} />
        {status === "denied" && request.decisionNote && (
          <div className="mt-3 rounded-[10px] bg-[#F7E4E4] p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A64545]">USG reason</p>
            <p className="text-[12px] text-[#7A3B3B] mt-1 whitespace-pre-wrap">{request.decisionNote}</p>
          </div>
        )}
      </section>

      <section className="bg-white rounded-[16px] hairline-border p-5 space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7D8EA1]">Reason</p>
          <p className="text-[13px] text-[#0D2135] mt-1 whitespace-pre-wrap">{request.reason}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7D8EA1]">Scope</p>
          <p className="text-[13px] text-[#0D2135] mt-1 whitespace-pre-wrap">{request.scope}</p>
        </div>
      </section>

      <section className="bg-white rounded-[16px] hairline-border p-5 space-y-2">
        <h2 className="text-[13px] font-semibold text-[#0D2135]">Supporting documents</h2>
        {files.length === 0 ? (
          <p className="text-[12px] text-[#7D8EA1]">No documents attached.</p>
        ) : files.map((f) => (
          <button key={f.storagePath} type="button" onClick={() => setPreview({ id: f.storagePath, name: f.originalName })} className="w-full flex items-center gap-2 px-3 py-2 rounded-[10px] bg-[#FAFAF7] hairline-border text-left text-[12px] text-[#0D2135] cursor-pointer">
            <FileText className="w-4 h-4 text-[#7D8EA1]" />
            <span className="flex-1 truncate">{f.originalName}</span>
            <span className="text-[11px] text-[#7D8EA1]">{(Number(f.sizeBytes) / (1024 * 1024)).toFixed(1)} MB</span>
          </button>
        ))}
      </section>

      {canReview && status === "submitted" && (
        <section className="bg-white rounded-[16px] hairline-border p-5 flex items-center justify-between gap-3">
          <p className="text-[12px] text-[#4A6580]">Check the reason, scope, and documents.</p>
          <button type="button" disabled={busy} onClick={() => stage("review")} className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">Start review</button>
        </section>
      )}
      {canReview && status === "under_review" && (
        <section className="bg-white rounded-[16px] hairline-border p-5 flex items-center justify-between gap-3">
          <p className="text-[12px] text-[#4A6580]">Review finished? Move this to decision making.</p>
          <button type="button" disabled={busy} onClick={() => stage("decision")} className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">Decision making</button>
        </section>
      )}

      {canReview && status === "under_decision" && (
        <section className="bg-white rounded-[16px] hairline-border p-5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[#0D2135]">Decision</h2>
          {!denyOpen ? (
            <div className="flex items-center gap-2">
              <button type="button" disabled={busy} onClick={() => decide(true)} className="px-3 py-2 rounded-[10px] bg-[#4F7A5A] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">Approve</button>
              <button type="button" onClick={() => setDenyOpen(true)} className="px-3 py-2 rounded-[10px] bg-[#A64545] text-white text-[12px] font-semibold cursor-pointer">Deny</button>
            </div>
          ) : (
            <div className="space-y-2">
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why is this request denied? The council will see this." className="w-full px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px]" />
              <div className="flex items-center gap-2">
                <button type="button" disabled={busy || !note.trim()} onClick={() => decide(false)} className="px-3 py-2 rounded-[10px] bg-[#A64545] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">Deny request</button>
                <button type="button" onClick={() => { setDenyOpen(false); setNote(""); }} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">Cancel</button>
              </div>
            </div>
          )}
        </section>
      )}
      {status === "approved" && (
        <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[12px] text-[#4A6580]">{request.surveyId ? "The approved survey is ready." : "Approved. Create the survey and share the link."}</p>
          {request.surveyId ? (
            <Link to={`/app/surveys/${request.surveyId}`} className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold">Open survey</Link>
          ) : (
            <button type="button" onClick={() => setWizard(true)} className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold cursor-pointer">Create survey</button>
          )}
        </section>
      )}


      {preview && <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />}
      {wizard && <SurveyWizard onClose={() => setWizard(false)} onCreated={(surveyId) => { void linkSurvey(surveyId); }} />}
      {toast && <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold shadow-lg">{toast}</div>}
    </div>
  );
};

