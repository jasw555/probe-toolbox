import { Activity, ArrowDownToLine, Camera, Check, ChartNoAxesCombined, ChevronRight, CircleHelp, ClipboardCheck, Cpu, Keyboard, LayoutDashboard, Maximize2, Minus, Monitor, Mouse, Network, RefreshCw, Search, Settings2, Thermometer, Usb, Wrench, X, FileWarning } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { PageId } from '../shared/contracts';
import { useComputer } from './hooks/useComputer';
import { Overview } from './features/overview/Overview';
import { Hardware } from './features/hardware/Hardware';
import { HardwareAssessmentDialog } from './features/hardware/HardwareAssessment';
import { Temperature } from './features/temperature/Temperature';
import { KeyboardTest, MouseTest, ScreenTest } from './features/diagnostics';
import { MediaTests } from './features/media';
import { ExternalDevices, NetworkDiagnostics, ResourceAnalysis, SystemErrors, SystemTools } from './features/system';
import { Results } from './features/results/Results';
import { Settings } from './features/settings/Settings';
import { errorMessage, formatTime } from './utils/format';
import styles from './App.module.css';
import { BrandMark } from './components/BrandMark';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { useTheme } from './hooks/useTheme';

interface PageDefinition { id: PageId; label: string; description: string; icon: LucideIcon; keywords: string }
const pages: PageDefinition[] = [
  { id: 'overview', label: '电脑概览', description: '认识你的电脑，掌握每一处细节。', icon: LayoutDashboard, keywords: '首页 设备 home' },
  { id: 'hardware', label: '硬件信息', description: '按设备分类，逐项查看硬件规格与系统信息。', icon: Cpu, keywords: 'cpu 显卡 内存 磁盘 分区 网卡 电池 声卡 音频 主板 显示器 系统 gpu' },
  { id: 'temperature', label: '温度监测', description: '查看真实传感器读数，留意本次会话的温度变化。', icon: Thermometer, keywords: '温度 散热 传感器 cpu 显卡' },
  { id: 'keyboard', label: '键盘检测', description: '逐一按下按键，检查每一次输入是否被正确识别。', icon: Keyboard, keywords: '按键 组合键 输入 外设' },
  { id: 'mouse', label: '鼠标检测', description: '检查按键与滚轮响应，观察鼠标的移动轨迹。', icon: Mouse, keywords: '点击 滚轮 左键 右键 侧键 外设' },
  { id: 'screen', label: '屏幕检测', description: '用纯色、灰阶和网格，仔细看看你的屏幕。', icon: Monitor, keywords: '坏点 亮点 显示 纯色 网格 灰阶' },
  { id: 'media', label: '音视频检测', description: '检测扬声器、麦克风和摄像头，记录实际观察结果。', icon: Camera, keywords: '扬声器 声音 左右声道 麦克风 录音 摄像头 视频' },
  { id: 'network', label: '网络诊断', description: '查看网卡配置，按步骤检查连接和目标响应。', icon: Network, keywords: '网络 断网 DNS ping 网关 IP 网卡' },
  { id: 'devices', label: 'USB 与外接设备', description: '查看连接设备、驱动状态和本次监测中的插拔变化。', icon: Usb, keywords: 'usb 外设 插拔 蓝牙 驱动 连接' },
  { id: 'resources', label: '资源占用', description: '观察 CPU、内存、磁盘和网络负载，定位占用较高的进程。', icon: Activity, keywords: '进程 CPU 内存 磁盘 网络 卡顿 资源' },
  { id: 'events', label: '系统错误', description: '结合系统事件与异常设备，收集维修排障线索。', icon: FileWarning, keywords: '蓝屏 事件 日志 错误 异常 设备 驱动' },
  { id: 'tools', label: '常用系统工具', description: '快速打开控制面板、设备管理器等 Windows 自带工具。', icon: Wrench, keywords: '控制面板 任务管理器 系统 工具 管理器 电源 更新' },
  { id: 'results', label: '检测结果', description: '汇总本次检测过程与人工反馈，导出可离线阅读的报告。', icon: ClipboardCheck, keywords: '报告 HTML JSON 结果 汇总 验机' },
  { id: 'settings', label: '软件设置', description: '调整外观、窗口行为与桌面悬浮监控，让 Probe 配合你的使用习惯。', icon: Settings2, keywords: '设置 外观 主题 关闭 最小化 托盘 悬浮窗 桌面 置顶 后台 关于 版本 更新 功能 settings' },
];
const navigationGroups: Array<{ title: string; ids: PageId[] }> = [
  { title: '设备概览', ids: ['overview', 'hardware', 'temperature', 'resources'] },
  { title: '检测工具', ids: ['keyboard', 'mouse', 'screen', 'media', 'network', 'devices'] },
  { title: '维护与报告', ids: ['events', 'tools', 'results'] },
];

export function App(): ReactElement {
  const computer = useComputer();
  const theme = useTheme();
  const [page, setPage] = useState<PageId>('overview');
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [windowVisible, setWindowVisible] = useState<boolean>(true);
  const [hardwareAssessmentOpen, setHardwareAssessmentOpen] = useState<boolean>(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const currentSection = page === 'settings' ? '偏好设置' : navigationGroups.find((group): boolean => group.ids.includes(page))?.title ?? '设备概览';
  const currentPage = pages.find((item): boolean => item.id === page) ?? pages[0];
  const results = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return term ? pages.filter((item): boolean => `${item.label} ${item.description} ${item.keywords}`.toLocaleLowerCase().includes(term)) : pages.slice(1);
  }, [query]);

  useEffect((): (() => void) | undefined => {
    if (!notice) return;
    const timer = setTimeout((): void => setNotice(null), 6000);
    return (): void => clearTimeout(timer);
  }, [notice]);
  useEffect((): (() => void) => {
    function handleEscape(event: KeyboardEvent): void { if (event.key === 'Escape') setSearchFocused(false); }
    function handleCheckError(event: Event): void { if (event instanceof CustomEvent && typeof event.detail === 'string') setNotice({ text: `检测结果保存失败：${event.detail}`, error: true }); }
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('toolbox:check-error', handleCheckError);
    return (): void => { window.removeEventListener('keydown', handleEscape); window.removeEventListener('toolbox:check-error', handleCheckError); };
  }, []);
  useEffect((): (() => void) | undefined => window.toolbox?.onNavigate((target: 'settings'): void => {
    setPage(target); setQuery(''); setSearchFocused(false);
  }), []);
  useEffect((): (() => void) | undefined => window.toolbox?.onWindowVisibility(setWindowVisible), []);

  function navigate(id: PageId): void { setPage(id); setHardwareAssessmentOpen(false); setQuery(''); setSearchFocused(false); searchRef.current?.blur(); }
  async function windowAction(action: 'minimize' | 'maximize' | 'close'): Promise<void> {
    try { await window.toolbox?.windowAction(action); } catch (error: unknown) { setNotice({ text: errorMessage(error), error: true }); }
  }
  async function exportReport(): Promise<void> {
    setExporting(true);
    try {
      if (!window.toolbox) throw new Error('导出报告需要在桌面程序中运行。');
      const result = await window.toolbox.exportReport();
      if (result.saved) setNotice({ text: `报告已保存：${result.path ?? ''}`, error: false });
    } catch (error: unknown) { setNotice({ text: errorMessage(error), error: true }); }
    finally { setExporting(false); }
  }

  let content: ReactElement;
  switch (page) {
    case 'hardware': content = <Hardware hardware={computer.hardware} loading={computer.loading} />; break;
    case 'temperature': content = <Temperature computer={computer} />; break;
    case 'keyboard': content = <KeyboardTest />; break;
    case 'mouse': content = <MouseTest />; break;
    case 'screen': content = <ScreenTest />; break;
    case 'media': content = <MediaTests windowVisible={windowVisible} />; break;
    case 'network': content = <NetworkDiagnostics />; break;
    case 'devices': content = <ExternalDevices />; break;
    case 'resources': content = <ResourceAnalysis />; break;
    case 'events': content = <SystemErrors />; break;
    case 'tools': content = <SystemTools />; break;
    case 'results': content = <Results />; break;
    case 'settings': content = <Settings theme={theme} appInfo={computer.appInfo} />; break;
    default: content = <Overview computer={computer} onNavigate={navigate} />;
  }

  return <div className={styles.app} data-testid="app-ready">
    <aside className={styles.sidebar}>
      <div className={styles.brand}><span className={styles.logo}><BrandMark size={44} /></span><div><strong>Probe</strong><span>深入底层，看见真实。</span></div></div>
      <nav aria-label="主要导航" className={styles.navigation}>{navigationGroups.map((group): ReactElement => <div key={group.title}><div className={styles.navSectionLabel}>{group.title}<span>{String(group.ids.length).padStart(2, '0')}</span></div>{group.ids.map((id: PageId): ReactElement | null => { const item = pages.find((definition): boolean => definition.id === id); return item ? <NavButton key={id} item={item} active={page === id} onNavigate={navigate} /> : null; })}</div>)}</nav>
      <div className={styles.sidebarBottom}><ThemeSwitcher preference={theme.preference} onChange={theme.setPreference} /></div>
    </aside>
    <div className={styles.workspace}>
      <header className={styles.titlebar} onDoubleClick={(): void => { void windowAction('maximize'); }}>
        <div className={styles.breadcrumb}><span>{currentSection}</span><ChevronRight size={12} /><span>{currentPage.label}</span></div>
        <div className={styles.titleActions}>
          <div className={styles.searchBox} onDoubleClick={(event): void => event.stopPropagation()}><Search size={14} /><input ref={searchRef} aria-label="搜索功能" placeholder="搜索功能…" value={query} onFocus={(): void => setSearchFocused(true)} onChange={(event): void => setQuery(event.target.value)} onKeyDown={(event): void => { if (event.key === 'Enter' && results[0]) navigate(results[0].id); }} onBlur={(): void => { setTimeout((): void => setSearchFocused(false), 120); }} />
            {searchFocused && <div className={styles.searchResults}><span>{query ? '搜索结果' : '快速前往'}</span>{results.length ? results.map((item): ReactElement => <button key={item.id} onMouseDown={(event): void => event.preventDefault()} onClick={(): void => navigate(item.id)}><item.icon size={15} /><span>{item.label}</span><ChevronRight size={13} /></button>) : <p>没有找到相关功能</p>}</div>}
          </div>
          <button className={`${styles.settingsButton} ${page === 'settings' ? styles.settingsActive : ''}`} data-testid="nav-settings" title="软件设置" aria-label="软件设置" aria-pressed={page === 'settings'} onClick={(): void => navigate('settings')}><Settings2 size={16} /></button>
          <div className={styles.windowButtons}><button title="最小化" aria-label="最小化" onClick={(): void => { void windowAction('minimize'); }}><Minus size={15} /></button><button title="最大化或还原" aria-label="最大化或还原" onClick={(): void => { void windowAction('maximize'); }}><Maximize2 size={12} /></button><button className={styles.closeButton} title="关闭" aria-label="关闭程序" onClick={(): void => { void windowAction('close'); }}><X size={15} /></button></div>
        </div>
      </header>
      <main className={styles.main} key={page}>
        <div className={styles.content}>
          <div className={styles.pageHeader}><div><h1>{currentPage.label}</h1><p>{currentPage.description}</p></div><div className={styles.pageActions}>{(page === 'overview' || page === 'hardware') && <><button onClick={(): void => { void computer.refresh(); }} disabled={computer.refreshing} title="重新采集硬件信息" aria-label="重新采集硬件信息"><RefreshCw size={14} className={computer.refreshing ? styles.spinning : ''} /></button>{page === 'hardware' && <button className={styles.assessmentButton} data-testid="open-hardware-assessment" onClick={(): void => setHardwareAssessmentOpen(true)} title="打开配置评分" aria-label="打开配置评分" aria-pressed={hardwareAssessmentOpen}><ChartNoAxesCombined size={14} /><span>配置评分</span></button>}<button className={styles.exportButton} onClick={(): void => { void exportReport(); }} disabled={exporting}><ArrowDownToLine size={14} />{exporting ? '正在生成…' : '导出报告'}</button></>}{page === 'temperature' && <span className={styles.pageTag}><Thermometer size={13} /> 真实传感器数据</span>}</div></div>
          {computer.hardwareError && (page === 'overview' || page === 'hardware') && <div className={styles.errorBanner} role="alert">{computer.hardwareError}<button onClick={(): void => { void computer.refresh(); }}>重新采集</button></div>}
          {computer.liveError && (page === 'overview' || page === 'temperature') && <div className={styles.errorBanner} role="alert">实时数据采集失败：{computer.liveError}，将自动重试。</div>}
          {content}
        </div>
      </main>
      {page === 'hardware' && hardwareAssessmentOpen && <HardwareAssessmentDialog assessment={computer.hardware?.assessment} onClose={(): void => setHardwareAssessmentOpen(false)} />}
      <footer className={styles.statusbar}><span><i />本机运行 <b>·</b> {computer.appInfo?.portable ? '便携模式' : '本地模式'}</span><span><Activity size={11} />{computer.monitoring ? '动态监测已开启' : '动态监测已暂停'}<b>·</b>最后采集 {formatTime(computer.live?.capturedAt)}</span></footer>
    </div>
    {notice && <div className={`${styles.toast} ${notice.error ? styles.errorToast : ''}`} role="status">{notice.error ? <CircleHelp size={17} /> : <Check size={17} />}<span>{notice.text}</span><button onClick={(): void => setNotice(null)} aria-label="关闭提示"><X size={15} /></button></div>}

  </div>;
}

interface NavButtonProps { item: PageDefinition; active: boolean; onNavigate: (page: PageId) => void }
function NavButton({ item, active, onNavigate }: NavButtonProps): ReactElement {
  return <button data-testid={`nav-${item.id}`} className={`${styles.navButton} ${active ? styles.active : ''}`} aria-current={active ? 'page' : undefined} onClick={(): void => onNavigate(item.id)}><item.icon size={17} strokeWidth={1.7} /><span>{item.label}</span>{active && <i />}</button>;
}
