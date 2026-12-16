import { getStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import { verificationMock } from '../mock/verificationMock';
import { assertSupabaseConfigured, invokeEdgeFunction, supabase } from '../supabaseClient';

export const verificationService = {
  async verifyProduct(code) {
    if (API_MODE === 'mock') {
      return verificationMock.verifyProduct(code);
    }

    return invokeEdgeFunction(
      'verify-product',
      { code: String(code || '').trim() },
      { requireAuth: false }
    );
  },

  async getVerificationEvents(params = {}) {
    if (API_MODE === 'mock') {
      return verificationMock.getVerificationEvents(params);
    }

    assertSupabaseConfigured();
    const companyId = params.companyId || getStoredCompanyId();
    if (!companyId) return [];

    let query = supabase
      .from('verification_log_details')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(params.limit || 200);

    if (params.result && params.result !== 'all') {
      query = query.eq('result', params.result);
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      query = query.or(
        `product_name.ilike.%${q}%,batch_number.ilike.%${q}%,token_last4.ilike.%${q}%`
      );
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    return (data || []).map((row) => ({
      id: row.id,
      companyId: row.company_id,
      codeId: row.code_id,
      unitNumber: row.unit_number,
      batchId: row.batch_id,
      batchNumber: row.batch_number || '—',
      productId: row.product_id,
      productName: row.product_name || 'غير محدد',
      productSku: row.product_sku || '',
      tokenLast4: row.token_last4 || '****',
      codeStatus: row.code_status || 'active',
      result: row.result,
      scanNumberSnapshot: row.scan_number_snapshot,
      countryCode: row.country_code || '—',
      userAgent: row.user_agent || '—',
      createdAt: row.created_at,
    }));
  },
};
