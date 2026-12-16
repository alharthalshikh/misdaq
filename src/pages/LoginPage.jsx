import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { API_MODE } from '../api/config';
import { authService } from '../api/services/authService';
import { companyService } from '../api/services/companyService';
import { Alert, Button, Card, Input, Logo } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './LoginPage.css';

export default function LoginPage() {
  const { isAuthenticated, hasCompany, isPlatformAdmin, login, register, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'reset'
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const inviteFromUrl = searchParams.get('invite');

  useEffect(() => {
    if (inviteFromUrl) {
      sessionStorage.setItem('bshar_pending_invite_token', inviteFromUrl);
    }
  }, [inviteFromUrl]);

  const tryConsumePendingInvite = async () => {
    const pendingToken = sessionStorage.getItem('bshar_pending_invite_token');
    if (!pendingToken) return false;
    try {
      await companyService.acceptInvitation({ inviteToken: pendingToken });
      sessionStorage.removeItem('bshar_pending_invite_token');
      await refreshProfile();
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    let cancelled = false;
    const handleAuthenticatedRedirect = async () => {
      if (!isAuthenticated) return;
      const pendingToken = sessionStorage.getItem('bshar_pending_invite_token');
      if (pendingToken) {
        try {
          await companyService.acceptInvitation({ inviteToken: pendingToken });
          sessionStorage.removeItem('bshar_pending_invite_token');
          await refreshProfile();
          if (!cancelled) {
            navigate('/dashboard', { replace: true });
          }
          return;
        } catch (err) {
          sessionStorage.removeItem('bshar_pending_invite_token');
          if (!cancelled) {
            setError(err?.message || 'تعذر قبول الدعوة بالحساب المسجّل حالياً؛ تأكد من مطابقة البريد الإلكتروني.');
          }
        }
      }
      if (cancelled) return;
      const from = location.state?.from;
      if (from && from !== '/login') {
        navigate(from, { replace: true });
      } else if (!hasCompany && isPlatformAdmin) {
        navigate('/dashboard/admin', { replace: true });
      } else if (!hasCompany) {
        navigate('/onboarding', { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    };
    handleAuthenticatedRedirect();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, hasCompany, isPlatformAdmin, navigate, location, refreshProfile]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    if (!email.trim()) {
      setError('يرجى إدخال البريد الإلكتروني');
      return;
    }

    if (mode === 'reset') {
      setIsLoading(true);
      try {
        const res = await authService.resetPassword(email);
        setInfoMessage(res.message);
      } catch (err) {
        setError(err.message || 'تعذر إرسال رابط الاستعادة');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (!password) {
      setError('يرجى إدخال كلمة المرور');
      return;
    }

    if (mode === 'register' && !fullName.trim()) {
      setError('يرجى إدخال الاسم الكامل');
      return;
    }

    setIsLoading(true);
    try {
      if (mode === 'login') {
        const res = await login({ email, password });
        const accepted = await tryConsumePendingInvite();
        if (accepted || res.hasCompany) {
          const from = location.state?.from || '/dashboard';
          navigate(from, { replace: true });
        } else if (res.isPlatformAdmin) {
          navigate('/dashboard/admin', { replace: true });
        } else {
          navigate('/onboarding', { replace: true });
        }
      } else {
        const res = await register({ fullName, email, password });
        if (res.requiresEmailConfirmation) {
          setInfoMessage(
            `تم إنشاء الحساب بنجاح! يرجى تأكيد بريدك الإلكتروني (${res.email}) ثم تسجيل الدخول.`
          );
          setMode('login');
          return;
        }
        const accepted = await tryConsumePendingInvite();
        if (accepted || res.hasCompany) {
          navigate('/dashboard', { replace: true });
        } else if (res.isPlatformAdmin) {
          navigate('/dashboard/admin', { replace: true });
        } else {
          navigate('/onboarding', { replace: true });
        }
      }
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء المصادقة');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-page" dir="rtl">
      <div className="login-form-container">
        <Card className="login-card">
          <div className="login-header">
            <Logo size="lg" className="login-logo" />
            <h1 className="login-title">
              {mode === 'login'
                ? 'مرحباً بك مجدداً'
                : mode === 'register'
                  ? 'إنشاء حساب جديد'
                  : 'استعادة كلمة المرور'}
            </h1>
            <p className="login-subtitle">
              {inviteFromUrl
                ? 'سجّل الدخول أو أنشئ حسابك لقبول دعوة الانضمام للشركة'
                : 'سجل الدخول للمتابعة إلى لوحة تحكم مِصداق'}
            </p>
          </div>

          {mode !== 'reset' && (
            <div className="auth-tabs">
              <button
                type="button"
                className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setMode('login');
                  setError('');
                  setInfoMessage('');
                }}
              >
                تسجيل الدخول
              </button>
              <button
                type="button"
                className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
                onClick={() => {
                  setMode('register');
                  setError('');
                  setInfoMessage('');
                }}
              >
                حساب جديد
              </button>
            </div>
          )}

          {inviteFromUrl && !error && !infoMessage && (
            <Alert variant="info" className="login-alert">
              لديك دعوة للانضمام إلى شركة — سجّل الدخول أو اختر <strong>حساب جديد</strong> بنفس البريد الإلكتروني المدعو لتفعيل عضويتك تلقائياً.
            </Alert>
          )}
          {error && (
            <Alert variant="danger" className="login-alert">
              {error}
            </Alert>
          )}
          {infoMessage && (
            <Alert variant="success" className="login-alert">
              {infoMessage}
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="login-form">
            {mode === 'register' && (
              <Input
                label="الاسم الكامل"
                type="text"
                placeholder="مثال: أحمد العتيبي"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                startIcon={<User size={18} />}
                required
                disabled={isLoading}
              />
            )}

            <Input
              label="البريد الإلكتروني"
              type="email"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              startIcon={<Mail size={18} />}
              required
              disabled={isLoading}
              dir="ltr"
            />

            {mode !== 'reset' && (
              <Input
                label="كلمة المرور"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                startIcon={<Lock size={18} />}
                required
                disabled={isLoading}
                dir="ltr"
              />
            )}

            <div className="auth-links-row">
              {mode === 'login' ? (
                <button
                  type="button"
                  className="auth-text-link"
                  onClick={() => {
                    setMode('reset');
                    setError('');
                    setInfoMessage('');
                  }}
                >
                  نسيت كلمة المرور؟
                </button>
              ) : (
                <button
                  type="button"
                  className="auth-text-link"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfoMessage('');
                  }}
                >
                  العودة لتسجيل الدخول
                </button>
              )}

              <button
                type="button"
                className="auth-text-link"
                onClick={() => navigate('/verify')}
              >
                بوابة فحص المستهلك ←
              </button>
            </div>

            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={isLoading}
              className="login-submit-btn"
            >
              {mode === 'login'
                ? 'تسجيل الدخول'
                : mode === 'register'
                  ? 'إنشاء الحساب'
                  : 'إرسال رابط الاستعادة'}
            </Button>
          </form>

          {API_MODE === 'mock' && mode === 'login' && (
            <div className="login-demo-hint">
              <div>Demo Mode: admin@misdaq.com / password123</div>
              <button
                type="button"
                className="auth-text-link"
                style={{ marginTop: '6px' }}
                onClick={() => {
                  setEmail('admin@misdaq.com');
                  setPassword('password123');
                }}
              >
                تعبئة بيانات التجربة تلقائياً
              </button>
            </div>
          )}
        </Card>
      </div>

      <div className="login-illustration-container">
        <div className="illustration-content">
          <div className="illustration-graphic">
            <ShieldCheck size={140} strokeWidth={1} className="shield-icon" />
            <div className="animated-particles">
              <span className="particle p1"></span>
              <span className="particle p2"></span>
              <span className="particle p3"></span>
              <span className="particle p4"></span>
              <span className="particle p5"></span>
            </div>
          </div>
          <h2 className="illustration-title">مِصداق — MISDAQ</h2>
          <p className="illustration-tagline">نظام توثيق المنتجات ومكافحة التزوير</p>
        </div>
        <div className="illustration-overlay-pattern"></div>
      </div>
    </div>
  );
}
