# Guía de Demostración Comercial Local — Aura Turnos

## 1. Requisitos previos

- **Docker Desktop** instalado y en ejecución.
- **Node.js** y dependencias del proyecto instaladas (`npm install` ya ejecutado en `Aura_turnos-work`).
- **Archivo `.env.local`** configurado con las variables locales (`NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`).

---

## 2. Cómo iniciar la demo

1. Verificar el estado del entorno (solo lectura):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\demo-check.ps1
   ```
2. Iniciar Supabase local, cargar datos/cuentas demo idempotentes y levantar Next.js (con `SUPABASE_SERVICE_ROLE_KEY` inyectada solo en memoria):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\demo-start.ps1
   ```
   *(Para iniciarlo en segundo plano: `powershell -ExecutionPolicy Bypass -File .\scripts\demo-start.ps1 -Background`)*

---

## 3. URL local

- **Portal público de reservas:** http://localhost:3000
- **Acceso al panel administrativo:** http://localhost:3000/login *(también accesible desde el enlace discreto **«Acceso equipo»** en el encabezado del portal público)*

---

## 4. Cuentas de demostración y obtención segura de credenciales

Al ejecutar `.\scripts\demo-start.ps1` (o `node scripts/demo-seed.mjs`), quedan habilitadas localmente las siguientes cuentas sobre **Aura Estética**:

| Correo | Rol | Alcance |
| :--- | :--- | :--- |
| `admin@aura.com` | `admin` | Todo el negocio (`Vibra` y `Antonella Skin Studio`) |
| `recepcion@aura.com` | `receptionist` | Sucursal `Vibra` |
| `staff@aura.com` | `staff` | Agenda propia (`Juan Barbero` en `Vibra`) |
| `ana@aura.com` | `staff` | Agenda propia (`Ana Esteticista` en `Antonella Skin Studio`) |

### Cómo definir o consultar la contraseña local de forma segura
- **Opción recomendada (definirla en memoria antes de iniciar):**
  ```powershell
  $env:DEMO_PASSWORD = "TuPasswordLocal123"
  powershell -ExecutionPolicy Bypass -File .\scripts\demo-start.ps1
  ```
- **Si no definiste `DEMO_PASSWORD`:** `scripts/demo-seed.mjs` genera una contraseña local aleatoria y la guarda exclusivamente en `.env.demo.local` (ignorado por Git y nunca impreso en consola). Podés consultarla localmente abriendo `.env.demo.local` antes de presentar.

---

## 5. Recorrido sugerido de presentación (10–15 min)

1. **Portal público (`http://localhost:3000`):**
   - Mostrar las dos sucursales independientes (`Vibra` y `Antonella Skin Studio`).
   - Seleccionar sucursal → servicio → profesional → fecha en el calendario en español (`es-AR`) → horario disponible → confirmar una reserva en vivo y mostrar el comprobante.
2. **Vista de Administrador (`admin@aura.com` vía «Acceso equipo»):**
   - Ver el turno recién creado junto con turnos `pending`, `confirmed`, `completed` y `cancelled`.
   - Confirmar, reprogramar o cancelar un turno.
   - Recorrer pestañas de **Servicios**, **Profesionales** (asignación de servicios), **Horarios y Bloqueos** (jornada dividida y bloqueo), **Sucursales** y **Usuarios** (donde es posible invitar empleados).
3. **Vista de Recepción (`recepcion@aura.com`):**
   - Mostrar cómo el panel se acota automáticamente a su sucursal asignada (`Vibra`) sin controles de configuración administrativa.
4. **Vista de Profesional (`staff@aura.com`):**
   - Mostrar la agenda propia del profesional y la gestión directa de bloqueos personales.

---

## 6. Cómo cerrar y limpiar datos demo

- **Detener solo Next.js (conservando Supabase y los datos):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\demo-stop.ps1
  ```
- **Detener Next.js y Supabase local (conservando datos y volúmenes):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\demo-stop.ps1 -StopSupabase
  ```
- **Revertir únicamente los datos/cuentas agregados por el seed demo (sin tocar reservas preexistentes):**
  ```powershell
  node scripts/demo-seed.mjs --cleanup
  ```

---

## 7. Limitaciones conocidas

- **Entorno 100% local:** el envío de invitaciones y recuperación de contraseña por correo se captura localmente en Mailpit (`http://127.0.0.1:54324`), sin SMTP externo ni salida a Internet.
- **Datos sintéticos:** los precios, clientes, profesionales y horarios incluidos son ficticios para fines comerciales.
- **No apto para producción tal cual:** los scripts `demo-*` y `.env.demo.local` están bloqueados fuera de `127.0.0.1` / `localhost`.
