/**
 * Bounded, dependency-free Windows UI automation core.
 * Every function is explicitly invoked, returns an ActionResult instead of throwing, and accepts an
 * injectable PowerShell runner. Importing this module starts no process.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";

export interface WindowInfo { title: string; processName: string; pid: number; x: number; y: number; width: number; height: number; minimized?: boolean; }
export interface Bounds { x: number; y: number; width: number; height: number; }
export interface UiNode { name: string; controlType: string; automationId: string; bounds: Bounds; isEnabled: boolean; isOffscreen: boolean; depth?: number; helpText?: string; value?: string; }
export interface ComputerUseError { code: string; message: string; }
export type ActionResult<T extends object = {}> = ({ ok: true } & T) | { ok: false; error: ComputerUseError };
export type RunOptions = { timeoutMs: number; env: Record<string, string> };
export type RunResult = { stdout: string; stderr: string; code: number | null; timedOut?: boolean; killed?: boolean };
export interface PowerShellRunner { run(script: string, options: RunOptions): Promise<RunResult>; kill?(): void; }
export interface RunnerOptions { runner: PowerShellRunner; timeoutMs?: number; onLog?: (line: string) => void; }
export type ListWindowsOptions = RunnerOptions & { processName?: string };
export interface UiOutlineOptions extends RunnerOptions { windowTitle?: string; windowHandle?: number; maxNodes?: number; }
export type UiOutlineResult = ActionResult<{ windowTitle: string; nodes: UiNode[]; text: string }>;
export interface InvokeElementOptions extends RunnerOptions { windowTitle?: string; windowHandle?: number; elementName?: string; automationId?: string; controlType?: string; value?: string; action?: string; index?: number; }
export type InvokeElementResult = ActionResult<{ windowTitle: string; elementName: string; controlType: string; action: string }>;
export interface GetElementOptions extends RunnerOptions { windowTitle?: string; windowHandle?: number; elementName?: string; automationId?: string; controlType?: string; index?: number; }
export type GetElementResult = ActionResult<{ windowTitle: string; elementName: string; controlType: string; automationId: string; processId?: number; value?: string; text?: string; textTruncated?: boolean; selection?: { text: string }; isPassword: boolean; isReadOnly?: boolean; helpText?: string; acceleratorKey?: string; itemStatus?: string; isRequiredForForm?: boolean; isEnabled: boolean; isOffscreen: boolean; isKeyboardFocusable?: boolean; hasKeyboardFocus?: boolean; bounds: Bounds; toggleState?: "on" | "off" | "indeterminate"; isSelected?: boolean; rangeValue?: number; rangeMinimum?: number; rangeMaximum?: number }>;
export interface ScreenshotOptions extends RunnerOptions { path?: string; display?: number | "primary"; windowHandle?: number; }
export type ScreenshotResult = ActionResult<{ path: string; width: number; height: number }>;
export interface ClickOptions extends RunnerOptions { x: number; y: number; button?: "left" | "right" | "middle"; clickCount?: 1 | 2; holdMs?: number; modifiers?: Array<"ctrl" | "shift" | "alt" | "meta">; }
export interface ScrollOptions extends RunnerOptions { x: number; y: number; deltaX?: number; deltaY?: number; }
export interface DragOptions extends RunnerOptions { x1: number; y1: number; x2: number; y2: number; button?: "left" | "right" | "middle"; durationMs?: number; modifiers?: Array<"ctrl" | "shift" | "alt" | "meta">; }
export interface HoverOptions extends RunnerOptions { x: number; y: number; }
export interface ToggleMouseOptions extends RunnerOptions { button: "left" | "right" | "middle"; direction: "down" | "up"; }
export interface TypeTextOptions extends RunnerOptions { text: string; }
export interface KeypressOptions extends RunnerOptions { keys: string; modifiers?: Array<"ctrl" | "shift" | "alt" | "meta">; }

export const MAX_WINDOWS = 100;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_TIMEOUT_MS = 30_000;
export const DEFAULT_OUTLINE_NODES = 200;
export const MAX_OUTLINE_NODES = 500;
export const MAX_OUTLINE_DEPTH = 12;
export const MAX_TEXT_LENGTH = 10_000;
export const MAX_COORD = 20_000;
export const MAX_CAPTURE_DIM = 8192;
const MAX_STDOUT_CHARS = 2_000_000;
const MAX_STDERR_CHARS = 64_000;
const RUNNER_MISSING = "runner must provide run(script, options)";

export function redactLogText(value: unknown, maxLength = 240): string {
  const raw = typeof value === "string" ? value : value instanceof Error ? value.message : String(value ?? "");
  const text = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/[A-Za-z0-9+/=_-]{120,}/g, "[redacted]").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  const keep = Math.max(0, maxLength - 32);
  return text.slice(0, keep) + "...[redacted " + (text.length - keep) + " chars]";
}

function fail(code: string, message: string): { ok: false; error: ComputerUseError } {
  return { ok: false, error: { code, message: redactLogText(message, 300) } };
}

function emitLog(onLog: RunnerOptions["onLog"], operation: string, detail = ""): void {
  if (typeof onLog !== "function") return;
  try { onLog(redactLogText(operation + (detail ? " " + detail : ""), 240)); } catch { /* logging never breaks automation */ }
}

function hasRunner(runner: unknown): runner is PowerShellRunner {
  return Boolean(runner) && typeof (runner as PowerShellRunner).run === "function";
}

function normalizeTimeout(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(1, n));
}

function normalizeMaxNodes(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_OUTLINE_NODES;
  return Math.min(MAX_OUTLINE_NODES, Math.max(1, Math.floor(value)));
}

function encodePayload(payload: unknown): string { return Buffer.from(JSON.stringify(payload), "utf8").toString("base64"); }
export function encodePowerShellCommand(script: string): string { return Buffer.from(script, "utf16le").toString("base64"); }
export function buildPowerShellArgs(script: string): string[] {
  return ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodePowerShellCommand(script)];
}

async function runPowerShell(runner: PowerShellRunner, script: string, env: Record<string, string>, timeoutMs: number): Promise<ActionResult<{ stdout: string }>> {
  if (!hasRunner(runner)) return fail("invalid_argument", RUNNER_MISSING);
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const runPromise = Promise.resolve().then(() => runner.run(script, { timeoutMs, env }));
  const timeoutPromise = new Promise<RunResult>((resolveTimeout) => {
    timer = setTimeout(() => {
      timedOut = true;
      try { runner.kill?.(); } catch { /* ignore kill failures */ }
      resolveTimeout({ stdout: "", stderr: "", code: null, timedOut: true, killed: true });
    }, timeoutMs);
  });
  let result: RunResult;
  try {
    result = await Promise.race([runPromise, timeoutPromise]);
  } catch (error) {
    return fail("runner_error", "PowerShell runner failed: " + (error instanceof Error ? error.message : String(error)));
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (timedOut || result?.timedOut === true) return fail("timeout", "PowerShell did not finish within " + timeoutMs + " ms");
  if (!result || typeof result !== "object") return fail("runner_error", "PowerShell runner returned an invalid result");
  if (result.code !== 0) {
    const detail = redactLogText(result.stderr || result.stdout || "", 240);
    return fail("nonzero_exit", "PowerShell exited with code " + String(result.code) + (detail ? ": " + detail : ""));
  }
  if (typeof result.stdout !== "string") return fail("invalid_output", "PowerShell returned no text output");
  if (result.stdout.length > MAX_STDOUT_CHARS) return fail("invalid_output", "PowerShell output exceeded " + MAX_STDOUT_CHARS + " characters");
  return { ok: true, stdout: result.stdout };
}

type JsonObject = Record<string, unknown>;
type JsonRead = { ok: true; value: JsonObject } | { ok: false; error: ComputerUseError };
function parseJsonObject(stdout: string): JsonRead {
  const text = stdout.replace(/^\uFEFF/, "").trim();
  if (!text) return fail("invalid_output", "PowerShell returned empty output");
  let value: unknown;
  try { value = JSON.parse(text); } catch { return fail("invalid_output", "PowerShell returned invalid JSON: " + redactLogText(text, 120)); }
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("invalid_output", "PowerShell returned a non-object JSON value");
  return { ok: true, value: value as JsonObject };
}

function scriptFailure(value: JsonObject): { ok: false; error: ComputerUseError } | null {
  if (value.ok !== false) return null;
  const code = typeof value.code === "string" && /^[a-z][a-z0-9_]{0,40}$/.test(value.code) ? value.code : "powershell_error";
  const message = typeof value.message === "string" && value.message.trim() ? value.message : "PowerShell reported an error";
  return fail(code, message);
}

function toInt(value: unknown): number | null { return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : null; }

function normalizeWindow(raw: unknown): WindowInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as JsonObject;
  const title = typeof o.title === "string" ? o.title.trim() : "";
  const x = toInt(o.x), y = toInt(o.y), width = toInt(o.width), height = toInt(o.height), pid = toInt(o.pid);
  if (!title || x === null || y === null || width === null || height === null || pid === null) return null;
  if (width <= 0 || height <= 0 || pid < 0 || Math.abs(x) > 1_000_000 || Math.abs(y) > 1_000_000 || width > 1_000_000 || height > 1_000_000) return null;
  return { title: title.slice(0, 512), processName: typeof o.processName === "string" ? o.processName.trim().slice(0, 128) : "", pid, x, y, width, height, minimized: o.minimized === true };
}

function normalizeNode(raw: unknown): UiNode | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as JsonObject;
  const name = typeof o.name === "string" ? o.name.slice(0, 512) : "";
  const controlType = typeof o.controlType === "string" ? o.controlType.trim().slice(0, 128) : "";
  const automationId = typeof o.automationId === "string" ? o.automationId.slice(0, 256) : "";
  if (!name && !controlType && !automationId) return null;
  const depth = o.depth === undefined ? 0 : toInt(o.depth);
  if (depth === null || depth < 0 || depth > MAX_OUTLINE_DEPTH) return null;
  const b = o.bounds && typeof o.bounds === "object" && !Array.isArray(o.bounds) ? o.bounds as JsonObject : {};
  const bound = (key: string, nonNegative: boolean): number => {
    const n = toInt(b[key]);
    if (n === null) return 0;
    const clamped = Math.max(-1_000_000, Math.min(1_000_000, n));
    return nonNegative ? Math.max(0, clamped) : clamped;
  };
  const node: UiNode = { name, controlType, automationId, bounds: { x: bound("x", false), y: bound("y", false), width: bound("width", true), height: bound("height", true) }, isEnabled: o.isEnabled === true, isOffscreen: o.isOffscreen === true, depth };
  if (typeof o.helpText === "string" && o.helpText.trim()) node.helpText = o.helpText.trim().slice(0, 256);
  if (typeof o.value === "string" && o.value) node.value = o.value.slice(0, 1024);
  return node;
}

function formatOutline(windowTitle: string, nodes: UiNode[]): string {
  const flat = (text: string): string => text.replace(/[\r\n\t]+/g, " ").trim();
  const lines: string[] = [];
  if (windowTitle) lines.push("Window: " + flat(windowTitle));
  for (const n of nodes) {
    const depth = Math.max(0, Math.min(MAX_OUTLINE_DEPTH, n.depth ?? 0));
    const state = (n.isEnabled ? "" : " disabled") + (n.isOffscreen ? " offscreen" : "");
    lines.push("  ".repeat(depth) + "[" + (n.controlType || "Unknown") + "] " + JSON.stringify(flat(n.name)) + (n.automationId ? " id=" + JSON.stringify(n.automationId) : "") + (n.value ? " value=" + JSON.stringify(flat(n.value)) : "") + (n.helpText ? " help=" + JSON.stringify(flat(n.helpText)) : "") + " @" + n.bounds.x + "," + n.bounds.y + " " + n.bounds.width + "x" + n.bounds.height + state);
  }
  const text = lines.join("\n");
  return text.length > 65_536 ? text.slice(0, 65_500) + "\n...[truncated]" : text;
}

const PS_HEAD = "$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\n";

const LIST_WINDOWS_SCRIPT = PS_HEAD + `try {
  Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class CuwWin {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public sealed class Info { public string title; public uint pid; public int x; public int y; public int width; public int height; public bool minimized; }
  public static List<Info> List(int cap) {
    var list = new List<Info>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (list.Count >= cap) return false;
      if (!IsWindowVisible(h)) return true;
      int len = GetWindowTextLength(h);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 2);
      GetWindowText(h, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (title.Length == 0) return true;
      RECT r;
      if (!GetWindowRect(h, out r)) return true;
      int w = r.Right - r.Left; int ht = r.Bottom - r.Top;
      if (w <= 0 || ht <= 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      Info info = new Info();
      info.title = title; info.pid = pid; info.x = r.Left; info.y = r.Top; info.width = w; info.height = ht; info.minimized = IsIconic(h);
      list.Add(info);
      return list.Count < cap;
    }, IntPtr.Zero);
    return list;
  }
}
"@
  $names = @{}
  foreach ($p in Get-Process -ErrorAction SilentlyContinue) { $names[[int]$p.Id] = [string]$p.ProcessName }
  $items = New-Object System.Collections.ArrayList
  foreach ($w in [CuwWin]::List(100)) {
    $proc = ''
    if ($names.ContainsKey([int]$w.pid)) { $proc = [string]$names[[int]$w.pid] }
    [void]$items.Add([pscustomobject]@{ title = [string]$w.title; processName = $proc; pid = [int]$w.pid; x = [int]$w.x; y = [int]$w.y; width = [int]$w.width; height = [int]$w.height; minimized = [bool]$w.minimized })
  }
  [pscustomobject]@{ ok = $true; windows = @($items) } | ConvertTo-Json -Depth 4 -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = 'powershell_error'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const OUTLINE_SCRIPT = PS_HEAD + `try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName WindowsBase
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $maxNodes = [int]$p.maxNodes
  $maxDepth = [int]$p.maxDepth
  $wantedHandle = [int64]$p.windowHandle
  $root = $null
  if ($wantedHandle -gt 0) {
    try {
      $candidate = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$wantedHandle)
      if ($null -ne $candidate) { $root = $candidate }
    } catch { $root = $null }
  } elseif ($p.windowTitle) {
    $wanted = [string]$p.windowTitle
    $children = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $partial = $null
    foreach ($candidate in $children) {
      $n = ''
      try { $n = [string]$candidate.Current.Name } catch { continue }
      if ($n.Equals($wanted, [StringComparison]::OrdinalIgnoreCase)) { $root = $candidate; break }
      if ($null -eq $partial -and $n.IndexOf($wanted, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $partial = $candidate }
    }
    if ($null -eq $root) { $root = $partial }
  } else {
    $hwnd = [CuwForeground]::GetForegroundWindow()
    if ($hwnd -ne [IntPtr]::Zero) { $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd) }
  }
  if ($null -eq $root) {
    [pscustomobject]@{ ok = $false; code = 'window_not_found'; message = 'No matching top-level window was found' } | ConvertTo-Json -Compress
    exit 0
  }
  $windowTitle = ''
  try { $windowTitle = [string]$root.Current.Name } catch {}
  $script:walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $script:nodes = New-Object System.Collections.ArrayList
  $script:maxNodes = $maxNodes
  $script:maxDepth = $maxDepth
  function Walk([System.Windows.Automation.AutomationElement]$el, [int]$depth) {
    if ($script:nodes.Count -ge $script:maxNodes -or $depth -gt $script:maxDepth) { return }
    $name = ''; $type = ''; $aid = ''; $x = 0; $y = 0; $w = 0; $h = 0; $enabled = $false; $offscreen = $false; $helpText = ''; $value = ''
    try {
      $cur = $el.Current
      $name = [string]$cur.Name
      $type = [string]$cur.ControlType.ProgrammaticName -replace '^ControlType[.]', ''
      $aid = [string]$cur.AutomationId
      $rect = $cur.BoundingRectangle
      if (-not $rect.IsEmpty) { $x = [int][Math]::Round($rect.X); $y = [int][Math]::Round($rect.Y); $w = [int][Math]::Round($rect.Width); $h = [int][Math]::Round($rect.Height) }
      $enabled = [bool]$cur.IsEnabled; $offscreen = [bool]$cur.IsOffscreen
      $helpText = ([string]$cur.HelpText).Trim()
      $vp = $null
      if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) { if (-not $vp.Current.IsPassword) { $value = [string]$vp.Current.Value } }
    } catch { return }
    if ($name.Length -gt 512) { $name = $name.Substring(0, 512) }
    if ($aid.Length -gt 256) { $aid = $aid.Substring(0, 256) }
    if ($helpText.Length -gt 256) { $helpText = $helpText.Substring(0, 256) }
    if ($value.Length -gt 1024) { $value = $value.Substring(0, 1024) }
    [void]$script:nodes.Add([pscustomobject]@{ name = $name; controlType = $type; automationId = $aid; bounds = [pscustomobject]@{ x = $x; y = $y; width = $w; height = $h }; isEnabled = $enabled; isOffscreen = $offscreen; depth = $depth; helpText = $helpText; value = $value })
    if ($script:nodes.Count -ge $script:maxNodes -or $depth -ge $script:maxDepth) { return }
    $child = $null
    try { $child = $script:walker.GetFirstChild($el) } catch { return }
    while ($null -ne $child -and $script:nodes.Count -lt $script:maxNodes) {
      Walk $child ($depth + 1)
      $next = $null
      try { $next = $script:walker.GetNextSibling($child) } catch { break }
      $child = $next
    }
  }
  Walk $root 0
  [pscustomobject]@{ ok = $true; window = [pscustomobject]@{ title = $windowTitle }; nodes = @($script:nodes) } | ConvertTo-Json -Depth 6 -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = 'powershell_error'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const INVOKE_ELEMENT_SCRIPT = PS_HEAD + `try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName WindowsBase
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwForegroundInvoke {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $wantedWindow = [string]$p.windowTitle
  $wantedHandle = [int64]$p.windowHandle
  $wantedName = [string]$p.elementName
  $wantedAutomationId = [string]$p.automationId
  $wantedIndex = [int]$p.index
  $wantedType = [string]$p.controlType
  $root = $null
  if ($wantedHandle -gt 0) {
    try {
      $candidate = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$wantedHandle)
      if ($null -ne $candidate) { $root = $candidate }
    } catch { $root = $null }
  } elseif ($wantedWindow) {
    $children = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $partial = $null
    foreach ($candidate in $children) {
      $n = ''
      try { $n = [string]$candidate.Current.Name } catch { continue }
      if ($n.Equals($wantedWindow, [StringComparison]::OrdinalIgnoreCase)) { $root = $candidate; break }
      if ($null -eq $partial -and $n.IndexOf($wantedWindow, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $partial = $candidate }
    }
    if ($null -eq $root) { $root = $partial }
  } else {
    $hwnd = [CuwForegroundInvoke]::GetForegroundWindow()
    if ($hwnd -ne [IntPtr]::Zero) { $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd) }
  }
  if ($null -eq $root) {
    [pscustomobject]@{ ok = $false; code = 'window_not_found'; message = 'No matching top-level window was found' } | ConvertTo-Json -Compress
    exit 0
  }
  $windowTitle = ''
  try { $windowTitle = [string]$root.Current.Name } catch {}
  $script:walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $script:match = $null
  $script:matches = 0
  $script:count = 0
  $script:limit = 400
  function FindElement([System.Windows.Automation.AutomationElement]$el, [int]$depth) {
    if ($null -ne $script:match -or $depth -gt 12 -or $script:count -ge $script:limit) { return }
    $script:count++
    $name = ''; $type = ''; $aid = ''; $enabled = $false
    try {
      $cur = $el.Current
      $name = [string]$cur.Name
      $type = [string]$cur.ControlType.ProgrammaticName -replace '^ControlType[.]', ''
      $aid = [string]$cur.AutomationId
      $enabled = [bool]$cur.IsEnabled
    } catch { return }
    if ($enabled -and ($wantedName -eq '' -or $name.Equals($wantedName, [StringComparison]::OrdinalIgnoreCase)) -and ($wantedAutomationId -eq '' -or $aid.Equals($wantedAutomationId, [StringComparison]::OrdinalIgnoreCase)) -and ($wantedType -eq '' -or $type.Equals($wantedType, [StringComparison]::OrdinalIgnoreCase))) {
      if ($script:matches -eq $wantedIndex) { $script:match = $el; return }
      $script:matches++
      return
    }
    $child = $null
    try { $child = $script:walker.GetFirstChild($el) } catch { return }
    while ($null -ne $child -and $null -eq $script:match -and $script:count -lt $script:limit) {
      FindElement $child ($depth + 1)
      if ($null -ne $script:match) { break }
      $next = $null
      try { $next = $script:walker.GetNextSibling($child) } catch { break }
      $child = $next
    }
  }
  FindElement $root 0
  if ($null -eq $script:match) {
    [pscustomobject]@{ ok = $false; code = 'element_not_found'; message = 'No enabled matching UI element was found' } | ConvertTo-Json -Compress
    exit 0
  }
  $match = $script:match
  $actualType = ''
  $actualName = ''
  try { $actualType = [string]$match.Current.ControlType.ProgrammaticName -replace '^ControlType[.]', ''; $actualName = [string]$match.Current.Name } catch {}
  $requestedAction = [string]$p.action
  if (-not $requestedAction) { $requestedAction = 'auto' }
  $action = ''
  $pattern = $null
  if ([bool]$p.setValue) {
    if ($requestedAction -ne 'auto') {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'value cannot be combined with an explicit action' } | ConvertTo-Json -Compress
      exit 0
    }
    if (-not $match.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'The element does not support ValuePattern' } | ConvertTo-Json -Compress
      exit 0
    }
    $pattern.SetValue([string]$p.value); $action = 'set_value'
  } elseif ($requestedAction -eq 'auto') {
    if ($match.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
      $pattern.Invoke(); $action = 'invoke'
    } elseif ($match.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) {
      $pattern.Toggle(); $action = 'toggle'
    } elseif ($match.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) {
      $pattern.Select(); $action = 'select'
    } else {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'The element has no invoke, toggle, select or value pattern' } | ConvertTo-Json -Compress
      exit 0
    }
  } elseif ($requestedAction -eq 'invoke' -or $requestedAction -eq 'toggle' -or $requestedAction -eq 'select') {
    $patternType = $null
    if ($requestedAction -eq 'invoke') { $patternType = [System.Windows.Automation.InvokePattern]::Pattern }
    elseif ($requestedAction -eq 'toggle') { $patternType = [System.Windows.Automation.TogglePattern]::Pattern }
    else { $patternType = [System.Windows.Automation.SelectionItemPattern]::Pattern }
    if (-not $match.TryGetCurrentPattern($patternType, [ref]$pattern)) {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = ('The element does not support ' + $requestedAction) } | ConvertTo-Json -Compress
      exit 0
    }
    if ($requestedAction -eq 'invoke') { $pattern.Invoke() }
    elseif ($requestedAction -eq 'toggle') { $pattern.Toggle() }
    else { $pattern.Select() }
    $action = $requestedAction
  } elseif ($requestedAction -eq 'expand' -or $requestedAction -eq 'collapse') {
    if (-not $match.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'The element does not support ExpandCollapsePattern' } | ConvertTo-Json -Compress
      exit 0
    }
    if ($requestedAction -eq 'expand') { $pattern.Expand() } else { $pattern.Collapse() }
    $action = $requestedAction
  } elseif ($requestedAction -eq 'set_range') {
    $targetValue = $null
    if ($null -ne $p.rangeValue) { $targetValue = [double]$p.rangeValue }
    if ($null -eq $targetValue -or [double]::IsNaN($targetValue) -or [double]::IsInfinity($targetValue)) {
      [pscustomobject]@{ ok = $false; code = 'invalid_argument'; message = 'value must be a finite number for set_range' } | ConvertTo-Json -Compress
      exit 0
    }
    if (-not $match.TryGetCurrentPattern([System.Windows.Automation.RangeValuePattern]::Pattern, [ref]$pattern)) {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'The element does not support RangeValuePattern' } | ConvertTo-Json -Compress
      exit 0
    }
    $rangeMin = [double]$pattern.Current.Minimum
    $rangeMax = [double]$pattern.Current.Maximum
    if ($targetValue -lt $rangeMin -or $targetValue -gt $rangeMax) {
      [pscustomobject]@{ ok = $false; code = 'value_out_of_range'; message = ('value must be between ' + $rangeMin + ' and ' + $rangeMax) } | ConvertTo-Json -Compress
      exit 0
    }
    if ([bool]$pattern.Current.IsReadOnly) {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'The element does not support setting RangeValue' } | ConvertTo-Json -Compress
      exit 0
    }
    try { $pattern.SetValue($targetValue) } catch {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
      exit 0
    }
    $action = 'set_range'
  } elseif ($requestedAction -eq 'scroll_into_view') {
    if (-not $match.TryGetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern, [ref]$pattern)) {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'The element does not support ScrollItemPattern' } | ConvertTo-Json -Compress
      exit 0
    }
    $pattern.ScrollIntoView(); $action = 'scroll_into_view'
  } elseif ($requestedAction -eq 'focus') {
    $match.SetFocus(); $action = 'focus'
  } elseif ($requestedAction -like 'scroll_*' -or $requestedAction -like 'page_*') {
    if (-not $match.TryGetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern, [ref]$pattern)) {
      [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = 'The element does not support ScrollPattern' } | ConvertTo-Json -Compress
      exit 0
    }
    $no = [System.Windows.Automation.ScrollAmount]::NoAmount
    $h = $no; $v = $no
    switch ($requestedAction) {
      'scroll_up' { $v = [System.Windows.Automation.ScrollAmount]::SmallDecrement }
      'scroll_down' { $v = [System.Windows.Automation.ScrollAmount]::SmallIncrement }
      'scroll_left' { $h = [System.Windows.Automation.ScrollAmount]::SmallDecrement }
      'scroll_right' { $h = [System.Windows.Automation.ScrollAmount]::SmallIncrement }
      'page_up' { $v = [System.Windows.Automation.ScrollAmount]::LargeDecrement }
      'page_down' { $v = [System.Windows.Automation.ScrollAmount]::LargeIncrement }
      'page_left' { $h = [System.Windows.Automation.ScrollAmount]::LargeDecrement }
      'page_right' { $h = [System.Windows.Automation.ScrollAmount]::LargeIncrement }
    }
    $pattern.Scroll($h, $v); $action = $requestedAction
  } else {
    [pscustomobject]@{ ok = $false; code = 'element_not_actionable'; message = ('Unsupported action: ' + $requestedAction) } | ConvertTo-Json -Compress
    exit 0
  }
  [pscustomobject]@{ ok = $true; windowTitle = $windowTitle; elementName = $actualName; controlType = $actualType; action = $action } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = 'powershell_error'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const GET_ELEMENT_SCRIPT = PS_HEAD + `try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName WindowsBase
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwForegroundRead {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $wantedWindow = [string]$p.windowTitle
  $wantedHandle = [int64]$p.windowHandle
  $wantedName = [string]$p.elementName
  $wantedAutomationId = [string]$p.automationId
  $wantedIndex = [int]$p.index
  $wantedType = [string]$p.controlType
  $root = $null
  if ($wantedHandle -gt 0) {
    try {
      $candidate = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$wantedHandle)
      if ($null -ne $candidate) { $root = $candidate }
    } catch { $root = $null }
  } elseif ($wantedWindow) {
    $children = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $partial = $null
    foreach ($candidate in $children) {
      $n = ''
      try { $n = [string]$candidate.Current.Name } catch { continue }
      if ($n.Equals($wantedWindow, [StringComparison]::OrdinalIgnoreCase)) { $root = $candidate; break }
      if ($null -eq $partial -and $n.IndexOf($wantedWindow, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $partial = $candidate }
    }
    if ($null -eq $root) { $root = $partial }
  } else {
    $hwnd = [CuwForegroundRead]::GetForegroundWindow()
    if ($hwnd -ne [IntPtr]::Zero) { $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd) }
  }
  if ($null -eq $root) {
    [pscustomobject]@{ ok = $false; code = 'window_not_found'; message = 'No matching top-level window was found' } | ConvertTo-Json -Compress
    exit 0
  }
  $windowTitle = ''
  try { $windowTitle = [string]$root.Current.Name } catch {}
  $script:walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $script:match = $null
  $script:matches = 0
  $script:count = 0
  $script:limit = 400
  function FindElement([System.Windows.Automation.AutomationElement]$el, [int]$depth) {
    if ($null -ne $script:match -or $depth -gt 12 -or $script:count -ge $script:limit) { return }
    $script:count++
    $name = ''; $type = ''; $aid = ''; $enabled = $false
    try {
      $cur = $el.Current
      $name = [string]$cur.Name
      $type = [string]$cur.ControlType.ProgrammaticName -replace '^ControlType[.]', ''
      $aid = [string]$cur.AutomationId
      $enabled = [bool]$cur.IsEnabled
    } catch { return }
    if ($enabled -and ($wantedName -eq '' -or $name.Equals($wantedName, [StringComparison]::OrdinalIgnoreCase)) -and ($wantedAutomationId -eq '' -or $aid.Equals($wantedAutomationId, [StringComparison]::OrdinalIgnoreCase)) -and ($wantedType -eq '' -or $type.Equals($wantedType, [StringComparison]::OrdinalIgnoreCase))) {
      if ($script:matches -eq $wantedIndex) { $script:match = $el; return }
      $script:matches++
      return
    }
    $child = $null
    try { $child = $script:walker.GetFirstChild($el) } catch { return }
    while ($null -ne $child -and $null -eq $script:match -and $script:count -lt $script:limit) {
      FindElement $child ($depth + 1)
      if ($null -ne $script:match) { break }
      $next = $null
      try { $next = $script:walker.GetNextSibling($child) } catch { break }
      $child = $next
    }
  }
  FindElement $root 0
  if ($null -eq $script:match) {
    [pscustomobject]@{ ok = $false; code = 'element_not_found'; message = 'No enabled matching UI element was found' } | ConvertTo-Json -Compress
    exit 0
  }
  $match = $script:match
  $cur = $match.Current
  $actualName = [string]$cur.Name
  $actualType = [string]$cur.ControlType.ProgrammaticName -replace '^ControlType[.]', ''
  $aid = [string]$cur.AutomationId
  $enabled = [bool]$cur.IsEnabled
  $offscreen = [bool]$cur.IsOffscreen
  $acceleratorKey = [string]$cur.AcceleratorKey
  $itemStatus = [string]$cur.ItemStatus
  $requiredForForm = [bool]$cur.IsRequiredForForm
  $keyboardFocusable = [bool]$cur.IsKeyboardFocusable
  $hasKeyboardFocus = [bool]$cur.HasKeyboardFocus
  $processId = [int]$cur.ProcessId
  $x = 0; $y = 0; $w = 0; $h = 0
  try {
    $rect = $cur.BoundingRectangle
    if (-not $rect.IsEmpty) { $x = [int][Math]::Round($rect.X); $y = [int][Math]::Round($rect.Y); $w = [int][Math]::Round($rect.Width); $h = [int][Math]::Round($rect.Height) }
  } catch {}
  $value = ''
  $isPassword = $false
  $isReadOnly = $null
  $pattern = $null
  if ($match.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
    try {
      $isPassword = [bool]$pattern.Current.IsPassword
      $isReadOnly = [bool]$pattern.Current.IsReadOnly
      if (-not $isPassword) { $value = [string]$pattern.Current.Value }
    } catch {}
  }
  if ($value.Length -gt 1024) { $value = $value.Substring(0, 1024) }
  $helpText = ''
  try { $helpText = ([string]$cur.HelpText).Trim() } catch { $helpText = '' }
  if ($helpText.Length -gt 512) { $helpText = $helpText.Substring(0, 512) }
  $toggleState = $null
  $togglePattern = $null
  try {
    if ($match.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$togglePattern)) {
      $toggleNumber = [int]$togglePattern.Current.ToggleState
      if ($toggleNumber -eq 0) { $toggleState = 'off' } elseif ($toggleNumber -eq 1) { $toggleState = 'on' } elseif ($toggleNumber -eq 2) { $toggleState = 'indeterminate' }
    }
  } catch { $toggleState = $null }
  $isSelected = $null
  $selectionPattern = $null
  try {
    if ($match.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selectionPattern)) {
      $isSelected = [bool]$selectionPattern.Current.IsSelected
    }
  } catch { $isSelected = $null }
  $rangeValue = $null; $rangeMinimum = $null; $rangeMaximum = $null
  $rangePattern = $null
  try {
    if ($match.TryGetCurrentPattern([System.Windows.Automation.RangeValuePattern]::Pattern, [ref]$rangePattern)) {
      $rangeValue = [double]$rangePattern.Current.Value
      $rangeMinimum = [double]$rangePattern.Current.Minimum
      $rangeMaximum = [double]$rangePattern.Current.Maximum
    }
  } catch { $rangeValue = $null; $rangeMinimum = $null; $rangeMaximum = $null }
  $textValue = $null; $textTruncated = $false; $selectionText = $null
  $textPattern = $null
  if (-not $isPassword) {
    try {
      if ($match.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$textPattern)) {
        $docRange = $textPattern.DocumentRange
        $fullText = [string]$docRange.GetText(-1)
        if ($fullText.Length -gt 4096) { $fullText = $fullText.Substring(0, 4096); $textTruncated = $true }
        $textValue = $fullText
        try {
          $ranges = @($textPattern.GetSelection())
          if ($null -ne $ranges -and $ranges.Count -gt 0) {
            $selectionText = [string]$ranges[0].GetText(-1)
            if ($selectionText.Length -gt 512) { $selectionText = $selectionText.Substring(0, 512) }
          }
        } catch { $selectionText = $null }
      }
    } catch { $textValue = $null; $textTruncated = $false }
  }
  $selection = $null
  if ($null -ne $selectionText) {
    $selection = [pscustomobject]@{ text = $selectionText }
  }
  [pscustomobject]@{ ok = $true; windowTitle = $windowTitle; elementName = $actualName; controlType = $actualType; automationId = $aid; processId = $processId; value = $value; isPassword = $isPassword; isReadOnly = $isReadOnly; helpText = $helpText; acceleratorKey = $acceleratorKey; itemStatus = $itemStatus; isRequiredForForm = $requiredForForm; isKeyboardFocusable = $keyboardFocusable; hasKeyboardFocus = $hasKeyboardFocus; text = $textValue; textTruncated = $textTruncated; selection = $selection; isEnabled = $enabled; isOffscreen = $offscreen; toggleState = $toggleState; isSelected = $isSelected; rangeValue = $rangeValue; rangeMinimum = $rangeMinimum; rangeMaximum = $rangeMaximum; bounds = [pscustomobject]@{ x = $x; y = $y; width = $w; height = $h } } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = 'powershell_error'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const SCREENSHOT_SCRIPT = PS_HEAD + `$temp = ''
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $path = [string]$p.path
  $temp = [string]$p.temp
  $display = [string]$p.display
  $windowHandle = [int64]$p.windowHandle
  $max = [int]$p.maxDim
  $dir = [System.IO.Path]::GetDirectoryName($path)
  if ($dir -and -not [System.IO.Directory]::Exists($dir)) { throw ('output directory does not exist: ' + $dir) }
  $width = 0; $height = 0; $hwnd = [IntPtr]::Zero
  if ($windowHandle -gt 0) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CuWinShot {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
}
'@
    $hwnd = [IntPtr]$windowHandle
    $rect = New-Object CuWinShot+RECT
    if (-not [CuWinShot]::GetWindowRect($hwnd, [ref]$rect)) { throw 'window handle not found' }
    $width = [int]($rect.Right - $rect.Left); $height = [int]($rect.Bottom - $rect.Top)
  } else {
    $screens = [System.Windows.Forms.Screen]::AllScreens
    $screen = $null
    if ($display -eq 'primary') { $screen = $screens | Where-Object { $_.Primary } | Select-Object -First 1 }
    else {
      $idx = [int]$display
      if ($idx -lt 0 -or $idx -ge $screens.Length) { throw 'display index out of range' }
      $screen = $screens[$idx]
    }
    if ($null -eq $screen) { throw 'no display is available' }
    $bounds = $screen.Bounds
    $width = [int]$bounds.Width; $height = [int]$bounds.Height
  }
  if ($width -le 0 -or $height -le 0 -or $width -gt $max -or $height -gt $max) { throw ('capture dimensions out of bounds: ' + $width + 'x' + $height) }
  $bmp = [System.Drawing.Bitmap]::new($width, $height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = $null
  try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    if ($windowHandle -gt 0) {
      $hdc = $g.GetHdc()
      try { $printed = [CuWinShot]::PrintWindow($hwnd, $hdc, 2); if (-not $printed) { $printed = [CuWinShot]::PrintWindow($hwnd, $hdc, 0) } } finally { $g.ReleaseHdc($hdc) }
      if (-not $printed) { throw 'PrintWindow failed for this window' }
    } else {
      $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    }
    $bmp.Save($temp, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    if ($null -ne $g) { $g.Dispose() }
    $bmp.Dispose()
  }
  Move-Item -LiteralPath $temp -Destination $path -Force
  [pscustomobject]@{ ok = $true; path = $path; width = $width; height = $height } | ConvertTo-Json -Compress
} catch {
  if ($temp) { try { if ([System.IO.File]::Exists($temp)) { [System.IO.File]::Delete($temp) } } catch {} }
  [pscustomobject]@{ ok = $false; code = 'screenshot_failed'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const CLICK_SCRIPT = PS_HEAD + `try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwMouse {
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $x = [int]$p.x; $y = [int]$p.y; $down = [uint32]$p.down; $up = [uint32]$p.up
  $clickCount = 1
  if ($null -ne $p.clickCount) { $clickCount = [int]$p.clickCount }
  if ($clickCount -ne 1 -and $clickCount -ne 2) { throw 'clickCount must be 1 or 2' }
  $holdMs = 30
  if ($null -ne $p.holdMs) { $holdMs = [int]$p.holdMs }
  if ($holdMs -lt 0 -or $holdMs -gt 3000) { throw 'holdMs must be between 0 and 3000' }
  $vkMap = @{ ctrl = 0x11; shift = 0x10; alt = 0x12; meta = 0x5B }
  $vks = @()
  foreach ($m in @($p.modifiers)) { if ($vkMap.ContainsKey([string]$m)) { $vks += [byte]$vkMap[[string]$m] } }
  foreach ($vk in $vks) { [CuwMouse]::keybd_event($vk, 0, 0, [UIntPtr]::Zero) }
  try {
    if (-not [CuwMouse]::SetCursorPos($x, $y)) { throw 'SetCursorPos failed' }
    Start-Sleep -Milliseconds 30
    for ($i = 0; $i -lt $clickCount; $i++) {
      if ($i -gt 0) { Start-Sleep -Milliseconds 35 }
      [CuwMouse]::mouse_event($down, 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds $holdMs
      [CuwMouse]::mouse_event($up, 0, 0, 0, [UIntPtr]::Zero)
    }
  } finally {
    foreach ($vk in $vks) { [CuwMouse]::keybd_event($vk, 0, 2, [UIntPtr]::Zero) }
  }
  [pscustomobject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = 'input_failed'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const SCROLL_SCRIPT = PS_HEAD + `try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwScroll {
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] public static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extra);
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $x = [int]$p.x; $y = [int]$p.y; $dx = [int]$p.deltaX; $dy = [int]$p.deltaY
  if ($dx -lt -10 -or $dx -gt 10 -or $dy -lt -10 -or $dy -gt 10) { throw "scroll delta must be between -10 and 10" }
  if ($dx -eq 0 -and $dy -eq 0) { throw "at least one scroll delta must be nonzero" }
  if (-not [CuwScroll]::SetCursorPos($x, $y)) { throw "SetCursorPos failed" }
  Start-Sleep -Milliseconds 30
  if ($dy -ne 0) {
    $direction = 120
    if ($dy -lt 0) { $direction = -120 }
    for ($i = 0; $i -lt [Math]::Abs($dy); $i++) {
      [CuwScroll]::mouse_event(0x0800, 0, 0, $direction, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 20
    }
  }
  if ($dx -ne 0) {
    $direction = -120
    if ($dx -lt 0) { $direction = 120 }
    for ($i = 0; $i -lt [Math]::Abs($dx); $i++) {
      [CuwScroll]::mouse_event(0x01000, 0, 0, $direction, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 20
    }
  }
  [pscustomobject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = "input_failed"; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const DRAG_SCRIPT = PS_HEAD + `try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwDrag {
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $x1 = [int]$p.x1; $y1 = [int]$p.y1; $x2 = [int]$p.x2; $y2 = [int]$p.y2
  $down = [uint32]$p.down; $up = [uint32]$p.up; $duration = [int]$p.durationMs
  if ($duration -lt 50 -or $duration -gt 5000) { throw "durationMs must be between 50 and 5000" }
  if (-not [CuwDrag]::SetCursorPos($x1, $y1)) { throw "SetCursorPos failed" }
  Start-Sleep -Milliseconds 30
  $steps = [Math]::Max(1, [Math]::Min(40, [int]($duration / 20)))
  $stepDelay = [Math]::Max(1, [int]($duration / $steps))
  $vkMap = @{ ctrl = 0x11; shift = 0x10; alt = 0x12; meta = 0x5B }
  $vks = @()
  foreach ($m in @($p.modifiers)) { if ($vkMap.ContainsKey([string]$m)) { $vks += [byte]$vkMap[[string]$m] } }
  foreach ($vk in $vks) { [CuwDrag]::keybd_event($vk, 0, 0, [UIntPtr]::Zero) }
  [CuwDrag]::mouse_event($down, 0, 0, 0, [UIntPtr]::Zero)
  try {
    for ($i = 1; $i -le $steps; $i++) {
      $x = [int][Math]::Round($x1 + ($x2 - $x1) * $i / $steps)
      $y = [int][Math]::Round($y1 + ($y2 - $y1) * $i / $steps)
      if (-not [CuwDrag]::SetCursorPos($x, $y)) { throw "SetCursorPos failed" }
      Start-Sleep -Milliseconds $stepDelay
    }
  } finally {
    [CuwDrag]::mouse_event($up, 0, 0, 0, [UIntPtr]::Zero)
    foreach ($vk in $vks) { [CuwDrag]::keybd_event($vk, 0, 2, [UIntPtr]::Zero) }
  }
  [pscustomobject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = "input_failed"; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const HOVER_SCRIPT = PS_HEAD + `try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwHover {
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetCursorPos(int x, int y);
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $x = [int]$p.x; $y = [int]$p.y
  if (-not [CuwHover]::SetCursorPos($x, $y)) { throw "SetCursorPos failed" }
  [pscustomobject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = "input_failed"; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const TOGGLE_MOUSE_SCRIPT = PS_HEAD + `try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwToggle {
  [DllImport("user32.dll", SetLastError = true)] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
"@
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  [CuwToggle]::mouse_event([uint32]$p.flag, 0, 0, 0, [UIntPtr]::Zero)
  [pscustomobject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = "input_failed"; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const TYPE_TEXT_SCRIPT = PS_HEAD + `try {
  Add-Type -AssemblyName System.Windows.Forms
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $cr = [string][char]13; $lf = [string][char]10
  $text = ([string]$p.text).Replace($cr + $lf, $lf).Replace($cr, $lf)
  $tokens = New-Object System.Collections.Generic.List[string]
  foreach ($ch in $text.ToCharArray()) {
    $code = [int]$ch
    if ($code -eq 10) { $tokens.Add('{ENTER}') }
    elseif ($code -eq 9) { $tokens.Add('{TAB}') }
    elseif ($ch -eq '+') { $tokens.Add('{+}') }
    elseif ($ch -eq '^') { $tokens.Add('{^}') }
    elseif ($ch -eq '%') { $tokens.Add('{%}') }
    elseif ($ch -eq '~') { $tokens.Add('{~}') }
    elseif ($ch -eq '(') { $tokens.Add('{(}') }
    elseif ($ch -eq ')') { $tokens.Add('{)}') }
    elseif ($ch -eq '{') { $tokens.Add('{{}') }
    elseif ($ch -eq '}') { $tokens.Add('{}}') }
    elseif ($ch -eq '[') { $tokens.Add('{[}') }
    elseif ($ch -eq ']') { $tokens.Add('{]}') }
    else { $tokens.Add([string]$ch) }
  }
  $buf = New-Object System.Text.StringBuilder
  $count = 0
  foreach ($t in $tokens) {
    [void]$buf.Append($t)
    $count++
    if ($count -ge 64) {
      [System.Windows.Forms.SendKeys]::SendWait($buf.ToString())
      [void]$buf.Clear()
      $count = 0
      Start-Sleep -Milliseconds 5
    }
  }
  if ($buf.Length -gt 0) { [System.Windows.Forms.SendKeys]::SendWait($buf.ToString()) }
  [pscustomobject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = 'input_failed'; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

const KEYPRESS_SCRIPT = PS_HEAD + `try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CuwKeys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
  Add-Type -AssemblyName System.Windows.Forms
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CUW_PAYLOAD_B64)) | ConvertFrom-Json
  $vkMap = @{ ctrl = 0x11; shift = 0x10; alt = 0x12; meta = 0x5B }
  $vks = @()
  foreach ($m in @($p.modifiers)) { if ($vkMap.ContainsKey([string]$m)) { $vks += [byte]$vkMap[[string]$m] } }
  foreach ($vk in $vks) { [CuwKeys]::keybd_event($vk, 0, 0, [UIntPtr]::Zero) }
  try {
    [System.Windows.Forms.SendKeys]::SendWait([string]$p.send)
  } finally {
    foreach ($vk in $vks) { [CuwKeys]::keybd_event($vk, 0, 2, [UIntPtr]::Zero) }
  }
  [pscustomobject]@{ ok = $true } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; code = "input_failed"; message = [string]$_.Exception.Message } | ConvertTo-Json -Compress
}`;

export async function listWindows(options: ListWindowsOptions): Promise<ActionResult<{ windows: WindowInfo[] }>> {
  const opts = options ?? ({} as ListWindowsOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  let processName = "";
  if (opts.processName !== undefined) {
    if (typeof opts.processName !== "string" || opts.processName.length > 128) return fail("invalid_argument", "processName must be a string of at most 128 characters");
    processName = opts.processName.trim().toLowerCase();
  }
  const result = await runPowerShell(opts.runner, LIST_WINDOWS_SCRIPT, {}, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const parsed = parseJsonObject(result.stdout);
  if (!parsed.ok) return parsed;
  const scriptError = scriptFailure(parsed.value);
  if (scriptError) return scriptError;
  if (!Array.isArray(parsed.value.windows)) return fail("invalid_output", "PowerShell returned no windows array");
  const windows: WindowInfo[] = [];
  for (const raw of parsed.value.windows) {
    if (windows.length >= MAX_WINDOWS) break;
    const info = normalizeWindow(raw);
    if (info && processName && !info.processName.toLowerCase().includes(processName)) continue;
    if (info) windows.push(info);
  }
  emitLog(opts.onLog, "listWindows", "count=" + windows.length);
  return { ok: true, windows };
}

export async function getUiOutline(options: UiOutlineOptions): Promise<UiOutlineResult> {
  const opts = options ?? ({} as UiOutlineOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  let windowTitle = "";
  if (opts.windowTitle !== undefined) {
    if (typeof opts.windowTitle !== "string" || opts.windowTitle.length > 512) return fail("invalid_argument", "windowTitle must be a string of at most 512 characters");
    windowTitle = opts.windowTitle.trim();
  }
  let windowHandle = 0;
  if (opts.windowHandle !== undefined) {
    if (typeof opts.windowHandle !== "number" || !Number.isInteger(opts.windowHandle) || opts.windowHandle < 1 || opts.windowHandle > 4294967295) return fail("invalid_argument", "windowHandle must be an integer from 1 to 4294967295");
    windowHandle = opts.windowHandle;
  }
  const maxNodes = normalizeMaxNodes(opts.maxNodes);
  const env = { CUW_PAYLOAD_B64: encodePayload({ windowTitle, windowHandle, maxNodes, maxDepth: MAX_OUTLINE_DEPTH }) };
  const result = await runPowerShell(opts.runner, OUTLINE_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const parsed = parseJsonObject(result.stdout);
  if (!parsed.ok) return parsed;
  const scriptError = scriptFailure(parsed.value);
  if (scriptError) return scriptError;
  if (!Array.isArray(parsed.value.nodes)) return fail("invalid_output", "PowerShell returned no nodes array");
  const nodes: UiNode[] = [];
  for (const raw of parsed.value.nodes) {
    if (nodes.length >= maxNodes) break;
    const node = normalizeNode(raw);
    if (node) nodes.push(node);
  }
  const rawWindow = parsed.value.window;
  const scriptTitle = rawWindow && typeof rawWindow === "object" && !Array.isArray(rawWindow) && typeof (rawWindow as JsonObject).title === "string" ? ((rawWindow as JsonObject).title as string).slice(0, 512) : "";
  const title = scriptTitle || windowTitle;
  emitLog(opts.onLog, "getUiOutline", "nodes=" + nodes.length + " maxNodes=" + maxNodes);
  return { ok: true, windowTitle: title, nodes, text: formatOutline(title, nodes) };
}

export async function invokeElement(options: InvokeElementOptions): Promise<InvokeElementResult> {
  const opts = options ?? ({} as InvokeElementOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  let elementName = "";
  if (opts.elementName !== undefined) {
    if (typeof opts.elementName !== "string" || opts.elementName.length > 512) return fail("invalid_argument", "elementName must be a string of at most 512 characters");
    elementName = opts.elementName.trim();
  }
  let automationId = "";
  if (opts.automationId !== undefined) {
    if (typeof opts.automationId !== "string" || opts.automationId.length > 256) return fail("invalid_argument", "automationId must be a string of at most 256 characters");
    automationId = opts.automationId.trim();
  }
  if (!elementName && !automationId) return fail("invalid_argument", "elementName or automationId is required");
  let windowHandle = 0;
  if (opts.windowHandle !== undefined) {
    if (typeof opts.windowHandle !== "number" || !Number.isInteger(opts.windowHandle) || opts.windowHandle < 1 || opts.windowHandle > 4294967295) return fail("invalid_argument", "windowHandle must be an integer from 1 to 4294967295");
    windowHandle = opts.windowHandle;
  }
  let windowTitle = "";
  if (opts.windowTitle !== undefined) {
    if (typeof opts.windowTitle !== "string" || opts.windowTitle.length > 512) return fail("invalid_argument", "windowTitle must be a string of at most 512 characters");
    windowTitle = opts.windowTitle.trim();
  }
  let controlType = "";
  if (opts.controlType !== undefined) {
    if (typeof opts.controlType !== "string" || opts.controlType.length > 64) return fail("invalid_argument", "controlType must be a string of at most 64 characters");
    controlType = opts.controlType.trim();
  }
  let index = 0;
  if (opts.index !== undefined) {
    if (typeof opts.index !== "number" || !Number.isInteger(opts.index) || opts.index < 0 || opts.index > 99) return fail("invalid_argument", "index must be an integer from 0 to 99");
    index = opts.index;
  }
  let requestedAction = "auto";
  if (opts.action !== undefined) {
    const allowed = ["auto", "invoke", "toggle", "select", "expand", "collapse", "scroll_up", "scroll_down", "scroll_left", "scroll_right", "page_up", "page_down", "page_left", "page_right", "scroll_into_view", "focus", "set_range"];
    if (typeof opts.action !== "string" || !allowed.includes(opts.action)) return fail("invalid_argument", "action must be one of: " + allowed.join(", "));
    requestedAction = opts.action;
  }
  let value = "", setValue = false;
  let rangeValue: number | undefined;
  if (requestedAction === "set_range") {
    if (typeof opts.value !== "string" || opts.value.length > MAX_TEXT_LENGTH) return fail("invalid_argument", "value must be provided as a finite number for action set_range");
    const text = opts.value.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return fail("invalid_argument", "value must be a finite number for action set_range");
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return fail("invalid_argument", "value must be a finite number for action set_range");
    rangeValue = parsed;
  } else if (opts.value !== undefined) {
    if (typeof opts.value !== "string" || opts.value.length > MAX_TEXT_LENGTH) return fail("invalid_argument", "value must be a string of at most " + MAX_TEXT_LENGTH + " characters");
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(opts.value)) return fail("invalid_argument", "value contains unsupported control characters");
    if (requestedAction !== "auto") return fail("invalid_argument", "value cannot be combined with an explicit action");
    value = opts.value; setValue = true;
  }
  const payload: Record<string, unknown> = { windowTitle, windowHandle, elementName, automationId, controlType, value, setValue, action: requestedAction, index };
  if (rangeValue !== undefined) payload.rangeValue = rangeValue;
  const env = { CUW_PAYLOAD_B64: encodePayload(payload) };
  const result = await runPowerShell(opts.runner, INVOKE_ELEMENT_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const parsed = parseJsonObject(result.stdout);
  if (!parsed.ok) return parsed;
  const scriptError = scriptFailure(parsed.value);
  if (scriptError) return scriptError;
  const row = parsed.value;
  const title = typeof row.windowTitle === "string" ? row.windowTitle.slice(0, 512) : windowTitle;
  const name = typeof row.elementName === "string" ? row.elementName.slice(0, 512) : elementName;
  const type = typeof row.controlType === "string" ? row.controlType.slice(0, 128) : controlType;
  const action = typeof row.action === "string" ? row.action.slice(0, 32) : "";
  if (!action) return fail("invalid_output", "PowerShell returned no element action");
  emitLog(opts.onLog, "invokeElement", "action=" + action);
  return { ok: true, windowTitle: title, elementName: name, controlType: type, action };
}

export async function getElement(options: GetElementOptions): Promise<GetElementResult> {
  const opts = options ?? ({} as GetElementOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  let elementName = "";
  if (opts.elementName !== undefined) {
    if (typeof opts.elementName !== "string" || opts.elementName.length > 512) return fail("invalid_argument", "elementName must be a string of at most 512 characters");
    elementName = opts.elementName.trim();
  }
  let automationId = "";
  if (opts.automationId !== undefined) {
    if (typeof opts.automationId !== "string" || opts.automationId.length > 256) return fail("invalid_argument", "automationId must be a string of at most 256 characters");
    automationId = opts.automationId.trim();
  }
  if (!elementName && !automationId) return fail("invalid_argument", "elementName or automationId is required");
  let windowHandle = 0;
  if (opts.windowHandle !== undefined) {
    if (typeof opts.windowHandle !== "number" || !Number.isInteger(opts.windowHandle) || opts.windowHandle < 1 || opts.windowHandle > 4294967295) return fail("invalid_argument", "windowHandle must be an integer from 1 to 4294967295");
    windowHandle = opts.windowHandle;
  }
  let windowTitle = "";
  if (opts.windowTitle !== undefined) {
    if (typeof opts.windowTitle !== "string" || opts.windowTitle.length > 512) return fail("invalid_argument", "windowTitle must be a string of at most 512 characters");
    windowTitle = opts.windowTitle.trim();
  }
  let controlType = "";
  if (opts.controlType !== undefined) {
    if (typeof opts.controlType !== "string" || opts.controlType.length > 64) return fail("invalid_argument", "controlType must be a string of at most 64 characters");
    controlType = opts.controlType.trim();
  }
  let index = 0;
  if (opts.index !== undefined) {
    if (typeof opts.index !== "number" || !Number.isInteger(opts.index) || opts.index < 0 || opts.index > 99) return fail("invalid_argument", "index must be an integer from 0 to 99");
    index = opts.index;
  }
  const env = { CUW_PAYLOAD_B64: encodePayload({ windowTitle, windowHandle, elementName, automationId, controlType, index }) };
  const result = await runPowerShell(opts.runner, GET_ELEMENT_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const parsed = parseJsonObject(result.stdout);
  if (!parsed.ok) return parsed;
  const scriptError = scriptFailure(parsed.value);
  if (scriptError) return scriptError;
  const row = parsed.value as Record<string, unknown>;
  const boundsRaw = row.bounds && typeof row.bounds === "object" && !Array.isArray(row.bounds) ? row.bounds as Record<string, unknown> : {};
  const num = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const bounds: Bounds = { x: num(boundsRaw.x), y: num(boundsRaw.y), width: num(boundsRaw.width), height: num(boundsRaw.height) };
  const out: GetElementResult = {
    ok: true,
    windowTitle: typeof row.windowTitle === "string" ? row.windowTitle.slice(0, 512) : windowTitle,
    elementName: typeof row.elementName === "string" ? row.elementName.slice(0, 512) : elementName,
    controlType: typeof row.controlType === "string" ? row.controlType.slice(0, 128) : controlType,
    automationId: typeof row.automationId === "string" ? row.automationId.slice(0, 256) : "",
    ...(typeof row.processId === "number" && Number.isSafeInteger(row.processId) && row.processId >= 0 && row.processId <= 4_294_967_295 ? { processId: row.processId } : {}),
    isPassword: row.isPassword === true,
    isEnabled: row.isEnabled === true,
    isOffscreen: row.isOffscreen === true,
    bounds,
  };
  if (!out.isPassword && typeof row.value === "string" && row.value) out.value = row.value.slice(0, 1024);
  if (typeof row.isReadOnly === "boolean") out.isReadOnly = row.isReadOnly;
  if (typeof row.helpText === "string") {
    const helpText = row.helpText.trim();
    if (helpText) out.helpText = helpText.slice(0, 512);
  }
  if (row.toggleState === "on" || row.toggleState === "off" || row.toggleState === "indeterminate") out.toggleState = row.toggleState;
  if (typeof row.isSelected === "boolean") out.isSelected = row.isSelected;
  if (typeof row.acceleratorKey === "string" && row.acceleratorKey.trim()) out.acceleratorKey = row.acceleratorKey.trim().slice(0, 256);
  if (typeof row.itemStatus === "string" && row.itemStatus.trim()) out.itemStatus = row.itemStatus.trim().slice(0, 512);
  if (typeof row.isRequiredForForm === "boolean" && row.isRequiredForForm) out.isRequiredForForm = true;
  if (typeof row.isKeyboardFocusable === "boolean") out.isKeyboardFocusable = row.isKeyboardFocusable;
  if (typeof row.hasKeyboardFocus === "boolean") out.hasKeyboardFocus = row.hasKeyboardFocus;
  if (typeof row.rangeValue === "number" && Number.isFinite(row.rangeValue)) out.rangeValue = row.rangeValue;
  if (typeof row.rangeMinimum === "number" && Number.isFinite(row.rangeMinimum)) out.rangeMinimum = row.rangeMinimum;
  if (typeof row.rangeMaximum === "number" && Number.isFinite(row.rangeMaximum)) out.rangeMaximum = row.rangeMaximum;
  if (!out.isPassword && typeof row.text === "string") {
    out.text = row.text.slice(0, 4096);
    if (row.textTruncated === true) out.textTruncated = true;
  }
  if (!out.isPassword && row.selection && typeof row.selection === "object" && !Array.isArray(row.selection)) {
    const sel = row.selection as Record<string, unknown>;
    if (typeof sel.text === "string") {
      out.selection = { text: sel.text.slice(0, 512) };
    }
  }
  emitLog(opts.onLog, "getElement", "type=" + out.controlType);
  return out;
}

async function cleanupScreenshot(path: string, temp: string, existedBefore: boolean): Promise<void> {
  try { await rm(temp, { force: true }); } catch { /* best effort */ }
  if (!existedBefore) { try { await rm(path, { force: true }); } catch { /* best effort */ } }
}

export async function screenshot(options: ScreenshotOptions): Promise<ScreenshotResult> {
  const opts = options ?? ({} as ScreenshotOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  let path: string;
  if (opts.path === undefined) {
    path = join(tmpdir(), "hymnix-screenshot-" + Date.now() + "-" + randomBytes(4).toString("hex") + ".png");
  } else {
    if (typeof opts.path !== "string" || !opts.path.trim() || opts.path.length > 4096 || opts.path.includes("\0")) return fail("invalid_argument", "path must be a non-empty string ending in .png");
    path = resolve(opts.path);
    if (extname(path).toLowerCase() !== ".png") return fail("invalid_argument", "screenshot path must end in .png");
  }
  let display = "primary";
  if (opts.display !== undefined && opts.display !== "primary") {
    if (typeof opts.display !== "number" || !Number.isInteger(opts.display) || opts.display < 0 || opts.display > 31) return fail("invalid_argument", "display must be \"primary\" or an integer 0..31");
    display = String(opts.display);
  }
  let windowHandle = 0;
  if (opts.windowHandle !== undefined) {
    if (typeof opts.windowHandle !== "number" || !Number.isInteger(opts.windowHandle) || opts.windowHandle < 1 || opts.windowHandle > 4294967295) return fail("invalid_argument", "windowHandle must be an integer from 1 to 4294967295");
    windowHandle = opts.windowHandle;
  }
  const temp = path + "." + process.pid + "." + randomBytes(4).toString("hex") + ".tmp.png";
  const existedBefore = existsSync(path);
  const env = { CUW_PAYLOAD_B64: encodePayload({ path, temp, display, windowHandle, maxDim: MAX_CAPTURE_DIM }) };
  const result = await runPowerShell(opts.runner, SCREENSHOT_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) { await cleanupScreenshot(path, temp, existedBefore); return result; }
  const parsed = parseJsonObject(result.stdout);
  if (!parsed.ok) { await cleanupScreenshot(path, temp, existedBefore); return parsed; }
  const scriptError = scriptFailure(parsed.value);
  if (scriptError) { await cleanupScreenshot(path, temp, existedBefore); return scriptError; }
  const width = toInt(parsed.value.width), height = toInt(parsed.value.height);
  if (width === null || height === null || width < 1 || height < 1 || width > MAX_CAPTURE_DIM || height > MAX_CAPTURE_DIM) {
    await cleanupScreenshot(path, temp, existedBefore);
    return fail("invalid_output", "Screenshot dimensions are outside 1.." + MAX_CAPTURE_DIM);
  }
  emitLog(opts.onLog, "screenshot", "width=" + width + " height=" + height);
  return { ok: true, path, width, height };
}

function interpretAck(stdout: string): { ok: false; error: ComputerUseError } | null {
  const parsed = parseJsonObject(stdout);
  if (!parsed.ok) return parsed;
  const scriptError = scriptFailure(parsed.value);
  if (scriptError) return scriptError;
  if (parsed.value.ok !== true) return fail("invalid_output", "PowerShell returned an unexpected acknowledgement");
  return null;
}

const MOUSE_FLAGS: Record<string, { down: number; up: number }> = { left: { down: 0x0002, up: 0x0004 }, right: { down: 0x0008, up: 0x0010 }, middle: { down: 0x0020, up: 0x0040 } };

export async function click(options: ClickOptions): Promise<ActionResult> {
  const opts = options ?? ({} as ClickOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  const validCoord = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_COORD;
  if (!validCoord(opts.x) || !validCoord(opts.y)) return fail("invalid_argument", "x and y must be integers between 0 and " + MAX_COORD);
  const button = opts.button === undefined ? "left" : opts.button;
  if (button !== "left" && button !== "right" && button !== "middle") return fail("invalid_argument", "button must be left, right or middle");
  const clickCount = opts.clickCount === undefined ? 1 : opts.clickCount;
  if (clickCount !== 1 && clickCount !== 2) return fail("invalid_argument", "clickCount must be 1 or 2");
  const holdMs = opts.holdMs === undefined ? 30 : opts.holdMs;
  if (typeof holdMs !== "number" || !Number.isInteger(holdMs) || holdMs < 0 || holdMs > 3000) return fail("invalid_argument", "holdMs must be an integer between 0 and 3000");
  const modifiers = opts.modifiers === undefined ? [] : opts.modifiers;
  if (!Array.isArray(modifiers) || modifiers.length > 4) return fail("invalid_argument", "modifiers must be an array of up to four keys");
  const seenModifiers = new Set<string>();
  for (const modifier of modifiers) {
    if (modifier !== "ctrl" && modifier !== "shift" && modifier !== "alt" && modifier !== "meta") return fail("invalid_argument", "modifiers may only contain ctrl, shift, alt or meta");
    if (seenModifiers.has(modifier)) return fail("invalid_argument", "modifiers must not contain duplicates");
    seenModifiers.add(modifier);
  }
  const flags = MOUSE_FLAGS[button];
  const payload: Record<string, number | string[]> = { x: opts.x, y: opts.y, down: flags.down, up: flags.up };
  if (clickCount === 2) payload.clickCount = 2;
  if (opts.holdMs !== undefined) payload.holdMs = holdMs;
  if (modifiers.length) payload.modifiers = modifiers;
  const env = { CUW_PAYLOAD_B64: encodePayload(payload) };
  const result = await runPowerShell(opts.runner, CLICK_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const ack = interpretAck(result.stdout);
  if (ack) return ack;
  emitLog(opts.onLog, "click", "button=" + button + (clickCount === 2 ? " count=2" : "") + (modifiers.length ? " mods=" + modifiers.join("+") : ""));
  return { ok: true };
}

export async function scroll(options: ScrollOptions): Promise<ActionResult> {
  const opts = options ?? ({} as ScrollOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  const validCoord = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_COORD;
  if (!validCoord(opts.x) || !validCoord(opts.y)) return fail("invalid_argument", "x and y must be integers between 0 and " + MAX_COORD);
  const deltaX = opts.deltaX === undefined ? 0 : opts.deltaX;
  const deltaY = opts.deltaY === undefined ? 0 : opts.deltaY;
  const validDelta = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= -10 && n <= 10;
  if (!validDelta(deltaX) || !validDelta(deltaY)) return fail("invalid_argument", "deltaX and deltaY must be integers between -10 and 10");
  if (deltaX === 0 && deltaY === 0) return fail("invalid_argument", "at least one of deltaX or deltaY must be nonzero");
  const env = { CUW_PAYLOAD_B64: encodePayload({ x: opts.x, y: opts.y, deltaX, deltaY }) };
  const result = await runPowerShell(opts.runner, SCROLL_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const ack = interpretAck(result.stdout);
  if (ack) return ack;
  emitLog(opts.onLog, "scroll", "deltaX=" + deltaX + " deltaY=" + deltaY);
  return { ok: true };
}

export async function drag(options: DragOptions): Promise<ActionResult> {
  const opts = options ?? ({} as DragOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  const validCoord = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_COORD;
  if (!validCoord(opts.x1) || !validCoord(opts.y1) || !validCoord(opts.x2) || !validCoord(opts.y2)) return fail("invalid_argument", "coordinates must be integers between 0 and " + MAX_COORD);
  if (opts.x1 === opts.x2 && opts.y1 === opts.y2) return fail("invalid_argument", "drag start and end must differ");
  const button = opts.button === undefined ? "left" : opts.button;
  if (button !== "left" && button !== "right" && button !== "middle") return fail("invalid_argument", "button must be left, right or middle");
  const durationMs = opts.durationMs === undefined ? 400 : opts.durationMs;
  if (typeof durationMs !== "number" || !Number.isInteger(durationMs) || durationMs < 50 || durationMs > 5000) return fail("invalid_argument", "durationMs must be an integer between 50 and 5000");
  const modifiers = opts.modifiers === undefined ? [] : opts.modifiers;
  if (!Array.isArray(modifiers) || modifiers.length > 4) return fail("invalid_argument", "modifiers must be an array of up to four keys");
  const seenModifiers = new Set<string>();
  for (const modifier of modifiers) {
    if (modifier !== "ctrl" && modifier !== "shift" && modifier !== "alt" && modifier !== "meta") return fail("invalid_argument", "modifiers may only contain ctrl, shift, alt or meta");
    if (seenModifiers.has(modifier)) return fail("invalid_argument", "modifiers must not contain duplicates");
    seenModifiers.add(modifier);
  }
  const flags = MOUSE_FLAGS[button];
  const payload: Record<string, unknown> = { x1: opts.x1, y1: opts.y1, x2: opts.x2, y2: opts.y2, down: flags.down, up: flags.up, durationMs };
  if (modifiers.length) payload.modifiers = modifiers;
  const env = { CUW_PAYLOAD_B64: encodePayload(payload) };
  const result = await runPowerShell(opts.runner, DRAG_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const ack = interpretAck(result.stdout);
  if (ack) return ack;
  emitLog(opts.onLog, "drag", "button=" + button + " durationMs=" + durationMs + (modifiers.length ? " mods=" + modifiers.join("+") : ""));
  return { ok: true };
}

export async function hover(options: HoverOptions): Promise<ActionResult> {
  const opts = options ?? ({} as HoverOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  const validCoord = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_COORD;
  if (!validCoord(opts.x) || !validCoord(opts.y)) return fail("invalid_argument", "x and y must be integers between 0 and " + MAX_COORD);
  const env = { CUW_PAYLOAD_B64: encodePayload({ x: opts.x, y: opts.y }) };
  const result = await runPowerShell(opts.runner, HOVER_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const ack = interpretAck(result.stdout);
  if (ack) return ack;
  emitLog(opts.onLog, "hover", "x=" + opts.x + " y=" + opts.y);
  return { ok: true };
}

export async function toggleMouse(options: ToggleMouseOptions): Promise<ActionResult> {
  const opts = options ?? ({} as ToggleMouseOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  if (opts.button !== "left" && opts.button !== "right" && opts.button !== "middle") return fail("invalid_argument", "button must be left, right or middle");
  if (opts.direction !== "down" && opts.direction !== "up") return fail("invalid_argument", "direction must be down or up");
  const flags = MOUSE_FLAGS[opts.button];
  const env = { CUW_PAYLOAD_B64: encodePayload({ flag: opts.direction === "down" ? flags.down : flags.up }) };
  const result = await runPowerShell(opts.runner, TOGGLE_MOUSE_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const ack = interpretAck(result.stdout);
  if (ack) return ack;
  emitLog(opts.onLog, "toggleMouse", "button=" + opts.button + " direction=" + opts.direction);
  return { ok: true };
}

export async function typeText(options: TypeTextOptions): Promise<ActionResult> {
  const opts = options ?? ({} as TypeTextOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  if (typeof opts.text !== "string" || opts.text.length < 1 || opts.text.length > MAX_TEXT_LENGTH) return fail("invalid_argument", "text must be a string of 1.." + MAX_TEXT_LENGTH + " characters");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(opts.text)) return fail("invalid_argument", "text contains unsupported control characters");
  const env = { CUW_PAYLOAD_B64: encodePayload({ text: opts.text }) };
  const result = await runPowerShell(opts.runner, TYPE_TEXT_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const ack = interpretAck(result.stdout);
  if (ack) return ack;
  emitLog(opts.onLog, "typeText", "chars=" + opts.text.length);
  return { ok: true };
}

const NAMED_KEYS: Record<string, string> = { enter: "{ENTER}", tab: "{TAB}", esc: "{ESC}", backspace: "{BACKSPACE}", up: "{UP}", down: "{DOWN}", left: "{LEFT}", right: "{RIGHT}" };

function keyToSendKeys(keys: unknown): { ok: true; send: string } | { ok: false; error: ComputerUseError } {
  if (typeof keys !== "string" || keys.length < 1 || keys.length > 64) return fail("invalid_argument", "keys must be a whitelisted key or Ctrl+key combo");
  const parts = keys.split("+");
  let ctrl = false;
  let base = keys;
  if (parts.length === 2 && parts[0].toLowerCase() === "ctrl") { ctrl = true; base = parts[1]; }
  else if (parts.length !== 1) return fail("invalid_argument", "keys must be a whitelisted key or Ctrl+key combo");
  let sendBase: string;
  if (/^[A-Za-z0-9]$/.test(base)) sendBase = base;
  else if (Object.prototype.hasOwnProperty.call(NAMED_KEYS, base.toLowerCase())) sendBase = NAMED_KEYS[base.toLowerCase()];
  else return fail("invalid_argument", "keys must be a letter, digit, Enter, Tab, Esc, Backspace, arrow, or Ctrl+combo");
  return { ok: true, send: (ctrl ? "^" : "") + sendBase };
}

export async function keypress(options: KeypressOptions): Promise<ActionResult> {
  const opts = options ?? ({} as KeypressOptions);
  if (!hasRunner(opts.runner)) return fail("invalid_argument", RUNNER_MISSING);
  const parsed = keyToSendKeys(opts.keys);
  if (!parsed.ok) return parsed;
  const modifiers = opts.modifiers === undefined ? [] : opts.modifiers;
  if (!Array.isArray(modifiers) || modifiers.length > 4) return fail("invalid_argument", "modifiers must be an array of up to four keys");
  const seenModifiers = new Set<string>();
  for (const modifier of modifiers) {
    if (modifier !== "ctrl" && modifier !== "shift" && modifier !== "alt" && modifier !== "meta") return fail("invalid_argument", "modifiers may only contain ctrl, shift, alt or meta");
    if (seenModifiers.has(modifier)) return fail("invalid_argument", "modifiers must not contain duplicates");
    seenModifiers.add(modifier);
  }
  if (modifiers.length && opts.keys.includes("+")) return fail("invalid_argument", "keys must be a single key when modifiers are provided");
  const payload: Record<string, unknown> = { send: parsed.send };
  if (modifiers.length) payload.modifiers = modifiers;
  const env = { CUW_PAYLOAD_B64: encodePayload(payload) };
  const result = await runPowerShell(opts.runner, KEYPRESS_SCRIPT, env, normalizeTimeout(opts.timeoutMs));
  if (!result.ok) return result;
  const ack = interpretAck(result.stdout);
  if (ack) return ack;
  emitLog(opts.onLog, "keypress", "chars=" + opts.keys.length + (modifiers.length ? " mods=" + modifiers.join("+") : ""));
  return { ok: true };
}

export function createPowerShellRunner(executable = process.platform === "win32" ? "powershell.exe" : "pwsh"): PowerShellRunner {
  const active = new Set<ChildProcess>();
  return {
    run(script, options) {
      return new Promise<RunResult>((resolveRun) => {
        let child: ChildProcess;
        try {
          child = spawn(executable, buildPowerShellArgs(script), { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...options.env } });
        } catch (error) {
          resolveRun({ stdout: "", stderr: error instanceof Error ? error.message : String(error), code: null });
          return;
        }
        active.add(child);
        let stdout = "", stderr = "", settled = false, timedOut = false, killed = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let settleTimer: ReturnType<typeof setTimeout> | undefined;
        const finish = (code: number | null, extra = "") => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          if (settleTimer) clearTimeout(settleTimer);
          active.delete(child);
          resolveRun({ stdout, stderr: stderr || extra, code, timedOut, killed });
        };
        const stop = (reason = "") => {
          if (reason && !stderr) stderr = reason;
          if (killed) return;
          killed = true;
          try { child.kill(); } catch { /* already gone */ }
          settleTimer = setTimeout(() => finish(null), 1000);
          (settleTimer as unknown as { unref?: () => void }).unref?.();
        };
        const append = (bucket: "stdout" | "stderr", chunk: string) => {
          const limit = bucket === "stdout" ? MAX_STDOUT_CHARS : MAX_STDERR_CHARS;
          const next = (bucket === "stdout" ? stdout : stderr) + chunk;
          if (next.length > limit) {
            if (bucket === "stdout") stdout = next.slice(0, limit); else stderr = next.slice(0, limit);
            stop(bucket + " limit exceeded");
            return;
          }
          if (bucket === "stdout") stdout = next; else stderr = next;
        };
        child.stdout?.setEncoding("utf8");
        child.stderr?.setEncoding("utf8");
        child.stdout?.on("data", (chunk: string) => append("stdout", chunk));
        child.stderr?.on("data", (chunk: string) => append("stderr", chunk));
        timer = setTimeout(() => { timedOut = true; stop(); }, Math.max(1, options.timeoutMs));
        child.once("error", (error) => finish(null, error instanceof Error ? error.message : String(error)));
        child.once("close", (code) => finish(timedOut ? null : code));
      });
    },
    kill() { for (const child of active) { try { child.kill(); } catch { /* already gone */ } } },
  };
}

export const defaultPowerShellRunner: PowerShellRunner = createPowerShellRunner();
