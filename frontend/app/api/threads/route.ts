import { connection } from "next/server";
import { createThread, getOwner, listThreads } from "@/lib/db";
import { handle } from "@/lib/http";

// GET /api/threads: this browser's chats, newest first
export const GET = handle(async () => {
  await connection();
  return Response.json(await listThreads(await getOwner()));
});

// POST /api/threads: start a chat
export const POST = handle(async () => {
  return Response.json(await createThread(await getOwner()), { status: 201 });
});
