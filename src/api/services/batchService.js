import { getStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import { batchMock } from '../mock/batchMock';
import {
  assertSupabaseConfigured,
  downloadEdgeCsv,
  invokeEdgeFunction,
  supabase,
} from '../supabaseClient';

function mapSupabaseBatch(b) {
  return {
    id: b.id,
    companyId: b.company_id,
    productId: b.product_id,
    productName: b.products?.name || 'منتج محدد',
    productSku: b.products?.sku || '',
    batchNumber: b.batch_number,
    quantity: b.quantity,
    generatedCount: b.generation_status === 'completed' ? b.quantity : 0,
    manufacturingDate: b.manufacturing_date,
    expiryDate: b.expiry_date || null,
    originCountry: b.origin_country || b.products?.origin_country || '',
    status: String(b.status || 'active').toUpperCase(),
    dbStatus: String(b.status || 'active').toLowerCase(),
    generationStatus: b.generation_status || 'pending',
    exportStatus: b.export_status || 'not_exported',
    codesExportedAt: b.codes_exported_at,
    exportExpiresAt: b.export_expires_at,
    createdAt: b.created_at,
  };
}

function mapSupabaseCodeRow(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    unitId: row.unit_id,
    unitNumber: row.unit_number,
    batchId: row.batch_id,
    batchNumber: row.batch_number,
    batchStatus: row.batch_status,
    exportStatus: row.export_status,
    exportExpiresAt: row.export_expires_at,
    productId: row.product_id,
    productName: row.product_name,
    productSku: row.product_sku,
    hmacKeyVersion: row.hmac_key_version,
    encKeyVersion: row.enc_key_version,
    tokenLast4: row.token_last4,
    previewCode: null,
    status: row.status,
    scanCount: row.scan_count,
    firstVerifiedAt: row.first_verified_at,
    lastVerifiedAt: row.last_verified_at,
    createdAt: row.created_at,
  };
}

function applySupabaseCodeFilters(query, params) {
  let q = query;
  if (params.batchId && params.batchId !== 'all') {
    q = q.eq('batch_id', params.batchId);
  }
  if (params.status && params.status !== 'all') {
    q = q.eq('status', params.status);
  }
  if (params.search && params.search.trim()) {
    const rawSearch = params.search.trim();
    const numericMatch = rawSearch.match(/^#?(\d+)$/);
    if (numericMatch) {
      const unitNum = Number(numericMatch[1]);
      const cleanDigits = numericMatch[1];
      q = q.or(
        `unit_number.eq.${unitNum},token_last4.ilike.%${cleanDigits}%,batch_number.ilike.%${cleanDigits}%`
      );
    } else {
      q = q.or(
        `token_last4.ilike.%${rawSearch}%,batch_number.ilike.%${rawSearch}%,product_name.ilike.%${rawSearch}%`
      );
    }
  }
  return q;
}

export const batchService = {
  async getBatches(params = {}) {
    if (API_MODE === 'mock') {
      return batchMock.getBatches(params);
    }

    assertSupabaseConfigured();
    const companyId = params.companyId || getStoredCompanyId();
    if (!companyId) return [];

    let query = supabase
      .from('batches')
      .select(
        'id, company_id, product_id, batch_number, quantity, manufacturing_date, expiry_date, origin_country, status, generation_status, export_status, codes_exported_at, export_expires_at, created_at, products(id, name, sku, origin_country)'
      )
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });

    if (params.productId && params.productId !== 'all') {
      query = query.eq('product_id', params.productId);
    }
    if (params.status && params.status !== 'all') {
      query = query.eq('status', String(params.status).toLowerCase());
    }
    if (params.search && params.search.trim()) {
      query = query.ilike('batch_number', `%${params.search.trim()}%`);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data || []).map(mapSupabaseBatch);
  },

  async createBatch(data) {
    if (API_MODE === 'mock') {
      return batchMock.createBatch(data);
    }

    assertSupabaseConfigured();
    const companyId = data.companyId || getStoredCompanyId();
    if (!companyId) throw new Error('يجب تحديد الشركة أولاً');

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('يرجى تسجيل الدخول أولاً');

    const { data: inserted, error } = await supabase
      .from('batches')
      .insert({
        company_id: companyId,
        product_id: data.productId,
        batch_number: String(data.batchNumber || '').trim(),
        quantity: Number(data.quantity),
        manufacturing_date: data.manufacturingDate,
        expiry_date: data.expiryDate || null,
        origin_country: data.originCountry ? String(data.originCountry).trim() : null,
        status: 'active',
        created_by: user.id,
      })
      .select(
        'id, company_id, product_id, batch_number, quantity, manufacturing_date, expiry_date, origin_country, status, generation_status, export_status, codes_exported_at, export_expires_at, created_at, products(id, name, sku, origin_country)'
      )
      .single();

    if (error) throw new Error(error.message);
    return mapSupabaseBatch(inserted);
  },

  async updateBatchStatus(batchId, status) {
    if (API_MODE === 'mock') {
      return batchMock.updateBatchStatus(batchId, status);
    }

    assertSupabaseConfigured();
    const normalized = String(status).toLowerCase();

    if (normalized === 'revoked') {
      await invokeEdgeFunction('revoke-code', { batchId });
    } else {
      const { error } = await supabase
        .from('batches')
        .update({ status: normalized })
        .eq('id', batchId);
      if (error) throw new Error(error.message);
    }

    const { data: updated, error: fetchErr } = await supabase
      .from('batches')
      .select(
        'id, company_id, product_id, batch_number, quantity, manufacturing_date, expiry_date, origin_country, status, generation_status, export_status, codes_exported_at, export_expires_at, created_at, products(id, name, sku, origin_country)'
      )
      .eq('id', batchId)
      .single();

    if (fetchErr) throw new Error(fetchErr.message);
    return mapSupabaseBatch(updated);
  },

  async generateBatchQRCodes(batchId, options = {}) {
    if (API_MODE === 'mock') {
      return batchMock.generateBatchQRCodes(batchId);
    }

    const genRes = await invokeEdgeFunction('generate-batch-codes', {
      batchId,
      chunkSize: options.chunkSize || 1000,
      storePrintCiphertext: options.storePrintCiphertext !== false,
    });

    let sampleCodes = [];
    try {
      const exportPreview = await invokeEdgeFunction('export-batch-codes', {
        batchId,
        format: 'json',
      });
      sampleCodes = (exportPreview?.codes || []).slice(0, 8).map((c) => ({
        codeId: c.codeId,
        unitIndex: c.unitNumber,
        code: c.verificationCode,
        secretHash: `hmac-encrypted:${c.tokenLast4}`,
        verificationUrl: c.verificationUrl,
        status: c.status,
      }));
    } catch {
      sampleCodes = [];
    }

    return {
      batchId,
      totalQuantity: genRes.quantity,
      generatedCount: genRes.total_generated,
      remainingUnits: genRes.remaining_units,
      hasMore: genRes.has_more,
      sampleCodes,
    };
  },

  async getCodesDirectory(params = {}) {
    if (API_MODE === 'mock') {
      return batchMock.getCodesDirectory(params);
    }

    assertSupabaseConfigured();
    const companyId = params.companyId || getStoredCompanyId();
    if (!companyId) return [];

    let query = supabase
      .from('verification_code_details')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .order('unit_number', { ascending: true })
      .limit(params.limit || 200);

    query = applySupabaseCodeFilters(query, params);

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    return (data || []).map(mapSupabaseCodeRow);
  },

  async getCodesDirectoryPage(params = {}) {
    const pageSize = Math.min(Math.max(Number(params.pageSize) || 50, 10), 200);
    const requestedPage = Math.max(Number(params.page) || 1, 1);

    if (API_MODE === 'mock') {
      let list = await batchMock.getCodesDirectory(params);
      if (params.search && params.search.trim()) {
        const raw = params.search.trim();
        const numMatch = raw.match(/^#?(\d+)$/);
        if (numMatch) {
          const allUnfiltered = await batchMock.getCodesDirectory({
            companyId: params.companyId,
            batchId: params.batchId,
            status: params.status,
          });
          const unitNum = Number(numMatch[1]);
          const q = numMatch[1].toLowerCase();
          list = allUnfiltered.filter(
            (c) =>
              Number(c.unitNumber) === unitNum ||
              (c.tokenLast4 && c.tokenLast4.toLowerCase().includes(q)) ||
              c.batchNumber.toLowerCase().includes(q)
          );
        }
      }
      if (params.batchId && params.batchId !== 'all') {
        list = [...list].sort((a, b) => Number(a.unitNumber) - Number(b.unitNumber));
      }
      const totalCount = list.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const from = (page - 1) * pageSize;
      return {
        items: list.slice(from, from + pageSize),
        totalCount,
        activeCount: list.filter((c) => c.status === 'active').length,
        revokedCount: list.filter((c) => c.status === 'revoked').length,
        page,
        pageSize,
        totalPages,
      };
    }

    assertSupabaseConfigured();
    const companyId = params.companyId || getStoredCompanyId();
    if (!companyId) {
      return {
        items: [],
        totalCount: 0,
        activeCount: 0,
        revokedCount: 0,
        page: 1,
        pageSize,
        totalPages: 1,
      };
    }

    const from = (requestedPage - 1) * pageSize;
    const to = from + pageSize - 1;

    let dataQuery = supabase
      .from('verification_code_details')
      .select('*', { count: 'exact' })
      .eq('company_id', companyId);

    dataQuery = applySupabaseCodeFilters(dataQuery, params);
    if (params.batchId && params.batchId !== 'all') {
      dataQuery = dataQuery.order('unit_number', { ascending: true });
    } else {
      dataQuery = dataQuery
        .order('created_at', { ascending: false })
        .order('unit_number', { ascending: true });
    }

    let activeQuery = supabase
      .from('verification_code_details')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('status', 'active');
    activeQuery = applySupabaseCodeFilters(activeQuery, { ...params, status: 'all' });

    let revokedQuery = supabase
      .from('verification_code_details')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('status', 'revoked');
    revokedQuery = applySupabaseCodeFilters(revokedQuery, { ...params, status: 'all' });

    const [pageRes, activeRes, revokedRes] = await Promise.all([
      dataQuery.range(from, to),
      activeQuery,
      revokedQuery,
    ]);

    if (pageRes.error) throw new Error(pageRes.error.message);

    const totalCount = pageRes.count ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return {
      items: (pageRes.data || []).map(mapSupabaseCodeRow),
      totalCount,
      activeCount: activeRes.count ?? 0,
      revokedCount: revokedRes.count ?? 0,
      page: Math.min(requestedPage, totalPages),
      pageSize,
      totalPages,
    };
  },

  async exportBatchCsv(batchId, batchNumberHint = 'batch') {
    if (API_MODE === 'mock') {
      return batchMock.exportBatchCsv(batchId);
    }

    const csv = await downloadEdgeCsv('export-batch-codes', {
      batchId,
      format: 'csv',
    });
    return {
      filename: `bshar-batch-${batchNumberHint}.csv`,
      csv,
    };
  },

  async getBatchPrintableCodesJson(batchId) {
    if (API_MODE === 'mock') {
      const codes = await batchMock.getCodesDirectory({ batchId });
      const origin = window.location.origin;
      return {
        batchId,
        codes: codes
          .filter((c) => c.previewCode)
          .map((c) => ({
            codeId: c.id,
            unitNumber: c.unitNumber,
            batchNumber: c.batchNumber,
            productName: c.productName,
            verificationCode: c.previewCode,
            verificationUrl: `${origin}/verify/${c.previewCode}`,
            status: c.status,
            tokenLast4: c.tokenLast4,
          })),
      };
    }

    return invokeEdgeFunction('export-batch-codes', {
      batchId,
      format: 'json',
    });
  },

  async purgeBatchCiphertexts(batchId) {
    if (API_MODE === 'mock') {
      return batchMock.purgeBatchCiphertexts(batchId);
    }

    return invokeEdgeFunction('purge-batch-ciphertexts', { batchId });
  },

  async revokeCode(payload) {
    if (API_MODE === 'mock') {
      return batchMock.revokeCode(payload);
    }

    return invokeEdgeFunction('revoke-code', payload);
  },
};
