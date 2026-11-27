import process from 'process';
import { checkRateLimit } from './_rate-limiter.js';
import { reportIncident } from './_telemetry.js';

function isAllowedOrigin(req) {
  const rawOrigin = req.headers.origin || req.headers.referer || '';
  if (!rawOrigin) {
    return process.env.NODE_ENV !== 'production';
  }
  try {
    const parsed = new URL(rawOrigin);
    const host = parsed.hostname.toLowerCase();
    if (process.env.NODE_ENV !== 'production' && (host === 'localhost' || host === '127.0.0.1')) return true;
    if (parsed.protocol !== 'https:') return false;
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().split(':')[0].toLowerCase();
    if (reqHost && host === reqHost) return true;
    if (host.endsWith('.inovatel.mx') || host === 'inovatel.mx') return true;
    const extra = String(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return extra.includes(host);
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin && isAllowedOrigin(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'Forbidden Origin' });

  const clientIp = String(req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
  const rl = checkRateLimit(`telemetry:${clientIp}`, { maxRequests: 15, windowMs: 60 * 1000 });
  if (rl.limited) {
    res.setHeader('Retry-After', rl.retryAfter);
    return res.status(429).json({ error: 'Too Many Requests' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
  }

  if (!body || !body.title) {
    return res.status(400).json({ error: 'Missing title' });
  }

  const result = await reportIncident({
    project: 'Conta Inovatel',
    endpoint: body.endpoint || 'client-ui',
    level: body.level || 'ERROR',
    title: body.title,
    message: body.message || '',
    req
  });

  return res.status(200).json({ ok: true, throttled: Boolean(result.throttled) });
}
