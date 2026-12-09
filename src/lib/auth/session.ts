import { createServerSupabaseClient } from "@/lib/supabase/server";

export const ALLOWED_INTERNAL_ROLES = new Set(["superadmin", "admin", "receptionist", "staff"]);

export interface AuthenticatedInternalUser {
  id: string;
  authUserId: string;
  tenantId?: string;
  role: string;
  branchId: string | null;
  email: string;
  name: string;
}

export type ServerAuthContext =
  | { status: "unauthenticated" }
  | { status: "inactive"; authUserId: string }
  | { status: "forbidden"; authUserId: string }
  | {
      status: "authorized";
      user: AuthenticatedInternalUser;
      supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>;
    };

/**
 * Valida la sesión real contra Supabase Auth (getUser) y verifica en vivo
 * el registro vinculado en public.users (auth_user_id, is_active y role).
 * Nunca confía en claims o roles enviados desde el cliente.
 */
export async function getServerAuthContext(): Promise<ServerAuthContext> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user: authUser },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !authUser) {
    return { status: "unauthenticated" };
  }

  const { data: liveUser, error: userError } = await supabase
    .from("users")
    .select("id, tenant_id, email, name, role, branch_id, is_active, auth_user_id")
    .eq("auth_user_id", authUser.id)
    .maybeSingle();

  if (userError || !liveUser) {
    return { status: "forbidden", authUserId: authUser.id };
  }

  if (liveUser.is_active === false) {
    return { status: "inactive", authUserId: authUser.id };
  }

  if (!ALLOWED_INTERNAL_ROLES.has(liveUser.role)) {
    return { status: "forbidden", authUserId: authUser.id };
  }

  return {
    status: "authorized",
    supabase,
    user: {
      id: liveUser.id,
      authUserId: authUser.id,
      tenantId: liveUser.tenant_id ?? undefined,
      role: liveUser.role,
      branchId: liveUser.branch_id ?? null,
      email: liveUser.email,
      name: liveUser.name,
    },
  };
}
