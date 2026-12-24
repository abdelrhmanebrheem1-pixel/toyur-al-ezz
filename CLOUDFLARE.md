# نشر متجر طيور العز على Cloudflare

المتطلبات: حساب Cloudflare مجاني، Node.js 20+.

```bash
npm install
npx wrangler login

# 1) قاعدة البيانات
npx wrangler d1 create aurora-db
#   انسخ database_id الناتج إلى wrangler.toml (قسم d1_databases)

# 2) تخزين الصور
npx wrangler kv namespace create MEDIA_KV
#   انسخ id الناتج إلى wrangler.toml (قسم kv_namespaces)

# 3) تطبيق الـ Migrations على قاعدة الإنتاج
npx wrangler d1 migrations apply aurora-db --remote

# 4) السر الوحيد المطلوب (16 حرفًا على الأقل، عشوائي وطويل)
npx wrangler secret put ADMIN_SETUP_TOKEN

# 5) النشر
npx wrangler deploy
```
اسم Worker المقترح: `toyur-al-ezz-store`. بعد النشر يظهر رابط `*.workers.dev`. لا تنفّذ إنشاء D1 أو KV مرة ثانية إذا كانت الموارد موجودة بالفعل؛ استخدم معرّفاتها الحالية بدلًا من ذلك. افتح `/admin/` وأكمل الإعداد الأول. لربط نطاقك: Workers & Pages → الـ Worker → Settings → Domains & Routes.

## ملاحظات
- كل **Migration جديدة** تضعها في `migrations/` بأرقام متتابعة ثم أعد تنفيذ الأمر في الخطوة 3.
- لا تحذف المدير: لإعادة تعيين كلمة المرور نفّذ `npx wrangler d1 execute aurora-db --remote --command "DELETE FROM admin_users"` ثم أعد الإعداد الأول بالسر.
- المهام المجدولة (Cron يوميًا 03:17 UTC) تنظّف الجلسات المنتهية وسجل Rate Limit.
- راقب الاستهلاك المجاني: D1 (قراءات/كتابات الصفوف) وKV (1000 كتابة/يوم) وWorkers (100,000 طلب/يوم).
