import type { ProblemDevice, SystemDiagnostics, SystemEvent } from '../../shared/contracts';
import { BoundedCollector } from '../collector';
import { isRecord, numericValue, queryWindows, records, stringValue } from './runtime';

export function validateDiagnosticHours(value: unknown): number {
  if (typeof value !== 'number' || ![1, 24, 72, 168].includes(value)) throw new Error('仅支持最近 1、24、72 或 168 小时');
  return value;
}

export function parseSystemDiagnostics(value: unknown, hours: number): SystemDiagnostics {
  if (!isRecord(value)) throw new Error('系统诊断返回格式无效');
  const events = records(value.Events).flatMap((item: Record<string, unknown>): SystemEvent[] => {
    const eventId = numericValue(item.EventId);
    const occurredAt = stringValue(item.OccurredAt, '');
    if (eventId === null || !Number.isFinite(Date.parse(occurredAt))) return [];
    return [{ id: stringValue(item.Id, `${item.Log}-${occurredAt}-${eventId}`), occurredAt, eventId, level: stringValue(item.Level),
      source: stringValue(item.Source), log: stringValue(item.Log), message: stringValue(item.Message, '此事件没有可读取的说明') }];
  }).sort((a: SystemEvent, b: SystemEvent): number => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)).slice(0, 200);
  const problemDevices = records(value.Devices).flatMap((item: Record<string, unknown>): ProblemDevice[] => {
    const code = numericValue(item.Code);
    if (code === null || code === 0) return [];
    return [{ id: stringValue(item.Id), name: stringValue(item.Name), category: stringValue(item.Category), manufacturer: stringValue(item.Manufacturer),
      problemCode: code, status: stringValue(item.Status) }];
  });
  const warnings = (Array.isArray(value.Warnings) ? value.Warnings : []).filter((item: unknown): item is string => typeof item === 'string');
  return { capturedAt: new Date().toISOString(), hours, events, problemDevices, warnings };
}

function diagnosticScript(hours: number): string {
  // hours 仅来自固定枚举，任何页面字符串都不会进入 PowerShell 脚本。
  return `$warnings=New-Object System.Collections.Generic.List[string]; $events=@(); $devices=@();
foreach ($log in @('System','Application')) {
  try { $events+=@(Get-WinEvent -FilterHashtable @{LogName=$log; Level=1,2; StartTime=(Get-Date).AddHours(-${hours})} -MaxEvents 100 -ErrorAction Stop | ForEach-Object {
    $message=''; try { $message=$_.Message } catch {}; if ($message -and $message.Length -gt 2500) { $message=$message.Substring(0,2500) }
    [pscustomobject]@{ Id=($log+'-'+$_.RecordId); OccurredAt=$_.TimeCreated.ToUniversalTime().ToString('o'); EventId=$_.Id; Level=$_.LevelDisplayName; Source=$_.ProviderName; Log=$log; Message=$message }
  }) } catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { $warnings.Add('部分 Windows 事件日志读取受限或不可用。') } }
}
try { $devices=@(Get-CimInstance Win32_PnPEntity -Filter 'Present=True AND ConfigManagerErrorCode <> 0' | Select-Object -First 100 | ForEach-Object {
  [pscustomobject]@{ Id=$_.DeviceID; Name=$_.Name; Category=$_.PNPClass; Manufacturer=$_.Manufacturer; Code=$_.ConfigManagerErrorCode; Status=$_.Status }
}) } catch { $warnings.Add('异常设备状态读取失败，请在设备管理器中核对。') }
[pscustomobject]@{ Events=@($events); Devices=@($devices); Warnings=@($warnings) } | ConvertTo-Json -Depth 5 -Compress`;
}

const collectors = new Map<number, BoundedCollector<SystemDiagnostics>>();

export async function getSystemDiagnostics(inputHours: number): Promise<SystemDiagnostics> {
  const hours = validateDiagnosticHours(inputHours);
  let collector = collectors.get(hours);
  if (!collector) {
    collector = new BoundedCollector(async (): Promise<SystemDiagnostics> => parseSystemDiagnostics(await queryWindows(diagnosticScript(hours), 16_000), hours), { timeoutMs: 18_000, cacheMs: 10_000 });
    collectors.set(hours, collector);
  }
  const result = await collector.read();
  return result.value || { capturedAt: new Date().toISOString(), hours, events: [], problemDevices: [], warnings: [result.error || '系统日志和设备状态读取失败'] };
}
