import { handleCorsPreflight, jsonResponse, errorResponse } from "../_shared/cors.ts";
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

    const codeId = body?.codeId ? String(body.codeId).trim() : null;
    const batchId = body?.batchId ? String(body.batchId).trim() : null;

    if (!codeId && !batchId) {
      throw new HttpError(400, "يجب تحديد معرف الرمز أو معرف الدفعة.", "VALIDATION_ERROR");
    }

    const { data, error } = await supabaseAdmin.rpc("rpc_revoke_code", {
      p_actor_user_id: user.id,
      p_code_id: codeId,
      p_batch_id: batchId,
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
