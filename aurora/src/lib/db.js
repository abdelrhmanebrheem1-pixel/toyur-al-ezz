// مساعدات D1
export const all = async (stmt) => (await stmt.all()).results || [];
export const first = (stmt) => stmt.first();
export const isUnique = (e, col) => /UNIQUE constraint failed/i.test(e?.message || '') && (!col || (e.message || '').includes(col));
export const isCheck = (e) => /CHECK constraint failed/i.test(e?.message || '');
export const isFk = (e) => /FOREIGN KEY constraint failed/i.test(e?.message || '');
export function placeholders(n) { return Array(n).fill('?').join(','); }
