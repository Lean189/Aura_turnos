-- ==============================================================================
-- Migración aditiva: Función RPC atómica para creación de reservas públicas
-- Busca o crea el cliente de forma atómica y concurrente y registra la reserva
-- sin exponer información privada de otros clientes ni requerir SELECT público.
-- ==============================================================================

CREATE OR REPLACE FUNCTION create_public_booking(
    p_staff_id UUID,
    p_service_id UUID,
    p_start_time TIMESTAMPTZ,
    p_customer_name VARCHAR,
    p_customer_phone VARCHAR,
    p_customer_email VARCHAR DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_staff_tenant UUID;
    v_branch_id UUID;
    v_staff_active BOOLEAN;
    v_branch_tenant UUID;
    v_timezone VARCHAR;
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
    -- 1. Validación estricta de parámetros
    IF p_staff_id IS NULL OR p_service_id IS NULL OR p_start_time IS NULL THEN
        RAISE EXCEPTION 'Parámetros obligatorios incompletos (profesional, servicio y fecha/hora).'
            USING ERRCODE = '22000';
    END IF;

    IF length(trim(coalesce(p_customer_name, ''))) < 2 THEN
        RAISE EXCEPTION 'El nombre del cliente debe tener al menos 2 caracteres.'
            USING ERRCODE = '22000';
    END IF;

    IF length(trim(coalesce(p_customer_phone, ''))) < 6 THEN
        RAISE EXCEPTION 'El número de teléfono debe tener al menos 6 dígitos.'
            USING ERRCODE = '22000';
    END IF;

    IF p_start_time <= now() THEN
        RAISE EXCEPTION 'No es posible reservar en el pasado.'
            USING ERRCODE = '22000';
    END IF;

    -- 2. Validar profesional y obtener sucursal y tenant
    SELECT tenant_id, branch_id, is_active
    INTO v_staff_tenant, v_branch_id, v_staff_active
    FROM staff
    WHERE id = p_staff_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El profesional seleccionado no existe.'
            USING ERRCODE = '22000';
    END IF;

    IF NOT v_staff_active THEN
        RAISE EXCEPTION 'El profesional seleccionado no está activo.'
            USING ERRCODE = '22000';
    END IF;

    -- 3. Validar sucursal y obtener zona horaria
    SELECT tenant_id, timezone
    INTO v_branch_tenant, v_timezone
    FROM branches
    WHERE id = v_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La sucursal del profesional no existe.'
            USING ERRCODE = '22000';
    END IF;

    -- 4. Validar servicio (duración y precio se obtienen de services en PostgreSQL)
    SELECT tenant_id, duration_minutes, price, is_active
    INTO v_srv_tenant, v_duration, v_price, v_srv_active
    FROM services
    WHERE id = p_service_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El servicio seleccionado no existe.'
            USING ERRCODE = '22000';
    END IF;

    IF NOT v_srv_active THEN
        RAISE EXCEPTION 'El servicio seleccionado no está activo.'
            USING ERRCODE = '22000';
    END IF;

    IF v_duration IS NULL OR v_duration <= 0 THEN
        RAISE EXCEPTION 'La duración del servicio es inválida.'
            USING ERRCODE = '22000';
    END IF;

    -- Validar correspondencia de inquilinos
    IF v_staff_tenant <> v_srv_tenant OR v_staff_tenant <> v_branch_tenant THEN
        RAISE EXCEPTION 'Inconsistencia de sucursal, servicio y profesional.'
            USING ERRCODE = '22000';
    END IF;

    -- 5. Validar relación entre profesional y servicio
    IF NOT EXISTS (
        SELECT 1 FROM staff_services
        WHERE staff_id = p_staff_id AND service_id = p_service_id
    ) THEN
        RAISE EXCEPTION 'El profesional seleccionado no brinda el servicio solicitado.'
            USING ERRCODE = '22000';
    END IF;

    -- 6. Calcular end_time en el servidor
    v_end_time := p_start_time + (v_duration || ' minutes')::INTERVAL;

    -- 7. Validar jornada laboral en el huso horario local
    v_local_start := p_start_time AT TIME ZONE v_timezone;
    v_local_end := v_end_time AT TIME ZONE v_timezone;
    v_dow := EXTRACT(DOW FROM v_local_start)::INT;

    IF NOT EXISTS (
        SELECT 1 FROM work_hours
        WHERE staff_id = p_staff_id
          AND day_of_week = v_dow
          AND is_active = true
          AND start_time <= v_local_start::TIME
          AND end_time >= v_local_end::TIME
    ) THEN
        RAISE EXCEPTION 'El horario seleccionado está fuera de la jornada laboral del profesional para ese día.'
            USING ERRCODE = '22000';
    END IF;

    -- 8. Validar bloqueos administrativos existentes
    IF EXISTS (
        SELECT 1 FROM time_blocks
        WHERE staff_id = p_staff_id
          AND tstzrange(start_time, end_time) && tstzrange(p_start_time, v_end_time)
    ) THEN
        RAISE EXCEPTION 'El horario seleccionado está bloqueado por motivos administrativos.'
            USING ERRCODE = '23P01';
    END IF;

    -- 9. Validar reservas activas existentes
    IF EXISTS (
        SELECT 1 FROM bookings
        WHERE staff_id = p_staff_id
          AND status NOT IN ('cancelled', 'no_show')
          AND tstzrange(start_time, end_time) && tstzrange(p_start_time, v_end_time)
    ) THEN
        RAISE EXCEPTION 'El horario seleccionado ya no está disponible (solapamiento con otra reserva).'
            USING ERRCODE = '23P01';
    END IF;

    -- 10. Buscar o crear el cliente de forma atómica y segura
    INSERT INTO customers (tenant_id, name, phone, email)
    VALUES (
        v_staff_tenant,
        trim(p_customer_name),
        trim(p_customer_phone),
        NULLIF(trim(p_customer_email), '')
    )
    ON CONFLICT (tenant_id, phone) DO UPDATE
    SET name = EXCLUDED.name,
        email = COALESCE(EXCLUDED.email, customers.email)
    RETURNING id INTO v_customer_id;

    -- 11. Insertar la reserva física
    INSERT INTO bookings (
        tenant_id, branch_id, customer_id, staff_id, service_id,
        status, start_time, end_time, price_charged
    )
    VALUES (
        v_staff_tenant, v_branch_id, v_customer_id, p_staff_id, p_service_id,
        'confirmed', p_start_time, v_end_time, v_price
    )
    RETURNING id, tenant_id, branch_id, customer_id, staff_id, service_id, status, start_time, end_time, price_charged
    INTO v_new_booking;

    -- 12. Retornar los datos de la reserva creada (sin exponer clientes de otros turnos)
    RETURN jsonb_build_object(
        'id', v_new_booking.id,
        'branchId', v_new_booking.branch_id,
        'staffId', v_new_booking.staff_id,
        'serviceId', v_new_booking.service_id,
        'customerId', v_new_booking.customer_id,
        'customerName', trim(p_customer_name),
        'phone', trim(p_customer_phone),
        'startTime', v_new_booking.start_time,
        'endTime', v_new_booking.end_time,
        'status', v_new_booking.status,
        'priceCharged', v_new_booking.price_charged
    );
EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'El horario seleccionado ya no está disponible (solapamiento concurrente).'
            USING ERRCODE = '23P01';
END;
$$;

-- Permisos mínimos
REVOKE ALL ON FUNCTION create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR) TO anon, authenticated;
