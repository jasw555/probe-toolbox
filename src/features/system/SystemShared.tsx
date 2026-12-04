import type { ReactElement, ReactNode } from 'react';
import { AlertCircle, CheckCircle2, CircleHelp, LoaderCircle, RefreshCw } from 'lucide-react';
import type { CheckStatus } from '../../../shared/contracts';
import { formatTime } from '../../utils/format';
import styles from './System.module.css';

export interface ToolbarProps { busy: boolean; capturedAt?: string; refresh: () => void; children?: ReactNode }
export function SnapshotToolbar({ busy, capturedAt, refresh, children }: ToolbarProps): ReactElement {
  return <div className={styles.toolbar}><span className={styles.timestamp}>{busy ? <LoaderCircle size={14} className={styles.spinning} /> : <i className={styles.dot} />}{busy ? '正在采集…' : capturedAt ? <>最后采集 <time dateTime={capturedAt}>{formatTime(capturedAt)}</time></> : '已就绪'}</span><div className={styles.actions}>{children}<button disabled={busy} onClick={refresh}><RefreshCw size={14} />刷新</button></div></div>;
}

export interface NoticesProps { error?: string; warnings?: string[] }
export function Notices({ error, warnings = [] }: NoticesProps): ReactElement | null {
  if (!error && !warnings.length) return null;
  return <div className={styles.notices}>{error ? <p role="alert"><AlertCircle size={16} />{error}</p> : null}{warnings.length ? <details><summary>本次采集说明（{warnings.length}）</summary><ul>{warnings.map((warning, index): ReactElement => <li key={index}>{warning}</li>)}</ul></details> : null}</div>;
}

export interface StatusBadgeProps { status: CheckStatus }
export function StatusBadge({ status }: StatusBadgeProps): ReactElement {
  const labels: Record<CheckStatus, string> = { passed: '已通过', warning: '需关注', failed: '发现异常', manual: '待人工确认', unavailable: '无法检测' };
  const Icon = status === 'passed' ? CheckCircle2 : status === 'warning' || status === 'failed' ? AlertCircle : CircleHelp;
  return <span className={`${styles.badge} ${styles[status]}`}><Icon size={12} />{labels[status]}</span>;
}

export interface EmptyStateProps { children: ReactNode }
export function EmptyState({ children }: EmptyStateProps): ReactElement {
  return <div className={styles.empty}><CircleHelp size={24} /><p>{children}</p></div>;
}
