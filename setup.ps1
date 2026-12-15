# QR Shield: self-contained setup for Windows (PowerShell 5.1 or later).
#
# Everything this script downloads or creates stays inside the project folder: its own copy of Node.js,
# its own Python, the app's packages, all caches, temporary files, and the Expo sign-in. Nothing is
# installed on the computer, and deleting the folder removes every trace. Nothing needs to be installed first.
#
# One line, in PowerShell (downloads the project into QR-Code-Scanner in your user folder and runs this script):
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.ps1)))
#
# From a downloaded copy of the project, inside its folder:
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1              set up, check, start, then offer to remove everything
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Start       start the app again (after setup)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Cleanup     remove everything setup added
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Tunnel      start through an Expo tunnel
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Python      also install the full Python pipeline (about 1 GB)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -SkipTests   skip the app checks
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -NoStart     set up only
param([switch]$Start, [switch]$Cleanup, [switch]$NoStart, [switch]$Tunnel, [switch]$Python, [switch]$SkipTests)
$ErrorActionPreference = 'Continue'      # native tools report errors through exit codes, checked below
$ProgressPreference = 'SilentlyContinue' # Invoke-WebRequest is very slow with its progress bar on
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$RepoZip  = 'https://codeload.github.com/Abanning/QR-Code-Scanner/zip/refs/heads/main'
$NodeDist = 'https://nodejs.org/dist/latest-v24.x'                         # Node.js 24 LTS, checked against SHASUMS256.txt
$UvDist   = 'https://github.com/astral-sh/uv/releases/latest/download'     # uv fetches and manages Python
$PyVersion = '3.12'

function Say($m)  { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    OK $m" -ForegroundColor Green }
function Note($m) { Write-Host "    Note: $m" -ForegroundColor Yellow }
# throw rather than exit, so a failure never closes the PowerShell window when run from the one-line command
function Fail($m) { Write-Host "`nStopped: $m" -ForegroundColor Red; throw 'QR Shield setup stopped.' }
function Ask($q, $default) { $r = Read-Host "    $q"; if (-not $r) { $r = $default }; return ($r -match '^[Yy]') }
function Sha256($f) { (Get-FileHash -Algorithm SHA256 -LiteralPath $f).Hash.ToLower() }
function Get-File($url, $out) { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $out }
function Get-Text($url, $tmp) { Get-File $url $tmp; $t = Get-Content -Raw -LiteralPath $tmp; Remove-Item -LiteralPath $tmp; return $t }
# Windows 10 and later include tar.exe, which unpacks zip files far faster than Expand-Archive
function Unzip($zip, $dest) {
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  if (Get-Command tar.exe -ErrorAction SilentlyContinue) { tar.exe -xf $zip -C $dest; if ($LASTEXITCODE -eq 0) { return } }
  Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force
}

$StartDir = (Get-Location).Path
$Saved = @{}
$EnvNames = 'USERPROFILE','HOME','TEMP','TMP','APPDATA','LOCALAPPDATA','XDG_CACHE_HOME','XDG_CONFIG_HOME','XDG_DATA_HOME',
  'npm_config_cache','npm_config_userconfig','npm_config_update_notifier','npm_config_fund','npm_config_audit',
  '__UNSAFE_EXPO_HOME_DIRECTORY','EXPO_NO_TELEMETRY','UV_CACHE_DIR','UV_PYTHON_INSTALL_DIR','UV_PYTHON_PREFERENCE','UV_NO_CONFIG',
  'PIP_CACHE_DIR','PIP_DISABLE_PIP_VERSION_CHECK','PYTHONDONTWRITEBYTECODE','PATH'
foreach ($n in $EnvNames) { $Saved[$n] = [Environment]::GetEnvironmentVariable($n, 'Process') }
function Restore-Env { foreach ($n in $EnvNames) { [Environment]::SetEnvironmentVariable($n, $Saved[$n], 'Process') } }

try {
  # ---------------------------------------------------------------- 0. find or download the project
  $Root = if ($PSScriptRoot) { $PSScriptRoot } else { $StartDir }
  if (-not (Test-Path (Join-Path $Root 'app\package.json'))) {
    $Dest = Join-Path $env:USERPROFILE 'QR-Code-Scanner'   # your user folder, the same place on every computer
    # Only reuse a folder this version of the script downloaded (it carries the marker file). Anything else
    # there (an older test copy, or a folder of yours) is left alone and never run.
    if ((Test-Path $Dest) -and -not (Test-Path "$Dest\.qrshield\downloaded-by-setup")) {
      Fail "$Dest already exists, from an earlier download or test, so nothing was changed or run. Delete or rename that folder, then run the command again."
    }
    if (-not (Test-Path (Join-Path $Dest 'app\package.json'))) {
      Say "Downloading the project into $Dest"
      New-Item -ItemType Directory -Force -Path "$Dest\.qrshield\tmp" | Out-Null
      try { Get-File $RepoZip "$Dest\.qrshield\tmp\repo.zip" } catch { Remove-Item -Recurse -Force $Dest; Fail 'The download failed. Check the internet connection and try again.' }
      Unzip "$Dest\.qrshield\tmp\repo.zip" "$Dest\.qrshield\tmp\repo"
      $top = Get-ChildItem "$Dest\.qrshield\tmp\repo" -Directory | Select-Object -First 1
      Get-ChildItem -LiteralPath $top.FullName -Force | Move-Item -Destination $Dest
      Remove-Item -Recurse -Force "$Dest\.qrshield\tmp\repo", "$Dest\.qrshield\tmp\repo.zip"
      New-Item -ItemType File -Force -Path "$Dest\.qrshield\downloaded-by-setup" | Out-Null   # lets cleanup offer to delete the whole folder
      Ok 'Project downloaded'
    } else { Say "Using the project this script downloaded earlier: $Dest" }
    $Root = $Dest
  }
  Set-Location $Root
  $Q = Join-Path $Root '.qrshield'

  # ---------------------------------------------------------------- keep every file inside the project folder
  # For this PowerShell session and the programs it starts only; restored when the script ends.
  foreach ($d in 'home','tmp','cache','home\AppData\Roaming','home\AppData\Local') { New-Item -ItemType Directory -Force -Path "$Q\$d" | Out-Null }
  $env:USERPROFILE = "$Q\home"; $env:HOME = "$Q\home"; $env:TEMP = "$Q\tmp"; $env:TMP = "$Q\tmp"
  $env:APPDATA = "$Q\home\AppData\Roaming"; $env:LOCALAPPDATA = "$Q\home\AppData\Local"
  $env:XDG_CACHE_HOME = "$Q\cache"; $env:XDG_CONFIG_HOME = "$Q\home\.config"; $env:XDG_DATA_HOME = "$Q\home\.local\share"
  $env:npm_config_cache = "$Q\cache\npm"; $env:npm_config_userconfig = "$Q\home\.npmrc"
  $env:npm_config_update_notifier = 'false'; $env:npm_config_fund = 'false'; $env:npm_config_audit = 'false'
  $env:__UNSAFE_EXPO_HOME_DIRECTORY = "$Q\home\.expo"; $env:EXPO_NO_TELEMETRY = '1'
  $env:UV_CACHE_DIR = "$Q\cache\uv"; $env:UV_PYTHON_INSTALL_DIR = "$Q\python"; $env:UV_PYTHON_PREFERENCE = 'only-managed'; $env:UV_NO_CONFIG = '1'
  $env:PIP_CACHE_DIR = "$Q\cache\pip"; $env:PIP_DISABLE_PIP_VERSION_CHECK = '1'; $env:PYTHONDONTWRITEBYTECODE = '1'
  $env:PATH = "$Q\node;$Q\uv;$($Saved['PATH'])"

  $Node = "$Q\node\node.exe"; $NpmCli = "$Q\node\node_modules\npm\bin\npm-cli.js"; $VenvPy = "$Root\.venv\Scripts\python.exe"
  function Expo { Push-Location "$Root\app"; & $Node 'node_modules\expo\bin\cli' @args; $code = $LASTEXITCODE; Pop-Location; $global:LASTEXITCODE = $code }
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }

  # Some downloaded packages and caches mark files read-only, which makes a plain delete fail with "Access is
  # denied". These files belong to you, so the first pass clears the read-only flags without a password. Only if
  # something still remains does the script ask for administrator rights, and it says so first.
  function Remove-Tree($p) {
    $full = [IO.Path]::GetFullPath($p)
    if (-not ($full -eq $Root -or $full.StartsWith("$Root\"))) { Fail "Refusing to delete ${full}: it is outside the project folder." }
    if (-not (Test-Path -LiteralPath $full)) { return $true }
    cmd /c attrib -r -s -h "`"$full\*`"" /s /d *> $null
    cmd /c rmdir /s /q "`"$full`"" *> $null
    if (-not (Test-Path -LiteralPath $full)) { return $true }
    Write-Host ''
    Write-Host "    Some files in $full could not be deleted with your normal permissions."
    Write-Host '    They are files this setup downloaded (for example Node.js, Python, or package caches) that are'
    Write-Host '    protected. To finish removing them, the script will run this one command as administrator:'
    Write-Host "        rmdir /s /q `"$full`""
    Write-Host '    Windows will show a User Account Control prompt. It is used only for that command, which deletes'
    Write-Host '    only that folder. Choose No to skip it and delete the folder by hand.'
    try { Start-Process -FilePath cmd.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '/c', "rmdir /s /q `"$full`"" } catch { }
    if (-not (Test-Path -LiteralPath $full)) { return $true }
    Note "Could not delete $full. Delete it by hand to remove the last files."
    return $false
  }
  function Ask-Phone {
    while ($true) {
      $r = ((Read-Host '    Is your phone an iPhone or an Android? Type i (iPhone) or a (Android), or press Enter to skip') -replace '[\s\.]', '').ToLower()
      if ($r -in @('i', 'ios', 'iphone', 'apple')) { return 'iPhone (iOS)' }
      if ($r -in @('a', 'android', 'google', 'pixel', 'samsung', 'galaxy')) { return 'Android' }
      if (-not $r) { return 'not given' }
      Write-Host '    Please type i for iPhone or a for Android (or press Enter to skip).'
    }
  }

  function Do-Cleanup {
    Say 'Cleaning up'
    if ((Test-Path $Node) -and (Test-Path "$Root\app\node_modules")) { Expo logout *> $null }
    Set-Location (Split-Path $Root -Parent)
    if (Test-Path "$Q\downloaded-by-setup") {
      Write-Host "    This folder was downloaded by setup: $Root"
      Write-Host '    It holds the project, Node.js, Python, the app packages, caches, the Expo sign-in, and any demo results.'
      if (Ask 'Delete the whole folder now? [y/N]' 'n') {
        if (Remove-Tree $Root) { Ok "Deleted $Root. Nothing from QR Shield is left on this computer." }
        return
      }
    } else {
      Write-Host "    Setup added these to ${Root}: .qrshield\ (Node.js, Python, caches, Expo sign-in), .venv\, app\node_modules\, app\.expo\"
      if (Ask 'Remove them now and keep the project files? [y/N]' 'n') {
        $allGone = $true
        foreach ($p in "$Q", "$Root\.venv", "$Root\app\node_modules", "$Root\app\.expo") { if (-not (Remove-Tree $p)) { $allGone = $false } }
        if ($allGone) { Ok 'Removed. Only the project files are left.' }
        if (Ask 'Delete the project folder itself too? Only say yes if it is a downloaded copy you no longer need. [y/N]' 'n') {
          if (Remove-Tree $Root) { Ok "Deleted $Root." }
        } else { Write-Host "    To remove it later, delete the folder: $Root" }
        return
      }
    }
    Write-Host "    Kept everything. To remove it later: run setup.ps1 -Cleanup in $Root (or delete the folder)."
  }

  if ($Cleanup) { Do-Cleanup; return }

  if (-not $Start) {
    Write-Host "QR Shield setup in: $Root  (everything stays in this folder)"
    # ---------------------------------------------------------------- 1. Node.js (local copy)
    Say 'Node.js'
    if (Test-Path $Node) { Ok "Node.js $(& $Node -v) (already in .qrshield\node)" }
    else {
      $line = ((Get-Text "$NodeDist/SHASUMS256.txt" "$Q\tmp\SHASUMS256.txt") -split "`r?`n") | Where-Object { $_ -match "  node-v[0-9.]+-win-$arch\.zip$" } | Select-Object -First 1
      if (-not $line) { Fail "Could not find Node.js for win-$arch at $NodeDist." }
      $sum, $file = ($line.Trim() -split '\s+')
      Write-Host "    Downloading $file into .qrshield\node"
      Get-File "$NodeDist/$file" "$Q\tmp\$file"
      if ((Sha256 "$Q\tmp\$file") -ne $sum) { Remove-Item "$Q\tmp\$file"; Fail 'The Node.js download did not match its published checksum.' }
      Unzip "$Q\tmp\$file" "$Q\tmp\node"
      $top = Get-ChildItem "$Q\tmp\node" -Directory | Select-Object -First 1
      Move-Item -LiteralPath $top.FullName -Destination "$Q\node"
      Remove-Item -Recurse -Force "$Q\tmp\node", "$Q\tmp\$file"
      Ok "Node.js $(& $Node -v) (checksum verified)"
    }

    # ---------------------------------------------------------------- 2. Python (local copy, managed by uv)
    Say 'Python (for the quick demo and the Python scripts; the app does not need it)'
    try {
      if (-not (Test-Path "$Q\uv\uv.exe")) {
        $target = if ($arch -eq 'arm64') { 'aarch64-pc-windows-msvc' } else { 'x86_64-pc-windows-msvc' }
        $file = "uv-$target.zip"
        Write-Host '    Downloading uv (it fetches Python) into .qrshield\uv'
        $sum = ((Get-Text "$UvDist/$file.sha256" "$Q\tmp\uv.sha256").Trim() -split '\s+')[0]
        Get-File "$UvDist/$file" "$Q\tmp\$file"
        if ((Sha256 "$Q\tmp\$file") -ne $sum) { throw 'The uv download did not match its checksum.' }
        Unzip "$Q\tmp\$file" "$Q\tmp\uv"
        New-Item -ItemType Directory -Force -Path "$Q\uv" | Out-Null
        Get-ChildItem "$Q\tmp\uv" -Recurse -Filter 'uv*.exe' | Move-Item -Destination "$Q\uv" -Force
        Remove-Item -Recurse -Force "$Q\tmp\uv", "$Q\tmp\$file"
      }
      if (-not (Test-Path $VenvPy)) { & "$Q\uv\uv.exe" venv --quiet --seed --python $PyVersion "$Root\.venv"; if ($LASTEXITCODE -ne 0) { throw 'uv venv failed' } }
      & "$Q\uv\uv.exe" pip install --quiet --python $VenvPy -r "$Root\requirements-tools.txt"; if ($LASTEXITCODE -ne 0) { throw 'pip install failed' }
      Ok "Python $(& $VenvPy -c 'import platform; print(platform.python_version())') in .venv (files in .qrshield\python)"
      if ($Python) {
        Write-Host '    Installing the full pipeline (TensorFlow and friends). This can take several minutes.'
        & "$Q\uv\uv.exe" pip install --python $VenvPy -r "$Root\requirements.txt"
        if ($LASTEXITCODE -eq 0) { Ok 'Full Python pipeline installed' } else { Note 'The full pipeline did not install. The app does not need it.' }
      }
    } catch { Note "Python could not be set up ($_), so the quick demo is skipped. The app still works." }

    # ---------------------------------------------------------------- 3-4. app packages and checks
    Say "Installing the app's packages (npm ci in app\)"
    # --ignore-scripts: no package may compile code during install (that would need Python and a C++ compiler).
    # The only install script needed, esbuild's, just checks its ready-made binary and is run on its own.
    Push-Location "$Root\app"; & $Node $NpmCli ci --ignore-scripts; $code = $LASTEXITCODE
    if ($code -eq 0) { & $Node 'node_modules\esbuild\install.js'; $code = $LASTEXITCODE }; Pop-Location
    if ($code -ne 0) { Fail 'npm could not install the app packages (output above).' }
    Ok 'App packages installed'
    if (-not $SkipTests) {
      Say "Running the app's automated checks (npm test, under a minute)"
      Push-Location "$Root\app"; & $Node $NpmCli test; $code = $LASTEXITCODE; Pop-Location
      if ($code -eq 0) { Ok 'All app checks passed' } else { Note 'Some checks failed (output above). The app can still be started.' }
    }
    if ($NoStart) { Say "Done. Start the app with: powershell -ExecutionPolicy Bypass -File `"$Root\setup.ps1`" -Start"; return }
  }

  # ---------------------------------------------------------------- 5. start the app (and the quick demo)
  if (-not (Test-Path $Node) -or -not (Test-Path "$Root\app\node_modules")) { Fail "Setup has not been run yet. Run setup.ps1 in $Root first." }
  Say 'Signing in to Expo'
  Write-Host '    Expo Go on an iPhone opens the app only when Expo Go and this computer are signed in to the'
  Write-Host '    SAME Expo account. Use your Expo account (graders: the one given in our submission).'
  $who = (Expo whoami 2>$null | Out-String).Trim()
  if ($LASTEXITCODE -eq 0 -and $who -and $who -notmatch 'not logged in') { Ok "Signed in as: $who" }
  else { Expo login; Ok "Signed in as: $((Expo whoami 2>$null | Out-String).Trim())" }

  $demo = $null
  if ((Test-Path $VenvPy) -and (Ask 'Also open the 10-item quick demo in your browser? [Y/n]' 'y')) {
    $device = Ask-Phone
    $demo = Start-Process -FilePath $VenvPy -WorkingDirectory $Root -PassThru -WindowStyle Hidden `
      -ArgumentList "scripts\phone_test.py --quick --device `"$device`" --tester `"demo user`"" `
      -RedirectStandardOutput "$Q\tmp\demo.log" -RedirectStandardError "$Q\tmp\demo.err.log"
    Ok 'Quick demo started: a browser window shows one code at a time (log: .qrshield\tmp\demo.log)'
  }

  Say 'Starting the app server'
  Write-Host @'
    The phone and this computer must be on the SAME Wi-Fi network (the quick demo's test pages need it too).
    If Windows asks whether Node.js or Python may use the network, allow it on private networks.
    On the phone:
      1. Open Expo Go and sign in (person icon, top right) with the same Expo account.
      2. iPhone: scan the QR code below with the Camera app and tap the Expo Go banner.
         Android: tap "Scan QR code" in Expo Go.
      3. Allow camera access when QR Shield asks.
    When you are done, press Ctrl+C here. You will then be asked whether to remove everything.
'@
  try { if ($Tunnel) { Expo start --tunnel } else { Expo start } }
  finally {
    if ($demo -and -not $demo.HasExited) { Stop-Process -Id $demo.Id -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 500 }
  }
  Do-Cleanup
}
finally {
  Restore-Env
  if (Test-Path $StartDir) { Set-Location $StartDir }
}
