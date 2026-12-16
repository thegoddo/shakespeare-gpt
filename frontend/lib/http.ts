// Small helpers for the API route handlers: JSON errors as {detail}, like the old Python server.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ detail: e.message }, { status: e.status });
      // Let Next.js handle its own control-flow errors (e.g. during prerendering).
      if (e && typeof e === "object" && "digest" in e) throw e;
      console.error(e);
      return Response.json({ detail: "The chat history database isn't responding." }, { status: 500 });
    }
  };
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {}
  throw new HttpError(400, "Expected a JSON object");
}
