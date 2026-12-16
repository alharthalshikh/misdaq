import {
  delay,
  loadMockDb,
  makeUuid,
  resolveMockActiveCompanyId,
  saveMockDb,
} from './mockStore';

function upsertMockAlert(db, { companyId, codeId, logId, alertType, severity, title, description, scanCount, countryCode }) {
  const existing = db.alerts.find(
    (a) =>
      a.company_id === companyId &&
      a.code_id === codeId &&
      a.alert_type === alertType &&
      ['open', 'acknowledged'].includes(a.status)
  );
  if (existing) {
    existing.log_id = logId;
    existing.severity = severity;
    existing.description = description;
    existing.scan_count_snapshot = scanCount;
    existing.country_code = countryCode || existing.country_code;
    existing.updated_at = new Date().toISOString();
    return;
  }

  db.alerts.unshift({
    id: makeUuid(),
    company_id: companyId,
    code_id: codeId,
    log_id: logId,
    alert_type: alertType,
    severity,
    status: 'open',
    title,
    description,
    scan_count_snapshot: scanCount,
    country_code: countryCode || null,
    resolution_note: null,
    resolved_by: null,
    resolved_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
}

export const verificationMock = {
  async verifyProduct(rawCode) {
    await delay(280);
    const db = loadMockDb();
    const cleanCode = String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '');

    if (!cleanCode || cleanCode.length < 4) {
      throw new Error('يرجى إدخال رمز تحقق صالح');
    }

    const codeRec = db.verificationCodes.find(
      (c) => (c.raw_token_preview && c.raw_token_preview.toUpperCase() === cleanCode) ||
        (`BSHAR-${c.token_last4}` === cleanCode && !c.raw_token_preview && cleanCode.length <= 10)
    );

    // Note: keep realistic demo shortcut for BSHAR-005 if user previously purged batch 3
    if (!codeRec) {
      const logEntry = {
        id: makeUuid(),
        company_id: null,
        code_id: null,
        result: 'unknown',
        scan_number_snapshot: null,
        country_code: 'SA',
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser',
        created_at: new Date().toISOString(),
      };
      db.verificationLogs.unshift(logEntry);
      saveMockDb(db);
      return {
        status: 'counterfeit',
        result: 'unknown',
        verificationCount: 0,
      };
    }

    const batch = db.batches.find(
      (b) => b.company_id === codeRec.company_id && b.id === codeRec.batch_id
    );
    const product = batch
      ? db.products.find((p) => p.company_id === batch.company_id && p.id === batch.product_id)
      : null;
    const company = db.companies.find((c) => c.id === codeRec.company_id);

    codeRec.scan_count = (codeRec.scan_count || 0) + 1;
    codeRec.first_verified_at = codeRec.first_verified_at || new Date().toISOString();
    codeRec.last_verified_at = new Date().toISOString();

    const today = new Date().toISOString().slice(0, 10);
    let result = 'valid';
    if (company?.status !== 'active') {
      result = 'company_suspended';
    } else if (codeRec.status === 'revoked' || batch?.status === 'revoked') {
      result = 'revoked';
    } else if (!product || product.deleted_at || product.status !== 'active') {
      result = 'product_inactive';
    } else if (batch?.expiry_date && batch.expiry_date < today) {
      result = 'expired';
    } else if (codeRec.scan_count > 1) {
      result = 'repeated';
    }

    const logEntry = {
      id: makeUuid(),
      company_id: codeRec.company_id,
      code_id: codeRec.id,
      result,
      scan_number_snapshot: codeRec.scan_count,
      country_code: 'SA',
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : 'Browser',
      created_at: new Date().toISOString(),
    };
    db.verificationLogs.unshift(logEntry);

    if (company?.status === 'active') {
      if (result === 'revoked') {
        upsertMockAlert(db, {
          companyId: codeRec.company_id,
          codeId: codeRec.id,
          logId: logEntry.id,
          alertType: 'revoked_code_scan',
          severity: 'high',
          title: 'محاولة مسح رمز ملغى',
          description: `تم رصد مسح على رمز تحقق تم إلغاؤه مسبقاً ضمن الدفعة ${batch?.batch_number || '—'}.`,
          scanCount: codeRec.scan_count,
          countryCode: 'SA',
        });
      } else if (result === 'expired') {
        upsertMockAlert(db, {
          companyId: codeRec.company_id,
          codeId: codeRec.id,
          logId: logEntry.id,
          alertType: 'expired_code_scan',
          severity: 'medium',
          title: 'مسح منتج منتهي الصلاحية',
          description: `تم مسح وحدة تابعة للدفعة ${batch?.batch_number || '—'} بعد انتهاء الصلاحية.`,
          scanCount: codeRec.scan_count,
          countryCode: 'SA',
        });
      } else if (result === 'product_inactive') {
        upsertMockAlert(db, {
          companyId: codeRec.company_id,
          codeId: codeRec.id,
          logId: logEntry.id,
          alertType: 'inactive_product_scan',
          severity: 'medium',
          title: 'مسح رمز لمنتج غير نشط',
          description: `تم مسح رمز مرتبط بمنتج غير نشط (${product?.name || ''}).`,
          scanCount: codeRec.scan_count,
          countryCode: 'SA',
        });
      }

      if (codeRec.scan_count >= 5) {
        upsertMockAlert(db, {
          companyId: codeRec.company_id,
          codeId: codeRec.id,
          logId: logEntry.id,
          alertType: 'high_scan_frequency',
          severity: codeRec.scan_count >= 10 ? 'critical' : 'high',
          title: 'تكرار مسح مرتفع لنفس الرمز',
          description: `وصل عدد مرات مسح الرمز (${codeRec.token_last4}) إلى ${codeRec.scan_count} مرة؛ يوصى بالمراجعة.`,
          scanCount: codeRec.scan_count,
          countryCode: 'SA',
        });
      }
    }

    saveMockDb(db);

    return {
      status: result === 'valid' || result === 'repeated' ? 'authentic' : result,
      result,
      name: product?.name || 'منتج مسجل',
      category: product?.category || 'عام',
      batch: batch?.batch_number || '—',
      manufacturingDate: batch?.manufacturing_date || null,
      expiryDate: batch?.expiry_date || null,
      origin:
        batch?.origin_country ||
        product?.origin_country ||
        company?.origin_country ||
        'غير محدد',
      manufacturer: company?.name || 'جهة مصنّعة مسجلة',
      verificationCount: codeRec.scan_count,
      firstVerifiedAt: codeRec.first_verified_at,
      lastVerifiedAt: codeRec.last_verified_at,
    };
  },

  async getVerificationEvents(params = {}) {
    await delay(170);
    const db = loadMockDb();
    const companyId = params.companyId || resolveMockActiveCompanyId(db);
    if (!companyId) return [];

    let list = db.verificationLogs
      .filter((l) => l.company_id === companyId)
      .map((l) => {
        const vc = db.verificationCodes.find((c) => c.id === l.code_id);
        const batch = vc ? db.batches.find((b) => b.id === vc.batch_id) : null;
        const prod = batch ? db.products.find((p) => p.id === batch.product_id) : null;
        return {
          id: l.id,
          companyId: l.company_id,
          codeId: l.code_id,
          unitNumber: vc?.unit_number || null,
          batchId: batch?.id || null,
          batchNumber: batch?.batch_number || '—',
          productId: prod?.id || null,
          productName: prod?.name || 'غير محدد',
          productSku: prod?.sku || '',
          tokenLast4: vc?.token_last4 || '****',
          codeStatus: vc?.status || 'active',
          result: l.result,
          scanNumberSnapshot: l.scan_number_snapshot,
          countryCode: l.country_code || '—',
          userAgent: l.user_agent || '—',
          createdAt: l.created_at,
        };
      });

    if (params.result && params.result !== 'all') {
      list = list.filter((e) => e.result === params.result);
    }
    if (params.search) {
      const q = params.search.trim().toLowerCase();
      list = list.filter(
        (e) =>
          e.productName.toLowerCase().includes(q) ||
          e.batchNumber.toLowerCase().includes(q) ||
          e.tokenLast4.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },
};
