import React, { useEffect, useState } from 'react';
import { Building2, RefreshCw, Save, ShieldCheck, User } from 'lucide-react';
import { API_MODE } from '../api/config';
import { resetMockDb } from '../api/mock/mockStore';
import { authService } from '../api/services/authService';
import { companyService } from '../api/services/companyService';
import { Alert, Badge, Button, Card, Input } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './WorkspacePages.css';

export default function SettingsPage() {
  const { user, activeCompany, activeMembership, memberships, refreshProfile } = useAuth();
  const canEditCompany = ['owner', 'admin'].includes(activeMembership?.role);

  const [companyForm, setCompanyForm] = useState({
    name: '',
    email: '',
    phone: '',
    originCountry: '',
    address: '',
  });
  const [fullName, setFullName] = useState('');
  const [savingCompany, setSavingCompany] = useState(false);
  const [savingUser, setSavingUser] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (activeCompany) {
      setCompanyForm({
        name: activeCompany.name || '',
        email: activeCompany.email || '',
        phone: activeCompany.phone || '',
        originCountry: activeCompany.origin_country || '',
        address: activeCompany.address || '',
      });
    }
  }, [activeCompany]);

  useEffect(() => {
    if (user) {
      setFullName(user.name || '');
    }
  }, [user]);

  const showToast = (message, variant = 'success') => {
    setToast({ message, variant });
    setTimeout(() => setToast(null), 3500);
  };

  const handleSaveCompany = async (e) => {
    e.preventDefault();
    if (!activeCompany?.id || !canEditCompany) return;
    setSavingCompany(true);
    try {
      await companyService.updateCompany(activeCompany.id, companyForm);
      await refreshProfile();
      showToast('تم حفظ بيانات الشركة بنجاح');
    } catch (err) {
      showToast(err.message || 'تعذر حفظ بيانات الشركة', 'danger');
    } finally {
      setSavingCompany(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    setSavingUser(true);
    try {
      await authService.updateProfile({ fullName: fullName.trim() });
      await refreshProfile();
      showToast('تم تحديث ملفك الشخصي بنجاح');
    } catch (err) {
      showToast(err.message || 'تعذر تحديث الملف الشخصي', 'danger');
    } finally {
      setSavingUser(false);
    }
  };

  const handleResetDemoData = () => {
    resetMockDb();
    window.location.reload();
  };

  return (
    <div className="ws-page">
      <div className="ws-header">
        <div>
          <h1 className="ws-title">الإعدادات والأمان</h1>
          <p className="ws-subtitle">
            إدارة بيانات الشركة الحالية، إعدادات حسابك الشخصي، ومراجعة وضع الربط بالخادم
          </p>
        </div>
      </div>

      <div className="ws-grid-2">
        <Card className="ws-card">
          <h2 className="ws-section-title">
            <Building2 size={20} color="#10b981" />
            <span>ملف الشركة ({activeCompany?.name})</span>
          </h2>

          <form onSubmit={handleSaveCompany} className="ws-form-grid">
            <div className="ws-form-full">
              <Input
                label="اسم الشركة"
                value={companyForm.name}
                onChange={(e) => setCompanyForm((p) => ({ ...p, name: e.target.value }))}
                disabled={!canEditCompany || savingCompany}
                required
              />
            </div>

            <Input
              label="المعرف الثابت (Slug)"
              value={activeCompany?.slug || ''}
              disabled
              dir="ltr"
            />

            <Input
              label="البريد الرسمي"
              type="email"
              value={companyForm.email}
              onChange={(e) => setCompanyForm((p) => ({ ...p, email: e.target.value }))}
              disabled={!canEditCompany || savingCompany}
              dir="ltr"
            />

            <Input
              label="الهاتف"
              value={companyForm.phone}
              onChange={(e) => setCompanyForm((p) => ({ ...p, phone: e.target.value }))}
              disabled={!canEditCompany || savingCompany}
              dir="ltr"
            />

            <Input
              label="بلد المنشأ الافتراضي"
              value={companyForm.originCountry}
              onChange={(e) =>
                setCompanyForm((p) => ({ ...p, originCountry: e.target.value }))
              }
              disabled={!canEditCompany || savingCompany}
            />

            <div className="ws-form-full">
              <Input
                label="العنوان"
                value={companyForm.address}
                onChange={(e) => setCompanyForm((p) => ({ ...p, address: e.target.value }))}
                disabled={!canEditCompany || savingCompany}
              />
            </div>

            {canEditCompany ? (
              <div className="ws-form-full">
                <Button type="submit" variant="primary" loading={savingCompany}>
                  <Save size={16} />
                  <span>حفظ إعدادات الشركة</span>
                </Button>
              </div>
            ) : (
              <div className="ws-form-full">
                <Alert variant="info">
                  تعديل بيانات الشركة متاح فقط لصلاحية Owner وAdmin.
                </Alert>
              </div>
            )}
          </form>
        </Card>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
          <Card className="ws-card">
            <h2 className="ws-section-title">
              <User size={20} color="#3b82f6" />
              <span>الحساب الشخصي</span>
            </h2>
            <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <Input
                label="الاسم الكامل"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                disabled={savingUser}
              />
              <Input
                label="البريد الإلكتروني"
                value={user?.email || ''}
                disabled
                dir="ltr"
              />
              <Button type="submit" variant="secondary" loading={savingUser}>
                <Save size={16} />
                <span>تحديث الاسم</span>
              </Button>
            </form>
          </Card>

          <Card className="ws-card">
            <h2 className="ws-section-title">
              <ShieldCheck size={20} color="#10b981" />
              <span>حالة الربط والعضويات ({memberships.length})</span>
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>وضع التشغيل الحالي:</span>
                <Badge variant={API_MODE === 'supabase' ? 'success' : 'warning'}>
                  {API_MODE === 'supabase' ? 'Supabase Live' : 'Mock Local Store'}
                </Badge>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>العضويات النشطة:</span>
                <strong>{memberships.length} شركة</strong>
              </div>
              {API_MODE === 'mock' && (
                <Button variant="ghost" size="sm" onClick={handleResetDemoData}>
                  <RefreshCw size={15} />
                  <span>إعادة ضبط البيانات التجريبية المحلية</span>
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>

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
