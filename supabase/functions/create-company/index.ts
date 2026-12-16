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

    const name = String(body?.name ?? "").trim();
    const rawSlug = String(body?.slug ?? "").trim().toLowerCase();
    const slug = rawSlug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

    if (!name || name.length > 200) {
      throw new HttpError(400, "اسم الشركة مطلوب (بحد أقصى 200 حرف).", "VALIDATION_ERROR");
    }
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100) {
      throw new HttpError(
        400,
        "المعرف المختصر (slug) يجب أن يحتوي على حروف إنجليزية وأرقام وشرطات فقط.",
        "VALIDATION_ERROR",
      );
    }

    const { data, error } = await supabaseAdmin.rpc("rpc_create_company_with_owner", {
      p_actor_user_id: user.id,
      p_name: name,
      p_slug: slug,
      p_email: body?.email ? String(body.email).trim() : null,
      p_phone: body?.phone ? String(body.phone).trim() : null,
      p_address: body?.address ? String(body.address).trim() : null,
      p_origin_country: body?.origin_country
        ? String(body.origin_country).trim()
        : (body?.originCountry ? String(body.originCountry).trim() : null),
    });

    if (error) {
      throw mapPgError(error);
    }

    return jsonResponse(req, data, 201);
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
