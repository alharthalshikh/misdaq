import {
  delay,
  generateMockToken,
  getMockActiveUserId,
  loadMockDb,
  makeUuid,
  resolveMockActiveCompanyId,
  sanitizeCsvCell,
  saveMockDb,
} from './mockStore';

function formatBatch(db, b) {
  const product = db.products.find(
    (p) => p.company_id === b.company_id && p.id === b.product_id
  );
  const generatedCodesCount = db.verificationCodes.filter(
    (c) => c.company_id === b.company_id && c.batch_id === b.id
  ).length;

  return {
    id: b.id,
    companyId: b.company_id,
    productId: b.product_id,
    productName: product ? product.name : 'منتج محدد',
    productSku: product ? product.sku : '',
    batchNumber: b.batch_number,
    quantity: b.quantity,
    generatedCount: Math.max(
      generatedCodesCount,
      b.generation_status === 'completed' ? b.quantity : 0
    ),
    storedPreviewCount: generatedCodesCount,
    manufacturingDate: b.manufacturing_date,
    expiryDate: b.expiry_date || null,
    originCountry: b.origin_country || product?.origin_country || '',
    // Keep uppercase display status compatibility for BatchesPage while backing lowercase DB value
    status: String(b.status || 'active').toUpperCase(),
    dbStatus: String(b.status || 'active').toLowerCase(),
    generationStatus: b.generation_status || 'pending',
    exportStatus: b.export_status || 'not_exported',
    codesExportedAt: b.codes_exported_at,
    exportExpiresAt: b.export_expires_at,
    createdAt: b.created_at,
  };
}

export const batchMock = {
  async getBatches(params = {}) {
    await delay(180);
    const db = loadMockDb();
    const companyId = params.companyId || resolveMockActiveCompanyId(db);
    if (!companyId) return [];

    let list = db.batches
      .filter((b) => b.company_id === companyId)
      .map((b) => formatBatch(db, b));

    if (params.search) {
      const q = params.search.trim().toLowerCase();
      list = list.filter(
        (b) =>
          b.batchNumber.toLowerCase().includes(q) ||
          b.productName.toLowerCase().includes(q)
      );
    }

    if (params.productId && params.productId !== 'all') {
      list = list.filter((b) => String(b.productId) === String(params.productId));
    }

    if (params.status && params.status !== 'all') {
      const target = String(params.status).toLowerCase();
      list = list.filter((b) => b.dbStatus === target);
    }

    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  async createBatch(data) {
    await delay(260);
    const db = loadMockDb();
    const userId = getMockActiveUserId();
    const companyId = data.companyId || resolveMockActiveCompanyId(db, userId);
    if (!companyId) throw new Error('يجب تحديد الشركة أولاً');

    const product = db.products.find(
      (p) =>
        p.company_id === companyId &&
        String(p.id) === String(data.productId) &&
        !p.deleted_at
    );
    if (!product || product.status !== 'active') {
      throw new Error('لا يمكن إصدار دفعة لمنتج غير نشط أو غير تابع للشركة');
    }

    const batchNumber = String(data.batchNumber || '').trim();
    const quantity = Number(data.quantity);
    if (!batchNumber || !Number.isInteger(quantity) || quantity <= 0) {
      throw new Error('رقم الدفعة والكمية الصحيحة مطلوبان');
    }

    if (data.expiryDate && data.manufacturingDate && data.expiryDate < data.manufacturingDate) {
      throw new Error('تاريخ الانتهاء لا يمكن أن يسبق تاريخ التصنيع');
    }

    const dup = db.batches.find(
      (b) => b.company_id === companyId && b.batch_number.toLowerCase() === batchNumber.toLowerCase()
    );
    if (dup) {
      throw new Error('رقم الدفعة مستخدم بالفعل ضمن هذه الشركة');
    }

    const newBatch = {
      id: makeUuid(),
      company_id: companyId,
      product_id: product.id,
      batch_number: batchNumber,
      quantity,
      manufacturing_date: data.manufacturingDate,
      expiry_date: data.expiryDate || null,
      origin_country: data.originCountry || product.origin_country || null,
      status: 'active',
      generation_status: 'pending',
      export_status: 'not_exported',
      codes_exported_at: null,
      export_expires_at: null,
      created_by: userId,
      created_at: new Date().toISOString(),
    };

    db.batches.unshift(newBatch);
    saveMockDb(db);
    return formatBatch(db, newBatch);
  },

  async updateBatchStatus(batchId, status) {
    await delay(180);
    const db = loadMockDb();
    const companyId = resolveMockActiveCompanyId(db);
    const batch = db.batches.find(
      (b) => b.company_id === companyId && String(b.id) === String(batchId)
    );
    if (!batch) throw new Error('الدفعة غير موجودة');

    const normalized = String(status).toLowerCase();
    batch.status = ['active', 'completed', 'revoked'].includes(normalized)
      ? normalized
      : 'active';

    if (batch.status === 'revoked') {
      db.verificationCodes.forEach((c) => {
        if (c.company_id === companyId && c.batch_id === batch.id) {
          c.status = 'revoked';
        }
      });
    }

    saveMockDb(db);
    return formatBatch(db, batch);
  },

  async generateBatchQRCodes(batchId) {
    await delay(320);
    const db = loadMockDb();
    const companyId = resolveMockActiveCompanyId(db);
    const batch = db.batches.find(
      (b) => b.company_id === companyId && String(b.id) === String(batchId)
    );
    if (!batch) throw new Error('الدفعة غير موجودة');
    if (batch.status === 'revoked') {
      throw new Error('لا يمكن توليد رموز لدفعة ملغاة');
    }

    let batchCodes = db.verificationCodes.filter(
      (c) => c.company_id === companyId && c.batch_id === batch.id
    );

    // Keep localStorage fast while storing real verifiable unit records (up to 500 or batch.quantity)
    const targetToMaterialize = Math.min(batch.quantity, 250);
    if (batchCodes.length < targetToMaterialize) {
      const startUnit = batchCodes.length + 1;
      for (let unit = startUnit; unit <= targetToMaterialize; unit++) {
        const raw = generateMockToken('MSDQ');
        const record = {
          id: makeUuid(),
          company_id: companyId,
          batch_id: batch.id,
          unit_number: unit,
          hmac_key_version: 1,
          enc_key_version: 'enc_v1',
          token_last4: raw.slice(-4),
          raw_token_preview: raw,
          has_ciphertext: true,
          status: 'active',
          scan_count: 0,
          first_verified_at: null,
          last_verified_at: null,
          created_at: new Date().toISOString(),
        };
        db.verificationCodes.push(record);
        batchCodes.push(record);
      }
      batch.generation_status = 'completed';
      batch.export_status =
        batch.export_status === 'purged' ? 'purged' : 'exported';
      batch.codes_exported_at = batch.codes_exported_at || new Date().toISOString();
      batch.export_expires_at =
        batch.export_expires_at ||
        new Date(Date.now() + 24 * 3600_000).toISOString();
      saveMockDb(db);
    }

    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://bshar.app';

    const sampleCodes = batchCodes.slice(0, 8).map((c) => {
      const code = c.raw_token_preview || `BSHAR-${c.token_last4}`;
      return {
        codeId: c.id,
        unitIndex: c.unit_number,
        code,
        secretHash: `hmac-v${c.hmac_key_version}:${c.id.slice(0, 8)}...`,
        verificationUrl: `${origin}/verify/${code}`,
        status: c.status,
      };
    });

    return {
      batchId: batch.id,
      batchNumber: batch.batch_number,
      totalQuantity: batch.quantity,
      generatedCount: batch.quantity,
      sampleCodes,
    };
  },

  async getCodesDirectory(params = {}) {
    await delay(160);
    const db = loadMockDb();
    const companyId = params.companyId || resolveMockActiveCompanyId(db);
    if (!companyId) return [];

    let list = db.verificationCodes
      .filter((c) => c.company_id === companyId)
      .map((c) => {
        const b = db.batches.find((x) => x.id === c.batch_id);
        const p = b ? db.products.find((x) => x.id === b.product_id) : null;
        return {
          id: c.id,
          companyId: c.company_id,
          unitNumber: c.unit_number,
          batchId: c.batch_id,
          batchNumber: b?.batch_number || '—',
          batchStatus: b?.status || 'active',
          exportStatus: b?.export_status || 'not_exported',
          exportExpiresAt: b?.export_expires_at || null,
          productId: p?.id || null,
          productName: p?.name || '—',
          productSku: p?.sku || '',
          hmacKeyVersion: c.hmac_key_version,
          encKeyVersion: c.enc_key_version,
          tokenLast4: c.token_last4,
          previewCode: c.has_ciphertext ? c.raw_token_preview : null,
          status: c.status,
          scanCount: c.scan_count,
          firstVerifiedAt: c.first_verified_at,
          lastVerifiedAt: c.last_verified_at,
          createdAt: c.created_at,
        };
      });

    if (params.batchId && params.batchId !== 'all') {
      list = list.filter((c) => c.batchId === params.batchId);
    }
    if (params.status && params.status !== 'all') {
      list = list.filter((c) => c.status === params.status);
    }
    if (params.search) {
      const q = params.search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          (c.tokenLast4 && c.tokenLast4.toLowerCase().includes(q)) ||
          c.batchNumber.toLowerCase().includes(q) ||
          c.productName.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  async exportBatchCsv(batchId) {
    await delay(220);
    const db = loadMockDb();
    const companyId = resolveMockActiveCompanyId(db);
    const batch = db.batches.find(
      (b) => b.company_id === companyId && String(b.id) === String(batchId)
    );
    if (!batch) throw new Error('الدفعة غير موجودة');
    if (batch.export_status === 'purged') {
      throw new Error('تم مسح نسخ الطباعة المشفرة لهذه الدفعة نهائياً لحماية الأمان.');
    }

    const product = db.products.find((p) => p.id === batch.product_id);
    const codes = db.verificationCodes
      .filter((c) => c.company_id === companyId && c.batch_id === batch.id && c.has_ciphertext)
      .sort((a, b) => a.unit_number - b.unit_number);

    if (codes.length === 0) {
      throw new Error('لم يتم توليد أكواد للدفعة بعد أو انتهت نافذة الطباعة.');
    }

    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://bshar.app';

    const header =
      'unit_number,batch_number,product_name,product_sku,verification_code,verification_url,status,token_last4';
    const lines = codes.map((c) => {
      const code = c.raw_token_preview || `BSHAR-${c.token_last4}`;
      return [
        c.unit_number,
        sanitizeCsvCell(batch.batch_number),
        sanitizeCsvCell(product?.name || ''),
        sanitizeCsvCell(product?.sku || ''),
        sanitizeCsvCell(code),
        sanitizeCsvCell(`${origin}/verify/${code}`),
        sanitizeCsvCell(c.status),
        sanitizeCsvCell(c.token_last4),
      ].join(',');
    });

    batch.export_status = 'exported';
    batch.codes_exported_at = batch.codes_exported_at || new Date().toISOString();
    batch.export_expires_at =
      batch.export_expires_at ||
      new Date(Date.now() + 24 * 3600_000).toISOString();
    saveMockDb(db);

    return {
      filename: `misdaq-batch-${batch.batch_number}.csv`,
      csv: '\uFEFF' + [header, ...lines].join('\r\n'),
      count: codes.length,
    };
  },

  async purgeBatchCiphertexts(batchId) {
    await delay(200);
    const db = loadMockDb();
    const companyId = resolveMockActiveCompanyId(db);
    const batch = db.batches.find(
      (b) => b.company_id === companyId && String(b.id) === String(batchId)
    );
    if (!batch) throw new Error('الدفعة غير موجودة');

    let purged = 0;
    db.verificationCodes.forEach((c) => {
      if (c.company_id === companyId && c.batch_id === batch.id && c.has_ciphertext) {
        c.has_ciphertext = false;
        c.enc_key_version = null;
        delete c.raw_token_preview;
        purged += 1;
      }
    });

    batch.export_status = 'purged';
    saveMockDb(db);
    return { batch_id: batch.id, export_status: 'purged', purged_codes_count: purged };
  },

  async revokeCode({ codeId, batchId }) {
    await delay(200);
    const db = loadMockDb();
    const companyId = resolveMockActiveCompanyId(db);

    if (codeId) {
      const code = db.verificationCodes.find(
        (c) => c.company_id === companyId && c.id === codeId
      );
      if (!code) throw new Error('رمز التحقق غير موجود');
      code.status = 'revoked';
      saveMockDb(db);
      return { scope: 'code', code_id: code.id, revoked_count: 1 };
    }

    if (batchId) {
      return this.updateBatchStatus(batchId, 'revoked');
    }

    throw new Error('يجب تحديد رمز أو دفعة للإلغاء');
  },
};
