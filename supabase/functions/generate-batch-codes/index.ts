import { handleCorsPreflight, jsonResponse, errorResponse } from "../_shared/cors.ts";
import {
  encryptPrintTokenHex,
  generateOpaqueVerificationCode,
  getActiveEncConfig,
  getActiveHmacConfig,
  hmacSha256Hex,
} from "../_shared/crypto.ts";
import { HttpError, mapPgError, requireAuthenticatedUser } from "../_shared/supabaseAdmin.ts";

const MAX_CHUNK_SIZE = 1000;

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return errorResponse(req, "Method not allowed", 405, "METHOD_NOT_ALLOWED");
  }

  try {
    const { supabaseAdmin, user } = await requireAuthenticatedUser(req);
    const body = await req.json();

    const batchId = String(body?.batchId ?? "").trim();
    const storePrintCiphertext = body?.storePrintCiphertext !== false;
    const requestedChunk = body?.chunkSize
      ? Math.min(Math.max(Number(body.chunkSize), 1), MAX_CHUNK_SIZE)
      : MAX_CHUNK_SIZE;

    if (!batchId) {
      throw new HttpError(400, "معرف الدفعة مطلوب.", "VALIDATION_ERROR");
    }

    const { data: batch, error: batchErr } = await supabaseAdmin
      .from("batches")
      .select("id, company_id, quantity, status, generation_status")
      .eq("id", batchId)
      .maybeSingle();

    if (batchErr || !batch) {
      throw new HttpError(404, "الدفعة غير موجودة أو لا تملك صلاحية الوصول إليها.", "NOT_FOUND");
    }

    // Authorize caller early before running crypto operations
    const { data: membership } = await supabaseAdmin
      .from("company_memberships")
      .select("role, status")
      .eq("company_id", batch.company_id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (!membership || !["owner", "admin", "manager"].includes(membership.role)) {
      throw new HttpError(404, "الدفعة غير موجودة أو لا تملك صلاحية الوصول إليها.", "FORBIDDEN");
    }

    if (batch.status === "revoked") {
      throw new HttpError(400, "لا يمكن توليد رموز لدفعة ملغاة.", "BATCH_REVOKED");
    }

    const { data: existingUnits, error: unitsErr } = await supabaseAdmin
      .from("product_units")
      .select("unit_number")
      .eq("company_id", batch.company_id)
      .eq("batch_id", batch.id)
      .order("unit_number", { ascending: false })
      .limit(1);

    if (unitsErr) {
      throw mapPgError(unitsErr);
    }

    const maxExistingUnit = existingUnits?.[0]?.unit_number ?? 0;
    const remainingUnits = batch.quantity - maxExistingUnit;

    if (remainingUnits <= 0) {
      return jsonResponse(
        req,
        {
          batch_id: batch.id,
          company_id: batch.company_id,
          inserted_count: 0,
          total_generated: batch.quantity,
          quantity: batch.quantity,
          remaining_units: 0,
          generation_status: "completed",
        },
        200,
      );
    }

    const countToGenerate = Math.min(remainingUnits, requestedChunk);
    const hmacCfg = getActiveHmacConfig();
    const activeHmacKey = hmacCfg.keys[String(hmacCfg.activeVersion)];
    const encCfg = storePrintCiphertext ? getActiveEncConfig() : null;
    const activeEncKey = encCfg ? encCfg.keys[encCfg.activeVersion] : null;

    const codesPayload = [];
    for (let offset = 1; offset <= countToGenerate; offset++) {
      const unitNumber = maxExistingUnit + offset;
      const rawToken = generateOpaqueVerificationCode("MSDQ");
      const tokenHashHex = await hmacSha256Hex(activeHmacKey, rawToken);
      const tokenCiphertextHex =
        encCfg && activeEncKey
          ? await encryptPrintTokenHex(
              rawToken,
              activeEncKey,
              encCfg.activeVersion,
              batch.company_id,
              batch.id,
              unitNumber,
            )
          : "";

      codesPayload.push({
        unit_number: unitNumber,
        hmac_key_version: hmacCfg.activeVersion,
        token_hash_hex: tokenHashHex,
        token_ciphertext_hex: tokenCiphertextHex,
        enc_key_version: encCfg ? encCfg.activeVersion : "",
        token_last4: rawToken.slice(-4),
      });
    }

    const { data, error } = await supabaseAdmin.rpc("rpc_generate_batch_codes_tx", {
      p_actor_user_id: user.id,
      p_batch_id: batch.id,
      p_codes: codesPayload,
    });

    if (error) {
      throw mapPgError(error);
    }

    return jsonResponse(
      req,
      {
        ...data,
        remaining_units: Math.max(0, batch.quantity - Number(data.total_generated ?? 0)),
        has_more: Number(data.total_generated ?? 0) < batch.quantity,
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
