# SPDX-License-Identifier: GPL-3.0-or-later
# Windows native portable smoke: run ONLY on the authorized disposable test
# runner; it starts two fresh copies of the supplied candidate, never an
# installed application. A forced cleanup is a failure, never a passing close.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$PortableExe,
    [Parameter(Mandatory=$true)][string]$EvidenceDirectory
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'This smoke requires real interactive Windows.' }
$source = (Resolve-Path -LiteralPath $PortableExe).Path
if ([IO.Path]::GetExtension($source) -ne '.exe') { throw 'Expected the portable candidate EXE.' }
$evidence = [IO.Path]::GetFullPath($EvidenceDirectory)
New-Item -ItemType Directory -Path $evidence -Force | Out-Null
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes

# Do not use Process.MainWindowHandle. A Tauri single-instance plugin can
# publish a zero-size, technically WS_VISIBLE tool window with the same PID.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class SigmaSmokeWindows {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }
    public sealed class WindowInfo {
        public long Handle;
        public uint Pid;
        public string Title;
        public string ClassName;
        public bool Visible;
        public bool ToolWindow;
        public long Owner;
        public int Width, Height;
    }
    private delegate bool EnumProc(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc cb, IntPtr data);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hwnd, uint command);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)] private static extern int GetWindowTextW(IntPtr hwnd, StringBuilder text, int count);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)] private static extern int GetClassNameW(IntPtr hwnd, StringBuilder text, int count);
    [DllImport("user32.dll", ExactSpelling=true)] private static extern int GetWindowLongW(IntPtr hwnd, int index);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll", SetLastError=true, ExactSpelling=true)] private static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);

    public static WindowInfo[] Enumerate(uint pid) {
        var result = new List<WindowInfo>();
        EnumWindows(delegate(IntPtr hwnd, IntPtr ignored) {
            uint actual;
            GetWindowThreadProcessId(hwnd, out actual);
            if (actual != pid) return true;
            var title = new StringBuilder(1024);
            var className = new StringBuilder(256);
            GetWindowTextW(hwnd, title, title.Capacity);
            GetClassNameW(hwnd, className, className.Capacity);
            RECT rect;
            bool valid = GetWindowRect(hwnd, out rect);
            result.Add(new WindowInfo {
                Handle=hwnd.ToInt64(), Pid=actual, Title=title.ToString(),
                ClassName=className.ToString(), Visible=IsWindowVisible(hwnd),
                ToolWindow=(GetWindowLongW(hwnd, -20) & 0x80) != 0,
                Owner=GetWindow(hwnd, 4).ToInt64(),
                Width=valid ? rect.Right-rect.Left : 0, Height=valid ? rect.Bottom-rect.Top : 0
            });
            return true;
        }, IntPtr.Zero);
        return result.ToArray();
    }
    public static bool IsCandidateMainWindow(WindowInfo window) {
        return window.Visible && !window.ToolWindow && window.Owner == 0 &&
            window.Width > 0 && window.Height > 0 &&
            (window.Title == "Sigma File Manager Personal V1" || window.Title == "Sigma File Manager");
    }
    public static bool PostClose(long handle, uint expectedPid) {
        var hwnd = new IntPtr(handle);
        uint actual;
        if (GetWindowThreadProcessId(hwnd, out actual) == 0 || actual != expectedPid)
            throw new InvalidOperationException("Target HWND no longer belongs to candidate PID.");
        // WM_CLOSE: the same regular close event as a native X/Alt+F4.
        return PostMessageW(hwnd, 0x10, IntPtr.Zero, IntPtr.Zero);
    }
}
'@

function Write-WindowEvidence([string]$name, [Diagnostics.Process]$app) {
    $app.Refresh()
    $snapshot = if ($app.HasExited) { @() } else { @([SigmaSmokeWindows]::Enumerate([uint32]$app.Id)) }
    ConvertTo-Json -InputObject @($snapshot) -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence "$name-windows.json") -Encoding UTF8
}

function Get-RelatedProcesses([int]$appId, [string]$profileRoot, $known=@()) {
    # Record only this app's descendants and WebView2 processes tied to the
    # newly created profile; never kill or report unrelated Windows processes.
    $all = @(Get-CimInstance Win32_Process)
    # The unique run leaf also matches path aliases (e.g. RUNNER~1 vs runneradmin).
    $runLeaf = Split-Path (Split-Path $profileRoot -Parent) -Leaf
    $ids = [Collections.Generic.HashSet[int]]::new()
    [void]$ids.Add($appId)
    do {
        $previous = $ids.Count
        foreach ($proc in $all) {
            if ($ids.Contains([int]$proc.ParentProcessId)) { [void]$ids.Add([int]$proc.ProcessId) }
        }
    } while ($ids.Count -ne $previous)
    @($all | Where-Object {
        $entry = $_
        $sameKnownProcess = @($known | Where-Object {
            $_.ProcessId -eq $entry.ProcessId -and $_.CreationDate -eq $entry.CreationDate
        }).Count -gt 0
        $knownProfile = $entry.Name -ieq 'msedgewebview2.exe' -and
            $entry.CommandLine -and ($entry.CommandLine.IndexOf($profileRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                $entry.CommandLine.IndexOf($runLeaf, [StringComparison]::OrdinalIgnoreCase) -ge 0)
        $ids.Contains([int]$entry.ProcessId) -or $sameKnownProcess -or $knownProfile
    } | Select-Object ProcessId, ParentProcessId, Name, CreationDate)
}

function Wait-ForRealWindow([Diagnostics.Process]$app) {
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        $app.Refresh()
        if ($app.HasExited) { throw "Portable process exited early ($($app.ExitCode))." }
        $windows = @([SigmaSmokeWindows]::Enumerate([uint32]$app.Id) | Where-Object {
            [SigmaSmokeWindows]::IsCandidateMainWindow($_)
        })
        if ($windows.Count -gt 1) { throw 'More than one matching real main HWND; refusing to guess.' }
        if ($windows.Count -eq 1) {
            return [pscustomobject]@{ Main=$windows[0]; Milliseconds=$watch.ElapsedMilliseconds }
        }
        Start-Sleep -Milliseconds 100
    } while ($watch.ElapsedMilliseconds -lt 30000)
    throw 'No actual visible non-tool main window within 30 seconds.'
}

function Wait-ForCloseButton([long]$handle) {
    # The real, accessible titlebar button is a readiness condition and the
    # entry point for the second smoke. Do not simulate JS or call app.exit().
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$handle)
        $type = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::Button)
        $name = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::NameProperty, 'Close window')
        $condition = [System.Windows.Automation.AndCondition]::new([System.Windows.Automation.Condition[]]@($type,$name))
        $buttons = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$condition)
        if ($buttons.Count -gt 1) { throw 'Ambiguous titlebar close button.' }
        if ($buttons.Count -eq 1 -and $buttons[0].Current.IsEnabled) {
            return $buttons[0]
        }
        Start-Sleep -Milliseconds 200
    } while ($watch.ElapsedMilliseconds -lt 30000)
    throw 'Real titlebar close button was not exposed through Windows UI Automation within 30s.'
}

function Invoke-CloseSmoke([string]$mode) {
    $fresh = Join-Path ([IO.Path]::GetTempPath()) ("sigma-personal-v1-smoke-$mode-" + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $fresh | Out-Null
    $exe = Join-Path $fresh 'SigmaPersonalV1.exe'
    Copy-Item -LiteralPath $source -Destination $exe
    $profileRoot = Join-Path $fresh 'sigma-personal-v1-data'
    $stdout = Join-Path $evidence "$mode-stdout.txt"
    $stderr = Join-Path $evidence "$mode-stderr.txt"
    $app = Start-Process -FilePath $exe -WorkingDirectory $fresh -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    $processStarted = $app.StartTime
    try {
        $window = Wait-ForRealWindow $app
        Write-WindowEvidence "$mode-before-close" $app
        $app.Refresh()
        "window_handle_visible_ms=$($window.Milliseconds) verified_hwnd=$($window.Main.Handle) dotnet_heuristic_hwnd=$($app.MainWindowHandle.ToInt64()) pid=$($app.Id) (not p95)" |
            Set-Content -LiteralPath (Join-Path $evidence "$mode-result.txt")
        if (-not (Test-Path -LiteralPath $profileRoot -PathType Container)) { throw 'Independent portable sidecar folder not observed.' }
        $closeButton = if ($mode -eq 'titlebar') { Wait-ForCloseButton $window.Main.Handle }
        $related = @(Get-RelatedProcesses $app.Id $profileRoot)
        ConvertTo-Json -InputObject $related -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence "$mode-processes-before.json") -Encoding UTF8

        $closeClock = [Diagnostics.Stopwatch]::StartNew()
        if ($mode -eq 'system') {
            if (-not [SigmaSmokeWindows]::PostClose($window.Main.Handle, [uint32]$app.Id)) { throw 'WM_CLOSE was not posted to the verified real main window.' }
        } else {
            $pattern = $closeButton.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
            $pattern.Invoke()
        }

        # Same 15s main-process gate as the original smoke; time to send the
        # request is included. No process termination is used to achieve PASS.
        $remaining = [Math]::Max(0, 15000 - [int]$closeClock.ElapsedMilliseconds)
        if (-not $app.WaitForExit($remaining) -or $closeClock.ElapsedMilliseconds -gt 15000) {
            throw 'Idle close did not exit the portable process within 15s.'
        }
        if ($app.ExitCode -ne 0) { throw "Portable exited with code $($app.ExitCode), not a clean close." }
        "clean_exit_ms=$($closeClock.ElapsedMilliseconds); exit_code=0" |
            Add-Content -LiteralPath (Join-Path $evidence "$mode-result.txt")

        # Runtime subprocesses can take time after the host exits. Give only
        # those processes a separate bounded cleanup observation (not a host
        # close timeout extension); report residual descendants as failure.
        $childrenWatch = [Diagnostics.Stopwatch]::StartNew()
        do {
            $left = @(Get-RelatedProcesses $app.Id $profileRoot $related | Where-Object { $_.ProcessId -ne $app.Id })
            if ($left.Count -eq 0) { break }
            Start-Sleep -Milliseconds 250
        } while ($childrenWatch.ElapsedMilliseconds -lt 15000)
        ConvertTo-Json -InputObject $left -Depth 5 | Set-Content -LiteralPath (Join-Path $evidence "$mode-processes-after.json") -Encoding UTF8
        if ($left.Count -gt 0) { throw 'Candidate-related processes remain after clean host exit.' }
        'PASS: observed same candidate main window, sidecar, native close path and clean process exit.' |
            Add-Content -LiteralPath (Join-Path $evidence "$mode-result.txt")
    } catch {
        "FAIL: $_" | Add-Content -LiteralPath (Join-Path $evidence "$mode-result.txt")
        Write-WindowEvidence "$mode-failure" $app
        ConvertTo-Json -InputObject @(Get-RelatedProcesses $app.Id $profileRoot) -Depth 5 |
            Set-Content -LiteralPath (Join-Path $evidence "$mode-processes-failure.json") -Encoding UTF8
        throw
    } finally {
        $app.Refresh()
        if (-not $app.HasExited -and $app.StartTime -eq $processStarted) {
            # Only this exact newly launched process, only after recording FAIL.
            # This cleanup cannot change a failure into a success.
            Stop-Process -Id $app.Id -Force
            'Failure cleanup: terminated the exact test process after recording evidence.' |
                Add-Content -LiteralPath (Join-Path $evidence "$mode-result.txt")
        }
        # Preserve the isolated scratch path for native diagnostics. This
        # runs on an ephemeral authorized runner, never the user's computer.
        "scratch=$fresh" | Add-Content -LiteralPath (Join-Path $evidence "$mode-result.txt")
        $app.Dispose()
    }
}

$failures = @()
foreach ($mode in @('system', 'titlebar')) {
    try { Invoke-CloseSmoke $mode }
    catch { $failures += "$mode : $_" }
}
if ($failures.Count -gt 0) { throw ($failures -join [Environment]::NewLine) }
'Both real close paths passed; neither required forced cleanup.' | Set-Content -LiteralPath (Join-Path $evidence 'release-smoke.txt')
