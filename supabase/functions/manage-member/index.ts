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

    const action = String(body?.action ?? "update_member").trim();
    const companyId = String(body?.companyId ?? "").trim();

    if (!companyId) {
      throw new HttpError(400, "معرف الشركة مطلوب.", "VALIDATION_ERROR");
    }

    if (action === "revoke_invitation") {
      const invitationId = String(body?.invitationId ?? "").trim();
      if (!invitationId) {
        throw new HttpError(400, "معرف الدعوة مطلوب.", "VALIDATION_ERROR");
      }

      const { data, error } = await supabaseAdmin.rpc("rpc_revoke_invitation", {
        p_actor_user_id: user.id,
        p_company_id: companyId,
        p_invitation_id: invitationId,
      });
      if (error) throw mapPgError(error);
      return jsonResponse(req, data, 200);
    }

    const membershipId = String(body?.membershipId ?? "").trim();
    const newRole = body?.role ? String(body.role).trim().toLowerCase() : null;
    const newStatus = body?.status ? String(body.status).trim().toLowerCase() : null;

    if (!membershipId || (!newRole && !newStatus)) {
      throw new HttpError(400, "بيانات تحديث العضوية غير مكتملة.", "VALIDATION_ERROR");
    }

    const { data, error } = await supabaseAdmin.rpc("rpc_manage_member", {
      p_actor_user_id: user.id,
      p_company_id: companyId,
      p_membership_id: membershipId,
      p_new_role: newRole,
      p_new_status: newStatus,
    });
    if (error) throw mapPgError(error);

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
