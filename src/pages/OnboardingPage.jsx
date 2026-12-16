import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, CheckCircle2, Clock, Crown, KeyRound, LogOut, MailCheck, RefreshCw } from 'lucide-react';
import { setStoredCompanyId } from '../api/companySession';
import { companyService } from '../api/services/companyService';
import { Alert, Badge, Button, Card, Input, Logo, Spinner } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './WorkspacePages.css';

export default function OnboardingPage() {
  const navigate = useNavigate();
  const {
    user,
    hasCompany,
    isPlatformAdmin,
    allCompanyMemberships = [],
    logout,
    refreshProfile,
  } = useAuth();

  const inactiveCompanies = allCompanyMemberships.filter(
    (m) => m.company && m.company.status !== 'active'
  );

  const [pendingInvitations, setPendingInvitations] = useState([]);
  const [loadingInvites, setLoadingInvites] = useState(true);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [manualToken, setManualToken] = useState(
    () => sessionStorage.getItem('bshar_pending_invite_token') || ''
  );

  const [form, setForm] = useState({
    name: '',
    slug: '',
    email: user?.email || '',
    phone: '',
    originCountry: 'المملكة العربية السعودية',
    address: '',
  });
  const [slugTouched, setSlugTouched] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    let active = true;
    companyService
      .getMyPendingInvitations()
      .then((list) => {
        if (active) setPendingInvitations(list);
      })
      .catch(() => {
        if (active) setPendingInvitations([]);
      })
      .finally(() => {
        if (active) setLoadingInvites(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleNameChange = (value) => {
    setForm((prev) => {
      const next = { ...prev, name: value };
      if (!slugTouched) {
        const auto = value
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        next.slug = auto;
      }
      return next;
    });
  };

  const handleCreateCompany = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!form.name.trim()) {
      setError('يرجى إدخال اسم الشركة أو المصنع');
      return;
    }

    const finalSlug =
      form.slug.trim().toLowerCase() || `company-${Date.now().toString(36)}`;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(finalSlug)) {
      setError('المعرف المختصر (Slug) يجب أن يكون بأحرف إنجليزية وأرقام وشرطات فقط');
      return;
    }

    setSubmitting(true);
    try {
      const res = await companyService.createCompany({
        name: form.name.trim(),
        slug: finalSlug,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        originCountry: form.originCountry.trim() || null,
        address: form.address.trim() || null,
      });
      await refreshProfile();

      if (res?.company?.status === 'active') {
        if (res.company.id) {
          setStoredCompanyId(res.company.id);
        }
        navigate('/dashboard', { replace: true });
      } else {
        setSuccessMsg(
          `تم تسجيل طلب تأسيس شركة "${form.name.trim()}" بنجاح! الحساب حالياً بانتظار موافقة وتفعيل إدارة المنصة.`
        );
      }
    } catch (err) {
      setError(err.message || 'تعذر إنشاء الشركة');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptInvite = async (payload) => {
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await companyService.acceptInvitation(payload);
      sessionStorage.removeItem('bshar_pending_invite_token');
      if (res?.company?.id) {
        setStoredCompanyId(res.company.id);
      }
      await refreshProfile();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'تعذر قبول الدعوة');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshActivation = async () => {
    setCheckingStatus(true);
    try {
      const profile = await refreshProfile();
      if (profile?.activeCompany) {
        navigate('/dashboard', { replace: true });
      } else {
        setSuccessMsg('ما زالت حالة الشركة بانتظار التفعيل من إدارة المنصة.');
      }
    } catch (err) {
      setError(err.message || 'تعذر تحديث الحالة');
    } finally {
      setCheckingStatus(false);
    }
  };

  return (
    <div className="onboarding-shell" dir="rtl">
      <div className="onboarding-container">
        <div className="onboarding-topbar">
          <Logo size="md" />
          <div className="ws-header-actions">
            {isPlatformAdmin && (
              <Button variant="primary" onClick={() => navigate('/dashboard/admin')}>
                <Crown size={16} />
                <span>لوحة إدارة المنصة</span>
              </Button>
            )}
            {hasCompany && (
              <Button variant="ghost" onClick={() => navigate('/dashboard')}>
                <ArrowRight size={16} />
                <span>العودة للوحة التحكم</span>
              </Button>
            )}
            <Button variant="ghost" onClick={logout}>
              <LogOut size={16} />
              <span>تسجيل الخروج</span>
            </Button>
          </div>
        </div>

        <div className="ws-header">
          <div>
            <h1 className="ws-title">إعداد مساحة عمل الشركة</h1>
            <p className="ws-subtitle">
              سجّل طلب تأسيس شركتك (يُفعّل من إدارة المنصة بعد الاعتماد/الاشتراك) أو انضم عبر دعوة موثّقة من فريقك
            </p>
          </div>
        </div>

        {error && (
          <Alert variant="danger" className="ws-card">
            {error}
          </Alert>
        )}
        {successMsg && (
          <Alert variant="success" className="ws-card">
            {successMsg}
          </Alert>
        )}

        {inactiveCompanies.length > 0 && (
          <Card className="ws-card">
            <h2 className="ws-section-title">
              <Clock size={20} color="#f59e0b" />
              <span>حالة طلبات شركاتك ({inactiveCompanies.length})</span>
            </h2>
            <div className="ws-alert-list">
              {inactiveCompanies.map((item) => (
                <div
                  key={item.companyId}
                  style={{
                    padding: '1rem',
                    borderRadius: '10px',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                    background: 'rgba(245, 158, 11, 0.08)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{item.company.name}</div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
                      {item.company.status === 'pending'
                        ? 'بانتظار موافقة وتفعيل إدارة المنصة (بعد سداد الاشتراك أو الاعتماد).'
                        : 'تم إيقاف هذه الشركة مؤقتاً من قِبل إدارة المنصة.'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Badge variant={item.company.status === 'pending' ? 'warning' : 'danger'}>
                      {item.company.status === 'pending' ? 'بانتظار التفعيل' : 'موقوفة'}
                    </Badge>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={checkingStatus}
                      onClick={handleRefreshActivation}
                    >
                      <RefreshCw size={15} />
                      <span>تحديث الحالة</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        <div className="ws-grid-2">
          <Card className="ws-card">
            <h2 className="ws-section-title">
              <Building2 size={20} color="#10b981" />
              <span>تأسيس شركة جديدة</span>
            </h2>

            <form onSubmit={handleCreateCompany} className="ws-form-grid">
              <div className="ws-form-full">
                <Input
                  label="اسم الشركة / المصنع *"
                  placeholder="مثال: مصنع الأصالة للأدوية"
                  value={form.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  required
                  disabled={submitting}
                />
              </div>

              <div className="ws-form-full">
                <Input
                  label="المعرف المختصر (Slug بالإنجليزية) *"
                  placeholder="asala-pharma"
                  value={form.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setForm((p) => ({ ...p, slug: e.target.value }));
                  }}
                  helperText="يستخدم لتمييز الشركة بشكل فريد (أحرف إنجليزية صغيرة وأرقام وشرطة)"
                  dir="ltr"
                  disabled={submitting}
                />
              </div>

              <Input
                label="البريد الرسمي للشركة"
                type="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                dir="ltr"
                disabled={submitting}
              />

              <Input
                label="هاتف التواصل"
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                dir="ltr"
                disabled={submitting}
              />

              <Input
                label="بلد المنشأ"
                value={form.originCountry}
                onChange={(e) => setForm((p) => ({ ...p, originCountry: e.target.value }))}
                disabled={submitting}
              />

              <Input
                label="العنوان"
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                disabled={submitting}
              />

              <div className="ws-form-full">
                <Button type="submit" variant="primary" fullWidth loading={submitting}>
                  <CheckCircle2 size={18} />
                  <span>تأسيس الشركة والمتابعة</span>
                </Button>
              </div>
            </form>
          </Card>

          <Card className="ws-card">
            <h2 className="ws-section-title">
              <MailCheck size={20} color="#3b82f6" />
              <span>دعوات الانضمام المتاحة</span>
            </h2>

            {loadingInvites ? (
              <div style={{ padding: '2rem', textAlign: 'center' }}>
                <Spinner size="md" />
              </div>
            ) : pendingInvitations.length > 0 ? (
              <div className="ws-alert-list" style={{ marginBottom: '1.5rem' }}>
                {pendingInvitations.map((inv) => (
                  <div
                    key={inv.invitationId}
                    style={{
                      padding: '1rem',
                      borderRadius: '10px',
                      border: '1px solid var(--glass-border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700 }}>{inv.companyName}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                        الدور المقترح: <Badge variant="info">{inv.role}</Badge>
                      </div>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={submitting}
                      onClick={() => handleAcceptInvite({ invitationId: inv.invitationId })}
                    >
                      قبول الانضمام
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p
                style={{
                  color: 'var(--color-text-secondary)',
                  fontSize: '0.9rem',
                  marginBottom: '1.5rem',
                }}
              >
                لا توجد دعوات معلقة مرتبطة مباشرة ببريدك الإلكتروني ({user?.email}).
              </p>
            )}

            <div
              style={{
                borderTop: '1px solid var(--color-border)',
                paddingTop: '1.25rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
              }}
            >
              <Input
                label="هل لديك رمز دعوة من مسؤول الشركة؟"
                placeholder="أدخل رمز الدعوة السري..."
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                startIcon={<KeyRound size={16} />}
                dir="ltr"
                disabled={submitting}
              />
              <Button
                variant="secondary"
                disabled={!manualToken.trim() || submitting}
                onClick={() => handleAcceptInvite({ inviteToken: manualToken.trim() })}
              >
                تفعيل رمز الدعوة
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
