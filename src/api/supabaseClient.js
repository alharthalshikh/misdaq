import { createClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'bshar_supabase_auth',
      },
    })
  : null;

export function assertSupabaseConfigured() {
  if (!supabase) {
    throw new Error(
      'لم يتم ضبط إعدادات Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).'
    );
  }
  return supabase;
}

export async function getAccessTokenOptional() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token || null;
}

export async function invokeEdgeFunction(
  functionName,
  body = {},
  { requireAuth = true, method = 'POST' } = {}
) {
  assertSupabaseConfigured();

  const headers = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
  };

  if (requireAuth) {
    const token = await getAccessTokenOptional();
    if (!token) {
      throw new Error('انتهت جلسة تسجيل الدخول. يرجى تسجيل الدخول مجدداً.');
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/${functionName}`, {
    method,
    headers,
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });

  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  if (!response.ok) {
    const msg =
      (parsed && typeof parsed === 'object' && (parsed.error || parsed.message)) ||
      `فشل تنفيذ العملية (${response.status})`;
    const err = new Error(msg);
    err.status = response.status;
    err.code = parsed?.code || null;
    err.data = parsed;
    throw err;
  }

  return parsed;
}

export async function downloadEdgeCsv(functionName, body = {}) {
  assertSupabaseConfigured();
  const token = await getAccessTokenOptional();
  if (!token) {
    throw new Error('انتهت جلسة تسجيل الدخول.');
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/${functionName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    throw new Error(errJson?.error || `تعذر تنزيل الملف (${response.status})`);
  }

  return await response.text();
}
