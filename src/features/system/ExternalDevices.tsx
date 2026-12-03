import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Pause, Play, Search, Usb } from 'lucide-react';
import type { DeviceSnapshot } from '../../../shared/contracts';
import { recordCheck } from '../../utils/checks';
import { EmptyState, Notices, SnapshotToolbar, StatusBadge } from './SystemShared';
import { checkDetails, compareDevices, filterDevices } from './systemView';
import type { DeviceChanges } from './systemView';
import { useSnapshot } from './useSnapshot';
import styles from './System.module.css';

async function loadDevices(): Promise<DeviceSnapshot> {
  if (!window.toolbox) throw new Error('请在桌面程序中查看外接设备');
  return window.toolbox.getDevices();
}

export function ExternalDevices(): ReactElement {
  const [monitoring, setMonitoring] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [changes, setChanges] = useState<DeviceChanges>({ added: [], removed: [] });
  const previous = useRef<DeviceSnapshot | null>(null);
  const onLoaded = useCallback(async (value: DeviceSnapshot): Promise<void> => {
    setChanges(compareDevices(previous.current, value));
    previous.current = value;
    const problems = value.devices.filter((device): boolean => device.problemCode !== null && device.problemCode !== 0);
    const unknown = value.devices.filter((device): boolean => device.problemCode === null).length;
    await recordCheck({ id: 'external-device-scan', module: 'devices', title: 'USB 与外接设备扫描', status: problems.length || value.warnings.length ? 'warning' : !value.devices.length ? 'unavailable' : unknown ? 'manual' : 'passed', source: 'automatic', summary: `读取到 ${value.devices.length} 个设备，${problems.length} 个存在系统问题代码，${unknown} 个未提供问题代码`, details: checkDetails(['本次扫描不包含插拔、传输速度或长时间稳定性测试。', ...problems.map((device): string => `${device.name}：问题代码 ${device.problemCode}，${device.status}`), ...value.warnings]) });
  }, []);
  const snapshot = useSnapshot(loadDevices, monitoring ? 5000 : null, onLoaded);
  const categories = useMemo((): string[] => [...new Set([...(snapshot.value?.devices.map((device): string => device.category) ?? []), ...(category !== 'all' ? [category] : [])])].filter(Boolean).sort(), [snapshot.value, category]);
  const filtered = useMemo(() => filterDevices(snapshot.value?.devices ?? [], query, category), [snapshot.value, query, category]);

  return <div className={styles.page} data-testid="devices-page"><SnapshotToolbar busy={snapshot.busy} capturedAt={snapshot.value?.capturedAt} refresh={snapshot.refresh}><button data-testid="devices-monitor" aria-pressed={monitoring} onClick={(): void => setMonitoring(!monitoring)}>{monitoring ? <Pause size={14} /> : <Play size={14} />}{monitoring ? '停止监测' : '监测插拔'}</button></SnapshotToolbar><Notices error={snapshot.error} warnings={snapshot.value?.warnings} />
    <p className={styles.hint}>列出当前系统可枚举的 USB、蓝牙和常见外设，可能包含内置设备及同一设备的多个功能接口。{monitoring ? '监测开启：每次采集完成后间隔 5 秒比较设备列表。' : '点击“监测插拔”后，插入或拔出设备即可查看列表变化。'} 接口和转接器是否稳定仍需实际插拔与使用确认。</p>
    {changes.added.length || changes.removed.length ? <div className={styles.changeList} role="status" data-testid="devices-changes">{changes.added.length ? <p>新接入：{changes.added.map((device): string => device.name).join('、')}</p> : null}{changes.removed.length ? <p className={styles.changeRemoved}>已移除：{changes.removed.map((device): string => device.name).join('、')}</p> : null}</div> : null}
    <section className={styles.panel}><div className={styles.sectionTitle}><h3><Usb size={17} />已枚举的外接设备</h3><span className={styles.count} data-testid="devices-count">{filtered.length} / {snapshot.value?.devices.length ?? 0} 个</span></div><div className={styles.filters}><label className={styles.form} style={{ margin: 0, flex: '1 1 220px' }}><Search size={15} color="var(--muted)" /><input className={styles.input} data-testid="devices-search" value={query} onChange={(event): void => setQuery(event.target.value)} placeholder="搜索名称、厂商或驱动版本" aria-label="搜索外接设备" /></label></div><div className={styles.chips} role="group" aria-label="设备类别筛选" style={{ marginBottom: 17 }}><button className={category === 'all' ? styles.selected : ''} aria-pressed={category === 'all'} onClick={(): void => setCategory('all')}>全部</button>{categories.map((item): ReactElement => <button key={item} className={category === item ? styles.selected : ''} aria-pressed={category === item} onClick={(): void => setCategory(item)}>{item}</button>)}</div>
      {filtered.length ? <div className={styles.tableWrap}><table className={styles.table} data-testid="devices-table"><thead><tr><th style={{ width: '38%' }}>设备名称</th><th style={{ width: '18%' }}>类别 / 连接</th><th style={{ width: '20%' }}>状态</th><th style={{ width: '24%' }}>驱动版本</th></tr></thead><tbody>{filtered.map((device): ReactElement => <tr key={device.id}><td><strong>{device.name || '未命名设备'}</strong><small>{device.manufacturer || '厂商未知'}</small></td><td>{device.category || '—'}<small>{device.connection || '连接类型未知'}</small></td><td><StatusBadge status={device.problemCode !== null ? device.problemCode === 0 ? 'passed' : 'warning' : 'manual'} /><small>{device.status || '系统未提供状态'}{device.problemCode !== null ? ` · 代码 ${device.problemCode}` : ''}</small></td><td>{device.driverVersion || '—'}</td></tr>)}</tbody></table></div> : <EmptyState>{snapshot.busy ? '正在读取设备列表…' : query || category !== 'all' ? '没有匹配的设备，请调整筛选条件。' : '没有读取到外接设备，请查看采集说明。'}</EmptyState>}
    </section>
  </div>;
}
