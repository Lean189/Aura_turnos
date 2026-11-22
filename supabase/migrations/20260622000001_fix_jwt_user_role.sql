-- ==============================================================================
-- Migración aditiva: Actualizar current_user_role() para leer 'user_role' del JWT
-- Permite que PostgREST use el rol estándar 'authenticated' de PostgreSQL
-- mientras las políticas RLS evalúan el rol de la aplicación ('admin', 'staff', etc.)
-- ==============================================================================

CREATE OR REPLACE FUNCTION current_user_role() RETURNS VARCHAR AS $$
  SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'user_role', '')::VARCHAR;
$$ LANGUAGE sql STABLE;
