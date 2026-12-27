const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const DEFAULT_WORK_AREA = { x: 0, y: 0, width: 1280, height: 800 };
const DEFAULT_GRID_GAP = 8;
const DEFAULT_MIN_WINDOW_WIDTH = 320;
const DEFAULT_MIN_WINDOW_HEIGHT = 240;
const DEFAULT_CASCADE_STEP = 36;
const DEFAULT_CASCADE_WIDTH_RATIO = 0.75;
const DEFAULT_CASCADE_HEIGHT_RATIO = 0.8;
const DEFAULT_CENTER_WIDTH_RATIO = 0.8;
const DEFAULT_CENTER_HEIGHT_RATIO = 0.85;

function normalizeWindowCount(value) {
    const count = Math.floor(Number(value));
    return Number.isFinite(count) && count > 0 ? count : 0;
}

function normalizeScaleFactor(value) {
    const scale = Number(value);
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function normalizePositiveNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
}

function toPhysicalWorkArea(workArea, scaleFactor) {
    const source = workArea && typeof workArea === 'object' ? workArea : {};
    const rawX = Number(source.x);
    const rawY = Number(source.y);
    const rawWidth = Number(source.width);
    const rawHeight = Number(source.height);
    const x = Number.isFinite(rawX) ? Math.round(rawX) : DEFAULT_WORK_AREA.x;
    const y = Number.isFinite(rawY) ? Math.round(rawY) : DEFAULT_WORK_AREA.y;
    const width = Number.isFinite(rawWidth) && rawWidth > 0 ? Math.floor(rawWidth) : DEFAULT_WORK_AREA.width;
    const height = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.floor(rawHeight) : DEFAULT_WORK_AREA.height;
    return {
        x: Math.round(x * scaleFactor),
        y: Math.round(y * scaleFactor),
        width: Math.max(1, Math.round(width * scaleFactor)),
        height: Math.max(1, Math.round(height * scaleFactor))
    };
}

function resolveGridDimensions(count, colsOption) {
    if (count <= 0) return { cols: 0, rows: 0 };
    const isAuto = colsOption === undefined || colsOption === null || colsOption === '' || colsOption === 'auto' || Number(colsOption) === 0;
    if (isAuto) {
        const cols = Math.ceil(Math.sqrt(count));
        return { cols, rows: Math.ceil(count / cols) };
    }
    const requestedColumns = Math.floor(Number(colsOption));
    const cols = Number.isFinite(requestedColumns) && requestedColumns > 0
        ? Math.min(requestedColumns, count)
        : Math.ceil(Math.sqrt(count));
    return { cols, rows: Math.ceil(count / cols) };
}

function resolveDisplayPhysicalWorkArea(display, dipToScreenRect) {
    const sourceDisplay = display && typeof display === 'object' ? display : {};
    const dipWorkArea = sourceDisplay.workArea && typeof sourceDisplay.workArea === 'object'
        ? sourceDisplay.workArea
        : DEFAULT_WORK_AREA;
    const spacingScaleFactor = normalizeScaleFactor(sourceDisplay.scaleFactor);
    if (typeof dipToScreenRect === 'function') {
        try {
            const physical = dipToScreenRect(dipWorkArea);
            if (
                physical &&
                Number.isFinite(Number(physical.x)) &&
                Number.isFinite(Number(physical.y)) &&
                Number(physical.width) > 0 &&
                Number(physical.height) > 0
            ) {
                return {
                    workArea: {
                        x: Math.round(Number(physical.x)),
                        y: Math.round(Number(physical.y)),
                        width: Math.max(1, Math.round(Number(physical.width))),
                        height: Math.max(1, Math.round(Number(physical.height)))
                    },
                    scaleFactor: 1,
                    spacingScaleFactor
                };
            }
        } catch (error) { }
    }
    return {
        workArea: dipWorkArea,
        scaleFactor: spacingScaleFactor,
        spacingScaleFactor
    };
}

function computeGridLayout(count, workArea, options = {}) {
    const total = normalizeWindowCount(count);
    if (total === 0) return [];
    const scaleFactor = normalizeScaleFactor(options.scaleFactor);
    const spacingScale = options.spacingScaleFactor !== undefined
        ? normalizeScaleFactor(options.spacingScaleFactor)
        : scaleFactor;
    const area = toPhysicalWorkArea(workArea, scaleFactor);
    const rawGap = options.gap === undefined || options.gap === null ? DEFAULT_GRID_GAP : Number(options.gap);
    const gap = Number.isFinite(rawGap) ? Math.max(0, Math.round(rawGap * spacingScale)) : Math.round(DEFAULT_GRID_GAP * spacingScale);
    const minWidth = Math.max(1, Math.round(normalizePositiveNumber(options.minWidth, DEFAULT_MIN_WINDOW_WIDTH) * spacingScale));
    const minHeight = Math.max(1, Math.round(normalizePositiveNumber(options.minHeight, DEFAULT_MIN_WINDOW_HEIGHT) * spacingScale));
    const dimensions = resolveGridDimensions(total, options.cols);
    const fittedWidth = Math.floor((area.width - gap * (dimensions.cols - 1)) / dimensions.cols);
    const fittedHeight = Math.floor((area.height - gap * (dimensions.rows - 1)) / dimensions.rows);
    const cellWidth = Math.min(area.width, Math.max(1, Math.max(minWidth, fittedWidth)));
    const cellHeight = Math.min(area.height, Math.max(1, Math.max(minHeight, fittedHeight)));
    const maxX = area.x + area.width - cellWidth;
    const maxY = area.y + area.height - cellHeight;
    const rects = [];
    for (let index = 0; index < total; index += 1) {
        const column = index % dimensions.cols;
        const row = Math.floor(index / dimensions.cols);
        const x = Math.min(area.x + column * (cellWidth + gap), maxX);
        const y = Math.min(area.y + row * (cellHeight + gap), maxY);
        rects.push({
            x: Math.round(x),
            y: Math.round(y),
            width: cellWidth,
            height: cellHeight
        });
    }
    return rects;
}

function computeCascadeLayout(count, workArea, options = {}) {
    const total = normalizeWindowCount(count);
    if (total === 0) return [];
    const scaleFactor = normalizeScaleFactor(options.scaleFactor);
    const spacingScale = options.spacingScaleFactor !== undefined
        ? normalizeScaleFactor(options.spacingScaleFactor)
        : scaleFactor;
    const area = toPhysicalWorkArea(workArea, scaleFactor);
    const step = Math.max(1, Math.round(normalizePositiveNumber(options.step, DEFAULT_CASCADE_STEP) * spacingScale));
    const minWidth = Math.max(1, Math.round(normalizePositiveNumber(options.minWidth, DEFAULT_MIN_WINDOW_WIDTH) * spacingScale));
    const minHeight = Math.max(1, Math.round(normalizePositiveNumber(options.minHeight, DEFAULT_MIN_WINDOW_HEIGHT) * spacingScale));
    const defaultWidth = Math.round(area.width * DEFAULT_CASCADE_WIDTH_RATIO);
    const defaultHeight = Math.round(area.height * DEFAULT_CASCADE_HEIGHT_RATIO);
    const requestedWidth = options.width === undefined || options.width === null ? defaultWidth : Math.round(normalizePositiveNumber(options.width, DEFAULT_CASCADE_WIDTH_RATIO) * spacingScale);
    const requestedHeight = options.height === undefined || options.height === null ? defaultHeight : Math.round(normalizePositiveNumber(options.height, DEFAULT_CASCADE_HEIGHT_RATIO) * spacingScale);
    const width = Math.min(area.width, Math.max(Math.min(minWidth, area.width), requestedWidth));
    const height = Math.min(area.height, Math.max(Math.min(minHeight, area.height), requestedHeight));
    const maxOffsetX = Math.max(0, area.width - width);
    const maxOffsetY = Math.max(0, area.height - height);
    const capacity = Math.min(Math.floor(maxOffsetX / step), Math.floor(maxOffsetY / step)) + 1;
    const rects = [];
    for (let index = 0; index < total; index += 1) {
        const offsetLevel = capacity > 1 ? index % capacity : 0;
        rects.push({
            x: area.x + offsetLevel * step,
            y: area.y + offsetLevel * step,
            width,
            height
        });
    }
    return rects;
}

function computeCenterLayout(workArea, options = {}) {
    const scaleFactor = normalizeScaleFactor(options.scaleFactor);
    const spacingScale = options.spacingScaleFactor !== undefined
        ? normalizeScaleFactor(options.spacingScaleFactor)
        : scaleFactor;
    const area = toPhysicalWorkArea(workArea, scaleFactor);
    const widthRatio = normalizePositiveNumber(options.widthRatio, DEFAULT_CENTER_WIDTH_RATIO);
    const heightRatio = normalizePositiveNumber(options.heightRatio, DEFAULT_CENTER_HEIGHT_RATIO);
    const minWidth = Math.max(1, Math.round(normalizePositiveNumber(options.minWidth, DEFAULT_MIN_WINDOW_WIDTH) * spacingScale));
    const minHeight = Math.max(1, Math.round(normalizePositiveNumber(options.minHeight, DEFAULT_MIN_WINDOW_HEIGHT) * spacingScale));
    const width = Math.min(area.width, Math.max(Math.min(minWidth, area.width), Math.round(area.width * widthRatio)));
    const height = Math.min(area.height, Math.max(Math.min(minHeight, area.height), Math.round(area.height * heightRatio)));
    return {
        x: area.x + Math.round((area.width - width) / 2),
        y: area.y + Math.round((area.height - height) / 2),
        width,
        height
    };
}

function buildNumberedProfileName(windowIndex, profileName) {
    const index = normalizeWindowCount(windowIndex) || 1;
    const name = String(profileName || '').trim();
    return name ? `#${index} ${name}` : `#${index}`;
}

function tryReadJsonObjectFile(filePath) {
    try {
        const rawText = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { ok: false, error: `Invalid JSON object file: ${filePath}`, value: null };
        }
        return { ok: true, error: '', value: parsed };
    } catch (error) {
        return { ok: false, error: error?.message || String(error), value: null };
    }
}

function writeJsonFileAtomically(filePath, value) {
    const temporaryPath = `${filePath}.waimao-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
        fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), 'utf8');
        try {
            fs.renameSync(temporaryPath, filePath);
        } catch (renameError) {
            fs.copyFileSync(temporaryPath, filePath);
            fs.unlinkSync(temporaryPath);
        }
    } catch (error) {
        try {
            if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
        } catch (cleanupError) {
            void cleanupError;
        }
        throw error;
    }
}

function syncChromiumProfileDisplayName(userDataDir, badgeLabel) {
    if (!userDataDir) throw new Error('userDataDir is required');
    const displayName = String(badgeLabel || '').trim();
    if (!displayName) throw new Error('badgeLabel is required');
    const defaultDirectory = path.join(userDataDir, 'Default');
    const preferencesPath = path.join(defaultDirectory, 'Preferences');
    const localStatePath = path.join(userDataDir, 'Local State');
    const preferencesExisted = fs.existsSync(preferencesPath);
    const localStateExisted = fs.existsSync(localStatePath);
    const effectiveLocalStatePath = localStateExisted ? localStatePath : null;
    const corruptFiles = [];
    let preferences = {};
    if (preferencesExisted) {
        const parsedPreferences = tryReadJsonObjectFile(preferencesPath);
        if (!parsedPreferences.ok) corruptFiles.push('Preferences');
        else preferences = parsedPreferences.value;
    }
    let localState = null;
    if (localStateExisted) {
        const parsedLocalState = tryReadJsonObjectFile(localStatePath);
        if (!parsedLocalState.ok) corruptFiles.push('Local State');
        else localState = parsedLocalState.value;
    }
    if (corruptFiles.length > 0) {
        return {
            displayName,
            preferencesPath,
            preferencesUpdated: false,
            localStatePath: effectiveLocalStatePath,
            localStateUpdated: false,
            skippedReason: 'corrupt-json',
            corruptFiles
        };
    }
    fs.mkdirSync(defaultDirectory, { recursive: true });
    const currentName = preferences.profile && typeof preferences.profile === 'object' && !Array.isArray(preferences.profile)
        ? preferences.profile.name
        : undefined;
    let preferencesUpdated = false;
    if (!preferencesExisted || currentName !== displayName) {
        if (!preferences.profile || typeof preferences.profile !== 'object' || Array.isArray(preferences.profile)) {
            preferences.profile = {};
        }
        preferences.profile.name = displayName;
        writeJsonFileAtomically(preferencesPath, preferences);
        preferencesUpdated = true;
    }
    let localStateUpdated = false;
    if (localStateExisted && localState) {
        if (!localState.profile || typeof localState.profile !== 'object' || Array.isArray(localState.profile)) {
            localState.profile = {};
        }
        if (!localState.profile.info_cache || typeof localState.profile.info_cache !== 'object' || Array.isArray(localState.profile.info_cache)) {
            localState.profile.info_cache = {};
        }
        const existingEntry = localState.profile.info_cache.Default;
        const entry = existingEntry && typeof existingEntry === 'object' && !Array.isArray(existingEntry) ? existingEntry : {};
        let entryChanged = !existingEntry || entry.name !== displayName;
        entry.name = displayName;
        if (Object.prototype.hasOwnProperty.call(entry, 'short_name') && typeof entry.short_name === 'string') {
            if (entry.short_name !== displayName) {
                entry.short_name = displayName;
                entryChanged = true;
            }
        }
        localState.profile.info_cache.Default = entry;
        if (entryChanged) {
            writeJsonFileAtomically(localStatePath, localState);
            localStateUpdated = true;
        }
    }
    return {
        displayName,
        preferencesPath,
        preferencesUpdated,
        localStatePath: effectiveLocalStatePath,
        localStateUpdated,
        skippedReason: '',
        corruptFiles: []
    };
}

const WIN32_API_SOURCE = `
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class WaimaoWin32WindowApi
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public class WindowInfo
    {
        public long Hwnd;
        public uint Pid;
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsZoomed(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll")]
    public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    public static void EnableDpiAwareness()
    {
        try
        {
            if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
        }
        catch (Exception) { }
        try
        {
            SetProcessDPIAware();
        }
        catch (Exception) { }
    }

    public static List<WindowInfo> ListTopLevelWindows()
    {
        List<WindowInfo> windows = new List<WindowInfo>();
        EnumWindows(delegate (IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;
            if (GetWindow(hWnd, 4) != IntPtr.Zero) return true;
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            RECT rect;
            if (!GetWindowRect(hWnd, out rect)) return true;
            int width = rect.Right - rect.Left;
            int height = rect.Bottom - rect.Top;
            if ((width < 80 || height < 80) && !IsIconic(hWnd)) return true;
            WindowInfo info = new WindowInfo();
            info.Hwnd = hWnd.ToInt64();
            info.Pid = pid;
            info.Left = rect.Left;
            info.Top = rect.Top;
            info.Right = rect.Right;
            info.Bottom = rect.Bottom;
            windows.Add(info);
            return true;
        }, IntPtr.Zero);
        return windows;
    }

    public static int[] ReadRect(long hwnd)
    {
        RECT rect;
        if (!GetWindowRect(new IntPtr(hwnd), out rect)) return new int[] { 0, 0, 0, 0 };
        return new int[] { rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top };
    }

    public static bool IsWindowMinimized(long hwnd)
    {
        return IsIconic(new IntPtr(hwnd));
    }

    public static bool IsWindowMaximized(long hwnd)
    {
        return IsZoomed(new IntPtr(hwnd));
    }

    public static bool RestoreWindow(long hwnd)
    {
        IntPtr handle = new IntPtr(hwnd);
        if (!IsIconic(handle) && !IsZoomed(handle)) return true;
        ShowWindow(handle, 9);
        for (int attempt = 0; attempt < 10; attempt++)
        {
            if (!IsIconic(handle) && !IsZoomed(handle)) return true;
            System.Threading.Thread.Sleep(50);
            if (IsIconic(handle) || IsZoomed(handle)) ShowWindow(handle, 9);
        }
        return !IsIconic(handle);
    }

    public static bool MoveWindow(long hwnd, int x, int y, int width, int height, bool activate)
    {
        uint flags = 0x0004 | 0x0040;
        if (!activate) flags |= 0x0010;
        return SetWindowPos(new IntPtr(hwnd), IntPtr.Zero, x, y, width, height, flags);
    }

    public static void FocusWindow(long hwnd)
    {
        IntPtr handle = new IntPtr(hwnd);
        RestoreWindow(hwnd);
        ShowWindow(handle, 5);
        SetForegroundWindow(handle);
        IntPtr foreground = GetForegroundWindow();
        if (foreground == handle) return;
        uint ignoredPid;
        uint foregroundThread = foreground == IntPtr.Zero ? 0 : GetWindowThreadProcessId(foreground, out ignoredPid);
        uint targetThread = GetWindowThreadProcessId(handle, out ignoredPid);
        uint currentThread = GetCurrentThreadId();
        bool attachedForeground = false;
        bool attachedTarget = false;
        try
        {
            if (foregroundThread != 0 && foregroundThread != currentThread)
            {
                attachedForeground = AttachThreadInput(currentThread, foregroundThread, true);
            }
            if (targetThread != 0 && targetThread != currentThread && targetThread != foregroundThread)
            {
                attachedTarget = AttachThreadInput(currentThread, targetThread, true);
            }
            BringWindowToTop(handle);
            SetWindowPos(handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
            SetWindowPos(handle, new IntPtr(-2), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
            SetForegroundWindow(handle);
            if (GetForegroundWindow() != handle) SwitchToThisWindow(handle, true);
        }
        finally
        {
            if (attachedTarget) AttachThreadInput(currentThread, targetThread, false);
            if (attachedForeground) AttachThreadInput(currentThread, foregroundThread, false);
        }
    }
}
`;

function buildPowerShellCommand(payload) {
    const payloadBase64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    return `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${WIN32_API_SOURCE}
'@
[void][WaimaoWin32WindowApi]::EnableDpiAwareness()
$payloadJson = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${payloadBase64}'))
$config = $payloadJson | ConvertFrom-Json
$processRows = @()
try {
    $processRows = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId -ErrorAction Stop)
} catch {
    $processRows = @()
}
$childrenByParent = @{}
foreach ($row in $processRows) {
    $parentId = [int]$row.ParentProcessId
    if (-not $childrenByParent.ContainsKey($parentId)) {
        $childrenByParent[$parentId] = New-Object 'System.Collections.Generic.List[int]'
    }
    $childrenByParent[$parentId].Add([int]$row.ProcessId)
}
function Get-TargetPidSet($target) {
    $pidSet = New-Object 'System.Collections.Generic.HashSet[uint32]'
    $queue = New-Object 'System.Collections.Generic.Queue[int]'
    if ($null -ne $target.pid -and [int]$target.pid -gt 0) { $queue.Enqueue([int]$target.pid) }
    if ($null -ne $target.pids) {
        foreach ($extraPid in @($target.pids)) {
            if ([int]$extraPid -gt 0) { $queue.Enqueue([int]$extraPid) }
        }
    }
    if ($null -ne $target.childPids) {
        foreach ($extraPid in @($target.childPids)) {
            if ([int]$extraPid -gt 0) { $queue.Enqueue([int]$extraPid) }
        }
    }
    while ($queue.Count -gt 0) {
        $currentPid = $queue.Dequeue()
        if ($pidSet.Contains([uint32]$currentPid)) { continue }
        [void]$pidSet.Add([uint32]$currentPid)
        if ($childrenByParent.ContainsKey($currentPid)) {
            foreach ($childPid in $childrenByParent[$currentPid]) {
                if (-not $pidSet.Contains([uint32]$childPid)) { $queue.Enqueue($childPid) }
            }
        }
    }
    return ,$pidSet
}
function Convert-RectObject([int[]]$rectValues) {
    return [pscustomobject]@{ x = [int]$rectValues[0]; y = [int]$rectValues[1]; width = [int]$rectValues[2]; height = [int]$rectValues[3] }
}
$windows = @([WaimaoWin32WindowApi]::ListTopLevelWindows())
$matchedByIndex = @{}
$usedHandles = New-Object 'System.Collections.Generic.HashSet[long]'
for ($targetIndex = 0; $targetIndex -lt $config.targets.Count; $targetIndex++) {
    $target = $config.targets[$targetIndex]
    $pidSet = Get-TargetPidSet $target
    $bestWindow = $null
    $bestArea = -1
    foreach ($window in $windows) {
        if (-not $pidSet.Contains([uint32]$window.Pid)) { continue }
        if ($usedHandles.Contains([long]$window.Hwnd)) { continue }
        $area = ([int]$window.Right - [int]$window.Left) * ([int]$window.Bottom - [int]$window.Top)
        if ($area -gt $bestArea) {
            $bestArea = $area
            $bestWindow = $window
        }
    }
    if ($null -ne $bestWindow) {
        [void]$usedHandles.Add([long]$bestWindow.Hwnd)
        $matchedByIndex[$targetIndex] = $bestWindow
    }
}
$resultMode = [string]$config.action
if ($resultMode -eq 'arrange') {
    $windowResults = New-Object 'System.Collections.Generic.List[object]'
    $arrangedCount = 0
    $missingCount = 0
    $failedCount = 0
    $layoutRects = @($config.layoutRects)
    for ($targetIndex = 0; $targetIndex -lt $config.targets.Count; $targetIndex++) {
        $target = $config.targets[$targetIndex]
        if (-not $matchedByIndex.ContainsKey($targetIndex)) {
            $missingCount++
            $windowResults.Add([pscustomobject]@{ profileId = [string]$target.profileId; windowIndex = [int]$target.windowIndex; hwnd = 0; found = $false; arranged = $false; moveSucceeded = $false; iconicAfter = $false; beforeRect = $null; afterRect = $null })
            continue
        }
        $hwnd = [long]$matchedByIndex[$targetIndex].Hwnd
        $beforeRect = [WaimaoWin32WindowApi]::ReadRect($hwnd)
        $layoutRect = $layoutRects[$targetIndex]
        if ([WaimaoWin32WindowApi]::IsWindowMinimized($hwnd) -or [WaimaoWin32WindowApi]::IsWindowMaximized($hwnd)) {
            [void][WaimaoWin32WindowApi]::RestoreWindow($hwnd)
            [System.Threading.Thread]::Sleep(80)
        }
        $moveSucceeded = [WaimaoWin32WindowApi]::MoveWindow($hwnd, [int]$layoutRect.x, [int]$layoutRect.y, [int]$layoutRect.width, [int]$layoutRect.height, $false)
        [System.Threading.Thread]::Sleep(60)
        if (-not $moveSucceeded -or [WaimaoWin32WindowApi]::IsWindowMinimized($hwnd)) {
            [void][WaimaoWin32WindowApi]::RestoreWindow($hwnd)
            [System.Threading.Thread]::Sleep(100)
            $moveSucceeded = [WaimaoWin32WindowApi]::MoveWindow($hwnd, [int]$layoutRect.x, [int]$layoutRect.y, [int]$layoutRect.width, [int]$layoutRect.height, $false)
            [System.Threading.Thread]::Sleep(60)
        }
        $iconicAfter = [WaimaoWin32WindowApi]::IsWindowMinimized($hwnd)
        $afterRect = [WaimaoWin32WindowApi]::ReadRect($hwnd)
        $arranged = [bool]($moveSucceeded -and (-not $iconicAfter))
        if ($arranged) { $arrangedCount++ } else { $failedCount++ }
        $windowResults.Add([pscustomobject]@{
            profileId = [string]$target.profileId
            windowIndex = [int]$target.windowIndex
            hwnd = $hwnd
            found = $true
            arranged = $arranged
            moveSucceeded = [bool]$moveSucceeded
            iconicAfter = [bool]$iconicAfter
            beforeRect = (Convert-RectObject $beforeRect)
            afterRect = (Convert-RectObject $afterRect)
        })
    }
    $outputObject = [pscustomobject]@{ arrangedCount = $arrangedCount; missingCount = $missingCount; failedCount = $failedCount; windows = $windowResults.ToArray() }
    [Console]::Out.WriteLine((ConvertTo-Json -InputObject $outputObject -Depth 6 -Compress))
} elseif ($resultMode -eq 'focus') {
    $target = $config.targets[0]
    if (-not $matchedByIndex.ContainsKey(0)) {
        $outputObject = [pscustomobject]@{ focused = $false; found = $false; hwnd = 0; wasIconic = $false; isIconicAfter = $false; centered = $false; moveSucceeded = $false; beforeRect = $null; afterRect = $null }
        [Console]::Out.WriteLine((ConvertTo-Json -InputObject $outputObject -Depth 6 -Compress))
    } else {
        $hwnd = [long]$matchedByIndex[0].Hwnd
        $beforeRect = [WaimaoWin32WindowApi]::ReadRect($hwnd)
        $wasIconic = [WaimaoWin32WindowApi]::IsWindowMinimized($hwnd)
        if ($wasIconic -or [WaimaoWin32WindowApi]::IsWindowMaximized($hwnd)) {
            [void][WaimaoWin32WindowApi]::RestoreWindow($hwnd)
            [System.Threading.Thread]::Sleep(100)
        }
        $centered = $false
        $moveSucceeded = $true
        if ($null -ne $config.centerRect) {
            $moveSucceeded = [WaimaoWin32WindowApi]::MoveWindow($hwnd, [int]$config.centerRect.x, [int]$config.centerRect.y, [int]$config.centerRect.width, [int]$config.centerRect.height, $true)
            [System.Threading.Thread]::Sleep(60)
            if (-not $moveSucceeded -or [WaimaoWin32WindowApi]::IsWindowMinimized($hwnd)) {
                [void][WaimaoWin32WindowApi]::RestoreWindow($hwnd)
                [System.Threading.Thread]::Sleep(100)
                $moveSucceeded = [WaimaoWin32WindowApi]::MoveWindow($hwnd, [int]$config.centerRect.x, [int]$config.centerRect.y, [int]$config.centerRect.width, [int]$config.centerRect.height, $true)
                [System.Threading.Thread]::Sleep(60)
            }
            $centered = [bool]($moveSucceeded -and (-not [WaimaoWin32WindowApi]::IsWindowMinimized($hwnd)))
        }
        [WaimaoWin32WindowApi]::FocusWindow($hwnd)
        [System.Threading.Thread]::Sleep(80)
        $focused = [WaimaoWin32WindowApi]::GetForegroundWindow() -eq [IntPtr]$hwnd
        $isIconicAfter = [WaimaoWin32WindowApi]::IsWindowMinimized($hwnd)
        $afterRect = [WaimaoWin32WindowApi]::ReadRect($hwnd)
        $outputObject = [pscustomobject]@{
            focused = [bool]$focused
            found = $true
            hwnd = $hwnd
            wasIconic = [bool]$wasIconic
            isIconicAfter = [bool]$isIconicAfter
            centered = [bool]$centered
            moveSucceeded = [bool]$moveSucceeded
            beforeRect = (Convert-RectObject $beforeRect)
            afterRect = (Convert-RectObject $afterRect)
        }
        [Console]::Out.WriteLine((ConvertTo-Json -InputObject $outputObject -Depth 6 -Compress))
    }
} elseif ($resultMode -eq 'measure') {
    $windowResults = New-Object 'System.Collections.Generic.List[object]'
    for ($targetIndex = 0; $targetIndex -lt $config.targets.Count; $targetIndex++) {
        $target = $config.targets[$targetIndex]
        if (-not $matchedByIndex.ContainsKey($targetIndex)) {
            $windowResults.Add([pscustomobject]@{ profileId = [string]$target.profileId; windowIndex = [int]$target.windowIndex; hwnd = 0; found = $false; iconic = $false; rect = $null })
            continue
        }
        $hwnd = [long]$matchedByIndex[$targetIndex].Hwnd
        $rect = [WaimaoWin32WindowApi]::ReadRect($hwnd)
        $windowResults.Add([pscustomobject]@{
            profileId = [string]$target.profileId
            windowIndex = [int]$target.windowIndex
            hwnd = $hwnd
            found = $true
            iconic = [bool][WaimaoWin32WindowApi]::IsWindowMinimized($hwnd)
            rect = (Convert-RectObject $rect)
        })
    }
    $outputObject = [pscustomobject]@{ windows = $windowResults.ToArray() }
    [Console]::Out.WriteLine((ConvertTo-Json -InputObject $outputObject -Depth 6 -Compress))
} else {
    throw "Unsupported window action: $resultMode"
}
`;
}

function executeWin32WindowAction(payload) {
    if (process.platform !== 'win32') throw new Error('Win32 window control is only available on Windows');
    const script = buildPowerShellCommand(payload);
    const scriptPath = path.join(os.tmpdir(), `waimao-window-grid-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.ps1`);
    fs.writeFileSync(scriptPath, script, 'utf8');
    let execution;
    try {
        execution = spawnSync('powershell.exe', [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            scriptPath
        ], {
            windowsHide: true,
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024
        });
    } finally {
        try {
            if (fs.existsSync(scriptPath)) fs.unlinkSync(scriptPath);
        } catch (cleanupError) {
            void cleanupError;
        }
    }
    if (execution.error) throw execution.error;
    if (execution.status !== 0) {
        const detail = String(execution.stderr || execution.stdout || '').trim();
        throw new Error(`Win32 window control failed: ${detail || `exit code ${execution.status}`}`);
    }
    const outputText = String(execution.stdout || '').trim();
    if (!outputText) throw new Error('Win32 window control returned no output');
    try {
        return JSON.parse(outputText);
    } catch (error) {
        throw new Error(`Win32 window control returned invalid JSON: ${outputText.slice(0, 400)}`);
    }
}

function normalizeWindowArray(value) {
    if (Array.isArray(value)) return value;
    return value && typeof value === 'object' ? [value] : [];
}

function normalizeRectValue(rect, fallbackRect) {
    if (!rect || typeof rect !== 'object') return fallbackRect || { x: 0, y: 0, width: 0, height: 0 };
    return {
        x: Math.round(Number(rect.x) || 0),
        y: Math.round(Number(rect.y) || 0),
        width: Math.round(Number(rect.width) || 0),
        height: Math.round(Number(rect.height) || 0)
    };
}

function normalizeWindowTarget(target, fallbackIndex = 0) {
    const source = target && typeof target === 'object' ? target : {};
    const childPids = Array.isArray(source.childPids)
        ? source.childPids.map(value => Math.floor(Number(value))).filter(value => Number.isFinite(value) && value > 0)
        : [];
    const extraPids = Array.isArray(source.pids)
        ? source.pids.map(value => Math.floor(Number(value))).filter(value => Number.isFinite(value) && value > 0)
        : [];
    return {
        profileId: String(source.profileId || ''),
        windowIndex: Math.floor(Number(source.windowIndex)) > 0 ? Math.floor(Number(source.windowIndex)) : fallbackIndex + 1,
        pid: Math.floor(Number(source.pid)) > 0 ? Math.floor(Number(source.pid)) : 0,
        pids: extraPids,
        childPids
    };
}

function isValidRect(rect) {
    return Boolean(rect) && Number(rect.width) > 0 && Number(rect.height) > 0 && Number.isFinite(Number(rect.x)) && Number.isFinite(Number(rect.y));
}

function resolveLayoutRect(layoutRects, target, index) {
    if (Array.isArray(layoutRects)) return layoutRects[index] || null;
    if (layoutRects && typeof layoutRects === 'object') {
        return layoutRects[target.profileId] || layoutRects[`${target.profileId}:${target.windowIndex}`] || layoutRects[String(index)] || null;
    }
    return null;
}

function arrangeRunningWindows(targets, layoutRects, options = {}) {
    const targetList = Array.isArray(targets) ? targets : [];
    if (targetList.length === 0) return { arrangedCount: 0, missingCount: 0, failedCount: 0, windows: [] };
    const actionableTargets = [];
    const actionableRects = [];
    let skippedCount = 0;
    targetList.forEach((target, index) => {
        const rect = resolveLayoutRect(layoutRects, normalizeWindowTarget(target, index), index);
        if (!isValidRect(rect)) {
            skippedCount += 1;
            return;
        }
        actionableTargets.push(normalizeWindowTarget(target, index));
        actionableRects.push(normalizeRectValue(rect));
    });
    if (actionableTargets.length === 0) {
        return { arrangedCount: 0, missingCount: targetList.length, failedCount: 0, windows: [] };
    }
    const executor = typeof options.executeAction === 'function' ? options.executeAction : executeWin32WindowAction;
    const response = executor({
        action: 'arrange',
        targets: actionableTargets,
        layoutRects: actionableRects
    });
    const windows = normalizeWindowArray(response.windows).map(item => {
        const found = item?.found === true;
        const moveSucceeded = found && item?.moveSucceeded !== false;
        const iconicAfter = item?.iconicAfter === true;
        const arranged = found && (item?.arranged !== undefined ? item.arranged === true : (moveSucceeded && !iconicAfter));
        return {
            profileId: String(item?.profileId || ''),
            windowIndex: Number(item?.windowIndex) || 0,
            hwnd: Number(item?.hwnd) || 0,
            found,
            arranged,
            moveSucceeded,
            iconicAfter,
            beforeRect: normalizeRectValue(item?.beforeRect),
            afterRect: normalizeRectValue(item?.afterRect)
        };
    });
    const arrangedCount = windows.filter(item => item.arranged).length;
    const missingFromWindows = windows.filter(item => !item.found).length;
    const failedCount = windows.filter(item => item.found && !item.arranged).length;
    return {
        arrangedCount,
        missingCount: missingFromWindows + skippedCount,
        failedCount,
        windows
    };
}

function focusProfileWindow(target, centerRect, options = {}) {
    if (!target || typeof target !== 'object') {
        return { focused: false, found: false, missing: true, hwnd: 0, wasIconic: false, isIconicAfter: false, centered: false, moveSucceeded: false, beforeRect: null, afterRect: null };
    }
    const normalizedTarget = normalizeWindowTarget(target, 0);
    const payload = {
        action: 'focus',
        targets: [normalizedTarget],
        centerRect: isValidRect(centerRect) ? normalizeRectValue(centerRect) : null
    };
    const executor = typeof options.executeAction === 'function' ? options.executeAction : executeWin32WindowAction;
    const response = executor(payload);
    const found = response.found === true;
    return {
        focused: response.focused === true,
        found,
        missing: !found,
        hwnd: Number(response.hwnd) || 0,
        wasIconic: response.wasIconic === true,
        isIconicAfter: response.isIconicAfter === true,
        centered: response.centered === true,
        moveSucceeded: response.moveSucceeded !== false,
        beforeRect: normalizeRectValue(response.beforeRect),
        afterRect: normalizeRectValue(response.afterRect)
    };
}

function measureProfileWindows(targets) {
    const targetList = Array.isArray(targets) ? targets : [];
    if (targetList.length === 0) return [];
    const normalizedTargets = targetList.map((target, index) => normalizeWindowTarget(target, index));
    const response = executeWin32WindowAction({ action: 'measure', targets: normalizedTargets });
    return normalizeWindowArray(response.windows).map(item => ({
        profileId: String(item?.profileId || ''),
        windowIndex: Number(item?.windowIndex) || 0,
        hwnd: Number(item?.hwnd) || 0,
        found: item?.found === true,
        iconic: item?.iconic === true,
        rect: normalizeRectValue(item?.rect)
    }));
}

module.exports = {
    resolveDisplayPhysicalWorkArea,
    computeGridLayout,
    computeCascadeLayout,
    computeCenterLayout,
    arrangeRunningWindows,
    focusProfileWindow,
    measureProfileWindows,
    syncChromiumProfileDisplayName,
    buildNumberedProfileName
};
