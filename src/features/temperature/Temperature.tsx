import { Activity, CircleHelp, Cpu, HardDrive, Monitor, Pause, Play, Thermometer } from 'lucide-react';
import type { ReactElement } from 'react';
import type { ComputerState } from '../../hooks/useComputer';
import { TrendChart } from '../../components/TrendChart';
import { formatTime } from '../../utils/format';
import styles from './Temperature.module.css';

export interface TemperatureProps { computer: ComputerState }

export function Temperature({ computer }: TemperatureProps): ReactElement {
  const { live, history, monitoring, setMonitoring, liveError } = computer;
  const sensors = live?.sensors ?? [];
  const available = sensors.filter((sensor): boolean => sensor.celsius !== null).length;
  return <div className={styles.temperature}>
    <div className={styles.toolbar}><span><i className={monitoring ? styles.liveDot : styles.pausedDot} />{monitoring ? '自动监测中' : '监测已暂停'}<small>每次采集完成后间隔 3 秒</small></span><button onClick={(): void => setMonitoring(!monitoring)}>{monitoring ? <Pause size={14} /> : <Play size={14} />}{monitoring ? '暂停监测' : '继续监测'}</button></div>
    {sensors.length > 0 && available < sensors.length ? <div className={styles.readingNotice} role="status"><CircleHelp size={17} /><p><strong>已读取 {available} / {sensors.length} 项温度</strong><span>无读数不等于硬件不支持。请查看各设备下方的接口或权限说明；虚拟显示适配器不参与温度检测。</span></p></div> : null}
    <div className={styles.sensorGrid}>{sensors.length ? sensors.map((sensor): ReactElement => {
      const Icon = sensor.kind === 'cpu' ? Cpu : sensor.kind === 'gpu' ? Monitor : HardDrive;
      return <section key={sensor.id} className={styles.sensor} data-testid="temperature-sensor"><div className={styles.sensorTop}><span className={styles.sensorIcon}><Icon size={20} /></span><div><h3>{sensor.label}</h3><p>{sensor.kind === 'cpu' ? '处理器' : sensor.kind === 'gpu' ? '图形处理器' : '存储设备'}</p></div><span className={sensor.celsius === null ? styles.unavailableBadge : styles.availableBadge}>{sensor.celsius === null ? '无读数' : '已读取'}</span></div><div className={styles.sensorValue}>{sensor.celsius === null ? '—' : sensor.celsius.toFixed(1)}<small>°C</small></div><p className={styles.sensorSource}>{sensor.source}</p></section>;
    }) : <section className={styles.sensor}><span className={styles.sensorIcon}><Thermometer size={20} /></span><h3>正在查询温度传感器</h3><p className={styles.sensorSource}>{liveError || '首次查询可能需要数秒，请稍候…'}</p></section>}</div>
    <section className={styles.panel}><header><div><h3><Activity size={17} />温度变化</h3><p>本次会话最近 60 次采集，暂停期间保留已有读数</p></div><div className={styles.legend}><span><i />CPU</span><span><i />显卡</span></div></header><TrendChart history={history} /><footer><span>{available} / {sensors.length} 个传感器有读数</span><span>最后采集 <time dateTime={live?.capturedAt}>{formatTime(live?.capturedAt)}</time></span></footer></section>
    <section className={styles.help}><span className={styles.helpIcon}><CircleHelp size={20} /></span><div><h3>为什么有些温度无法显示？</h3><p>温度读取取决于传感器提供器、厂商驱动和系统权限。Windows 的 ACPI 热区不一定属于 CPU，Probe 不会把热区平均值当作 CPU 温度。显卡使用厂商驱动读数，磁盘还会尝试 Windows 存储可靠性计数器；普通用户可能被系统拒绝访问。</p><p>若明确提示权限不足，可手动关闭程序后选择“以管理员身份运行”重新检查；提权仍无读数时，可结合 BIOS、电脑厂商工具或已运行的 LibreHardwareMonitor / OpenHardwareMonitor WMI 提供器确认。Probe 不自动提权、不安装底层驱动，也不使用模拟温度填充空白。</p>{live?.warnings.length ? <details><summary>查看本次采集说明（{live.warnings.length}）</summary><ul>{live.warnings.map((warning, index): ReactElement => <li key={index}>{warning}</li>)}</ul></details> : null}</div></section>
  </div>;
}
