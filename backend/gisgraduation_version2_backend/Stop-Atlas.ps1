# 현재 폴더의 Start-Atlas.ps1에서 시작한 프로그램만 종료한다.
[CmdletBinding()]
param([string]$PostgresBin = 'C:\Program Files\PostgreSQL\17\bin')
$ErrorActionPreference = 'Stop'
$data = Join-Path $PSScriptRoot 'private\community\pgdata'
$jar = Join-Path $PSScriptRoot 'target\gisgraduation_version2_backend-0.0.1-SNAPSHOT.jar'
$pgctl = Join-Path $PostgresBin 'pg_ctl.exe'
$instances = @(Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object {
  $_.CommandLine -and $_.CommandLine.Contains('-Datlas.local=community -jar ') -and
    $_.CommandLine.TrimEnd().TrimEnd('"').EndsWith($jar, [StringComparison]::OrdinalIgnoreCase)
})
if ($instances.Count -gt 1) { throw 'Multiple Atlas instances. Stop from the original terminal.' }
if ($instances.Count -eq 1) {
  $process = Get-Process -Id $instances[0].ProcessId
  if ($process.Name -ne 'java' -or [Math]::Abs(($process.StartTime - $instances[0].CreationDate).TotalSeconds) -gt 1) {
    throw 'Atlas process changed. Run Stop-Atlas again.'
  }
  $process.Kill()
  if (!$process.WaitForExit(15000)) { throw 'Spring did not exit.' }
  # Start-Atlas의 finally 블록이 PostgreSQL을 내릴 때까지 기다린다.
  for ($i = 0; $i -lt 60 -and (Test-Path -LiteralPath "$data\postmaster.pid"); $i++) {
    Start-Sleep -Milliseconds 250
  }
}
if (Test-Path -LiteralPath "$data\postmaster.pid") {
  if (Get-NetTCPConnection -LocalPort 8092 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 8092 is still active. PostgreSQL has not been stopped.'
  }
  & $pgctl -D $data -m fast -w stop
  if ($LASTEXITCODE -ne 0) { throw 'Check the Atlas database log.' }
}
Write-Output 'Atlas local server stopped.'
