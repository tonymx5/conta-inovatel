# 📜 BITACORA.md — Conta Inovatel

## 📅 Sesión: 31 de Diciembre 2026 — Auditoría Funcional Integral (`AUDITA FUNCIONALIDAD` → `EJECUTA` → `CALIFICA`)
- **Fechas Locales (`src/utils/dateFormatter.js`, `src/services/ocrService.js`, `src/services/storageService.js`, módulos UI):** Agregada `getLocalDateISO()` eliminando el uso de `new Date().toISOString().split('T')[0]` en formularios y filtros para evitar el brinco de día tras las 16:00–18:00 MX. Agregada suite unitaria `scripts/test-date-formatter.js` en `npm test`.
- **RBAC en Render y Sesión (`src/App.jsx`):** Definido `ADMIN_ONLY_TABS` (`agenda`, `other_income`, `provider_deductions`, `expenses`, `analytics`, `investments`) protegiendo tanto `<main>` como los cierres/redirecciones por login, lock e inactividad.
- **Mutaciones `async/await` & Estado (`ExpensesModule.jsx`, `InvestmentsModule.jsx`, `AgendaModule.jsx`):** Agregado `await` en todas las llamadas asíncronas de `storageService`, preservado el estado `completed` al editar eventos de agenda y validada la tasa `isrEstimatedRate` con `Number.isFinite` para soportar `0%` sin caer al fallback `2.5`.
- **Sincronización y Categorías (`src/services/storageService.js`, `ProviderDeductionsModule.jsx`, `InvoicesModule.jsx`):** `deductibles` y `other_expenses` usan la nube como fuente de verdad evitando resurrección de borrados; `category`/`sector` sincronizados bidireccionalmente; `getBankAccounts`/`getCardExpenses` dejan de reinyectar mocks en cada lectura; `rolledOverPendingInView` filtra explícitamente `PENDIENTE`/`PARCIAL`.
- **Gobernanza & PWA (`GEMINI.md`, `public/sw.js`):** Documentada regla local de fechas locales, `await` y `ADMIN_ONLY_TABS`; Service Worker actualizado a `conta-inovatel-v2.17-live`.

---

## 📅 Sesión: 31 de Diciembre 2026 — Método de Pago SAT (PUE/PPD) y Recorrido Mensual de Facturas
- **Base de Datos & RPC (`supabase_invoice_rollover_migration.sql`, `supabase/schema.sql`, `scripts/audit-supabase.js`, `bin/audit-db.js`):** Agregadas columnas `payment_method` (`'PUE' | 'PPD'`, default `'PUE'`) y `accounting_month` (`'YYYY-MM' | NULL`) a `public.invoices` sin sobrescribir `date`; actualizada RPC `crear_factura_completa` (DROP firma previa 20 params + CREATE 22 params + `REVOKE ... FROM PUBLIC, anon`). Validado en vivo en Supabase (10/10 tablas HTTP 200, 23 columnas en `invoices`, `anon` bloqueado).
- **Fuente Única de Verdad (`src/utils/invoicePaymentUtils.js`):** Agregadas `normalizePaymentMethod`, `normalizeAccountingMonth`, `getNextMonthKey`, `getInvoiceEffectivePeriod` y `getRolloverPromptData` (hora local).
- **Parser XML & Dual-Sync (`src/services/ocrService.js`, `src/services/storageService.js`):** Autodetección de `@_MetodoPago` en CFDI XML y método DB-First `rolloverInvoicesToMonth` con fallback progresivo `PGRST204` y auditoría `RECORRER_FACTURAS_MES`.
- **Consumidores E2E (`src/components/InvoicesModule.jsx`, `src/components/ProviderDeductionsModule.jsx`, `src/components/AnalyticsModule.jsx`, `src/utils/monthlyForecastUtils.js`):** Conectados a `getInvoiceEffectivePeriod`. En `InvoicesModule.jsx`: selector `PUE`/`PPD` junto a Fecha, badges y origen `↩ De [Mes]`, banner de anotación del mes, botón individual de recorrido y tarjeta flotante de fin de mes / atrasadas (con preselección `PPD`).
- **Estado `CANCELADA` E2E (`src/utils/invoicePaymentUtils.js`, `src/utils/monthlyForecastUtils.js`, `src/services/storageService.js`, `src/components/InvoicesModule.jsx`, `supabase_invoice_rollover_migration.sql`):** Soporte completo de cancelación de facturas conservando folio histórico (`$0.00` en ingresos, IVA, ISR y *Por Cobrar*; excluidas del POP y de proyecciones), botón rápido **`Cancelar`** directo en la tarjeta flotante y modal de estado, respaldo automático `rpcReturnedWrongStatus` y casos unitarios en `test-invoice-rollover.js`.
- **UI Modal Factura:** Rediseñada la fila superior en `InvoicesModule.jsx` (`115px 158px 1fr`) con `Folio`, `Fecha` y selector compacto `PUE`/`PPD` en una sola fila sin scroll lateral (`overflowX: 'hidden'`) y sombreado verde claro (`#dcfce7`) para el método activo.
- **Pruebas & PWA:** Agregado `scripts/test-invoice-rollover.js` en `npm test` (5/5 suites en verde) y Service Worker actualizado a `conta-inovatel-v2.16-live`.

---

## 📅 Sesión: 20 de Diciembre 2026 — Blindaje 2FA TOTP (MFA Admin) & Higiene de Documentación
- **Utilidades y Componentes MFA (`src/utils/mfaUtils.js`, `src/components/AdminMfaSetupCard.jsx`, `src/components/MfaChallengeModal.jsx`):** Implementación nativa con `supabase.auth.mfa` (AAL2 TOTP) exclusiva para el perfil Administrador (sin afectar el flujo operativo de Karla). Incluye QR SVG convertido a `data:image/svg+xml` (anti-XSS), copia de clave secreta, verificación de 6 dígitos y desactivación con confirmación + registro en `audit_logs`.
- **Integración E2E (`src/services/securityService.js`, `src/components/ConfigModal.jsx`, `src/components/LoginGateModal.jsx`, `src/components/RestrictedModal.jsx`, `src/App.jsx`):** Reto 2FA automático al iniciar sesión, al desbloquear módulos restringidos desde Karla y al reanudar una sesión `aal1` con factor verificado (pausando la sincronización hasta validar AAL2).
- **Higiene de Documentación & Pruebas (`CONTEXTO.md`, `GEMINI.md`, `README.md`, `BITACORA.md`, `scripts/test-auth-resilience.js`):** Eliminadas todas las credenciales literales de `*.md` y agregadas 7 pruebas unitarias para utilidades MFA.
- **Seguridad de Dependencias (`package-lock.json`, commit `8c890be`):** Actualizado `fast-xml-parser` a `5.12.1` vía `npm audit fix` (`npm audit --omit=dev`: `0` vulnerabilidades) y validado parseo CFDI 4.0.
- **PWA & Despliegue:** Service Worker actualizado a `conta-inovatel-v2.12-live`, commits `88d95f4` y `8c890be` en `origin/main` (https://conta.inovatel.mx HTTP 200, `/api/health` OK).

---

## 📅 Sesión: 11 de Diciembre 2026 — Blindaje de Sync Post-Login y Resiliencia de Red en Auth
- **Sincronización Zero-Trust (`src/App.jsx`, `src/services/storageService.js`):** Condicionados `syncFromSupabase()`, Realtime y Polling 30s a sesión JWT válida (`getSession()`, preservando sesión local si `getSession()` falla por red); reemplazo de `.single()` por `.maybeSingle()` en `tax_config` (elimina `406`), `Promise.resolve(...)` en `agenda_events` y limpieza de listeners globales en `unsubscribeRealtime()`.
- **Resiliencia de Red en Login (`src/utils/authNetworkUtils.js`, `src/services/securityService.js`):** Detección de modo offline (`navigator.onLine === false`), clasificación ampliada de errores de red (incluyendo `Load failed` de Safari/iOS PWA y `AuthRetryableFetchError`), 1 reintento automático (800 ms) ante micro-cortes y corte inmediato del bucle de perfiles ante fallos de red/429.
- **PWA & Pruebas (`public/sw.js`, `scripts/test-auth-resilience.js`, `package.json`):** Service Worker actualizado a `conta-inovatel-v2.11-live` y nueva suite unitaria `test-auth-resilience.js` integrada en `npm test`.
- **Estado de despliegue:** Pendiente ejecutar `npm run verify` y `npm run deploy` en terminal local (shell del agente bloqueado por error Windows `-1073741502`).

---

## 📅 Sesión: 27 de Noviembre 2026 — Elevación a Nivel Empresarial 5
- **Telemetría y Salud Serverless:** Creados `api/health.js`, `api/telemetry-alert.js`, `api/_telemetry.js` (conectado a `audit_logs`, Telegram HTML y Resend con redacción ampliada de secretos y `project` fijado en servidor) y `api/_rate-limiter.js`.
- **Frontend & Headers:** Conectado `src/components/ErrorBoundary.jsx` a `/api/telemetry-alert`; actualizado `vercel.json` con rewrite `/((?!api/).*)` y `upgrade-insecure-requests;` en CSP.
- **Gobernanza CI/CD y BD:** Creados `bin/audit-db.js` (7 tablas), `bin/smoke-test.js`, `npm run verify`, `.githooks/pre-push` y `.github/workflows/antigravity-ci.yml`.
- **Verificación:** `npm run verify` = `0` (`oxlint`, `vite build`, tests fiscales/pronóstico, `db:audit`, `smoke-test`).

---

## 📅 Sesión: 27 de Agosto 2026

### 🎯 Objetivo
Resolver de forma definitiva la desincronización y discrepancia de datos en el módulo de facturas entre perfiles (Karla / Edson), eliminando la dependencia de caché estático de navegador, activando sincronización DB-First real con Supabase y estableciendo un ciclo de polling de 30 segundos.

---

### 🔍 Diagnóstico de Causa Raíz
1. **Modelo Híbrido Inadecuado:** El sistema leía `localStorage` de forma síncrona en el milisegundo 0 y guardaba en segundo plano (`Promise.resolve`), provocando que si un usuario creaba o modificaba una factura en un equipo, el otro equipo seguía mostrando datos viejos locales.
2. **WebSockets Zombi en Móviles:** En celulares y laptops en reposo, el WebSocket de Supabase se duerme o desconecta sin avisar.
3. **Falta de Polling de Respaldo:** No existía ningún ciclo periódico para reconciliar datos automáticamente.
4. **Service Worker (`sw.js`) con Caché Permanente:** `sw.js` guardaba `index.html` en caché permanente bajo `conta-inovatel-v1.0`, impidiendo que los usuarios descargaran las versiones nuevas.

---

### 🛠️ Acciones Realizadas
1. **`src/services/storageService.js`:**
   - Implementación de `startPolling(30000)` y `stopPolling()`.
   - Conversión de métodos CRUD (`saveInvoice`, `deleteInvoice`, `saveAccountDeposit`, `saveClient`, `saveDeductible`, etc.) a `async/await` con confirmación obligatoria en Supabase.
   - Envío de marca de tiempo (`timeStr`) en el evento global `conta_data_synced`.
2. **`src/components/InvoicesModule.jsx`:**
   - Integración de micro-etiqueta visual interactiva `✓ Sincronizado (HH:MM:SS)` visible durante 3 segundos al actualizar datos.
   - Inclusión de botón de refresco manual **Actualizar** (`<RefreshCw />`).
   - Acciones de guardado y cambio de estado (`PAGADA`/`PENDIENTE`) con `async/await`.
3. **`src/App.jsx` y `src/components/Header.jsx`:**
   - Activación del polling de 30s en el ciclo de vida principal.
   - Refresco forzado al hacer clic en pestañas.
4. **`public/sw.js` y `vercel.json`:**
   - Actualización a Service Worker `v2.6-live` con estrategia `Network-First` para documentos HTML.
   - Inclusión de cabeceras `Cache-Control: no-cache, no-store, must-revalidate` en Vercel para `index.html` y `sw.js`.
5. **Despliegue Exitoso:**
   - Pipeline [`deploy.ps1`](./deploy.ps1) ejecutado con 100% de éxito en 14.8s.
   - Verificado en producción: [https://conta.inovatel.mx](https://conta.inovatel.mx).

---

### 🛡️ Auto-Auditoría (PAI - 4 Niveles)
- **Estructural:** Código limpio, asíncrono y desacoplado de cachés locales frágiles.
- **Alineación Arquitectónica:** Cumplimiento estricto con el Gold Standard de Supabase DB-First.
- **Robustez & Resiliencia:** Doble canal de actualización (WebSocket Realtime + Polling 30s + Refresco On-Demand).
- **Acabado Visual:** Rich aesthetics con micro-animaciones en botones y feedback claro de 3s al usuario.

---

## 📅 Sesión: 27 de Agosto 2026 (Segregación Contable y Precisión a 2 Decimales)

### 🎯 Objetivo
Corregir la lógica contable de la tarjeta **Ingresos del Mes** para que respete estrictamente el estado de cobranza de cada factura (`PAGADA` vs `PENDIENTE`), evitando que facturas pendientes se sumen a ingresos/utilidad antes de cobrarse, y estandarizar a 2 decimales exactos la fila de Retención ISR (2.5%) y Por depositar.

---

### 🔍 Diagnóstico de Causa Raíz
1. **Suma Indiscriminada de Facturas:** `InvoicesModule.jsx` calculaba `totalIngresoTotal`, `totalIvaTrasladado`, `totalRetencionIsr`, `totalIsrFacturas` y `utilidadReal` iterando sobre todo `filteredInvoices` sin filtrar por `status === 'PAGADA'`.
2. **Formato con 3 Decimales por Defecto en JS:** Cálculos como `totalIngresoTotal * 0.025` producían valores flotantes (`1876.41925`), que al formatearse con `toLocaleString('es-MX', { minimumFractionDigits: 2 })` sin `maximumFractionDigits: 2` se mostraban con 3 decimales (`1,876.419`).

---

### 🛠️ Acciones Realizadas
1. **`src/components/InvoicesModule.jsx`:**
   - Conexión de `totalIngresoTotal`, `totalIvaTrasladado`, `totalIsrFacturas`, `totalRetencionIsr` y `utilidadReal` a `paidInvoices` (`status === 'PAGADA'`).
   - Las facturas `PENDIENTE` se excluyen de la contabilidad del mes y de la Utilidad Real / Por Depositar hasta que se marquen como pagadas.
   - Formateo estricto con `minimumFractionDigits: 2` y `maximumFractionDigits: 2` y redondeo `parseFloat((...).toFixed(2))` en Retención ISR, Utilidad Real y Por Depositar.
2. **`src/components/AnalyticsModule.jsx` & `ProviderDeductionsModule.jsx` & `InvestmentsModule.jsx`:**
   - Homologación del cálculo de ingresos e IVA facturado para considerar exclusivamente facturas con estado no pendiente.
3. **`scripts/test-tax-calculations.js`:**
   - Actualización del test de conciliación mensual con 2 decimales exactos (`$1,876.42` / `$66,852.39`).
   - Creación de Test 8 para validar segregación y exclusión de facturas pendientes en ingresos e IVA.
4. **Despliegue Exitoso a Producción:**
   - Pipeline `deploy.ps1` ejecutado con éxito en 14.6s (Linter 0 errores, Tests 100%, Build limpio, Supabase audit HTTP 200, Vercel HTTP 200).

---

### 🛡️ Auto-Auditoría (PAI - 4 Niveles)
- **Estructural:** Refactorización modular en selectores de cálculo (`useMemo`) sin código espagueti ni parches locales.
- **Alineación Arquitectónica:** Coherencia total con los principios contables de flujo de efectivo y devengo de IVA en el ecosistema Conta Inovatel.
- **Robustez & Precisión:** Suite de pruebas con 8/8 tests de precisión matemática a 2 decimales.
- **Acabado Visual:** Visualización consistente de monedas con 2 decimales estándar `$X,XXX.XX` en todas las tarjetas y desgloses.

---

## 📅 Sesión: 31 de Agosto 2026 (Auditoría, Remediación & Blindaje Enterprise NEXUS v2.8)

### 🎯 Objetivo
Ejecutar auditoría integral de ciberseguridad, base de datos y red bajo el estándar **NEXUS MASTER v2.8** de forma 100% no destructiva en producción con cero tiempo de inactividad.

---

### 🛠️ Acciones Realizadas
1. **Red & Cabeceras HTTP (`vercel.json`):**
   - Inyección de cabecera HSTS: `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`.
   - Content-Security-Policy (CSP) robusto y adaptado para Supabase Cloud, WebSockets, PDF.js worker, Google Fonts y APIs de conectividad.
   - Refuerzo de `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-XSS-Protection: 1; mode=block`.
2. **Service Worker & Cache-Busting (`public/sw.js`):**
   - Actualización de versión a `conta-inovatel-v2.8-enterprise` para forzar la actualización transparente y sin activos obsoletos en dispositivos móviles.
3. **Servicios de Persistencia & RPCs (`src/services/storageService.js`):**
   - Conexión de `saveInvoice`, `saveDeductible` y `saveAccountDeposit` a RPCs transaccionales atómicas (`crear_factura_completa`, `crear_deducible_completo`, `crear_deposito_completo`) con fallback seguro a upsert directo.
   - Implementación de `uploadComprobanteStorage` enlazado con Supabase Storage bucket `comprobantes` para neutralizar el riesgo de TOAST bloat en PostgreSQL.
   - Estandarización de `exportFullBackupJSON` con metadatos de integridad ISO 27001 para Disaster Recovery en 1-clic.
4. **Script SQL Maestro Consolidado (`supabase_master_hardening_v2.8.sql`):**
   - Bloque SQL único 100% idempotente con: Saneamiento y blindaje RLS (`WITH CHECK`), funciones RPC transaccionales atómicas con `SECURITY DEFINER` y `search_path`, índices B-Tree de aceleración en claves foráneas y fechas, constraints numéricos no negativos, tabla de auditoría inmutable (`audit_trail_immutable`) con triggers anti-tamper, y bucket de almacenamiento configurado.
5. **Auditoría de Esquema & Linter:**
   - `node scripts/audit-supabase.js`: 100% de tablas y columnas validadas activas en Supabase Cloud.
   - `npm test`: 8/8 pruebas fiscales y de segregación pasadas con 100% de éxito.
   - `npm run lint`: 0 errores y 0 advertencias en Oxlint.
   - `npm run build`: Compilación limpia en Vite.

---

### 🛡️ Auto-Auditoría (PAI - 4 Niveles)
- **Estructural:** Código modular, asíncrono y desacoplado, sin variables huérfanas ni parches locales.
- **Alineación Arquitectónica:** Cumplimiento total de los 16 pilares de NEXUS MASTER v2.8 (DB-First, ACID Mandatory, RLS Hardening, Storage Governance, Secrets Shield).
- **Robustez & Seguridad:** RLS activo con protección contra borrado accidental, RPCs protegidas contra DLL Hijacking, e inmutabilidad de bitácora ISO 27001.
- **Acabado Visual:** Sistema visual fluido con micro-animaciones, respuesta instantánea y retroalimentación interactiva.

---

## 📅 Sesión: 02 de Septiembre de 2026 — Sincronización Integral de Facturas de Agosto, Resguardo de Depósitos Perfil Karla & Despliegue en Producción (v2.9 Live)

### 🎯 Diagnóstico de Causa Raíz (¿Dónde y por qué ocurrió el error?)
1. **Excepción no controlada en `syncFromSupabase` (`TypeError: .catch is not a function`):**
   - En `src/services/storageService.js`, la llamada de resguardo `supabase.from('other_expenses').upsert({...}).catch(...)` invocaba directamente `.catch()` sobre un `PostgrestFilterBuilder` (thenable de Supabase), el cual carece de método `.catch()` nativo.
   - Esto disparaba un `TypeError` sincrónico dentro del bloque `try` de `syncFromSupabase`, abortando la ejecución y saltando al `catch (err)`. Como resultado, `notifyDataSynced()` jamás se ejecutaba, impidiendo que el evento `conta_data_synced` notificara a los módulos montados en la interfaz gráfica.
2. **Deficiencia en la semilla de fallback inicial (`initialInvoices` e `initialAccountDeposits`):**
   - En `src/services/storageService.js`, `initialInvoices` contenía únicamente 8 facturas de julio y exactamente 2 facturas de agosto (`inv9` FK-665 e `inv10` FK-659). Las restantes 8 facturas de agosto (`FK-660`, `FK-669`, `FK-670`, `FK-671`, `FK-679`, `FK-680`, `FK-681`, `FK-682`) no estaban en la semilla base.
   - `initialAccountDeposits` estaba inicializado como arreglo vacío `[]`. Al no recibir la notificación de sincronización, la interfaz gráfica quedaba varada en los datos semilla iniciales (mostrando solo 2 facturas de agosto y 0 depósitos de Karla).
3. **Rollover de período calendario al mes de Septiembre 2026:**
   - Al iniciar el 2 de Septiembre de 2026, el selector de período `selectedMonth` se inicializaba por defecto en `'09'` (Septiembre). Dado que en septiembre aún no hay facturas registradas, los clientes veían una pantalla vacía hasta seleccionar Agosto. Además, los formularios de depósitos adoptaban la fecha de septiembre por defecto.

### 🛠️ Correcciones Implementadas
1. **Reparación del pipeline de sincronización (`src/services/storageService.js`):**
   - Reemplazo de sintaxis defectuosa por bloques `try/catch` asíncronos nativos para `other_expenses` y `tax_config`.
   - Garantía de disparo incondicional de `notifyDataSynced()` mediante bloque `finally`.
2. **Actualización de semillas base de resguardo offline:**
   - Incorporación de las 10 facturas completas de Agosto 2026 en `initialInvoices`.
   - Incorporación de los 8 depósitos activos (incluyendo los 6 depósitos de Karla por $91,812.20) en `initialAccountDeposits`.
3. **Selección inteligente de período activo (`InvoicesModule`, `ProviderDeductionsModule`, `AnalyticsModule`):**
   - Lógica de fallback automático: Si el mes en curso (Septiembre) aún no cuenta con movimientos registrados, la interfaz abre automáticamente en el mes previo que contenga información operativa (Agosto 2026), manteniendo la navegación bidireccional inmediata.
   - Encadenamiento de recarga directa (`.then(() => loadData())`) al completar la sincronización asíncrona en el montaje del componente.
4. **Invalidación de Caché PWA (`public/sw.js`):**
   - Actualización de versión de Service Worker a `conta-inovatel-v2.9-live` para purgar cachés locales obsoletas en navegadores móviles y desktop.
5. **Despliegue y Validación en Vivo:**
   - Ejecución exitosa de `deploy.ps1` (Linter 0 advertencias, Tests 100% éxito, Build Vite limpio, Auditoría Supabase HTTP 200).
   - Verificación automatizada con Browser Subagent en `https://conta.inovatel.mx`: Confirmadas 10 facturas completas de Agosto ($103,153.37) y 6 depósitos de Karla ($91,812.20), con perfil Edson/Administrador 100% operativo sin daño colateral.


---

## 📅 Sesión: 03 de Noviembre de 2026 — Auditoría Integral 11D, Particionado de Bundles, Segregación Móvil Karla & Continuidad ISO 22301 (v2.10 Live)

### 🎯 Objetivo
Ejecutar auditoría profunda (Nivel 2 Compliance + Nivel 3 Sistemas y 5 Procesos Forenses) y aplicar las mejoras no destructivas de rendimiento, segregación visual de perfiles, higiene de Git y recuperación ante desastres, preservando intacta el 100% de la data capturada en Supabase.

### 🛠️ Acciones Realizadas
1. **Segregación Absoluta Perfil Karla vs Edson (`src/App.jsx`, `src/components/Header.jsx`):**
   - Ocultación total del módulo `Inversiones & Bot IA` para el perfil Operador/Karla (`adminOnly: true` en desktop y condicional `userRole === 'admin'` en el renderizado principal y en la barra flotante móvil).
2. **Particionado de Megachunk en Producción (`vite.config.js`):**
   - Configuración de `manualChunks(id)` compatible con Vite 8 / Rolldown para aislar `pdfjs-dist`, `tesseract.js`, `recharts`, `@supabase/supabase-js`, `lucide-react` y `react`, reduciendo el chunk inicial de `1,580 kB` a `352 kB` (0 advertencias de tamaño).
3. **Zero-Touch Hot Reload (`src/main.jsx`, `public/sw.js`):**
   - Actualización a `conta-inovatel-v2.10-live` con verificación de actualizaciones cada 15 min, revalidación en `visibilitychange`/`online` y recarga controlada en `controllerchange` (ignorando la primera instalación y con guardián anti-loop en `sessionStorage`).
4. **Continuidad de Negocio ISO 22301 (`bin/restore-db.js`, `scripts/restore-supabase.js`, `package.json`):**
   - Creación de herramienta CLI de restauración con soporte `--dry-run` (`npm run db:restore`) y `--execute`.
5. **Higiene Git, Dependencias y Storage (`supabase/schema.sql`, `.gitignore`, `src/services/storageService.js`):**
   - Remediación de 2 vulnerabilidades altas en `devDependencies` (`npm audit` en 0).
   - Desindexación (`git rm --cached`) de documentos con PII en `Documentos/` conservando los archivos físicos locales.
   - Persistencia de `storagePath` duradero en `uploadComprobanteStorage` y firma bajo demanda mediante `getComprobanteSignedUrl`.
   - Sincronización de `supabase/schema.sql` con las 11 tablas activas en producción.


---

## 📅 Sesión: 03 de Noviembre de 2026 — Transición a Supabase Auth Transparente & RLS Zero-Trust (v3.0 Live)

### 🎯 Objetivo
Migrar la autenticación de PINs a tokens formales de Supabase Auth sin alterar la experiencia de usuario (acceso por PIN individual en Supabase Auth), cerrando las políticas RLS al rol `anon` y segmentando criptográficamente el acceso a nivel de base de datos sin tocar ni modificar ninguna fila de los datos capturados.

### 🛠️ Acciones Realizadas
1. **Generación de Script SQL Maestro de Blindaje (`supabase_auth_and_rls_hardening.sql`):**
   - Creación de usuarios con identidad formal en `auth.users` y `auth.identities` (`karla@inovatel.mx` y `edson@inovatel.mx`) con correos confirmados automáticamente.
   - Creación de tabla `public.pin_auth_lockout` y funciones RPC `verificar_lockout_pin` / `registrar_intento_pin` para forzar el bloqueo por fuerza bruta a nivel de servidor PostgreSQL.
   - Funciones `is_admin()` e `is_operator_or_admin()` con `SECURITY DEFINER STABLE`.
   - Cierre de políticas RLS en las 11 tablas maestras: el rol `anon` queda con 0 permisos; el rol `operator` (Karla) solo tiene acceso a `invoices`, `clients`, y a `account_deposits` donde `profile != 'edson'`; el rol `admin` (Edson) tiene control total.
   - Inclusión de bloque de rollback instantáneo en 1-clic.
2. **Autenticación Asíncrona Transparente (`src/services/securityService.js`):**
   - Mapeo de PIN de Operador a `karla@inovatel.mx` y de Administrador a `edson@inovatel.mx` conectando a `supabase.auth.signInWithPassword`.
   - Fallback de compatibilidad local seguro en caso de latencia o mientras se ejecuta la migración SQL.
3. **Modales de Login & Restricción con Estado Asíncrono (`LoginGateModal.jsx`, `RestrictedModal.jsx`):**
   - Transición de `handleSubmit` a flujo asíncrono con feedback visual `isVerifying` ("Verificando sesión segura...").
4. **Cierre de Sesión Seguro (`src/App.jsx`):**
   - `handleLockSession` ahora invoca `supabase.auth.signOut()` para invalidar tokens JWT activos y proteger la sesión en reposo.

---

## 📅 Sesión: 03 de Noviembre de 2026 — Módulo de Recuperación y Reseteo Autónomo de PINs (v3.1 Live)

### 🎯 Objetivo
Implementar un método sencillo, autónomo y seguro de recuperación y cambio de contraseñas/PINs para los usuarios del sistema (Karla y Edson), que no dependa de servidores SMTP externos propensos a fallos o spam, manteniendo intacto el estándar Zero-Trust de Supabase Auth.

### 🛠️ Acciones Realizadas
1. **Script SQL de Gestión & Rescate (`supabase_pin_reset_and_recovery.sql`):**
   - Creación de tabla privada `public.system_auth_recovery` para almacenar el hash bcrypt de la Clave Maestra de Seguridad (resguardada únicamente por hash en BD), con RLS hermético y sin exposición a `anon` ni `authenticated`.
   - RPC `public.admin_reset_user_pin`: Permite al perfil Administrador (Edson) restablecer el PIN de Karla (o el propio) en 1-clic con recálculo automático de hash `ContaInovatel_${label}_${pin}#SecureAuth` en `auth.users`.
   - RPC `public.recuperar_pin_con_master_key`: Permite rescatar y reasignar cualquier PIN directamente desde la pantalla de login mediante la Clave Maestra de Seguridad, con protección anti-fuerza bruta ligada a `pin_auth_lockout`.
   - RPC `public.admin_update_master_recovery_key`: Permite a Edson actualizar la Clave Maestra cuando lo requiera.
2. **Interfaz de Rescate en Login Gate (`src/components/LoginGateModal.jsx`):**
   - Enlace interactivo "¿Olvidaste tu contraseña o PIN?".
   - Subformulario intuitivo con selector de usuario (Edson / Karla), captura de Clave Maestra de Seguridad, nuevo PIN y confirmación, con auto-login tras éxito.
   - Mensaje orientativo para Karla indicando que Edson puede restablecer su PIN desde el menú de Configuración.
3. **Gestión de Accesos en Configuración (`src/components/ConfigModal.jsx`):**
   - Nueva sección "Gestión de Accesos & PINs de Usuarios" exclusiva para el rol Administrador.
   - Botón directo "⚡ Restablecer PIN inicial" para Karla.
   - Formulario para asignar nuevo PIN personalizado a Karla.
   - Formulario para que Edson actualice su propio PIN de Administrador.
   - Formulario para actualizar la Clave Maestra de Seguridad.
4. **Herramienta CLI de Rescate (`scripts/reset-pin.js`, `package.json`):**
   - Comando `npm run reset-pin -- --user <edson|karla> --pin <nuevo_pin>` para emergencias operativas desde terminal local.

---

## 📅 Sesión: 03 de Noviembre de 2026 — Ergonomía de Autenticación, Toggle de Visibilidad y Tipado de Errores (v3.2 Live)

### 🎯 Objetivo
Resolver la fricción de autocompletado en navegadores donde contraseñas antiguas de 4 dígitos sobreescribían entradas del usuario, incorporar botón interactivo de ver/ocultar contraseña (Eye/EyeOff) en portales de acceso y brindar mensajes descriptivos de autenticación y límites de Supabase Auth en lugar de mensajes genéricos.

### 🛠️ Acciones Realizadas
1. **Toggle de Visibilidad de Contraseñas (`src/components/LoginGateModal.jsx`, `src/components/RestrictedModal.jsx`):**
   - Incorporación de estado `showPassword` con botones `<Eye>` y `<EyeOff>` para transparentar lo que el usuario o el navegador escribe.
   - Protección contra autocompletado invasivo de navegadores con `autoComplete="off"` y `data-1p-ignore="true"`.
   - Toggle de visibilidad en el subformulario de nuevo PIN durante la recuperación por Clave Maestra.
2. **Tipado de Excepciones y Resiliencia Auth (`src/services/securityService.js`):**
   - Captura y diferenciación de códigos de error de GoTrue / Supabase Auth (`rate limit`, `invalid_credentials`, fallos de red).
   - Manejo seguro de promesas en auto-login post-restablecimiento evitando fallos silenciosos.
   - Eliminación de llamadas `.catch()` sobre el thenable `PostgrestFilterBuilder` de `supabase.rpc(...)`, reemplazándolas por bloques `try { await ... } catch {}` asíncronos nativos para erradicar el `TypeError: U.rpc(...).catch is not a function`.
3. **Calidad y Pipeline:**
   - Oxlint: 0 advertencias, 0 errores.
   - Tests: 100% aprobados (8 fiscales + segregación de cuentas).
   - Compilación limpia en Vite.

---

## 📅 Sesión: 03 de Noviembre de 2026 — Corrección de Simetría en Tasas Mixtas e Inputs de IVA (v3.3 Live)

### 🎯 Objetivo
Subsanar la incidencia de renderizado (`ReferenceError: totalSub is not defined`) que ocurría en el modal de captura manual de facturas al ingresar tasas mixtas y escribir en el campo de "Base Gravable al 8%", asegurando el cálculo reactivo del subtotal consolidado e IVA Total compuesto.

### 🔍 Diagnóstico de Causa Raíz
- En `src/components/InvoicesModule.jsx`, la función `handleSubtotal8Change` calculaba `iva8` e `iva16`, pero omitía declarar `const totalSub = s8 + s16;` antes de usarlo en la actualización de estado (`subtotal: totalSub > 0 ? totalSub.toFixed(2) : ''`), a diferencia de `handleSubtotal16Change` donde sí estaba definida.

### 🛠️ Acciones Realizadas
1. **`src/components/InvoicesModule.jsx`:**
   - Declaración simétrica de `const totalSub = s8 + s16;` en `handleSubtotal8Change`.
   - Refinamiento en `toggleMixedTaxMode` para evitar precargar `"0"` cuando el subtotal esté en cero, preservando placeholders limpios `$0.00`.
2. **`scripts/test-tax-calculations.js`:**
   - Incorporación de prueba reactiva de simetría de handlers (Grupo 3.1) que evalúa la interacción secuencial en ambos inputs (8% y 16%) y valida subtotal consolidado e IVA Total compuesto.
3. **Documentación & Reglas (`GEMINI.md`):**
   - Registro de regla persistente sobre simetría estricta en handlers de inputs duales/mixtos.
4. **Pipeline de Despliegue (`deploy.ps1`):**
   - Verificación completa (Linter 0 errores, Tests 100% exitosos, Supabase 10/10 tablas activas).
   - Sincronización a GitHub `origin/main` y producción en Vercel ([https://conta.inovatel.mx](https://conta.inovatel.mx)) con HTTP 200 OK.

---

## 📅 Sesión: 17 de Noviembre de 2026 — Pagos Parciales, Anticipos y Cálculo Fiscal Proporcional (v3.4 Live)

### 🎯 Objetivo
Incorporar el control de **Pagos Parciales / Anticipos** al dar de alta o editar facturas emitidas, permitiendo registrar un anticipo inicial, sumar abonos posteriores en 1 clic hasta liquidar (`PAGADA`), y reflejar ingresos, IVA trasladado e ISR retenido proporcionalmente a lo efectivamente cobrado.

### 🛠️ Acciones Realizadas
1. **Base de Datos & RPC (`supabase_schema.sql`, `supabase_master_hardening_v2.8.sql`):**
   - Agregadas columnas `has_partial_payment` (`BOOLEAN`) y `paid_amount` (`NUMERIC(15,2)`) en `public.invoices` con constraint `chk_invoices_paid_amount_pos`.
   - Actualizada la RPC `public.crear_factura_completa` (20 parámetros, normalización de estado `PAGADA | PARCIAL | PENDIENTE` y permisos Zero-Trust `authenticated`).
   - Actualizado `scripts/audit-supabase.js` para validar las 21 columnas activas de `invoices`.
2. **Motor Proporcional Único (`src/utils/invoicePaymentUtils.js`):**
   - Creación de `getInvoiceFinancials` como fuente única de verdad para calcular `paidAmount`, `remainingBalance`, `collectionRatio` e impuestos proporcionales.
3. **Persistencia, UI & Módulos (`storageService.js`, `InvoicesModule.jsx`, `AnalyticsModule.jsx`, `ProviderDeductionsModule.jsx`, `InvestmentsModule.jsx`, `bin/restore-db.js`):**
   - Selector `PAGADA | PARCIAL | PENDIENTE`, checkbox de anticipo y captura de monto abonado con saldo restante en vivo.
   - Modal rápido de cobro y abonos para sumar pagos posteriores, liquidar al 100% o marcar como `PENDIENTE`.
   - Agregación proporcional a `paidAmount` en Ingresos del Mes, Utilidad Real, IVA Trasladado, Métricas e Inversiones.
4. **Tests (`scripts/test-tax-calculations.js`):**
   - Agregado Grupo 9 validando anticipo al 50%, proporcionalidad fiscal y transición automática a `PAGADA` al liquidar el saldo restante.

---

## 📅 Sesión: 17 de Noviembre de 2026 — UI Facturas Emitidas & Tabla Lineal Mensual con Proyección de Ingreso

### 🎯 Objetivo
Optimizar la lectura de la tabla **Facturas Emitidas (Ventas)** (totales en cabecera, orden `RFC / Cliente` y fecha compacta `13/nov/2026`) y convertir la pestaña **Fact Prov** (`ProviderDeductionsModule.jsx`) en una vista analítica lineal mes a mes con totales, promedios reales y estimación de ingreso del mes futuro.

### 🛠️ Acciones Realizadas
1. **`src/utils/dateFormatter.js` & `src/components/InvoicesModule.jsx`:**
   - Creación de `formatShortDate` (`DD/mes/YYYY`, ej. `13/nov/2026`) aplicado en desktop y móvil.
   - Reubicación de los badges resumen (`Total`, `Pagadas`, `Anticipo / Parcial`, `Por Cobrar`) junto a `Facturas Emitidas (Ventas)`.
   - Reordenamiento de columna a `RFC / Cliente` (RFC a la izquierda, nombre a la derecha) en tabla desktop y tarjetas móvil.
2. **`src/utils/monthlyForecastUtils.js`, `src/components/InvoicesModule.jsx` & `src/components/ProviderDeductionsModule.jsx`:**
   - Sustitución de la tarjeta central **Facturas Proveedores** dentro del dashboard de `Facturas` (`InvoicesModule.jsx`) por la vista compacta de **Estadísticos & Proyección** (totales, promedios reales, gráfica lineal `LineChart`, tabla mensual y estimación de ingreso futuro), manteniendo además la vista completa y gestión OCR/CRUD en la pestaña `Fact Prov`.
3. **Pruebas (`scripts/test-monthly-forecast.js` & `package.json`):**
   - Incorporación de pruebas unitarias para `formatShortDate`, promedios reales sin dilución y fórmula de estimación híbrida, encadenadas en `npm test`.
