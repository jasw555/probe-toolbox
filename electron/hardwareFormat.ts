import type { HardwareGroup, HardwareSection, InfoRow } from '../shared/contracts';

export const unavailable = '未提供';

export function text(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : unavailable;
}

export function numberText(value: unknown, unit = '', allowZero = false): string {
  return typeof value === 'number' && Number.isFinite(value) && (allowZero ? value >= 0 : value > 0) ? `${value}${unit}` : unavailable;
}

export function signedNumber(value: unknown, unit = ''): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}${unit}` : unavailable;
}

export function byteText(value: unknown, allowZero = false): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || (allowZero ? value < 0 : value <= 0)) return unavailable;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = value === 0 ? 0 : Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${Number((value / 1024 ** index).toFixed(2))} ${units[index]}`;
}

export function megabyteText(value: unknown): string {
  return typeof value === 'number' ? byteText(value * 1024 ** 2, true) : unavailable;
}

export function booleanText(value: unknown, yes = '是', no = '否'): string {
  return typeof value === 'boolean' ? value ? yes : no : unavailable;
}

export function temperatureText(value: unknown): string {
  const celsius = normalizeTemperature(value);
  return celsius === null ? unavailable : `${celsius} °C`;
}

export function normalizeTemperature(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 200 ? Math.round(value * 10) / 10 : null;
}

export function row(label: string, value: unknown): InfoRow { return { label, value: text(value) }; }

export function section(id: string, title: string, rows: InfoRow[], summary?: string): HardwareSection {
  return { id, title, rows, ...(summary ? { summary } : {}) };
}

export function group(id: string, title: string, summary: string, rows: InfoRow[], error?: string, sections?: HardwareSection[]): HardwareGroup {
  return { id, title, summary, rows: rows.length ? rows : [row('读取状态', '未获得设备信息')],
    ...(error ? { error } : {}), ...(sections?.length ? { sections } : {}),
  };
}

export function countText(values: unknown[] | undefined, unit: string, error?: string): string {
  return error || !values?.length ? unavailable : `${values.length} ${unit}已识别`;
}

export function dimensions(x: unknown, y: unknown, unit: string): string {
  return typeof x === 'number' && x > 0 && typeof y === 'number' && y > 0 ? `${x} × ${y} ${unit}` : unavailable;
}
