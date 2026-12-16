const allowedOriginRaw = Deno.env.get("ALLOWED_ORIGIN") ?? "*";

export function buildCorsHeaders(req?: Request): Record<string, string> {
  const reqOrigin = req?.headers.get("origin") ?? "";
  let allowOrigin = "*";

  if (allowedOriginRaw !== "*") {
    const allowedList = allowedOriginRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    allowOrigin = allowedList.includes(reqOrigin)
      ? reqOrigin
      : (allowedList[0] ?? "*");
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Vary": "Origin",
  };
}

export function handleCorsPreflight(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: buildCorsHeaders(req) });
  }
  return null;
}

export function jsonResponse(
  req: Request,
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  req: Request,
  message: string,
  status = 400,
  code?: string,
): Response {
  return jsonResponse(req, { error: message, code: code ?? null }, status);
}
