import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { system32 } from './dll';

// Consulta única e somente leitura. O modo seguro pode iniciar com o Koffi ausente ou defeituoso.
const query = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LauncherStartupButtons {
  [StructLayout(LayoutKind.Sequential)]
  public struct State { public uint Packet; public ushort Buttons; public byte LT, RT; public short LX, LY, RX, RY; }
  [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
  [DllImport("xinput1_4.dll")] static extern uint XInputGetState(uint index, out State state);
  [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
  [DllImport("xinput9_1_0.dll", EntryPoint="XInputGetState")] static extern uint XInputFallback(uint index, out State state);
  public static bool Held() {
    if (GetAsyncKeyState(0x10) < 0) return true;
    for (uint index = 0; index < 4; index++) {
      State state;
      uint result;
      try { result = XInputGetState(index, out state); }
      catch (DllNotFoundException) {
        try { result = XInputFallback(index, out state); }
        catch (DllNotFoundException) { return false; }
      }
      if (result == 0 && (state.Buttons & 0x0100) != 0) return true;
    }
    return false;
  }
}
'@
if ([LauncherStartupButtons]::Held()) { 'held' }
`;

export function startupButtons() {
  if (process.platform !== 'win32') return false;
  try {
    const exe = path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const encoded = Buffer.from(query, 'utf16le').toString('base64');
    return execFileSync(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true, timeout: 3500, maxBuffer: 16 * 1024, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() === 'held';
  } catch { return false; }
}
