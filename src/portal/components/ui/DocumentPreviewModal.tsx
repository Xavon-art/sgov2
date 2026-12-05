import React, { useEffect, useState } from "react";
import { Download, FileText, X } from "lucide-react";

interface DocumentPreviewModalProps {
  doc: { id: string; name: string } | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  doc,
  onClose,
}) => {
  const [renderedHtml, setRenderedHtml] = useState<string | null>(null);
  const [renderState, setRenderState] = useState<"idle" | "loading" | "error">("idle");

  const docId = doc?.id ?? "";
  const name = doc?.name ?? "";
  const lower = name.toLowerCase();
  const isImage = /\.(png|jpe?g|gif|webp|bmp)$/.test(lower);
  const isPdf = lower.endsWith(".pdf");
  const isRichDoc =
    lower.endsWith(".docx") ||
    lower.endsWith(".txt") ||
    lower.endsWith(".md") ||
    lower.endsWith(".csv");

  useEffect(() => {
    if (!docId || isImage || isPdf) {
      setRenderedHtml(null);
      setRenderState("idle");
      return;
    }
    if (!isRichDoc) {
      setRenderedHtml(null);
      setRenderState("error");
      return;
    }
    let active = true;
    setRenderState("loading");
    setRenderedHtml(null);
    fetch(`/api/documents/preview-html?id=${encodeURIComponent(docId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("no preview");
        const data = (await res.json()) as { html?: string };
        if (!active) return;
        setRenderedHtml(data.html ?? "");
        setRenderState("idle");
      })
      .catch(() => {
        if (active) setRenderState("error");
      });
    return () => {
      active = false;
    };
  }, [docId, isImage, isPdf, isRichDoc]);

  if (!doc) return null;

  // The file endpoints take the document id as a query parameter; the id is the
  // storage path, so it must be encoded rather than placed in the path segment.
  const previewUrl = `/api/documents/preview?id=${encodeURIComponent(doc.id)}`;
  const downloadUrl = `/api/documents/download?id=${encodeURIComponent(doc.id)}`;
  const canPreview = isImage || isPdf || (isRichDoc && Boolean(renderedHtml));

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 no-print">
      <div className="fixed inset-0 bg-[#0D2135]/45" onClick={onClose} />
      <div className="relative z-10 w-full max-w-3xl max-h-[90vh] bg-white rounded-[16px] hairline-border flex flex-col overflow-hidden shadow-[0_24px_80px_rgba(13,33,53,0.28)]">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[rgba(22,50,79,0.08)] shrink-0 bg-white">
          <div className="min-w-0">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
              Document Preview
            </h3>
            <div className="flex items-center gap-2 text-[12px] text-[#4A6580] mt-1 min-w-0">
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{doc.name}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-[10px] border border-[rgba(22,50,79,0.12)] bg-[#F4F2EA] text-[#4A6580] hover:text-[#16324F] hover:bg-[#EAE7DC] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 overflow-y-auto flex-1 min-h-0">
          {isRichDoc ? (
            <div className="bg-[#F4F2EA] rounded-[10px] hairline-border overflow-hidden">
              {renderState === "loading" ? (
                <div className="h-[55vh] min-h-[280px] flex items-center justify-center text-[13px] text-[#7D8EA1]">
                  Loading preview...
                </div>
              ) : renderedHtml ? (
                <div
                  className="h-[55vh] min-h-[280px] overflow-auto bg-white px-6 py-5 text-[13px] leading-relaxed text-[#0D2135] [&_h1]:text-[18px] [&_h1]:font-semibold [&_h2]:text-[16px] [&_h2]:font-semibold [&_h3]:text-[14px] [&_h3]:font-semibold [&_p]:mb-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-[rgba(22,50,79,0.15)] [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-[rgba(22,50,79,0.15)] [&_th]:px-2 [&_th]:py-1 [&_th]:bg-[#FAFAF7] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                  dangerouslySetInnerHTML={{ __html: renderedHtml }}
                />
              ) : (
                <div className="h-[55vh] min-h-[280px] flex flex-col items-center justify-center gap-2 px-6 text-center text-[#7D8EA1]">
                  <p>{renderState === "error" ? "Preview could not be generated for this file." : "Preview not available for this file type."}</p>
                  <p className="text-[12px]">Use Download to open it.</p>
                </div>
              )}
            </div>
          ) : canPreview ? (
            <div className="flex items-center justify-center bg-[#F4F2EA] rounded-[10px] hairline-border overflow-hidden min-h-[280px]">
              {isImage ? (
                <img
                  src={previewUrl}
                  alt={doc.name}
                  className="max-h-[60vh] w-auto max-w-full object-contain"
                />
              ) : (
                <iframe
                  className="w-full h-[60vh] min-h-[320px] bg-white"
                  src={previewUrl}
                  title={doc.name}
                />
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-[#7D8EA1] bg-[#F4F2EA] rounded-[10px] hairline-border">
              <FileText className="w-8 h-8 mb-2 opacity-60" />
              <p className="text-[13px]">Preview not available for this file type.</p>
              <p className="text-[12px] mt-1">Use Download to open it.</p>
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-[rgba(22,50,79,0.08)] flex items-center justify-end gap-2 shrink-0 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[8px] border border-[rgba(22,50,79,0.18)] bg-white text-[#16324F] text-[12px] font-semibold hover:bg-[#F4F2EA] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              const a = document.createElement("a");
              a.href = downloadUrl;
              a.download = doc.name;
              document.body.appendChild(a);
              a.click();
              a.remove();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download
          </button>
        </div>
      </div>
    </div>
  );
};
