import { getStoredCompanyId, setStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import { authMock } from '../mock/authMock';
import { assertSupabaseConfigured, supabase } from '../supabaseClient';

async function fetchSupabaseProfilePayload() {
  assertSupabaseConfigured();
  const {
    data: { user: authUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !authUser) {
    throw new Error('لا توجد جلسة مستخدم صالحة');
  }

  const { data: userRow, error: userErr } = await supabase
    .from('users')
    .select('id, full_name, email, status, is_platform_admin, last_login_at, created_at')
    .eq('id', authUser.id)
    .maybeSingle();

  if (userErr) {
    throw new Error(userErr.message);
  }

  if (userRow && userRow.status !== 'active') {
    await supabase.auth.signOut();
    throw new Error('تم تعطيل هذا الحساب. يرجى التواصل مع إدارة المنصة.');
  }

  const { data: overviewRows, error: memErr } = await supabase.rpc('get_my_companies_overview');

  if (memErr) {
    throw new Error(memErr.message);
  }

  const allCompanyMemberships = (overviewRows || []).map((row) => ({
    membershipId: row.membership_id,
    companyId: row.company_id,
    role: row.role,
    status: row.member_status,
    joinedAt: row.joined_at,
    company: {
      id: row.company_id,
      name: row.company_name,
      slug: row.company_slug,
      email: row.company_email,
      phone: row.company_phone,
      address: row.company_address,
      origin_country: row.origin_country,
      status: row.company_status,
      created_at: row.created_at,
    },
  }));

  const memberships = allCompanyMemberships.filter(
    (m) => m.company && m.company.status === 'active'
  );

  const storedCompanyId = getStoredCompanyId();
  const activeMembership =
    memberships.find((m) => m.companyId === storedCompanyId) ||
    memberships[0] ||
    null;

  if (activeMembership) {
    setStoredCompanyId(activeMembership.companyId);
  } else {
    setStoredCompanyId(null);
  }

  const displayName =
    userRow?.full_name ||
    authUser.user_metadata?.full_name ||
    authUser.email?.split('@')[0] ||
    'مستخدم';

  return {
    user: {
      id: authUser.id,
      name: displayName,
      fullName: displayName,
      email: userRow?.email || authUser.email,
      status: userRow?.status || 'active',
      isPlatformAdmin: Boolean(userRow?.is_platform_admin),
      role: activeMembership?.role || null,
      company: activeMembership?.company?.name || null,
    },
    memberships,
    allCompanyMemberships,
    activeCompany: activeMembership?.company || null,
    activeMembership,
  };
}

export const authService = {
  async login(credentials) {
    if (API_MODE === 'mock') {
      return authMock.login(credentials);
    }

    assertSupabaseConfigured();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(credentials?.email || '').trim(),
      password: String(credentials?.password || ''),
    });

    if (error) {
      throw new Error(
        error.message.includes('Invalid login credentials')
          ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
          : error.message
      );
    }

    const profile = await fetchSupabaseProfilePayload();
    return {
      token: data.session?.access_token || 'supabase-session',
      ...profile,
    };
  },

  async register({ fullName, email, password }) {
    if (API_MODE === 'mock') {
      return authMock.register({ fullName, email, password });
    }

    assertSupabaseConfigured();
    const { data, error } = await supabase.auth.signUp({
      email: String(email || '').trim(),
      password: String(password || ''),
      options: {
        data: {
          full_name: String(fullName || '').trim(),
        },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });

    if (error) {
      throw new Error(error.message);
    }

    if (!data.session) {
      return {
        requiresEmailConfirmation: true,
        email: String(email || '').trim(),
      };
    }

    const profile = await fetchSupabaseProfilePayload();
    return {
      token: data.session.access_token,
      requiresEmailConfirmation: false,
      ...profile,
    };
  },

  async resetPassword(email) {
    if (API_MODE === 'mock') {
      return authMock.resetPassword(email);
    }

    assertSupabaseConfigured();
    const { error } = await supabase.auth.resetPasswordForEmail(
      String(email || '').trim(),
      { redirectTo: `${window.location.origin}/login` }
    );
    if (error) throw new Error(error.message);
    return {
      message: 'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.',
    };
  },

  async logout() {
    if (API_MODE === 'mock') {
      return authMock.logout();
    }

    assertSupabaseConfigured();
    await supabase.auth.signOut();
    setStoredCompanyId(null);
  },

  async getProfile() {
    if (API_MODE === 'mock') {
      return authMock.getProfile();
    }

    assertSupabaseConfigured();
    const { data } = await supabase.auth.getSession();
    if (!data?.session) {
      throw new Error('No active session');
    }
    return fetchSupabaseProfilePayload();
  },

  async updateProfile({ fullName }) {
    if (API_MODE === 'mock') {
      return authMock.updateProfile({ fullName });
    }

    assertSupabaseConfigured();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('يرجى تسجيل الدخول أولاً');

    const { error } = await supabase
      .from('users')
      .update({ full_name: String(fullName || '').trim() })
      .eq('id', user.id);

    if (error) throw new Error(error.message);
    return fetchSupabaseProfilePayload();
  },
};
