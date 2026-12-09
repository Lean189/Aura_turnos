-- ==============================================================================
-- Migración aditiva: Refuerzo de seguridad y manejo de conflictos en create_public_booking
-- 1. Evita sobrescritura no autenticada de clientes existentes (DO NOTHING + SELECT acotado al tenant).
-- 2. Elimina exposición de customerId interno en la respuesta pública.
-- 3. Corrige validación de horario laboral ante cruces de medianoche.
-- 4. Valida pertenencia de tenant, sucursal, profesional, servicio y formato de entrada.
-- 5. Incorpora bloqueo transaccional por profesional + restricción física GiST (SQLSTATE 23P01).
-- 6. Restringe permisos EXECUTE exclusivamente a anon y authenticated (sin PUBLIC ni service_role).
-- ==============================================================================

-- Eliminar firma previa de 6 parámetros para evitar sobrecargas residuales
DROP FUNCTION IF EXISTS public.create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR);

CREATE OR REPLACE FUNCTION public.create_public_booking(
    p_staff_id UUID,
    p_service_id UUID,
    p_start_time TIMESTAMPTZ,
    p_customer_name VARCHAR,
    p_customer_phone VARCHAR,
    p_customer_email VARCHAR DEFAULT NULL,
    p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_clean_name TEXT;
    v_clean_phone TEXT;
    v_clean_email TEXT;
    v_staff_tenant UUID;
    v_branch_id UUID;
    v_staff_active BOOLEAN;
    v_branch_tenant UUID;
    v_timezone VARCHAR(100);
    v_srv_tenant UUID;
    v_duration INT;
    v_price DECIMAL(10,2);
    v_srv_active BOOLEAN;
    v_end_time TIMESTAMPTZ;
    v_local_start TIMESTAMP;
    v_local_end TIMESTAMP;
    v_dow INT;
    v_customer_id UUID;
    v_new_booking RECORD;
BEGIN
    -- 1. Normalización y validación estricta de parámetros de entrada
    IF p_staff_id IS NULL OR p_service_id IS NULL OR p_start_time IS NULL THEN
        RAISE EXCEPTION 'Parámetros obligatorios incompletos.'
            USING ERRCODE = '22023';
    END IF;

    v_clean_name := trim(coalesce(p_customer_name, ''));
    v_clean_phone := trim(coalesce(p_customer_phone, ''));
    v_clean_email := NULLIF(trim(coalesce(p_customer_email, '')), '');

    IF length(v_clean_name) < 2 OR length(v_clean_name) > 255 THEN
        RAISE EXCEPTION 'El nombre del cliente debe tener entre 2 y 255 caracteres.'
            USING ERRCODE = '22023';
    END IF;

    IF length(v_clean_phone) < 6 OR length(v_clean_phone) > 50 THEN
        RAISE EXCEPTION 'El número de teléfono debe tener entre 6 y 50 caracteres.'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_email IS NOT NULL THEN
        IF length(v_clean_email) > 255 OR v_clean_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
            RAISE EXCEPTION 'El correo electrónico no tiene un formato válido.'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    IF p_start_time <= now() THEN
        RAISE EXCEPTION 'No es posible reservar en el pasado.'
            USING ERRCODE = '22023';
    END IF;

    -- 2. Validar profesional activo y obtener sucursal y tenant desde fuente confiable
    SELECT s.tenant_id, s.branch_id, s.is_active
    INTO v_staff_tenant, v_branch_id, v_staff_active
    FROM public.staff s
    WHERE s.id = p_staff_id;

    IF NOT FOUND OR NOT v_staff_active THEN
        RAISE EXCEPTION 'El profesional seleccionado no existe o no está activo.'
            USING ERRCODE = '22023';
    END IF;

    -- Si se indicó explícitamente una sucursal, validar correspondencia exacta
    IF p_branch_id IS NOT NULL AND p_branch_id <> v_branch_id THEN
        RAISE EXCEPTION 'El profesional no pertenece a la sucursal seleccionada.'
            USING ERRCODE = '22023';
    END IF;

    -- 3. Validar existencia del tenant y de la sucursal asociada
    IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = v_staff_tenant) THEN
        RAISE EXCEPTION 'El establecimiento asociado no es válido.'
            USING ERRCODE = '22023';
    END IF;

    SELECT b.tenant_id, b.timezone
    INTO v_branch_tenant, v_timezone
    FROM public.branches b
    WHERE b.id = v_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La sucursal del profesional no existe.'
            USING ERRCODE = '22023';
    END IF;

    -- 4. Validar servicio activo (duración y precio obtenidos exclusivamente desde PostgreSQL)
    SELECT srv.tenant_id, srv.duration_minutes, srv.price, srv.is_active
    INTO v_srv_tenant, v_duration, v_price, v_srv_active
    FROM public.services srv
    WHERE srv.id = p_service_id;

    IF NOT FOUND OR NOT v_srv_active THEN
        RAISE EXCEPTION 'El servicio seleccionado no existe o no está activo.'
            USING ERRCODE = '22023';
    END IF;

    IF v_duration IS NULL OR v_duration <= 0 THEN
        RAISE EXCEPTION 'La duración del servicio es inválida.'
            USING ERRCODE = '22023';
    END IF;

    -- 5. Validar consistencia multi-tenant entre profesional, sucursal y servicio
    IF v_staff_tenant <> v_branch_tenant OR v_staff_tenant <> v_srv_tenant THEN
        RAISE EXCEPTION 'Inconsistencia entre establecimiento, sucursal, servicio y profesional.'
            USING ERRCODE = '22023';
    END IF;

    -- 6. Validar asignación del servicio al profesional
    IF NOT EXISTS (
        SELECT 1
        FROM public.staff_services ss
        WHERE ss.staff_id = p_staff_id
          AND ss.service_id = p_service_id
    ) THEN
        RAISE EXCEPTION 'El profesional seleccionado no brinda el servicio solicitado.'
            USING ERRCODE = '22023';
    END IF;

    -- 7. Calcular end_time exclusivamente en el servidor
    v_end_time := p_start_time + make_interval(mins => v_duration);

    -- 8. Validar jornada laboral en la zona horaria de la sucursal (sin cruce de medianoche)
    v_local_start := p_start_time AT TIME ZONE v_timezone;
    v_local_end := v_end_time AT TIME ZONE v_timezone;
    v_dow := EXTRACT(DOW FROM v_local_start)::INT;

    IF NOT EXISTS (
        SELECT 1
        FROM public.work_hours wh
        WHERE wh.staff_id = p_staff_id
          AND wh.day_of_week = v_dow
          AND wh.is_active = true
          AND (v_local_start::DATE + wh.start_time) <= v_local_start
          AND (v_local_start::DATE + wh.end_time) >= v_local_end
    ) THEN
        RAISE EXCEPTION 'El horario seleccionado está fuera de la jornada laboral del profesional.'
            USING ERRCODE = '22023';
    END IF;

    -- 9. Serializar solicitudes concurrentes para el mismo profesional durante la transacción
    PERFORM pg_advisory_xact_lock(hashtext('aura_booking_staff'), hashtext(p_staff_id::text));

    -- 10. Validar bloqueos administrativos existentes (SQLSTATE 23P01)
    IF EXISTS (
        SELECT 1
        FROM public.time_blocks tb
        WHERE tb.staff_id = p_staff_id
          AND tstzrange(tb.start_time, tb.end_time) && tstzrange(p_start_time, v_end_time)
    ) THEN
        RAISE EXCEPTION 'El horario seleccionado ya no está disponible.'
            USING ERRCODE = '23P01';
    END IF;

    -- 11. Validar reservas activas existentes (SQLSTATE 23P01)
    IF EXISTS (
        SELECT 1
        FROM public.bookings bk
        WHERE bk.staff_id = p_staff_id
          AND bk.status NOT IN ('cancelled', 'no_show')
          AND tstzrange(bk.start_time, bk.end_time) && tstzrange(p_start_time, v_end_time)
    ) THEN
        RAISE EXCEPTION 'El horario seleccionado ya no está disponible.'
            USING ERRCODE = '23P01';
    END IF;

    -- 12. Buscar o crear cliente atómicamente dentro del tenant sin sobrescribir clientes existentes
    INSERT INTO public.customers (tenant_id, name, phone, email)
    VALUES (
        v_staff_tenant,
        v_clean_name,
        v_clean_phone,
        v_clean_email
    )
    ON CONFLICT (tenant_id, phone) DO NOTHING
    RETURNING id INTO v_customer_id;

    IF v_customer_id IS NULL THEN
        SELECT c.id
        INTO v_customer_id
        FROM public.customers c
        WHERE c.tenant_id = v_staff_tenant
          AND c.phone = v_clean_phone;
    END IF;

    IF v_customer_id IS NULL THEN
        RAISE EXCEPTION 'No fue posible asociar el cliente a la reserva.'
            USING ERRCODE = 'P0001';
    END IF;

    -- 13. Insertar reserva protegida físicamente por la restricción GiST no_overlapping_bookings
    INSERT INTO public.bookings (
        tenant_id, branch_id, customer_id, staff_id, service_id,
        status, start_time, end_time, price_charged
    )
    VALUES (
        v_staff_tenant, v_branch_id, v_customer_id, p_staff_id, p_service_id,
        'confirmed', p_start_time, v_end_time, v_price
    )
    RETURNING id, branch_id, staff_id, service_id, status, start_time, end_time, price_charged
    INTO v_new_booking;

    -- 14. Retornar confirmación sin exponer customerId interno ni datos privados de terceros
    RETURN jsonb_build_object(
        'id', v_new_booking.id,
        'branchId', v_new_booking.branch_id,
        'staffId', v_new_booking.staff_id,
        'serviceId', v_new_booking.service_id,
        'customerName', v_clean_name,
        'phone', v_clean_phone,
        'startTime', v_new_booking.start_time,
        'endTime', v_new_booking.end_time,
        'status', v_new_booking.status,
        'priceCharged', v_new_booking.price_charged
    );
EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'El horario seleccionado ya no está disponible.'
            USING ERRCODE = '23P01';
END;
$$;

-- Permisos estrictos: revocar PUBLIC y roles innecesarios, otorgar EXECUTE solo a anon y authenticated
REVOKE ALL ON FUNCTION public.create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR, UUID) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR, UUID) TO anon, authenticated;
