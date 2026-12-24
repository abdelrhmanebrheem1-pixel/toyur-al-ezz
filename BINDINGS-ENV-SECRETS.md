# Bindings / Environment Variables / Secrets

## Bindings (في `wrangler.toml`)
| الاسم | النوع | الاستخدام |
|---|---|---|
| `DB` | D1 Database | كل بيانات المتجر |
| `MEDIA_KV` | KV Namespace | تخزين الصور (عبر Storage Adapter) |
| `ASSETS` | Workers Assets (مجلد `public/`) | الواجهة الثابتة، الـ Worker يمر عليها أولًا (`run_worker_first`) |

## Environment Variables (غير سرية — `[vars]`)
| الاسم | الافتراضي | الوصف |
|---|---|---|
| `MAX_IMAGE_BYTES` | `2000000` | أقصى حجم للصورة بعد الضغط |
| `MAX_TOTAL_MEDIA_MB` | `800` | سقف إجمالي مساحة الصور |
| `SESSION_DAYS` | `14` | مدة الجلسة (1–60 يومًا) |

## Secrets (`wrangler secret put`)
| الاسم | مطلوب | الوصف |
|---|---|---|
| `ADMIN_SETUP_TOKEN` | نعم | رمز إنشاء المدير الأول (≥16 حرفًا). يُستخدم مرة واحدة فقط من شاشة الإعداد، ولا قيمة له بعد إنشاء المدير. |

## Cron Triggers
`17 3 * * *` — تنظيف الجلسات المنتهية وسجل Rate Limit.
