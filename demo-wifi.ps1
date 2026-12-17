param([int]$ReplaceTimer = 0, [datetime]$Until = (Get-Date).AddHours(2))
$ErrorActionPreference = 'Stop'
$log = Join-Path $PSScriptRoot 'demo-wifi.log'
$name = 'Iceberg-Demo-5180-WiFi'
$block = '{4E9D17F3-670F-4A8F-BFBB-B78C3A83A5CC}'
$node = 'C:\Program Files\nodejs\node.exe'
$changed = $false
$created = $false
try {
  if ($Until -le (Get-Date)) { throw 'Deadline already passed' }
  $wifi = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.PhysicalMediaType -match '802.11' }
  $listener = Get-NetTCPConnection -LocalPort 5180 -State Listen
  if (@($listener).Count -ne 1) { throw 'Expected one listener' }
  $ip = Get-NetIPAddress -IPAddress $listener.LocalAddress -AddressFamily IPv4
  if ($ip.InterfaceIndex -notin $wifi.InterfaceIndex) { throw 'Not Wi-Fi' }
  $server = Get-Process -Id $listener.OwningProcess
  if ($server.Path -ne $node -or (Get-CimInstance Win32_Process -Filter ('ProcessId='+$server.Id)).CommandLine -notlike '*--import tsx src/demo.ts *') { throw 'Not Iceberg' }
  $rule = Get-NetFirewallRule -Name $block
  $ports = $rule | Get-NetFirewallPortFilter
  if ($rule.Action -ne 'Block' -or $rule.Direction -ne 'Inbound' -or $rule.Profile -ne 'Public' -or
      ($rule | Get-NetFirewallApplicationFilter).Program -ne $node -or $ports.Protocol -ne 'TCP' -or
      $rule.Enabled -ne 'True') { throw 'Unexpected firewall configuration' }
  if ($ReplaceTimer) {
    $old = Get-CimInstance Win32_Process -Filter "ProcessId=$ReplaceTimer"
    if ($old.Name -ne 'powershell.exe' -or !$old.CommandLine.EndsWith((' -File "' + $PSCommandPath + '"'),[StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected timer process' }
    $active = Get-NetFirewallRule -PolicyStore ActiveStore -Name $name
    $filter = $active | Get-NetFirewallPortFilter
    $address = $active | Get-NetFirewallAddressFilter
    if (($ports.LocalPort -join ',') -ne '1-5179,5181-65535' -or $filter.LocalPort -ne '5180' -or
        $address.LocalAddress -ne $ip.IPAddress -or $active.Enabled -ne 'True') { throw 'Unexpected demo rule' }
    Stop-Process -Id $ReplaceTimer -Force
    $changed = $true
    $created = $true
    "Timer $PID for $($ip.IPAddress):5180 until $($Until.ToString('yyyy-MM-dd HH:mm:ss')) or demo stop" | Set-Content $log
    while (!$server.HasExited -and (Get-Date) -lt $Until) { Start-Sleep -Seconds 1 }
    return
  }
  if ($ports.LocalPort -ne 'Any') { throw 'Unexpected firewall port configuration' }
  $bytes = ([ipaddress]$ip.IPAddress).GetAddressBytes()
  for ($i=0; $i -lt 4; $i++) {
    $bits = [Math]::Min(8,[Math]::Max(0,[int]$ip.PrefixLength - 8*$i))
    $bytes[$i] = $bytes[$i] -band (255 -shl (8-$bits))
  }
  $network = ($bytes -join '.') + '/' + $ip.PrefixLength
  New-NetFirewallRule -PolicyStore ActiveStore -Name $name -DisplayName $name -Direction Inbound -Action Allow -Profile Public -Program $node -Protocol TCP -LocalPort 5180 -LocalAddress $ip.IPAddress -InterfaceAlias $ip.InterfaceAlias -RemoteAddress $network -EdgeTraversalPolicy Block | Out-Null
  $created = $true
  Set-NetFirewallRule -Name $block -Protocol TCP -LocalPort '1-5179','5181-65535'
  $changed = $true
  "Enabled for $network on $($ip.IPAddress):5180 until $Until or demo stop" | Set-Content $log
  while (!$server.HasExited -and (Get-Date) -lt $Until) { Start-Sleep -Seconds 2 }
} catch {
  $_.Exception.Message | Set-Content $log
} finally {
  if ($changed) { Set-NetFirewallRule -Name $block -Protocol TCP -LocalPort Any }
  if ($created) { Remove-NetFirewallRule -PolicyStore ActiveStore -Name $name }
  if ($changed) { 'Restored' | Add-Content $log }
}
