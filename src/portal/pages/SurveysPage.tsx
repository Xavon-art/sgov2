import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, FileText, Plus } from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { SurveyWizard } from "../components/surveys/SurveyWizard";

type Survey = {
  id: string;
  title: string;
  description?: string;
  accessMode?: string;
  status: string;
  responseCount?: number;
  deadline?: string | null;
  createdAt?: string;
  createdBy?: string;
  canViewResults?: boolean;
};

const ACCESS_LABEL: Record<string, string> = {
  public: "Anyone with the link",
  email_list: "Specific emails",
  email_otp: "Specific emails (code)",
  authenticated: "Signed-in accounts",
};

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-[#F4F2EA] text-[#4A6580]",
  open: "bg-[#EAF2EC] text-[#4F7A5A]",
  closed: "bg-[#FBEAEA] text-[#A64545]",
};

function when(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export const SurveysPage: React.FC = () => {
  const { user } = useAuth();
  const { isUsg } = useScope();
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [loading, setLoading] = useState(true);
  const [wizard, setWizard] = useState(false);
  const [requests, setRequests] = useState<Array<Record<string, any>>>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string; responses: number } | null>(null);
  const [pendingStatus, setPendingStatus] = useState<{ id: string; title: string; action: "publish" | "close" } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/surveys", { cache: "no-store" });
      const data = await res.json();
      if (data.ok) setSurveys(Array.isArray(data.surveys) ? data.surveys : []);
    } catch {
      /* keep current */
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRequests = useCallback(async () => {
    try {
      const res = await fetch("/api/survey-requests", { cache: "no-store" });
      const data = await res.json();
      if (data.ok) setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch {
      /* keep current */
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadRequests(); }, [loadRequests]);
  useRealtimeSignals(user?.id ?? null, ["survey"], () => { void load(); void loadRequests(); });

  const flash = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(""), 2500);
  };

  const act = async (id: string, action: "publish" | "close" | "delete") => {
    setBusy(id + action);
    try {
      const res = action === "delete"
        ? await fetch(`/api/surveys/${id}`, { method: "DELETE" })
        : await fetch(`/api/surveys/${id}/status`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
          });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not update the survey.");
      await load();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Could not update the survey.");
    } finally {
      setBusy("");
    }
  };

  const copyLink = async (id: string) => {
    const link = `${window.location.origin}/survey/${id}`;
    try {
      await navigator.clipboard.writeText(link);
      flash("Link copied");
    } catch {
      flash(link);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === "submitted").length;

  const counts = useMemo(() => ({
    open: surveys.filter((s) => s.status === "open").length,
    draft: surveys.filter((s) => s.status === "draft").length,
    responses: surveys.reduce((sum, s) => sum + Number(s.responseCount ?? 0), 0),
  }), [surveys]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Surveys</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            Build a survey, share the link, and watch responses come in live.
          </p>
        </div>
        {isUsg ? (
          <button
            type="button"
            onClick={() => setWizard(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#E7D3A1] text-[#0D2135] text-[13px] font-semibold self-start sm:self-auto cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New survey
          </button>
        ) : (
          <Link
            to="/app/surveys/requests/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#E7D3A1] text-[#0D2135] text-[13px] font-semibold self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" /> Request a survey
          </Link>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Open", value: counts.open },
          { label: "Drafts", value: counts.draft },
          { label: "Responses", value: counts.responses },
        ].map((stat) => (
          <div key={stat.label} className="bg-white rounded-[16px] hairline-border px-4 py-3">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-[#7D8EA1]">{stat.label}</p>
            <p className="text-[20px] font-semibold text-[#0D2135]">{stat.value}</p>
          </div>
        ))}
      </div>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(22,50,79,0.08)]">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#A8822F]" />
            <h2 className="text-[13px] font-semibold text-[#0D2135]">Survey requests</h2>
            {pendingRequests > 0 && <span className="px-2 py-0.5 rounded-full bg-[#E7D3A1] text-[#0D2135] text-[10px] font-semibold">{pendingRequests}</span>}
          </div>
          <span className="text-[11px] text-[#7D8EA1]">{isUsg ? "Council requests waiting for a decision" : "Every survey needs USG approval"}</span>
        </div>
        {requestsLoading ? (
          <div className="p-6 text-center text-[12px] text-[#7D8EA1]">Loading requests…</div>
        ) : requests.length === 0 ? (
          <div className="p-6 text-center text-[12px] text-[#7D8EA1]">{isUsg ? "No survey requests from councils yet." : "No requests yet. Use Request a survey to ask USG."}</div>
        ) : (
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {requests.map((r) => (
              <Link key={r.id} to={`/app/surveys/requests/${r.id}`} className="px-5 py-3 flex flex-wrap items-center gap-2 hover:bg-[#FAFAF7]">
                <span className="text-[13px] font-semibold text-[#0D2135]">{r.title}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${r.status === "denied" ? "bg-[#F7E4E4] text-[#A64545]" : r.status === "approved" ? "bg-[#EAF2EC] text-[#4F7A5A]" : "bg-[#FBF3DE] text-[#A8822F]"}`}>{String(r.status).replace("_", " ")}</span>
                <span className="text-[11px] text-[#7D8EA1]">{r.unitName || "Council"} · {r.createdByName || r.createdByEmail || "Council"} · {r.fileCount ?? 0} file{Number(r.fileCount) === 1 ? "" : "s"}{r.decidedAt ? ` · decided ${when(r.decidedAt)}` : r.decisionStartedAt ? ` · deciding ${when(r.decisionStartedAt)}` : r.reviewStartedAt ? ` · reviewing ${when(r.reviewStartedAt)}` : " · waiting for USG"}</span>
                <span className="ml-auto text-[11px] font-semibold text-[#4A6580]">Open →</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-[12px] text-[#7D8EA1]">Loading surveys…</div>
        ) : surveys.length === 0 ? (
          <div className="p-10 flex flex-col items-center gap-2 text-center">
            <ClipboardList className="w-7 h-7 text-[#7D8EA1]" />
            <p className="text-[13px] text-[#7D8EA1]">
              {isUsg ? "No surveys yet. Create your first one." : "No surveys shared with you yet."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {surveys.map((s) => (
              <div key={s.id} className="px-5 py-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/app/surveys/${s.id}`} className="text-[13px] font-semibold text-[#0D2135] hover:underline">
                    {s.title}
                  </Link>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${STATUS_STYLE[s.status] ?? "bg-[#F4F2EA] text-[#4A6580]"}`}>
                    {s.status}
                  </span>
                  <span className="ml-auto text-[11px] font-semibold text-[#4A6580]">
                    {Number(s.responseCount ?? 0)} response{Number(s.responseCount ?? 0) === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="text-[11px] text-[#7D8EA1]">
                  {ACCESS_LABEL[s.accessMode ?? "public"] ?? s.accessMode}
                  {s.deadline ? ` · due ${when(s.deadline)}` : ""}
                  {s.createdAt ? ` · created ${when(s.createdAt)}` : ""}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link to={`/app/surveys/${s.id}`} className="text-[11px] font-semibold text-[#16324F] hover:underline">
                    View results
                  </Link>
                  <button type="button" onClick={() => copyLink(s.id)} className="text-[11px] font-semibold text-[#A8822F] hover:underline cursor-pointer">
                    Copy link
                  </button>
                  {isUsg && s.status === "draft" && (
                    <button type="button" onClick={() => setPendingStatus({ id: s.id, title: s.title, action: "publish" })} className="text-[11px] font-semibold text-[#4F7A5A] hover:underline cursor-pointer">
                      Publish
                    </button>
                  )}
                  {isUsg && s.status === "open" && (
                    <button type="button" onClick={() => setPendingStatus({ id: s.id, title: s.title, action: "close" })} className="text-[11px] font-semibold text-[#4A6580] hover:underline cursor-pointer">
                      Close
                    </button>
                  )}
                  {(isUsg || s.createdBy === user?.id) && (
                    <button type="button" onClick={() => setPendingDelete({ id: s.id, title: s.title, responses: Number(s.responseCount ?? 0) })} className="text-[11px] font-semibold text-[#A64545] hover:underline cursor-pointer">
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {pendingStatus && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">
              {pendingStatus.action === "publish" ? "Publish this survey?" : "Close this survey?"}
            </h2>
            <p className="text-[12px] text-[#4A6580]">
              <strong>{pendingStatus.title}</strong>{" "}
              {pendingStatus.action === "publish"
                ? "will start accepting responses right away."
                : "will stop accepting new responses. Existing answers stay saved."}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setPendingStatus(null)} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy === pendingStatus.id + pendingStatus.action}
                onClick={async () => { await act(pendingStatus.id, pendingStatus.action); setPendingStatus(null); }}
                className="px-4 py-2 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busy === pendingStatus.id + pendingStatus.action
                  ? "Saving…"
                  : pendingStatus.action === "publish"
                    ? "Publish"
                    : "Close"}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Delete this survey?</h2>
            <p className="text-[12px] text-[#4A6580]">
              <strong>{pendingDelete.title}</strong> and its {pendingDelete.responses} response{pendingDelete.responses === 1 ? "" : "s"} will be permanently deleted. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setPendingDelete(null)} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy === pendingDelete.id + "delete"}
                onClick={async () => { await act(pendingDelete.id, "delete"); setPendingDelete(null); }}
                className="px-4 py-2 rounded-[10px] bg-[#A64545] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busy === pendingDelete.id + "delete" ? "Deleting…" : "Delete survey"}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-[10px] bg-[#16324F] text-white text-[12px] font-semibold shadow-lg">
          {toast}
        </div>
      )}

      {wizard && (
        <SurveyWizard
          onClose={() => setWizard(false)}
          onCreated={(id) => { setWizard(false); window.location.href = `/app/surveys/${id}`; }}
        />
      )}
    </div>
  );
};


