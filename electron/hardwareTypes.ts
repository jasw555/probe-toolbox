import type { Systeminformation } from 'systeminformation';
import type { WindowsTemperatureData } from './windowsTemperature';
import type { WindowsDisplayData } from './windowsDisplay';

type NullablePartial<T> = { [Key in keyof T]?: T[Key] | null };

export interface CpuData extends Omit<NullablePartial<Systeminformation.CpuData>, 'cache'> {
  cache?: NullablePartial<Systeminformation.CpuCacheData> | null;
}
export type GraphicsController = NullablePartial<Systeminformation.GraphicsControllerData>;
export interface GraphicsDisplay extends NullablePartial<Systeminformation.GraphicsDisplayData> {
  nativeResolutionX?: number | null;
  nativeResolutionY?: number | null;
  currentOutputResolutionX?: number | null;
  currentOutputResolutionY?: number | null;
  scalingPercent?: number | null;
  physicalSizeXmm?: number | null;
  physicalSizeYmm?: number | null;
}
export interface GraphicsData { controllers: GraphicsController[]; displays: GraphicsDisplay[] }
export type MemoryData = NullablePartial<Systeminformation.MemLayoutData>;
export type DiskData = NullablePartial<Systeminformation.DiskLayoutData>;
export type BoardData = NullablePartial<Systeminformation.BaseboardData>;
export type SystemData = NullablePartial<Systeminformation.SystemData>;
export type OsData = NullablePartial<Systeminformation.OsData>;
export type BiosData = NullablePartial<Systeminformation.BiosData>;
export type TemperatureData = NullablePartial<Systeminformation.CpuTemperatureData>;
export type LoadData = NullablePartial<Systeminformation.CurrentLoadData>;
export type VolumeData = NullablePartial<Systeminformation.FsSizeData>;
export type NetworkData = NullablePartial<Systeminformation.NetworkInterfacesData>;
export type AudioData = NullablePartial<Systeminformation.AudioData>;
export interface BatteryData extends Omit<NullablePartial<Systeminformation.BatteryData>, 'additionalBatteries'> {
  additionalBatteries?: BatteryData[] | null;
}

export interface HardwareSource {
  cpu: () => Promise<CpuData>;
  graphics: () => Promise<GraphicsData>;
  memLayout: () => Promise<MemoryData[]>;
  diskLayout: () => Promise<DiskData[]>;
  baseboard: () => Promise<BoardData>;
  system: () => Promise<SystemData>;
  osInfo: () => Promise<OsData>;
  bios: () => Promise<BiosData>;
  cpuTemperature: () => Promise<TemperatureData>;
  currentLoad: () => Promise<LoadData>;
  cpuFlags?: () => Promise<string>;
  fsSize?: () => Promise<VolumeData[]>;
  networkInterfaces?: () => Promise<NetworkData[]>;
  battery?: () => Promise<BatteryData>;
  audio?: () => Promise<AudioData[]>;
  windowsTemperature?: () => Promise<WindowsTemperatureData>;
  windowsDisplays?: () => Promise<WindowsDisplayData[]>;
}

export function normalizeCpuProvider(data: CpuData, windows: boolean, nativeModel?: string): CpuData {
  if (!windows) return data;
  // Windows 提供器未查询混合核心分类，通用初始化数值不能当作硬件规格。
  // HypervisorPresent 表示当前监控程序状态，不能作为 CPU 虚拟化硬件支持的结论。
  return { ...data, brand: nativeModel?.trim() || data.brand, performanceCores: null, efficiencyCores: null, virtualization: null };
}

export function normalizeGraphicsProvider(data: GraphicsData, windows: boolean): GraphicsData {
  if (!windows) return data;
  return {
    controllers: data.controllers.map((card: GraphicsController): GraphicsController => ({
      ...card, vramDynamic: card.vramDynamic === false ? null : card.vramDynamic,
    })),
    displays: data.displays.map((display: GraphicsDisplay): GraphicsDisplay => ({
      ...display, builtin: display.connection?.trim() ? display.builtin : null,
    })),
  };
}

export function normalizeMemoryProvider(data: MemoryData[], windows: boolean): MemoryData[] {
  if (!windows) return data;
  // 宽度字段缺失也会被提供器归为 false，无法据此确认未配置 ECC。
  return data.map((memory: MemoryData): MemoryData => ({ ...memory, ecc: memory.ecc === false ? null : memory.ecc }));
}

/** Windows 提供器没有查询循环次数，默认零值不能作为真实测量值。 */
export function normalizeBatteryProvider(data: BatteryData, windows: boolean): BatteryData {
  return { ...data, cycleCount: windows ? null : data.cycleCount,
    additionalBatteries: data.additionalBatteries?.map((battery: BatteryData): BatteryData => normalizeBatteryProvider(battery, windows)),
  };
}
