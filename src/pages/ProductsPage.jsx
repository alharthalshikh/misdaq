import React, { useState, useEffect, useMemo } from 'react';
import { 
  Package, 
  Layers, 
  CheckCircle2, 
  Plus, 
  Search, 
  X, 
  ShieldCheck, 
  Sparkles, 
  Power,
  Boxes
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button, Input, Card, Badge, Spinner, Alert } from '../components/ui';
import { productService } from '../api/services/productService';
import { useAuth } from '../hooks/useAuth';
import './ProductsPage.css';

export default function ProductsPage() {
  const { activeCompany, activeMembership } = useAuth();
  const canManage = ['owner', 'admin', 'manager'].includes(activeMembership?.role);
  const [searchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  
  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [successToast, setSuccessToast] = useState('');

  // Form fields
  const [formData, setFormData] = useState({
    name: '',
    sku: '',
    category: 'عطور',
    description: '',
    status: 'active'
  });

  // Fetch products
  const fetchProducts = async () => {
    try {
      setIsLoading(true);
      const data = await productService.getProducts({
        companyId: activeCompany?.id,
        search: searchTerm,
        category: selectedCategory,
        status: selectedStatus
      });
      setProducts(data);
    } catch (err) {
      console.error('Error fetching products:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, [activeCompany?.id, searchTerm, selectedCategory, selectedStatus]);

  // Derived KPI Stats
  const stats = useMemo(() => {
    const total = products.length;
    const active = products.filter(p => p.status === 'active').length;
    const batches = products.reduce((acc, p) => acc + (p.totalBatches || 0), 0);
    const units = products.reduce((acc, p) => acc + (p.totalUnits || 0), 0);
    return { total, active, batches, units };
  }, [products]);

  // Auto-generate SKU helper
  const handleGenerateSku = () => {
    const catCode = formData.category === 'عطور' 
      ? 'PRF' 
      : formData.category === 'مستحضرات تجميل' 
        ? 'CSM' 
        : formData.category === 'إلكترونيات'
          ? 'ELE'
          : 'GEN';
    const randomNum = Math.floor(100 + Math.random() * 900);
    setFormData(prev => ({ ...prev, sku: `MSDQ-${catCode}-${randomNum}` }));
  };

  // Toggle active/inactive
  const handleToggleStatus = async (product) => {
    const newStatus = product.status === 'active' ? 'inactive' : 'active';
    try {
      await productService.updateProduct(product.id, { status: newStatus });
      setProducts(prev => prev.map(p => p.id === product.id ? { ...p, status: newStatus } : p));
      showToast(newStatus === 'active' ? 'تم تنشيط المنتج بنجاح' : 'تم تعطيل المنتج');
    } catch (err) {
      console.error('Failed to update status', err);
    }
  };

  // Show Toast
  const showToast = (message) => {
    setSuccessToast(message);
    setTimeout(() => {
      setSuccessToast('');
    }, 3500);
  };

  // Form submit
  const handleCreateProduct = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setFormError('يرجى إدخال اسم المنتج');
      return;
    }
    if (!formData.sku.trim()) {
      setFormError('يرجى إدخال رمز SKU الخاص بالمنتج');
      return;
    }

    setFormError('');
    setIsSubmitting(true);

    try {
      const created = await productService.createProduct(formData);
      setProducts(prev => [created, ...prev]);
      setIsModalOpen(false);
      setFormData({
        name: '',
        sku: '',
        category: 'عطور',
        description: '',
        status: 'active'
      });
      showToast('تمت إضافة المنتج بنجاح إلى النظام');
    } catch (err) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ المنتج');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="products-page">
      {/* ── Header ── */}
      <header className="products-header">
        <div>
          <h1 className="products-title">إدارة المنتجات</h1>
          <p className="products-subtitle">سجل المنتجات المعتمدة، ورموز SKU المرتبطة بأنظمة التوثيق وتوليد الـ QR</p>
        </div>
        {canManage && (
          <Button 
            variant="primary" 
            startIcon={<Plus size={18} />} 
            onClick={() => setIsModalOpen(true)}
          >
            إضافة منتج جديد
          </Button>
        )}
      </header>

      {/* ── KPI Stats Grid ── */}
      <section className="products-stats-grid">
        <div className="product-stat-card">
          <div className="product-stat-icon teal">
            <Package size={24} />
          </div>
          <div className="product-stat-info">
            <span className="product-stat-value">{stats.total}</span>
            <span className="product-stat-label">إجمالي المنتجات</span>
          </div>
        </div>

        <div className="product-stat-card">
          <div className="product-stat-icon green">
            <CheckCircle2 size={24} />
          </div>
          <div className="product-stat-info">
            <span className="product-stat-value">{stats.active}</span>
            <span className="product-stat-label">منتجات نشطة</span>
          </div>
        </div>

        <div className="product-stat-card">
          <div className="product-stat-icon blue">
            <Layers size={24} />
          </div>
          <div className="product-stat-info">
            <span className="product-stat-value">{stats.batches}</span>
            <span className="product-stat-label">إجمالي الدفعات</span>
          </div>
        </div>

        <div className="product-stat-card">
          <div className="product-stat-icon amber">
            <Boxes size={24} />
          </div>
          <div className="product-stat-info">
            <span className="product-stat-value">{stats.units.toLocaleString('ar-SA')}</span>
            <span className="product-stat-label">إجمالي الوحدات المحمية</span>
          </div>
        </div>
      </section>

      {/* ── Filter & Search Bar ── */}
      <section className="products-filter-bar">
        <div className="filter-controls-group">
          <div className="search-box-wrapper">
            <Search size={18} className="search-icon-inside" />
            <input
              type="text"
              placeholder="ابحث بالاسم، رمز SKU، أو الوصف..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input-field"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="filter-select"
          >
            <option value="all">جميع الفئات</option>
            <option value="عطور">عطور</option>
            <option value="مستحضرات تجميل">مستحضرات تجميل</option>
            <option value="إلكترونيات">إلكترونيات</option>
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="filter-select"
          >
            <option value="all">جميع الحالات</option>
            <option value="active">نشط فقط</option>
            <option value="inactive">معطل فقط</option>
          </select>
        </div>
      </section>

      {/* ── Table Card ── */}
      <Card className="products-card">
        {isLoading ? (
          <div className="products-loading">
            <Spinner size="lg" />
          </div>
        ) : products.length === 0 ? (
          <div className="empty-products-state">
            <div className="empty-icon-wrap">
              <Package size={36} />
            </div>
            <h3 className="empty-title">لا توجد منتجات مطابقة للبحث</h3>
            <p>جرب تغيير معايير التصفية أو قم بإضافة منتج جديد الآن.</p>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => { setSearchTerm(''); setSelectedCategory('all'); setSelectedStatus('all'); }}
            >
              إعادة ضبط الفلاتر
            </Button>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="products-table">
              <thead>
                <tr>
                  <th>المنتج</th>
                  <th>رمز SKU</th>
                  <th>الفئة</th>
                  <th>الدفعات</th>
                  <th>الوحدات المسجلة</th>
                  <th>الحالة</th>
                  {canManage && <th>الإجراءات</th>}
                </tr>
              </thead>
              <tbody>
                {products.map((item) => (
                  <tr key={item.id} className="product-row">
                    <td>
                      <div className="product-meta-cell">
                        <span className="product-name-link">{item.name}</span>
                        {item.description && (
                          <span className="product-description-snippet" title={item.description}>
                            {item.description}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className="sku-badge" dir="ltr">{item.sku}</span>
                    </td>
                    <td>
                      <span className="category-tag">{item.category}</span>
                    </td>
                    <td>
                      <strong>{item.totalBatches || 0}</strong> دفعات
                    </td>
                    <td>
                      {(item.totalUnits || 0).toLocaleString('ar-SA')} وحدة
                    </td>
                    <td>
                      <Badge 
                        variant={item.status === 'active' ? 'success' : 'neutral'}
                        dot
                        pulse={item.status === 'active'}
                      >
                        {item.status === 'active' ? 'نشط' : 'معطل'}
                      </Badge>
                    </td>
                    {canManage && (
                      <td>
                        <div className="actions-cell">
                          <button 
                            className={`action-btn-sm ${item.status === 'active' ? 'toggle-active' : ''}`}
                            onClick={() => handleToggleStatus(item)}
                            title={item.status === 'active' ? 'تعطيل المنتج' : 'تنشيط المنتج'}
                          >
                            <Power size={14} />
                            <span>{item.status === 'active' ? 'تعطيل' : 'تفعيل'}</span>
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ── Add Product Modal ── */}
      {canManage && isModalOpen && (
        <div className="modal-overlay" onClick={() => !isSubmitting && setIsModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-group">
                <div className="modal-icon-badge">
                  <Sparkles size={20} />
                </div>
                <h2 className="modal-title">إضافة منتج جديد</h2>
              </div>
              <button 
                className="modal-close-btn" 
                onClick={() => setIsModalOpen(false)}
                disabled={isSubmitting}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateProduct}>
              <div className="modal-body">
                {formError && <Alert variant="danger">{formError}</Alert>}

                <div className="form-field-group">
                  <Input
                    label="اسم المنتج *"
                    placeholder="مثال: عطر رويال مسك 100 مل"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    disabled={isSubmitting}
                    required
                  />
                </div>

                <div className="form-row">
                  <div className="form-field-group">
                    <label className="form-label">رمز SKU *</label>
                    <div className="sku-input-wrapper">
                      <Input
                        placeholder="MSDQ-PRF-001"
                        value={formData.sku}
                        onChange={(e) => setFormData({ ...formData, sku: e.target.value.toUpperCase() })}
                        dir="ltr"
                        disabled={isSubmitting}
                        required
                      />
                      <button 
                        type="button" 
                        className="sku-generate-btn"
                        onClick={handleGenerateSku}
                        title="توليد رمز تلقائي"
                      >
                        توليد SKU
                      </button>
                    </div>
                  </div>

                  <div className="form-field-group">
                    <label className="form-label">الفئة</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="filter-select"
                      disabled={isSubmitting}
                      style={{ height: '44px' }}
                    >
                      <option value="عطور">عطور</option>
                      <option value="مستحضرات تجميل">مستحضرات تجميل</option>
                      <option value="إلكترونيات">إلكترونيات</option>
                      <option value="أخرى">أخرى</option>
                    </select>
                  </div>
                </div>

                <div className="form-field-group">
                  <label className="form-label">الوصف التفصيلي</label>
                  <textarea
                    className="form-textarea"
                    placeholder="أدخل مواصفات المنتج والمكونات الأساسية..."
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    disabled={isSubmitting}
                  />
                </div>

                <div className="form-field-group">
                  <label className="form-label">الحالة المبدئية</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                    className="filter-select"
                    disabled={isSubmitting}
                  >
                    <option value="active">نشط (متاح لتوليد الدفعات والـ QR)</option>
                    <option value="inactive">معطل مؤقتاً</option>
                  </select>
                </div>
              </div>

              <div className="modal-footer">
                <Button 
                  type="button" 
                  variant="ghost" 
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSubmitting}
                >
                  إلغاء
                </Button>
                <Button 
                  type="submit" 
                  variant="primary" 
                  loading={isSubmitting}
                >
                  حفظ المنتج
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Success Toast ── */}
      {successToast && (
        <div className="products-toast">
          <Alert variant="success">{successToast}</Alert>
        </div>
      )}
    </div>
  );
}
