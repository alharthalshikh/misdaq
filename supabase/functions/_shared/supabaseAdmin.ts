import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

export class HttpError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getSupabaseAdmin(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !serviceRoleKey) {
    throw new HttpError(
      500,
      "Server configuration error: missing Supabase admin environment variables.",
      "CONFIG_ERROR",
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function requireAuthenticatedUser(req: Request): Promise<{
  supabaseAdmin: SupabaseClient;
  user: User;
}> {
  const authHeader = req.headers.get("Authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) {
    throw new HttpError(401, "Missing Bearer authorization token.", "UNAUTHORIZED");
  }

  const jwt = match[1].trim();
  const supabaseAdmin = getSupabaseAdmin();
  const { data, error } = await supabaseAdmin.auth.getUser(jwt);

  if (error || !data?.user) {
    throw new HttpError(401, "Invalid or expired user session.", "UNAUTHORIZED");
  }

  return { supabaseAdmin, user: data.user };
}

export function mapPgError(error: { message?: string; code?: string }): HttpError {
  const code = error.code ?? "";
  const msg = error.message ?? "Database operation failed.";
  if (code === "42501") return new HttpError(403, msg, code);
  if (code === "P0002") return new HttpError(404, msg, code);
  if (code === "23505") {
    if (msg.includes("uq_company_invitations_pending_email")) {
      return new HttpError(
        409,
        "توجد دعوة معلّقة مسبقاً لهذا البريد الإلكتروني؛ يمكنك إلغاؤها من سجل الدعوات ثم إعادة الإرسال.",
        code,
      );
    }
    return new HttpError(409, msg, code);
  }
  if (code === "22023" || code === "23514" || code === "P0001") {
    return new HttpError(400, msg, code);
  }
  return new HttpError(500, msg, code || "DB_ERROR");
}
