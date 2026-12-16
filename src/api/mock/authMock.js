import {
  delay,
  getMockActiveUserId,
  getMockUserCompanies,
  loadMockDb,
  makeUuid,
  resolveMockActiveCompanyId,
  saveMockDb,
  setActiveCompanyId,
  setMockActiveUserId,
} from './mockStore';

function buildSessionPayload(db, user) {
  const allCompanyMemberships = db.memberships
    .filter((m) => m.user_id === user.id && m.status === 'active')
    .map((m) => {
      const company = db.companies.find((c) => c.id === m.company_id);
      if (!company) return null;
      return {
        membershipId: m.id,
        companyId: company.id,
        role: m.role,
        status: m.status,
        joinedAt: m.joined_at,
        company,
      };
    })
    .filter(Boolean);

  const memberships = getMockUserCompanies(db, user.id);
  const activeCompanyId = resolveMockActiveCompanyId(db, user.id);
  const activeMembership =
    memberships.find((m) => m.companyId === activeCompanyId) || memberships[0] || null;

  return {
    user: {
      id: user.id,
      name: user.full_name,
      fullName: user.full_name,
      email: user.email,
      status: user.status,
      isPlatformAdmin: Boolean(user.is_platform_admin),
      role: activeMembership?.role || null,
      company: activeMembership?.company?.name || null,
    },
    memberships,
    allCompanyMemberships,
    activeCompany: activeMembership?.company || null,
    activeMembership,
  };
}

export const authMock = {
  async login({ email, password }) {
    await delay(260);
    const db = loadMockDb();
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!cleanEmail || !password) {
      throw new Error('يرجى إدخال البريد الإلكتروني وكلمة المرور');
    }

    const foundUser = db.users.find((u) => u.email.toLowerCase() === cleanEmail);

    // Support admin@misdaq.com / password123 and any newly registered mock account
    if (
      !foundUser ||
      (cleanEmail === 'admin@misdaq.com' && password !== 'password123') ||
      (foundUser._mockPassword && foundUser._mockPassword !== password)
    ) {
      throw new Error('البريد الإلكتروني أو كلمة المرور غير صحيحة');
    }

    if (foundUser.status !== 'active') {
      throw new Error('هذا الحساب موقوف حالياً. تواصل مع إدارة المنصة.');
    }

    foundUser.last_login_at = new Date().toISOString();
    saveMockDb(db);

    const token = `mock-jwt-${foundUser.id}`;
    localStorage.setItem('bshar_token', token);
    setMockActiveUserId(foundUser.id);

    return {
      token,
      ...buildSessionPayload(db, foundUser),
    };
  },

  async register({ fullName, email, password }) {
    await delay(300);
    const db = loadMockDb();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(fullName || '').trim();

    if (!cleanName || !cleanEmail || !password || password.length < 8) {
      throw new Error('الاسم، البريد، وكلمة مرور من 8 أحرف على الأقل مطلوبة');
    }

    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      throw new Error('هذا البريد الإلكتروني مسجل مسبقاً');
    }

    const newUser = {
      id: makeUuid(),
      full_name: cleanName,
      email: cleanEmail,
      status: 'active',
      _mockPassword: password,
      last_login_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };

    db.users.push(newUser);
    saveMockDb(db);

    const token = `mock-jwt-${newUser.id}`;
    localStorage.setItem('bshar_token', token);
    setMockActiveUserId(newUser.id);
    setActiveCompanyId(null);

    return {
      token,
      ...buildSessionPayload(db, newUser),
    };
  },

  async resetPassword() {
    await delay(250);
    return {
      message: 'تم إرسال تعليمات استعادة كلمة المرور (وضع التجربة المحلي).',
    };
  },

  async logout() {
    await delay(120);
    localStorage.removeItem('bshar_token');
    setMockActiveUserId(null);
    setActiveCompanyId(null);
  },

  async getProfile() {
    await delay(140);
    const token = localStorage.getItem('bshar_token');
    if (!token) {
      throw new Error('No active session');
    }
    const db = loadMockDb();
    const activeId = getMockActiveUserId();
    const user = db.users.find((u) => u.id === activeId) || db.users[0];
    if (!user || user.status !== 'active') {
      throw new Error('User inactive');
    }
    return buildSessionPayload(db, user);
  },

  async updateProfile({ fullName }) {
    await delay(200);
    const db = loadMockDb();
    const activeId = getMockActiveUserId();
    const user = db.users.find((u) => u.id === activeId);
    if (!user) throw new Error('المستخدم غير موجود');
    user.full_name = String(fullName || '').trim() || user.full_name;
    saveMockDb(db);
    return buildSessionPayload(db, user);
  },
};
