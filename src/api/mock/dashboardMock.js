import { delay, loadMockDb, resolveMockActiveCompanyId } from './mockStore';

export const dashboardMock = {
  async getStats(companyIdParam) {
    await delay(180);
    const db = loadMockDb();
    const companyId = companyIdParam || resolveMockActiveCompanyId(db);
    if (!companyId) {
      return {
        totalProducts: 0,
        verificationsToday: 0,
        counterfeitsDetected: 0,
        activeBatches: 0,
        openAlerts: 0,
      };
    }

    const products = db.products.filter((p) => p.company_id === companyId && !p.deleted_at);
    const batches = db.batches.filter((b) => b.company_id === companyId);
    const logs = db.verificationLogs.filter((l) => l.company_id === companyId);
    const openAlerts = db.alerts.filter(
      (a) => a.company_id === companyId && ['open', 'acknowledged'].includes(a.status)
    );

    const flaggedCount = logs.filter((l) =>
      ['revoked', 'expired', 'product_inactive', 'company_suspended'].includes(l.result)
    ).length;

    return {
      totalProducts: products.length,
      activeProducts: products.filter((p) => p.status === 'active').length,
      totalBatches: batches.length,
      activeBatches: batches.filter((b) => b.status === 'active').length,
      totalVerifications: logs.length,
      verificationsToday: logs.length,
      counterfeitsDetected: flaggedCount + openAlerts.length,
      openAlerts: openAlerts.length,
    };
  },

  async getRecentVerifications(companyIdParam) {
    await delay(180);
    const db = loadMockDb();
    const companyId = companyIdParam || resolveMockActiveCompanyId(db);
    if (!companyId) return [];

    return db.verificationLogs
      .filter((l) => l.company_id === companyId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 6)
      .map((l) => {
        const vc = db.verificationCodes.find((c) => c.id === l.code_id);
        const batch = vc ? db.batches.find((b) => b.id === vc.batch_id) : null;
        const prod = batch ? db.products.find((p) => p.id === batch.product_id) : null;
        const isAuthentic = l.result === 'valid' || l.result === 'repeated';
        return {
          id: l.id,
          productName: prod?.name || 'منتج مسجل',
          code: vc?.token_last4 ? `••••-${vc.token_last4}` : 'غير معروف',
          status: isAuthentic ? 'authentic' : 'counterfeit',
          rawResult: l.result,
          location: l.country_code || 'SA',
          timestamp: l.created_at,
        };
      });
  },
};
