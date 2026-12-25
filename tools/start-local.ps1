param([switch]$NoBuild, [ValidateSet('Graph','Single')][string]$FrameMode = 'Graph')
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtimeRoot = Join-Path $taskRoot '.runtime'
New-Item -ItemType Directory -Force $runtimeRoot | Out-Null
if (Test-Path (Join-Path $runtimeRoot 'processes.json')) { throw '이미 실행 기록이 있다. tools/stop-local.ps1로 종료한 뒤 시작한다.' }
foreach ($taskPort in @(25042,25043,25044,25045)) {
    if (Get-NetTCPConnection -LocalPort $taskPort -State Listen -ErrorAction SilentlyContinue) {
        throw "개발 포트 $taskPort 를 다른 프로세스가 사용 중이다. 기존 서비스를 종료한 뒤 시작한다."
    }
}
if (-not $NoBuild) {
    Push-Location $taskRoot
    try { dotnet build SirupSaga.slnx --nologo; if ($LASTEXITCODE -ne 0) { throw 'build 실패다.' } }
    finally { Pop-Location }
}
$keyBytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($keyBytes)
$rng.Dispose()
$oldEnvironment = $env:ASPNETCORE_ENVIRONMENT
$oldKey = $env:SirupSaga__ServiceKey
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:SirupSaga__ServiceKey = [Convert]::ToBase64String($keyBytes)
$processes = @()
try {
    foreach ($entry in @(@{Name='Api';Port=25042},@{Name='GameNode';Port=25045},@{Name='Gateway';Port=25043})) {
        $dll = Join-Path $taskRoot "src/Server/SirupSaga.$($entry.Name)/bin/Debug/net10.0/SirupSaga.$($entry.Name).dll"
        $arguments = @('"' + $dll + '"', '--urls', "http://127.0.0.1:$($entry.Port)", '--ContentCatalogRoot', ('"' + (Join-Path $taskRoot 'content') + '"'), '--Frame:Mode', $FrameMode)
        $process = Start-Process -FilePath 'dotnet' -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeRoot "$($entry.Name).log") -RedirectStandardError (Join-Path $runtimeRoot "$($entry.Name).error.log")
        $processes += [pscustomobject]@{Name=$entry.Name;Pid=$process.Id;StartTime=$process.StartTime.ToUniversalTime().ToString('O');Dll=$dll;Port=$entry.Port}
        $processes | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $runtimeRoot 'processes.json')
    }
    $processes | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $runtimeRoot 'processes.json')
    foreach ($entry in $processes) {
        $ready = $false
        for ($attempt = 0; $attempt -lt 40; $attempt++) {
            if ((Get-Process -Id $entry.Pid -ErrorAction SilentlyContinue) -eq $null) { throw "$($entry.Name) 프로세스가 종료되었다." }
            try { $result = Invoke-RestMethod "http://127.0.0.1:$($entry.Port)/health"; if ($entry.Name -ne 'Gateway' -or $result.ready) { $ready = $true; break } } catch { }
            Start-Sleep -Milliseconds 250
        }
        if (-not $ready) { throw "$($entry.Name) 시작에 실패했다. .runtime의 오류 로그를 확인한다." }
    }
    $processes | Select-Object Name,Pid,Port | Format-Table -AutoSize
    Write-Output '브라우저는 별도 터미널에서 npm --prefix client run dev를 실행한 뒤 http://127.0.0.1:25041으로 연다.'
}
catch {
    # 이 호출이 시작한 프로세스만 중단한다. 외부 서비스나 PID가 재사용된 프로세스는 건드리지 않는다.
    foreach ($entry in $processes) {
        $taskProcess = Get-Process -Id $entry.Pid -ErrorAction SilentlyContinue
        if ($taskProcess -and $taskProcess.ProcessName -eq 'dotnet' -and
            $taskProcess.StartTime.ToUniversalTime().ToString('O') -eq $entry.StartTime) {
            Stop-Process -Id $taskProcess.Id -Force -ErrorAction SilentlyContinue
            $taskProcess.WaitForExit(5000) | Out-Null
        }
    }
    Remove-Item -LiteralPath (Join-Path $runtimeRoot 'processes.json') -ErrorAction SilentlyContinue
    throw
}
finally { $env:ASPNETCORE_ENVIRONMENT = $oldEnvironment; $env:SirupSaga__ServiceKey = $oldKey; [Array]::Clear($keyBytes, 0, $keyBytes.Length) }
