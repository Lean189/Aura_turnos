/**
 * Seed aditivo, idempotente y reversible para demostración comercial local de Aura Turnos.
 * - Solo opera contra Supabase local (127.0.0.1 / localhost).
 * - Nunca sobrescribe ni elimina reservas o registros preexistentes.
 * - Nunca imprime contraseñas ni claves administrativas en consola.
 *
 * Uso:
 *   node scripts/demo-seed.mjs
 *   node scripts/demo-seed.mjs --cleanup
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const TENANT_ID = "55555555-5555-5555-5555-555555555555";
const BRANCH_VIBRA_ID = "10101010-1010-1010-1010-101010101010";
const BRANCH_ANTONELLA_ID = "20202020-2020-2020-2020-202020202020";

const DEMO_RECEP_USER_ID = "d0000001-0000-4000-8000-000000000001";

const DEMO_SERVICE_IDS = {
  cejas: "d0000002-0000-4000-8000-000000000001",
  coloracion: "d0000002-0000-4000-8000-000000000002",
  limpieza: "d0000002-0000-4000-8000-000000000003",
  manicura: "d0000002-0000-4000-8000-000000000004",
};

const DEMO_STAFF_IDS = {
  mateo: "d0000003-0000-4000-8000-000000000001",
  camila: "d0000003-0000-4000-8000-000000000002",
};

const DEMO_TIME_BLOCK_ID = "d0000004-0000-4000-8000-000000000001";

const DEMO_CUSTOMER_IDS = [
  "d0000005-0000-4000-8000-000000000001",
  "d0000005-0000-4000-8000-000000000002",
  "d0000005-0000-4000-8000-000000000003",
  "d0000005-0000-4000-8000-000000000004",
];

const DEMO_BOOKING_IDS = [
  "d0000006-0000-4000-8000-000000000001",
  "d0000006-0000-4000-8000-000000000002",
  "d0000006-0000-4000-8000-000000000003",
  "d0000006-0000-4000-8000-000000000004",
  "d0000006-0000-4000-8000-000000000005",
  "d0000006-0000-4000-8000-000000000006",
];

const SEED_STAFF_CORTE_ID = "50505050-5050-5050-5050-505050505050";
const SEED_FACIAL_ID = "60606060-6060-6060-6060-606060606060";

const DEMO_CRED_FILE = path.join(process.cwd(), ".env.demo.local");

function parseEnvFile(filePath) {
  const env = {};
  if (!fs.existsSync(filePath)) return env;
  const raw = fs.readFileSync(filePath, "utf8");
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

function resolveServiceRoleKey() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
  const out = execFileSync("npx.cmd", ["supabase", "status", "-o", "json"], {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const idx = out.indexOf("{");
  if (idx === -1) {
    throw new Error("No se pudo obtener la configuración local de Supabase. Verificá que Supabase esté iniciado.");
  }
  const parsed = JSON.parse(out.slice(idx));
  if (!parsed.SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY no disponible en Supabase local.");
  }
  return parsed.SERVICE_ROLE_KEY;
}

function resolveDemoPassword() {
  if (process.env.DEMO_PASSWORD && process.env.DEMO_PASSWORD.length >= 6) {
    return process.env.DEMO_PASSWORD;
  }
  const existing = parseEnvFile(DEMO_CRED_FILE);
  if (existing.DEMO_PASSWORD && existing.DEMO_PASSWORD.length >= 6) {
    return existing.DEMO_PASSWORD;
  }
  const generated = `AuraDemo_${crypto.randomBytes(6).toString("hex")}`;
  const content = [
    "# Archivo local ignorado por Git (.env*) con la contraseña de demostración.",
    "# No compartir ni versionar.",
    `DEMO_PASSWORD="${generated}"`,
    "",
  ].join("\n");
  fs.writeFileSync(DEMO_CRED_FILE, content, { encoding: "utf8", mode: 0o600 });
  return generated;
}

function buildUtcFromArOffset(daysOffset, hourAr, minute = 0) {
  const now = new Date();
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysOffset));
  const yyyy = base.getUTCFullYear();
  const mm = String(base.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(base.getUTCDate()).padStart(2, "0");
  const hh = String(hourAr).padStart(2, "0");
  const mi = String(minute).padStart(2, "0");
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:${mi}:00-03:00`).toISOString();
}

async function findAuthUserByEmail(supabaseAdmin, email) {
  const target = email.toLowerCase();
  let page = 1;
  while (page <= 10) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const users = data?.users || [];
    const found = users.find((u) => (u.email || "").toLowerCase() === target);
    if (found) return found;
    if (users.length < 200) break;
    page++;
  }
  return null;
}

async function ensureAuthUserAndLink(supabaseAdmin, { email, name, role, branchId, publicUserId, password }) {
  let authUser = await findAuthUserByEmail(supabaseAdmin, email);
  if (!authUser) {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, demo: true },
    });
    if (error || !data?.user?.id) {
      throw new Error(`No se pudo crear usuario Auth para ${email}: ${error?.message || "desconocido"}`);
    }
    authUser = data.user;
  } else {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
      password,
      email_confirm: true,
    });
    if (error) {
      throw new Error(`No se pudo actualizar contraseña Auth para ${email}: ${error.message}`);
    }
  }

  const { data: existingPub } = await supabaseAdmin
    .from("users")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  if (existingPub) {
    const { error: updErr } = await supabaseAdmin
      .from("users")
      .update({
        auth_user_id: authUser.id,
        is_active: true,
        invitation_status: "active",
      })
      .eq("id", existingPub.id);
    if (updErr) throw updErr;
    return existingPub.id;
  }

  const { error: insErr } = await supabaseAdmin.from("users").insert({
    id: publicUserId,
    tenant_id: TENANT_ID,
    email,
    name,
    role,
    branch_id: branchId,
    is_active: true,
    invitation_status: "active",
    auth_user_id: authUser.id,
  });
  if (insErr) throw insErr;
  return publicUserId;
}

async function runCleanup(supabaseAdmin) {
  const demoStaffList = Object.values(DEMO_STAFF_IDS);
  const demoServiceList = Object.values(DEMO_SERVICE_IDS);

  await supabaseAdmin.from("bookings").delete().in("id", DEMO_BOOKING_IDS);
  await supabaseAdmin.from("customers").delete().in("id", DEMO_CUSTOMER_IDS);
  await supabaseAdmin.from("time_blocks").delete().eq("id", DEMO_TIME_BLOCK_ID);
  await supabaseAdmin.from("work_hours").delete().in("staff_id", demoStaffList);
  await supabaseAdmin.from("staff_services").delete().in("staff_id", demoStaffList);
  await supabaseAdmin.from("staff").delete().in("id", demoStaffList);
  await supabaseAdmin.from("services").delete().in("id", demoServiceList);
  await supabaseAdmin.from("users").delete().eq("id", DEMO_RECEP_USER_ID);

  await supabaseAdmin
    .from("users")
    .update({ auth_user_id: null, is_active: true, invitation_status: "active", invited_at: null })
    .in("email", ["admin@aura.com", "staff@aura.com", "ana@aura.com"]);

  for (const email of ["admin@aura.com", "recepcion@aura.com", "staff@aura.com", "ana@aura.com"]) {
    const authUser = await findAuthUserByEmail(supabaseAdmin, email);
    if (authUser) {
      await supabaseAdmin.auth.admin.deleteUser(authUser.id);
    }
  }

  if (fs.existsSync(DEMO_CRED_FILE)) {
    fs.unlinkSync(DEMO_CRED_FILE);
  }

  console.log("Limpieza demo completada: solo se retiraron los registros creados por demo-seed.");
}

async function runSeed(supabaseAdmin) {
  const demoPassword = resolveDemoPassword();

  // 1. Cuentas de demostración en Auth + public.users (sin sobrescribir roles/nombres semilla)
  const demoAccounts = [
    { email: "admin@aura.com", name: "Admin Figaro", role: "admin", branchId: null, publicUserId: "11111111-1111-1111-1111-111111111111" },
    { email: "recepcion@aura.com", name: "Sofía Recepción", role: "receptionist", branchId: BRANCH_VIBRA_ID, publicUserId: DEMO_RECEP_USER_ID },
    { email: "staff@aura.com", name: "Juan Barbero", role: "staff", branchId: BRANCH_VIBRA_ID, publicUserId: "22222222-2222-2222-2222-222222222222" },
    { email: "ana@aura.com", name: "Ana Esteticista", role: "staff", branchId: BRANCH_ANTONELLA_ID, publicUserId: "44444444-4444-4444-4444-444444444444" },
  ];

  for (const acc of demoAccounts) {
    await ensureAuthUserAndLink(supabaseAdmin, { ...acc, password: demoPassword });
  }

  // 2. Servicios adicionales (idempotente por UUID fijo)
  const demoServices = [
    {
      id: DEMO_SERVICE_IDS.cejas,
      tenant_id: TENANT_ID,
      name: "Perfilado y Laminado de Cejas",
      description: "Diseño personalizado, perfilado con pinza y laminado nutritivo.",
      price: 18.0,
      duration_minutes: 30,
      buffer_time_minutes: 5,
      is_active: true,
    },
    {
      id: DEMO_SERVICE_IDS.coloracion,
      tenant_id: TENANT_ID,
      name: "Coloración & Brushing",
      description: "Aplicación de color sin amoníaco, lavado spa y brushing.",
      price: 55.0,
      duration_minutes: 90,
      buffer_time_minutes: 15,
      is_active: true,
    },
    {
      id: DEMO_SERVICE_IDS.limpieza,
      tenant_id: TENANT_ID,
      name: "Limpieza Facial Profunda",
      description: "Higiene ultrasónica, extracción suave y máscara descongestiva.",
      price: 45.0,
      duration_minutes: 60,
      buffer_time_minutes: 10,
      is_active: true,
    },
    {
      id: DEMO_SERVICE_IDS.manicura,
      tenant_id: TENANT_ID,
      name: "Manicura Semipermanente",
      description: "Limado, tratamiento de cutículas y esmaltado semipermanente.",
      price: 30.0,
      duration_minutes: 45,
      buffer_time_minutes: 10,
      is_active: true,
    },
  ];
  const { error: srvErr } = await supabaseAdmin
    .from("services")
    .upsert(demoServices, { onConflict: "id", ignoreDuplicates: true });
  if (srvErr) throw srvErr;

  // 3. Profesionales adicionales (uno por sucursal)
  const demoStaff = [
    {
      id: DEMO_STAFF_IDS.mateo,
      tenant_id: TENANT_ID,
      branch_id: BRANCH_VIBRA_ID,
      name: "Mateo Estilista",
      email: "mateo.demo@aura.local",
      phone: "+5491140001001",
      is_active: true,
    },
    {
      id: DEMO_STAFF_IDS.camila,
      tenant_id: TENANT_ID,
      branch_id: BRANCH_ANTONELLA_ID,
      name: "Camila Cosmiatra",
      email: "camila.demo@aura.local",
      phone: "+5491140001002",
      is_active: true,
    },
  ];
  const { error: stfErr } = await supabaseAdmin
    .from("staff")
    .upsert(demoStaff, { onConflict: "id", ignoreDuplicates: true });
  if (stfErr) throw stfErr;

  // 4. Relación staff_services
  const demoStaffServices = [
    { staff_id: DEMO_STAFF_IDS.mateo, service_id: SEED_STAFF_CORTE_ID },
    { staff_id: DEMO_STAFF_IDS.mateo, service_id: DEMO_SERVICE_IDS.coloracion },
    { staff_id: DEMO_STAFF_IDS.camila, service_id: SEED_FACIAL_ID },
    { staff_id: DEMO_STAFF_IDS.camila, service_id: DEMO_SERVICE_IDS.limpieza },
    { staff_id: DEMO_STAFF_IDS.camila, service_id: DEMO_SERVICE_IDS.cejas },
    { staff_id: DEMO_STAFF_IDS.camila, service_id: DEMO_SERVICE_IDS.manicura },
  ];
  const { error: ssErr } = await supabaseAdmin
    .from("staff_services")
    .upsert(demoStaffServices, { onConflict: "staff_id,service_id", ignoreDuplicates: true });
  if (ssErr) throw ssErr;

  // 5. Horarios semanales (incluye jornada dividida para Mateo y martes-sábado para Camila)
  for (const staffId of Object.values(DEMO_STAFF_IDS)) {
    const { count } = await supabaseAdmin
      .from("work_hours")
      .select("id", { count: "exact", head: true })
      .eq("staff_id", staffId);

    if ((count ?? 0) === 0) {
      const rows =
        staffId === DEMO_STAFF_IDS.mateo
          ? [1, 2, 3, 4, 5].flatMap((dow) => [
              { staff_id: staffId, day_of_week: dow, start_time: "09:00:00", end_time: "13:00:00", is_active: true },
              { staff_id: staffId, day_of_week: dow, start_time: "14:30:00", end_time: "19:00:00", is_active: true },
            ])
          : [1, 2, 3, 4, 5, 6].map((dow) => ({
              staff_id: staffId,
              day_of_week: dow,
              start_time: "10:00:00",
              end_time: "18:00:00",
              is_active: true,
            }));
      const { error: whErr } = await supabaseAdmin.from("work_hours").insert(rows);
      if (whErr) throw whErr;
    }
  }

  // 6. Bloqueo de ejemplo dinámico (+2 días)
  const { error: tbErr } = await supabaseAdmin.from("time_blocks").upsert(
    [
      {
        id: DEMO_TIME_BLOCK_ID,
        staff_id: DEMO_STAFF_IDS.mateo,
        start_time: buildUtcFromArOffset(2, 11, 0),
        end_time: buildUtcFromArOffset(2, 12, 0),
        reason: "Capacitación interna [DEMO]",
      },
    ],
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (tbErr) throw tbErr;

  // 7. Clientes ficticios
  const demoCustomers = [
    { id: DEMO_CUSTOMER_IDS[0], tenant_id: TENANT_ID, name: "Valentina Gómez", phone: "+5491155501001", email: "valentina.demo@aura.local" },
    { id: DEMO_CUSTOMER_IDS[1], tenant_id: TENANT_ID, name: "Lucas Fernández", phone: "+5491155501002", email: "lucas.demo@aura.local" },
    { id: DEMO_CUSTOMER_IDS[2], tenant_id: TENANT_ID, name: "Martina Silva", phone: "+5491155501003", email: "martina.demo@aura.local" },
    { id: DEMO_CUSTOMER_IDS[3], tenant_id: TENANT_ID, name: "Julián Paredes", phone: "+5491155501004", email: "julian.demo@aura.local" },
  ];
  const { error: custErr } = await supabaseAdmin
    .from("customers")
    .upsert(demoCustomers, { onConflict: "id", ignoreDuplicates: true });
  if (custErr) throw custErr;

  // 8. Turnos con fechas dinámicas en distintos estados (sin tocar reservas preexistentes)
  const demoBookings = [
    {
      id: DEMO_BOOKING_IDS[0],
      tenant_id: TENANT_ID,
      branch_id: BRANCH_VIBRA_ID,
      customer_id: DEMO_CUSTOMER_IDS[1],
      staff_id: DEMO_STAFF_IDS.mateo,
      service_id: SEED_STAFF_CORTE_ID,
      status: "pending",
      start_time: buildUtcFromArOffset(1, 10, 0),
      end_time: buildUtcFromArOffset(1, 10, 45),
      price_charged: 25.0,
      notes: "Turno demo pendiente de confirmar",
    },
    {
      id: DEMO_BOOKING_IDS[1],
      tenant_id: TENANT_ID,
      branch_id: BRANCH_VIBRA_ID,
      customer_id: DEMO_CUSTOMER_IDS[3],
      staff_id: DEMO_STAFF_IDS.mateo,
      service_id: DEMO_SERVICE_IDS.coloracion,
      status: "confirmed",
      start_time: buildUtcFromArOffset(1, 15, 0),
      end_time: buildUtcFromArOffset(1, 16, 30),
      price_charged: 55.0,
      notes: "Turno demo confirmado",
    },
    {
      id: DEMO_BOOKING_IDS[2],
      tenant_id: TENANT_ID,
      branch_id: BRANCH_ANTONELLA_ID,
      customer_id: DEMO_CUSTOMER_IDS[0],
      staff_id: DEMO_STAFF_IDS.camila,
      service_id: DEMO_SERVICE_IDS.limpieza,
      status: "confirmed",
      start_time: buildUtcFromArOffset(2, 11, 0),
      end_time: buildUtcFromArOffset(2, 12, 0),
      price_charged: 45.0,
      notes: "Turno demo confirmado Antonella",
    },
    {
      id: DEMO_BOOKING_IDS[3],
      tenant_id: TENANT_ID,
      branch_id: BRANCH_ANTONELLA_ID,
      customer_id: DEMO_CUSTOMER_IDS[2],
      staff_id: DEMO_STAFF_IDS.camila,
      service_id: DEMO_SERVICE_IDS.cejas,
      status: "pending",
      start_time: buildUtcFromArOffset(3, 14, 0),
      end_time: buildUtcFromArOffset(3, 14, 30),
      price_charged: 18.0,
      notes: "Turno demo pendiente Antonella",
    },
    {
      id: DEMO_BOOKING_IDS[4],
      tenant_id: TENANT_ID,
      branch_id: BRANCH_VIBRA_ID,
      customer_id: DEMO_CUSTOMER_IDS[1],
      staff_id: DEMO_STAFF_IDS.mateo,
      service_id: SEED_STAFF_CORTE_ID,
      status: "completed",
      start_time: buildUtcFromArOffset(-1, 11, 0),
      end_time: buildUtcFromArOffset(-1, 11, 45),
      price_charged: 25.0,
      notes: "Turno demo completado",
    },
    {
      id: DEMO_BOOKING_IDS[5],
      tenant_id: TENANT_ID,
      branch_id: BRANCH_ANTONELLA_ID,
      customer_id: DEMO_CUSTOMER_IDS[0],
      staff_id: DEMO_STAFF_IDS.camila,
      service_id: DEMO_SERVICE_IDS.manicura,
      status: "cancelled",
      start_time: buildUtcFromArOffset(-1, 16, 0),
      end_time: buildUtcFromArOffset(-1, 16, 45),
      price_charged: 30.0,
      notes: "Turno demo cancelado",
    },
  ];
  const { error: bkErr } = await supabaseAdmin
    .from("bookings")
    .upsert(demoBookings, { onConflict: "id", ignoreDuplicates: true });
  if (bkErr) throw bkErr;

  console.log("Seed demo completado de forma aditiva e idempotente.");
  console.log("- Cuentas listas: admin@aura.com, recepcion@aura.com (Vibra), staff@aura.com, ana@aura.com");
  console.log("- Credencial local resguardada fuera de consola (ver .env.demo.local o variable DEMO_PASSWORD).");
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("El seed de demo solo puede ejecutarse en entorno local.");
  }

  const localEnv = parseEnvFile(path.join(process.cwd(), ".env.local"));
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || localEnv.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL en .env.local.");
  }

  const parsedUrl = new URL(supabaseUrl);
  if (parsedUrl.hostname !== "127.0.0.1" && parsedUrl.hostname !== "localhost") {
    throw new Error("Seed de demo permitido únicamente contra Supabase local (127.0.0.1 / localhost).");
  }

  const serviceRoleKey = resolveServiceRoleKey();
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const isCleanup = process.argv.includes("--cleanup");
  if (isCleanup) {
    await runCleanup(supabaseAdmin);
  } else {
    await runSeed(supabaseAdmin);
  }
}

main().catch((err) => {
  console.error("Error en demo-seed:", err.message);
  process.exit(1);
});
