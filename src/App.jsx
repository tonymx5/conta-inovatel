import React, { useState, useEffect } from 'react';
import Header from './components/Header';
import RestrictedModal from './components/RestrictedModal';
import AuditLogModal from './components/AuditLogModal';
import SecurityReportModal from './components/SecurityReportModal';
import LoginGateModal from './components/LoginGateModal';
import MfaChallengeModal from './components/MfaChallengeModal';
import ConfigModal from './components/ConfigModal';
import BackupModal from './components/BackupModal';
import { FileText, BarChart3, TrendingUp, CreditCard, Users, Settings, Receipt, Calendar } from 'lucide-react';
import { storageService } from './services/storageService';
import { securityService } from './services/securityService';
import { supabase } from './services/supabaseClient';
import { isNetworkAuthError } from './utils/authNetworkUtils';

// Application Modules
import InvoicesModule from './components/InvoicesModule';
import OtherIncomeModule from './components/OtherIncomeModule';
import ProviderDeductionsModule from './components/ProviderDeductionsModule';
import ClientsModule from './components/ClientsModule';
import ExpensesModule from './components/ExpensesModule';
import AnalyticsModule from './components/AnalyticsModule';
import InvestmentsModule from './components/InvestmentsModule';
import AgendaModule from './components/AgendaModule';

const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000; // 10 Minutos
const SESSION_STORAGE_KEY = 'conta_active_session';
const ADMIN_ONLY_TABS = ['agenda', 'other_income', 'provider_deductions', 'expenses', 'analytics', 'investments'];

const getInitialSessionState = () => {
  try {
    const saved = localStorage.getItem(SESSION_STORAGE_KEY);
    if (saved) {
      const { role, lastActivity } = JSON.parse(saved);
      if (Date.now() - lastActivity < INACTIVITY_TIMEOUT_MS) {
        return { locked: false, role };
      }
    }
  } catch (e) {
    console.error('Error reading session state:', e);
  }
  return { locked: true, role: 'operator' };
};

export default function App() {
  const [activeTab, setActiveTab] = useState('invoices');
  const initialSession = getInitialSessionState();
  const [userRole, setUserRole] = useState(initialSession.role);
  const [isSessionLocked, setIsSessionLocked] = useState(initialSession.locked);
  const [showSessionMfaChallenge, setShowSessionMfaChallenge] = useState(false);

  useEffect(() => {
    if (isSessionLocked) {
      storageService.stopPolling();
      storageService.unsubscribeRealtime();
      return;
    }

    let cancelled = false;

    const startCloudSync = async () => {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (cancelled) return;

        // Sin red (PWA reabierta offline con token por renovar): conservar la sesión local y reintentar al volver la conexión
        if (!session && sessionError && isNetworkAuthError(sessionError)) {
          return;
        }

        if (!session) {
          localStorage.removeItem(SESSION_STORAGE_KEY);
          setShowSessionMfaChallenge(false);
          setIsSessionLocked(true);
          setUserRole('operator');
          return;
        }

        if (userRole === 'admin') {
          const mfaState = await securityService.getMfaRequirement();
          if (cancelled) return;
          if (mfaState.mfaRequired) {
            setShowSessionMfaChallenge(true);
            return;
          }
        }

        // Initial silent sync with cloud database (Supabase), Realtime listener, and 30s Polling Heartbeat
        storageService.syncFromSupabase();
        storageService.initRealtimeSubscription();
        storageService.startPolling(30000);
      } catch (err) {
        console.error('Error verifying auth session:', err);
      }
    };

    startCloudSync();

    return () => {
      cancelled = true;
      storageService.stopPolling();
      storageService.unsubscribeRealtime();
    };
  }, [isSessionLocked, userRole]);

  // Timer de Inactividad (10 min sin movimiento -> Log off / Bloqueo)
  useEffect(() => {
    if (isSessionLocked) return;

    const updateActivityTimestamp = () => {
      try {
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
          role: userRole,
          lastActivity: Date.now()
        }));
      } catch (e) {
        console.error('Error updating activity:', e);
      }
    };

    updateActivityTimestamp();

    const activityEvents = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    let lastUpdate = 0;

    const handleUserActivity = () => {
      const now = Date.now();
      if (now - lastUpdate > 4000) { // Actualizar máximo cada 4 segundos
        lastUpdate = now;
        updateActivityTimestamp();
      }
    };

    activityEvents.forEach(evt => window.addEventListener(evt, handleUserActivity, { passive: true }));

    const checkInactivityInterval = setInterval(() => {
      try {
        const saved = localStorage.getItem(SESSION_STORAGE_KEY);
        if (saved) {
          const { lastActivity } = JSON.parse(saved);
          if (Date.now() - lastActivity >= INACTIVITY_TIMEOUT_MS) {
            console.warn('Cierre de sesión por inactividad de 10 minutos.');
            localStorage.removeItem(SESSION_STORAGE_KEY);
            storageService.stopPolling();
            storageService.unsubscribeRealtime();
            Promise.resolve(supabase.auth.signOut()).catch(() => {});
            setIsSessionLocked(true);
            setUserRole('operator');
            setActiveTab(prev => (ADMIN_ONLY_TABS.includes(prev) ? 'invoices' : prev));
            storageService.logAudit('SISTEMA', 'CIERRE_SESION_INACTIVIDAD', 'Sesión cerrada por 10 min de inactividad');
          }
        } else {
          storageService.stopPolling();
          storageService.unsubscribeRealtime();
          setIsSessionLocked(true);
          setUserRole('operator');
          setActiveTab(prev => (ADMIN_ONLY_TABS.includes(prev) ? 'invoices' : prev));
        }
      } catch (e) {
        console.error('Error in inactivity check:', e);
      }
    }, 10000);

    return () => {
      activityEvents.forEach(evt => window.removeEventListener(evt, handleUserActivity));
      clearInterval(checkInactivityInterval);
    };
  }, [isSessionLocked, userRole]);
  // Modals Control
  const [showRestrictedModal, setShowRestrictedModal] = useState(false);
  const [restrictedTargetName, setRestrictedTargetName] = useState('');
  const [pendingTabAfterUnlock, setPendingTabAfterUnlock] = useState(null);

  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);

  const handleRestrictedClick = (moduleName, targetTabId = null) => {
    setRestrictedTargetName(moduleName);
    setPendingTabAfterUnlock(targetTabId);
    setShowRestrictedModal(true);
  };

  const handleUnlockSuccess = () => {
    setUserRole('admin');
    setShowRestrictedModal(false);
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
      role: 'admin',
      lastActivity: Date.now()
    }));
    // Sincronización inmediata al desbloquear perfil
    storageService.syncFromSupabase();
    if (pendingTabAfterUnlock) {
      setActiveTab(pendingTabAfterUnlock);
      setPendingTabAfterUnlock(null);
    }
  };

  const handleLoginSuccess = (role) => {
    setUserRole(role);
    if (role !== 'admin' && ADMIN_ONLY_TABS.includes(activeTab)) {
      setActiveTab('invoices');
    }
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
      role,
      lastActivity: Date.now()
    }));
    // Al desbloquear isSessionLocked, el useEffect autenticado inicia syncFromSupabase + Realtime + Polling
    setIsSessionLocked(false);
  };

  const handleLockSession = () => {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    setShowSessionMfaChallenge(false);
    storageService.stopPolling();
    storageService.unsubscribeRealtime();
    Promise.resolve(supabase.auth.signOut()).catch(() => {});
    setIsSessionLocked(true);
    setUserRole('operator');
    if (ADMIN_ONLY_TABS.includes(activeTab)) {
      setActiveTab('invoices');
    }
  };

  const handleMobileNav = (tabId, label, isRestricted) => {
    if (isRestricted && userRole !== 'admin') {
      handleRestrictedClick(label, tabId);
    } else {
      setActiveTab(tabId);
    }
  };

  return (
    <div style={{ minHeight: '100vh', position: 'relative' }}>
      {/* Login Gatekeeper Lock Modal (Pide contraseña al inicio) */}
      <LoginGateModal
        isOpen={isSessionLocked}
        onLoginSuccess={handleLoginSuccess}
      />

      <MfaChallengeModal
        isOpen={!isSessionLocked && showSessionMfaChallenge}
        onVerified={() => {
          setShowSessionMfaChallenge(false);
          storageService.syncFromSupabase();
          storageService.initRealtimeSubscription();
          storageService.startPolling(30000);
        }}
        onCancel={handleLockSession}
      />

      {/* Main Application Container with blur & opacity when locked */}
      <div 
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          filter: isSessionLocked || showSessionMfaChallenge ? 'blur(14px)' : 'none',
          opacity: isSessionLocked || showSessionMfaChallenge ? 0.18 : 1,
          pointerEvents: isSessionLocked || showSessionMfaChallenge ? 'none' : 'auto',
          userSelect: isSessionLocked || showSessionMfaChallenge ? 'none' : 'auto',
          transition: 'filter 0.4s ease, opacity 0.4s ease'
        }}
      >
        {/* Top Glassmorphic Navigation Header */}
        <Header
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          userRole={userRole}
          onOpenAuditLog={() => setShowAuditModal(true)}
          onOpenSecurityReport={() => setShowSecurityModal(true)}
          onOpenConfig={() => setShowConfigModal(true)}
          onOpenBackup={() => setShowBackupModal(true)}
          onRestrictedClick={(name) => handleRestrictedClick(name)}
          onLock={handleLockSession}
        />

        {/* Main Module Content */}
        <main style={{ flex: 1, padding: '1.25rem', maxWidth: '1440px', margin: '0 auto', width: '100%' }}>
          {activeTab === 'invoices' && <InvoicesModule userRole={userRole} />}
          {activeTab === 'agenda' && userRole === 'admin' && <AgendaModule userRole={userRole} />}
          {activeTab === 'other_income' && userRole === 'admin' && <OtherIncomeModule userRole={userRole} />}
          {activeTab === 'provider_deductions' && userRole === 'admin' && <ProviderDeductionsModule userRole={userRole} />}
          {activeTab === 'clients' && <ClientsModule userRole={userRole} />}
          {activeTab === 'expenses' && userRole === 'admin' && <ExpensesModule userRole={userRole} />}
          {activeTab === 'analytics' && userRole === 'admin' && <AnalyticsModule userRole={userRole} />}
          {activeTab === 'investments' && userRole === 'admin' && <InvestmentsModule userRole={userRole} />}
        </main>

        {/* Mobile Floating Icon-Only Navigation Bar (Solo Iconos Interactivos) */}
        <nav className="mobile-icon-nav mobile-only-flex">
          <button
            className={`mobile-icon-btn ${activeTab === 'invoices' ? 'active' : ''}`}
            onClick={() => handleMobileNav('invoices', 'Facturas', false)}
            aria-label="Facturas"
          >
            <FileText size={22} />
            <span className="tooltip">Facturas</span>
          </button>

          <button
            className={`mobile-icon-btn ${activeTab === 'clients' ? 'active' : ''}`}
            onClick={() => handleMobileNav('clients', 'Clientes', false)}
            aria-label="Clientes"
          >
            <Users size={22} />
            <span className="tooltip">Clientes</span>
          </button>

          {userRole === 'admin' && (
            <button
              className={`mobile-icon-btn ${activeTab === 'agenda' ? 'active' : ''}`}
              onClick={() => handleMobileNav('agenda', 'Agenda', false)}
              aria-label="Agenda"
            >
              <Calendar size={22} />
              <span className="tooltip">Agenda</span>
            </button>
          )}

          {userRole === 'admin' && (
            <button
              className={`mobile-icon-btn ${activeTab === 'provider_deductions' ? 'active' : ''}`}
              onClick={() => handleMobileNav('provider_deductions', 'Fact Prov', false)}
              aria-label="Fact Prov"
            >
              <Receipt size={22} />
              <span className="tooltip">Fact Prov</span>
            </button>
          )}

          <button
            className={`mobile-icon-btn ${activeTab === 'expenses' ? 'active' : ''}`}
            onClick={() => handleMobileNav('expenses', 'Gastos & Bancos', true)}
            aria-label="Gastos"
          >
            <CreditCard size={22} />
            <span className="tooltip">Gastos</span>
          </button>

          <button
            className={`mobile-icon-btn ${activeTab === 'analytics' ? 'active' : ''}`}
            onClick={() => handleMobileNav('analytics', 'Métricas & Analíticas', true)}
            aria-label="Métricas"
          >
            <BarChart3 size={22} />
            <span className="tooltip">Métricas</span>
          </button>

          {userRole === 'admin' && (
            <button
              className={`mobile-icon-btn ${activeTab === 'investments' ? 'active' : ''}`}
              onClick={() => handleMobileNav('investments', 'Inversiones & Bot IA', false)}
              aria-label="IA & Inversiones"
            >
              <TrendingUp size={22} />
              <span className="tooltip">Inversiones</span>
            </button>
          )}

          <button
            className="mobile-icon-btn"
            onClick={() => setShowConfigModal(true)}
            aria-label="Configuración"
          >
            <Settings size={22} />
            <span className="tooltip">Config</span>
          </button>
        </nav>

        {/* Modals */}
        <RestrictedModal
          isOpen={showRestrictedModal}
          onClose={() => setShowRestrictedModal(false)}
          onSuccess={handleUnlockSuccess}
          onMfaAbort={handleLockSession}
          targetModuleName={restrictedTargetName}
        />

        <AuditLogModal
          isOpen={showAuditModal}
          onClose={() => setShowAuditModal(false)}
        />

        <SecurityReportModal
          isOpen={showSecurityModal}
          onClose={() => setShowSecurityModal(false)}
        />

        <ConfigModal
          isOpen={showConfigModal}
          onClose={() => setShowConfigModal(false)}
          userRole={userRole}
        />

        <BackupModal
          isOpen={showBackupModal}
          onClose={() => setShowBackupModal(false)}
          userRole={userRole}
        />
      </div>
    </div>
  );
}
