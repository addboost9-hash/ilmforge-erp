<#
  Daffodils ERP: get SQL Server on this computer ready for the SQL Server copy.

  Daffodils ERP runs this as administrator (Windows asks first). It:
    1. finds the SQL Server on this computer (SQLEXPRESS, MSSQLSERVER, or -Instance);
    2. turns TCP/IP on (Daffodils ERP connects over TCP), keeping the port SQL Server
       already has, or setting -Port (1433) when it has none, and restarts SQL Server;
    3. creates the database (-Database, IlmForge) when it is not there;
    4. gives the Windows account that runs Daffodils ERP (-AppUser) a login that owns
       that database, so Daffodils ERP signs in with no password stored anywhere;
    5. with -SqlLogin: also turns on SQL Server logins and makes one with a new
       password, for tools or other computers that sign in with a password;
    6. with -OpenFirewall: lets other computers on the network reach the port.
  It changes nothing else, and writes what it did to -ResultFile (JSON).

  Run by hand (PowerShell as administrator):
    powershell -ExecutionPolicy Bypass -File sqlserver-setup.ps1 -AppUser "PC-NAME\user"
#>
param(
  [string]$Instance = '',
  [int]$Port = 1433,
  [string]$Database = 'IlmForge',
  [Parameter(Mandatory = $true)][string]$AppUser,
  [string]$SqlLogin = '',
  [string]$ResultFile = '',
  [switch]$OpenFirewall,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
$steps = New-Object System.Collections.ArrayList
$Host.UI.RawUI.WindowTitle = 'Daffodils ERP - SQL Server setup'

function Say([string]$text) { [void]$steps.Add($text); Write-Host "  - $text" }
function Finish([bool]$ok, [string]$message, $extra) {
  $r = [ordered]@{ ok = $ok; message = $message; steps = @($steps) }
  if ($extra) { foreach ($k in $extra.Keys) { $r[$k] = $extra[$k] } }
  if ($ResultFile) { ($r | ConvertTo-Json -Depth 4) | Set-Content -Path $ResultFile -Encoding UTF8 }
  Write-Host ''
  if ($ok) { Write-Host "Done. $message" -ForegroundColor Green } else { Write-Host $message -ForegroundColor Red }
  if (-not $NoPause) { Start-Sleep -Seconds 5 }
  if ($ok) { exit 0 } else { exit 1 }
}
function PortOpen([int]$p) {
  $c = New-Object System.Net.Sockets.TcpClient
  try { return $c.ConnectAsync('127.0.0.1', $p).Wait(1000) -and $c.Connected } catch { return $false } finally { $c.Close() }
}

Write-Host ''
Write-Host 'Daffodils ERP - getting SQL Server ready on this computer' -ForegroundColor Cyan
Write-Host ''

try {
  $me = [Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not ([Security.Principal.WindowsPrincipal]$me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Finish $false 'This must run as administrator.' $null
  }
  if ($Database -notmatch '^[\w\- ]{1,100}$') { Finish $false "The database name '$Database' may only have letters, digits, spaces, - and _." $null }
  if ($AppUser -notmatch '^[^\\/]+\\[^\\/]+$') { Finish $false "The Windows account '$AppUser' should look like COMPUTER\name or DOMAIN\name." $null }
  if ($SqlLogin -and $SqlLogin -notmatch '^[A-Za-z][\w\-]{1,60}$') { Finish $false "The SQL Server login name '$SqlLogin' may only have letters, digits, - and _." $null }

  # 1. Which SQL Server
  $key = 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL'
  if (-not (Test-Path $key)) {
    Finish $false 'SQL Server is not installed on this computer. Install SQL Server Express first (the Daffodils ERP guide shows how), then try again.' $null
  }
  $all = @((Get-ItemProperty $key).PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { [pscustomobject]@{ Name = $_.Name; Id = $_.Value } })
  $inst = $null
  if ($Instance) { $inst = $all | Where-Object { $_.Name -eq $Instance } | Select-Object -First 1 }
  else {
    foreach ($n in @('SQLEXPRESS', 'MSSQLSERVER')) { if (-not $inst) { $inst = $all | Where-Object { $_.Name -eq $n } | Select-Object -First 1 } }
    if (-not $inst) { $inst = $all | Select-Object -First 1 }
  }
  if (-not $inst) { Finish $false "There is no SQL Server named '$Instance' here. This computer has: $(($all | ForEach-Object { $_.Name }) -join ', ')." $null }
  $service = if ($inst.Name -eq 'MSSQLSERVER') { 'MSSQLSERVER' } else { 'MSSQL$' + $inst.Name }
  Say "SQL Server found: $($inst.Name) ($($inst.Id))"

  # 2. TCP/IP on a fixed port
  $root = "HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\$($inst.Id)\MSSQLServer"
  $tcpKey = "$root\SuperSocketNetLib\Tcp"
  $tcp = Get-ItemProperty $tcpKey
  $ipAll = Get-ItemProperty "$tcpKey\IPAll"
  $static = "$($ipAll.TcpPort)".Trim()
  $restart = $false
  if ($tcp.Enabled -ne 1) { Set-ItemProperty $tcpKey -Name Enabled -Value 1; $restart = $true; Say 'TCP/IP turned on' } else { Say 'TCP/IP was already on' }
  if ($static -match '^\d+$') {
    $usePort = [int]$static
    Say "SQL Server keeps its port $usePort"
  } else {
    $usePort = $Port
    $svcPid = (Get-CimInstance Win32_Service -Filter "Name='$service'").ProcessId
    $taken = Get-NetTCPConnection -State Listen -LocalPort $usePort -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -ne $svcPid }
    if ($taken) {
      $usePort = (14330..14399 | Where-Object { -not (Get-NetTCPConnection -State Listen -LocalPort $_ -ErrorAction SilentlyContinue) } | Select-Object -First 1)
      Say "Port $Port is used by another program; using $usePort"
    }
    Set-ItemProperty "$tcpKey\IPAll" -Name TcpPort -Value "$usePort"
    Set-ItemProperty "$tcpKey\IPAll" -Name TcpDynamicPorts -Value ''
    $restart = $true
    Say "SQL Server set to listen on port $usePort"
  }
  if ($SqlLogin) {
    $mode = (Get-ItemProperty $root).LoginMode
    if ($mode -ne 2) { Set-ItemProperty $root -Name LoginMode -Value 2; $restart = $true; Say 'SQL Server logins turned on (SQL Server and Windows Authentication mode)' }
  }
  $svc = Get-Service -Name $service
  if ($svc.StartType -eq 'Disabled') { Set-Service -Name $service -StartupType Automatic; Say 'SQL Server set to start with Windows' }
  if ($restart -and $svc.Status -eq 'Running') {
    Write-Host '  - Restarting SQL Server (a few seconds)...'
    Restart-Service -Name $service -Force
    Say 'SQL Server restarted'
  } elseif ($svc.Status -ne 'Running') {
    Start-Service -Name $service
    Say 'SQL Server started'
  }
  $waited = 0
  while (-not (PortOpen $usePort)) {
    Start-Sleep -Seconds 1; $waited++
    if ($waited -ge 45) { Finish $false "SQL Server did not start listening on port $usePort. Open SQL Server Configuration Manager and check SQL Server Network Configuration." $null }
  }
  Say "SQL Server answers on port $usePort"

  # 3 + 4. The database and a login for Daffodils ERP (signed in as this administrator)
  $cs = "Server=tcp:127.0.0.1,$usePort;Database=master;Integrated Security=SSPI;Encrypt=False;TrustServerCertificate=True;Connect Timeout=20"
  $conn = New-Object System.Data.SqlClient.SqlConnection $cs
  try { $conn.Open() } catch {
    Finish $false "Could not sign in to SQL Server as $($me.Name): $($_.Exception.Message) Sign in to Windows as the person who installed SQL Server (a SQL Server administrator), or ask them to run this." $null
  }
  function Run([string]$sql, [hashtable]$params) {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $sql
    $cmd.CommandTimeout = 120
    if ($params) { foreach ($k in $params.Keys) { [void]$cmd.Parameters.AddWithValue($k, $params[$k]) } }
    return $cmd.ExecuteScalar()
  }
  $isAdmin = Run "SELECT IS_SRVROLEMEMBER('sysadmin')" $null
  if ($isAdmin -ne 1) { Finish $false "$($me.Name) is not a SQL Server administrator, so it cannot create the database or logins. Sign in to Windows as the person who installed SQL Server, or ask them to run this." $null }

  $made = Run "IF DB_ID(@db) IS NULL BEGIN EXEC(N'CREATE DATABASE ' + QUOTENAME(@db)); SELECT 1; END ELSE SELECT 0;" @{ '@db' = $Database }
  if ($made -eq 1) { Say "Database $Database created" } else { Say "Database $Database was already there" }

  $grant = @"
DECLARE @sql nvarchar(max) = N'USE ' + QUOTENAME(@db) + N';
DECLARE @u sysname = (SELECT name FROM sys.database_principals WHERE sid = SUSER_SID(@login));
IF @u IS NULL BEGIN EXEC(N''CREATE USER '' + QUOTENAME(@login) + N'' FOR LOGIN '' + QUOTENAME(@login)); SET @u = @login; END
IF @u <> N''dbo'' AND ISNULL(IS_ROLEMEMBER(N''db_owner'', @u), 0) = 0 EXEC(N''ALTER ROLE db_owner ADD MEMBER '' + QUOTENAME(@u));';
EXEC sp_executesql @sql, N'@login sysname', @login = @login;
"@
  $winMade = Run "IF SUSER_ID(@login) IS NULL BEGIN EXEC(N'CREATE LOGIN ' + QUOTENAME(@login) + N' FROM WINDOWS WITH DEFAULT_DATABASE = ' + QUOTENAME(@db)); SELECT 1; END ELSE SELECT 0;" @{ '@login' = $AppUser; '@db' = $Database }
  if ($winMade -eq 1) { Say "Login made for the Windows account $AppUser" } else { Say "The Windows account $AppUser already had a login" }
  [void](Run $grant @{ '@login' = $AppUser; '@db' = $Database })
  Say "$AppUser owns the database $Database (db_owner)"

  $extra = [ordered]@{ instance = $inst.Name; port = $usePort; server = "localhost,$usePort"; database = $Database; signIn = 'windows'; windowsUser = $AppUser }

  # 5. A SQL Server login with a password (optional)
  if ($SqlLogin) {
    $bytes = New-Object byte[] 18
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $password = 'Ilm' + ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x') + '9!'
    $exists = Run "SELECT CASE WHEN SUSER_ID(@login) IS NULL THEN 0 ELSE 1 END" @{ '@login' = $SqlLogin }
    if ($exists -eq 1) {
      [void](Run "EXEC(N'ALTER LOGIN ' + QUOTENAME(@login) + N' WITH PASSWORD = ' + QUOTENAME(@pw, '''') + N', CHECK_POLICY = OFF')" @{ '@login' = $SqlLogin; '@pw' = $password })
      Say "SQL Server login $SqlLogin given a new password"
    } else {
      [void](Run "EXEC(N'CREATE LOGIN ' + QUOTENAME(@login) + N' WITH PASSWORD = ' + QUOTENAME(@pw, '''') + N', CHECK_POLICY = OFF, DEFAULT_DATABASE = ' + QUOTENAME(@db))" @{ '@login' = $SqlLogin; '@pw' = $password; '@db' = $Database })
      Say "SQL Server login $SqlLogin made"
    }
    [void](Run $grant @{ '@login' = $SqlLogin; '@db' = $Database })
    Say "$SqlLogin owns the database $Database (db_owner)"
    $extra.sqlLogin = $SqlLogin
    $extra.sqlPassword = $password
  }
  $conn.Close()

  # 6. Other computers (optional)
  if ($OpenFirewall) {
    $rule = "Daffodils ERP SQL Server (TCP $usePort)"
    # (Versions before 3.9 named it "IlmForge SQL Server (TCP <port>)".)
    if (-not (Get-NetFirewallRule -DisplayName @($rule, "IlmForge SQL Server (TCP $usePort)") -ErrorAction SilentlyContinue)) {
      New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort $usePort -Action Allow -Profile Domain,Private | Out-Null
      Say "Windows Firewall lets other computers on the school network reach port $usePort"
    } else { Say 'The firewall rule was already there' }
  }

  Finish $true "SQL Server is ready for Daffodils ERP: server localhost,$usePort, database $Database." $extra
} catch {
  Finish $false "Something went wrong: $($_.Exception.Message)" $null
}
