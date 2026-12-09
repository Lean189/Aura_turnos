import { createClient } from "@supabase/supabase-js";

/**
 * Crea un cliente administrativo de Supabase exclusivamente en entorno servidor.
 * Nunca debe importarse desde componentes cliente ni exponerse al navegador.
 */
export function createAdminSupabaseClient() {
  if (typeof window !== "undefined") {
    throw new Error("El cliente administrativo no puede ejecutarse en el navegador.");
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
