import React, { useCallback, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { FilePlus2 } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import type { DocumentType, Submission } from "../types";
import { DataTable } from "../components/ui/DataTable";
import { StatusPill } from "../components/ui/StatusPill";
import { SubmissionPathwayPills } from "../components/ui/ProgressSteps";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

const DOC_TYPES: Array<"All" | DocumentType> = [
  "All",
  "Resolution",
  "Endorsement",
  "Activity Proposal",
  "Budget Release Request",
  "Liquidation Report",
  "General Requirement",
];

const STATUS_OPTIONS = [
  "All",
  "Draft",
  "Received",
  "In Verification",
  "Revision Requested",
  "Approved",
  "Rejected",
];

export const SubmissionsPage: React.FC = () => {
  const navigate = useNavigate();
  const { globalSearch } = useOutletContext<AppOutletContext>();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg, isReadOnlyView, effectiveCouncilId, can } = useScope();

  const submissions = portal.submissions;
  const [docTypeFilter, setDocTypeFilter] = useState<"All" | DocumentType>("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [q, setQ] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Submission | null>(null);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return submissions.filter((s) => {
      const matchQuery =
        !query ||
        s.title.toLowerCase().includes(query) ||
        s.refCode.toLowerCase().includes(query) ||
        s.docType.toLowerCase().includes(query);
      const matchDocType = docTypeFilter === "All" || s.docType === docTypeFilter;
      const matchStatus = statusFilter === "All" || s.status === statusFilter;
      const matchCouncil =
        !isUsg || isReadOnlyView ? s.councilId === effectiveCouncilId : true;
      return matchQuery && matchDocType && matchStatus && matchCouncil;
    });
  }, [submissions, docTypeFilter, statusFilter, q, isUsg, isReadOnlyView, effectiveCouncilId]);

  const handleDeleteDraft = (sub: Submission) => {
    setDeleteTarget(sub);
    setDeletingId(sub.id);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch(
        `/api/submissions/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        pushToast("Delete failed", "Could not delete this draft.", "error");
      } else {
        pushToast("Draft deleted", `"${deleteTarget.title}" was removed.`, "success");
      }
    } catch {
      pushToast("Delete failed", "A network error occurred.", "error");
    } finally {
      setDeletingId(null);
      setDeleteTarget(null);
    }
  };

  const columns = [
    {
      key: "title",
      header: "Title & Reference",
      render: (s: Submission) => (
        <div className="flex flex-col">
          <p className="font-medium text-[#0D2135]">{s.title}</p>
          <p className="text-[11px] text-[#7D8EA1] font-mono">
            Ref: {s.refCode}
          </p>
        </div>
      ),
    },
    {
      key: "docType",
      header: "Type",
      render: (s: Submission) => <span className="text-[#4A6580]">{s.docType}</span>,
    },
    {
      key: "date",
      header: "Date Filed",
      render: (s: Submission) => (
        <span className="text-[#4A6580] tabular-nums">
          {formatShortDate(s.submittedAt ?? s.updatedAt)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (s: Submission) => <StatusPill status={s.status} />,
    },
    {
      key: "pathway",
      header: "Progress Pathway",
      align: "right" as const,
      render: (s: Submission) => (
        <div className="text-right">
          <SubmissionPathwayPills status={s.status} />
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "center" as const,
      render: (s: Submission) => {
        const isDraft = s.status === "Draft";
        const isRevision = s.status === "Revision Requested";
        return (
          <div className="flex items-center justify-center gap-2">
            {can.submitFinal && (isDraft || isRevision) && (
              <button
                type="button"
                onClick={() =>
                  navigate(
                    s.status === "Draft"
                      ? `/app/submissions/${s.id}/edit`
                      : `/app/verification/${s.id}`,
                  )
                }
                className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
              >
                {s.status === "Draft" ? "Continue draft" : "Review feedback"}
              </button>
            )}
            {can.submitFinal && isDraft && (
              <button
                type="button"
                onClick={() => handleDeleteDraft(s)}
                className="px-3 py-1.5 rounded-[8px] bg-[#FBEAEA] hover:bg-[#FDECEC] text-[12px] font-semibold text-[#A64545] cursor-pointer"
              >
                Delete
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            Submissions
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            Manage council submissions and track USG review progress.
          </p>
        </div>
        {can.createDraft && (
          <button
            type="button"
            onClick={() => navigate("/app/submissions/new")}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[13px] font-semibold transition-colors cursor-pointer self-start sm:self-auto"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>New submission</span>
          </button>
        )}
      </div>

      <DataTable<Submission>
        columns={columns}
        rows={filtered}
        emptyTitle="No submissions found"
        emptyDescription="Start by creating a new submission for your council."
        emptyActionLabel="New submission"
        onEmptyAction={() => can.createDraft && navigate("/app/submissions/new")}
        onRowClick={(s) => {
          if (!can.submitFinal) return;
          if (s.status === "Draft" || s.status === "Revision Requested") {
            navigate(
              s.status === "Draft"
                ? `/app/submissions/${s.id}/edit`
                : `/app/verification/${s.id}`,
            );
          } else {
            navigate(`/app/verification/${s.id}`);
          }
        }}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setDocTypeFilter("All");
          setStatusFilter("All");
          setQ("");
        }}
        className="hidden"
      >
        <input type="text" />
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-3 text-[12px]">
        <span className="text-[#4A6580]">Filters:</span>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F4F2EA] text-[#16324F] font-medium">
          Type: {docTypeFilter === "All" ? "All" : docTypeFilter}
        </span>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F4F2EA] text-[#16324F] font-medium">
          Status: {statusFilter}
        </span>
        {q && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F4F2EA] text-[#16324F] font-medium">
            Search: "{q}"
          </span>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deletingId && deleteTarget)}
        title="Delete draft submission?"
        message={`Delete "${deleteTarget?.title}" (${deleteTarget?.refCode})? This cannot be undone.`}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => {
          setDeletingId(null);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};