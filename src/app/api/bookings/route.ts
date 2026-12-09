import { NextRequest, NextResponse } from "next/server";
import { getServerAuthContext } from "@/lib/auth/session";
import { logServerError } from "@/lib/logger";
import { getSupabaseClient } from "@/lib/supabase/server";
import { createBookingSchema } from "@/lib/validation";
import { AvailabilityService } from "@/lib/services/AvailabilityService";
import { Booking, SupabaseBookingRow } from "@/types";

// GET: Listar reservas registradas en Supabase (filtradas por RLS y rol operativo)
export async function GET() {
  try {
    const authCtx = await getServerAuthContext();
    if (authCtx.status === "unauthenticated") {
      return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }
    if (authCtx.status === "inactive") {
      return NextResponse.json({ error: "Tu cuenta de usuario ha sido desactivada." }, { status: 403 });
    }
    if (authCtx.status !== "authorized") {
      return NextResponse.json({ error: "No tienes permisos para consultar reservas." }, { status: 403 });
    }

    const { user, supabase } = authCtx;
    const effectiveRole = user.role;
    const effectiveBranchId = user.branchId;

    let query = supabase
      .from("bookings")
      .select(`
        *,
        services (name, price),
        staff (name),
        branches (name),
        customers (name, phone)
      `)
      .order("start_time", { ascending: true });

    if (effectiveRole === "staff") {
      const { data: staffProfile } = await supabase
        .from("staff")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!staffProfile) {
        return NextResponse.json({ bookings: [] });
      }
      query = query.eq("staff_id", staffProfile.id);
    } else if (effectiveRole === "receptionist" && effectiveBranchId) {
      query = query.eq("branch_id", effectiveBranchId);
    }

    const { data: bookings, error } = await query;

    if (error) {
      logServerError("GET /api/bookings consulta", error);
      return NextResponse.json({ error: "Error al consultar las reservas." }, { status: 500 });
    }

    // Aplanar o transformar el formato para mantener compatibilidad con el dashboard frontend
    const rawBookings = (bookings || []) as SupabaseBookingRow[];
    const formattedBookings: Booking[] = rawBookings.map((b: SupabaseBookingRow) => ({
      id: b.id,
      branchId: b.branch_id,
      staffId: b.staff_id,
      serviceId: b.service_id,
      customerName: b.customers?.name || "Desconocido",
      phone: b.customers?.phone || "",
      startTime: b.start_time,
      endTime: b.end_time,
      status: b.status,
      notes: b.notes,
      priceCharged: Number(b.price_charged),
    }));

    return NextResponse.json({ bookings: formattedBookings });
  } catch (error) {
    logServerError("GET /api/bookings inesperado", error);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}

const SAFE_RPC_VALIDATION_MESSAGES = new Set<string>([
  "Parámetros obligatorios incompletos.",
  "El nombre del cliente debe tener entre 2 y 255 caracteres.",
  "El número de teléfono debe tener entre 6 y 50 caracteres.",
  "El correo electrónico no tiene un formato válido.",
  "No es posible reservar en el pasado.",
  "El profesional seleccionado no existe o no está activo.",
  "El profesional no pertenece a la sucursal seleccionada.",
  "El establecimiento asociado no es válido.",
  "La sucursal del profesional no existe.",
  "La sucursal del profesional no existe o no está activa.",
  "El servicio seleccionado no existe o no está activo.",
  "La duración del servicio es inválida.",
  "Inconsistencia entre establecimiento, sucursal, servicio y profesional.",
  "El profesional seleccionado no brinda el servicio solicitado.",
  "El horario seleccionado está fuera de la jornada laboral del profesional.",
]);

// POST: Crear una nueva reserva en Supabase con validación de RLS y reglas de negocio
export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "El formato de la solicitud no es un JSON válido." },
        { status: 400 }
      );
    }

    const supabase = await getSupabaseClient();

    // 1. Validar campos de entrada con Zod
    const validation = createBookingSchema.safeParse(body);
    if (!validation.success) {
      const errorMsg = validation.error.issues.map((e) => e.message).join(" ");
      return NextResponse.json({ error: errorMsg }, { status: 400 });
    }

    const { branchId, staffId, serviceId, customerName, phone, email, startTime } = validation.data;

    // 2. Pre-validación de reglas de negocio y disponibilidad
    const start = new Date(startTime);
    const checkResult = await AvailabilityService.validateBookingCreation(
      staffId,
      serviceId,
      start,
      branchId
    );

    if (!checkResult.isValid) {
      return NextResponse.json(
        { error: checkResult.error || "Los datos de la reserva no son válidos." },
        { status: checkResult.statusCode ?? 400 }
      );
    }

    // 3. Creación atómica y segura mediante la RPC SECURITY DEFINER en PostgreSQL
    // Protegida por bloqueo transaccional y restricción física GiST (SQLSTATE 23P01)
    const { data: bookingResult, error: rpcError } = await supabase.rpc(
      "create_public_booking",
      {
        p_staff_id: staffId,
        p_service_id: serviceId,
        p_start_time: start.toISOString(),
        p_customer_name: customerName,
        p_customer_phone: phone,
        p_customer_email: email || null,
        p_branch_id: branchId ?? null,
      }
    );

    if (rpcError) {
      // SQLSTATE 23P01: Violación de restricción de exclusión (solapamiento de reservas o bloqueo)
      if (rpcError.code === "23P01") {
        return NextResponse.json(
          { error: "El horario seleccionado ya no está disponible." },
          { status: 409 }
        );
      }

      // SQLSTATE 22023 / 22P02: Errores controlados de validación de parámetros o negocio
      if (rpcError.code === "22023") {
        const safeMsg =
          rpcError.message && SAFE_RPC_VALIDATION_MESSAGES.has(rpcError.message)
            ? rpcError.message
            : "Los datos proporcionados para la reserva no son válidos.";
        return NextResponse.json({ error: safeMsg }, { status: 400 });
      }

      if (rpcError.code === "22P02") {
        return NextResponse.json(
          { error: "Los identificadores proporcionados no tienen un formato válido." },
          { status: 400 }
        );
      }

      // Cualquier otro error de base de datos o infraestructura se registra internamente sin exponerse
      logServerError("POST /api/bookings create_public_booking", rpcError);
      return NextResponse.json(
        { error: "Ocurrió un error al procesar la reserva." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { message: "Reserva confirmada con éxito.", booking: bookingResult },
      { status: 201 }
    );
  } catch (error) {
    logServerError("POST /api/bookings inesperado", error);
    return NextResponse.json(
      { error: "Ocurrió un error interno del servidor." },
      { status: 500 }
    );
  }
}


