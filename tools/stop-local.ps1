$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$record = Join-Path $taskRoot '.runtime/processes.json'
if (-not (Test-Path -LiteralPath $record)) { Write-Output '실행 기록이 없다.'; return }
$entries = Get-Content -Raw -Encoding UTF8 $record | ConvertFrom-Json
foreach ($entry in $entries) {
    $process = Get-Process -Id $entry.Pid -ErrorAction SilentlyContinue
    if ($null -eq $process) { continue }
    $command = (Get-CimInstance Win32_Process -Filter "ProcessId = $($entry.Pid)").CommandLine
    if ($process.ProcessName -ne 'dotnet' -or $process.StartTime.ToUniversalTime().ToString('O') -ne $entry.StartTime -or -not $command.Contains($entry.Dll)) {
        throw "PID $($entry.Pid)의 시작 시각 또는 실행 경로가 기록과 다르다. 해당 프로세스는 종료하지 않는다."
    }
    Stop-Process -Id $entry.Pid
    $process.WaitForExit()
}
Remove-Item -LiteralPath $record
Write-Output '기록과 일치하는 로컬 서비스 프로세스를 종료했다.'
