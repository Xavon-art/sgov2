import type { DocumentRecord, GovernmentStructure } from "./sourceDomain";
import { uploadDocument } from "./upload";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    throw new ApiError(
      typeof data.message === "string" ? data.message : `Request failed with status ${res.status}`,
      res.status,
    );
  }
  return data as T;
}

export const api = {
  invites: {
    list: () =>
      request<{ ok: boolean; invites?: Array<{
        id: string;
        email: string;
        campusName: string;
        unitType: string;
        unitId?: string | null;
        status: string;
        invitedBy: string;
        createdAt: string;
        activatedAt: string | null;
        expiresAt: string;
        positionTitle?: string;
        permissions?: string[];
      }> }>("/api/invites"),
    create: (payload: {
      email: string;
      campusName: string;
      unitType?: string;
      unitId?: string;
      positionTitle?: string;
      permissions?: string[];
    }) =>
      request<{ ok: boolean; delivered: boolean; email: string; message?: string }>(
        "/api/invites",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: payload.email,
            campusName: payload.campusName,
            unitType: payload.unitType ?? "lsg",
            unitId: payload.unitId ?? undefined,
            positionTitle: payload.positionTitle,
            permissions: payload.permissions,
          }),
        },
      ),
  },
  structures: {
    list: (councilId?: string) => {
      const qs = councilId ? `?councilId=${encodeURIComponent(councilId)}` : "";
      return request<{ structures: GovernmentStructure[] }>(`/api/structures${qs}`);
    },
    get: (id: string) =>
      request<{ structure: GovernmentStructure; documents: DocumentRecord[] }>(
        `/api/structures/${encodeURIComponent(id)}`,
      ),
    create: (payload: {
      id?: string;
      title: string;
      academicYear: string;
      summary: string;
      rootNode: unknown;
      supportingDocIds: string[];
      submitNow: boolean;
    }) =>
      request<{ structure: GovernmentStructure }>("/api/structures", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          title: payload.title,
          academicYear: payload.academicYear,
          summary: payload.summary,
          rootNode: JSON.stringify(payload.rootNode),
          supportingDocIds: JSON.stringify(payload.supportingDocIds),
          submitNow: String(!!payload.submitNow),
        }).toString(),
      }),
    update: (
      id: string,
      payload: Partial<{
        title: string;
        academicYear: string;
        summary: string;
        rootNode: unknown;
        supportingDocIds: string[];
        updateNote: string;
        submitUpdate: boolean;
      }>,
    ) => {
      const params = new URLSearchParams();
      if (payload.title !== undefined) params.set("title", payload.title);
      if (payload.academicYear !== undefined) params.set("academicYear", payload.academicYear);
      if (payload.summary !== undefined) params.set("summary", payload.summary);
      if (payload.rootNode !== undefined) params.set("rootNode", JSON.stringify(payload.rootNode));
      if (payload.supportingDocIds !== undefined)
        params.set("supportingDocIds", JSON.stringify(payload.supportingDocIds));
      if (payload.updateNote !== undefined) params.set("updateNote", payload.updateNote);
      if (payload.submitUpdate !== undefined) params.set("submitUpdate", String(!!payload.submitUpdate));
      return request<{ structure: GovernmentStructure }>(`/api/structures/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      });
    },
    deleteDraft: (id: string) =>
      request<{ ok: boolean }>(`/api/structures/${encodeURIComponent(id)}/remove`, {
        method: "DELETE",
      }),
    submit: (id: string) =>
      request<{ structure: GovernmentStructure }>(`/api/structures/${encodeURIComponent(id)}/submit`, {
        method: "POST",
      }),
    resubmit: (id: string, note?: string) =>
      request<{ structure: GovernmentStructure }>(`/api/structures/${encodeURIComponent(id)}/resubmit`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ note: note || "" }).toString(),
      }),
    startReview: (id: string) =>
      request<{ structure: GovernmentStructure }>(`/api/structures/${encodeURIComponent(id)}/start-review`, {
        method: "POST",
      }),
    advanceStep: (
      id: string,
      payload: { step: 1 | 2 | 3 | 4; checklist?: unknown; comment?: string },
    ) =>
      request<{ structure: GovernmentStructure }>(`/api/structures/${encodeURIComponent(id)}/step`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          step: String(payload.step),
          checklist: payload.checklist ? JSON.stringify(payload.checklist) : "",
          comment: payload.comment || "",
        }).toString(),
      }),
    review: (
      id: string,
      payload: { decision: "Approved" | "Revision Requested" | "Rejected"; comment: string; checklist?: unknown },
    ) =>
      request<{ structure: GovernmentStructure }>(`/api/structures/${encodeURIComponent(id)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          decision: payload.decision,
          comment: payload.comment,
          checklist: payload.checklist ? JSON.stringify(payload.checklist) : "",
        }).toString(),
      }),
    requestUpdate: (id: string, reason: string) =>
      request<{ structure: GovernmentStructure }>(
        `/api/structures/${encodeURIComponent(id)}/request-update`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ reason }).toString(),
        },
      ),
    undoDecision: (id: string, reason: string) =>
      request<{ structure: GovernmentStructure }>(`/api/structures/${encodeURIComponent(id)}/undo`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ reason }).toString(),
      }),
  },
  documents: {
    upload: async (
      file: File,
      options: { submissionId: string; slotKey?: string; parentDocumentId?: string },
      onProgress?: (pct: number) => void,
    ): Promise<DocumentRecord> => {
      const doc = await uploadDocument(file, options.submissionId, options.slotKey || "default", onProgress);
      return {
        id: doc.id,
        submissionId: options.submissionId,
        slotKey: doc.slotKey || options.slotKey,
        name: doc.name,
        size: doc.size,
        mime: doc.mime,
        uploadedBy: "",
        uploadedByName: doc.uploadedByName,
        uploadedAt: doc.uploadedAt,
        currentVersion: 1,
        versions: [],
      } as unknown as DocumentRecord;
    },
    fetchBlobUrl: async (docId: string, mode: "preview" | "download", version?: number): Promise<string> => {
      const qs = version ? `&version=${version}` : "";
      const res = await fetch(`/api/documents/${mode}?id=${encodeURIComponent(docId)}${qs}`);
      if (!res.ok) throw new ApiError("Unable to load document file.", res.status);
      const blob = await res.blob();
      return URL.createObjectURL(blob);
    },
  },
};
