import { connection } from "next/server";
import { apiUrl } from "@/lib/api";
import { readSessionToken } from "@/lib/session";

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

/**
 * Same-origin SSE proxy. The browser talks to this route so the httpOnly
 * `gac_session` token is attached as `Authorization: Bearer` on the server
 * and never exposed to page scripts.
 */
export const GET = async (request: Request) => {
  await connection();
  const token = await readSessionToken();
  if (!token) {
    return new Response("Unauthorized", { status: 401 });
  }

  const correlationId =
    request.headers.get("x-correlation-id")?.trim() || crypto.randomUUID();

  const upstream = await fetch(apiUrl("/accounts/me/events"), {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "text/event-stream",
      "x-correlation-id": correlationId,
    },
    cache: "no-store",
    signal: request.signal,
  });

  if (!upstream.ok || !upstream.body) {
    return new Response(upstream.statusText || "Upstream error", {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const body = upstream.body;
  request.signal.addEventListener(
    "abort",
    () => {
      void body.cancel().catch(() => undefined);
    },
    { once: true },
  );

  return new Response(body, {
    status: 200,
    headers: {
      ...SSE_HEADERS,
      "x-correlation-id":
        upstream.headers.get("x-correlation-id") ?? correlationId,
    },
  });
};
