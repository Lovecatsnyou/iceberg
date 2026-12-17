$ErrorActionPreference = 'Stop'
$wifi = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.PhysicalMediaType -match '802.11' }
$ip = Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
  $_.InterfaceIndex -in $wifi.InterfaceIndex -and $_.AddressState -eq 'Preferred' -and $_.IPAddress -notlike '169.254.*'
} | Select-Object -First 1 -ExpandProperty IPAddress
if (!$ip) { throw 'Connect to Wi-Fi and try again' }
$url = 'http://127.0.0.1:5173'
function Get-DemoState {
  try { Invoke-RestMethod ($url + '/demo-info') -TimeoutSec 2 } catch { $null }
}
$state = Get-DemoState
if ($state -and (!$state.visits -or $state.guest -ne ('http://' + $ip + ':5180/g/12'))) {
  throw 'Run stop-demo.cmd first, then restart demo.cmd and wifi-2h.cmd'
}
if (!$state) {
  foreach ($role in 'ADMIN','WAITER') {
    $name = $role + '_PASSWORD'
    if (![Environment]::GetEnvironmentVariable($name)) {
      $secret = Read-Host "Set $role password for this demo" -AsSecureString
      if (!$secret.Length -or $secret.Length -gt 256) { throw 'Expected 1 to 256 characters' }
      [Environment]::SetEnvironmentVariable($name, [Net.NetworkCredential]::new('', $secret).Password)
    }
  }
  if ($env:ADMIN_PASSWORD -ceq $env:WAITER_PASSWORD) { throw 'Use different passwords' }
  $p = Start-Process node.exe -WorkingDirectory (Join-Path $PSScriptRoot 'api') -WindowStyle Hidden -ArgumentList '--import','tsx','src/demo.ts',$ip -PassThru
  for ($i=0; $i -lt 10 -and !$state -and !$p.HasExited; $i++) {
    Start-Sleep -Milliseconds 500
    $state = Get-DemoState
  }
  if (!$state.visits -or $p.HasExited) { throw 'Demo failed to start' }
}
Write-Host $state.guest
Start-Process ($url + '/admin')
