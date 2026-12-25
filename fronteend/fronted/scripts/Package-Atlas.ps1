#Requires -Version 7.0
# 검증된 dist만 ZIP으로 묶는다. 소스, 작업 폴더, 인증 설정은 패키징하지 않는다.
[CmdletBinding()]
param([string]$Gitleaks = 'gitleaks')

$ErrorActionPreference = 'Stop'
$frontend = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$root = (Resolve-Path (Join-Path $frontend '../..')).Path
$dist = Join-Path $frontend 'dist'
Push-Location $frontend
try {
  node scripts/check-build.mjs
  if ($LASTEXITCODE) { throw '웹 빌드 검증에 실패했습니다.' }
  $entries = @(Get-ChildItem -LiteralPath $dist -Force -Recurse)
  $files = @($entries | Where-Object { !$_.PSIsContainer })
  if ($entries | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) { throw '링크 파일은 배포하지 않습니다.' }
  foreach ($file in $files) {
    $path = [IO.Path]::GetRelativePath($dist,$file.FullName).Replace('\','/')
    if ($path -cnotmatch '^(index\.html|logo\.png|nsu2\.svg|shelter\.svg|favicon\.ico|(?:assets|icons|cesium)/[a-zA-Z0-9_./@-]+\.(?:css|js|wasm|gif|woff2|png|svg|jpg|xml|json)|data/(?:cheonan\.json|shelters\.json|simulation\.json|road-routes\.json|WMTSCapabilities\.xml|network/\d+/\d+/\d+\.png))$') {
      throw "예상하지 않은 배포 파일입니다. $path"
    }
  }
  $report = & $Gitleaks dir dist --no-banner --no-color --report-format json --report-path - 2>$null
  $code = $LASTEXITCODE
  if ($code -gt 1) { throw '배포 파일 비밀값 검사에 실패했습니다.' }
  $hits = @($report | ConvertFrom-Json | Where-Object { $_.RuleID })
  if ($code -and !$hits.Count) { throw '비밀값 검사 결과를 확인할 수 없습니다.' }
  foreach ($hit in $hits) {
    if ($hit.RuleID -ceq 'generic-api-key') {
      if ($hit.Secret -cmatch '^sb_publishable_[a-zA-Z0-9_-]{20,}$' -and $hit.Match -cmatch 'VITE_ATLAS_SUPABASE_PUBLISHABLE_KEY') { continue }
      if ($hit.File -cmatch '(?:^|[\\/])assets[\\/]textOverlay-[a-zA-Z0-9_-]+\.js$' -and
          $hit.Secret -cmatch '^[a-z]=this\.fillKey_$' -and
          $hit.Match -ceq ('this.textKey_,' + $hit.Secret + ';') -and
          (Get-Content -Raw -LiteralPath 'node_modules/ol/worker/textOverlay.js').Contains($hit.Match)) { continue }
    }
    throw '공개 대상이 아닌 문자열을 찾았습니다.'
  }

  $output = Join-Path $root '.tmp/atlas-packages'
  [IO.Directory]::CreateDirectory($output) | Out-Null
  $archive = Join-Path $output ('shelter-atlas-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.zip')
  $zip = [IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($file in $files) {
      $path = 'site/' + [IO.Path]::GetRelativePath($dist,$file.FullName).Replace('\','/')
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$path,[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
    $readme = [IO.StreamWriter]::new($zip.CreateEntry('README.txt').Open(),[Text.Encoding]::UTF8)
    try {
      $readme.WriteLine('대피지도 | 천안시 유동인구와 도로 대피 분석')
      $readme.WriteLine('압축을 푼 폴더에서 Python 3가 설치된 터미널로 아래 명령을 실행하세요.')
      $readme.WriteLine('python -m http.server 5397 --bind 127.0.0.1 --directory site')
      $readme.WriteLine('브라우저에서 http://127.0.0.1:5397/#hourly 를 여세요. 종료하려면 터미널에서 Ctrl+C를 누르세요.')
      $readme.WriteLine('같은 포트를 이미 사용 중이면 5397 대신 4173을 사용하세요.')
      $readme.WriteLine('인터넷 연결이 필요합니다. Supabase에서 관측 집계를 확인하며 자료가 없을 때에는 격자 수와 도로만 표시합니다.')
      $readme.WriteLine('별도 시뮬레이션 메뉴는 연구용 모의 수요입니다. 실제 재난 시 관계기관의 안내를 따르세요.')
    } finally { $readme.Dispose() }
  } finally { $zip.Dispose() }
  $zip = [IO.Compression.ZipFile]::OpenRead($archive)
  try {
    if ($zip.Entries.Count -ne $files.Count + 1 -or !$zip.GetEntry('site/index.html')) { throw '패키지 구성 오류' }
    "$($zip.Entries.Count) files, $((Get-Item -LiteralPath $archive).Length) bytes"
  } finally { $zip.Dispose() }
  $archive
} finally { Pop-Location }
