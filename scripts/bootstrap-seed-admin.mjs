/**
 * Script administrativo local de única finalidad:
 * Aprovisiona exclusivamente al primer administrador semilla (UUID 11111111-1111-1111-1111-111111111111)
 * en Supabase Auth local mediante invitación oficial, manteniéndolo bloqueado (is_active = false,
 * invitation_status = 'pending') hasta completar la aceptación en /auth/accept-invite.
 *
 * Uso local:
 *   Establecer SUPABASE_SERVICE_ROLE_KEY en memoria y ejecutar:
 *   node scripts/bootstrap-seed-admin.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const SEED_ADMIN_USER_ID = "11111111-1111-1111-1111-111111111111";
const SEED_TENANT_ID = "55555555-5555-5555-5555-555555555555";
const SEED_ADMIN_EMAIL = "admin@aura.com";

function loadLocalPublicEnv() {
  const envPath = path.join(process.cwd(), ".env.local");
  const env = {};
  if (!fs.existsSync(envPath)) {
    return env;
  }
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

export async function runBootstrapSeedAdmin(options = {}) {
  const cliArgs = options.args ?? process.argv.slice(2);
  if (cliArgs.length > 0) {
    throw new Error(
      "Este script no acepta parámetros ni permite aprovisionar otros usuarios distintos al administrador semilla."
    );
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Bootstrap bloqueado en entorno de producción.");
  }

  const fileEnv = loadLocalPublicEnv();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || fileEnv.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const appBaseUrl = (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  if (!supabaseUrl) {
    throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL.");
  }

  const parsedUrl = new URL(supabaseUrl);
  if (parsedUrl.hostname !== "127.0.0.1" && parsedUrl.hostname !== "localhost") {
    throw new Error("Bootstrap permitido únicamente contra Supabase local (127.0.0.1 / localhost).");
  }

  if (!serviceRoleKey) {
    throw new Error(
      "Falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno del proceso."
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  // Buscar exclusivamente por el UUID fijo del administrador semilla (nunca por correo)
  const { data: seedUser, error: findErr } = await supabaseAdmin
    .from("users")
    .select("id, tenant_id, email, name, role, branch_id, is_active, auth_user_id, invitation_status")
    .eq("id", SEED_ADMIN_USER_ID)
    .maybeSingle();

  if (findErr || !seedUser) {
    throw new Error("No se encontró el registro semilla esperado en public.users.");
  }

  if (
    seedUser.tenant_id !== SEED_TENANT_ID ||
    seedUser.role !== "admin" ||
    seedUser.email.toLowerCase() !== SEED_ADMIN_EMAIL
  ) {
    throw new Error("El registro destino no coincide con los invariantes del administrador semilla.");
  }

  if (seedUser.auth_user_id && seedUser.invitation_status === "active" && seedUser.is_active) {
    return {
      status: "already_active",
      userId: seedUser.id,
      authUserId: seedUser.auth_user_id,
    };
  }

  // Reintento limpio: si quedó una invitación pendiente previa sin aceptar, eliminar identidad temporal anterior
  if (seedUser.auth_user_id && seedUser.invitation_status === "pending") {
    await supabaseAdmin.auth.admin.deleteUser(seedUser.auth_user_id);
  } else if (seedUser.auth_user_id && seedUser.invitation_status !== "pending") {
    throw new Error("El administrador semilla ya posee una identidad vinculada.");
  }

  const redirectTo = `${appBaseUrl}/auth/callback?next=/auth/accept-invite`;
  const { data: invitedAuth, error: inviteErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(
    seedUser.email,
    {
      redirectTo,
      data: {
        bootstrap_seed_admin: true,
      },
    }
  );

  if (inviteErr || !invitedAuth?.user?.id) {
    throw new Error(
      `No fue posible emitir la invitación de bootstrap (${inviteErr?.message || "error desconocido"}).`
    );
  }

  const { error: updateErr } = await supabaseAdmin
    .from("users")
    .update({
      auth_user_id: invitedAuth.user.id,
      is_active: false,
      invitation_status: "pending",
      invited_at: new Date().toISOString(),
    })
    .eq("id", SEED_ADMIN_USER_ID)
    .eq("tenant_id", SEED_TENANT_ID);

  if (updateErr) {
    await supabaseAdmin.auth.admin.deleteUser(invitedAuth.user.id);
    throw new Error(`No fue posible vincular auth_user_id en public.users (${updateErr.code}).`);
  }

  return {
    status: "invited",
    userId: seedUser.id,
    authUserId: invitedAuth.user.id,
  };
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

if (isDirectExecution) {
  runBootstrapSeedAdmin()
    .then((result) => {
      console.log(
        `Bootstrap semilla completado: status=${result.status}, userId=${result.userId}, authUserId=${result.authUserId}`
      );
    })
    .catch((err) => {
      console.error("Error en bootstrap semilla:", err.message);
      process.exit(1);
    });
}
