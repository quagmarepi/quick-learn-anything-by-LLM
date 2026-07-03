Set-StrictMode -Version Latest

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$app = Join-Path $root "app"
$port = 1234
$existing = netstat -ano |
  Select-String -Pattern "127\.0\.0\.1:$port\s+.*LISTENING\s+(\d+)" |
  Select-Object -First 1

if ($existing) {
  $processId = $existing.Matches[0].Groups[1].Value
  Write-Host "Learning app is already running at http://127.0.0.1:$port/learn"
  Write-Host "Port $port is owned by process id $processId."
  Write-Host "Run .\stop-learning-app.ps1 to stop it, or .\restart-learning-app.ps1 to restart."
  exit 0
}

Set-Location $app
node server.js
