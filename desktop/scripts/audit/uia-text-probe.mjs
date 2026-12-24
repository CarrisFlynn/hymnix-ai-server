import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getElement, defaultPowerShellRunner } from "../../src/main/computer-use-win.ts";
const runId = process.pid + "-" + Date.now();
const fx = join(tmpdir(), "hx-uia-text-" + runId + ".ps1");
const handleFile = join(tmpdir(), "hx-uia-text-" + runId + ".txt");
writeFileSync(fx, "Add-Type -AssemblyName PresentationFramework\nAdd-Type -AssemblyName PresentationCore\nAdd-Type -AssemblyName WindowsBase\n[xml]$xaml = @\"\n<Window xmlns=\"http://schemas.microsoft.com/winfx/2006/xaml/presentation\" xmlns:x=\"http://schemas.microsoft.com/winfx/2006/xaml\" Title=\"Orbit Text Probe\" Width=\"360\" Height=\"200\" WindowStartupLocation=\"Manual\" Left=\"-3000\" Top=\"-3000\" ShowInTaskbar=\"False\"><StackPanel Margin=\"16\"><TextBox x:Name=\"Doc\" AutomationProperties.AutomationId=\"Doc\" Text=\"Hello world\" AcceptsReturn=\"True\" Height=\"110\" /></StackPanel></Window>\n\"@\n$window = [System.Windows.Markup.XamlReader]::Load([System.Xml.XmlNodeReader]::new($xaml))\n$tb = $window.FindName(\"Doc\")\n$window.Add_Loaded({ $tb.Focus() | Out-Null; $tb.Select(6,5); $helper = New-Object System.Windows.Interop.WindowInteropHelper($window); [System.IO.File]::WriteAllText($env:CUW_HANDLE_FILE, [string]$helper.Handle) })\n$window.ShowDialog() | Out-Null\n");
const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", fx], { env: { ...process.env, CUW_HANDLE_FILE: handleFile }, stdio: "ignore", windowsHide: true });
let code = 1;
try {
  let handle = 0;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 150));
    if (!existsSync(handleFile)) continue;
    const text = readFileSync(handleFile, "utf8").trim();
    if (text && Number(text) > 0) { handle = Number(text); break; }
  }
  if (!handle) throw new Error("WPF fixture did not expose a window handle");
  await new Promise((r) => setTimeout(r, 250));
  const got = await getElement({ runner: defaultPowerShellRunner, windowHandle: handle, automationId: "Doc" });
  const ok = got.ok === true && got.text === "Hello world" && got.selection?.text === "world";
  console.log((ok ? "PASS" : "FAIL") + ": UIA TextPattern " + JSON.stringify({ text: got.text, selection: got.selection }));
  if (ok) code = 0;
} finally {
  try { spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
  for (const file of [fx, handleFile]) { try { if (existsSync(file)) unlinkSync(file); } catch {} }
}
process.exit(code);
