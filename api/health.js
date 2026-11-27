import process from 'process';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from './_rate-limiter.js';
import { reportIncident } from './_telemetry.js';

function isAllowedOrigin(req) {
  const rawOrigin = req.headers.origin || '';
  if (!rawOrigin) return false;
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
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', ['GET', 'HEAD', 'OPTIONS']);
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  }

  const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
  const rateLimit = checkRateLimit(`health:${clientIp}`, { maxRequests: 60, windowMs: 60 * 1000 });
  if (rateLimit.limited) {
    res.setHeader('Retry-After', rateLimit.retryAfter);
    return res.status(429).json({ error: 'Too Many Requests', retryAfter: rateLimit.retryAfter });
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    return res.status(503).json({
      status: 'degraded',
      service: 'conta-inovatel',
      database: 'unconfigured',
      timestamp: new Date().toISOString()
    });
  }

  const startTime = Date.now();
  try {
    const supabase = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { error } = await supabase.from('tax_config').select('id', { count: 'exact', head: true });
    const latencyMs = Date.now() - startTime;

    if (error && !/permission denied|row-level security/i.test(error.message || '')) {
      await reportIncident({
        project: 'Conta Inovatel',
        endpoint: '/api/health',
        level: 'ERROR',
        title: 'Healthcheck DB Degraded',
        message: error.message,
        req
      });
      return res.status(503).json({
        status: 'degraded',
        service: 'conta-inovatel',
        database: 'error',
        latencyMs,
        timestamp: new Date().toISOString()
      });
    }

    if (req.method === 'HEAD') return res.status(200).end();
    return res.status(200).json({
      status: 'ok',
      service: 'conta-inovatel',
      database: 'connected',
      latencyMs,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    await reportIncident({
      project: 'Conta Inovatel',
      endpoint: '/api/health',
      level: 'ERROR',
      title: 'Healthcheck Exception',
      message: err?.message || 'Disconnected',
      req
    });
    return res.status(503).json({
      status: 'degraded',
      service: 'conta-inovatel',
      database: 'disconnected',
      latencyMs,
      timestamp: new Date().toISOString()
    });
  }
}
