import { NextRequest, NextResponse } from "next/server";
import { getServerAuthContext } from "@/lib/auth/session";
import { logServerError } from "@/lib/logger";
import { updateBookingSchema, uuidParamSchema } from "@/lib/validation";
import { AvailabilityService } from "@/lib/services/AvailabilityService";
import { BookingStatus } from "@/types";

const ALLOWED_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["completed", "cancelled", "no_show"],
  cancelled: [],
  completed: [],
  no_show: [],
};

const RESCHEDULABLE_STATUSES = new Set<BookingStatus>(["pending", "confirmed"]);

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCtx = await getServerAuthContext();
    if (authCtx.status === "unauthenticated") {
      return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }
    if (authCtx.status === "inactive") {
      return NextResponse.json({ error: "Tu cuenta de usuario ha sido desactivada." }, { status: 403 });
    }
    if (authCtx.status !== "authorized") {
      return NextResponse.json({ error: "No tienes permisos para gestionar reservas." }, { status: 403 });
    }

    const { id } = await params;
    if (!uuidParamSchema.safeParse(id).success) {
      return NextResponse.json(
        { error: "El identificador de la reserva no es válido." },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "El formato de la solicitud no es válido." }, { status: 400 });
    }

    const validation = updateBookingSchema.safeParse(body);
    if (!validation.success) {
      const errorMsg = validation.error.issues.map((e) => e.message).join(" ");
      return NextResponse.json({ error: errorMsg }, { status: 400 });
    }

    const { status: requestedStatus, startTime: requestedStartTime } = validation.data;
    const { user, supabase } = authCtx;
    const effectiveRole = user.role;
    const effectiveBranchId = user.branchId;

    // 1. Obtener la reserva actual (RLS ya filtra por tenant)
    const { data: existingBooking, error: fetchError } = await supabase
      .from("bookings")
      .select(`
        *,
        customers (name, phone)
      `)
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      logServerError("PATCH /api/bookings/[id] consulta", fetchError);
      return NextResponse.json({ error: "Error al consultar la reserva." }, { status: 500 });
    }

    if (!existingBooking) {
      return NextResponse.json(
        { error: "Reserva no encontrada o sin permisos de acceso." },
        { status: 404 }
      );
    }

    // Validación explícita de aislamiento multi-tenant (404 uniforme para no revelar recursos ajenos)
    if (effectiveRole !== "superadmin" && existingBooking.tenant_id !== user.tenantId) {
      return NextResponse.json(
        { error: "Reserva no encontrada o sin permisos de acceso." },
        { status: 404 }
      );
    }

    // 2. Si el usuario es 'staff', verificar que la reserva pertenezca a su perfil profesional
    if (effectiveRole === "staff") {
      const { data: staffProfile } = await supabase
        .from("staff")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!staffProfile || existingBooking.staff_id !== staffProfile.id) {
        return NextResponse.json(
          { error: "Solo puedes gestionar reservas asignadas a tu agenda." },
          { status: 403 }
        );
      }
    } else if (effectiveRole === "receptionist" && effectiveBranchId) {
      if (existingBooking.branch_id !== effectiveBranchId) {
        return NextResponse.json(
          { error: "Solo puedes gestionar reservas de tu sucursal asignada." },
          { status: 403 }
        );
      }
    }

    const currentStatus = existingBooking.status as BookingStatus;
    const updatePayload: { status?: BookingStatus; start_time?: string; end_time?: string } = {};

    // 3. Validar transición de estado si se solicitó cambiar status
    if (requestedStatus !== undefined) {
      if (requestedStatus === currentStatus) {
        return NextResponse.json(
          { error: `La reserva ya se encuentra en estado '${currentStatus}'.` },
          { status: 400 }
        );
      }

      const allowedNext = ALLOWED_TRANSITIONS[currentStatus] ?? [];
      if (!allowedNext.includes(requestedStatus)) {
        return NextResponse.json(
          {
            error: `No se puede cambiar una reserva de '${currentStatus}' a '${requestedStatus}'.`,
          },
          { status: 400 }
        );
      }

      updatePayload.status = requestedStatus;
    }

    // 4. Validar reprogramación si se solicitó nueva fecha/hora
    if (requestedStartTime !== undefined) {
      if (!RESCHEDULABLE_STATUSES.has(currentStatus)) {
        return NextResponse.json(
          { error: "Solo se pueden reprogramar reservas pendientes o confirmadas." },
          { status: 400 }
        );
      }

      const newStart = new Date(requestedStartTime);
      const rescheduleCheck = await AvailabilityService.validateBookingReschedule(
        existingBooking.id,
        existingBooking.staff_id,
        existingBooking.service_id,
        newStart
      );

      if (!rescheduleCheck.isValid || !rescheduleCheck.newEnd) {
        return NextResponse.json(
          { error: rescheduleCheck.error || "No es posible reprogramar al horario elegido." },
          { status: rescheduleCheck.statusCode ?? 400 }
        );
      }

      updatePayload.start_time = newStart.toISOString();
      updatePayload.end_time = rescheduleCheck.newEnd.toISOString();
    }

    // 5. Ejecutar actualización preservando historial e integridad GiST
    const { data: updated, error: updateError } = await supabase
      .from("bookings")
      .update(updatePayload)
      .eq("id", id)
      .select(`
        *,
        customers (name, phone)
      `)
      .single();

    if (updateError || !updated) {
      if (updateError?.code === "23P01") {
        return NextResponse.json(
          { error: "El horario seleccionado ya no está disponible." },
          { status: 409 }
        );
      }
      logServerError("PATCH /api/bookings/[id] actualización", updateError);
      return NextResponse.json(
        { error: "No fue posible actualizar la reserva." },
        { status: 500 }
      );
    }

    const formattedBooking = {
      id: updated.id,
      branchId: updated.branch_id,
      staffId: updated.staff_id,
      serviceId: updated.service_id,
      customerName: updated.customers?.name || existingBooking.customers?.name || "Desconocido",
      phone: updated.customers?.phone || existingBooking.customers?.phone || "",
      startTime: updated.start_time,
      endTime: updated.end_time,
      status: updated.status,
      notes: updated.notes,
      priceCharged: Number(updated.price_charged),
    };

    return NextResponse.json({
      message: requestedStartTime
        ? "Reserva reprogramada correctamente."
        : "Estado de la reserva actualizado correctamente.",
      booking: formattedBooking,
    });
  } catch (error) {
    logServerError("PATCH /api/bookings/[id] inesperado", error);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}

