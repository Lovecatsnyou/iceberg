@echo off
setlocal
powershell.exe -NoProfile -Command "$listener=Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue; if($listener){$p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$listener.OwningProcess); if($p.Name -eq 'node.exe' -and $p.CommandLine -like '*--import tsx src/demo.ts *'){Stop-Process -Id $p.ProcessId}}"
