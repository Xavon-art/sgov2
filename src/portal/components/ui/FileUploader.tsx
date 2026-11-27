import React, { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  UploadCloud,
  X,
} from "lucide-react";

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED_EXTS = ["pdf", "docx", "xlsx", "jpg", "jpeg", "png"];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface FileUploaderProps {
  submissionId: string;
  slotKey: string;
  acceptExts?: string[];
  hint?: string;
  documents: Array<{ id: string; name: string; slotKey?: string }>;
  onUploaded: (doc: {
    id: string;
    name: string;
    slotKey?: string;
    size: number;
    mime: string;
    uploadedByName: string;
    uploadedAt: string;
  }) => void;
  onPreview: (doc: { id: string; name: string }) => void;
}

export const FileUploader: React.FC<FileUploaderProps> = ({
  submissionId,
  slotKey,
  acceptExts,
  hint,
  documents,
  onUploaded,
  onPreview,
}) => {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ext || (acceptExts && !acceptExts.includes(ext))) {
      alert("This file type is not supported.");
      return;
    }
    if (file.size > MAX_BYTES) {
      alert("File exceeds 25 MB limit.");
      return;
    }

    setUploading(true);
    setProgress(0);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("submissionId", submissionId);
      formData.append("slotKey", slotKey);

      const res = await fetch("/api/documents/upload", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Upload failed.");
      const data = await res.json();
      const doc = data.document as {
        id: string;
        name: string;
        slotKey?: string;
        size: number;
        mime: string;
        uploadedByName: string;
        uploadedAt: string;
      };
      onUploaded(doc);
      fileInput.current!.value = "";
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  const handleDownload = (doc: { id: string; name: string }) => {
    const a = document.createElement("a");
    a.href = `/api/documents/${encodeURIComponent(doc.id)}/download`;
    a.download = doc.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const slotDocs = documents.filter((d) => d.slotKey === slotKey);

  return (
    <div className="space-y-2">
      {slotDocs.length > 0 ? (
        <div className="space-y-2">
          {slotDocs.map((doc) => (
            <div
              key={doc.id}
              className="flex items-center justify-between gap-3 px-3 py-2 rounded-[8px] bg-[#F4F2EA] hairline-border"
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#7D8EA1]" />
                <span className="text-[12px] font-medium text-[#0D2135] truncate">
                  {doc.name}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(doc)}
                  className="text-[11px] font-semibold text-[#A8822F] hover:underline cursor-pointer"
                >
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => onPreview(doc)}
                  className="text-[11px] font-semibold text-[#4A6580] hover:underline cursor-pointer"
                >
                  Preview
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        disabled={uploading}
        className="w-full py-2.5 rounded-[8px] border border-[rgba(22,50,79,0.25)] text-[12px] text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer disabled:opacity-60"
      >
        {uploading ? (
          <>
            <UploadCloud className="w-4 h-4 mr-2" />
            Uploading… {progress}%
          </>
        ) : (
          <>
            <UploadCloud className="w-4 h-4 mr-2" />
            Attach file
          </>
        )}
      </button>
      <input
        ref={fileInput}
        type="file"
        accept={acceptExts ? acceptExts.map((e) => `.${e}`).join(",") : undefined}
        onChange={handleFileSelect}
        className="hidden"
      />
      {hint && <p className="text-[11px] text-[#7D8EA1]">{hint}</p>}
    </div>
  );
};