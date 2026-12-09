-- ==============================================================================
-- Migración aditiva (Fase 8): Permitir jornadas divididas en public.work_hours
-- Elimina la restricción UNIQUE (staff_id, day_of_week) para habilitar
-- múltiples bloques horarios por día (ej. turno mañana y turno tarde).
-- ==============================================================================

ALTER TABLE public.work_hours
DROP CONSTRAINT IF EXISTS work_hours_staff_id_day_of_week_key;
