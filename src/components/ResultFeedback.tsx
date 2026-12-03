import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { CheckInput, CheckModule, CheckStatus } from '../../shared/contracts';
import { checkStatusLabels } from '../../shared/checks';
import { recordCheck } from '../utils/checks';
import { errorMessage } from '../utils/format';
import styles from './ResultFeedback.module.css';

export interface ResultFeedbackProps { id: string; module: CheckModule; title: string; observed: boolean; summary: string; details: string[] }

export function ResultFeedback({ id, module, title, observed, summary, details }: ResultFeedbackProps): ReactElement {
  const [saved, setSaved] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const latest = useRef<CheckInput | null>(null);
  const currentDetails = useRef<string[]>(details);
  currentDetails.current = details;
  const mounted = useRef<boolean>(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef<number>(0);
  const confirming = useRef<boolean>(false);
  const serialized = JSON.stringify(details);

  useEffect((): (() => void) => {
    mounted.current = true;
    return (): void => {
      mounted.current = false;
      clearTimeout(timer.current);
      const input = latest.current;
      if (input) void recordCheck(input).catch((reason: unknown): void => { window.dispatchEvent(new CustomEvent('toolbox:check-error', { detail: errorMessage(reason) })); });
    };
  }, []);

  useEffect((): (() => void) | undefined => {
    if (!observed) return undefined;
    const input: CheckInput = { id, module, title, status: 'manual', summary, details: [...currentDetails.current], source: 'automatic' };
    const token = ++generation.current;
    latest.current = input;
    timer.current = setTimeout((): void => {
      void recordCheck(input).then((): void => { if (mounted.current && token === generation.current) { setSaved('检测过程已记录，等待人工确认'); setError(''); } })
        .catch((reason: unknown): void => { if (mounted.current && token === generation.current) setError(errorMessage(reason)); });
    }, 450);
    return (): void => clearTimeout(timer.current);
  }, [id, module, title, observed, summary, serialized]);

  async function confirm(status: CheckStatus): Promise<void> {
    if (confirming.current) return;
    confirming.current = true; setBusy(true);
    clearTimeout(timer.current); generation.current += 1;
    const input: CheckInput = { id, module, title, status, summary: status === 'passed' ? '用户确认本次观察范围内表现正常。' : '用户在本次检测中发现异常。', details: [...details, ...(note.trim() ? [`人工说明：${note.trim()}`] : [])], source: 'manual' };
    latest.current = input;
    try { await recordCheck(input); if (mounted.current) { setSaved(`已记录：${checkStatusLabels[status]}`); setError(''); } }
    catch (reason: unknown) { if (mounted.current) setError(errorMessage(reason)); }
    finally { confirming.current = false; if (mounted.current) setBusy(false); }
  }

  return <div className={styles.feedback} data-testid={`${module}-feedback`}><div><strong>记录本次观察结果</strong><p>{saved || '完成实际检测后确认，结果会汇总到“检测结果”。'}</p></div><input aria-label={`${title}人工说明`} placeholder="异常说明或检测范围（可选）" value={note} maxLength={500} onChange={(event): void => setNote(event.target.value)} /><div className={styles.buttons}><button disabled={!observed || busy} onClick={(): void => { void confirm('passed'); }}>确认正常</button><button disabled={!observed || busy} onClick={(): void => { void confirm('failed'); }}>记录异常</button></div>{error && <p className={styles.error} role="alert">结果保存失败：{error}</p>}</div>;
}
