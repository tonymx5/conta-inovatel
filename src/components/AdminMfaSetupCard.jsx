import React, { useState, useEffect, useCallback } from 'react';
import { ShieldCheck, ShieldAlert, QrCode, Copy, Check, AlertTriangle, Trash2 } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { storageService } from '../services/storageService';
import { normalizeQrDataUrl, sanitizeTotpCode } from '../utils/mfaUtils';

async function purgeUnverifiedTotpFactors() {
  const existing = await supabase.auth.mfa.listFactors();
  const unverified = (existing.data?.all || []).filter(
    (f) => f.factor_type === 'totp' && f.status !== 'verified'
  );
  for (const factor of unverified) {
    await supabase.auth.mfa.unenroll({ factorId: factor.id });
  }
}

export default function AdminMfaSetupCard() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [verifiedFactor, setVerifiedFactor] = useState(null);
  const [aalLevel, setAalLevel] = useState('aal1');
  const [enrollData, setEnrollData] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [confirmUnenroll, setConfirmUnenroll] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadMfaState = useCallback(async () => {
    if (!supabase?.auth?.mfa) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const [factorsRes, aalRes] = await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      ]);

      if (factorsRes.error) {
        setErrorMsg(factorsRes.error.message || 'No se pudo consultar el estado de 2FA.');
      } else {
        const totpFactors = factorsRes.data?.totp || [];
        setVerifiedFactor(totpFactors.find((f) => f.status === 'verified') || null);
      }

      if (!aalRes.error && aalRes.data?.currentLevel) {
        setAalLevel(aalRes.data.currentLevel);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Error consultando verificación en 2 pasos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMfaState();
  }, [loadMfaState]);

  const handleStartEnroll = async () => {
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await purgeUnverifiedTotpFactors();
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Conta Inovatel Admin'
      });
      if (error) throw error;

      setEnrollData({
        factorId: data.id,
        secret: data?.totp?.secret || ''
      });
      setQrDataUrl(normalizeQrDataUrl(data?.totp?.qr_code || ''));
      setVerifyCode('');
    } catch (err) {
      setErrorMsg(err?.message || 'No se pudo iniciar la configuración de 2FA.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelEnroll = async () => {
    if (enrollData?.factorId) {
      setBusy(true);
      try {
        await supabase.auth.mfa.unenroll({ factorId: enrollData.factorId });
      } catch {
        // Ignorar si el factor ya fue purgado
      } finally {
        setBusy(false);
      }
    }
    setEnrollData(null);
    setQrDataUrl('');
    setVerifyCode('');
    setErrorMsg('');
  };

  const handleVerifyEnroll = async (e) => {
    e.preventDefault();
    const cleanCode = sanitizeTotpCode(verifyCode);
    if (cleanCode.length !== 6) {
      setErrorMsg('Ingresa los 6 dígitos generados por tu app autenticadora.');
      return;
    }

    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: enrollData.factorId,
        code: cleanCode
      });
      if (error) throw error;

      setEnrollData(null);
      setQrDataUrl('');
      setVerifyCode('');
      setSuccessMsg('Verificación en 2 pasos (2FA) activada correctamente para Administrador.');
      storageService.logAudit('ADMIN', 'MFA_ACTIVADO', 'Autenticación TOTP (2FA) activada para cuenta Administrador');
      await loadMfaState();
    } catch (err) {
      setErrorMsg(err?.message || 'Código inválido o expirado. Verifica la hora de tu dispositivo.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnenroll = async () => {
    if (!verifiedFactor?.id) return;
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedFactor.id });
      if (error) throw error;

      setConfirmUnenroll(false);
      setVerifiedFactor(null);
      setSuccessMsg('Verificación en 2 pasos desactivada.');
      storageService.logAudit('ADMIN', 'MFA_DESACTIVADO', 'Autenticación TOTP (2FA) desactivada por Administrador');
      await loadMfaState();
    } catch (err) {
      setErrorMsg(
        err?.message || 'No se pudo desactivar 2FA. Cierra sesión e inicia nuevamente con tu código para confirmar.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopySecret = async () => {
    if (!enrollData?.secret) return;
    try {
      await navigator.clipboard.writeText(enrollData.secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      setErrorMsg('No se pudo copiar automáticamente. Selecciona la clave manualmente.');
    }
  };

  return (
    <div
      style={{
        marginTop: '1rem',
        background: 'rgba(15, 23, 42, 0.65)',
        border: verifiedFactor
          ? '1px solid rgba(16, 185, 129, 0.45)'
          : '1px solid rgba(245, 158, 11, 0.35)',
        borderRadius: '16px',
        padding: '1rem'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '12px',
              background: verifiedFactor ? 'rgba(16, 185, 129, 0.18)' : 'rgba(245, 158, 11, 0.16)',
              border: verifiedFactor ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(245, 158, 11, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            {verifiedFactor ? <ShieldCheck size={19} color="#34d399" /> : <ShieldAlert size={19} color="#fbbf24" />}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h5 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '800', color: '#f8fafc' }}>
                Verificación en 2 Pasos (2FA / TOTP)
              </h5>
              {!loading && (
                <span
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: '800',
                    textTransform: 'uppercase',
                    padding: '0.15rem 0.5rem',
                    borderRadius: '9999px',
                    background: verifiedFactor ? 'rgba(16, 185, 129, 0.2)' : 'rgba(245, 158, 11, 0.2)',
                    color: verifiedFactor ? '#6ee7b7' : '#fcd34d',
                    border: verifiedFactor ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(245, 158, 11, 0.4)'
                  }}
                >
                  {verifiedFactor ? `Activo (${aalLevel.toUpperCase()})` : 'Recomendado'}
                </span>
              )}
            </div>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.76rem', color: '#94a3b8' }}>
              {verifiedFactor
                ? 'Tu cuenta de Administrador exige un código temporal de Google Authenticator o Authy al iniciar sesión.'
                : 'Protege el acceso financiero de Edson exigiendo un código de 6 dígitos en app autenticadora (no afecta a Karla).'}
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            background: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#fca5a5',
            padding: '0.6rem 0.8rem',
            borderRadius: '10px',
            fontSize: '0.78rem',
            fontWeight: '600',
            marginBottom: '0.75rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}
        >
          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          style={{
            background: 'rgba(16, 185, 129, 0.15)',
            border: '1px solid rgba(16, 185, 129, 0.4)',
            color: '#6ee7b7',
            padding: '0.6rem 0.8rem',
            borderRadius: '10px',
            fontSize: '0.78rem',
            fontWeight: '600',
            marginBottom: '0.75rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}
        >
          <Check size={15} style={{ flexShrink: 0 }} />
          <span>{successMsg}</span>
        </div>
      )}

      {loading ? (
        <div style={{ fontSize: '0.78rem', color: '#94a3b8', padding: '0.25rem 0' }}>
          Consultando estado de verificación en 2 pasos...
        </div>
      ) : enrollData ? (
        <form onSubmit={handleVerifyEnroll} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '1rem',
              background: 'rgba(30, 41, 59, 0.7)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '14px',
              padding: '0.9rem'
            }}
          >
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="Código QR para app autenticadora"
                style={{
                  width: '156px',
                  height: '156px',
                  borderRadius: '12px',
                  background: '#ffffff',
                  padding: '6px',
                  flexShrink: 0
                }}
              />
            )}
            <div style={{ flex: 1, minWidth: '210px', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <p style={{ margin: 0, fontSize: '0.8rem', fontWeight: '700', color: '#f8fafc' }}>
                1. Escanea el código QR con Google Authenticator, Authy o Microsoft Authenticator.
              </p>
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#94a3b8' }}>
                2. O copia e ingresa esta clave secreta manualmente:
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <code
                  style={{
                    flex: 1,
                    padding: '0.45rem 0.6rem',
                    borderRadius: '8px',
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    color: '#38bdf8',
                    fontFamily: 'monospace',
                    fontSize: '0.76rem',
                    wordBreak: 'break-all'
                  }}
                >
                  {enrollData.secret}
                </code>
                <button
                  type="button"
                  onClick={handleCopySecret}
                  title="Copiar clave secreta"
                  style={{
                    height: '36px',
                    width: '36px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.16)',
                    background: 'rgba(30, 41, 59, 0.9)',
                    color: copiedSecret ? '#34d399' : '#e2e8f0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0
                  }}
                >
                  {copiedSecret ? <Check size={15} /> : <Copy size={15} />}
                </button>
              </div>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.35rem' }}>
              3. Ingresa el código de 6 dígitos generado por tu app para confirmar:
            </label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={verifyCode}
              onChange={(e) => setVerifyCode(sanitizeTotpCode(e.target.value))}
              placeholder="000000"
              disabled={busy}
              style={{
                width: '100%',
                height: '44px',
                borderRadius: '10px',
                border: '1px solid rgba(56, 189, 248, 0.4)',
                background: 'rgba(15, 23, 42, 0.85)',
                color: '#f8fafc',
                textAlign: 'center',
                fontFamily: 'monospace',
                fontSize: '1.2rem',
                fontWeight: '800',
                letterSpacing: '0.35em'
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={handleCancelEnroll}
              disabled={busy}
              style={{
                height: '38px',
                padding: '0 0.9rem',
                borderRadius: '10px',
                border: '1px solid rgba(148, 163, 184, 0.28)',
                background: 'rgba(30, 41, 59, 0.7)',
                color: '#cbd5e1',
                fontSize: '0.8rem',
                fontWeight: '700',
                cursor: busy ? 'not-allowed' : 'pointer'
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || verifyCode.length !== 6}
              style={{
                height: '38px',
                padding: '0 1rem',
                borderRadius: '10px',
                border: 'none',
                background: busy || verifyCode.length !== 6
                  ? 'rgba(16, 185, 129, 0.3)'
                  : 'linear-gradient(135deg, #10b981, #059669)',
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: '800',
                cursor: busy || verifyCode.length !== 6 ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem'
              }}
            >
              <Check size={15} />
              <span>{busy ? 'Verificando...' : 'Verificar y activar 2FA'}</span>
            </button>
          </div>
        </form>
      ) : verifiedFactor ? (
        confirmUnenroll ? (
          <div
            style={{
              background: 'rgba(244, 63, 94, 0.12)',
              border: '1px solid rgba(244, 63, 94, 0.35)',
              borderRadius: '12px',
              padding: '0.8rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem'
            }}
          >
            <p style={{ margin: 0, fontSize: '0.8rem', fontWeight: '700', color: '#fda4af' }}>
              ¿Confirmas desactivar la verificación en 2 pasos de la cuenta Administrador?
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setConfirmUnenroll(false)}
                disabled={busy}
                style={{
                  height: '36px',
                  padding: '0 0.85rem',
                  borderRadius: '8px',
                  border: '1px solid rgba(148, 163, 184, 0.3)',
                  background: 'rgba(15, 23, 42, 0.7)',
                  color: '#cbd5e1',
                  fontSize: '0.78rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Conservar
              </button>
              <button
                type="button"
                onClick={handleUnenroll}
                disabled={busy}
                style={{
                  height: '36px',
                  padding: '0 0.85rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#e11d48',
                  color: '#ffffff',
                  fontSize: '0.78rem',
                  fontWeight: '800',
                  cursor: busy ? 'not-allowed' : 'pointer'
                }}
              >
                {busy ? 'Desactivando...' : 'Sí, desactivar'}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.78rem', color: '#cbd5e1', fontWeight: '600' }}>
              Dispositivo vinculado: <strong style={{ color: '#6ee7b7' }}>{verifiedFactor.friendly_name || 'Autenticador TOTP'}</strong>
            </span>
            <button
              type="button"
              onClick={() => setConfirmUnenroll(true)}
              disabled={busy}
              style={{
                height: '36px',
                padding: '0 0.8rem',
                borderRadius: '10px',
                border: '1px solid rgba(244, 63, 94, 0.35)',
                background: 'rgba(244, 63, 94, 0.12)',
                color: '#fda4af',
                fontSize: '0.78rem',
                fontWeight: '700',
                cursor: busy ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <Trash2 size={14} /> Desactivar 2FA
            </button>
          </div>
        )
      ) : (
        <button
          type="button"
          onClick={handleStartEnroll}
          disabled={busy}
          style={{
            width: '100%',
            minHeight: '42px',
            borderRadius: '12px',
            border: '1px solid rgba(16, 185, 129, 0.45)',
            background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.22), rgba(2, 132, 199, 0.22))',
            color: '#6ee7b7',
            fontSize: '0.84rem',
            fontWeight: '800',
            cursor: busy ? 'wait' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.5rem'
          }}
        >
          <QrCode size={17} />
          <span>{busy ? 'Generando código QR...' : 'Activar verificación en 2 pasos (2FA)'}</span>
        </button>
      )}
    </div>
  );
}
