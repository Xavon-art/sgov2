import express, { type Express } from "express";
import mammoth from "mammoth";
import { callRpc, query, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import multer from "multer";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";

const SESSION_COOKIE = "sgov_session";

// `mammoth` ships no type declarations; `server/types/mammoth.d.ts` supplies them.

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Mammoth emits clean semantic HTML, but a document is still untrusted input.
function sanitizePreviewHtml(value: string): string {
  return value
    .replace(/<\s*(script|style|iframe|object|embed)[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, "")
    .replace(/(href|src)\s*=\s*"(\s*javascript:[^"]*)"/gi, '$1="#"')
    .replace(/(href|src)\s*=\s*'(\s*javascript:[^']*)'/gi, "$1='#'");
}

// Multer: hold uploaded file in memory (max 10 MB) so we can stream it to
// PostgreSQL large objects via the existing claim/write/confirm RPC chain.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Read body and parse JSON. express.urlencoded() populates req.body for
// form-encoded data. Frontend sends JSON as a "payload" string field.
export async function readBody(req: ExpressRequest): Promise<Record<string, unknown>> {
  const body = (req as any).body;
  if (Buffer.isBuffer(body)) {
    try {
      return JSON.parse(body.toString("utf8")) || {};
    } catch {
      return {};
    }
  }
  if (typeof body === "string") {
    try {
      return JSON.parse(body) || {};
    } catch {
      return {};
    }
  }
  if (body && typeof body === "object" && Object.keys(body).length > 0) {
    // Frontend may send JSON as a "payload" string field (url-encoded)
    if (typeof body.payload === "string") {
      try {
        const parsed = JSON.parse(body.payload);
        return { ...parsed, ...body };
      } catch {
        return body;
      }
    }
    return body as Record<string, unknown>;
  }

  const rawBody = (req as any).rawBody;
  if (rawBody) {
    try {
      const str = typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8");
      return str ? JSON.parse(str) : {};
    } catch {
      return {};
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    });
    req.on("end", () => {
      try {
        const data = Buffer.concat(chunks).toString("utf8");
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", reject);
  });
}

function getTokenFromReq(req: ExpressRequest): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const match = cookieHeader.match(
    new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`),
  );
  return match ? match[1] : null;
}

export async function authedHandler(
  req: ExpressRequest,
  res: ExpressResponse,
  handler: (token: string, account: any, role: any) => Promise<{ ok: boolean; data?: any; message?: string; status?: number } | null>,
) {
  try {
    const token = getTokenFromReq(req);
    if (!token) {
      res.status(401).json({ ok: false, message: "Sign in to continue." });
      return;
    }

    // Resolve account directly via RPC (bypasses Next.js cookies())
    const rows = await callRpc<any[] | null>("resolve_account", {
      p_token: token,
    });
    if (!rows) {
      res.status(401).json({ ok: false, message: "Sign in to continue." });
      return;
    }
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row) {
      res.status(401).json({ ok: false, message: "Sign in to continue." });
      return;
    }

    const account = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      accountKind: row.account_kind,
      accountScope: row.account_scope,
      organizationId: row.organization_id,
      universityName: row.university_name,
      campusName: row.campus_name,
      unitId: row.unit_id,
      governanceModel: row.governance_model,
      isUnitAccount: row.is_unit_account,
    };

    const role = await resolveWorkspaceRole(token);
    if (!role) {
      res.status(403).json({ ok: false, message: "Your workspace could not be resolved." });
      return;
    }

    const result = await handler(token, account, role);
    if (result === null) return; // handler already sent the response (preview/download)
    const status = result.status ?? (result.ok ? 200 : 400);
    res.status(status).json(result.ok ? { ok: true, ...result.data } : { ok: false, message: result.message });
  } catch (error) {
    console.error("[compat api] error:", error);
    res.status(500).json({ ok: false, message: "Something went wrong. Please try again." });
  }
}

import { resolveWorkspaceRole } from "@/lib/auth/workspace";

// ==================== HEALTH ====================
export function registerHealthRoute(app: Express): void {
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
}

// ==================== SUBMISSIONS (map to /api/tasks) ====================
export function registerSubmissionsRoute(app: Express): void {
  app.get("/api/submissions", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const isUsg = account.accountKind !== "lsg";
      const url = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url.searchParams.get("councilId") || undefined;
      const status = url.searchParams.get("status") || undefined;
      const q = url.searchParams.get("q") || undefined;

      if (isUsg) {
        const res2 = await callRpc<RpcResult & { tasks?: unknown; scope?: string }>("list_tasks", {
          p_session_token: token,
        });
        if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 400 };
        let tasks = Array.isArray(res2.tasks) ? res2.tasks : [];
        if (councilId && councilId !== "all") {
          tasks = tasks.filter((t: any) => t.unitId === councilId || t.councilId === councilId);
        }
        if (status && status !== "All") {
          tasks = tasks.filter((t: any) => t.status === status);
        }
        if (q) {
          const ql = q.toLowerCase();
          tasks = tasks.filter(
            (t: any) =>
              (t.title || "").toLowerCase().includes(ql) ||
              (t.refCode || "").toLowerCase().includes(ql),
          );
        }
        return {
          ok: true,
          data: { submissions: tasks.map((t: any) => normalizeSubmission(t, account)) },
        };
      }

      const res3 = await callRpc<unknown>("list_unit_tasks", {
        p_session_token: token,
        p_status: status || null,
        p_due_from: null,
        p_due_to: null,
        p_overdue: false,
        p_search: q || null,
      });
      if (Array.isArray(res3)) {
        let tasks = res3 as any[];
        if (councilId && councilId !== "all") {
          tasks = tasks.filter((t: any) => t.unitId === councilId || t.councilId === councilId);
        }
        return { ok: true, data: { submissions: tasks.map((t: any) => normalizeSubmission(t, account)) } };
      }
      if (res3 && typeof res3 === "object" && "ok" in res3 && !(res3 as { ok: boolean }).ok) {
        return { ok: false, message: messageFor((res3 as { reason?: string }).reason), status: 400 };
      }
      return { ok: true, data: { submissions: [] } };
    });
  });

  app.get("/api/submissions/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const res2 = await callRpc<RpcResult & Record<string, unknown>>("task_detail", {
        p_session_token: token,
        p_task_id: req.params.id,
      });
      if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 404 };
      return { ok: true, data: { submission: normalizeSubmission(res2.task || res2, account), documents: [] } };
    });
  });

  app.delete("/api/submissions/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const res2 = await callRpc<RpcResult>("withdraw_submission", {
        p_session_token: token,
        p_task_id: req.params.id,
        p_unit_id: account.unitId,
        p_reason: "Withdrawn via dashboard",
      });
      if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 400 };
      return { ok: true, data: { ok: true } };
    });
  });
}

// ==================== BUDGET / EVENTS ====================
// The shadow compat handlers for /api/budget, /api/budget/requests*,
// /api/budget/liquidations and /api/events were synthesized stubs that
// overrode the real Next.js API routes. Those routes own these paths now.

// ==================== ALERTS ====================
export function registerAlertsRoute(app: Express): void {
  app.get("/api/alerts", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const alerts: any[] = [];
      const isUsg = account.accountKind !== "lsg";

      // Check for overdue liquidations and stuck verifications from tasks
      try {
        const res2 = await callRpc<RpcResult & { tasks?: unknown }>("list_tasks", {
          p_session_token: token,
        });
        if (res2.ok && Array.isArray(res2.tasks)) {
          res2.tasks.forEach((t: any) => {
            if (t.status === "In Verification") {
              alerts.push({
                id: `alert-verif-${t.id}`,
                category: "verification_stuck",
                severity: "medium",
                councilId: t.unitId || account.unitId || "",
                councilName: t.unitName || "Unknown Council",
                title: "Verification stuck",
                detail: `"${t.title}" has been in verification for several days`,
                linkPath: `/app/verification/${t.id}`,
              });
            }
          });
        }
      } catch {
        // Ignore malformed alert rows; the endpoint still returns defaults.
      }

      const settings: any = {
        verificationStuckDays: 5,
        liquidationOverdueDays: 7,
        upcomingDeadlineDays: 3,
      };

      return { ok: true, data: { alerts, settings } };
    });
  });

  app.patch("/api/alerts/settings", async (req, res) => {
    await authedHandler(req, res, async (_token, _account, _role) => {
      const { verificationStuckDays, liquidationOverdueDays, upcomingDeadlineDays } = req.body || {};
      return {
        ok: true,
        data: {
          settings: {
            verificationStuckDays: verificationStuckDays ?? 5,
            liquidationOverdueDays: liquidationOverdueDays ?? 7,
            upcomingDeadlineDays: upcomingDeadlineDays ?? 3,
          },
        },
      };
    });
  });
}

// ==================== COMPLIANCE ====================
export function registerComplianceRoute(app: Express): void {
  app.get("/api/compliance", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const isUsg = account.accountKind !== "lsg";
      const url = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url.searchParams.get("councilId") || undefined;

      // Get units/councils
      const unitsResult = await callRpc<RpcResult & { units?: any[] }>("unit_chart", {
        p_session_token: token,
      });
      const units = Array.isArray(unitsResult.units) ? unitsResult.units : [];

      // Get tasks for compliance data
      const tasksResult = await callRpc<RpcResult & { tasks?: unknown }>("list_tasks", {
        p_session_token: token,
      });
      const tasks = Array.isArray(tasksResult.tasks) ? tasksResult.tasks : [];

      const rows: any[] = units
        .filter((u: any) => !councilId || u.id === councilId)
        .map((u: any) => {
          const uTasks = tasks.filter(
            (t: any) => t.unitId === u.id || t.councilId === u.id,
          );
          const assigned = uTasks.length;
          const approved = uTasks.filter((t: any) => t.status === "Approved").length;
          const inProgress = uTasks.filter(
            (t: any) => t.status === "Received" || t.status === "In Verification",
          ).length;
          const pendingOrOverdue = uTasks.filter(
            (t: any) => t.status === "Draft" || t.status === "Revision Requested",
          ).length;

          return {
            councilId: u.id,
            councilName: u.name || "Unknown Council",
            shortName: u.shortName || u.name || "Unknown",
            campus: u.campus || "",
            reqAssigned: assigned,
            reqApproved: approved,
            reqInProgress: inProgress,
            reqPendingOrOverdue: pendingOrOverdue,
            subTotal: uTasks.length,
            subApproved: approved,
            subRevisions: uTasks.filter((t: any) => t.status === "Revision Requested").length,
            structureId: undefined,
            structureTitle: undefined,
            structureStatus: "Not Filed",
            budgetAllocated: 0,
            budgetReleased: 0,
            budgetSpent: 0,
            overdueDays: 0,
            score: assigned > 0 ? Math.round((approved / assigned) * 100) : 100,
            standing:
              pendingOrOverdue > 0
                ? "At risk"
                : inProgress > 0
                ? "Needs follow-up"
                : "On track",
          };
        });

      return { ok: true, data: { compliance: rows } };
    });
  });

  app.post("/api/compliance/:councilId/remind", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      return {
        ok: true,
        data: { ok: true, message: "Reminder sent." },
      };
    });
  });
}

// ==================== AUDIT ====================
export function registerAuditRoute(app: Express): void {
  app.get("/api/audit", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const res2 = await callRpc<RpcResult & { logs?: any[] }>("list_audit_log", {
          p_session_token: token,
        });
        const logs = Array.isArray(res2.logs) ? res2.logs : [];
        return {
          ok: true,
          data: {
            auditLog: logs.map((l: any) => ({
              id: l.id,
              councilId: l.organization_id || account.unitId || "",
              action: l.action || "unknown",
              actorId: l.actor_id || account.id || "",
              actorName: l.actor_name || account.displayName || "Unknown",
              actorRole: account.accountKind || "lsg_president",
              entityType: l.target_type || "unknown",
              entityId: l.target_id || "",
              summary: l.detail || "",
              createdBy: l.actor_id || account.id || "",
              createdAt: l.created_at || new Date().toISOString(),
              updatedAt: l.updated_at || new Date().toISOString(),
            })),
          },
        };
      } catch {
        return { ok: true, data: { auditLog: [] } };
      }
    });
  });
}

// ==================== DOCUMENTS ====================
export function registerDocumentsRoute(app: Express): void {
  app.get("/api/documents", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const url = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url.searchParams.get("councilId") || undefined;
      const submissionId = url.searchParams.get("submissionId") || undefined;

      // Query document_uploads joined with item_submissions and accounts for real document data.
      let sql = `
        SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
               du.created_at, du.uploaded_by, du.requirement_item,
               isub.id as submission_id, isub.submitted_at,
               a.display_name as uploaded_by_name
        FROM smartgov.document_uploads du
        LEFT JOIN smartgov.item_submissions isub
          ON isub.storage_path = du.storage_path
        LEFT JOIN smartgov.accounts a
          ON a.id = du.uploaded_by
        WHERE du.organization_id = $1
          AND du.confirmed_at IS NOT NULL
      `;
      const params: unknown[] = [account.organizationId];

      if (submissionId) {
        sql += ` AND du.storage_path LIKE $${params.length + 1}`;
        params.push(`%/${submissionId}/%`);
      }
      if (councilId && councilId !== "all") {
        sql += ` AND du.requirement_item = $${params.length + 1}`;
        params.push(councilId);
      }

      sql += ` ORDER BY du.created_at DESC LIMIT 100`;

      try {
        const rows = await query(sql, params);
        return {
          ok: true,
          data: {
            documents: rows.map((d: any) => ({
              id: d.submission_id || d.storage_path,
              councilId: d.requirement_item || account.unitId || "",
              submissionId: d.submission_id || "",
              name: d.original_name || "Untitled Document",
              size: d.size_bytes || 0,
              mime: d.mime_type || "application/octet-stream",
              uploadedBy: d.uploaded_by || account.id || "",
              uploadedByName: d.uploaded_by_name || account.displayName || "Unknown",
              uploadedAt: d.created_at || new Date().toISOString(),
              currentVersion: 1,
              tags: [],
              classificationLabel: "General",
              versions: [
                {
                  version: 1,
                  fileName: d.original_name || "Untitled Document",
                  storedPath: d.storage_path || "",
                  size: d.size_bytes || 0,
                  mime: d.mime_type || "application/octet-stream",
                  uploadedBy: d.uploaded_by || account.id || "",
                  uploadedByName: d.uploaded_by_name || account.displayName || "Unknown",
                  uploadedAt: d.created_at || new Date().toISOString(),
                },
              ],
            })),
          },
        };
      } catch {
        return { ok: true, data: { documents: [] } };
      }
    });
  });

  app.post(
    "/api/documents/upload",
    upload.single("file"),
    async (req, res) => {
      await authedHandler(req, res, async (token, account, role) => {
        const file = (req as ExpressRequest & { file?: Express.Multer.File }).file;
        const submissionId = (req as ExpressRequest & { body: Record<string, string> }).body.submissionId;
        const slotKey = (req as ExpressRequest & { body: Record<string, string> }).body.slotKey;

        if (!file || !submissionId) {
          return { ok: false, message: "File and submissionId are required.", status: 400 };
        }

        // `slotKey` keeps each upload slot on its own path. Without it, two officer
        // portraits in the same structure box share one path and overwrite each other.
        const slotSegment = (slotKey || "default").replace(/[^A-Za-z0-9._-]/g, "_");
        const storagePath = `${account.organizationId}/proposals/${submissionId}/v1/${submissionId}/${slotSegment}/${file.originalname}`;

        try {
          // Step 1: Check if document already exists at this path
          const existing = await query(
            `SELECT large_object_oid FROM smartgov.document_uploads
             WHERE storage_path = $1 AND organization_id = $2`,
            [storagePath, account.organizationId],
          );

          // Step 2: Create or reuse a PostgreSQL large object
          let oid: unknown;
          if (existing.length > 0 && existing[0].large_object_oid) {
            oid = existing[0].large_object_oid;
          } else {
            const lobRows = await query("SELECT lo_create(0) as oid");
            oid = lobRows[0]?.oid;
            if (!oid) {
              return { ok: false, message: "Failed to create storage object.", status: 500 };
            }
          }

          // Step 3: Write the file data to the large object
          await query("SELECT lo_put($1::oid, 0, $2::bytea)", [oid, file.buffer]);

          // Step 4: Upsert document metadata
          await query(
            `INSERT INTO smartgov.document_uploads
               (storage_path, organization_id, uploaded_by, original_name,
                mime_type, size_bytes, large_object_oid, confirmed_at, written_bytes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8)
             ON CONFLICT (storage_path) DO UPDATE SET
               organization_id = EXCLUDED.organization_id,
               uploaded_by = EXCLUDED.uploaded_by,
               original_name = EXCLUDED.original_name,
               mime_type = EXCLUDED.mime_type,
               size_bytes = EXCLUDED.size_bytes,
               large_object_oid = EXCLUDED.large_object_oid,
               confirmed_at = EXCLUDED.confirmed_at,
               written_bytes = EXCLUDED.written_bytes`,
            [
              storagePath,
              account.organizationId,
              account.id,
              file.originalname,
              file.mimetype,
              file.buffer.length,
              oid,
              file.buffer.length,
            ],
          );

          return {
            ok: true,
            data: {
              document: {
                // `storage_path` is the primary key of `document_uploads` and the id
                // `/api/documents/preview` and `/download` look the row up by, so it is
                // the only value the client can hand back to actually read the file.
                id: storagePath,
                storagePath,
                name: file.originalname,
                slotKey: slotKey || "",
                size: file.buffer.length,
                mime: file.mimetype,
                uploadedByName: account.displayName || "Unknown",
                uploadedAt: new Date().toISOString(),
              },
            },
          };
        } catch (error) {
          console.error("[doc upload] error:", error);
          return { ok: false, message: "Upload failed.", status: 500 };
        }
      });
    },
  );

  // Vercel rejects bodies over ~4.5 MB, so large files arrive in chunks.
  app.post(
    "/api/documents/upload-chunk",
    upload.single("file"),
    async (req, res) => {
      await authedHandler(req, res, async (_token, account) => {
        const file = (req as ExpressRequest & { file?: Express.Multer.File }).file;
        const body = (req as ExpressRequest & { body: Record<string, string> }).body;
        const { submissionId, slotKey, fileName } = body;
        const mimeType = body.mimeType || "application/octet-stream";
        const fileSize = Number(body.fileSize);
        const offset = Number(body.offset);
        if (!file || !submissionId || !fileName) {
          return { ok: false, message: "Missing upload details.", status: 400 };
        }
        if (!Number.isFinite(fileSize) || fileSize < 1 || fileSize > 26214400) {
          return { ok: false, message: "That file is larger than the 25 MB limit.", status: 400 };
        }
        if (!Number.isFinite(offset) || offset < 0 || offset + file.buffer.length > fileSize) {
          return { ok: false, message: "Invalid upload chunk.", status: 400 };
        }
        const slotSegment = (slotKey || "default").replace(/[^A-Za-z0-9._-]/g, "_");
        const storagePath = `${account.organizationId}/proposals/${submissionId}/v1/${submissionId}/${slotSegment}/${fileName}`;
        try {
          const existing = await query(
            `SELECT large_object_oid FROM smartgov.document_uploads WHERE storage_path = $1 AND organization_id = $2`,
            [storagePath, account.organizationId],
          );
          let oid = existing[0]?.large_object_oid;
          if (!oid) {
            const lobRows = await query("SELECT lo_create(0) as oid");
            oid = lobRows[0]?.oid;
            if (!oid) return { ok: false, message: "Failed to create storage object.", status: 500 };
            await query(
              `INSERT INTO smartgov.document_uploads (storage_path, organization_id, uploaded_by, original_name, mime_type, size_bytes, large_object_oid, confirmed_at, written_bytes)
               VALUES ($1, $2, $3, $4, $5, $6, $7, null, 0)`,
              [storagePath, account.organizationId, account.id, fileName, mimeType, fileSize, oid],
            );
          }
          await query("SELECT lo_put($1::oid, $2::int, $3::bytea)", [oid, offset, file.buffer]);
          const written = offset + file.buffer.length;
          const done = written >= fileSize;
          await query(
            `UPDATE smartgov.document_uploads
                SET written_bytes = $3,
                    size_bytes = CASE WHEN $4 THEN $5::bigint ELSE size_bytes END,
                    original_name = $6,
                    mime_type = $7,
                    confirmed_at = CASE WHEN $4 THEN now() ELSE confirmed_at END
              WHERE storage_path = $1 AND organization_id = $2`,
            [storagePath, account.organizationId, written, done, fileSize, fileName, mimeType],
          );
          return {
            ok: true,
            data: {
              done,
              offset: written,
              document: done
                ? {
                    id: storagePath,
                    storagePath,
                    name: fileName,
                    slotKey: slotKey || "",
                    size: fileSize,
                    mime: mimeType,
                    uploadedByName: account.displayName || "Unknown",
                    uploadedAt: new Date().toISOString(),
                  }
                : undefined,
            },
          };
        } catch (error) {
          console.error("[doc upload-chunk] error:", error);
          return { ok: false, message: `Upload failed: ${(error as Error).message}`, status: 500 };
        }
      });
    },
  );

  app.get("/api/documents/preview", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const docId = req.query.id as string;
        if (!docId) {
          return { ok: false, message: "Document ID is required.", status: 400 };
        }

        const rows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
                  du.large_object_oid
           FROM smartgov.document_uploads du
           LEFT JOIN smartgov.item_submissions isub
             ON isub.storage_path = du.storage_path
           WHERE du.storage_path = $1
             AND du.organization_id = $2
             AND du.confirmed_at IS NOT NULL
           LIMIT 1`,
          [docId, account.organizationId],
        );

        if (rows.length === 0) {
          return { ok: false, message: "Document not found.", status: 404 };
        }

        const doc = rows[0];
        if (!doc.large_object_oid) {
          return { ok: false, message: "Document content not available.", status: 404 };
        }

        // Read the large object data
        const blobRows = await query(
          `SELECT lo_get($1::oid) as data`,
          [doc.large_object_oid],
        );

        if (blobRows.length === 0 || !blobRows[0].data) {
          return { ok: false, message: "Document content is empty.", status: 404 };
        }

        const buffer = Buffer.from(blobRows[0].data, "latin1");
        res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
        res.setHeader("Content-Length", String(buffer.length));
        // Officer portraits are re-read on every chart render; letting the browser
        // keep them makes the second paint instant.
        res.setHeader("Cache-Control", "private, max-age=300");
        res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(doc.original_name || "document")}"`);
        res.status(200).send(buffer);
        return null; // signal that we already sent the response
      } catch (error) {
        console.error("[doc preview] error:", error);
        return { ok: false, message: "Preview failed.", status: 500 };
      }
    });
  });

  // Renders the files a browser cannot display on its own (Word documents and
  // plain text) as HTML, so the preview modal has something to show.
  app.get("/api/documents/preview-html", async (req, res) => {
    await authedHandler(req, res, async (token, account) => {
      try {
        const docId = req.query.id as string;
        if (!docId) {
          return { ok: false, message: "Document ID is required.", status: 400 };
        }

        const rows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.large_object_oid
           FROM smartgov.document_uploads du
           WHERE du.storage_path = $1
             AND du.organization_id = $2
             AND du.confirmed_at IS NOT NULL
           LIMIT 1`,
          [docId, account.organizationId],
        );

        if (rows.length === 0) {
          return { ok: false, message: "Document not found.", status: 404 };
        }

        const doc = rows[0];
        if (!doc.large_object_oid) {
          return { ok: false, message: "Document content not available.", status: 404 };
        }

        const blobRows = await query(`SELECT lo_get($1::oid) as data`, [doc.large_object_oid]);
        if (blobRows.length === 0 || !blobRows[0].data) {
          return { ok: false, message: "Document content is empty.", status: 404 };
        }

        const buffer = Buffer.isBuffer(blobRows[0].data)
          ? blobRows[0].data
          : Buffer.from(blobRows[0].data, "latin1");
        const name = String(doc.original_name || "document");
        const lower = name.toLowerCase();
        const mime = String(doc.mime_type || "").toLowerCase();

        if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) {
          const converted = await mammoth.convertToHtml({ buffer });
          return {
            ok: true,
            data: { html: sanitizePreviewHtml(converted.value || ""), name },
          };
        }

        if (
          lower.endsWith(".txt") ||
          lower.endsWith(".md") ||
          lower.endsWith(".csv") ||
          mime.startsWith("text/")
        ) {
          const text = buffer.toString("utf8").slice(0, 200_000);
          return {
            ok: true,
            data: { html: `<pre>${escapeHtml(text)}</pre>`, name },
          };
        }

        return { ok: false, message: "This file type cannot be previewed.", status: 415 };
      } catch (error) {
        console.error("[doc preview-html] error:", error);
        return { ok: false, message: "Preview failed.", status: 500 };
      }
    });
  });

  app.get("/api/documents/download", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const docId = req.query.id as string;
        if (!docId) {
          return { ok: false, message: "Document ID is required.", status: 400 };
        }

        const rows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
                  du.large_object_oid
           FROM smartgov.document_uploads du
           LEFT JOIN smartgov.item_submissions isub
             ON isub.storage_path = du.storage_path
           WHERE du.storage_path = $1
             AND du.organization_id = $2
             AND du.confirmed_at IS NOT NULL
           LIMIT 1`,
          [docId, account.organizationId],
        );

        if (rows.length === 0) {
          return { ok: false, message: "Document not found.", status: 404 };
        }

        const doc = rows[0];
        if (!doc.large_object_oid) {
          return { ok: false, message: "Document content not available.", status: 404 };
        }

        const blobRows = await query(
          `SELECT lo_get($1::oid) as data`,
          [doc.large_object_oid],
        );

        if (blobRows.length === 0 || !blobRows[0].data) {
          return { ok: false, message: "Document content is empty.", status: 404 };
        }

        const buffer = Buffer.from(blobRows[0].data, "latin1");
        res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
        res.setHeader("Content-Length", String(buffer.length));
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(doc.original_name || "document")}"`);
        res.status(200).send(buffer);
        return null; // signal that we already sent the response
      } catch (error) {
        console.error("[doc download] error:", error);
        return { ok: false, message: "Download failed.", status: 500 };
      }
    });
  });

  app.post("/api/documents/classify", async (_req, res) => {
    res.json({ ok: true, data: { classification: { tags: ["General"], category: "General", confidence: 0 } } });
  });
}

// ==================== GOVERNMENT STRUCTURES ====================

// The chart editor edits a node tree (`rootNode` → `children`). The database
// stores schema-v2 documents (`committees` → `positions`) and its validator
// rejects a bare tree. Both shapes are kept in the document: the committee list
// is derived from the tree so the write passes validation, and the tree itself
// travels alongside it so the editor can read back exactly what it wrote.
const STRUCTURE_LAYOUT = {
  template: "hierarchy",
  orientation: "vertical",
  theme: "parchment",
  showPhotos: true,
  showTitles: true,
  tierSpacing: 1,
  nodeSize: "md",
};

const MAX_SEATS_PER_COMMITTEE = 40;
const MAX_TIER = 12;

// url-encoded bodies arrive as strings, so "false" is truthy and a JSON array is
// just text. Both need decoding before they are trusted.
function toBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return Boolean(value);
}

function parseDocIdList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function structureSeatKey(node: any, index: number): string {
  const raw = typeof node?.id === "string" ? node.id.trim() : "";
  if (raw.length >= 1 && raw.length <= 60) return raw;
  return `seat-${index + 1}`;
}

function buildStructureDocument(
  rootNode: unknown,
  title: string,
  supportingDocIds: unknown,
): Record<string, unknown> {
  type Seat = { node: any; key: string; depth: number; parentKey: string | null };

  const seats: Seat[] = [];
  const usedKeys = new Set<string>();

  const uniqueKey = (node: any, index: number): string => {
    const base = structureSeatKey(node, index);
    let key = base;
    let suffix = 2;
    while (usedKeys.has(key)) {
      const tail = `-${suffix++}`;
      key = `${base.slice(0, 60 - tail.length)}${tail}`;
    }
    usedKeys.add(key);
    return key;
  };

  const walk = (node: any, depth: number, parentKey: string | null) => {
    if (!node || typeof node !== "object") return;
    const key = uniqueKey(node, seats.length);
    seats.push({ node, key, depth, parentKey });
    const children = Array.isArray(node.children) ? node.children : [];
    for (const child of children) walk(child, depth + 1, key);
  };
  walk(rootNode, 0, null);

  const committeeName = (title || "Council").trim().slice(0, 120) || "Council";
  const committees: any[] = [];

  for (let start = 0; start < seats.length; start += MAX_SEATS_PER_COMMITTEE) {
    const chunk = seats.slice(start, start + MAX_SEATS_PER_COMMITTEE);
    const isFirst = committees.length === 0;
    committees.push({
      key: `executive-${committees.length + 1}`,
      name: isFirst ? committeeName : `${committeeName} (${committees.length + 1})`.slice(0, 120),
      isUnit: isFirst,
      positions: chunk.map((seat, index) => {
        const position =
          typeof seat.node.position === "string" && seat.node.position.trim()
            ? seat.node.position.trim().slice(0, 80)
            : "Officer";
        return {
          key: seat.key,
          title: position,
          tier: Math.max(0, Math.min(MAX_TIER, seat.depth)),
          order: Math.min(999, index),
          maxHolders: 1,
          ...(seat.parentKey ? { parentKey: seat.parentKey } : {}),
          holders: [],
        };
      }),
    });
  }

  if (committees.length === 0) {
    committees.push({
      key: "executive-1",
      name: committeeName,
      isUnit: true,
      positions: [
        { key: "seat-1", title: "Officer", tier: 0, order: 0, maxHolders: 1, holders: [] },
      ],
    });
  }

  return {
    schemaVersion: 2,
    layout: STRUCTURE_LAYOUT,
    committees,
    supportingDocIds: Array.isArray(supportingDocIds) ? supportingDocIds.map(String) : [],
    rootNode: rootNode && typeof rootNode === "object" ? rootNode : {},
  };
}

function emptyStructureNode(): any {
  return {
    id: "root",
    name: "",
    courseYearSection: "",
    studentNumber: "",
    position: "Officer",
    dateAppointed: "",
    termEndDate: "",
    children: [],
  };
}

// Rebuild the editor tree from a stored document. Documents written by the
// editor carry `rootNode`; anything older is reconstructed from its seats.
function extractRootNode(document: unknown): any {
  const doc = document && typeof document === "object" ? (document as any) : {};
  if (doc.rootNode && typeof doc.rootNode === "object") return doc.rootNode;

  const committees = Array.isArray(doc.committees) ? doc.committees : [];
  const positions: any[] = [];
  for (const committee of committees) {
    if (Array.isArray(committee?.positions)) positions.push(...committee.positions);
  }
  if (positions.length === 0) return emptyStructureNode();

  const nodes = new Map<string, any>();
  positions.forEach((position: any, index: number) => {
    const key = String(position?.key ?? index);
    const holder =
      Array.isArray(position?.holders) && position.holders.length > 0
        ? position.holders[0]
        : position?.holder && typeof position.holder === "object"
          ? position.holder
          : null;
    const fullName = holder
      ? holder.fullName ||
        [holder.firstName, holder.middleName, holder.lastName].filter(Boolean).join(" ")
      : "";
    nodes.set(key, {
      id: key,
      name: fullName || "",
      courseYearSection: holder?.courseYearSection || "",
      studentNumber: holder?.studentNumber || "",
      position: position?.title || "Officer",
      dateAppointed: holder?.dateAppointed || "",
      termEndDate: holder?.termEndDate || "",
      children: [],
    });
  });

  let root: any = null;
  positions.forEach((position: any, index: number) => {
    const key = String(position?.key ?? index);
    const node = nodes.get(key);
    const parentKey = position?.parentKey ? String(position.parentKey) : "";
    const parent = parentKey ? nodes.get(parentKey) : null;
    if (parent) parent.children.push(node);
    else if (!root) root = node;
  });

  return root ?? Array.from(nodes.values())[0] ?? emptyStructureNode();
}

function mapStructureStatus(value: unknown): string {
  const status = String(value ?? "").toLowerCase();
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  if (status === "returned") return "Revision Requested";
  if (status === "submitted") return "Received";
  if (status === "draft") return "Draft";
  return "Received";
}

function structureYearRange(startsOn: unknown, endsOn: unknown): string {
  const start = startsOn ? new Date(startsOn as any) : null;
  const end = endsOn ? new Date(endsOn as any) : null;
  const startYear = start && !Number.isNaN(start.getTime()) ? start.getUTCFullYear() : null;
  if (!startYear) return "";
  const endYear = end && !Number.isNaN(end.getTime()) ? end.getUTCFullYear() : startYear + 1;
  return `${startYear}-${endYear}`;
}

function parseStructureYearRange(value: unknown): { startsOn: string; endsOn: string } {
  const cleaned = String(value ?? "").replace(/[\u2013\u2014]/g, "-").trim();
  const match = cleaned.match(/^(\d{4})(?:\s*-\s*(\d{4}))?/);
  if (match) {
    const startYear = Number(match[1]);
    const endYear = match[2] ? Number(match[2]) : startYear + 1;
    return { startsOn: `${startYear}-06-01`, endsOn: `${endYear}-05-31` };
  }
  const now = new Date().getFullYear();
  return { startsOn: `${now}-06-01`, endsOn: `${now + 1}-05-31` };
}

// `list_structure_queue` answers in camelCase; direct row reads are snake_case.
function normalizeStructureRow(entry: any): any {
  if (!entry || typeof entry !== "object") return {};
  if ("unit_id" in entry || "term_label" in entry) return entry;
  return {
    id: entry.id,
    unit_id: entry.unitId,
    author_kind: entry.authorKind,
    created_by: entry.createdBy,
    status: entry.status,
    revision: entry.revision,
    template_key: entry.templateKey,
    term_label: entry.termLabel,
    starts_on: entry.startsOn,
    ends_on: entry.endsOn,
    document: entry.document,
    note: entry.note,
    submitted_by: entry.submittedBy,
    submitted_at: entry.submittedAt,
    decided_by: entry.decidedBy,
    decided_at: entry.decidedAt,
    decision_remark: entry.decisionRemark,
    renews_id: entry.renewsId,
    created_at: entry.createdAt,
    updated_at: entry.updatedAt,
    unit_name: entry.unitName,
    unit_type: entry.unitType,
    submitted_by_name: entry.submittedBy,
    decided_by_name: entry.decidedBy,
  };
}

// Convert a stored structure into the shape the portal expects.
function toFrontendStructure(entry: any): any {
  const row = normalizeStructureRow(entry);
  const document = row.document && typeof row.document === "object" ? row.document : {};
  const authorKind = String(row.author_kind ?? "").toLowerCase();
  const unitType = String(row.unit_type ?? "").toLowerCase();
  const isUsgStructure = authorKind === "usg" || unitType === "usg";
  const rawStatus = String(row.status ?? "").toLowerCase();

  return {
    id: row.id,
    createdBy: row.created_by || "",
    councilId: row.unit_id,
    refCode: `GS-${String(row.id ?? "").slice(0, 8).toUpperCase()}`,
    title: row.term_label || "Untitled Structure",
    academicYear: structureYearRange(row.starts_on, row.ends_on),
    summary: row.note || "",
    isUsgStructure,
    authorKind,
    unitType,
    updateCount: row.revision || 0,
    lastUpdatedNote: row.note || "",
    status: mapStructureStatus(row.status),
    submitterName: row.submitted_by_name || "Unknown",
    submittedAt: row.submitted_at ?? undefined,
    reviewStep: rawStatus === "submitted" ? 1 : 4,
    reviewStartedAt: row.submitted_at ?? undefined,
    stepEnteredAt: row.decided_at ?? row.submitted_at ?? undefined,
    declinedAtStep: null,
    reviewerComment: row.decision_remark || "",
    assignedReviewerId: undefined,
    assignedReviewerName: undefined,
    decidedByName: row.decided_by_name || undefined,
    decidedAt: row.decided_at ?? undefined,
    rootNode: extractRootNode(document),
    supportingDocIds: Array.isArray(document.supportingDocIds)
      ? document.supportingDocIds.map((value: unknown) => String(value))
      : [],
    checklist: Array.isArray(document.checklist) ? document.checklist : [],
    timeline: Array.isArray(document.timeline) ? document.timeline : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// USG accounts carry no unit of their own; their structure belongs to the
// organization's root (usg) unit, which is what `submit_structure` auto-approves.
async function resolveStructureUnitId(account: any): Promise<string | null> {
  if (account?.unitId) return account.unitId;
  const rows = await query(
    `SELECT id FROM public.governance_units
      WHERE organization_id = $1 AND unit_type = 'usg'
      ORDER BY created_at
      LIMIT 1`,
    [account?.organizationId],
  );
  return rows[0]?.id ?? null;
}

const STRUCTURE_ROW_SELECT = `
  SELECT s.id, s.unit_id, s.author_kind, s.created_by, s.status, s.revision,
         s.template_key, s.term_label, s.starts_on, s.ends_on, s.document, s.note,
         s.submitted_by, s.submitted_at, s.decided_by, s.decided_at,
         s.decision_remark, s.renews_id, s.created_at, s.updated_at,
         gu.name as unit_name, gu.unit_type as unit_type,
         a1.display_name as submitted_by_name,
         a2.display_name as decided_by_name
    FROM smartgov.gov_structures s
    LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
    LEFT JOIN smartgov.accounts a1 ON a1.id = s.submitted_by
    LEFT JOIN smartgov.accounts a2 ON a2.id = s.decided_by
`;

type StructureAccessRow = {
  id: string;
  unit_id: string;
  author_kind: string;
  status: string;
  created_by: string;
  updated_at: string;
  unit_type?: string | null;
};

export function isUsgSideAccount(account: any, role: any): boolean {
  if (role?.side === "usg") return true;
  return !account?.isUnitAccount && account?.accountKind !== "lsg";
}

export function isUsgStructureRow(row: StructureAccessRow): boolean {
  return (
    String(row.author_kind ?? "").toLowerCase() === "usg" ||
    String(row.unit_type ?? "").toLowerCase() === "usg"
  );
}

export function canReadStructure(account: any, role: any, row: StructureAccessRow): boolean {
  if (isUsgSideAccount(account, role)) return true;
  if (row.created_by === account?.id) return true;
  // LSG can always see approved structures (both USG and other LSGs if approved)
  return String(row.status ?? '').toLowerCase() === 'approved';
}

export function canWriteStructure(account: any, role: any, row: StructureAccessRow): boolean {
  if (isUsgSideAccount(account, role)) return isUsgStructureRow(row);
  return row.created_by === account?.id && !isUsgStructureRow(row);
}

export function canListStructure(account: any, role: any, raw: any): boolean {
  if (isUsgSideAccount(account, role)) return true;
  return canReadStructure(account, role, {
    id: String(raw?.id ?? ""),
    unit_id: String(raw?.unitId ?? raw?.unit_id ?? ""),
    author_kind: String(raw?.authorKind ?? raw?.author_kind ?? ""),
    status: String(raw?.status ?? ""),
    created_by: String(raw?.createdBy ?? raw?.created_by ?? ""),
    updated_at: String(raw?.updatedAt ?? raw?.updated_at ?? ""),
    unit_type: String(raw?.unitType ?? raw?.unit_type ?? ""),
  });
}

async function loadStructureRow(
  organizationId: string,
  structureId: string,
): Promise<StructureAccessRow | null> {
  const rows = await query(
    `SELECT s.id, s.unit_id, s.author_kind, s.status, s.created_by, s.updated_at, gu.unit_type
       FROM smartgov.gov_structures s
       LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
      WHERE s.id = $1 AND s.organization_id = $2`,
    [structureId, organizationId],
  );
  return rows[0] ?? null;
}

async function readStructure(organizationId: string, structureId: string): Promise<any | null> {
  const rows = await query(`${STRUCTURE_ROW_SELECT} WHERE s.id = $1 AND s.organization_id = $2`, [
    structureId,
    organizationId,
  ]);
  return rows[0] ? toFrontendStructure(rows[0]) : null;
}

export function registerStructureRoutes(app: Express): void {

  // GET /api/structures - list structures
  app.get("/api/structures", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const url = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url.searchParams.get("councilId") || undefined;
      const isUsg = account.accountKind !== "lsg";

      try {
        if (isUsg) {
          // USG: use list_structure_queue for org-wide view
          const queueResult = await callRpc<any>("list_structure_queue", {
            p_session_token: token,
          });
          if (!queueResult.ok) {
            return { ok: false, message: "Failed to load structures.", status: 400 };
          }

          const allStructures = [
            ...(Array.isArray(queueResult.pending) ? queueResult.pending : []),
            ...(Array.isArray(queueResult.decided) ? queueResult.decided : []),
            ...(Array.isArray(queueResult.drafts) ? queueResult.drafts : []),
          ];

          const filtered = councilId && councilId !== "all"
            ? allStructures.filter((s: any) => s.unitId === councilId)
            : allStructures;

          return {
            ok: true,
            data: {
              structures: filtered.map((s: any) => toFrontendStructure(s)),
            },
          };
        } else {
          // LSG: use the same queue as the submission tracker so every status
          // (draft, submitted, returned, rejected, approved) is represented.
          // `get_structure` only exposes an open draft and one approved row,
          // which is why an LSG submission could disappear from this page.
          const queueResult = await callRpc<any>("list_structure_queue", {
            p_session_token: token,
          });
          const structures: any[] = [];
          if (queueResult.ok) {
            const queued = [
              ...(Array.isArray(queueResult.pending) ? queueResult.pending : []),
              ...(Array.isArray(queueResult.decided) ? queueResult.decided : []),
              ...(Array.isArray(queueResult.drafts) ? queueResult.drafts : []),
            ].map((entry: any) => toFrontendStructure(entry));
            for (const structure of queued) {
              if (!structures.some((item) => item.id === structure.id)) {
                structures.push(structure);
              }
            }
          }

          // Also show the USG official structure on the LSG page.
          const usgResult = await query(
            `${STRUCTURE_ROW_SELECT}
             WHERE s.organization_id = $1
               AND (s.author_kind = 'usg' OR gu.unit_type = 'usg')
               AND s.status = 'approved'
             ORDER BY s.created_at DESC
             LIMIT 1`,
            [account.organizationId]
          );
          if (usgResult.length > 0) {
            const usgFrontend = toFrontendStructure(usgResult[0]);
            if (!structures.some((item) => item.id === usgFrontend.id)) {
              structures.push(usgFrontend);
            }
          }

          return { ok: true, data: { structures } };
        }
      } catch {
        return { ok: true, data: { structures: [] } };
      }
    });
  });

  // GET /api/structures/:id - get structure detail
  app.get("/api/structures/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const row = await loadStructureRow(account.organizationId, req.params.id);
        if (!row || !canReadStructure(account, role, row)) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        if (!structure) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }

        // Supporting files: the ones the structure recorded, or — for structures
        // saved before that list existed — whatever was uploaded under its id.
        const supportingIds: string[] = Array.isArray(structure.supportingDocIds)
          ? structure.supportingDocIds
          : [];
        const docRows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
                  du.created_at, du.uploaded_by, a.display_name as uploaded_by_name
           FROM smartgov.document_uploads du
           LEFT JOIN smartgov.accounts a ON a.id = du.uploaded_by
           WHERE du.organization_id = $1 AND du.confirmed_at IS NOT NULL
             AND du.storage_path NOT LIKE '%/officer_photo_%'
             AND (
               du.storage_path = ANY($2::text[])
               OR du.storage_path LIKE $3
             )
           ORDER BY du.created_at DESC`,
          [account.organizationId, supportingIds, `%/${req.params.id}/%`],
        );

        return {
          ok: true,
          data: {
            structure,
            documents: docRows.map((d: any) => ({
              id: d.storage_path,
              name: d.original_name,
              size: d.size_bytes || 0,
              mime: d.mime_type || "application/octet-stream",
              uploadedBy: d.uploaded_by || account.id,
              uploadedByName: d.uploaded_by_name || "Unknown",
              uploadedAt: d.created_at || new Date().toISOString(),
              currentVersion: 1,
              tags: [],
              classificationLabel: "General",
              versions: [
                {
                  version: 1,
                  fileName: d.original_name,
                  storedPath: d.storage_path,
                  size: d.size_bytes || 0,
                  mime: d.mime_type || "application/octet-stream",
                  uploadedBy: d.uploaded_by || account.id,
                  uploadedByName: d.uploaded_by_name || "Unknown",
                  uploadedAt: d.created_at || new Date().toISOString(),
                },
              ],
            })),
          },
        };
      } catch {
        return { ok: false, message: "Failed to load structure.", status: 500 };
      }
    });
  });

  // POST /api/structures - create structure
  app.post("/api/structures", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { title, academicYear, summary, rootNode: rootNodeRaw, supportingDocIds, submitNow } = body as {
        title?: string;
        academicYear?: string;
        summary?: string;
        rootNode?: unknown;
        supportingDocIds?: string[];
        submitNow?: boolean;
      };

      // rootNode may arrive as a JSON string (url-encoded form data); parse it
      let rootNode: unknown = rootNodeRaw;
      if (typeof rootNodeRaw === "string") {
        try {
          rootNode = JSON.parse(rootNodeRaw);
        } catch {
          rootNode = {};
        }
      }

      if (!title || !rootNode) {
        return { ok: false, message: "Title and structure are required.", status: 400 };
      }

      // LSG: one structure at a time. Anything still on the books has to be
      // deleted from the list before a new one can be started; otherwise the
      // create button would race the one-open-per-unit index and surface a
      // database error instead of a usable instruction.
      const isLsg = account.accountKind === "lsg";
      if (isLsg && account.unitId) {
        const existingActive = await query(
          `SELECT id, status FROM smartgov.gov_structures
           WHERE organization_id = $1 AND unit_id = $2
             AND status in ('draft','submitted','returned','approved')
           LIMIT 1`,
          [account.organizationId, account.unitId]
        );
        if (existingActive.length > 0) {
          const status = String(existingActive[0].status || "").toLowerCase();
          const label =
            status === "approved"
              ? "an approved Government Structure"
              : status === "submitted"
                ? "a submitted Government Structure"
                : status === "returned"
                  ? "a Government Structure waiting for revision"
                  : "a Government Structure draft";
          return {
            ok: false,
            message: `You already have ${label}. Delete it first to create a new one.`,
            status: 400,
          };
        }
      }

      const unitId = await resolveStructureUnitId(account);

      if (!unitId) {
        return { ok: false, message: "No unit available for this account.", status: 400 };
      }

      if (!isLsg) {
        const existingUsg = await query(
          `SELECT id FROM smartgov.gov_structures
           WHERE organization_id = $1 AND unit_id = $2
             AND status in ('draft','submitted','returned','approved')
           LIMIT 1`,
          [account.organizationId, unitId]
        );
        if (existingUsg.length > 0) {
          return {
            ok: false,
            message: "You already have a USG Government Structure. Edit it instead.",
            status: 400,
          };
        }
      }

      const { startsOn, endsOn } = parseStructureYearRange(academicYear);
      const document = buildStructureDocument(
        rootNode,
        title,
        parseDocIdList(supportingDocIds),
      );
      const shouldSubmit = toBool(submitNow);

      try {
        const result = await callRpc<any>("save_structure_draft_v2", {
          p_session_token: token,
          p_unit_id: unitId,
          p_template_key: "",
          p_term_label: title,
          p_starts_on: startsOn,
          p_ends_on: endsOn,
          p_document: document,
          p_note: summary || "",
        }).catch((error: any) => {
          if (error?.code === "23505") {
            return {
              ok: false,
              reason: "conflict",
              detail:
                "You already have a Government Structure in progress. Delete it first to create a new one.",
            };
          }
          throw error;
        });

        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to create structure.",
            status: 400,
          };
        }

        const structureId = result.structureId;

        // If submitNow, submit immediately
        if (shouldSubmit) {
          const submitResult = await callRpc<any>("submit_structure", {
            p_session_token: token,
            p_structure_id: structureId,
            p_note: "",
          });
          if (!submitResult.ok) {
            return {
              ok: false,
              message: submitResult.detail || submitResult.reason || "Failed to submit structure.",
              status: 400,
            };
          }
        }

        const structure = await readStructure(account.organizationId, structureId);
        if (!structure) {
          return { ok: false, message: "Created but could not retrieve structure.", status: 500 };
        }

        return { ok: true, data: { structure } };
      } catch (error) {
        console.error("[structure create] error:", error);
        return { ok: false, message: "Failed to create structure.", status: 500 };
      }
    });
  });

  // PATCH /api/structures/:id - update structure
  app.patch("/api/structures/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { title, academicYear, summary, rootNode: rootNodeRaw, supportingDocIds, updateNote, submitUpdate } = body as {
        title?: string;
        academicYear?: string;
        summary?: string;
        rootNode?: unknown;
        supportingDocIds?: string[];
        updateNote?: string;
        submitUpdate?: boolean;
      };

      // rootNode may arrive as a JSON string (url-encoded form data); parse it
      let rootNode: unknown = rootNodeRaw;
      if (typeof rootNodeRaw === "string") {
        try {
          rootNode = JSON.parse(rootNodeRaw);
        } catch {
          rootNode = {};
        }
      }

      // Get existing structure for expected_updated_at (optimistic locking)
      const existingRows = await query(
        `SELECT unit_id, updated_at FROM smartgov.gov_structures WHERE id = $1 AND organization_id = $2`,
        [req.params.id, account.organizationId],
      );

      if (existingRows.length === 0) {
        return { ok: false, message: "Structure not found.", status: 404 };
      }

      const accessRow = await loadStructureRow(account.organizationId, req.params.id);
      if (!accessRow || !canWriteStructure(account, role, accessRow)) {
        return { ok: false, message: "You cannot edit this structure.", status: 403 };
      }

      const existingUnitId = existingRows[0].unit_id;
      const { startsOn, endsOn } = parseStructureYearRange(academicYear);
      const document = buildStructureDocument(
        rootNode,
        title || "",
        parseDocIdList(supportingDocIds),
      );
      const shouldSubmit = toBool(submitUpdate);

      try {
        // USG publishes directly. `save_structure_draft_v2` only sees open
        // (draft/submitted/returned) rows, so editing an approved USG chart
        // would otherwise create a second draft and leave the live one stale.
        // Save into the open slot, then fold the saved document back onto the
        // approved row so its id — and every link to it — stays stable.
        if (isUsgSideAccount(account, role) && isUsgStructureRow(accessRow)) {
          const saved = await callRpc<any>("save_structure_draft_v2", {
            p_session_token: token,
            p_unit_id: existingUnitId,
            p_template_key: "",
            p_term_label: title || "",
            p_starts_on: startsOn,
            p_ends_on: endsOn,
            p_document: document,
            p_note: updateNote || summary || "",
            p_expected_updated_at: null,
          });

          if (!saved.ok) {
            return {
              ok: false,
              message: saved.detail || saved.reason || "Failed to update structure.",
              status: 400,
            };
          }

          const savedId = String(saved.structureId ?? "");
          if (savedId && savedId !== req.params.id) {
            await query(
              `UPDATE smartgov.gov_structures t
                  SET template_key = d.template_key,
                      term_label = d.term_label,
                      starts_on = d.starts_on,
                      ends_on = d.ends_on,
                      document = d.document,
                      note = d.note,
                      revision = t.revision + 1,
                      status = 'approved',
                      updated_at = now()
                 FROM smartgov.gov_structures d
                WHERE t.id = $1 AND d.id = $2`,
              [req.params.id, savedId],
            );
            await query(`DELETE FROM smartgov.gov_structures WHERE id = $1`, [savedId]);
          } else {
            const submitted = await callRpc<any>("submit_structure", {
              p_session_token: token,
              p_structure_id: req.params.id,
              p_note: "",
            });
            if (!submitted.ok) {
              return {
                ok: false,
                message: submitted.detail || submitted.reason || "Failed to publish structure.",
                status: 400,
              };
            }
          }

          const published = await readStructure(account.organizationId, req.params.id);
          if (!published) {
            return { ok: false, message: "Updated but could not retrieve structure.", status: 500 };
          }
          return { ok: true, data: { structure: published } };
        }

        const result = await callRpc<any>("save_structure_draft_v2", {
          p_session_token: token,
          p_unit_id: existingUnitId,
          p_template_key: "",
          p_term_label: title || "",
          p_starts_on: startsOn,
          p_ends_on: endsOn,
          p_document: document,
          p_note: updateNote || summary || "",
          p_expected_updated_at: existingRows[0].updated_at,
        });

        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to update structure.",
            status: 400,
          };
        }

        // If submitUpdate, submit immediately
        if (shouldSubmit) {
          const submitResult = await callRpc<any>("submit_structure", {
            p_session_token: token,
            p_structure_id: req.params.id,
            p_note: "",
          });
          if (!submitResult.ok) {
            return {
              ok: false,
              message: submitResult.detail || submitResult.reason || "Failed to submit structure.",
              status: 400,
            };
          }
        }

        const structure = await readStructure(account.organizationId, req.params.id);
        if (!structure) {
          return { ok: false, message: "Updated but could not retrieve structure.", status: 500 };
        }

        return { ok: true, data: { structure } };
      } catch (error) {
        console.error("[structure update] error:", error);
        return { ok: false, message: "Failed to update structure.", status: 500 };
      }
    });
  });

  // DELETE /api/structures/:id - delete structure (draft, returned, or approved for LSG own; any status for USG)
  app.delete("/api/structures/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        // Check structure exists and belongs to org
        const rows = await query(
          `SELECT s.id, s.status, s.created_by, s.author_kind, gu.unit_type, s.unit_id
             FROM smartgov.gov_structures s
             LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
            WHERE s.id = $1 AND s.organization_id = $2`,
          [req.params.id, account.organizationId],
        );

        if (rows.length === 0) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }

        const structure = rows[0];
        const isLsg = account.accountKind === "lsg";
        const isOwnLsgStructure = isLsg && structure.unit_id === account.unitId;
        const isUsgStructure = structure.author_kind === "usg" || structure.unit_type === "usg";
        const isUsgSide = isUsgSideAccount(account, role);

        // USG can delete any structure (LSG or USG) regardless of status.
        // LSG can delete their own structure in any status (draft, returned, approved).
        if (isUsgSide || isUsgStructure || isOwnLsgStructure) {
          // Allow deletion - USG can delete any, LSG can delete their own in any status
        } else {
          // Other LSG structures not owned by this account: only draft/returned
          if (structure.status !== "draft" && structure.status !== "returned") {
            return { ok: false, message: "Only draft or returned structures can be deleted.", status: 400 };
          }
        }

        await query(`DELETE FROM smartgov.gov_structures WHERE id = $1`, [req.params.id]);

        return { ok: true, data: { ok: true } };
      } catch {
        return { ok: false, message: "Failed to delete structure.", status: 500 };
      }
    });
  });

  // POST /api/structures/:id/submit - submit structure
  app.post("/api/structures/:id/submit", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { note } = body as { note?: string };

      try {
        const accessRow = await loadStructureRow(account.organizationId, req.params.id);
        if (!accessRow || !canWriteStructure(account, role, accessRow)) {
          return { ok: false, message: "You cannot modify this structure.", status: 403 };
        }
        const result = await callRpc<any>("submit_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_note: note || "",
        });

        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to submit structure.",
            status: 400,
          };
        }

        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to submit structure.", status: 500 };
      }
    });
  });

  // POST /api/structures/:id/resubmit - resubmit structure
  app.post("/api/structures/:id/resubmit", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { note } = body as { note?: string };

      try {
        const accessRow = await loadStructureRow(account.organizationId, req.params.id);
        if (!accessRow || !canWriteStructure(account, role, accessRow)) {
          return { ok: false, message: "You cannot modify this structure.", status: 403 };
        }
        const result = await callRpc<any>("submit_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_note: note || "",
        });

        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to resubmit structure.",
            status: 400,
          };
        }

        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to resubmit structure.", status: 500 };
      }
    });
  });

  // POST /api/structures/:id/start-review - start review
  app.post("/api/structures/:id/start-review", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      try {
        // Mark structure as submitted if it's in draft/returned
        const accessRow = await loadStructureRow(account.organizationId, req.params.id);
        if (!accessRow || !canWriteStructure(account, role, accessRow)) {
          return { ok: false, message: "You cannot modify this structure.", status: 403 };
        }
        const result = await callRpc<any>("submit_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_note: "",
        });

        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to start review.",
            status: 400,
          };
        }

        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to start review.", status: 500 };
      }
    });
  });

  // POST /api/structures/:id/step - advance review step
  app.post("/api/structures/:id/step", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { step, checklist, comment } = body as { step: number; checklist?: unknown; comment?: string };

      try {
        if (!isUsgSideAccount(account, role)) {
          return { ok: false, message: "Only the university office can advance review steps.", status: 403 };
        }

        // Advance step - this is handled by review_structure with decision
        // For now, we'll mark the step as advanced by updating the structure
        // The actual step advancement is part of the review workflow
        const rows = await query(
          `UPDATE smartgov.gov_structures 
           SET updated_at = now()
           WHERE id = $1 AND organization_id = $2
           RETURNING id, status`,
          [req.params.id, account.organizationId],
        );

        if (rows.length === 0) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }

        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id, step } } };
      } catch {
        return { ok: false, message: "Failed to advance step.", status: 500 };
      }
    });
  });

  // POST /api/structures/:id/review - review structure
  app.post("/api/structures/:id/review", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { decision, comment, checklist } = body as {
        decision: "Approved" | "Revision Requested" | "Rejected";
        comment: string;
        checklist?: unknown;
      };

      if (!decision) {
        return { ok: false, message: "Decision is required.", status: 400 };
      }
      if (!isUsgSideAccount(account, role)) {
        return { ok: false, message: "Only the university office can review structures.", status: 403 };
      }

      try {
        const result = await callRpc<any>("review_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_decision: decision.toLowerCase(),
          p_remark: comment || "",
        });

        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to review structure.",
            status: 400,
          };
        }

        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id, status: decision } } };
      } catch {
        return { ok: false, message: "Failed to review structure.", status: 500 };
      }
    });
  });

  // POST /api/structures/:id/request-update - send an approved structure back
  // to the council for revision, with a reason they can see.
  app.post("/api/structures/:id/request-update", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { reason } = body as { reason?: string };
      const remark = String(reason ?? "").trim();

      if (!remark) {
        return { ok: false, message: "A reason is required to request an update.", status: 400 };
      }
      if (!isUsgSideAccount(account, role)) {
        return {
          ok: false,
          message: "Only the university office can request an update.",
          status: 403,
        };
      }

      try {
        const rows = await query(
          `SELECT s.id, s.status, s.created_by, s.author_kind, s.unit_id, gu.unit_type
             FROM smartgov.gov_structures s
             LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
            WHERE s.id = $1 AND s.organization_id = $2`,
          [req.params.id, account.organizationId],
        );

        if (rows.length === 0) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }

        const structure = rows[0];
        if (isUsgStructureRow(structure)) {
          return {
            ok: false,
            message: "Edit the USG structure directly instead of requesting an update.",
            status: 400,
          };
        }
        if (String(structure.status ?? "").toLowerCase() !== "approved") {
          return {
            ok: false,
            message: "Only an approved structure can be sent back for an update.",
            status: 400,
          };
        }
        if (structure.created_by === account.id) {
          return {
            ok: false,
            message: "You cannot request an update on your own submission.",
            status: 400,
          };
        }

        try {
          await query(
            `UPDATE smartgov.gov_structures
                SET status = 'returned',
                    decided_by = $3,
                    decided_at = now(),
                    decision_remark = left($4, 2000),
                    updated_at = now()
              WHERE id = $1 AND organization_id = $2 AND status = 'approved'`,
            [req.params.id, account.organizationId, account.id, remark],
          );
        } catch (error: any) {
          if (error?.code === "23505") {
            return {
              ok: false,
              message:
                "This council already has another structure in progress. Resolve or delete that one first.",
              status: 400,
            };
          }
          throw error;
        }

        const updated = await readStructure(account.organizationId, req.params.id);
        return {
          ok: true,
          data: {
            structure: updated ?? { id: req.params.id, status: "Revision Requested" },
          },
        };
      } catch (error) {
        console.error("[structure request-update] error:", error);
        return { ok: false, message: "Failed to request an update.", status: 500 };
      }
    });
  });

  // POST /api/structures/:id/undo - undo decision
  app.post("/api/structures/:id/undo", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody(req);
      const { reason } = body as { reason?: string };

      try {
        if (!isUsgSideAccount(account, role)) {
          return { ok: false, message: "Only the university office can undo a decision.", status: 403 };
        }

        // Reset structure to draft status
        const rows = await query(
          `UPDATE smartgov.gov_structures 
           SET status = 'draft', decision_remark = null, decided_by = null, decided_at = null,
               updated_at = now()
           WHERE id = $1 AND organization_id = $2 AND status IN ('submitted', 'returned', 'rejected', 'approved')
           RETURNING id`,
          [req.params.id, account.organizationId],
        );

        if (rows.length === 0) {
          return { ok: false, message: "Structure not found or cannot be undone.", status: 404 };
        }

        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to undo decision.", status: 500 };
      }
    });
  });
}

// ==================== REQUIREMENTS ====================
export function registerRequirementsRoute(app: Express): void {
  app.get("/api/requirements", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      // Requirements come from task requirements
      try {
        const res2 = await callRpc<RpcResult & { requirements?: any[] }>("list_requirements", {
          p_session_token: token,
        });
        const reqs = Array.isArray(res2.requirements) ? res2.requirements : [];
        return {
          ok: true,
          data: {
            requirements: reqs.map((r: any) => ({
              id: r.id,
              councilId: r.unitId || account.unitId || "",
              title: r.title || "Untitled Requirement",
              docType: r.doc_type || "General Requirement",
              description: r.description || "",
              deadline: r.due_date || new Date().toISOString().slice(0, 10),
              assignedCouncilIds: [r.unitId || account.unitId || ""],
              tiles: r.tiles || [],
              relatedEventId: r.related_event_id || undefined,
              relatedEventTitle: r.related_event_title || undefined,
              issuedByName: r.issued_by_name || "System",
              councilsStatus: [],
            })),
          },
        };
      } catch {
        return { ok: true, data: { requirements: [] } };
      }
    });
  });
}

// ==================== USERS ====================
export function registerUsersRoute(app: Express): void {
  app.get("/api/users", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const isUsg = account.accountKind !== "lsg";
      try {
        const res2 = await callRpc<RpcResult & { users?: any[] }>("list_users", {
          p_session_token: token,
        });
        const users = Array.isArray(res2.users) ? res2.users : [];
        const scoped = isUsg ? users : users.filter((u: any) => u.unitId === account.unitId);
        return {
          ok: true,
          data: {
            users: scoped.map((u: any) => ({
              id: u.id,
              authUserId: u.auth_user_id || undefined,
              councilId: u.unitId || account.unitId || "",
              name: u.account_name || u.name || "Unknown",
              email: u.account_email || u.email || "",
              role: u.account_kind === "usg" ? "usg_president" : "lsg_president",
              title: u.title || "Council General Account",
              active: Boolean(u.is_active),
              verificationStatus: u.verification_status || "verified",
              verifiedBy: u.verified_by || undefined,
              verifiedAt: u.verified_at || undefined,
              rejectionReason: u.rejection_reason || undefined,
              createdBy: u.created_by || "",
              createdAt: u.created_at || new Date().toISOString(),
              updatedAt: u.updated_at || new Date().toISOString(),
            })),
          },
        };
      } catch {
        return { ok: true, data: { users: [] } };
      }
    });
  });

  app.post("/api/users/:id/verify", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const { decision, reason } = req.body || {};
      try {
        const res2 = await callRpc<RpcResult>("verify_user", {
          p_session_token: token,
          p_user_id: req.params.id,
          p_decision: decision,
          p_reason: reason || "",
        });
        if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 400 };
        return { ok: true, data: { user: { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Verification failed.", status: 400 };
      }
    });
  });
}

// ==================== INVITES ====================
export function registerInvitesRoute(app: Express): void {
  app.get("/api/invites", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const res2 = await callRpc<RpcResult & { invites?: any[] }>("list_invites", {
          p_session_token: token,
        });
        if (!res2.ok) {
          return { ok: false, message: messageFor(res2.reason), status: 400 };
        }
        return { ok: true, data: { invites: res2.invites ?? [] } };
      } catch {
        return { ok: false, message: "Failed to load invitations.", status: 500 };
      }
    });
  });
}

// ==================== REGISTER ALL ====================
export function registerCompatRoutes(app: Express): void {
  registerHealthRoute(app);
  registerSubmissionsRoute(app);
  registerAlertsRoute(app);
  registerComplianceRoute(app);
  registerAuditRoute(app);
  registerDocumentsRoute(app);
  registerStructureRoutes(app);
  registerRequirementsRoute(app);
  registerUsersRoute(app);
  registerInvitesRoute(app);
}

// ==================== HELPERS ====================

function normalizeSubmission(task: any, account: any): any {
  return {
    id: task.id,
    councilId: task.unitId || account.unitId || "",
    refCode: task.ref_code || `SG-${(task.id || "").slice(0, 8).toUpperCase()}`,
    title: task.title || task.details || "Untitled Submission",
    docType: task.doc_type || "General Requirement",
    status: task.status || "Draft",
    submitterName: task.submitted_by || account.displayName || "Unknown",
    relatedEvent: task.related_event || "",
    eventId: task.related_event_id || undefined,
    requirementId: task.requirement_id || undefined,
    customSlots: task.custom_slots || [],
    amountRequested: task.amount_requested || 0,
    linkedResolutionRef: task.linked_resolution_ref || undefined,
    description: task.details || "",
    assignedReviewerId: task.assigned_reviewer_id || undefined,
    assignedReviewerName: task.assigned_reviewer_name || undefined,
    reviewerComment: task.reviewer_comment || "",
    enteredVerificationAt: task.entered_verification_at || undefined,
    submittedAt: task.submitted_at || task.created_at || undefined,
    decidedAt: task.decided_at || undefined,
    reviewStep: task.review_step || 1,
    reviewStartedAt: task.review_started_at || undefined,
    stepEnteredAt: task.step_entered_at || undefined,
    declinedAtStep: task.declined_at_step || undefined,
    decidedByName: task.decided_by_name || undefined,
    checklist: task.checklist || [],
    timeline: task.timeline || [],
    createdBy: task.created_by || account.id || "",
    createdAt: task.created_at || new Date().toISOString(),
    updatedAt: task.updated_at || new Date().toISOString(),
  };
}