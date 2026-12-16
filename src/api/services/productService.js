import { getStoredCompanyId } from '../companySession';
import { API_MODE } from '../config';
import { productMock } from '../mock/productMock';
import { assertSupabaseConfigured, supabase } from '../supabaseClient';

export const productService = {
  async getProducts(params = {}) {
    if (API_MODE === 'mock') {
      return productMock.getProducts(params);
    }

    assertSupabaseConfigured();
    const companyId = params.companyId || getStoredCompanyId();
    if (!companyId) return [];

    let query = supabase
      .from('products')
      .select(
        'id, company_id, name, sku, category, origin_country, description, status, created_at'
      )
      .eq('company_id', companyId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (params.category && params.category !== 'all') {
      query = query.eq('category', params.category);
    }
    if (params.status && params.status !== 'all') {
      query = query.eq('status', params.status);
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%`);
    }

    const [{ data: products, error: prodErr }, { data: batches, error: batchErr }] =
      await Promise.all([
        query,
        supabase
          .from('batches')
          .select('product_id, quantity')
          .eq('company_id', companyId),
      ]);

    if (prodErr) throw new Error(prodErr.message);
    if (batchErr) throw new Error(batchErr.message);

    const aggByProd = {};
    (batches || []).forEach((b) => {
      if (!aggByProd[b.product_id]) {
        aggByProd[b.product_id] = { count: 0, units: 0 };
      }
      aggByProd[b.product_id].count += 1;
      aggByProd[b.product_id].units += Number(b.quantity || 0);
    });

    return (products || []).map((p) => ({
      id: p.id,
      companyId: p.company_id,
      name: p.name,
      sku: p.sku,
      category: p.category || 'عام',
      originCountry: p.origin_country || '',
      description: p.description || '',
      status: p.status,
      totalBatches: aggByProd[p.id]?.count || 0,
      totalUnits: aggByProd[p.id]?.units || 0,
      createdAt: p.created_at,
    }));
  },

  async createProduct(data) {
    if (API_MODE === 'mock') {
      return productMock.createProduct(data);
    }

    assertSupabaseConfigured();
    const companyId = data.companyId || getStoredCompanyId();
    if (!companyId) throw new Error('يجب تحديد الشركة أولاً');

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('يرجى تسجيل الدخول أولاً');

    const { data: inserted, error } = await supabase
      .from('products')
      .insert({
        company_id: companyId,
        name: String(data.name || '').trim(),
        sku: String(data.sku || '').trim().toUpperCase(),
        category: String(data.category || 'عام').trim(),
        origin_country: data.originCountry ? String(data.originCountry).trim() : null,
        description: data.description ? String(data.description).trim() : null,
        status: data.status === 'inactive' ? 'inactive' : 'active',
        created_by: user.id,
      })
      .select(
        'id, company_id, name, sku, category, origin_country, description, status, created_at'
      )
      .single();

    if (error) throw new Error(error.message);
    return {
      id: inserted.id,
      companyId: inserted.company_id,
      name: inserted.name,
      sku: inserted.sku,
      category: inserted.category || 'عام',
      originCountry: inserted.origin_country || '',
      description: inserted.description || '',
      status: inserted.status,
      totalBatches: 0,
      totalUnits: 0,
      createdAt: inserted.created_at,
    };
  },

  async updateProduct(id, updates) {
    if (API_MODE === 'mock') {
      return productMock.updateProduct(id, updates);
    }

    assertSupabaseConfigured();
    const payload = {};
    if (updates.name !== undefined) payload.name = String(updates.name).trim();
    if (updates.sku !== undefined) payload.sku = String(updates.sku).trim().toUpperCase();
    if (updates.category !== undefined) payload.category = updates.category;
    if (updates.originCountry !== undefined) payload.origin_country = updates.originCountry;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.deletedAt !== undefined) payload.deleted_at = updates.deletedAt;

    const { data, error } = await supabase
      .from('products')
      .update(payload)
      .eq('id', id)
      .select(
        'id, company_id, name, sku, category, origin_country, description, status, created_at'
      )
      .single();

    if (error) throw new Error(error.message);
    return {
      id: data.id,
      companyId: data.company_id,
      name: data.name,
      sku: data.sku,
      category: data.category || 'عام',
      originCountry: data.origin_country || '',
      description: data.description || '',
      status: data.status,
      createdAt: data.created_at,
    };
  },
};
