// Utilidad pura para normalización financiera, pagos parciales (anticipos)
// y cálculo proporcional de impuestos por factura emitida.

/**
 * Normaliza los totales, el estado real de cobro ('PAGADA' | 'PARCIAL' | 'PENDIENTE')
 * y los montos proporcionales efectivamente cobrados de una factura.
 */
export function getInvoiceFinancials(inv) {
  const subtotal = parseFloat(inv?.subtotal) || 0;
  const discount = parseFloat(inv?.discount) || 0;
  const baseNeta = inv?.baseNeta !== undefined && inv?.baseNeta !== null
    ? (parseFloat(inv.baseNeta) || 0)
    : Math.max(0, subtotal - discount);
  const ivaTotal = parseFloat(inv?.ivaTotal) || 0;
  const appliesIsr = inv?.appliesIsr !== false;
  const isrRetained = appliesIsr
    ? (inv?.isrRetained !== undefined && inv?.isrRetained !== null
        ? (parseFloat(inv.isrRetained) || 0)
        : parseFloat((baseNeta * 0.0125).toFixed(2)))
    : 0;
  const total = parseFloat((baseNeta + ivaTotal - isrRetained).toFixed(2));

  const rawStatus = String(inv?.status || 'PAGADA').toUpperCase().trim();
  const hasPartialFlag = !!(inv?.hasPartialPayment ?? inv?.has_partial_payment);
  const rawPaid = parseFloat(inv?.paidAmount ?? inv?.paid_amount);

  let status = rawStatus;
  let paidAmount = 0;
  let hasPartialPayment = hasPartialFlag;

  if (status === 'CANCELADA' || status === 'CANCELADO') {
    status = 'CANCELADA';
    hasPartialPayment = false;
    paidAmount = 0;
  } else if (status === 'PAGADA') {
    paidAmount = total;
  } else if (status === 'PARCIAL' || (status !== 'PENDIENTE' && hasPartialFlag)) {
    const clamped = Number.isFinite(rawPaid) ? Math.min(total, Math.max(0, rawPaid)) : 0;
    paidAmount = parseFloat(clamped.toFixed(2));
    if (total > 0 && paidAmount >= total - 0.009) {
      status = 'PAGADA';
      paidAmount = total;
    } else if (paidAmount <= 0) {
      status = 'PENDIENTE';
      hasPartialPayment = false;
      paidAmount = 0;
    } else {
      status = 'PARCIAL';
      hasPartialPayment = true;
    }
  } else if (status === 'PENDIENTE' && hasPartialFlag && Number.isFinite(rawPaid) && rawPaid > 0) {
    const clamped = Math.min(total, Math.max(0, rawPaid));
    paidAmount = parseFloat(clamped.toFixed(2));
    if (total > 0 && paidAmount >= total - 0.009) {
      status = 'PAGADA';
      paidAmount = total;
    } else {
      status = 'PARCIAL';
      hasPartialPayment = true;
    }
  } else {
    status = 'PENDIENTE';
    hasPartialPayment = false;
    paidAmount = 0;
  }

  const remainingBalance = status === 'CANCELADA'
    ? 0
    : parseFloat(Math.max(0, total - paidAmount).toFixed(2));
  const collectionRatio = status === 'PAGADA' ? 1 : (status === 'CANCELADA' ? 0 : (total > 0 ? paidAmount / total : 0));

  return {
    subtotal,
    discount,
    baseNeta,
    ivaTotal,
    appliesIsr,
    isrRetained,
    total,
    status,
    hasPartialPayment,
    paidAmount,
    remainingBalance,
    collectionRatio,
    collectedSubtotal: parseFloat((subtotal * collectionRatio).toFixed(2)),
    collectedIva: parseFloat((ivaTotal * collectionRatio).toFixed(2)),
    collectedIsr: parseFloat((isrRetained * collectionRatio).toFixed(2))
  };
}

/**
 * Normaliza el método de pago CFDI SAT a las 2 opciones válidas: 'PUE' | 'PPD'.
 */
export function normalizePaymentMethod(value) {
  return String(value || '').toUpperCase().trim() === 'PPD' ? 'PPD' : 'PUE';
}

/**
 * Normaliza un mes contable al formato 'YYYY-MM' válido (01..12).
 * Devuelve null si el valor está vacío o no es válido.
 */
export function normalizeAccountingMonth(value) {
  if (!value) return null;
  const clean = String(value).trim();
  const match = clean.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const monthNum = parseInt(match[2], 10);
  if (monthNum < 1 || monthNum > 12) return null;
  return `${match[1]}-${match[2]}`;
}

/**
 * Calcula la clave del mes siguiente a partir de 'YYYY-MM'.
 * Ejemplo: '2026-12' -> '2027-01'.
 */
export function getNextMonthKey(yearMonthKey) {
  const normalized = normalizeAccountingMonth(yearMonthKey);
  if (!normalized) return null;
  const [yearStr, monthStr] = normalized.split('-');
  let year = parseInt(yearStr, 10);
  let month = parseInt(monthStr, 10) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function extractYearMonthFromDate(dateStr) {
  if (!dateStr) return null;
  const clean = String(dateStr).trim().split('T')[0];
  const parts = clean.split('-');
  if (parts.length < 2) return null;
  const year = parts[0];
  const monthNum = parseInt(parts[1], 10);
  if (!/^\d{4}$/.test(year) || Number.isNaN(monthNum) || monthNum < 1 || monthNum > 12) {
    return null;
  }
  const month = String(monthNum).padStart(2, '0');
  return { year, month, key: `${year}-${month}` };
}

/**
 * Obtiene el período contable efectivo de una factura.
 * Respeta la fecha original de emisión (`date`) y, si existe un `accountingMonth`
 * distinto al mes de emisión, la factura contabiliza en ese mes destino.
 */
export function getInvoiceEffectivePeriod(inv) {
  const origin = extractYearMonthFromDate(inv?.date);
  const originYear = origin?.year || null;
  const originMonth = origin?.month || null;
  const originKey = origin?.key || null;

  const accMonth = normalizeAccountingMonth(inv?.accountingMonth ?? inv?.accounting_month);

  if (accMonth && accMonth !== originKey) {
    const [year, month] = accMonth.split('-');
    return {
      year,
      month,
      key: accMonth,
      originYear,
      originMonth,
      originKey,
      isRolledOver: true
    };
  }

  return {
    year: originYear,
    month: originMonth,
    key: originKey,
    originYear,
    originMonth,
    originKey,
    isRolledOver: false
  };
}

/**
 * Evalúa si debe mostrarse la tarjeta flotante para recorrer facturas
 * pendientes/parciales al mes actual (atrasadas) o al mes siguiente (cierre de mes).
 */
export function getRolloverPromptData(invoices = [], referenceDate = new Date()) {
  const ref = referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
    ? referenceDate
    : new Date();
  const year = ref.getFullYear();
  const monthNum = ref.getMonth() + 1;
  const day = ref.getDate();
  const currentKey = `${year}-${String(monthNum).padStart(2, '0')}`;
  const daysInMonth = new Date(year, monthNum, 0).getDate();
  const isMonthEndWindow = (daysInMonth - day) <= 2;

  const sortCandidates = (list) => {
    return list.sort((a, b) => {
      const methodA = normalizePaymentMethod(a?.paymentMethod ?? a?.payment_method);
      const methodB = normalizePaymentMethod(b?.paymentMethod ?? b?.payment_method);
      if (methodA !== methodB) {
        return methodA === 'PPD' ? -1 : 1;
      }
      return String(b?.date || '').localeCompare(String(a?.date || ''));
    });
  };

  const unpaid = (invoices || []).filter((inv) => {
    if (!inv) return false;
    const fin = getInvoiceFinancials(inv);
    return fin.status === 'PENDIENTE' || fin.status === 'PARCIAL';
  });

  // Prioridad 1: Facturas no liquidadas de meses anteriores al mes actual
  const overdueCandidates = unpaid.filter((inv) => {
    const eff = getInvoiceEffectivePeriod(inv);
    return !!eff.key && eff.key < currentKey;
  });

  if (overdueCandidates.length > 0) {
    return {
      shouldPrompt: true,
      mode: 'overdue',
      targetMonthKey: currentKey,
      candidates: sortCandidates(overdueCandidates)
    };
  }

  // Prioridad 2: Últimos 3 días del mes actual con facturas no liquidadas
  if (isMonthEndWindow) {
    const monthEndCandidates = unpaid.filter((inv) => {
      const eff = getInvoiceEffectivePeriod(inv);
      return eff.key === currentKey;
    });

    if (monthEndCandidates.length > 0) {
      return {
        shouldPrompt: true,
        mode: 'month_end',
        targetMonthKey: getNextMonthKey(currentKey),
        candidates: sortCandidates(monthEndCandidates)
      };
    }
  }

  return {
    shouldPrompt: false,
    mode: null,
    targetMonthKey: null,
    candidates: []
  };
}
