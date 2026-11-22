import { NextRequest, NextResponse } from "next/server";
import { getSupabaseClient } from "@/lib/supabase";
import { createBookingSchema } from "@/lib/validation";
import { AvailabilityService } from "@/lib/services/AvailabilityService";
import { Booking, SupabaseBookingRow } from "@/types";

// GET: Listar todas las reservas registradas en Supabase (filtradas por RLS)
export async function GET() {
  try {
    const supabase = await getSupabaseClient();
    const { data: bookings, error } = await supabase
      .from("bookings")
      .select(`
        *,
        services (name, price),
        staff (name),
        branches (name),
        customers (name, phone)
      `)
      .order("start_time", { ascending: true });

    if (error) {
      console.error("Error al obtener reservas de Supabase:", error);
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
    }));

    return NextResponse.json({ bookings: formattedBookings });
  } catch (error) {
    console.error("Error en GET /api/bookings:", error);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}

// POST: Crear una nueva reserva en Supabase con validación de RLS y reglas de negocio
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const supabase = await getSupabaseClient();

    // 1. Validar campos con Zod
    const validation = createBookingSchema.safeParse(body);
    if (!validation.success) {
      const errorMsg = validation.error.issues.map((e) => e.message).join(" ");
      return NextResponse.json({ error: errorMsg }, { status: 400 });
    }

    const { staffId, serviceId, customerName, phone, email, startTime } = validation.data;

    // 2. Obtener datos del profesional para hallar tenant_id y branch_id
    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("tenant_id, branch_id")
      .eq("id", staffId)
      .single();

    if (staffError || !staff) {
      return NextResponse.json({ error: "El profesional seleccionado no existe." }, { status: 400 });
    }

    // 3. Obtener precio y datos del servicio
    const { data: service, error: srvError } = await supabase
      .from("services")
      .select("price, duration_minutes")
      .eq("id", serviceId)
      .single();

    if (srvError || !service) {
      return NextResponse.json({ error: "El servicio seleccionado no existe." }, { status: 400 });
    }

    // 4. Pre-validación de reglas de negocio en Node.js
    const start = new Date(startTime);
    const checkResult = await AvailabilityService.validateBookingCreation(
      staffId,
      serviceId,
      start
    );

    if (!checkResult.isValid) {
      return NextResponse.json({ error: checkResult.error }, { status: 400 });
    }

    // 5. Creación atómica y segura mediante la RPC SECURITY DEFINER en PostgreSQL
    // Maneja clientes concurrentes, resuelve RLS sin SELECT público y valida restricciones GiST
    const { data: bookingResult, error: rpcError } = await supabase.rpc(
      "create_public_booking",
      {
        p_staff_id: staffId,
        p_service_id: serviceId,
        p_start_time: start.toISOString(),
        p_customer_name: customerName.trim(),
        p_customer_phone: phone.trim(),
        p_customer_email: email ? email.trim() : null,
      }
    );

    if (rpcError) {
      console.error("Error al crear reserva vía RPC:", rpcError);
      const isConflict =
        rpcError.code === "23P01" ||
        rpcError.message?.includes("ya no está disponible") ||
        rpcError.message?.includes("solapamiento") ||
        rpcError.message?.includes("bloqueado");

      return NextResponse.json(
        { error: rpcError.message || "Error al procesar la reserva." },
        { status: isConflict ? 409 : 400 }
      );
    }

    return NextResponse.json(
      { message: "Reserva confirmada con éxito.", booking: bookingResult },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error al crear reserva:", error);
    return NextResponse.json(
      { error: "Ocurrió un error interno del servidor." },
      { status: 500 }
    );
  }
}


