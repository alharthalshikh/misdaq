import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Crown,
  Package,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { platformAdminService } from '../api/services/platformAdminService';
import { Alert, Badge, Button, Card, Input, Spinner } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './WorkspacePages.css';

const COMPANY_STATUS_META = {
  pending: { label: 'بانتظار الموافقة', variant: 'warning' },
  active: { label: 'مفعّلة ونشطة', variant: 'success' },
  suspended: { label: 'موقوفة / محظورة', variant: 'danger' },
};

const USER_STATUS_META = {
  active: { label: 'نشط', variant: 'success' },
  suspended: { label: 'محظور / موقوف', variant: 'danger' },
  pending: { label: 'معلق', variant: 'warning' },
};

export default function PlatformAdminPage() {
  const { user, refreshProfile } = useAuth();
  const [activeTab, setActiveTab] = useState('companies'); // 'companies' | 'users'
  const [overview, setOverview] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');

  const [companySearch, setCompanySearch] = useState('');
  const [companyStatusFilter, setCompanyStatusFilter] = useState('all');
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('all');

  const [confirmDeleteCompany, setConfirmDeleteCompany] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (message, variant = 'success') => {
    setToast({ message, variant });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, compList, usrList] = await Promise.all([
        platformAdminService.getOverview(),
        platformAdminService.listCompanies(),
        platformAdminService.listUsers(),
      ]);
      setOverview(ov);
      setCompanies(compList || []);
      setUsers(usrList || []);
    } catch (err) {
      showToast(err.message || 'تعذر تحميل لوحة تحكم إدارة المنصة', 'danger');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredCompanies = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    return companies.filter((c) => {
      if (companyStatusFilter !== 'all' && c.status !== companyStatusFilter) return false;
      if (!q) return true;
      return (
        c.name?.toLowerCase().includes(q) ||
        c.slug?.toLowerCase().includes(q) ||
        c.owner_name?.toLowerCase().includes(q) ||
        c.owner_email?.toLowerCase().includes(q)
      );
    });
  }, [companies, companySearch, companyStatusFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userStatusFilter !== 'all' && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return (
        u.full_name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userStatusFilter]);

  const handleSetCompanyStatus = async (company, nextStatus) => {
    setBusyKey(`comp-${company.id}`);
    try {
      await platformAdminService.setCompanyStatus(company.id, nextStatus);
      await loadAll();
      await refreshProfile().catch(() => {});
      const label =
        nextStatus === 'active'
          ? 'تم تفعيل الشركة بنجاح'
          : nextStatus === 'suspended'
            ? 'تم إيقاف/حظر الشركة بنجاح'
            : 'تم تعليق الشركة';
      showToast(`${label}: ${company.name}`, nextStatus === 'active' ? 'success' : 'warning');
    } catch (err) {
      showToast(err.message || 'فشل تعديل حالة الشركة', 'danger');
    } finally {
      setBusyKey('');
    }
  };

  const handleDeleteCompany = async () => {
    if (!confirmDeleteCompany) return;
    setBusyKey(`del-${confirmDeleteCompany.id}`);
    try {
      await platformAdminService.deleteCompany(confirmDeleteCompany.id);
      const deletedName = confirmDeleteCompany.name;
      setConfirmDeleteCompany(null);
      await loadAll();
      await refreshProfile().catch(() => {});
      showToast(`تم حذف الشركة "${deletedName}" وجميع بياناتها نهائياً`, 'warning');
    } catch (err) {
      showToast(err.message || 'تعذر حذف الشركة', 'danger');
    } finally {
      setBusyKey('');
    }
  };

  const handleSetUserStatus = async (targetUser, nextStatus) => {
    setBusyKey(`usr-${targetUser.id}`);
    try {
      await platformAdminService.setUserStatus(targetUser.id, nextStatus);
      await loadAll();
      showToast(
        nextStatus === 'active'
          ? `تم إعادة تفعيل حساب ${targetUser.full_name}`
          : `تم حظر حساب ${targetUser.full_name} وإبطال وصوله فوراً`,
        nextStatus === 'active' ? 'success' : 'warning'
      );
    } catch (err) {
      showToast(err.message || 'فشل تعديل حالة المستخدم', 'danger');
    } finally {
      setBusyKey('');
    }
  };

  const formatDate = (val) => {
    if (!val) return '—';
    try {
      return new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(new Date(val));
    } catch {
      return String(val).slice(0, 10);
    }
  };

  return (
    <div className="ws-page">
      <div className="ws-header">
        <div>
          <h1 className="ws-title" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Crown size={28} color="#f59e0b" />
            <span>إدارة المنصة — تحكم المدير العام</span>
          </h1>
          <p className="ws-subtitle">
            مراجعة طلبات تأسيس الشركات، التفعيل بعد سداد الاشتراك، حظر أو حذف الشركات، ومتابعة جميع المستخدمين المسجلين
          </p>
        </div>

        <Button variant="secondary" onClick={loadAll} loading={loading}>
          <RefreshCw size={16} />
          <span>تحديث البيانات</span>
        </Button>
      </div>

      {overview && (
        <div className="ws-stats-grid">
          <Card className="ws-stat-card">
            <div className="ws-stat-icon amber"><Clock size={22} /></div>
            <div className="ws-stat-body">
              <span className="ws-stat-label">طلبات بانتظار التفعيل</span>
              <span className="ws-stat-value">{overview.pendingCompanies}</span>
            </div>
          </Card>

          <Card className="ws-stat-card">
            <div className="ws-stat-icon green"><Building2 size={22} /></div>
            <div className="ws-stat-body">
              <span className="ws-stat-label">الشركات المفعّلة</span>
              <span className="ws-stat-value">
                {overview.activeCompanies} / {overview.totalCompanies}
              </span>
            </div>
          </Card>

          <Card className="ws-stat-card">
            <div className="ws-stat-icon blue"><Users size={22} /></div>
            <div className="ws-stat-body">
              <span className="ws-stat-label">إجمالي المستخدمين</span>
              <span className="ws-stat-value">{overview.totalUsers}</span>
            </div>
          </Card>

          <Card className="ws-stat-card">
            <div className="ws-stat-icon teal"><QrCode size={22} /></div>
            <div className="ws-stat-body">
              <span className="ws-stat-label">الأكواد / عمليات الفحص</span>
              <span className="ws-stat-value">
                {overview.totalCodes} / {overview.totalScans}
              </span>
            </div>
          </Card>
        </div>
      )}

      <Card className="ws-card">
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
          <Button
            variant={activeTab === 'companies' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('companies')}
          >
            <Building2 size={16} />
            <span>الشركات وطلبات الانضمام ({companies.length})</span>
          </Button>
          <Button
            variant={activeTab === 'users' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('users')}
          >
            <Users size={16} />
            <span>سجل المستخدمين الكامل ({users.length})</span>
          </Button>
        </div>

        {activeTab === 'companies' ? (
          <div className="ws-filters-bar">
            <div className="ws-search-grow">
              <Input
                placeholder="بحث باسم الشركة، المعرف، اسم المالك أو بريده..."
                value={companySearch}
                onChange={(e) => setCompanySearch(e.target.value)}
                startIcon={<Search size={18} />}
              />
            </div>
            <select
              className="ws-select"
              value={companyStatusFilter}
              onChange={(e) => setCompanyStatusFilter(e.target.value)}
            >
              <option value="all">جميع الحالات</option>
              <option value="pending">بانتظار الموافقة</option>
              <option value="active">مفعّلة</option>
              <option value="suspended">موقوفة / محظورة</option>
            </select>
          </div>
        ) : (
          <div className="ws-filters-bar">
            <div className="ws-search-grow">
              <Input
                placeholder="بحث بالاسم أو البريد الإلكتروني للمستخدم..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                startIcon={<Search size={18} />}
              />
            </div>
            <select
              className="ws-select"
              value={userStatusFilter}
              onChange={(e) => setUserStatusFilter(e.target.value)}
            >
              <option value="all">جميع المستخدمين</option>
              <option value="active">نشطون</option>
              <option value="suspended">محظورون</option>
            </select>
          </div>
        )}
      </Card>

      {loading ? (
        <div className="ws-loading"><Spinner size="lg" /></div>
      ) : activeTab === 'companies' ? (
        <Card className="ws-card">
          {filteredCompanies.length === 0 ? (
            <div className="ws-empty">
              <Building2 size={42} opacity={0.4} />
              <p>لا توجد شركات مطابقة للبحث أو الفلتر.</p>
            </div>
          ) : (
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>الشركة</th>
                    <th>المالك المسجّل</th>
                    <th>النشاط (أعضاء / منتجات / دفعات / أكواد)</th>
                    <th>الحالة</th>
                    <th>تاريخ الإنشاء</th>
                    <th>تحكم المدير العام</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCompanies.map((c) => {
                    const st = COMPANY_STATUS_META[c.status] || {
                      label: c.status,
                      variant: 'neutral',
                    };
                    const isBusy = busyKey === `comp-${c.id}`;
                    return (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{c.name}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }} dir="ltr">
                            @{c.slug} {c.origin_country ? `• ${c.origin_country}` : ''}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{c.owner_name || '—'}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }} dir="ltr">
                            {c.owner_email || '—'}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '10px', fontSize: '0.82rem', flexWrap: 'wrap' }}>
                            <span><Users size={13} /> {c.members_count}</span>
                            <span><Package size={13} /> {c.products_count}</span>
                            <span>دفعات: {c.batches_count}</span>
                            <span>أكواد: {c.codes_count}</span>
                          </div>
                        </td>
                        <td>
                          <Badge variant={st.variant} pulse={c.status === 'pending'}>
                            {st.label}
                          </Badge>
                        </td>
                        <td style={{ color: 'var(--color-text-secondary)' }}>
                          {formatDate(c.created_at)}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            {c.status !== 'active' && (
                              <Button
                                variant="primary"
                                size="sm"
                                loading={isBusy}
                                onClick={() => handleSetCompanyStatus(c, 'active')}
                              >
                                <CheckCircle2 size={14} />
                                <span>تفعيل</span>
                              </Button>
                            )}
                            {c.status === 'active' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                loading={isBusy}
                                onClick={() => handleSetCompanyStatus(c, 'suspended')}
                              >
                                <Ban size={14} />
                                <span>إيقاف / حظر</span>
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDeleteCompany(c)}
                            >
                              <Trash2 size={15} color="#ef4444" />
                              <span style={{ color: '#ef4444' }}>حذف</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card className="ws-card">
          {filteredUsers.length === 0 ? (
            <div className="ws-empty">
              <Users size={42} opacity={0.4} />
              <p>لا يوجد مستخدمون مطابقون.</p>
            </div>
          ) : (
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>الاسم الكامل</th>
                    <th>البريد الإلكتروني</th>
                    <th>الشركات والأدوار</th>
                    <th>الحالة</th>
                    <th>تاريخ التسجيل</th>
                    <th>التحكم بالحساب</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => {
                    const st = USER_STATUS_META[u.status] || USER_STATUS_META.active;
                    const isSelf = u.id === user?.id;
                    const isBusy = busyKey === `usr-${u.id}`;
                    return (
                      <tr key={u.id}>
                        <td>
                          <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span>{u.full_name}</span>
                            {u.is_platform_admin && (
                              <Badge variant="warning">مدير المنصة</Badge>
                            )}
                            {isSelf && (
                              <span style={{ fontSize: '0.75rem', color: '#10b981' }}>(أنت)</span>
                            )}
                          </div>
                        </td>
                        <td dir="ltr">{u.email}</td>
                        <td>
                          {u.companies && u.companies.length > 0 ? (
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              {u.companies.map((m, idx) => (
                                <Badge key={`${u.id}-${idx}`} variant="neutral">
                                  {m.company_name} ({m.role})
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.8rem' }}>
                              بدون شركة بعد
                            </span>
                          )}
                        </td>
                        <td>
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </td>
                        <td style={{ color: 'var(--color-text-secondary)' }}>
                          {formatDate(u.created_at)}
                        </td>
                        <td>
                          {!isSelf && !u.is_platform_admin ? (
                            u.status === 'active' ? (
                              <Button
                                variant="danger"
                                size="sm"
                                loading={isBusy}
                                onClick={() => handleSetUserStatus(u, 'suspended')}
                              >
                                <UserX size={14} />
                                <span>حظر المستخدم</span>
                              </Button>
                            ) : (
                              <Button
                                variant="primary"
                                size="sm"
                                loading={isBusy}
                                onClick={() => handleSetUserStatus(u, 'active')}
                              >
                                <UserCheck size={14} />
                                <span>رفع الحظر</span>
                              </Button>
                            )
                          ) : (
                            <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                              حساب إدارة محمي
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {confirmDeleteCompany && (
        <div className="ws-modal-backdrop" onClick={() => setConfirmDeleteCompany(null)}>
          <div className="ws-modal" style={{ maxWidth: '500px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '1rem' }}>
              <ShieldAlert size={26} color="#ef4444" />
              <h3 style={{ margin: 0 }}>تأكيد حذف الشركة نهائياً</h3>
            </div>
            <p style={{ color: 'var(--color-text-secondary)', lineHeight: 1.7, marginBottom: '1.5rem' }}>
              هل أنت متأكد من حذف شركة <strong>{confirmDeleteCompany.name}</strong> بالكامل؟ سيتم حذف جميع منتجاتها ودفعاتها وأكوادها وسجلاتها نهائياً ولا يمكن التراجع عن ذلك.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <Button variant="ghost" onClick={() => setConfirmDeleteCompany(null)}>
                إلغاء
              </Button>
              <Button
                variant="danger"
                loading={busyKey === `del-${confirmDeleteCompany.id}`}
                onClick={handleDeleteCompany}
              >
                <Trash2 size={15} />
                <span>تأكيد الحذف النهائي</span>
              </Button>
            </div>
          </div>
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
