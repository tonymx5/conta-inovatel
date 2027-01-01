import React, { useState, useEffect, useMemo } from 'react';
import { FileText, Plus, Trash2, Edit3, CheckCircle, Clock, Calculator, Calendar, RotateCcw, Layers, Percent, Receipt, TrendingUp, Tag, Landmark, ChevronDown, ChevronUp, UploadCloud, RefreshCw, DollarSign, ArrowRightCircle, Ban } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { storageService } from '../services/storageService';
import { ocrService } from '../services/ocrService';
import { formatDate, formatShortDate, MONTH_NAMES, SHORT_MONTH_NAMES } from '../utils/dateFormatter';
import { formatFolio } from '../utils/folioFormatter';
import {
  getInvoiceFinancials,
  getInvoiceEffectivePeriod,
  getRolloverPromptData,
  getNextMonthKey,
  normalizePaymentMethod
} from '../utils/invoicePaymentUtils';
import { buildMonthlyProviderAndIncomeSummary } from '../utils/monthlyForecastUtils';
import { useIsMobile } from '../hooks/useIsMobile';

export default function InvoicesModule({ userRole }) {
  const isMobile = useIsMobile();
  const [expandedInvoiceId, setExpandedInvoiceId] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [clients, setClients] = useState([]);
  const [deductibles, setDeductibles] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [otherExpenses, setOtherExpenses] = useState([]);
  const [taxConfig, setTaxConfig] = useState({ isrEstimatedRate: 2.5 });

  // Modal Otros Gastos State
  const [showOtherExpenseModal, setShowOtherExpenseModal] = useState(false);
  const [editingOtherExpenseId, setEditingOtherExpenseId] = useState(null);
  const [otherExpenseFormData, setOtherExpenseFormData] = useState({
    concept: '',
    amount: '',
    date: new Date().toISOString().split('T')[0]
  });

  // Modal Deposit State
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [editingDepositId, setEditingDepositId] = useState(null);
  const [depositFormData, setDepositFormData] = useState({
    concept: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    bankName: 'Santander',
    reference: '',
    appliesEquipmentExpense: false,
    equipmentExpense: '',
    equipmentProvider: ''
  });

  // Modal Pop-up Confirmación de Estado / Abonos de Factura (PAGADA / PARCIAL / PENDIENTE)
  const [statusConfirmModal, setStatusConfirmModal] = useState({
    isOpen: false,
    invoice: null,
    targetStatus: 'PAGADA',
    paymentAddition: ''
  });

  // Real dynamic current system date (local)
  const now = new Date();
  const currentMonthStr = String(now.getMonth() + 1).padStart(2, '0');
  const currentYearStr = String(now.getFullYear());
  const todayLocalKey = `${currentYearStr}-${currentMonthStr}-${String(now.getDate()).padStart(2, '0')}`;
  const rolloverDismissStorageKey = `conta_rollover_dismissed_${todayLocalKey}`;

  // Período activo inteligente: si el mes actual aún no tiene registros, abre por defecto el mes previo con datos
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const invs = storageService.getInvoices();
    const hasCurrentMonth = invs.some(i => getInvoiceEffectivePeriod(i).key === `${currentYearStr}-${currentMonthStr}`);
    if (!hasCurrentMonth) {
      const prevMonthNum = now.getMonth();
      if (prevMonthNum >= 1) {
        const prevMonthStr = String(prevMonthNum).padStart(2, '0');
        const hasPrevMonth = invs.some(i => getInvoiceEffectivePeriod(i).key === `${currentYearStr}-${prevMonthStr}`);
        if (hasPrevMonth) return prevMonthStr;
      }
    }
    return currentMonthStr;
  });
  const [selectedYear, setSelectedYear] = useState(currentYearStr);

  // Estado de tarjeta flotante de recorrido mensual (fin de mes / atrasadas)
  const [isRolloverDismissed, setIsRolloverDismissed] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(rolloverDismissStorageKey) === '1';
    } catch {
      return false;
    }
  });
  const [selectedRolloverIds, setSelectedRolloverIds] = useState([]);
  const [isRollingOver, setIsRollingOver] = useState(false);

  // Form State (comienza siempre completamente limpio)
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [isScanningXml, setIsScanningXml] = useState(false);
  const [formData, setFormData] = useState({
    folio: '',
    clientName: '',
    rfc: '',
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'PUE',
    accountingMonth: null,
    isMixedTax: false,
    subtotal: '',
    discount: '',
    subtotal8: '',
    subtotal16: '',
    ivaRate: 8,
    ivaTotal: '',
    appliesIsr: true,
    isrRate: 1.25,
    status: 'PAGADA',
    hasPartialPayment: false,
    paidAmount: '',
    fileName: '',
    uuid: ''
  });

  // Estado de Sincronización en Tiempo Real
  const [lastSyncTime, setLastSyncTime] = useState(storageService.getLastSyncTime() || '');
  const [showSyncBadge, setShowSyncBadge] = useState(false);
  const [isSyncingManual, setIsSyncingManual] = useState(false);

  useEffect(() => {
    loadData();
    // Re-sincronizar con Supabase al abrir el módulo y asegurar recarga inmediata
    storageService.syncFromSupabase().then(() => {
      loadData();
    }).catch(err => {
      console.warn('Sync on mount warning:', err);
    });

    let toastTimeout = null;
    const handleSync = (e) => {
      loadData();
      const timeStr = e?.detail?.timeStr || storageService.getLastSyncTime();
      if (timeStr) {
        setLastSyncTime(timeStr);
        setShowSyncBadge(true);
        if (toastTimeout) clearTimeout(toastTimeout);
        toastTimeout = setTimeout(() => {
          setShowSyncBadge(false);
        }, 3000); // Visible durante 3 segundos
      }
    };

    window.addEventListener('conta_data_synced', handleSync);
    return () => {
      window.removeEventListener('conta_data_synced', handleSync);
      if (toastTimeout) clearTimeout(toastTimeout);
    };
  }, []);

  const loadData = () => {
    setInvoices(storageService.getInvoices());
    setClients(storageService.getClients());
    setDeductibles(storageService.getDeductibles());
    setDeposits(storageService.getAccountDeposits ? storageService.getAccountDeposits() : []);
    setOtherExpenses(storageService.getOtherExpenses ? storageService.getOtherExpenses() : []);
    setTaxConfig(storageService.getTaxConfig());
  };

  const handleManualRefresh = async () => {
    setIsSyncingManual(true);
    try {
      await storageService.syncFromSupabase();
      loadData();
      const timeStr = storageService.getLastSyncTime();
      if (timeStr) {
        setLastSyncTime(timeStr);
        setShowSyncBadge(true);
        setTimeout(() => setShowSyncBadge(false), 3000);
      }
    } catch (e) {
      console.error('Error in manual refresh:', e);
    } finally {
      setIsSyncingManual(false);
    }
  };

  const handleXmlUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanningXml(true);

    try {
      const xmlText = await file.text();
      const result = ocrService.parseXmlEmittedInvoice(xmlText);

      if (!result.success) {
        alert(result.error || 'Error al procesar el archivo XML.');
        setIsScanningXml(false);
        e.target.value = '';
        return;
      }

      // Check if folio or UUID already exists
      const existingInv = invoices.find(inv => 
        (inv.folio && formatFolio(inv.folio) === formatFolio(result.folio)) ||
        (result.uuid && inv.uuid && inv.uuid.toLowerCase() === result.uuid.toLowerCase())
      );

      if (existingInv) {
        const confirmOverwrite = window.confirm(
          `⚠️ La factura con folio "${formatFolio(result.folio)}" ya está registrada en el sistema.\n¿Deseas abrirla en el formulario para editarla/actualizarla?`
        );
        if (!confirmOverwrite) {
          setIsScanningXml(false);
          e.target.value = '';
          return;
        }
        setEditingId(existingInv.id);
      } else {
        setEditingId(null);
      }

      // Match client with existing catalogue
      const matchedClient = clients.find(c => 
        (c.rfc && result.rfc && c.rfc.toUpperCase().trim() === result.rfc.toUpperCase().trim()) ||
        (c.name && result.clientName && c.name.trim().toLowerCase() === result.clientName.trim().toLowerCase())
      );

      const clientName = matchedClient ? matchedClient.name : result.clientName;
      const rfc = matchedClient ? matchedClient.rfc : result.rfc;
      const appliesIsr = matchedClient ? matchedClient.appliesIsr : result.appliesIsr;
      const isrRate = matchedClient ? (matchedClient.appliesIsr ? 1.25 : 0) : result.isrRate;

      // Status is set to 'PENDIENTE' by default as required
      setFormData({
        folio: formatFolio(result.folio),
        clientName,
        rfc,
        date: result.date || new Date().toISOString().split('T')[0],
        paymentMethod: normalizePaymentMethod(result.paymentMethod),
        accountingMonth: existingInv?.accountingMonth || null,
        isMixedTax: result.isMixedTax,
        subtotal: result.subtotal ? result.subtotal.toString() : '',
        discount: result.discount ? result.discount.toString() : '',
        subtotal8: result.subtotal8 ? result.subtotal8.toString() : '',
        subtotal16: result.subtotal16 ? result.subtotal16.toString() : '',
        ivaRate: result.ivaRate || 8,
        ivaTotal: result.ivaTotal ? result.ivaTotal.toString() : '',
        appliesIsr,
        isrRate: isrRate || 1.25,
        status: 'PAGADA',
        hasPartialPayment: false,
        paidAmount: '',
        fileName: file.name,
        uuid: result.uuid || ''
      });

      // Synchronize period selector if needed
      if (result.date) {
        const [invYear, invMonth] = result.date.split('-');
        if (selectedMonth !== 'ALL' && selectedMonth !== invMonth) {
          setSelectedMonth(invMonth);
        }
        if (selectedYear !== 'ALL' && selectedYear !== invYear) {
          setSelectedYear(invYear);
        }
      }

      setShowModal(true);
    } catch (err) {
      console.error('Error al procesar XML de factura emitidas:', err);
      alert('Ocurrió un error al leer el archivo XML.');
    } finally {
      setIsScanningXml(false);
      e.target.value = '';
    }
  };

  const handleClientSelect = (clientName) => {
    const selected = clients.find(c => c.name === clientName);
    if (selected) {
      setFormData(prev => ({
        ...prev,
        clientName: selected.name,
        rfc: selected.rfc,
        appliesIsr: selected.appliesIsr,
        isrRate: selected.appliesIsr ? 1.25 : 0
      }));
    } else {
      setFormData(prev => ({ ...prev, clientName }));
    }
  };

  // Recalculate single rate tax values with discount
  const recalculateSingleTax = (subVal, discVal, rateVal) => {
    const sub = parseFloat(subVal) || 0;
    const disc = parseFloat(discVal) || 0;
    const baseNeta = Math.max(0, sub - disc);
    const rate = parseFloat(rateVal) || 8;
    const iva = (baseNeta * (rate / 100)).toFixed(2);

    return {
      subtotal: subVal,
      discount: discVal,
      ivaTotal: iva
    };
  };

  // Subtotal Input Change
  const handleSubtotalChange = (val) => {
    const updated = recalculateSingleTax(val, formData.discount, formData.ivaRate);
    setFormData(prev => ({
      ...prev,
      ...updated,
      subtotal8: prev.ivaRate === 8 ? val : '',
      subtotal16: prev.ivaRate === 16 ? val : ''
    }));
  };

  // Discount Input Change
  const handleDiscountChange = (val) => {
    const updated = recalculateSingleTax(formData.subtotal, val, formData.ivaRate);
    setFormData(prev => ({
      ...prev,
      ...updated
    }));
  };

  // Iva Rate Change (8% vs 16%)
  const handleIvaRateChange = (newRate) => {
    const r = parseFloat(newRate) || 8;
    setFormData(prev => {
      const updated = recalculateSingleTax(prev.subtotal, prev.discount, r);
      return {
        ...prev,
        ivaRate: r,
        ...updated,
        subtotal8: r === 8 ? prev.subtotal : '',
        subtotal16: r === 16 ? prev.subtotal : ''
      };
    });
  };

  // Mixed Rate Subtotal Changes
  const handleSubtotal8Change = (val) => {
    const s8 = parseFloat(val) || 0;
    const s16 = parseFloat(formData.subtotal16) || 0;
    const totalSub = s8 + s16;
    
    // Proportional or direct mixed tax
    const iva8 = s8 * 0.08;
    const iva16 = s16 * 0.16;
    const totalIva = (iva8 + iva16).toFixed(2);

    setFormData(prev => ({
      ...prev,
      subtotal8: val,
      subtotal: totalSub > 0 ? totalSub.toFixed(2) : '',
      ivaTotal: totalIva
    }));
  };

  const handleSubtotal16Change = (val) => {
    const s8 = parseFloat(formData.subtotal8) || 0;
    const s16 = parseFloat(val) || 0;
    const totalSub = s8 + s16;
    const iva8 = s8 * 0.08;
    const iva16 = s16 * 0.16;
    const totalIva = (iva8 + iva16).toFixed(2);

    setFormData(prev => ({
      ...prev,
      subtotal16: val,
      subtotal: totalSub > 0 ? totalSub.toFixed(2) : '',
      ivaTotal: totalIva
    }));
  };

  const toggleMixedTaxMode = (isMixed) => {
    if (isMixed) {
      const currentSub = parseFloat(formData.subtotal) || 0;
      const s8 = formData.subtotal8 || (currentSub > 0 && formData.ivaRate === 8 ? currentSub.toString() : '');
      const s16 = formData.subtotal16 || (currentSub > 0 && formData.ivaRate === 16 ? currentSub.toString() : '');
      const iva8 = (parseFloat(s8) || 0) * 0.08;
      const iva16 = (parseFloat(s16) || 0) * 0.16;

      setFormData(prev => ({
        ...prev,
        isMixedTax: true,
        subtotal8: s8,
        subtotal16: s16,
        subtotal: currentSub > 0 ? currentSub.toString() : '',
        ivaTotal: (iva8 + iva16).toFixed(2)
      }));
    } else {
      const updated = recalculateSingleTax(formData.subtotal, formData.discount, formData.ivaRate || 8);
      setFormData(prev => ({
        ...prev,
        isMixedTax: false,
        ...updated
      }));
    }
  };

  // Base neta imponible helper
  const getBaseNeta = (sub, disc) => {
    const s = parseFloat(sub) || 0;
    const d = parseFloat(disc) || 0;
    return Math.max(0, s - d);
  };

  const calculateIsrRetained = (subtotal, discount, appliesIsr) => {
    if (!appliesIsr) return 0.0;
    const baseNeta = getBaseNeta(subtotal, discount);
    return (baseNeta * 0.0125);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const subtotal = parseFloat(formData.subtotal) || 0;
    const discount = parseFloat(formData.discount) || 0;
    const baseNeta = getBaseNeta(subtotal, discount);
    const ivaTotal = parseFloat(formData.ivaTotal) || 0;
    const isrRetained = calculateIsrRetained(subtotal, discount, formData.appliesIsr, formData.isrRate);
    const total = parseFloat((baseNeta + ivaTotal - isrRetained).toFixed(2));

    let finalStatus = formData.status || 'PAGADA';
    let finalHasPartial = !!formData.hasPartialPayment;
    let finalPaidAmount = 0;

    if (finalStatus === 'CANCELADA') {
      finalHasPartial = false;
      finalPaidAmount = 0;
    } else if (finalStatus === 'PAGADA') {
      finalPaidAmount = total;
    } else if (finalStatus === 'PARCIAL' || finalHasPartial) {
      const enteredPaid = parseFloat(formData.paidAmount) || 0;
      const clampedPaid = parseFloat(Math.min(total, Math.max(0, enteredPaid)).toFixed(2));
      if (total > 0 && clampedPaid >= total - 0.009) {
        finalStatus = 'PAGADA';
        finalHasPartial = true;
        finalPaidAmount = total;
      } else if (clampedPaid <= 0) {
        finalStatus = 'PENDIENTE';
        finalHasPartial = false;
        finalPaidAmount = 0;
      } else {
        finalStatus = 'PARCIAL';
        finalHasPartial = true;
        finalPaidAmount = clampedPaid;
      }
    } else {
      finalStatus = 'PENDIENTE';
      finalHasPartial = false;
      finalPaidAmount = 0;
    }

    const invoiceToSave = {
      id: editingId || undefined,
      folio: formatFolio(formData.folio || ('FK-' + (invoices.length + 101))),
      clientName: formData.clientName,
      rfc: formData.rfc,
      date: formData.date,
      paymentMethod: normalizePaymentMethod(formData.paymentMethod),
      accountingMonth: formData.accountingMonth || null,
      isMixedTax: formData.isMixedTax,
      subtotal8: parseFloat(formData.subtotal8) || 0,
      subtotal16: parseFloat(formData.subtotal16) || 0,
      subtotal,
      discount,
      baseNeta,
      ivaRate: formData.isMixedTax ? 8 : (formData.ivaRate || 8),
      ivaTotal,
      appliesIsr: formData.appliesIsr,
      isrRate: formData.isrRate,
      isrRetained: parseFloat(isrRetained.toFixed(2)),
      total,
      status: finalStatus,
      hasPartialPayment: finalHasPartial,
      paidAmount: finalPaidAmount,
      fileName: formData.fileName || undefined,
      uuid: formData.uuid || undefined
    };

    const updated = await storageService.saveInvoice(invoiceToSave, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
    setInvoices(updated);
    setShowModal(false);
    resetForm();
    setShowSyncBadge(true);
    setTimeout(() => setShowSyncBadge(false), 3000);
  };

  const handleEdit = (inv) => {
    setEditingId(inv.id);
    const isMixed = !!inv.isMixedTax || (inv.subtotal8 > 0 && inv.subtotal16 > 0);
    const disc = inv.discount || 0;
    const baseNeta = inv.baseNeta || (inv.subtotal - disc);
    const fin = getInvoiceFinancials(inv);

    setFormData({
      folio: formatFolio(inv.folio),
      clientName: inv.clientName,
      rfc: inv.rfc,
      date: inv.date,
      paymentMethod: normalizePaymentMethod(inv.paymentMethod ?? inv.payment_method),
      accountingMonth: getInvoiceEffectivePeriod(inv).isRolledOver ? getInvoiceEffectivePeriod(inv).key : null,
      isMixedTax: isMixed,
      discount: disc ? disc.toString() : '',
      subtotal8: inv.subtotal8 ? inv.subtotal8.toString() : '',
      subtotal16: inv.subtotal16 ? inv.subtotal16.toString() : '',
      subtotal: inv.subtotal.toString(),
      ivaRate: inv.ivaRate || (baseNeta > 0 ? (Math.abs(Math.round((inv.ivaTotal / baseNeta) * 100) - 16) <= 2 ? 16 : 8) : 8),
      ivaTotal: inv.ivaTotal.toString(),
      appliesIsr: inv.appliesIsr,
      isrRate: inv.isrRate || 1.25,
      status: fin.status,
      hasPartialPayment: fin.hasPartialPayment,
      paidAmount: fin.status === 'PARCIAL' || (fin.hasPartialPayment && fin.paidAmount > 0) ? fin.paidAmount.toString() : '',
      fileName: inv.fileName || '',
      uuid: inv.uuid || ''
    });
    setShowModal(true);
  };

  const handleDelete = async (id) => {
    if (window.confirm('¿Estás seguro de eliminar esta factura?')) {
      const updated = await storageService.deleteInvoice(id, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
      setInvoices(updated);
      setShowSyncBadge(true);
      setTimeout(() => setShowSyncBadge(false), 3000);
    }
  };

  const handleRequestToggleStatus = (inv) => {
    const fin = getInvoiceFinancials(inv);
    const nextStatus = fin.status === 'PAGADA' ? 'PENDIENTE' : 'PAGADA';
    setStatusConfirmModal({
      isOpen: true,
      invoice: { ...inv, ...fin },
      targetStatus: nextStatus,
      paymentAddition: ''
    });
  };

  const handleConfirmToggleStatus = async (overrideTargetStatus) => {
    if (!statusConfirmModal.invoice) return;
    const inv = statusConfirmModal.invoice;
    const fin = getInvoiceFinancials(inv);
    const chosenStatus = overrideTargetStatus || statusConfirmModal.targetStatus;

    let updatedInvoice;
    if (chosenStatus === 'CANCELADA') {
      if (!window.confirm(`¿Seguro que deseas marcar la factura ${formatFolio(inv.folio)} (${inv.clientName}) como CANCELADA? Dejará de contar en Ingresos y Por Cobrar.`)) {
        return;
      }
      updatedInvoice = {
        ...inv,
        status: 'CANCELADA',
        hasPartialPayment: false,
        paidAmount: 0,
        accountingMonth: null
      };
    } else if (chosenStatus === 'PAGADA') {
      updatedInvoice = {
        ...inv,
        status: 'PAGADA',
        hasPartialPayment: fin.hasPartialPayment,
        paidAmount: fin.total
      };
    } else {
      updatedInvoice = {
        ...inv,
        status: 'PENDIENTE',
        hasPartialPayment: false,
        paidAmount: 0
      };
    }

    const updated = await storageService.saveInvoice(updatedInvoice, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
    setInvoices(updated);
    setStatusConfirmModal({ isOpen: false, invoice: null, targetStatus: 'PAGADA', paymentAddition: '' });
    setShowSyncBadge(true);
    setTimeout(() => setShowSyncBadge(false), 3000);
  };

  const handleCancelInvoiceQuick = async (inv) => {
    if (!inv) return;
    if (!window.confirm(`¿Cancelar la factura ${formatFolio(inv.folio)} (${inv.clientName})? No contará en ingresos, impuestos ni en Por Cobrar.`)) {
      return;
    }
    setIsRollingOver(true);
    try {
      const updated = await storageService.saveInvoice({
        ...inv,
        status: 'CANCELADA',
        hasPartialPayment: false,
        paidAmount: 0,
        accountingMonth: null
      }, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
      setInvoices(updated);
      setShowSyncBadge(true);
      setTimeout(() => setShowSyncBadge(false), 3000);
    } catch (err) {
      console.error('Error al cancelar factura:', err);
      alert('No se pudo cancelar la factura. Intenta nuevamente.');
    } finally {
      setIsRollingOver(false);
    }
  };

  const handleRegisterPartialPayment = async (e) => {
    e.preventDefault();
    if (!statusConfirmModal.invoice) return;
    const inv = statusConfirmModal.invoice;
    const fin = getInvoiceFinancials(inv);
    const addition = parseFloat(statusConfirmModal.paymentAddition) || 0;
    if (addition <= 0) return;

    const newPaidAmount = parseFloat(Math.min(fin.total, fin.paidAmount + addition).toFixed(2));
    const isNowPaid = fin.total > 0 && newPaidAmount >= fin.total - 0.009;

    const updatedInvoice = {
      ...inv,
      status: isNowPaid ? 'PAGADA' : 'PARCIAL',
      hasPartialPayment: true,
      paidAmount: isNowPaid ? fin.total : newPaidAmount
    };

    const updated = await storageService.saveInvoice(updatedInvoice, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
    setInvoices(updated);
    setStatusConfirmModal({ isOpen: false, invoice: null, targetStatus: 'PAGADA', paymentAddition: '' });
    setShowSyncBadge(true);
    setTimeout(() => setShowSyncBadge(false), 3000);
  };

  const resetForm = () => {
    setEditingId(null);
    const nextNum = invoices.length > 0
      ? (Math.max(0, ...invoices.map(i => parseInt(i.folio?.replace(/\D/g, '') || '0', 10))) + 1)
      : 101;
    setFormData({
      folio: `FK-${nextNum}`,
      clientName: '',
      rfc: '',
      date: new Date().toISOString().split('T')[0],
      paymentMethod: 'PUE',
      accountingMonth: null,
      isMixedTax: false,
      subtotal: '',
      discount: '',
      subtotal8: '',
      subtotal16: '',
      ivaRate: 8,
      ivaTotal: '',
      appliesIsr: true,
      isrRate: 1.25,
      status: 'PAGADA',
      hasPartialPayment: false,
      paidAmount: '',
      fileName: '',
      uuid: ''
    });
  };

  const handleGlobalRateChange = (newRate) => {
    const rate = parseFloat(newRate);
    const updatedConfig = { isrEstimatedRate: rate };
    setTaxConfig(updatedConfig);
    storageService.saveTaxConfig(updatedConfig);
  };

  // Helper legible para claves YYYY-MM (ej. '2026-11' -> 'Nov 2026' / 'Noviembre 2026')
  const formatMonthKeyLabel = (monthKey, short = false) => {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(String(monthKey))) return '';
    const [y, m] = String(monthKey).split('-');
    const idx = parseInt(m, 10) - 1;
    if (short) {
      const s = SHORT_MONTH_NAMES[idx] || m;
      return `${s.charAt(0).toUpperCase()}${s.slice(1)} ${y}`;
    }
    return `${MONTH_NAMES[idx] || m} ${y}`;
  };

  // Evaluar facturas candidatas a recorrer (cierre de mes o atrasadas de meses anteriores)
  const rolloverPrompt = useMemo(() => getRolloverPromptData(invoices), [invoices]);

  // Preseleccionar automáticamente las facturas PPD (o todas si ninguna es PPD)
  useEffect(() => {
    if (!rolloverPrompt.shouldPrompt || rolloverPrompt.candidates.length === 0) {
      setSelectedRolloverIds([]);
      return;
    }
    const ppdIds = rolloverPrompt.candidates
      .filter(inv => normalizePaymentMethod(inv.paymentMethod ?? inv.payment_method) === 'PPD')
      .map(inv => inv.id);
    setSelectedRolloverIds(ppdIds.length > 0 ? ppdIds : rolloverPrompt.candidates.map(inv => inv.id));
  }, [rolloverPrompt]);

  const handleToggleRolloverCandidate = (id) => {
    setSelectedRolloverIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  const handleDismissRollover = () => {
    setIsRolloverDismissed(true);
    try {
      window.localStorage.setItem(rolloverDismissStorageKey, '1');
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleReopenRollover = () => {
    setIsRolloverDismissed(false);
    try {
      window.localStorage.removeItem(rolloverDismissStorageKey);
    } catch {
      // Ignore
    }
  };

  const handleConfirmRollover = async () => {
    if (!rolloverPrompt.targetMonthKey || selectedRolloverIds.length === 0) return;
    setIsRollingOver(true);
    try {
      const updated = await storageService.rolloverInvoicesToMonth(
        selectedRolloverIds,
        rolloverPrompt.targetMonthKey,
        userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)'
      );
      setInvoices(updated);
      const [targetY, targetM] = rolloverPrompt.targetMonthKey.split('-');
      if (selectedYear !== 'ALL' && selectedMonth !== 'ALL' && `${selectedYear}-${selectedMonth}` < rolloverPrompt.targetMonthKey) {
        setSelectedYear(targetY);
        setSelectedMonth(targetM);
      }
      setShowSyncBadge(true);
      setTimeout(() => setShowSyncBadge(false), 3000);
    } catch (err) {
      console.error('Error al recorrer facturas de mes:', err);
      alert('No se pudieron recorrer las facturas seleccionadas. Intenta nuevamente.');
    } finally {
      setIsRollingOver(false);
    }
  };

  const handleRolloverSingleInvoice = async (inv) => {
    if (!inv) return;
    const eff = getInvoiceEffectivePeriod(inv);
    const baseKey = eff.key || `${currentYearStr}-${currentMonthStr}`;
    const targetKey = getNextMonthKey(baseKey);
    if (!targetKey) return;

    setIsRollingOver(true);
    try {
      const updated = await storageService.rolloverInvoicesToMonth(
        [inv.id],
        targetKey,
        userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)'
      );
      setInvoices(updated);
      setStatusConfirmModal({ isOpen: false, invoice: null, targetStatus: 'PAGADA', paymentAddition: '' });
      setShowSyncBadge(true);
      setTimeout(() => setShowSyncBadge(false), 3000);
    } catch (err) {
      console.error('Error al recorrer factura individual:', err);
      alert('No se pudo recorrer la factura al siguiente mes.');
    } finally {
      setIsRollingOver(false);
    }
  };

  // Filter and sort invoices by selected effective accounting month & year (Most recent date at the top)
  const filteredInvoices = useMemo(() => {
    return invoices
      .filter((inv) => {
        const eff = getInvoiceEffectivePeriod(inv);
        if (!eff.key) return selectedMonth === 'ALL';

        const matchesYear = selectedYear === 'ALL' || eff.year === selectedYear;
        const matchesMonth = selectedMonth === 'ALL' || eff.month === selectedMonth;

        return matchesYear && matchesMonth;
      })
      .sort((a, b) => {
        const dateA = a.date || '';
        const dateB = b.date || '';
        if (dateA !== dateB) {
          return dateB.localeCompare(dateA);
        }
        return (b.folio || '').localeCompare(a.folio || '', undefined, { numeric: true });
      });
  }, [invoices, selectedMonth, selectedYear]);

  // Facturas recorridas de un mes anterior que aún siguen pendientes o parciales en la vista actual
  const rolledOverPendingInView = useMemo(() => {
    return filteredInvoices.filter(inv => {
      const eff = getInvoiceEffectivePeriod(inv);
      const fin = getInvoiceFinancials(inv);
      return eff.isRolledOver && fin.status !== 'PAGADA';
    });
  }, [filteredInvoices]);

  const rolledOverPendingTotal = useMemo(() => {
    return parseFloat(rolledOverPendingInView.reduce((sum, inv) => sum + getInvoiceFinancials(inv).remainingBalance, 0).toFixed(2));
  }, [rolledOverPendingInView]);

  // Estadísticos mensuales, promedios y proyección de ingreso futuro (para tarjeta central de admin)
  const monthlyStats = useMemo(
    () => buildMonthlyProviderAndIncomeSummary(invoices, deductibles, selectedYear),
    [invoices, deductibles, selectedYear]
  );

  const formatMoneyCompact = (val) =>
    `$${(Number(val) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Filter and sort account deposits by active profile and date (Most recent date at the top)
  const filteredDeposits = useMemo(() => {
    return deposits
      .filter((d) => {
        // Segregación estricta por perfil
        const isEdsonDeposit = d.profile === 'edson';
        const isUserDeposit = d.profile === 'karla' || d.profile === 'usuario' || !d.profile;

        if (userRole === 'admin') {
          if (!isEdsonDeposit) return false;
        } else {
          if (!isUserDeposit) return false;
        }

        if (!d.date) return selectedMonth === 'ALL';
        const [year, month] = d.date.split('-');
        
        const matchesYear = selectedYear === 'ALL' || year === selectedYear;
        const matchesMonth = selectedMonth === 'ALL' || month === selectedMonth;

        return matchesYear && matchesMonth;
      })
      .sort((a, b) => {
        const dateA = a.date || '';
        const dateB = b.date || '';
        if (dateA !== dateB) {
          return dateB.localeCompare(dateA);
        }
        return (b.id || '').localeCompare(a.id || '', undefined, { numeric: true });
      });
  }, [deposits, selectedMonth, selectedYear, userRole]);

  // Filter and sort other expenses (Most recent date at the top)
  const filteredOtherExpenses = useMemo(() => {
    return otherExpenses
      .filter((e) => {
        if (!e.date) return selectedMonth === 'ALL';
        const [year, month] = e.date.split('-');
        const matchesYear = selectedYear === 'ALL' || year === selectedYear;
        const matchesMonth = selectedMonth === 'ALL' || month === selectedMonth;
        return matchesYear && matchesMonth;
      })
      .sort((a, b) => {
        const dateA = a.date || '';
        const dateB = b.date || '';
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return (b.id || '').localeCompare(a.id || '', undefined, { numeric: true });
      });
  }, [otherExpenses, selectedMonth, selectedYear]);

  const totalOtrosGastos = filteredOtherExpenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);

  const resetOtherExpenseForm = () => {
    setEditingOtherExpenseId(null);
    const defaultDate = selectedMonth !== 'ALL' && selectedYear !== 'ALL'
      ? `${selectedYear}-${selectedMonth}-01`
      : new Date().toISOString().split('T')[0];
    setOtherExpenseFormData({
      concept: '',
      amount: '',
      date: defaultDate
    });
  };

  const handleOtherExpenseSubmit = async (e) => {
    e.preventDefault();
    const amount = parseFloat(otherExpenseFormData.amount) || 0;
    const expenseToSave = {
      id: editingOtherExpenseId || undefined,
      concept: (otherExpenseFormData.concept || '').trim(),
      amount,
      date: otherExpenseFormData.date
    };
    const updated = await storageService.saveOtherExpense(expenseToSave, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
    setOtherExpenses(updated);
    setShowOtherExpenseModal(false);
    resetOtherExpenseForm();
  };

  const handleEditOtherExpense = (exp) => {
    setEditingOtherExpenseId(exp.id);
    setOtherExpenseFormData({
      concept: exp.concept || '',
      amount: exp.amount ? exp.amount.toString() : '',
      date: exp.date || new Date().toISOString().split('T')[0]
    });
    setShowOtherExpenseModal(true);
  };

  const handleDeleteOtherExpense = async (id) => {
    if (window.confirm('¿Eliminar este registro de gasto?')) {
      const updated = await storageService.deleteOtherExpense(id, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
      setOtherExpenses(updated);
    }
  };

  const totalDepositosBrutos = filteredDeposits.reduce((sum, d) => sum + (parseFloat(d.amount) || 0), 0);

  const handleDepositSubmit = async (e) => {
    e.preventDefault();
    const amount = parseFloat(depositFormData.amount) || 0;
    const isEdson = userRole === 'admin';
    const appliesEquipmentExpense = isEdson ? !!depositFormData.appliesEquipmentExpense : false;
    const equipmentExpense = (isEdson && appliesEquipmentExpense) ? (parseFloat(depositFormData.equipmentExpense) || 0) : 0;
    const realUtility = parseFloat((amount - equipmentExpense).toFixed(2));
    const profile = isEdson ? 'edson' : 'karla';

    const depositToSave = {
      id: editingDepositId || undefined,
      concept: depositFormData.concept.trim(),
      amount,
      date: depositFormData.date,
      bankName: depositFormData.bankName,
      reference: depositFormData.reference.trim() || 'SPEI-' + Math.floor(10000 + Math.random() * 90000),
      appliesEquipmentExpense,
      equipmentExpense,
      equipmentProvider: isEdson ? (depositFormData.equipmentProvider || '').trim() : '',
      realUtility,
      profile
    };

    const updated = await storageService.saveAccountDeposit(depositToSave, isEdson ? 'ADMIN' : 'KARLA (2020)');
    setDeposits(updated);
    setShowDepositModal(false);
    resetDepositForm();
  };

  const handleEditDeposit = (dep) => {
    setEditingDepositId(dep.id);
    const eqVal = (dep.equipmentExpense !== undefined && dep.equipmentExpense !== null && dep.equipmentExpense !== '')
      ? dep.equipmentExpense
      : (dep.equipment_expense || '');

    const applies = dep.appliesEquipmentExpense !== undefined && dep.appliesEquipmentExpense !== null
      ? !!dep.appliesEquipmentExpense
      : (dep.applies_equipment_expense !== undefined && dep.applies_equipment_expense !== null
          ? !!dep.applies_equipment_expense
          : ((parseFloat(eqVal) || 0) > 0));

    setDepositFormData({
      concept: dep.concept || '',
      amount: dep.amount ? dep.amount.toString() : '',
      date: dep.date || new Date().toISOString().split('T')[0],
      bankName: dep.bankName || dep.bank_name || 'Santander',
      reference: dep.reference || '',
      appliesEquipmentExpense: applies,
      equipmentExpense: eqVal ? eqVal.toString() : '',
      equipmentProvider: dep.equipmentProvider || dep.equipment_provider || ''
    });
    setShowDepositModal(true);
  };

  const handleDeleteDeposit = async (id) => {
    if (window.confirm('¿Eliminar este registro de transferencia / depósito?')) {
      const updated = await storageService.deleteAccountDeposit(id, userRole === 'admin' ? 'ADMIN' : 'KARLA (2020)');
      setDeposits(updated);
    }
  };

  const resetDepositForm = () => {
    setEditingDepositId(null);
    const defaultDate = selectedMonth !== 'ALL' && selectedYear !== 'ALL'
      ? `${selectedYear}-${selectedMonth}-01`
      : new Date().toISOString().split('T')[0];

    setDepositFormData({
      concept: '',
      amount: '',
      date: defaultDate,
      bankName: 'Santander',
      reference: '',
      appliesEquipmentExpense: false,
      equipmentExpense: '',
      equipmentProvider: ''
    });
  };

  // Excel Summary Totals Math calculated on the filtered month view
  const currentIsrRate = taxConfig.isrEstimatedRate !== undefined ? taxConfig.isrEstimatedRate : 2.5;

  // Segregación informativa de facturas para la barra de estado y contabilidad de cobranza
  const paidInvoices = useMemo(() => {
    return filteredInvoices.filter(inv => getInvoiceFinancials(inv).status === 'PAGADA');
  }, [filteredInvoices]);

  const partialInvoices = useMemo(() => {
    return filteredInvoices.filter(inv => getInvoiceFinancials(inv).status === 'PARCIAL');
  }, [filteredInvoices]);

  const pendingInvoices = useMemo(() => {
    return filteredInvoices.filter(inv => getInvoiceFinancials(inv).status === 'PENDIENTE');
  }, [filteredInvoices]);

  const cancelledInvoices = useMemo(() => {
    return filteredInvoices.filter(inv => getInvoiceFinancials(inv).status === 'CANCELADA');
  }, [filteredInvoices]);

  // Totales fiscales proporcionales a lo efectivamente cobrado (PAGADA = 100%, PARCIAL = proporción abonada, PENDIENTE = $0)
  const periodInvoiceTotals = useMemo(() => {
    return filteredInvoices.reduce((acc, inv) => {
      const fin = getInvoiceFinancials(inv);
      acc.collected += fin.paidAmount;
      acc.pending += fin.remainingBalance;
      acc.iva += fin.collectedIva;
      acc.isr += fin.collectedIsr;
      return acc;
    }, { collected: 0, pending: 0, iva: 0, isr: 0 });
  }, [filteredInvoices]);

  const totalIngresoTotal = parseFloat(periodInvoiceTotals.collected.toFixed(2));
  const totalCobradoMonto = totalIngresoTotal;
  const totalPendienteMonto = parseFloat(periodInvoiceTotals.pending.toFixed(2));
  const totalIvaTrasladado = parseFloat(periodInvoiceTotals.iva.toFixed(2));
  
  // Retención ISR calculada con base al Ingreso Total efectivamente cobrado/pagado (2 decimales exactos)
  const totalRetencionIsr = parseFloat((totalIngresoTotal * (currentIsrRate / 100)).toFixed(2));

  // Suma de Retención ISR 1.25% proporcional a lo cobrado en el período seleccionado
  const totalIsrFacturas = parseFloat(periodInvoiceTotals.isr.toFixed(2));

  // Utilidad Real (edson): Ingreso Total (cobrado) menos IVA Trasladado (cobrado) menos Retención ISR menos ISR Facturas (1.25% cobrado) menos Otros Gastos
  const utilidadReal = parseFloat((totalIngresoTotal - totalIvaTrasladado - totalRetencionIsr - totalIsrFacturas - totalOtrosGastos).toFixed(2));

  // Por Depositar: Utilidad Real menos Total de Depósitos
  const porDepositar = parseFloat((utilidadReal - totalDepositosBrutos).toFixed(2));

  const isCurrentMonthSelected = selectedMonth === currentMonthStr && selectedYear === currentYearStr;

  const resetToCurrentMonth = () => {
    setSelectedMonth(currentMonthStr);
    setSelectedYear(currentYearStr);
  };

  // Helper values for current form calculation
  const currentBaseNeta = getBaseNeta(formData.subtotal, formData.discount);
  const currentIsrAmount = calculateIsrRetained(formData.subtotal, formData.discount, formData.appliesIsr, formData.isrRate);
  const currentTotalFactura = currentBaseNeta + (parseFloat(formData.ivaTotal) || 0) - currentIsrAmount;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Top Banner */}
      <div className="glass-panel" style={{ padding: '1.25rem 1.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.6rem', margin: 0 }}>
            <FileText color="#10b981" size={26} /> Facturas
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label 
            className="btn-primary" 
            style={{ 
              background: 'linear-gradient(135deg, #059669, #10b981)', 
              cursor: isScanningXml ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              opacity: isScanningXml ? 0.75 : 1,
              boxShadow: '0 4px 14px rgba(16, 185, 129, 0.25)'
            }}
          >
            <UploadCloud size={18} /> {isScanningXml ? 'Leyendo XML...' : 'Agregar XML'}
            <input 
              type="file" 
              accept=".xml" 
              onChange={handleXmlUpload} 
              disabled={isScanningXml} 
              style={{ display: 'none' }} 
            />
          </label>
          <button 
            className="btn-primary" 
            onClick={() => { resetForm(); setShowModal(true); }}
            style={{
              background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              boxShadow: '0 4px 14px rgba(37, 99, 235, 0.25)'
            }}
          >
            <Plus size={18} /> Nueva Factura
          </button>
        </div>
      </div>

      {/* Month & Year Filter Bar */}
      <div className="glass-panel" style={{ padding: '1rem 1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#047857', fontWeight: '700', fontSize: '0.9rem' }}>
            <Calendar size={20} color="#10b981" />
            <span>Seleccionar Período:</span>
          </div>

          {/* Month Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: '600' }}>Mes:</label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="form-control"
              style={{ padding: '0.4rem 0.8rem', minHeight: '38px', fontWeight: '700', fontSize: '0.88rem', color: '#0f172a', borderColor: '#10b981' }}
            >
              <option value="ALL">Todos los Meses</option>
              {MONTH_NAMES.map((name, idx) => {
                const monthVal = String(idx + 1).padStart(2, '0');
                return (
                  <option key={monthVal} value={monthVal}>
                    {name} {monthVal === currentMonthStr && selectedYear === currentYearStr ? '(Mes en Curso)' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Year Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: '600' }}>Año:</label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="form-control"
              style={{ padding: '0.4rem 0.8rem', minHeight: '38px', fontWeight: '700', fontSize: '0.88rem', color: '#0f172a' }}
            >
              <option value="ALL">Todos los Años</option>
              <option value="2024">2024</option>
              <option value="2025">2025</option>
              <option value="2026">2026</option>
              <option value="2027">2027</option>
            </select>
          </div>

          {/* Status Indicator Badge */}
          {isCurrentMonthSelected ? (
            <span className="badge badge-emerald" style={{ fontSize: '0.78rem' }}>
              ✓ Mes en Curso ({MONTH_NAMES[parseInt(currentMonthStr, 10) - 1]} {currentYearStr})
            </span>
          ) : (
            <button
              onClick={resetToCurrentMonth}
              className="btn-secondary"
              style={{ padding: '0.35rem 0.75rem', minHeight: '36px', fontSize: '0.78rem', gap: '0.35rem' }}
              title="Volver al Mes en Curso"
            >
              <RotateCcw size={13} /> Ir a Mes en Curso ({MONTH_NAMES[parseInt(currentMonthStr, 10) - 1]})
            </button>
          )}

          {rolloverPrompt.shouldPrompt && isRolloverDismissed && (
            <button
              type="button"
              onClick={handleReopenRollover}
              className="btn-secondary"
              style={{
                padding: '0.35rem 0.75rem',
                minHeight: '36px',
                fontSize: '0.78rem',
                gap: '0.35rem',
                color: '#4338ca',
                borderColor: '#c7d2fe',
                background: '#eef2ff',
                fontWeight: '700'
              }}
              title="Ver facturas pendientes sugeridas para recorrer"
            >
              <ArrowRightCircle size={14} /> {rolloverPrompt.candidates.length} por recorrer
            </button>
          )}
        </div>
      </div>

      {/* Top Full-Width Card: Tabla Completa de Facturas Emitidas */}
      <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <h3 style={{ fontSize: '1.15rem', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.45rem', margin: 0 }}>
              <FileText size={20} color="#10b981" /> Facturas Emitidas (Ventas)
            </h3>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.8rem' }}>
              <span style={{ color: '#64748b', fontWeight: '600' }}>
                Total: <strong style={{ color: '#0f172a' }}>{filteredInvoices.length}</strong> {filteredInvoices.length === 1 ? 'factura' : 'facturas'}
              </span>
              <span className="badge badge-emerald" style={{ fontSize: '0.73rem', fontWeight: '700' }}>
                ✓ {paidInvoices.length} Pagadas (Cobrado: ${totalCobradoMonto.toLocaleString('es-MX', { minimumFractionDigits: 2 })})
              </span>
              {partialInvoices.length > 0 && (
                <span className="badge" style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', fontSize: '0.73rem', fontWeight: '700' }}>
                  🌓 {partialInvoices.length} {partialInvoices.length === 1 ? 'Anticipo / Parcial' : 'Anticipos / Parciales'}
                </span>
              )}
              {(pendingInvoices.length > 0 || partialInvoices.length > 0) && (
                <span className="badge badge-amber" style={{ fontSize: '0.73rem', fontWeight: '700' }}>
                  ⏳ Por Cobrar: ${totalPendienteMonto.toLocaleString('es-MX', { minimumFractionDigits: 2 })} ({pendingInvoices.length + partialInvoices.length})
                </span>
              )}
              {cancelledInvoices.length > 0 && (
                <span className="badge" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '0.73rem', fontWeight: '700' }}>
                  ✕ {cancelledInvoices.length} {cancelledInvoices.length === 1 ? 'Cancelada' : 'Canceladas'}
                </span>
              )}
            </div>
          </div>

          {/* Sync Status Badge (visible 3s) & Manual Refresh Button */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            {showSyncBadge && (
              <span 
                className="badge badge-emerald" 
                style={{ 
                  fontSize: '0.76rem', 
                  fontWeight: '700', 
                  display: 'inline-flex', 
                  alignItems: 'center', 
                  gap: '0.35rem',
                  padding: '0.3rem 0.65rem',
                  boxShadow: '0 2px 10px rgba(16, 185, 129, 0.25)',
                  animation: 'fadeIn 0.25s ease'
                }}
              >
                <CheckCircle size={13} color="#059669" />
                <span>✓ Sincronizado {lastSyncTime ? `(${lastSyncTime})` : ''}</span>
              </span>
            )}

            <button
              onClick={handleManualRefresh}
              className="btn-secondary"
              disabled={isSyncingManual}
              style={{
                padding: '0.35rem 0.75rem',
                minHeight: '34px',
                fontSize: '0.78rem',
                fontWeight: '600',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                cursor: isSyncingManual ? 'not-allowed' : 'pointer',
                opacity: isSyncingManual ? 0.7 : 1
              }}
              title="Consultar y forzar actualización en vivo desde Supabase"
            >
              <RefreshCw size={13} className={isSyncingManual ? 'animate-spin' : ''} color="#0284c7" />
              <span>{isSyncingManual ? 'Sincronizando...' : 'Actualizar'}</span>
            </button>
          </div>
        </div>

        {/* Anotación informativa de facturas recorridas pendientes del mes pasado */}
        {rolledOverPendingInView.length > 0 && (
          <div style={{
            background: 'linear-gradient(135deg, #eef2ff 0%, #fffbeb 100%)',
            border: '1.5px solid #c7d2fe',
            borderLeft: '4px solid #4f46e5',
            borderRadius: '12px',
            padding: '0.8rem 1.05rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.65rem',
            fontSize: '0.84rem',
            color: '#1e1b4b'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <ArrowRightCircle size={18} color="#4f46e5" />
              <span>
                <strong>Anotación del mes:</strong> tienes <strong>{rolledOverPendingInView.length}</strong> {rolledOverPendingInView.length === 1 ? 'factura recorrida' : 'facturas recorridas'} del mes pasado pendiente(s) de cobro en este mes (<strong>${rolledOverPendingTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>), ya reflejada(s) en los números de este período.
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
              {rolledOverPendingInView.map(inv => (
                <span
                  key={inv.id}
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: '800',
                    background: '#ffffff',
                    color: '#4338ca',
                    border: '1px solid #c7d2fe',
                    borderRadius: '999px',
                    padding: '0.15rem 0.55rem'
                  }}
                >
                  {formatFolio(inv.folio)} ({formatMonthKeyLabel(getInvoiceEffectivePeriod(inv).originKey, true)})
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Conditional Rendering: Mobile Touch Cards vs Desktop High Density Table */}
        {isMobile ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {filteredInvoices.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#94a3b8', padding: '2.5rem', background: 'rgba(15, 23, 42, 0.4)', borderRadius: '20px', border: '1px dashed rgba(255, 255, 255, 0.1)' }}>
                No hay facturas registradas para el período seleccionado.
              </div>
            ) : (
              filteredInvoices.map((inv) => {
                const fin = getInvoiceFinancials(inv);
                const eff = getInvoiceEffectivePeriod(inv);
                const payMethod = normalizePaymentMethod(inv.paymentMethod ?? inv.payment_method);
                const isrRetained = fin.isrRetained;
                const ingresoTotal = fin.total;
                const isExpanded = expandedInvoiceId === inv.id;

                return (
                  <div key={inv.id} className="mobile-touch-card">
                    {/* Header Row */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.95rem', fontWeight: '800', color: '#10b981', background: 'rgba(16, 185, 129, 0.12)', padding: '0.2rem 0.6rem', borderRadius: '8px', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                          {formatFolio(inv.folio)}
                        </span>
                        <span style={{ fontSize: '0.78rem', color: '#94a3b8', fontWeight: '600' }}>
                          {formatShortDate(inv.date)}
                        </span>
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: '800',
                          padding: '0.14rem 0.45rem',
                          borderRadius: '6px',
                          background: payMethod === 'PPD' ? 'rgba(99, 102, 241, 0.25)' : 'rgba(148, 163, 184, 0.18)',
                          color: payMethod === 'PPD' ? '#c7d2fe' : '#cbd5e1',
                          border: payMethod === 'PPD' ? '1px solid rgba(129, 140, 248, 0.5)' : '1px solid rgba(148, 163, 184, 0.35)'
                        }}>
                          {payMethod}
                        </span>
                        {eff.isRolledOver && (
                          <span style={{
                            fontSize: '0.68rem',
                            fontWeight: '700',
                            color: '#fde68a',
                            background: 'rgba(217, 119, 6, 0.2)',
                            border: '1px solid rgba(251, 191, 36, 0.45)',
                            padding: '0.12rem 0.42rem',
                            borderRadius: '6px'
                          }}>
                            ↩ De {formatMonthKeyLabel(eff.originKey, true)}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRequestToggleStatus(inv)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                      >
                        {fin.status === 'CANCELADA' ? (
                          <span className="badge" style={{ background: 'rgba(239, 68, 68, 0.16)', color: '#fca5a5', border: '1px solid rgba(248, 113, 113, 0.45)', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                            <Ban size={12} /> CANCELADA
                          </span>
                        ) : fin.status === 'PENDIENTE' ? (
                          <span className="badge badge-amber" style={{ fontSize: '0.74rem' }}>
                            <Clock size={12} /> PENDIENTE
                          </span>
                        ) : fin.status === 'PARCIAL' ? (
                          <span className="badge" style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #7dd3fc', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                            <DollarSign size={12} /> PARCIAL (ANTICIPO)
                          </span>
                        ) : (
                          <span className="badge badge-emerald" style={{ fontSize: '0.74rem' }}>
                            <CheckCircle size={12} /> PAGADA
                          </span>
                        )}
                      </button>
                    </div>

                    {/* Main Info (RFC a la izquierda, Nombre a la derecha) */}
                    <div style={{ marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.76rem', color: '#94a3b8', fontFamily: 'monospace', background: 'rgba(255, 255, 255, 0.05)', padding: '0.15rem 0.45rem', borderRadius: '6px' }}>
                        {inv.rfc}
                      </span>
                      <h4 style={{ fontSize: '1.05rem', fontWeight: '800', color: '#f8fafc', margin: 0 }}>
                        {inv.clientName}
                      </h4>
                    </div>

                    {/* Total Amount & Action Bar */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.65rem', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                      <div>
                        <span style={{ fontSize: '0.7rem', color: '#64748b', textTransform: 'uppercase', fontWeight: '700' }}>Total Factura</span>
                        <p style={{ fontSize: '1.25rem', fontWeight: '800', color: fin.status === 'CANCELADA' ? '#94a3b8' : '#10b981', textDecoration: fin.status === 'CANCELADA' ? 'line-through' : 'none', margin: 0, letterSpacing: '-0.02em' }}>
                          ${ingresoTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                        </p>
                        {fin.status === 'PARCIAL' && (
                          <div style={{ fontSize: '0.72rem', marginTop: '0.2rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{ color: '#34d399', fontWeight: '700' }}>Abonado: ${fin.paidAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
                            <span style={{ color: '#fbbf24', fontWeight: '700' }}>Resta: ${fin.remainingBalance.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <button
                          onClick={() => setExpandedInvoiceId(isExpanded ? null : inv.id)}
                          className="btn-secondary"
                          style={{ minHeight: '36px', padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                        >
                          {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />} Detalles
                        </button>
                        <button
                          onClick={() => handleEdit(inv)}
                          style={{ background: 'rgba(99, 102, 241, 0.15)', border: '1px solid rgba(99, 102, 241, 0.3)', color: '#818cf8', borderRadius: '10px', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justify: 'center', cursor: 'pointer' }}
                          title="Editar Factura"
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          onClick={() => handleDelete(inv.id)}
                          style={{ background: 'rgba(244, 63, 94, 0.15)', border: '1px solid rgba(244, 63, 94, 0.3)', color: '#fda4af', borderRadius: '10px', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justify: 'center', cursor: 'pointer' }}
                          title="Eliminar Factura"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>

                    {/* Expandable Breakdown Drawer */}
                    {isExpanded && (
                      <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px dashed rgba(255, 255, 255, 0.1)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', fontSize: '0.78rem' }}>
                        <div>
                          <span style={{ color: '#64748b' }}>Subtotal:</span>
                          <strong style={{ display: 'block', color: '#cbd5e1' }}>${inv.subtotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div>
                          <span style={{ color: '#64748b' }}>IVA Trasladado:</span>
                          <strong style={{ display: 'block', color: '#38bdf8' }}>${inv.ivaTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div>
                          <span style={{ color: '#64748b' }}>Retención ISR:</span>
                          <strong style={{ display: 'block', color: inv.appliesIsr ? '#fbbf24' : '#94a3b8' }}>
                            {inv.appliesIsr ? `$${isrRetained.toLocaleString('es-MX', { minimumFractionDigits: 2 })}` : '$0.00'}
                          </strong>
                        </div>
                        <div>
                          <span style={{ color: '#64748b' }}>Tasa IVA:</span>
                          <strong style={{ display: 'block', color: '#cbd5e1' }}>{inv.ivaRate ? `${inv.ivaRate}%` : '8%'}</strong>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="table-container" style={{ margin: 0 }}>
            <table className="custom-table" style={{ width: '100%', minWidth: '920px' }}>
              <thead>
                <tr>
                  <th style={{ minWidth: '85px', whiteSpace: 'nowrap' }}>Folio</th>
                  <th style={{ minWidth: '220px', whiteSpace: 'nowrap' }}>RFC / Cliente</th>
                  <th style={{ minWidth: '155px', whiteSpace: 'nowrap' }}>Fecha / Pago</th>
                  <th style={{ minWidth: '130px', whiteSpace: 'nowrap', textAlign: 'right' }}>Subtotal</th>
                  <th style={{ minWidth: '125px', whiteSpace: 'nowrap', textAlign: 'right' }}>IVA Trasladado</th>
                  <th style={{ minWidth: '115px', whiteSpace: 'nowrap', textAlign: 'right' }}>Retención ISR</th>
                  <th style={{ minWidth: '135px', whiteSpace: 'nowrap', textAlign: 'right' }}>Ingreso Total</th>
                  <th style={{ minWidth: '110px', whiteSpace: 'nowrap', textAlign: 'center' }}>Estado</th>
                  <th style={{ minWidth: '95px', whiteSpace: 'nowrap', textAlign: 'center' }}>Acción</th>
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan="9" style={{ textAlign: 'center', color: '#64748b', padding: '2.5rem' }}>
                      No hay facturas registradas para el período seleccionado ({selectedMonth === 'ALL' ? 'Todos los Meses' : MONTH_NAMES[parseInt(selectedMonth, 10) - 1]} {selectedYear}).
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const fin = getInvoiceFinancials(inv);
                    const eff = getInvoiceEffectivePeriod(inv);
                    const payMethod = normalizePaymentMethod(inv.paymentMethod ?? inv.payment_method);
                    const base = fin.baseNeta;
                    const isrRetained = fin.isrRetained;
                    const ingresoTotal = fin.total;
                    const isMixed = inv.isMixedTax || (inv.subtotal8 > 0 && inv.subtotal16 > 0);

                    return (
                      <tr key={inv.id} style={{ height: '56px', opacity: fin.status === 'CANCELADA' ? 0.68 : 1, background: fin.status === 'CANCELADA' ? '#fef2f2' : undefined }}>
                        {/* Folio */}
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <strong style={{ color: '#047857', fontWeight: '800', fontSize: '0.92rem' }}>
                            {formatFolio(inv.folio)}
                          </strong>
                        </td>

                        {/* RFC (izquierda) + Cliente (derecha) on same line */}
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{
                              fontSize: '0.72rem',
                              color: '#475569',
                              fontFamily: 'monospace',
                              background: '#f1f5f9',
                              padding: '0.15rem 0.4rem',
                              borderRadius: '6px',
                              border: '1px solid rgba(203, 213, 225, 0.8)',
                              fontWeight: '600'
                            }}>
                              {inv.rfc}
                            </span>
                            <span style={{ fontWeight: '700', color: '#0f172a' }}>{inv.clientName}</span>
                          </div>
                        </td>

                        {/* Fecha Formatted DD/mes/YYYY + Método de Pago PUE/PPD + Origen si fue recorrida */}
                        <td style={{ whiteSpace: 'nowrap', fontSize: '0.86rem', color: '#334155', fontWeight: '600' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.18rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <span>{formatShortDate(inv.date)}</span>
                              <span style={{
                                fontSize: '0.67rem',
                                fontWeight: '800',
                                padding: '0.1rem 0.4rem',
                                borderRadius: '5px',
                                background: payMethod === 'PPD' ? '#eef2ff' : '#f1f5f9',
                                color: payMethod === 'PPD' ? '#4338ca' : '#475569',
                                border: payMethod === 'PPD' ? '1px solid #c7d2fe' : '1px solid #cbd5e1',
                                letterSpacing: '0.02em'
                              }}
                              title={payMethod === 'PPD' ? 'Pago en Parcialidades o Diferido' : 'Pago en Una sola Exhibición'}
                              >
                                {payMethod}
                              </span>
                            </div>
                            {eff.isRolledOver && (
                              <span style={{
                                fontSize: '0.69rem',
                                fontWeight: '700',
                                color: '#b45309',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.2rem'
                              }}>
                                ↩ De {formatMonthKeyLabel(eff.originKey, true)}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Subtotal Base con descuento si aplica */}
                        <td style={{ whiteSpace: 'nowrap', fontWeight: '600', color: '#475569', textAlign: 'right', fontSize: '0.92rem' }}>
                          <div>
                            ${inv.subtotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            {inv.discount > 0 && (
                              <span style={{ display: 'block', fontSize: '0.7rem', color: '#dc2626', fontWeight: '700' }}>
                                -${inv.discount.toLocaleString('es-MX', { minimumFractionDigits: 2 })} desc.
                              </span>
                            )}
                          </div>
                        </td>

                        {/* IVA Trasladado con badge de tasa real */}
                        <td style={{ whiteSpace: 'nowrap', color: '#0284c7', fontWeight: '600', textAlign: 'right', fontSize: '0.92rem' }}>
                          ${inv.ivaTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                          {isMixed ? (
                            <span style={{ fontSize: '0.68rem', background: '#e0f2fe', color: '#0369a1', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: '800', marginLeft: '0.35rem' }}>
                              8%+16%
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.68rem', background: '#f1f5f9', color: '#64748b', padding: '0.1rem 0.3rem', borderRadius: '4px', fontWeight: '700', marginLeft: '0.3rem' }}>
                              {inv.ivaRate ? `${inv.ivaRate}%` : (base > 0 && Math.round((inv.ivaTotal / base) * 100) >= 14 ? '16%' : '8%')}
                            </span>
                          )}
                        </td>

                        {/* ISR Retenido */}
                        <td style={{ whiteSpace: 'nowrap', color: inv.appliesIsr ? '#b45309' : '#94a3b8', fontWeight: '700', textAlign: 'right', fontSize: '0.92rem' }}>
                          {inv.appliesIsr ? `$${isrRetained.toLocaleString('es-MX', { minimumFractionDigits: 2 })}` : '$0.00'}
                        </td>

                        {/* Ingreso Total */}
                        <td style={{ whiteSpace: 'nowrap', fontWeight: '800', color: fin.status === 'CANCELADA' ? '#94a3b8' : '#047857', textAlign: 'right', fontSize: '0.98rem' }}>
                          <div style={{ textDecoration: fin.status === 'CANCELADA' ? 'line-through' : 'none' }}>
                            ${ingresoTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            {fin.status === 'PARCIAL' && (
                              <div style={{ fontSize: '0.7rem', lineHeight: '1.25', marginTop: '0.15rem' }}>
                                <span style={{ display: 'block', color: '#0284c7', fontWeight: '700' }}>
                                  Abonado: ${fin.paidAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                                </span>
                                <span style={{ display: 'block', color: '#b45309', fontWeight: '700' }}>
                                  Resta: ${fin.remainingBalance.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                                </span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Estado (Clickeable con opciones PAGADA / PARCIAL / PENDIENTE / CANCELADA) */}
                        <td style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleRequestToggleStatus(inv)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                            title="Clic para registrar abono, cancelar o cambiar estado (PAGADA / PARCIAL / PENDIENTE / CANCELADA)"
                          >
                            {fin.status === 'CANCELADA' ? (
                              <span className="badge" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }}>
                                <Ban size={13} /> CANCELADA
                              </span>
                            ) : fin.status === 'PENDIENTE' ? (
                              <span className="badge badge-amber" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                <Clock size={13} /> PENDIENTE
                              </span>
                            ) : fin.status === 'PARCIAL' ? (
                              <span className="badge" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: '#e0f2fe', color: '#0369a1', border: '1px solid #7dd3fc' }}>
                                <DollarSign size={13} /> PARCIAL
                              </span>
                            ) : (
                              <span className="badge badge-emerald" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                <CheckCircle size={13} /> PAGADA
                              </span>
                            )}
                          </button>
                        </td>

                        {/* Acción */}
                        <td style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'center', alignItems: 'center' }}>
                            <button
                              onClick={() => handleEdit(inv)}
                              style={{ background: 'none', border: 'none', color: '#6366f1', cursor: 'pointer', padding: '0.3rem', borderRadius: '6px' }}
                              title="Editar Factura"
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              onClick={() => handleDelete(inv.id)}
                              style={{ background: 'none', border: 'none', color: '#f43f5e', cursor: 'pointer', padding: '0.3rem', borderRadius: '6px' }}
                              title="Eliminar Factura"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bottom Section: 3 Tarjetas Simétricas en Dashboard (Liquidación Fiscal | Fact Prov | Depósito a Cuenta) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem', alignItems: 'stretch' }}>
        
        {/* Card 1: Ingresos del Mes con Utilidad Real */}
        <div className="excel-summary-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', margin: 0, height: '100%' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', borderBottom: '1px solid rgba(16, 185, 129, 0.2)', paddingBottom: '0.65rem' }}>
              <div>
                <h3 style={{ fontSize: '0.98rem', fontWeight: '800', color: '#047857', display: 'flex', alignItems: 'center', gap: '0.45rem', margin: 0 }}>
                  <Calculator size={18} /> Ingresos del Mes
                </h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.15rem' }}>
                  <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: '600' }}>
                    {selectedMonth === 'ALL' ? 'Todos los Meses' : MONTH_NAMES[parseInt(selectedMonth, 10) - 1]} {selectedYear}
                  </span>
                </div>
              </div>
              
              {/* Tasa Retención ISR y Botón Otros Gastos */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem', color: '#64748b', fontWeight: '700' }}>
                  <span>ISR:</span>
                  <select
                    value={currentIsrRate}
                    onChange={(e) => handleGlobalRateChange(e.target.value)}
                    style={{
                      background: '#ffffff',
                      border: '1.5px solid #10b981',
                      color: '#047857',
                      borderRadius: '6px',
                      fontWeight: '800',
                      padding: '0.2rem 0.4rem',
                      cursor: 'pointer',
                      outline: 'none',
                      fontSize: '0.78rem'
                    }}
                  >
                    <option value={1.0}>1.0%</option>
                    <option value={1.10}>1.10%</option>
                    <option value={1.25}>1.25%</option>
                    <option value={1.50}>1.50%</option>
                    <option value={2.00}>2.0%</option>
                    <option value={2.50}>2.5%</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => { resetOtherExpenseForm(); setShowOtherExpenseModal(true); }}
                  style={{
                    background: '#fffbeb',
                    border: '1.5px solid #f59e0b',
                    color: '#b45309',
                    borderRadius: '6px',
                    fontWeight: '800',
                    padding: '0.2rem 0.45rem',
                    cursor: 'pointer',
                    fontSize: '0.74rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem'
                  }}
                  title="Registrar Otro Gasto"
                >
                  <Plus size={12} /> Otros Gastos
                </button>
              </div>
            </div>

            {/* 1. Ingreso Total */}
            <div className="excel-row" style={{ padding: '0.45rem 0' }}>
              <span style={{ color: '#64748b', fontWeight: '700', fontSize: '0.86rem' }}>Ingreso Total:</span>
              <strong style={{ color: '#047857', fontSize: '0.98rem', fontWeight: '800' }}>
                ${totalIngresoTotal.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>

            {/* 2. IVA Trasladado (ventas) */}
            <div className="excel-row" style={{ padding: '0.45rem 0' }}>
              <span style={{ color: '#64748b', fontWeight: '700', fontSize: '0.86rem' }}>IVA Trasladado (ventas):</span>
              <strong style={{ color: '#0284c7', fontSize: '0.96rem', fontWeight: '800' }}>
                ${totalIvaTrasladado.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>

            {/* 3. Retención ISR */}
            <div className="excel-row" style={{ padding: '0.45rem 0' }}>
              <span style={{ color: '#64748b', fontWeight: '700', fontSize: '0.86rem' }}>Retención ISR ({currentIsrRate}%):</span>
              <strong style={{ color: '#b45309', fontSize: '0.96rem', fontWeight: '800' }}>
                -${totalRetencionIsr.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>

            {/* 4. ISR Facturas (1.25%) */}
            <div className="excel-row" style={{ padding: '0.45rem 0' }}>
              <span style={{ color: '#64748b', fontWeight: '700', fontSize: '0.86rem' }}>ISR Facturas (1.25%):</span>
              <strong style={{ color: '#b45309', fontSize: '0.96rem', fontWeight: '800' }}>
                -${totalIsrFacturas.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>

            {/* 5. Otros Gastos */}
            <div className="excel-row" style={{ padding: '0.45rem 0', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <span style={{ color: '#64748b', fontWeight: '700', fontSize: '0.86rem' }}>(-) Otros Gastos:</span>
                <strong style={{ color: totalOtrosGastos > 0 ? '#dc2626' : '#64748b', fontSize: '0.96rem', fontWeight: '800' }}>
                  {totalOtrosGastos > 0 ? `-$${totalOtrosGastos.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '$0.00'}
                </strong>
              </div>

              {/* Mini listado de otros gastos si existen */}
              {filteredOtherExpenses.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingLeft: '0.5rem', borderLeft: '2px solid #fed7aa', marginTop: '0.2rem' }}>
                  {filteredOtherExpenses.map(exp => (
                    <div key={exp.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem' }}>
                      <span style={{ color: '#78350f', fontWeight: '600' }}>
                        {exp.concept} <span style={{ color: '#94a3b8', fontSize: '0.68rem' }}>({formatDate(exp.date)})</span>
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <strong style={{ color: '#dc2626' }}>${parseFloat(exp.amount || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                        <button onClick={() => handleEditOtherExpense(exp)} style={{ background: 'none', border: 'none', color: '#0284c7', cursor: 'pointer', padding: 0 }}>
                          <Edit3 size={11} />
                        </button>
                        <button onClick={() => handleDeleteOtherExpense(exp.id)} style={{ background: 'none', border: 'none', color: '#f43f5e', cursor: 'pointer', padding: 0 }}>
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 4. Utilidad Real (edson) */}
          <div style={{
            background: 'linear-gradient(135deg, #f0fdf4, #dcfce7)',
            border: '2px solid #86efac',
            borderRadius: '12px',
            padding: '0.85rem 1rem',
            marginTop: '0.85rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <div>
              <span style={{ fontSize: '0.84rem', fontWeight: '800', color: '#166534', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <TrendingUp size={16} color="#15803d" /> Utilidad Real (edson):
              </span>
            </div>
            <strong style={{ fontSize: '1.28rem', color: '#15803d', fontWeight: '900' }}>
              ${utilidadReal.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </div>
        </div>

        {/* Card 2: Estadísticos Mensuales, Tabla Lineal y Proyección de Ingreso Futuro - Solo visible para edson / admin */}
        {userRole === 'admin' && (
          <div className="glass-panel" style={{ padding: '1.1rem 1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', border: '1.5px solid #bae6fd', background: '#f8fafc', height: '100%', gap: '0.65rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.6rem' }}>
                <div>
                  <h4 style={{ fontSize: '0.95rem', fontWeight: '800', color: '#0284c7', display: 'flex', alignItems: 'center', gap: '0.4rem', margin: 0 }}>
                    <TrendingUp size={17} color="#0284c7" /> Estadísticos & Proyección
                  </h4>
                  <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                    Ingresos vs Proveedores ({selectedYear === 'ALL' ? 'Histórico' : selectedYear})
                  </span>
                </div>
                <span className="badge" style={{ background: '#e0f2fe', color: '#0369a1', fontSize: '0.72rem', fontWeight: '700' }}>
                  {monthlyStats.averages.activeMonthsCount} {monthlyStats.averages.activeMonthsCount === 1 ? 'mes' : 'meses'}
                </span>
              </div>

              {/* Resumen Totales & Promedios Mensuales */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '10px', padding: '0.5rem 0.65rem' }}>
                  <span style={{ fontSize: '0.64rem', fontWeight: '800', color: '#047857', display: 'block', textTransform: 'uppercase' }}>
                    Total Ingresos
                  </span>
                  <strong style={{ fontSize: '0.92rem', color: '#065f46', fontWeight: '800', display: 'block' }}>
                    {formatMoneyCompact(monthlyStats.totals.totalIncomeCollected)}
                  </strong>
                  <span style={{ fontSize: '0.66rem', color: '#047857', fontWeight: '600' }}>
                    Prom: {formatMoneyCompact(monthlyStats.averages.avgMonthlyIncome)}
                  </span>
                </div>

                <div style={{ background: '#e0f2fe', border: '1px solid #bae6fd', borderRadius: '10px', padding: '0.5rem 0.65rem' }}>
                  <span style={{ fontSize: '0.64rem', fontWeight: '800', color: '#0369a1', display: 'block', textTransform: 'uppercase' }}>
                    Total Proveedores
                  </span>
                  <strong style={{ fontSize: '0.92rem', color: '#0c4a6e', fontWeight: '800', display: 'block' }}>
                    {formatMoneyCompact(monthlyStats.totals.totalProviderAmount)}
                  </strong>
                  <span style={{ fontSize: '0.66rem', color: '#0369a1', fontWeight: '600' }}>
                    Prom: {formatMoneyCompact(monthlyStats.averages.avgMonthlyProvider)}
                  </span>
                </div>
              </div>

              {/* Gráfica Lineal Compacta */}
              {monthlyStats.chartData.length > 0 ? (
                <div style={{ width: '100%', height: '132px', background: '#ffffff', borderRadius: '10px', padding: '0.35rem 0.25rem 0.1rem 0', border: '1px solid #e2e8f0' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={monthlyStats.chartData} margin={{ top: 6, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                      <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#64748b', fontWeight: 600 }} />
                      <YAxis
                        tick={{ fontSize: 9, fill: '#64748b', fontWeight: 600 }}
                        tickFormatter={(v) => (v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${v}`)}
                      />
                      <Tooltip
                        formatter={(value, name) => [formatMoneyCompact(value), name]}
                        labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel || ''}
                        contentStyle={{ fontSize: '0.72rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                      />
                      <Line type="monotone" dataKey="Ingresos" name="Ingresos" stroke="#10b981" strokeWidth={2.2} dot={{ r: 2.5 }} connectNulls={false} />
                      <Line type="monotone" dataKey="Proveedores" name="Proveedores" stroke="#0284c7" strokeWidth={2} dot={{ r: 2.5 }} connectNulls={false} />
                      <Line type="monotone" dataKey="Proyeccion" name="Est. Futuro" stroke="#6366f1" strokeWidth={2.2} strokeDasharray="4 3" dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : null}

              {/* Tabla Lineal Mensual (Promedio y Total Mensuales) */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden' }}>
                <div style={{ maxHeight: '140px', overflowY: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.72rem' }}>
                    <thead style={{ position: 'sticky', top: 0, background: '#f1f5f9', zIndex: 1 }}>
                      <tr style={{ color: '#475569', borderBottom: '1px solid #e2e8f0' }}>
                        <th style={{ textAlign: 'left', padding: '0.35rem 0.5rem', fontWeight: '800' }}>Mes</th>
                        <th style={{ textAlign: 'right', padding: '0.35rem 0.4rem', fontWeight: '800' }}>Ingresos</th>
                        <th style={{ textAlign: 'right', padding: '0.35rem 0.4rem', fontWeight: '800' }}>Prov.</th>
                        <th style={{ textAlign: 'right', padding: '0.35rem 0.5rem', fontWeight: '800' }}>Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthlyStats.monthlyRows.length === 0 ? (
                        <tr>
                          <td colSpan="4" style={{ textAlign: 'center', color: '#94a3b8', padding: '0.85rem' }}>
                            Sin registros mensuales en {selectedYear === 'ALL' ? 'el histórico' : selectedYear}.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {monthlyStats.monthlyRows.map((row) => (
                            <tr key={row.key} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '0.32rem 0.5rem', fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap' }}>
                                {row.shortLabel}
                              </td>
                              <td style={{ padding: '0.32rem 0.4rem', textAlign: 'right', fontWeight: '700', color: '#047857', whiteSpace: 'nowrap' }}>
                                {formatMoneyCompact(row.incomeCollected)}
                              </td>
                              <td style={{ padding: '0.32rem 0.4rem', textAlign: 'right', fontWeight: '600', color: '#0369a1', whiteSpace: 'nowrap' }}>
                                {formatMoneyCompact(row.providerTotal)}
                              </td>
                              <td style={{ padding: '0.32rem 0.5rem', textAlign: 'right', fontWeight: '700', color: row.netBalance >= 0 ? '#0f172a' : '#be123c', whiteSpace: 'nowrap' }}>
                                {formatMoneyCompact(row.netBalance)}
                              </td>
                            </tr>
                          ))}
                          <tr style={{ background: '#f8fafc', borderTop: '1.5px solid #cbd5e1', fontWeight: '800' }}>
                            <td style={{ padding: '0.35rem 0.5rem', color: '#0f172a' }}>TOTAL</td>
                            <td style={{ padding: '0.35rem 0.4rem', textAlign: 'right', color: '#047857' }}>
                              {formatMoneyCompact(monthlyStats.totals.totalIncomeCollected)}
                            </td>
                            <td style={{ padding: '0.35rem 0.4rem', textAlign: 'right', color: '#0369a1' }}>
                              {formatMoneyCompact(monthlyStats.totals.totalProviderAmount)}
                            </td>
                            <td style={{ padding: '0.35rem 0.5rem', textAlign: 'right', color: monthlyStats.totals.totalNetBalance >= 0 ? '#0f172a' : '#be123c' }}>
                              {formatMoneyCompact(monthlyStats.totals.totalNetBalance)}
                            </td>
                          </tr>
                          <tr style={{ background: '#ecfeff', fontWeight: '800' }}>
                            <td style={{ padding: '0.35rem 0.5rem', color: '#0369a1' }}>PROMEDIO</td>
                            <td style={{ padding: '0.35rem 0.4rem', textAlign: 'right', color: '#047857' }}>
                              {formatMoneyCompact(monthlyStats.averages.avgMonthlyIncome)}
                            </td>
                            <td style={{ padding: '0.35rem 0.4rem', textAlign: 'right', color: '#0369a1' }}>
                              {formatMoneyCompact(monthlyStats.averages.avgMonthlyProvider)}
                            </td>
                            <td style={{ padding: '0.35rem 0.5rem', textAlign: 'right', color: monthlyStats.averages.avgMonthlyBalance >= 0 ? '#0f172a' : '#be123c' }}>
                              {formatMoneyCompact(monthlyStats.averages.avgMonthlyBalance)}
                            </td>
                          </tr>
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Estimación Ingreso Mes Futuro */}
            <div style={{
              background: 'linear-gradient(135deg, #e0e7ff 0%, #ecfdf5 100%)',
              padding: '0.75rem 0.9rem',
              borderRadius: '12px',
              border: '1px solid #a5b4fc',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.2rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <strong style={{ fontSize: '0.78rem', color: '#312e81' }}>
                  EST. INGRESO {monthlyStats.forecast.targetFullLabel.toUpperCase()}:
                </strong>
                <strong style={{ fontSize: '1.1rem', color: '#312e81', fontWeight: '900' }}>
                  {formatMoneyCompact(monthlyStats.forecast.estimatedIncome)}
                </strong>
              </div>
              <span style={{ fontSize: '0.67rem', color: '#4338ca', fontWeight: '600' }}>
                {monthlyStats.forecast.closedMonthsCount > 0
                  ? `Fórmula: 0.5×Prom.3M (${formatMoneyCompact(monthlyStats.forecast.movingAvg3M)}) + 0.5×Tendencia (${formatMoneyCompact(monthlyStats.forecast.linearProjection)})`
                  : monthlyStats.forecast.formulaNote}
              </span>
            </div>
          </div>
        )}

        {/* Card 3: Tarjeta Depósito a Cuenta (Transferencias Bancarias) */}
        <div className="glass-panel" style={{ padding: '1.1rem 1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', border: '1.5px solid #a7f3d0', background: '#f8fafc', height: '100%' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.65rem', marginBottom: '0.75rem' }}>
              <div>
                <h4 style={{ fontSize: '0.95rem', fontWeight: '800', color: '#047857', display: 'flex', alignItems: 'center', gap: '0.4rem', margin: 0 }}>
                  <Landmark size={17} color="#10b981" /> Depósito a Cuenta {userRole === 'admin' ? '(Edson)' : ''}
                </h4>
                <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                  {userRole === 'admin' ? 'Transferencias Ejecutivas & Dinero Real' : 'Transferencias Bancarias'}
                </span>
              </div>
              <button
                onClick={() => { resetDepositForm(); setShowDepositModal(true); }}
                className="btn-primary"
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem', minHeight: '30px', background: 'linear-gradient(135deg, #10b981, #059669)', gap: '0.3rem' }}
              >
                <Plus size={13} /> Registrar
              </button>
            </div>

            {/* Listado de Transferencias del Mes con Desglose de Utilidad Real */}
            {filteredDeposits.length === 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '180px', textAlign: 'center' }}>
                <p style={{ fontSize: '0.8rem', color: '#94a3b8' }}>
                  No hay transferencias o depósitos registrados en este período.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '230px', overflowY: 'auto', paddingRight: '0.2rem' }}>
                {filteredDeposits.map((dep) => {
                  const depAmount = parseFloat(dep.amount) || 0;

                  return (
                    <div
                      key={dep.id}
                      style={{
                        background: '#ffffff',
                        padding: '0.6rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <strong style={{ color: '#0f172a', display: 'block', fontSize: '0.83rem' }}>
                            {dep.concept}
                          </strong>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.15rem' }}>
                            <span style={{ fontSize: '0.68rem', color: '#047857', background: '#ecfdf5', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: '700' }}>
                              {dep.bankName || 'Santander'}
                            </span>
                            <span style={{ fontSize: '0.7rem', color: '#64748b', fontFamily: 'monospace' }}>
                              {dep.reference ? `${dep.reference} • ` : ''}{formatDate(dep.date)}
                            </span>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                          <button
                            onClick={() => handleEditDeposit(dep)}
                            style={{ background: 'none', border: 'none', color: '#0284c7', cursor: 'pointer', padding: '0.2rem' }}
                            title="Editar Depósito"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            onClick={() => handleDeleteDeposit(dep.id)}
                            style={{ background: 'none', border: 'none', color: '#f43f5e', cursor: 'pointer', padding: '0.2rem' }}
                            title="Eliminar Depósito"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {/* Desglose de Monto según perfil */}
                      {userRole === 'admin' && dep.appliesEquipmentExpense && (parseFloat(dep.equipmentExpense) || 0) > 0 ? (
                        <div style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.25rem',
                          background: '#f0fdf4',
                          padding: '0.45rem 0.65rem',
                          borderRadius: '6px',
                          fontSize: '0.76rem',
                          border: '1px solid #bbf7d0'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: '#64748b' }}>Depósito Bruto:</span>
                            <span style={{ color: '#0f172a', fontWeight: '600' }}>
                              ${depAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#0284c7' }}>
                            <span>(-) Compra Equipo/Servicio {dep.equipmentProvider ? `(${dep.equipmentProvider})` : ''}:</span>
                            <span style={{ fontWeight: '700' }}>
                              -${(parseFloat(dep.equipmentExpense) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px dashed #86efac', paddingTop: '0.2rem' }}>
                            <strong style={{ color: '#166534', fontWeight: '800' }}>Dinero Real en Cuenta:</strong>
                            <strong style={{ color: '#15803d', fontSize: '0.92rem', fontWeight: '900' }}>
                              ${(dep.realUtility !== undefined ? dep.realUtility : (depAmount - (parseFloat(dep.equipmentExpense) || 0))).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </strong>
                          </div>
                        </div>
                      ) : (
                        <div style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          background: '#f8fafc',
                          padding: '0.4rem 0.6rem',
                          borderRadius: '6px',
                          fontSize: '0.78rem',
                          border: '1px solid #f1f5f9'
                        }}>
                          <span style={{ color: '#64748b', fontWeight: '600' }}>
                            Monto Depositado:
                          </span>

                          <strong style={{ color: '#047857', fontSize: '0.9rem', fontWeight: '800' }}>
                            ${depAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                          </strong>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Total Box Card 3: Desglose Integral de Por Depositar */}
          <div style={{
            background: 'linear-gradient(135deg, #f0fdf4, #dcfce7)',
            padding: '0.85rem 1rem',
            borderRadius: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.35rem',
            marginTop: '0.6rem',
            border: '1.5px solid #86efac'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', color: '#475569' }}>
              <span>{userRole === 'admin' ? '(+) Utilidad Real (edson):' : '(+) Total Facturas Cobradas:'}</span>
              <strong style={{ color: '#15803d', fontWeight: '800' }}>
                ${(userRole === 'admin' ? utilidadReal : totalIngresoTotal).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', color: '#475569' }}>
              <span>(-) Total Depósitos Realizados:</span>
              <strong style={{ color: '#0f172a', fontWeight: '800' }}>
                -${totalDepositosBrutos.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>

            <div style={{
              borderTop: '1.5px dashed #86efac',
              paddingTop: '0.35rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <strong style={{ fontSize: '0.88rem', color: porDepositar > 0 ? '#b45309' : '#166534', fontWeight: '800' }}>
                {porDepositar > 0 ? '⚠️ Por depositar:' : '✓ Por depositar:'}
              </strong>
              <strong style={{ fontSize: '1.25rem', color: porDepositar > 0 ? '#b45309' : '#15803d', fontWeight: '900' }}>
                ${porDepositar.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>
          </div>
        </div>

      </div>

      {/* Modal Nueva / Editar Factura con Soporte de Descuentos y Tasas Mixtas */}
      {showModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '580px' }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontWeight: '800', color: '#0f172a' }}>
                  {editingId ? 'Editar Factura' : 'Nueva Factura de Ingreso'}
                </h3>
                {formData.fileName && (
                  <span style={{ fontSize: '0.75rem', color: '#059669', background: '#ecfdf5', padding: '0.15rem 0.5rem', borderRadius: '6px', border: '1px solid #a7f3d0', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.25rem', fontWeight: '600' }}>
                    <UploadCloud size={13} /> XML: {formData.fileName} (Pendiente por defecto)
                  </span>
                )}
              </div>
              <button onClick={() => setShowModal(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1.3rem', cursor: 'pointer' }}>✕</button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1.05rem', overflowX: 'hidden' }}>
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '115px 158px 1fr', gap: '0.75rem', alignItems: 'end' }}>
                  <div className="form-group" style={{ minWidth: 0, margin: 0 }}>
                    <label className="form-label">Folio / Serie:</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="FK-659"
                      value={formData.folio}
                      onChange={(e) => setFormData({ ...formData, folio: e.target.value.toUpperCase() })}
                      onBlur={(e) => setFormData({ ...formData, folio: formatFolio(e.target.value) })}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '0.55rem 0.65rem' }}
                    />
                  </div>
                  <div className="form-group" style={{ minWidth: 0, margin: 0 }}>
                    <label className="form-label">Fecha:</label>
                    <input
                      type="date"
                      className="form-control"
                      value={formData.date}
                      onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                      required
                      style={{ width: '100%', boxSizing: 'border-box', padding: '0.55rem 0.6rem' }}
                    />
                  </div>
                  <div className="form-group" style={{ minWidth: 0, margin: 0 }}>
                    <label className="form-label">Método de Pago:</label>
                    <div style={{ background: '#f1f5f9', padding: '0.25rem', borderRadius: '11px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.25rem', height: '42px', boxSizing: 'border-box', alignItems: 'stretch' }}>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, paymentMethod: 'PUE' })}
                        title="Pago en Una sola Exhibición"
                        style={{
                          border: formData.paymentMethod === 'PUE' ? '1.5px solid #86efac' : '1.5px solid transparent',
                          borderRadius: '8px',
                          background: formData.paymentMethod === 'PUE' ? '#dcfce7' : 'transparent',
                          color: formData.paymentMethod === 'PUE' ? '#15803d' : '#64748b',
                          fontWeight: '800',
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          boxShadow: formData.paymentMethod === 'PUE' ? '0 2px 6px rgba(22,163,74,0.14)' : 'none',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        PUE
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, paymentMethod: 'PPD' })}
                        title="Pago en Parcialidades o Diferido"
                        style={{
                          border: formData.paymentMethod === 'PPD' ? '1.5px solid #86efac' : '1.5px solid transparent',
                          borderRadius: '8px',
                          background: formData.paymentMethod === 'PPD' ? '#dcfce7' : 'transparent',
                          color: formData.paymentMethod === 'PPD' ? '#15803d' : '#64748b',
                          fontWeight: '800',
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          boxShadow: formData.paymentMethod === 'PPD' ? '0 2px 6px rgba(22,163,74,0.14)' : 'none',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        PPD
                      </button>
                    </div>
                  </div>
                </div>

                {editingId && formData.accountingMonth && (
                  <div style={{
                    background: '#eef2ff',
                    border: '1px solid #c7d2fe',
                    borderRadius: '10px',
                    padding: '0.6rem 0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.6rem',
                    flexWrap: 'wrap',
                    fontSize: '0.8rem',
                    color: '#312e81'
                  }}>
                    <span>
                      ↩ Factura recorrida: contabiliza en <strong>{formatMonthKeyLabel(formData.accountingMonth)}</strong> (emisión original: {formatShortDate(formData.date)}).
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setFormData({ ...formData, accountingMonth: null })}
                      style={{ minHeight: '32px', padding: '0.25rem 0.65rem', fontSize: '0.74rem', fontWeight: '700', color: '#4338ca', borderColor: '#a5b4fc' }}
                    >
                      Devolver a su mes original
                    </button>
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Cliente:</label>
                  <select
                    className="form-control"
                    value={formData.clientName}
                    onChange={(e) => handleClientSelect(e.target.value)}
                    required
                  >
                    <option value="">-- Selecciona o escribe cliente --</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name} ({c.rfc}) - ISR: {c.appliesIsr ? 'SÍ (1.25%)' : 'NO'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">RFC del Cliente:</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="RFC del cliente..."
                    value={formData.rfc}
                    onChange={(e) => setFormData({ ...formData, rfc: e.target.value })}
                  />
                </div>

                {/* Segmented Selector for Tax Mode (Tasa Única vs Tasa Mixta) */}
                <div style={{ background: '#f1f5f9', padding: '0.35rem', borderRadius: '12px', display: 'flex', gap: '0.35rem' }}>
                  <button
                    type="button"
                    onClick={() => toggleMixedTaxMode(false)}
                    style={{
                      flex: 1,
                      padding: '0.55rem 0.8rem',
                      border: 'none',
                      borderRadius: '9px',
                      background: !formData.isMixedTax ? '#ffffff' : 'transparent',
                      color: !formData.isMixedTax ? '#047857' : '#64748b',
                      fontWeight: '800',
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      boxShadow: !formData.isMixedTax ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <Percent size={15} /> Tasa Única (8% o 16%)
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMixedTaxMode(true)}
                    style={{
                      flex: 1,
                      padding: '0.55rem 0.8rem',
                      border: 'none',
                      borderRadius: '9px',
                      background: formData.isMixedTax ? '#ffffff' : 'transparent',
                      color: formData.isMixedTax ? '#0369a1' : '#64748b',
                      fontWeight: '800',
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      boxShadow: formData.isMixedTax ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <Layers size={15} /> Tasas Mixtas (8% + 16%)
                  </button>
                </div>

                {/* Mode A: Single Rate with Subtotal, Descuentos & IVA */}
                {!formData.isMixedTax ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                    {/* Renglón 1: Subtotal e Input de Descuentos */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div className="form-group">
                        <label className="form-label">Subtotal (Importe Bruto):</label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          placeholder="Ej: 35720.00"
                          value={formData.subtotal}
                          onChange={(e) => handleSubtotalChange(e.target.value)}
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label className="form-label" style={{ color: '#dc2626', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <Tag size={14} color="#dc2626" /> (-) Descuentos:
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          placeholder="Ej: 1786.00"
                          style={{ borderColor: formData.discount ? '#fca5a5' : undefined }}
                          value={formData.discount}
                          onChange={(e) => handleDiscountChange(e.target.value)}
                        />
                      </div>
                    </div>

                    {/* Renglón 2: Base Imponible Neta & IVA Trasladado */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div className="form-group">
                        <label className="form-label" style={{ color: '#047857', fontWeight: '700' }}>
                          Base Gravable Neta:
                        </label>
                        <div style={{
                          background: '#f8fafc',
                          border: '1.5px solid #cbd5e1',
                          borderRadius: 'var(--radius-md)',
                          padding: '0.75rem 1rem',
                          minHeight: '44px',
                          display: 'flex',
                          alignItems: 'center',
                          fontWeight: '800',
                          color: '#0f172a',
                          fontSize: '0.95rem'
                        }}>
                          ${currentBaseNeta.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                      </div>

                      <div className="form-group">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <label className="form-label">IVA Trasladado:</label>
                          <div style={{ display: 'flex', gap: '0.35rem', fontSize: '0.75rem' }}>
                            <button
                              type="button"
                              onClick={() => handleIvaRateChange(8)}
                              style={{
                                background: formData.ivaRate === 8 ? '#0284c7' : '#e2e8f0',
                                color: formData.ivaRate === 8 ? '#ffffff' : '#475569',
                                border: 'none',
                                borderRadius: '4px',
                                padding: '0.15rem 0.45rem',
                                cursor: 'pointer',
                                fontWeight: '700'
                              }}
                            >
                              8% (Frontera)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleIvaRateChange(16)}
                              style={{
                                background: formData.ivaRate === 16 ? '#0284c7' : '#e2e8f0',
                                color: formData.ivaRate === 16 ? '#ffffff' : '#475569',
                                border: 'none',
                                borderRadius: '4px',
                                padding: '0.15rem 0.45rem',
                                cursor: 'pointer',
                                fontWeight: '700'
                              }}
                            >
                              16% (General)
                            </button>
                          </div>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          placeholder="Monto total IVA..."
                          value={formData.ivaTotal}
                          onChange={(e) => setFormData({ ...formData, ivaTotal: e.target.value })}
                          required
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Mode B: Mixed Rates (8% and 16% on same invoice) */
                  <div style={{ background: 'linear-gradient(145deg, #f0f9ff, #ecfdf5)', padding: '1rem', borderRadius: '14px', border: '1.5px solid #bae6fd', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                      {/* Base 8% */}
                      <div className="form-group">
                        <label className="form-label" style={{ color: '#0369a1', fontWeight: '700' }}>
                          Base Gravable al 8%:
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          placeholder="$0.00"
                          value={formData.subtotal8}
                          onChange={(e) => handleSubtotal8Change(e.target.value)}
                        />
                        <div style={{ fontSize: '0.75rem', color: '#0284c7', fontWeight: '700', marginTop: '0.2rem' }}>
                          IVA 8%: ${((parseFloat(formData.subtotal8) || 0) * 0.08).toFixed(2)}
                        </div>
                      </div>

                      {/* Base 16% */}
                      <div className="form-group">
                        <label className="form-label" style={{ color: '#0369a1', fontWeight: '700' }}>
                          Base Gravable al 16%:
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          placeholder="$0.00"
                          value={formData.subtotal16}
                          onChange={(e) => handleSubtotal16Change(e.target.value)}
                        />
                        <div style={{ fontSize: '0.75rem', color: '#0284c7', fontWeight: '700', marginTop: '0.2rem' }}>
                          IVA 16%: ${((parseFloat(formData.subtotal16) || 0) * 0.16).toFixed(2)}
                        </div>
                      </div>
                    </div>

                    {/* Consolidated Subtotal & Total IVA Preview */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem', paddingTop: '0.5rem', borderTop: '1px dashed #bae6fd' }}>
                      <div>
                        <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>Subtotal Consolidado:</span>
                        <div style={{ fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>
                          ${(parseFloat(formData.subtotal) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>IVA Total Trasladado:</span>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          className="form-control"
                          style={{ minHeight: '34px', padding: '0.3rem 0.6rem', fontWeight: '800', color: '#0284c7' }}
                          value={formData.ivaTotal}
                          onChange={(e) => setFormData({ ...formData, ivaTotal: e.target.value })}
                          required
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Retención ISR Checkbox */}
                <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                  <label style={{ fontSize: '0.9rem', fontWeight: '700', color: '#b45309', display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={formData.appliesIsr}
                      onChange={(e) => setFormData({ ...formData, appliesIsr: e.target.checked })}
                    />
                    ¿Aplica Retención de ISR para este Cliente?
                  </label>

                  {formData.appliesIsr && (
                    <div className="form-group" style={{ marginTop: '0.75rem' }}>
                      <label className="form-label">Tasa de Retención ISR:</label>
                      <div style={{ background: '#ffffff', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: '800', color: '#047857', fontSize: '0.88rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span>1.25% (Fijo Facturas)</span>
                        <span style={{ fontSize: '0.82rem', color: '#b45309' }}>-${currentIsrAmount.toFixed(2)}</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Estado de la Factura (PAGADA / PARCIAL ANTICIPO / PENDIENTE) */}
                <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <label className="form-label" style={{ fontWeight: '700', color: '#334155', margin: 0 }}>
                      Estado de Cobro de la Factura:
                    </label>
                    <label style={{ fontSize: '0.82rem', fontWeight: '700', color: '#0369a1', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', userSelect: 'none' }}>
                      <input
                        type="checkbox"
                        checked={formData.status === 'PARCIAL' || !!formData.hasPartialPayment}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setFormData(prev => ({
                            ...prev,
                            hasPartialPayment: checked,
                            status: checked ? 'PARCIAL' : (prev.status === 'PARCIAL' ? 'PAGADA' : prev.status),
                            paidAmount: checked ? prev.paidAmount : ''
                          }));
                        }}
                      />
                      ¿Tuvo pago parcial (Anticipo)?
                    </label>
                  </div>

                  <div style={{ background: '#f1f5f9', padding: '0.35rem', borderRadius: '12px', display: 'flex', gap: '0.35rem' }}>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, status: 'PAGADA', hasPartialPayment: false })}
                      style={{
                        flex: 1,
                        padding: '0.55rem 0.6rem',
                        border: 'none',
                        borderRadius: '9px',
                        background: formData.status === 'PAGADA' ? '#ffffff' : 'transparent',
                        color: formData.status === 'PAGADA' ? '#047857' : '#64748b',
                        fontWeight: '800',
                        fontSize: '0.78rem',
                        cursor: 'pointer',
                        boxShadow: formData.status === 'PAGADA' ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
                        transition: 'all 0.2s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <CheckCircle size={14} color={formData.status === 'PAGADA' ? '#10b981' : '#64748b'} /> PAGADA
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, status: 'PARCIAL', hasPartialPayment: true })}
                      style={{
                        flex: 1,
                        padding: '0.55rem 0.6rem',
                        border: 'none',
                        borderRadius: '9px',
                        background: formData.status === 'PARCIAL' ? '#ffffff' : 'transparent',
                        color: formData.status === 'PARCIAL' ? '#0369a1' : '#64748b',
                        fontWeight: '800',
                        fontSize: '0.78rem',
                        cursor: 'pointer',
                        boxShadow: formData.status === 'PARCIAL' ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
                        transition: 'all 0.2s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <DollarSign size={14} color={formData.status === 'PARCIAL' ? '#0284c7' : '#64748b'} /> PARCIAL
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, status: 'PENDIENTE', hasPartialPayment: false, paidAmount: '' })}
                      style={{
                        flex: 1,
                        padding: '0.55rem 0.6rem',
                        border: 'none',
                        borderRadius: '9px',
                        background: formData.status === 'PENDIENTE' ? '#ffffff' : 'transparent',
                        color: formData.status === 'PENDIENTE' ? '#b45309' : '#64748b',
                        fontWeight: '800',
                        fontSize: '0.78rem',
                        cursor: 'pointer',
                        boxShadow: formData.status === 'PENDIENTE' ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
                        transition: 'all 0.2s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <Clock size={14} color={formData.status === 'PENDIENTE' ? '#f59e0b' : '#64748b'} /> PENDIENTE
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, status: 'CANCELADA', hasPartialPayment: false, paidAmount: '', accountingMonth: null })}
                      style={{
                        flex: 1,
                        padding: '0.55rem 0.6rem',
                        border: 'none',
                        borderRadius: '9px',
                        background: formData.status === 'CANCELADA' ? '#ffffff' : 'transparent',
                        color: formData.status === 'CANCELADA' ? '#b91c1c' : '#64748b',
                        fontWeight: '800',
                        fontSize: '0.78rem',
                        cursor: 'pointer',
                        boxShadow: formData.status === 'CANCELADA' ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
                        transition: 'all 0.2s ease',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <Ban size={14} color={formData.status === 'CANCELADA' ? '#dc2626' : '#64748b'} /> CANCELADA
                    </button>
                  </div>

                  {/* Captura de Anticipo cuando es Pago Parcial */}
                  {formData.status === 'PARCIAL' && (() => {
                    const enteredAnticipo = parseFloat(formData.paidAmount) || 0;
                    const clampedAnticipo = Math.min(Math.max(0, currentTotalFactura), Math.max(0, enteredAnticipo));
                    const saldoRestante = Math.max(0, currentTotalFactura - clampedAnticipo);
                    return (
                      <div style={{ background: '#f0f9ff', border: '1.5px solid #bae6fd', borderRadius: '12px', padding: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem', alignItems: 'end' }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label className="form-label" style={{ color: '#0369a1', fontWeight: '800', fontSize: '0.8rem' }}>
                              Monto de Anticipo / Abonado ($):
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              max={currentTotalFactura > 0 ? currentTotalFactura.toFixed(2) : undefined}
                              className="form-control"
                              placeholder="Ej: 5000.00"
                              style={{ fontWeight: '800', color: '#0369a1', borderColor: '#38bdf8' }}
                              value={formData.paidAmount}
                              onChange={(e) => setFormData({ ...formData, paidAmount: e.target.value })}
                              required={formData.status === 'PARCIAL'}
                            />
                          </div>

                          <div style={{ background: '#ffffff', border: '1px solid #fed7aa', borderRadius: '10px', padding: '0.55rem 0.8rem', minHeight: '44px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                            <span style={{ fontSize: '0.7rem', color: '#9a3412', fontWeight: '700' }}>Saldo Restante por Pagar:</span>
                            <strong style={{ fontSize: '1rem', color: '#b45309', fontWeight: '900' }}>
                              ${saldoRestante.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </strong>
                          </div>
                        </div>

                        <div style={{ fontSize: '0.74rem', color: '#0369a1', lineHeight: '1.4' }}>
                          💡 Se sumarán <strong>${clampedAnticipo.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> a <em>Ingresos del Mes</em> y el saldo restante quedará en <em>Por Cobrar</em> hasta completar los pagos siguientes.
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Live Preview of Ingreso Total matching exact CFDI Breakdown */}
                <div style={{ background: '#ecfdf5', padding: '0.85rem 1.1rem', borderRadius: '12px', border: '1px solid #a7f3d0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <span style={{ fontSize: '0.8rem', fontWeight: '700', color: '#047857', display: 'block' }}>
                      {formData.status === 'PARCIAL' ? 'Total Factura (CFDI):' : 'Ingreso Total Cobrado (Total Factura):'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                      Subtotal (${(parseFloat(formData.subtotal) || 0).toFixed(2)}) {formData.discount ? `- Desc. ($${(parseFloat(formData.discount) || 0).toFixed(2)}) ` : ''}+ IVA (${(parseFloat(formData.ivaTotal) || 0).toFixed(2)}) - Retención ISR (${currentIsrAmount.toFixed(2)})
                    </span>
                  </div>
                  <strong style={{ fontSize: '1.2rem', color: '#047857', fontWeight: '800' }}>
                    ${currentTotalFactura.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Cancelar</button>
                <button type="submit" className="btn-primary">Guardar Factura</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Registrar / Editar Depósito a Cuenta */}
      {showDepositModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '520px' }}>
            <div className="modal-header">
              <h3 style={{ fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Landmark size={20} color="#10b981" /> {editingDepositId ? 'Editar Depósito a Cuenta' : 'Registrar Depósito a Cuenta'} {userRole === 'admin' ? '(Perfil Edson)' : '(Perfil Karla)'}
              </h3>
              <button onClick={() => setShowDepositModal(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1.3rem', cursor: 'pointer' }}>✕</button>
            </div>

            <form onSubmit={handleDepositSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: '700', color: '#334155' }}>
                    Concepto de transferencia:
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Ej: Cobro Factura FK-665"
                    value={depositFormData.concept}
                    onChange={(e) => setDepositFormData({ ...depositFormData, concept: e.target.value })}
                    required
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: '700', color: '#047857' }}>
                      Total a depositar ($):
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      className="form-control"
                      placeholder="$0.00"
                      style={{ fontWeight: '800', color: '#047857', fontSize: '1.05rem' }}
                      value={depositFormData.amount}
                      onChange={(e) => setDepositFormData({ ...depositFormData, amount: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: '700', color: '#334155' }}>
                      Fecha:
                    </label>
                    <input
                      type="date"
                      className="form-control"
                      value={depositFormData.date}
                      onChange={(e) => setDepositFormData({ ...depositFormData, date: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: '700', color: '#334155' }}>
                      Banco / Cuenta:
                    </label>
                    <select
                      className="form-control"
                      value={depositFormData.bankName}
                      onChange={(e) => setDepositFormData({ ...depositFormData, bankName: e.target.value })}
                    >
                      <option value="Santander">Santander</option>
                      <option value="BBVA">BBVA</option>
                      <option value="Banregio">Banregio</option>
                      <option value="NU">NU</option>
                      <option value="Stori">Stori</option>
                      <option value="Bank of America">Bank of America</option>
                      <option value="Mercado Pago">Mercado Pago</option>
                      <option value="Efectivo / Caja">Efectivo / Caja</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: '700', color: '#334155' }}>
                      Referencia:
                    </label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Ej: SPEI-99201"
                      value={depositFormData.reference}
                      onChange={(e) => setDepositFormData({ ...depositFormData, reference: e.target.value })}
                    />
                  </div>
                </div>

                {/* Sección de Gastos para Compra de Equipos / Servicios (Exclusivo para Edson / Admin) */}
                {userRole === 'admin' && (
                  <div style={{ background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '12px', padding: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', cursor: 'pointer', userSelect: 'none' }}>
                      <input
                        type="checkbox"
                        checked={depositFormData.appliesEquipmentExpense}
                        onChange={(e) => setDepositFormData({ ...depositFormData, appliesEquipmentExpense: e.target.checked })}
                        style={{ width: '18px', height: '18px', accentColor: '#0284c7', marginTop: '2px' }}
                      />
                      <div>
                        <strong style={{ color: '#0f172a', fontSize: '0.86rem', display: 'block' }}>
                          ¿Depósito para compra de equipo / servicio?
                        </strong>
                        <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          Resta el costo pagado a proveedores para calcular tu dinero real en cuenta ($15,000 en métricas)
                        </span>
                      </div>
                    </label>

                    {depositFormData.appliesEquipmentExpense && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', paddingTop: '0.5rem', borderTop: '1px dashed #cbd5e1' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                          <div className="form-group">
                            <label className="form-label" style={{ fontWeight: '700', color: '#0284c7', fontSize: '0.8rem' }}>
                              Monto Compra Equipo / Servicio ($):
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              className="form-control"
                              placeholder="$0.00"
                              style={{ fontWeight: '700', color: '#0284c7', borderColor: '#38bdf8' }}
                              value={depositFormData.equipmentExpense}
                              onChange={(e) => setDepositFormData({ ...depositFormData, equipmentExpense: e.target.value })}
                              required={depositFormData.appliesEquipmentExpense}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" style={{ fontWeight: '700', color: '#334155', fontSize: '0.8rem' }}>
                              Proveedor / Detalle:
                            </label>
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Ej: SYSCOM (Cámaras)"
                              value={depositFormData.equipmentProvider}
                              onChange={(e) => setDepositFormData({ ...depositFormData, equipmentProvider: e.target.value })}
                            />
                          </div>
                        </div>

                        {/* Live preview banner */}
                        <div style={{ background: '#ecfdf5', border: '1px solid #86efac', borderRadius: '8px', padding: '0.6rem 0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: '700', color: '#166534' }}>
                            Dinero Real en Cuenta (para Métricas):
                          </span>
                          <strong style={{ fontSize: '1.05rem', color: '#15803d', fontWeight: '800' }}>
                            ${Math.max(0, (parseFloat(depositFormData.amount) || 0) - (parseFloat(depositFormData.equipmentExpense) || 0)).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setShowDepositModal(false)}>Cancelar</button>
                <button type="submit" className="btn-primary" style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>
                  {editingDepositId ? 'Actualizar Depósito' : 'Guardar Depósito'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Registrar / Editar Otro Gasto */}
      {showOtherExpenseModal && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3 style={{ fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Receipt size={20} color="#b45309" /> {editingOtherExpenseId ? 'Editar Otro Gasto' : 'Registrar Otro Gasto'}
              </h3>
              <button onClick={() => setShowOtherExpenseModal(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1.3rem', cursor: 'pointer' }}>✕</button>
            </div>

            <form onSubmit={handleOtherExpenseSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: '700', color: '#334155' }}>
                    Concepto:
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Ej: Fletes / Gastos Operativos"
                    value={otherExpenseFormData.concept}
                    onChange={(e) => setOtherExpenseFormData({ ...otherExpenseFormData, concept: e.target.value })}
                    required
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: '700', color: '#dc2626' }}>
                      Monto Total ($):
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      className="form-control"
                      placeholder="$0.00"
                      style={{ fontWeight: '800', color: '#dc2626', fontSize: '1.05rem' }}
                      value={otherExpenseFormData.amount}
                      onChange={(e) => setOtherExpenseFormData({ ...otherExpenseFormData, amount: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" style={{ fontWeight: '700', color: '#334155' }}>
                      Fecha:
                    </label>
                    <input
                      type="date"
                      className="form-control"
                      value={otherExpenseFormData.date}
                      onChange={(e) => setOtherExpenseFormData({ ...otherExpenseFormData, date: e.target.value })}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setShowOtherExpenseModal(false)}>Cancelar</button>
                <button type="submit" className="btn-primary" style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)' }}>
                  {editingOtherExpenseId ? 'Actualizar Gasto' : 'Guardar Gasto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal / Pop-up de Control de Cobro y Abonos de Factura (PAGADA / PARCIAL / PENDIENTE) */}
      {statusConfirmModal.isOpen && statusConfirmModal.invoice && (() => {
        const inv = statusConfirmModal.invoice;
        const fin = getInvoiceFinancials(inv);
        const eff = getInvoiceEffectivePeriod(inv);
        const payMethod = normalizePaymentMethod(inv.paymentMethod ?? inv.payment_method);
        const nextMonthForInv = eff.key ? getNextMonthKey(eff.key) : null;
        const addVal = parseFloat(statusConfirmModal.paymentAddition) || 0;
        const projectedPaid = parseFloat(Math.min(fin.total, fin.paidAmount + Math.max(0, addVal)).toFixed(2));
        const projectedRemaining = parseFloat(Math.max(0, fin.total - projectedPaid).toFixed(2));
        const willComplete = fin.total > 0 && projectedPaid >= fin.total - 0.009;

        return (
          <div className="modal-overlay" style={{ zIndex: 1100 }}>
            <div className="modal-content" style={{ maxWidth: '500px', borderRadius: '18px', border: '1.5px solid rgba(255, 255, 255, 0.2)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
              <div className="modal-header" style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <div style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: fin.status === 'PAGADA' ? '#ecfdf5' : (fin.status === 'PARCIAL' ? '#e0f2fe' : '#fffbeb'),
                    border: `1.5px solid ${fin.status === 'PAGADA' ? '#a7f3d0' : (fin.status === 'PARCIAL' ? '#7dd3fc' : '#fde68a')}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: fin.status === 'PAGADA' ? '#059669' : (fin.status === 'PARCIAL' ? '#0284c7' : '#d97706')
                  }}>
                    {fin.status === 'PAGADA' ? <CheckCircle size={22} /> : (fin.status === 'PARCIAL' ? <DollarSign size={22} /> : <Clock size={22} />)}
                  </div>
                  <div>
                    <h3 style={{ fontWeight: '800', color: '#0f172a', margin: 0, fontSize: '1.12rem' }}>
                      Cobro y Pagos Parciales
                    </h3>
                    <span style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span>Factura {formatFolio(inv.folio)} • {inv.clientName}</span>
                      <span style={{
                        fontSize: '0.67rem',
                        fontWeight: '800',
                        padding: '0.08rem 0.38rem',
                        borderRadius: '5px',
                        background: payMethod === 'PPD' ? '#eef2ff' : '#f1f5f9',
                        color: payMethod === 'PPD' ? '#4338ca' : '#475569',
                        border: payMethod === 'PPD' ? '1px solid #c7d2fe' : '1px solid #cbd5e1'
                      }}>
                        {payMethod}
                      </span>
                      {eff.isRolledOver && (
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: '700',
                          color: '#b45309',
                          background: '#fffbeb',
                          border: '1px solid #fde68a',
                          borderRadius: '5px',
                          padding: '0.08rem 0.38rem'
                        }}>
                          ↩ {formatMonthKeyLabel(eff.originKey, true)} → {formatMonthKeyLabel(eff.key, true)}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setStatusConfirmModal({ isOpen: false, invoice: null, targetStatus: 'PAGADA', paymentAddition: '' })}
                  style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '1.3rem', cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>

              <div className="modal-body" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* Resumen financiero de la factura */}
                <div style={{
                  background: '#f8fafc',
                  border: '1.5px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '0.9rem 1.1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: '700' }}>Estado Actual:</span>
                    {fin.status === 'CANCELADA' ? (
                      <span className="badge" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Ban size={12} /> CANCELADA
                      </span>
                    ) : fin.status === 'PENDIENTE' ? (
                      <span className="badge badge-amber"><Clock size={12} /> PENDIENTE</span>
                    ) : fin.status === 'PARCIAL' ? (
                      <span className="badge" style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #7dd3fc' }}>
                        <DollarSign size={12} /> PARCIAL (ANTICIPO)
                      </span>
                    ) : (
                      <span className="badge badge-emerald"><CheckCircle size={12} /> PAGADA</span>
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                    <span style={{ color: '#475569', fontWeight: '600' }}>Total Comprobante:</span>
                    <strong style={{ color: '#0f172a', fontWeight: '800' }}>
                      ${fin.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                    <span style={{ color: '#047857', fontWeight: '600' }}>Total Abonado / Cobrado:</span>
                    <strong style={{ color: '#047857', fontWeight: '800' }}>
                      ${fin.paidAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </strong>
                  </div>

                  <div style={{ borderTop: '1px dashed #cbd5e1', paddingTop: '0.4rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: '700', color: '#b45309' }}>Saldo Restante por Cobrar:</span>
                    <strong style={{ fontSize: '1.15rem', fontWeight: '900', color: fin.remainingBalance > 0 ? '#b45309' : '#15803d' }}>
                      ${fin.remainingBalance.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </strong>
                  </div>
                </div>

                {/* Registrar Nuevo Abono (cuando hay saldo pendiente y no está cancelada) */}
                {fin.status !== 'PAGADA' && fin.status !== 'CANCELADA' && fin.remainingBalance > 0 && (
                  <form onSubmit={handleRegisterPartialPayment} style={{ background: '#f0f9ff', border: '1.5px solid #bae6fd', borderRadius: '12px', padding: '0.95rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label style={{ fontSize: '0.84rem', fontWeight: '800', color: '#0369a1' }}>
                        ➕ Sumar Nuevo Abono / Pago ($):
                      </label>
                      <button
                        type="button"
                        onClick={() => setStatusConfirmModal(prev => ({ ...prev, paymentAddition: fin.remainingBalance.toFixed(2) }))}
                        style={{ background: '#e0f2fe', border: '1px solid #7dd3fc', color: '#0369a1', borderRadius: '6px', padding: '0.2rem 0.5rem', fontSize: '0.72rem', fontWeight: '700', cursor: 'pointer' }}
                      >
                        Usar saldo (${fin.remainingBalance.toLocaleString('es-MX', { minimumFractionDigits: 2 })})
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={fin.remainingBalance.toFixed(2)}
                        className="form-control"
                        placeholder="Ej: 2500.00"
                        style={{ fontWeight: '800', color: '#0369a1', borderColor: '#38bdf8' }}
                        value={statusConfirmModal.paymentAddition}
                        onChange={(e) => setStatusConfirmModal(prev => ({ ...prev, paymentAddition: e.target.value }))}
                        required
                      />
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={addVal <= 0}
                        style={{ background: 'linear-gradient(135deg, #0284c7, #0369a1)', whiteSpace: 'nowrap', opacity: addVal <= 0 ? 0.6 : 1 }}
                      >
                        Registrar Abono
                      </button>
                    </div>

                    {addVal > 0 && (
                      <div style={{ fontSize: '0.76rem', color: willComplete ? '#15803d' : '#0369a1', fontWeight: '700' }}>
                        {willComplete
                          ? '✅ Este abono liquida el 100% de la factura y cambiará su estado a PAGADA.'
                          : `Nuevo abonado: $${projectedPaid.toLocaleString('es-MX', { minimumFractionDigits: 2 })} • Nuevo saldo restante: $${projectedRemaining.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`}
                      </div>
                    )}
                  </form>
                )}

                {/* Nota de impacto fiscal */}
                <div style={{ background: '#f8fafc', padding: '0.7rem 0.9rem', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '0.78rem', color: '#475569', lineHeight: '1.45' }}>
                  💡 <strong>Cálculo Proporcional Activo:</strong> En <em>Ingresos del Mes</em>, <em>Utilidad Real</em> y <em>Métricas</em> se contabiliza únicamente lo efectivamente cobrado (<strong>${fin.paidAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>).
                </div>
              </div>

              <div className="modal-footer" style={{ borderTop: '1px solid #e2e8f0', padding: '1rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setStatusConfirmModal({ isOpen: false, invoice: null, targetStatus: 'PAGADA', paymentAddition: '' })}
                  style={{ padding: '0.5rem 1rem' }}
                >
                  Cerrar
                </button>

                <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                  {fin.status !== 'PAGADA' && fin.status !== 'CANCELADA' && nextMonthForInv && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={isRollingOver}
                      onClick={() => handleRolloverSingleInvoice(inv)}
                      style={{
                        color: '#4338ca',
                        borderColor: '#c7d2fe',
                        background: '#eef2ff',
                        padding: '0.5rem 0.9rem',
                        fontSize: '0.82rem',
                        fontWeight: '700',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        opacity: isRollingOver ? 0.65 : 1
                      }}
                    >
                      <ArrowRightCircle size={14} />
                      {isRollingOver ? 'Moviendo...' : `Recorrer a ${formatMonthKeyLabel(nextMonthForInv, true)}`}
                    </button>
                  )}

                  {fin.status !== 'CANCELADA' && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => handleConfirmToggleStatus('CANCELADA')}
                      style={{
                        color: '#b91c1c',
                        borderColor: '#fecaca',
                        background: '#fef2f2',
                        padding: '0.5rem 0.9rem',
                        fontSize: '0.82rem',
                        fontWeight: '700',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <Ban size={14} /> Cancelar Factura
                    </button>
                  )}

                  {fin.status !== 'PENDIENTE' && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => handleConfirmToggleStatus('PENDIENTE')}
                      style={{ color: '#b45309', borderColor: '#fcd34d', background: '#fffbeb', padding: '0.5rem 0.9rem', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Clock size={14} /> Marcar PENDIENTE ($0)
                    </button>
                  )}

                  {fin.status !== 'PAGADA' && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => handleConfirmToggleStatus('PAGADA')}
                      style={{
                        background: 'linear-gradient(135deg, #059669, #10b981)',
                        boxShadow: '0 4px 14px rgba(16, 185, 129, 0.3)',
                        padding: '0.5rem 1.1rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem'
                      }}
                    >
                      <CheckCircle size={16} /> Liquidar 100% (PAGADA)
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Tarjeta Flotante de Fin de Mes / Pendientes del Mes Pasado */}
      {rolloverPrompt.shouldPrompt && !isRolloverDismissed && (
        <div
          role="dialog"
          aria-label="Recorrer facturas pendientes al siguiente mes"
          style={{
            position: 'fixed',
            bottom: isMobile ? '1rem' : '1.5rem',
            right: isMobile ? '1rem' : '1.5rem',
            left: isMobile ? '1rem' : 'auto',
            width: isMobile ? 'auto' : '420px',
            maxWidth: 'calc(100vw - 2rem)',
            zIndex: 950,
            background: '#ffffff',
            borderRadius: '18px',
            border: '1.5px solid #c7d2fe',
            boxShadow: '0 20px 50px -12px rgba(30, 27, 75, 0.28), 0 0 0 1px rgba(99, 102, 241, 0.08)',
            overflow: 'hidden'
          }}
        >
          <div style={{
            background: rolloverPrompt.mode === 'overdue'
              ? 'linear-gradient(135deg, #4338ca, #6366f1)'
              : 'linear-gradient(135deg, #0f172a, #4338ca)',
            color: '#ffffff',
            padding: '0.9rem 1.15rem',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <ArrowRightCircle size={22} style={{ marginTop: '0.1rem', flexShrink: 0 }} />
              <div>
                <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '800', lineHeight: 1.25 }}>
                  {rolloverPrompt.candidates.length} {rolloverPrompt.candidates.length === 1 ? 'factura sin reflejar pago' : 'facturas sin reflejar pago'}
                </h4>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.76rem', opacity: 0.92, lineHeight: 1.35 }}>
                  {rolloverPrompt.mode === 'overdue'
                    ? `Pendientes de meses anteriores. ¿Recorrer para ${formatMonthKeyLabel(rolloverPrompt.targetMonthKey)}?`
                    : `Cierre de mes detectado. ¿Recorrer para ${formatMonthKeyLabel(rolloverPrompt.targetMonthKey)}?`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismissRollover}
              aria-label="Cerrar aviso por hoy"
              style={{ background: 'rgba(255,255,255,0.16)', border: 'none', color: '#ffffff', borderRadius: '8px', width: '28px', height: '28px', cursor: 'pointer', flexShrink: 0, fontWeight: '700' }}
            >
              ✕
            </button>
          </div>

          <div style={{ padding: '0.9rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ maxHeight: '190px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.45rem', paddingRight: '0.15rem' }}>
              {rolloverPrompt.candidates.map((inv) => {
                const fin = getInvoiceFinancials(inv);
                const eff = getInvoiceEffectivePeriod(inv);
                const payMethod = normalizePaymentMethod(inv.paymentMethod ?? inv.payment_method);
                const checked = selectedRolloverIds.includes(inv.id);

                return (
                  <div
                    key={inv.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      padding: '0.55rem 0.7rem',
                      minHeight: '44px',
                      borderRadius: '10px',
                      border: `1px solid ${checked ? '#818cf8' : '#e2e8f0'}`,
                      background: checked ? '#eef2ff' : '#f8fafc'
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0, flex: 1, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleRolloverCandidate(inv.id)}
                        disabled={isRollingOver}
                        style={{ width: '16px', height: '16px', accentColor: '#4f46e5', flexShrink: 0 }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.82rem', color: '#0f172a' }}>{formatFolio(inv.folio)}</strong>
                          <span style={{
                            fontSize: '0.64rem',
                            fontWeight: '800',
                            padding: '0.06rem 0.34rem',
                            borderRadius: '4px',
                            background: payMethod === 'PPD' ? '#4f46e5' : '#cbd5e1',
                            color: payMethod === 'PPD' ? '#ffffff' : '#334155'
                          }}>
                            {payMethod}
                          </span>
                          <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                            {formatMonthKeyLabel(eff.key, true)}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#475569', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {inv.clientName}
                        </div>
                      </div>
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
                      <strong style={{ fontSize: '0.82rem', color: '#b45309', whiteSpace: 'nowrap' }}>
                        ${fin.remainingBalance.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                      </strong>
                      <button
                        type="button"
                        disabled={isRollingOver}
                        onClick={() => handleCancelInvoiceQuick(inv)}
                        title="Marcar esta factura como CANCELADA (no será pagada)"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.22rem',
                          padding: '0.28rem 0.5rem',
                          minHeight: '30px',
                          borderRadius: '7px',
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          fontSize: '0.7rem',
                          fontWeight: '700',
                          cursor: isRollingOver ? 'not-allowed' : 'pointer'
                        }}
                      >
                        <Ban size={12} /> Cancelar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.55rem' }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={isRollingOver}
                onClick={handleDismissRollover}
                style={{ minHeight: '40px', padding: '0.45rem 0.9rem', fontSize: '0.8rem' }}
              >
                Ahora no
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={isRollingOver || selectedRolloverIds.length === 0}
                onClick={handleConfirmRollover}
                style={{
                  flex: 1,
                  minHeight: '40px',
                  padding: '0.45rem 0.95rem',
                  fontSize: '0.82rem',
                  background: 'linear-gradient(135deg, #4338ca, #4f46e5)',
                  opacity: isRollingOver || selectedRolloverIds.length === 0 ? 0.6 : 1,
                  justifyContent: 'center'
                }}
              >
                {isRollingOver
                  ? 'Recorriendo...'
                  : `Recorrer seleccionadas (${selectedRolloverIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
