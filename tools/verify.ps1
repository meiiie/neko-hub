param(
    [switch]$RustOnly,
    [switch]$WebOnly,
    [switch]$SkipFmt
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Import-VcVars64 {
    if (Get-Command link.exe -ErrorAction SilentlyContinue) { return }
    $candidates = @(
        'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat',
        'C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat',
        'C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat',
        'C:\Program Files\Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat'
    )
    $vcvars = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $vcvars) { return }
    $dump = cmd.exe /c "`"$vcvars`" >nul 2>&1 && set"
    foreach ($line in $dump) {
        if ($line -match '^([^=]+)=(.*)$') {
            [System.Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
        }
    }
}

$extraPaths = @(
    'C:\Users\Admin\.cargo\bin',
    'C:\Program Files\Git\cmd',
    'C:\Program Files\nodejs',
    'C:\Users\Admin\AppData\Roaming\npm'
) | Where-Object { Test-Path $_ }
$env:Path = ($extraPaths -join ';') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path
if (-not $env:CARGO_TARGET_DIR -and (Test-Path 'C:\Users\Admin\.gravity-hub')) {
    $env:CARGO_TARGET_DIR = 'C:\Users\Admin\.gravity-hub\cargo-target'
}

$toolchain = '+1.97.1'
$sw = [System.Diagnostics.Stopwatch]::StartNew()

if (-not $WebOnly) {
    Import-VcVars64
    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        throw 'cargo not found on PATH'
    }
    if (-not $SkipFmt) {
        Write-Host '[1/3] cargo fmt --check' -ForegroundColor Cyan
        & cargo $toolchain fmt --all -- --check
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    Write-Host '[2/3] cargo clippy --workspace --all-targets -- -D warnings' -ForegroundColor Cyan
    & cargo $toolchain clippy --workspace --all-targets -- -D warnings
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host '[3/3] cargo test --workspace (unit + crate DAG + wire contract + differential)' -ForegroundColor Cyan
    & cargo $toolchain test --workspace
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

if (-not $RustOnly) {
    $pnpmCmd = $null
    if (Test-Path 'C:\Users\Admin\AppData\Roaming\npm\pnpm.cmd') {
        $pnpmCmd = 'C:\Users\Admin\AppData\Roaming\npm\pnpm.cmd'
    } else {
        $foundPnpm = Get-Command pnpm.cmd -ErrorAction SilentlyContinue
        if ($foundPnpm) { $pnpmCmd = $foundPnpm.Source }
    }
    if ($pnpmCmd) {
        Write-Host '[Web 1/2] pnpm -C web typecheck' -ForegroundColor Cyan
        & $pnpmCmd -C web typecheck
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

        Write-Host '[Web 2/2] pnpm -C web test' -ForegroundColor Cyan
        & $pnpmCmd -C web test
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } else {
        Write-Warning 'pnpm.cmd not found on this machine; skipped Web checks.'
    }
}

$sw.Stop()
Write-Host ("ALL DETERMINISTIC GATES PASSED in {0:N1}s" -f $sw.Elapsed.TotalSeconds) -ForegroundColor Green
