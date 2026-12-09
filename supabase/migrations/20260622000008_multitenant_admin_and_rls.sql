-- ==============================================================================
-- Migración aditiva (Fase 9): Administración multi-tenant operativa y endurecimiento RLS
-- 1. Agrega is_active a public.branches y (is_active, branch_id) a public.users.
-- 2. Revoca acceso directo de PUBLIC y anon sobre public.tenants y public.users.
-- 3. Endurece políticas RLS de lectura y escritura en tenants, branches, users,
--    services, staff, staff_services, work_hours y time_blocks para impedir
--    lectura o modificación cruzada entre tenants por roles internos y evitar
--    escalación de privilegios a superadmin.
-- 4. Exige sucursal activa (b.is_active = true) en los RPC públicos de reservas.
-- ==============================================================================

-- 1. Columnas aditivas para administración de sucursales y usuarios
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_email_lower ON public.users (lower(email));
CREATE INDEX IF NOT EXISTS idx_users_branch_id ON public.users (branch_id);

-- 2. Revocar privilegios directos de tabla para PUBLIC y anon en tablas administrativas
REVOKE ALL ON TABLE public.tenants FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.users FROM PUBLIC, anon;

-- 3. Políticas RLS para public.tenants
DROP POLICY IF EXISTS tenant_all_policy ON public.tenants;

CREATE POLICY tenant_select_policy ON public.tenants
  FOR SELECT
  USING (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() IN ('admin', 'receptionist', 'staff')
      AND id = current_tenant_id()
    )
  );

CREATE POLICY tenant_update_policy ON public.tenants
  FOR UPDATE
  USING (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND id = current_tenant_id())
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND id = current_tenant_id())
  );

CREATE POLICY tenant_superadmin_write_policy ON public.tenants
  FOR ALL
  USING (current_user_role() = 'superadmin')
  WITH CHECK (current_user_role() = 'superadmin');

-- 4. Políticas RLS para public.branches
DROP POLICY IF EXISTS branch_read_policy ON public.branches;
DROP POLICY IF EXISTS branch_all_policy ON public.branches;

CREATE POLICY branch_select_policy ON public.branches
  FOR SELECT
  USING (
    (is_active = true AND (current_user_role() IS NULL OR current_user_role() = 'customer'))
    OR current_user_role() = 'superadmin'
    OR (
      current_user_role() IN ('admin', 'receptionist', 'staff')
      AND tenant_id = current_tenant_id()
    )
  );

CREATE POLICY branch_admin_insert_policy ON public.branches
  FOR INSERT
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
  );

CREATE POLICY branch_admin_update_policy ON public.branches
  FOR UPDATE
  USING (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
  );

CREATE POLICY branch_superadmin_delete_policy ON public.branches
  FOR DELETE
  USING (current_user_role() = 'superadmin');

-- 5. Políticas RLS para public.users (sin recursión, anti-escalación de privilegios)
DROP POLICY IF EXISTS user_all_policy ON public.users;

CREATE POLICY user_select_policy ON public.users
  FOR SELECT
  USING (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
    OR (
      current_user_role() IN ('receptionist', 'staff')
      AND tenant_id = current_tenant_id()
      AND id = NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::UUID
    )
  );

CREATE POLICY user_admin_insert_policy ON public.users
  FOR INSERT
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND tenant_id = current_tenant_id()
      AND role IN ('admin', 'receptionist', 'staff')
    )
  );

CREATE POLICY user_admin_update_policy ON public.users
  FOR UPDATE
  USING (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND tenant_id = current_tenant_id()
      AND role <> 'superadmin'
    )
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND tenant_id = current_tenant_id()
      AND role IN ('admin', 'receptionist', 'staff')
    )
  );

CREATE POLICY user_superadmin_delete_policy ON public.users
  FOR DELETE
  USING (current_user_role() = 'superadmin');

-- 6. Aislamiento de lectura/escritura en services, staff, staff_services, work_hours y time_blocks
DROP POLICY IF EXISTS service_read_policy ON public.services;
DROP POLICY IF EXISTS service_write_policy ON public.services;

CREATE POLICY service_select_policy ON public.services
  FOR SELECT
  USING (
    (is_active = true AND (current_user_role() IS NULL OR current_user_role() = 'customer'))
    OR current_user_role() = 'superadmin'
    OR (
      current_user_role() IN ('admin', 'receptionist', 'staff')
      AND tenant_id = current_tenant_id()
    )
  );

CREATE POLICY service_write_policy ON public.services
  FOR ALL
  USING (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
  );

DROP POLICY IF EXISTS staff_read_policy ON public.staff;
DROP POLICY IF EXISTS staff_write_policy ON public.staff;

CREATE POLICY staff_select_policy ON public.staff
  FOR SELECT
  USING (
    (is_active = true AND (current_user_role() IS NULL OR current_user_role() = 'customer'))
    OR current_user_role() = 'superadmin'
    OR (
      current_user_role() IN ('admin', 'receptionist', 'staff')
      AND tenant_id = current_tenant_id()
    )
  );

CREATE POLICY staff_write_policy ON public.staff
  FOR ALL
  USING (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
  );

DROP POLICY IF EXISTS staff_services_read_policy ON public.staff_services;
DROP POLICY IF EXISTS staff_services_write_policy ON public.staff_services;

CREATE POLICY staff_services_select_policy ON public.staff_services
  FOR SELECT
  USING (
    (current_user_role() IS NULL OR current_user_role() = 'customer')
    OR current_user_role() = 'superadmin'
    OR (
      current_user_role() IN ('admin', 'receptionist', 'staff')
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = staff_services.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
  );

CREATE POLICY staff_services_write_policy ON public.staff_services
  FOR ALL
  USING (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = staff_services.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = staff_services.staff_id
          AND st.tenant_id = current_tenant_id()
      )
      AND EXISTS (
        SELECT 1 FROM public.services sv
        WHERE sv.id = staff_services.service_id
          AND sv.tenant_id = current_tenant_id()
      )
    )
  );

DROP POLICY IF EXISTS work_hours_read_policy ON public.work_hours;
DROP POLICY IF EXISTS work_hours_write_policy ON public.work_hours;

CREATE POLICY work_hours_select_policy ON public.work_hours
  FOR SELECT
  USING (
    (current_user_role() IS NULL OR current_user_role() = 'customer')
    OR current_user_role() = 'superadmin'
    OR (
      current_user_role() IN ('admin', 'receptionist', 'staff')
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = work_hours.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
  );

CREATE POLICY work_hours_write_policy ON public.work_hours
  FOR ALL
  USING (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = work_hours.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = work_hours.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
  );

DROP POLICY IF EXISTS time_blocks_read_policy ON public.time_blocks;
DROP POLICY IF EXISTS time_blocks_write_policy ON public.time_blocks;

CREATE POLICY time_blocks_select_policy ON public.time_blocks
  FOR SELECT
  USING (
    (current_user_role() IS NULL OR current_user_role() = 'customer')
    OR current_user_role() = 'superadmin'
    OR (
      current_user_role() IN ('admin', 'receptionist', 'staff')
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = time_blocks.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
  );

CREATE POLICY time_blocks_write_policy ON public.time_blocks
  FOR ALL
  USING (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = time_blocks.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
    OR (
      current_user_role() = 'staff'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = time_blocks.staff_id
          AND st.tenant_id = current_tenant_id()
          AND st.user_id = NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::UUID
      )
    )
  )
  WITH CHECK (
    current_user_role() = 'superadmin'
    OR (
      current_user_role() = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = time_blocks.staff_id
          AND st.tenant_id = current_tenant_id()
      )
    )
    OR (
      current_user_role() = 'staff'
      AND EXISTS (
        SELECT 1 FROM public.staff st
        WHERE st.id = time_blocks.staff_id
          AND st.tenant_id = current_tenant_id()
          AND st.user_id = NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::UUID
      )
    )
  );

-- 7. Exigir sucursal activa (b.is_active = true) en los RPC públicos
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
    IF p_branch_id IS NULL OR p_staff_id IS NULL OR p_range_start IS NULL OR p_range_end IS NULL THEN
        RAISE EXCEPTION 'Parámetros obligatorios incompletos.'
            USING ERRCODE = '22023';
    END IF;

    IF p_range_end <= p_range_start THEN
        RAISE EXCEPTION 'El rango temporal es inválido.'
            USING ERRCODE = '22023';
    END IF;

    IF p_range_end - p_range_start > INTERVAL '7 days' THEN
        RAISE EXCEPTION 'El rango temporal solicitado excede el máximo permitido.'
            USING ERRCODE = '22023';
    END IF;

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
    WHERE b.id = p_branch_id
      AND b.is_active = true;

    IF NOT FOUND OR v_staff_branch <> p_branch_id OR v_staff_tenant <> v_branch_tenant THEN
        RAISE EXCEPTION 'El profesional no pertenece a la sucursal indicada.'
            USING ERRCODE = '22023';
    END IF;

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

    SELECT s.tenant_id, s.branch_id, s.is_active
    INTO v_staff_tenant, v_branch_id, v_staff_active
    FROM public.staff s
    WHERE s.id = p_staff_id;

    IF NOT FOUND OR NOT v_staff_active THEN
        RAISE EXCEPTION 'El profesional seleccionado no existe o no está activo.'
            USING ERRCODE = '22023';
    END IF;

    IF p_branch_id IS NOT NULL AND p_branch_id <> v_branch_id THEN
        RAISE EXCEPTION 'El profesional no pertenece a la sucursal seleccionada.'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = v_staff_tenant) THEN
        RAISE EXCEPTION 'El establecimiento asociado no es válido.'
            USING ERRCODE = '22023';
    END IF;

    SELECT b.tenant_id, b.timezone
    INTO v_branch_tenant, v_timezone
    FROM public.branches b
    WHERE b.id = v_branch_id
      AND b.is_active = true;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La sucursal del profesional no existe o no está activa.'
            USING ERRCODE = '22023';
    END IF;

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

    IF v_staff_tenant <> v_branch_tenant OR v_staff_tenant <> v_srv_tenant THEN
        RAISE EXCEPTION 'Inconsistencia entre establecimiento, sucursal, servicio y profesional.'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.staff_services ss
        WHERE ss.staff_id = p_staff_id
          AND ss.service_id = p_service_id
    ) THEN
        RAISE EXCEPTION 'El profesional seleccionado no brinda el servicio solicitado.'
            USING ERRCODE = '22023';
    END IF;

    v_end_time := p_start_time + make_interval(mins => v_duration);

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

    PERFORM pg_advisory_xact_lock(hashtext('aura_booking_staff'), hashtext(p_staff_id::text));

    IF EXISTS (
        SELECT 1
        FROM public.time_blocks tb
        WHERE tb.staff_id = p_staff_id
          AND tstzrange(tb.start_time, tb.end_time) && tstzrange(p_start_time, v_end_time)
    ) THEN
        RAISE EXCEPTION 'El horario seleccionado ya no está disponible.'
            USING ERRCODE = '23P01';
    END IF;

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

REVOKE ALL ON FUNCTION public.create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR, UUID) FROM anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_public_booking(UUID, UUID, TIMESTAMPTZ, VARCHAR, VARCHAR, VARCHAR, UUID) TO anon, authenticated;
