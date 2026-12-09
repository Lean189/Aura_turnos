-- ==============================================================================
-- Migración aditiva (Fase 10.2): Estado de invitaciones y aprovisionamiento
-- 1. Agrega invitation_status e invited_at a public.users.
-- 2. Endurece custom_access_token_hook para exigir invitation_status = 'active'
--    además de is_active = true y auth_user_id vinculado, impidiendo que
--    usuarios con invitación pendiente o revocada obtengan claims internos.
-- ==============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS invitation_status VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS invited_at TIMESTAMP WITH TIME ZONE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_invitation_status_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_invitation_status_check
      CHECK (invitation_status IN ('active', 'pending', 'revoked'));
  END IF;
END $$;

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
    SELECT u.id, u.tenant_id, u.role, u.branch_id, u.is_active, u.invitation_status
    INTO v_user
    FROM public.users u
    WHERE u.auth_user_id = v_auth_user_id
      AND u.is_active = true
      AND u.invitation_status = 'active'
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
