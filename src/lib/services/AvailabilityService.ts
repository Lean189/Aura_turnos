import { getSupabaseClient } from "@/lib/supabase";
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
      .single();
    
    if (srvError || !service) return [];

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
      .single();

    if (staffError || !staff) return [];

    // 3. Obtener sucursal para huso horario
    const { data: branch, error: branchError } = await supabase
      .from("branches")
      .select("*")
      .eq("id", staff.branch_id)
      .single();

    if (branchError || !branch) return [];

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

    // 7. Traer reservas activas y bloqueos de ese día para evitar solapamientos
    const { data: activeBookings } = await supabase
      .from("bookings")
      .select("start_time, end_time")
      .eq("staff_id", staffId)
      .not("status", "in", '("cancelled","no_show")')
      .lt("start_time", lastBlockEnd.toISOString())
      .gt("end_time", firstBlockStart.toISOString());

    const { data: activeBlocks } = await supabase
      .from("time_blocks")
      .select("start_time, end_time")
      .eq("staff_id", staffId)
      .lt("start_time", lastBlockEnd.toISOString())
      .gt("end_time", firstBlockStart.toISOString());

    const busyRanges = [
      ...(activeBookings || []).map(b => ({ start: new Date(b.start_time), end: new Date(b.end_time) })),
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
    start: Date
  ): Promise<{ isValid: boolean; error?: string }> {
    const supabase = await getSupabaseClient();

    // 1. Obtener datos de servicio
    const { data: service, error: srvError } = await supabase
      .from("services")
      .select("*")
      .eq("id", serviceId)
      .single();
    
    if (srvError || !service || !service.is_active) {
      return { isValid: false, error: "El servicio seleccionado no existe o no está activo." };
    }

    // Validar duración positiva entera
    const durationMinutes = Number(service.duration_minutes);
    if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
      return { isValid: false, error: "La duración del servicio es inválida." };
    }

    // 2. Obtener datos de profesional
    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("*")
      .eq("id", staffId)
      .single();

    if (staffError || !staff || !staff.is_active) {
      return { isValid: false, error: "El profesional seleccionado no existe o no está activo." };
    }

    // 2.1 Verificar coincidencia de inquilino
    if (staff.tenant_id !== service.tenant_id) {
      return { isValid: false, error: "El servicio y el profesional no pertenecen al mismo establecimiento." };
    }

    // 2.2 Verificar relación profesional - servicio (staff_services)
    const { data: staffServiceRel, error: relError } = await supabase
      .from("staff_services")
      .select("staff_id")
      .eq("staff_id", staffId)
      .eq("service_id", serviceId)
      .maybeSingle();

    if (relError || !staffServiceRel) {
      return { isValid: false, error: "El profesional no brinda el servicio seleccionado." };
    }

    // 3. Obtener sucursal
    const { data: branch, error: branchError } = await supabase
      .from("branches")
      .select("*")
      .eq("id", staff.branch_id)
      .single();

    if (branchError || !branch) {
      return { isValid: false, error: "La sucursal del profesional no existe o es inválida." };
    }

    const end = new Date(start.getTime() + durationMinutes * 60000);

    // 4. No reservar en el pasado
    if (start.getTime() <= Date.now()) {
      return { isValid: false, error: "No es posible reservar en el pasado." };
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

    if (whError || !workHours || workHours.length === 0) {
      return { isValid: false, error: "El profesional no trabaja el día de la cita solicitada." };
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
        error: "El horario seleccionado está fuera de la jornada laboral del profesional para ese día."
      };
    }

    // 7. Verificar solapamiento con otras reservas en Supabase
    const { data: overlappingBookings, error: bOverlapError } = await supabase
      .from("bookings")
      .select("id")
      .eq("staff_id", staffId)
      .not("status", "in", '("cancelled","no_show")')
      .lt("start_time", end.toISOString())
      .gt("end_time", start.toISOString());

    if (bOverlapError) {
      return { isValid: false, error: "Error al validar solapamiento de reservas." };
    }

    if (overlappingBookings && overlappingBookings.length > 0) {
      return { isValid: false, error: "El horario ya está reservado por otra cita." };
    }

    // 8. Verificar solapamiento con bloqueos administrativos
    const { data: overlappingBlocks, error: blockOverlapError } = await supabase
      .from("time_blocks")
      .select("id")
      .eq("staff_id", staffId)
      .lt("start_time", end.toISOString())
      .gt("end_time", start.toISOString());

    if (blockOverlapError) {
      return { isValid: false, error: "Error al validar bloqueos de agenda." };
    }

    if (overlappingBlocks && overlappingBlocks.length > 0) {
      return { isValid: false, error: "El horario seleccionado está bloqueado por motivos administrativos." };
    }

    return { isValid: true };
  }
}
