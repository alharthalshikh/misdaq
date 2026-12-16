import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Layers, 
  Package, 
  CheckCircle2, 
  AlertTriangle, 
  Plus, 
  Search, 
  QrCode, 
  Download, 
  Printer, 
  Copy, 
  Check, 
  X, 
  ExternalLink,
  Sparkles
} from 'lucide-react';
import { Button, Input, Card, Badge, Spinner, Alert } from '../components/ui';
import { QRCodeSVG } from 'qrcode.react';
import { batchService } from '../api/services/batchService';
import { productService } from '../api/services/productService';
import { useAuth } from '../hooks/useAuth';
import { downloadSvgNodeAsFile } from '../utils/printQrSheet';
import { getStoredQrBaseOrigin, isLocalhostOrigin, resolveQrVerifyUrl } from '../utils/qrUrl';
import { PrintableQrSheetModal } from '../components/qr/PrintableQrSheetModal';
import './BatchesPage.css';

export default function BatchesPage() {
  const { activeCompany, activeMembership } = useAuth();
  const canManage = ['owner', 'admin', 'manager'].includes(activeMembership?.role);
  const navigate = useNavigate();
  const [batches, setBatches] = useState([]);
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProduct, setSelectedProduct] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');

  // Create Batch Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  // Default dates
  const todayStr = new Date().toISOString().split('T')[0];
  const twoYearsLaterStr = new Date(Date.now() + 2 * 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const [createForm, setCreateForm] = useState({
    productId: '',
    batchNumber: '',
    quantity: 1000,
    manufacturingDate: todayStr,
    expiryDate: twoYearsLaterStr,
    status: 'ACTIVE'
  });

  // QR Modal & Print Labels state
  const [qrModalBatch, setQrModalBatch] = useState(null);
  const [qrData, setQrData] = useState(null);
  const [qrError, setQrError] = useState('');
  const [isQRLoading, setIsQRLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState(null);
  const [printLabelsSheet, setPrintLabelsSheet] = useState(null);
  const [isPreparingPrint, setIsPreparingPrint] = useState(false);
  const heroQrRef = useRef(null);

  // Fetch initial data
  const fetchData = async () => {
    try {
      setIsLoading(true);
      const [batchesData, productsData] = await Promise.all([
        batchService.getBatches({
          companyId: activeCompany?.id,
          search: searchTerm,
          productId: selectedProduct,
          status: selectedStatus
        }),
        productService.getProducts({ companyId: activeCompany?.id })
      ]);
      setBatches(batchesData);
      setProducts(productsData);
      if (productsData.length > 0 && !productsData.some(p => String(p.id) === String(createForm.productId))) {
        setCreateForm(prev => ({ ...prev, productId: String(productsData[0].id) }));
      }
    } catch (err) {
      console.error('Error fetching batches data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [activeCompany?.id, searchTerm, selectedProduct, selectedStatus]);

  // Derived KPI Stats
  const stats = useMemo(() => {
    const total = batches.length;
    const active = batches.filter(b => b.status === 'ACTIVE').length;
    const totalUnits = batches.reduce((acc, b) => acc + (b.quantity || 0), 0);
    const now = new Date();
    const expiringCount = batches.filter(b => {
      const exp = new Date(b.expiryDate);
      const isExpired = exp < now;
      const isNear = (exp - now) < (60 * 24 * 60 * 60 * 1000); // 60 days
      return isExpired || isNear;
    }).length;

    return { total, active, totalUnits, expiringCount };
  }, [batches]);

  // Check Expiry helper
  const getExpiryInfo = (expiryDate) => {
    const now = new Date();
    const exp = new Date(expiryDate);
    const isExpired = exp < now;
    const isNear = (exp - now) < (60 * 24 * 60 * 60 * 1000);

    if (isExpired) {
      return { type: 'danger', label: 'منتهية' };
    }
    if (isNear) {
      return { type: 'warning', label: 'قاربت الانتهاء' };
    }
    return { type: 'normal', label: 'صالحة' };
  };

  // Toast trigger
  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3500);
  };

  // Auto-generate Batch Number helper
  const handleGenerateBatchNum = () => {
    const year = new Date().getFullYear();
    const randomSuffix = Math.floor(100 + Math.random() * 900);
    setCreateForm(prev => ({ ...prev, batchNumber: `BATCH-${year}-${randomSuffix}` }));
  };

  // Handle Create Batch submit
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!createForm.productId) {
      setCreateError('يرجى اختيار المنتج');
      return;
    }
    if (!createForm.quantity || Number(createForm.quantity) <= 0) {
      setCreateError('يرجى تحديد كمية صحيحة');
      return;
    }

    setCreateError('');
    setIsSubmitting(true);

    try {
      const selectedProdObj = products.find(p => String(p.id) === String(createForm.productId));
      const payload = {
        ...createForm,
        companyId: activeCompany?.id,
        productName: selectedProdObj ? selectedProdObj.name : 'منتج محدد'
      };

      const newBatch = await batchService.createBatch(payload);
      setBatches(prev => [newBatch, ...prev]);
      setIsCreateOpen(false);
      showToast(`تم إصدار الدفعة ${newBatch.batchNumber} بنجاح`);
    } catch (err) {
      setCreateError(err.message || 'فشل في إنشاء الدفعة');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Status Change handler
  const handleStatusChange = async (batchId, newStatus) => {
    try {
      await batchService.updateBatchStatus(batchId, newStatus);
      setBatches(prev => prev.map(b => b.id === batchId ? { ...b, status: newStatus } : b));
      showToast('تم تحديث حالة الدفعة بنجاح');
    } catch (err) {
      console.error('Failed to update status', err);
    }
  };

  // Open QR Preview modal
  const handleOpenQRModal = async (batch) => {
    setQrModalBatch(batch);
    setQrData(null);
    setQrError(null);
    setPrintLabelsSheet(null);
    setIsQRLoading(true);
    try {
      const data = await batchService.generateBatchQRCodes(batch.id);
      setQrData(data);
      setBatches((prev) =>
        prev.map((item) =>
          String(item.id) === String(batch.id)
            ? { ...item, generationStatus: 'completed' }
            : item
        )
      );
    } catch (err) {
      console.error('Failed to generate QR codes', err);
      setQrError(err?.message || 'تعذّر توليد أو تحميل رموز التحقق لهذه الدفعة.');
    } finally {
      setIsQRLoading(false);
    }
  };

  // Copy code or link
  const handleCopy = (text, identifier) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(identifier);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  // Download batch security codes CSV
  const handleDownloadCSV = async () => {
    if (!qrModalBatch) return;
    try {
      const exported = await batchService.exportBatchCsv(
        qrModalBatch.id,
        qrModalBatch.batchNumber
      );
      const blob = new Blob([exported.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', exported.filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast('تم تحميل ملف الأكواد بصيغة CSV بنجاح');
    } catch {
      if (!qrData || !qrData.sampleCodes) return;
      const headers = 'Unit Number,Verification Code,Direct URL,Status\n';
      const rows = qrData.sampleCodes
        .map((s) => `${s.unitIndex},"${s.code}","${s.verificationUrl}","${s.status || 'active'}"`)
        .join('\n');
      const blob = new Blob(['\uFEFF' + headers + rows], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${qrModalBatch.batchNumber}_security_codes.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast('تم تحميل عينة الأكواد بصيغة CSV بنجاح');
    }
  };

  // Load real printable QR labels sheet
  const handlePrintLabels = async () => {
    if (!qrModalBatch) return;
    setIsPreparingPrint(true);
    setQrError('');
    try {
      const sheet = await batchService.getBatchPrintableCodesJson(qrModalBatch.id);
      const allCodes =
        Array.isArray(sheet?.codes) && sheet.codes.length > 0
          ? sheet.codes
          : qrData?.sampleCodes || [];
      if (allCodes.length === 0) {
        setQrError(
          'لا توجد رموز متاحة للطباعة لهذه الدفعة حالياً (قد تكون نافذة الـ 24 ساعة للتصدير قد أُغلقت). يمكنك تحميل ملف CSV أو التحقق من استوديو QR.'
        );
        return;
      }
      setPrintLabelsSheet({
        batch: qrModalBatch,
        codes: allCodes,
        totalCount: allCodes.length,
        exportState: sheet?.exportState,
      });
    } catch (err) {
      if (Array.isArray(qrData?.sampleCodes) && qrData.sampleCodes.length > 0) {
        setPrintLabelsSheet({
          batch: qrModalBatch,
          codes: qrData.sampleCodes,
          totalCount: qrData.sampleCodes.length,
          fallbackOnly: true,
        });
        showToast('تم فتح معاينة الملصقات المتوفرة للطباعة.');
      } else {
        setQrError(err?.message || 'تعذّر تجهيز ملصقات الطباعة لهذه الدفعة.');
      }
    } finally {
      setIsPreparingPrint(false);
    }
  };

  return (
    <div className="batches-page">
      {/* ── Header ── */}
      <header className="batches-header">
        <div>
          <h1 className="batches-title">دفعات الإنتاج وتوليد الرموز</h1>
          <p className="batches-subtitle">إدارة وتتبع تشغيلات المصانع، وإصدار وتصدير أكواد الـ QR والرموز السرية</p>
        </div>
        {canManage && (
          <Button 
            variant="primary" 
            startIcon={<Plus size={18} />} 
            onClick={() => {
              handleGenerateBatchNum();
              setIsCreateOpen(true);
            }}
          >
            إنشاء دفعة جديدة
          </Button>
        )}
      </header>

      {/* ── KPI Stats Grid ── */}
      <section className="batches-stats-grid">
        <div className="batch-stat-card">
          <div className="batch-stat-icon teal">
            <Layers size={24} />
          </div>
          <div className="batch-stat-info">
            <span className="batch-stat-value">{stats.total}</span>
            <span className="batch-stat-label">إجمالي الدفعات</span>
          </div>
        </div>

        <div className="batch-stat-card">
          <div className="batch-stat-icon green">
            <CheckCircle2 size={24} />
          </div>
          <div className="batch-stat-info">
            <span className="batch-stat-value">{stats.active}</span>
            <span className="batch-stat-label">دفعات نشطة</span>
          </div>
        </div>

        <div className="batch-stat-card">
          <div className="batch-stat-icon blue">
            <QrCode size={24} />
          </div>
          <div className="batch-stat-info">
            <span className="batch-stat-value">{stats.totalUnits.toLocaleString('ar-SA')}</span>
            <span className="batch-stat-label">إجمالي الوحدات المُصدرة</span>
          </div>
        </div>

        <div className="batch-stat-card">
          <div className="batch-stat-icon amber">
            <AlertTriangle size={24} />
          </div>
          <div className="batch-stat-info">
            <span className="batch-stat-value">{stats.expiringCount}</span>
            <span className="batch-stat-label">منتهية أو قاربت الانتهاء</span>
          </div>
        </div>
      </section>

      {/* ── Filter Bar ── */}
      <section className="batches-filter-bar">
        <div className="filter-controls-group">
          <div className="search-box-wrapper">
            <Search size={18} className="search-icon-inside" />
            <input
              type="text"
              placeholder="ابحث برقم الدفعة أو اسم المنتج..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input-field"
            />
          </div>

          <select
            value={selectedProduct}
            onChange={(e) => setSelectedProduct(e.target.value)}
            className="filter-select"
          >
            <option value="all">جميع المنتجات</option>
            {products.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="filter-select"
          >
            <option value="all">جميع الحالات</option>
            <option value="ACTIVE">نشطة (ACTIVE)</option>
            <option value="COMPLETED">مكتملة (COMPLETED)</option>
            <option value="REVOKED">معطلة/ملغاة (REVOKED)</option>
          </select>
        </div>
      </section>

      {/* ── Batches Table Card ── */}
      <Card className="batches-card">
        {isLoading ? (
          <div className="batches-loading">
            <Spinner size="lg" />
          </div>
        ) : batches.length === 0 ? (
          <div className="empty-products-state">
            <div className="empty-icon-wrap">
              <Layers size={36} />
            </div>
            <h3 className="empty-title">لا توجد دفعات إنتاج مطابقة</h3>
            <p>يمكنك إنشاء دفعة جديدة أو إعادة ضبط معايير البحث والتصفية.</p>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => { setSearchTerm(''); setSelectedProduct('all'); setSelectedStatus('all'); }}
            >
              إعادة ضبط الفلاتر
            </Button>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="batches-table">
              <thead>
                <tr>
                  <th>رقم الدفعة</th>
                  <th>المنتج المرتبط</th>
                  <th>الكمية (وحدة)</th>
                  <th>تاريخ الإنتاج</th>
                  <th>تاريخ الانتهاء</th>
                  <th>الحالة</th>
                  {canManage && <th>الإجراءات</th>}
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => {
                  const expiryInfo = getExpiryInfo(batch.expiryDate);
                  return (
                    <tr key={batch.id} className="batch-row">
                      <td>
                        <span className="batch-number-badge" dir="ltr">{batch.batchNumber}</span>
                      </td>
                      <td>
                        <div className="product-link-cell">
                          <Package size={16} className="product-icon-tag" />
                          <span className="font-medium">{batch.productName}</span>
                        </div>
                      </td>
                      <td>
                        <strong>{(batch.quantity || 0).toLocaleString('ar-SA')}</strong>
                      </td>
                      <td>
                        <span className="date-text" dir="ltr">{batch.manufacturingDate}</span>
                      </td>
                      <td>
                        <span className={`expiry-tag ${expiryInfo.type}`} dir="ltr">
                          {batch.expiryDate} ({expiryInfo.label})
                        </span>
                      </td>
                      <td>
                        <Badge 
                          variant={
                            batch.status === 'ACTIVE' 
                              ? 'success' 
                              : batch.status === 'COMPLETED' 
                                ? 'info' 
                                : 'danger'
                          }
                          dot
                          pulse={batch.status === 'ACTIVE'}
                        >
                          {batch.status === 'ACTIVE' ? 'نشطة' : batch.status === 'COMPLETED' ? 'مكتملة' : 'معطلة'}
                        </Badge>
                      </td>
                      {canManage && (
                        <td>
                          <div className="actions-cell">
                            <button 
                              className="action-btn-sm qr-btn"
                              onClick={() => handleOpenQRModal(batch)}
                              title="معاينة الـ QR وتصدير الأكواد"
                            >
                              <QrCode size={15} />
                              <span>تصدير الرموز/QR</span>
                            </button>

                            <select
                              className="status-select-sm"
                              value={batch.status}
                              onChange={(e) => handleStatusChange(batch.id, e.target.value)}
                              title="تعديل حالة الدفعة"
                            >
                              <option value="ACTIVE">نشطة</option>
                              <option value="COMPLETED">مكتملة</option>
                              <option value="REVOKED">معطلة</option>
                            </select>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ── Create Batch Modal ── */}
      {canManage && isCreateOpen && (
        <div className="modal-overlay" onClick={() => !isSubmitting && setIsCreateOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-group">
                <div className="modal-icon-badge">
                  <Sparkles size={20} />
                </div>
                <h2 className="modal-title">إنشاء دفعة إنتاج جديدة</h2>
              </div>
              <button 
                className="modal-close-btn" 
                onClick={() => setIsCreateOpen(false)}
                disabled={isSubmitting}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit}>
              <div className="modal-body">
                {createError && <Alert variant="danger">{createError}</Alert>}

                <div className="form-field-group">
                  <label className="form-label">المنتج المرتبط بالدفعة *</label>
                  <select
                    className="filter-select"
                    value={createForm.productId}
                    onChange={(e) => setCreateForm({ ...createForm, productId: e.target.value })}
                    disabled={isSubmitting}
                    required
                  >
                    {products.map(p => (
                      <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                    ))}
                  </select>
                </div>

                <div className="form-row">
                  <div className="form-field-group">
                    <label className="form-label">رقم الدفعة (Batch Number) *</label>
                    <div className="batch-input-wrapper">
                      <Input
                        placeholder="BATCH-2026-001"
                        value={createForm.batchNumber}
                        onChange={(e) => setCreateForm({ ...createForm, batchNumber: e.target.value.toUpperCase() })}
                        dir="ltr"
                        disabled={isSubmitting}
                        required
                      />
                      <button 
                        type="button" 
                        className="batch-generate-btn"
                        onClick={handleGenerateBatchNum}
                        title="توليد رقم تلقائي"
                      >
                        توليد
                      </button>
                    </div>
                  </div>

                  <div className="form-field-group">
                    <label className="form-label">عدد الوحدات المطلوب إصدارها *</label>
                    <Input
                      type="number"
                      min="1"
                      placeholder="1000"
                      value={createForm.quantity}
                      onChange={(e) => setCreateForm({ ...createForm, quantity: e.target.value })}
                      disabled={isSubmitting}
                      required
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-field-group">
                    <label className="form-label">تاريخ الإنتاج / التصنيع *</label>
                    <Input
                      type="date"
                      value={createForm.manufacturingDate}
                      onChange={(e) => setCreateForm({ ...createForm, manufacturingDate: e.target.value })}
                      disabled={isSubmitting}
                      required
                    />
                  </div>

                  <div className="form-field-group">
                    <label className="form-label">تاريخ الانتهاء والصلاحية *</label>
                    <Input
                      type="date"
                      value={createForm.expiryDate}
                      onChange={(e) => setCreateForm({ ...createForm, expiryDate: e.target.value })}
                      disabled={isSubmitting}
                      required
                    />
                  </div>
                </div>

                <div className="form-field-group">
                  <label className="form-label">الحالة المبدئية</label>
                  <select
                    value={createForm.status}
                    onChange={(e) => setCreateForm({ ...createForm, status: e.target.value })}
                    className="filter-select"
                    disabled={isSubmitting}
                  >
                    <option value="ACTIVE">نشطة (جاهزة للفحص)</option>
                    <option value="COMPLETED">مكتملة</option>
                  </select>
                </div>
              </div>

              <div className="modal-footer">
                <Button 
                  type="button" 
                  variant="ghost" 
                  onClick={() => setIsCreateOpen(false)}
                  disabled={isSubmitting}
                >
                  إلغاء
                </Button>
                <Button 
                  type="submit" 
                  variant="primary" 
                  loading={isSubmitting}
                >
                  حفظ وإصدار الدفعة
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── QR & Secret Tokens Preview Modal ── */}
      {qrModalBatch && (
        <div className="modal-overlay" onClick={() => setQrModalBatch(null)}>
          <div className="modal-dialog modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-group">
                <div className="modal-icon-badge">
                  <QrCode size={22} />
                </div>
                <div>
                  <h2 className="modal-title">معاينة وتصدير رموز التحقق والـ QR</h2>
                  <span className="text-muted" style={{ fontSize: 'var(--text-xs)' }}>
                    الدفعة: {qrModalBatch.batchNumber} — {qrModalBatch.productName}
                  </span>
                </div>
              </div>
              <button className="modal-close-btn" onClick={() => setQrModalBatch(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="modal-body">
              {qrError && (
                <Alert variant="danger" style={{ marginBottom: 'var(--space-4)' }}>
                  {qrError}
                </Alert>
              )}
              {isQRLoading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--space-10)' }}>
                  <Spinner size="lg" />
                </div>
              ) : qrData ? (
                <>
                  {/* Hero Box */}
                  {isLocalhostOrigin(
                    resolveQrVerifyUrl(
                      qrData.sampleCodes[0]?.code || 'MSDQ-001',
                      qrData.sampleCodes[0]?.verificationUrl,
                      getStoredQrBaseOrigin()
                    )
                  ) && (
                    <Alert variant="warning" style={{ marginBottom: 'var(--space-4)' }}>
                      رابط رمز الـ QR الحالي يشير إلى <strong dir="ltr">localhost</strong> ولن يفتح
                      عند مسحه بكاميرا الجوال. افتح المنصة على الجوال عبر عنوان الشبكة أو اضغط
                      <strong> «تصدير ملصقات الطباعة» </strong> لتحديد رابط الشبكة.
                    </Alert>
                  )}
                  <div className="qr-preview-hero">
                    <div className="qr-code-graphic" ref={heroQrRef}>
                      <QRCodeSVG
                        value={resolveQrVerifyUrl(
                          qrData.sampleCodes[0]?.code || 'MSDQ-001',
                          qrData.sampleCodes[0]?.verificationUrl,
                          getStoredQrBaseOrigin()
                        )}
                        size={130}
                        bgColor="#ffffff"
                        fgColor="#0f172a"
                        level="M"
                        includeMargin
                      />
                    </div>

                    <div className="qr-hero-details">
                      <h3 className="qr-hero-title">رمز الاستجابة السريعة التجريبي (QR)</h3>
                      <div className="qr-hero-meta">
                        <span><strong>إجمالي الأكواد:</strong> {qrData.totalQuantity.toLocaleString('ar-SA')} كود</span>
                        <span><strong>صيغة التشفير:</strong> AES-256 + Unique Serial</span>
                      </div>
                      
                      <div className="qr-url-box">
                        <span className="qr-url-text" dir="ltr">
                          {resolveQrVerifyUrl(
                            qrData.sampleCodes[0]?.code,
                            qrData.sampleCodes[0]?.verificationUrl,
                            getStoredQrBaseOrigin()
                          )}
                        </span>
                        <button 
                          className="copy-btn" 
                          onClick={() =>
                            handleCopy(
                              resolveQrVerifyUrl(
                                qrData.sampleCodes[0]?.code,
                                qrData.sampleCodes[0]?.verificationUrl,
                                getStoredQrBaseOrigin()
                              ),
                              'hero-url'
                            )
                          }
                          title="نسخ الرابط"
                        >
                          {copiedCode === 'hero-url' ? <Check size={16} className="text-success" /> : <Copy size={16} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Sample Tokens Table */}
                  <div className="qr-tokens-section">
                    <div className="qr-tokens-header">
                      <span className="qr-tokens-title">عينة من الأكواد المولدة للطباعة:</span>
                      <span className="text-muted" style={{ fontSize: 'var(--text-xs)' }}>
                        معاينة {qrData.sampleCodes?.length || 0} من أصل {qrData.totalQuantity} وحدة
                      </span>
                    </div>

                    <div className="table-responsive">
                      <table className="qr-tokens-table">
                        <thead>
                          <tr>
                            <th># الوحدة</th>
                            <th>رمز التحقق الفريد</th>
                            <th>الشفرة السرية (Hash)</th>
                            <th>الرابط المباشر</th>
                          </tr>
                        </thead>
                        <tbody>
                          {qrData.sampleCodes.map((item) => {
                            const itemVerifyUrl = resolveQrVerifyUrl(
                              item.code,
                              item.verificationUrl,
                              getStoredQrBaseOrigin()
                            );
                            return (
                            <tr key={item.unitIndex}>
                              <td>#{item.unitIndex}</td>
                              <td>
                                <span className="sku-badge" dir="ltr">{item.code}</span>
                              </td>
                              <td>
                                <span className="hash-snippet">{item.secretHash}</span>
                              </td>
                              <td>
                                <button 
                                  className="action-btn-sm" 
                                  onClick={() => handleCopy(itemVerifyUrl, `token-${item.unitIndex}`)}
                                >
                                  {copiedCode === `token-${item.unitIndex}` ? (
                                    <>
                                      <Check size={12} className="text-success" />
                                      <span>تم النسخ</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy size={12} />
                                      <span>نسخ الرابط</span>
                                    </>
                                  )}
                                </button>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                <Button
                  variant="outline"
                  size="sm"
                  startIcon={<Download size={16} />}
                  disabled={!qrData}
                  onClick={() => {
                    const ok = downloadSvgNodeAsFile(
                      heroQrRef.current,
                      `misdaq-qr-${qrModalBatch.batchNumber}-unit1.svg`
                    );
                    if (ok) {
                      showToast('تم تحميل صورة رمز الـ QR بصيغة SVG.');
                    } else {
                      setQrError('تعذّر استخراج صورة رمز الـ QR للتحميل.');
                    }
                  }}
                >
                  تحميل صورة QR (.SVG)
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  startIcon={<Download size={16} />}
                  onClick={handleDownloadCSV}
                >
                  تحميل ملف CSV
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  startIcon={<Printer size={16} />}
                  disabled={isQRLoading || isPreparingPrint}
                  onClick={handlePrintLabels}
                >
                  {isPreparingPrint ? 'جاري التجهيز...' : 'تصدير ملصقات الطباعة'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  startIcon={<ExternalLink size={16} />}
                  onClick={() => navigate(`/dashboard/qr?batchId=${encodeURIComponent(qrModalBatch.id)}`)}
                >
                  فتح في استوديو QR
                </Button>
              </div>

              <Button
                variant="ghost"
                onClick={() => setQrModalBatch(null)}
              >
                إغلاق
              </Button>
            </div>
          </div>
        </div>
      )}

      <PrintableQrSheetModal
        sheet={printLabelsSheet}
        onClose={() => setPrintLabelsSheet(null)}
      />

      {/* ── Success Toast ── */}
      {toastMessage && (
        <div className="batches-toast">
          <Alert variant="success">{toastMessage}</Alert>
        </div>
      )}
    </div>
  );
}
