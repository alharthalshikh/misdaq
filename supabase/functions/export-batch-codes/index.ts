import { buildCorsHeaders, handleCorsPreflight, jsonResponse, errorResponse } from "../_shared/cors.ts";
import {
  decryptPrintTokenHex,
  getActiveEncConfig,
  sanitizeCsvCell,
} from "../_shared/crypto.ts";
import { HttpError, mapPgError, requireAuthenticatedUser } from "../_shared/supabaseAdmin.ts";

interface ExportItem {
  code_id: string;
  unit_id: string;
  unit_number: number;
  token_ciphertext_hex: string;
  enc_key_version: string;
  token_last4: string;
  status: string;
}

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
    const format = String(body?.format ?? "csv").trim().toLowerCase();

    if (!batchId) {
      throw new HttpError(400, "معرف الدفعة مطلوب.", "VALIDATION_ERROR");
    }

    const { data, error } = await supabaseAdmin.rpc("rpc_get_batch_ciphertexts_for_export", {
      p_actor_user_id: user.id,
      p_batch_id: batchId,
    });

    if (error) {
      throw mapPgError(error);
    }

    const encCfg = getActiveEncConfig();
    const baseUrl = Deno.env.get("FRONTEND_BASE_URL") ?? "http://localhost:5173";
    const items: ExportItem[] = data.items ?? [];
    const decryptedRows = [];

    for (const item of items) {
      const encKey = encCfg.keys[item.enc_key_version];
      if (!encKey) {
        throw new HttpError(
          500,
          `Missing decryption key for version "${item.enc_key_version}".`,
          "CONFIG_ERROR",
        );
      }

      const rawToken = await decryptPrintTokenHex(
        item.token_ciphertext_hex,
        encKey,
        item.enc_key_version,
        data.company_id,
        data.batch_id,
        item.unit_number,
      );

      decryptedRows.push({
        codeId: item.code_id,
        unitNumber: item.unit_number,
        batchNumber: data.batch_number,
        productName: data.product_name,
        productSku: data.product_sku,
        verificationCode: rawToken,
        verificationUrl: `${baseUrl}/verify/${rawToken}`,
        status: item.status,
        tokenLast4: item.token_last4,
      });
    }

    // Build output BEFORE marking exported so failed decryption/formatting never burns the 24h export state
    const markResult = await supabaseAdmin.rpc("rpc_mark_batch_exported", {
      p_actor_user_id: user.id,
      p_batch_id: batchId,
    });
    if (markResult.error) {
      throw mapPgError(markResult.error);
    }

    if (format === "json") {
      return jsonResponse(req, {
        batchId: data.batch_id,
        batchNumber: data.batch_number,
        productName: data.product_name,
        exportState: markResult.data,
        codes: decryptedRows,
      });
    }

    const header = [
      "unit_number",
      "batch_number",
      "product_name",
      "product_sku",
      "verification_code",
      "verification_url",
      "status",
      "token_last4",
    ].join(",");

    const lines = decryptedRows.map((row) =>
      [
        row.unitNumber,
        sanitizeCsvCell(row.batchNumber),
        sanitizeCsvCell(row.productName),
        sanitizeCsvCell(row.productSku),
        sanitizeCsvCell(row.verificationCode),
        sanitizeCsvCell(row.verificationUrl),
        sanitizeCsvCell(row.status),
        sanitizeCsvCell(row.tokenLast4),
      ].join(","),
    );

    const csvContent = "\uFEFF" + [header, ...lines].join("\r\n");

    return new Response(csvContent, {
      status: 200,
      headers: {
        ...buildCorsHeaders(req),
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="misdaq-batch-${data.batch_number}.csv"`,
        "Cache-Control": "no-store",
      },
    });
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
