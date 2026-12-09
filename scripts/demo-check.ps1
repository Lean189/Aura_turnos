<#
.SYNOPSIS
Diagnóstico de solo lectura para verificar si la demo local de Aura Turnos está lista.
No modifica datos, contenedores ni archivos.
#>
$ErrorActionPreference = "Stop"

Write-Output "=== Diagnóstico Demo Aura Turnos (Solo Lectura) ==="

# 1. Docker Desktop
try {
  docker info 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Docker no responde" }
  Write-Output "[OK] Docker Desktop activo"
} catch {
  Write-Output "[ERROR] Docker Desktop no está iniciado. Abrí Docker Desktop antes de continuar."
  exit 1
}

# 2. Contenedores Supabase local
$dbRunning = docker ps --filter "name=^/supabase_db_aura-turnos$" --format "{{.Status}}"
$authRunning = docker ps --filter "name=^/supabase_auth_aura-turnos$" --format "{{.Status}}"
$kongRunning = docker ps --filter "name=^/supabase_kong_aura-turnos$" --format "{{.Status}}"

if ($dbRunning -and $authRunning -and $kongRunning) {
  Write-Output "[OK] Supabase local en ejecución (db, auth, kong)"
} else {
  Write-Output "[PENDIENTE] Supabase local detenido o incompleto (ejecutá .\scripts\demo-start.ps1)"
}

# 3. Puertos
function Test-LocalPort([int]$Port) {
  $tcp = New-Object System.Net.Sockets.TcpClient
  try {
    $tcp.Connect("127.0.0.1", $Port)
    $tcp.Close()
    return $true
  } catch {
    return $false
  }
}

$p54321 = Test-LocalPort 54321
$p54322 = Test-LocalPort 54322
$p3000 = Test-LocalPort 3000
Write-Output ("Puertos -> 54321 (API): {0} | 54322 (DB): {1} | 3000 (Next.js): {2}" -f $p54321, $p54322, $p3000)

# 4. Estado de datos y cuentas (solo si db está activa)
if ($dbRunning) {
  docker exec supabase_db_aura-turnos psql -U postgres -d postgres -c "SELECT (SELECT count(*) FROM public.branches WHERE is_active) AS sucursales_activas, (SELECT count(*) FROM public.services WHERE is_active) AS servicios_activos, (SELECT count(*) FROM public.staff WHERE is_active) AS profesionales_activos, (SELECT count(*) FROM public.bookings) AS turnos_totales, (SELECT count(*) FROM auth.users) AS cuentas_auth;"
  docker exec supabase_db_aura-turnos psql -U postgres -d postgres -c "SELECT email, role, is_active, (auth_user_id IS NOT NULL) AS auth_vinculado FROM public.users ORDER BY email;"
}
