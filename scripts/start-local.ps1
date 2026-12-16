$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
node server/scripts/check-db.js
if ($LASTEXITCODE -ne 0) { throw 'Confira PostgreSQL e .env em docs/PLATAFORMA_LOCAL.md' }
npm --prefix server run prisma -- migrate status
if ($LASTEXITCODE -ne 0) { throw 'Revise as migrations antes de iniciar.' }
$api = Start-Process -FilePath node -ArgumentList 'server/src/index.js' -PassThru -WindowStyle Hidden
try {
  Start-Sleep -Seconds 2
  if ($api.HasExited) { throw 'API indisponível. Confira npm run dev:api.' }
  npm run dev -- --host 127.0.0.1 --strictPort
} finally {
  if (!$api.HasExited) { Stop-Process -InputObject $api }
}
