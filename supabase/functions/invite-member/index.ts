import { handleCorsPreflight, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { bytesToHex, hexToPgBytea, sha256Hex } from "../_shared/crypto.ts";
import { HttpError, mapPgError, requireAuthenticatedUser } from "../_shared/supabaseAdmin.ts";

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return errorResponse(req, "Method not allowed", 405, "METHOD_NOT_ALLOWED");
  }

  try {
    const { supabaseAdmin, user } = await requireAuthenticatedUser(req);
    const body = await req.json();

    const companyId = String(body?.companyId ?? "").trim();
    const email = String(body?.email ?? "").trim().toLowerCase();
    const role = String(body?.role ?? "staff").trim().toLowerCase();
    const expiresDays = Math.min(Math.max(Number(body?.expiresDays ?? 7), 1), 30);

    if (!companyId || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, "معرف الشركة والبريد الإلكتروني الصالح مطلوبان.", "VALIDATION_ERROR");
    }
    if (!["admin", "manager", "staff"].includes(role)) {
      throw new HttpError(400, "الدور غير صالح للدعوة.", "VALIDATION_ERROR");
    }

    // Generate CSPRNG invitation secret; only SHA-256 digest is persisted in PostgreSQL
    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const inviteToken = bytesToHex(tokenBytes);
    const tokenHashHex = await sha256Hex(inviteToken);
    const expiresAt = new Date(Date.now() + expiresDays * 86400_000).toISOString();

    const { data, error } = await supabaseAdmin.rpc("rpc_invite_member", {
      p_actor_user_id: user.id,
      p_company_id: companyId,
      p_email: email,
      p_role: role,
      p_token_hash: hexToPgBytea(tokenHashHex),
      p_expires_at: expiresAt,
    });

    if (error) {
      throw mapPgError(error);
    }

    const baseUrl = Deno.env.get("FRONTEND_BASE_URL") ?? "http://localhost:5173";
    const invitePath = `/login?invite=${inviteToken}`;

    return jsonResponse(
      req,
      {
        invitation: data,
        inviteToken,
        invitePath,
        inviteUrl: `${baseUrl}${invitePath}`,
      },
      201,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(req, err.message, err.status, err.code);
    }
    return errorResponse(
      req,
      err instanceof Error ? err.message : "Internal server error",
      500,
      "INTERNAL_ERROR",
    );
  }
});
