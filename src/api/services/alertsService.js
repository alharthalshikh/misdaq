import { getStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import {
  delay,
  getMockActiveUserId,
  loadMockDb,
  resolveMockActiveCompanyId,
  saveMockDb,
} from '../mock/mockStore';
import { assertSupabaseConfigured, supabase } from '../supabaseClient';

export const alertsService = {
  async getAlerts(params = {}) {
    if (API_MODE === 'mock') {
      await delay(170);
      const db = loadMockDb();
      const companyId = params.companyId || resolveMockActiveCompanyId(db);
      if (!companyId) return [];

      let list = db.alerts
        .filter((a) => a.company_id === companyId)
        .map((a) => {
          const vc = db.verificationCodes.find((c) => c.id === a.code_id);
          const batch = vc ? db.batches.find((b) => b.id === vc.batch_id) : null;
          const prod = batch ? db.products.find((p) => p.id === batch.product_id) : null;
          return {
            id: a.id,
            companyId: a.company_id,
            codeId: a.code_id,
            alertType: a.alert_type,
            severity: a.severity,
            status: a.status,
            title: a.title,
            description: a.description,
            scanCountSnapshot: a.scan_count_snapshot,
            countryCode: a.country_code || '—',
            resolutionNote: a.resolution_note || '',
            resolvedAt: a.resolved_at,
            createdAt: a.created_at,
            updatedAt: a.updated_at,
            tokenLast4: vc?.token_last4 || '****',
            batchNumber: batch?.batch_number || '—',
            productName: prod?.name || 'غير محدد',
          };
        });

      if (params.status && params.status !== 'all') {
        list = list.filter((a) => a.status === params.status);
      }
      if (params.severity && params.severity !== 'all') {
        list = list.filter((a) => a.severity === params.severity);
      }
      return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    assertSupabaseConfigured();
    const companyId = params.companyId || getStoredCompanyId();
    if (!companyId) return [];

    let query = supabase
      .from('alerts')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (params.status && params.status !== 'all') {
      query = query.eq('status', params.status);
    }
    if (params.severity && params.severity !== 'all') {
      query = query.eq('severity', params.severity);
    }

    const { data: alertRows, error } = await query;
    if (error) throw new Error(error.message);

    const codeIds = [...new Set((alertRows || []).map((a) => a.code_id).filter(Boolean))];
    let codesById = {};
    if (codeIds.length > 0) {
      const { data: codeDetails } = await supabase
        .from('verification_code_details')
        .select('id, token_last4, batch_number, product_name')
        .in('id', codeIds);
      (codeDetails || []).forEach((c) => {
        codesById[c.id] = c;
      });
    }

    return (alertRows || []).map((a) => {
      const meta = a.code_id ? codesById[a.code_id] : null;
      return {
        id: a.id,
        companyId: a.company_id,
        codeId: a.code_id,
        alertType: a.alert_type,
        severity: a.severity,
        status: a.status,
        title: a.title,
        description: a.description,
        scanCountSnapshot: a.scan_count_snapshot,
        countryCode: a.country_code || '—',
        resolutionNote: a.resolution_note || '',
        resolvedAt: a.resolved_at,
        createdAt: a.created_at,
        updatedAt: a.updated_at,
        tokenLast4: meta?.token_last4 || '****',
        batchNumber: meta?.batch_number || '—',
        productName: meta?.product_name || 'غير محدد',
      };
    });
  },

  async updateAlertStatus(alertId, { status, resolutionNote }) {
    if (API_MODE === 'mock') {
      await delay(180);
      const db = loadMockDb();
      const userId = getMockActiveUserId();
      const companyId = resolveMockActiveCompanyId(db, userId);
      const alert = db.alerts.find(
        (a) => a.company_id === companyId && a.id === alertId
      );
      if (!alert) throw new Error('التنبيه غير موجود');

      alert.status = status;
      if (resolutionNote !== undefined) alert.resolution_note = resolutionNote;
      alert.resolved_by = userId;
      alert.resolved_at =
        status === 'resolved' || status === 'dismissed'
          ? new Date().toISOString()
          : null;
      alert.updated_at = new Date().toISOString();
      saveMockDb(db);
      return alert;
    }

    assertSupabaseConfigured();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('يرجى تسجيل الدخول');

    const isDone = status === 'resolved' || status === 'dismissed';
    const { data, error } = await supabase
      .from('alerts')
      .update({
        status,
        resolution_note: resolutionNote ?? null,
        resolved_by: user.id,
        resolved_at: isDone ? new Date().toISOString() : null,
      })
      .eq('id', alertId)
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return data;
  },
};
