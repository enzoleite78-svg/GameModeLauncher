import { execFile } from 'node:child_process';
import path from 'node:path';
import { system32 } from './native/dll';
import type { BluetoothDevice } from '../shared/wireless';

// PnP fornece o inventário de nomes. Status "OK" só descreve o driver.
// DeviceInformation fornece pareamento e conexão para Classic e LE.
export const bluetoothScript=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$names=@{}
Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.FriendlyName) { $names[$_.FriendlyName]=$_.FriendlyName }
}
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Devices.Enumeration.DeviceInformation,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
$null=[Windows.Devices.Enumeration.DeviceInformationCollection,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
$null=[Windows.Devices.Enumeration.DeviceInformationKind,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
$null=[Windows.Devices.Bluetooth.BluetoothDevice,Windows.Devices.Bluetooth,ContentType=WindowsRuntime]
$null=[Windows.Devices.Bluetooth.BluetoothLEDevice,Windows.Devices.Bluetooth,ContentType=WindowsRuntime]
$asTask=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetGenericArguments().Length -eq 1 -and
  $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name.StartsWith('IAsyncOperation')
} | Select-Object -First 1
$awaiter=$asTask.MakeGenericMethod([Windows.Devices.Enumeration.DeviceInformationCollection])
$properties=[string[]]@('System.Devices.Aep.IsConnected','System.Devices.Aep.ContainerId')
$selectors=@(
  [Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromPairingState($true),
  [Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelectorFromPairingState($true)
)
$rows=@(foreach($selector in $selectors){
  $op=[Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($selector,$properties,[Windows.Devices.Enumeration.DeviceInformationKind]::AssociationEndpoint)
  $task=$awaiter.Invoke($null,@($op)); $task.GetAwaiter().GetResult() | ForEach-Object {
    if($_.Pairing.IsPaired -and $_.Name){
      $label=$_.Name;if($names.ContainsKey($label)){$label=$names[$label]}
      $connected=$null
      $container=$null
      foreach($property in $_.Properties){
        if($property.Key -eq 'System.Devices.Aep.IsConnected'){ $connected=$property.Value }
        if($property.Key -eq 'System.Devices.Aep.ContainerId'){ $container=$property.Value }
      }
      [pscustomobject]@{name=$label;connected=$connected;key=[string]$container;id=$_.Id}
    }
  }
})
ConvertTo-Json -InputObject $rows -Compress
`;
export function parseBluetooth(text:string):BluetoothDevice[]|null{
  try{
    const data:unknown=JSON.parse(text.replace(/^\uFEFF/,''));
    if(!Array.isArray(data))return null;
    const found=new Map<string,BluetoothDevice>();
    for(const row of data.slice(0,256)){
      if(!row || typeof row.name!=='string' || !row.name.trim())continue;
      const name=row.name.trim().slice(0,160);
      const key=typeof row.key==='string'&&row.key&&!/^0{8}(?:-0{4}){3}-0{12}$/.test(row.key)?row.key:
        typeof row.id==='string'&&row.id?row.id:name;
      const previous=found.get(key);
      const connected=previous?.connected===true||row.connected===true?true:
        previous?.connected===false||row.connected===false?false:null;
      found.set(key,{name,connected});
    }
    return [...found.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  }catch{return null;}
}
export function listBluetooth():Promise<BluetoothDevice[]|null>{
  return new Promise(resolve=>{
    if(process.platform!=='win32'){resolve(null);return;}
    execFile(path.join(system32,'WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',bluetoothScript],
      {shell:false,windowsHide:true,timeout:8000,maxBuffer:512000,encoding:'utf8'},
      (error,stdout)=>resolve(error?null:parseBluetooth(stdout)));
  });
}
