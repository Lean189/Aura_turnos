<#
.SYNOPSIS
Inicia el entorno local de demostración comercial de Aura Turnos.
No modifica .env.local ni imprime secretos.
#>
param(
  [switch]$Background,
  [switch]$SkipSeed
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

# 1. Verificar Docker Desktop
docker info 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Error "Docker Desktop no está iniciado. Abrí Docker Desktop y volvé a intentar."
  exit 1
}

# 2. Verificar o iniciar Supabase local
$dbRunning = docker ps --filter "name=^/supabase_db_aura-turnos$" --format "{{.Names}}"
if (-not $dbRunning) {
  Write-Output "Iniciando Supabase local..."
  npx.cmd supabase start
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
  Write-Output "Supabase local ya está en ejecución."
}

# 3. Cargar SUPABASE_SERVICE_ROLE_KEY únicamente en memoria del proceso actual
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$statusRaw = (cmd /c "npx.cmd supabase status -o json 2>nul" | Out-String)
$ErrorActionPreference = $prevPref
$jsonIdx = $statusRaw.IndexOf("{")
if ($jsonIdx -lt 0) {
  Write-Error "No se pudo leer la configuración local de Supabase."
  exit 1
}
$statusObj = ($statusRaw.Substring($jsonIdx) | ConvertFrom-Json)
$env:SUPABASE_SERVICE_ROLE_KEY = $statusObj.SERVICE_ROLE_KEY

# 4. Aplicar seed aditivo e idempotente si corresponde
if (-not $SkipSeed) {
  node "$RepoRoot\scripts\demo-seed.mjs"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

# 5. Verificar si Next.js ya está escuchando en el puerto 3000
$portInUse = $false
$tcp = New-Object System.Net.Sockets.TcpClient
try {
  $tcp.Connect("127.0.0.1", 3000)
  $tcp.Close()
  $portInUse = $true
} catch {
  $portInUse = $false
}

if ($portInUse) {
  Write-Output "Next.js ya está activo en http://localhost:3000"
  exit 0
}

Write-Output "Iniciando Next.js en http://localhost:3000 ..."
if ($Background) {
  Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "npm.cmd run dev" -WorkingDirectory $RepoRoot -WindowStyle Hidden
  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    $probe = New-Object System.Net.Sockets.TcpClient
    try {
      $probe.Connect("127.0.0.1", 3000)
      $probe.Close()
      $ready = $true
      break
    } catch {
      # esperar
    }
  }
  if (-not $ready) {
    Write-Error "Next.js no respondió en el puerto 3000 dentro del tiempo esperado."
    exit 1
  }
  Write-Output "Servidor iniciado en segundo plano. Abrí http://localhost:3000"
} else {
  npm.cmd run dev
}
