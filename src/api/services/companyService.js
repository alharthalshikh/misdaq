import { getStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import {
  delay,
  getMockActiveUserId,
  loadMockDb,
  makeUuid,
  resolveMockActiveCompanyId,
  saveMockDb,
} from '../mock/mockStore';
import { assertSupabaseConfigured, invokeEdgeFunction, supabase } from '../supabaseClient';

export const companyService = {
  async createCompany(payload) {
    if (API_MODE === 'mock') {
      await delay(260);
      const db = loadMockDb();
      const userId = getMockActiveUserId();
      const user = db.users.find((u) => u.id === userId);
      if (!user || user.status !== 'active') {
        throw new Error('حساب المستخدم غير نشط');
      }

      const name = String(payload?.name || '').trim();
      const rawSlug = String(payload?.slug || '')
        .trim()
        .toLowerCase();
      const slug =
        rawSlug ||
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') ||
        `co-${Date.now().toString(36)}`;

      if (!name) throw new Error('اسم الشركة مطلوب');
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        throw new Error('المعرف المختصر يجب أن يحتوي على حروف إنجليزية وأرقام وشرطات فقط');
      }
      if (db.companies.some((c) => c.slug.toLowerCase() === slug)) {
        throw new Error('هذا المعرف المختصر (slug) مستخدم مسبقاً');
      }

      const company = {
        id: makeUuid(),
        name,
        slug,
        email: payload?.email ? String(payload.email).trim() : null,
        phone: payload?.phone ? String(payload.phone).trim() : null,
        address: payload?.address ? String(payload.address).trim() : null,
        origin_country: payload?.originCountry ? String(payload.originCountry).trim() : null,
        status: user.is_platform_admin ? 'active' : 'pending',
        created_at: new Date().toISOString(),
      };
      const membership = {
        id: makeUuid(),
        company_id: company.id,
        user_id: user.id,
        role: 'owner',
        status: 'active',
        joined_at: new Date().toISOString(),
      };

      db.companies.push(company);
      db.memberships.push(membership);
      saveMockDb(db);
      return { company, membership };
    }

    return invokeEdgeFunction('create-company', payload);
  },

  async updateCompany(companyId, payload) {
    if (API_MODE === 'mock') {
      await delay(200);
      const db = loadMockDb();
      const targetId = companyId || resolveMockActiveCompanyId(db);
      const company = db.companies.find((c) => c.id === targetId);
      if (!company) throw new Error('الشركة غير موجودة');

      if (payload.name !== undefined) company.name = String(payload.name).trim();
      if (payload.email !== undefined) company.email = payload.email || null;
      if (payload.phone !== undefined) company.phone = payload.phone || null;
      if (payload.address !== undefined) company.address = payload.address || null;
      if (payload.originCountry !== undefined) {
        company.origin_country = payload.originCountry || null;
      }
      saveMockDb(db);
      return company;
    }

    assertSupabaseConfigured();
    const { data, error } = await supabase
      .from('companies')
      .update({
        name: payload.name,
        email: payload.email || null,
        phone: payload.phone || null,
        address: payload.address || null,
        origin_country: payload.originCountry || null,
      })
      .eq('id', companyId)
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return data;
  },

  async getMembers(companyId) {
    if (API_MODE === 'mock') {
      await delay(160);
      const db = loadMockDb();
      const actorId = getMockActiveUserId();
      const targetCompanyId = companyId || resolveMockActiveCompanyId(db, actorId);
      const actorMembership = db.memberships.find(
        (m) =>
          m.company_id === targetCompanyId &&
          m.user_id === actorId &&
          m.status === 'active'
      );
      if (!actorMembership) throw new Error('غير مصرح بالوصول لأعضاء هذه الشركة');

      const isAdmin = ['owner', 'admin'].includes(actorMembership.role);
      return db.memberships
        .filter((m) => m.company_id === targetCompanyId)
        .map((m) => {
          const u = db.users.find((usr) => usr.id === m.user_id);
          return {
            membershipId: m.id,
            userId: m.user_id,
            fullName: u?.full_name || 'مستخدم',
            email: isAdmin ? u?.email || null : null,
            role: m.role,
            status: m.status,
            joinedAt: m.joined_at,
            lastLoginAt: isAdmin ? u?.last_login_at || null : null,
          };
        });
    }

    assertSupabaseConfigured();
    const cid = companyId || getStoredCompanyId();
    const { data, error } = await supabase.rpc('get_company_members', {
      p_company_id: cid,
    });
    if (error) throw new Error(error.message);

    return (data || []).map((row) => ({
      membershipId: row.membership_id,
      userId: row.user_id,
      fullName: row.full_name,
      email: row.email,
      role: row.role,
      status: row.status,
      joinedAt: row.joined_at,
      lastLoginAt: row.last_login_at,
    }));
  },

  async getInvitations(companyId) {
    if (API_MODE === 'mock') {
      await delay(140);
      const db = loadMockDb();
      const targetCompanyId = companyId || resolveMockActiveCompanyId(db);
      return db.invitations
        .filter((i) => i.company_id === targetCompanyId)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((i) => ({
          id: i.id,
          companyId: i.company_id,
          email: i.email,
          role: i.role,
          status: i.status,
          expiresAt: i.expires_at,
          createdAt: i.created_at,
        }));
    }

    assertSupabaseConfigured();
    const cid = companyId || getStoredCompanyId();
    const { data, error } = await supabase
      .from('company_invitations')
      .select('id, company_id, email, role, status, expires_at, created_at')
      .eq('company_id', cid)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    return (data || []).map((i) => ({
      id: i.id,
      companyId: i.company_id,
      email: i.email,
      role: i.role,
      status: i.status,
      expiresAt: i.expires_at,
      createdAt: i.created_at,
    }));
  },

  async getMyPendingInvitations() {
    if (API_MODE === 'mock') {
      await delay(120);
      const db = loadMockDb();
      const userId = getMockActiveUserId();
      const user = db.users.find((u) => u.id === userId);
      if (!user) return [];
      const now = Date.now();
      return db.invitations
        .filter(
          (i) =>
            i.status === 'pending' &&
            i.email.toLowerCase() === user.email.toLowerCase() &&
            new Date(i.expires_at).getTime() > now
        )
        .map((i) => {
          const company = db.companies.find((c) => c.id === i.company_id);
          return {
            invitationId: i.id,
            companyId: i.company_id,
            companyName: company?.name || 'شركة',
            role: i.role,
            expiresAt: i.expires_at,
            createdAt: i.created_at,
          };
        });
    }

    assertSupabaseConfigured();
    const { data, error } = await supabase.rpc('get_my_pending_invitations');
    if (error) throw new Error(error.message);
    return (data || []).map((i) => ({
      invitationId: i.invitation_id,
      companyId: i.company_id,
      companyName: i.company_name,
      role: i.role,
      expiresAt: i.expires_at,
      createdAt: i.created_at,
    }));
  },

  async inviteMember({ companyId, email, role }) {
    if (API_MODE === 'mock') {
      await delay(220);
      const db = loadMockDb();
      const actorId = getMockActiveUserId();
      const targetCompanyId = companyId || resolveMockActiveCompanyId(db, actorId);
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail) throw new Error('البريد الإلكتروني مطلوب');

      const activeMember = db.memberships.find((m) => {
        if (m.company_id !== targetCompanyId || m.status !== 'active') return false;
        const u = db.users.find((usr) => usr.id === m.user_id);
        return u && u.email.toLowerCase() === cleanEmail;
      });
      if (activeMember) throw new Error('المستخدم عضو نشط بالفعل في هذه الشركة');

      const token = `inv-${makeUuid().replace(/-/g, '')}`;
      const inv = {
        id: makeUuid(),
        company_id: targetCompanyId,
        email: cleanEmail,
        role: role || 'staff',
        token_preview: token,
        status: 'pending',
        expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
        created_at: new Date().toISOString(),
      };
      db.invitations.unshift(inv);
      saveMockDb(db);

      const invitePath = `/login?invite=${token}`;
      return {
        invitation: {
          id: inv.id,
          companyId: inv.company_id,
          email: inv.email,
          role: inv.role,
          status: inv.status,
          expiresAt: inv.expires_at,
        },
        inviteToken: token,
        invitePath,
        inviteUrl: `${window.location.origin}${invitePath}`,
      };
    }

    return invokeEdgeFunction('invite-member', { companyId, email, role });
  },

  async acceptInvitation(payload) {
    if (API_MODE === 'mock') {
      await delay(220);
      const db = loadMockDb();
      const userId = getMockActiveUserId();
      const user = db.users.find((u) => u.id === userId);
      if (!user) throw new Error('المستخدم غير موجود');

      const inv = db.invitations.find(
        (i) =>
          (payload.invitationId && i.id === payload.invitationId) ||
          (payload.inviteToken && i.token_preview === payload.inviteToken)
      );
      if (!inv || inv.status !== 'pending') throw new Error('الدعوة غير صالحة أو منتهية');
      if (inv.email.toLowerCase() !== user.email.toLowerCase()) {
        throw new Error('البريد الإلكتروني للحساب الحالي لا يطابق بريد الدعوة');
      }

      inv.status = 'accepted';
      const membership = {
        id: makeUuid(),
        company_id: inv.company_id,
        user_id: user.id,
        role: inv.role,
        status: 'active',
        joined_at: new Date().toISOString(),
      };
      db.memberships.push(membership);
      saveMockDb(db);
      return {
        company: db.companies.find((c) => c.id === inv.company_id),
        membership,
      };
    }

    return invokeEdgeFunction('accept-invitation', payload);
  },

  async manageMember({ companyId, membershipId, role, status }) {
    if (API_MODE === 'mock') {
      await delay(200);
      const db = loadMockDb();
      const targetCompanyId = companyId || resolveMockActiveCompanyId(db);
      const target = db.memberships.find(
        (m) => m.company_id === targetCompanyId && m.id === membershipId
      );
      if (!target) throw new Error('العضوية غير موجودة');

      if (target.role === 'owner' && target.status === 'active') {
        const demoting = role && role !== 'owner';
        const deactivating = status && status !== 'active';
        if (demoting || deactivating) {
          const otherOwners = db.memberships.filter(
            (m) =>
              m.company_id === targetCompanyId &&
              m.id !== target.id &&
              m.role === 'owner' &&
              m.status === 'active'
          );
          if (otherOwners.length === 0) {
            throw new Error('لا يمكن تعطيل أو تخفيض دور آخر مالك نشط للشركة');
          }
        }
      }

      if (role) target.role = role;
      if (status) target.status = status;
      saveMockDb(db);
      return target;
    }

    return invokeEdgeFunction('manage-member', {
      action: 'update_member',
      companyId,
      membershipId,
      role,
      status,
    });
  },

  async revokeInvitation({ companyId, invitationId }) {
    if (API_MODE === 'mock') {
      await delay(180);
      const db = loadMockDb();
      const targetCompanyId = companyId || resolveMockActiveCompanyId(db);
      const inv = db.invitations.find(
        (i) => i.company_id === targetCompanyId && i.id === invitationId
      );
      if (!inv || inv.status !== 'pending') {
        throw new Error('الدعوة المعلقة غير موجودة');
      }
      inv.status = 'revoked';
      saveMockDb(db);
      return inv;
    }

    return invokeEdgeFunction('manage-member', {
      action: 'revoke_invitation',
      companyId,
      invitationId,
    });
  },
};
