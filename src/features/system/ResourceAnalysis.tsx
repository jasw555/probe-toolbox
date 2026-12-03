import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Activity, ArrowDown, ArrowUp, Cpu, HardDrive, MemoryStick, Network, Pause, Play } from 'lucide-react';
import type { ResourceSnapshot } from '../../../shared/contracts';
import { recordCheck } from '../../utils/checks';
import { formatBytes } from '../../utils/format';
import { EmptyState, Notices, SnapshotToolbar } from './SystemShared';
import { checkDetails, formatRate, percent, sortProcesses } from './systemView';
import { useSnapshot } from './useSnapshot';
import styles from './System.module.css';

async function loadResources(): Promise<ResourceSnapshot> {
  if (!window.toolbox) throw new Error('请在桌面程序中使用资源分析');
  return window.toolbox.getResources();
}

async function recordResources(value: ResourceSnapshot): Promise<void> {
  const memoryPercent = value.memoryTotal > 0 ? value.memoryUsed / value.memoryTotal * 100 : null;
  const highLoad = (value.cpuPercent !== null && value.cpuPercent >= 95) || (memoryPercent !== null && memoryPercent >= 95);
  const available = value.cpuPercent !== null || memoryPercent !== null;
  await recordCheck({ id: 'resource-snapshot', module: 'resources', title: '资源占用快照', status: value.warnings.length || highLoad ? 'warning' : available ? 'passed' : 'unavailable', source: 'automatic', summary: `CPU ${percent(value.cpuPercent)}，内存 ${percent(memoryPercent)}，读取 ${value.processes.length} 个进程`, details: checkDetails([`CPU：${percent(value.cpuPercent)}；内存：${percent(memoryPercent)}`, `磁盘读取 ${formatRate(value.diskReadBytesPerSecond)}，写入 ${formatRate(value.diskWriteBytesPerSecond)}`, '单次占用不代表性能故障，高占用时应结合正在执行的任务和持续时间观察。', ...value.warnings]) });
}

export function ResourceAnalysis(): ReactElement {
  const [monitoring, setMonitoring] = useState(true);
  const [sort, setSort] = useState<'cpu' | 'memory'>('cpu');
  const snapshot = useSnapshot(loadResources, monitoring ? 3000 : null, recordResources);
  const resources = snapshot.value;
  const memoryPercent = resources && resources.memoryTotal > 0 ? resources.memoryUsed / resources.memoryTotal * 100 : null;
  const processes = useMemo(() => sortProcesses(resources?.processes ?? [], sort), [resources, sort]);
  return <div className={styles.page} data-testid="resources-page"><SnapshotToolbar busy={snapshot.busy} capturedAt={resources?.capturedAt} refresh={snapshot.refresh}><button data-testid="resources-monitor" aria-pressed={monitoring} onClick={(): void => setMonitoring(!monitoring)}>{monitoring ? <Pause size={14} /> : <Play size={14} />}{monitoring ? '暂停监测' : '继续监测'}</button></SnapshotToolbar><Notices error={snapshot.error} warnings={resources?.warnings} />
    <div className={styles.stats} data-testid="resource-stats"><section className={`${styles.panel} ${styles.stat}`}><span className={styles.statLabel}><Cpu size={15} />CPU 总占用</span><strong className={styles.statValue}>{percent(resources?.cpuPercent ?? null)}</strong><span className={styles.statNote}>本次采样 · 整机使用率</span><div className={styles.bar}><i style={{ width: `${Math.max(0, Math.min(100, resources?.cpuPercent ?? 0))}%` }} /></div></section><section className={`${styles.panel} ${styles.stat}`}><span className={styles.statLabel}><MemoryStick size={15} />内存使用</span><strong className={styles.statValue}>{percent(memoryPercent)}</strong><span className={styles.statNote}>{resources ? `${formatBytes(resources.memoryUsed)} / ${formatBytes(resources.memoryTotal)}` : '等待采集'}</span><div className={styles.bar}><i style={{ width: `${Math.max(0, Math.min(100, memoryPercent ?? 0))}%` }} /></div></section><section className={`${styles.panel} ${styles.stat}`}><span className={styles.statLabel}><HardDrive size={15} />磁盘吞吐</span><strong className={styles.statValue} style={{ fontSize: 18 }}><ArrowDown size={13} /> {formatRate(resources?.diskReadBytesPerSecond ?? null)}</strong><span className={styles.statNote}>写入 {formatRate(resources?.diskWriteBytesPerSecond ?? null)}</span></section><section className={`${styles.panel} ${styles.stat}`}><span className={styles.statLabel}><Network size={15} />网络吞吐</span><strong className={styles.statValue} style={{ fontSize: 18 }}><ArrowDown size={13} /> {formatRate(resources?.networkReceiveBytesPerSecond ?? null)}</strong><span className={styles.statNote}><ArrowUp size={10} /> 发送 {formatRate(resources?.networkTransmitBytesPerSecond ?? null)}</span></section></div>
    <section className={styles.panel}><div className={styles.sectionTitle}><h3><Activity size={17} />进程资源占用</h3><div className={styles.chips} role="group" aria-label="进程排序"><button aria-pressed={sort === 'cpu'} className={sort === 'cpu' ? styles.selected : ''} onClick={(): void => setSort('cpu')}>按 CPU</button><button aria-pressed={sort === 'memory'} className={sort === 'memory' ? styles.selected : ''} onClick={(): void => setSort('memory')}>按内存</button></div></div><p className={styles.description} style={{ marginBottom: 15 }}>按当前数据排序显示前 20 项。CPU 为整机逻辑处理器归一化占比；内存为系统接口提供的进程工作集，不能直接与整机已用内存相加对照。</p>
      {processes.length ? <div className={styles.tableWrap}><table className={styles.table} data-testid="process-table"><thead><tr><th className={styles.processName}>进程名称</th><th className={styles.number}>PID</th><th className={styles.number}>CPU</th><th className={styles.number}>内存</th></tr></thead><tbody>{processes.map((process): ReactElement => <tr key={process.pid}><td><strong>{process.name || '未命名进程'}</strong></td><td className={styles.number}>{process.pid}</td><td className={styles.number}>{percent(process.cpuPercent)}</td><td className={styles.number}>{process.memoryBytes !== null ? process.memoryBytes === 0 ? '0 B' : formatBytes(process.memoryBytes) : '—'}</td></tr>)}</tbody></table></div> : <EmptyState>{snapshot.busy ? '正在读取进程资源…' : '未能读取进程列表，请查看采集说明或使用任务管理器进一步检查。'}</EmptyState>}
    </section><p className={styles.hint}>{monitoring ? '每次采集结束后间隔 3 秒刷新。' : '自动监测已暂停，保留最后一次采样。'} 首次采样或接口不支持时，速率可能暂时没有读数。瞬时高占用可能由更新、扫描或应用任务引起，请持续观察后再判断。</p>
  </div>;
}
