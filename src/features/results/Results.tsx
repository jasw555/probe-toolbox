import { ArrowDownToLine, ClipboardCheck, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import type { CheckSession, CheckStatus, ReportFormat } from '../../../shared/contracts';
import { checkModules, checkStatusLabels } from '../../../shared/checks';
import { errorMessage } from '../../utils/format';
import styles from './Results.module.css';

export function Results(): ReactElement {
  const [session, setSession] = useState<CheckSession | null>(null);
  const [error, setError] = useState<string>('');
  const [loadError, setLoadError] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [filter, setFilter] = useState<CheckStatus | 'all'>('all');
  const [busy, setBusy] = useState<boolean>(false);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);

  useEffect((): (() => void) => {
    let disposed = false;
    async function load(): Promise<void> {
      try { if (!window.toolbox) throw new Error('请在桌面程序中查看检测结果'); const data = await window.toolbox.getChecks(); if (!disposed) { setSession(data); setLoadError(''); } }
      catch (reason: unknown) { if (!disposed) setLoadError(errorMessage(reason)); }
    }
    void load();
    const timer = setInterval((): void => { void load(); }, 3000);
    window.addEventListener('toolbox:checks-updated', load);
    return (): void => { disposed = true; clearInterval(timer); window.removeEventListener('toolbox:checks-updated', load); };
  }, []);

  async function exportData(format: ReportFormat): Promise<void> {
    setBusy(true); setMessage(''); setError('');
    try { if (!window.toolbox) throw new Error('报告导出需要桌面程序'); const result = await window.toolbox.exportReport(format); if (result.saved) setMessage(`已保存：${result.path ?? ''}`); }
    catch (reason: unknown) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  async function clear(): Promise<void> {
    setError('');
    try { if (!window.toolbox) return; setSession(await window.toolbox.clearChecks()); setConfirmClear(false); setMessage('已开始新的检测记录；硬件与温度会在后续采集时更新。'); }
    catch (reason: unknown) { setError(errorMessage(reason)); }
  }

  const recorded = new Set(session?.results.map((result): string => result.module)).size;
  return <section className={styles.module} aria-label="统一检测结果"><div className={styles.toolbar}><div><ClipboardCheck size={23} /><div><h2>本次检测记录</h2><p>已记录 {recorded} / {checkModules.length} 类 · {session ? new Date(session.startedAt).toLocaleString('zh-CN') : '正在读取…'}</p></div></div><div className={styles.actions}><button disabled={busy} onClick={(): void => { void exportData('json'); }}>导出 JSON</button><button className={styles.primary} disabled={busy} data-testid="export-html" onClick={(): void => { void exportData('html'); }}><ArrowDownToLine size={14} />{busy ? '正在生成…' : '导出 HTML 报告'}</button><button aria-label="清空本次检测记录" onClick={(): void => setConfirmClear(true)}><Trash2 size={14} /></button></div></div>
    <p className={styles.note}>自动检测和人工反馈分别标注。未检测项目会保留在报告中；报告包含本机名称及所记录的网络、日志等详情，分享前请检查。关闭程序后，本次会话结束。</p>
    {(error || loadError) && <p className={styles.error} role="alert">{error || loadError}</p>}{message && <p className={styles.success} role="status">{message}</p>}
    {confirmClear && <div className={styles.confirm}><span>开始新记录前，请先导出需要保留的报告。</span><button onClick={(): void => setConfirmClear(false)}>取消</button><button onClick={(): void => { void clear(); }}>确认清空</button></div>}
    <div className={styles.filters}><button aria-pressed={filter === 'all'} onClick={(): void => setFilter('all')}>全部</button>{(Object.keys(checkStatusLabels) as CheckStatus[]).map((status: CheckStatus): ReactElement => <button key={status} aria-pressed={filter === status} onClick={(): void => setFilter(status)}>{checkStatusLabels[status]} {session?.results.filter((result): boolean => result.status === status).length ?? 0}</button>)}</div>
    <div className={styles.grid} data-testid="check-results">{checkModules.map((module): ReactElement | null => {
      const all = session?.results.filter((result): boolean => result.module === module.id) ?? [];
      const results = all.filter((result): boolean => filter === 'all' || result.status === filter);
      if (filter !== 'all' && !results.length) return null;
      return <article className={styles.card} key={module.id} data-testid={`result-${module.id}`}><h3>{module.title}{!all.length && <span className={styles.pending}>未检测</span>}</h3>{!all.length ? <p>完成该模块检测后，结果会显示在这里。</p> : results.map((result): ReactElement => <div className={styles.result} key={result.id}><div className={styles.heading}><strong>{result.title}</strong><span className={styles[result.status]}>{checkStatusLabels[result.status]}</span></div><p>{result.summary}</p>{result.details.length > 0 && <details><summary>查看检测依据</summary><ul>{result.details.map((detail: string, index: number): ReactElement => <li key={index}>{detail}</li>)}</ul></details>}<small><span className={styles.source}>{result.source === 'manual' ? '人工记录' : '自动采集'}</span><time dateTime={result.observedAt}>{new Date(result.observedAt).toLocaleTimeString('zh-CN')}</time></small></div>)}</article>;
    })}</div><p className={styles.hint}><RefreshCw size={12} />检测结果每 3 秒更新；刷新采集不会清除其他模块的结果。</p></section>;
}
