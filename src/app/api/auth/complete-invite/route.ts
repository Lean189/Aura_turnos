import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const ALLOWED_INVITE_ROLES = new Set(["admin", "receptionist", "staff"]);

/**
 * Completa la activación de un usuario invitado tras establecer su contraseña en Supabase Auth.
 * Vincula estrictamente por auth_user_id = auth.users.id, nunca por coincidencia de correo.
 */
export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user: authUser },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !authUser) {
      return NextResponse.json({ error: "Sesión de invitación inválida o expirada." }, { status: 401 });
    }

    if (!authUser.email_confirmed_at && !authUser.confirmed_at) {
      return NextResponse.json({ error: "La identidad de correo aún no ha sido confirmada." }, { status: 403 });
    }

    const supabaseAdmin = createAdminSupabaseClient();
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: "Servicio administrativo de autenticación no configurado." },
        { status: 503 }
      );
    }

    const { data: targetUser, error: findErr } = await supabaseAdmin
      .from("users")
      .select("id, tenant_id, role, branch_id, is_active, invitation_status, auth_user_id")
      .eq("auth_user_id", authUser.id)
      .maybeSingle();

    if (findErr || !targetUser) {
      return NextResponse.json(
        { error: "No existe una invitación válida asociada a esta identidad." },
        { status: 403 }
      );
    }

    if (!ALLOWED_INVITE_ROLES.has(targetUser.role)) {
      return NextResponse.json(
        { error: "El rol asignado no está autorizado para activación por invitación." },
        { status: 403 }
      );
    }

    if (targetUser.invitation_status === "revoked") {
      return NextResponse.json(
        { error: "Esta invitación fue revocada por un administrador." },
        { status: 403 }
      );
    }

    if (targetUser.invitation_status === "active") {
      if (targetUser.is_active === false) {
        return NextResponse.json(
          { error: "Tu cuenta de usuario ha sido desactivada." },
          { status: 403 }
        );
      }
      return NextResponse.json({
        message: "Tu cuenta ya se encuentra activa.",
        activated: true,
      });
    }

    const { error: updateErr } = await supabaseAdmin
      .from("users")
      .update({
        is_active: true,
        invitation_status: "active",
      })
      .eq("id", targetUser.id)
      .eq("auth_user_id", authUser.id)
      .eq("invitation_status", "pending");

    if (updateErr) {
      console.error("Error al activar usuario invitado:", { code: updateErr.code });
      return NextResponse.json({ error: "No fue posible activar la cuenta." }, { status: 500 });
    }

    return NextResponse.json({
      message: "Cuenta activada correctamente.",
      activated: true,
    });
  } catch (error) {
    console.error("Error en POST /api/auth/complete-invite:", error);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}

