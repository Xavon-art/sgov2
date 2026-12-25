const SESSION_RPCS = new Set([
  "account_workspace", "account_workspace_role", "list_dashboard", "unit_chart",
  "lsg_budget_dashboard", "list_notifications", "unread_notification_count",
  "my_profile", "get_my_profile", "get_my_palette", "save_my_palette",
  "get_dashboard_layout", "save_dashboard_layout", "get_tour_progress",
  "save_tour_progress", "consume_ai_quota", "consume_rate_limit",
  "mark_notification_read", "mark_all_notifications_read",
  "clear_notifications", "delete_notification", "resolve_account", "authenticate",
]);

function centralModule(fn: string): { module: string; write: boolean } | null {
  if (SESSION_RPCS.has(fn)) return null;
  const n = fn.toLowerCase();
  const write = /^(create|add|set|update|delete|decide|submit|approve|publish|review|drain|bulk|grant|revoke|send|post|record|confirm|mark|attach|close|cancel|assign|resend|reclaim|apply|clear|begin|complete|discard|edit|import|open|save|sync|toggle|withdraw|reject)_/.test(n);
  if (/budget|liquidation|pool_deposit|fund_allocation|usg_expense/.test(n)) return { module: "budget", write };
  if (/task|event|proposal|requirement|accomplishment|resolution|assignment/.test(n)) return { module: "submissions", write };
  if (/invite|unit|position|officer|roster|structure|permission|managed_account|org_profile/.test(n)) return { module: "org", write };
  if (/profile|palette|appearance|alert_settings|dashboard_preferences/.test(n)) return { module: "settings", write };
  return null;
}

type ScopeRow = { account_kind: string; account_scope: string; perms: string[] | null };

export async function assertCentralRpcPermission(
  query: <T = any>(sql: string, params: unknown[]) => Promise<{ rows: T[] }>,
  fn: string,
  args: Record<string, unknown>,
): Promise<void> {
  const scope = centralModule(fn);
  const token = args.p_session_token;
  if (!scope || typeof token !== "string" || !token) return;
  const { rows } = await query<ScopeRow>(
    `select a.account_kind::text as account_kind,
            a.account_scope::text as account_scope,
            coalesce(array_agg(ap.permission) filter (where ap.permission is not null), array[]::text[]) as perms
       from smartgov.sessions s
       join smartgov.accounts a on a.id = s.account_id
       left join smartgov.account_permissions ap
         on ap.account_id = a.id and ap.organization_id = a.organization_id
      where s.token_hash = smartgov.sha256($1) and s.expires_at > now()
      group by a.id`,
    [token],
  );
  const row = rows[0];
  if (!row || row.account_scope === "owner" || row.account_kind !== "central") return;
  const perms = new Set(row.perms || []);
  const required = scope.write ? scope.module + ".write" : scope.module + ".read";
  if (!perms.has(required)) {
    throw new Error("permission_denied:" + required);
  }
}
