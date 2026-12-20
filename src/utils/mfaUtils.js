// Utilidades puras para Verificación en 2 Pasos (MFA TOTP) en Conta Inovatel

/**
 * Normaliza el código de 6 dígitos TOTP eliminando caracteres no numéricos.
 */
export function sanitizeTotpCode(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, 6);
}

/**
 * Convierte de forma segura el SVG o Data URL retornado por Supabase Auth
 * en una URL válida para <img src={...} />, evitando dangerouslySetInnerHTML.
 */
export function normalizeQrDataUrl(rawQr) {
  if (typeof rawQr !== 'string') return '';
  const trimmed = rawQr.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  if (trimmed.startsWith('<svg')) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`;
  }
  return '';
}

/**
 * Determina si la sesión actual requiere completar un reto MFA (AAL2).
 * Solo retorna true cuando Supabase indica nextLevel === 'aal2', currentLevel !== 'aal2'
 * y existe al menos un factor TOTP verificado.
 */
export function shouldRequireMfaChallenge(aalData, factorsData) {
  if (!aalData || aalData.nextLevel !== 'aal2' || aalData.currentLevel === 'aal2') {
    return false;
  }
  const totpFactors = Array.isArray(factorsData?.totp) ? factorsData.totp : [];
  return totpFactors.some((factor) => factor?.status === 'verified');
}
