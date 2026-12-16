# منصة مِصداق — MISDAQ Anti-Counterfeit Verification Platform

منصة متعددة الشركات (Multi-Tenant SaaS) لتوثيق المنتجات، إصدار دفعات الإنتاج، توليد رموز QR مشفرة تشفيرياً، وبوابة تحقق عامة للمستهلكين مع رصد الأنشطة غير المعتادة.

## المعمارية المعتمدة

1. **الواجهة الأمامية (`src/`)**: React 19 + Vite 8 + React Router v7 + Vanilla CSS (تصميم عربي RTL داكن/مضيء مع توليد QR حي عبر `qrcode.react`).
2. **قاعدة البيانات والمصادقة (`supabase/migrations/`)**:
   - Supabase Auth للمصادقة واستعادة كلمة المرور.
   - Supabase PostgreSQL مع فصل الهوية (`users`) عن العضويات (`company_memberships`)، وعزل الشركات عبر RLS وComposite Foreign Keys.
   - حماية الأعمدة الحساسة (`token_hash`, `token_ciphertext`) عبر Column-level `GRANT`s.
3. **العمليات الحساسة (`supabase/functions/`)**:
   - 9 Supabase Edge Functions تشمل التوليد العشوائي 130-bit (`CSPRNG`)، توقيع `HMAC-SHA256` الداعم لتدوير المفاتيح، تشفير الطباعة المؤقت `AES-256-GCM (AAD)` لمدة 24 ساعة ثم المسح (`Purge`)، والتحقق العام مع Rate Limiting موزع في PostgreSQL.
4. **مجلد `backend/` (أرشيف المرحلة الأولى)**:
   - مشروع FastAPI + SQLAlchemy من مرحلة التأسيس الأولى قبل الانتقال إلى Supabase Auth + Edge Functions. يُحتفظ به كمرجع فقط في حال الحاجة مستقبلاً لبناء Worker خلفي لمعالجة دفعات ضخمة (`100k+` وحدة)، ولا يُستخدم كخادم مصادقة/CRUD في الـ MVP الحالي.

---

## التشغيل السريع للمعاينة المحلية (بدون إعداد خادم خارجي)

تعمل المنصة افتراضياً على الوضع التجريبي المحلي المترابط (`VITE_API_MODE=mock` عبر `localStorage`):

```powershell
npm install
npm run dev
```

- بوابة الإدارة: `/login` (بيانات التجربة الافتراضية: `admin@misdaq.com` / `password123`)
- بوابة فحص المستهلك: `/verify` (مثال: `MSDQ-001`، أو أي رمز جديد تقوم بتوليده من صفحة الدفعات / استوديو QR)

---

## التشغيل مع Supabase الفعلي

1. انسخ `.env.example` إلى `.env` وأدخل بيانات مشروعك:

```dotenv
VITE_API_MODE=supabase
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

2. راجع خطوات رفع الهجرات وإعداد الأسرار ونشر Edge Functions في [`supabase/README.md`](supabase/README.md).

---

## أوامر الفحص والبناء

```powershell
npm run lint
npm run build
```
