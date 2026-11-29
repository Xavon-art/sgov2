export type UploadedDoc = {
  id: string;
  storagePath: string;
  name: string;
  slotKey?: string;
  size: number;
  mime: string;
  uploadedByName: string;
  uploadedAt: string;
};

export const UPLOAD_CHUNK = 3 * 1024 * 1024;

export async function uploadDocument(
  file: File,
  submissionId: string,
  slotKey: string,
  onProgress?: (percent: number) => void,
): Promise<UploadedDoc> {
  if (file.size <= UPLOAD_CHUNK) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("submissionId", submissionId);
    fd.append("slotKey", slotKey);
    const res = await fetch("/api/documents/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok || !data.document) throw new Error(data.message || "Upload failed.");
    onProgress?.(100);
    return data.document as UploadedDoc;
  }
  let offset = 0;
  let doc: UploadedDoc | null = null;
  while (offset < file.size) {
    const slice = file.slice(offset, Math.min(offset + UPLOAD_CHUNK, file.size));
    const fd = new FormData();
    fd.append("file", slice, file.name);
    fd.append("submissionId", submissionId);
    fd.append("slotKey", slotKey);
    fd.append("fileName", file.name);
    fd.append("mimeType", file.type || "application/octet-stream");
    fd.append("fileSize", String(file.size));
    fd.append("offset", String(offset));
    const res = await fetch("/api/documents/upload-chunk", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.message || "Upload failed.");
    offset = Number(data.offset ?? offset + slice.size);
    if (data.document) doc = data.document as UploadedDoc;
    onProgress?.(Math.min(99, Math.round((offset / file.size) * 100)));
  }
  if (!doc) throw new Error("Upload did not finish.");
  onProgress?.(100);
  return doc;
}
