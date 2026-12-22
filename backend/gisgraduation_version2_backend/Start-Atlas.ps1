# Windows 전용. 별도 PowerShell 프로세스에서 실행한다.
[CmdletBinding()]
param(
  [string]$PostgresBin = 'C:\Program Files\PostgreSQL\17\bin',
  [string]$JavaHome = 'C:\Program Files\Java\jdk-17',
  [switch]$Rebuild
)
$ErrorActionPreference = 'Stop'
$state = Join-Path $PSScriptRoot 'private\community'
$data = Join-Path $state 'pgdata'
$web = Join-Path $state 'site'
$front = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\fronteend\fronted'))
$jar = Join-Path $PSScriptRoot 'target\gisgraduation_version2_backend-0.0.1-SNAPSHOT.jar'
$pgctl = Join-Path $PostgresBin 'pg_ctl.exe'
$java = Join-Path $JavaHome 'bin\java.exe'
$env:JAVA_HOME = $JavaHome
$env:PGHOST = '127.0.0.1'
$env:PGPORT = '55487'
$env:PGUSER = 'atlas_owner'
$env:PGDATABASE = 'postgres'
$env:PGCLIENTENCODING = 'UTF8'
$env:PGCONNECT_TIMEOUT = '4'

function Assert-AtlasExit([string]$step) {
  if ($LASTEXITCODE -ne 0) { throw "Failed: $step ($LASTEXITCODE)" }
}
function New-AtlasCredential([string]$name) {
  $bytes = New-Object byte[] 32
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($bytes) } finally { $random.Dispose() }
  $secret = ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force
  ConvertFrom-SecureString $secret | Set-Content -LiteralPath "$state\$name.dpapi" -Encoding ASCII
}
function Get-AtlasCredential([string]$name) {
  $secret = Get-Content -LiteralPath "$state\$name.dpapi" | ConvertTo-SecureString
  return [Net.NetworkCredential]::new('', $secret).Password
}
if (!(Test-Path -LiteralPath $pgctl) -or !(Test-Path -LiteralPath $java)) {
  throw 'Set -PostgresBin and -JavaHome to your local installations.'
}
if ((Test-Path -LiteralPath "$data\postmaster.pid") -or (Get-NetTCPConnection -LocalPort 8092,55487 -State Listen -ErrorAction SilentlyContinue)) {
  throw 'Atlas is already running or port 8092/55487 is busy. Other processes are left untouched.'
}
New-Item -ItemType Directory -Path $state -Force | Out-Null
if ($Rebuild -or !(Test-Path -LiteralPath $jar) -or !(Test-Path -LiteralPath "$web\index.html")) {
  Push-Location -LiteralPath $PSScriptRoot
  try {
    & '.\mvnw.cmd' -B package
    Assert-AtlasExit 'Spring package'
  } finally { Pop-Location }
  Push-Location -LiteralPath $front
  try {
    if (!(Test-Path -LiteralPath 'node_modules\vite')) {
      & npm.cmd ci --ignore-scripts --no-fund
      Assert-AtlasExit 'npm ci'
    }
    $env:VITE_ATLAS_SPRING='same-origin'
    $env:VITE_ATLAS_SUPABASE_URL=''
    $env:VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY=''
    $env:PAGES_BASE=''
    & npm.cmd run build
    Assert-AtlasExit 'Vue build'
    New-Item -ItemType Directory -Path $web -Force | Out-Null
    Get-ChildItem -LiteralPath "$front\dist" | Copy-Item -Destination $web -Recurse -Force
  } finally { Pop-Location }
}
if (!(Test-Path -LiteralPath $data)) {
  if ((Test-Path -LiteralPath "$state\owner.dpapi") -or (Test-Path -LiteralPath "$state\app.dpapi")) {
    throw 'Existing local keys found without data. Check backup first.'
  }
  New-AtlasCredential 'owner'
  New-AtlasCredential 'app'
  $initial = Join-Path $state 'initial.tmp'
  try {
    [IO.File]::WriteAllText($initial,(Get-AtlasCredential 'owner'),[Text.UTF8Encoding]::new($false))
    & "$PostgresBin\initdb.exe" -A scram-sha-256 -U atlas_owner -D $data -E UTF8 --locale=C "--pwfile=$initial"
    Assert-AtlasExit 'private initdb'
  } finally {
    if (Test-Path -LiteralPath $initial) { Remove-Item -LiteralPath $initial -Force }
  }
}
if (!(Test-Path -LiteralPath "$data\PG_VERSION")) {throw 'Incomplete private DB folder'}
# Wait only for pg_ctl. The running database must not inherit PowerShell's output pipe.
$pgStart = Start-Process -FilePath $pgctl -WindowStyle Hidden -PassThru `
  -ArgumentList @('-D', ('"' + $data + '"'), '-l', ('"' + $state + '\postgres.log"'),
                  '-o', '"-p 55487 -h 127.0.0.1"', '-w', 'start')
if (!$pgStart.WaitForExit(75000) -or $pgStart.ExitCode -ne 0) {
  throw 'Check private/community/postgres.log for PostgreSQL startup errors.'
}
try {
  $env:PGPASSWORD = Get-AtlasCredential 'owner'
  $env:SPRING_DATASOURCE_PASSWORD = Get-AtlasCredential 'app'
  $initSql = @'
\set ON_ERROR_STOP on
begin;
\getenv app_password SPRING_DATASOURCE_PASSWORD
select not exists(select 1 from pg_roles where rolname='atlas_member_api') as new_role \gset
\if :new_role
create role atlas_member_api login password :'app_password';
\endif
\i src/main/resources/schema/community.sql
grant usage on schema atlas_spring to atlas_member_api;
grant select, insert on atlas_spring.tb_member to atlas_member_api;
grant select, insert, update on atlas_spring.tb_post to atlas_member_api;
grant usage on all sequences in schema atlas_spring to atlas_member_api;
commit;
'@
  Push-Location -LiteralPath $PSScriptRoot
  try {
    $initSql | & "$PostgresBin\psql.exe" -X -q -v ON_ERROR_STOP=1
    Assert-AtlasExit 'local account and tables'
  } finally { Pop-Location; $env:PGPASSWORD=$null }
  $env:SPRING_DATASOURCE_URL='jdbc:postgresql://127.0.0.1:55487/postgres'
  $env:SPRING_DATASOURCE_USERNAME='atlas_member_api'
  $env:APP_DB_SCHEMA='atlas_spring'
  $env:SERVER_ADDRESS='127.0.0.1'
  $env:SERVER_PORT='8092'
  $env:SESSION_COOKIE_SECURE='false'
  $env:SERVER_SERVLET_SESSION_COOKIE_NAME='ATLAS_LOCAL_SESSION'
  $env:SPRING_WEB_RESOURCES_STATIC_LOCATIONS=([uri]($web+'\')).AbsoluteUri
  Write-Output 'Atlas local address: http://127.0.0.1:8092/'
  & $java '-Datlas.local=community' -jar $jar
  # Stop-Atlas exits the dedicated Java process with code -1 on Windows.
  if ($LASTEXITCODE -ne -1) { Assert-AtlasExit 'Spring application' }
} finally {
  $env:PGPASSWORD=$null
  $env:SPRING_DATASOURCE_PASSWORD=$null
  & $pgctl -D $data -m fast -w stop
}
