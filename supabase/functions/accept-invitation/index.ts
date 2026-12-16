import { handleCorsPreflight, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { hexToPgBytea, sha256Hex } from "../_shared/crypto.ts";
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

    const inviteToken = body?.inviteToken ? String(body.inviteToken).trim() : null;
    const invitationId = body?.invitationId ? String(body.invitationId).trim() : null;

    if (!inviteToken && !invitationId) {
      throw new HttpError(400, "رمز الدعوة أو معرف الدعوة مطلوب.", "VALIDATION_ERROR");
    }
    if (!user.email) {
      throw new HttpError(400, "حساب المستخدم لا يحتوي على بريد إلكتروني.", "VALIDATION_ERROR");
    }

    const tokenHashPg = inviteToken
      ? hexToPgBytea(await sha256Hex(inviteToken))
      : null;

    const { data, error } = await supabaseAdmin.rpc("rpc_accept_invitation", {
      p_actor_user_id: user.id,
      p_actor_email: user.email,
      p_token_hash: tokenHashPg,
      p_invitation_id: invitationId,
      p_email_verified: Boolean(user.email_confirmed_at),
    });

    if (error) {
      throw mapPgError(error);
    }

    return jsonResponse(req, data, 200);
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
