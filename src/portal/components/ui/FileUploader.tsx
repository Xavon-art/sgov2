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
import { uploadDocument } from "../../upload";

const MAX_BYTES = 25 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const isImageName = (name: string) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(name);

interface FileUploaderProps {
  submissionId: string;
  slotKey: string;
  acceptExts?: string[];
  hint?: string;
  documents: Array<{ id: string; name: string; slotKey?: string }>;
  multiple?: boolean;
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
  multiple = false,
  onUploaded,
  onPreview,
}) => {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  // Slot definitions use display casing ("PDF", "XLSX"); compare lowercase.
  // An empty list means any file type is accepted — only the 25 MB cap applies.
  const acceptList = (acceptExts ?? []).map((e) => e.replace(/^\./, "").toLowerCase());

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) return;

    const files = picked.filter((file) => {
      if (acceptList.length > 0) {
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        if (!acceptList.includes(ext)) {
          alert(`${file.name}: this file type is not supported.`);
          return false;
        }
      }
      if (file.size > MAX_BYTES) {
        alert(`${file.name}: exceeds the 25 MB limit.`);
        return false;
      }
      return true;
    });

    if (files.length === 0) {
      if (fileInput.current) fileInput.current.value = "";
      return;
    }

    setUploading(true);
    setProgress(0);
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const doc = await uploadDocument(file, submissionId, slotKey, (pct) => {
          setProgress(Math.round(((index + pct / 100) / files.length) * 100));
        });
        onUploaded(doc);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      if (fileInput.current) fileInput.current.value = "";
      setUploading(false);
      setProgress(0);
    }
  };

  const handleDownload = (doc: { id: string; name: string }) => {
    const a = document.createElement("a");
    a.href = `/api/documents/download?id=${encodeURIComponent(doc.id)}`;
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
              <div className="flex items-center gap-2 min-w-0">
                {isImageName(doc.name) ? (
                  <button
                    type="button"
                    onClick={() => onPreview(doc)}
                    className="shrink-0 rounded-[6px] overflow-hidden hairline-border cursor-pointer"
                    title="Preview image"
                  >
                    <img
                      src={`/api/documents/preview?id=${encodeURIComponent(doc.id)}`}
                      alt={doc.name}
                      className="w-12 h-12 object-cover"
                    />
                  </button>
                ) : (
                  <FileText className="w-4 h-4 text-[#7D8EA1] shrink-0" />
                )}
                <span className="text-[12px] font-medium text-[#0D2135] truncate">
                  {doc.name}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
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
            {multiple ? "Attach files" : "Attach file"}
          </>
        )}
      </button>
      <input
        ref={fileInput}
        type="file"
        accept={acceptList.length > 0 ? acceptList.map((e) => `.${e}`).join(",") : undefined}
        multiple={multiple}
        onChange={handleFileSelect}
        className="hidden"
      />
      {hint && <p className="text-[11px] text-[#7D8EA1]">{hint}</p>}
    </div>
  );
};