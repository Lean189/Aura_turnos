import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

const ALLOWED_DASHBOARD_ROLES = new Set(["admin", "superadmin", "staff", "receptionist"]);

// Exportar la función de proxy con nombre, como lo requiere la convención de Next.js 16
export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const { supabaseUrl, supabaseAnonKey } = getSupabasePublicConfig();

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // Validar sesión real contra Supabase Auth y refrescar tokens expirados si corresponde
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  const { nextUrl } = request;
  const isDashboardRoute = nextUrl.pathname.startsWith("/dashboard");

  if (isDashboardRoute) {
    if (!authUser) {
      const loginUrl = new URL("/login", nextUrl);
      loginUrl.searchParams.set("next", `${nextUrl.pathname}${nextUrl.search}`);
      return NextResponse.redirect(loginUrl);
    }

    const { data: liveUser } = await supabase
      .from("users")
      .select("id, role, is_active")
      .eq("auth_user_id", authUser.id)
      .maybeSingle();

    if (!liveUser || liveUser.is_active === false || !ALLOWED_DASHBOARD_ROLES.has(liveUser.role)) {
      return NextResponse.json(
        { error: "No tienes permisos para acceder al panel administrativo." },
        { status: 403 }
      );
    }

    const role = liveUser.role;

    // Rutas exclusivas para administradores
    const isAdminRoute = nextUrl.pathname.startsWith("/dashboard/admin");
    if (isAdminRoute && role !== "admin" && role !== "superadmin") {
      return NextResponse.redirect(new URL("/dashboard", nextUrl));
    }

    // Rutas de administración accesibles por staff/recepcionista
    const isStaffRoute = nextUrl.pathname.startsWith("/dashboard/staff");
    if (isStaffRoute && !ALLOWED_DASHBOARD_ROLES.has(role)) {
      return NextResponse.redirect(new URL("/dashboard", nextUrl));
    }
  }

  return supabaseResponse;
}

// Especificar en qué rutas se activa el proxy
export const config = {
  matcher: ["/dashboard/:path*", "/login", "/auth/:path*"],
};
