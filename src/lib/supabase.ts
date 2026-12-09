import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

/**
 * Cliente básico anónimo de Supabase sin estado de sesión/cookies.
 * Seguro para uso en componentes cliente y consultas públicas anónimas.
 */
export function getAnonSupabaseClient() {
  const { supabaseUrl, supabaseAnonKey } = getSupabasePublicConfig();
  return createClient(supabaseUrl, supabaseAnonKey);
}
