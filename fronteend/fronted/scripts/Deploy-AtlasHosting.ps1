#requires -Version 7.0
# 새 PowerShell 프로세스에서 실행한다. -Publish 없이 실행하면 원격 변경 없이 사전 검사와 빌드만 한다.
[CmdletBinding()]
param([switch]$Publish, [switch]$HostingOnly, [string]$SupabaseCli, [string]$Gitleaks)

$ErrorActionPreference = 'Stop'
$project = 'shelter-atlas-jsb3182'
$ref = 'ftmeorpmpdjklymzvnha'
$env:SUPABASE_TELEMETRY_DISABLED = '1'
$env:CI = 'true'
$env:NO_UPDATE_NOTIFIER = '1'
function Invoke-AtlasSupabase {
  if ($SupabaseCli) { & $SupabaseCli @args }
  else { & npx.cmd --yes supabase@3.8.0 @args }
}
function Invoke-AtlasFirebase {
  & npx.cmd --yes --ignore-scripts --registry=https://registry.npmjs.org firebase-tools@16.0.1 @args
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
  $hosting = (Get-Content -LiteralPath 'firebase.json' -Raw | ConvertFrom-Json).hosting
  if ($hosting.site -cne $project -or $hosting.public -cne 'dist') { throw '호스팅 설정을 확인하세요.' }
  $target = @(Invoke-AtlasSupabase projects list -o json | ConvertFrom-Json |
    Where-Object { $_.id -ceq $ref -and $_.name -ceq 'shelter-atlas' -and $_.status -eq 'ACTIVE_HEALTHY' })
  if ($LASTEXITCODE -or $target.Count -ne 1) { throw 'shelter-atlas 프로젝트 상태를 확인하세요.' }

  $env:ATLAS_HOSTING_ORIGIN = "https://$project.web.app"
  $env:VITE_ATLAS_DATA_URL = node scripts/map-storage.mjs url
  if ($LASTEXITCODE -or !$env:VITE_ATLAS_DATA_URL) { throw '공개 자료 경로를 확인하세요.' }
  $env:PAGES_BASE = '/'
  $env:VITE_ATLAS_VWORLD = 'true'
  $env:VITE_ATLAS_SUPABASE_URL = "https://$ref.supabase.co"
  $public = @(Invoke-AtlasSupabase projects api-keys --remote=$ref -o json | ConvertFrom-Json |
    Where-Object { $_.api_key -cmatch '^sb_publishable_[a-zA-Z0-9_-]{20,}$' } | Select-Object -ExpandProperty api_key)
  if ($LASTEXITCODE -or $public.Count -ne 1) { throw '배포용 공개 키를 확인하세요.' }
  $env:VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY = $public[0]

  if (!(Test-Path -LiteralPath 'public/data/cheonan.json')) {
    python ../../python/webgis/cheonan.py
    if ($LASTEXITCODE) { throw '천안시 법정구역 자료 생성 실패' }
  }
  $env:ATLAS_REQUIRE_BOUNDARIES = '1'
  node --check scripts/check-release.mjs
  if ($LASTEXITCODE) { throw '공개 검증 스크립트 구문 확인 실패' }
  npm.cmd test | Select-Object -Last 10
  if ($LASTEXITCODE) { throw '프론트엔드 검사 실패' }
  node scripts/check-community.mjs
  if ($LASTEXITCODE) { throw 'Supabase 연결 검사 실패' }
  npm.cmd run build | Select-Object -Last 12
  if ($LASTEXITCODE) { throw '배포본 검사 실패' }

  node scripts/map-storage.mjs check
  if ($LASTEXITCODE) { throw '공개 공간 자료 구성 오류' }

  if ($Gitleaks) {
    $report = & $Gitleaks dir dist --no-banner --no-color --report-format json --report-path - 2>$null
    if ($LASTEXITCODE -gt 1) { throw '비밀값 검사 실행 실패' }
    $hits = @($report | ConvertFrom-Json | Where-Object { $_.RuleID })
    if ($LASTEXITCODE -and !$hits.Count) { throw '비밀값 검사 결과를 읽을 수 없습니다.' }
    foreach ($hit in $hits) {
      if ($hit.RuleID -ceq 'generic-api-key') {
        if ($hit.Secret -ceq $public[0] -and $hit.Match -cmatch 'VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY') { continue }
        # OpenLayers TextBuilder.drawChars_가 메인 번들에도 들어간다. 캔버스 키 세 개와
        # 다음 메서드 호출을 원본·압축본에서 모두 확인하고 해당 구문만 허용한다.
        if ($hit.File -cmatch '(?:^|[\\/])assets[\\/]index-[a-zA-Z0-9_-]+\.js$' -and
            $hit.Secret -cmatch '^[a-z]=this\.fillKey_$' -and
            $hit.Match -ceq ('this.textKey_,' + $hit.Secret + ';')) {
          $builder = Get-Content -Raw -LiteralPath 'node_modules/ol/render/canvas/TextBuilder.js'
          $bundle = Get-Content -Raw -LiteralPath $hit.File
          $syntax = 'this\.strokeKey_,[a-z]=' + [regex]::Escape($hit.Match) + 'this\.saveTextStates_\(\);'
          if ($builder -cmatch 'const strokeKey = this\.strokeKey_;\s+const textKey = this\.textKey_;\s+const fillKey = this\.fillKey_;\s+this\.saveTextStates_\(\);' -and
              $bundle -cmatch $syntax) { continue }
        }
        # OpenLayers가 제공하는 작업자 코드의 캔버스 채우기 스타일 대입문만 원본과 대조한다.
        if ($hit.File -cmatch '(?:^|[\\/])assets[\\/]textOverlay-[a-zA-Z0-9_-]+\.js$' -and
            $hit.Secret -cmatch '^[a-z]=this\.fillKey_$' -and
            $hit.Match -ceq ('this.textKey_,' + $hit.Secret + ';') -and
            (Get-Content -Raw -LiteralPath 'node_modules/ol/worker/textOverlay.js').Contains($hit.Match)) { continue }
      }
      throw '배포 결과물에 공개 허용값 이외의 의심 문자열이 있습니다.'
    }
    Write-Output '배포본 비밀값 검사 완료'
  }

  if ($Publish -and $HostingOnly) {
    node scripts/map-storage.mjs verify
    if ($LASTEXITCODE) { throw 'Supabase 공개 지도 자료 대조 실패' }
  } elseif ($Publish) {
    # 서버 키는 검증된 자료만 올리는 별도 프로세스의 표준 입력으로 전달한다.
    # Vite 환경 변수, 로그, 명령행 인자 및 로컬 설정 파일에는 기록하지 않는다.
    try {
      $keys = @(Invoke-AtlasSupabase projects api-keys --remote=$ref -o json | ConvertFrom-Json)
      if ($LASTEXITCODE) { throw '배포 권한 조회 실패' }
      $secret = @($keys | Where-Object { $_.api_key -cmatch '^sb_secret_[a-zA-Z0-9_-]{20,}$' } | Select-Object -ExpandProperty api_key)
      if (!$secret.Count) {
        $secret = @($keys | Where-Object { $_.name -ceq 'service_role' -and $_.api_key -cmatch '^eyJ' } | Select-Object -ExpandProperty api_key)
      }
      if ($secret.Count -ne 1) { throw 'Storage 배포 권한을 확인하세요.' }
      $secret[0] | node scripts/map-storage.mjs publish
      if ($LASTEXITCODE) { throw 'Storage 배포 또는 공개 자료 대조 실패' }
    } finally {
      $keys = $secret = $null
    }
  }
  if ($Publish) {
    Invoke-AtlasFirebase deploy --config firebase.json --project $project --only hosting --non-interactive
    if ($LASTEXITCODE) { throw 'Firebase Hosting 배포 실패' }
    Write-Output $env:ATLAS_HOSTING_ORIGIN
    node scripts/check-release.mjs --dist
    if ($LASTEXITCODE) { throw '호스팅 게시 완료 후 공개 검증 실패. scripts/check-release.mjs로 다시 확인하세요.' }
  }
} finally {
  Pop-Location
}
