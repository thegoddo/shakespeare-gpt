// Gives each browser its chat-history ID on its first request, usually the page itself.
// Without this, a new visitor's first API calls could run in parallel, each without the cookie,
// and each would be given a different ID: a chat created under one would then be "not found".
import { NextResponse, type NextRequest } from "next/server";
import { OWNER_COOKIE, isUuid, ownerCookieOptions } from "@/lib/owner";

export function proxy(request: NextRequest) {
  if (isUuid(request.cookies.get(OWNER_COOKIE)?.value)) return NextResponse.next();

  const id = crypto.randomUUID();
  // Visible to this request's route handler (via cookies()) and saved by the browser for the next ones.
  request.cookies.set(OWNER_COOKIE, id);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set(OWNER_COOKIE, id, ownerCookieOptions);
  return response;
}

export const config = {
  matcher: ["/", "/api/:path*"],
};
