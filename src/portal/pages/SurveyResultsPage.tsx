import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Link2, Trash2, Users } from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";

type Question = {
  id: string;
  title: string;
  type: string;
  section?: string;
  options?: unknown;
  scaleMin?: number | null;
  scaleMax?: number | null;
};

type Summary = { id: string; title: string; type: string; section?: string; counts?: Record<string, number>; answered?: number };

type Row = { id: string; respondentEmail?: string; submittedAt?: string; answers?: Record<string, unknown> };

type Account = { id: string; email: string; accountKind: string; displayName?: string };

function textOf(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export const SurveyResultsPage: React.FC = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isUsg } = useScope();
  const [survey, setSurvey] = useState<Record<string, any> | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [summary, setSummary] = useState<Summary[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [viewers, setViewers] = useState<string[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [canDelete, setCanDelete] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    const [detail, results] = await Promise.all([
      fetch(`/api/surveys/${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false })),
      fetch(`/api/surveys/${encodeURIComponent(id)}/results`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false })),
    ]);
    if (detail.ok) {
      setSurvey(detail.survey ?? null);
      setCanDelete(Boolean(detail.canDelete));
      setQuestions(Array.isArray(detail.questions) ? detail.questions : []);
      setViewers(Array.isArray(detail.survey?.resultViewerIds) ? detail.survey.resultViewerIds : []);
    }
    if (results.ok) {
      setSummary(Array.isArray(results.questions) ? results.questions : []);
      setRows(Array.isArray(results.responses) ? results.responses : []);
      setTotal(Number(results.totalResponses ?? 0));
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSignals(user?.id ?? null, ["survey"], () => { void load(); });

  const flash = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(""), 2500);
  };

  const loadAccounts = async () => {
    if (accounts.length > 0) return;
    const res = await fetch(`/api/surveys/${encodeURIComponent(id)}/viewers`).then((r) => r.json()).catch(() => ({ ok: false }));
    if (res.ok) setAccounts(Array.isArray(res.accounts) ? res.accounts : []);
  };

  const saveViewers = async (next: string[]) => {
    setViewers(next);
    const res = await fetch(`/api/surveys/${encodeURIComponent(id)}/viewers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ viewerIds: next }),
    }).then((r) => r.json()).catch(() => ({ ok: false }));
    if (!res.ok) flash(res.message || "Could not update sharing.");
    else flash("Sharing updated");
  };

  const remove = async () => {
    setDeleting(true);
    const res = await fetch(`/api/surveys/${encodeURIComponent(id)}`, { method: "DELETE" }).then((r) => r.json()).catch(() => ({ ok: false }));
    setDeleting(false);
    setConfirmDelete(false);
    if (!res.ok) { flash(res.message || "Could not delete the survey."); return; }
    navigate("/app/surveys");
  };

  const chart = useMemo(() => summary.filter((q) => q.section !== "identity").map((q) => {
    const counts = q.counts ?? {};
    const answered = Number(q.answered ?? 0);
    const entries = Object.entries(counts)
      .map(([answer, count]) => ({
        answer,
        count: Number(count),
        pct: answered > 0 ? (Number(count) / answered) * 100 : 0,
      }))
      .sort((a, b) => b.count - a.count);
    return { ...q, answered, entries };
  }), [summary]);

  if (!survey) {
    return <div className="p-10 text-center text-[12px] text-[#7D8EA1]">Loading survey…</div>;
  }

  return (
    <div className="max-w-[900px] mx-auto flex flex-col gap-5 pb-12">
      <Link to="/app/surveys" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580]">
        <ArrowLeft className="w-4 h-4" /> Back to Surveys
      </Link>

      <section className="bg-white rounded-[16px] hairline-border p-6 space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A8822F]">Survey</p>
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">{survey.title}</h1>
        {survey.description && <p className="text-[13px] text-[#4A6580] whitespace-pre-wrap">{survey.description}</p>}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
          <span className="px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] font-semibold text-[#16324F] capitalize">{survey.status}</span>
          <span className="px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] font-semibold text-[#16324F]">{total} response{total === 1 ? "" : "s"}</span>
          <button
            type="button"
            onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}/survey/${id}`); flash("Link copied"); }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#FBF3DE] font-semibold text-[#A8822F] cursor-pointer"
          >
            <Link2 className="w-3 h-3" /> Copy link
          </button>
          <a href={`/api/surveys/${id}/export`} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#EAF2EC] font-semibold text-[#4F7A5A]">
            <Download className="w-3 h-3" /> Download Excel
          </a>
          {canDelete && (
            <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#F7E4E4] font-semibold text-[#A64545] cursor-pointer">
              <Trash2 className="w-3 h-3" /> Delete
            </button>
          )}
          {isUsg && (
            <button
              type="button"
              onClick={() => { setShareOpen(!shareOpen); void loadAccounts(); }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] font-semibold text-[#16324F] cursor-pointer"
            >
              <Users className="w-3 h-3" /> Share
            </button>
          )}
        </div>
      </section>

      {shareOpen && isUsg && (
        <section className="bg-white rounded-[16px] hairline-border p-5 space-y-2">
          <h2 className="text-[13px] font-semibold text-[#0D2135]">Share with LSG</h2>
          <p className="text-[11px] text-[#7D8EA1]">Selected accounts can open this survey and see responses in real time.</p>
          {accounts.length === 0 ? (
            <p className="text-[12px] text-[#7D8EA1]">No LSG accounts yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {accounts.map((a) => (
                <li key={a.id}>
                  <label className="flex items-center gap-2 text-[12px] text-[#0D2135] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={viewers.includes(a.id)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...viewers, a.id]
                          : viewers.filter((v) => v !== a.id);
                        void saveViewers(next);
                      }}
                    />
                    {a.displayName || a.email}
                    <span className="text-[11px] text-[#7D8EA1]">{a.email}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="bg-white rounded-[16px] hairline-border p-5 space-y-4">
        <h2 className="text-[13px] font-semibold text-[#0D2135]">Results</h2>
        {chart.length === 0 ? (
          <p className="text-[12px] text-[#7D8EA1]">No questions yet.</p>
        ) : chart.map((q) => (
          <div key={q.id} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[12px] font-semibold text-[#0D2135]">{q.title}</p>
              <span className="text-[11px] text-[#7D8EA1]">{q.answered} of {total} answered</span>
            </div>
            {q.entries.length === 0 ? (
              <p className="text-[11px] text-[#7D8EA1]">No answers yet.</p>
            ) : q.entries.map((entry) => (
              <div key={entry.answer} className="flex items-center gap-2">
                <span className="w-[45%] truncate text-[11px] text-[#4A6580]">{entry.answer}</span>
                <span className="flex-1 h-2.5 rounded-full bg-[#F4F2EA] overflow-hidden">
                  <span className="block h-full bg-[#A8822F]" style={{ width: `${Math.round(entry.pct)}%` }} />
                </span>
                <span className="w-20 text-right text-[11px] font-semibold text-[#0D2135]">
                  {entry.count} ({Math.round(entry.pct)}%)
                </span>
              </div>
            ))}
          </div>
        ))}
      </section>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <h2 className="px-5 py-3 text-[13px] font-semibold text-[#0D2135]">Responses</h2>
        {rows.length === 0 ? (
          <p className="px-5 pb-4 text-[12px] text-[#7D8EA1]">No responses yet. Share the link to start collecting.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#FAFAF7] text-[#7D8EA1] uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-2 font-semibold">Respondent</th>
                  <th className="px-4 py-2 font-semibold">Submitted</th>
                  {questions.map((q) => (
                    <th key={q.id} className="px-4 py-2 font-semibold">{q.title}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(22,50,79,0.08)]">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 text-[#0D2135]">{r.respondentEmail || "Anonymous"}</td>
                    <td className="px-4 py-2 text-[#7D8EA1]">
                      {r.submittedAt ? new Date(r.submittedAt).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""}
                    </td>
                    {questions.map((q) => (
                      <td key={q.id} className="px-4 py-2 text-[#4A6580]">{textOf(r.answers?.[q.id])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Delete this survey?</h2>
            <p className="text-[12px] text-[#4A6580]">
              <strong>{survey.title}</strong> and its {total} response{total === 1 ? "" : "s"} will be permanently deleted. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setConfirmDelete(false)} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={deleting} onClick={remove} className="px-4 py-2 rounded-[10px] bg-[#A64545] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">
                {deleting ? "Deleting…" : "Delete survey"}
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
    </div>
  );
};

