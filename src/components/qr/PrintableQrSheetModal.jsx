import React, { useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ChevronLeft, ChevronRight, Printer, QrCode, X } from 'lucide-react';
import { Alert, Button } from '../ui';
import { printQrContainerViaIframe } from '../../utils/printQrSheet';
import {
  getStoredQrBaseOrigin,
  isLocalhostOrigin,
  resolveQrVerifyUrl,
  setStoredQrBaseOrigin,
} from '../../utils/qrUrl';
import './PrintableQrSheetModal.css';

const PAGE_SIZE_OPTIONS = [24, 60, 100, 200, 300];
const MAX_SINGLE_PRINT_RENDER = 1000;
const HEAVY_RENDER_WARNING_THRESHOLD = 250;

function normalizeSheetCodes(rawCodes, batch, customBaseOrigin) {
  return (Array.isArray(rawCodes) ? rawCodes : [])
    .map((item, idx) => {
      const unitNumber = Number(item.unitNumber ?? item.unitIndex ?? idx + 1);
      const verificationCode = item.verificationCode || item.code || '';
      const verificationUrl = resolveQrVerifyUrl(
        verificationCode,
        item.verificationUrl,
        customBaseOrigin
      );
      return {
        key: item.codeId || `${unitNumber}-${verificationCode || idx}`,
        unitNumber,
        productName: item.productName || batch?.productName || 'منتج مِصداق',
        batchNumber: item.batchNumber || batch?.batchNumber || '',
        verificationCode,
        verificationUrl,
        tokenLast4:
          item.tokenLast4 || (verificationCode ? verificationCode.slice(-4) : ''),
      };
    })
    .sort((a, b) => a.unitNumber - b.unitNumber);
}

function PrintableQrSheetDialog({ sheet, onClose }) {
  const gridRef = useRef(null);
  const [qrBaseOrigin, setQrBaseOrigin] = useState(() => getStoredQrBaseOrigin());

  const normalizedCodes = useMemo(
    () => normalizeSheetCodes(sheet.codes, sheet.batch, qrBaseOrigin),
    [sheet.codes, sheet.batch, qrBaseOrigin]
  );

  const hasLocalhostQrUrl = useMemo(
    () => normalizedCodes.length > 0 && isLocalhostOrigin(normalizedCodes[0].verificationUrl),
    [normalizedCodes]
  );

  const totalCodes = normalizedCodes.length;
  const minUnit = totalCodes > 0 ? normalizedCodes[0].unitNumber : 1;
  const maxUnit = totalCodes > 0 ? normalizedCodes[totalCodes - 1].unitNumber : 1;

  const [viewMode, setViewMode] = useState('page'); // 'page' | 'range'
  const [pageSize, setPageSize] = useState(60);
  const [currentPage, setCurrentPage] = useState(1);
  const [rangeFrom, setRangeFrom] = useState(String(minUnit));
  const [rangeTo, setRangeTo] = useState(String(Math.min(maxUnit, minUnit + 99)));
  const [printError, setPrintError] = useState('');

  const handleBaseOriginChange = (nextVal) => {
    setQrBaseOrigin(nextVal);
    setStoredQrBaseOrigin(nextVal);
  };

  const totalPages = Math.max(1, Math.ceil(totalCodes / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const pageOptions = useMemo(() => {
    const opts = [];
    for (let p = 1; p <= totalPages; p++) {
      const startIdx = (p - 1) * pageSize;
      const endIdx = Math.min(startIdx + pageSize, totalCodes) - 1;
      const startUnit = normalizedCodes[startIdx]?.unitNumber ?? startIdx + 1;
      const endUnit = normalizedCodes[endIdx]?.unitNumber ?? endIdx + 1;
      opts.push({
        page: p,
        label: `صفحة ${p} من ${totalPages} — وحدات #${startUnit} إلى #${endUnit}`,
      });
    }
    return opts;
  }, [normalizedCodes, pageSize, totalCodes, totalPages]);

  const parsedRange = useMemo(() => {
    const fromNum = Number(rangeFrom);
    const toNum = Number(rangeTo);
    if (
      !Number.isInteger(fromNum) ||
      !Number.isInteger(toNum) ||
      fromNum < 1 ||
      toNum < 1
    ) {
      return {
        valid: false,
        message: 'أدخل أرقام وحدات صحيحة (أكبر من صفر).',
        items: [],
        capped: false,
        matchedCount: 0,
      };
    }
    if (fromNum > toNum) {
      return {
        valid: false,
        message: 'رقم بداية النطاق يجب أن يكون أصغر من أو يساوي رقم النهاية.',
        items: [],
        capped: false,
        matchedCount: 0,
      };
    }
    const matched = normalizedCodes.filter(
      (item) => item.unitNumber >= fromNum && item.unitNumber <= toNum
    );
    const capped = matched.length > MAX_SINGLE_PRINT_RENDER;
    return {
      valid: true,
      message: '',
      items: capped ? matched.slice(0, MAX_SINGLE_PRINT_RENDER) : matched,
      capped,
      matchedCount: matched.length,
    };
  }, [normalizedCodes, rangeFrom, rangeTo]);

  const visibleCodes = useMemo(() => {
    if (viewMode === 'range') {
      return parsedRange.items;
    }
    const startIdx = (safePage - 1) * pageSize;
    return normalizedCodes.slice(startIdx, startIdx + pageSize);
  }, [normalizedCodes, pageSize, parsedRange.items, safePage, viewMode]);

  const visibleStartUnit = visibleCodes[0]?.unitNumber ?? null;
  const visibleEndUnit = visibleCodes[visibleCodes.length - 1]?.unitNumber ?? null;

  const handlePageSizeChange = (e) => {
    const nextSize = Number(e.target.value) || 60;
    setPageSize(nextSize);
    setCurrentPage(1);
    setPrintError('');
  };

  const applyRange = (fromVal, toVal) => {
    setRangeFrom(String(fromVal));
    setRangeTo(String(toVal));
    setPrintError('');
  };

  const handlePrint = () => {
    if (visibleCodes.length === 0) return;
    setPrintError('');
    try {
      const rangeLabel =
        visibleStartUnit !== null && visibleEndUnit !== null
          ? `الوحدات #${visibleStartUnit} إلى #${visibleEndUnit} (${visibleCodes.length} ملصق)`
          : `عدد الملصقات: ${visibleCodes.length}`;

      printQrContainerViaIframe(gridRef.current, {
        title: `ملصقات التحقق — دفعة ${sheet.batch?.batchNumber || ''}`,
        subtitle: `${sheet.batch?.productName || 'منتج مِصداق'} — ${rangeLabel}`,
      });
    } catch (err) {
      setPrintError(err?.message || 'تعذّر تجهيز نافذة الطباعة في المتصفح.');
    }
  };

  return (
    <div className="qrmodal-overlay" onClick={onClose}>
      <div className="qrmodal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="qrmodal-header">
          <div>
            <h3 className="qrmodal-title">
              <QrCode size={20} />
              <span>ملصقات الطباعة — دفعة {sheet.batch?.batchNumber}</span>
            </h3>
            <p className="qrmodal-subtitle">
              {totalCodes > 0
                ? `إجمالي الجاهز للطباعة: ${totalCodes.toLocaleString('ar-SA')} ملصق (من وحدة #${minUnit} إلى #${maxUnit})`
                : 'لا توجد رموز متاحة للطباعة'}
            </p>
          </div>
          <button
            type="button"
            className="qrmodal-close-btn"
            onClick={onClose}
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        <div className="qrmodal-controls">
          <div className="qrmodal-tabs-row">
            <div className="qrmodal-mode-tabs" role="tablist" aria-label="طريقة عرض الملصقات">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'page'}
                className={`qrmodal-mode-tab ${viewMode === 'page' ? 'active' : ''}`}
                onClick={() => {
                  setViewMode('page');
                  setPrintError('');
                }}
              >
                تصفح بالصفحات ({totalPages})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'range'}
                className={`qrmodal-mode-tab ${viewMode === 'range' ? 'active' : ''}`}
                onClick={() => {
                  setViewMode('range');
                  setPrintError('');
                }}
              >
                تحديد نطاق الطباعة (من # إلى #)
              </button>
            </div>

            {visibleStartUnit !== null && visibleEndUnit !== null && (
              <span className="qrmodal-field">
                المعروض حالياً: <strong>#{visibleStartUnit}</strong> إلى{' '}
                <strong>#{visibleEndUnit}</strong> ({visibleCodes.length} ملصق)
              </span>
            )}
          </div>

          {viewMode === 'page' ? (
            <div className="qrmodal-pagination-bar">
              <label className="qrmodal-field">
                <span>ملصقات الصفحة:</span>
                <select
                  className="qrmodal-select"
                  value={pageSize}
                  onChange={handlePageSizeChange}
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size} ملصق
                    </option>
                  ))}
                </select>
              </label>

              <div className="qrmodal-nav-group">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(1)}
                >
                  الأولى
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  startIcon={<ChevronRight size={15} />}
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  السابق
                </Button>

                <select
                  className="qrmodal-select"
                  value={safePage}
                  onChange={(e) => setCurrentPage(Number(e.target.value) || 1)}
                  aria-label="اختيار الصفحة"
                >
                  {pageOptions.map((opt) => (
                    <option key={opt.page} value={opt.page}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <Button
                  variant="outline"
                  size="sm"
                  endIcon={<ChevronLeft size={15} />}
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  التالي
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                >
                  الأخيرة
                </Button>
              </div>
            </div>
          ) : (
            <div className="qrmodal-range-bar">
              <label className="qrmodal-field">
                <span>من وحدة #</span>
                <input
                  type="number"
                  min={minUnit}
                  max={maxUnit}
                  className="qrmodal-number-input"
                  value={rangeFrom}
                  onChange={(e) => setRangeFrom(e.target.value)}
                />
              </label>
              <label className="qrmodal-field">
                <span>إلى وحدة #</span>
                <input
                  type="number"
                  min={minUnit}
                  max={maxUnit}
                  className="qrmodal-number-input"
                  value={rangeTo}
                  onChange={(e) => setRangeTo(e.target.value)}
                />
              </label>

              {maxUnit > 60 && (
                <button
                  type="button"
                  className="qrmodal-quick-chip"
                  onClick={() => applyRange(61, Math.min(maxUnit, 1060))}
                >
                  من 61 إلى #{Math.min(maxUnit, 1060)}
                </button>
              )}
              {totalCodes <= MAX_SINGLE_PRINT_RENDER ? (
                <button
                  type="button"
                  className="qrmodal-quick-chip"
                  onClick={() => applyRange(minUnit, maxUnit)}
                >
                  كامل الدفعة (#{minUnit}–#{maxUnit})
                </button>
              ) : (
                <button
                  type="button"
                  className="qrmodal-quick-chip"
                  onClick={() =>
                    applyRange(minUnit, Math.min(maxUnit, minUnit + MAX_SINGLE_PRINT_RENDER - 1))
                  }
                >
                  أول {MAX_SINGLE_PRINT_RENDER} وحدة
                </button>
              )}
            </div>
          )}

          <div className="qrmodal-origin-bar">
            <label className="qrmodal-field" style={{ flex: 1, minWidth: 0, flexWrap: 'wrap' }}>
              <span>رابط التحقق داخل الـ QR:</span>
              <input
                type="url"
                className="qrmodal-origin-input"
                placeholder={
                  typeof window !== 'undefined' && !isLocalhostOrigin(window.location.origin)
                    ? window.location.origin
                    : 'تلقائي حسب المتصفح أو أدخل عنوان الشبكة (مثال: http://192.168.8.179:5173)'
                }
                value={qrBaseOrigin}
                onChange={(e) => handleBaseOriginChange(e.target.value)}
              />
            </label>
            {qrBaseOrigin && (
              <button
                type="button"
                className="qrmodal-quick-chip"
                onClick={() => handleBaseOriginChange('')}
              >
                إرجاع للتلقائي
              </button>
            )}
          </div>
        </div>

        <div className="qrmodal-body">
          {printError && <Alert variant="danger">{printError}</Alert>}

          {hasLocalhostQrUrl && (
            <Alert variant="warning">
              الرموز تشير حالياً إلى <strong dir="ltr">localhost</strong> ولن تعمل عند تصويرها بكاميرا
              الجوال. افتح المنصة من عنوان الواي فاي أو اكتب عنوان الشبكة (مثل{' '}
              <strong dir="ltr">http://192.168.8.179:5173</strong>) في حقل «رابط التحقق داخل الـ QR»
              أعلاه ليتم تحديث كل الرموز فوراً.
            </Alert>
          )}

          {viewMode === 'range' && !parsedRange.valid && (
            <Alert variant="warning">{parsedRange.message}</Alert>
          )}

          {viewMode === 'range' && parsedRange.capped && (
            <Alert variant="warning">
              النطاق المحدد يضم {parsedRange.matchedCount} ملصقاً، ولضمان استقرار المتصفح يتم
              عرض وطباعة أول {MAX_SINGLE_PRINT_RENDER} ملصق في المرة الواحدة. يمكنك تحديد الباقي
              في نطاق تالٍ.
            </Alert>
          )}

          {visibleCodes.length > HEAVY_RENDER_WARNING_THRESHOLD && (
            <Alert variant="info">
              يحتوي العرض الحالي على {visibleCodes.length} ملصق QR؛ قد يستغرق فتح نافذة الطباعة
              بضع ثوانٍ في المتصفح. لطباعة أسرع يُفضّل تقسيم الدفعة إلى مجموعات من 60 إلى 200
              ملصق.
            </Alert>
          )}

          {visibleCodes.length > 0 ? (
            <div className="qrmodal-grid" ref={gridRef}>
              {visibleCodes.map((item) => (
                <div key={item.key} className="qrmodal-tile ws-qr-tile">
                  <span className="qrmodal-tile-product">{item.productName}</span>
                  <span className="qrmodal-tile-batch">دفعة {item.batchNumber}</span>
                  <QRCodeSVG
                    value={item.verificationUrl}
                    size={116}
                    bgColor="#ffffff"
                    fgColor="#0f172a"
                    level="M"
                    includeMargin
                  />
                  <span className="qrmodal-tile-unit">وحدة #{item.unitNumber}</span>
                  <code className="qrmodal-tile-code">{item.verificationCode}</code>
                </div>
              ))}
            </div>
          ) : (
            <div className="qrmodal-empty">
              لا توجد وحدات مطابقة للنطاق المحدد. عدّل أرقام البداية والنهاية لعرض الملصقات.
            </div>
          )}
        </div>

        <div className="qrmodal-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <Button
              variant="primary"
              size="sm"
              startIcon={<Printer size={16} />}
              disabled={visibleCodes.length === 0}
              onClick={handlePrint}
            >
              {viewMode === 'page'
                ? `طباعة هذه الصفحة (${visibleCodes.length} ملصق — #${visibleStartUnit ?? ''} إلى #${visibleEndUnit ?? ''})`
                : `طباعة النطاق المحدد (${visibleCodes.length} ملصق)`}
            </Button>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            إغلاق
          </Button>
        </div>
      </div>
    </div>
  );
}

export function PrintableQrSheetModal({ sheet, onClose }) {
  if (!sheet) return null;
  const resetKey = `${sheet.batch?.id || 'batch'}-${sheet.codes?.length || 0}`;
  return <PrintableQrSheetDialog key={resetKey} sheet={sheet} onClose={onClose} />;
}
