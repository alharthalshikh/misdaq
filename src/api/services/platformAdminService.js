import { API_MODE } from '../config';
import {
  delay,
  getMockActiveUserId,
  loadMockDb,
  saveMockDb,
} from '../mock/mockStore';
import { invokeEdgeFunction } from '../supabaseClient';

function assertMockPlatformAdmin(db) {
  const actorId = getMockActiveUserId();
  const actor = db.users.find((u) => u.id === actorId);
  if (!actor || actor.status !== 'active' || !actor.is_platform_admin) {
    throw new Error('صلاحيات مدير المنصة مطلوبة لتنفيذ هذا الإجراء');
  }
  return actor;
}

export const platformAdminService = {
  async getOverview() {
    if (API_MODE === 'mock') {
      await delay(160);
      const db = loadMockDb();
      assertMockPlatformAdmin(db);
      return {
        totalUsers: db.users.length,
        activeUsers: db.users.filter((u) => u.status === 'active').length,
        suspendedUsers: db.users.filter((u) => u.status === 'suspended').length,
        totalCompanies: db.companies.length,
        pendingCompanies: db.companies.filter((c) => c.status === 'pending').length,
        activeCompanies: db.companies.filter((c) => c.status === 'active').length,
        suspendedCompanies: db.companies.filter((c) => c.status === 'suspended').length,
        totalProducts: db.products.filter((p) => !p.deleted_at).length,
        totalBatches: db.batches.length,
        totalCodes: db.verificationCodes.length,
        totalScans: db.verificationLogs.length,
        openAlerts: db.alerts.filter((a) => ['open', 'acknowledged'].includes(a.status)).length,
      };
    }

    return invokeEdgeFunction('platform-admin', { action: 'overview' });
  },

  async listCompanies() {
    if (API_MODE === 'mock') {
      await delay(180);
      const db = loadMockDb();
      assertMockPlatformAdmin(db);
      return db.companies
        .map((c) => {
          const ownerMem = db.memberships.find(
            (m) => m.company_id === c.id && m.role === 'owner'
          );
          const ownerUser = ownerMem
            ? db.users.find((u) => u.id === ownerMem.user_id)
            : null;
          return {
            id: c.id,
            name: c.name,
            slug: c.slug,
            email: c.email,
            phone: c.phone,
            origin_country: c.origin_country,
            status: c.status,
            created_at: c.created_at,
            owner_name: ownerUser?.full_name || '—',
            owner_email: ownerUser?.email || '—',
            members_count: db.memberships.filter(
              (m) => m.company_id === c.id && m.status === 'active'
            ).length,
            products_count: db.products.filter(
              (p) => p.company_id === c.id && !p.deleted_at
            ).length,
            batches_count: db.batches.filter((b) => b.company_id === c.id).length,
            codes_count: db.verificationCodes.filter((vc) => vc.company_id === c.id)
              .length,
            scans_count: db.verificationLogs.filter((vl) => vl.company_id === c.id)
              .length,
          };
        })
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    return invokeEdgeFunction('platform-admin', { action: 'list_companies' });
  },

  async setCompanyStatus(companyId, status) {
    if (API_MODE === 'mock') {
      await delay(180);
      const db = loadMockDb();
      assertMockPlatformAdmin(db);
      const comp = db.companies.find((c) => c.id === companyId);
      if (!comp) throw new Error('الشركة غير موجودة');
      comp.status = status;
      saveMockDb(db);
      return comp;
    }

    return invokeEdgeFunction('platform-admin', {
      action: 'set_company_status',
      companyId,
      status,
    });
  },

  async deleteCompany(companyId) {
    if (API_MODE === 'mock') {
      await delay(200);
      const db = loadMockDb();
      assertMockPlatformAdmin(db);
      db.alerts = db.alerts.filter((x) => x.company_id !== companyId);
      db.verificationLogs = db.verificationLogs.filter(
        (x) => x.company_id !== companyId
      );
      db.verificationCodes = db.verificationCodes.filter(
        (x) => x.company_id !== companyId
      );
      db.batches = db.batches.filter((x) => x.company_id !== companyId);
      db.products = db.products.filter((x) => x.company_id !== companyId);
      db.invitations = db.invitations.filter((x) => x.company_id !== companyId);
      db.memberships = db.memberships.filter((x) => x.company_id !== companyId);
      db.companies = db.companies.filter((x) => x.id !== companyId);
      saveMockDb(db);
      return { deleted: true, id: companyId };
    }

    return invokeEdgeFunction('platform-admin', {
      action: 'delete_company',
      companyId,
    });
  },

  async listUsers() {
    if (API_MODE === 'mock') {
      await delay(180);
      const db = loadMockDb();
      assertMockPlatformAdmin(db);
      return db.users
        .map((u) => ({
          id: u.id,
          full_name: u.full_name,
          email: u.email,
          status: u.status,
          is_platform_admin: Boolean(u.is_platform_admin),
          last_login_at: u.last_login_at,
          created_at: u.created_at,
          companies: db.memberships
            .filter((m) => m.user_id === u.id)
            .map((m) => {
              const comp = db.companies.find((c) => c.id === m.company_id);
              return {
                company_id: m.company_id,
                company_name: comp?.name || '—',
                company_status: comp?.status || '—',
                role: m.role,
                member_status: m.status,
              };
            }),
        }))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    return invokeEdgeFunction('platform-admin', { action: 'list_users' });
  },

  async setUserStatus(userId, status) {
    if (API_MODE === 'mock') {
      await delay(180);
      const db = loadMockDb();
      const actor = assertMockPlatformAdmin(db);
      if (actor.id === userId && status !== 'active') {
        throw new Error('لا يمكن لمدير المنصة تعطيل حسابه الشخصي');
      }
      const target = db.users.find((u) => u.id === userId);
      if (!target) throw new Error('المستخدم غير موجود');
      target.status = status;
      saveMockDb(db);
      return target;
    }

    return invokeEdgeFunction('platform-admin', {
      action: 'set_user_status',
      userId,
      status,
    });
  },
};
