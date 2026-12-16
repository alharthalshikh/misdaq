import {
  delay,
  getMockActiveUserId,
  loadMockDb,
  makeUuid,
  resolveMockActiveCompanyId,
  saveMockDb,
} from './mockStore';

function formatProduct(db, p) {
  const prodBatches = db.batches.filter(
    (b) => b.company_id === p.company_id && b.product_id === p.id
  );
  const totalUnits = prodBatches.reduce((sum, b) => sum + (b.quantity || 0), 0);

  return {
    id: p.id,
    companyId: p.company_id,
    name: p.name,
    sku: p.sku,
    category: p.category || 'عام',
    originCountry: p.origin_country || '',
    description: p.description || '',
    status: p.status,
    totalBatches: prodBatches.length,
    totalUnits,
    createdAt: p.created_at,
  };
}

export const productMock = {
  async getProducts(params = {}) {
    await delay(180);
    const db = loadMockDb();
    const companyId = params.companyId || resolveMockActiveCompanyId(db);
    if (!companyId) return [];

    let list = db.products
      .filter((p) => p.company_id === companyId && !p.deleted_at)
      .map((p) => formatProduct(db, p));

    if (params.search) {
      const q = params.search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.description && p.description.toLowerCase().includes(q))
      );
    }

    if (params.category && params.category !== 'all') {
      list = list.filter((p) => p.category === params.category);
    }

    if (params.status && params.status !== 'all') {
      list = list.filter((p) => p.status === params.status);
    }

    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  async createProduct(data) {
    await delay(240);
    const db = loadMockDb();
    const userId = getMockActiveUserId();
    const companyId = data.companyId || resolveMockActiveCompanyId(db, userId);
    if (!companyId) {
      throw new Error('يجب إنشاء شركة أو تحديدها قبل إضافة المنتجات.');
    }

    const skuUpper = String(data.sku || '').trim().toUpperCase();
    if (!skuUpper) throw new Error('رمز SKU مطلوب');

    const dup = db.products.find(
      (p) =>
        p.company_id === companyId &&
        !p.deleted_at &&
        p.sku.toUpperCase() === skuUpper
    );
    if (dup) {
      throw new Error('يوجد منتج مسجل بنفس رمز SKU داخل هذه الشركة.');
    }

    const newProduct = {
      id: makeUuid(),
      company_id: companyId,
      name: String(data.name || '').trim(),
      sku: skuUpper,
      category: String(data.category || 'عام').trim(),
      origin_country: data.originCountry ? String(data.originCountry).trim() : null,
      description: data.description ? String(data.description).trim() : null,
      status: data.status === 'inactive' ? 'inactive' : 'active',
      created_by: userId,
      created_at: new Date().toISOString(),
      deleted_at: null,
    };

    db.products.unshift(newProduct);
    saveMockDb(db);
    return formatProduct(db, newProduct);
  },

  async updateProduct(id, updates) {
    await delay(200);
    const db = loadMockDb();
    const companyId = updates.companyId || resolveMockActiveCompanyId(db);
    const prod = db.products.find(
      (p) => p.id === id && p.company_id === companyId && !p.deleted_at
    );
    if (!prod) {
      throw new Error('المنتج غير موجود');
    }

    if (updates.name !== undefined) prod.name = String(updates.name).trim();
    if (updates.sku !== undefined) prod.sku = String(updates.sku).trim().toUpperCase();
    if (updates.category !== undefined) prod.category = updates.category;
    if (updates.originCountry !== undefined) prod.origin_country = updates.originCountry;
    if (updates.description !== undefined) prod.description = updates.description;
    if (updates.status !== undefined) prod.status = updates.status;

    saveMockDb(db);
    return formatProduct(db, prod);
  },
};
