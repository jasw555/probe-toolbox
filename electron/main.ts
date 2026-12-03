import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, screen, session, Tray } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import fs from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AppInfo, AppSettings, MediaKind, ReportFormat, TrayMenuState } from '../shared/contracts';
import { createHardwareService } from './hardware';
import { CheckStore } from './checks';
import { renderHtmlReport, type ReportData } from './report';
import { diagnoseNetwork, getDevices, getNetwork, getResources, getSystemDiagnostics, listSystemTools, openSystemTool } from './diagnostics';
import { developmentUrl, isTrustedPage, productionUrl, resolveAssetPath } from './security';
import { clampWidgetPosition, SettingsStore } from './settings';
import { trayMenuPosition, validateTrayAction } from './trayMenu';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const development = !app.isPackaged && process.env.TOOLBOX_DEV === '1';
const portableDirectory = app.isPackaged ? process.env.PORTABLE_EXECUTABLE_DIR : undefined;
const portable = Boolean(portableDirectory);
let mainWindow: BrowserWindow | null = null;
let widgetWindow: BrowserWindow | null = null;
let trayMenuWindow: BrowserWindow | null = null;
let trayMenuLoading: Promise<BrowserWindow> | null = null;
let trayMenuGeneration = 0;
let tray: Tray | null = null;
let quitting = false;
let positionTimer: ReturnType<typeof setTimeout> | undefined;
let settingsOperation: Promise<void> = Promise.resolve();
let exporting = false;
let minimizingFromClose = false;
const hardware = createHardwareService();
const checks = new CheckStore();
const mediaGrants = new Set<MediaKind>();
const mediaPending = new Map<MediaKind, Promise<boolean>>();
const mediaRequests = new Map<MediaKind, object>();

function prepareDataPath(): string {
  const requested = app.commandLine.getSwitchValue('user-data-dir');
  if (requested && path.isAbsolute(requested)) {
    const explicit = path.resolve(requested);
    fs.mkdirSync(explicit, { recursive: true });
    app.setPath('userData', explicit);
    return explicit;
  }
  const fallback = app.getPath('userData');
  if (portableDirectory) {
    const candidate = path.resolve(portableDirectory, 'data');
    const probe = path.join(candidate, `.write-check-${process.pid}-${Date.now()}`);
    try {
      fs.mkdirSync(candidate, { recursive: true });
      fs.writeFileSync(probe, '', { flag: 'wx' });
      fs.unlinkSync(probe);
      app.setPath('userData', candidate);
      return candidate;
    } catch {
      // 便携目录只读时，使用当前用户可写的标准数据目录。
    }
  }
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

const dataPath = prepareDataPath();
app.setPath('sessionData', path.join(dataPath, 'session'));
app.setAppLogsPath(path.join(dataPath, 'logs'));
const settings = new SettingsStore(dataPath);
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

function iconPath(): string {
  const name = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? 'probe-icon-dark.ico' : 'probe-icon.ico';
  return app.isPackaged ? path.join(process.resourcesPath, name) : path.join(__dirname, '../assets', name);
}

function trayIconPath(): string {
  const name = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? 'probe-tray-dark.ico' : 'probe-tray.ico';
  return app.isPackaged ? path.join(process.resourcesPath, name) : path.join(__dirname, '../assets', name);
}

function updateTrayImage(): void {
  if (tray && !tray.isDestroyed()) tray.setImage(trayIconPath());
  for (const window of [mainWindow, widgetWindow]) { if (window && !window.isDestroyed()) window.setIcon(iconPath()); }
}

function trayState(): TrayMenuState { return { widgetEnabled: settings.read().widgetEnabled }; }

function dismissTrayMenu(): void {
  trayMenuGeneration += 1;
  if (trayMenuWindow && !trayMenuWindow.isDestroyed()) trayMenuWindow.hide();
}

async function ensureTrayMenu(): Promise<BrowserWindow> {
  if (trayMenuLoading) return trayMenuLoading;
  if (trayMenuWindow && !trayMenuWindow.isDestroyed()) return trayMenuWindow;
  const window = new BrowserWindow({
    width: 216, height: 176, frame: false, transparent: true, show: false, skipTaskbar: true,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false, alwaysOnTop: true,
    title: 'Probe 托盘菜单', hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), additionalArguments: ['--probe-tray'],
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
  });
  trayMenuWindow = window;
  secureWindow(window);
  window.on('blur', dismissTrayMenu);
  window.on('close', (event): void => { if (!quitting) { event.preventDefault(); dismissTrayMenu(); } });
  window.on('closed', (): void => { if (trayMenuWindow === window) trayMenuWindow = null; });
  window.webContents.on('before-input-event', (_event, input): void => { if (input.key === 'Escape') dismissTrayMenu(); });
  const loading = window.loadURL(`${development ? developmentUrl : productionUrl}?tray=1`).then((): BrowserWindow => window).catch((error: unknown): never => {
    if (!window.isDestroyed()) window.destroy();
    if (trayMenuWindow === window) trayMenuWindow = null;
    throw error;
  });
  trayMenuLoading = loading;
  try { return await loading; }
  finally { if (trayMenuLoading === loading) trayMenuLoading = null; }
}

async function showTrayMenu(bounds: Electron.Rectangle): Promise<void> {
  if (quitting) return;
  if (trayMenuWindow && !trayMenuWindow.isDestroyed() && trayMenuWindow.isVisible()) { dismissTrayMenu(); return; }
  const generation = ++trayMenuGeneration;
  const window = await ensureTrayMenu();
  if (quitting || generation !== trayMenuGeneration || window.isDestroyed()) return;
  const pointer = screen.getCursorScreenPoint();
  const anchor = bounds && Number.isFinite(bounds.x) && Number.isFinite(bounds.y) && bounds.width > 0 && bounds.height > 0
    ? bounds : { x: pointer.x, y: pointer.y, width: 1, height: 1 };
  const area = screen.getDisplayMatching(anchor).workArea;
  const position = trayMenuPosition(anchor, area, 216, 176);
  window.setPosition(position.x, position.y);
  window.webContents.send('probe:tray-shown', trayState());
  window.show();
  window.focus();
}

async function showMain(page?: 'settings'): Promise<void> {
  if (quitting) return;
  if (!mainWindow || mainWindow.isDestroyed()) await createWindow();
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (page) mainWindow.webContents.send('probe:navigate', page);
}

function refreshTrayMenu(): void {
  if (!tray || tray.isDestroyed()) return;
  tray.setContextMenu(null);
}

function createTray(): boolean {
  if (tray && !tray.isDestroyed()) return true;
  try {
    tray = new Tray(trayIconPath());
    tray.setToolTip('Probe · 硬件与系统工具箱');
    tray.on('double-click', (): void => { dismissTrayMenu(); void showMain(); });
    tray.on('right-click', (_event, bounds): void => { void showTrayMenu(bounds).catch((error: unknown): void => { if (!quitting) showSettingsError(error); }); });
    refreshTrayMenu();
    return true;
  } catch { tray = null; return false; }
}

function showSettingsError(error: unknown): void {
  dialog.showErrorBox('设置未完成', error instanceof Error ? error.message : '无法保存当前设置，请检查数据目录是否可写后重试。');
}

function broadcastSettings(value: AppSettings): void {
  for (const window of [mainWindow, widgetWindow]) {
    if (window && !window.isDestroyed()) window.webContents.send('probe:settings-changed', value);
  }
}

function notifyWindowVisibility(window: BrowserWindow, visible: boolean): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  // 活跃媒体采集时 Chromium 可能仍报告文档可见，原生窗口事件才是隐藏的依据。
  if (!visible) { mediaGrants.clear(); mediaRequests.clear(); mediaPending.clear(); }
  window.webContents.send('probe:window-visibility-changed', visible);
}

function updateSettings(value: unknown, widgetOnly = false): Promise<AppSettings> {
  const operation = settingsOperation.then(async (): Promise<AppSettings> => {
    const next = await settings.update(value, widgetOnly);
    if (quitting) return next;
    if (next.widgetEnabled) {
      try { await createWidget(); }
      catch {
        const restored = await settings.update({ widgetEnabled: false });
        refreshTrayMenu();
        broadcastSettings(restored);
        throw new Error('桌面悬浮窗无法加载，已恢复为关闭状态。');
      }
    }
    else if (widgetWindow && !widgetWindow.isDestroyed()) {
      try { await saveWidgetPosition(); } catch { /* 位置保存失败也允许关闭悬浮窗。 */ }
      widgetWindow.destroy();
    }
    if (widgetWindow && !widgetWindow.isDestroyed()) widgetWindow.setAlwaysOnTop(next.widgetAlwaysOnTop);
    refreshTrayMenu();
    broadcastSettings(next);
    return next;
  });
  settingsOperation = operation.then((): void => {}, (): void => {});
  return operation;
}

async function saveWidgetPosition(): Promise<void> {
  if (positionTimer) { clearTimeout(positionTimer); positionTimer = undefined; }
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  const { x, y } = widgetWindow.getBounds();
  await settings.setPosition({ x, y });
}

async function quitApplication(): Promise<void> {
  if (quitting) return;
  quitting = true;
  dismissTrayMenu();
  if (trayMenuWindow && !trayMenuWindow.isDestroyed()) trayMenuWindow.destroy();
  try { await settingsOperation; await saveWidgetPosition(); await settings.flush(); } catch { /* 退出始终可用，不让数据目录故障困住程序。 */ }
  tray?.destroy();
  tray = null;
  app.quit();
}

function constrainWidget(): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  const bounds = widgetWindow.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const target = clampWidgetPosition(bounds, area, bounds.width, bounds.height);
  if (target.x !== bounds.x || target.y !== bounds.y) widgetWindow.setPosition(target.x, target.y);
}

async function createWidget(): Promise<void> {
  if (quitting || widgetWindow && !widgetWindow.isDestroyed()) return;
  const saved = settings.getPosition();
  const area = saved ? screen.getDisplayNearestPoint(saved).workArea : screen.getPrimaryDisplay().workArea;
  const position = clampWidgetPosition(saved, area, 282, 164);
  const window = new BrowserWindow({
    ...position, width: 282, height: 164, frame: false, transparent: true, show: false,
    resizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    alwaysOnTop: settings.read().widgetAlwaysOnTop, title: 'Probe 实时监控', icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), additionalArguments: ['--probe-widget'],
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
  });
  widgetWindow = window;
  secureWindow(window);
  window.on('close', (event): void => {
    if (!quitting) { event.preventDefault(); void updateSettings({ widgetEnabled: false }).catch(showSettingsError); }
  });
  window.on('move', (): void => {
    if (positionTimer) clearTimeout(positionTimer);
    positionTimer = setTimeout((): void => { constrainWidget(); void saveWidgetPosition().catch((): void => {}); }, 350);
  });
  window.on('closed', (): void => { if (widgetWindow === window) widgetWindow = null; });
  window.once('ready-to-show', (): void => { if (settings.read().widgetEnabled && !quitting) window.showInactive(); });
  try { await window.loadURL(`${development ? developmentUrl : productionUrl}?widget=1`); }
  catch (error: unknown) {
    if (!window.isDestroyed()) window.destroy();
    if (widgetWindow === window) widgetWindow = null;
    throw error;
  }
}

function appInfo(): AppInfo {
  return { version: app.getVersion(), portable, platform: process.platform, dataPath };
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents
    || !event.senderFrame || event.senderFrame !== mainWindow.webContents.mainFrame
    || !isTrustedPage(event.senderFrame.url, development)) throw new Error('请求来源无效');
}

function assertArguments(args: unknown[], count: number): void {
  if (args.length !== count) throw new Error('请求参数无效');
}

function register<T>(channel: string, handler: (...args: unknown[]) => T | Promise<T>): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]): T | Promise<T> => {
    assertTrustedSender(event);
    return handler(...args);
  });
}

function registerWidget<T>(channel: string, handler: (...args: unknown[]) => T | Promise<T>): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]): T | Promise<T> => {
    if (!widgetWindow || widgetWindow.isDestroyed() || event.sender !== widgetWindow.webContents
      || event.senderFrame !== widgetWindow.webContents.mainFrame || !event.senderFrame
      || !isTrustedPage(event.senderFrame.url, development) || new URL(event.senderFrame.url).search !== '?widget=1') throw new Error('请求来源无效');
    return handler(...args);
  });
}

function registerTray<T>(channel: string, handler: (...args: unknown[]) => T | Promise<T>): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]): T | Promise<T> => {
    if (!trayMenuWindow || trayMenuWindow.isDestroyed() || event.sender !== trayMenuWindow.webContents
      || !event.senderFrame || event.senderFrame !== trayMenuWindow.webContents.mainFrame
      || !isTrustedPage(event.senderFrame.url, development) || new URL(event.senderFrame.url).search !== '?tray=1') throw new Error('请求来源无效');
    return handler(...args);
  });
}

async function exportReport(format: ReportFormat): Promise<{ saved: boolean; path?: string }> {
  if (exporting || !mainWindow) return { saved: false };
  exporting = true;
  try {
    const [snapshot, live] = await Promise.all([hardware.getHardware(true), hardware.getLive(true)]);
    checks.hardware(snapshot);
    checks.temperature(live);
    const report: ReportData = { generatedAt: new Date().toISOString(), app: { version: app.getVersion(), platform: process.platform, portable }, hardware: snapshot, live, session: checks.read() };
    if (!mainWindow || mainWindow.isDestroyed()) return { saved: false };
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '导出电脑检测报告', buttonLabel: '保存报告',
      defaultPath: path.join(app.getPath('documents'), `Probe检测报告-${new Date().toISOString().slice(0, 10)}.${format}`),
      filters: [{ name: format === 'html' ? 'HTML 检测报告' : 'JSON 检测数据', extensions: [format] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return { saved: false };
    await writeFile(result.filePath, format === 'html' ? renderHtmlReport(report) : `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    return { saved: true, path: result.filePath };
  } finally { exporting = false; }
}

function assertMediaKind(value: unknown): MediaKind {
  if (value !== 'microphone' && value !== 'camera') throw new Error('媒体类型无效');
  return value;
}

function requestMediaAccess(kind: MediaKind): Promise<boolean> {
  if (mediaGrants.has(kind)) return Promise.resolve(true);
  const pending = mediaPending.get(kind);
  if (pending) return pending;
  const owner = mainWindow;
  if (!owner || !owner.isVisible() || owner.isMinimized()) return Promise.resolve(false);
  const token = {};
  mediaRequests.set(kind, token);
  const request = dialog.showMessageBox(owner, {
    type: 'question', title: kind === 'microphone' ? '允许麦克风检测' : '允许摄像头检测',
    message: `允许Probe使用${kind === 'microphone' ? '麦克风' : '摄像头'}进行本次检测？`,
    detail: '仅在本机预览和检测。停止检测或离开页面后释放设备；不会上传音视频。',
    buttons: ['允许本次检测', '取消'], defaultId: 1, cancelId: 1, noLink: true,
  }).then((result): boolean => {
    const allowed = result.response === 0 && mediaRequests.get(kind) === token && mainWindow === owner && !owner.isDestroyed()
      && owner.isVisible() && !owner.isMinimized();
    if (allowed) mediaGrants.add(kind);
    return allowed;
  }).finally((): void => { if (mediaPending.get(kind) === request) mediaPending.delete(kind); });
  mediaPending.set(kind, request);
  return request;
}

function registerIpc(): void {
  registerTray('probe:tray-state', (...args: unknown[]) => { assertArguments(args, 0); return trayState(); });
  registerTray('probe:tray-dismiss', (...args: unknown[]): void => { assertArguments(args, 0); dismissTrayMenu(); });
  registerTray('probe:tray-action', async (...args: unknown[]): Promise<void> => {
    assertArguments(args, 1);
    const action = validateTrayAction(args[0]);
    dismissTrayMenu();
    if (action === 'open') await showMain();
    if (action === 'settings') await showMain('settings');
    if (action === 'quit') await quitApplication();
    if (action === 'widget') {
      try { await updateSettings({ widgetEnabled: !settings.read().widgetEnabled }); }
      catch (error: unknown) { showSettingsError(error); throw error; }
    }
  });
  register('probe:window-visibility', (...args: unknown[]) => { assertArguments(args, 0); return Boolean(mainWindow?.isVisible() && !mainWindow.isMinimized()); });
  register('probe:settings', (...args: unknown[]) => { assertArguments(args, 0); return settings.read(); });
  register('probe:update-settings', (...args: unknown[]) => { assertArguments(args, 1); return updateSettings(args[0]); });
  register('probe:quit', (...args: unknown[]) => { assertArguments(args, 0); return quitApplication(); });
  registerWidget('probe:widget-live', (...args: unknown[]) => { assertArguments(args, 0); return hardware.getLive(); });
  registerWidget('probe:widget-settings', (...args: unknown[]) => { assertArguments(args, 0); return settings.read(); });
  registerWidget('probe:widget-update-settings', (...args: unknown[]) => { assertArguments(args, 1); return updateSettings(args[0], true); });
  registerWidget('probe:widget-show-main', (...args: unknown[]) => {
    assertArguments(args, 1);
    if (args[0] !== undefined && args[0] !== 'settings') throw new Error('页面无效');
    return showMain(args[0]);
  });
  registerWidget('probe:widget-hide', (...args: unknown[]) => { assertArguments(args, 0); return updateSettings({ widgetEnabled: false }).then((): void => {}); });
  register('toolbox:hardware', (...args: unknown[]) => {
    assertArguments(args, 1);
    if (args[0] !== undefined && typeof args[0] !== 'boolean') throw new Error('刷新参数必须为布尔值');
    return hardware.getHardware(args[0] === true).then((snapshot) => { checks.hardware(snapshot); return snapshot; });
  });
  register('toolbox:live', (...args: unknown[]) => { assertArguments(args, 0); return hardware.getLive().then((snapshot) => { checks.temperature(snapshot); return snapshot; }); });
  register('toolbox:app-info', (...args: unknown[]) => { assertArguments(args, 0); return appInfo(); });
  register('toolbox:export-report', (...args: unknown[]) => {
    assertArguments(args, 1);
    if (args[0] !== undefined && args[0] !== 'html' && args[0] !== 'json') throw new Error('报告格式无效');
    return exportReport(args[0] ?? 'html');
  });
  register('toolbox:checks', (...args: unknown[]) => { assertArguments(args, 0); return checks.read(); });
  register('toolbox:record-check', (...args: unknown[]) => { assertArguments(args, 1); return checks.record(args[0]); });
  register('toolbox:clear-checks', (...args: unknown[]) => { assertArguments(args, 0); return checks.clear(); });
  register('toolbox:media-access', (...args: unknown[]) => { assertArguments(args, 1); return requestMediaAccess(assertMediaKind(args[0])); });
  register('toolbox:media-release', (...args: unknown[]): void => {
    assertArguments(args, 1);
    const kind = assertMediaKind(args[0]);
    mediaGrants.delete(kind); mediaRequests.delete(kind); mediaPending.delete(kind);
  });
  register('toolbox:network', (...args: unknown[]) => { assertArguments(args, 0); return getNetwork(); });
  register('toolbox:network-diagnose', (...args: unknown[]) => {
    assertArguments(args, 1);
    if (typeof args[0] !== 'string') throw new Error('网络目标无效');
    return diagnoseNetwork(args[0]);
  });
  register('toolbox:devices', (...args: unknown[]) => { assertArguments(args, 0); return getDevices(); });
  register('toolbox:resources', (...args: unknown[]) => { assertArguments(args, 0); return getResources(); });
  register('toolbox:system-diagnostics', (...args: unknown[]) => {
    assertArguments(args, 1);
    if (typeof args[0] !== 'number') throw new Error('时间范围无效');
    return getSystemDiagnostics(args[0]);
  });
  register('toolbox:system-tools', (...args: unknown[]) => { assertArguments(args, 0); return listSystemTools(); });
  register('toolbox:open-system-tool', (...args: unknown[]) => {
    assertArguments(args, 1);
    const tool = listSystemTools().find((item): boolean => item.id === args[0]);
    if (!tool) throw new Error('系统工具无效');
    return openSystemTool(tool.id);
  });
  register('toolbox:window-action', (...args: unknown[]): void => {
    assertArguments(args, 1);
    const action = args[0];
    if (action !== 'minimize' && action !== 'maximize' && action !== 'close') throw new Error('窗口操作参数无效');
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    if (action === 'maximize') { if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize(); }
    if (action === 'close') mainWindow.close();
  });
  register('toolbox:fullscreen', (...args: unknown[]): void => {
    assertArguments(args, 1);
    if (typeof args[0] !== 'boolean') throw new Error('全屏参数必须为布尔值');
    mainWindow?.setFullScreen(args[0]);
  });
}

function registerProtocol(): void {
  const root = path.join(app.getAppPath(), 'dist');
  protocol.handle('app', async (request: Request): Promise<Response> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const file = resolveAssetPath(request.url, root);
    if (!file) return new Response('Forbidden', { status: 403 });
    try {
      const response = await net.fetch(pathToFileURL(file).toString());
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'");
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
    } catch { return new Response('Not found', { status: 404 }); }
  });
}

function secureWindow(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event): void => { event.preventDefault(); });
  window.webContents.on('will-redirect', (event): void => { event.preventDefault(); });
  window.webContents.on('will-attach-webview', (event): void => { event.preventDefault(); });
}

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    title: 'Probe', width: 1440, height: 940, minWidth: 1080, minHeight: 700,
    frame: false, show: false, backgroundColor: '#f5f5f0', autoHideMenuBar: true,
    icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
  });
  mainWindow = window;
  secureWindow(window);
  window.webContents.on('before-input-event', (_event, input): void => {
    if (input.key === 'Escape' && window.isFullScreen()) window.setFullScreen(false);
  });
  window.on('closed', (): void => { mainWindow = null; mediaGrants.clear(); mediaRequests.clear(); mediaPending.clear(); });
  window.on('close', (event): void => {
    if (quitting) return;
    event.preventDefault();
    const action = settings.read().closeAction;
    if (action === 'minimize') { minimizingFromClose = true; window.setFullScreen(false); window.minimize(); }
    else if (action === 'tray' && createTray()) { window.setFullScreen(false); window.hide(); }
    else void quitApplication();
  });
  window.on('hide', (): void => notifyWindowVisibility(window, false));
  window.on('show', (): void => notifyWindowVisibility(window, !window.isMinimized()));
  window.on('restore', (): void => notifyWindowVisibility(window, window.isVisible()));
  window.on('minimize', (): void => {
    notifyWindowVisibility(window, false);
    if (minimizingFromClose) { minimizingFromClose = false; return; }
    if (settings.read().minimizeAction === 'tray' && createTray()) window.hide();
  });
  window.once('ready-to-show', (): void => { window.show(); });
  await window.loadURL(development ? developmentUrl : productionUrl);
}

void app.whenReady().then(async (): Promise<void> => {
  if (!singleInstance) return;
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details): void => {
    const trusted = mainWindow?.webContents === contents && mainWindow.isVisible() && !mainWindow.isMinimized() && isTrustedPage(contents.getURL(), development)
      && details.isMainFrame && isTrustedPage(details.requestingUrl, development);
    const types = 'mediaTypes' in details ? details.mediaTypes ?? [] : [];
    callback(Boolean(trusted && permission === 'media' && types.length > 0
      && types.every((kind): boolean => kind === 'audio' ? mediaGrants.has('microphone') : kind === 'video' && mediaGrants.has('camera'))));
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details): boolean => {
    if (mainWindow?.webContents !== contents || !mainWindow.isVisible() || mainWindow.isMinimized() || !contents || permission !== 'media' || !details.isMainFrame
      || !isTrustedPage(details.requestingUrl ?? '', development) || !isTrustedPage(contents.getURL(), development)) return false;
    return details.mediaType === 'audio' ? mediaGrants.has('microphone') : details.mediaType === 'video' && mediaGrants.has('camera');
  });
  registerProtocol();
  registerIpc();
  createTray();
  nativeTheme.on('updated', updateTrayImage);
  await createWindow();
  if (settings.read().widgetEnabled) {
    try { await createWidget(); }
    catch {
      const restored = await settings.update({ widgetEnabled: false });
      broadcastSettings(restored);
      refreshTrayMenu();
      dialog.showErrorBox('悬浮窗未能打开', '桌面悬浮窗无法加载，已恢复为关闭状态。主程序可继续使用，请在设置中重试。');
    }
  }
  app.on('activate', (): void => { void showMain(); });
  screen.on('display-removed', constrainWidget);
  screen.on('display-metrics-changed', constrainWidget);
}).catch((): void => {
  dialog.showErrorBox('Probe启动失败', '程序资源无法加载。请将完整程序放到可读写目录后重试。');
  app.quit();
});

app.on('second-instance', (): void => { void showMain(); });
app.on('before-quit', (event): void => { if (!quitting) { event.preventDefault(); void quitApplication(); } });
app.on('window-all-closed', (): void => { if (process.platform !== 'darwin') void quitApplication(); });
