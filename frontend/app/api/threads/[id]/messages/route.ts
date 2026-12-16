import { connection } from "next/server";
import { addMessage, getOwner, getThread, listMessages } from "@/lib/db";
import { HttpError, handle, readJson } from "@/lib/http";

const MAX_CONTENT = 20_000;

async function ownThread(id: string) {
  const thread = await getThread(await getOwner(), id);
  if (!thread) throw new HttpError(404, "Chat not found");
  return thread;
}

// GET /api/threads/:id/messages: oldest first
export const GET = handle(async (_request: Request, ctx: RouteContext<"/api/threads/[id]/messages">) => {
  await connection();
  const thread = await ownThread((await ctx.params).id);
  return Response.json(await listMessages(thread.id));
});

// POST /api/threads/:id/messages  {role, content}
export const POST = handle(async (request: Request, ctx: RouteContext<"/api/threads/[id]/messages">) => {
  const thread = await ownThread((await ctx.params).id);
  const body = await readJson(request);
  if (body.role !== "user" && body.role !== "assistant") throw new HttpError(400, "role must be user or assistant");
  if (typeof body.content !== "string" || !body.content || body.content.length > MAX_CONTENT) {
    throw new HttpError(400, `content must be 1 to ${MAX_CONTENT} characters`);
  }
  return Response.json(await addMessage(thread, body.role, body.content), { status: 201 });
});
