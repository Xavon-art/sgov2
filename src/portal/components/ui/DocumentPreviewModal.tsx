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
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) {
      setUrl(null);
      return;
    }
    const downloadUrl = `/api/documents/${encodeURIComponent(doc.id)}/preview`;
    const isPdfOrImg =
      doc.name.toLowerCase().endsWith(".pdf") ||
      doc.name.toLowerCase().endsWith(".png") ||
      doc.name.toLowerCase().endsWith(".jpg") ||
      doc.name.toLowerCase().endsWith(".jpeg");
    if (!isPdfOrImg) {
      setUrl(null);
      return;
    }
    setUrl(downloadUrl);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc, url]);

  if (!doc) return null;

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
        {url ? (
          <div className="flex-1 flex items-center justify-center bg-[#F4F2EA] rounded-[10px] hairline-border">
            <iframe
              className="w-full h-[500px]"
              src={url}
              title={doc.name}
            />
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
              a.href = `/api/documents/${encodeURIComponent(doc.id)}/download`;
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