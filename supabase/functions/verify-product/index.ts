import { handleCorsPreflight, jsonResponse, errorResponse } from "../_shared/cors.ts";
import {
  buildVerificationHmacCandidates,
  extractClientIp,
  extractCountryCode,
  hashClientIpPgBytea,
  normalizeVerificationCode,
} from "../_shared/crypto.ts";
import { getSupabaseAdmin, HttpError, mapPgError } from "../_shared/supabaseAdmin.ts";

const RATE_WINDOW_SECONDS = 60;
const RATE_MAX_REQUESTS = 40;
const UNKNOWN_MAX_ATTEMPTS = 12;
const UNKNOWN_BLOCK_SECONDS = 600;

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST" && req.method !== "GET") {
    return errorResponse(req, "Method not allowed", 405, "METHOD_NOT_ALLOWED");
  }

  try {
    let rawCode = "";
    if (req.method === "GET") {
      rawCode = new URL(req.url).searchParams.get("code") ?? "";
    } else {
      const body = await req.json();
      rawCode = String(body?.code ?? "");
    }

    const normalizedCode = normalizeVerificationCode(rawCode);
    if (!normalizedCode || normalizedCode.length < 6 || normalizedCode.length > 128) {
      return errorResponse(
        req,
        "صيغة رمز التحقق غير صالحة.",
        400,
        "INVALID_CODE_FORMAT",
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const clientIp = extractClientIp(req);
    const ipHashPg = await hashClientIpPgBytea(clientIp);
    const countryCode = extractCountryCode(req);
    const userAgent = req.headers.get("user-agent") ?? "unknown";
    const rateBucketKey = `verify_ip:${ipHashPg.slice(2, 34)}`;

    // 1. Distributed PostgreSQL rate limit check
    const rlCheck = await supabaseAdmin.rpc("rpc_check_rate_limit", {
      p_bucket_key: rateBucketKey,
      p_window_seconds: RATE_WINDOW_SECONDS,
      p_max_requests: RATE_MAX_REQUESTS,
    });

    if (rlCheck.error) {
      throw mapPgError(rlCheck.error);
    }

    if (rlCheck.data && rlCheck.data.allowed === false) {
      const retryAfter = Number(rlCheck.data.retry_after_seconds ?? 60);
      return jsonResponse(
        req,
        {
          error: "تم تجاوز الحد المسموح لمحاولات التحقق مؤقتاً. يرجى المحاولة لاحقاً.",
          code: "RATE_LIMITED",
          retryAfterSeconds: retryAfter,
        },
        429,
        { "Retry-After": String(retryAfter) },
      );
    }

    // 2. Compute HMAC candidates (active key version at index 0 + rotated key fallbacks)
    const candidates = await buildVerificationHmacCandidates(normalizedCode);

    // 3. Atomic lookup + scan_count increment + verification_logs + operational alert
    const { data, error } = await supabaseAdmin.rpc("rpc_verify_and_log_code", {
      p_candidates: candidates,
      p_ip_hash: ipHashPg,
      p_country_code: countryCode,
      p_user_agent: userAgent,
    });

    if (error) {
      throw mapPgError(error);
    }

    // 4. Track unknown guesses to block brute-force scanning quickly
    if (data?.result === "unknown") {
      await supabaseAdmin.rpc("rpc_record_unknown_attempt", {
        p_bucket_key: rateBucketKey,
        p_max_unknowns: UNKNOWN_MAX_ATTEMPTS,
        p_block_seconds: UNKNOWN_BLOCK_SECONDS,
      });
    }

    return jsonResponse(req, data, 200, { "Cache-Control": "no-store" });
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
