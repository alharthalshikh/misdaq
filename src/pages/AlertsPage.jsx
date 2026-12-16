import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
  CheckCircle2,
  Eye,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { alertsService } from '../api/services/alertsService';
import { batchService } from '../api/services/batchService';
import { Alert, Badge, Button, Card, Spinner } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './WorkspacePages.css';

const SEVERITY_META = {
  critical: { label: 'حرج', variant: 'danger' },
  high: { label: 'مرتفع', variant: 'warning' },
  medium: { label: 'متوسط', variant: 'info' },
  low: { label: 'منخفض', variant: 'neutral' },
};

const STATUS_META = {
  open: { label: 'مفتوح', variant: 'danger' },
  acknowledged: { label: 'قيد المراجعة', variant: 'warning' },
  resolved: { label: 'تم الحل', variant: 'success' },
  dismissed: { label: 'متجاهَل', variant: 'neutral' },
};

export default function AlertsPage() {
  const { activeCompany, activeMembership } = useAuth();
  const canManage = ['owner', 'admin', 'manager'].includes(activeMembership?.role);

  const [alerts, setAlerts] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [notesById, setNotesById] = useState({});
  const [toast, setToast] = useState(null);

  const showToast = (message, variant = 'success') => {
    setToast({ message, variant });
    setTimeout(() => setToast(null), 3500);
  };

  const loadAlerts = useCallback(async () => {
    if (!activeCompany?.id) return;
    setLoading(true);
    try {
      const list = await alertsService.getAlerts({
        companyId: activeCompany.id,
        status: statusFilter,
        severity: severityFilter,
      });
      setAlerts(list);
    } catch (err) {
      showToast(err.message || 'تعذر تحميل التنبيهات', 'danger');
    } finally {
      setLoading(false);
    }
  }, [activeCompany?.id, statusFilter, severityFilter]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const counts = useMemo(() => {
    return {
      open: alerts.filter((a) => a.status === 'open').length,
      acknowledged: alerts.filter((a) => a.status === 'acknowledged').length,
      critical: alerts.filter(
        (a) => a.severity === 'critical' && ['open', 'acknowledged'].includes(a.status)
      ).length,
      resolved: alerts.filter((a) => a.status === 'resolved').length,
    };
  }, [alerts]);

  const handleUpdateAlert = async (alertId, nextStatus) => {
    setBusyId(`${alertId}-${nextStatus}`);
    try {
      await alertsService.updateAlertStatus(alertId, {
        status: nextStatus,
        resolutionNote: notesById[alertId] || undefined,
      });
      showToast('تم تحديث حالة التنبيه');
      await loadAlerts();
    } catch (err) {
      showToast(err.message || 'تعذر تحديث التنبيه', 'danger');
    } finally {
      setBusyId('');
    }
  };

  const handleRevokeCodeFromAlert = async (alertItem) => {
    if (!alertItem.codeId) return;
    setBusyId(`${alertItem.id}-revoke`);
    try {
      await batchService.revokeCode({ codeId: alertItem.codeId });
      await alertsService.updateAlertStatus(alertItem.id, {
        status: 'resolved',
        resolutionNote: 'تم إلغاء صلاحية الرمز المرتبط مباشرةً من مركز التنبيهات.',
      });
      showToast('تم إلغاء الرمز المرتبط وإغلاق التنبيه', 'warning');
      await loadAlerts();
    } catch (err) {
      showToast(err.message || 'فشل إلغاء الرمز', 'danger');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="ws-page">
      <div className="ws-header">
        <div>
          <h1 className="ws-title">التنبيهات والأنشطة غير المعتادة</h1>
          <p className="ws-subtitle">
            رصد تكرار المسح المرتفع، المسح من مناطق متعددة، أو محاولات فحص الرموز الملغاة لاتخاذ قرار إداري دقيق
          </p>
        </div>
      </div>

      <div className="ws-stats-grid">
        <Card className="ws-stat-card">
          <div className="ws-stat-icon red"><Bell size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">تنبيهات مفتوحة</span>
            <span className="ws-stat-value">{counts.open}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon amber"><AlertTriangle size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">تنبيهات حرجة نشطة</span>
            <span className="ws-stat-value">{counts.critical}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon blue"><Eye size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">قيد المراجعة</span>
            <span className="ws-stat-value">{counts.acknowledged}</span>
          </div>
        </Card>
        <Card className="ws-stat-card">
          <div className="ws-stat-icon green"><CheckCircle2 size={22} /></div>
          <div className="ws-stat-body">
            <span className="ws-stat-label">تنبيهات محلولة</span>
            <span className="ws-stat-value">{counts.resolved}</span>
          </div>
        </Card>
      </div>

      <Card className="ws-card">
        <div className="ws-filters-bar">
          <select
            className="ws-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">جميع الحالات</option>
            <option value="open">مفتوح</option>
            <option value="acknowledged">قيد المراجعة</option>
            <option value="resolved">تم الحل</option>
            <option value="dismissed">متجاهَل</option>
          </select>

          <select
            className="ws-select"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
          >
            <option value="all">جميع المستويات</option>
            <option value="critical">حرج</option>
            <option value="high">مرتفع</option>
            <option value="medium">متوسط</option>
          </select>
        </div>
      </Card>

      {loading ? (
        <div className="ws-loading"><Spinner size="lg" /></div>
      ) : alerts.length === 0 ? (
        <Card className="ws-card">
          <div className="ws-empty">
            <ShieldAlert size={42} opacity={0.4} />
            <p>لا توجد تنبيهات مطابقة للمرشحات المحددة.</p>
          </div>
        </Card>
      ) : (
        <div className="ws-alert-list">
          {alerts.map((item) => {
            const sevMeta = SEVERITY_META[item.severity] || SEVERITY_META.medium;
            const stMeta = STATUS_META[item.status] || STATUS_META.open;
            const isActiveAlert = ['open', 'acknowledged'].includes(item.status);

            return (
              <Card key={item.id} className={`ws-alert-card severity-${item.severity}`}>
                <div className="ws-alert-top">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <strong style={{ fontSize: '1.05rem' }}>{item.title}</strong>
                      <Badge variant={sevMeta.variant}>{sevMeta.label}</Badge>
                      <Badge variant={stMeta.variant}>{stMeta.label}</Badge>
                    </div>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.92rem' }}>
                      {item.description}
                    </p>
                  </div>

                  <div className="ws-alert-meta">
                    <span>المنتج: <strong>{item.productName}</strong></span>
                    <span>الدفعة: <strong dir="ltr">{item.batchNumber}</strong></span>
                    <span className="ws-code-pill" dir="ltr">••••-{item.tokenLast4}</span>
                    {item.countryCode !== '—' && <span>الدولة: {item.countryCode}</span>}
                  </div>
                </div>

                {item.resolutionNote && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      background: 'rgba(148, 163, 184, 0.1)',
                      fontSize: '0.84rem',
                      color: 'var(--color-text-secondary)',
                    }}
                  >
                    ملاحظة المعالجة: {item.resolutionNote}
                  </div>
                )}

                {canManage && isActiveAlert && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <input
                      type="text"
                      placeholder="ملاحظة إدارية اختيارية عند الإغلاق..."
                      value={notesById[item.id] ?? ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      style={{
                        background: 'rgba(15, 23, 42, 0.35)',
                        border: '1px solid var(--color-border)',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        color: 'var(--color-text-primary)',
                        fontFamily: 'inherit',
                        fontSize: '0.85rem',
                      }}
                    />

                    <div className="ws-alert-actions">
                      {item.status === 'open' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={busyId === `${item.id}-acknowledged`}
                          onClick={() => handleUpdateAlert(item.id, 'acknowledged')}
                        >
                          <Eye size={15} />
                          <span>تحت المراجعة</span>
                        </Button>
                      )}
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busyId === `${item.id}-resolved`}
                        onClick={() => handleUpdateAlert(item.id, 'resolved')}
                      >
                        <CheckCircle2 size={15} />
                        <span>إغلاق كمحلول</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === `${item.id}-dismissed`}
                        onClick={() => handleUpdateAlert(item.id, 'dismissed')}
                      >
                        <XCircle size={15} />
                        <span>تجاهل</span>
                      </Button>
                      {item.codeId && item.alertType !== 'revoked_code_scan' && (
                        <Button
                          variant="danger"
                          size="sm"
                          loading={busyId === `${item.id}-revoke`}
                          onClick={() => handleRevokeCodeFromAlert(item)}
                        >
                          <Ban size={15} />
                          <span>إلغاء الرمز المرتبط</span>
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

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
