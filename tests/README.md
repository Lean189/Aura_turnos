# Pruebas E2E locales — Aura Turnos

La suite [`e2e-demo.mjs`](./e2e-demo.mjs) valida de punta a punta los flujos críticos de la aplicación contra Supabase local y el servidor Next.js:

1. Accesibilidad de portal público (`/`) y login (`/login`).
2. Consulta de disponibilidad (`/api/availability`) y creación de reserva pública (`/api/bookings` → `201`).
3. Acceso administrativo (`/dashboard`, `/api/bookings`, `/api/config?scope=catalog`), validación de UUID malformado (`400`), reprogramación y cancelación (`200`).
4. Restricciones de recepción por sucursal (`403` sobre reservas de otra sucursal y configuración).
5. Aislamiento de agenda propia para profesionales (`403` al consultar agenda de otro profesional).

## Requisitos previos

- **Docker Desktop** y **Supabase local** activos (`db`, `auth`, `kong`).
- Archivo `.env.local` configurado con `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Datos y cuentas demo cargados mediante `scripts/demo-start.ps1` (o `node scripts/demo-seed.mjs`), con `DEMO_PASSWORD` disponible en variable de entorno o en `.env.demo.local`.
- Servidor Next.js ejecutándose en `http://127.0.0.1:3000` (o URL definida en `E2E_BASE_URL`).

> **Limitación:** esta suite depende del entorno local de Supabase y de los registros/cuentas creados por `scripts/demo-seed.mjs`; no es una suite unitaria aislada sin base de datos.

## Cómo ejecutar

```powershell
# 1. Iniciar Supabase local, seed demo y Next.js en segundo plano
powershell -ExecutionPolicy Bypass -File .\scripts\demo-start.ps1 -Background

# 2. Ejecutar la suite E2E (limpia automáticamente la reserva sintética al finalizar)
node .\tests\e2e-demo.mjs

# 3. Detener Next.js
powershell -ExecutionPolicy Bypass -File .\scripts\demo-stop.ps1
```
