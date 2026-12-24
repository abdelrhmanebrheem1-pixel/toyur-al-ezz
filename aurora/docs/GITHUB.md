# تعليمات GitHub

1. أنشئ مستودعًا **خاصًا** جديدًا على GitHub (بدون README).
2. من مجلد المشروع:
```bash
git init
git add .
git commit -m "AURORA universal store"
git branch -M main
git remote add origin https://github.com/<حسابك>/<المستودع>.git
git push -u origin main
```
3. تأكد أن `.gitignore` يمنع رفع: `.dev.vars` و`node_modules` و`.wrangler`. **لا ترفع أي سر.**
4. `database_id` و`id` (KV) في `wrangler.toml` معرّفات وليست أسرارًا، لكن يفضّل إبقاء المستودع خاصًا.

## النشر التلقائي من GitHub (اختياري)
Cloudflare Dashboard → Workers & Pages → Create → Import a repository → اختر المستودع.
- Build command: اتركه فارغًا (لا يوجد Build).
- Deploy command: `npx wrangler deploy`
ثم اربط الـ Bindings والأسرار كما في `docs/CLOUDFLARE.md`. (الاتصال بـ GitHub يتم من حسابك مباشرة؛ لا نحتاج أي توكن في الكود.)
