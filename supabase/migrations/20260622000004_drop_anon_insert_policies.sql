-- ==============================================================================
-- Migración aditiva: Endurecimiento RLS del flujo público (Fase 5.5)
-- Elimina exclusivamente las políticas de inserción directa anónima sobre
-- public.customers y public.bookings, manteniendo el flujo público operativo
-- únicamente a través del RPC seguro public.create_public_booking.
-- ==============================================================================

DROP POLICY IF EXISTS customer_anon_insert_policy ON public.customers;
DROP POLICY IF EXISTS booking_anon_insert_policy ON public.bookings;
