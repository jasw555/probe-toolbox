import type { CheckStatus, DeviceSnapshot, ExternalDevice, NetworkDiagnosis, ResourceProcess } from '../../../shared/contracts';

export interface DeviceChanges { added: ExternalDevice[]; removed: ExternalDevice[] }

/** 统一结果保留摘要，完整列表仍可在原检测页面查看。 */
export function checkDetails(values: string[]): string[] {
  const nonempty = values.map((value): string => value.trim()).filter(Boolean);
  const selected = nonempty.slice(0, nonempty.length > 40 ? 39 : 40).map((value): string => value.slice(0, 4000));
  return nonempty.length > 40 ? [...selected, `另有 ${nonempty.length - 39} 条依据，请在原检测页面查看完整结果。`] : selected;
}

export function compareDevices(previous: DeviceSnapshot | null, current: DeviceSnapshot): DeviceChanges {
  if (!previous) return { added: [], removed: [] };
  const previousIds = new Set(previous.devices.map((device): string => device.id));
  const currentIds = new Set(current.devices.map((device): string => device.id));
  return {
    added: current.devices.filter((device): boolean => !previousIds.has(device.id)),
    removed: previous.devices.filter((device): boolean => !currentIds.has(device.id)),
  };
}

export function filterDevices(devices: ExternalDevice[], query: string, category: string): ExternalDevice[] {
  const normalized = query.trim().toLocaleLowerCase();
  return devices.filter((device): boolean => (category === 'all' || device.category === category) && (!normalized || [device.name, device.manufacturer, device.category, device.connection, device.driverVersion].some((value): boolean => value.toLocaleLowerCase().includes(normalized))));
}

export function sortProcesses(processes: ResourceProcess[], sort: 'cpu' | 'memory'): ResourceProcess[] {
  const value = (process: ResourceProcess): number => (sort === 'cpu' ? process.cpuPercent : process.memoryBytes) ?? -1;
  return [...processes].sort((left, right): number => value(right) - value(left) || left.pid - right.pid).slice(0, 20);
}

export function networkStatus(diagnosis: NetworkDiagnosis): CheckStatus {
  if (diagnosis.steps.some((step): boolean => step.status === 'failed')) return 'failed';
  if (diagnosis.warnings.length || diagnosis.steps.some((step): boolean => step.status === 'warning')) return 'warning';
  if (!diagnosis.steps.length || diagnosis.steps.every((step): boolean => step.status === 'unavailable')) return 'unavailable';
  if (diagnosis.steps.some((step): boolean => step.status !== 'passed')) return 'manual';
  return 'passed';
}

export function formatRate(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return '—';
  if (value === 0) return '0 B/s';
  const unit = Math.max(0, Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4));
  return `${(value / 1024 ** unit).toFixed(unit || value < 1 ? 1 : 0)} ${['B', 'KB', 'MB', 'GB', 'TB'][unit]}/s`;
}

export function percent(value: number | null): string {
  return value !== null && Number.isFinite(value) && value >= 0 ? `${value.toFixed(1)}%` : '—';
}
