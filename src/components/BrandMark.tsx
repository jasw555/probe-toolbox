import type { ReactElement } from 'react';
import probeMark from '../../assets/probe-mark.png';
import styles from './BrandMark.module.css';

export interface BrandMarkProps { size?: number }

export function BrandMark({ size = 44 }: BrandMarkProps): ReactElement {
  return <img className={styles.mark} src={probeMark} width={size} height={size} alt="" aria-hidden="true" />;
}
