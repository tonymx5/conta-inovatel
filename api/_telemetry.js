import process from 'process';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const COOLDOWN_MS = 5 * 60 * 1000;
const recentAlerts = new Map();

function sanitize(value, maxLen = 1200) {
  if (value == null) return '';
  return String(value)
    .replace(/(sk_(live|test)_[0-9a-zA-Z]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|AIza[0-9A-Za-z_-]{35}|re_[0-9A-Za-z_]{20,}|\b[0-9]{8,10}:AA[0-9A-Za-z_-]{33}\b|ghp_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,}|postgres(ql)?:\/\/[^/\s:@]+:[^@\s/]+@)/g, '[REDACTED]')
    .slice(0, maxLen);
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isThrottled(signature) {
  const now = Date.now();
  const prev = recentAlerts.get(signature) || 0;
  if (now - prev < COOLDOWN_MS) return true;
  recentAlerts.set(signature, now);
  if (recentAlerts.size > 200) {
    recentAlerts.delete(recentAlerts.keys().next().value);
  }
  return false;
}

export async function reportIncident({
  project = 'Conta Inovatel',
  endpoint = 'unknown',
  level = 'ERROR',
  title = 'Incidente Crítico',
  message = '',
  req = null
} = {}) {
  const safeProject = sanitize(project, 80) || 'Conta Inovatel';
  const safeTitle = sanitize(title, 160);
  const safeMsg = sanitize(message, 1200);
  const safeEndpoint = sanitize(endpoint, 160);
  const rawLevel = String(level || 'ERROR').toUpperCase();
  const safeLevel = ['INFO', 'WARN', 'ERROR', 'CRITICAL'].includes(rawLevel) ? rawLevel : 'ERROR';
  const environment = process.env.VERCEL_ENV || process.env.NODE_ENV || 'production';
  const clientIp = req ? String(req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim().slice(0, 64) : 'server';

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (supabaseUrl && supabaseKey) {
    try {
      const supabase = createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      await supabase.from('audit_logs').insert([{
        id: `tel_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        action: `TELEMETRY_${safeLevel}`,
        details: `[${safeEndpoint}] ${safeTitle}: ${safeMsg}`.slice(0, 1000),
        user_role: 'SYSTEM',
        ip: clientIp
      }]);
    } catch {
      // No bloquear respuesta si audit_logs falla
    }
  }

  const sig = `${safeProject}:${environment}:${safeEndpoint}:${safeTitle}`;
  if (isThrottled(sig)) {
    return { ok: true, throttled: true };
  }

  const timestamp = new Date().toISOString();
  let telegramResult = { ok: false, skipped: true };
  let emailResult = { ok: false, skipped: true };

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (botToken && chatId) {
    try {
      const text = [
        `🚨 <b>ALERTA [${escapeHtml(environment.toUpperCase())}]</b>`,
        `<b>Proyecto:</b> ${escapeHtml(safeProject)}`,
        `<b>Origen:</b> <code>${escapeHtml(safeEndpoint)}</code>`,
        `<b>Título:</b> ${escapeHtml(safeTitle)}`,
        safeMsg ? `<pre>${escapeHtml(safeMsg.slice(0, 700))}</pre>` : '',
        `<i>UTC: ${timestamp}</i>`
      ].filter(Boolean).join('\n');

      const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000)
      });
      telegramResult = { ok: resp.ok, status: resp.status };
    } catch (err) {
      telegramResult = { ok: false, error: err.message };
    }
  }

  const resendKey = process.env.RESEND_API_KEY;
  const alertTo = process.env.ALERT_EMAIL_TO;
  const alertFrom = process.env.ALERT_EMAIL_FROM || 'Antigravity Alerts <onboarding@resend.dev>';
  if (resendKey && alertTo) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: alertFrom,
          to: [alertTo],
          subject: `[${environment.toUpperCase()}] 🚨 ${safeProject}: ${safeTitle}`,
          html: `<h3>🚨 ${escapeHtml(safeProject)}</h3><p><b>Origen:</b> ${escapeHtml(safeEndpoint)}<br><b>Título:</b> ${escapeHtml(safeTitle)}</p><pre>${escapeHtml(safeMsg)}</pre><p><small>UTC: ${timestamp}</small></p>`
        }),
        signal: AbortSignal.timeout(8000)
      });
      emailResult = { ok: resp.ok, status: resp.status };
    } catch (err) {
      emailResult = { ok: false, error: err.message };
    }
  }

  return { ok: true, throttled: false, telegramResult, emailResult };
}
