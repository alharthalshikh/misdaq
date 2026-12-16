const STORAGE_KEY = 'misdaq_mock_db_v1';
const ACTIVE_USER_KEY = 'bshar_mock_active_user_id';
const ACTIVE_COMPANY_KEY = 'bshar_active_company_id';

export const delay = (ms = 220) => new Promise((res) => setTimeout(res, ms));

const COMPANY_A_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_B_ID = '22222222-2222-4222-8222-222222222222';

const USER_OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ADMIN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_MANAGER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_STAFF_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const PROD_1_ID = '10000001-0001-4000-8000-000000000001';
const PROD_2_ID = '10000001-0001-4000-8000-000000000002';
const PROD_3_ID = '10000001-0001-4000-8000-000000000003';
const PROD_4_ID = '10000001-0001-4000-8000-000000000004';

const BATCH_1_ID = '20000001-0001-4000-8000-000000000001';
const BATCH_2_ID = '20000001-0001-4000-8000-000000000002';
const BATCH_3_ID = '20000001-0001-4000-8000-000000000003';
const BATCH_4_ID = '20000001-0001-4000-8000-000000000004';

function makeUuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function generateMockToken(prefix = 'MSDQ') {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buf = new Uint8Array(20);
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length; i++) {
      out += alphabet[buf[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 20; i++) {
      out += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `${prefix}-${out}`;
}

function isoHoursAgo(hours) {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

function isoDaysOffset(days) {
  const d = new Date(Date.now() + days * 86400_000);
  return d.toISOString().slice(0, 10);
}

function createInitialState() {
  return {
    companies: [
      {
        id: COMPANY_A_ID,
        name: 'دار الأصالة للعطور والمختبرات',
        slug: 'asala-labs',
        email: 'security@asala-labs.sa',
        phone: '+966 11 555 0140',
        address: 'الرياض، المنطقة الصناعية الثانية',
        origin_country: 'المملكة العربية السعودية',
        status: 'active',
        created_at: isoHoursAgo(720),
      },
      {
        id: COMPANY_B_ID,
        name: 'شركة النخبة للأغذية العضوية',
        slug: 'nokhba-organic',
        email: 'qa@nokhba-foods.ae',
        phone: '+971 4 555 0199',
        address: 'دبي، مجمع الصناعات الوطنية',
        origin_country: 'الإمارات العربية المتحدة',
        status: 'active',
        created_at: isoHoursAgo(500),
      },
    ],
    users: [
      {
        id: USER_OWNER_ID,
        full_name: 'أحمد العتيبي',
        email: 'admin@misdaq.com',
        status: 'active',
        is_platform_admin: true,
        last_login_at: isoHoursAgo(1),
        created_at: isoHoursAgo(720),
      },
      {
        id: USER_ADMIN_ID,
        full_name: 'سارة الدوسري',
        email: 'sara.admin@asala-labs.sa',
        status: 'active',
        last_login_at: isoHoursAgo(5),
        created_at: isoHoursAgo(600),
      },
      {
        id: USER_MANAGER_ID,
        full_name: 'خالد الشهري',
        email: 'khaled.qa@asala-labs.sa',
        status: 'active',
        last_login_at: isoHoursAgo(12),
        created_at: isoHoursAgo(480),
      },
      {
        id: USER_STAFF_ID,
        full_name: 'ريم الحربي',
        email: 'reem.ops@asala-labs.sa',
        status: 'active',
        last_login_at: isoHoursAgo(30),
        created_at: isoHoursAgo(240),
      },
    ],
    memberships: [
      {
        id: '30000001-0001-4000-8000-000000000001',
        company_id: COMPANY_A_ID,
        user_id: USER_OWNER_ID,
        role: 'owner',
        status: 'active',
        joined_at: isoHoursAgo(720),
      },
      {
        id: '30000001-0001-4000-8000-000000000002',
        company_id: COMPANY_A_ID,
        user_id: USER_ADMIN_ID,
        role: 'admin',
        status: 'active',
        joined_at: isoHoursAgo(600),
      },
      {
        id: '30000001-0001-4000-8000-000000000003',
        company_id: COMPANY_A_ID,
        user_id: USER_MANAGER_ID,
        role: 'manager',
        status: 'active',
        joined_at: isoHoursAgo(480),
      },
      {
        id: '30000001-0001-4000-8000-000000000004',
        company_id: COMPANY_A_ID,
        user_id: USER_STAFF_ID,
        role: 'staff',
        status: 'active',
        joined_at: isoHoursAgo(240),
      },
      {
        id: '30000001-0001-4000-8000-000000000005',
        company_id: COMPANY_B_ID,
        user_id: USER_OWNER_ID,
        role: 'admin',
        status: 'active',
        joined_at: isoHoursAgo(400),
      },
    ],
    invitations: [
      {
        id: '40000001-0001-4000-8000-000000000001',
        company_id: COMPANY_A_ID,
        email: 'inspector@asala-labs.sa',
        role: 'staff',
        status: 'pending',
        expires_at: isoDaysOffset(6) + 'T23:59:59Z',
        created_at: isoHoursAgo(18),
      },
    ],
    products: [
      {
        id: PROD_1_ID,
        company_id: COMPANY_A_ID,
        name: 'عطر العود الملكي الفاخر (100 مل)',
        sku: 'OUD-ROY-100',
        category: 'عطور',
        origin_country: 'المملكة العربية السعودية',
        description: 'إصدار مختوم برقابة الجودة ومجهز بأكواد أمان مشفرة لكل عبوة.',
        status: 'active',
        created_by: USER_OWNER_ID,
        created_at: isoHoursAgo(600),
        deleted_at: null,
      },
      {
        id: PROD_2_ID,
        company_id: COMPANY_A_ID,
        name: 'سيروم النضارة الطبي بفيتامين سي',
        sku: 'SER-VITC-30',
        category: 'مستحضرات تجميل',
        origin_country: 'المملكة العربية السعودية',
        description: 'سيروم عناية بالبشرة معتمد برقم دفعة وتاريخ صلاحية.',
        status: 'active',
        created_by: USER_OWNER_ID,
        created_at: isoHoursAgo(450),
        deleted_at: null,
      },
      {
        id: PROD_3_ID,
        company_id: COMPANY_A_ID,
        name: 'كبسولات القهوة المختصة المحمصة',
        sku: 'COF-ESP-24',
        category: 'أغذية ومشروبات',
        origin_country: 'المملكة العربية السعودية',
        description: 'إصدار موسمي سابق.',
        status: 'inactive',
        created_by: USER_ADMIN_ID,
        created_at: isoHoursAgo(320),
        deleted_at: null,
      },
      {
        id: PROD_4_ID,
        company_id: COMPANY_B_ID,
        name: 'عسل السدر العضوي الصافي',
        sku: 'HNY-SDR-500',
        category: 'أغذية ومشروبات',
        origin_country: 'الإمارات العربية المتحدة',
        description: 'عسل طبيعي مفحوص مخبرياً.',
        status: 'active',
        created_by: USER_OWNER_ID,
        created_at: isoHoursAgo(300),
        deleted_at: null,
      },
    ],
    batches: [
      {
        id: BATCH_1_ID,
        company_id: COMPANY_A_ID,
        product_id: PROD_1_ID,
        batch_number: 'OUD-2026-Q4-01',
        quantity: 250,
        manufacturing_date: isoDaysOffset(-45),
        expiry_date: isoDaysOffset(680),
        origin_country: 'المملكة العربية السعودية',
        status: 'active',
        generation_status: 'completed',
        export_status: 'exported',
        codes_exported_at: isoHoursAgo(6),
        export_expires_at: new Date(Date.now() + 18 * 3600_000).toISOString(),
        created_by: USER_OWNER_ID,
        created_at: isoHoursAgo(400),
      },
      {
        id: BATCH_2_ID,
        company_id: COMPANY_A_ID,
        product_id: PROD_2_ID,
        batch_number: 'SER-2026-NOV-08',
        quantity: 120,
        manufacturing_date: isoDaysOffset(-20),
        expiry_date: isoDaysOffset(20),
        origin_country: 'المملكة العربية السعودية',
        status: 'active',
        generation_status: 'completed',
        export_status: 'not_exported',
        codes_exported_at: null,
        export_expires_at: null,
        created_by: USER_MANAGER_ID,
        created_at: isoHoursAgo(220),
      },
      {
        id: BATCH_3_ID,
        company_id: COMPANY_A_ID,
        product_id: PROD_2_ID,
        batch_number: 'SER-2024-EXP-01',
        quantity: 60,
        manufacturing_date: isoDaysOffset(-420),
        expiry_date: isoDaysOffset(-30),
        origin_country: 'المملكة العربية السعودية',
        status: 'revoked',
        generation_status: 'completed',
        export_status: 'purged',
        codes_exported_at: isoHoursAgo(2000),
        export_expires_at: isoHoursAgo(1976),
        created_by: USER_OWNER_ID,
        created_at: isoHoursAgo(2100),
      },
      {
        id: BATCH_4_ID,
        company_id: COMPANY_B_ID,
        product_id: PROD_4_ID,
        batch_number: 'HNY-2026-01',
        quantity: 80,
        manufacturing_date: isoDaysOffset(-15),
        expiry_date: isoDaysOffset(520),
        origin_country: 'الإمارات العربية المتحدة',
        status: 'active',
        generation_status: 'completed',
        export_status: 'not_exported',
        codes_exported_at: null,
        export_expires_at: null,
        created_by: USER_OWNER_ID,
        created_at: isoHoursAgo(120),
      },
    ],
    verificationCodes: [
      {
        id: '50000001-0001-4000-8000-000000000001',
        company_id: COMPANY_A_ID,
        batch_id: BATCH_1_ID,
        unit_number: 1,
        hmac_key_version: 1,
        enc_key_version: 'enc_v1',
        token_last4: 'R001',
        raw_token_preview: 'MSDQ-001',
        has_ciphertext: true,
        status: 'active',
        scan_count: 0,
        first_verified_at: null,
        last_verified_at: null,
        created_at: isoHoursAgo(400),
      },
      {
        id: '50000001-0001-4000-8000-000000000002',
        company_id: COMPANY_A_ID,
        batch_id: BATCH_1_ID,
        unit_number: 2,
        hmac_key_version: 1,
        enc_key_version: 'enc_v1',
        token_last4: 'R002',
        raw_token_preview: 'MSDQ-002',
        has_ciphertext: true,
        status: 'active',
        scan_count: 9,
        first_verified_at: isoHoursAgo(48),
        last_verified_at: isoHoursAgo(2),
        created_at: isoHoursAgo(400),
      },
      {
        id: '50000001-0001-4000-8000-000000000003',
        company_id: COMPANY_A_ID,
        batch_id: BATCH_1_ID,
        unit_number: 3,
        hmac_key_version: 1,
        enc_key_version: 'enc_v1',
        token_last4: 'R003',
        raw_token_preview: 'MSDQ-003',
        has_ciphertext: true,
        status: 'revoked',
        scan_count: 2,
        first_verified_at: isoHoursAgo(72),
        last_verified_at: isoHoursAgo(5),
        created_at: isoHoursAgo(400),
      },
      {
        id: '50000001-0001-4000-8000-000000000004',
        company_id: COMPANY_A_ID,
        batch_id: BATCH_2_ID,
        unit_number: 1,
        hmac_key_version: 1,
        enc_key_version: 'enc_v1',
        token_last4: 'R004',
        raw_token_preview: 'MSDQ-004',
        has_ciphertext: true,
        status: 'active',
        scan_count: 1,
        first_verified_at: isoHoursAgo(24),
        last_verified_at: isoHoursAgo(24),
        created_at: isoHoursAgo(220),
      },
      {
        id: '50000001-0001-4000-8000-000000000005',
        company_id: COMPANY_A_ID,
        batch_id: BATCH_3_ID,
        unit_number: 1,
        hmac_key_version: 1,
        enc_key_version: null,
        token_last4: 'R005',
        raw_token_preview: 'MSDQ-005',
        has_ciphertext: false,
        status: 'active',
        scan_count: 1,
        first_verified_at: isoHoursAgo(36),
        last_verified_at: isoHoursAgo(36),
        created_at: isoHoursAgo(2100),
      },
      {
        id: '50000001-0001-4000-8000-000000000006',
        company_id: COMPANY_B_ID,
        batch_id: BATCH_4_ID,
        unit_number: 1,
        hmac_key_version: 1,
        enc_key_version: 'enc_v1',
        token_last4: 'H801',
        raw_token_preview: 'MSDQ-HNY801',
        has_ciphertext: true,
        status: 'active',
        scan_count: 1,
        first_verified_at: isoHoursAgo(10),
        last_verified_at: isoHoursAgo(10),
        created_at: isoHoursAgo(120),
      },
    ],
    verificationLogs: [
      {
        id: '60000001-0001-4000-8000-000000000001',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000002',
        result: 'valid',
        scan_number_snapshot: 1,
        country_code: 'SA',
        user_agent: 'iOS Safari Mobile Scanner',
        created_at: isoHoursAgo(48),
      },
      {
        id: '60000001-0001-4000-8000-000000000002',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000004',
        result: 'valid',
        scan_number_snapshot: 1,
        country_code: 'SA',
        user_agent: 'Android Chrome QR Lens',
        created_at: isoHoursAgo(24),
      },
      {
        id: '60000001-0001-4000-8000-000000000003',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000002',
        result: 'repeated',
        scan_number_snapshot: 8,
        country_code: 'AE',
        user_agent: 'Android WebView',
        created_at: isoHoursAgo(8),
      },
      {
        id: '60000001-0001-4000-8000-000000000004',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000003',
        result: 'revoked',
        scan_number_snapshot: 2,
        country_code: 'SA',
        user_agent: 'Desktop Chrome',
        created_at: isoHoursAgo(5),
      },
      {
        id: '60000001-0001-4000-8000-000000000005',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000002',
        result: 'repeated',
        scan_number_snapshot: 9,
        country_code: 'KW',
        user_agent: 'Mobile Safari',
        created_at: isoHoursAgo(2),
      },
      {
        id: '60000001-0001-4000-8000-000000000006',
        company_id: COMPANY_B_ID,
        code_id: '50000001-0001-4000-8000-000000000006',
        result: 'valid',
        scan_number_snapshot: 1,
        country_code: 'AE',
        user_agent: 'iPhone Safari',
        created_at: isoHoursAgo(10),
      },
    ],
    alerts: [
      {
        id: '70000001-0001-4000-8000-000000000001',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000002',
        log_id: '60000001-0001-4000-8000-000000000005',
        alert_type: 'multi_region_scan',
        severity: 'critical',
        status: 'open',
        title: 'نشاط مسح من مناطق جغرافية متعددة',
        description:
          'لوحظ مسح الرمز المنتهي بـ R002 من أكثر من دولة (SA, AE, KW) خلال 7 أيام.',
        scan_count_snapshot: 9,
        country_code: 'KW',
        resolution_note: null,
        resolved_by: null,
        resolved_at: null,
        created_at: isoHoursAgo(2),
        updated_at: isoHoursAgo(2),
      },
      {
        id: '70000001-0001-4000-8000-000000000002',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000003',
        log_id: '60000001-0001-4000-8000-000000000004',
        alert_type: 'revoked_code_scan',
        severity: 'high',
        status: 'open',
        title: 'محاولة مسح رمز ملغى',
        description:
          'تم رصد محاولة تحقق من الرمز المنتهي بـ R003 رغم إلغائه ضمن الدفعة OUD-2026-Q4-01.',
        scan_count_snapshot: 2,
        country_code: 'SA',
        resolution_note: null,
        resolved_by: null,
        resolved_at: null,
        created_at: isoHoursAgo(5),
        updated_at: isoHoursAgo(5),
      },
      {
        id: '70000001-0001-4000-8000-000000000003',
        company_id: COMPANY_A_ID,
        code_id: '50000001-0001-4000-8000-000000000002',
        log_id: '60000001-0001-4000-8000-000000000005',
        alert_type: 'high_scan_frequency',
        severity: 'high',
        status: 'acknowledged',
        title: 'تكرار مسح مرتفع لنفس الرمز',
        description:
          'وصل عدد مرات مسح الرمز المنتهي بـ R002 إلى 9 مرات؛ يوصى بمراجعة خط التوزيع.',
        scan_count_snapshot: 9,
        country_code: 'KW',
        resolution_note: 'تم فتح مراجعة مع الموزع الإقليمي',
        resolved_by: USER_MANAGER_ID,
        resolved_at: null,
        created_at: isoHoursAgo(8),
        updated_at: isoHoursAgo(4),
      },
    ],
  };
}

export function loadMockDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // Fallback cleanly to seeded initial state
  }
  const initial = createInitialState();
  saveMockDb(initial);
  return initial;
}

export function saveMockDb(db) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore quota issues in private mode
  }
}

export function resetMockDb() {
  const initial = createInitialState();
  saveMockDb(initial);
  return initial;
}

export function getMockActiveUserId() {
  return localStorage.getItem(ACTIVE_USER_KEY) || USER_OWNER_ID;
}

export function setMockActiveUserId(userId) {
  if (userId) {
    localStorage.setItem(ACTIVE_USER_KEY, userId);
  } else {
    localStorage.removeItem(ACTIVE_USER_KEY);
  }
}

export function getActiveCompanyId() {
  return localStorage.getItem(ACTIVE_COMPANY_KEY) || null;
}

export function setActiveCompanyId(companyId) {
  if (companyId) {
    localStorage.setItem(ACTIVE_COMPANY_KEY, companyId);
  } else {
    localStorage.removeItem(ACTIVE_COMPANY_KEY);
  }
}

export function getMockUserCompanies(db, userId) {
  return db.memberships
    .filter((m) => m.user_id === userId && m.status === 'active')
    .map((m) => {
      const company = db.companies.find((c) => c.id === m.company_id && c.status === 'active');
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
}

export function resolveMockActiveCompanyId(db, userId = getMockActiveUserId()) {
  const saved = getActiveCompanyId();
  const memberships = getMockUserCompanies(db, userId);
  if (saved && memberships.some((m) => m.companyId === saved)) {
    return saved;
  }
  if (memberships.length > 0) {
    setActiveCompanyId(memberships[0].companyId);
    return memberships[0].companyId;
  }
  return null;
}

export function sanitizeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export { makeUuid };
