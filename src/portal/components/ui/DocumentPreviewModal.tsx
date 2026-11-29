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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print">
      <div
        className="fixed inset-0 bg-[#0D2135]/40"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-2xl bg-white rounded-[16px] hairline-border p-6 flex flex-col">
        <div className="flex items-start justify-between gap-3 mb-4">
          <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
            Document Preview
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[#7D8EA1] hover:text-[#16324F] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-3 text-[13px] text-[#4A6580] mb-4">
          <FileText className="w-4 h-4" />
          <span className="font-medium text-[#0D2135]">{doc.name}</span>
        </div>
        {isRichDoc ? (
          <div className="flex-1 bg-[#F4F2EA] rounded-[10px] hairline-border overflow-hidden">
            {renderState === "loading" ? (
              <div className="h-[500px] flex items-center justify-center text-[13px] text-[#7D8EA1]">
                Loading preview…
              </div>
            ) : renderedHtml ? (
              <div
                className="h-[500px] overflow-auto bg-white px-6 py-5 text-[13px] leading-relaxed text-[#0D2135] [&_h1]:text-[18px] [&_h1]:font-semibold [&_h2]:text-[16px] [&_h2]:font-semibold [&_h3]:text-[14px] [&_h3]:font-semibold [&_p]:mb-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-[rgba(22,50,79,0.15)] [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-[rgba(22,50,79,0.15)] [&_th]:px-2 [&_th]:py-1 [&_th]:bg-[#FAFAF7] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            ) : (
              <div className="h-[500px] flex flex-col items-center justify-center gap-2 px-6 text-center text-[#7D8EA1]">
                <p>
                  {renderState === "error"
                    ? "Preview could not be generated for this file."
                    : "Preview not available for this file type."}
                </p>
                <p className="text-[12px]">Use Download to open it.</p>
              </div>
            )}
          </div>
        ) : canPreview ? (
          <div className="flex-1 flex items-center justify-center bg-[#F4F2EA] rounded-[10px] hairline-border overflow-hidden">
            {isImage ? (
              <img
                src={previewUrl}
                alt={doc.name}
                className="max-h-[500px] w-auto max-w-full object-contain"
              />
            ) : (
              <iframe
                className="w-full h-[500px]"
                src={previewUrl}
                title={doc.name}
              />
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center py-10 text-[#7D8EA1]">
            <p>Preview not available for this file type.</p>
          </div>
        )}
        <div className="mt-4 flex justify-end">
          <button
            onClick={() => {
              const a = document.createElement("a");
              a.href = downloadUrl;
              a.download = doc.name;
              document.body.appendChild(a);
              a.click();
              a.remove();
            }}
            className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer"
          >
            <Download className="w-4 h-4 mr-2" />
            Download
          </button>
        </div>
      </div>
    </div>
  );
};
