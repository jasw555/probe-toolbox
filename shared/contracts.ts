export type PageId = 'overview' | 'hardware' | 'temperature' | 'keyboard' | 'mouse' | 'screen' | 'media' | 'network' | 'devices' | 'resources' | 'events' | 'tools' | 'results' | 'settings';

export interface AppSettings {
  closeAction: 'exit' | 'minimize' | 'tray';
  minimizeAction: 'taskbar' | 'tray';
  widgetEnabled: boolean;
  widgetAlwaysOnTop: boolean;
}
export type SettingsPatch = Partial<AppSettings>;
export type TrayAction = 'open' | 'settings' | 'widget' | 'quit';
export interface TrayMenuState { widgetEnabled: boolean }
export interface ProbeTrayApi {
  getState: () => Promise<TrayMenuState>;
  onShow: (listener: (state: TrayMenuState) => void) => () => void;
  action: (action: TrayAction) => Promise<void>;
  dismiss: () => Promise<void>;
}
export interface ProbeWidgetApi {
  getLive: () => Promise<LiveSnapshot>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Pick<SettingsPatch, 'widgetEnabled' | 'widgetAlwaysOnTop'>) => Promise<AppSettings>;
  onSettingsChanged: (listener: (settings: AppSettings) => void) => () => void;
  showMain: (page?: 'settings') => Promise<void>;
  hide: () => Promise<void>;
}

export type CheckStatus = 'passed' | 'warning' | 'failed' | 'manual' | 'unavailable';
export type CheckModule = 'hardware' | 'temperature' | 'keyboard' | 'mouse' | 'screen' | 'speaker' | 'microphone' | 'camera' | 'network' | 'devices' | 'resources' | 'events';
export interface CheckInput { id: string; module: CheckModule; title: string; status: CheckStatus; summary: string; details: string[]; source: 'automatic' | 'manual' }
export interface CheckResult extends CheckInput { observedAt: string }
export interface CheckSession { startedAt: string; updatedAt: string; results: CheckResult[] }
export type ReportFormat = 'html' | 'json';
export type MediaKind = 'microphone' | 'camera';

export interface NetworkAdapter { name: string; kind: string; state: string; ipv4: string; subnet: string; gateway: string; dns: string[]; speedMbps: number | null; virtual: boolean | null }
export interface NetworkSnapshot { capturedAt: string; adapters: NetworkAdapter[]; warnings: string[] }
export interface NetworkStep { id: 'adapter' | 'gateway' | 'dns' | 'target'; title: string; status: CheckStatus; summary: string; details: string[]; target?: string; latencyMs?: number | null; lossPercent?: number | null }
export interface NetworkDiagnosis { capturedAt: string; target: string; steps: NetworkStep[]; warnings: string[] }

export interface ExternalDevice { id: string; name: string; manufacturer: string; category: string; connection: string; status: string; driverVersion: string; problemCode: number | null }
export interface DeviceSnapshot { capturedAt: string; devices: ExternalDevice[]; warnings: string[] }
export interface ResourceProcess { pid: number; name: string; cpuPercent: number | null; memoryBytes: number | null }
export interface ResourceSnapshot { capturedAt: string; cpuPercent: number | null; memoryUsed: number; memoryTotal: number; diskReadBytesPerSecond: number | null; diskWriteBytesPerSecond: number | null; networkReceiveBytesPerSecond: number | null; networkTransmitBytesPerSecond: number | null; processes: ResourceProcess[]; warnings: string[] }

export interface SystemEvent { id: string; occurredAt: string; eventId: number; level: string; source: string; log: string; message: string }
export interface ProblemDevice { id: string; name: string; category: string; manufacturer: string; problemCode: number; status: string }
export interface SystemDiagnostics { capturedAt: string; hours: number; events: SystemEvent[]; problemDevices: ProblemDevice[]; warnings: string[] }
export type SystemToolId = 'controlPanel' | 'taskManager' | 'deviceManager' | 'diskManagement' | 'eventViewer' | 'systemInformation' | 'resourceMonitor' | 'networkConnections' | 'soundSettings' | 'displaySettings' | 'windowsUpdate' | 'programsAndFeatures' | 'powerOptions';
export interface SystemTool { id: SystemToolId; title: string; description: string; category: 'system' | 'device' | 'settings' }

export interface InfoRow { label: string; value: string }
export interface HardwareSection { id: string; title: string; summary?: string; rows: InfoRow[] }
export interface HardwareGroup { id: string; title: string; summary: string; rows: InfoRow[]; sections?: HardwareSection[]; error?: string }
export type HardwareGrade = 'S' | 'A' | 'B' | 'C' | 'D' | '—';
export interface HardwareScore {
  id: string;
  label: string;
  score: number | null;
  grade: HardwareGrade;
  level: string;
  detail: string;
}
export interface HardwareAssessment {
  totalScore: number | null;
  totalGrade: HardwareGrade;
  totalLevel: string;
  scoreItems: HardwareScore[];
  note: string;
}
export interface HardwareSnapshot {
  capturedAt: string;
  hostname: string;
  osLabel: string;
  cpuLabel: string;
  gpuLabel: string;
  totalMemory: number;
  groups: HardwareGroup[];
  warnings: string[];
  assessment?: HardwareAssessment;
}

export interface TemperatureSensor {
  id: string;
  label: string;
  kind: 'cpu' | 'gpu' | 'disk';
  celsius: number | null;
  source: string;
}

export interface LiveSnapshot {
  capturedAt: string;
  cpuLoad: number | null;
  memoryUsed: number;
  memoryTotal: number;
  uptime: number;
  sensors: TemperatureSensor[];
  warnings: string[];
}

export interface AppInfo { version: string; portable: boolean; platform: string; dataPath: string }
export interface ToolboxApi {
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: SettingsPatch) => Promise<AppSettings>;
  onSettingsChanged: (listener: (settings: AppSettings) => void) => () => void;
  onNavigate: (listener: (page: 'settings') => void) => () => void;
  onWindowVisibility: (listener: (visible: boolean) => void) => () => void;
  quit: () => Promise<void>;
  getHardware: (refresh?: boolean) => Promise<HardwareSnapshot>;
  getLive: () => Promise<LiveSnapshot>;
  getAppInfo: () => Promise<AppInfo>;
  exportReport: (format?: ReportFormat) => Promise<{ saved: boolean; path?: string }>;
  getChecks: () => Promise<CheckSession>;
  recordCheck: (input: CheckInput) => Promise<CheckResult>;
  clearChecks: () => Promise<CheckSession>;
  requestMediaAccess: (kind: MediaKind) => Promise<boolean>;
  releaseMediaAccess: (kind: MediaKind) => Promise<void>;
  getNetwork: () => Promise<NetworkSnapshot>;
  diagnoseNetwork: (target: string) => Promise<NetworkDiagnosis>;
  getDevices: () => Promise<DeviceSnapshot>;
  getResources: () => Promise<ResourceSnapshot>;
  getSystemDiagnostics: (hours: number) => Promise<SystemDiagnostics>;
  listSystemTools: () => Promise<SystemTool[]>;
  openSystemTool: (id: SystemToolId) => Promise<{ opened: boolean }>;
  windowAction: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
  setFullscreen: (fullscreen: boolean) => Promise<void>;
}

declare global {
  interface Window { toolbox?: ToolboxApi; probeWidget?: ProbeWidgetApi; probeTray?: ProbeTrayApi }
}
