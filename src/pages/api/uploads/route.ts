import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";
import {
  MAX_FILE_BYTES,
  UPLOAD_CHUNK_BYTES,
  UUID_RE,
  buildTaskRequirementStoragePath,
  buildTaskAssignmentStoragePath,
  sanitizeFileName,
} from "@/lib/documents";

function fail(reason: string, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}

function okWith(body: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ok: true, ...body }, { status });
}

function readCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

async function handleChunk(req: Request, token: string) {
  const path = req.headers.get("x-smartgov-path");
  const offsetHeader = req.headers.get("x-smartgov-offset");
  const totalHeader = req.headers.get("x-smartgov-total");

  if (!path || offsetHeader === null || !totalHeader) {
    return fail("invalid_request");
  }

  const offset = readCount(offsetHeader);
  const total = readCount(totalHeader);

  if (offset === null || total === null) return fail("invalid_request");
  if (total < 1 || total > MAX_FILE_BYTES) return fail("file_too_large");

  const bytes = Buffer.from(await req.arrayBuffer());

  if (bytes.length === 0) return fail("invalid_request");
  if (offset + bytes.length > total) return fail("invalid_request");
  if (bytes.length > UPLOAD_CHUNK_BYTES) return fail("file_too_large");

  const result = await callRpc<RpcResult & { writtenBytes?: number; complete?: boolean }>(
    "write_document_chunk",
    {
      p_session_token: token,
      p_storage_path: path,
      p_offset: offset,
      p_chunk: "\\x" + bytes.toString("hex"),
      p_total_bytes: total,
    },
  );

  if (!result.ok) return fail(result.reason ?? "retry");

  return okWith({ writtenBytes: result.writtenBytes, complete: result.complete === true });
}

async function resolveUnitId(token: string): Promise<string> {
  try {
    const res = await callRpc<RpcResult & { unitId?: string; unit?: { id?: string }; id?: string }>(
      "my_unit",
      { p_session_token: token },
    );
    if (typeof res.unitId === "string" && res.unitId) return res.unitId;
    if (typeof res.unit?.id === "string" && res.unit.id) return res.unit.id;
    if (typeof res.id === "string" && res.id) return res.id;
  } catch {
    return "";
  }
  return "";
}

async function handleJson(req: Request, token: string) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail("invalid_request");
  }

  const action = body.action;
  const storagePath = typeof body.storagePath === "string" ? body.storagePath : null;

  if (action === "abort") {
    if (!storagePath) return fail("invalid_request");
    const result = await callRpc<RpcResult>("discard_document_upload", {
      p_session_token: token,
      p_storage_path: storagePath,
    });
    return okWith({ aborted: result.ok === true });
  }

  if (action === "claim") {
    const fileName = typeof body.fileName === "string" ? sanitizeFileName(body.fileName) : "";
    const sizeBytes = readCount(body.sizeBytes);
    const taskId = typeof body.taskId === "string" ? body.taskId : "";
    const requirementId = typeof body.requirementId === "string" ? body.requirementId : "";
    const version = readCount(body.version);
    const target = body.target === "task_assignment"
      ? "task_assignment"
      : body.target === "task_requirement"
        ? "task_requirement"
        : null;

    if (!target || !fileName || sizeBytes === null) return fail("invalid_request");
    if (sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) return fail(sizeBytes < 1 ? "invalid_request" : "file_too_large");
    if (version === null || version < 1 || version > 50) return fail("invalid_request");
    if (!UUID_RE.test(taskId)) return fail("invalid_request");

    const account = await currentAccount();
    if (!account?.organizationId) return fail("no_organization", 403);

    if (target === "task_requirement") {
      if (!UUID_RE.test(requirementId)) return fail("invalid_request");

      const path = buildTaskRequirementStoragePath({
        organizationId: account.organizationId,
        taskId,
        requirementId,
        version,
        fileName,
      });

      const result = await callRpc<RpcResult & { storagePath?: string; writtenBytes?: number }>(
        "claim_task_requirement_upload",
        {
          p_session_token: token,
          p_storage_path: path,
          p_original_name: fileName,
          p_mime_type: typeof body.mimeType === "string" ? body.mimeType : "",
          p_size_bytes: sizeBytes,
        },
      );

      if (!result.ok) return fail(result.reason ?? "retry");
      return okWith({ storagePath: result.storagePath ?? path, writtenBytes: result.writtenBytes ?? 0 });
    }

    let unitId = typeof body.unitId === "string" ? body.unitId : "";
    if (!UUID_RE.test(unitId)) {
      unitId = await resolveUnitId(token);
    }
    if (!UUID_RE.test(unitId)) return fail("invalid_request");

    const path = buildTaskAssignmentStoragePath({
      organizationId: account.organizationId,
      taskId,
      unitId,
      version,
      fileName,
    });

    const result = await callRpc<RpcResult & { storagePath?: string; writtenBytes?: number }>(
      "claim_task_assignment_upload",
      {
        p_session_token: token,
        p_storage_path: path,
        p_original_name: fileName,
        p_mime_type: typeof body.mimeType === "string" ? body.mimeType : "",
        p_size_bytes: sizeBytes,
      },
    );

    if (!result.ok) return fail(result.reason ?? "retry");
    return okWith({ storagePath: result.storagePath ?? path, writtenBytes: result.writtenBytes ?? 0 });
  }

  if (action === "commit") {
    const actualBytes = readCount(body.actualBytes);
    if (!storagePath || actualBytes === null) return fail("invalid_request");

    const result = await callRpc<RpcResult>("confirm_document_upload", {
      p_session_token: token,
      p_storage_path: storagePath,
      p_actual_bytes: actualBytes,
    });

    if (!result.ok) return fail(result.reason ?? "retry");
    return okWith({ storagePath, actualBytes });
  }

  return fail("invalid_request");
}

export async function POST(req: Request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  try {
    return req.headers.get("x-smartgov-offset") !== null
      ? await handleChunk(req, token)
      : await handleJson(req, token);
  } catch (error) {
    console.error("document upload failed", error);
    return fail("retry", 503);
  }
}
