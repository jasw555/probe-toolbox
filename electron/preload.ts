import { contextBridge, ipcRenderer } from 'electron';
import type { AppInfo, AppSettings, CheckInput, CheckResult, CheckSession, DeviceSnapshot, HardwareSnapshot, LiveSnapshot, MediaKind, NetworkDiagnosis, NetworkSnapshot, ProbeTrayApi, ProbeWidgetApi, ReportFormat, ResourceSnapshot, SettingsPatch, SystemDiagnostics, SystemTool, SystemToolId, ToolboxApi, TrayAction, TrayMenuState } from '../shared/contracts';

function onSettingsChanged(listener: (settings: AppSettings) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, settings: AppSettings): void => listener(settings);
  ipcRenderer.on('probe:settings-changed', handler);
  return (): void => { ipcRenderer.removeListener('probe:settings-changed', handler); };
}

const api: ToolboxApi = {
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('probe:settings'),
  updateSettings: (patch: SettingsPatch): Promise<AppSettings> => ipcRenderer.invoke('probe:update-settings', patch),
  onSettingsChanged,
  onNavigate: (listener: (page: 'settings') => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, page: 'settings'): void => { if (page === 'settings') listener(page); };
    ipcRenderer.on('probe:navigate', handler);
    return (): void => { ipcRenderer.removeListener('probe:navigate', handler); };
  },
  onWindowVisibility: (listener: (visible: boolean) => void): (() => void) => {
    let disposed = false;
    let receivedEvent = false;
    const handler = (_event: Electron.IpcRendererEvent, visible: unknown): void => {
      if (typeof visible !== 'boolean') return;
      receivedEvent = true;
      listener(visible);
    };
    ipcRenderer.on('probe:window-visibility-changed', handler);
    void ipcRenderer.invoke('probe:window-visibility').then((visible: unknown): void => {
      if (!disposed && !receivedEvent && typeof visible === 'boolean') listener(visible);
    }).catch((): void => { if (!disposed && !receivedEvent) listener(false); });
    return (): void => { disposed = true; ipcRenderer.removeListener('probe:window-visibility-changed', handler); };
  },
  quit: (): Promise<void> => ipcRenderer.invoke('probe:quit'),
  getHardware: (refresh?: boolean): Promise<HardwareSnapshot> => ipcRenderer.invoke('toolbox:hardware', refresh),
  getLive: (): Promise<LiveSnapshot> => ipcRenderer.invoke('toolbox:live'),
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke('toolbox:app-info'),
  exportReport: (format?: ReportFormat): Promise<{ saved: boolean; path?: string }> => ipcRenderer.invoke('toolbox:export-report', format),
  getChecks: (): Promise<CheckSession> => ipcRenderer.invoke('toolbox:checks'),
  recordCheck: (input: CheckInput): Promise<CheckResult> => ipcRenderer.invoke('toolbox:record-check', input),
  clearChecks: (): Promise<CheckSession> => ipcRenderer.invoke('toolbox:clear-checks'),
  requestMediaAccess: (kind: MediaKind): Promise<boolean> => ipcRenderer.invoke('toolbox:media-access', kind),
  releaseMediaAccess: (kind: MediaKind): Promise<void> => ipcRenderer.invoke('toolbox:media-release', kind),
  getNetwork: (): Promise<NetworkSnapshot> => ipcRenderer.invoke('toolbox:network'),
  diagnoseNetwork: (target: string): Promise<NetworkDiagnosis> => ipcRenderer.invoke('toolbox:network-diagnose', target),
  getDevices: (): Promise<DeviceSnapshot> => ipcRenderer.invoke('toolbox:devices'),
  getResources: (): Promise<ResourceSnapshot> => ipcRenderer.invoke('toolbox:resources'),
  getSystemDiagnostics: (hours: number): Promise<SystemDiagnostics> => ipcRenderer.invoke('toolbox:system-diagnostics', hours),
  listSystemTools: (): Promise<SystemTool[]> => ipcRenderer.invoke('toolbox:system-tools'),
  openSystemTool: (id: SystemToolId): Promise<{ opened: boolean }> => ipcRenderer.invoke('toolbox:open-system-tool', id),
  windowAction: (action: 'minimize' | 'maximize' | 'close'): Promise<void> => ipcRenderer.invoke('toolbox:window-action', action),
  setFullscreen: (fullscreen: boolean): Promise<void> => ipcRenderer.invoke('toolbox:fullscreen', fullscreen),
};

const widgetApi: ProbeWidgetApi = {
  getLive: (): Promise<LiveSnapshot> => ipcRenderer.invoke('probe:widget-live'),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('probe:widget-settings'),
  updateSettings: (patch: Pick<SettingsPatch, 'widgetEnabled' | 'widgetAlwaysOnTop'>): Promise<AppSettings> => ipcRenderer.invoke('probe:widget-update-settings', patch),
  onSettingsChanged,
  showMain: (page?: 'settings'): Promise<void> => ipcRenderer.invoke('probe:widget-show-main', page),
  hide: (): Promise<void> => ipcRenderer.invoke('probe:widget-hide'),
};

const trayApi: ProbeTrayApi = {
  getState: (): Promise<TrayMenuState> => ipcRenderer.invoke('probe:tray-state'),
  onShow: (listener: (state: TrayMenuState) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: TrayMenuState): void => listener(state);
    ipcRenderer.on('probe:tray-shown', handler);
    return (): void => { ipcRenderer.removeListener('probe:tray-shown', handler); };
  },
  action: (action: TrayAction): Promise<void> => ipcRenderer.invoke('probe:tray-action', action),
  dismiss: (): Promise<void> => ipcRenderer.invoke('probe:tray-dismiss'),
};

if (process.argv.includes('--probe-tray')) contextBridge.exposeInMainWorld('probeTray', Object.freeze(trayApi));
else if (process.argv.includes('--probe-widget')) contextBridge.exposeInMainWorld('probeWidget', Object.freeze(widgetApi));
else contextBridge.exposeInMainWorld('toolbox', Object.freeze(api));
