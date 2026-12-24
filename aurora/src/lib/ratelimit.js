// Rate Limiting (نافذة ثابتة) على D1
import { fail, clientIp } from './http.js';
export async function rateLimit(env, request, bucket, limit, windowSec, extra = '') {
  const window = Math.floor(Date.now() / 1000 / windowSec);
  const key = `${bucket}:${clientIp(request)}${extra ? ':' + extra : ''}`.slice(0, 200);
  const row = await env.DB.prepare(
    'INSERT INTO rate_limits(key, window, count) VALUES(?1, ?2, 1) ON CONFLICT(key, window) DO UPDATE SET count = count + 1 RETURNING count'
  ).bind(key, window).first();
  if (row && row.count > limit) fail(429, 'محاولات كثيرة. يرجى الانتظار قليلًا ثم المحاولة مرة أخرى.', 'rate_limited');
}
