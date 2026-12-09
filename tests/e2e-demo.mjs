import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..");

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
const BRANCH_VIBRA_ID = "10101010-1010-1010-1010-101010101010";
const DEMO_MATEO_ID = "d0000003-0000-4000-8000-000000000001";
const DEMO_CAMILA_ID = "d0000003-0000-4000-8000-000000000002";
const SRV_CORTE_ID = "50505050-5050-5050-5050-505050505050";
const DEMO_ANTONELLA_BOOKING_ID = "d0000006-0000-4000-8000-000000000003";

function parseEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const env = {};
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[t.slice(0, eq).trim()] = val;
  }
  return env;
}

const localEnv = parseEnv(path.join(WORKSPACE, ".env.local"));
const demoEnv = parseEnv(path.join(WORKSPACE, ".env.demo.local"));
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || localEnv.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || localEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || demoEnv.DEMO_PASSWORD;

assert.ok(SUPABASE_URL, "Falta NEXT_PUBLIC_SUPABASE_URL (en entorno o .env.local)");
assert.ok(SUPABASE_ANON_KEY, "Falta NEXT_PUBLIC_SUPABASE_ANON_KEY (en entorno o .env.local)");
assert.ok(
  DEMO_PASSWORD,
  "Falta DEMO_PASSWORD (en variable de entorno o .env.demo.local tras ejecutar scripts/demo-seed.mjs)"
);

function getServiceKeyInMemory() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
  const npxBin = process.platform === "win32" ? "npx.cmd" : "npx";
  const out = execFileSync(npxBin, ["supabase", "status", "-o", "json"], {
    cwd: WORKSPACE,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(out.slice(out.indexOf("{"))).SERVICE_ROLE_KEY;
}

class SsrCookieJar {
  constructor() {
    this.map = new Map();
  }
  getAll() {
    return Array.from(this.map.entries()).map(([name, value]) => ({ name, value }));
  }
  setAll(list) {
    for (const { name, value } of list) {
      if (!value) this.map.delete(name);
      else this.map.set(name, value);
    }
  }
  updateFromResponse(res) {
    const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const first = raw.split(";")[0];
      const eq = first.indexOf("=");
      if (eq > 0) {
        const name = first.slice(0, eq).trim();
        const val = first.slice(eq + 1).trim();
        if (!val) this.map.delete(name);
        else this.map.set(name, val);
      }
    }
  }
  header() {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
  createSsr() {
    return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      cookies: { getAll: () => this.getAll(), setAll: (l) => this.setAll(l) },
    });
  }
}

async function apiFetch(jar, urlPath, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (jar) headers.Cookie = jar.header();
  if (options.json !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: options.method || "GET",
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
    redirect: options.redirect || "manual",
  });
  if (jar) jar.updateFromResponse(res);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  return { status: res.status, json, text };
}

async function login(email) {
  const jar = new SsrCookieJar();
  const ssr = jar.createSsr();
  const { error } = await ssr.auth.signInWithPassword({ email, password: DEMO_PASSWORD });
  assert.ifError(error);
  return jar;
}

function getNextMondayDateStr() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 4);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const adminDb = createClient(SUPABASE_URL, getServiceKeyInMemory(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { count: initialCount, error: countErr } = await adminDb
    .from("bookings")
    .select("id", { count: "exact", head: true });
  assert.ifError(countErr);

  let tempBookingId = null;
  let tempCustomerId = null;

  try {
    // 1. Portal público y pantalla de login
    const home = await apiFetch(null, "/");
    assert.equal(home.status, 200);
    const loginPage = await apiFetch(null, "/login");
    assert.equal(loginPage.status, 200);
    console.log("  [PASS] 1. Portal público (200) y /login (200) accesibles");

    // 2. Disponibilidad y reserva pública
    const targetDate = getNextMondayDateStr();
    const avail = await apiFetch(
      null,
      `/api/availability?staffId=${DEMO_MATEO_ID}&serviceId=${SRV_CORTE_ID}&date=${targetDate}`
    );
    assert.equal(avail.status, 200);
    assert.ok(Array.isArray(avail.json?.slots) && avail.json.slots.length >= 2);

    const createBk = await apiFetch(null, "/api/bookings", {
      method: "POST",
      json: {
        branchId: BRANCH_VIBRA_ID,
        serviceId: SRV_CORTE_ID,
        staffId: DEMO_MATEO_ID,
        startTime: avail.json.slots[0],
        customerName: "Cliente Prueba E2E",
        phone: "+5491100005555",
      },
    });
    assert.equal(createBk.status, 201);
    tempBookingId = createBk.json.booking.id;
    const { data: bkRow } = await adminDb.from("bookings").select("customer_id").eq("id", tempBookingId).single();
    tempCustomerId = bkRow.customer_id;
    console.log("  [PASS] 2. Disponibilidad pública y reserva creada (201)");

    // 3. Acceso administrativo, validación de UUID, reprogramación y cancelación
    const jarAdmin = await login("admin@aura.com");
    const admDash = await apiFetch(jarAdmin, "/dashboard");
    assert.equal(admDash.status, 200);
    const admBk = await apiFetch(jarAdmin, "/api/bookings");
    assert.equal(admBk.status, 200);
    assert.equal(admBk.json.bookings.length, (initialCount ?? 0) + 1);
    const admCat = await apiFetch(jarAdmin, "/api/config?scope=catalog");
    assert.equal(admCat.status, 200);
    assert.equal(admCat.json.services.length, 6);
    assert.equal(admCat.json.staff.length, 4);
    assert.equal(admCat.json.users.length, 4);

    const badUuidRes = await apiFetch(jarAdmin, "/api/bookings/not-a-valid-uuid", {
      method: "PATCH",
      json: { status: "confirmed" },
    });
    assert.equal(badUuidRes.status, 400, "UUID malformado debe responder HTTP 400");

    const resched = await apiFetch(jarAdmin, `/api/bookings/${tempBookingId}`, {
      method: "PATCH",
      json: { startTime: avail.json.slots[1] },
    });
    assert.equal(resched.status, 200);
    const cancel = await apiFetch(jarAdmin, `/api/bookings/${tempBookingId}`, {
      method: "PATCH",
      json: { status: "cancelled" },
    });
    assert.equal(cancel.status, 200);
    console.log("  [PASS] 3. Admin: catálogo, validación UUID (400), reprogramación y cancelación OK");

    // 4. Restricciones de recepción por sucursal
    const jarRecep = await login("recepcion@aura.com");
    const rcpDash = await apiFetch(jarRecep, "/dashboard");
    assert.equal(rcpDash.status, 200);
    const rcpBk = await apiFetch(jarRecep, "/api/bookings");
    assert.equal(rcpBk.status, 200);
    assert.ok(rcpBk.json.bookings.every((b) => b.branchId === BRANCH_VIBRA_ID));
    const rcpOtherBranch = await apiFetch(jarRecep, `/api/bookings/${DEMO_ANTONELLA_BOOKING_ID}`, {
      method: "PATCH",
      json: { status: "confirmed" },
    });
    assert.equal(rcpOtherBranch.status, 403);
    const rcpCfg = await apiFetch(jarRecep, "/api/config", {
      method: "POST",
      json: { action: "create-service", name: "No", durationMinutes: 30, price: 10 },
    });
    assert.equal(rcpCfg.status, 403);
    console.log("  [PASS] 4. Recepción acotada a su sucursal y bloqueada en otra sucursal/config");

    // 5. Agenda propia de profesionales y aislamiento entre usuarios
    const jarStaff = await login("staff@aura.com");
    const stfBk = await apiFetch(jarStaff, "/api/bookings");
    assert.equal(stfBk.status, 200);
    assert.ok(stfBk.json.bookings.every((b) => b.staffId === "33333333-3333-3333-3333-333333333333"));

    const jarAna = await login("ana@aura.com");
    const anaBk = await apiFetch(jarAna, "/api/bookings");
    assert.equal(anaBk.status, 200);
    assert.ok(anaBk.json.bookings.every((b) => b.staffId === "44444444-4444-4444-4444-444444444444"));
    const anaOtherAgenda = await apiFetch(jarAna, `/api/config?staffId=${DEMO_CAMILA_ID}`);
    assert.equal(anaOtherAgenda.status, 403);
    console.log("  [PASS] 5. Profesionales acotados a su agenda propia (403 en agenda ajena)");
  } finally {
    if (tempBookingId) await adminDb.from("bookings").delete().eq("id", tempBookingId);
    if (tempCustomerId) await adminDb.from("customers").delete().eq("id", tempCustomerId);

    const { count: bkCount } = await adminDb.from("bookings").select("id", { count: "exact", head: true });
    assert.equal(bkCount, initialCount, "El conteo de reservas debe volver al estado inicial");
    console.log(`Limpieza de prueba E2E completada (turnos activos intactos: ${bkCount}).`);
  }
}

main().catch((err) => {
  console.error("FALLO EN VALIDACIÓN E2E:", err);
  process.exit(1);
});
