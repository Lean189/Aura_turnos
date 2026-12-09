# Aura Turnos

Sistema SaaS multi-tenant de reservas y gestión operativa para barberías, centros de estética y cosmetología, construido con **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4** y **Supabase** (PostgreSQL, Auth, RLS y funciones RPC).

Resuelve la gestión integral de turnos en negocios con una o varias sucursales: evita reservas superpuestas mediante restricciones de exclusión en PostgreSQL, separa estrictamente la información entre organizaciones (`tenant_id`) y automatiza la disponibilidad según horarios laborales, bloqueos y duración de cada servicio.

---

## Funcionalidades principales (MVP)

- **Portal público de reservas (`/`):** selección de sucursal, servicio, profesional, calendario localizado (`es-AR`), consulta de franjas disponibles en la zona horaria de la sucursal y creación atómica de reserva vía RPC (`create_public_booking`) con manejo de conflictos (`HTTP 409`).
- **Autenticación con Supabase Auth (`/login`, `/auth/callback`, `/auth/accept-invite`, `/auth/reset-password`):** sesiones SSR por cookies (`@supabase/ssr`), recuperación de contraseña, invitaciones administrativas, revocación de invitaciones y *Custom Access Token Hook* en PostgreSQL.
- **Gestión operativa (`/dashboard`):** listado y filtros de turnos, confirmación, finalización, cancelación y reprogramación con validación de disponibilidad y UUID.
- **Configuración del negocio (`/dashboard`):** administración de sucursales, servicios (duración y precio), profesionales, asignación `staff_services`, horarios laborales (incluyendo jornadas divididas) y bloqueos de agenda.

---

## Arquitectura y roles

- **Frontend y API:** Next.js 16 App Router (`src/app/`), rutas API en Node.js (`/api/availability`, `/api/bookings`, `/api/bookings/[id]`, `/api/config`, `/api/auth/complete-invite`) y protección de rutas en `src/proxy.ts`.
- **Base de datos y seguridad:** PostgreSQL + Supabase Auth con *Row-Level Security (RLS)* en todas las tablas multi-tenant, `custom_access_token_hook` y funciones `SECURITY DEFINER` con `search_path` explícito.

| Rol | Alcance de acceso |
| :--- | :--- |
| **Público (`anon`)** | Lectura de sucursales/servicios/profesionales activos, consulta de franjas ocupadas (`get_public_busy_slots`) y alta de reservas (`create_public_booking`). Sin acceso directo a `bookings` ni `customers`. |
| **`admin`** | Gestión completa de turnos, configuración (servicios, profesionales, horarios, bloqueos, sucursales) y usuarios/invitaciones dentro de su `tenant_id`. |
| **`receptionist`** | Visualización y gestión de turnos limitada a su sucursal asignada (`branch_id`). Sin acceso a configuración administrativa ni a otras sucursales. |
| **`staff`** | Visualización y gestión de su propia agenda (`staff.user_id`) y bloqueos personales. Sin acceso a agendas de terceros ni configuración del negocio. |

---

## Requisitos y configuración local

1. **Docker Desktop** y **Node.js** instalados.
2. Copiar [`.env.example`](./.env.example) como `.env.local` y completar las variables locales de Supabase.
3. Variables de entorno utilizadas (sin valores reales en el repositorio):
   - Públicas: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL` (opcional).
   - Exclusivas de servidor: `SUPABASE_SERVICE_ROLE_KEY`, `APP_URL` (opcional).
4. **Migraciones SQL:** el esquema completo, RLS, restricciones GiST, RPCs públicos y *Custom Access Token Hook* se encuentran en `supabase/migrations/` (`20260622000000` a `20260622000010`), junto con `supabase/seed.sql`.

---

## Scripts, demo y pruebas

- `npm run dev`: inicia Next.js en desarrollo (`http://localhost:3000`).
- `npm run lint`: ejecuta ESLint.
- `npx tsc --noEmit`: verifica tipos de TypeScript.
- `npm run build`: genera la compilación de producción.
- **Demo comercial local:** consultar [DEMO.md](./DEMO.md) y utilizar:
  - `powershell -ExecutionPolicy Bypass -File .\scripts\demo-check.ps1` (diagnóstico de solo lectura)
  - `powershell -ExecutionPolicy Bypass -File .\scripts\demo-start.ps1` (inicia Supabase local, carga datos/cuentas demo idempotentes y levanta Next.js)
  - `powershell -ExecutionPolicy Bypass -File .\scripts\demo-stop.ps1` (detiene Next.js; admite `-StopSupabase`)
- **Pruebas E2E:** consultar [tests/README.md](./tests/README.md) y ejecutar `node .\tests\e2e-demo.mjs` con Supabase local, seed demo y Next.js activos.

---

## Limitaciones conocidas del MVP

- **Entorno local:** diseñado y validado sobre Docker + Supabase local (correos de invitación/recuperación capturados en Mailpit); el despliegue en Vercel + Supabase VPS queda para la etapa de producción.
- **Notificaciones y pagos:** no incluye envío real de WhatsApp/SMS ni pasarela de pagos en esta versión MVP.
- **Cobertura de pruebas:** cuenta con suite E2E reproducible sobre Supabase local (`tests/e2e-demo.mjs`), sin suite unitaria aislada sin base de datos.
