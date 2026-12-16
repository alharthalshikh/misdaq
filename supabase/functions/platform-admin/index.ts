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
    const action = String(body?.action ?? "").trim();

    if (action === "overview") {
      const { data, error } = await supabaseAdmin.rpc("rpc_admin_get_overview", {
        p_actor_user_id: user.id,
      });
      if (error) throw mapPgError(error);
      return jsonResponse(req, data, 200);
    }

    if (action === "list_companies") {
      const { data, error } = await supabaseAdmin.rpc("rpc_admin_list_companies", {
        p_actor_user_id: user.id,
      });
      if (error) throw mapPgError(error);
      return jsonResponse(req, data, 200);
    }

    if (action === "set_company_status") {
      const companyId = String(body?.companyId ?? "").trim();
      const status = String(body?.status ?? "").trim().toLowerCase();
      if (!companyId || !["active", "suspended", "pending"].includes(status)) {
        throw new HttpError(400, "معرف الشركة والحالة الصالحة مطلوبان.", "VALIDATION_ERROR");
      }

      const { data, error } = await supabaseAdmin.rpc("rpc_admin_set_company_status", {
        p_actor_user_id: user.id,
        p_company_id: companyId,
        p_status: status,
      });
      if (error) throw mapPgError(error);
      return jsonResponse(req, data, 200);
    }

    if (action === "delete_company") {
      const companyId = String(body?.companyId ?? "").trim();
      if (!companyId) {
        throw new HttpError(400, "معرف الشركة مطلوب للحذف.", "VALIDATION_ERROR");
      }

      const { data, error } = await supabaseAdmin.rpc("rpc_admin_delete_company", {
        p_actor_user_id: user.id,
        p_company_id: companyId,
      });
      if (error) throw mapPgError(error);
      return jsonResponse(req, data, 200);
    }

    if (action === "list_users") {
      const { data, error } = await supabaseAdmin.rpc("rpc_admin_list_users", {
        p_actor_user_id: user.id,
      });
      if (error) throw mapPgError(error);
      return jsonResponse(req, data, 200);
    }

    if (action === "set_user_status") {
      const targetUserId = String(body?.userId ?? "").trim();
      const status = String(body?.status ?? "").trim().toLowerCase();
      if (!targetUserId || !["active", "suspended"].includes(status)) {
        throw new HttpError(400, "معرف المستخدم والحالة الصالحة مطلوبان.", "VALIDATION_ERROR");
      }

      const { data, error } = await supabaseAdmin.rpc("rpc_admin_set_user_status", {
        p_actor_user_id: user.id,
        p_target_user_id: targetUserId,
        p_status: status,
      });
      if (error) throw mapPgError(error);
      return jsonResponse(req, data, 200);
    }

    throw new HttpError(400, `إجراء غير معروف: ${action}`, "INVALID_ACTION");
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
