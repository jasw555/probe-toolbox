import fs from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AppSettings, SettingsPatch } from '../shared/contracts';

export interface WidgetPosition { x: number; y: number }
export interface WorkArea { x: number; y: number; width: number; height: number }
interface SavedSettings { version: 1; settings: AppSettings; widgetPosition: WidgetPosition | null }

const defaults: Readonly<AppSettings> = Object.freeze({ closeAction: 'minimize', minimizeAction: 'taskbar', widgetEnabled: false, widgetAlwaysOnTop: true });
const settingKeys = Object.keys(defaults);

function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }

export function validateSettingsPatch(value: unknown, widgetOnly = false): SettingsPatch {
  if (!record(value) || Object.keys(value).length > settingKeys.length) throw new Error('设置参数无效');
  const patch: SettingsPatch = {};
  for (const [key, item] of Object.entries(value)) {
    if (!settingKeys.includes(key) || widgetOnly && key !== 'widgetEnabled' && key !== 'widgetAlwaysOnTop') throw new Error('设置项目无效');
    if (key === 'closeAction') { if (item !== 'exit' && item !== 'minimize' && item !== 'tray') throw new Error('关闭行为无效'); patch.closeAction = item; }
    if (key === 'minimizeAction') { if (item !== 'taskbar' && item !== 'tray') throw new Error('最小化行为无效'); patch.minimizeAction = item; }
    if (key === 'widgetEnabled') { if (typeof item !== 'boolean') throw new Error('悬浮窗开关无效'); patch.widgetEnabled = item; }
    if (key === 'widgetAlwaysOnTop') { if (typeof item !== 'boolean') throw new Error('悬浮窗置顶设置无效'); patch.widgetAlwaysOnTop = item; }
  }
  return patch;
}

function position(value: unknown): value is WidgetPosition {
  return record(value) && typeof value.x === 'number' && typeof value.y === 'number'
    && Number.isInteger(value.x) && Number.isInteger(value.y) && Math.abs(value.x) <= 100_000 && Math.abs(value.y) <= 100_000;
}

export function clampWidgetPosition(value: WidgetPosition | null, area: WorkArea, width: number, height: number): WidgetPosition {
  return {
    x: Math.round(Math.min(Math.max(value?.x ?? area.x + area.width - width - 24, area.x), Math.max(area.x, area.x + area.width - width))),
    y: Math.round(Math.min(Math.max(value?.y ?? area.y + 24, area.y), Math.max(area.y, area.y + area.height - height))),
  };
}

export class SettingsStore {
  private saved: SavedSettings = { version: 1, settings: { ...defaults }, widgetPosition: null };
  private queue: Promise<void> = Promise.resolve();
  private sequence = 0;
  private readonly filePath: string;

  constructor(directory: string) {
    this.filePath = path.join(directory, 'settings.json');
    try {
      if (fs.statSync(this.filePath).size > 16_384) return;
      const value: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!record(value) || value.version !== 1) return;
      this.saved = { version: 1, settings: { ...defaults, ...validateSettingsPatch(value.settings) }, widgetPosition: position(value.widgetPosition) ? { ...value.widgetPosition } : null };
    } catch { /* 缺失或损坏的设置使用安全默认值，下一次保存时替换。 */ }
  }

  read(): AppSettings { return { ...this.saved.settings }; }
  getPosition(): WidgetPosition | null { return this.saved.widgetPosition ? { ...this.saved.widgetPosition } : null; }

  update(value: unknown, widgetOnly = false): Promise<AppSettings> {
    const patch = validateSettingsPatch(value, widgetOnly);
    return this.enqueue(async (): Promise<AppSettings> => {
      const next: SavedSettings = { ...this.saved, settings: { ...this.saved.settings, ...patch } };
      await this.persist(next);
      this.saved = next;
      return this.read();
    });
  }

  setPosition(value: WidgetPosition): Promise<void> {
    if (!position(value)) return Promise.reject(new Error('悬浮窗位置无效'));
    return this.enqueue(async (): Promise<void> => {
      const next: SavedSettings = { ...this.saved, widgetPosition: { ...value } };
      await this.persist(next);
      this.saved = next;
    });
  }

  flush(): Promise<void> { return this.queue; }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.then((): void => {}, (): void => {});
    return result;
  }

  private async persist(next: SavedSettings): Promise<void> {
    const temporary = `${this.filePath}.${process.pid}.${this.sequence++}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, this.filePath);
    } catch (error: unknown) {
      try { fs.unlinkSync(temporary); } catch { /* 写入失败时不留下临时设置。 */ }
      throw error;
    }
  }
}
