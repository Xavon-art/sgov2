import express, { type Express } from "express";
import { authedHandler, readBody } from "./routes.compat";
import { query } from "@/lib/auth/rpc";

const UMBRELLA_SUBJECT = "usg-umbrella";

function dmSubject(a: string, b: string): string {
  const [x, y] = [a, b].sort();
  return `dm:${x}:${y}`;
}

/** Reads a JSON body whether or not a global parser already consumed it. */
async function readJsonBody(req: any): Promise<any> {
  return readBody(req);
}

async function findConversation(orgId: string, subject: string): Promise<string | null> {
  const rows = await query(
    `select id from smartgov.conversations
      where organization_id = $1 and subject = $2 limit 1`,
    [orgId, subject],
  );
  return rows[0]?.id ?? null;
}

async function ensureConversation(orgId: string, subject: string, by: string): Promise<string> {
  const existing = await findConversation(orgId, subject);
  if (existing) return existing;
  try {
    await query(
      `insert into smartgov.conversations (organization_id, subject, created_by)
       select $1, $2, $3
        where not exists (
          select 1 from smartgov.conversations where organization_id = $1 and subject = $2
        )`,
      [orgId, subject, by],
    );
  } catch {
    // A concurrent request created the same conversation first; re-read below.
  }
  const created = await findConversation(orgId, subject);
  if (!created) throw new Error("conversation could not be created");
  return created;
}

async function ensureParticipant(conversationId: string, accountId: string): Promise<void> {
  await query(
    `insert into smartgov.conversation_participants (conversation_id, account_id)
     values ($1, $2)
     on conflict (conversation_id, account_id) do update set deleted_at = null`,
    [conversationId, accountId],
  );
}

async function markRead(conversationId: string, accountId: string): Promise<void> {
  await query(
    `update smartgov.conversation_participants
        set last_read_at = now()
      where conversation_id = $1 and account_id = $2`,
    [conversationId, accountId],
  );
}

/** Adds unread counts and the last message to each thread. */
async function withActivity(threads: any[], accountId: string): Promise<any[]> {
  const ids = threads.map((t) => t.conversationId).filter(Boolean);
  if (ids.length === 0) return threads.map((t) => ({ ...t, unreadCount: 0, lastMessage: null }));

  const unreadRows = await query(
    `select m.conversation_id, count(*)::int as unread
       from smartgov.messages m
       join smartgov.conversation_participants cp
         on cp.conversation_id = m.conversation_id and cp.account_id = $2
      where m.conversation_id = any($1::uuid[])
        and m.sender_id <> $2 and m.unsent_at is null
        and (cp.last_read_at is null or m.created_at > cp.last_read_at)
      group by m.conversation_id`,
    [ids, accountId],
  );
  const lastRows = await query(
    `select distinct on (m.conversation_id) m.conversation_id, m.body, m.created_at, a.display_name as sender_name
       from smartgov.messages m
       join smartgov.accounts a on a.id = m.sender_id
      where m.conversation_id = any($1::uuid[]) and m.unsent_at is null
      order by m.conversation_id, m.created_at desc`,
    [ids],
  );
  const unread = new Map(unreadRows.map((r: any) => [r.conversation_id, r.unread]));
  const last = new Map(lastRows.map((r: any) => [r.conversation_id, r]));

  return threads.map((t) => {
    const row: any = last.get(t.conversationId);
    return {
      ...t,
      unreadCount: unread.get(t.conversationId) ?? 0,
      lastMessage: row ? { senderName: row.sender_name, text: row.body, createdAt: row.created_at } : null,
    };
  });
}

type Resolved = { conversationId: string; title: string; subtitle: string; kind: "channel" | "dm" };

/** Resolves a thread key ("channel:usg-umbrella" or "dm:<accountId>") for the caller. */
async function resolveThread(
  key: string,
  orgId: string,
  accountId: string,
  accountKind: string,
): Promise<Resolved | null> {
  if (key === "channel:usg-umbrella") {
    const conversationId = await ensureConversation(orgId, UMBRELLA_SUBJECT, accountId);
    await query(
      `insert into smartgov.conversation_participants (conversation_id, account_id)
       select $1, a.id from smartgov.accounts a
        where a.organization_id = $2 and a.status = 'active'
       on conflict (conversation_id, account_id) do update set deleted_at = null`,
      [conversationId, orgId],
    );
    return {
      conversationId,
      title: "USG Umbrella",
      subtitle: "All USG and LSG officers",
      kind: "channel",
    };
  }

  if (!key.startsWith("dm:")) return null;
  const otherId = key.slice(3);
  if (!otherId) return null;

  const members = await query(
    `select a.id, a.email, a.display_name,
            coalesce(nullif(gu.address, ''), gu.name, o.campus_name, 'University Student Government') as location
       from smartgov.accounts a
       left join public.governance_units gu on gu.id = a.unit_id
       join public.organizations o on o.id = a.organization_id
      where a.id = $1 and a.organization_id = $2 and a.status = 'active'
        and (a.account_kind = 'lsg' or $3 = 'lsg')
      limit 1`,
    [otherId, orgId, accountKind],
  );
  const member = members[0];
  if (!member) return null;

  const conversationId = await ensureConversation(orgId, dmSubject(accountId, otherId), accountId);
  await ensureParticipant(conversationId, accountId);
  await ensureParticipant(conversationId, otherId);

  return {
    conversationId,
    title: member.display_name || member.email,
    subtitle: `${member.location} · ${member.email}`,
    kind: "dm",
  };
}

async function toggleReaction(mid: string, aid: string, reaction: string): Promise<any[]> {
  // One reaction per user per message. Picking a different icon replaces the
  // previous one; picking the same icon again removes it.
  const existing = await query(
    `select reaction from smartgov.message_reactions where message_id=$1 and account_id=$2 limit 1`,
    [mid, aid],
  );
  if (existing[0]?.reaction === reaction) {
    await query(
      `delete from smartgov.message_reactions where message_id=$1 and account_id=$2`,
      [mid, aid],
    );
  } else {
    await query(
      `insert into smartgov.message_reactions (message_id, account_id, reaction)
       values ($1,$2,$3)
       on conflict (message_id, account_id)
       do update set reaction = excluded.reaction, created_at = now()`,
      [mid, aid, reaction],
    );
  }
  const rows = await query(
    `select jsonb_agg(jsonb_build_object('emoji', reaction, 'userId', account_id)) as reactions from smartgov.message_reactions where message_id=$1`,
    [mid],
  );
  return rows[0]?.reactions ?? [];
}

export function registerInboxRoutes(app: Express): void {
  app.use("/api/inbox", express.json({ limit: "1mb" }));

  app.get("/api/inbox/overview", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const orgId = account.organizationId as string | null;
      if (!orgId) return { ok: false, message: "No organization.", status: 400 };

      const umbrellaId = await ensureConversation(orgId, UMBRELLA_SUBJECT, account.id);
      await query(
        `insert into smartgov.conversation_participants (conversation_id, account_id)
         select $1, a.id from smartgov.accounts a
          where a.organization_id = $2 and a.status = 'active'
         on conflict (conversation_id, account_id) do update set deleted_at = null`,
        [umbrellaId, orgId],
      );

      const members = await query(
        `select a.id, a.email, a.display_name,
                coalesce(nullif(gu.address, ''), gu.name, o.campus_name, 'University Student Government') as location
           from smartgov.accounts a
           left join public.governance_units gu on gu.id = a.unit_id
           join public.organizations o on o.id = a.organization_id
          where a.organization_id = $1 and a.status = 'active' and a.id <> $2
            and (a.account_kind = 'lsg' or $3 = 'lsg')
          order by a.display_name nulls last, a.email`,
        [orgId, account.id, account.accountKind],
      );

      const conversations: Array<{ id: string; title: string; subtitle: string; kind: "channel" | "dm"; conversationId?: string }> = [
        { id: "channel:usg-umbrella", title: "USG Umbrella", subtitle: "All USG and LSG officers", kind: "channel", conversationId: umbrellaId },
      ];
      for (const member of members) {
        const dmId = await findConversation(orgId, dmSubject(account.id, member.id));
        conversations.push({
          id: `dm:${member.id}`,
          title: member.display_name || member.email,
          subtitle: `${member.location} · ${member.email}`,
          kind: "dm",
          conversationId: dmId ?? undefined,
        });
      }

      return { ok: true, data: { members, threads: await withActivity(conversations, account.id) } };
    });
  });

  app.get("/api/inbox/threads/:key/messages", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const orgId = account.organizationId as string | null;
      if (!orgId) return { ok: false, message: "No organization.", status: 400 };
      const thread = await resolveThread(String(req.params.key), orgId, account.id, account.accountKind);
      if (!thread) return { ok: false, message: "Conversation not found.", status: 404 };
      await markRead(thread.conversationId, account.id);
      const rows = await query(
        `select m.id, m.sender_id, a.display_name as sender_name, m.body, m.created_at, m.unsent_at,
                coalesce((
                  select jsonb_agg(jsonb_build_object('emoji', r.reaction, 'userId', r.account_id))
                    from smartgov.message_reactions r
                   where r.message_id = m.id
                ), '[]'::jsonb) as reactions
           from smartgov.messages m
           join smartgov.accounts a on a.id = m.sender_id
          where m.conversation_id = $1
          order by m.created_at asc
          limit 300`,
        [thread.conversationId],
      );
      const messages = rows.map((r: any) => ({
        id: r.id,
        senderId: r.sender_id,
        senderName: r.sender_name,
        text: r.unsent_at ? "" : r.body,
        createdAt: r.created_at,
        readBy: [],
        reactions: Array.isArray(r.reactions) ? r.reactions : [],
        unsent: Boolean(r.unsent_at),
      }));
      return { ok: true, data: { messages } };
    });
  });

  app.post("/api/inbox/threads/:key/messages", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const orgId = account.organizationId as string | null;
      if (!orgId) return { ok: false, message: "No organization.", status: 400 };
      const body = await readJsonBody(req);
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) return { ok: false, message: "Write something before sending.", status: 400 };
      if (text.length > 4000) return { ok: false, message: "That message is too long.", status: 400 };
      const thread = await resolveThread(String(req.params.key), orgId, account.id, account.accountKind);
      if (!thread) return { ok: false, message: "Conversation not found.", status: 404 };
      const rows = await query(
        `insert into smartgov.messages (conversation_id, sender_id, body)
         values ($1, $2, $3) returning id, created_at`,
        [thread.conversationId, account.id, text],
      );
      await query(`update smartgov.conversations set updated_at = now() where id = $1`, [thread.conversationId]);
      return { ok: true, data: { message: { id: rows[0].id, createdAt: rows[0].created_at } } };
    });
  });

  app.post("/api/inbox/messages/:id/reactions", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const body = await readJsonBody(req);
      const reaction = String(body.reaction ?? "").trim().slice(0, 24);
      if (!reaction) return { ok: false, message: "Choose a reaction.", status: 400 };
      const id = String(req.params.id);
      const ok = await query(
        `select 1 from smartgov.messages m join smartgov.conversation_participants cp on cp.conversation_id=m.conversation_id where m.id=$1 and cp.account_id=$2 limit 1`,
        [id, account.id],
      );
      if (!ok[0]) return { ok: false, message: "Conversation not found.", status: 404 };
      return { ok: true, data: { reactions: await toggleReaction(id, account.id, reaction) } };
    });
  });

  app.post("/api/inbox/messages/:id/unsent", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const rows = await query(
        `update smartgov.messages set unsent_at = now()
          where id = $1 and sender_id = $2 returning id`,
        [String(req.params.id), account.id],
      );
      if (!rows[0]) return { ok: false, message: "Only the sender can unsend a message.", status: 403 };
      return { ok: true, data: {} };
    });
  });
}
