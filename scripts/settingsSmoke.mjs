import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, expect } from '@playwright/test';
import electronExecutable from 'electron';
import { releaseTag } from '../shared/releaseTag.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(root, process.env.TOOLBOX_TEST_OUTPUT ?? 'test-results/settings');
const data = resolve(output, `data-${Date.now()}`);
const executablePath = process.env.TOOLBOX_EXECUTABLE ? resolve(process.env.TOOLBOX_EXECUTABLE) : electronExecutable;
const args = [...(process.env.TOOLBOX_EXECUTABLE ? [] : ['.']), `--user-data-dir=${data}`];
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.TOOLBOX_DEV;
await mkdir(output, { recursive: true });
const verify = expect.configure({ timeout: 20_000 });
const completed = [];
const errors = [];
let application;
let page;
let widget;

async function start() {
  application = await _electron.launch({ executablePath, args, env, cwd: root, timeout: 60_000 });
  page = await application.firstWindow();
  page.on('pageerror', (error) => errors.push(error.message));
  await verify(page.getByTestId('app-ready')).toBeVisible();
}

async function state() {
  return application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((window) => !window.webContents.getURL().includes('?tray=1')).map((window) => ({
    widget: window.webContents.getURL().includes('?widget=1'), visible: window.isVisible(), minimized: window.isMinimized(),
    top: window.isAlwaysOnTop(), bounds: window.getBounds(),
  })));
}

async function openMenu() {
  await application.evaluate(() => {
    const tray = globalThis.probeTestTray;
    if (!tray) throw new Error('没有捕获真实的系统托盘实例');
    tray.emit('right-click', {}, tray.getBounds());
  });
  await verify.poll(() => application.windows().filter((window) => window.url().includes('?tray=1')).length).toBe(1);
  const menu = application.windows().find((window) => window.url().includes('?tray=1'));
  await verify.poll(() => application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('?tray=1'))?.isVisible())).toBe(true);
  await verify(menu.getByTestId('tray-menu')).toBeVisible();
  return menu;
}

async function menuClick(label) {
  const menu = await openMenu();
  const id = { '打开 Probe': 'open', '软件设置': 'settings', '桌面悬浮窗': 'widget', '退出 Probe': 'quit' }[label];
  assert.ok(id, '被测菜单项必须来自固定枚举');
  await menu.getByTestId(`tray-${id}`).click();
}

try {
  await start();
  const info = await page.evaluate(() => window.toolbox.getAppInfo());
  assert.equal(resolve(info.dataPath), data, '显式数据目录应隔离用户正在运行的便携版');
  const initial = await page.evaluate(() => window.toolbox.getSettings());
  assert.deepEqual(initial, { closeAction: 'minimize', minimizeAction: 'taskbar', widgetEnabled: false, widgetAlwaysOnTop: true });
  await page.getByTestId('nav-settings').click();
  await verify(page.getByTestId('settings-page')).toBeVisible();
  assert.equal(await page.getByTestId('nav-settings').evaluate((button) => Boolean(button.closest('header'))), true);
  await verify(page.locator('aside')).not.toContainText('本机检测 · 免安装');
  await verify(page.locator('aside')).not.toContainText('关于 Probe');
  await verify(page.getByRole('heading', { name: '关于 Probe', exact: false })).toHaveText(`关于 Probe ${releaseTag(info.version)}`);
  await verify(page.getByTestId('settings-about')).toContainText('版本功能');
  await page.getByTestId('settings-about').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, 'settings-about.png') });
  // 保留真实托盘实例，通过其右键事件和实际菜单界面验证业务；不伪造操作结果。
  await application.evaluate(({ Tray }) => {
    const original = Tray.prototype.setContextMenu;
    Tray.prototype.setContextMenu = function (...parameters) { globalThis.probeTestTray = this; return original.apply(this, parameters); };
  });
  await page.getByTestId('setting-close-tray').check();
  await verify.poll(() => page.evaluate(() => window.toolbox.getSettings())).toMatchObject({ closeAction: 'tray' });
  await page.getByTestId('setting-minimize-tray').check();
  await verify.poll(() => page.evaluate(() => window.toolbox.getSettings())).toMatchObject({ minimizeAction: 'tray' });
  await page.getByTestId('setting-widget-enabled').click();
  await verify(page.getByTestId('setting-widget-enabled')).toBeChecked();
  await verify.poll(async () => (await state()).filter((window) => window.widget).length).toBe(1);
  widget = application.windows().find((window) => window.url().includes('?widget=1'));
  assert.ok(widget);
  widget.on('pageerror', (error) => errors.push(error.message));
  await verify(widget.getByTestId('desktop-widget')).toBeVisible();
  await verify(widget.getByTestId('widget-memory')).toHaveText(/\d+%/, { timeout: 30_000 });
  assert.equal(await widget.evaluate(() => typeof window.toolbox), 'undefined');
  assert.equal(await page.evaluate(() => typeof window.probeWidget), 'undefined');
  const denied = await widget.evaluate(async () => {
    try { await window.probeWidget.updateSettings({ closeAction: 'exit' }); return false; } catch { return true; }
  });
  assert.equal(denied, true, '浮窗不能修改主窗口退出行为');
  const layout = await widget.evaluate(() => ({ width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, content: document.querySelector('section').getBoundingClientRect().toJSON() }));
  assert.ok(layout.scrollWidth <= layout.width && layout.scrollHeight <= layout.height, '浮窗不能产生滚动条');
  await widget.screenshot({ path: resolve(output, 'widget-light.png') });
  completed.push('设置界面真实保存、独立数据目录、浮窗实时读数和窄接口越权拦截');

  const trayMenu = await openMenu();
  trayMenu.on('pageerror', (error) => errors.push(error.message));
  assert.equal(await trayMenu.evaluate(() => typeof window.toolbox), 'undefined');
  assert.equal(await trayMenu.evaluate(() => typeof window.probeWidget), 'undefined');
  assert.equal(await trayMenu.evaluate(async () => { try { await window.probeTray.action('invalid'); return false; } catch { return true; } }), true);
  await verify(trayMenu.getByTestId('tray-widget')).toHaveAttribute('aria-checked', 'true');
  await verify(trayMenu.getByTestId('tray-open')).toBeFocused();
  await trayMenu.screenshot({ path: resolve(output, 'tray-light.png') });
  await trayMenu.keyboard.press('End');
  await verify(trayMenu.getByTestId('tray-quit')).toBeFocused();
  await trayMenu.keyboard.press('Home');
  await trayMenu.keyboard.press('ArrowDown');
  await verify(trayMenu.getByTestId('tray-settings')).toBeFocused();
  await trayMenu.keyboard.press('Escape');
  await verify.poll(() => application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('?tray=1'))?.isVisible())).toBe(false);

  await page.getByTestId('settings-theme-dark').check();
  await verify.poll(() => widget.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await widget.screenshot({ path: resolve(output, 'widget-dark.png') });
  const darkMenu = await openMenu();
  await verify.poll(() => darkMenu.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await verify.poll(() => darkMenu.getByTestId('tray-open').evaluate((button) => getComputedStyle(button).color === getComputedStyle(document.documentElement).color)).toBe(true);
  const menuLayout = await darkMenu.evaluate(() => ({ width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, background: getComputedStyle(document.querySelector('section')).backgroundColor }));
  assert.ok(menuLayout.scrollWidth <= menuLayout.width && menuLayout.scrollHeight <= menuLayout.height, '菜单不能裁切或溢出');
  await darkMenu.screenshot({ path: resolve(output, 'tray-dark.png') });
  await page.bringToFront();
  await verify.poll(() => application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('?tray=1'))?.isVisible())).toBe(false);
  completed.push('托盘真实右键事件弹出双主题菜单，窄接口拦截、勾选状态、键盘导航/Esc及点击外部失焦收起');
  await widget.getByRole('button', { name: '置顶悬浮窗', exact: true }).click();
  await verify.poll(async () => (await state()).find((window) => window.widget)?.top).toBe(false);
  await verify(page.getByTestId('setting-widget-top')).not.toBeChecked();
  completed.push('跨窗口明暗主题同步、悬浮窗置顶实际窗口状态与设置双向同步');

  await widget.getByRole('button', { name: '关闭悬浮窗', exact: true }).click();
  await verify.poll(async () => (await state()).filter((window) => window.widget).length).toBe(0);
  await verify(page.getByTestId('setting-widget-enabled')).not.toBeChecked();
  await application.evaluate(({ BrowserWindow }) => {
    globalThis.probeOriginalLoadUrl = BrowserWindow.prototype.loadURL;
    BrowserWindow.prototype.loadURL = function (url, ...parameters) {
      if (new URL(url).searchParams.get('widget') === '1') return Promise.reject(new Error('测试用：模拟浮窗资源加载失败'));
      return globalThis.probeOriginalLoadUrl.call(this, url, ...parameters);
    };
  });
  await page.getByTestId('setting-widget-enabled').click();
  await verify(page.getByRole('alert')).toContainText('悬浮窗');
  await verify(page.getByTestId('setting-widget-enabled')).not.toBeChecked();
  assert.equal((await state()).length, 1, '加载失败不能留下空白悬浮窗');
  await application.evaluate(({ BrowserWindow }) => { BrowserWindow.prototype.loadURL = globalThis.probeOriginalLoadUrl; delete globalThis.probeOriginalLoadUrl; });
  await menuClick('桌面悬浮窗');
  await verify.poll(async () => (await state()).filter((window) => window.widget).length).toBe(1);
  widget = application.windows().find((window) => window.url().includes('?widget=1'));
  widget.on('pageerror', (error) => errors.push(error.message));
  await verify(widget.getByTestId('desktop-widget')).toBeVisible();
  completed.push('关闭悬浮窗同步开关，模拟加载失败时回滚并清理窗口，真实托盘菜单重新开启');

  await page.evaluate(() => window.toolbox.windowAction('close'));
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.visible).toBe(false);
  assert.equal(page.isClosed(), false);
  await widget.getByRole('button', { name: '打开软件设置', exact: true }).click();
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.visible).toBe(true);
  await verify(page.getByTestId('settings-page')).toBeVisible();
  await page.evaluate(() => window.toolbox.windowAction('minimize'));
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.visible).toBe(false);
  await menuClick('打开 Probe');
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.visible).toBe(true);
  await menuClick('软件设置');
  await verify(page.getByTestId('settings-page')).toBeVisible();
  completed.push('关闭到托盘、最小化到托盘、悬浮窗恢复主窗、真实托盘菜单恢复和设置导航');

  const taskbarRadio = page.getByTestId('setting-minimize-taskbar');
  if (!(await taskbarRadio.isChecked())) await taskbarRadio.click();
  await verify(taskbarRadio).toBeChecked();
  await verify.poll(() => page.evaluate(() => window.toolbox.getSettings())).toMatchObject({ minimizeAction: 'taskbar' });
  await page.getByTestId('setting-close-minimize').check();
  await verify.poll(() => page.evaluate(() => window.toolbox.getSettings())).toMatchObject({ closeAction: 'minimize' });
  await page.evaluate(() => window.toolbox.windowAction('close'));
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.minimized).toBe(true);
  await menuClick('打开 Probe');
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.minimized).toBe(false);
  await page.evaluate(() => window.toolbox.windowAction('minimize'));
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.minimized).toBe(true);
  await menuClick('打开 Probe');
  await verify.poll(async () => (await state()).find((window) => !window.widget)?.minimized).toBe(false);
  const second = spawn(executablePath, args, { cwd: root, env, windowsHide: true, stdio: 'ignore' });
  const secondExit = await Promise.race([once(second, 'exit').then(([code]) => code), new Promise((_, reject) => setTimeout(() => reject(new Error('重复启动没有退出')), 15_000).unref())]);
  assert.equal(secondExit, 0);
  assert.equal((await state()).length, 2, '重复启动只保留一组主窗与浮窗');
  completed.push('正常任务栏最小化与恢复、同数据目录单实例重复启动退出');

  const expectedPosition = await application.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.getAllWindows().find((entry) => entry.webContents.getURL().includes('?widget=1'));
    const area = screen.getPrimaryDisplay().workArea;
    window.setPosition(area.x + 40, area.y + 70);
    return { x: area.x + 40, y: area.y + 70 };
  });
  await verify.poll(async () => JSON.parse(await readFile(resolve(data, 'settings.json'), 'utf8')).widgetPosition).toMatchObject(expectedPosition);
  const savedSettings = await page.evaluate(() => window.toolbox.getSettings());
  const savedPosition = (await state()).find((window) => window.widget).bounds;
  const quit = application.waitForEvent('close');
  await menuClick('退出 Probe');
  await quit;
  application = undefined;
  completed.push('真实托盘退出销毁全部窗口，设置和浮窗位置正常写盘');

  await start();
  await verify.poll(() => page.evaluate(() => window.toolbox.getSettings())).toEqual(savedSettings);
  await verify.poll(async () => (await state()).filter((window) => window.widget).length).toBe(1);
  const restarted = (await state()).find((window) => window.widget);
  assert.equal(restarted.bounds.x, savedPosition.x);
  assert.equal(restarted.bounds.y, savedPosition.y);
  assert.equal(restarted.top, false);
  await page.evaluate(() => window.toolbox.updateSettings({ closeAction: 'exit' }));
  const closed = application.waitForEvent('close');
  await page.evaluate(() => { void window.toolbox.windowAction('close'); });
  await closed;
  application = undefined;
  completed.push('重启恢复设置/悬浮窗/位置，关闭设为退出时彻底退出（含悬浮窗）');
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'settings-result.json'), `${JSON.stringify({ passed: true, capturedAt: new Date().toISOString(), executable: process.env.TOOLBOX_EXECUTABLE ?? 'Electron', completed, rendererErrors: errors, widgetLayout: layout, restoredSettings: savedSettings }, null, 2)}\n`, 'utf8');
  console.log(`设置、托盘与桌面悬浮窗验证通过：${completed.length} 组。`);
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally { if (application) await application.close(); }
