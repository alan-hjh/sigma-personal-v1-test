# Personal V1: run only in an explicitly authorized, separate Windows x64 build environment.
# No SDK installation, global PATH changes, application registration, or update service changes.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem) {
    throw 'A Windows x64 build host with the official MSVC Rust toolchain is required.'
}
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$out = [IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $out) {
    throw "Refusing to overwrite an existing output path: $out"
}
Push-Location $root
try {
    & node.exe --version
    if ($LASTEXITCODE -ne 0) { throw 'Node.js 24.16+ is required.' }
    & rustc.exe --version
    if ($LASTEXITCODE -ne 0) { throw 'Official Rust/MSVC toolchain >=1.92 is required.' }
    & npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    & npm.cmd run check
    if ($LASTEXITCODE -ne 0) { throw 'Frontend checks failed. Do not ship.' }
    & npm.cmd run tauri:build:portable -- --target x86_64-pc-windows-msvc --no-bundle
    if ($LASTEXITCODE -ne 0) { throw 'Portable Windows build failed.' }
    $binary = Join-Path $root 'src-tauri\target\x86_64-pc-windows-msvc\release\sigma-file-manager.exe'
    if (-not (Test-Path -LiteralPath $binary -PathType Leaf)) { throw "Expected executable was not produced: $binary" }
    New-Item -ItemType Directory -Path $out | Out-Null
    Copy-Item -LiteralPath $binary -Destination (Join-Path $out 'SigmaPersonalV1.exe')
    foreach ($name in @('LICENSE.md','README.personal.zh-CN.md','PRIVACY_POLICY.md')) {
        Copy-Item -LiteralPath (Join-Path $root $name) -Destination $out
    }
    Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $out 'SigmaPersonalV1.exe') | Format-List
    Get-Item -LiteralPath (Join-Path $out 'SigmaPersonalV1.exe') | Select-Object Name,Length
    Write-Output 'Build candidate produced. Native E2E, undo safety, and startup performance remain separate release gates.'
} finally {
    Pop-Location
}
