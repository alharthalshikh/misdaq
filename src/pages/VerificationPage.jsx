import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Keyboard,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  VideoOff,
} from 'lucide-react';
import { API_MODE } from '../api/config';
import { verificationService } from '../api/services/verificationService';
import { Button, Input, Logo, Spinner } from '../components/ui';
import { decodeQrFromImageFile, decodeQrFromVideoFrame } from '../utils/qrDecode';
import { extractVerificationCode } from '../utils/qrUrl';
import './VerificationPage.css';

const AUTO_VERIFY_DEDUP_MS = 2500;
const recentAutoVerifications = new Map();

function verifyProductDeduplicated(code) {
  const now = Date.now();
  for (const [key, entry] of recentAutoVerifications.entries()) {
    if (now - entry.ts > AUTO_VERIFY_DEDUP_MS) {
      recentAutoVerifications.delete(key);
    }
  }
  const existing = recentAutoVerifications.get(code);
  if (existing && now - existing.ts <= AUTO_VERIFY_DEDUP_MS) {
    return existing.promise;
  }
  const promise = verificationService.verifyProduct(code).catch((err) => {
    recentAutoVerifications.delete(code);
    throw err;
  });
  recentAutoVerifications.set(code, { promise, ts: now });
  return promise;
}

export default function VerificationPage() {
  const { code } = useParams();
  const navigate = useNavigate();

  const [inputCode, setInputCode] = useState(code || '');
  const [scanTab, setScanTab] = useState('manual'); // 'manual' | 'camera'
  const [status, setStatus] = useState('idle'); // idle | loading | valid | repeated | expired | revoked | product_inactive | company_suspended | counterfeit
  const [productData, setProductData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Camera scanner state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isDecodingImage, setIsDecodingImage] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const scanRafRef = useRef(null);
  const fileInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const scanCanvasRef = useRef(null);
  const isSubmittingRef = useRef(false);

  const canUseLiveCamera =
    typeof window !== 'undefined' &&
    Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia);

  const stopCameraStream = useCallback(() => {
    if (scanRafRef.current) {
      cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  const handleVerify = useCallback(async (codeToVerify, { forceFresh = false } = {}) => {
    const clean = extractVerificationCode(codeToVerify);
    if (!clean) return;

    if (forceFresh) {
      recentAutoVerifications.delete(clean);
    }

    isSubmittingRef.current = true;
    setStatus('loading');
    setErrorMsg('');
    setProductData(null);

    try {
      const result = await verifyProductDeduplicated(clean);
      setProductData(result);
      const outcome = result?.result || result?.status;

      if (outcome === 'valid' || (result?.status === 'authentic' && outcome !== 'repeated')) {
        setStatus('valid');
      } else if (outcome === 'repeated') {
        setStatus('repeated');
      } else if (outcome === 'expired') {
        setStatus('expired');
      } else if (outcome === 'revoked') {
        setStatus('revoked');
      } else if (outcome === 'product_inactive' || outcome === 'company_suspended') {
        setStatus('product_inactive');
      } else {
        setStatus('counterfeit');
      }
    } catch (err) {
      setErrorMsg(err.message || 'تعذر الاتصال بخدمة التحقق');
      setStatus('idle');
    } finally {
      isSubmittingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (code) {
      stopCameraStream();
      const clean = extractVerificationCode(code);
      setInputCode(clean);
      handleVerify(clean);
    }
  }, [code, handleVerify, stopCameraStream]);

  const processDecodedQrText = useCallback(
    (rawText) => {
      const clean = extractVerificationCode(rawText);
      if (!clean) return false;
      stopCameraStream();
      setCameraError('');
      setInputCode(clean);
      recentAutoVerifications.delete(clean);
      if (clean !== code) {
        navigate(`/verify/${encodeURIComponent(clean)}`);
      } else {
        handleVerify(clean, { forceFresh: true });
      }
      return true;
    },
    [code, handleVerify, navigate, stopCameraStream]
  );

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const clean = extractVerificationCode(inputCode);
    if (!clean) return;
    setInputCode(clean);
    recentAutoVerifications.delete(clean);
    if (clean !== code) {
      navigate(`/verify/${encodeURIComponent(clean)}`);
    } else {
      handleVerify(clean, { forceFresh: true });
    }
  };

  const startLiveCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'الكاميرا المباشرة غير متاحة في هذا المتصفح أو تتطلب HTTPS. استخدم زر «تصوير رمز QR» أدناه.'
      );
      return;
    }

    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraActive(true);

      // Wait for video ref mount & metadata
      setTimeout(() => {
        const video = videoRef.current;
        if (!video || !streamRef.current) return;
        video.srcObject = streamRef.current;
        video.play().catch(() => {});

        const scanTick = () => {
          const v = videoRef.current;
          if (!v || !streamRef.current) return;
          if (!scanCanvasRef.current) {
            scanCanvasRef.current = document.createElement('canvas');
          }
          const decodedText = decodeQrFromVideoFrame(v, scanCanvasRef.current);
          if (decodedText && processDecodedQrText(decodedText)) {
            return;
          }
          scanRafRef.current = requestAnimationFrame(scanTick);
        };
        scanRafRef.current = requestAnimationFrame(scanTick);
      }, 60);
    } catch {
      stopCameraStream();
      setCameraError(
        'تعذّر فتح الكاميرا المباشرة (تحقق من صلاحية الكاميرا أو استخدام HTTPS). يمكنك تصوير الـ QR أو اختيار صورة من المعرض أدناه.'
      );
    }
  };

  const handleImageFileSelect = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError('');
    setIsDecodingImage(true);
    try {
      const decodedText = await decodeQrFromImageFile(file);
      if (decodedText) {
        processDecodedQrText(decodedText);
      } else {
        setCameraError(
          'لم يتم العثور على رمز QR واضح في الصورة. اقترب قليلاً بحيث يظهر كامل المربع الأبيض للـ QR بإضاءة واضحة ثم أعد المحاولة.'
        );
      }
    } catch {
      setCameraError('تعذّر تحليل الصورة. يرجى المحاولة بصورة أخرى أو كتابة الرمز يدوياً.');
    } finally {
      setIsDecodingImage(false);
    }
  };

  const resetScanner = () => {
    stopCameraStream();
    setInputCode('');
    setStatus('idle');
    setProductData(null);
    setErrorMsg('');
    setCameraError('');
    navigate('/verify');
  };

  const formatDate = (val) => {
    if (!val) return 'غير محدد';
    try {
      return new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium' }).format(
        new Date(val)
      );
    } catch {
      return String(val);
    }
  };

  const cardStateClass =
    status === 'valid'
      ? 'state-authentic'
      : status === 'repeated' || status === 'expired'
        ? 'state-warning'
        : status === 'counterfeit' || status === 'revoked' || status === 'product_inactive'
          ? 'state-counterfeit'
          : '';

  const isAuthenticOutcome = status === 'valid' || status === 'repeated';

  return (
    <div className="verification-page" dir="rtl">
      <div className="verification-background">
        <div className="grid-pattern"></div>
      </div>

      <div className="verification-container">
        <div className="verification-header">
          <Logo size="lg" className="verification-logo" />
          <h1 className="verification-main-title">بوابة التحقق من أصالة المنتجات</h1>
        </div>

        <div className={`verification-card ${cardStateClass}`}>
          {status === 'idle' && (
            <div className="state-content fade-in">
              <div className="icon-wrapper idle-icon">
                <QrCode size={56} strokeWidth={1.5} className="text-primary pulse-anim" />
              </div>
              <h2 className="state-title">فحص أمان المنتج</h2>
              <p className="state-desc">
                اختر تصوير رمز الـ QR بكاميرا الجوال أو إدخال الرمز المطبوع يدوياً
              </p>

              <div className="verify-mode-tabs" role="tablist" aria-label="طريقة التحقق">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scanTab === 'camera'}
                  className={`verify-mode-tab ${scanTab === 'camera' ? 'active' : ''}`}
                  onClick={() => {
                    setScanTab('camera');
                    setErrorMsg('');
                  }}
                >
                  <Camera size={16} />
                  <span>مسح / تصوير QR</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scanTab === 'manual'}
                  className={`verify-mode-tab ${scanTab === 'manual' ? 'active' : ''}`}
                  onClick={() => {
                    stopCameraStream();
                    setScanTab('manual');
                    setCameraError('');
                  }}
                >
                  <Keyboard size={16} />
                  <span>كتابة الرمز يدوياً</span>
                </button>
              </div>

              {scanTab === 'camera' ? (
                <div className="verify-camera-panel">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleImageFileSelect}
                    style={{ display: 'none' }}
                  />
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageFileSelect}
                    style={{ display: 'none' }}
                  />

                  {isCameraActive ? (
                    <div className="camera-viewport-wrap">
                      <video
                        ref={videoRef}
                        className="camera-video"
                        playsInline
                        muted
                        autoPlay
                      />
                      <div className="camera-reticle" aria-hidden="true" />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={stopCameraStream}
                        className="camera-stop-btn"
                      >
                        <VideoOff size={16} />
                        <span>إيقاف الكاميرا</span>
                      </Button>
                    </div>
                  ) : (
                    <div className="camera-actions-stack">
                      {canUseLiveCamera && (
                        <Button
                          type="button"
                          variant="primary"
                          size="lg"
                          fullWidth
                          startIcon={<Camera size={20} />}
                          onClick={startLiveCamera}
                        >
                          فتح الكاميرا المباشرة
                        </Button>
                      )}

                      <Button
                        type="button"
                        variant={canUseLiveCamera ? 'secondary' : 'primary'}
                        size="lg"
                        fullWidth
                        loading={isDecodingImage}
                        startIcon={<Camera size={20} />}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        تصوير QR بالكاميرا الآن
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        fullWidth
                        loading={isDecodingImage}
                        startIcon={<ImageIcon size={20} />}
                        onClick={() => galleryInputRef.current?.click()}
                      >
                        اختيار صورة QR من المعرض
                      </Button>

                      {!canUseLiveCamera && (
                        <p className="camera-http-note">
                          يمكنك تصوير الرمز أو اختيار صورة من المعرض مباشرة عبر الواي فاي؛ كما يتفعل البث المباشر تلقائياً عند النشر على HTTPS.
                        </p>
                      )}
                    </div>
                  )}

                  {cameraError && <p className="text-danger verify-inline-error">{cameraError}</p>}
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="verify-form">
                  <Input
                    type="text"
                    placeholder="أدخل رمز التحقق (مثال: MSDQ-...)"
                    value={inputCode}
                    onChange={(e) => setInputCode(e.target.value)}
                    startIcon={<Search size={20} />}
                    className="code-input"
                    required
                    dir="ltr"
                  />
                  {errorMsg && <p className="text-danger">{errorMsg}</p>}
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    startIcon={<ShieldCheck size={20} />}
                    className="verify-btn"
                  >
                    التحقق الآن
                  </Button>
                </form>
              )}

              {API_MODE === 'mock' && (
                <p className="demo-hint">
                  للتجربة: MSDQ-001 (أصلي) | MSDQ-002 (مسح متكرر) | MSDQ-003 (ملغى) | FAKE-123 (غير مسجل)
                </p>
              )}
            </div>
          )}

          {status === 'loading' && (
            <div className="state-content fade-in">
              <Spinner size="lg" />
              <h2 className="state-title loading-text">جاري مطابقة التوقيع الأمني...</h2>
              <p className="state-desc">
                نتحقق الآن من بصمة الرمز المشفرة في السجل الرسمي للشركة المصنّعة
              </p>
            </div>
          )}

          {(isAuthenticOutcome ||
            status === 'expired' ||
            status === 'revoked' ||
            status === 'product_inactive') &&
            productData && (
              <div className="state-content slide-up">
                <div className="icon-wrapper">
                  {status === 'valid' && (
                    <CheckCircle2 size={72} className="text-success success-glow scale-in" />
                  )}
                  {(status === 'repeated' || status === 'expired') && (
                    <AlertTriangle size={72} className="text-warning warning-glow scale-in" />
                  )}
                  {(status === 'revoked' || status === 'product_inactive') && (
                    <ShieldAlert size={72} className="text-danger danger-glow shake-anim" />
                  )}
                </div>

                <h2
                  className={`state-title ${
                    status === 'valid'
                      ? 'text-success'
                      : status === 'repeated' || status === 'expired'
                        ? 'text-warning'
                        : 'text-danger'
                  }`}
                >
                  {status === 'valid' && 'المنتج أصلي وموثّق!'}
                  {status === 'repeated' && 'المنتج مسجل — تم مسح هذا الرمز سابقاً'}
                  {status === 'expired' && 'تنبيه: المنتج مسجل لكن صلاحيته منتهية'}
                  {status === 'revoked' && 'تحذير: هذا الرمز ملغى من الجهة المصنّعة'}
                  {status === 'product_inactive' && 'تنبيه: هذا المنتج لم يعد نشطاً في السجل'}
                </h2>

                {status === 'repeated' && (
                  <div className="repeated-notice">
                    تكرار المسح لا يعني بالضرورة أن المنتج مقلّد (ربما قمتَ بمسحه أو فحصه التاجر قبل البيع)، لكن يرجى التأكد من سلامة الختم الأمني للعبوة إذا كان هذا أول استخدام لك.
                  </div>
                )}

                {status === 'revoked' && (
                  <div className="warning-message">
                    تم إيقاف صلاحية هذا الرمز أو الدفعة المرتبطة به رسمياً من قبل الشركة المصنّعة. يُنصح بعدم استخدام المنتج والتواصل مع خدمة العملاء.
                  </div>
                )}

                <div className="product-details-grid">
                  <div className="detail-item">
                    <span className="detail-label">اسم المنتج</span>
                    <span className="detail-value">{productData.name}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">الفئة</span>
                    <span className="detail-value">{productData.category || 'عام'}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">رقم الدفعة</span>
                    <span className="detail-value" dir="ltr">
                      {productData.batch || 'غير متوفر'}
                    </span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">تاريخ التصنيع / الصلاحية</span>
                    <span className="detail-value">
                      {formatDate(productData.manufacturingDate)}
                      {productData.expiryDate ? ` — ${formatDate(productData.expiryDate)}` : ''}
                    </span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">بلد المنشأ</span>
                    <span className="detail-value">{productData.origin || 'غير محدد'}</span>
                  </div>
                  <div className="detail-item">
                    <span className="detail-label">الجهة المصنّعة</span>
                    <span className="detail-value">{productData.manufacturer || 'مسجل رسمياً'}</span>
                  </div>
                </div>

                <div className="verification-badge">
                  إجمالي عمليات الفحص: {productData.verificationCount || 1} مرة
                  {productData.firstVerifiedAt
                    ? ` (أول تحقق: ${formatDate(productData.firstVerifiedAt)})`
                    : ''}
                </div>

                <div className="action-buttons">
                  <Button variant="primary" fullWidth onClick={resetScanner}>
                    <RefreshCw size={18} />
                    <span>فحص منتج آخر</span>
                  </Button>
                </div>
              </div>
            )}

          {status === 'counterfeit' && (
            <div className="state-content slide-up">
              <div className="icon-wrapper danger-icon">
                <ShieldX size={72} className="text-danger danger-glow shake-anim" />
              </div>
              <h2 className="state-title text-danger">تحذير: رمز غير مسجل!</h2>
              <p className="warning-message">
                لم يتم العثور على أي تطابق لهذا الرمز في قاعدة البيانات الرسمية لدى مِصداق. يرجى التحقق من صحة الرمز المكتوب أو مراجعة نقطة البيع.
              </p>

              <div className="action-buttons">
                <Button variant="primary" fullWidth onClick={resetScanner}>
                  <RefreshCw size={18} />
                  <span>فحص منتج آخر</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <footer className="verification-footer">
        <p>© 2026 منصة مِصداق لحماية المنتجات والعلامات التجارية. جميع الحقوق محفوظة.</p>
      </footer>
    </div>
  );
}
