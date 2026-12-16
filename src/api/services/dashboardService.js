import { getStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import { dashboardMock } from '../mock/dashboardMock';
import { assertSupabaseConfigured, supabase } from '../supabaseClient';

export const dashboardService = {
  async getStats(companyIdParam) {
    if (API_MODE === 'mock') {
      return dashboardMock.getStats(companyIdParam);
    }

    assertSupabaseConfigured();
    const companyId = companyIdParam || getStoredCompanyId();
    if (!companyId) {
      return {
        totalProducts: 0,
        verificationsToday: 0,
        counterfeitsDetected: 0,
        activeBatches: 0,
        openAlerts: 0,
      };
    }

    const { data, error } = await supabase.rpc('get_dashboard_kpis', {
      p_company_id: companyId,
    });

    if (error) throw new Error(error.message);

    return {
      totalProducts: Number(data?.totalProducts || 0),
      activeProducts: Number(data?.activeProducts || 0),
      totalBatches: Number(data?.totalBatches || 0),
      activeBatches: Number(data?.activeBatches || 0),
      totalUnits: Number(data?.totalUnits || 0),
      generatedCodes: Number(data?.generatedCodes || 0),
      totalVerifications: Number(data?.totalVerifications || 0),
      verificationsToday: Number(data?.totalVerifications || 0),
      counterfeitsDetected:
        Number(data?.flaggedVerifications || 0) + Number(data?.openAlerts || 0),
      openAlerts: Number(data?.openAlerts || 0),
      criticalAlerts: Number(data?.criticalAlerts || 0),
      recentActivity: data?.recentActivity || [],
    };
  },

  async getRecentVerifications(companyIdParam) {
    if (API_MODE === 'mock') {
      return dashboardMock.getRecentVerifications(companyIdParam);
    }

    assertSupabaseConfigured();
    const companyId = companyIdParam || getStoredCompanyId();
    if (!companyId) return [];

    const { data, error } = await supabase
      .from('verification_log_details')
      .select('id, product_name, token_last4, result, country_code, created_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(6);

    if (error) throw new Error(error.message);

    return (data || []).map((row) => ({
      id: row.id,
      productName: row.product_name || 'منتج مسجل',
      code: row.token_last4 ? `••••-${row.token_last4}` : 'غير معروف',
      status:
        row.result === 'valid' || row.result === 'repeated'
          ? 'authentic'
          : 'counterfeit',
      rawResult: row.result,
      location: row.country_code || 'SA',
      timestamp: row.created_at,
    }));
  },
};
