import { getStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import { delay, loadMockDb, resolveMockActiveCompanyId } from '../mock/mockStore';
import { assertSupabaseConfigured, supabase } from '../supabaseClient';

export const analyticsService = {
  async getSummary(days = 14, companyIdParam) {
    if (API_MODE === 'mock') {
      await delay(200);
      const db = loadMockDb();
      const companyId = companyIdParam || resolveMockActiveCompanyId(db);
      if (!companyId) {
        return {
          days,
          timeseries: [],
          resultBreakdown: [],
          countryBreakdown: [],
          topProducts: [],
        };
      }

      const cutoff = Date.now() - days * 86400_000;
      const logs = db.verificationLogs.filter(
        (l) => l.company_id === companyId && new Date(l.created_at).getTime() >= cutoff
      );

      // Build day buckets
      const timeseries = [];
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
        const dayLogs = logs.filter((l) => l.created_at.slice(0, 10) === d);
        timeseries.push({
          day: d,
          total: dayLogs.length,
          valid: dayLogs.filter((l) => l.result === 'valid').length,
          repeated: dayLogs.filter((l) => l.result === 'repeated').length,
          flagged: dayLogs.filter((l) =>
            ['revoked', 'expired', 'product_inactive'].includes(l.result)
          ).length,
        });
      }

      const resultMap = {};
      const countryMap = {};
      const productMap = {};

      logs.forEach((l) => {
        resultMap[l.result] = (resultMap[l.result] || 0) + 1;
        const country = l.country_code || 'غير محدد';
        countryMap[country] = (countryMap[country] || 0) + 1;

        const vc = db.verificationCodes.find((c) => c.id === l.code_id);
        const b = vc ? db.batches.find((x) => x.id === vc.batch_id) : null;
        const p = b ? db.products.find((x) => x.id === b.product_id) : null;
        if (p) {
          if (!productMap[p.id]) {
            productMap[p.id] = {
              product_id: p.id,
              product_name: p.name,
              product_sku: p.sku,
              total_scans: 0,
              valid_scans: 0,
              flagged_scans: 0,
            };
          }
          productMap[p.id].total_scans += 1;
          if (l.result === 'valid') productMap[p.id].valid_scans += 1;
          if (['repeated', 'revoked', 'expired', 'product_inactive'].includes(l.result)) {
            productMap[p.id].flagged_scans += 1;
          }
        }
      });

      return {
        days,
        timeseries,
        resultBreakdown: Object.entries(resultMap)
          .map(([result, count]) => ({ result, count }))
          .sort((a, b) => b.count - a.count),
        countryBreakdown: Object.entries(countryMap)
          .map(([country_code, count]) => ({ country_code, count }))
          .sort((a, b) => b.count - a.count),
        topProducts: Object.values(productMap)
          .sort((a, b) => b.total_scans - a.total_scans)
          .slice(0, 6),
      };
    }

    assertSupabaseConfigured();
    const companyId = companyIdParam || getStoredCompanyId();
    if (!companyId) {
      return {
        days,
        timeseries: [],
        resultBreakdown: [],
        countryBreakdown: [],
        topProducts: [],
      };
    }

    const { data, error } = await supabase.rpc('get_analytics_summary', {
      p_company_id: companyId,
      p_days: days,
    });
    if (error) throw new Error(error.message);
    return data;
  },
};
