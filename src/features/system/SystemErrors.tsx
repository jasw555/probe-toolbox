import { useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { AlertTriangle, ClipboardList, MonitorCog } from 'lucide-react';
import type { SystemDiagnostics } from '../../../shared/contracts';
import { recordCheck } from '../../utils/checks';
import { EmptyState, Notices, SnapshotToolbar, StatusBadge } from './SystemShared';
import { checkDetails } from './systemView';
import { useSnapshot } from './useSnapshot';
import styles from './System.module.css';

async function recordEvents(value: SystemDiagnostics): Promise<void> {
  const found = value.events.length + value.problemDevices.length;
  await recordCheck({ id: 'system-diagnostics', module: 'events', title: '系统错误与异常设备', status: found || value.warnings.length ? 'warning' : 'passed', source: 'automatic', summary: `近 ${value.hours} 小时查询返回 ${value.events.length} 条错误/关键事件、${value.problemDevices.length} 个异常设备`, details: checkDetails(['日志是排障线索，事件数量和级别不能直接证明本机存在硬件故障。', ...value.problemDevices.map((device): string => `${device.name}：设备问题代码 ${device.problemCode}`), ...value.events.slice(0, 10).map((event): string => `${event.occurredAt} ${event.source} / 事件 ${event.eventId} / ${event.level}`), ...value.warnings]) });
}

export function SystemErrors(): ReactElement {
  const [hours, setHours] = useState(24);
  const loader = useCallback(async (): Promise<SystemDiagnostics> => {
    if (!window.toolbox) throw new Error('请在桌面程序中使用系统诊断');
    return window.toolbox.getSystemDiagnostics(hours);
  }, [hours]);
  const snapshot = useSnapshot(loader, null, recordEvents);
  const value = snapshot.value;
  return <div className={styles.page} data-testid="events-page"><SnapshotToolbar busy={snapshot.busy} capturedAt={value?.capturedAt} refresh={snapshot.refresh}><div className={styles.chips} role="group" aria-label="事件查询范围"><button data-testid="events-24h" disabled={snapshot.busy} className={hours === 24 ? styles.selected : ''} aria-pressed={hours === 24} onClick={(): void => setHours(24)}>近 24 小时</button><button data-testid="events-7d" disabled={snapshot.busy} className={hours === 168 ? styles.selected : ''} aria-pressed={hours === 168} onClick={(): void => setHours(168)}>近 7 天</button></div></SnapshotToolbar><Notices error={snapshot.error} warnings={value?.warnings} /><p className={styles.hint}>查询 Windows“系统”和“应用程序”日志中的错误/关键事件，以及设备管理器报告的问题设备。结果为本次返回的有限条目；权限不足、日志关闭或被清理都会影响覆盖范围。请结合发生时间、症状和设备状态分析。</p>
    <section className={styles.panel}><div className={styles.sectionTitle}><h3><MonitorCog size={17} />异常设备</h3><span className={styles.count} data-testid="problem-device-count">{value?.problemDevices.length ?? 0} 个</span></div>{value?.problemDevices.length ? <div className={styles.tableWrap}><table className={styles.table} data-testid="problem-devices-table"><thead><tr><th style={{ width: '40%' }}>设备</th><th>类别</th><th>问题代码</th><th>系统状态</th></tr></thead><tbody>{value.problemDevices.map((device): ReactElement => <tr key={device.id}><td><strong>{device.name || '未命名设备'}</strong><small>{device.manufacturer || '厂商未知'}</small></td><td>{device.category || '—'}</td><td><StatusBadge status="warning" /><small>代码 {device.problemCode}</small></td><td>{device.status || '—'}</td></tr>)}</tbody></table></div> : <EmptyState>{snapshot.busy ? '正在查询设备状态…' : value ? '本次查询未发现具有系统问题代码的设备。' : '尚无可用的设备查询结果。'}</EmptyState>}</section>
    <section className={styles.panel}><div className={styles.sectionTitle}><h3><ClipboardList size={17} />系统错误与关键事件</h3><span className={styles.count} data-testid="system-event-count">本次返回 {value?.events.length ?? 0} 条</span></div>{value?.events.length ? <div className={styles.eventList} data-testid="system-events">{value.events.map((event): ReactElement => <article className={styles.event} key={event.id}><h4><AlertTriangle size={14} />{event.source || '来源未知'}<span className={styles.badge}>{event.level}</span></h4><div className={styles.eventMeta}><time>{new Date(event.occurredAt).toLocaleString('zh-CN', { hour12: false })}</time><span>事件 ID {event.eventId}</span><span>{event.log} 日志</span></div><details className={styles.raw}><summary>查看事件详情</summary><pre>{event.message || '系统未提供事件说明。'}</pre></details></article>)}</div> : <EmptyState>{snapshot.busy ? '正在查询 Windows 事件日志…' : value ? `本次查询未返回近 ${value.hours} 小时的错误/关键事件。` : '尚无可用的事件查询结果。'}</EmptyState>}</section>
  </div>;
}
