import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { batchService } from '../api/services/batchService';
import { Alert, Badge, Button, Card, Input, Spinner } from '../components/ui';
import { PrintableQrSheetModal } from '../components/qr/PrintableQrSheetModal';
import { useAuth } from '../hooks/useAuth';
import { downloadSvgNodeAsFile, printQrContainerViaIframe } from '../utils/printQrSheet';
import { getStoredQrBaseOrigin, resolveQrVerifyUrl } from '../utils/qrUrl';
import './WorkspacePages.css';

const EXPORT_STATUS_META = {
  not_exported: { label: 'جاهز للتصدير (24 ساعة)', variant: 'info' },
  exported: { label: 'تم التصدير (نافذة طباعة متاحة)', variant: 'warning' },
  purged: { label: 'تم مسح نسخ الطباعة أمانياً', variant: 'success' },
};

const DIRECTORY_PAGE_SIZES = [25, 50, 100, 200];

export default function QrStudioPage() {
  const { activeCompany, activeMembership } = useAuth();
  const [searchParams] = useSearchParams();
  const canManage = ['owner', 'admin', 'manager'].includes(activeMembership?.role);

  const [batches, setBatches] = useState([]);
  const [codes, setCodes] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [revokedCount, setRevokedCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedBatchId, setSelectedBatchId] = useState(searchParams.get('batchId') || 'all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [toast, setToast] = useState(null);

  // Printable sheet & single unit QR modals
  const [printSheet, setPrintSheet] = useState(null);
  const [singleQrItem, setSingleQrItem] = useState(null);
  const [copiedSingleUrl, setCopiedSingleUrl] = useState(false);
  const printableCacheRef = useRef(new Map());
  const singleQrBoxRef = useRef(null);
  const singlePrintCardRef = useRef(null);

  const showToast = (message, variant = 'success') => {
    setToast({ message, variant });
    setTimeout(() => setToast(null), 4000);
  };

  const loadData = useCallback(async () => {
    if (!activeCompany?.id) return;
    setLoading(true);
    try {
      const [batchesRes, codesPage] = await Promise.all([
        batchService.getBatches({ companyId: activeCompany.id }),
        batchService.getCodesDirectoryPage({
          companyId: activeCompany.id,
          batchId: selectedBatchId,
          status: statusFilter,
          search: searchTerm,
          page,
          pageSize,
        }),
      ]);
      setBatches(batchesRes);
      setCodes(codesPage.items || []);
      setTotalCount(codesPage.totalCount ?? 0);
      setActiveCount(codesPage.activeCount ?? 0);
      setRevokedCount(codesPage.revokedCount ?? 0);
      setTotalPages(codesPage.totalPages ?? 1);
      if (codesPage.page && codesPage.page !== page) {
        setPage(codesPage.page);
      }
    } catch (err) {
      showToast(err.message || 'تعذر تحميل بيانات رموز التحقق', 'danger');
    } finally {
      setLoading(false);
    }
  }, [activeCompany?.id, selectedBatchId, statusFilter, searchTerm, page, pageSize]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeBatch = useMemo(
    () => batches.find((b) => String(b.id) === String(selectedBatchId)) || null,
    [batches, selectedBatchId]
  );

  const handleGenerateBatch = async (batch) => {
    setBusyAction(`gen-${batch.id}`);
    try {
      const res = await batchService.generateBatchQRCodes(batch.id);
      showToast(`تم توليد ${res.generatedCount} رمز تحقق تشفيرياً للدفعة ${batch.batchNumber}`);
      await loadData();
    } catch (err) {
      showToast(err.message || 'فشل توليد الرموز', 'danger');
    } finally {
      setBusyAction('');
    }
  };

  const handleDownloadCsv = async (batch) => {
    setBusyAction(`csv-${batch.id}`);
    try {
      const exported = await batchService.exportBatchCsv(batch.id, batch.batchNumber);
      const blob = new Blob([exported.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.setAttribute('download', exported.filename);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`تم تنزيل ملف الطباعة الآمن CSV للدفعة ${batch.batchNumber}`);
      await loadData();
    } catch (err) {
      showToast(err.message || 'تعذر تصدير الملف', 'danger');
    } finally {
      setBusyAction('');
    }
  };

  const handleOpenPrintSheet = async (batch) => {
    setBusyAction(`print-${batch.id}`);
    try {
      let cached = printableCacheRef.current.get(batch.id);
      if (!cached) {
        const data = await batchService.getBatchPrintableCodesJson(batch.id);
        cached = data?.codes || [];
        if (cached.length > 0) {
          printableCacheRef.current.set(batch.id, cached);
        }
      }
      setPrintSheet({
        batch,
        codes: cached,
        totalCount: cached.length,
      });
    } catch (err) {
      showToast(err.message || 'تعذر فتح معاينة الطباعة', 'danger');
    } finally {
      setBusyAction('');
    }
  };

  const handleViewUnitQr = async (codeRow) => {
    const matchedBatch = batches.find((b) => String(b.id) === String(codeRow.batchId)) || {
      id: codeRow.batchId,
      batchNumber: codeRow.batchNumber,
      productName: codeRow.productName,
      exportStatus: codeRow.exportStatus,
    };

    const storedOrigin = getStoredQrBaseOrigin();

    if (codeRow.previewCode) {
      const verifyUrl = resolveQrVerifyUrl(codeRow.previewCode, '', storedOrigin);
      setCopiedSingleUrl(false);
      setSingleQrItem({
        row: codeRow,
        batch: matchedBatch,
        verificationCode: codeRow.previewCode,
        verificationUrl: verifyUrl,
      });
      return;
    }

    setBusyAction(`view-${codeRow.id}`);
    try {
      let cached = printableCacheRef.current.get(codeRow.batchId);
      if (!cached) {
        const data = await batchService.getBatchPrintableCodesJson(codeRow.batchId);
        cached = data?.codes || [];
        if (cached.length > 0) {
          printableCacheRef.current.set(codeRow.batchId, cached);
        }
      }
      const found = cached.find(
        (item) =>
          String(item.codeId) === String(codeRow.id) ||
          Number(item.unitNumber) === Number(codeRow.unitNumber)
      );
      if (!found?.verificationCode) {
        showToast(
          'تعذر استرجاع نص هذا الرمز (قد تكون نافذة التصدير 24 ساعة قد انتهت أو تم مسح التشفير).',
          'warning'
        );
        return;
      }
      const verifyUrl = resolveQrVerifyUrl(
        found.verificationCode,
        found.verificationUrl,
        storedOrigin
      );
      setCopiedSingleUrl(false);
      setSingleQrItem({
        row: codeRow,
        batch: matchedBatch,
        verificationCode: found.verificationCode,
        verificationUrl: verifyUrl,
      });
    } catch (err) {
      showToast(err.message || 'تعذر عرض رمز QR لهذه الوحدة', 'danger');
    } finally {
      setBusyAction('');
    }
  };

  const handleCopySingleUrl = () => {
    if (!singleQrItem?.verificationUrl) return;
    navigator.clipboard.writeText(singleQrItem.verificationUrl);
    setCopiedSingleUrl(true);
    setTimeout(() => setCopiedSingleUrl(false), 2000);
  };

  const handlePurgeCiphertexts = async (batch) => {
    setBusyAction(`purge-${batch.id}`);
    try {
      const res = await batchService.purgeBatchCiphertexts(batch.id);
      printableCacheRef.current.delete(batch.id);
      showToast(
        `تم مسح نسخ الطباعة المشفرة (${res.purged_codes_count ?? ''}) نهائياً وبقيت بصمات HMAC للتحقق.`
      );
      await loadData();
    } catch (err) {
      showToast(err.message || 'فشل مسح نسخ الطباعة', 'danger');
    } finally {
      setBusyAction('');
    }
  };

  const handleRevokeSingleCode = async (codeId) => {
    setBusyAction(`rev-${codeId}`);
    try {
      await batchService.revokeCode({ codeId });
      showToast('تم إلغاء صلاحية رمز التحقق بنجاح', 'warning');
      await loadData();
    } catch (err) {
      showToast(err.message || 'تعذر إلغاء الرمز', 'danger');
    } finally {
      setBusyAction('');
    }
  };

  const kpis = useMemo(() => {
    const pageScans = codes.reduce((acc, c) => acc + Number(c.scanCount || 0), 0);
    return {
      totalAll: totalCount,
      activeCodes: activeCount,
      revokedCodes: revokedCount,
      pageScans,
    };
  }, [codes, totalCount, activeCount, revokedCount]);

  const startItem = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, totalCount);

  return (
    <div className="ws-page">
      <div className="ws-header">
        <div>
          <h1 className="ws-title">استوديو رموز QR والأكواد المشفرة</h1>
          <p className="ws-subtitle">
            إدارة توليد الرموز التشفيرية، استعراض وطباعة جميع الوحدات على صفحات، ومسح النسخ المشفرة أو إلغاء أي وحدة
          </p>
        </div>
      </div>

      <div className="ws-stats-grid">
        <Card className="ws-stat-card">
          <div className="ws-stat-icon teal"><QrCode size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">إجمالي الأكواد</span>
            <span className="ws-stat-value">{kpis.totalAll.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon green"><ShieldCheck size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">رموز نشطة</span>
            <span className="ws-stat-value">{kpis.activeCodes.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon red"><ShieldAlert size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">رموز ملغاة</span>
            <span className="ws-stat-value">{kpis.revokedCodes.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon blue"><Sparkles size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">مسح الصفحة الحالية</span>
            <span className="ws-stat-value">{kpis.pageScans.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
      </div>

      <Card className="ws-card">
        <div className="ws-filters-bar">
          <div className="ws-search-grow">
            <Input
              placeholder="ابحث برقم الوحدة (مثل #250)، آخر 4 أحرف، رقم الدفعة، أو المنتج..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              startIcon={<Search size={18} />}
            />
          </div>
          <select
            className="ws-select"
            value={selectedBatchId}
            onChange={(e) => {
              setSelectedBatchId(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">جميع الدفعات</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.batchNumber} — {b.productName}
              </option>
            ))}
          </select>
          <select
            className="ws-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">جميع الحالات</option>
            <option value="active">نشط</option>
            <option value="revoked">ملغى</option>
          </select>
        </div>

        {activeBatch && (
          <div
            style={{
              marginTop: '1.25rem',
              padding: '1rem',
              borderRadius: '12px',
              background: 'rgba(13, 148, 136, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.22)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                عمليات الدفعة: <span dir="ltr">{activeBatch.batchNumber}</span>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <Badge
                  variant={EXPORT_STATUS_META[activeBatch.exportStatus]?.variant || 'neutral'}
                >
                  {EXPORT_STATUS_META[activeBatch.exportStatus]?.label || activeBatch.exportStatus}
                </Badge>
                <span style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                  حالة التوليد: {activeBatch.generationStatus === 'completed' ? 'مكتمل' : 'بانتظار التوليد'}
                </span>
              </div>
            </div>

            {canManage && (
              <div className="ws-header-actions">
                {activeBatch.generationStatus !== 'completed' && activeBatch.dbStatus !== 'revoked' && (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={busyAction === `gen-${activeBatch.id}`}
                    onClick={() => handleGenerateBatch(activeBatch)}
                  >
                    <QrCode size={16} />
                    <span>توليد الأكواد المشفرة</span>
                  </Button>
                )}

                {activeBatch.exportStatus !== 'purged' && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={busyAction === `print-${activeBatch.id}`}
                      onClick={() => handleOpenPrintSheet(activeBatch)}
                    >
                      <Printer size={16} />
                      <span>معاينة ورقة ملصقات QR</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={busyAction === `csv-${activeBatch.id}`}
                      onClick={() => handleDownloadCsv(activeBatch)}
                    >
                      <Download size={16} />
                      <span>تصدير CSV للطباعة</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={busyAction === `purge-${activeBatch.id}`}
                      onClick={() => handlePurgeCiphertexts(activeBatch)}
                    >
                      <Trash2 size={16} color="#ef4444" />
                      <span style={{ color: '#ef4444' }}>مسح نسخ الطباعة</span>
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      <Card className="ws-card">
        <div className="ws-section-title">
          <QrCode size={20} color="#10b981" />
          <span>سجل رموز التحقق الآمنة (دون كشف البصمة السرية token_hash)</span>
        </div>

        {loading ? (
          <div className="ws-loading"><Spinner size="lg" /></div>
        ) : codes.length === 0 ? (
          <div className="ws-empty">
            <QrCode size={42} opacity={0.4} />
            <p>لا توجد رموز مطابقة. اختر دفعة وأصدر رموزها التشفيرية من الأعلى أو من صفحة الدفعات.</p>
          </div>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>الوحدة</th>
                  <th>المعرف الآمن (آخر 4)</th>
                  <th>المنتج والدفعة</th>
                  <th>إصدار المفتاح</th>
                  <th>عمليات المسح</th>
                  <th>الحالة</th>
                  <th>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((c) => (
                  <tr key={c.id}>
                    <td><strong>#{c.unitNumber}</strong></td>
                    <td>
                      <span className="ws-code-pill" dir="ltr">
                        ••••-{c.tokenLast4 || '****'}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{c.productName}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }} dir="ltr">
                        {c.batchNumber}
                      </div>
                    </td>
                    <td>
                      <span dir="ltr" style={{ fontSize: '0.8rem' }}>
                        HMAC v{c.hmacKeyVersion}
                      </span>
                    </td>
                    <td>{Number(c.scanCount || 0).toLocaleString('ar-SA')}</td>
                    <td>
                      <Badge variant={c.status === 'active' ? 'success' : 'danger'}>
                        {c.status === 'active' ? 'نشط' : 'ملغى'}
                      </Badge>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {(c.previewCode || (canManage && c.exportStatus !== 'purged')) ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={busyAction === `view-${c.id}`}
                            onClick={() => handleViewUnitQr(c)}
                            title="عرض وطباعة رمز QR لهذا المنتج"
                          >
                            <QrCode size={15} />
                            <span>عرض QR</span>
                          </Button>
                        ) : (
                          <span style={{ fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>
                            منتهي التصدير
                          </span>
                        )}
                        {canManage && c.status === 'active' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={busyAction === `rev-${c.id}`}
                            onClick={() => handleRevokeSingleCode(c.id)}
                          >
                            <Ban size={15} color="#ef4444" />
                            <span style={{ color: '#ef4444' }}>إلغاء</span>
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalCount > 0 && (
          <div
            data-testid="qr-directory-pagination"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem',
              padding: '0.9rem 1rem',
              borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              <span>
                عرض <strong style={{ color: 'var(--text-primary)' }}>{startItem.toLocaleString('ar-SA')}–{endItem.toLocaleString('ar-SA')}</strong> من أصل{' '}
                <strong style={{ color: 'var(--text-primary)' }}>{totalCount.toLocaleString('ar-SA')}</strong> رمز
              </span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <span>لكل صفحة:</span>
                <select
                  aria-label="عدد الرموز في كل صفحة"
                  className="ws-select"
                  value={pageSize}
                  disabled={loading}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  style={{ width: 'auto', minWidth: '72px', maxWidth: '100%', padding: '0.32rem 0.5rem', fontSize: '0.82rem' }}
                >
                  {DIRECTORY_PAGE_SIZES.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz.toLocaleString('ar-SA')}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', maxWidth: '100%' }}>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || page <= 1}
                onClick={() => setPage(1)}
              >
                الأولى
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronRight size={15} />
                <span>السابق</span>
              </Button>

              <select
                aria-label="الانتقال إلى صفحة"
                className="ws-select"
                value={page}
                disabled={loading || totalPages <= 1}
                onChange={(e) => setPage(Number(e.target.value))}
                style={{ width: 'auto', minWidth: '115px', maxWidth: '100%', padding: '0.32rem 0.5rem', fontSize: '0.82rem' }}
              >
                {(() => {
                  const pages = new Set([1, totalPages, page]);
                  if (totalPages <= 200) {
                    for (let p = 1; p <= totalPages; p += 1) pages.add(p);
                  } else {
                    const startP = Math.max(1, page - 40);
                    const endP = Math.min(totalPages, page + 40);
                    for (let p = startP; p <= endP; p += 1) pages.add(p);
                  }
                  return Array.from(pages)
                    .sort((a, b) => a - b)
                    .map((p) => (
                      <option key={p} value={p}>
                        صفحة {p.toLocaleString('ar-SA')} من {totalPages.toLocaleString('ar-SA')}
                      </option>
                    ));
                })()}
              </select>

              <Button
                variant="outline"
                size="sm"
                disabled={loading || page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <span>التالي</span>
                <ChevronLeft size={15} />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || page >= totalPages}
                onClick={() => setPage(totalPages)}
              >
                الأخيرة
              </Button>
            </div>
          </div>
        )}
      </Card>

      {singleQrItem && (
        <div className="ws-modal-backdrop" onClick={() => setSingleQrItem(null)}>
          <div
            className="ws-modal"
            style={{ maxWidth: '500px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="ws-header"
              style={{ marginBottom: '1rem', alignItems: 'flex-start', flexWrap: 'nowrap' }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <h2 className="ws-section-title" style={{ marginBottom: 4 }}>
                  <QrCode size={18} color="#10b981" />
                  <span>رمز الوحدة #{singleQrItem.row.unitNumber}</span>
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
                  {singleQrItem.row.productName} — دفعة{' '}
                  <span dir="ltr">{singleQrItem.row.batchNumber}</span>
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSingleQrItem(null)}
                aria-label="إغلاق"
              >
                <X size={18} />
              </Button>
            </div>

            <div ref={singlePrintCardRef}>
              <div
                className="ws-qr-tile"
                style={{
                  background: '#ffffff',
                  color: '#0f172a',
                  borderRadius: '14px',
                  padding: '16px',
                  border: '1px solid #cbd5e1',
                  marginBottom: '1rem',
                }}
              >
                <strong style={{ fontSize: '0.9rem', color: '#065f46' }}>
                  {singleQrItem.row.productName}
                </strong>
                <span style={{ fontSize: '0.78rem', color: '#475569' }}>
                  دفعة {singleQrItem.row.batchNumber} — وحدة #{singleQrItem.row.unitNumber}
                </span>
                <div ref={singleQrBoxRef}>
                  <QRCodeSVG
                    value={singleQrItem.verificationUrl}
                    size={176}
                    bgColor="#ffffff"
                    fgColor="#0f172a"
                    level="M"
                    includeMargin
                  />
                </div>
                <code
                  style={{
                    fontSize: '0.76rem',
                    color: '#0f172a',
                    wordBreak: 'break-all',
                    direction: 'ltr',
                  }}
                >
                  {singleQrItem.verificationCode}
                </code>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '0.5rem 0.75rem',
                borderRadius: '8px',
                background: 'rgba(15, 23, 42, 0.5)',
                border: '1px solid var(--color-border)',
                marginBottom: '1rem',
              }}
            >
              <span
                dir="ltr"
                style={{
                  fontSize: '0.78rem',
                  color: '#38bdf8',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  flex: 1,
                }}
              >
                {singleQrItem.verificationUrl}
              </span>
              <Button variant="ghost" size="sm" onClick={handleCopySingleUrl}>
                {copiedSingleUrl ? <Check size={15} color="#10b981" /> : <Copy size={15} />}
                <span>{copiedSingleUrl ? 'تم النسخ' : 'نسخ'}</span>
              </Button>
            </div>

            <div className="ws-header-actions" style={{ justifyContent: 'space-between' }}>
              <div className="ws-header-actions">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() =>
                    printQrContainerViaIframe(singlePrintCardRef.current, {
                      title: `${singleQrItem.row.productName} — وحدة #${singleQrItem.row.unitNumber}`,
                      subtitle: `دفعة ${singleQrItem.row.batchNumber} — منصة مِصداق`,
                    })
                  }
                >
                  <Printer size={15} />
                  <span>طباعة هذا الملصق</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const ok = downloadSvgNodeAsFile(
                      singleQrBoxRef.current,
                      `misdaq-${singleQrItem.row.batchNumber}-u${singleQrItem.row.unitNumber}.svg`
                    );
                    if (ok) showToast('تم تحميل صورة رمز QR بصيغة SVG');
                  }}
                >
                  <Download size={15} />
                  <span>تحميل SVG</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.open(singleQrItem.verificationUrl, '_blank')}
                >
                  <ExternalLink size={15} />
                  <span>تجربة الفحص</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const batchObj = singleQrItem.batch;
                    setSingleQrItem(null);
                    handleOpenPrintSheet(batchObj);
                  }}
                >
                  <span>كل ملصقات الدفعة</span>
                </Button>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSingleQrItem(null)}>
                إغلاق
              </Button>
            </div>
          </div>
        </div>
      )}

      <PrintableQrSheetModal
        sheet={printSheet}
        onClose={() => setPrintSheet(null)}
      />

      {toast && (
        <div className="ws-toast">
          <Alert variant={toast.variant} dismissible onDismiss={() => setToast(null)}>
            {toast.message}
          </Alert>
        </div>
      )}
    </div>
  );
}
