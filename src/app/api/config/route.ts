import { NextRequest, NextResponse } from "next/server";
import { getServerAuthContext } from "@/lib/auth/session";
import { logServerError } from "@/lib/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  updateWorkHourSchema,
  createWorkHourSchema,
  createTimeBlockSchema,
  createServiceSchema,
  updateServiceSchema,
  createStaffSchema,
  updateStaffSchema,
  setStaffServicesSchema,
  createBranchSchema,
  updateBranchSchema,
  createTenantUserSchema,
  updateTenantUserSchema,
  inviteTenantUserSchema,
  revokeInvitationSchema,
} from "@/lib/validation";
import {
  WorkHour,
  TimeBlock,
  Service,
  Staff,
  Branch,
  TenantUser,
  SupabaseWorkHourRow,
  SupabaseTimeBlockRow,
  SupabaseServiceRow,
  SupabaseStaffRow,
  SupabaseBranchRow,
  SupabaseUserRow,
} from "@/types";

const ADMIN_ROLES = new Set(["superadmin", "admin"]);
const OPERATIONAL_ROLES = new Set(["superadmin", "admin", "receptionist", "staff"]);

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function formatWorkHourRow(wh: SupabaseWorkHourRow): WorkHour {
  return {
    id: wh.id,
    staffId: wh.staff_id,
    dayOfWeek: wh.day_of_week,
    startTime: wh.start_time.substring(0, 5),
    endTime: wh.end_time.substring(0, 5),
    isActive: wh.is_active,
  };
}

function formatServiceRow(s: SupabaseServiceRow): Service {
  return {
    id: s.id,
    tenantId: s.tenant_id,
    name: s.name,
    description: s.description,
    duration: s.duration_minutes,
    price: Number(s.price),
    bufferTimeMinutes: s.buffer_time_minutes,
    isActive: s.is_active,
  };
}

function formatStaffRow(st: SupabaseStaffRow): Staff {
  return {
    id: st.id,
    branchId: st.branch_id,
    userId: st.user_id ?? null,
    name: st.name,
    email: st.email,
    phone: st.phone,
    isActive: st.is_active,
  };
}

function formatBranchRow(br: SupabaseBranchRow): Branch {
  return {
    id: br.id,
    tenantId: br.tenant_id,
    name: br.name,
    address: br.address || "",
    timezone: br.timezone,
    isActive: br.is_active !== false,
  };
}

function formatUserRow(u: SupabaseUserRow): TenantUser {
  return {
    id: u.id,
    tenantId: u.tenant_id || "",
    email: u.email,
    name: u.name,
    role: u.role,
    isActive: u.is_active !== false,
    branchId: u.branch_id ?? null,
    authLinked: Boolean(u.auth_user_id),
    invitationStatus: u.invitation_status || "active",
    invitedAt: u.invited_at ?? null,
  };
}

function resolveAppBaseUrl(request: NextRequest): string {
  const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
  return configured.replace(/\/+$/, "");
}

export async function GET(request: NextRequest) {
  try {
    const authCtx = await getServerAuthContext();
    if (authCtx.status === "unauthenticated") {
      return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }
    if (authCtx.status === "inactive") {
      return NextResponse.json({ error: "Tu cuenta de usuario ha sido desactivada." }, { status: 403 });
    }
    if (authCtx.status !== "authorized") {
      return NextResponse.json({ error: "Sin permisos." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope");
    const staffId = searchParams.get("staffId");
    const { user, supabase } = authCtx;
    const tenantId = user.tenantId;
    const effectiveRole = user.role;
    const isAdmin = ADMIN_ROLES.has(effectiveRole);

    if (scope === "catalog") {
      const [
        { data: branchesData, error: brErr },
        { data: servicesData, error: srvErr },
        { data: staffData, error: stfErr },
        { data: staffSrvData, error: ssErr },
        usersQueryResult,
      ] = await Promise.all([
        tenantId
          ? supabase.from("branches").select("*").eq("tenant_id", tenantId).order("name", { ascending: true })
          : supabase.from("branches").select("*").order("name", { ascending: true }),
        tenantId
          ? supabase.from("services").select("*").eq("tenant_id", tenantId).order("name", { ascending: true })
          : supabase.from("services").select("*").order("name", { ascending: true }),
        tenantId
          ? supabase.from("staff").select("*").eq("tenant_id", tenantId).order("name", { ascending: true })
          : supabase.from("staff").select("*").order("name", { ascending: true }),
        supabase.from("staff_services").select("staff_id, service_id"),
        isAdmin
          ? tenantId
            ? supabase.from("users").select("*").eq("tenant_id", tenantId).order("name", { ascending: true })
            : supabase.from("users").select("*").order("name", { ascending: true })
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (brErr || srvErr || stfErr || ssErr || usersQueryResult.error) {
        return NextResponse.json({ error: "Error al consultar el catálogo." }, { status: 500 });
      }

      const staffIdsSet = new Set(((staffData || []) as SupabaseStaffRow[]).map((s) => s.id));
      const filteredStaffServices = ((staffSrvData || []) as { staff_id: string; service_id: string }[]).filter(
        (ss) => staffIdsSet.has(ss.staff_id)
      );

      return NextResponse.json({
        branches: ((branchesData || []) as SupabaseBranchRow[]).map(formatBranchRow),
        services: ((servicesData || []) as SupabaseServiceRow[]).map(formatServiceRow),
        staff: ((staffData || []) as SupabaseStaffRow[]).map(formatStaffRow),
        staffServices: filteredStaffServices,
        users: isAdmin ? ((usersQueryResult.data || []) as SupabaseUserRow[]).map(formatUserRow) : [],
      });
    }

    if (!staffId) {
      return NextResponse.json({ error: "Falta el parámetro staffId." }, { status: 400 });
    }

    // Verificar pertenencia al tenant y al propio staff si corresponde
    const { data: targetStaff, error: targetStaffErr } = await supabase
      .from("staff")
      .select("id, tenant_id, user_id")
      .eq("id", staffId)
      .maybeSingle();

    if (targetStaffErr) {
      return NextResponse.json({ error: "Error al validar el profesional." }, { status: 500 });
    }

    if (!targetStaff) {
      return NextResponse.json({ error: "Profesional no encontrado." }, { status: 404 });
    }

    if (effectiveRole !== "superadmin" && targetStaff.tenant_id !== tenantId) {
      return NextResponse.json({ error: "Profesional no encontrado." }, { status: 404 });
    }

    if (effectiveRole === "staff" && targetStaff.user_id !== user.id) {
      return NextResponse.json({ error: "Solo puedes consultar tu propia agenda." }, { status: 403 });
    }

    const [{ data: whData, error: whError }, { data: tbData, error: tbError }] = await Promise.all([
      supabase
        .from("work_hours")
        .select("*")
        .eq("staff_id", staffId)
        .order("day_of_week", { ascending: true })
        .order("start_time", { ascending: true }),
      supabase
        .from("time_blocks")
        .select("*")
        .eq("staff_id", staffId)
        .order("start_time", { ascending: true }),
    ]);

    if (whError) {
      logServerError("GET /api/config work_hours", whError);
      return NextResponse.json({ error: "Error al consultar los horarios laborales." }, { status: 500 });
    }

    if (tbError) {
      logServerError("GET /api/config time_blocks", tbError);
      return NextResponse.json({ error: "Error al consultar los bloqueos de agenda." }, { status: 500 });
    }

    const formattedWorkHours: WorkHour[] = ((whData || []) as SupabaseWorkHourRow[]).map(formatWorkHourRow);
    const formattedTimeBlocks: TimeBlock[] = ((tbData || []) as SupabaseTimeBlockRow[]).map((tb) => ({
      id: tb.id,
      staffId: tb.staff_id,
      startTime: tb.start_time,
      endTime: tb.end_time,
      reason: tb.reason || "",
    }));

    return NextResponse.json({
      workHours: formattedWorkHours,
      timeBlocks: formattedTimeBlocks,
    });
  } catch (error) {
    logServerError("GET /api/config inesperado", error);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const authCtx = await getServerAuthContext();
    if (authCtx.status === "unauthenticated") {
      return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }
    if (authCtx.status === "inactive") {
      return NextResponse.json({ error: "Tu cuenta de usuario ha sido desactivada." }, { status: 403 });
    }
    if (authCtx.status !== "authorized") {
      return NextResponse.json({ error: "Sin permisos." }, { status: 403 });
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Solicitud JSON inválida." }, { status: 400 });
    }

    const action = body.action as string | undefined;
    const { user, supabase } = authCtx;
    const tenantId = user.tenantId;
    const effectiveRole = user.role;
    const isAdmin = ADMIN_ROLES.has(effectiveRole);

    if (!isAdmin && action !== "add-time-block") {
      return NextResponse.json(
        { error: "Solo los administradores pueden modificar esta configuración." },
        { status: 403 }
      );
    }

    if (!tenantId && effectiveRole !== "superadmin") {
      return NextResponse.json({ error: "Establecimiento no asociado a la sesión." }, { status: 403 });
    }

    // -------------------------------------------------------------------------
    // SUCURSALES
    // -------------------------------------------------------------------------
    if (action === "create-branch") {
      const validation = createBranchSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { name, address, timezone, isActive } = validation.data;
      const { data: createdBranch, error } = await supabase
        .from("branches")
        .insert({
          tenant_id: tenantId,
          name,
          address: address || null,
          timezone,
          is_active: isActive,
        })
        .select("*")
        .single();

      if (error || !createdBranch) {
        logServerError("POST /api/config create-branch", error);
        return NextResponse.json({ error: "No fue posible crear la sucursal." }, { status: 500 });
      }

      return NextResponse.json(
        {
          message: "Sucursal creada correctamente.",
          branch: formatBranchRow(createdBranch as SupabaseBranchRow),
        },
        { status: 201 }
      );
    }

    if (action === "update-branch") {
      const validation = updateBranchSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { id, name, address, timezone, isActive } = validation.data;
      const { data: existingBranch, error: findErr } = await supabase
        .from("branches")
        .select("id, tenant_id")
        .eq("id", id)
        .maybeSingle();

      if (findErr || !existingBranch || (effectiveRole !== "superadmin" && existingBranch.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "Sucursal no encontrada." }, { status: 404 });
      }

      const { data: updatedBranch, error } = await supabase
        .from("branches")
        .update({
          name,
          address: address || null,
          timezone,
          is_active: isActive,
        })
        .eq("id", id)
        .select("*")
        .single();

      if (error || !updatedBranch) {
        logServerError("POST /api/config update-branch", error);
        return NextResponse.json({ error: "No fue posible actualizar la sucursal." }, { status: 500 });
      }

      return NextResponse.json({
        message: "Sucursal actualizada correctamente.",
        branch: formatBranchRow(updatedBranch as SupabaseBranchRow),
      });
    }

    // -------------------------------------------------------------------------
    // USUARIOS Y ROLES DEL TENANT
    // -------------------------------------------------------------------------
    if (action === "create-user") {
      const validation = createTenantUserSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { name, email, role, branchId, staffId, isActive } = validation.data;
      const cleanBranchId = role === "admin" ? null : (branchId || null);
      const cleanStaffId = role === "staff" ? (staffId || null) : null;

      if (cleanBranchId) {
        const { data: validBranch } = await supabase
          .from("branches")
          .select("id, tenant_id")
          .eq("id", cleanBranchId)
          .maybeSingle();

        if (!validBranch || (effectiveRole !== "superadmin" && validBranch.tenant_id !== tenantId)) {
          return NextResponse.json({ error: "La sucursal indicada no es válida." }, { status: 400 });
        }
      }

      if (cleanStaffId) {
        const { data: validStaff } = await supabase
          .from("staff")
          .select("id, tenant_id, branch_id")
          .eq("id", cleanStaffId)
          .maybeSingle();

        if (!validStaff || (effectiveRole !== "superadmin" && validStaff.tenant_id !== tenantId)) {
          return NextResponse.json({ error: "El perfil profesional indicado no es válido." }, { status: 400 });
        }
      }

      const { data: createdUser, error } = await supabase
        .from("users")
        .insert({
          tenant_id: tenantId,
          name,
          email,
          role,
          branch_id: cleanBranchId,
          is_active: isActive,
        })
        .select("*")
        .single();

      if (error || !createdUser) {
        if (error?.code === "23505") {
          return NextResponse.json(
            { error: "Ya existe un usuario registrado con ese correo electrónico." },
            { status: 409 }
          );
        }
        logServerError("POST /api/config create-user", error);
        return NextResponse.json({ error: "No fue posible crear el usuario." }, { status: 500 });
      }

      if (cleanStaffId) {
        await supabase
          .from("staff")
          .update({
            user_id: createdUser.id,
            ...(cleanBranchId ? { branch_id: cleanBranchId } : {}),
          })
          .eq("id", cleanStaffId);
      }

      return NextResponse.json(
        {
          message: "Usuario creado correctamente.",
          user: formatUserRow(createdUser as SupabaseUserRow),
          linkedStaffId: cleanStaffId,
        },
        { status: 201 }
      );
    }

    if (action === "update-user") {
      const validation = updateTenantUserSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { id, name, email, role, branchId, staffId, isActive } = validation.data;
      const { data: targetUser, error: findErr } = await supabase
        .from("users")
        .select("id, tenant_id, role, invitation_status")
        .eq("id", id)
        .maybeSingle();

      if (findErr || !targetUser || (effectiveRole !== "superadmin" && targetUser.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
      }

      if (targetUser.role === "superadmin" && effectiveRole !== "superadmin") {
        return NextResponse.json(
          { error: "No tienes permisos para modificar este usuario." },
          { status: 403 }
        );
      }

      if (isActive && targetUser.invitation_status && targetUser.invitation_status !== "active") {
        return NextResponse.json(
          { error: "No podés activar manualmente un usuario cuya invitación aún no fue aceptada." },
          { status: 400 }
        );
      }

      if (targetUser.id === user.id) {
        if (!isActive) {
          return NextResponse.json(
            { error: "No puedes desactivar tu propia cuenta." },
            { status: 400 }
          );
        }
        if (role !== targetUser.role) {
          return NextResponse.json(
            { error: "No puedes modificar tu propio rol administrativo." },
            { status: 400 }
          );
        }
      }

      const cleanBranchId = role === "admin" ? null : (branchId || null);
      const cleanStaffId = role === "staff" ? (staffId || null) : null;

      if (cleanBranchId) {
        const { data: validBranch } = await supabase
          .from("branches")
          .select("id, tenant_id")
          .eq("id", cleanBranchId)
          .maybeSingle();

        if (!validBranch || validBranch.tenant_id !== targetUser.tenant_id) {
          return NextResponse.json({ error: "La sucursal indicada no es válida." }, { status: 400 });
        }
      }

      if (cleanStaffId) {
        const { data: validStaff } = await supabase
          .from("staff")
          .select("id, tenant_id")
          .eq("id", cleanStaffId)
          .maybeSingle();

        if (!validStaff || validStaff.tenant_id !== targetUser.tenant_id) {
          return NextResponse.json({ error: "El perfil profesional indicado no es válido." }, { status: 400 });
        }
      }

      const { data: updatedUser, error } = await supabase
        .from("users")
        .update({
          name,
          email,
          role,
          branch_id: cleanBranchId,
          is_active: isActive,
        })
        .eq("id", id)
        .select("*")
        .single();

      if (error || !updatedUser) {
        if (error?.code === "23505") {
          return NextResponse.json(
            { error: "Ya existe otro usuario con ese correo electrónico." },
            { status: 409 }
          );
        }
        logServerError("POST /api/config update-user", error);
        return NextResponse.json({ error: "No fue posible actualizar el usuario." }, { status: 500 });
      }

      // Sincronizar vinculación con staff dentro del tenant
      await supabase.from("staff").update({ user_id: null }).eq("user_id", id);
      if (cleanStaffId) {
        await supabase
          .from("staff")
          .update({
            user_id: id,
            ...(cleanBranchId ? { branch_id: cleanBranchId } : {}),
          })
          .eq("id", cleanStaffId);
      }

      return NextResponse.json({
        message: "Usuario actualizado correctamente.",
        user: formatUserRow(updatedUser as SupabaseUserRow),
        linkedStaffId: cleanStaffId,
      });
    }

    if (action === "invite-user") {
      const validation = inviteTenantUserSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const supabaseAdmin = createAdminSupabaseClient();
      if (!supabaseAdmin) {
        return NextResponse.json(
          {
            error:
              "El envío de invitaciones requiere configurar SUPABASE_SERVICE_ROLE_KEY en el servidor.",
          },
          { status: 503 }
        );
      }

      const { userId, name, email, role, branchId, staffId } = validation.data;
      const cleanBranchId = role === "admin" ? null : (branchId || null);
      const cleanStaffId = role === "staff" ? (staffId || null) : null;

      if (cleanBranchId) {
        const { data: validBranch } = await supabase
          .from("branches")
          .select("id, tenant_id")
          .eq("id", cleanBranchId)
          .maybeSingle();

        if (!validBranch || (effectiveRole !== "superadmin" && validBranch.tenant_id !== tenantId)) {
          return NextResponse.json({ error: "La sucursal indicada no es válida." }, { status: 400 });
        }
      }

      if (cleanStaffId) {
        const { data: validStaff } = await supabase
          .from("staff")
          .select("id, tenant_id")
          .eq("id", cleanStaffId)
          .maybeSingle();

        if (!validStaff || (effectiveRole !== "superadmin" && validStaff.tenant_id !== tenantId)) {
          return NextResponse.json({ error: "El perfil profesional indicado no es válido." }, { status: 400 });
        }
      }

      let existingTarget: {
        id: string;
        tenant_id: string | null;
        role: string;
        auth_user_id: string | null;
        invitation_status: string;
      } | null = null;

      if (userId) {
        const { data: foundUser, error: findErr } = await supabase
          .from("users")
          .select("id, tenant_id, role, auth_user_id, invitation_status")
          .eq("id", userId)
          .maybeSingle();

        if (findErr || !foundUser || (effectiveRole !== "superadmin" && foundUser.tenant_id !== tenantId)) {
          return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
        }

        if (foundUser.role === "superadmin" && effectiveRole !== "superadmin") {
          return NextResponse.json(
            { error: "No tienes permisos para invitar o modificar este usuario." },
            { status: 403 }
          );
        }

        if (foundUser.auth_user_id && foundUser.invitation_status === "active") {
          return NextResponse.json(
            { error: "Este usuario ya tiene una cuenta vinculada y activa." },
            { status: 409 }
          );
        }

        existingTarget = foundUser;
      } else {
        // Verificar unicidad global de correo antes de invitar para evitar colisiones entre tenants
        const { data: duplicateByEmail } = await supabaseAdmin
          .from("users")
          .select("id, tenant_id, auth_user_id, invitation_status")
          .ilike("email", email)
          .maybeSingle();

        if (duplicateByEmail) {
          if (duplicateByEmail.tenant_id === tenantId && !duplicateByEmail.auth_user_id) {
            return NextResponse.json(
              {
                error:
                  "Ya existe un registro con ese correo sin cuenta vinculada. Utilizá la opción «Invitar» en la fila correspondiente.",
              },
              { status: 409 }
            );
          }
          return NextResponse.json(
            { error: "Ya existe un usuario registrado o invitado con ese correo electrónico." },
            { status: 409 }
          );
        }
      }

      // Si había una invitación pendiente previa sin aceptar, limpiar la identidad temporal anterior
      if (existingTarget?.auth_user_id && existingTarget.invitation_status === "pending") {
        await supabaseAdmin.auth.admin.deleteUser(existingTarget.auth_user_id);
      }

      const redirectTo = `${resolveAppBaseUrl(request)}/auth/callback?next=/auth/accept-invite`;
      const { data: invitedAuth, error: inviteErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(
        email,
        {
          redirectTo,
          data: {
            invited_name: name,
          },
        }
      );

      if (inviteErr || !invitedAuth?.user?.id) {
        const msgLower = (inviteErr?.message || "").toLowerCase();
        if (msgLower.includes("already") || msgLower.includes("registered") || msgLower.includes("exists")) {
          return NextResponse.json(
            { error: "Ya existe una cuenta de autenticación asociada a ese correo." },
            { status: 409 }
          );
        }
        logServerError("POST /api/config invite-user", inviteErr);
        return NextResponse.json(
          { error: "No fue posible enviar la invitación de acceso." },
          { status: 500 }
        );
      }

      const nowIso = new Date().toISOString();
      let savedUserRow: SupabaseUserRow | null = null;

      if (existingTarget) {
        const { data: updated, error: updErr } = await supabaseAdmin
          .from("users")
          .update({
            name,
            email,
            role,
            branch_id: cleanBranchId,
            auth_user_id: invitedAuth.user.id,
            is_active: false,
            invitation_status: "pending",
            invited_at: nowIso,
          })
          .eq("id", existingTarget.id)
          .eq("tenant_id", existingTarget.tenant_id)
          .select("*")
          .single();

        if (updErr || !updated) {
          await supabaseAdmin.auth.admin.deleteUser(invitedAuth.user.id);
          return NextResponse.json({ error: "No fue posible registrar la invitación." }, { status: 500 });
        }
        savedUserRow = updated as SupabaseUserRow;
      } else {
        const { data: inserted, error: insErr } = await supabaseAdmin
          .from("users")
          .insert({
            tenant_id: tenantId,
            name,
            email,
            role,
            branch_id: cleanBranchId,
            auth_user_id: invitedAuth.user.id,
            is_active: false,
            invitation_status: "pending",
            invited_at: nowIso,
          })
          .select("*")
          .single();

        if (insErr || !inserted) {
          await supabaseAdmin.auth.admin.deleteUser(invitedAuth.user.id);
          if (insErr?.code === "23505") {
            return NextResponse.json(
              { error: "Ya existe un usuario registrado con ese correo electrónico." },
              { status: 409 }
            );
          }
          return NextResponse.json({ error: "No fue posible crear el usuario invitado." }, { status: 500 });
        }
        savedUserRow = inserted as SupabaseUserRow;
      }

      if (cleanStaffId) {
        await supabase.from("staff").update({ user_id: null }).eq("user_id", savedUserRow.id);
        await supabase
          .from("staff")
          .update({
            user_id: savedUserRow.id,
            ...(cleanBranchId ? { branch_id: cleanBranchId } : {}),
          })
          .eq("id", cleanStaffId);
      }

      return NextResponse.json(
        {
          message: "Invitación enviada correctamente.",
          user: formatUserRow(savedUserRow),
          linkedStaffId: cleanStaffId,
        },
        { status: existingTarget ? 200 : 201 }
      );
    }

    if (action === "revoke-invitation") {
      const validation = revokeInvitationSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const supabaseAdmin = createAdminSupabaseClient();
      if (!supabaseAdmin) {
        return NextResponse.json(
          {
            error:
              "La revocación de invitaciones requiere configurar SUPABASE_SERVICE_ROLE_KEY en el servidor.",
          },
          { status: 503 }
        );
      }

      const { userId } = validation.data;
      const { data: targetUser, error: findErr } = await supabase
        .from("users")
        .select("id, tenant_id, auth_user_id, invitation_status")
        .eq("id", userId)
        .maybeSingle();

      if (findErr || !targetUser || (effectiveRole !== "superadmin" && targetUser.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
      }

      if (targetUser.invitation_status !== "pending") {
        return NextResponse.json(
          { error: "Solo se pueden revocar invitaciones pendientes." },
          { status: 400 }
        );
      }

      if (targetUser.auth_user_id) {
        await supabaseAdmin.auth.admin.deleteUser(targetUser.auth_user_id);
      }

      const { data: revokedUser, error: revErr } = await supabaseAdmin
        .from("users")
        .update({
          auth_user_id: null,
          invitation_status: "revoked",
          is_active: false,
        })
        .eq("id", targetUser.id)
        .select("*")
        .single();

      if (revErr || !revokedUser) {
        return NextResponse.json({ error: "No fue posible revocar la invitación." }, { status: 500 });
      }

      return NextResponse.json({
        message: "Invitación revocada correctamente.",
        user: formatUserRow(revokedUser as SupabaseUserRow),
      });
    }

    // -------------------------------------------------------------------------
    // SERVICIOS
    // -------------------------------------------------------------------------
    if (action === "create-service") {
      const validation = createServiceSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { name, description, durationMinutes, price, isActive } = validation.data;
      const { data: created, error } = await supabase
        .from("services")
        .insert({
          tenant_id: tenantId,
          name,
          description: description || null,
          duration_minutes: durationMinutes,
          price,
          is_active: isActive,
        })
        .select("*")
        .single();

      if (error || !created) {
        logServerError("POST /api/config create-service", error);
        return NextResponse.json({ error: "No fue posible crear el servicio." }, { status: 500 });
      }

      return NextResponse.json(
        { message: "Servicio creado correctamente.", service: formatServiceRow(created as SupabaseServiceRow) },
        { status: 201 }
      );
    }

    if (action === "update-service") {
      const validation = updateServiceSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { id, name, description, durationMinutes, price, isActive } = validation.data;
      const { data: existing, error: findErr } = await supabase
        .from("services")
        .select("id, tenant_id")
        .eq("id", id)
        .maybeSingle();

      if (findErr || !existing || (effectiveRole !== "superadmin" && existing.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "Servicio no encontrado." }, { status: 404 });
      }

      const { data: updated, error } = await supabase
        .from("services")
        .update({
          name,
          description: description || null,
          duration_minutes: durationMinutes,
          price,
          is_active: isActive,
        })
        .eq("id", id)
        .select("*")
        .single();

      if (error || !updated) {
        logServerError("POST /api/config update-service", error);
        return NextResponse.json({ error: "No fue posible actualizar el servicio." }, { status: 500 });
      }

      return NextResponse.json({
        message: "Servicio actualizado correctamente.",
        service: formatServiceRow(updated as SupabaseServiceRow),
      });
    }

    // -------------------------------------------------------------------------
    // PROFESIONALES Y ASIGNACIÓN DE SERVICIOS
    // -------------------------------------------------------------------------
    if (action === "create-staff") {
      const validation = createStaffSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { name, branchId, email, phone, isActive, serviceIds } = validation.data;

      // Validar que la sucursal pertenezca al tenant
      const { data: branch } = await supabase
        .from("branches")
        .select("id, tenant_id")
        .eq("id", branchId)
        .maybeSingle();

      if (!branch || (effectiveRole !== "superadmin" && branch.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "La sucursal seleccionada no existe." }, { status: 400 });
      }

      const targetTenantId = branch.tenant_id;

      // Validar servicios si se enviaron
      if (serviceIds && serviceIds.length > 0) {
        const { data: validServices } = await supabase
          .from("services")
          .select("id, tenant_id")
          .in("id", serviceIds);

        const allValid =
          validServices &&
          validServices.length === serviceIds.length &&
          validServices.every((s) => s.tenant_id === targetTenantId);

        if (!allValid) {
          return NextResponse.json(
            { error: "Uno o más servicios no pertenecen a este establecimiento." },
            { status: 400 }
          );
        }
      }

      const { data: createdStaff, error: staffErr } = await supabase
        .from("staff")
        .insert({
          tenant_id: targetTenantId,
          branch_id: branchId,
          name,
          email: email || null,
          phone: phone || null,
          is_active: isActive,
        })
        .select("*")
        .single();

      if (staffErr || !createdStaff) {
        logServerError("POST /api/config create-staff", staffErr);
        return NextResponse.json({ error: "No fue posible crear el profesional." }, { status: 500 });
      }

      // Asignar servicios si se proporcionaron
      if (serviceIds && serviceIds.length > 0) {
        await supabase
          .from("staff_services")
          .insert(serviceIds.map((srvId) => ({ staff_id: createdStaff.id, service_id: srvId })));
      }

      // Crear plantilla base de horarios semanales (Lunes a Viernes 09:00-18:00 activos)
      const defaultHours = [1, 2, 3, 4, 5, 6, 0].map((dow) => ({
        staff_id: createdStaff.id,
        day_of_week: dow,
        start_time: "09:00",
        end_time: "18:00",
        is_active: dow >= 1 && dow <= 5,
      }));
      await supabase.from("work_hours").insert(defaultHours);

      return NextResponse.json(
        {
          message: "Profesional creado correctamente.",
          staff: formatStaffRow(createdStaff as SupabaseStaffRow),
          serviceIds: serviceIds || [],
        },
        { status: 201 }
      );
    }

    if (action === "update-staff") {
      const validation = updateStaffSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { id, name, branchId, email, phone, isActive } = validation.data;
      const [{ data: existingStaff }, { data: branch }] = await Promise.all([
        supabase.from("staff").select("id, tenant_id").eq("id", id).maybeSingle(),
        supabase.from("branches").select("id, tenant_id").eq("id", branchId).maybeSingle(),
      ]);

      if (!existingStaff || (effectiveRole !== "superadmin" && existingStaff.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "Profesional no encontrado." }, { status: 404 });
      }
      if (!branch || branch.tenant_id !== existingStaff.tenant_id) {
        return NextResponse.json({ error: "La sucursal seleccionada no pertenece al establecimiento." }, { status: 400 });
      }

      const { data: updatedStaff, error } = await supabase
        .from("staff")
        .update({
          name,
          branch_id: branchId,
          email: email || null,
          phone: phone || null,
          is_active: isActive,
        })
        .eq("id", id)
        .select("*")
        .single();

      if (error || !updatedStaff) {
        logServerError("POST /api/config update-staff", error);
        return NextResponse.json({ error: "No fue posible actualizar el profesional." }, { status: 500 });
      }

      return NextResponse.json({
        message: "Profesional actualizado correctamente.",
        staff: formatStaffRow(updatedStaff as SupabaseStaffRow),
      });
    }

    if (action === "set-staff-services") {
      const validation = setStaffServicesSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { staffId, serviceIds } = validation.data;
      const uniqueServiceIds = Array.from(new Set(serviceIds));

      const { data: existingStaff } = await supabase
        .from("staff")
        .select("id, tenant_id")
        .eq("id", staffId)
        .maybeSingle();

      if (!existingStaff || (effectiveRole !== "superadmin" && existingStaff.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "Profesional no encontrado." }, { status: 404 });
      }

      if (uniqueServiceIds.length > 0) {
        const { data: validServices } = await supabase
          .from("services")
          .select("id, tenant_id")
          .in("id", uniqueServiceIds);

        const allValid =
          validServices &&
          validServices.length === uniqueServiceIds.length &&
          validServices.every((s) => s.tenant_id === existingStaff.tenant_id);

        if (!allValid) {
          return NextResponse.json(
            { error: "Uno o más servicios no pertenecen a este establecimiento." },
            { status: 400 }
          );
        }
      }

      const { error: delErr } = await supabase.from("staff_services").delete().eq("staff_id", staffId);
      if (delErr) {
        return NextResponse.json({ error: "Error al actualizar asignaciones." }, { status: 500 });
      }

      if (uniqueServiceIds.length > 0) {
        const { error: insErr } = await supabase
          .from("staff_services")
          .insert(uniqueServiceIds.map((srvId) => ({ staff_id: staffId, service_id: srvId })));
        if (insErr) {
          return NextResponse.json({ error: "Error al asignar servicios al profesional." }, { status: 500 });
        }
      }

      return NextResponse.json({
        message: "Servicios asignados correctamente.",
        staffId,
        serviceIds: uniqueServiceIds,
      });
    }

    // -------------------------------------------------------------------------
    // HORARIOS LABORALES Y JORNADAS DIVIDIDAS
    // -------------------------------------------------------------------------
    if (action === "add-work-hour") {
      const validation = createWorkHourSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { staffId, dayOfWeek, startTime, endTime, isActive } = validation.data;
      if (toMinutes(startTime) >= toMinutes(endTime)) {
        return NextResponse.json(
          { error: "La hora de inicio debe ser anterior a la hora de fin." },
          { status: 400 }
        );
      }

      const { data: targetStaff } = await supabase
        .from("staff")
        .select("id, tenant_id")
        .eq("id", staffId)
        .maybeSingle();

      if (!targetStaff) {
        return NextResponse.json({ error: "Profesional no encontrado." }, { status: 404 });
      }
      if (effectiveRole !== "superadmin" && targetStaff.tenant_id !== tenantId) {
        return NextResponse.json({ error: "No tienes permisos sobre este profesional." }, { status: 403 });
      }

      // Validar no superposición con bloques existentes del mismo día
      if (isActive) {
        const { data: sameDayRows } = await supabase
          .from("work_hours")
          .select("id, start_time, end_time, is_active")
          .eq("staff_id", staffId)
          .eq("day_of_week", dayOfWeek)
          .eq("is_active", true);

        const newStartMin = toMinutes(startTime);
        const newEndMin = toMinutes(endTime);
        const overlaps = (sameDayRows || []).some((row) => {
          const rStart = toMinutes(row.start_time.substring(0, 5));
          const rEnd = toMinutes(row.end_time.substring(0, 5));
          return newStartMin < rEnd && newEndMin > rStart;
        });

        if (overlaps) {
          return NextResponse.json(
            { error: "El bloque horario se superpone con otro turno laboral activo del mismo día." },
            { status: 409 }
          );
        }
      }

      const { data: createdWh, error } = await supabase
        .from("work_hours")
        .insert({
          staff_id: staffId,
          day_of_week: dayOfWeek,
          start_time: startTime,
          end_time: endTime,
          is_active: isActive,
        })
        .select("*")
        .single();

      if (error || !createdWh) {
        logServerError("POST /api/config create-work-hour", error);
        return NextResponse.json({ error: "No fue posible agregar el bloque horario." }, { status: 500 });
      }

      return NextResponse.json(
        { message: "Bloque horario agregado correctamente.", workHour: formatWorkHourRow(createdWh as SupabaseWorkHourRow) },
        { status: 201 }
      );
    }

    if (action === "update-work-hour") {
      const validation = updateWorkHourSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { id, startTime, endTime, isActive } = validation.data;
      if (toMinutes(startTime) >= toMinutes(endTime)) {
        return NextResponse.json(
          { error: "La hora de inicio debe ser anterior a la hora de fin." },
          { status: 400 }
        );
      }

      const { data: existingWh } = await supabase
        .from("work_hours")
        .select("id, staff_id, day_of_week")
        .eq("id", id)
        .maybeSingle();

      if (!existingWh) {
        return NextResponse.json({ error: "Horario laboral no encontrado." }, { status: 404 });
      }

      const { data: targetStaff } = await supabase
        .from("staff")
        .select("id, tenant_id")
        .eq("id", existingWh.staff_id)
        .maybeSingle();

      if (!targetStaff || (effectiveRole !== "superadmin" && targetStaff.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "No tienes permisos sobre este horario." }, { status: 403 });
      }

      if (isActive) {
        const { data: otherRows } = await supabase
          .from("work_hours")
          .select("id, start_time, end_time, is_active")
          .eq("staff_id", existingWh.staff_id)
          .eq("day_of_week", existingWh.day_of_week)
          .eq("is_active", true)
          .neq("id", id);

        const newStartMin = toMinutes(startTime);
        const newEndMin = toMinutes(endTime);
        const overlaps = (otherRows || []).some((row) => {
          const rStart = toMinutes(row.start_time.substring(0, 5));
          const rEnd = toMinutes(row.end_time.substring(0, 5));
          return newStartMin < rEnd && newEndMin > rStart;
        });

        if (overlaps) {
          return NextResponse.json(
            { error: "El bloque horario se superpone con otro turno laboral activo del mismo día." },
            { status: 409 }
          );
        }
      }

      const { data: updatedWh, error } = await supabase
        .from("work_hours")
        .update({
          start_time: startTime,
          end_time: endTime,
          is_active: isActive,
        })
        .eq("id", id)
        .select("*")
        .single();

      if (error || !updatedWh) {
        logServerError("POST /api/config update-work-hour", error);
        return NextResponse.json({ error: "No tienes permisos o el horario no existe." }, { status: 500 });
      }

      return NextResponse.json({
        message: "Horario laboral actualizado correctamente.",
        workHour: formatWorkHourRow(updatedWh as SupabaseWorkHourRow),
      });
    }

    // -------------------------------------------------------------------------
    // BLOQUEOS DE AGENDA (Admin y Staff propio)
    // -------------------------------------------------------------------------
    if (action === "add-time-block") {
      if (!OPERATIONAL_ROLES.has(effectiveRole) || effectiveRole === "receptionist") {
        return NextResponse.json({ error: "Sin permisos para crear bloqueos." }, { status: 403 });
      }

      const validation = createTimeBlockSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          { error: validation.error.issues.map((e) => e.message).join(" ") },
          { status: 400 }
        );
      }

      const { staffId, startTime, endTime, reason } = validation.data;
      if (new Date(startTime) >= new Date(endTime)) {
        return NextResponse.json(
          { error: "La hora de inicio debe ser anterior a la hora de fin." },
          { status: 400 }
        );
      }

      const { data: targetStaff } = await supabase
        .from("staff")
        .select("id, tenant_id, user_id")
        .eq("id", staffId)
        .maybeSingle();

      if (!targetStaff) {
        return NextResponse.json({ error: "Profesional no encontrado." }, { status: 404 });
      }
      if (effectiveRole !== "superadmin" && targetStaff.tenant_id !== tenantId) {
        return NextResponse.json({ error: "No tienes permisos sobre este profesional." }, { status: 403 });
      }
      if (effectiveRole === "staff" && targetStaff.user_id !== user.id) {
        return NextResponse.json({ error: "Solo puedes bloquear tu propia agenda." }, { status: 403 });
      }

      const { data: newBlock, error } = await supabase
        .from("time_blocks")
        .insert({
          staff_id: staffId,
          start_time: startTime,
          end_time: endTime,
          reason: reason || null,
        })
        .select("*")
        .single();

      if (error || !newBlock) {
        if (error?.code === "23P01") {
          return NextResponse.json(
            { error: "La franja horaria se superpone con un bloqueo ya existente." },
            { status: 409 }
          );
        }
        logServerError("POST /api/config add-time-block", error);
        return NextResponse.json({ error: "No fue posible registrar el bloqueo de horario." }, { status: 500 });
      }

      const formattedBlock = {
        id: newBlock.id,
        staffId: newBlock.staff_id,
        startTime: newBlock.start_time,
        endTime: newBlock.end_time,
        reason: newBlock.reason || "",
      };

      return NextResponse.json(
        { message: "Bloqueo de horario agregado correctamente.", timeBlock: formattedBlock },
        { status: 201 }
      );
    }

    return NextResponse.json({ error: "Acción no reconocida." }, { status: 400 });
  } catch (error) {
    logServerError("POST /api/config inesperado", error);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const authCtx = await getServerAuthContext();
    if (authCtx.status === "unauthenticated") {
      return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }
    if (authCtx.status === "inactive") {
      return NextResponse.json({ error: "Tu cuenta de usuario ha sido desactivada." }, { status: 403 });
    }
    if (authCtx.status !== "authorized") {
      return NextResponse.json({ error: "Sin permisos." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const type = searchParams.get("type") || "time-block";

    if (!id) {
      return NextResponse.json({ error: "Falta el parámetro id a eliminar." }, { status: 400 });
    }

    const { user, supabase } = authCtx;
    const tenantId = user.tenantId;
    const effectiveRole = user.role;
    const isAdmin = ADMIN_ROLES.has(effectiveRole);

    if (type === "service") {
      if (!isAdmin) {
        return NextResponse.json({ error: "Solo administradores pueden eliminar servicios." }, { status: 403 });
      }

      const { data: existingSrv } = await supabase
        .from("services")
        .select("id, tenant_id")
        .eq("id", id)
        .maybeSingle();

      if (!existingSrv) {
        return NextResponse.json({ error: "Servicio no encontrado." }, { status: 404 });
      }
      if (effectiveRole !== "superadmin" && existingSrv.tenant_id !== tenantId) {
        return NextResponse.json({ error: "No tienes permisos sobre este servicio." }, { status: 403 });
      }

      // No eliminar físicamente servicios con reservas históricas
      const { count } = await supabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("service_id", id);

      if ((count ?? 0) > 0) {
        return NextResponse.json(
          { error: "No se puede eliminar un servicio con reservas históricas. Desactívalo en su lugar." },
          { status: 409 }
        );
      }

      const { error } = await supabase.from("services").delete().eq("id", id);
      if (error) {
        return NextResponse.json({ error: "Error al eliminar el servicio." }, { status: 500 });
      }
      return NextResponse.json({ message: "Servicio eliminado correctamente." });
    }

    if (type === "work-hour") {
      if (!isAdmin) {
        return NextResponse.json({ error: "Solo administradores pueden eliminar horarios." }, { status: 403 });
      }

      const { data: existingWh } = await supabase
        .from("work_hours")
        .select("id, staff_id")
        .eq("id", id)
        .maybeSingle();

      if (!existingWh) {
        return NextResponse.json({ error: "Bloque horario no encontrado." }, { status: 404 });
      }

      const { data: targetStaff } = await supabase
        .from("staff")
        .select("tenant_id")
        .eq("id", existingWh.staff_id)
        .maybeSingle();

      if (!targetStaff || (effectiveRole !== "superadmin" && targetStaff.tenant_id !== tenantId)) {
        return NextResponse.json({ error: "No tienes permisos sobre este horario." }, { status: 403 });
      }

      const { error } = await supabase.from("work_hours").delete().eq("id", id);
      if (error) {
        return NextResponse.json({ error: "Error al eliminar el bloque horario." }, { status: 500 });
      }
      return NextResponse.json({ message: "Bloque horario eliminado correctamente." });
    }

    // Eliminación de time_block (Admin o Staff propio)
    if (!isAdmin && effectiveRole !== "staff") {
      return NextResponse.json({ error: "Sin permisos para eliminar bloqueos." }, { status: 403 });
    }

    const { data: existingBlock } = await supabase
      .from("time_blocks")
      .select("id, staff_id")
      .eq("id", id)
      .maybeSingle();

    if (!existingBlock) {
      return NextResponse.json({ error: "Bloqueo no encontrado." }, { status: 404 });
    }

    const { data: targetStaff } = await supabase
      .from("staff")
      .select("tenant_id, user_id")
      .eq("id", existingBlock.staff_id)
      .maybeSingle();

    if (!targetStaff || (effectiveRole !== "superadmin" && targetStaff.tenant_id !== tenantId)) {
      return NextResponse.json({ error: "No tienes permisos para eliminar este bloqueo." }, { status: 403 });
    }
    if (effectiveRole === "staff" && targetStaff.user_id !== user.id) {
      return NextResponse.json({ error: "Solo puedes eliminar bloqueos de tu propia agenda." }, { status: 403 });
    }

    const { error } = await supabase.from("time_blocks").delete().eq("id", id);
    if (error) {
      logServerError("DELETE /api/config time-block", error);
      return NextResponse.json({ error: "No tienes permisos para eliminar este bloqueo." }, { status: 500 });
    }

    return NextResponse.json({ message: "Bloqueo de horario eliminado correctamente." });
  } catch (error) {
    logServerError("DELETE /api/config inesperado", error);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}


