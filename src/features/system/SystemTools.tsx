import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { AppWindow, ArrowUpRight, MonitorCog, Settings2, Wrench } from 'lucide-react';
import type { SystemTool, SystemToolId } from '../../../shared/contracts';
import { errorMessage } from '../../utils/format';
import { EmptyState, Notices, SnapshotToolbar } from './SystemShared';
import { useSnapshot } from './useSnapshot';
import styles from './System.module.css';

async function loadTools(): Promise<SystemTool[]> {
  if (!window.toolbox) throw new Error('请在桌面程序中打开系统工具');
  return window.toolbox.listSystemTools();
}

export function SystemTools(): ReactElement {
  const snapshot = useSnapshot(loadTools);
  const [opening, setOpening] = useState<SystemToolId | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const alive = useRef(true);
  const inFlight = useRef(false);
  useEffect((): (() => void) => { alive.current = true; return (): void => { alive.current = false; }; }, []);
  async function openTool(tool: SystemTool): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setOpening(tool.id);
    setError('');
    setFeedback('');
    try {
      if (!window.toolbox) throw new Error('桌面接口不可用');
      const result = await window.toolbox.openSystemTool(tool.id);
      if (!result.opened) throw new Error(`未能打开${tool.title}，请检查系统组件和权限。`);
      if (alive.current) setFeedback(`已请求打开${tool.title}，请在系统窗口中继续操作。`);
    } catch (cause: unknown) { if (alive.current) setError(errorMessage(cause)); }
    finally { inFlight.current = false; if (alive.current) setOpening(null); }
  }
  const groups: { category: SystemTool['category']; title: string }[] = [{ category: 'system', title: '系统管理' }, { category: 'device', title: '设备与连接' }, { category: 'settings', title: '常用设置' }];
  return <div className={styles.page} data-testid="tools-page"><SnapshotToolbar busy={snapshot.busy} refresh={snapshot.refresh} /><Notices error={error || snapshot.error} />{feedback ? <p className={styles.toolFeedback} role="status">{feedback}</p> : null}<p className={styles.hint}>集中打开 Windows 自带工具，具体设置由你在系统窗口中操作。部分管理工具可能要求管理员权限；程序只响应你点击的入口。</p>{groups.map((group): ReactElement | null => {
    const tools = snapshot.value?.filter((tool): boolean => tool.category === group.category) ?? [];
    if (!tools.length) return null;
    return <section key={group.category}><div className={styles.sectionTitle}><h3><Wrench size={14} /> {group.title}</h3><span className={styles.count}>{tools.length} 项</span></div><div className={`${styles.grid} ${styles.toolGrid}`}>{tools.map((tool): ReactElement => {
      const Icon = tool.category === 'system' ? AppWindow : tool.category === 'device' ? MonitorCog : Settings2;
      return <article key={tool.id} className={`${styles.panel} ${styles.tool}`}><div className={styles.toolHeader}><span className={styles.toolIcon}><Icon size={19} /></span><h3>{tool.title}</h3></div><p className={styles.description}>{tool.description}</p><button data-testid={`tool-${tool.id}`} disabled={opening !== null} onClick={(): void => { void openTool(tool); }}>{opening === tool.id ? '正在打开…' : '打开'}<ArrowUpRight size={13} /></button></article>;
    })}</div></section>;
  })}{!snapshot.busy && !snapshot.value?.length ? <section className={styles.panel}><EmptyState>未读取到可用的系统工具入口，请刷新重试。</EmptyState></section> : null}</div>;
}
