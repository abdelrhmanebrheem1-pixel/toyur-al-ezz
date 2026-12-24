// Storage Adapter مستقل لملفات الوسائط.
// لتغيير طريقة التخزين مستقبلًا (R2 مثلًا) اكتب كلاسًا بنفس الواجهة: put / get / delete ثم عدّل getStorage().
import { fail } from './http.js';

export class KVStorage {
  constructor(kv) { this.kv = kv; this.name = 'kv'; }
  async put(key, bytes, { mime }) { await this.kv.put(key, bytes, { metadata: { mime } }); }
  async get(key) {
    const { value, metadata } = await this.kv.getWithMetadata(key, 'arrayBuffer');
    return value ? { body: value, mime: metadata?.mime || 'application/octet-stream' } : null;
  }
  async delete(key) { await this.kv.delete(key); }
}
export function getStorage(env) {
  if (!env.MEDIA_KV) fail(500, 'تخزين الصور (KV) غير مربوط. راجع إعدادات Bindings.', 'no_storage');
  return new KVStorage(env.MEDIA_KV);
}
