import type { ReactElement } from 'react';
import type { HistoryPoint } from '../hooks/useComputer';
import { createLineSegments } from '../utils/chart';
import styles from './TrendChart.module.css';

export interface TrendChartProps { history: HistoryPoint[]; compact?: boolean }

export function TrendChart({ history, compact = false }: TrendChartProps): ReactElement {
  const maximum = Math.ceil(Math.max(100, ...history.flatMap((point): number[] => [point.cpu, point.gpu].filter((value): value is number => value !== null && Number.isFinite(value)))) / 25) * 25;
  const cpuLines = createLineSegments(history.map((point): number | null => point.cpu), maximum);
  const gpuLines = createLineSegments(history.map((point): number | null => point.gpu), maximum);
  return <div className={`${styles.chart} ${compact ? styles.compact : ''}`}>
    <div className={styles.plot}>
      <div className={styles.ticks} aria-hidden="true">
        {[1, .75, .5, .25, 0].map((ratio): ReactElement => <span key={ratio}>{Math.round(ratio * maximum)}°</span>)}
      </div>
      <svg viewBox="28 20 612 160" role="img" aria-label="本次会话 CPU 和显卡温度趋势，单位摄氏度" preserveAspectRatio="none">
        {[0, .25, .5, .75, 1].map((ratio): ReactElement =>
          <line key={ratio} x1="32" x2="635" y1={175 - ratio * 150} y2={175 - ratio * 150} stroke="var(--chart-grid)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        )}
        {cpuLines.map((points, index): ReactElement => points.includes(' ') ? <polyline key={`cpu-${index}`} points={points} fill="none" stroke="var(--chart-cpu)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /> : <circle key={`cpu-${index}`} cx={points.split(',')[0]} cy={points.split(',')[1]} r="3" fill="var(--chart-cpu)" />)}
        {gpuLines.map((points, index): ReactElement => points.includes(' ') ? <polyline key={`gpu-${index}`} points={points} fill="none" stroke="var(--chart-gpu)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /> : <circle key={`gpu-${index}`} cx={points.split(',')[0]} cy={points.split(',')[1]} r="3" fill="var(--chart-gpu)" />)}
      </svg>
      {!cpuLines.length && !gpuLines.length && <span className={styles.empty}>等待可用的温度读数</span>}
    </div>
    <div className={styles.axis}><span>较早</span><span>最近 {history.length} 次采集 · 现在</span></div>
  </div>;
}
