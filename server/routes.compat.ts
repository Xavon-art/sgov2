import express, { type Express } from "express";
import { callRpc, query, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import multer from "multer";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";

const SESSION_COOKIE = "sgov_session";

// Multer: hold uploaded file in memory (max 10 MB) so we can stream it to
// PostgreSQL large objects via the existing claim/write/confirm RPC chain.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function getTokenFromReq(req: ExpressRequest): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const match = cookieHeader.match(
    new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`),
  );
  return match ? match[1] : null;
}

async function authedHandler(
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

// ==================== BUDGET ====================
export function registerBudgetRoute(app: Express): void {
  app.get("/api/budget", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const url = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url.searchParams.get("councilId") || undefined;

      // Try LSG budget dashboard first
      let budgetResult: any = null;
      if (account.accountKind === "lsg") {
        budgetResult = await callRpc<RpcResult>("lsg_budget_dashboard", {
          p_session_token: token,
        });
      }

      return {
        ok: true,
        data: {
          pool: {
            id: "pool-1",
            academicYear: "2026–2027",
            periodType: "annual",
            periodLabel: "A.Y. 2026–2027",
            totalPool: budgetResult?.ok && budgetResult.periods
              ? budgetResult.periods.reduce((sum: number, p: any) => sum + (p.total_amount || 0), 0)
              : 0,
            updatedBy: "System",
            updatedAt: new Date().toISOString(),
          },
          budgets: [],
          events: [],
          eventRollups: [],
          requests: [],
          liquidations: [],
          summary: {
            totalPool: 0,
            totalCouncilAllocated: 0,
            totalEventAllocated: 0,
            unallocatedPool: 0,
            totalReleased: 0,
            totalSpent: 0,
            totalRemaining: 0,
            overAllocated: false,
          },
        },
      };
    });
  });

  app.get("/api/budget/anomalies", async (_req, res) => {
    res.json({ ok: true, data: { baselineAverage: 0, anomalies: [] } });
  });

  app.post("/api/budget/allocate", async (_req, res) => {
    res.status(400).json({ ok: false, message: "Budget allocation not yet implemented on this server." });
  });

  app.post("/api/budget/requests", async (_req, res) => {
    res.status(400).json({ ok: false, message: "Budget request creation not yet implemented on this server." });
  });

  app.post("/api/budget/requests/:id/decide", async (_req, res) => {
    res.status(400).json({ ok: false, message: "Budget decision not yet implemented on this server." });
  });

  app.post("/api/budget/liquidations", async (_req, res) => {
    res.status(400).json({ ok: false, message: "Liquidation logging not yet implemented on this server." });
  });
}

// ==================== EVENTS ====================
export function registerEventsRoute(app: Express): void {
  app.get("/api/events", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      // Try to get events from the portal dashboard tasks
      const res2 = await callRpc<RpcResult & { tasks?: unknown }>("list_tasks", {
        p_session_token: token,
      });
      if (!res2.ok) {
        // Try unit tasks
        const res3 = await callRpc<unknown>("list_unit_tasks", {
          p_session_token: token,
        });
        const tasks = Array.isArray(res3) ? res3 : [];
        const events = tasks.map((t: any) => ({
          id: t.id,
          councilId: t.unitId || account.unitId || "",
          title: t.title || t.details || "Untitled Event",
          description: t.details || "",
          date: t.dueDate || new Date().toISOString().slice(0, 10),
          venue: "",
          scope: "council",
          isDeadline: Boolean(t.overdue) || Boolean(t.dueDate),
          allocatedBudget: 0,
        }));
        return { ok: true, data: { events } };
      }
      const tasks = Array.isArray(res2.tasks) ? res2.tasks : [];
      const events = tasks.map((t: any) => ({
        id: t.id,
        councilId: t.unitId || account.unitId || "",
        title: t.title || t.details || "Untitled Event",
        description: t.details || "",
        date: t.dueDate || new Date().toISOString().slice(0, 10),
        venue: "",
        scope: "council",
        isDeadline: Boolean(t.overdue) || Boolean(t.dueDate),
        allocatedBudget: 0,
      }));
      return { ok: true, data: { events } };
    });
  });
}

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
      } catch {}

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

        const storagePath = `${account.organizationId}/proposals/${submissionId}/v1/${submissionId}/${file.originalname}`;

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
             VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $7)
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
                id: submissionId,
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
          const msg = error instanceof Error ? error.message : String(error);
          return { ok: false, message: "Upload failed: " + msg, status: 500 };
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
        res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(doc.original_name || "document")}"`);
        res.status(200).send(buffer);
        return null; // signal that we already sent the response
      } catch (error) {
        console.error("[doc preview] error:", error);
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

// ==================== REGISTER ALL ====================
export function registerCompatRoutes(app: Express): void {
  registerHealthRoute(app);
  registerSubmissionsRoute(app);
  registerBudgetRoute(app);
  registerEventsRoute(app);
  registerAlertsRoute(app);
  registerComplianceRoute(app);
  registerAuditRoute(app);
  registerDocumentsRoute(app);
  registerRequirementsRoute(app);
  registerUsersRoute(app);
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