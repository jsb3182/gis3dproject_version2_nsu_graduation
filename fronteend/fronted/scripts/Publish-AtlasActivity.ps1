#requires -Version 7.0
# 기존 공개 자료를 덮어쓰지 않고 새 버전의 집계 1건만 추가한다.
[CmdletBinding()]
param([switch]$Publish, [switch]$Disaster)
$ErrorActionPreference = 'Stop'
$ref = 'ftmeorpmpdjklymzvnha'
$env:SUPABASE_TELEMETRY_DISABLED = '1'
$env:CI = 'true'
$scriptFile = if ($Disaster) { 'scripts/publish-disaster.mjs' } else { 'scripts/publish-activity.mjs' }
Push-Location (Join-Path $PSScriptRoot '..')
try {
  node $scriptFile check
  if ($LASTEXITCODE) { throw '집계본 확인 실패' }
  if (!$Publish) { return }
  $target = @(npx.cmd --yes supabase@3.8.0 projects list -o json | ConvertFrom-Json |
    Where-Object { $_.id -ceq $ref -and $_.name -ceq 'shelter-atlas' -and $_.status -eq 'ACTIVE_HEALTHY' })
  if ($LASTEXITCODE -or $target.Count -ne 1) { throw 'shelter-atlas 프로젝트 연결을 확인하세요.' }
  $keys = @(npx.cmd --yes supabase@3.8.0 projects api-keys --remote=$ref -o json | ConvertFrom-Json)
  if ($LASTEXITCODE) { throw 'Storage 권한 조회 실패' }
  $secret = @($keys | Where-Object { $_.api_key -cmatch '^sb_secret_[a-zA-Z0-9_-]{20,}$' } | Select-Object -ExpandProperty api_key)
  if (!$secret.Count) {
    $secret = @($keys | Where-Object { $_.name -ceq 'service_role' -and $_.api_key -cmatch '^eyJ' } | Select-Object -ExpandProperty api_key)
  }
  if ($secret.Count -ne 1) { throw 'Storage 권한을 확인하세요.' }
  $secret[0] | node $scriptFile publish
  if ($LASTEXITCODE) { throw '공개 집계본 확인 실패' }
} finally {
  $keys = $secret = $null
  Pop-Location
}
