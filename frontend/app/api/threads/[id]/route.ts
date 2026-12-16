import { deleteThread, getOwner, renameThread } from "@/lib/db";
import { HttpError, handle, readJson } from "@/lib/http";

// PATCH /api/threads/:id  {title}
export const PATCH = handle(async (request: Request, ctx: RouteContext<"/api/threads/[id]">) => {
  const { id } = await ctx.params;
  const body = await readJson(request);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 200) throw new HttpError(400, "Title must be 1 to 200 characters.");
  const thread = await renameThread(await getOwner(), id, title);
  if (!thread) throw new HttpError(404, "Chat not found");
  return Response.json(thread);
});

// DELETE /api/threads/:id: delete a chat and its messages
export const DELETE = handle(async (_request: Request, ctx: RouteContext<"/api/threads/[id]">) => {
  const { id } = await ctx.params;
  if (!(await deleteThread(await getOwner(), id))) throw new HttpError(404, "Chat not found");
  return Response.json({ deleted: id });
});
