import { getSupabaseClient } from "@/lib/supabase/server";
import { PublicBusySlotRow } from "@/types";
import {
  combineDateAndTimeInTimezone,
  getLocalDateDayOfWeek,
  getLocalDateString
} from "@/lib/timezone";

export class AvailabilityService {
  /**
   * Genera las franjas horarias disponibles para un profesional, fecha y servicio.
   */
  static async getAvailableSlots(
    staffId: string,
    serviceId: string,
    dateStr: string // Formato 'YYYY-MM-DD'
  ): Promise<string[]> {
    const supabase = await getSupabaseClient();

    // 1. Obtener datos de servicio
    const { data: service, error: srvError } = await supabase
      .from("services")
      .select("*")
      .eq("id", serviceId)
      .maybeSingle();
    
    if (srvError || !service || !service.is_active) return [];

    // Validar duración positiva entera
    const durationMinutes = Number(service.duration_minutes);
    if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
      return [];
    }

    // 2. Obtener datos de profesional
    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("*")
      .eq("id", staffId)
      .maybeSingle();

    if (staffError || !staff || !staff.is_active || staff.tenant_id !== service.tenant_id) return [];

    // 3. Obtener sucursal para huso horario
    const { data: branch, error: branchError } = await supabase
      .from("branches")
      .select("*")
      .eq("id", staff.branch_id)
      .maybeSingle();

    if (branchError || !branch || branch.is_active === false || branch.tenant_id !== staff.tenant_id) return [];

    // 4. Determinar día de la semana en el local
    const noonLocal = combineDateAndTimeInTimezone(dateStr, "12:00", branch.timezone);
    const dayOfWeek = getLocalDateDayOfWeek(noonLocal, branch.timezone);

    // 5. Buscar horarios laborales de ese día (soporta bloques múltiples independientes)
    const { data: workHours, error: whError } = await supabase
      .from("work_hours")
      .select("*")
      .eq("staff_id", staffId)
      .eq("day_of_week", dayOfWeek)
      .eq("is_active", true)
      .order("start_time", { ascending: true });

    if (whError || !workHours || workHours.length === 0) {
      return []; // El profesional no trabaja o no está activo ese día
    }

    // 6. Delimitar la jornada en UTC para consultar reservas y bloqueos
    const firstBlockStart = combineDateAndTimeInTimezone(dateStr, workHours[0].start_time, branch.timezone);
    const lastBlockEnd = combineDateAndTimeInTimezone(dateStr, workHours[workHours.length - 1].end_time, branch.timezone);

    // 7. Traer franjas ocupadas (RPC segura, sin datos personales) y bloqueos del día
    const { data: activeBookings, error: busyError } = await supabase.rpc("get_public_busy_slots", {
      p_branch_id: staff.branch_id,
      p_staff_id: staffId,
      p_range_start: firstBlockStart.toISOString(),
      p_range_end: lastBlockEnd.toISOString(),
    });

    if (busyError) return [];
    const busySlots = (activeBookings || []) as PublicBusySlotRow[];

    const { data: activeBlocks } = await supabase
      .from("time_blocks")
      .select("start_time, end_time")
      .eq("staff_id", staffId)
      .lt("start_time", lastBlockEnd.toISOString())
      .gt("end_time", firstBlockStart.toISOString());

    const busyRanges = [
      ...busySlots.map(b => ({ start: new Date(b.start_time), end: new Date(b.end_time) })),
      ...(activeBlocks || []).map(tb => ({ start: new Date(tb.start_time), end: new Date(tb.end_time) }))
    ];

    // 8. Generar los slots a partir del inicio de cada bloque laboral independientemente
    // El intervalo (step) entre horarios ofrecidos es igual a la duración del servicio
    const availableSlots: string[] = [];
    const durationMs = durationMinutes * 60 * 1000;
    const stepMs = durationMs;

    for (const workHour of workHours) {
      const blockStart = combineDateAndTimeInTimezone(dateStr, workHour.start_time, branch.timezone);
      const blockEnd = combineDateAndTimeInTimezone(dateStr, workHour.end_time, branch.timezone);

      let currentStart = new Date(blockStart);

      // No ofrecer turnos cuyo horario de finalización supere el cierre del bloque laboral
      while (currentStart.getTime() + durationMs <= blockEnd.getTime()) {
        const currentEnd = new Date(currentStart.getTime() + durationMs);

        // Excluir horarios que se superpongan con reservas existentes o bloqueos
        const hasConflict = busyRanges.some(
          busy => currentStart < busy.end && currentEnd > busy.start
        );

        const isPast = currentStart.getTime() <= Date.now();

        if (!hasConflict && !isPast) {
          availableSlots.push(currentStart.toISOString());
        }

        // Avanzar el intervalo de la duración del servicio
        currentStart = new Date(currentStart.getTime() + stepMs);
      }
    }

    return availableSlots;
  }

  /**
   * Realiza todas las comprobaciones de reglas de negocio para crear una reserva en Supabase.
   */
  static async validateBookingCreation(
    staffId: string,
    serviceId: string,
    start: Date,
    branchId?: string
  ): Promise<{ isValid: boolean; error?: string; statusCode?: 400 | 409 | 500 }> {
    const supabase = await getSupabaseClient();

    // 1. Obtener datos de servicio
    const { data: service, error: srvError } = await supabase
      .from("services")
      .select("*")
      .eq("id", serviceId)
      .maybeSingle();

    if (srvError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar el servicio seleccionado." };
    }

    if (!service || !service.is_active) {
      return { isValid: false, statusCode: 400, error: "El servicio seleccionado no existe o no está activo." };
    }

    // Validar duración positiva entera
    const durationMinutes = Number(service.duration_minutes);
    if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
      return { isValid: false, statusCode: 400, error: "La duración del servicio es inválida." };
    }

    // 2. Obtener datos de profesional
    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("*")
      .eq("id", staffId)
      .maybeSingle();

    if (staffError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar el profesional seleccionado." };
    }

    if (!staff || !staff.is_active) {
      return { isValid: false, statusCode: 400, error: "El profesional seleccionado no existe o no está activo." };
    }

    if (branchId && staff.branch_id !== branchId) {
      return { isValid: false, statusCode: 400, error: "El profesional no pertenece a la sucursal seleccionada." };
    }

    // 2.1 Verificar coincidencia de inquilino
    if (staff.tenant_id !== service.tenant_id) {
      return { isValid: false, statusCode: 400, error: "El servicio y el profesional no pertenecen al mismo establecimiento." };
    }

    // 2.2 Verificar relación profesional - servicio (staff_services)
    const { data: staffServiceRel, error: relError } = await supabase
      .from("staff_services")
      .select("staff_id")
      .eq("staff_id", staffId)
      .eq("service_id", serviceId)
      .maybeSingle();

    if (relError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar la asignación del servicio." };
    }

    if (!staffServiceRel) {
      return { isValid: false, statusCode: 400, error: "El profesional no brinda el servicio seleccionado." };
    }

    // 3. Obtener sucursal y verificar correspondencia de inquilino
    const { data: branch, error: branchError } = await supabase
      .from("branches")
      .select("*")
      .eq("id", staff.branch_id)
      .maybeSingle();

    if (branchError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar la sucursal del profesional." };
    }

    if (!branch || branch.is_active === false || branch.tenant_id !== staff.tenant_id) {
      return { isValid: false, statusCode: 400, error: "La sucursal del profesional no existe o no está activa." };
    }

    const end = new Date(start.getTime() + durationMinutes * 60000);

    // 4. No reservar en el pasado
    if (start.getTime() <= Date.now()) {
      return { isValid: false, statusCode: 400, error: "No es posible reservar en el pasado." };
    }

    // 5. Obtener día local e info laboral (soporta bloques múltiples)
    const localDateStr = getLocalDateString(start, branch.timezone);
    const dayOfWeek = getLocalDateDayOfWeek(start, branch.timezone);

    const { data: workHours, error: whError } = await supabase
      .from("work_hours")
      .select("*")
      .eq("staff_id", staffId)
      .eq("day_of_week", dayOfWeek)
      .eq("is_active", true)
      .order("start_time", { ascending: true });

    if (whError) {
      return { isValid: false, statusCode: 500, error: "Error al consultar el horario laboral del profesional." };
    }

    if (!workHours || workHours.length === 0) {
      return { isValid: false, statusCode: 400, error: "El profesional no trabaja el día de la cita solicitada." };
    }

    // 6. Verificar si la reserva entra completamente en alguno de los bloques laborales
    const fitsInAnyBlock = workHours.some(wh => {
      const blockStart = combineDateAndTimeInTimezone(localDateStr, wh.start_time, branch.timezone);
      const blockEnd = combineDateAndTimeInTimezone(localDateStr, wh.end_time, branch.timezone);
      return start >= blockStart && end <= blockEnd;
    });

    if (!fitsInAnyBlock) {
      return {
        isValid: false,
        statusCode: 400,
        error: "El horario seleccionado está fuera de la jornada laboral del profesional para ese día."
      };
    }

    // 7. Verificar solapamiento con otras reservas mediante la RPC segura de franjas ocupadas
    const { data: overlappingBookings, error: bOverlapError } = await supabase.rpc("get_public_busy_slots", {
      p_branch_id: staff.branch_id,
      p_staff_id: staffId,
      p_range_start: start.toISOString(),
      p_range_end: end.toISOString(),
    });

    if (bOverlapError) {
      return { isValid: false, statusCode: 500, error: "Error al validar disponibilidad de la agenda." };
    }

    if (overlappingBookings && overlappingBookings.length > 0) {
      return { isValid: false, statusCode: 409, error: "El horario seleccionado ya no está disponible." };
    }

    // 8. Verificar solapamiento con bloqueos administrativos
    const { data: overlappingBlocks, error: blockOverlapError } = await supabase
      .from("time_blocks")
      .select("id")
      .eq("staff_id", staffId)
      .lt("start_time", end.toISOString())
      .gt("end_time", start.toISOString());

    if (blockOverlapError) {
      return { isValid: false, statusCode: 500, error: "Error al validar disponibilidad de la agenda." };
    }

    if (overlappingBlocks && overlappingBlocks.length > 0) {
      return { isValid: false, statusCode: 409, error: "El horario seleccionado ya no está disponible." };
    }

    return { isValid: true };
  }

  /**
   * Valida la reprogramación de una reserva existente excluyendo su propio ID.
   */
  static async validateBookingReschedule(
    bookingId: string,
    staffId: string,
    serviceId: string,
    newStart: Date
  ): Promise<{ isValid: boolean; newEnd?: Date; error?: string; statusCode?: 400 | 409 | 500 }> {
    const supabase = await getSupabaseClient();

    const { data: service, error: srvError } = await supabase
      .from("services")
      .select("duration_minutes, is_active, tenant_id")
      .eq("id", serviceId)
      .maybeSingle();

    if (srvError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar el servicio del turno." };
    }

    if (!service || !service.is_active) {
      return { isValid: false, statusCode: 400, error: "El servicio del turno no existe o está inactivo." };
    }

    const durationMinutes = Number(service.duration_minutes);
    if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
      return { isValid: false, statusCode: 400, error: "La duración del servicio es inválida." };
    }

    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("branch_id, tenant_id, is_active")
      .eq("id", staffId)
      .maybeSingle();

    if (staffError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar el profesional del turno." };
    }

    if (!staff || !staff.is_active) {
      return { isValid: false, statusCode: 400, error: "El profesional no está activo." };
    }

    const { data: branch, error: branchError } = await supabase
      .from("branches")
      .select("timezone, tenant_id, is_active")
      .eq("id", staff.branch_id)
      .maybeSingle();

    if (branchError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar la sucursal." };
    }

    if (!branch || branch.is_active === false || branch.tenant_id !== staff.tenant_id) {
      return { isValid: false, statusCode: 400, error: "La sucursal del profesional no está activa o es inválida." };
    }

    if (newStart.getTime() <= Date.now()) {
      return { isValid: false, statusCode: 400, error: "No es posible reprogramar un turno en el pasado." };
    }

    const newEnd = new Date(newStart.getTime() + durationMinutes * 60000);
    const localDateStr = getLocalDateString(newStart, branch.timezone);
    const dayOfWeek = getLocalDateDayOfWeek(newStart, branch.timezone);

    const { data: workHours, error: whError } = await supabase
      .from("work_hours")
      .select("start_time, end_time")
      .eq("staff_id", staffId)
      .eq("day_of_week", dayOfWeek)
      .eq("is_active", true)
      .order("start_time", { ascending: true });

    if (whError) {
      return { isValid: false, statusCode: 500, error: "Error al consultar la jornada laboral." };
    }

    if (!workHours || workHours.length === 0) {
      return { isValid: false, statusCode: 400, error: "El profesional no trabaja el día seleccionado." };
    }

    const fitsInAnyBlock = workHours.some((wh) => {
      const blockStart = combineDateAndTimeInTimezone(localDateStr, wh.start_time, branch.timezone);
      const blockEnd = combineDateAndTimeInTimezone(localDateStr, wh.end_time, branch.timezone);
      return newStart >= blockStart && newEnd <= blockEnd;
    });

    if (!fitsInAnyBlock) {
      return {
        isValid: false,
        statusCode: 400,
        error: "El nuevo horario está fuera de la jornada laboral del profesional.",
      };
    }

    const { data: overlappingBookings, error: bOverlapError } = await supabase
      .from("bookings")
      .select("id")
      .eq("staff_id", staffId)
      .neq("id", bookingId)
      .not("status", "in", '("cancelled","no_show")')
      .lt("start_time", newEnd.toISOString())
      .gt("end_time", newStart.toISOString());

    if (bOverlapError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar disponibilidad de la agenda." };
    }

    if (overlappingBookings && overlappingBookings.length > 0) {
      return { isValid: false, statusCode: 409, error: "El horario seleccionado ya no está disponible." };
    }

    const { data: overlappingBlocks, error: blockOverlapError } = await supabase
      .from("time_blocks")
      .select("id")
      .eq("staff_id", staffId)
      .lt("start_time", newEnd.toISOString())
      .gt("end_time", newStart.toISOString());

    if (blockOverlapError) {
      return { isValid: false, statusCode: 500, error: "Error al verificar bloqueos de agenda." };
    }

    if (overlappingBlocks && overlappingBlocks.length > 0) {
      return { isValid: false, statusCode: 409, error: "El horario seleccionado está bloqueado." };
    }

    return { isValid: true, newEnd };
  }
}
