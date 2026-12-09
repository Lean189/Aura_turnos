-- ==============================================================================
-- Migración aditiva (Fase 5.6): Endurecimiento de acceso anónimo sobre bookings
-- 1. Actualiza public.get_public_busy_slots exigiendo profesional activo (is_active = true).
-- 2. Garantiza la eliminación de booking_anon_read_policy.
-- 3. Revoca privilegios directos de tabla sobre public.bookings para PUBLIC y anon,
--    conservando intactos los permisos de authenticated para el dashboard.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.get_public_busy_slots(
    p_branch_id UUID,
    p_staff_id UUID,
    p_range_start TIMESTAMPTZ,
    p_range_end TIMESTAMPTZ
)
RETURNS TABLE (
    staff_id UUID,
    start_time TIMESTAMPTZ,
    end_time TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_staff_branch UUID;
    v_staff_tenant UUID;
    v_branch_tenant UUID;
BEGIN
    -- 1. Parámetros obligatorios
    IF p_branch_id IS NULL OR p_staff_id IS NULL OR p_range_start IS NULL OR p_range_end IS NULL THEN
        RAISE EXCEPTION 'Parámetros obligatorios incompletos.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Rango temporal válido y acotado (máximo 7 días)
    IF p_range_end <= p_range_start THEN
        RAISE EXCEPTION 'El rango temporal es inválido.'
            USING ERRCODE = '22023';
    END IF;

    IF p_range_end - p_range_start > INTERVAL '7 days' THEN
        RAISE EXCEPTION 'El rango temporal solicitado excede el máximo permitido.'
            USING ERRCODE = '22023';
    END IF;

    -- 3. Validar profesional activo, sucursal y tenant desde fuente confiable
    SELECT s.branch_id, s.tenant_id
    INTO v_staff_branch, v_staff_tenant
    FROM public.staff s
    WHERE s.id = p_staff_id
      AND s.is_active = true;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El profesional no pertenece a la sucursal indicada.'
            USING ERRCODE = '22023';
    END IF;

    SELECT b.tenant_id
    INTO v_branch_tenant
    FROM public.branches b
    WHERE b.id = p_branch_id;

    IF NOT FOUND OR v_staff_branch <> p_branch_id OR v_staff_tenant <> v_branch_tenant THEN
        RAISE EXCEPTION 'El profesional no pertenece a la sucursal indicada.'
            USING ERRCODE = '22023';
    END IF;

    -- 4. Devolver exclusivamente las franjas ocupadas (mismos estados que AvailabilityService)
    RETURN QUERY
    SELECT bk.staff_id, bk.start_time, bk.end_time
    FROM public.bookings bk
    WHERE bk.staff_id = p_staff_id
      AND bk.branch_id = p_branch_id
      AND bk.tenant_id = v_staff_tenant
      AND bk.status NOT IN ('cancelled', 'no_show')
      AND bk.start_time < p_range_end
      AND bk.end_time > p_range_start
    ORDER BY bk.start_time;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_busy_slots(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_busy_slots(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_busy_slots(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO anon, authenticated;

DROP POLICY IF EXISTS booking_anon_read_policy ON public.bookings;
REVOKE ALL ON TABLE public.bookings FROM PUBLIC, anon;
