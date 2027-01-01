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
  console.error('❌ Error: Credenciales de Supabase no encontradas.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, activeKey, { auth: { persistSession: false, autoRefreshToken: false } });

const schemaBlueprint = {
  invoices: ['id', 'folio', 'client_name', 'date', 'total', 'status', 'payment_method', 'accounting_month'],
  clients: ['id', 'name', 'rfc', 'created_at'],
  deductibles: ['id', 'provider_name', 'date', 'total'],
  account_deposits: ['id', 'concept', 'amount', 'date'],
  tax_config: ['id', 'isr_estimated_rate'],
  audit_logs: ['id', 'timestamp', 'action'],
  card_expenses: ['id', 'date', 'amount']
};

async function auditDatabase() {
  console.log('\n🔍 AUDITORÍA DE BASE DE DATOS — CONTA INOVATEL');
  let passedAll = true;
  for (const [tableName, cols] of Object.entries(schemaBlueprint)) {
    process.stdout.write(`Checking table "${tableName}"... `);
    const { error } = await supabase.from(tableName).select(cols.join(', ')).limit(1);
    if (error) {
      if (/permission denied|row-level security/i.test(error.message || '')) {
        console.log('✅ OK (Protegida con RLS)');
      } else {
        console.log(`❌ FALLÓ (${error.message})`);
        passedAll = false;
      }
    } else {
      console.log('✅ OK');
    }
  }
  process.exit(passedAll ? 0 : 1);
}

auditDatabase();
