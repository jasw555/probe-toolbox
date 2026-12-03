import type { TemperatureSensor } from '../shared/contracts';
import type { DiskData } from './hardwareTypes';
import { normalizeTemperature } from './hardwareFormat';
import { isRecord, queryWindows, records } from './diagnostics/runtime';

export interface WindowsDiskTemperature {
  deviceId: string;
  name: string;
  serial: string;
  celsius: number | null;
  reason: string;
}

export interface WindowsTemperatureData {
  cpuSensors: TemperatureSensor[];
  cpuReason: string;
  disks: WindowsDiskTemperature[];
  diskReason: string;
}

// ACPI 热区可能属于主板或机壳，不能将其平均值标成 CPU 核心温度。
// 已有监控程序开放的 WMI CPU 传感器可直接使用；Probe 本身不加载驱动。
const temperatureQuery = `
function QueryStatus($failure) {
  if ($failure.CategoryInfo.Category -eq 'PermissionDenied' -or $failure.Exception.HResult -eq -2147024891) { return 'permission' }
  return 'unavailable'
}
$cpuSensors = @()
foreach ($provider in @(@{ Namespace='root/LibreHardwareMonitor'; Name='LibreHardwareMonitor' }, @{ Namespace='root/OpenHardwareMonitor'; Name='OpenHardwareMonitor' })) {
  try {
    $cpuIds = @(Get-CimInstance -Namespace $provider.Namespace -ClassName Hardware -ErrorAction Stop | Where-Object { $_.HardwareType -eq 'Cpu' } | ForEach-Object { $_.Identifier })
    $cpuSensors = @(Get-CimInstance -Namespace $provider.Namespace -ClassName Sensor -ErrorAction Stop | Where-Object { $_.SensorType -eq 'Temperature' -and $cpuIds -contains $_.Parent } | ForEach-Object {
      @{ Id=[string]$_.Identifier; Label=[string]$_.Name; Celsius=$_.Value; Provider=$provider.Name }
    })
    if ($cpuSensors.Count -gt 0) { break }
  } catch {}
}
$cpuStatus = 'unavailable'
if ($cpuSensors.Count -eq 0) {
  try {
    $zones = @(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop)
    if ($zones.Count -gt 0) { $cpuStatus='thermalZoneOnly' }
  } catch { $cpuStatus = QueryStatus $_ }
}
$diskItems = @()
$diskStatus = 'ok'
try {
  $physicalDisks = @(Get-PhysicalDisk -ErrorAction Stop)
  foreach ($disk in $physicalDisks) {
    $status='ok'
    $temperature=$null
    try { $counter = $disk | Get-StorageReliabilityCounter -ErrorAction Stop; $temperature=$counter.Temperature }
    catch { $status=QueryStatus $_ }
    $diskItems += @{ DeviceId=[string]$disk.DeviceId; Name=[string]$disk.FriendlyName; Serial=[string]$disk.SerialNumber; Celsius=$temperature; Status=$status }
  }
} catch { $diskStatus=QueryStatus $_ }
@{ CpuSensors=$cpuSensors; CpuStatus=$cpuStatus; Disks=$diskItems; DiskStatus=$diskStatus } | ConvertTo-Json -Depth 5 -Compress
`;

function valueText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 300) : '';
}

function diskReason(status: unknown): string {
  return status === 'permission'
    ? 'Windows 存储可靠性接口拒绝访问；当前权限不足，尚不能判断设备是否支持。'
    : 'Windows 存储可靠性接口未返回有效温度；设备或驱动未向当前接口开放读数。';
}

export function parseWindowsTemperature(value: unknown): WindowsTemperatureData {
  const result = isRecord(value) ? value : {};
  const cpuSensors = records(result.CpuSensors).flatMap((sensor: Record<string, unknown>, index: number): TemperatureSensor[] => {
    const celsius = normalizeTemperature(sensor.Celsius);
    const provider = sensor.Provider === 'LibreHardwareMonitor' || sensor.Provider === 'OpenHardwareMonitor' ? sensor.Provider : '';
    return celsius === null || !provider ? [] : [{ id: `cpu-wmi-${valueText(sensor.Id) || index}`, label: valueText(sensor.Label) || 'CPU 温度', kind: 'cpu', celsius, source: `${provider} WMI CPU 传感器（已运行的外部提供器）` }];
  });
  const cpuReason = result.CpuStatus === 'permission'
    ? 'Windows ACPI 温度接口拒绝访问；当前权限不足，且未发现可用的 CPU 专用传感器提供器。'
    : result.CpuStatus === 'thermalZoneOnly'
      ? 'Windows 仅开放 ACPI 热区，不能确认为 CPU 温度；当前未发现 CPU 专用传感器提供器。'
      : '当前 Windows 接口未返回 CPU 专用温度；通常需要厂商或底层传感器提供器，不能据此认定硬件不支持。';
  return { cpuSensors, cpuReason, disks: records(result.Disks).map((disk: Record<string, unknown>): WindowsDiskTemperature => ({
    deviceId: valueText(disk.DeviceId), name: valueText(disk.Name), serial: valueText(disk.Serial), celsius: normalizeTemperature(disk.Celsius), reason: diskReason(disk.Status),
  })), diskReason: diskReason(result.DiskStatus) };
}

export async function readWindowsTemperature(): Promise<WindowsTemperatureData> {
  return parseWindowsTemperature(await queryWindows(temperatureQuery, 8_000));
}

function normalizedIdentity(value: unknown): string {
  return valueText(value).replace(/\s+/g, '').toLowerCase();
}

/** 优先按序列号匹配；缺失时仅接受唯一型号匹配，避免同型号磁盘串读温度。 */
export function findWindowsDiskTemperature(disk: DiskData, values: WindowsDiskTemperature[]): WindowsDiskTemperature | undefined {
  const serial = normalizedIdentity(disk.serialNum);
  const serialMatches = serial ? values.filter((item: WindowsDiskTemperature): boolean => normalizedIdentity(item.serial) === serial) : [];
  if (serialMatches.length === 1) return serialMatches[0];
  const name = normalizedIdentity(disk.name);
  const nameMatches = name ? values.filter((item: WindowsDiskTemperature): boolean => normalizedIdentity(item.name) === name) : [];
  return nameMatches.length === 1 && (!serial || !normalizedIdentity(nameMatches[0]?.serial)) ? nameMatches[0] : undefined;
}

export function isVirtualGraphicsController(model: unknown): boolean {
  return /virtual\s+(?:display|video|graphics)|idd(?:driver|sample)|remote\s+(?:display|video)|microsoft\s+remote\s+display|parsec\s+(?:virtual|vdd)|spacedesk|indirect\s+display/i.test(valueText(model));
}
