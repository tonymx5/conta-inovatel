import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck, AlertTriangle, LogOut, Lock } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { sanitizeTotpCode } from '../utils/mfaUtils';

export default function MfaChallengeModal({
  isOpen,
  onVerified,
  onCancel,
  cancelLabel = 'Cancelar y cerrar sesión'
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCode('');
      setErrorMsg('');
      setBusy(false);
    }
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanCode = sanitizeTotpCode(code);
    if (cleanCode.length !== 6) {
      setErrorMsg('Ingresa los 6 dígitos de tu aplicación autenticadora.');
      return;
    }

    setBusy(true);
    setErrorMsg('');
    try {
      const { data: factorsData, error: factorsErr } = await supabase.auth.mfa.listFactors();
      if (factorsErr) throw factorsErr;

      const factor = (factorsData?.totp || []).find((f) => f.status === 'verified');
      if (!factor) {
        onVerified?.();
        return;
      }

      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: cleanCode
      });
      if (verifyErr) throw verifyErr;

      setCode('');
      onVerified?.();
    } catch (err) {
      setErrorMsg(err?.message || 'Código incorrecto o expirado. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem',
        backgroundColor: 'rgba(15, 23, 42, 0.84)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '410px',
          background: 'rgba(15, 23, 42, 0.97)',
          border: '1px solid rgba(56, 189, 248, 0.35)',
          borderRadius: '24px',
          padding: '1.75rem',
          boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.65)',
          color: '#f8fafc'
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.85rem',
            paddingBottom: '1rem',
            marginBottom: '1rem',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(2, 132, 199, 0.25))',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Lock size={20} color="#38bdf8" />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: '#f8fafc' }}>
              Verificación en 2 Pasos (2FA)
            </h3>
            <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
              Protección adicional para acceso de Administrador
            </p>
          </div>
        </div>

        <p style={{ fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.5, margin: '0 0 1rem 0' }}>
          Abre tu aplicación autenticadora (Google Authenticator, Authy o Microsoft Authenticator) e ingresa el código temporal de 6 dígitos.
        </p>

        {errorMsg && (
          <div
            style={{
              background: 'rgba(244, 63, 94, 0.14)',
              border: '1px solid rgba(244, 63, 94, 0.38)',
              color: '#fda4af',
              padding: '0.7rem 0.85rem',
              borderRadius: '12px',
              fontSize: '0.8rem',
              fontWeight: '600',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              marginBottom: '1rem'
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(e) => setCode(sanitizeTotpCode(e.target.value))}
            placeholder="000000"
            disabled={busy}
            style={{
              width: '100%',
              height: '52px',
              borderRadius: '14px',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              background: 'rgba(30, 41, 59, 0.85)',
              color: '#f8fafc',
              textAlign: 'center',
              fontFamily: 'monospace',
              fontSize: '1.45rem',
              fontWeight: '800',
              letterSpacing: '0.35em',
              outline: 'none'
            }}
          />

          <button
            type="submit"
            disabled={busy || code.length !== 6}
            style={{
              width: '100%',
              minHeight: '44px',
              borderRadius: '12px',
              border: 'none',
              background: busy || code.length !== 6
                ? 'rgba(56, 189, 248, 0.25)'
                : 'linear-gradient(135deg, #10b981, #059669)',
              color: '#ffffff',
              fontSize: '0.88rem',
              fontWeight: '800',
              cursor: busy || code.length !== 6 ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem'
            }}
          >
            <ShieldCheck size={17} />
            <span>{busy ? 'Validando código...' : 'Confirmar y entrar'}</span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            style={{
              width: '100%',
              minHeight: '42px',
              borderRadius: '12px',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              background: 'rgba(30, 41, 59, 0.65)',
              color: '#cbd5e1',
              fontSize: '0.82rem',
              fontWeight: '700',
              cursor: busy ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem'
            }}
          >
            <LogOut size={15} />
            <span>{cancelLabel}</span>
          </button>
        </form>
      </div>
    </div>,
    document.body
  );
}
