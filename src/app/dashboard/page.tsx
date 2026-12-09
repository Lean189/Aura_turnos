import { redirect } from "next/navigation";
import { getServerAuthContext } from "@/lib/auth/session";
import { DashboardClient } from "./DashboardClient";
import {
  Booking,
  Branch,
  Service,
  Staff,
  TenantUser,
  SupabaseBookingRow,
  SupabaseBranchRow,
  SupabaseServiceRow,
  SupabaseStaffRow,
  SupabaseUserRow,
} from "@/types";

export default async function DashboardPage() {
  const authCtx = await getServerAuthContext();

  if (authCtx.status === "unauthenticated") {
    redirect("/login");
  }

  if (authCtx.status !== "authorized") {
    redirect("/");
  }

  const { user, supabase } = authCtx;
  const tenantId = user.tenantId;
  const effectiveRole = user.role;
  const effectiveBranchId = user.branchId ?? null;

  const isAdmin = effectiveRole === "admin" || effectiveRole === "superadmin";

  // Cargar datos reales del negocio y su catálogo desde Supabase
  const [
    tenantResult,
    { data: branchesData },
    { data: servicesData },
    { data: staffData },
    { data: staffServicesData },
    usersResult,
  ] = await Promise.all([
    tenantId
      ? supabase.from("tenants").select("id, name").eq("id", tenantId).maybeSingle()
      : Promise.resolve({ data: null }),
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
      : Promise.resolve({ data: [] }),
  ]);

  const tenantName = (tenantResult.data as { name?: string } | null)?.name || "Panel Administrativo";

  const rawBranches = (branchesData || []) as SupabaseBranchRow[];
  const formattedBranches: Branch[] = rawBranches.map((br) => ({
    id: br.id,
    tenantId: br.tenant_id,
    name: br.name,
    address: br.address || "",
    timezone: br.timezone,
    isActive: br.is_active !== false,
  }));

  const rawServices = (servicesData || []) as SupabaseServiceRow[];
  const formattedServices: Service[] = rawServices.map((srv) => ({
    id: srv.id,
    tenantId: srv.tenant_id,
    name: srv.name,
    description: srv.description,
    duration: srv.duration_minutes,
    price: Number(srv.price),
    isActive: srv.is_active,
  }));

  const rawStaff = (staffData || []) as SupabaseStaffRow[];
  const formattedStaff: Staff[] = rawStaff.map((st) => ({
    id: st.id,
    branchId: st.branch_id,
    userId: st.user_id ?? null,
    name: st.name,
    email: st.email,
    phone: st.phone,
    isActive: st.is_active,
  }));

  const rawUsers = (usersResult.data || []) as SupabaseUserRow[];
  const formattedUsers: TenantUser[] = rawUsers.map((u) => ({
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
  }));

  const matchedOwnStaff =
    effectiveRole === "staff"
      ? rawStaff.find((st) => st.user_id === user.id)
      : undefined;
  const ownStaffId = matchedOwnStaff?.id;

  const tenantStaffIds = new Set(formattedStaff.map((s) => s.id));
  const formattedStaffServices = ((staffServicesData || []) as { staff_id: string; service_id: string }[])
    .filter((ss) => tenantStaffIds.has(ss.staff_id));

  // Cargar reservas desde Supabase utilizando RLS del usuario logueado y su alcance de rol/sucursal
  let bookingsQuery = supabase
    .from("bookings")
    .select(`
      *,
      customers (name, phone)
    `)
    .order("start_time", { ascending: true });

  if (effectiveRole === "staff") {
    bookingsQuery = ownStaffId
      ? bookingsQuery.eq("staff_id", ownStaffId)
      : bookingsQuery.eq("staff_id", "00000000-0000-0000-0000-000000000000");
  } else if (effectiveRole === "receptionist" && effectiveBranchId) {
    bookingsQuery = bookingsQuery.eq("branch_id", effectiveBranchId);
  }

  const { data: bookingsData } = await bookingsQuery;

  const rawBookings = (bookingsData || []) as SupabaseBookingRow[];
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

  return (
    <DashboardClient
      tenantName={tenantName}
      initialBookings={formattedBookings}
      branchesList={formattedBranches}
      servicesList={formattedServices}
      staffList={formattedStaff}
      initialUsersList={formattedUsers}
      initialStaffServices={formattedStaffServices}
      ownStaffId={ownStaffId}
      userBranchScopeId={effectiveBranchId}
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: effectiveRole,
        tenantId: user.tenantId,
      }}
    />
  );
}
export const dynamic = "force-dynamic";

