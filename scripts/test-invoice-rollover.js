// Pruebas unitarias y de integración para método de pago (PUE/PPD) y recorrido mensual de facturas
import assert from 'node:assert/strict';
import {
  getInvoiceFinancials,
  normalizePaymentMethod,
  normalizeAccountingMonth,
  getNextMonthKey,
  getInvoiceEffectivePeriod,
  getRolloverPromptData
} from '../src/utils/invoicePaymentUtils.js';
import { buildMonthlyProviderAndIncomeSummary } from '../src/utils/monthlyForecastUtils.js';

// 1. Normalización de método de pago SAT (PUE / PPD)
assert.equal(normalizePaymentMethod('PPD'), 'PPD');
assert.equal(normalizePaymentMethod('ppd'), 'PPD');
assert.equal(normalizePaymentMethod('  ppd  '), 'PPD');
assert.equal(normalizePaymentMethod('PUE'), 'PUE');
assert.equal(normalizePaymentMethod(''), 'PUE');
assert.equal(normalizePaymentMethod(undefined), 'PUE');
assert.equal(normalizePaymentMethod(null), 'PUE');

// 2. Normalización de mes contable y avance de mes (incluyendo cruce de año)
assert.equal(normalizeAccountingMonth('2026-12'), '2026-12');
assert.equal(normalizeAccountingMonth('2026-13'), null);
assert.equal(normalizeAccountingMonth('2026-00'), null);
assert.equal(normalizeAccountingMonth(''), null);
assert.equal(normalizeAccountingMonth(null), null);

assert.equal(getNextMonthKey('2026-11'), '2026-12');
assert.equal(getNextMonthKey('2026-12'), '2027-01');
assert.equal(getNextMonthKey('invalid'), null);

// 3. Período contable efectivo (conserva fecha real de emisión)
const fk769Original = {
  id: 'inv-769',
  folio: 'FK-769',
  clientName: 'CLIENTE DEMO',
  date: '2026-11-28',
  paymentMethod: 'PPD',
  accountingMonth: null,
  subtotal: 10000,
  discount: 0,
  ivaTotal: 800,
  appliesIsr: true,
  isrRetained: 125,
  status: 'PENDIENTE'
};

const effOrig = getInvoiceEffectivePeriod(fk769Original);
assert.equal(effOrig.key, '2026-11');
assert.equal(effOrig.originKey, '2026-11');
assert.equal(effOrig.isRolledOver, false);

const fk769Rolled = { ...fk769Original, accountingMonth: '2026-12' };
const effRolled = getInvoiceEffectivePeriod(fk769Rolled);
assert.equal(effRolled.key, '2026-12');
assert.equal(effRolled.year, '2026');
assert.equal(effRolled.month, '12');
assert.equal(effRolled.originKey, '2026-11');
assert.equal(effRolled.isRolledOver, true);

const fk769SameMonth = { ...fk769Original, accountingMonth: '2026-11' };
const effSame = getInvoiceEffectivePeriod(fk769SameMonth);
assert.equal(effSame.key, '2026-11');
assert.equal(effSame.isRolledOver, false);

// 4. Detección inteligente de la tarjeta flotante (fin de mes y atrasadas)
// 4a. Día normal (15 nov) con pendiente de noviembre -> NO molesta
const promptMidMonth = getRolloverPromptData([fk769Original], new Date(2026, 10, 15));
assert.equal(promptMidMonth.shouldPrompt, false);
assert.equal(promptMidMonth.mode, null);
assert.equal(promptMidMonth.candidates.length, 0);

// 4b. Últimos 3 días de noviembre (29 nov) -> month_end hacia 2026-12
const fk770Pue = {
  ...fk769Original,
  id: 'inv-770',
  folio: 'FK-770',
  date: '2026-11-29',
  paymentMethod: 'PUE'
};
const promptMonthEnd = getRolloverPromptData([fk770Pue, fk769Original], new Date(2026, 10, 29));
assert.equal(promptMonthEnd.shouldPrompt, true);
assert.equal(promptMonthEnd.mode, 'month_end');
assert.equal(promptMonthEnd.targetMonthKey, '2026-12');
assert.equal(promptMonthEnd.candidates.length, 2);
// PPD se ordena primero
assert.equal(promptMonthEnd.candidates[0].id, 'inv-769');

// 4c. Inicio de diciembre (2 dic) con FK-769 aún en noviembre -> overdue hacia 2026-12
const promptOverdue = getRolloverPromptData([fk769Original], new Date(2026, 11, 2));
assert.equal(promptOverdue.shouldPrompt, true);
assert.equal(promptOverdue.mode, 'overdue');
assert.equal(promptOverdue.targetMonthKey, '2026-12');
assert.equal(promptOverdue.candidates.length, 1);

// 4d. Una vez recorrida a 2026-12 en 2 dic -> ya no dispara alerta
const promptAfterRollover = getRolloverPromptData([fk769Rolled], new Date(2026, 11, 2));
assert.equal(promptAfterRollover.shouldPrompt, false);

// 5. Integración con buildMonthlyProviderAndIncomeSummary (sin duplicar en noviembre)
const fk769PaidInDec = { ...fk769Rolled, status: 'PAGADA' };
const summary = buildMonthlyProviderAndIncomeSummary([fk769PaidInDec], [], '2026', new Date(2026, 11, 15));
const novRow = summary.monthlyRows.find((r) => r.key === '2026-11');
const decRow = summary.monthlyRows.find((r) => r.key === '2026-12');
assert.equal(novRow, undefined, 'La factura recorrida a diciembre no debe duplicarse en noviembre');
assert.ok(decRow, 'Debe existir fila de diciembre');
assert.equal(decRow.incomeCollected, 10675);

// 6. Facturas CANCELADAS: $0 cobrado, $0 por cobrar, excluidas del POP y del resumen mensual
const fk698Cancelled = {
  id: 'inv-698',
  folio: 'FK-698',
  clientName: 'EDGAR SOTO',
  date: '2026-09-15',
  paymentMethod: 'PUE',
  accountingMonth: null,
  subtotal: 450,
  discount: 0,
  ivaTotal: 36,
  appliesIsr: false,
  isrRetained: 0,
  status: 'CANCELADA'
};
const finCancelled = getInvoiceFinancials(fk698Cancelled);
assert.equal(finCancelled.status, 'CANCELADA');
assert.equal(finCancelled.paidAmount, 0);
assert.equal(finCancelled.remainingBalance, 0);
assert.equal(finCancelled.collectedIva, 0);
assert.equal(finCancelled.collectedIsr, 0);

const promptWithCancelled = getRolloverPromptData([fk698Cancelled], new Date(2026, 11, 31));
assert.equal(promptWithCancelled.shouldPrompt, false, 'Las facturas CANCELADAS no deben aparecer en el POP');

const summaryCancelled = buildMonthlyProviderAndIncomeSummary([fk698Cancelled], [], '2026', new Date(2026, 11, 31));
assert.equal(summaryCancelled.monthlyRows.length, 0, 'Las facturas CANCELADAS no deben sumar en el resumen mensual');

console.log('✓ test-invoice-rollover.js: Todos los casos PUE/PPD, CANCELADA y recorrido mensual pasaron correctamente.');
