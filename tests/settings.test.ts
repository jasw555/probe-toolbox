import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { clampWidgetPosition, SettingsStore, validateSettingsPatch } from '../electron/settings';

const directories: string[] = [];
async function directory(): Promise<string> {
  const result = await fs.mkdtemp(path.join(os.tmpdir(), 'probe-settings-'));
  directories.push(result);
  return result;
}
afterEach(async (): Promise<void> => { await Promise.all(directories.splice(0).map((item: string): Promise<void> => fs.rm(item, { recursive: true, force: true }))); });

describe('设置参数与悬浮窗权限', (): void => {
  it('仅接受白名单中的精确值，悬浮窗不能更改关闭或最小化行为', (): void => {
    expect(validateSettingsPatch({ closeAction: 'tray', widgetEnabled: true })).toEqual({ closeAction: 'tray', widgetEnabled: true });
    expect(validateSettingsPatch({ widgetEnabled: false, widgetAlwaysOnTop: true }, true)).toEqual({ widgetEnabled: false, widgetAlwaysOnTop: true });
    const invalid: unknown[] = [null, [], 'tray', { closeAction: 'quit' }, { closeAction: true }, { minimizeAction: 'minimize' }, { widgetEnabled: 1 }, { widgetAlwaysOnTop: 'false' }, { path: 'C:\\' }, JSON.parse('{"__proto__":{"polluted":true}}')];
    invalid.forEach((value: unknown): void => { expect(() => validateSettingsPatch(value)).toThrow(); });
    expect(() => validateSettingsPatch({ closeAction: 'tray' }, true)).toThrow();
    expect(() => validateSettingsPatch({ minimizeAction: 'tray' }, true)).toThrow();
  });
  it('把负坐标、拔出显示器和小工作区的位置限制到可见屏幕', (): void => {
    expect(clampWidgetPosition(null, { x: 0, y: 0, width: 1920, height: 1040 }, 282, 164)).toEqual({ x: 1614, y: 24 });
    expect(clampWidgetPosition({ x: -1500, y: -800 }, { x: -1920, y: 0, width: 1920, height: 1040 }, 282, 164)).toEqual({ x: -1500, y: 0 });
    expect(clampWidgetPosition({ x: 9999, y: 9999 }, { x: 0, y: 0, width: 1080, height: 700 }, 282, 164)).toEqual({ x: 798, y: 536 });
    expect(clampWidgetPosition({ x: 100, y: 200 }, { x: 0, y: 0, width: 200, height: 100 }, 282, 164)).toEqual({ x: 0, y: 0 });
  });
});

describe('免安装设置持久化', (): void => {
  it('默认关闭按钮最小化到任务栏，返回值不能篡改内部状态', async (): Promise<void> => {
    const store = new SettingsStore(await directory());
    expect(store.read()).toEqual({ closeAction: 'minimize', minimizeAction: 'taskbar', widgetEnabled: false, widgetAlwaysOnTop: true });
    const copy = store.read(); copy.closeAction = 'tray';
    expect(store.read().closeAction).toBe('minimize');
    expect(store.getPosition()).toBeNull();
  });
  it('串行合并并发设置与位置写入，重启后保持全部状态且不留下临时文件', async (): Promise<void> => {
    const location = await directory();
    const store = new SettingsStore(location);
    await Promise.all([store.update({ closeAction: 'tray' }), store.update({ widgetEnabled: true }), store.setPosition({ x: -1200, y: 64 }), store.update({ widgetAlwaysOnTop: false, minimizeAction: 'tray' })]);
    await store.flush();
    const reloaded = new SettingsStore(location);
    expect(reloaded.read()).toEqual({ closeAction: 'tray', minimizeAction: 'tray', widgetEnabled: true, widgetAlwaysOnTop: false });
    expect(reloaded.getPosition()).toEqual({ x: -1200, y: 64 });
    const position = reloaded.getPosition(); if (position) position.x = 0;
    expect(reloaded.getPosition()?.x).toBe(-1200);
    expect(await fs.readdir(location)).toEqual(['settings.json']);
    const bytes = await fs.readFile(path.join(location, 'settings.json'));
    expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
  });
  it('损坏、超大及未知版本设置回退，未知字段不会进入配置', async (): Promise<void> => {
    const location = await directory();
    for (const text of ['{broken', ' '.repeat(17_000), JSON.stringify({ version: 100, settings: { closeAction: 'tray' } }), JSON.stringify({ version: 1, settings: { closeAction: 'tray', command: 'run' } })]) {
      await fs.writeFile(path.join(location, 'settings.json'), text, 'utf8');
      expect(new SettingsStore(location).read().closeAction).toBe('minimize');
    }
  });
  it('写入失败不会先修改内存配置，后续写入仍能恢复', async (): Promise<void> => {
    const location = await directory();
    const store = new SettingsStore(location);
    await fs.rmdir(location);
    await expect(store.update({ widgetEnabled: true })).rejects.toThrow();
    expect(store.read().widgetEnabled).toBe(false);
    await fs.mkdir(location);
    await expect(store.update({ closeAction: 'tray' })).resolves.toMatchObject({ closeAction: 'tray', widgetEnabled: false });
  });
  it('拒绝非有限与越界位置，不破坏已有设置', async (): Promise<void> => {
    const store = new SettingsStore(await directory());
    await expect(store.setPosition({ x: Number.NaN, y: 0 })).rejects.toThrow();
    await expect(store.setPosition({ x: 100001, y: 0 })).rejects.toThrow();
    expect(store.getPosition()).toBeNull();
  });
});
