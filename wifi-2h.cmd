@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; if(Get-NetFirewallRule -PolicyStore ActiveStore -Name Iceberg-Demo-5180-WiFi -ErrorAction SilentlyContinue){Write-Host 'Wi-Fi access already active';exit}; $path=(Resolve-Path demo-wifi.ps1).Path; Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList ('-NoProfile -File '+[char]34+$path+[char]34)"
