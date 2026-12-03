import type { DeviceSnapshot, ExternalDevice } from '../../shared/contracts';
import { BoundedCollector } from '../collector';
import { numericValue, queryWindows, records, stringValue } from './runtime';

const devicesScript = `$drivers=@{}; Get-CimInstance Win32_PnPSignedDriver -Property DeviceID,DriverVersion | ForEach-Object { if ($_.DeviceID) { $drivers[$_.DeviceID]=$_.DriverVersion } };
@(Get-CimInstance Win32_PnPEntity -Filter 'Present=True' | Where-Object {
  $_.DeviceID -match '^(USB|HID|BTH|BTHENUM|BTHLEDEVICE|DISPLAY)\\\\' -or $_.DeviceID -like 'SWD\\MMDEVAPI\\*' -or $_.PNPClass -in @('Camera','Image')
} | Select-Object -First 300 | ForEach-Object {
  [pscustomobject]@{ Id=$_.DeviceID; Name=$_.Name; Manufacturer=$_.Manufacturer; Category=$_.PNPClass; Status=$_.Status; Code=$_.ConfigManagerErrorCode; Driver=$drivers[$_.DeviceID] }
}) | ConvertTo-Json -Depth 4 -Compress`;

export function deviceConnection(id: string): string {
  if (/^USB\\/i.test(id)) return 'USB';
  if (/^HID\\/i.test(id)) return 'HID 输入接口';
  if (/^BTH/i.test(id)) return '蓝牙';
  if (/^DISPLAY\\/i.test(id)) return '显示接口';
  if (/^SWD\\MMDEVAPI\\/i.test(id)) return '音频端点';
  return '系统设备接口';
}

export function parseExternalDevices(value: unknown): ExternalDevice[] {
  const seen = new Set<string>();
  return records(value).flatMap((item: Record<string, unknown>): ExternalDevice[] => {
    const id = stringValue(item.Id, '');
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [{ id, name: stringValue(item.Name), manufacturer: stringValue(item.Manufacturer), category: stringValue(item.Category),
      connection: deviceConnection(id), status: stringValue(item.Status), driverVersion: stringValue(item.Driver), problemCode: numericValue(item.Code) }];
  }).sort((a: ExternalDevice, b: ExternalDevice): number => a.connection.localeCompare(b.connection) || a.name.localeCompare(b.name));
}

const devicesCollector = new BoundedCollector<DeviceSnapshot>(async (): Promise<DeviceSnapshot> => ({
  capturedAt: new Date().toISOString(), devices: parseExternalDevices(await queryWindows(devicesScript)),
  warnings: [],
}), { timeoutMs: 14_000, cacheMs: 2_000 });

export async function getDevices(): Promise<DeviceSnapshot> {
  const result = await devicesCollector.read();
  return result.value || { capturedAt: new Date().toISOString(), devices: [], warnings: [result.error || '设备枚举失败，请在设备管理器中核对'] };
}
