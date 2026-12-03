import { X } from 'lucide-react';
import { useEffect, type ReactElement } from 'react';
import type { HardwareAssessment as HardwareAssessmentData, HardwareScore } from '../../../shared/contracts';
import styles from './HardwareAssessment.module.css';

export interface HardwareAssessmentProps {
  assessment?: HardwareAssessmentData;
}

export interface HardwareAssessmentDialogProps extends HardwareAssessmentProps {
  onClose: () => void;
}

function scoreText(item: HardwareScore): string {
  return item.score === null ? '—' : `${item.score} 分`;
}

export function HardwareAssessment({ assessment }: HardwareAssessmentProps): ReactElement | null {
  if (!assessment || !assessment.scoreItems.length) return null;
  return <section className={styles.assessment} data-testid="hardware-assessment-detail" aria-label="配置评分">
    <header className={styles.header}><div><h2>配置评分</h2><p>基于当前硬件快照的本地规则结果，仅用于快速比较。</p></div><span>本地规则</span></header>
    <div className={styles.summary}>
      <div className={styles.total}><span>电脑配置总分</span><strong>{assessment.totalScore === null ? '—' : <>{assessment.totalScore}<em>/100</em></>}</strong><small><b className={styles.grade}>{assessment.totalGrade}</b> · {assessment.totalLevel}</small></div>
    </div>
    <div className={styles.columns}>
      <section><div className={styles.sectionTitle}><h3>硬件配置评分</h3><span>{assessment.scoreItems.length} 项</span></div><ul className={styles.list}>{assessment.scoreItems.map((item: HardwareScore): ReactElement => <li key={item.id}><div><strong>{item.label}</strong><small>{item.detail}</small></div><b>{scoreText(item)}<em>{item.grade} · {item.level}</em></b></li>)}</ul></section>
    </div>
    <footer>{assessment.note}</footer>
  </section>;
}

export function HardwareAssessmentDialog({ assessment, onClose }: HardwareAssessmentDialogProps): ReactElement | null {
  useEffect((): (() => void) => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return (): void => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  if (!assessment) return null;
  return <div className={styles.dialogBackdrop} data-testid="hardware-assessment-dialog" role="dialog" aria-modal="true" aria-label="配置评分" onMouseDown={(event): void => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.dialogPanel}>
      <button type="button" className={styles.dialogClose} onClick={onClose} aria-label="关闭配置评分" title="关闭"><X size={17} /></button>
      <HardwareAssessment assessment={assessment} />
    </div>
  </div>;
}
