import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Globe2,
  Repeat,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { sanitizeCsvCell } from '../api/mock/mockStore';
import { verificationService } from '../api/services/verificationService';
import { Badge, Button, Card, Input, Spinner } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './WorkspacePages.css';

const RESULT_META = {
  valid: { label: 'أصلي (أول تحقق)', variant: 'success' },
  repeated: { label: 'مسح متكرر', variant: 'warning' },
  revoked: { label: 'رمز ملغى', variant: 'danger' },
  expired: { label: 'منتهي الصلاحية', variant: 'warning' },
  product_inactive: { label: 'منتج معطل', variant: 'danger' },
  company_suspended: { label: 'شركة موقوفة', variant: 'danger' },
};

export default function VerificationEventsPage() {
  const { activeCompany } = useAuth();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [resultFilter, setResultFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  const loadEvents = useCallback(async () => {
    if (!activeCompany?.id) return;
    setLoading(true);
    try {
      const list = await verificationService.getVerificationEvents({
        companyId: activeCompany.id,
        result: resultFilter,
        search: searchTerm,
      });
      setEvents(list);
    } finally {
      setLoading(false);
    }
  }, [activeCompany?.id, resultFilter, searchTerm]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const stats = useMemo(() => {
    return {
      total: events.length,
      valid: events.filter((e) => e.result === 'valid').length,
      repeated: events.filter((e) => e.result === 'repeated').length,
      flagged: events.filter((e) =>
        ['revoked', 'expired', 'product_inactive', 'company_suspended'].includes(e.result)
      ).length,
    };
  }, [events]);

  const handleExportLogs = () => {
    if (events.length === 0) return;
    const header = 'event_id,product,sku,batch,token_last4,result,scan_number,country,created_at';
    const rows = events.map((e) =>
      [
        sanitizeCsvCell(e.id),
        sanitizeCsvCell(e.productName),
        sanitizeCsvCell(e.productSku),
        sanitizeCsvCell(e.batchNumber),
        sanitizeCsvCell(e.tokenLast4),
        sanitizeCsvCell(e.result),
        e.scanNumberSnapshot ?? '',
        sanitizeCsvCell(e.countryCode),
        sanitizeCsvCell(e.createdAt),
      ].join(',')
    );
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.setAttribute('download', `misdaq-verification-events.csv`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const formatDateTime = (ts) => {
    try {
      return new Intl.DateTimeFormat('ar-SA', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(ts));
    } catch {
      return ts;
    }
  };

  return (
    <div className="ws-page">
      <div className="ws-header">
        <div>
          <h1 className="ws-title">سجل أحداث التحقق</h1>
          <p className="ws-subtitle">
            مراقبة عمليات مسح المستهلكين عبر البوابة العامة دون كشف أي أسرار تشفيرية أو عناوين IP خام
          </p>
        </div>
        <Button variant="secondary" onClick={handleExportLogs} disabled={events.length === 0}>
          <Download size={16} />
          <span>تصدير السجل CSV</span>
        </Button>
      </div>

      <div className="ws-stats-grid">
        <Card className="ws-stat-card">
          <div className="ws-stat-icon teal"><Activity size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">إجمالي الأحداث</span>
            <span className="ws-stat-value">{stats.total.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon green"><CheckCircle2 size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">أول فحص سليم</span>
            <span className="ws-stat-value">{stats.valid.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon amber"><Repeat size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">فحوصات متكررة</span>
            <span className="ws-stat-value">{stats.repeated.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon red"><ShieldAlert size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">حالات ملغاة / منتهية</span>
            <span className="ws-stat-value">{stats.flagged.toLocaleString('ar-SA')}</span>
          </div>
        </Card>
      </div>

      <Card className="ws-card">
        <div className="ws-filters-bar">
          <div className="ws-search-grow">
            <Input
              placeholder="بحث باسم المنتج، رقم الدفعة، أو آخر 4 أحرف من الرمز..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              startIcon={<Search size={18} />}
            />
          </div>
          <select
            className="ws-select"
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value)}
          >
            <option value="all">جميع النتائج</option>
            <option value="valid">أصلي (أول تحقق)</option>
            <option value="repeated">مسح متكرر</option>
            <option value="revoked">رمز ملغى</option>
            <option value="expired">منتهي الصلاحية</option>
            <option value="product_inactive">منتج معطل</option>
          </select>
        </div>
      </Card>

      <Card className="ws-card">
        {loading ? (
          <div className="ws-loading"><Spinner size="lg" /></div>
        ) : events.length === 0 ? (
          <div className="ws-empty">
            <ShieldCheck size={42} opacity={0.4} />
            <p>لا توجد أحداث تحقق مطابقة حالياً.</p>
          </div>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>المنتج والدفعة</th>
                  <th>نهاية الرمز</th>
                  <th>نتيجة الفحص</th>
                  <th>رقم المسح</th>
                  <th>الدولة</th>
                  <th>بيئة الجهاز</th>
                  <th>التاريخ والوقت</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => {
                  const meta = RESULT_META[ev.result] || { label: ev.result, variant: 'neutral' };
                  return (
                    <tr key={ev.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{ev.productName}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }} dir="ltr">
                          {ev.batchNumber}
                        </div>
                      </td>
                      <td>
                        <span className="ws-code-pill" dir="ltr">
                          ••••-{ev.tokenLast4}
                        </span>
                      </td>
                      <td>
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </td>
                      <td>{ev.scanNumberSnapshot ?? '—'}</td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Globe2 size={14} />
                          <span dir="ltr">{ev.countryCode}</span>
                        </span>
                      </td>
                      <td
                        style={{
                          maxWidth: '200px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          color: 'var(--color-text-secondary)',
                        }}
                        title={ev.userAgent}
                        dir="ltr"
                      >
                        {ev.userAgent}
                      </td>
                      <td style={{ color: 'var(--color-text-secondary)' }}>
                        {formatDateTime(ev.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
