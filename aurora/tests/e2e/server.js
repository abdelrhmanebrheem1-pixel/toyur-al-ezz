// خادم محلي للاختبار الفعلي بالمتصفح: يشغّل الـ Worker الحقيقي فوق D1/KV محاكاة (ذاكرة)
import http from 'node:http';
import { createApp } from '../helpers.js';
import worker from '../../src/index.js';
const port = Number(process.env.PORT || 8799);
const { env } = createApp({ MAX_IMAGE_BYTES: '2000000' });
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  headers.set('cf-connecting-ip', req.socket.remoteAddress === '::1' ? '127.0.0.1' : req.socket.remoteAddress);
  const r = await worker.fetch(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env);
  const out = {}; r.headers.forEach((v, k) => { out[k] = v; }); const sc = r.headers.getSetCookie?.(); if (sc?.length) out['set-cookie'] = sc;
  res.writeHead(r.status, out); res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log('listening', port));
