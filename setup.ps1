# QR Shield: one-step setup for Windows (PowerShell 5.1 or later).
#
# From a downloaded copy of this folder, in PowerShell:
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1              set up, run the checks, start the app server
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Tunnel      start through an Expo tunnel (phone on another network)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Python      also install the full Python pipeline (TensorFlow, about 1 GB)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -SkipTests   skip the app checks (npm test)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -NoStart     set everything up but do not start the server
#
# Without a copy (clones the repository into .\QR-Code-Scanner, then runs this script):
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/Abanning/QR-Code-Scanner/main/setup.ps1)))
#
# The script never needs administrator rights and never installs system software.
param([switch]$Tunnel, [switch]$Lan, [switch]$Python, [switch]$SkipTests, [switch]$NoStart)
$ErrorActionPreference = 'Continue'   # native tools report errors through exit codes, checked below
$RepoUrl = 'https://github.com/Abanning/QR-Code-Scanner.git'
$MinNode = 20

function Say($m)  { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    OK $m" -ForegroundColor Green }
function Note($m) { Write-Host "    Note: $m" -ForegroundColor Yellow }
# throw rather than exit, so a failure never closes the PowerShell window when run from the one-line command
function Fail($m) { Write-Host "`nStopped: $m" -ForegroundColor Red; throw 'QR Shield setup stopped.' }
# Call the .cmd launchers: npm.ps1 and npx.ps1 are blocked under the default execution policy
$npm = 'npm.cmd'; $npx = 'npx.cmd'
function Has($c)  { [bool](Get-Command $c -ErrorAction SilentlyContinue) }

# ---------------------------------------------------------------- 0. find or fetch the project
$Here = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
if (-not (Test-Path (Join-Path $Here 'app\package.json'))) {
  Say 'Getting the project from GitHub'
  if (-not (Has 'git')) { Fail "git is not installed. Install it from https://git-scm.com/download/win, or download the project as a ZIP from $RepoUrl and run setup.ps1 inside it." }
  if (Test-Path 'QR-Code-Scanner\.git') { git -C QR-Code-Scanner pull --ff-only } else { git clone $RepoUrl QR-Code-Scanner }
  if ($LASTEXITCODE -ne 0) { Fail 'git could not get the project.' }
  $Here = (Resolve-Path 'QR-Code-Scanner').Path
  Ok "Project is in $Here"
}
Set-Location $Here
Write-Host "QR Shield setup in: $Here"

# ---------------------------------------------------------------- 1. Node.js
Say 'Checking Node.js'
if (-not (Has 'node') -or -not (Has $npm)) { Fail 'Node.js is not installed. Install the LTS version from https://nodejs.org, open a new PowerShell window, and run this script again.' }
$nodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($nodeMajor -lt $MinNode) { Fail "Node.js $(node -v) is too old. Install version $MinNode or later (LTS) from https://nodejs.org and run this script again." }
Ok "Node.js $(node -v), npm $(& $npm -v)"

# ---------------------------------------------------------------- 2. Python (optional)
Say 'Setting up Python (only needed for the Python scripts and the Safe preview test pages)'
$py = $null
foreach ($c in @('py -3.12', 'py -3.11', 'py -3.13', 'py -3.10', 'python')) {
  $parts = $c -split ' '
  if (Has $parts[0]) {
    $rest = @($parts | Select-Object -Skip 1)
    & $parts[0] @rest -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" 2>$null
    if ($LASTEXITCODE -eq 0) { $py = $parts; break }
  }
}
if (-not $py) {
  Note 'Python 3.10 or later was not found, so the Python part is skipped. The app itself does not need it.'
  Note 'To add it later: install Python from https://www.python.org/downloads/ and run this script again.'
} else {
  $venvPy = Join-Path $Here '.venv\Scripts\python.exe'
  if (-not (Test-Path $venvPy)) { $pyArgs = @($py | Select-Object -Skip 1) + @('-m', 'venv', '.venv'); & $py[0] @pyArgs }
  & $venvPy -m pip install --quiet --upgrade pip
  & $venvPy -m pip install --quiet -r requirements-tools.txt
  Ok "Virtual environment .venv ($(& $venvPy --version)) with the test-page tools"
  if ($Python) {
    Write-Host '    Installing the full pipeline (TensorFlow and friends). This can take several minutes.'
    & $venvPy -m pip install -r requirements.txt
    if ($LASTEXITCODE -eq 0) { Ok 'Full Python pipeline installed' } else { Note 'The full pipeline did not install. TensorFlow supports only some Python versions; try Python 3.10 to 3.12.' }
  }
}

# ---------------------------------------------------------------- 3. App dependencies
Say "Installing the app's packages (npm ci in app\)"
Set-Location (Join-Path $Here 'app')
& $npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Note 'npm ci failed, trying npm install'; & $npm install --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { Fail 'npm could not install the app packages.' } }
Ok 'App packages installed'

# ---------------------------------------------------------------- 4. Checks
if (-not $SkipTests) {
  Say "Running the app's automated checks (npm test, about a minute)"
  & $npm test
  if ($LASTEXITCODE -eq 0) { Ok 'All app checks passed' } else { Note 'Some checks failed (output above). The app can still be started.' }
}
if ($NoStart) { Say "Done. To start the app later: cd `"$Here\app`"; npx expo start"; return }

# ---------------------------------------------------------------- 5. Expo account
Say 'Signing in to Expo'
Write-Host '    Expo Go on an iPhone opens the app only when Expo Go and this computer are signed in to the'
Write-Host '    SAME Expo account. Use your Expo account (graders: the one given in our submission).'
$who = (& $npx expo whoami 2>$null | Out-String).Trim()
if ($LASTEXITCODE -eq 0 -and $who -and $who -notmatch 'not logged in') { Ok "Already signed in as: $who" }
else { & $npx expo login; Ok "Signed in as: $((& $npx expo whoami 2>$null | Out-String).Trim())" }

# ---------------------------------------------------------------- 6. Network
if (-not $Tunnel -and -not $Lan) {
  $reply = Read-Host '    Is your phone on the same Wi-Fi network as this computer? [Y/n]'
  if ($reply -match '^[Nn]') { $Tunnel = $true }
}
Say 'Starting the app server'
Write-Host @'
    On the phone:
      1. Open Expo Go and sign in (person icon, top right) with the same Expo account.
      2. iPhone: scan the QR code below with the Camera app and tap the Expo Go banner.
         Android: tap "Scan QR code" in Expo Go. The project may also appear in Expo Go's list.
      3. Allow camera access when QR Shield asks.
    If the phone cannot connect, press Ctrl+C here and run:  .\setup.ps1 -Tunnel -SkipTests
    If Windows asks whether Node.js may use the network, allow it on private networks.
    To stop the server: Ctrl+C. To start it again later:   cd app; npx expo start
'@
if ($Tunnel) { & $npx expo start --tunnel } else { & $npx expo start }
