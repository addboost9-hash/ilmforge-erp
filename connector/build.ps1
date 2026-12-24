<#
.SYNOPSIS
  Builds the IlmForge Biometric Connector: tests, a self-contained win-x64
  publish, and the installer IlmForgeBiometricConnectorSetup.exe.

.EXAMPLE
  .\build.ps1                      # version from Directory.Build.props
  .\build.ps1 -Version 1.0.1
  .\build.ps1 -Iscc "C:\Tools\InnoSetup\ISCC.exe"

.NOTES
  Needs the .NET 8 SDK (or later) and Inno Setup 6 (ISCC.exe). ISCC is looked
  for in -Iscc, $env:ISCC, then the usual Inno Setup folders. This script never
  installs anything; without ISCC it stops after the publish and says so.
  Output: artifacts\publish (the program) and artifacts\IlmForgeBiometricConnectorSetup.exe.
#>
param(
    [string]$Version,
    [string]$Iscc,
    [switch]$SkipTests
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location $root

if (-not $Version) {
    $props = [xml](Get-Content (Join-Path $root 'Directory.Build.props'))
    $Version = ($props.Project.PropertyGroup | ForEach-Object { $_.Version } | Where-Object { $_ } | Select-Object -First 1)
}
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must look like 1.2.3 (got '$Version')." }
Write-Host "IlmForge Biometric Connector $Version" -ForegroundColor Cyan

$artifacts = Join-Path $root 'artifacts'
$publish = Join-Path $artifacts 'publish'

if (-not $SkipTests) {
    Write-Host "`n== Tests (simulated reader only; no hardware) ==" -ForegroundColor Cyan
    dotnet test (Join-Path $root 'IlmForge.Connector.sln') -c Release -nologo
    if ($LASTEXITCODE -ne 0) { throw 'Tests failed: nothing was built.' }
}

Write-Host "`n== Publish (self-contained, win-x64) ==" -ForegroundColor Cyan
if (Test-Path $publish) { Remove-Item -Recurse -Force $publish }
dotnet publish (Join-Path $root 'src\IlmForge.Connector.App\IlmForge.Connector.App.csproj') `
    -c Release -r win-x64 --self-contained true -nologo `
    -p:Version=$Version -p:PublishReadyToRun=false -p:DebugType=none -o $publish
if ($LASTEXITCODE -ne 0) { throw 'Publish failed.' }
$exe = Join-Path $publish 'IlmForgeBiometricConnector.exe'
if (-not (Test-Path $exe)) { throw "Publish did not produce $exe." }
Write-Host "Published to $publish"

Write-Host "`n== Installer (Inno Setup) ==" -ForegroundColor Cyan
$candidates = @($Iscc, $env:ISCC,
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { $_ -and (Test-Path $_) }
$compiler = $candidates | Select-Object -First 1
if (-not $compiler) {
    Write-Warning ("Inno Setup 6 (ISCC.exe) was not found, so the installer was not built. " +
        "Install Inno Setup 6 from https://jrsoftware.org/isinfo.php, or pass -Iscc <path to ISCC.exe>. " +
        "The program itself is ready in $publish.")
    exit 3
}
& $compiler "/DAppVersion=$Version" "/DPublishDir=$publish" (Join-Path $root 'installer\IlmForgeBiometricConnector.iss')
if ($LASTEXITCODE -ne 0) { throw 'The installer did not build.' }

$setup = Join-Path $artifacts 'IlmForgeBiometricConnectorSetup.exe'
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash
$size = [math]::Round((Get-Item $setup).Length / 1MB, 1)
Write-Host "`nBuilt $setup ($size MB)" -ForegroundColor Green
Write-Host "SHA-256 $hash"
Write-Host "Not code-signed: sign it before giving it to schools (see docs\BUILD-RELEASE.md)."
