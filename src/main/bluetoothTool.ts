// Bluetooth dentro do launcher (v1.3): procurar, parear, remover e ligar/desligar o rádio pelas APIs públicas do
// Windows (WinRT). O WinRT precisa de um manipulador de pareamento, que o PowerShell puro não oferece, então um
// trecho pequeno de C# é compilado pelo próprio Windows, que usa e apaga temporários em %TEMP%. Nenhum driver ou serviço é criado.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { system32 } from './native/dll';

export const bluetoothToolSource = String.raw`
using System; using System.Collections.Generic; using System.Linq; using System.Threading;
using Windows.Devices.Enumeration; using Windows.Devices.Bluetooth; using Windows.Devices.Radios; using Windows.Foundation;
public static class GmlBluetooth {
  static readonly object Gate = new object();
  static void Say(params string[] parts) {
    lock (Gate) { Console.WriteLine(string.Join("\t", parts.Select(p => (p ?? "").Replace("\t", " ").Replace("\r", " ").Replace("\n", " ")))); Console.Out.Flush(); }
  }
  static T Wait<T>(IAsyncOperation<T> op, int seconds) {
    var limit = DateTime.UtcNow.AddSeconds(seconds);
    while (op.Status == AsyncStatus.Started) {
      if (DateTime.UtcNow > limit) { op.Cancel(); throw new TimeoutException(); }
      Thread.Sleep(40);
    }
    return op.GetResults();
  }
  public static void Scan(int seconds) {
    var seen = new HashSet<string>();
    var watchers = new List<DeviceWatcher>();
    foreach (var pair in new[] { new[] { "classic", BluetoothDevice.GetDeviceSelectorFromPairingState(false) }, new[] { "le", BluetoothLEDevice.GetDeviceSelectorFromPairingState(false) } }) {
      var kind = pair[0];
      var watcher = DeviceInformation.CreateWatcher(pair[1], new[] { "System.Devices.Aep.ContainerId", "System.Devices.Aep.CanPair" }, DeviceInformationKind.AssociationEndpoint);
      var known = new Dictionary<string, DeviceInformation>();
      Action<DeviceInformation> show = d => {
        if (string.IsNullOrWhiteSpace(d.Name) || !d.Pairing.CanPair) return;
        lock (Gate) { if (!seen.Add(d.Id)) return; }
        object container; d.Properties.TryGetValue("System.Devices.Aep.ContainerId", out container);
        Say("DEV", d.Id, d.Name, container == null ? "" : container.ToString(), kind);
      };
      watcher.Added += (s, d) => { lock (known) known[d.Id] = d; show(d); };
      watcher.Updated += (s, u) => { DeviceInformation d; lock (known) if (!known.TryGetValue(u.Id, out d)) return; d.Update(u); show(d); };
      watchers.Add(watcher);
    }
    foreach (var w in watchers) w.Start();
    Thread.Sleep(seconds * 1000);
    foreach (var w in watchers) try { w.Stop(); } catch { }
    Say("OK");
  }
  public static void Pair(string id) {
    var device = Wait(DeviceInformation.CreateFromIdAsync(id), 15);
    var custom = device.Pairing.Custom;
    custom.PairingRequested += (s, e) => {
      // O pareamento só segue depois de uma resposta do launcher.
      var hold = e.GetDeferral();
      try {
        if (e.PairingKind == DevicePairingKinds.ConfirmOnly) { e.Accept(); return; }
        Say("PIN", e.PairingKind.ToString(), e.Pin);
        if (e.PairingKind == DevicePairingKinds.DisplayPin) { e.Accept(); return; }
        var reply = Console.In.ReadLine();
        if (reply == null || !reply.StartsWith("SIM")) return;
        if (e.PairingKind == DevicePairingKinds.ProvidePin) e.Accept(reply.Substring(3).Trim()); else e.Accept();
      } finally { hold.Complete(); }
    };
    var kinds = DevicePairingKinds.ConfirmOnly | DevicePairingKinds.DisplayPin | DevicePairingKinds.ProvidePin | DevicePairingKinds.ConfirmPinMatch;
    var result = Wait(custom.PairAsync(kinds), 90);
    Say(result.Status == DevicePairingResultStatus.Paired || result.Status == DevicePairingResultStatus.AlreadyPaired ? "OK" : "FAIL", result.Status.ToString());
  }
  public static void Unpair(string id) {
    var result = Wait(Wait(DeviceInformation.CreateFromIdAsync(id), 15).Pairing.UnpairAsync(), 30);
    Say(result.Status == DeviceUnpairingResultStatus.Unpaired || result.Status == DeviceUnpairingResultStatus.AlreadyUnpaired ? "OK" : "FAIL", result.Status.ToString());
  }
  public static void Radios() {
    Wait(Radio.RequestAccessAsync(), 5);
    foreach (var r in Wait(Radio.GetRadiosAsync(), 8)) Say("RADIO", r.Kind.ToString(), r.State.ToString());
    Say("OK");
  }
  public static void Switch(string kind, bool on) {
    if (Wait(Radio.RequestAccessAsync(), 5) != RadioAccessStatus.Allowed) { Say("FAIL", "Denied"); return; }
    var ok = false;
    foreach (var r in Wait(Radio.GetRadiosAsync(), 8)) if (r.Kind.ToString() == kind)
      ok |= Wait(r.SetStateAsync(on ? RadioState.On : RadioState.Off), 15) == RadioAccessStatus.Allowed;
    Say(ok ? "OK" : "FAIL", "Radio");
  }
}`;

// O pedido chega pela entrada padrão, nunca pela linha de comando.
const script = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding=New-Object System.Text.UTF8Encoding($false)
try {
  $ask=[Console]::In.ReadLine() | ConvertFrom-Json
  $source=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))
  $meta=Join-Path $env:windir 'System32\WinMetadata'
  $net=[Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()
  $options=New-Object System.CodeDom.Compiler.CompilerParameters
  $options.GenerateInMemory=$true
  $files=@((Join-Path $meta 'Windows.Devices.winmd'),(Join-Path $meta 'Windows.Foundation.winmd'),(Join-Path $net 'System.dll'),(Join-Path $net 'System.Core.dll'),
    (Join-Path $net 'System.Runtime.dll'),(Join-Path $net 'System.Runtime.InteropServices.WindowsRuntime.dll'),(Join-Path $net 'System.Runtime.WindowsRuntime.dll'))
  $options.CompilerOptions=($files | ForEach-Object { '/r:"'+$_+'"' }) -join ' '
  $built=(New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromSource($options,$source)
  if ($built.Errors.HasErrors) { throw ($built.Errors | Select-Object -First 1).ToString() }
  $tool=$built.CompiledAssembly.GetType('GmlBluetooth')
  # Os tipos do Windows usados pelo trecho são carregados aqui, pelo carregador do próprio .NET.
  $null=[Windows.Devices.Enumeration.DeviceInformation,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
  switch ($ask.op) {
    'scan' { $null=$tool.GetMethod('Scan').Invoke($null,@([int]$ask.seconds)) }
    'pair' { $null=$tool.GetMethod('Pair').Invoke($null,@([string]$ask.id)) }
    'unpair' { $null=$tool.GetMethod('Unpair').Invoke($null,@([string]$ask.id)) }
    'radios' { $null=$tool.GetMethod('Radios').Invoke($null,@()) }
    'radio' { $null=$tool.GetMethod('Switch').Invoke($null,@([string]$ask.kind,[bool]$ask.on)) }
  }
} catch { [Console]::WriteLine("FAIL" + [char]9 + $_.Exception.GetBaseException().Message.Replace([char]10,' ').Replace([char]13,' ')) }
`;

export type ToolRequest = { op: 'scan'; seconds: number } | { op: 'pair' | 'unpair'; id: string } | { op: 'radios' } |
  { op: 'radio'; kind: 'Bluetooth' | 'WiFi'; on: boolean };
export interface ToolRun { done: Promise<{ ok: boolean; detail: string }>; reply(text: string): void; stop(): void }

/** Executa um pedido. `line` recebe cada linha intermediária (aparelho, rádio ou código). */
export function runBluetoothTool(request: ToolRequest, line: (parts: string[]) => void, limit = 120_000): ToolRun {
  const child = spawn(path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let result = { ok: false, detail: '' }, buffer = '';
  const done = new Promise<{ ok: boolean; detail: string }>(resolve => {
    const timer = setTimeout(() => child.kill(), limit);
    const finish = () => { clearTimeout(timer); resolve(result); };
    child.once('error', finish);
    child.once('close', finish);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (text: string) => {
      buffer = (buffer + text).slice(-65536);
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        const parts = buffer.slice(0, i).replace(/\r$/, '').split('\t');
        buffer = buffer.slice(i + 1);
        if (parts[0] === 'OK' || parts[0] === 'FAIL') result = { ok: parts[0] === 'OK', detail: parts[1] ?? '' };
        else line(parts);
      }
    });
  });
  child.stdin.on('error', () => {});
  child.stdin.write(JSON.stringify(request) + '\n' + Buffer.from(bluetoothToolSource).toString('base64') + '\n');
  return { done, reply: text => { child.stdin.write(text.replace(/[\r\n]/g, '') + '\n'); }, stop: () => { child.kill(); } };
}
