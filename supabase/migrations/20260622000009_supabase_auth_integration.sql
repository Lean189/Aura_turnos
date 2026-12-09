-- ==============================================================================
-- Migración aditiva (Fase 10.1): Integración real con Supabase Auth
-- 1. Agrega public.users.auth_user_id vinculado a auth.users(id) con unicidad.
-- 2. Agrega public.current_app_user_id() para resolver el ID interno desde JWT.
-- 3. Actualiza políticas user_select_policy y time_blocks_write_policy para usar
--    current_app_user_id() manteniendo intacto el aislamiento multi-tenant.
-- 4. Implementa public.custom_access_token_hook(event jsonb) para emitir claims
--    verificados (user_role, tenantId, app_user_id, branchId) solo a usuarios
--    internos activos vinculados por auth_user_id.
-- ==============================================================================

-- 1. Columna de vínculo verificado con auth.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_auth_user_id_unique
  ON public.users (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

-- 2. Función helper para resolver el ID interno de public.users desde el JWT
CREATE OR REPLACE FUNCTION public.current_app_user_id() RETURNS UUID AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'app_user_id', '')::UUID,
    NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::UUID
  );
$$ LANGUAGE sql STABLE;

-- 3. Actualizar políticas dependientes de sub para compatibilidad con Supabase Auth
DROP POLICY IF EXISTS user_select_policy ON public.users;

CREATE POLICY user_select_policy ON public.users
  FOR SELECT
  USING (
    current_user_role() = 'superadmin'
    OR (current_user_role() = 'admin' AND tenant_id = current_tenant_id())
    OR (
      current_user_role() IN ('receptionist', 'staff')
      AND tenant_id = current_tenant_id()
      AND id = public.current_app_user_id()
    )
  );

DROP POLICY IF EXISTS time_blocks_write_policy ON public.time_blocks;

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
          AND st.user_id = public.current_app_user_id()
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
          AND st.user_id = public.current_app_user_id()
      )
    )
  );

-- 4. Custom Access Token Hook para Supabase Auth (GoTrue)
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_claims jsonb;
  v_auth_user_id uuid;
  v_user record;
BEGIN
  v_claims := COALESCE(event->'claims', '{}'::jsonb);
  v_auth_user_id := NULLIF(event->>'user_id', '')::uuid;

  -- Limpiar claims sensibles para impedir falsificación desde metadatos de usuario
  v_claims := v_claims - 'user_role' - 'tenantId' - 'app_user_id' - 'branchId';

  IF v_auth_user_id IS NOT NULL THEN
    SELECT u.id, u.tenant_id, u.role, u.branch_id, u.is_active
    INTO v_user
    FROM public.users u
    WHERE u.auth_user_id = v_auth_user_id
      AND u.is_active = true
      AND u.role IN ('superadmin', 'admin', 'receptionist', 'staff')
    LIMIT 1;

    IF FOUND THEN
      v_claims := jsonb_set(v_claims, '{user_role}', to_jsonb(v_user.role::text));
      v_claims := jsonb_set(v_claims, '{app_user_id}', to_jsonb(v_user.id::text));
      IF v_user.tenant_id IS NOT NULL THEN
        v_claims := jsonb_set(v_claims, '{tenantId}', to_jsonb(v_user.tenant_id::text));
      END IF;
      IF v_user.branch_id IS NOT NULL THEN
        v_claims := jsonb_set(v_claims, '{branchId}', to_jsonb(v_user.branch_id::text));
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('claims', v_claims);
END;
$$;

GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
REVOKE ALL ON FUNCTION public.custom_access_token_hook(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin;
