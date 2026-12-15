$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
if (!(Test-Path -LiteralPath '.env.development.local')) {
  throw 'Consulte docs/PLATAFORMA_LOCAL.md para configurar o Supabase local.'
}
$localUrl = Get-Content -LiteralPath '.env.development.local' | Where-Object { $_ -match '^VITE_SUPABASE_URL=' }
if ($localUrl -ne 'VITE_SUPABASE_URL=http://127.0.0.1:55421' -or $env:VITE_SUPABASE_URL) {
  throw 'Confira a URL local e as variaveis herdadas antes de iniciar.'
}
foreach ($service in @('db','auth','rest','kong','inbucket')) {
  $name = "supabase_${service}_agendalec-local"
  $state = docker inspect --format '{{.State.Running}}' $name
  if ($LASTEXITCODE -ne 0) { throw "Docker Desktop ou servico indisponivel: $name" }
  if ($state -ne 'true') {
    docker start $name
    if ($LASTEXITCODE -ne 0) { throw "Falha ao iniciar $name" }
  }
}
$ready = $false
try {
    $status = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5173/src/lib/supabase.ts' -TimeoutSec 2
    if ($status.Content.Contains('127.0.0.1:55421')) { $ready = $true }
} catch { }
if ($ready) {
  Write-Output 'AgendaLec local em http://127.0.0.1:5173/login'
} else {
  npm.cmd run dev -- --host 127.0.0.1 --strictPort
}
