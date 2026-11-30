import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Download, Eye, FolderOpen, History, Tag, X } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import { DataTable } from "../components/ui/DataTable";
import { DocumentPreviewModal } from "../components/ui/DocumentPreviewModal";
import { AiBadge } from "../components/ui/AiBadge";

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return iso;
  }
}

export const DocumentsPage: React.FC = () => {
  const { globalSearch } = useOutletContext<AppOutletContext>();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg, isReadOnlyView, effectiveCouncilId, can } = useScope();

  const [docs, setDocs] = useState<Array<{ id: string; name: string; size: number; mime: string; uploadedByName: string; uploadedAt: string; submissionId: string; councilId: string; slotKey?: string }>>([]);
  const [councilFilter, setCouncilFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [previewDoc, setPreviewDoc] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const councilId = isReadOnlyView ? effectiveCouncilId : isUsg && councilFilter !== "all" ? councilFilter : undefined;
      const qs = councilId ? `?councilId=${encodeURIComponent(councilId)}` : "";
      const res = await fetch(`/api/documents${qs}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load documents");
      const data = await res.json();
      setDocs((data.documents || []).map((d: any) => ({
        id: d.id,
        name: d.name,
        size: d.size || 0,
        mime: d.mime || "application/octet-stream",
        uploadedByName: d.uploadedByName || "Unknown",
        uploadedAt: d.uploadedAt || new Date().toISOString(),
        submissionId: d.submissionId || "",
        councilId: d.councilId || "",
        slotKey: d.slotKey,
      })));
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [isReadOnlyView, effectiveCouncilId, isUsg, councilFilter]);

  useEffect(() => {
    load();
  }, [load, portal.pollTick]);

  const availableTags = useMemo(() => {
    const tags = new Set<string>();
    docs.forEach((d) => { if (d.slotKey) tags.add(d.slotKey); });
    return Array.from(tags).sort();
  }, [docs]);

  const q = globalSearch.trim().toLowerCase();
  const filtered = docs.filter((d) => {
    const matchesTag = tagFilter === "all" || d.slotKey === tagFilter;
    const matchesQuery =
      !q ||
      d.name.toLowerCase().includes(q) ||
      d.uploadedByName.toLowerCase().includes(q) ||
      d.submissionId.toLowerCase().includes(q);
    return matchesTag && matchesQuery;
  });

  const handleDownload = async (doc: { id: string; name: string }) => {
    const a = document.createElement("a");
    a.href = `/api/documents/${encodeURIComponent(doc.id)}/download`;
    a.download = doc.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Document Repository</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">Council document storage backed by secure file repository.</p>
        </div>
        {can.submitFinal && (
          <button
            type="button"
            className="px-4 py-2 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[12px] font-semibold cursor-pointer"
            onClick={() => pushToast("Upload", "Use the submission form to attach documents.", "info")}
          >
            <FolderOpen className="w-4 h-4 mr-2" />
            Upload Document
          </button>
        )}
      </div>

      <div className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Documents</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={councilFilter}
              onChange={(e) => setCouncilFilter(e.target.value)}
              className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] text-[#0D2135]"
            >
              <option value="all">All Councils</option>
              {portal.councils.filter((c: any) => c.type === "lsg").map((c: any) => (
                <option key={c.id} value={c.id}>{c.shortName}</option>
              ))}
            </select>
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] text-[#0D2135]"
            >
              <option value="all">All Tags</option>
              {availableTags.map((tag) => (
                <option key={tag} value={tag}>{tag}</option>
              ))}
            </select>
            <input
              type="search"
              value={globalSearch}
              onChange={() => {}}
              placeholder="Search documents…"
              className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] text-[#0D2135] w-[200px]"
              readOnly
            />
          </div>
        </div>

        <DataTable
          columns={[
            {
              key: "name",
              header: "Document Name",
              render: (d: any) => (
                <div className="flex flex-col">
                  <p className="font-medium text-[#0D2135]">{d.name}</p>
                  <p className="text-[11px] text-[#7D8EA1] font-mono">{d.mime} · {((d.size || 0) / 1024 / 1024).toFixed(2)} MB</p>
                </div>
              ),
            },
            {
              key: "council",
              header: "Council",
              render: (d: any) => {
                const c = portal.councils.find((x: any) => x.id === d.councilId);
                return <span className="text-[#4A6580]">{c?.shortName || d.councilId}</span>;
              },
            },
            {
              key: "date",
              header: "Uploaded",
              render: (d: any) => (
                <span className="text-[#4A6580] tabular-nums">{formatShortDate(d.uploadedAt)}</span>
              ),
            },
            {
              key: "uploader",
              header: "Uploaded By",
              render: (d: any) => <span className="text-[#4A6580]">{d.uploadedByName}</span>,
            },
            {
              key: "action",
              header: "Action",
              align: "center",
              render: (d: any) => (
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewDoc({ id: d.id, name: d.name })}
                    className="text-[11px] font-semibold text-[#4A6580] hover:text-[#0D2135] cursor-pointer"
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload({ id: d.id, name: d.name })}
                    className="text-[11px] font-semibold text-[#A8822F] hover:underline cursor-pointer"
                  >
                    Download
                  </button>
                </div>
              ),
            },
          ]}
          rows={filtered}
          emptyTitle="No documents found"
          emptyDescription="Start by creating a submission with attachments."
          onRowClick={(d: any) => setPreviewDoc({ id: d.id, name: d.name })}
        />
      </div>

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};