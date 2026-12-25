param([switch]$NoBuild, [ValidateSet('Graph','Single')][string]$FrameMode = 'Graph', [switch]$CoordinatorReplica)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtimeRoot = Join-Path $taskRoot '.runtime'
$record = Join-Path $runtimeRoot 'processes.json'
New-Item -ItemType Directory -Force $runtimeRoot | Out-Null
if (Test-Path -LiteralPath $record) { throw '이미 실행 기록이 있다. tools/stop-local.ps1로 종료한 뒤 시작한다.' }
$taskPorts = @(25042,25043,25044,25045,25046,25047,25048)
if ($CoordinatorReplica) { $taskPorts += 25049 }
foreach ($taskPort in $taskPorts) {
    if (Get-NetTCPConnection -LocalPort $taskPort -State Listen -ErrorAction SilentlyContinue) { throw "개발 포트 $taskPort 를 다른 프로세스가 사용 중이다." }
}
if (-not $NoBuild) {
    Push-Location $taskRoot
    try { dotnet build SirupSaga.slnx --nologo; if ($LASTEXITCODE -ne 0) { throw 'build 실패다.' } }
    finally { Pop-Location }
}
$keyBytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($keyBytes); $rng.Dispose()
$savedEnvironment = @{}
$taskEnvironment = @{
    ASPNETCORE_ENVIRONMENT = 'Development'
    SirupSaga__ServiceKey = [Convert]::ToBase64String($keyBytes)
}
$processes = @()
try {
    foreach ($name in $taskEnvironment.Keys) {
        $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $taskEnvironment[$name], 'Process')
    }
    $entries = @(@{Name='World';Project='World';Port=25048;Options=@('--World:Id','coordinator-1','--World:PublicHttp','http://127.0.0.1:25048')})
    if ($CoordinatorReplica) {
        $entries += @{Name='WorldBackup';Project='World';Port=25049;Options=@('--World:Id','coordinator-2','--World:PublicHttp','http://127.0.0.1:25049')}
    }
    $entries += @(
        @{Name='NodeA';Project='GameNode';Port=25045;Options=@('--Distributed:Enabled','true','--Node:Id','node-a','--Node:Port','25044','--Node:HttpBase','http://127.0.0.1:25045','--Node:Channels:0','1','--Coordinator:BaseUrl','http://127.0.0.1:25048')}
        @{Name='NodeB';Project='GameNode';Port=25047;Options=@('--Distributed:Enabled','true','--Node:Id','node-b','--Node:Port','25046','--Node:HttpBase','http://127.0.0.1:25047','--Node:Channels:0','2','--Coordinator:BaseUrl','http://127.0.0.1:25048')}
        @{Name='Api';Project='Api';Port=25042;Options=@('--Coordinator:BaseUrl','http://127.0.0.1:25048')}
        @{Name='Gateway';Project='Gateway';Port=25043;Options=@('--Coordinator:BaseUrl','http://127.0.0.1:25048','--Node:Port','25044')}
    )
    foreach ($entry in $entries) {
        $dll = Join-Path $taskRoot "src/Server/SirupSaga.$($entry.Project)/bin/Debug/net10.0/SirupSaga.$($entry.Project).dll"
        $arguments = @('"' + $dll + '"','--urls',"http://127.0.0.1:$($entry.Port)",'--ContentCatalogRoot',('"' + (Join-Path $taskRoot 'content') + '"'),'--Frame:Mode',$FrameMode) + $entry.Options
        if ($CoordinatorReplica) { $arguments += @('--Coordinator:Replicas:0','http://127.0.0.1:25049') }
        $process = Start-Process -FilePath 'dotnet' -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeRoot "$($entry.Name).log") -RedirectStandardError (Join-Path $runtimeRoot "$($entry.Name).error.log")
        $processes += [pscustomobject]@{Name=$entry.Name;Pid=$process.Id;StartTime=$process.StartTime.ToUniversalTime().ToString('O');Dll=$dll;Port=$entry.Port}
        $processes | ConvertTo-Json | Set-Content -Encoding UTF8 $record
    }
    foreach ($entry in $processes) {
        $ready = $false
        for ($attempt=0; $attempt -lt 160; $attempt++) {
            if (-not (Get-Process -Id $entry.Pid -ErrorAction SilentlyContinue)) { throw "$($entry.Name) 프로세스가 종료됐다." }
            try {
                $result = Invoke-RestMethod "http://127.0.0.1:$($entry.Port)/health" -TimeoutSec 2
                if (($entry.Name -ne 'Gateway' -or $result.ready) -and -not $result.fatalError) { $ready=$true; break }
            } catch { }
            Start-Sleep -Milliseconds 250
        }
        if (-not $ready) { throw "$($entry.Name) 시작에 실패했다. .runtime의 오류 로그를 확인한다." }
    }
    $processes | Select-Object Name,Pid,Port | Format-Table -AutoSize
    Write-Output 'npm --prefix client run dev 후 월드·캐릭터·채널을 선택한다. 퇴장 저장 후 tools/stop-local.ps1로 종료한다.'
} catch {
    foreach ($entry in $processes) {
        $taskProcess = Get-Process -Id $entry.Pid -ErrorAction SilentlyContinue
        if ($taskProcess -and $taskProcess.ProcessName -eq 'dotnet' -and $taskProcess.StartTime.ToUniversalTime().ToString('O') -eq $entry.StartTime) {
            Stop-Process -Id $taskProcess.Id -Force -ErrorAction SilentlyContinue
            $taskProcess.WaitForExit(5000) | Out-Null
        }
    }
    Remove-Item -LiteralPath $record -ErrorAction SilentlyContinue
    throw
} finally {
    foreach ($name in $savedEnvironment.Keys) { [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process') }
    [Array]::Clear($keyBytes,0,$keyBytes.Length)
}
