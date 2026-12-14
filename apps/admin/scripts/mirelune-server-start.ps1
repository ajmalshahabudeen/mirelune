<#
.SYNOPSIS
    One-click resilient Kiri launcher for Mirelune Admin stack.
.DESCRIPTION
    Ensures Kiri WSL2 engine is running, mounts all physically connected drives
    (C:\ plus fixed & removable drives), generates compose.override.yaml,
    validates ports (38466, 38468, 5067, 6367), builds/starts all services with
    auto-retries and auto-error-fixing, and verifies live healthchecks.
#>
[CmdletBinding()]
param(
    [switch]$Rebuild,
    [switch]$NoBuild,
    [switch]$Down,
    [switch]$Status,
    [switch]$Logs,
    [Alias("no-pause")]
    [switch]$NoPause,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArgs
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Support GNU-style CLI flags forwarded from .bat (e.g. --rebuild, --no-build)
foreach ($arg in ($ExtraArgs | Where-Object { $_ })) {
    switch -Regex ($arg.ToLowerInvariant()) {
        "^--rebuild$"  { $Rebuild = $true }
        "^--no-build$" { $NoBuild = $true }
        "^--down$"     { $Down = $true }
        "^--status$"   { $Status = $true }
        "^--logs$"     { $Logs = $true }
        "^--no-pause$" { $NoPause = $true }
    }
}

$AdminDir = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $AdminDir "logs"
if (-not (Test-Path -LiteralPath $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
}
$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$LogFile = Join-Path $LogDir "mirelune-server-$Timestamp.log"
$LatestLog = Join-Path $LogDir "latest.log"

$Esc = [char]27
$Colors = @{
    RESET   = "$Esc[0m"
    BOLD    = "$Esc[1m"
    DIM     = "$Esc[90m"
    INFO    = "$Esc[36m"
    STEP    = "$Esc[1;34m"
    KIRI    = "$Esc[35m"
    DRIVE   = "$Esc[94m"
    FIX     = "$Esc[33m"
    RETRY   = "$Esc[93m"
    HEALTH  = "$Esc[96m"
    OK      = "$Esc[32m"
    WARN    = "$Esc[33m"
    ERROR   = "$Esc[31m"
}

function Write-Log {
    param(
        [Parameter(Mandatory = $true)][string]$Tag,
        [Parameter(Mandatory = $true)][string]$Message
    )
    $now = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $upperTag = $Tag.ToUpperInvariant()
    $padded = "[$upperTag]".PadRight(9)
    $color = if ($Colors.ContainsKey($upperTag)) { $Colors[$upperTag] } else { $Colors.INFO }

    Write-Host "$($Colors.DIM)$now$($Colors.RESET) $color$padded$($Colors.RESET) $Message"
    Add-Content -LiteralPath $LogFile -Value "$now $padded $Message" -Encoding UTF8
}

function Invoke-External {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @(),
        [switch]$StreamOutput,
        [switch]$IgnoreStderrNoise
    )
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        if ($StreamOutput) {
            & $FilePath @Arguments 2>&1 | ForEach-Object {
                $line = $_.ToString()
                if ($IgnoreStderrNoise -and $line -match '^wsl:\s+Failed to translate') {
                    return
                }
                Write-Host "    $line"
                Add-Content -LiteralPath $LogFile -Value "    $line" -Encoding UTF8
            }
            return @{
                ExitCode = $LASTEXITCODE
                Output   = @()
            }
        }
        $raw = & $FilePath @Arguments 2>&1
        $code = $LASTEXITCODE
        $lines = @(
            $raw | ForEach-Object { $_.ToString() } | Where-Object {
                -not ($IgnoreStderrNoise -and $_ -match '^wsl:\s+Failed to translate')
            }
        )
        return @{
            ExitCode = $code
            Output   = $lines
        }
    } finally {
        $ErrorActionPreference = $prevPref
    }
}

function Invoke-WithRetry {
    param(
        [Parameter(Mandatory = $true)][string]$Label,
        [Parameter(Mandatory = $true)][scriptblock]$Action,
        [int]$MaxAttempts = 3,
        [int]$InitialDelaySec = 3,
        [scriptblock]$OnFailure = $null
    )
    for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
        try {
            return & $Action $attempt
        } catch {
            $errMsg = $_.Exception.Message
            if ($attempt -ge $MaxAttempts) {
                throw "$Label failed after $MaxAttempts attempts: $errMsg"
            }
            Write-Log "RETRY" "$Label attempt $attempt/$MaxAttempts failed: $errMsg"
            if ($OnFailure) {
                try {
                    & $OnFailure $attempt $errMsg
                } catch {
                    Write-Log "WARN" "Auto-fix handler warning: $($_.Exception.Message)"
                }
            }
            $delay = $InitialDelaySec * $attempt
            Write-Log "INFO" "Waiting ${delay}s before retry..."
            Start-Sleep -Seconds $delay
        }
    }
}

function Ensure-EnvFile {
    $envPath = Join-Path $AdminDir ".env"
    $examplePath = Join-Path $AdminDir ".env.example"
    if (-not (Test-Path -LiteralPath $envPath)) {
        if (Test-Path -LiteralPath $examplePath) {
            Copy-Item -LiteralPath $examplePath -Destination $envPath -Force
            Write-Log "FIX" "Created missing .env from .env.example"
        } else {
            throw "Missing both .env and .env.example in $AdminDir"
        }
    }

    $cfg = @{
        ADMIN_PORT    = "38466"
        FASTAPI_PORT  = "38468"
        POSTGRES_PORT = "5067"
        REDIS_PORT    = "6367"
    }
    foreach ($line in (Get-Content -LiteralPath $envPath)) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
        $idx = $trimmed.IndexOf("=")
        if ($idx -lt 1) { continue }
        $key = $trimmed.Substring(0, $idx).Trim()
        $val = $trimmed.Substring($idx + 1).Trim().Trim('"').Trim("'")
        $cfg[$key] = $val
        [Environment]::SetEnvironmentVariable($key, $val, "Process")
    }
    $env:COMPOSE_CONVERT_WINDOWS_PATHS = "1"
    $env:COMPOSE_BAKE = "false"
    if (-not $env:KIRI_NATIVE_BUILD) {
        $env:KIRI_NATIVE_BUILD = "1"
    }
    return $cfg
}

function Ensure-KiriCli {
    $kiriBin = Join-Path $env:LOCALAPPDATA "Kiri\bin"
    if ((Test-Path -LiteralPath $kiriBin) -and ($env:Path -notlike "*$kiriBin*")) {
        $env:Path = "$kiriBin;$env:Path"
        Write-Log "FIX" "Added $kiriBin to process PATH"
    }
    if (-not (Get-Command kiri -ErrorAction SilentlyContinue)) {
        throw "Kiri CLI not found. Install Kiri from https://docs.runkiri.com/ first."
    }
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw "Docker CLI (bundled with Kiri) not found in PATH or $kiriBin."
    }
}

function Ensure-KiriEngineRunning {
    Write-Log "KIRI" "Checking Kiri engine status..."
    $statusRes = Invoke-External -FilePath "kiri" -Arguments @("engine", "status", "--json")
    $running = $false
    if ($statusRes.ExitCode -eq 0 -and $statusRes.Output.Count -gt 0) {
        try {
            $parsed = ($statusRes.Output -join "`n") | ConvertFrom-Json
            if ($parsed.state -eq "running" -and -not $parsed.stopped) {
                $running = $true
                Write-Log "OK" "Kiri $($parsed.version) running (socket: $($parsed.socket))"
            }
        } catch {
            $running = $false
        }
    }

    if (-not $running) {
        Write-Log "FIX" "Kiri engine is stopped or sleeping. Starting Kiri..."
        $startRes = Invoke-External -FilePath "kiri" -Arguments @("start")
        if ($startRes.ExitCode -ne 0) {
            $engRes = Invoke-External -FilePath "kiri" -Arguments @("engine", "start")
            if ($engRes.ExitCode -ne 0) {
                $winExe = Join-Path $env:LOCALAPPDATA "Kiri\kiri-win.exe"
                if (Test-Path -LiteralPath $winExe) {
                    Write-Log "FIX" "Launching kiri-win.exe desktop companion..."
                    Start-Process -FilePath $winExe | Out-Null
                }
            }
        }

        $ready = $false
        for ($i = 1; $i -le 20; $i++) {
            Start-Sleep -Seconds 2
            $poll = Invoke-External -FilePath "kiri" -Arguments @("engine", "status", "--json")
            if ($poll.ExitCode -eq 0 -and $poll.Output.Count -gt 0) {
                try {
                    $parsed = ($poll.Output -join "`n") | ConvertFrom-Json
                    if ($parsed.state -eq "running" -and -not $parsed.stopped) {
                        $ready = $true
                        Write-Log "OK" "Kiri engine became ready after ${i} check(s)"
                        break
                    }
                } catch {
                    # Keep polling until JSON responds cleanly
                }
            }
            Write-Log "INFO" "Waiting for Kiri engine socket ($i/20)..."
        }
        if (-not $ready) {
            throw "Kiri engine did not reach running state in time."
        }
    }

    $ctxRes = Invoke-External -FilePath "docker" -Arguments @("context", "show")
    $currentCtx = ($ctxRes.Output -join "").Trim()
    if ($currentCtx -ne "kiri") {
        Write-Log "FIX" "Active Docker context is '$currentCtx'. Switching to 'kiri'..."
        $setupRes = Invoke-External -FilePath "kiri" -Arguments @("setup", "--use")
        if ($setupRes.ExitCode -ne 0) {
            $useRes = Invoke-External -FilePath "docker" -Arguments @("context", "use", "kiri")
            if ($useRes.ExitCode -ne 0) {
                throw "Failed to select 'kiri' Docker context."
            }
        }
        Write-Log "OK" "Docker context set to 'kiri'"
    }

    $docRes = Invoke-External -FilePath "kiri" -Arguments @("doctor", "--json")
    if ($docRes.ExitCode -eq 0 -and $docRes.Output.Count -gt 0) {
        try {
            $doc = ($docRes.Output -join "`n") | ConvertFrom-Json
            foreach ($chk in $doc.checks) {
                if ($chk.status -eq "fail" -or $chk.status -eq "error") {
                    Write-Log "WARN" "kiri doctor [$($chk.name)]: $($chk.detail)"
                }
            }
        } catch {
            # Ignore non-JSON doctor output
        }
    }
}

function Get-KiriWslDistro {
    $setupPath = Join-Path $env:LOCALAPPDATA "Kiri\setup.json"
    if (Test-Path -LiteralPath $setupPath) {
        try {
            $json = Get-Content -LiteralPath $setupPath -Raw | ConvertFrom-Json
            if ($json.distro) {
                return [string]$json.distro
            }
        } catch {
            Write-Log "WARN" "Could not parse $setupPath; defaulting WSL distro to Ubuntu"
        }
    }
    return "Ubuntu"
}

function Sync-PhysicalDrives {
    Write-Log "DRIVE" "Scanning all physically connected Windows drives (Fixed + Removable)..."
    $distro = Get-KiriWslDistro
    $hasWsl = [bool](Get-Command wsl.exe -ErrorAction SilentlyContinue)

    $disks = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DriveType = 2 OR DriveType = 3" |
        Sort-Object DeviceID

    $readyDrives = @()
    foreach ($disk in $disks) {
        $letter = $disk.DeviceID.TrimEnd(":").ToUpperInvariant()
        $root = "${letter}:\"
        try {
            $driveInfo = [System.IO.DriveInfo]::new($letter)
            if (-not $driveInfo.IsReady) {
                Write-Log "WARN" "Skipping drive $root (not ready / empty slot)"
                continue
            }
        } catch {
            Write-Log "WARN" "Skipping drive $root ($($_.Exception.Message))"
            continue
        }

        $volLabel = if ($disk.VolumeName) { $disk.VolumeName } else { "Unlabeled" }
        $fs = if ($disk.FileSystem) { $disk.FileSystem } else { "UnknownFS" }
        $kind = if ($disk.DriveType -eq 2) { "Removable" } else { "Fixed" }
        $lower = $letter.ToLowerInvariant()
        Write-Log "DRIVE" "Detected $root ($kind, $fs, '$volLabel') -> /drives/$lower"

        if ($hasWsl) {
            $checkCmd = "mountpoint -q /mnt/$lower && ls /mnt/$lower >/dev/null 2>&1"
            $checkRes = Invoke-External -FilePath "wsl.exe" -Arguments @("-d", $distro, "-u", "root", "--exec", "sh", "-c", $checkCmd) -IgnoreStderrNoise
            if ($checkRes.ExitCode -ne 0) {
                Write-Log "FIX" "Mounting $root into Kiri WSL2 ($distro) at /mnt/$lower..."
                $mountCmd = "umount -l /mnt/$lower 2>/dev/null || true; mkdir -p /mnt/$lower && mount -t drvfs ${letter}: /mnt/$lower -o uid=1000,gid=1000"
                $mountRes = Invoke-External -FilePath "wsl.exe" -Arguments @("-d", $distro, "-u", "root", "--exec", "sh", "-c", $mountCmd) -IgnoreStderrNoise
                if ($mountRes.ExitCode -ne 0) {
                    Write-Log "WARN" "Could not mount $root in WSL2 ($($mountRes.Output -join ' ')). Skipping mount."
                    continue
                }
                Write-Log "OK" "Mounted $root at /mnt/$lower inside WSL2"
            }
        }

        $readyDrives += [PSCustomObject]@{
            Letter    = $letter
            Lower     = $lower
            HostMount = "${letter}:/:/drives/${lower}:rw"
        }
    }

    if ($readyDrives.Count -eq 0) {
        throw "No readable physical drives detected on this machine."
    }

    $overridePath = Join-Path $AdminDir "compose.override.yaml"
    $lines = @(
        "# Auto-generated by mirelune-server-start.ps1 on $(Get-Date -Format s)",
        "# Connects all physically attached drives (RW) into FastAPI & Dramatiq.",
        "services:",
        "  api:",
        "    volumes:"
    )
    foreach ($d in $readyDrives) {
        $lines += "      - '$($d.HostMount)'"
    }
    $lines += @(
        "  worker:",
        "    volumes:"
    )
    foreach ($d in $readyDrives) {
        $lines += "      - '$($d.HostMount)'"
    }

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($overridePath, $lines, $utf8NoBom)
    Write-Log "OK" "Updated compose.override.yaml with $($readyDrives.Count) physical drive(s): $(($readyDrives.Letter -join ':, ')):"
    return $readyDrives
}

function Sync-ContainerDriveMounts {
    param([Parameter(Mandatory = $true)][object[]]$Drives)
    if (-not (Get-Command wsl.exe -ErrorAction SilentlyContinue)) { return }

    # After a reboot Kiri can restart the services before removable drives
    # are mounted. Compose can then reuse healthy containers bound to empty dirs.
    $hostPaths = @($Drives | ForEach-Object { "/mnt/$($_.Lower)" })
    $paths = @($Drives | ForEach-Object { "/drives/$($_.Lower)" })
    $hostIds = Invoke-External -FilePath "wsl.exe" -Arguments (@("-d", (Get-KiriWslDistro), "--exec", "stat", "-c", "%d") + $hostPaths) -IgnoreStderrNoise
    $expected = @($hostIds.Output | Where-Object { $_ -match '^\d+$' })
    if ($hostIds.ExitCode -ne 0 -or $expected.Count -ne $paths.Count) {
        throw "Could not verify the physical drive IDs in WSL."
    }

    $compose = @("--context", "kiri", "compose", "-f", "compose.yaml", "-f", "compose.override.yaml")
    foreach ($service in @("api", "worker")) {
        $check = $compose + @("exec", "-T", $service, "stat", "-c", "%d") + $paths
        $actual = Invoke-External -FilePath "docker" -Arguments $check
        if ($actual.ExitCode -eq 0 -and ($actual.Output -join ",") -eq ($expected -join ",")) { continue }

        Write-Log "FIX" "Refreshing stale physical drive bindings in $service..."
        $restart = Invoke-External -FilePath "docker" -Arguments ($compose + @("restart", $service))
        if ($restart.ExitCode -ne 0) { throw "Could not restart $service to refresh its drive bindings." }
        Invoke-WithRetry -Label "$service drive verification" -MaxAttempts 3 -Action {
            $verified = Invoke-External -FilePath "docker" -Arguments $check
            if ($verified.ExitCode -ne 0 -or ($verified.Output -join ",") -ne ($expected -join ",")) {
                throw "Drive bindings in $service still differ from WSL. Reconnect the drives and run the launcher again."
            }
        }
    }
    Write-Log "OK" "Verified physical drive bindings inside the API and scanner."
}

function Assert-PortsAvailable {
    param([hashtable]$PortCfg)
    $requiredPorts = @(
        @{ Name = "Next.js Admin"; Port = [int]$PortCfg.ADMIN_PORT; Container = "mirelune-admin-web" },
        @{ Name = "FastAPI";       Port = [int]$PortCfg.FASTAPI_PORT; Container = "mirelune-admin-api" },
        @{ Name = "PostgreSQL (loopback)"; Port = [int]$PortCfg.POSTGRES_PORT; Container = "mirelune-admin-postgres" }
    )

    $psRes = Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "ps", "-a", "--format", "{{.Names}}|{{.State}}|{{.Ports}}")
    $mireluneExited = @()
    $externalBoundPorts = @{}

    foreach ($line in $psRes.Output) {
        $parts = $line -split "\|", 3
        if ($parts.Count -lt 3) { continue }
        $cName = $parts[0]
        $cState = $parts[1]
        $cPorts = $parts[2]
        if ($cName -like "mirelune-admin-*") {
            if ($cState -ne "running") {
                $mireluneExited += $cName
            }
            continue
        }
        foreach ($item in $requiredPorts) {
            if ($cPorts -match ":(\b$($item.Port)\b)->") {
                $externalBoundPorts[$item.Port] = "Kiri container '$cName' ($cState)"
            }
        }
    }

    if ($mireluneExited.Count -gt 0) {
        Write-Log "FIX" "Cleaning stale exited Mirelune containers: $($mireluneExited -join ', ')"
        Invoke-External -FilePath "docker" -Arguments (@("--context", "kiri", "rm", "-f") + $mireluneExited) | Out-Null
    }

    foreach ($item in $requiredPorts) {
        $p = $item.Port
        if ($externalBoundPorts.ContainsKey($p)) {
            throw "Port $p ($($item.Name)) is already in use by $($externalBoundPorts[$p]). Update .env to another free port."
        }
        # Check host listeners not owned by Kiri's container port forwarder
        $listeners = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
        if ($listeners) {
            foreach ($conn in $listeners) {
                $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
                $procName = if ($proc) { $proc.ProcessName } else { "PID $($conn.OwningProcess)" }
                if ($procName -notmatch '^kiri') {
                    # Confirm whether our own Mirelune container already owns this port
                    $ownRunning = $psRes.Output | Where-Object { $_ -like "$($item.Container)|running|*" }
                    if (-not $ownRunning) {
                        throw "Host port $p ($($item.Name)) is currently bound by process '$procName' (PID $($conn.OwningProcess))."
                    }
                }
            }
        }
    }
    Write-Log "OK" "Verified host ports ($($PortCfg.ADMIN_PORT), $($PortCfg.FASTAPI_PORT)) and loopback Postgres ($($PortCfg.POSTGRES_PORT)) are conflict-free (Redis/Dramatiq internal-only)"
}

function Ensure-ImagesBuilt {
    if ($NoBuild) {
        $backendImg = Invoke-External -FilePath "kiri" -Arguments @("image", "inspect", "mirelune-admin-backend:local")
        $webImg = Invoke-External -FilePath "kiri" -Arguments @("image", "inspect", "mirelune-admin-web:local")
        if ($backendImg.ExitCode -eq 0 -and $webImg.ExitCode -eq 0) {
            Write-Log "INFO" "Using existing local Mirelune images (--no-build)"
            return
        }
        Write-Log "WARN" "Local images missing; building images despite --no-build..."
    }

    $builderMode = if ($env:KIRI_NATIVE_BUILD -eq "0") { "buildkit" } else { "forge" }
    $backendArgs = @("build", "--builder", $builderMode, "-t", "mirelune-admin-backend:local")
    $webArgs = @("build", "--builder", $builderMode, "-t", "mirelune-admin-web:local", "-f", (Join-Path $AdminDir "Dockerfile"))
    if ($Rebuild) {
        $backendArgs += "--no-cache"
        $webArgs += "--no-cache"
    }
    $backendArgs += (Join-Path $AdminDir "backend")
    $repoRoot = Split-Path -Parent (Split-Path -Parent $AdminDir)
    $webArgs += $repoRoot

    Write-Log "STEP" "Building mirelune-admin-backend:local with Kiri ($builderMode)..."
    $bRes = Invoke-External -FilePath "kiri" -Arguments $backendArgs -StreamOutput
    if ($bRes.ExitCode -ne 0) {
        throw "kiri build backend failed with exit code $($bRes.ExitCode)"
    }

    Write-Log "STEP" "Building mirelune-admin-web:local with Kiri ($builderMode)..."
    $wRes = Invoke-External -FilePath "kiri" -Arguments $webArgs -StreamOutput
    if ($wRes.ExitCode -ne 0) {
        throw "kiri build admin web failed with exit code $($wRes.ExitCode)"
    }
    Write-Log "OK" "Built mirelune-admin-backend:local and mirelune-admin-web:local"
}

function Invoke-ComposeUp {
    Ensure-ImagesBuilt
    $composeArgs = @("--context", "kiri", "compose", "-f", "compose.yaml", "-f", "compose.override.yaml", "up", "-d", "--no-build", "--remove-orphans")
    $res = Invoke-External -FilePath "docker" -Arguments $composeArgs -StreamOutput
    if ($res.ExitCode -ne 0) {
        throw "docker compose up failed with exit code $($res.ExitCode)"
    }
}

function AutoFix-ComposeFailure {
    param([int]$Attempt, [string]$ErrorMsg)
    Write-Log "FIX" "Applying automatic recovery after failure (attempt $Attempt)..."
    if ($ErrorMsg -match 'compose up failed|conflict|network|already in use|exited') {
        $diagLogs = Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "compose", "-f", "compose.yaml", "logs", "--tail=30")
        foreach ($line in $diagLogs.Output) {
            Write-Log "WARN" $line
        }
        Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "compose", "-f", "compose.yaml", "down", "--remove-orphans") | Out-Null
    }
    Ensure-KiriEngineRunning
}

function Invoke-LocalJsonGet {
    param([Parameter(Mandatory = $true)][string]$Url)
    # Bypass system/shell HTTP proxies when checking local container ports
    $req = [System.Net.HttpWebRequest]::Create($Url)
    $req.Method = "GET"
    $req.Timeout = 5000
    $req.Proxy = $null
    $resp = $req.GetResponse()
    try {
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        return ($reader.ReadToEnd() | ConvertFrom-Json)
    } finally {
        $resp.Close()
    }
}

function Wait-StackHealthy {
    param([hashtable]$PortCfg)
    Write-Log "HEALTH" "Waiting for Postgres, Redis, FastAPI, Dramatiq Worker, and Admin UI to become healthy..."
    $services = @("postgres", "redis", "api", "worker", "admin")
    $restartedOnce = @{}
    $deadline = (Get-Date).AddMinutes(3)

    while ((Get-Date) -lt $deadline) {
        $psJson = Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "compose", "-f", "compose.yaml", "-f", "compose.override.yaml", "ps", "--format", "json")
        $states = @{}
        foreach ($line in $psJson.Output) {
            $trimmed = $line.Trim()
            if (-not $trimmed) { continue }
            try {
                $obj = $trimmed | ConvertFrom-Json
                if ($obj -is [System.Array]) {
                    foreach ($item in $obj) { $states[$item.Service] = $item }
                } else {
                    $states[$obj.Service] = $obj
                }
            } catch {
                continue
            }
        }

        $allHealthy = $true
        foreach ($svc in $services) {
            if (-not $states.ContainsKey($svc)) {
                $allHealthy = $false
                continue
            }
            $entry = $states[$svc]
            $state = [string]$entry.State
            $health = [string]$entry.Health

            if ($state -eq "exited" -or $health -eq "unhealthy") {
                $allHealthy = $false
                if (-not $restartedOnce.ContainsKey($svc)) {
                    $restartedOnce[$svc] = $true
                    Write-Log "WARN" "Service '$svc' is $state/$health. Capturing logs and auto-restarting once..."
                    $tail = Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "compose", "-f", "compose.yaml", "-f", "compose.override.yaml", "logs", "--tail=25", $svc)
                    foreach ($l in $tail.Output) { Write-Log "WARN" "[$svc] $l" }
                    Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "compose", "-f", "compose.yaml", "-f", "compose.override.yaml", "restart", $svc) | Out-Null
                } else {
                    throw "Service '$svc' remained $state/$health after auto-restart."
                }
            } elseif ($health -ne "healthy") {
                $allHealthy = $false
            }
        }

        if ($allHealthy) {
            try {
                $apiHealth = Invoke-LocalJsonGet -Url "http://127.0.0.1:$($PortCfg.FASTAPI_PORT)/health"
                $adminHealth = Invoke-LocalJsonGet -Url "http://127.0.0.1:$($PortCfg.ADMIN_PORT)/api/health"
                if ($apiHealth.ok -and $adminHealth.ok) {
                    Write-Log "OK" "All 5 services passed container & HTTP healthchecks!"
                    return
                }
            } catch {
                Write-Log "INFO" "Containers healthy; waiting for host port forwarding to settle..."
            }
        }
        Start-Sleep -Seconds 3
    }
    throw "Timed out waiting for all Mirelune services to become healthy."
}

Push-Location $AdminDir
try {
    Write-Log "STEP" "=== Mirelune Admin Kiri Server Launcher ==="
    Write-Log "INFO" "Working directory: $AdminDir"
    Write-Log "INFO" "Log file: $LogFile"

    $portCfg = Ensure-EnvFile
    Ensure-KiriCli
    Ensure-KiriEngineRunning

    if ($Down) {
        Write-Log "STEP" "Stopping Mirelune Admin stack..."
        $downArgs = @("--context", "kiri", "compose", "-f", "compose.yaml")
        if (Test-Path -LiteralPath (Join-Path $AdminDir "compose.override.yaml")) {
            $downArgs += @("-f", "compose.override.yaml")
        }
        $downArgs += @("down", "--remove-orphans")
        $res = Invoke-External -FilePath "docker" -Arguments $downArgs -StreamOutput
        if ($res.ExitCode -ne 0) { throw "Failed to stop stack (exit $($res.ExitCode))" }
        Write-Log "OK" "Mirelune Admin stack stopped."
        exit 0
    }

    if ($Status) {
        Write-Log "STEP" "Current Mirelune Admin container status:"
        Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "compose", "-f", "compose.yaml", "ps") -StreamOutput | Out-Null
        exit 0
    }

    if ($Logs) {
        Write-Log "STEP" "Streaming Mirelune Admin container logs (Ctrl+C to exit)..."
        Invoke-External -FilePath "docker" -Arguments @("--context", "kiri", "compose", "-f", "compose.yaml", "logs", "-f", "--tail=100") -StreamOutput | Out-Null
        exit 0
    }

    $drives = Invoke-WithRetry -Label "Physical drive discovery & WSL2 mount" -MaxAttempts 2 -Action {
        Sync-PhysicalDrives
    }

    Assert-PortsAvailable -PortCfg $portCfg

    Write-Log "STEP" "Starting Kiri Compose stack (Host: Admin:$($portCfg.ADMIN_PORT), FastAPI:$($portCfg.FASTAPI_PORT) | Loopback: Postgres:$($portCfg.POSTGRES_PORT) | Internal: Redis:$($portCfg.REDIS_PORT), Dramatiq)..."
    Invoke-WithRetry -Label "Compose up" -MaxAttempts 3 -InitialDelaySec 3 -Action {
        Invoke-ComposeUp
    } -OnFailure {
        param($attempt, $errMsg)
        AutoFix-ComposeFailure -Attempt $attempt -ErrorMsg $errMsg
    }

    Sync-ContainerDriveMounts -Drives $drives
    Wait-StackHealthy -PortCfg $portCfg

    if (Get-Command bun -ErrorAction SilentlyContinue) {
        $repoRoot = Split-Path -Parent (Split-Path -Parent $AdminDir)
        $dbDir = Join-Path $repoRoot "packages\db"
        if (Test-Path -LiteralPath $dbDir) {
            Write-Log "STEP" "Syncing Prisma Better Auth schema to PostgreSQL (127.0.0.1:$($portCfg.POSTGRES_PORT))..."
            $pushRes = Invoke-External -FilePath "bun" -Arguments @("run", "--cwd", $dbDir, "db:push")
            if ($pushRes.ExitCode -eq 0) {
                Write-Log "OK" "Prisma schema synchronized with PostgreSQL"
            } else {
                Write-Log "WARN" "Prisma db:push returned exit code $($pushRes.ExitCode): $($pushRes.Output -join ' ')"
            }
        }
    }

    Write-Log "OK" "========================================================"
    Write-Log "OK" "Mirelune Admin Server is LIVE on Kiri!"
    Write-Log "OK" "  Admin Web UI : http://localhost:$($portCfg.ADMIN_PORT)"
    Write-Log "OK" "  FastAPI Docs : http://localhost:$($portCfg.FASTAPI_PORT)/docs"
    Write-Log "OK" "  Postgres (lo): 127.0.0.1:$($portCfg.POSTGRES_PORT) (loopback-only for @workspace/db)"
    Write-Log "OK" "  Internal Net : redis:$($portCfg.REDIS_PORT), worker (isolated)"
    Write-Log "OK" "  Drives (:rw) : $(($drives | ForEach-Object { "$($_.Letter): -> /drives/$($_.Lower)" }) -join ', ')"
    Write-Log "OK" "========================================================"
} catch {
    Write-Log "ERROR" $_.Exception.Message
    Write-Log "INFO" "Inspect full log at: $LogFile"
    exit 1
} finally {
    if (Test-Path -LiteralPath $LogFile) {
        Copy-Item -LiteralPath $LogFile -Destination $LatestLog -Force -ErrorAction SilentlyContinue
    }
    Pop-Location
}
