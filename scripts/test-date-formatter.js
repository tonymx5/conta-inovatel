import assert from 'node:assert/strict';
import { getLocalDateISO } from '../src/utils/dateFormatter.js';

console.log('🧪 Iniciando pruebas unitarias de fechas locales (getLocalDateISO)...');

// 1. Fecha nocturna (23:45 hora local) que en UTC cruzaría al día/año siguiente en zonas negativas (MX)
const lateNightYearEnd = new Date(2026, 11, 31, 23, 45, 0);
assert.equal(getLocalDateISO(lateNightYearEnd), '2026-12-31', 'No debe brincar al 2027-01-01 por UTC');

// 2. Mes y día de un solo dígito (padding con cero)
const earlyJan = new Date(2026, 0, 5, 22, 30, 0);
assert.equal(getLocalDateISO(earlyJan), '2026-01-05', 'Debe rellenar mes y día con cero a la izquierda');

// 3. Fallback seguro ante fechas inválidas o argumentos nulos
const isoPattern = /^\d{4}-\d{2}-\d{2}$/;
assert.match(getLocalDateISO(), isoPattern, 'Sin argumentos debe devolver YYYY-MM-DD');
assert.match(getLocalDateISO(null), isoPattern, 'Con null debe devolver fecha local válida');
assert.match(getLocalDateISO(new Date('invalid')), isoPattern, 'Con Date inválida debe devolver fecha local válida');

console.log('✅ Pruebas de fechas locales (getLocalDateISO) superadas.');
