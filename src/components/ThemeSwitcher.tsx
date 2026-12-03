import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';
import type { ThemePreference } from '../hooks/useTheme';
import styles from './ThemeSwitcher.module.css';

export interface ThemeSwitcherProps { preference: ThemePreference; onChange: (preference: ThemePreference) => void }
const choices: Array<{ value: ThemePreference; label: string; icon: LucideIcon }> = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '系统', icon: Monitor },
];

export function ThemeSwitcher({ preference, onChange }: ThemeSwitcherProps): ReactElement {
  return <div className={styles.switcher} role="group" aria-label="外观主题">{choices.map(({ value, label, icon: Icon }): ReactElement =>
    <button key={value} type="button" aria-label={value === 'system' ? '跟随系统主题' : `${label}主题`} aria-pressed={preference === value} onClick={(): void => onChange(value)} data-testid={`theme-${value}`}><Icon size={13} /><span>{label}</span></button>)}</div>;
}
