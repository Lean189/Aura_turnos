<#
.SYNOPSIS
Detiene de forma segura la demostración local de Aura Turnos sin borrar datos ni volúmenes.
#>
param(
  [switch]$StopSupabase
)

$ErrorActionPreference = "Stop"

# 1. Detener únicamente el proceso escuchando en el puerto 3000 (Next.js)
$conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($conns) {
  $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($procId in $pids) {
    try {
      taskkill /PID $procId /T /F 2>$null | Out-Null
      Write-Output "Servidor Next.js detenido (PID $procId)."
    } catch {
      Write-Warning "No se pudo detener el proceso PID $procId."
    }
  }
} else {
  Write-Output "No había ningún servidor Next.js ejecutándose en el puerto 3000."
}

# 2. Opcionalmente detener Supabase local preservando volúmenes y datos
if ($StopSupabase) {
  $RepoRoot = Split-Path -Parent $PSScriptRoot
  Set-Location $RepoRoot
  npx.cmd supabase stop
  Write-Output "Supabase local detenido preservando datos y volúmenes."
}
