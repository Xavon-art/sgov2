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

/**
 * The API accepts one request up to 25 MB, so there is no chunked path. The old
 * 3 MB threshold sent every larger file to `/api/documents/upload-chunk`, which
 * is a stub that always throws, so those files could never upload.
 */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

async function readPayload(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text().catch(() => "");
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    // A 413/502 from the edge can be plain text or HTML; never let a JSON parse
    // error hide the real status from the person uploading.
    return { message: text.slice(0, 200) };
  }
}

export async function uploadDocument(
  file: File,
  submissionId: string,
  slotKey: string,
  onProgress?: (percent: number) => void,
): Promise<UploadedDoc> {
  if (file.size < 1) throw new Error("That file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${file.name} exceeds the 25 MB limit.`);
  }

  const fd = new FormData();
  fd.append("file", file);
  fd.append("submissionId", submissionId);
  fd.append("slotKey", slotKey);

  const res = await fetch("/api/documents/upload", { method: "POST", body: fd });
  const data = await readPayload(res);
  if (!res.ok || !data.document) {
    const message =
      typeof data.message === "string" && data.message
        ? data.message
        : res.status === 413
          ? "That file is too large for the server."
          : `Upload failed (${res.status}).`;
    throw new Error(message);
  }

  onProgress?.(100);
  return data.document as UploadedDoc;
}
