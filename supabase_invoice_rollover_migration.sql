-- =========================================================================
-- CONTA INOVATEL — MIGRACIÓN IDEMPOTENTE: MÉTODO DE PAGO (PUE/PPD)
-- Y RECORRIDO MENSUAL DE FACTURAS (accounting_month)
-- Ejecutar en Supabase SQL Editor antes de correr db:audit / deploy.
-- =========================================================================

BEGIN;

-- 1. Agregar columnas payment_method y accounting_month a public.invoices
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT 'PUE',
  ADD COLUMN IF NOT EXISTS accounting_month TEXT;

-- Backfill seguro para registros existentes
UPDATE public.invoices
SET payment_method = 'PUE'
WHERE payment_method IS NULL OR TRIM(payment_method) = '';

-- 2. Eliminar firma previa de 20 parámetros para evitar sobrecargas ambiguas en PostgREST
DROP FUNCTION IF EXISTS public.crear_factura_completa(
    TEXT, TEXT, TEXT, TEXT, DATE, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
    NUMERIC, NUMERIC, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN, NUMERIC
);

-- 3. Recrear RPC atómica con p_payment_method y p_accounting_month
CREATE OR REPLACE FUNCTION public.crear_factura_completa(
    p_id TEXT,
    p_folio TEXT,
    p_client_name TEXT,
    p_rfc TEXT,
    p_date DATE,
    p_is_mixed_tax BOOLEAN,
    p_subtotal NUMERIC,
    p_discount NUMERIC,
    p_subtotal8 NUMERIC,
    p_subtotal16 NUMERIC,
    p_iva_rate NUMERIC,
    p_iva_total NUMERIC,
    p_applies_isr BOOLEAN,
    p_isr_rate NUMERIC,
    p_isr_retained NUMERIC,
    p_base_neta NUMERIC,
    p_total NUMERIC,
    p_status TEXT,
    p_has_partial_payment BOOLEAN DEFAULT FALSE,
    p_paid_amount NUMERIC DEFAULT 0,
    p_payment_method TEXT DEFAULT 'PUE',
    p_accounting_month TEXT DEFAULT NULL
)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_folio TEXT;
    v_status TEXT;
    v_has_partial BOOLEAN;
    v_paid_amount NUMERIC(15,2);
    v_payment_method TEXT;
    v_accounting_month TEXT;
BEGIN
    -- Normalizar Folio
    v_clean_folio := 'FK-' || regexp_replace(UPPER(p_folio), '^(FK-?|F-?)', '', 'i');

    -- Normalizar estatus y monto abonado
    v_status := UPPER(TRIM(COALESCE(p_status, 'PAGADA')));
    v_has_partial := COALESCE(p_has_partial_payment, FALSE);

    IF v_status IN ('CANCELADA', 'CANCELADO') THEN
        v_status := 'CANCELADA';
        v_has_partial := FALSE;
        v_paid_amount := 0;
    ELSIF v_status = 'PAGADA' THEN
        v_paid_amount := GREATEST(0, COALESCE(p_total, 0));
    ELSIF v_status = 'PARCIAL' OR v_has_partial THEN
        v_paid_amount := ROUND(GREATEST(0, LEAST(COALESCE(p_total, 0), COALESCE(p_paid_amount, 0)))::numeric, 2);
        IF v_paid_amount >= GREATEST(0, COALESCE(p_total, 0)) - 0.009 AND COALESCE(p_total, 0) > 0 THEN
            v_status := 'PAGADA';
            v_paid_amount := COALESCE(p_total, 0);
        ELSIF v_paid_amount <= 0 THEN
            v_status := 'PENDIENTE';
            v_has_partial := FALSE;
            v_paid_amount := 0;
        ELSE
            v_status := 'PARCIAL';
            v_has_partial := TRUE;
        END IF;
    ELSE
        v_status := 'PENDIENTE';
        v_has_partial := FALSE;
        v_paid_amount := 0;
    END IF;

    -- Normalizar método de pago SAT (PUE | PPD)
    v_payment_method := CASE
        WHEN UPPER(TRIM(COALESCE(p_payment_method, 'PUE'))) = 'PPD' THEN 'PPD'
        ELSE 'PUE'
    END;

    -- Normalizar mes contable (YYYY-MM o NULL)
    v_accounting_month := NULLIF(TRIM(COALESCE(p_accounting_month, '')), '');

    -- Upsert en Facturas
    INSERT INTO public.invoices (
        id, folio, client_name, rfc, date, is_mixed_tax, subtotal, discount,
        subtotal8, subtotal16, iva_rate, iva_total, applies_isr, isr_rate,
        isr_retained, base_neta, total, status, has_partial_payment, paid_amount,
        payment_method, accounting_month, created_at
    ) VALUES (
        p_id, v_clean_folio, UPPER(TRIM(p_client_name)), UPPER(TRIM(COALESCE(p_rfc, ''))),
        p_date, p_is_mixed_tax, p_subtotal, COALESCE(p_discount, 0),
        COALESCE(p_subtotal8, 0), COALESCE(p_subtotal16, 0), p_iva_rate, p_iva_total,
        p_applies_isr, p_isr_rate, p_isr_retained, p_base_neta, p_total,
        v_status, v_has_partial, v_paid_amount,
        v_payment_method, v_accounting_month, NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        folio = EXCLUDED.folio,
        client_name = EXCLUDED.client_name,
        rfc = EXCLUDED.rfc,
        date = EXCLUDED.date,
        is_mixed_tax = EXCLUDED.is_mixed_tax,
        subtotal = EXCLUDED.subtotal,
        discount = EXCLUDED.discount,
        subtotal8 = EXCLUDED.subtotal8,
        subtotal16 = EXCLUDED.subtotal16,
        iva_rate = EXCLUDED.iva_rate,
        iva_total = EXCLUDED.iva_total,
        applies_isr = EXCLUDED.applies_isr,
        isr_rate = EXCLUDED.isr_rate,
        isr_retained = EXCLUDED.isr_retained,
        base_neta = EXCLUDED.base_neta,
        total = EXCLUDED.total,
        status = EXCLUDED.status,
        has_partial_payment = EXCLUDED.has_partial_payment,
        paid_amount = EXCLUDED.paid_amount,
        payment_method = EXCLUDED.payment_method,
        accounting_month = EXCLUDED.accounting_month;

    -- Registrar evento en bitácora de forma resiliente
    BEGIN
        INSERT INTO public.audit_logs (id, timestamp, action, details, user_role)
        VALUES (
            'log_rpc_' || extract(epoch from now())::bigint || '_' || substr(md5(random()::text), 1, 4),
            NOW(),
            'RPC_CREAR_FACTURA',
            'Factura ' || v_clean_folio || ' (' || UPPER(TRIM(p_client_name)) || ') - Total: $' || p_total || ' | Estado: ' || v_status || ' | Método: ' || v_payment_method || CASE WHEN v_accounting_month IS NOT NULL THEN ' | Mes Contable: ' || v_accounting_month ELSE '' END || ' | Abonado: $' || v_paid_amount,
            'SYSTEM_RPC'
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN json_build_object(
        'success', true,
        'id', p_id,
        'folio', v_clean_folio,
        'total', p_total,
        'status', v_status,
        'has_partial_payment', v_has_partial,
        'paid_amount', v_paid_amount,
        'payment_method', v_payment_method,
        'accounting_month', v_accounting_month
    );
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Error transaccional en crear_factura_completa: %', SQLERRM;
END;
$$;

-- 4. Blindaje Zero-Trust de privilegios
REVOKE EXECUTE ON FUNCTION public.crear_factura_completa(
    TEXT, TEXT, TEXT, TEXT, DATE, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
    NUMERIC, NUMERIC, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN, NUMERIC, TEXT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.crear_factura_completa(
    TEXT, TEXT, TEXT, TEXT, DATE, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
    NUMERIC, NUMERIC, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN, NUMERIC, TEXT, TEXT
) TO authenticated;

COMMIT;
