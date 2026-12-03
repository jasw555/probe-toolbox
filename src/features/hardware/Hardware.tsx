import { AlertCircle, Battery, ChevronDown, CircuitBoard, Cpu, FolderOpen, HardDrive, Layers3, MemoryStick, Monitor, Network, Search, SlidersHorizontal, Volume2, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import type { HardwareGroup, HardwareSection, HardwareSnapshot, InfoRow } from '../../../shared/contracts';
import { countHardwareFields, filterHardware } from './hardwareView';
import styles from './Hardware.module.css';

export interface HardwareProps { hardware: HardwareSnapshot | null; loading: boolean }
const icons: Record<string, LucideIcon> = { cpu: Cpu, gpu: Monitor, memory: MemoryStick, storage: HardDrive, motherboard: CircuitBoard, system: Layers3, display: Monitor, volumes: FolderOpen, network: Network, battery: Battery, audio: Volume2 };
const categoryLabels: Record<string, string> = { cpu: '处理器', gpu: '显卡', memory: '内存', storage: '磁盘', motherboard: '主板 / 固件', system: '操作系统', display: '显示器', volumes: '分区 / 卷', network: '网络适配器', battery: '电池', audio: '音频设备' };

interface ParameterRowsProps { rows: InfoRow[] }

/** 参数使用独立网格，长型号和设备路径可在本列内换行。 */
function ParameterRows({ rows }: ParameterRowsProps): ReactElement {
  return <dl className={styles.rows}>{rows.map((row: InfoRow, index: number): ReactElement => <div key={`${row.label}-${index}`}><dt>{row.label}</dt><dd>{row.value.trim() || '未提供'}</dd></div>)}</dl>;
}

interface DeviceSectionProps { section: HardwareSection }

function DeviceSection({ section }: DeviceSectionProps): ReactElement {
  return <details className={styles.device} open data-testid="hardware-device-section">
    <summary aria-label={`${section.title}，${section.rows.length} 项参数，展开或折叠`}><span className={styles.deviceIndex}><SlidersHorizontal size={15} /></span><span className={styles.deviceHeading}><strong>{section.title}</strong>{section.summary && <span>{section.summary}</span>}</span><span className={styles.deviceCount}>{section.rows.length} 项</span><ChevronDown size={15} className={styles.deviceChevron} /></summary>
    {section.rows.length ? <ParameterRows rows={section.rows} /> : <p className={styles.noParameters}>该设备暂无可读取的详细参数。</p>}
  </details>;
}

function formatCaptureTime(value: string): string {
  const captured = new Date(value);
  return Number.isNaN(captured.getTime()) ? '时间未记录' : captured.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function Hardware({ hardware, loading }: HardwareProps): ReactElement {
  const [query, setQuery] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string>('cpu');
  const containerRef = useRef<HTMLDivElement>(null);
  const groups = useMemo((): HardwareGroup[] => filterHardware(hardware?.groups ?? [], query), [hardware, query]);
  const totalFields = useMemo((): number => (hardware?.groups ?? []).reduce((total: number, group: HardwareGroup): number => total + countHardwareFields(group), 0), [hardware]);
  const matchingFields = groups.reduce((total: number, group: HardwareGroup): number => total + countHardwareFields(group), 0);
  const searching = query.trim().length > 0;
  // 搜索结果变化时直接回退到有效分类，避免详情停留在已被过滤的类别。
  const selectedGroup = groups.find((group: HardwareGroup): boolean => group.id === selectedId) ?? groups.find((group: HardwareGroup): boolean => group.id === 'cpu') ?? groups[0];
  const SelectedIcon = selectedGroup ? icons[selectedGroup.id] ?? Cpu : Cpu;

  useEffect((): void => {
    containerRef.current?.closest('main')?.scrollTo({ top: 0, behavior: 'instant' });
  }, [selectedId]);

  function onQueryChange(event: ChangeEvent<HTMLInputElement>): void { setQuery(event.target.value); }

  return <div className={styles.hardware} ref={containerRef}>
    <div className={styles.toolbar}>
      <div className={styles.inventory}><span>{hardware ? <><strong>{hardware.groups.length}</strong> 类硬件信息 <i /> <strong>{totalFields}</strong> 项参数</> : '正在识别本机设备'}</span><small>{searching ? `筛选匹配 ${groups.length} 类 · ${matchingFields} 项参数` : hardware ? hardware.hostname : '读取完成后将显示硬件分类与设备详情'}</small></div>
      <label className={styles.search}><Search size={15} /><input value={query} onChange={onQueryChange} placeholder="搜索型号、设备或参数…" aria-label="筛选硬件信息" />{query && <button type="button" onClick={(): void => setQuery('')} aria-label="清空筛选"><X size={14} /></button>}</label>
    </div>
    {hardware && <div className={styles.captureTime}><span><i />硬件配置快照</span><time dateTime={hardware.capturedAt}>采集于 {formatCaptureTime(hardware.capturedAt)}</time><span>点击右上角重新采集可更新</span></div>}
    {loading && <div className={hardware ? styles.loading : styles.empty} role="status">{hardware ? '正在重新采集，当前显示上次读取的数据…' : '正在读取硬件信息，首次采集可能需要数秒…'}</div>}
    {!loading && groups.length === 0 && <div className={styles.empty}><Search size={25} strokeWidth={1.4} /><strong>{searching ? '没有找到匹配的硬件信息，请换个关键词。' : '硬件信息尚未就绪'}</strong><p>{searching ? '可搜索设备型号、参数名称，或清空关键词查看全部分类。' : '请点击页面右上方的重新采集，读取本机配置。'}</p>{searching && <button type="button" onClick={(): void => setQuery('')}>清空筛选</button>}</div>}
    {groups.length > 0 && <div className={styles.layout}>
      <nav className={styles.categories} aria-label="硬件分类"><div className={styles.categoryHeader}>硬件分类<span>{groups.length}</span></div>{groups.map((group: HardwareGroup): ReactElement => {
        const Icon = icons[group.id] ?? Cpu;
        const active = group.id === selectedGroup?.id;
        const count = countHardwareFields(group);
        return <button type="button" key={group.id} data-testid={`hardware-category-${group.id}`} className={`${styles.category} ${active ? styles.categoryActive : ''}`} onClick={(): void => setSelectedId(group.id)} aria-pressed={active} aria-label={`${group.title}，${count} 项参数`}><Icon size={16} strokeWidth={1.7} /><span>{categoryLabels[group.id] ?? group.title}</span><small>{count}</small></button>;
      })}</nav>
      {selectedGroup && <section className={styles.detail} data-testid="hardware-detail" key={selectedGroup.id} aria-label={`${selectedGroup.title}详细信息`}>
        <header className={styles.detailHeader}><span className={styles.icon}><SelectedIcon size={22} strokeWidth={1.7} /></span><div><div className={styles.detailTitle}><h2>{selectedGroup.title}</h2><span>{countHardwareFields(selectedGroup)} 项参数</span></div><p>{selectedGroup.summary || '当前类别的本机配置与设备参数'}</p></div><span className={styles.source}><i />本机读取</span></header>
        {selectedGroup.error && <div className={styles.warning} role="alert"><AlertCircle size={15} /><span>{selectedGroup.error}</span></div>}
        {selectedGroup.rows.length > 0 && <section className={styles.overview}><div className={styles.sectionHeader}><h3>参数总览</h3><span>{selectedGroup.rows.length} 项</span></div><ParameterRows rows={selectedGroup.rows} /></section>}
        {(selectedGroup.sections?.length ?? 0) > 0 && <div className={styles.devices}><div className={styles.sectionHeader}><h3>设备详细参数</h3><span>{selectedGroup.sections?.length} 个分组 · 点击可折叠</span></div>{selectedGroup.sections?.map((section: HardwareSection): ReactElement => <DeviceSection section={section} key={section.id} />)}</div>}
        {countHardwareFields(selectedGroup) === 0 && <p className={styles.noParameters}>系统未返回该分类的详细参数。</p>}
        <footer className={styles.detailFooter}><AlertCircle size={13} /><p>以上信息来自本机系统实际读取。空值显示“未提供”，表示设备或系统未开放此项信息，不代表数值为 0。容量按 1024 进制显示，与厂商标称容量可能不同。分区可用空间也是本次快照数据，可点击右上角重新采集更新。</p></footer>
      </section>}
    </div>}
  </div>;
}
