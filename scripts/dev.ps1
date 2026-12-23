param([switch]$SetupOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$local = Join-Path $root '.local'
$db = Join-Path $local 'mongo'
function Test-ListeningPort([int]$port) {
    $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    return $port -in $listeners.Port
}

function Test-SportivaReady([string]$baseUrl) {
    try {
        $health = Invoke-RestMethod "$baseUrl/health/ready" -TimeoutSec 3
        return $health.status -eq 'ready'
    } catch {
        return $false
    }
}

if (-not $SetupOnly -and (Test-SportivaReady 'http://127.0.0.1:8000') -and
    (Test-Path -LiteralPath (Join-Path $root 'apps/web/node_modules/.bin/next.cmd'))) {
    try {
        $homePage = Invoke-WebRequest 'http://localhost:3000/' -UseBasicParsing -TimeoutSec 10
        if ($homePage.StatusCode -eq 200 -and $homePage.Content -match 'manifest.webmanifest') {
            Write-Host 'Sportiva is already running at http://localhost:3000.'
            return
        }
    } catch {
        # Continue startup if the frontend is not serving the app.
    }
}
New-Item -ItemType Directory -Force -Path $db | Out-Null
if (-not (Test-Path -LiteralPath (Join-Path $root '.env'))) {
    $secret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $seedPassword = [guid]::NewGuid().ToString('N')
    Get-Content -LiteralPath (Join-Path $root '.env.example') |
        ForEach-Object { $_ -replace '^JWT_SECRET=$', "JWT_SECRET=$secret" -replace '^SEED_PASSWORD=$', "SEED_PASSWORD=$seedPassword" } |
        Set-Content -LiteralPath (Join-Path $root '.env') -Encoding ascii
}
if (-not (Test-ListeningPort 27028)) {
    $mongoCommand = Get-Command mongod.exe -ErrorAction SilentlyContinue
    $mongo = if ($mongoCommand) { $mongoCommand.Source } else {
        Get-ChildItem 'C:/Program Files/MongoDB/Server/*/bin/mongod.exe' | Sort-Object FullName -Descending |
            Select-Object -First 1 -ExpandProperty FullName
    }
    if (!$mongo) { throw 'Install MongoDB 8.x or use Docker Compose.' }
    $mongoLog = Join-Path $local 'mongo.log'
    Start-Process -FilePath $mongo -ArgumentList "--port 27028 --bind_ip 127.0.0.1 --replSet rs0 --dbpath `"$db`" --logpath `"$mongoLog`"" -WindowStyle Hidden
}
if (-not (Test-ListeningPort 6379)) {
    throw 'Start your local Redis service or use Docker Compose.'
}
Push-Location (Join-Path $root 'backend')
try {
    uv sync --locked
    if ($LASTEXITCODE) { throw 'Python dependency setup failed.' }
    uv run --locked python (Join-Path $PSScriptRoot 'init_local_mongo.py')
    if ($LASTEXITCODE) { throw 'MongoDB initialization failed.' }
} finally { Pop-Location }
if ($SetupOnly) { return }
$node22 = Get-ChildItem -LiteralPath $local -Directory -Filter 'node-v22*-win-x64' |
    Sort-Object Name -Descending | Select-Object -First 1
if ($node22 -and (Test-Path -LiteralPath (Join-Path $node22.FullName 'node.exe'))) {
    $env:Path = "$($node22.FullName);$env:Path"
}
$nodeVersionText = & node --version
$nodeVersion = $null
if ($LASTEXITCODE -or -not [version]::TryParse(($nodeVersionText -replace '^v', ''), [ref]$nodeVersion) -or
    ($nodeVersion.Major -lt 24 -and ($nodeVersion.Major -ne 22 -or $nodeVersion.Minor -lt 13))) {
    throw 'Use Node.js 22.13+ or 24+, or put a supported portable Node.js 22 Windows x64 distribution under .local.'
}
$uv = (Get-Command uv).Source
$npm = (Get-Command npm.cmd).Source
$backend = Join-Path $root 'backend'
$web = Join-Path $root 'apps/web'
if (Test-ListeningPort 3000) {
    throw 'Port 3000 is already in use. Stop the old frontend before reinstalling dependencies or restarting Sportiva.'
}
Push-Location $web
try {
    if (-not (Test-Path -LiteralPath 'node_modules/.bin/next.cmd')) {
        & $npm ci
        if ($LASTEXITCODE) { throw 'Frontend dependency setup failed.' }
    }
} finally { Pop-Location }
if (-not (Test-SportivaReady 'http://127.0.0.1:8000')) {
    if (Test-ListeningPort 8000) {
        throw 'Port 8000 is in use and the API is not ready. Stop the old backend before restarting Sportiva.'
    }
    Start-Process -FilePath $uv -WorkingDirectory $backend -ArgumentList 'run --locked uvicorn app.main:app --reload --reload-dir app --host 127.0.0.1 --port 8000' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $local 'api.log') -RedirectStandardError (Join-Path $local 'api-error.log')
    Start-Process -FilePath $uv -WorkingDirectory $backend -ArgumentList 'run --locked celery -A app.workers.tasks worker --pool solo --without-mingle --without-gossip --loglevel WARNING' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $local 'worker.log') -RedirectStandardError (Join-Path $local 'worker-error.log')
    Start-Process -FilePath $uv -WorkingDirectory $backend -ArgumentList "run --locked celery -A app.workers.tasks beat --schedule `"$(Join-Path $local 'celerybeat-schedule')`" --loglevel WARNING" -WindowStyle Hidden -RedirectStandardOutput (Join-Path $local 'beat.log') -RedirectStandardError (Join-Path $local 'beat-error.log')
}
Start-Process -FilePath $npm -WorkingDirectory $web -ArgumentList 'run dev -- --port 3000' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $local 'web.log') -RedirectStandardError (Join-Path $local 'web-error.log')
Write-Host 'Sportiva is starting at http://localhost:3000. Logs are in .local.'
