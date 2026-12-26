# 실습용 SQLite DB(.runtime/sirupsaga-p02.sqlite)만 지우고 마이그레이션을 다시 적용해 같은 출발 상태를 만든다.
# 다른 DB를 가리키는 환경 변수가 있거나 서비스가 떠 있으면 아무것도 지우지 않는다.
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtimeRoot = Join-Path $taskRoot '.runtime'
if ($env:Database__Provider -or $env:Database__ConnectionString) {
    throw 'Database__Provider 또는 Database__ConnectionString 환경 변수가 설정돼 있다. 실습 DB만 초기화하므로 두 변수를 지운 새 창에서 실행한다.'
}
if (Test-Path -LiteralPath (Join-Path $runtimeRoot 'processes.json')) { throw '실행 기록이 있다. tools/stop-local.ps1로 종료한 뒤 초기화한다.' }
foreach ($taskPort in @(25042,25043,25044,25045,25046,25047,25048)) {
    if (Get-NetTCPConnection -LocalPort $taskPort -State Listen -ErrorAction SilentlyContinue) {
        throw "개발 포트 $taskPort 를 사용하는 프로세스가 있다. DB를 쓰는 서비스를 종료한 뒤 초기화한다."
    }
}
$api = Join-Path $taskRoot 'src/Server/SirupSaga.Api/bin/Debug/net11.0/SirupSaga.Api.dll'
if (-not (Test-Path -LiteralPath $api)) { throw '빌드 결과가 없다. 먼저 dotnet build SirupSaga.slnx를 실행한다.' }
$database = Join-Path $runtimeRoot 'sirupsaga-p02.sqlite'
foreach ($file in @($database, "$database-wal", "$database-shm")) {
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
}
Push-Location $taskRoot
try {
    dotnet $api --migrate --ContentCatalogRoot (Join-Path $taskRoot 'content')
    if ($LASTEXITCODE -ne 0) { throw '마이그레이션이 실패했다. 위 오류를 확인한다.' }
}
finally { Pop-Location }
Write-Output "실습 DB를 초기화했다: $database"
