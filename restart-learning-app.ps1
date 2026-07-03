Set-StrictMode -Version Latest

$root = Split-Path -Parent $MyInvocation.MyCommand.Path

& (Join-Path $root "stop-learning-app.ps1")
& (Join-Path $root "start-learning-app.ps1")
