// Chat history storage: Neon Postgres, schema shakespeare_chat (created by npm run db:migrate).
// DATABASE_URL is Neon's pooled connection string; it comes from .env.local locally and from
// the Vercel project's environment variables when deployed.
import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { cookies } from "next/headers";
import { Pool } from "pg";
import { OWNER_COOKIE, isUuid, ownerCookieOptions } from "@/lib/owner";

export type Thread = { id: string; title: string; created_at: number; updated_at: number };
export type StoredMessage = { id: string; role: "user" | "assistant"; content: string; created_at: number };

let pool: Pool | null = null;

function db(): Pool {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Add Neon's pooled connection string to .env.local or to Vercel.");
  }
  pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000 });
  // On Vercel Fluid compute, closes idle connections before the instance is suspended.
  attachDatabasePool(pool);
  return pool;
}

// There are no accounts: each browser gets a random ID in a cookie (set by proxy.ts on its
// first request) and sees only its own chats.
export async function getOwner(): Promise<string> {
  const store = await cookies();
  const existing = store.get(OWNER_COOKIE)?.value;
  if (isUuid(existing)) return existing;
  // Fallback for requests proxy.ts didn't cover.
  const id = crypto.randomUUID();
  store.set(OWNER_COOKIE, id, ownerCookieOptions);
  return id;
}

/** Thread and message IDs are UUIDs; anything else can't exist, so skip the query. */
export const isId = (id: string) => isUuid(id);

// Times are returned as Unix seconds, as the frontend expects.
const THREAD_COLUMNS = `id, title,
  extract(epoch FROM created_at)::float8 AS created_at,
  extract(epoch FROM updated_at)::float8 AS updated_at`;

export async function listThreads(owner: string): Promise<Thread[]> {
  const { rows } = await db().query<Thread>(
    `SELECT ${THREAD_COLUMNS} FROM shakespeare_chat.threads WHERE owner = $1 ORDER BY updated_at DESC LIMIT 500`,
    [owner],
  );
  return rows;
}

export async function getThread(owner: string, id: string): Promise<Thread | null> {
  if (!isId(id)) return null;
  const { rows } = await db().query<Thread>(
    `SELECT ${THREAD_COLUMNS} FROM shakespeare_chat.threads WHERE id = $1 AND owner = $2`,
    [id, owner],
  );
  return rows[0] ?? null;
}

export async function createThread(owner: string, title = "New chat"): Promise<Thread> {
  const { rows } = await db().query<Thread>(
    `INSERT INTO shakespeare_chat.threads (owner, title) VALUES ($1, $2) RETURNING ${THREAD_COLUMNS}`,
    [owner, title],
  );
  return rows[0];
}

export async function renameThread(owner: string, id: string, title: string): Promise<Thread | null> {
  if (!isId(id)) return null;
  const { rows } = await db().query<Thread>(
    `UPDATE shakespeare_chat.threads SET title = $1 WHERE id = $2 AND owner = $3 RETURNING ${THREAD_COLUMNS}`,
    [title, id, owner],
  );
  return rows[0] ?? null;
}

/** Deletes a chat; its messages go with it (ON DELETE CASCADE). */
export async function deleteThread(owner: string, id: string): Promise<boolean> {
  if (!isId(id)) return false;
  const { rowCount } = await db().query(
    "DELETE FROM shakespeare_chat.threads WHERE id = $1 AND owner = $2",
    [id, owner],
  );
  return (rowCount ?? 0) > 0;
}

export async function listMessages(threadId: string): Promise<StoredMessage[]> {
  const { rows } = await db().query<StoredMessage>(
    `SELECT id, role, content, extract(epoch FROM created_at)::float8 AS created_at
       FROM shakespeare_chat.messages WHERE thread_id = $1 ORDER BY created_at`,
    [threadId],
  );
  return rows;
}

/** Adds a message. The first user message also names a chat still called "New chat". */
export async function addMessage(
  thread: Thread,
  role: "user" | "assistant",
  content: string,
): Promise<StoredMessage> {
  const title = content.split(/\s+/).join(" ").trim().slice(0, 40) || "New chat";
  // One statement, so the message and the chat's timestamp and title change together.
  const { rows } = await db().query<StoredMessage>(
    `WITH inserted AS (
       INSERT INTO shakespeare_chat.messages (thread_id, role, content) VALUES ($1, $2, $3)
       RETURNING id, role, content, created_at
     ), touched AS (
       UPDATE shakespeare_chat.threads
          SET updated_at = (SELECT created_at FROM inserted),
              title = CASE WHEN $2 = 'user' AND title = 'New chat' THEN $4 ELSE title END
        WHERE id = $1
     )
     SELECT id, role, content, extract(epoch FROM created_at)::float8 AS created_at FROM inserted`,
    [thread.id, role, content, title],
  );
  return rows[0];
}
