param(
  [Parameter(Mandatory = $true)][ValidateSet('before', 'after', 'fresh')][string]$Phase,
  [Parameter(Mandatory = $true)][ValidateSet('builtin', 'manual', 'fresh')][string]$Route,
  [Parameter(Mandatory = $true)][string]$InstallationPath,
  [Parameter(Mandatory = $true)][string]$ExpectedVersion,
  [Parameter(Mandatory = $true)][string]$OutputDirectory,
  [string]$CustomShortcutPath,
  [switch]$IsolatedTestAccount
)

$ErrorActionPreference = 'Stop'
if (-not $IsolatedTestAccount) { throw 'Use a disposable, isolated Windows test account, then pass -IsolatedTestAccount.' }
if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or -not [Environment]::Is64BitProcess) {
  throw 'This inspection requires 64-bit PowerShell on Windows x64.'
}
$os = Get-CimInstance Win32_OperatingSystem
if ([int]$os.BuildNumber -lt 22000 -or $os.Caption -notlike '*Windows 11*') { throw 'Use the supported Windows 11 target.' }
$executable = (Resolve-Path -LiteralPath (Join-Path $InstallationPath 'SWCC.exe')).Path
$version = (Get-Item -LiteralPath $executable).VersionInfo.ProductVersion
if ($version -ne $ExpectedVersion) { throw "Installed version is $version, expected $ExpectedVersion." }
$output = [IO.Path]::GetFullPath($OutputDirectory)
[IO.Directory]::CreateDirectory($output) | Out-Null
$snapshotPath = Join-Path $output "$Phase.json"
if (Test-Path -LiteralPath $snapshotPath) { throw "Refusing to overwrite evidence: $snapshotPath" }

$wsh = New-Object -ComObject WScript.Shell
$shell = New-Object -ComObject Shell.Application
function Read-Shortcut([string]$path, [string]$kind) {
  if (-not (Test-Path -LiteralPath $path)) { return }
  $link = $wsh.CreateShortcut($path)
  if (-not [string]::Equals($link.TargetPath, $executable, [StringComparison]::OrdinalIgnoreCase)) {
    if ($kind -eq 'pin') { return }
    throw "Launcher no longer targets the owned installation: $path"
  }
  $item = $shell.Namespace((Split-Path -Parent $path)).ParseName((Split-Path -Leaf $path))
  [pscustomobject]@{
    path = $path; kind = $kind; target = $link.TargetPath; arguments = $link.Arguments
    icon = $link.IconLocation; appId = $item.ExtendedProperty('System.AppUserModel.ID')
  }
}
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'SWCC.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'SWCC.lnk'
$pinDirectory = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
$links = @(
  Read-Shortcut $startMenu 'start-menu'
  Read-Shortcut $desktop 'desktop'
  if (Test-Path -LiteralPath $pinDirectory) {
    foreach ($pin in Get-ChildItem -LiteralPath $pinDirectory -Filter '*.lnk') {
      Read-Shortcut $pin.FullName 'pin'
    }
  }
  if ($CustomShortcutPath) { Read-Shortcut (Resolve-Path -LiteralPath $CustomShortcutPath).Path 'custom' }
)
$start = $links | Where-Object kind -eq 'start-menu' | Select-Object -First 1
if (-not $start) { throw 'The default Start-menu entry is missing.' }
if ($start.appId -ne 'org.swcc.desktop') { throw 'The installed Start-menu application identity is not org.swcc.desktop.' }
if ($Phase -ne 'fresh') {
  if (-not ($links | Where-Object kind -eq 'pin')) { throw 'Retain an existing default SWCC taskbar pin before upgrading.' }
  $custom = $links | Where-Object kind -eq 'custom'
  if (-not $custom -or -not $custom.icon -or $custom.icon -eq "$executable,0") {
    throw 'Provide an existing deliberately customized SWCC shortcut with -CustomShortcutPath.'
  }
}

Add-Type -AssemblyName System.Drawing
$icon = [Drawing.Icon]::ExtractAssociatedIcon($executable)
if (-not $icon) { throw 'Windows did not return an application icon.' }
$bitmap = $icon.ToBitmap()
try { $bitmap.Save((Join-Path $output "$Phase-application-icon.png"), [Drawing.Imaging.ImageFormat]::Png) }
finally { $bitmap.Dispose(); $icon.Dispose() }

$record = [pscustomobject]@{
  phase = $Phase; route = $Route; os = "$($os.Caption) $($os.Version) build $($os.BuildNumber)"
  architecture = $env:PROCESSOR_ARCHITECTURE; executable = $executable; version = $version
  appId = $start.appId; timestamp = [DateTime]::UtcNow.ToString('o'); launchers = $links
  visibleAcceptance = 'NOT ESTABLISHED: attach OS screenshots and verify each launcher and preserved dataset.'
}
if ($Phase -eq 'after') {
  $before = Get-Content -LiteralPath (Join-Path $output 'before.json') -Raw | ConvertFrom-Json
  if ($before.route -ne $Route -or $before.executable -ne $executable) { throw 'Upgrade route or installation identity changed.' }
  if ([version]$version -le [version]$before.version) { throw 'This is not a newer installed release.' }
  foreach ($prior in $before.launchers) {
    $current = $links | Where-Object path -eq $prior.path | Select-Object -First 1
    if (-not $current) { throw "An existing launcher disappeared: $($prior.path)" }
    foreach ($property in @('target', 'arguments', 'icon', 'appId')) {
      if ($current.$property -ne $prior.$property) { throw "Launcher $property changed: $($prior.path)" }
    }
  }
}
$record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $snapshotPath -Encoding UTF8
Write-Output "Saved read-only installed evidence to $snapshotPath. Visible icon refresh and data preservation still require the checklist."
