#requires -Version 7.2
# 본인 소유의 새 외부 메일함에서만 사용한다. 실행 중에 인증 메일의 링크를 직접 연다.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
if ($env:CI -or [Console]::IsInputRedirected) { throw '대화형 터미널에서 실행하세요.' }
$repo = 'jsb3182/gis3dproject_version2_nsu_graduation'
$url = gh variable get ATLAS_SUPABASE_URL --repo $repo
if ($LASTEXITCODE -ne 0 -or $url -cne 'https://ftmeorpmpdjklymzvnha.supabase.co') { throw '대상 프로젝트 불일치' }
$publishable = gh variable get ATLAS_SUPABASE_PUBLISHABLE_KEY --repo $repo
if ($LASTEXITCODE -ne 0 -or $publishable -cnotmatch '^sb_publishable_[\w-]{20,}$') { throw '공개 키 확인 필요' }

$node = Get-Command node -CommandType Application | Select-Object -First 1
$start = [Diagnostics.ProcessStartInfo]::new($node.Source)
$start.WorkingDirectory = (Resolve-Path "$PSScriptRoot/../fronteend/fronted").Path
$start.ArgumentList.Add('scripts/check-external-member.mjs')
$start.ArgumentList.Add('--interactive')
$start.Environment['ATLAS_TEST_PUBLIC'] = $publishable
$start.UseShellExecute = $false
$start.RedirectStandardInput = $start.RedirectStandardOutput = $true
$start.StandardInputEncoding = $start.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
Write-Host 'shelter-atlas 운영 서버에 새 계정을 만들고 인증 메일 1건을 요청합니다.'
Write-Host '수신 확인 후 공개 게시판에 점검 글 1개를 작성·수정·삭제합니다. 가입한 계정은 유지됩니다.'
if ((Read-Host '진행하려면 가입 입력') -cne '가입') { throw '취소됨' }
$address = (Read-Host '프로젝트 팀에 속하지 않는 본인 소유의 새 메일 주소' -MaskInput).Trim()
$secret = Read-Host '이 계정용 새 비밀번호 (10자 이상, 72바이트 이하)' -AsSecureString
try {
    $proc = [Diagnostics.Process]::Start($start)
    $proc.StandardInput.WriteLine((@{
        account = $address
        password = [Net.NetworkCredential]::new('', $secret).Password
    } | ConvertTo-Json -Compress))
    $secret.Dispose()
    while ($null -ne ($line = $proc.StandardOutput.ReadLine())) {
        if ($line -ceq 'WAIT_FOR_CONFIRMATION') {
            $answer = Read-Host '메일 링크에서 대피지도로 돌아온 후 인증완료 입력 (링크나 코드는 입력하지 마세요)'
            if ($answer -ceq '인증완료') { $proc.StandardInput.WriteLine('confirmed') }
            $proc.StandardInput.Close()
        } else { Write-Host $line }
    }
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0) { throw '점검이 중단됐습니다. 메일을 자동으로 다시 보내지 않습니다.' }
} finally {
    $secret.Dispose()
    if ($proc) {
        $proc.StandardInput.Close()
        $proc.Dispose()
    }
}
