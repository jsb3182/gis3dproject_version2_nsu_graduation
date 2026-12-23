#requires -Version 7.2
# Windows에서만 실행한다. 프로젝트 선택·SMTP 호스트는 외부 입력으로 변경할 수 없다.
[CmdletBinding()]
param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$ref = 'ftmeorpmpdjklymzvnha'
$root = Join-Path $PSScriptRoot 'smtp'
$version = '3.8.0'
$loginHere = $false

# SMTP 키를 읽기 전에 패키지 설치를 끝낸다. 이후에는 공식 실행 파일만 사용한다.
$shim = npx.cmd --yes "--package=supabase@$version" -- where.exe supabase |
    Where-Object { $_ -match '\\node_modules\\\.bin\\supabase\.cmd$' } | Select-Object -First 1
if (!$shim) { throw '공식 Supabase CLI 경로를 확인할 수 없습니다.' }
$cli = Join-Path (Split-Path (Split-Path $shim)) '@supabase/cli-windows-x64/bin/supabase.exe'
if (!(Test-Path -LiteralPath $cli -PathType Leaf) -or (& $cli --version) -ne $version) {
    throw 'Windows x64용 공식 CLI 버전이 올바르지 않습니다.'
}

function Get-AtlasProjects {
    $json = & $cli projects list --output json 2>$null
    if ($LASTEXITCODE -ne 0) { return }
    return ($json | ConvertFrom-Json)
}
function Read-AtlasEmail([string] $Prompt) {
    $value = (Read-Host -Prompt $Prompt -MaskInput).Trim()
    if ($value -notmatch '^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$') { throw '이메일 주소를 확인해 주세요.' }
    return $value
}
function Invoke-AtlasMailConfig([string] $Action) {
    # 키는 이 자식 프로세스의 환경에만 넣는다. 명령 인자, 파일, GitHub 변수에 보관하지 않는다.
    $start = [Diagnostics.ProcessStartInfo]::new($cli)
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    foreach ($arg in @('config', $Action, "--remote=$ref", '--workdir', $root, '--output', 'json')) {
        $start.ArgumentList.Add($arg)
    }
    if ($Action -eq 'push') { $start.ArgumentList.Add('--yes') }
    $start.Environment['ATLAS_SMTP_LOGIN'] = $smtpLogin
    $start.Environment['ATLAS_VERIFIED_SENDER'] = $sender
    $start.Environment['ATLAS_SMTP_KEY'] = [Net.NetworkCredential]::new('', $key).Password
    $proc = [Diagnostics.Process]::Start($start)
    $start.Environment.Remove('ATLAS_SMTP_KEY') | Out-Null
    try {
        # 변경 요약에는 발신자 정보가 들어갈 수 있으므로 원문을 출력하지 않는다.
        $out = $proc.StandardOutput.ReadToEndAsync()
        $err = $proc.StandardError.ReadToEndAsync()
        $proc.WaitForExit()
        $out.GetAwaiter().GetResult() | Out-Null
        $err.GetAwaiter().GetResult() | Out-Null
        if ($proc.ExitCode -ne 0) { throw "SMTP 설정 $Action 실패. 프로젝트 권한과 발신자 설정을 확인해 주세요." }
    } finally { $proc.Dispose() }
}

try {
    $projects = @(Get-AtlasProjects)
    if (!$projects.Count -and $Apply) {
        & $cli login --name shelter-atlas-mail
        if ($LASTEXITCODE -ne 0) { throw 'Supabase 브라우저 로그인이 필요합니다.' }
        $loginHere = $true
        $projects = @(Get-AtlasProjects)
    }
    if (!$projects.Count) { throw 'Supabase에 로그인한 뒤 다시 확인하세요.' }
    $p = @($projects | Where-Object { $_.id -ceq $ref })
    if ($p.Count -ne 1 -or $p[0].name -cne 'shelter-atlas' -or
        $p[0].organization_id -cne 'gzvckrdgdbghdzxgywqv' -or
        $p[0].region -cne 'ap-northeast-2' -or $p[0].status -cne 'ACTIVE_HEALTHY') {
        throw '전용 프로젝트 검사가 실패했습니다. 원격 설정을 변경하지 않습니다.'
    }
    Write-Host 'shelter-atlas 서울 리전을 확인했습니다.'
    if (!$Apply) { return }
    $sender = Read-AtlasEmail 'Brevo에서 인증을 마친 발신 이메일'
    if ($sender -match '@smtp-brevo\.com$') { throw 'SMTP 로그인 주소를 발신자 주소에 사용할 수 없습니다.' }
    $smtpLogin = Read-AtlasEmail 'Brevo SMTP 로그인 이메일'
    $key = Read-Host 'Brevo SMTP 키 (API 키 제외)' -AsSecureString
    if (!$key.Length) { throw 'SMTP 키가 비었습니다.' }
    Invoke-AtlasMailConfig 'diff'
    Invoke-AtlasMailConfig 'push'
    Write-Host 'SMTP 설정 전송을 완료했습니다. 외부 메일함에서 실제 수신과 인증 후 로그인을 확인하세요.'
} finally {
    if ($key) { $key.Dispose() }
    if ($loginHere) {
        & $cli logout --yes
        if ($LASTEXITCODE -ne 0) { Write-Warning 'CLI 로그아웃 여부를 확인해 주세요.' }
    }
}
