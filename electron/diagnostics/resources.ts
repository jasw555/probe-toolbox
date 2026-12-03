import os from 'node:os';
import si from 'systeminformation';
import type { ResourceProcess, ResourceSnapshot } from '../../shared/contracts';
import { BoundedCollector } from '../collector';
import { isRecord, numericValue, percentage, queryWindows, records, stringValue } from './runtime';

const performanceScript = `$processes=@(); $disk=$null; $warnings=New-Object System.Collections.Generic.List[string];
try { $processes=@(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -gt 0 -and $_.Name -ne '_Total' } | ForEach-Object {
  [pscustomobject]@{ Pid=$_.IDProcess; Name=$_.Name; Cpu=$_.PercentProcessorTime; Memory=$_.WorkingSet }
}) } catch { $warnings.Add('进程性能计数器不可用，可能需要检查系统性能计数器或访问权限。') }
try { $disk=Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" | Select-Object -First 1 @{n='Read';e={$_.DiskReadBytesPersec}},@{n='Write';e={$_.DiskWriteBytesPersec}} } catch { $warnings.Add('磁盘读写性能计数器不可用。') }
[pscustomobject]@{ Processes=@($processes); Disk=$disk; Warnings=@($warnings); Cores=[Environment]::ProcessorCount } | ConvertTo-Json -Depth 5 -Compress`;

export interface PerformanceData { processes: ResourceProcess[]; diskRead: number | null; diskWrite: number | null; warnings: string[] }

export function parsePerformance(value: unknown): PerformanceData {
  if (!isRecord(value)) throw new Error('性能计数器返回格式无效');
  const cores = numericValue(value.Cores);
  const normalized = records(value.Processes).flatMap((item: Record<string, unknown>): ResourceProcess[] => {
    const pid = numericValue(item.Pid);
    if (pid === null || !Number.isInteger(pid) || pid <= 0) return [];
    const cpu = numericValue(item.Cpu);
    return [{ pid, name: stringValue(item.Name), cpuPercent: cpu !== null && cores && cores > 0 ? percentage(cpu / cores) : null, memoryBytes: numericValue(item.Memory) }];
  });
  // 两种排序各取前 20 项后按 PID 合并，切换内存排序时不会丢掉低 CPU、高内存的进程。
  const cpuTop = [...normalized].sort((a: ResourceProcess, b: ResourceProcess): number => (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1) || (b.memoryBytes ?? -1) - (a.memoryBytes ?? -1)).slice(0, 20);
  const memoryTop = [...normalized].sort((a: ResourceProcess, b: ResourceProcess): number => (b.memoryBytes ?? -1) - (a.memoryBytes ?? -1) || (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1)).slice(0, 20);
  const processes = [...new Map([...cpuTop, ...memoryTop].map((item: ResourceProcess): [number, ResourceProcess] => [item.pid, item])).values()];
  const disk = isRecord(value.Disk) ? value.Disk : {};
  return { processes, diskRead: numericValue(disk.Read), diskWrite: numericValue(disk.Write),
    warnings: (Array.isArray(value.Warnings) ? value.Warnings : []).filter((item: unknown): item is string => typeof item === 'string') };
}

export interface NetworkRate { receive: number | null; transmit: number | null }

export function aggregateNetworkRates(stats: unknown, interfaces: unknown): NetworkRate {
  const physical = records(interfaces).filter((item: Record<string, unknown>): boolean => item.internal === false && item.virtual === false && item.operstate === 'up');
  const names = new Set(physical.flatMap((item: Record<string, unknown>): string[] => [stringValue(item.iface, ''), stringValue(item.ifaceName, '')]).filter(Boolean));
  const selected = records(stats).filter((item: Record<string, unknown>): boolean => names.has(stringValue(item.iface, '')));
  function sum(field: string): number | null {
    if (!selected.length || selected.some((item: Record<string, unknown>): boolean => numericValue(item[field]) === null)) return null;
    return selected.reduce((total: number, item: Record<string, unknown>): number => total + (numericValue(item[field]) || 0), 0);
  }
  return { receive: sum('rx_sec'), transmit: sum('tx_sec') };
}

const loadCollector = new BoundedCollector(si.currentLoad, { timeoutMs: 5_000, cacheMs: 2_000 });
const performanceCollector = new BoundedCollector(async (): Promise<PerformanceData> => parsePerformance(await queryWindows(performanceScript, 10_000)), { timeoutMs: 12_000, cacheMs: 3_000 });
const networkRateCollector = new BoundedCollector(async (): Promise<NetworkRate> => {
  const [stats, interfaces] = await Promise.all([si.networkStats('*'), si.networkInterfaces()]);
  return aggregateNetworkRates(stats, interfaces);
}, { timeoutMs: 6_000, cacheMs: 2_000 });

const resourcesCollector = new BoundedCollector<ResourceSnapshot>(async (): Promise<ResourceSnapshot> => {
  const [load, performance, network] = await Promise.all([loadCollector.read(), performanceCollector.read(), networkRateCollector.read()]);
  const warnings = performance.value?.warnings.slice() || [];
  if (load.error) warnings.push('CPU 占用率读取失败或超时。');
  if (performance.error) warnings.push('进程与磁盘性能计数器读取失败或超时。');
  if (network.error) warnings.push('网络速率读取失败或超时。');
  if (network.value?.receive === null || network.value?.transmit === null) warnings.push('网络速率需要两次采样且仅汇总已连接物理网卡；初次采样或不支持时显示未知。');
  return { capturedAt: new Date().toISOString(), cpuPercent: percentage(load.value?.currentLoad), memoryTotal: os.totalmem(), memoryUsed: Math.max(0, os.totalmem() - os.freemem()),
    diskReadBytesPerSecond: performance.value?.diskRead ?? null, diskWriteBytesPerSecond: performance.value?.diskWrite ?? null,
    networkReceiveBytesPerSecond: network.value?.receive ?? null, networkTransmitBytesPerSecond: network.value?.transmit ?? null,
    processes: performance.value?.processes || [], warnings };
}, { timeoutMs: 14_000, cacheMs: 2_000 });

export async function getResources(): Promise<ResourceSnapshot> {
  const result = await resourcesCollector.read();
  return result.value || { capturedAt: new Date().toISOString(), cpuPercent: null, memoryTotal: os.totalmem(), memoryUsed: Math.max(0, os.totalmem() - os.freemem()),
    diskReadBytesPerSecond: null, diskWriteBytesPerSecond: null, networkReceiveBytesPerSecond: null, networkTransmitBytesPerSecond: null, processes: [], warnings: [result.error || '资源数据读取失败'] };
}
