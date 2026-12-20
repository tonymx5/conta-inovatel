import { isNetworkAuthError, isRateLimitAuthError } from '../src/utils/authNetworkUtils.js';
import {
  sanitizeTotpCode,
  normalizeQrDataUrl,
  shouldRequireMfaChallenge
} from '../src/utils/mfaUtils.js';

function assertEqual(actual, expected, testName) {
  if (actual !== expected) {
    console.error(`❌ [FALLO] ${testName} -> Esperado: ${expected}, Obtenido: ${actual}`);
    process.exit(1);
  }
  console.log(`✅ [ÉXITO] ${testName} -> ${actual}`);
}

console.log('🧪 Iniciando Suite de Pruebas: Clasificación de Errores de Red en Auth...\n');

// Casos positivos de error de red
assertEqual(
  isNetworkAuthError(new TypeError('Failed to fetch')),
  true,
  'Chrome/Edge Failed to fetch'
);
assertEqual(
  isNetworkAuthError(new TypeError('NetworkError when attempting to fetch resource.')),
  true,
  'Firefox NetworkError'
);
assertEqual(
  isNetworkAuthError(new TypeError('Load failed')),
  true,
  'Safari/iOS PWA Load failed'
);
assertEqual(
  isNetworkAuthError({ name: 'AuthRetryableFetchError', status: 0, message: '' }),
  true,
  'Supabase AuthRetryableFetchError'
);
assertEqual(
  isNetworkAuthError({ status: 0, message: 'Unknown fetch status' }),
  true,
  'Error con status HTTP 0'
);
assertEqual(
  isNetworkAuthError({ message: 'network request failed (ERR_NETWORK)' }),
  true,
  'React/Fetch network request failed / ERR_NETWORK'
);

// Casos negativos (credenciales inválidas / rate limit / null)
assertEqual(
  isNetworkAuthError({ name: 'AuthApiError', status: 400, message: 'Invalid login credentials' }),
  false,
  'Credenciales inválidas HTTP 400 NO es error de red'
);
assertEqual(
  isNetworkAuthError({ name: 'AuthApiError', status: 429, message: 'Too many requests' }),
  false,
  'Rate limit HTTP 429 NO es error de red'
);
assertEqual(
  isNetworkAuthError(null),
  false,
  'Error null retorna false'
);

// Clasificación de Rate Limit
assertEqual(
  isRateLimitAuthError({ status: 429, message: 'Too many requests' }),
  true,
  'Detecta HTTP 429 en isRateLimitAuthError'
);
assertEqual(
  isRateLimitAuthError({ status: 400, message: 'Invalid login credentials' }),
  false,
  'Credenciales inválidas NO es rate limit'
);

// Utilidades MFA TOTP (2FA Administrador)
assertEqual(
  sanitizeTotpCode(' 12-34 5678 '),
  '123456',
  'sanitizeTotpCode conserva solo 6 dígitos'
);
assertEqual(
  normalizeQrDataUrl('<svg xmlns="http://www.w3.org/2000/svg"></svg>').startsWith('data:image/svg+xml;charset=utf-8,'),
  true,
  'normalizeQrDataUrl convierte SVG crudo a data URI segura'
);
assertEqual(
  normalizeQrDataUrl('data:image/png;base64,abc123'),
  'data:image/png;base64,abc123',
  'normalizeQrDataUrl preserva data:image/* existente'
);
assertEqual(
  normalizeQrDataUrl('javascript:alert(1)'),
  '',
  'normalizeQrDataUrl bloquea esquemas inseguros (anti-XSS)'
);
assertEqual(
  shouldRequireMfaChallenge(
    { currentLevel: 'aal1', nextLevel: 'aal2' },
    { totp: [{ id: 'f1', status: 'verified' }] }
  ),
  true,
  'shouldRequireMfaChallenge exige reto cuando nextLevel=aal2, currentLevel=aal1 y factor verificado'
);
assertEqual(
  shouldRequireMfaChallenge(
    { currentLevel: 'aal2', nextLevel: 'aal2' },
    { totp: [{ id: 'f1', status: 'verified' }] }
  ),
  false,
  'shouldRequireMfaChallenge NO exige reto cuando ya está en aal2'
);
assertEqual(
  shouldRequireMfaChallenge(
    { currentLevel: 'aal1', nextLevel: 'aal2' },
    { totp: [{ id: 'f1', status: 'unverified' }] }
  ),
  false,
  'shouldRequireMfaChallenge NO exige reto si solo existen factores no verificados'
);

console.log('\n🎉 Todas las pruebas de resiliencia de autenticación y MFA pasaron.');
