import process from 'process';
import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const envPath = ['.env.local', '.env'].map((f) => path.join(ROOT, f)).find((p) => fs.existsSync(p));
const envContent = envPath ? fs.readFileSync(envPath, 'utf8') : '';
const getEnvVar = (name) => {
  if (process.env[name]) return process.env[name];
  const match = envContent.match(new RegExp(`^${name}=(.*)$`, 'm'));
  return match ? match[1].trim().replace(/^["']|["']$/g, '') : null;
};

const supabaseUrl = getEnvVar('VITE_SUPABASE_URL');
const activeKey = getEnvVar('SUPABASE_SERVICE_ROLE_KEY') || getEnvVar('VITE_SUPABASE_ANON_KEY');
if (!supabaseUrl || !activeKey) {
  console.error('❌ Error: Faltan credenciales de Supabase.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, activeKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function runSmoke() {
  console.log('\n🚀 SMOKE TEST — CONTA INOVATEL');
  const checks = ['invoices', 'clients', 'deductibles', 'account_deposits', 'tax_config', 'audit_logs'];
  let failed = 0;
  for (const tbl of checks) {
    const { error } = await supabase.from(tbl).select('id').limit(1);
    const ok = !error || /permission denied|row-level security/i.test(error.message || '');
    console.log(`${ok ? '✅' : '❌'} ${tbl}${error ? ` (${error.message})` : ''}`);
    if (!ok) failed++;
  }
  process.exit(failed > 0 ? 1 : 0);
}

runSmoke();
