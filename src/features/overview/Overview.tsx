import { ArrowUpRight, Camera, ChevronRight, CircuitBoard, ClipboardCheck, Clock3, Cpu, HardDrive, Keyboard, Layers3, MemoryStick, Monitor, Mouse, Network, ShieldCheck, Thermometer, Waves } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import type { PageId } from '../../../shared/contracts';
import type { ComputerState } from '../../hooks/useComputer';
import { formatBytes, formatUptime } from '../../utils/format';
import { TrendChart } from '../../components/TrendChart';
import styles from './Overview.module.css';

export interface OverviewProps { computer: ComputerState; onNavigate: (page: PageId) => void }

const hardwareIcons: Record<string, LucideIcon> = { cpu: Cpu, gpu: Monitor, memory: MemoryStick, storage: HardDrive, motherboard: CircuitBoard, system: Layers3, display: Monitor };
const tools: Array<{ page: PageId; title: string; description: string; icon: LucideIcon }> = [
  { page: 'keyboard', title: '键盘检测', description: '逐键响应与组合键', icon: Keyboard },
  { page: 'mouse', title: '鼠标检测', description: '按键、滚轮与轨迹', icon: Mouse },
  { page: 'screen', title: '屏幕检测', description: '纯色、灰阶与网格', icon: Monitor },
  { page: 'media', title: '音视频检测', description: '扬声器、麦克风与摄像头', icon: Camera },
  { page: 'network', title: '网络诊断', description: '网卡、网关与目标连通性', icon: Network },
  { page: 'results', title: '检测报告', description: '汇总结果与 HTML 报告', icon: ClipboardCheck },
];

export function Overview({ computer, onNavigate }: OverviewProps): ReactElement {
  const { hardware, live, history, loading } = computer;
  const cpuTemperature = live?.sensors.find((sensor): boolean => sensor.kind === 'cpu' && sensor.celsius !== null)?.celsius;
  const memoryPercent = live && live.memoryTotal > 0 ? live.memoryUsed / live.memoryTotal * 100 : null;
  return <div className={styles.overview}>
    <section className={styles.identity} aria-label="本机身份信息">
      <div className={styles.identityText}><span className={styles.deviceLabel}>当前设备</span>
        <h2>{loading ? '正在读取电脑信息…' : hardware?.hostname || '欢迎使用 Probe'}</h2>
        <p>{hardware?.osLabel || '硬件信息、温度监测与外设检测，都在这里。'}</p>
      </div>
      <div className={styles.identityMeta}><span><ShieldCheck size={14} />本机采集</span><span><Waves size={14} />无需安装驱动</span><span>Windows 便携版</span></div>
    </section>
    <div className={styles.metrics}>
      <Metric icon={Cpu} label="CPU 使用率" value={live?.cpuLoad === null || !live ? '—' : live.cpuLoad.toFixed(1)} unit={live?.cpuLoad !== null && live ? '%' : ''} detail={hardware?.cpuLabel || '等待处理器信息'} percent={live?.cpuLoad ?? null} />
      <Metric icon={MemoryStick} label="内存使用" value={live && live.memoryTotal > 0 ? (live.memoryUsed / 1024 ** 3).toFixed(1) : '—'} unit="GB" detail={live && live.memoryTotal > 0 ? `共 ${formatBytes(live.memoryTotal)} · ${memoryPercent?.toFixed(0)}% 已使用` : '等待内存信息'} percent={memoryPercent} />
      <Metric icon={Thermometer} label="CPU 温度" value={cpuTemperature === undefined || cpuTemperature === null ? '—' : cpuTemperature.toFixed(0)} unit={cpuTemperature !== undefined && cpuTemperature !== null ? '°C' : ''} detail={cpuTemperature === undefined || cpuTemperature === null ? '当前设备未提供传感器读数' : '当前传感器实际读数'} />
      <Metric icon={Clock3} label="开机时长" value={live ? Math.floor(live.uptime / 3600).toString() : '—'} unit="小时" detail={live ? formatUptime(live.uptime) : '等待系统运行信息'} />
    </div>
    <div className={styles.columns}>
      <section className={styles.panel}>
        <div className={styles.panelHead}><div><h3>硬件速览</h3><p>这台电脑的核心配置</p></div><button onClick={(): void => onNavigate('hardware')}>查看详情 <ChevronRight size={14} /></button></div>
        <div className={styles.hardwareList}>
          {hardware?.groups.filter((group): boolean => group.id !== 'display').slice(0, 6).map((group): ReactElement => {
            const Icon = hardwareIcons[group.id] || Cpu;
            return <button className={styles.hardwareRow} key={group.id} onClick={(): void => onNavigate('hardware')}><span className={styles.rowIcon}><Icon size={17} /></span><span className={styles.rowLabel}>{group.title}</span><span className={styles.rowValue} title={group.summary}>{group.summary || '未提供'}</span><ChevronRight size={13} /></button>;
          }) || <div className={styles.pending}>{loading ? '正在读取本机硬件，请稍候…' : '硬件信息尚未就绪，可点击右上角重新采集。'}</div>}
        </div>
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHead}><div><h3>温度趋势 <span className={styles.sessionBadge}>本次会话</span></h3><p>持续关注电脑的温度变化</p></div><button onClick={(): void => onNavigate('temperature')} aria-label="查看温度监测"><ArrowUpRight size={17} /></button></div>
        <div className={styles.chartLegend}><span><i /> CPU</span><span><i /> 显卡</span></div>
        <TrendChart history={history} compact />
        <div className={styles.temperatureNote}><Thermometer size={13} /> 温度数据由设备传感器提供，可用性取决于硬件与驱动。</div>
      </section>
    </div>
    <section className={styles.toolSection}><div className={styles.sectionHead}><h3>常用功能 <span>检查设备，收集排障线索</span></h3><span>6 个快捷入口</span></div>
      <div className={styles.tools}>{tools.map((tool): ReactElement => <button key={tool.page} className={styles.toolCard} onClick={(): void => onNavigate(tool.page)}><span className={styles.toolIcon}><tool.icon size={20} strokeWidth={1.7} /></span><div><h4>{tool.title}</h4><p>{tool.description}</p></div><ArrowUpRight size={17} /></button>)}</div>
    </section>
    <div className={styles.footnote}><ShieldCheck size={13} /> 数据仅在本机处理。Probe 不会上传你的硬件信息。</div>
  </div>;
}

interface MetricProps { icon: LucideIcon; label: string; value: string; unit: string; detail: string; percent?: number | null }
function Metric({ icon: Icon, label, value, unit, detail, percent }: MetricProps): ReactElement {
  return <section className={styles.metric}><div className={styles.metricTop}><span>{label}</span><span className={styles.metricIcon}><Icon size={16} /></span></div><div className={styles.metricValue}>{value}<small>{unit}</small></div><p title={detail}>{detail}</p>{percent !== undefined && <div className={styles.progress}><span style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }} /></div>}</section>;
}
