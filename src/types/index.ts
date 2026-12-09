// ==========================================
// AURA TURNOS - TIPOS E INTERFACES COMPARTIDAS
// ==========================================

// --- Entidades de Dominio ---

export type BookingStatus = "pending" | "confirmed" | "cancelled" | "completed" | "no_show";

export type UserRole = "superadmin" | "admin" | "receptionist" | "staff" | "customer";

export interface Branch {
  id: string;
  tenant_id?: string;
  tenantId?: string;
  name: string;
  address: string;
  timezone: string;
  isActive?: boolean;
  created_at?: string;
}

export interface Service {
  id: string;
  tenantId?: string;
  branchId?: string;
  name: string;
  duration: number; // minutos
  price: number;
  description?: string | null;
  bufferTimeMinutes?: number;
  isActive?: boolean;
}

export interface Staff {
  id: string;
  branchId: string;
  userId?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  isActive?: boolean;
}

export type InvitationStatus = "active" | "pending" | "revoked";

export interface TenantUser {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  branchId?: string | null;
  authLinked?: boolean;
  invitationStatus?: InvitationStatus;
  invitedAt?: string | null;
}

export interface Booking {
  id: string;
  branchId: string;
  staffId: string;
  serviceId: string;
  customerName: string;
  phone: string;
  startTime: string; // ISO string
  endTime: string;   // ISO string
  status: BookingStatus | string;
  notes?: string | null;
  priceCharged?: number;
}

export interface WorkHour {
  id: string;
  staffId: string;
  dayOfWeek: number; // 0=Domingo, 6=Sábado
  startTime: string; // "HH:MM"
  endTime: string;   // "HH:MM"
  isActive: boolean;
}

export interface TimeBlock {
  id: string;
  staffId: string;
  startTime: string; // ISO string
  endTime: string;   // ISO string
  reason?: string | null;
}

// --- Filas y Relaciones de Supabase (PostgREST) ---

export interface SupabaseCustomerJoin {
  name: string;
  phone: string;
}

export interface SupabaseServiceJoin {
  name: string;
  price: number;
}

export interface SupabaseStaffJoin {
  name: string;
}

export interface SupabaseBranchJoin {
  name: string;
}

export interface SupabaseBookingRow {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string;
  staff_id: string;
  service_id: string;
  status: string;
  start_time: string;
  end_time: string;
  notes?: string | null;
  price_charged: number;
  created_at?: string;
  customers?: SupabaseCustomerJoin | null;
  services?: SupabaseServiceJoin | null;
  staff?: SupabaseStaffJoin | null;
  branches?: SupabaseBranchJoin | null;
}

// Fila devuelta por la RPC pública get_public_busy_slots (sin datos personales)
export interface PublicBusySlotRow {
  staff_id: string;
  start_time: string;
  end_time: string;
}

export interface SupabaseWorkHourRow {
  id: string;
  staff_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
}

export interface SupabaseTimeBlockRow {
  id: string;
  staff_id: string;
  start_time: string;
  end_time: string;
  reason?: string | null;
}

export interface SupabaseBranchRow {
  id: string;
  tenant_id: string;
  name: string;
  address: string;
  timezone: string;
  is_active?: boolean;
  created_at?: string;
}

export interface SupabaseUserRow {
  id: string;
  tenant_id: string | null;
  email: string;
  name: string;
  role: UserRole;
  is_active: boolean;
  branch_id?: string | null;
  auth_user_id?: string | null;
  invitation_status?: InvitationStatus;
  invited_at?: string | null;
  created_at?: string;
}

export interface SupabaseServiceRow {
  id: string;
  tenant_id: string;
  name: string;
  description?: string | null;
  price: number | string;
  duration_minutes: number;
  buffer_time_minutes?: number;
  is_active: boolean;
  created_at?: string;
}

export interface SupabaseStaffRow {
  id: string;
  tenant_id: string;
  branch_id: string;
  user_id?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  is_active: boolean;
  created_at?: string;
}
