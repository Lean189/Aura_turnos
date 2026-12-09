/**
 * Resuelve la configuración pública de Supabase validando su presencia en tiempo de ejecución.
 * Evita usar dominios o claves placeholder silenciosamente fuera de la fase de compilación.
 */
export function getSupabasePublicConfig(): {
  supabaseUrl: string;
  supabaseAnonKey: string;
} {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    if (process.env.NEXT_PHASE === "phase-production-build") {
      return {
        supabaseUrl: "https://build-placeholder.invalid",
        supabaseAnonKey: "build-placeholder-key",
      };
    }

    throw new Error(
      "Configuración de Supabase incompleta: faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY."
    );
  }

  return { supabaseUrl, supabaseAnonKey };
}
