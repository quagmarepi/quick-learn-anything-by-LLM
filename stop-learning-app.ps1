Set-StrictMode -Version Latest

$port = 1234
$connections = netstat -ano |
  Select-String -Pattern "127\.0\.0\.1:$port\s+.*LISTENING\s+(\d+)"

if (-not $connections) {
  Write-Host "Learning app is not running on port $port."
  exit 0
}

$pids = $connections |
  ForEach-Object { $_.Matches[0].Groups[1].Value } |
  Select-Object -Unique

foreach ($pidValue in $pids) {
  try {
    Stop-Process -Id $pidValue -Force
    Write-Host "Stopped learning app process $pidValue on port $port."
  } catch {
    Write-Host "Failed to stop process ${pidValue}: $($_.Exception.Message)"
    exit 1
  }
}
