import os from 'node:os';
import si from 'systeminformation';
import type { HardwareGroup, HardwareSnapshot, LiveSnapshot, TemperatureSensor } from '../shared/contracts';
import { BoundedCollector, type CollectionResult, type CollectorOptions } from './collector';
import type { DiskData, GraphicsController, GraphicsData, HardwareSource, TemperatureData } from './hardwareTypes';
import { normalizeBatteryProvider, normalizeCpuProvider, normalizeGraphicsProvider, normalizeMemoryProvider } from './hardwareTypes';
import { normalizeTemperature, text, unavailable } from './hardwareFormat';
import { audioGroup, batteryGroup, cpuGroup, graphicsGroups, memoryGroup, motherboardGroup, networkGroup, physicalGraphicsControllers, storageGroup, systemGroup, volumesGroup } from './hardwareGroups';
import { findWindowsDiskTemperature, isVirtualGraphicsController, readWindowsTemperature, type WindowsTemperatureData } from './windowsTemperature';
import { mergeWindowsDisplayData, readWindowsDisplays } from './windowsDisplay';
import { buildHardwareAssessment } from './hardwareAssessment';

export type { HardwareSource } from './hardwareTypes';
export { normalizeTemperature } from './hardwareFormat';

export interface HardwareService {
  getHardware: (refresh?: boolean) => Promise<HardwareSnapshot>;
  getLive: (refresh?: boolean) => Promise<LiveSnapshot>;
}

export interface HardwareServiceOptions { staticTimeoutMs?: number; liveTimeoutMs?: number }

const defaultSource: HardwareSource = {
  cpu: async (): ReturnType<HardwareSource['cpu']> => normalizeCpuProvider(await si.cpu(), process.platform === 'win32', os.cpus()[0]?.model),
  graphics: async (): ReturnType<HardwareSource['graphics']> => normalizeGraphicsProvider(await si.graphics(), process.platform === 'win32'),
  memLayout: async (): ReturnType<HardwareSource['memLayout']> => normalizeMemoryProvider(await si.memLayout(), process.platform === 'win32'),
  diskLayout: si.diskLayout, baseboard: si.baseboard, system: si.system,
  osInfo: si.osInfo, bios: si.bios,
  cpuTemperature: process.platform === 'win32' ? async (): Promise<TemperatureData> => ({ main: null, cores: [] }) : si.cpuTemperature,
  currentLoad: si.currentLoad,
  cpuFlags: si.cpuFlags, fsSize: (): ReturnType<NonNullable<HardwareSource['fsSize']>> => si.fsSize(),
  networkInterfaces: (): ReturnType<NonNullable<HardwareSource['networkInterfaces']>> => si.networkInterfaces(),
  battery: async (): ReturnType<NonNullable<HardwareSource['battery']>> => normalizeBatteryProvider(await si.battery(), process.platform === 'win32'),
  audio: si.audio,
  ...(process.platform === 'win32' ? { windowsTemperature: readWindowsTemperature } : {}),
  ...(process.platform === 'win32' ? { windowsDisplays: readWindowsDisplays } : {}),
};

function optionalCollector<T>(method: (() => Promise<T>) | undefined, options: CollectorOptions): BoundedCollector<T | undefined> {
  return new BoundedCollector(async (): Promise<T | undefined> => method?.(), options);
}

function cpuSensors(result: CollectionResult<TemperatureData>, windows: CollectionResult<WindowsTemperatureData | undefined>): TemperatureSensor[] {
  if (windows.value?.cpuSensors.length) return windows.value.cpuSensors;
  const data = result.value;
  const main = normalizeTemperature(data?.main);
  const sensors: TemperatureSensor[] = [{ id: 'cpu-package', label: 'CPU 温度', kind: 'cpu', celsius: main,
    source: main !== null ? '系统 CPU 传感器' : windows.value?.cpuReason || (windows.error ? 'Windows 温度查询失败或超时，请稍后重试；尚不能判断传感器支持情况。' : result.error || '当前系统接口未返回 CPU 温度，不能据此认定硬件不支持。') }];
  // 核心读数单独展示，不将最大值伪装成整包温度。
  if (main === null) {
    (data?.cores ?? []).forEach((value: number, index: number): void => {
      const celsius = normalizeTemperature(value);
      if (celsius !== null) sensors.push({ id: `cpu-core-${index}`, label: `CPU 核心 ${index + 1}`, kind: 'cpu', celsius, source: '系统 CPU 核心传感器' });
    });
  }
  return sensors;
}

function gpuSensors(result: CollectionResult<GraphicsData>): TemperatureSensor[] {
  const cards = physicalGraphicsControllers(result.value?.controllers ?? []);
  return cards.length ? cards.map((card: GraphicsController, index: number): TemperatureSensor => ({
    id: `gpu-${index}`, label: text(card.model), kind: 'gpu',
    celsius: normalizeTemperature(card.temperatureGpu), source: normalizeTemperature(card.temperatureGpu) !== null ? '显卡驱动传感器'
      : /intel/i.test(`${card.vendor} ${card.model}`) ? '当前 Intel 核显驱动未开放独立 GPU 温度；不能据此认定硬件不支持。' : result.error || '当前显卡驱动接口未返回温度；请检查厂商驱动或传感器支持。',
  })) : [{ id: 'gpu-unknown', label: 'GPU 温度', kind: 'gpu', celsius: null, source: '显卡驱动未提供读数' }];
}

function diskSensors(result: CollectionResult<DiskData[]>, windows: CollectionResult<WindowsTemperatureData | undefined>): TemperatureSensor[] {
  return (result.value ?? []).map((disk: DiskData, index: number): TemperatureSensor => {
    const primary = normalizeTemperature(disk.temperature);
    const supplemental = windows.value ? findWindowsDiskTemperature(disk, windows.value.disks) : undefined;
    const celsius = primary ?? supplemental?.celsius ?? null;
    return { id: `disk-${index}`, label: text(disk.name), kind: 'disk', celsius,
      source: primary !== null ? '磁盘 S.M.A.R.T. 传感器' : celsius !== null ? 'Windows 存储可靠性计数器（Get-StorageReliabilityCounter）'
        : supplemental?.reason || windows.value?.diskReason || (windows.error ? 'Windows 存储温度查询失败或超时，请稍后重试。' : result.error || '当前存储接口未返回温度；设备或驱动未向此接口开放读数。') };
  });
}

export function createHardwareService(source: HardwareSource = defaultSource, options: HardwareServiceOptions = {}): HardwareService {
  const staticTimeoutMs = options.staticTimeoutMs ?? 8_000;
  const liveTimeoutMs = options.liveTimeoutMs ?? 5_000;
  const staticOptions = { timeoutMs: staticTimeoutMs, cacheMs: 300_000 };
  const cpu = new BoundedCollector(source.cpu, staticOptions);
  const graphics = new BoundedCollector(source.graphics, { timeoutMs: liveTimeoutMs, cacheMs: 5_000 });
  const memory = new BoundedCollector(source.memLayout, staticOptions);
  const disks = new BoundedCollector(source.diskLayout, { timeoutMs: liveTimeoutMs, cacheMs: 10_000 });
  const board = new BoundedCollector(source.baseboard, staticOptions);
  const system = new BoundedCollector(source.system, staticOptions);
  const operatingSystem = new BoundedCollector(source.osInfo, staticOptions);
  const bios = new BoundedCollector(source.bios, staticOptions);
  const flags = optionalCollector(source.cpuFlags, staticOptions);
  const volumes = optionalCollector(source.fsSize, staticOptions);
  const network = optionalCollector(source.networkInterfaces, staticOptions);
  const battery = optionalCollector(source.battery, staticOptions);
  const audio = optionalCollector(source.audio, staticOptions);
  const windowsDisplays = optionalCollector(source.windowsDisplays, staticOptions);
  const temperature = new BoundedCollector(source.cpuTemperature, { timeoutMs: liveTimeoutMs, cacheMs: 1_500 });
  const windowsTemperature = optionalCollector(source.windowsTemperature, { timeoutMs: liveTimeoutMs, cacheMs: 10_000 });
  const load = new BoundedCollector(source.currentLoad, { timeoutMs: liveTimeoutMs, cacheMs: 1_000 });
  let hardwareCache: HardwareSnapshot | undefined;
  let hardwareExpiresAt = 0;
  let hardwarePending: Promise<HardwareSnapshot> | undefined;
  let livePending: Promise<LiveSnapshot> | undefined;
  let liveCache: LiveSnapshot | undefined;
  let liveExpiresAt = 0;

  async function collectHardware(refresh: boolean): Promise<HardwareSnapshot> {
    const [cpuResult, gpuResult, memoryResult, diskResult, boardResult, systemResult, osResult, biosResult] = await Promise.all([
      cpu.read(refresh), graphics.read(refresh, staticTimeoutMs), memory.read(refresh), disks.read(refresh, staticTimeoutMs),
      board.read(refresh), system.read(refresh), operatingSystem.read(refresh), bios.read(refresh),
    ]);
    // 新增的系统查询放在第二批，避免首次打开时同时追加更多 WMI 任务。
    const [flagsResult, volumeResult, networkResult, batteryResult, audioResult, windowsDisplayResult] = await Promise.all([
      cpuResult.value?.flags?.trim() ? Promise.resolve({ value: cpuResult.value.flags }) : flags.read(refresh),
      volumes.read(refresh), network.read(refresh), battery.read(refresh), audio.read(refresh), windowsDisplays.read(refresh),
    ]);
    const operating = osResult.value;
    const cpuLabel = cpuResult.value?.brand?.trim() || os.cpus()[0]?.model || unavailable;
    const osLabel = [operating?.distro || os.type(), operating?.release || os.release()].filter(Boolean).join(' ');
    const [gpu, rawDisplay] = graphicsGroups(gpuResult, windowsDisplayResult.value ?? []);
    const display = windowsDisplayResult.error ? { ...rawDisplay, error: rawDisplay.error ? `${rawDisplay.error}；${windowsDisplayResult.error}` : windowsDisplayResult.error } : rawDisplay;
    const groups: HardwareGroup[] = [cpuGroup(cpuResult, flagsResult, cpuLabel), gpu, memoryGroup(memoryResult), storageGroup(diskResult),
      motherboardGroup(boardResult, biosResult, operating), systemGroup(systemResult, osResult, osLabel), display,
      volumesGroup(volumeResult), networkGroup(networkResult), batteryGroup(batteryResult), audioGroup(audioResult),
    ];
    const assessment = buildHardwareAssessment({ cpu: cpuResult.value, graphics: physicalGraphicsControllers(gpuResult.value?.controllers ?? []), memory: memoryResult.value ?? [], disks: diskResult.value ?? [], displays: mergeWindowsDisplayData(gpuResult.value?.displays ?? [], windowsDisplayResult.value ?? []), motherboard: boardResult.value });
    return { capturedAt: new Date().toISOString(), hostname: operating?.hostname || os.hostname(), osLabel,
      cpuLabel, gpuLabel: gpu.summary, totalMemory: os.totalmem(), groups, assessment,
      warnings: groups.filter((item: HardwareGroup): boolean => Boolean(item.error)).map((item: HardwareGroup): string => `${item.title}：${item.error}`),
    };
  }

  async function collectLive(refresh: boolean): Promise<LiveSnapshot> {
    const [temperatureResult, gpuResult, diskResult, loadResult, windowsResult] = await Promise.all([
      temperature.read(refresh), graphics.read(refresh), disks.read(refresh), load.read(refresh), windowsTemperature.read(refresh),
    ]);
    const sensors = [...cpuSensors(temperatureResult, windowsResult), ...gpuSensors(gpuResult), ...diskSensors(diskResult, windowsResult)];
    const warnings: string[] = [];
    if (!sensors.some((sensor: TemperatureSensor): boolean => sensor.kind === 'cpu' && sensor.celsius !== null)) warnings.push(`CPU 温度不可用：${sensors.find((sensor: TemperatureSensor): boolean => sensor.kind === 'cpu')?.source}`);
    if (!sensors.some((sensor: TemperatureSensor): boolean => sensor.kind === 'gpu' && sensor.celsius !== null)) warnings.push('GPU 温度不可用：显卡驱动未提供可读传感器。');
    if (!sensors.some((sensor: TemperatureSensor): boolean => sensor.kind === 'disk' && sensor.celsius !== null)) warnings.push('磁盘温度不可用：当前接口或权限未返回温度，不能据此认定硬件不支持。');
    const virtualCount = (gpuResult.value?.controllers ?? []).filter((card: GraphicsController): boolean => isVirtualGraphicsController(`${card.model ?? ''} ${card.vendor ?? ''}`)).length;
    if (virtualCount) warnings.push(`已从温度列表排除 ${virtualCount} 个虚拟显示适配器；它们没有实体 GPU 温度传感器。`);
    if ([temperatureResult, gpuResult, diskResult, loadResult, windowsResult].some((result: CollectionResult<unknown>): boolean => Boolean(result.error))) warnings.push('部分系统查询失败或超时；已保留其他可读取数据。');
    const currentLoad = loadResult.value?.currentLoad;
    const memoryTotal = os.totalmem();
    return { capturedAt: new Date().toISOString(), cpuLoad: typeof currentLoad === 'number' && Number.isFinite(currentLoad) && currentLoad >= 0 && currentLoad <= 100 ? currentLoad : null,
      memoryUsed: Math.max(0, memoryTotal - os.freemem()), memoryTotal, uptime: os.uptime(), sensors, warnings,
    };
  }

  return {
    getHardware(refresh = false): Promise<HardwareSnapshot> {
      if (hardwarePending) return hardwarePending;
      if (!refresh && hardwareCache && Date.now() < hardwareExpiresAt) return Promise.resolve(hardwareCache);
      const retryIncomplete = Boolean(hardwareCache?.warnings.length);
      hardwarePending = collectHardware(refresh || retryIncomplete).then((snapshot: HardwareSnapshot): HardwareSnapshot => {
        hardwareCache = snapshot;
        hardwareExpiresAt = snapshot.warnings.length ? Date.now() + 5_000 : Infinity;
        return snapshot;
      }).finally((): void => { hardwarePending = undefined; });
      return hardwarePending;
    },
    getLive(refresh = false): Promise<LiveSnapshot> {
      if (livePending) return livePending;
      if (!refresh && liveCache && Date.now() < liveExpiresAt) return Promise.resolve(liveCache);
      livePending = collectLive(refresh).then((snapshot: LiveSnapshot): LiveSnapshot => {
        liveCache = snapshot;
        liveExpiresAt = Date.now() + 1_000;
        return snapshot;
      }).finally((): void => { livePending = undefined; });
      return livePending;
    },
  };
}
